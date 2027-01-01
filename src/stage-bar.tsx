import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { bandSong, type BandPlay } from "./band-play";
import { GigCorners, type TextSteps } from "./gig-corners";
import type { GigPack } from "./gig-pack";
import type { GigPosition } from "./gig-position";
import { latest, position, semitonesOf, type GigState, type Refusal, type SongKey, type UserId } from "./gig-state";
import { countInAt, useStageLive, type StageLive } from "./gig-live";
import { mayTakeOver, type LeaderHeard, type LiveGig, type OpBody } from "./gig-live-model";
import { placeOnScreen, shared, shownRate, useEscape } from "./hooks";
import { useLiveTempoSave } from "./live-tempo-save";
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

/** The key's whole name without the caveat its label may go on to, which the sheet has: "F# minor (capo 2)" is F# minor here. Empty for a song with no key. */
const titleKey = (song: Song, semitones: number) => {
  const label = displayKeyLabel(song, semitones);
  return label && (label.match(/^[A-G][#b]? (?:major|minor|[a-z]{1,10}(?= \(|$))/i)?.[0] ?? `${song.keyRoot} ${song.keyMode}`);
};

/** The key in the title. A narrower title leaves out what is in `title-wide`, so Bb minor is Bbm there and Bb major is Bb. */
function TitleKey({ name }: { name: string }) {
  const [root, mode] = name.split(" ");
  const wide = (words: string) => <span className="title-wide">{words}</span>;
  return <span className="title-key">{mode === "minor" ? <>{root}{wide(" ")}m{wide("inor")}</> : mode === "major" ? <>{root}{wide(" major")}</> : name}</span>;
}

/**
 * A gig sheet's top bar: the title, which is the place in the set with the key and BPM, or the count alone below 390 px,
 * and the key and BPM again on a line of their own, for a phone too narrow to hold them in full beside the buttons. In a live gig
 * the metronome icon and the leader's key button come with it. Null with no gig song up.
 */
export function useGigTitle(set: StageSet | null, song: Song | null | undefined, semitones: number | undefined): { title: ReactNode; keyLine: ReactNode } | null {
  const narrow = useSyncExternalStore(watchNarrow, isNarrow, () => false);
  const locked = keyStep.use() === "locked";
  if (!set || !song || semitones === undefined) return null;
  const key = titleKey(song, semitones), bpm = tempoText(song.tempo);
  return {
    title: narrow ? `${set.index + 1}/${set.count}` : <>{`${set.index + 1} of ${set.count}${key && " · "}`}{key && <TitleKey name={key} />}<span className="title-bpm"> · {bpm}</span></>,
    keyLine: (
      <div className="gig-key-row">
        <GigKey key={song.id} label={song.keyLabel && displayKeyLabel(song, semitones)} />
        <p className="gig-key-line" onClick={locked ? ignore : undefined}>{`${key} · ${bpm}`}</p>
        <GigIcon song={song} />
      </div>
    ),
  };
}

export type KeyStep = (by: 1 | -1) => void;
/** Moves the band's key for the song it plays, one step at a time. "locked" while the leader's stage is, and null on a phone that doesn't lead or has no song up. */
const keyStep = shared<KeyStep | "locked" | null>(null);
/** A browser gives a tap on plain words to the nearest control. On a locked stage the key's name takes its own, so it never lands on the Chord view switch. */
const ignore = () => {};

/** The leader's key button (live-key-control.tsx), while this phone may change the key. A song whose key is unknown has no `label`. */
function GigKey({ label }: { label: string }) {
  const [parts] = useLiveParts();
  const step = keyStep.use();
  return parts && typeof step === "function" && label ? <parts.LiveKeyControl label={label} step={step} /> : null;
}

/** The metronome icon of a live gig (live-session-menu.tsx), once its script is here. */
function GigIcon({ song }: { song: Song }) {
  const [parts] = useLiveParts();
  return parts && <parts.GigMetronome song={song} />;
}

/**
 * The stage bar at the bottom of the screen: Prev and Next at the stage touch size, with the Scroll pill between them on
 * a sheet. Prev and Next are for whoever may move the set; a member's bar keeps only Scroll. The phone that leads a live
 * gig gets this same bar, with `note`, a one-line row on top while it has something to say, and `marks` on the bar.
 * `more` takes Next's place on a phone that follows a live gig.
 */
export function StageBar({ set, canMove, scroll, note, marks, more = <span /> }: { set: StageSet; canMove: boolean; scroll?: { on: boolean; toggle: () => void }; note?: ReactNode; marks?: Record<string, string | undefined>; more?: ReactNode }) {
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
        more
      )}
    </nav>
  );
}

