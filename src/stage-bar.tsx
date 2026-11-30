import { useCallback, useEffect, useReducer, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { bandSong, type BandPlay } from "./band-setlist-view";
import { GigCorners, type TextSteps } from "./gig-corners";
import type { GigPack } from "./gig-pack";
import type { GigPosition } from "./gig-position";
import { latest, position, type GigState, type Refusal, type UserId } from "./gig-state";
import { mayTakeOver, type LeaderHeard, type LiveGig, type OpBody } from "./gig-live.js";
import { useEscape, useScrollSpeed } from "./hooks";
import { bandLiveHref, type Route } from "./route";
import { songByRef } from "./storage";
import type { Library, Song } from "./types";
import "./stage.css";

/** The set a stage route runs: how many songs, which one is up and its song, and how to move. `caption` is the bar's own words on `#/live`. */
export type StageSet = { count: number; index: number; song: Song | undefined; go: (index: number) => void; caption: string | null };

/**
 * The set behind each stage route, or null when the route has none to run: a setlist not in the library, a band setlist
 * this phone has not opened, or a gig with no pack on this phone. An empty setlist is a set with no songs. The gig view
 * itself has no song up; the gig-mode sheet has the one at the position.
 */
export function stageSetOf(route: Route, library: Library, play: BandPlay, pack: GigPack | null | undefined, position: GigPosition): StageSet | null {
  if (route.name === "live") {
    const setlist = library.setlists.find((set) => set.id === route.setlistId);
    if (!setlist) return null;
    const count = setlist.songRefs.length;
    const index = Math.min(Math.max(route.index, 0), Math.max(count - 1, 0));
    const song = count > 0 ? songByRef(library.songs, setlist.songRefs[index]) : undefined;
    return { count, index, song, go: (next) => (window.location.hash = `#/live/${route.setlistId}/${next}`), caption: `${setlist.name} · ${index + 1}/${count}` };
  }
  if (route.name === "band-live") {
    if (!play.setlist) return null;
    const count = play.setlist.songIds.length;
    return { count, index: play.index, song: play.song, go: (next) => (window.location.hash = bandLiveHref(route.bandId, route.setlistId, next)), caption: `${play.setlist.name} · ${play.index + 1}/${count}` };
  }
  if (route.name === "gig" && pack) {
    const item = route.index === null ? undefined : pack.songs[position.index];
    return { count: pack.songs.length, index: position.index, song: item && bandSong(route.bandId, item.songId, item.song), go: position.goTo, caption: null };
  }
  return null;
}

/**
 * The stage bar at the bottom of the screen: Prev and Next at the stage touch size, with the Scroll pill between them on
 * a sheet. Prev and Next are for whoever may move the set; a member's bar keeps only Scroll. The phone that leads a live
 * gig gets this same bar, with `note`, a one-line row on top while it has something to say, and `marks` on the bar.
 */
export function StageBar({ set, canMove, scroll, note, marks }: { set: StageSet; canMove: boolean; scroll?: { on: boolean; toggle: () => void }; note?: ReactNode; marks?: Record<string, string | undefined> }) {
  return (
    <nav className="live-nav" aria-label="Set" {...marks}>
      {note}
      {canMove ? (
        <button type="button" className="stage-step" aria-label="Previous song" disabled={set.index <= 0} onClick={() => set.go(set.index - 1)}>
          Prev
        </button>
      ) : (
        <span />
      )}
      <div className="stage-middle">
        {scroll ? (
          <button type="button" className={scroll.on ? "scroll-pill is-on" : "scroll-pill"} aria-pressed={scroll.on} onClick={scroll.toggle}>
            Scroll: {scroll.on ? "On" : "Off"}
          </button>
        ) : null}
        {set.caption ? <span className="live-count">{set.caption}</span> : null}
      </div>
      {canMove ? (
        <button type="button" className="stage-step" aria-label="Next song" disabled={set.index >= set.count - 1} onClick={() => set.go(set.index + 1)}>
          Next
        </button>
      ) : (
        <span />
      )}
    </nav>
  );
}

// ---------------------------------------------------------------- the gig's stage (PLAN.md 8.2 steps 11-16, 8.3)

/** A change that moves the band needs a half-second hold (PLAN.md 8.3 rule 1). The ring's CSS animation runs this long too. */
const HOLD_MS = 500;
/** Undo is offered this long after a band move, and only until the move lands, since a landed move can't be undone. */
const UNDO_MS = 5_000;
const NOTE_MS = 2_500;
/** check:scroll counts a gap over 50 ms as a stall: a hiccup, not the phone's frame rate, so it never counts here. */
const STALL_MS = 50;
const SLOW_FRAME_MS = 20;
const FRAMES_KEPT = 30;
const FRAMES_NEEDED = 20;

const HOLD_HINT = "Hold to move the band";
const NOT_REACHING = "Your phone isn't reaching anyone";
const LOW_POWER = "Turn off Low Power Mode for tight timing";

/** What the leader reads when the gig refuses a change. */
const MESSAGES: Record<Refusal, string> = {
  ended: "The gig has ended",
  repeat: "Already sent",
  "stale-epoch": "You're not leading now",
  "not-allowed": "You're not leading now",
  "same-target": "Already there",
  "unknown-song": "That song isn't in tonight's set",
  "changes-songs": "That order adds or drops a song",
  "not-running": "The click isn't running",
  "song-pending": "The next song is on its way",
  "scroll-off": "Scroll with the leader is off",
  "too-late": "Too late to undo",
  "not-on-lineup": "They're not on tonight's lineup",
  "offer-expired": "That offer ran out",
};

export type StageMenu = { handOff: boolean; changeBackup: boolean; takeLead: boolean };

/** The ••• items PLAN.md 6 gives each role: the leader hands off; the leader and the admin pick the backup; the admin, or the backup once the leader dropped, takes the lead. */
export function stageMenu(state: GigState, me: UserId, heard: LeaderHeard): StageMenu {
  const leads = state.leader === me;
  return { handOff: leads, changeBackup: leads || me === state.admin, takeLead: mayTakeOver(state, me, heard) };
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Where a pending move lands, as its chip says: the beat of the grid the band would be on then, or "Now" with no click. */
function landingWords(state: GigState): string {
  const last = state.last!;
  const beat = position({ ...state, ...last.before }, last.at).beat;
  return beat ? `On ${beat.beat + 1} ▸` : "Now";
}

/** Puts section `index` of the chart on screen at the top of the sheet. False while that chart isn't drawn yet. */
function turnTo(index: number): boolean {
  const sheet = document.getElementById("sheet-scroll");
  const chart = document.getElementById("chord-section");
  if (!sheet || !chart) return false;
  const section = chart.querySelectorAll<HTMLElement>(".chart-section")[index];
  if (section) sheet.scrollTop += section.getBoundingClientRect().top - sheet.getBoundingClientRect().top;
  return true;
}

type HoldState = { startedAt: number | null; armed: boolean };
type Held = HoldState & { fire: () => void };
type Note = { words: string; until: number };
type Panel = "menu" | "hand-off" | "backup" | null;

/** The controls a phone in a live gig holds: the leader's slim bar, or for anyone else the Scroll bar with the ••• its role allows. */
export type GigStage = { session: LiveGig; me: UserId; names: Record<UserId, string> };

/** `text` is this phone's text size steps, for the corner A− A+ while this phone leads. `bpm` is App's; the bar no longer shows it. */
type BarProps = { set: StageSet; canMove: boolean; scroll?: { on: boolean; toggle: () => void }; bpm: number | null; song: Song | null; text?: TextSteps };

/**
 * The bar App mounts on a stage route. Outside a live gig it is `StageBar`, unchanged. In one, the phone that leads gets
 * that same slim bar, Prev · Scroll · Next, with the chart's corner A− A+ and Scroll slower/faster riding on its top edge
 * and a one-line row for the landing chip, Undo and a note only while one shows (band-bar-revert, Nov 29 2026). What the bar shows
 * is read back from the gig state, so the bar never works out a bar line of its own.
 */
export function GigStageBar({ gig, ...bar }: BarProps & { gig: GigStage | null }) {
  const state = gig?.session.view().state;
  if (!gig || !state) return <StageBar set={bar.set} canMove={bar.canMove} scroll={bar.scroll} />;
  return <InGig key={`${gig.me}/${state.gigId}`} gig={gig} {...bar} />;
}

function InGig({ gig, set, canMove, scroll, song, text }: BarProps & { gig: GigStage }) {
  const { session, me, names } = gig;
  const view = session.view();
  const state = view.state!;
  const leading = view.leading && state.leader === me && state.status === "live";
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [lowPower, setLowPower] = useState(false);
  const [holding, setHolding] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const holds = useRef(new Map<string, Held>());
  const note = useRef<Note | null>(null);
  const moved = useRef<{ opId: string; until: number } | null>(null);
  const landing = useRef<{ opId: string; ms: number } | null>(null);

  const say = (words: string) => {
    note.current = { words, until: performance.now() + NOTE_MS };
    redraw();
  };
  const close = useCallback(() => setPanel(null), []);
  useEscape(close);
  const [, setSpeed] = useScrollSpeed();
  useEffect(() => {
    if (!leading) setSpeed(1);
  }, [leading]);

  // One frame loop for the stage: it fires a hold that has lasted, measures the frame rate, turns the chart when the band's
  // section lands, and redraws only when the chip, Undo or a note comes or goes.
  useEffect(() => {
    let raf = 0;
    let last = -1;
    let shown = "";
    let turned = "";
    const gaps: number[] = [];
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (last >= 0 && t - last <= STALL_MS) {
        gaps.push(t - last);
        if (gaps.length > FRAMES_KEPT) gaps.shift();
      }
      last = t;
      setLowPower(gaps.length >= FRAMES_NEEDED && median(gaps) > SLOW_FRAME_MS);
      for (const held of holds.current.values()) {
        if (!held.armed || held.startedAt === null || t - held.startedAt < HOLD_MS) continue;
        held.armed = false;
        held.fire();
      }
      const s = session.view().state;
      const band = session.bandNow();
      if (!s || band === null) return;
      const where = position(s, band);
      const at = `${where.song.key}|${where.section}`;
      if (at !== turned && (where.section === null || where.scroll !== null || turnTo(where.section))) turned = at;
      const now = performance.now();
      if (note.current && now >= note.current.until) note.current = null;
      const pending = s.last && band < s.last.at ? s.last.opId : "";
      const undo = pending && moved.current?.opId === pending && now < moved.current.until ? "undo" : "";
      const key = `${pending}|${undo}|${note.current?.words ?? ""}`;
      if (key !== shown) {
        shown = key;
        redraw();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [session]);

  /** Sends one change to the gig and reads the answer back: a refusal becomes the leader's note. */
  function send(body: OpBody): boolean {
    const out = session.tap(body);
    if (!out.ok) say(MESSAGES[out.refused]);
    return out.ok;
  }

  /** A control that acts only after a half-second hold. Its `HoldState` lives in `holds`, which the frame loop reads; a release before then is a tap, and taps say how to move the band. */
  function hold(id: string, fire: () => void, attrs: Record<string, string>) {
    const end = (released: boolean) => {
      const held = holds.current.get(id);
      holds.current.delete(id);
      setHolding((current) => (current === id ? null : current));
      if (released && held?.armed) say(HOLD_HINT);
    };
    return {
      type: "button" as const,
      className: `stage-btn stage-hold${holding === id ? " is-holding" : ""}`,
      ...attrs,
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (event.button !== 0) return;
        holds.current.set(id, { startedAt: performance.now(), armed: true, fire });
        setHolding(id);
      },
      onPointerUp: () => end(true),
      onPointerLeave: () => end(false),
      onPointerCancel: () => end(false),
      onContextMenu: (event: { preventDefault(): void }) => event.preventDefault(),
    };
  }

  const fresh = () => session.view().state;
  const nameOf = (id: UserId) => names[id] ?? "A bandmate";
  const band = session.bandNow();
  const pending = !!state.last && band !== null && band < state.last.at;
  const undoable = pending && moved.current?.opId === state.last!.opId && performance.now() < moved.current.until;
  if (pending && landing.current?.opId !== state.last!.opId) landing.current = { opId: state.last!.opId, ms: Math.max(0, state.last!.at - band!) };
  const words = note.current?.words ?? (leading && !view.signal ? NOT_REACHING : lowPower ? LOW_POWER : null);
  const roles = stageMenu(state, me, view.heard);

  const menuItems = (
    <div className="stage-panel" data-stage-menu="">
      {roles.handOff ? (
        <button type="button" className="stage-btn" data-stage="hand-off" onClick={() => setPanel("hand-off")}>
          Hand off
        </button>
      ) : null}
      {roles.changeBackup ? (
        <button type="button" className="stage-btn" data-stage="change-backup" onClick={() => setPanel("backup")}>
          Change backup{state.backup ? ` · ${nameOf(state.backup)}` : ""}
        </button>
      ) : null}
      {roles.takeLead ? <button {...hold("take-lead", () => send({ kind: "takeOver" }) && close(), { "data-stage": "take-lead" })}>Hold to take the lead</button> : null}
      <button type="button" className="stage-btn" data-stage="cancel" onClick={close}>
        Close
      </button>
    </div>
  );
  const others = state.lineup.filter((id) => id !== state.leader);
  const panels: Record<Exclude<Panel, null>, ReactNode> = {
    menu: menuItems,
    "hand-off": (
      <div className="stage-panel" data-stage-panel="hand-off">
        <p className="stage-panel-title">Hold a name to hand them the lead</p>
        {others.map((id) => (
          <button key={id} {...hold(`to-${id}`, () => send({ kind: "handOff", to: id }) && (say(`Asked ${nameOf(id)} to lead`), close()), { "data-stage-to": id })}>
            {nameOf(id)}
          </button>
        ))}
        <button type="button" className="stage-btn" data-stage="cancel" onClick={close}>
          Close
        </button>
      </div>
    ),
    backup: (
      <div className="stage-panel" data-stage-panel="backup">
        <p className="stage-panel-title">Backup leader tonight</p>
        {[...others, null].map((id) => (
          <button key={id ?? "none"} type="button" className="stage-btn" data-stage-backup={id ?? ""} aria-pressed={state.backup === id} onClick={() => (state.backup === id || send({ kind: "setBackup", userId: id })) && close()}>
            {id ? nameOf(id) : "No backup"}
          </button>
        ))}
        <button type="button" className="stage-btn" data-stage="cancel" onClick={close}>
          Close
        </button>
      </div>
    ),
  };

  const noteLine = words ? (
    <p className="stage-note" role="status" data-stage-note="">
      {words}
    </p>
  ) : null;

  if (!leading) {
    const any = roles.handOff || roles.changeBackup || roles.takeLead;
    return (
      <>
        {any || words ? (
          <div className="stage-roles">
            {panel ? panels[panel] : null}
            <div className="stage-roles-row">
              {noteLine}
              {any ? (
                <button type="button" className="stage-btn" data-stage="more" aria-label="More gig controls" onClick={() => setPanel((open) => (open ? null : "menu"))}>
                  •••
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        <StageBar set={set} canMove={canMove} scroll={scroll} />
      </>
    );
  }

  // Prev and Next step from the song the band is moving to, not the one on screen, so a second tap inside one bar goes one
  // song further or takes the first back. A refusal goes on the note row; a move this tap made gets Undo until it lands.
  const order = latest(state.order);
  const go = (index: number) => {
    const key = latest(fresh()?.order ?? state.order)[index];
    const last = key && send({ kind: "goTo", key }) ? fresh()?.last : null;
    if (last) moved.current = { opId: last.opId, until: performance.now() + UNDO_MS };
    redraw();
  };
  const steps: StageSet = { ...set, count: order.length, index: order.indexOf(latest(state.current)), go };
  // The chip, Undo and a note share one line on top of the bar, only while one of them shows.
  const status =
    pending || words ? (
      <div className="stage-now" data-stage-now="">
        {pending ? (
          <span key={state.last!.opId} className="stage-chip" data-stage-chip="" style={{ "--stage-land": `${landing.current!.ms}ms` } as CSSProperties}>
            {landingWords(state)}
          </span>
        ) : null}
        {undoable ? (
          <button type="button" className="stage-btn" data-stage="undo" onClick={() => send({ kind: "undo", target: state.last!.opId })}>
            Undo
          </button>
        ) : null}
        {noteLine}
      </div>
    ) : null;
  const corners = text && song ? text : null;

  return (
    <>
      {corners ? <GigCorners text={corners} scrolling={!!scroll?.on} /> : null}
      <StageBar set={steps} canMove={canMove} scroll={scroll} note={status} marks={{ "data-stage-bar": "", "data-stage-corners": corners ? "" : undefined }} />
    </>
  );
}
