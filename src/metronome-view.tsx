import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import type { Grid } from "./band-time";
import type { Battery } from "./battery";
import {
  highLatencyOutput,
  secondsSinceHeardClick,
  setMetronomeBpm,
  setMetronomeSound,
  startMetronome,
  stopMetronome,
  unlockAudioOnTap,
  whenAudioRuns,
} from "./metronome-audio";
import {
  METRONOME_MAX,
  METRONOME_MIN,
  SYNC_OFFSET_MAX_MS,
  SYNC_OFFSET_MIN_MS,
  SYNC_OFFSET_STEP_MS,
  beatDotState,
  clampMetronomeBpm,
  clampSyncOffsetMs,
  clickOf,
  initialMetronomeBpm,
  modeOf,
  nextMode,
  nextSheetMode,
  parseMetronomePrefs,
  openingMode,
  type ClickPrefs,
  type MetronomeMode,
  type MetronomePrefs,
} from "./metronome";
import { parseHash, screenHash } from "./route";
import { METRONOME_ARM, METRONOME_BODY, StepIcon } from "./settings-rows";
import { SIGNED_IN_KEY, loadBandOff, loadMetronomePrefs, readRaw, saveBandOff, saveMetronomePrefs } from "./storage";
import "./metronome.css";

const onHashChange = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
/** With no page address (a sheet rendered outside the app's page) there is no gig stage. */
const onGigStage = () => parseHash(screenHash(window.location?.hash ?? "")).name === "gig";
/** Whose on or off choice this is: the account signed in on this phone, "" for signed out. */
const musician = () => readRaw(SIGNED_IN_KEY) ?? "";

/**
 * Performance tempo for the current song. A song change restores song.tempo
 * (or leaves the metronome unset when that tempo is null). Nothing here is
 * written back to the song, and nothing here feeds auto-scroll. With `held`,
 * the bpm is the song's draft (`src/song-version.ts`) instead.
 *
 * The musician's last tap on the icon holds from song to song: on, the next song runs at its own tempo,
 * and a song with no tempo waits at off and starts once it has one. That choice is kept until a reload and never stored.
 * Settings' Metronome sound and Beat dot are the stored defaults, and a change to one moves a running sheet at once. The
 * beat pill's tap saves its mode as those two, so they are the last mode the icon turns back on at (metronome-toggle). On
 * the gig stage the band runs the click, so a tap there never starts or stops this phone's clock: the beat pill moves and
 * saves the defaults, and the icon turns the band's click off and back on for this phone, stored for each musician.
 * With Start with each song on, a song opens in the mode the two defaults give, once the audio clock runs; until a tap
 * lets the browser sound, it waits at off, and starts when the clock turns running if it is still in view at off. The
 * gig stage and a metronome with no song id never start by themselves.
 */
