import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { bandSong, type BandPlay } from "./band-setlist-view";
import { GigCorners, type TextSteps } from "./gig-corners";
import type { GigPack } from "./gig-pack";
import type { GigPosition } from "./gig-position";
import { latest, position, type GigState, type Refusal, type SongKey, type UserId } from "./gig-state";
import { mayTakeOver, type LeaderHeard, type LiveGig, type OpBody } from "./gig-live-model";
import { useEscape, useScrollSpeed } from "./hooks";
import { displayKeyLabel } from "./music";
import { bandLiveHref, type Route } from "./route";
import { setlistSong } from "./setlist-band-songs";
import { tempoText } from "./storage";
import type { Library, Song } from "./types";
import "./stage.css";

/** The set a stage route runs: how many songs, which one is up and its song, and how to move. `caption` is the bar's own words on `#/live`. A gig's set also names its songs, for the leader's Order list. */
export type StageSet = { count: number; index: number; song: Song | undefined; go: (index: number) => void; caption: string | null; titles?: Record<SongKey, string> };

/**
 * The set behind each stage route, or null when the route has none to run: a setlist not in the library, a band setlist
 * this phone has not opened, or a gig with no pack on this phone. An empty setlist is a set with no songs. The gig view
 * itself has no song up; the gig-mode sheet has the one at the position. An own setlist plays a band song it names
 * from `held`, the band songs this phone holds.
 */
export function stageSetOf(route: Route, library: Library, play: BandPlay, pack: GigPack | null | undefined, position: GigPosition, held: Song[] = []): StageSet | null {
  if (route.name === "live") {
    const setlist = library.setlists.find((set) => set.id === route.setlistId);
    if (!setlist) return null;
    const count = setlist.songRefs.length;
    const index = Math.min(Math.max(route.index, 0), Math.max(count - 1, 0));
    const song = count > 0 ? setlistSong(library.songs, held, setlist.songRefs[index]) : undefined;
    return { count, index, song, go: (next) => (window.location.hash = `#/live/${route.setlistId}/${next}`), caption: `${setlist.name} · ${index + 1}/${count}` };
  }
  if (route.name === "band-live") {
    if (!play.setlist) return null;
    const count = play.setlist.songIds.length;
    return { count, index: play.index, song: play.song, go: (next) => (window.location.hash = bandLiveHref(route.bandId, route.setlistId, next)), caption: `${play.setlist.name} · ${play.index + 1}/${count}` };
  }
  if (route.name === "gig" && pack) {
    const item = route.index === null ? undefined : pack.songs[position.index];
    const titles = Object.fromEntries(pack.songs.map((each) => [each.songId, each.song.title]));
    return { count: pack.songs.length, index: position.index, song: item && bandSong(route.bandId, item.songId, item.song), go: position.goTo, caption: null, titles };
  }
  return null;
}

/** Below 390 px a gig sheet's title is the count alone ("10/12"), so it stays whole beside the door (CoS, 2026-11-29). */
const NARROW = "(max-width: 389px)";
const narrowQuery = () => (typeof matchMedia === "function" ? matchMedia(NARROW) : null);
const watchNarrow = (changed: () => void) => {
  const query = narrowQuery();
  query?.addEventListener?.("change", changed);
  return () => query?.removeEventListener?.("change", changed);
};
const isNarrow = () => narrowQuery()?.matches ?? false;

/** A key label with a long caveat is cut here, so a gig sheet's top bar keeps room for the BPM after it. */
const TITLE_KEY_CHARS = 18;
const titleKey = (label: string) => (label.length > TITLE_KEY_CHARS ? `${label.slice(0, TITLE_KEY_CHARS - 1).trimEnd()}…` : label);

/**
 * A gig sheet's top bar: the title, which is the place in the set with the key and BPM, or the count alone below 390 px,
 * and the key and BPM again on a line of their own, for a phone too narrow to hold them beside the buttons. Null with no gig song up.
 */