// ---------------------------------------------------------------- the gig's stage (PLAN.md 8.2 steps 11-16, 8.3)

/** A change that moves the band needs a half-second hold (PLAN.md 8.3 rule 1). The ring's CSS animation runs this long too. */
const HOLD_MS = 500;
/** Undo is offered this long after a band move, and only until the move lands, since a landed move can't be undone. A key change lands at once, so its Undo stays the whole time and sends the old key. */
const UNDO_MS = 5_000;
const NOTE_MS = 2_500;
/** check:scroll-sync (part 2) counts a gap over 50 ms as a stall: a hiccup, not the phone's frame rate, so it never counts here. */
const STALL_MS = 50;
/** A frame that takes longer than this is slow. A 48 Hz screen, at 20.8 ms a frame, is not. */
const SLOW_FRAME_MS = 25;
/** The slow-screen note comes, and goes, only after the frames have asked for it this long, so a short dip never flashes it. */
const SLOW_HOLD_MS = 5_000;
const FRAMES_KEPT = 30;
const FRAMES_NEEDED = 20;

/** A finger that travels this far up or down the handle opens or closes the drawer; less is a tap. */
const SWIPE_PX = 24;

const HOLD_HINT = "Hold to move the band";
const UNLOCK_HINT = "Hold to unlock";
const NOT_REACHING = "Your phone isn't reaching anyone";
const SLOW_SCREEN = "Screen is running slow · battery saver can cause this";

/** What the leader reads when the gig refuses a change. */
const MESSAGES: Record<Refusal, string> = {
  ended: "The gig has ended",
  repeat: "Already sent",
  "stale-epoch": "You're not leading now",
  "not-allowed": "You're not leading now",
  "same-target": "Already there",
  "unknown-song": "That song isn't in tonight's set",
  "changes-songs": "That order adds or drops a song",
  "out-of-range": "The key stops there",
  "not-running": "The click isn't running",
  "song-pending": "The next song is on its way",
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

/** Whether the slow-screen note is up, and the time since which the frames have said otherwise, null while they agree. */
type SlowScreen = { shown: boolean; since: number | null };
/** The slow-screen note at `now`, from the median frame gap, null until there are enough frames to tell. */
function slowScreen(was: SlowScreen, gap: number | null, now: number): SlowScreen {
  const slow = gap !== null && gap > SLOW_FRAME_MS;
  if (slow === was.shown) return was.since === null ? was : { shown: slow, since: null };
  if (was.since === null) return { shown: was.shown, since: now };
  return now - was.since < SLOW_HOLD_MS ? was : { shown: slow, since: null };
}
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

/** The up or down chevron, drawn like the handle's and the Order and Lock icons. */
export const chevron = (way: "up" | "down") => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d={way === "up" ? "M4 10l4-4 4 4" : "M4 6l4 4 4-4"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

type HoldState = { startedAt: number | null; armed: boolean };
type Held = HoldState & { fire: () => void };
type Note = { words: string; until: number };
export type Panel = "menu" | "hand-off" | "backup" | "order";
/** The props of a control that acts only after a half-second hold. */
export type Hold = (id: string, fire: () => void, attrs: Record<string, string>, extra?: { hint?: string; className?: string }) => ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * The panels (live-session-menu.tsx) load as their own script, so the main script keeps its size. A phone in a live
 * gig asks for them as the bar mounts, so ••• opens with no signal; a load that failed is tried again on each open. The
 * top bar's metronome icon, the exit's question (live-exit.tsx) and the leader's key button come with them.
 */
let parts: (typeof import("./live-session-menu") & typeof import("./live-key-control")) | null = null;
export function useLiveParts() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const load = () => void Promise.all([import("./live-session-menu"), import("./live-key-control")]).then(([menu, key]) => (parts = { ...menu, ...key }), () => {}).then(redraw);
  useEffect(load, []);
  return [parts, load] as const;
}
export const NO_MENU = "Getting the menu. If it doesn't show, check your signal and open it again.";

/** The controls a phone in a live gig holds: the leader's slim bar, or for anyone else the Scroll bar with a •••. */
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
  const live = useStageLive();
  const stage = gig ?? live;
  const state = stage?.session.view().state;
  if (!stage || !state) return <StageBar set={bar.set} canMove={bar.canMove} scroll={bar.scroll} />;
  return <InGig key={`${stage.me}/${state.gigId}`} gig={stage} live={live} {...bar} />;
}