export function useMetronome(songId: number | null, tempo: number | null, held?: { bpm: number | null; setBpm: (bpm: number | null) => void }) {
  const own = useState<number | null>(() => initialMetronomeBpm(tempo));
  const [bpm, setBpmState] = held ? [held.bpm, held.setBpm] : own;
  const [sheetMode, setSheetMode] = useState<MetronomeMode>("off");
  const [boundId, setBoundId] = useState<number | null>(songId);
  const [prefs, setPrefsState] = useState(() => parseMetronomePrefs(loadMetronomePrefs()));
  const onStage = useSyncExternalStore(onHashChange, onGigStage, () => false);
  /** The musician on the gig stage, and whether their last tap on the icon there turned the band's click off on this phone. */
  const [stage, setStage] = useState<{ of: string | null; bandOff: boolean }>({ of: null, bandOff: false });
  const stageOf = onStage ? musician() : null;
  if (stage.of !== stageOf) setStage({ of: stageOf, bandOff: stageOf !== null && loadBandOff(stageOf) });
  const { bandOff } = stage;
  /** The musician whose last tap on a sheet's icon was on. */
  const turnedOn = useRef<string | null>(null);
  const bpmRef = useRef(bpm);
  const modeRef = useRef(sheetMode);
  const prefsRef = useRef(prefs);
  bpmRef.current = bpm;
  modeRef.current = sheetMode;
  prefsRef.current = prefs;

  if (songId !== boundId) {
    const next = held ? held.bpm : initialMetronomeBpm(tempo);
    bpmRef.current = next;
    modeRef.current = "off";
    setBoundId(songId);
    if (!held) setBpmState(next);
    setSheetMode("off");
  }

  const playing = sheetMode !== "off";
  const mode = !onStage ? sheetMode : bandOff ? "off" : modeOf(prefs);
  const click = clickOf(mode);
  /** The band's click plays through the same audio as this sheet's, so with the sheet's clock stopped it follows the default. */
  const audible = sheetMode === "off" && !bandOff ? prefs.sound : click.sound;
  const unset = bpm == null;

  useEffect(() => {
    if (bpm != null) setMetronomeBpm(bpm);
  }, [bpm]);

  useEffect(() => setMetronomeSound(audible), [audible]);

  useEffect(() => {
    if (!playing || bpm == null) {
      // On the gig stage the audio is the band's click, which runs on through a song change.
      if (!onGigStage()) stopMetronome();
      return;
    }
    startMetronome(bpmRef.current ?? bpm, stop);
    return () => stopMetronome();
  }, [playing, songId, unset]);

  useEffect(() => {
    const opening = () => openingMode(prefsRef.current, initialMetronomeBpm(tempo) != null && bpmRef.current != null, songId != null && !onGigStage());
    if (opening() === "off" || modeRef.current !== "off") return;
    return whenAudioRuns(() => {
      const mode = opening();
      if (mode !== "off" && modeRef.current === "off") toMode(mode);
    });
  }, [songId]);

  useEffect(() => {
    const waits = () => turnedOn.current === musician() && modeRef.current === "off" && songId != null && bpmRef.current != null && !onGigStage();
    if (!waits()) return;
    return whenAudioRuns(() => {
      if (waits()) toMode(startMode());
    });
  }, [songId, unset, onStage]);

  // On the gig stage the band's click starts with no tap here, so any tap lets this phone sound it.
  const tapped = prefs.startWithSong || onStage;
  useEffect(() => (tapped ? unlockAudioOnTap() : undefined), [tapped]);

  const setBpm = (next: number | null) => {
    if (next == null) {
      bpmRef.current = null;
      modeRef.current = "off";
      setBpmState(null);
      setSheetMode("off");
      return;
    }
    const clamped = clampMetronomeBpm(next);
    bpmRef.current = clamped;
    setBpmState(clamped);
  };

  const nudge = (delta: number) => {
    if (bpmRef.current == null) return;
    setBpm(bpmRef.current + delta);
  };

  const stop = () => {
    modeRef.current = "off";
    setSheetMode("off");
  };

  /** Runs inside the tap, so a phone's audio may resume. */
  const toMode = (next: MetronomeMode) => {
    const current = bpmRef.current;
    if (current == null && next !== "off") return;
    if (next === "off") turnedOn.current = null;
    const was = modeRef.current;
    modeRef.current = next;
    setSheetMode(next);
    setMetronomeSound(next === "off" ? prefsRef.current.sound : clickOf(next).sound);
    if (was === "off" && next !== "off" && current != null) startMetronome(current, stop);
  };

  /** Applies `patch` now and stores `saved`, by default every pref. */
  const setPrefs = (patch: Partial<MetronomePrefs>, saved: object = { ...prefsRef.current, ...patch }) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    setPrefsState(next);
    saveMetronomePrefs(saved);
    if (onGigStage() || modeRef.current === "off") return;
    const { sound, indicator } = { ...clickOf(modeRef.current), ...patch };
    toMode(modeOf({ sound, indicator }));
  };

  /**
   * One beat pill tap on a sheet: the next of sound only, sound and beat dot, beat dot only, never off, saved as
   * Settings' pair so the icon's next on starts there. setPrefs moves the running sheet to it without a restart. The pill
   * shows only while it runs; a tap that lands once it is off does nothing. Only the pair is written into the stored
   * object, so its other bytes, a field this build does not know included, stay as they were.
   */
  const sheetStep = () => {
    if (modeRef.current === "off") return;
    const pair = clickOf(nextSheetMode(modeRef.current));
    const stored = loadMetronomePrefs();
    const kept = stored !== null && typeof stored === "object" && !Array.isArray(stored) ? stored : prefsRef.current;
    setPrefs(pair, { ...kept, ...pair });
  };
  const step = () => (onGigStage() ? stageStep(state) : sheetStep());
  /** The last mode: the saved Metronome sound and Beat dot pair, which each pill tap saves, so Sound off stays silent; with both off it runs the beat dot, since off would not run. */
  const startMode = (): MetronomeMode => {
    const saved = modeOf(prefsRef.current);
    return saved === "off" ? "dot" : saved;
  };
  /** One tap on the metronome icon (COS-112): from off, the last mode; from any running state, off. */
  const toggle = () => {
    if (modeRef.current !== "off") return toMode("off");
    turnedOn.current = musician();
    toMode(startMode());
  };
  /** The same tap on the gig stage, for the band's click on this phone. No clock starts here. */
  const toggleBand = () => {
    const next = { of: musician(), bandOff: mode !== "off" };
    if (!next.bandOff) setPrefs(clickOf(startMode()));
    saveBandOff(next.of, next.bandOff);
    setStage(next);
  };

  const state: MetronomeState = { bpm, playing, setBpm, nudge, toggle, toggleBand, stop, prefs, setPrefs, mode, click, step };
  const [owner] = useState(() => ({}));
  useLayoutEffect(() => {
    if (songId != null) share({ owner, metronome: state, songTempo: tempo });
    else unshare(owner);
  });
  useLayoutEffect(() => () => unshare(owner), [owner]);
  return state;
}