export function useGigTitle(set: StageSet | null, song: Song | null | undefined, semitones: number | undefined): { title: string; keyLine: ReactNode } | null {
  const narrow = useSyncExternalStore(watchNarrow, isNarrow, () => false);
  if (!set || !song || semitones === undefined) return null;
  const keyAndBpm = `${titleKey(displayKeyLabel(song, semitones))} · ${tempoText(song.tempo)}`;
  return {
    title: narrow ? `${set.index + 1}/${set.count}` : `${set.index + 1} of ${set.count} · ${keyAndBpm}`,
    keyLine: <p className="gig-key-line" aria-hidden={!narrow}>{keyAndBpm}</p>,
  };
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
/** check:scroll-sync (part 2) counts a gap over 50 ms as a stall: a hiccup, not the phone's frame rate, so it never counts here. */
const STALL_MS = 50;
const SLOW_FRAME_MS = 20;
const FRAMES_KEPT = 30;
const FRAMES_NEEDED = 20;

/** A finger that travels this far up or down the handle opens or closes the drawer; less is a tap. */
const SWIPE_PX = 24;

const HOLD_HINT = "Hold to move the band";
const UNLOCK_HINT = "Hold to unlock";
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
/** "VERSE 1 (bass walk: Am - D)" and "CHORUS — repeat" are "VERSE 1" and "CHORUS" on a chip. */
const chipLabel = (heading: string) => heading.split(/\s+[(—–]/)[0].trim() || heading;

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

/** The drawer's up or down chevron, drawn like the handle's and the Order and Lock icons. */
const chevron = (way: "up" | "down") => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={way === "up" ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

type HoldState = { startedAt: number | null; armed: boolean };
type Held = HoldState & { fire: () => void };
type Note = { words: string; until: number };
type Panel = "menu" | "hand-off" | "backup" | "order" | null;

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

function InGig({ gig, set, canMove, scroll, bpm, song, text }: BarProps & { gig: GigStage }) {
  const { session, me, names } = gig;
  const view = session.view();
  const state = view.state!;
  const leading = view.leading && state.leader === me && state.status === "live";
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [lowPower, setLowPower] = useState(false);
  const [holding, setHolding] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  // The leader's drawer: closed until the leader opens it, and Lock keeps only the click's own controls in it.
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [draft, setDraft] = useState<SongKey[] | null>(null);
  const swipe = useRef<{ y: number; swiped: boolean } | null>(null);
  const holds = useRef(new Map<string, Held>());
  const note = useRef<Note | null>(null);
  const moved = useRef<{ opId: string; until: number } | null>(null);
  const landing = useRef<{ opId: string; ms: number } | null>(null);

  const say = (words: string) => {
    note.current = { words, until: performance.now() + NOTE_MS };
    redraw();
  };
  const close = useCallback(() => {
    setPanel(null);
    setDraft(null);
  }, []);
  // The drawer, its Lock and an open panel belong to one stretch of leading. Losing the lead or winning it starts them
  // closed, here in the render, so a follower never sees the leader's Order list for even a frame.
  const [ledHere, setLedHere] = useState(leading);
  if (ledHere !== leading) {
    setLedHere(leading);
    setOpen(false);
    setLocked(false);
    close();
  }
  // Escape closes a panel and the drawer with it.
  const shut = useCallback(() => {
    close();
    setOpen(false);
  }, [close]);
  useEscape(shut);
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
  function hold(id: string, fire: () => void, attrs: Record<string, string>, extra: { hint?: string; className?: string } = {}) {
    const end = (released: boolean) => {
      const held = holds.current.get(id);
      holds.current.delete(id);
      setHolding((current) => (current === id ? null : current));
      if (released && held?.armed) say(extra.hint ?? HOLD_HINT);
    };
    return {
      type: "button" as const,
      className: `stage-btn stage-hold${holding === id ? " is-holding" : ""}${extra.className ? ` ${extra.className}` : ""}`,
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
  /** A change that moves the band, through `send`; one that made a new move gets Undo until it lands. */
  function act(body: OpBody): boolean {
    const before = fresh()?.last?.opId;
    if (!send(body)) return false;
    const last = fresh()?.last;
    if (last && last.opId !== before) moved.current = { opId: last.opId, until: performance.now() + UNDO_MS };
    redraw();
    return true;
  }
  const nameOf = (id: UserId) => names[id] ?? "A bandmate";
  const band = session.bandNow();
  const pending = !!state.last && band !== null && band < state.last.at;
  const undoable = pending && moved.current?.opId === state.last!.opId && performance.now() < moved.current.until;
  if (pending && landing.current?.opId !== state.last!.opId) landing.current = { opId: state.last!.opId, ms: Math.max(0, state.last!.at - band!) };
  const words = note.current?.words ?? (leading && !view.signal ? NOT_REACHING : lowPower ? LOW_POWER : null);
  const roles = stageMenu(state, me, view.heard);
  const where = band === null ? null : position(state, band);
  const ringTime = { "--stage-hold": `${HOLD_MS}ms` } as CSSProperties;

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
    order: (
      <div className="stage-panel" data-stage-order="">
        <div className="stage-panel-head">
          <p className="stage-panel-title">Tonight's order</p>
          <button type="button" className="stage-btn" data-stage="cancel" onClick={close}>
            Close
          </button>
          <button type="button" className="stage-btn is-primary" data-stage="done" onClick={() => draft && (draft.join() === latest(state.order).join() || act({ kind: "reorder", order: draft })) && close()}>
            Done
          </button>
        </div>
        <ol className="stage-order">
          {(draft ?? []).map((key, i, list) => {
            const title = set.titles?.[key] ?? "Song";
            const move = (to: number) => setDraft((rows) => (rows ? rows.map((each, j) => (j === i ? rows[to] : j === to ? key : each)) : rows));
            return (
              <li key={key} data-song={key}>
                <span className="stage-order-title">{title}</span>
                {key === where?.song.key ? <span className="stage-order-now">Now</span> : null}
                <button type="button" className="stage-btn drawer-icon" data-stage-move="up" aria-label={`Move ${title} up`} disabled={i === 0} onClick={() => move(i - 1)}>
                  {chevron("up")}
                </button>
                <button type="button" className="stage-btn drawer-icon" data-stage-move="down" aria-label={`Move ${title} down`} disabled={i === list.length - 1} onClick={() => move(i + 1)}>
                  {chevron("down")}
                </button>
              </li>
            );
          })}
        </ol>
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
          <div className="stage-roles" style={ringTime}>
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
    if (!key || !act({ kind: "goTo", key })) redraw();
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
        {undoable && !locked ? (
          <button type="button" className="stage-btn" data-stage="undo" onClick={() => send({ kind: "undo", target: state.last!.opId })}>
            Undo
          </button>
        ) : null}
        {noteLine}
      </div>
    ) : null;
  const corners = text && song ? text : null;

  // The drawer's controls, each one op through `send`, as C22 had them on the stage.
  const grid = latest(state.click);
  const tempo = grid?.bpm ?? bpm;
  const retempo = (step: 1 | -1) => () => {
    const running = fresh() && latest(fresh()!.click);
    if (running) act({ kind: "tempo", bpm: running.bpm + step });
    else say(MESSAGES["not-running"]);
  };
  const countIn = () => {
    const at = (fresh() && latest(fresh()!.click))?.bpm ?? bpm;
    if (at) act({ kind: "countIn", bpm: at, beatsPerBar: parseInt(song?.timeSignature ?? "", 10) || 4, bars: 1, version: null, rate: 1 });
  };
  const click = (
    <div className="drawer-row drawer-click">
      {tempo ? <button {...hold("count-in", countIn, { "data-stage": "count-in" })}>Count in</button> : null}
      <button {...hold("stop", () => act({ kind: "stop" }), { "data-stage": "stop" })}>Stop</button>
      {locked ? (
        <button {...hold("unlock", () => setLocked(false), { "data-stage": "unlock" }, { hint: UNLOCK_HINT })}>Hold to unlock</button>
      ) : (
        <span className="drawer-tempo" role="group" aria-label="Tempo">
          <button {...hold("slower", retempo(-1), { "data-stage": "slower", "aria-label": "Slower" })}>−</button>
          <span className="drawer-bpm">
            <span data-stage-bpm="">{tempo ?? "–"}</span> bpm
          </span>
          <button {...hold("faster", retempo(1), { "data-stage": "faster", "aria-label": "Faster" })}>+</button>
        </span>
      )}
    </div>
  );
  const sections =
    locked || !song?.body.length ? null : (
      <div className="drawer-row drawer-sections" role="group" aria-label="Sections">
        {song.body.map((section, i) => (
          <button key={i} {...hold(`section-${i}`, () => act({ kind: "section", index: i }), { "data-stage-section": String(i), "aria-pressed": String(where?.section === i) })}>
            {chipLabel(section.heading)}
          </button>
        ))}
      </div>
    );
  const tools = open && !locked;
  // A finger that slides up the handle opens the drawer and one that slides down closes it; a tap, or Enter, toggles it.
  const handle = (
    <button
      type="button"
      className="stage-handle"
      data-stage-handle=""
      aria-label="Stage controls"
      aria-expanded={open}
      aria-controls="stage-drawer-body"
      onPointerDown={(event) => {
        swipe.current = { y: event.clientY, swiped: false };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={(event) => {
        const now = swipe.current;
        if (!now || now.swiped || Math.abs(event.clientY - now.y) < SWIPE_PX) return;
        now.swiped = true;
        setOpen(event.clientY < now.y);
        if (event.clientY > now.y) close();
      }}
      onClick={() => {
        const swiped = swipe.current?.swiped;
        swipe.current = null;
        if (swiped) return;
        if (open) close();
        setOpen(!open);
      }}
    >
      <span className="stage-handle-mark">{chevron("up")}</span>
    </button>
  );
  const drawer = (
    <div className="stage-drawer" data-open={open ? "" : undefined} style={ringTime}>
      <div className="stage-drawer-sheet" data-stage-drawer="">
        {/* Open, the chip, Undo and a note float just above the drawer instead of growing the bar under it, so nothing a
            held finger is on moves when they come and go. */}
        {open && status ? <div className="stage-drawer-status">{status}</div> : null}
        <div className="stage-drawer-head">
          <span className="drawer-tools">
            {tools ? (
              <>
                <button type="button" className="stage-btn drawer-icon" data-stage="edit-order" aria-label="Edit order" aria-pressed={panel === "order"} onClick={() => (panel === "order" ? close() : (setDraft(latest(state.order)), setPanel("order")))}>
                  <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                    <path d="M2 4h7M2 8h7M2 12h7M12.5 2.5v11M10.5 4.5l2-2 2 2M10.5 11.5l2 2 2-2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
                <button type="button" className="stage-btn drawer-icon" data-stage="lock" aria-label="Stage lock" onClick={() => (close(), setLocked(true))}>
                  <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                    <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v7h-9z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </>
            ) : null}
          </span>
          {handle}
          <span className="drawer-tools drawer-tools-end">
            {tools ? (
              <button type="button" className="stage-btn drawer-icon" data-stage="more" aria-label="More gig controls" aria-pressed={panel === "menu" || panel === "hand-off" || panel === "backup"} onClick={() => setPanel((now) => (now ? null : "menu"))}>
                <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                  <path d="M3 8h.01M8 8h.01M13 8h.01" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                </svg>
              </button>
            ) : null}
          </span>
        </div>
        {open ? (
          <div className="stage-drawer-body" id="stage-drawer-body" data-stage-drawer-body="">
            {panel && !locked ? panels[panel] : (
              <>
                {sections}
                {click}
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      {/* Open, the drawer covers the corner pairs where they stand, so they leave the tab order until it closes. */}
      <div className="stage-corners-slot" inert={open}>
        {corners ? <GigCorners text={corners} scrolling={!!scroll?.on} /> : null}
      </div>
      {drawer}
      <StageBar set={steps} canMove={canMove} scroll={scroll} note={open ? null : status} marks={{ "data-stage-bar": "", "data-stage-corners": corners ? "" : undefined }} />
    </>
  );
}