function InGig({ gig, live, set, canMove, scroll, bpm, song, text }: BarProps & { gig: GigStage; live: StageLive | null }) {
  const { session, me } = gig;
  const view = session.view();
  const state = view.state!;
  const leading = view.leading && state.leader === me && state.status === "live";
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [slow, setSlow] = useState(false);
  const [holding, setHolding] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  // The leader's drawer: closed until the leader opens it, and Lock keeps only the click's own controls in it.
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const swipe = useRef<{ y: number; swiped: boolean } | null>(null);
  const holds = useRef(new Map<string, Held>());
  const note = useRef<Note | null>(null);
  const moved = useRef<{ opId: string; until: number; back?: OpBody } | null>(null);
  /** Whether Undo is up for `last`: until it lands, or for its whole time when `back` is the change that takes it back. */
  const offersUndo = (last: GigState["last"], pending: boolean) => !!last && moved.current?.opId === last.opId && (pending || !!moved.current.back) && performance.now() < moved.current.until;
  const landing = useRef<{ opId: string; ms: number } | null>(null);
  const more = useRef<HTMLButtonElement>(null);

  const say = (words: string) => {
    note.current = { words, until: performance.now() + NOTE_MS };
    redraw();
  };
  useLiveTempoSave(live, song, say);
  const close = useCallback(() => setPanel(null), []);
  // The drawer, its Lock and an open panel belong to one stretch of leading. Losing the lead or winning it starts them
  // closed, here in the render, so a follower never sees the leader's Order list for even a frame.
  const [ledHere, setLedHere] = useState(leading);
  if (ledHere !== leading) {
    setLedHere(leading);
    setOpen(false);
    setLocked(false);
    close();
  }
  const inMenu = panel !== null && panel !== "order";
  /** Closes the ••• menu and gives focus back to its button. */
  const closeMenu = useCallback(() => {
    close();
    more.current?.focus({ preventScroll: true });
  }, [close]);
  // Escape closes the ••• menu, or else the drawer and the Order list in it.
  const shut = useCallback(() => {
    if (inMenu) return closeMenu();
    close();
    setOpen(false);
  }, [inMenu, close, closeMenu]);
  useEscape(shut);
  const [parts, load] = useLiveParts();
  const toggleMenu = () => {
    if (panel) return close();
    setPanel("menu");
    if (!parts) load();
  };

  // One frame loop for the stage: it fires a hold that has lasted, measures the frame rate, turns the chart when the band's
  // section lands, and redraws only when the chip, Undo or a note comes or goes.
  useEffect(() => {
    let raf = 0;
    let last = -1;
    let shown = "";
    let turned = "";
    const gaps: number[] = [];
    // The time the counted frames took. A stall, or a while in the background, adds nothing to it.
    let counted = 0;
    let screen: SlowScreen = { shown: false, since: null };
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      if (last >= 0 && t - last <= STALL_MS) {
        counted += t - last;
        gaps.push(t - last);
        if (gaps.length > FRAMES_KEPT) gaps.shift();
      }
      last = t;
      screen = slowScreen(screen, gaps.length >= FRAMES_NEEDED ? median(gaps) : null, counted);
      setSlow(screen.shown);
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
      const undo = offersUndo(s.last, pending !== "") ? "undo" : "";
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
  const hold: Hold = (id, fire, attrs, extra = {}) => {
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
  };

  const fresh = () => session.view().state;
  /** A change that moves the band, through `send`; one that made a new move gets Undo, by `back` if it has one. */
  function act(body: OpBody, back?: OpBody): boolean {
    const before = fresh()?.last?.opId;
    if (!send(body)) return false;
    const last = fresh()?.last;
    if (last && last.opId !== before) moved.current = { opId: last.opId, until: performance.now() + UNDO_MS, back };
    redraw();
    return true;
  }
  /** One step from the key every phone shows `song` in. */
  function rekey(song: SongKey, step: 1 | -1) {
    const held = fresh();
    if (!held) return;
    const semitones = semitonesOf(held, song);
    act({ kind: "key", song, semitones: semitones + step }, { kind: "key", song, semitones });
  }
  const band = session.bandNow();
  const pending = !!state.last && band !== null && band < state.last.at;
  const undoable = !locked && offersUndo(state.last, pending);
  if (pending && landing.current?.opId !== state.last!.opId) landing.current = { opId: state.last!.opId, ms: Math.max(0, state.last!.at - band!) };
  const words = note.current?.words ?? (leading && !view.signal ? NOT_REACHING : slow ? SLOW_SCREEN : null);
  const roles = stageMenu(state, me, view.heard);
  const where = band === null ? null : position(state, band);
  const playing = where?.song.key;
  const keyed = leading && song && playing ? playing : null;
  useEffect(() => {
    if (!keyed) return;
    keyStep.set(locked ? "locked" : (by) => rekey(keyed, by));
    return () => keyStep.set(null);
  }, [session, keyed, locked]);
  const ringTime = { "--stage-hold": `${HOLD_MS}ms` } as CSSProperties;

  const shown = !panel ? null : live && parts ? (
    <parts.SessionMenu live={live} state={state} roles={roles} panel={panel} show={setPanel} hold={hold} send={send} act={act} say={say} close={inMenu ? closeMenu : close} titles={set.titles} playing={where?.song.key} />
  ) : (
    <p className="stage-note" role="status">
      {NO_MENU}
    </p>
  );

  // A key change leaves the scroll running, and a line more on the bar would shorten the sheet and make it jump, so its chip and Undo float.
  const floats = open || !!state.last?.key.startsWith('{"kind":"key"');
  const noteAlone = (floats && !open) || (!pending && !undoable);
  const noteLine = words ? (
    // The slow-screen words are longer than a narrow phone is wide, so they take a second line there, unless the chip and Undo share the row.
    <p className="stage-note" role="status" data-stage-note="" style={words === SLOW_SCREEN && noteAlone ? { whiteSpace: "normal", textWrap: "balance" } : undefined}>
      {words}
    </p>
  ) : null;

  if (!leading) {
    return (
      <>
        {shown || words ? (
          <div className="stage-roles" style={ringTime}>
            {shown}
            {noteLine}
          </div>
        ) : null}
        <StageBar
          set={set}
          canMove={canMove}
          scroll={scroll}
          // A guest is sent no roster and no asks, and Leave is on the top bar, so a guest's ••• would open on nothing.
          more={
            (state.lineup.includes(me) || roles.changeBackup) && (
              <button ref={more} type="button" className="stage-btn stage-more" data-stage="more" aria-label="More gig controls" aria-expanded={inMenu} onClick={toggleMenu}>
                •••
              </button>
            )
          }
        />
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
  // The pill itself shows the scroll's changes, so they add no line, which would move the speed steps under the finger.
  const showsLanding = pending && !state.last!.key.startsWith('{"kind":"scroll');
  const change =
    showsLanding || undoable ? (
      <>
        {showsLanding ? (
          <span key={state.last!.opId} className="stage-chip" data-stage-chip="" style={{ "--stage-land": `${landing.current!.ms}ms` } as CSSProperties}>
            {landingWords(state)}
          </span>
        ) : null}
        {undoable ? (
          <button type="button" className="stage-btn" data-stage="undo" onClick={() => send(moved.current?.back ?? { kind: "undo", target: state.last!.opId })}>
            Undo
          </button>
        ) : null}
      </>
    ) : null;
  const line = (what: ReactNode, note: ReactNode) => (what || note ? <div className="stage-now" data-stage-now="">{what}{note}</div> : null);
  const floating = floats ? line(change, open ? noteLine : null) : null;
  const corners = text && song ? text : null;

  // The drawer's controls, each one op through `send`, as C22 had them on the stage.
  const grid = latest(state.click);
  const tempo = grid?.bpm ?? bpm;
  const retempo = (step: 1 | -1) => () => {
    const running = fresh() && latest(fresh()!.click);
    if (running) act({ kind: "tempo", bpm: running.bpm + step });
    else say(MESSAGES["not-running"]);
  };
  // The leader's Scroll pill is the band's: it starts every phone from the place on this screen, and stops every phone.
  const bandPill = scroll && {
    on: latest(state.scroll) !== null,
    toggle: () => {
      const held = fresh();
      if (!held) return;
      if (latest(held.scroll)) return void send({ kind: "scrollStop" });
      const nextUp = held.current[held.current.length - 1].at > (session.bandNow() ?? 0);
      send({ kind: "scrollStart", version: null, rate: shownRate(), fromSec: nextUp ? 0 : placeOnScreen() });
    },
  };
  const countIn = () => {
    const at = (fresh() && latest(fresh()!.click))?.bpm ?? bpm;
    if (at) act(countInAt(song, at));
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
      {!locked && song && playing ? (
        <span className="drawer-tempo" role="group" aria-label="Key">
          <button {...hold("key-down", () => rekey(playing, -1), { "data-stage": "key-down", "aria-label": "Key down" })}>−</button>
          <span data-stage-key="">
            {titleKey(song, semitonesOf(state, playing))}
          </span>
          <button {...hold("key-up", () => rekey(playing, 1), { "data-stage": "key-up", "aria-label": "Key up" })}>+</button>
        </span>
      ) : null}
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
            held finger is on moves when they come and go. Closed, a key change's chip and Undo float there too. */}
        {floating ? <div className="stage-drawer-status">{floating}</div> : null}
        <div className="stage-drawer-head">
          <span className="drawer-tools">
            {tools ? (
              <>
                <button type="button" className="stage-btn drawer-icon" data-stage="edit-order" aria-label="Edit order" aria-pressed={panel === "order"} onClick={() => (panel === "order" ? close() : setPanel("order"))}>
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
              <button ref={more} type="button" className="stage-btn drawer-icon" data-stage="more" aria-label="More gig controls" aria-pressed={inMenu} onClick={toggleMenu}>
                <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
                  <path d="M3 8h.01M8 8h.01M13 8h.01" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                </svg>
              </button>
            ) : null}
          </span>
        </div>
        {open ? (
          <div className="stage-drawer-body" id="stage-drawer-body" data-stage-drawer-body="">
            {shown && !locked ? shown : (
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
      <StageBar set={steps} canMove={canMove} scroll={bandPill} note={open ? null : line(floats ? null : change, noteLine)} marks={{ "data-stage-bar": "", "data-stage-corners": corners ? "" : undefined }} />
    </>
  );
}