export type MetronomeState = {
  bpm: number | null;
  /** This sheet's own clock runs: any mode but off. The band's click on the gig stage is not this. */
  playing: boolean;
  setBpm: (next: number | null) => void;
  nudge: (delta: number) => void;
  toggle: () => void;
  /** Turns the band's click off or back on for this phone alone, on the gig stage. */
  toggleBand: () => void;
  stop: () => void;
  prefs: MetronomePrefs;
  setPrefs: (patch: Partial<MetronomePrefs>) => void;
  /** What the icon and the beat pill show: the sheet's mode, or on the gig stage the saved defaults, and off once the icon turned the band's click off here. */
  mode: MetronomeMode;
  /** Whether a click sounds and the beat dot shows now. */
  click: ClickPrefs;
  /** One tap on the beat pill: on a sheet the next of sound only, sound and beat dot, beat dot only, saved; on the gig stage the next of the four. */
  step: () => void;
};

/** The one path a tap takes on the gig stage: the next of the four, saved as this phone's Sound and Beat dot. */
function stageStep({ prefs, setPrefs }: Pick<MetronomeState, "prefs" | "setPrefs">) {
  setPrefs(clickOf(nextMode(modeOf(prefs))));
}

/**
 * App runs the song's metronome and hands the song controls nothing of it, so the metronome icon and its sheet read it
 * here: the latest state and the song tempo the sheet's bpm field falls back to. Only a metronome bound to a song
 * shares itself; a band song opened from a gig plan search runs its own with no song id.
 */
type Shared = { owner: object; metronome: MetronomeState; songTempo: number | null };
let shared: Shared | null = null;
const sharedListeners = new Set<() => void>();
function share(next: Shared | null) {
  shared = next;
  for (const listener of sharedListeners) listener();
}
function unshare(owner: object) {
  if (shared?.owner === owner) share(null);
}
function onShared(listener: () => void) {
  sharedListeners.add(listener);
  return () => void sharedListeners.delete(listener);
}
const sharedNow = () => shared;
/** What the icon shows and does in a live gig, from stage-bar.tsx, in place of the song's own metronome. */
export const StageMetronome = createContext<Shared | null>(null);
export function useSharedMetronome() {
  const own = useSyncExternalStore(onShared, sharedNow, sharedNow);
  return useContext(StageMetronome) ?? own;
}

/** The shared click of the live gig on screen: the grid it runs on at a band time, null while it is stopped, and band time now. */
export type BandClick = { grid(t: number): Grid | null; now(): number | null };
let bandClick: BandClick | null = null;
const bandClickListeners = new Set<() => void>();
/** The live gig hands its click over while this phone follows it on its screen, and null when it leaves. */
export function shareBandClick(next: BandClick | null) {
  bandClick = next;
  for (const listener of bandClickListeners) listener();
}
function onBandClick(listener: () => void) {
  bandClickListeners.add(listener);
  return () => void bandClickListeners.delete(listener);
}
const bandClickNow = () => bandClick;

const gridNow = (band: BandClick) => {
  const t = band.now();
  return t === null ? null : band.grid(t);
};

/** Seconds since the band's last beat, read off band time alone, so the dot is right on a phone whose sound is off or still locked. */
function secondsSinceBandBeat(band: BandClick, offsetMs: number): number | null {
  const t = band.now();
  const grid = t === null ? null : band.grid(t);
  if (!grid || t === null || t - offsetMs < grid.startAt) return null;
  return ((t - offsetMs - grid.startAt) % (60_000 / grid.bpm)) / 1000;
}

/** The shared click, and whether it runs now. Each frame looks, since a Stop or a song change lands at a band time and not at a message. */
export function useBandClick(): { band: BandClick | null; runs: boolean } {
  const band = useSyncExternalStore(onBandClick, bandClickNow, bandClickNow);
  const [runs, setRuns] = useState(false);
  useEffect(() => {
    if (!band) return setRuns(false);
    let frame = 0;
    const look = () => {
      setRuns(gridNow(band) !== null);
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [band]);
  return { band, runs };
}

/** #sheet-scroll pauses auto-scroll on pointerdown. React's listener runs too late to stop that, so block the native event. */
function useKeepsScrolling<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const block = (event: Event) => event.stopPropagation();
    el.addEventListener("pointerdown", block);
    return () => el.removeEventListener("pointerdown", block);
  }, []);
  return ref;
}

export const MODE_NAMES: Record<MetronomeMode, string> = {
  off: "Metronome: off",
  sound: "Metronome: sound only",
  dot: "Metronome: beat dot only",
  both: "Metronome: sound and beat dot",
};

/**
 * Mount only while the metronome plays, or in a live gig while the shared click runs (`band`): the pill in the card's top-right corner. A tap on it steps sound only, sound and
 * beat dot, beat dot only, round again, and never to off; the metronome icon turns it on or off. With the beat dot on it
 * holds the dot, in the battery's color where the phone reports one.
 */
export function BeatDot({ metronome, battery, band = null }: { metronome: MetronomeState; battery: Battery; band?: BandClick | null }) {
  const mode = metronome.mode ?? modeOf(metronome.prefs);
  const click = metronome.click ?? metronome.prefs;
  const ref = useKeepsScrolling<HTMLButtonElement>();
  return (
    <div className="beat-rail">
      <button ref={ref} type="button" className="beat-pill" aria-label={MODE_NAMES[mode]} onClick={() => (metronome.step ? metronome.step() : stageStep(metronome))}>
        {click.indicator ? <Flash offsetMs={metronome.prefs.syncOffsetMs} battery={battery} band={band} /> : null}
        <SpeakerIcon on={click.sound} />
      </button>
    </div>
  );
}

/** Keeps `data-beat` on or off on the element while `runs`. Each frame reads the audio clock, or band time for the shared click, so a beat never re-renders React. */
function useBeatLight(ref: RefObject<HTMLElement | null>, runs: boolean, offsetMs: number, band: BandClick | null) {
  useEffect(() => {
    const el = ref.current;
    if (!runs || !el) return;
    let frame = 0;
    const draw = () => {
      const state = beatDotState(band ? secondsSinceBandBeat(band, offsetMs) : secondsSinceHeardClick(offsetMs / 1000));
      if (el.dataset.beat !== state) el.dataset.beat = state;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      delete el.dataset.beat;
    };
  }, [ref, runs, offsetMs, band]);
}

/** The metronome icon's pulse: lit with the beat dot, so only while this phone's Beat dot is on and its own click or the band's runs. */
export function useIconPulse(ref: RefObject<HTMLElement | null>, metronome: MetronomeState | undefined) {
  const band = useSyncExternalStore(onBandClick, bandClickNow, bandClickNow);
  const runs = !!metronome && (metronome.click ?? metronome.prefs).indicator && (band !== null || metronome.playing);
  useBeatLight(ref, runs, metronome?.prefs.syncOffsetMs ?? 0, band);
}

function Flash({ offsetMs, battery, band }: { offsetMs: number; battery: Battery; band: BandClick | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  useBeatLight(ref, true, offsetMs, band);

  return (
    <>
      <span ref={ref} className="beat-dot" data-beat="off" data-battery={battery ? (battery.low ? "low" : "ok") : undefined} />
      {battery?.low ? <span className="battery-mark" aria-hidden="true" /> : null}
    </>
  );
}

function SpeakerIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M2 6h3l4-3v10L5 10H2z" fill="currentColor" />
      {on ? (
        <path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6 6 0 0 1 0 9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      ) : (
        <path d="M11 6l4 4M15 6l-4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      )}
    </svg>
  );
}

const STRIKE = "M3.5 3.5l17 17";
const WAVES = "M18.5 10a3 3 0 0 1 0 4.5M20.8 7.8a6 6 0 0 1 0 9";

/** The metronome glyph, drawn differently in each mode: struck through at off, with sound waves, with the beat dot, or both. */
export function MetronomeIcon({ mode }: { mode: MetronomeMode }) {
  const { sound, indicator } = clickOf(mode);
  return (
    <svg className="metronome-icon" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={METRONOME_BODY} />
      <path d={METRONOME_ARM} />
      {mode === "off" ? <path d={STRIKE} /> : null}
      {sound ? <path d={WAVES} /> : null}
      {indicator ? <circle className="metronome-lamp" cx="4.5" cy="9" r="2.6" stroke="none" /> : null}
    </svg>
  );
}

/** Auto polls because the browser fires no event when outputLatency changes. */
function useHighLatencyOutput(watch: boolean): boolean {
  const [high, setHigh] = useState(false);
  useEffect(() => {
    if (!watch) return;
    let live = true;
    const check = () => {
      highLatencyOutput().then((next) => {
        if (live) setHigh(next);
      });
    };
    check();
    const timer = window.setInterval(check, 1000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [watch]);
  return high;
}

function offsetText(ms: number): string {
  return `${ms > 0 ? "+" : ms < 0 ? "−" : ""}${Math.abs(ms)} ms`;
}

/**
 * The Metronome sheet's body: the speed as − bpm +, and the Dot sync nudge when Settings' Dot sync shows it. With
 * `focusSpeed` the bpm field takes focus as the sheet opens, as it does on a song with no tempo.
 */
export function MetronomeControl({ songTempo, metronome, focusSpeed = false }: { songTempo: number | null; metronome: MetronomeState; focusSpeed?: boolean }) {
  const { bpm, prefs, setPrefs } = metronome;
  const inputRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const highLatency = useHighLatencyOutput(prefs.syncMode === "auto");
  const syncShown = prefs.indicator && (prefs.syncMode === "on" || (prefs.syncMode === "auto" && highLatency));
  const offset = prefs.syncOffsetMs;

  const shown = draft != null ? draft : bpm == null ? "" : String(bpm);

  useEffect(() => {
    const input = inputRef.current;
    if (!focusSpeed || !input) return;
    input.focus({ preventScroll: true });
    requestAnimationFrame(() => input.select());
  }, [focusSpeed]);

  const commit = () => {
    const text = draftRef.current;
    if (text == null) return;
    draftRef.current = null;
    setDraft(null);
    if (!text.trim()) {
      metronome.setBpm(initialMetronomeBpm(songTempo));
      return;
    }
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return;
    metronome.setBpm(clampMetronomeBpm(parsed));
  };

  return (
    <div className="metronome" data-bpm={bpm ?? ""} data-playing={metronome.playing ? "true" : "false"}>
      <div className="metronome-controls">
        <button type="button" className="step" aria-label="Slower metronome" disabled={bpm == null || bpm <= METRONOME_MIN} onClick={() => metronome.nudge(-1)}>
          <StepIcon minus />
        </button>
        <input
          ref={inputRef}
          className="metro-input"
          inputMode="numeric"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-label="Metronome speed in bpm"
          placeholder="bpm"
          value={shown}
          onFocus={(event) => {
            const next = bpm == null ? "" : String(bpm);
            draftRef.current = next;
            setDraft(next);
            const input = event.currentTarget;
            requestAnimationFrame(() => input.select());
          }}
          onChange={(event) => {
            const next = event.target.value.replace(/\D/g, "").slice(0, 3);
            draftRef.current = next;
            setDraft(next);
          }}
          onBlur={() => commit()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
              inputRef.current?.blur();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              draftRef.current = null;
              setDraft(null);
              inputRef.current?.blur();
            }
          }}
        />
        {bpm == null && draft == null ? null : (
          <span className="metro-unit" aria-hidden="true">
            bpm
          </span>
        )}
        <button type="button" className="step" aria-label="Faster metronome" disabled={bpm == null || bpm >= METRONOME_MAX} onClick={() => metronome.nudge(1)}>
          <StepIcon />
        </button>
      </div>
      {syncShown ? (
        <div className="metro-sync">
          <button
            type="button"
            className="step"
            aria-label="Dot earlier"
            disabled={offset <= SYNC_OFFSET_MIN_MS}
            onClick={() => setPrefs({ syncOffsetMs: clampSyncOffsetMs(offset - SYNC_OFFSET_STEP_MS) })}
          >
            <StepIcon minus />
          </button>
          <output className="metro-sync-value" aria-label="Dot sync offset">
            {offsetText(offset)}
          </output>
          <button
            type="button"
            className="step"
            aria-label="Dot later"
            disabled={offset >= SYNC_OFFSET_MAX_MS}
            onClick={() => setPrefs({ syncOffsetMs: clampSyncOffsetMs(offset + SYNC_OFFSET_STEP_MS) })}
          >
            <StepIcon />
          </button>
        </div>
      ) : null}
      {bpm == null ? <p className="metro-hint">No tempo stored. Tap the number to set a speed.</p> : null}
    </div>
  );
}
