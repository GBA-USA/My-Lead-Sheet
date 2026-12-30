import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type DependencyList, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type SetStateAction, type TouchEvent as ReactTouchEvent } from "react";
import { dragTo, initialLook, release, showBandLine, startDrag, tagText, tick, touchAction } from "./look-ahead";
import { parseHash } from "./route";
import { READING_LINE, atSpeed, chordCount, runScroll, type BandFollow, type BandStep, type LaidSection, type Motion, type Section, type TimeSource } from "./scroll-timing";
import { onStorageChange, storageGeneration } from "./storage";
import type { SongRef } from "./types";

/**
 * A value a screen keeps from storage. It is read again when `key` changes and whenever a sync rewrites storage, so
 * no screen goes on showing, or writing back, a copy older than what is stored.
 */
export function useStored<T>(load: () => T, key: unknown = null): [T, Dispatch<SetStateAction<T>>] {
  const generation = useSyncExternalStore(onStorageChange, storageGeneration, storageGeneration);
  const [held, setHeld] = useState(() => ({ value: load(), key, generation }));
  const set: Dispatch<SetStateAction<T>> = (next) =>
    setHeld((current) => ({ ...current, value: next instanceof Function ? next(current.value) : next }));
  if (held.key === key && held.generation === generation) return [held.value, set];
  const fresh = { value: load(), key, generation };
  setHeld(fresh);
  return [fresh.value, set];
}

/** Whether the current song's timed scroll runs. A song change stops it and puts the sheet back at the top. */
export function useScrolling(songRef: SongRef | null) {
  const [scrolling, setScrolling] = useState(false);
  const [bound, setBound] = useState(songRef);

  if (songRef !== bound) {
    setBound(songRef);
    setScrolling(false);
  }

  useEffect(() => {
    speed.set(1);
    if (songRef == null) return;
    document.getElementById("sheet-scroll")?.scrollTo(0, 0);
  }, [songRef]);

  return { scrolling, setScrolling, stopScroll: () => setScrolling(false) };
}

/** One value the whole page shares. `use` reads it in a component, which redraws as it changes. */
export function shared<T>(value: T) {
  const listeners = new Set<() => void>();
  const on = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const get = () => value;
  return {
    get,
    set(next: T) {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
    use: () => useSyncExternalStore(on, get, get),
  };
}

const speed = shared(1);

/**
 * The live − / + speed: 1 is the song's own pace. It lasts this session only, and a new song starts back at 1. On the
 * phone that leads a gig a change goes to the band, and shows here as the band's scroll takes it.
 */
export function useScrollSpeed(): [number, (next: number) => void] {
  return [speed.use(), changeSpeed];
}
const changeSpeed = (next: number) => {
  const band = bandScroll.get();
  if (band?.leading) band.pace(next);
  else speed.set(next);
};
/** Shows `next` as this phone's speed and tells no one. */
export const showSpeed = speed.set;

const playheads = new Set<(at: number) => void>();

/** Hears, every timed frame of auto-scroll, how far down the chart the song is, in pixels. */
export function onPlayhead(listener: (at: number) => void): () => void {
  playheads.add(listener);
  return () => void playheads.delete(listener);
}

/** What this phone shows while it looks ahead in a gig: the tag, and the band's place in px down the chart. Null while locked. */
export type LookAhead = { tag: string; bandAt: number } | null;

const look = shared<LookAhead>(null);
function setLook(next: LookAhead) {
  const now = look.get();
  if (next?.tag !== now?.tag || next?.bandAt !== now?.bandAt) look.set(next);
}

export const useLookAhead = look.use;

/**
 * The band's scroll for the gig this phone follows: whether this phone leads it, its step now and the speed of it, the
 * leader's ways to move, pace and end it, the rate of the speed 1, and the song's own motion, the same on every phone.
 */
export type BandScroll = Omit<BandFollow, "step"> & {
  leading: boolean;
  step(): (BandStep & { rate: number }) | null;
  moved(fromSec: number): void;
  pace(speed: number): void;
  end(): void;
  base(): number;
  /** Null with no song. */
  motion(): Motion | null;
};

const bandScroll = shared<BandScroll | null>(null);

/** What this phone's scroll plays, before any live speed. With no sheet to scroll it stands still, at the song's own pace. */
let own = (): Motion => ({ kind: "pace", pxPerSec: 0 });
/** How fast it plays, as the band's scroll counts it: plan seconds for each second. */
export const ownPace = () => (own() as { rate?: number }).rate ?? 1;
/** The speed shown on the leader's phone, as the band's scroll counts it. */
export const shownRate = () => speed.get() * (bandScroll.get()?.base() ?? 1);
/** At the band's speed while the band's scroll runs, whatever this phone's own settings make it, and else at this phone's. */
const played = {
  get current() {
    const step = bandScroll.get()?.step();
    return atSpeed(own(), step ? step.rate / ownPace() : speed.get());
  },
};

/** Where the sheet stands, in plan seconds, as a scroll started now would read it. */
export function placeOnScreen(): number {
  const el = document.getElementById("sheet-scroll");
  const clock = { current: 0 };
  if (el) scrollChart(el, chordSection, played, clock, () => {})();
  return clock.current;
}
const chordSection = () => document.getElementById("chord-section");

/** Hands the scroll this phone's band, or null outside a gig, for as long as the caller stays mounted. */
export function useBandScroll(next: BandScroll | null) {
  useEffect(() => {
    bandScroll.set(next);
    return () => {
      if (bandScroll.get() === next) bandScroll.set(null);
    };
  }, [next]);
}

/**
 * Scrolls #sheet-scroll by `motion`. A timed motion moves #chord-section only: from its top at the top of the
 * view to its bottom at the bottom. A learned one brings each heading, then the chart's end, to the reading line.
 * Where the player drags or scrolls the sheet, it stays and the scroll goes on from there; a Learn take pauses
 * instead. In a gig the leader's place goes to the band, and anyone else's drag looks ahead (`lookAhead`). A new `plan`
 * re-syncs from where the sheet is. The live speed scales the motion from the next frame on. Returns the timed clock,
 * in seconds at the plan's BPM. `time` is band time in a gig; solo leaves it out. The band's scroll plays the song's own
 * motion where this phone has a version of its own (`plan` says so) or no timing, so a second is one place on every phone.
 */
export function useAutoScroll(
  active: boolean,
  motion: Motion,
  plan: string,
  onStop: (reason: "user" | "end") => void,
  time?: TimeSource,
) {
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;
  const clock = useRef(0);
  const band = bandScroll.use();
  const gig = time !== undefined ? band : null;
  own = () => (gig && (motion.kind === "pace" || plan.startsWith("version ")) && (gig.leading || gig.step()) && gig.motion()) || motion;

  useEffect(() => {
    if (!active) return;
    const el = document.getElementById("sheet-scroll");
    if (!el) return;
    const playhead = (at: number) => playheads.forEach((listener) => listener(at));
    const onStop = (reason: "user" | "end") => {
      if (reason === "end" && gig?.leading) gig.end();
      onStopRef.current(reason);
    };
    return scrollChart(el, chordSection, played, clock, onStop, time, playhead, gig ?? undefined);
  }, [active, plan, time, gig]);

  return clock;
}

/**
 * Runs `runScroll` over the chord section, measured afresh every frame so a text size or window change keeps the
 * same progress. When the section has moved since the last frame, the browser shifted or clamped the scroll for
 * the new layout, so that scroll event is not passed on as the player scrolling.
 * Each timed frame tells `onPlayhead` how far down the chart, in pixels, the song is. A timed motion goes down the
 * chart with its progress; a learned one is at the reading line, where each heading arrives as its section starts.
 */
export function scrollChart(
  el: HTMLElement,
  chart: () => HTMLElement | null,
  motion: { current: Motion },
  clock: { current: number },
  onStop: (reason: "user" | "end") => void,
  time?: TimeSource,
  onPlayhead?: (at: number) => void,
  band?: BandScroll,
): () => void {
  let last: Section | null = null;
  const section = (): Section | null => {
    const found = chart();
    if (!found) return null;
    const origin = el.getBoundingClientRect().top - el.scrollTop;
    const start = found.getBoundingClientRect().top - origin;
    last = { start, end: start + found.offsetHeight - el.clientHeight };
    const tops = () => [...found.querySelectorAll(".chart-heading")].map((heading) => heading.getBoundingClientRect().top - origin);
    const box = (child: Element) => {
      const rect = child.getBoundingClientRect();
      return { top: rect.top - origin, height: rect.height };
    };
    // A stand-in chart with no rows to measure keeps the motion's even pace or page speed. So does Chords only: its
    // fill (`.chord-fill`, fed by `onPlayhead`) plays the even pace from the top of the chart.
    const laid = (): LaidSection[] =>
      found.querySelector?.(".chord-fill") ? [] : [...(found.querySelectorAll?.(".chart-section") ?? [])].map((part) => {
        const [heading, ...rows] = [...part.children];
        return {
          heading: box(heading),
          rows: rows.map((row) => ({ kind: row.className, chords: chordCount((row.querySelector(".chords") ?? row).textContent ?? ""), ...box(row) })),
        };
      });
    return { ...last, lines: () => [...tops(), start + found.offsetHeight].map((top) => top - READING_LINE), laid };
  };
  const relaid = (event: Event) => {
    const before = last;
    const now = section();
    if (before && now && (Math.abs(now.start - before.start) >= 1 || Math.abs(now.end - before.end) >= 1)) {
      event.stopImmediatePropagation();
    }
  };
  el.addEventListener("scroll", relaid, { passive: true });
  let songAt: number | null = null;
  const bandAt = () => songAt ?? scroller.scrollTop + READING_LINE - (last?.start ?? 0);
  const leads = time !== undefined && band?.leading === true;
  const { scroller, unlook } = touchAction(time !== undefined && !leads) === "look-ahead" ? lookAhead(el, bandAt) : { scroller: el, unlook: () => {} };
  const playhead = (progress: number) => {
    const found = chart();
    if (!found || !last) return;
    songAt = motion.current.kind === "learned" ? scroller.scrollTop + READING_LINE - last.start : progress * found.offsetHeight;
    onPlayhead?.(songAt);
  };
  const follow = band && { step: () => band.step(), moved: leads ? (fromSec: number) => band.moved(fromSec) : undefined };
  const stop = runScroll(scroller, motion, section, clock, onStop, time, playhead, follow);
  return () => {
    stop();
    unlook();
    el.removeEventListener("scroll", relaid);
  };
}

/**
 * On a gig phone that does not lead, a touch reads ahead instead of moving the band. `runScroll` drives the returned scroller, whose
 * scrollTop is the band's place and which hears no touch. The sheet follows it while locked, stays where the finger
 * leaves it while looking, and glides back on release (`src/look-ahead.ts`). Only this phone moves; nothing goes to the
 * band. A look starts only when the player moves the sheet: a finger down (a pan from the beat pill, which stops its
 * pointerdown, reaches here only as touchstart), a wheel or key just before, or the fling after a look's release. A tap
 * that leaves the sheet still is no look, but it catches a glide. A scroll other code writes, such as the app's reset
 * to the top on a new route, is put back on the band. With no finger down, the look ends once the sheet is still.
 */
function lookAhead(el: HTMLElement, bandAt: () => number): { scroller: Parameters<typeof runScroll>[0]; unlook: () => void } {
  const QUIET_MS = 150;
  let band = el.scrollTop;
  let state = initialLook(band);
  let wrote = el.scrollTop;
  let down = false;
  let steeredAt = -Infinity;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const show = () => setLook(showBandLine(state) ? { tag: tagText(state), bandAt: bandAt() } : null);
  const grab = () => {
    state = startDrag(state, true).state;
    show();
  };
  const steer = () => void (steeredAt = performance.now());
  const movedByPlayer = () => Math.abs(el.scrollTop - wrote) >= 2 && (down || performance.now() - steeredAt < QUIET_MS);
  const press = () => {
    down = true;
    if (state.mode === "gliding") grab();
  };
  const letGo = () => {
    down = false;
    if (state.mode === "looking") steer();
    state = release(state, performance.now()).state;
  };
  const drag = () => {
    if (state.mode !== "looking" && movedByPlayer()) grab();
    state = dragTo(state, el.scrollTop).state;
    clearTimeout(quiet);
    if (!down && state.mode === "looking") quiet = setTimeout(() => down || letGo(), QUIET_MS);
  };
  const listeners: [EventTarget, string, () => void][] = [
    [el, "pointerdown", press],
    [el, "touchstart", press],
    [el, "wheel", steer],
    [window, "keydown", steer],
    [el, "scroll", drag],
    [el, "pointerup", letGo],
    [el, "touchend", letGo],
    [el, "touchcancel", letGo],
  ];
  listeners.forEach(([target, type, listener]) => target.addEventListener(type, listener, { passive: true }));
  const scroller = {
    get scrollTop() {
      return band;
    },
    set scrollTop(px: number) {
      band = px;
      state = tick(state, performance.now(), px);
      if (state.mode !== "looking") el.scrollTop = wrote = state.px;
      show();
    },
    get scrollHeight() {
      return el.scrollHeight;
    },
    get clientHeight() {
      return el.clientHeight;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const unlook = () => {
    listeners.forEach(([target, type, listener]) => target.removeEventListener(type, listener));
    clearTimeout(quiet);
    // A restarted scroll re-syncs from where the sheet is, so it must be the band's place, not this phone's look.
    if (state.mode !== "locked") el.scrollTop = band;
    setLook(null);
  };
  return { scroller, unlook };
}

/** How often a screen that shows a gig asks for it again while it stays open. */
const GIG_EVERY_MS = 15_000;

/**
 * Runs `ask` now, every `GIG_EVERY_MS` while the app shows, and each time it shows again, so a gig that goes live or
 * ends reaches a phone that stays on the screen. `alive` turns false once `deps` change or the screen closes, so a late
 * reply is dropped. A null `ask` asks nothing.
 */
export function useGigRefresh(ask: ((alive: () => boolean) => void) | null, deps: DependencyList) {
  useEffect(() => {
    if (!ask) return;
    let on = true;
    const alive = () => on;
    const again = () => document.visibilityState === "visible" && ask(alive);
    ask(alive);
    const timer = setInterval(again, GIG_EVERY_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      on = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, deps);
}

/** Screen Wake Lock, held while the app is open. Missing support and rejected requests are silent. The OS drops the lock when the page hides, so it is requested again on return. */
export function useWakeLock() {
  const sentinel = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (!("wakeLock" in navigator)) return;
      try {
        sentinel.current = await navigator.wakeLock.request("screen");
      } catch {
        sentinel.current = null;
      }
    };

    void acquire();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      const current = sentinel.current;
      sentinel.current = null;
      if (current) void current.release().catch(() => {});
    };
  }, []);
}

export function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
}

/** How long `shieldTaps` lasts: long enough for a fast second and third tap, short enough that a deliberate next tap works. */
const TAP_SHIELD_MS = 500;

/**
 * After a tap that swaps the screen at once, such as Delete sending the page to My Songs, the same finger's fast extra taps
 * would land on whatever is under it now. For `TAP_SHIELD_MS` this eats every pointerdown, pointerup and click on the page
 * in the capture phase, then removes itself. Pointerdown goes too, so an extra tap whose finger stays down starts nothing,
 * such as a My Songs row's hold menu. Call it only once the action went through.
 */
export function shieldTaps() {
  const types = ["pointerdown", "pointerup", "click"] as const;
  const eat = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  types.forEach((type) => window.addEventListener(type, eat, true));
  window.setTimeout(() => types.forEach((type) => window.removeEventListener(type, eat, true)), TAP_SHIELD_MS);
}

export const focusable = (sheet: HTMLElement) =>
  [...sheet.querySelectorAll<HTMLElement>("button, a[href], input, [tabindex]")].filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0);

/** A modal sheet's onKeyDown: Tab past its last control comes back to its first, and Shift+Tab from its first, or from the sheet itself, goes to its last. */
export function trapTab(event: ReactKeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab") return;
  const sheet = event.currentTarget;
  const parts = focusable(sheet);
  const first = parts[0];
  const last = parts[parts.length - 1];
  const at = document.activeElement;
  if (event.shiftKey && (at === first || at === sheet)) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && at === last) {
    event.preventDefault();
    first?.focus();
  }
}

/**
 * Closes a sheet when the page goes to a song, so a song link inside it, such as Open on the duplicate offer, shows the
 * song. It subscribes once: App's own hashchange listener re-renders the sheet during the same event, and a listener
 * removed and re-added mid-dispatch is never called for that event.
 */
export function useCloseOnSong(onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onHash = () => {
      if (parseHash(window.location.hash).name === "song") close.current();
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
}

/** How far the on-screen keyboard reaches up over the page. iOS Safari keeps the layout viewport and shrinks only the visual one. */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () => setInset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);
  return inset;
}

/** The props of every bottom sheet's backdrop, which holds the sheet above the on-screen keyboard. */
export function useBottomBackdrop() {
  const keyboard = useKeyboardInset();
  return { className: "bottom-backdrop", style: keyboard ? ({ "--keyboard": `${keyboard}px` } as CSSProperties) : undefined };
}

export const HOLD_MS = 500;
const HOLD_SLOP_PX = 10;
/** Android fires its own long-press contextmenu near when the hold's timer does; one of the two opens. */
const HOLD_ECHO_MS = 1000;
/** A wait this long between frames means the page was busy, and a lift during it can reach the page late. */
const BUSY_GAP_MS = 50;
/**
 * How long a hold due after a busy spell waits for a lift still on its way. Edge delivered a lift from the busy spell
 * just after the hold's timer, and up to 110 ms after the page freed up (PR #154 fix rounds).
 */
const HOLD_LATE_MS = 250;
/** The first finger's press: `at` its pointerdown's event time, `frame` the last frame seen, `gap` the longest wait between frames. */
type Press = { x: number; y: number; id: number; at: number; frame: number; gap: number };

/**
 * A long press for a button whose tap does something else: `onHold` runs once when a press stays within 10 px for
 * 500 ms, or on `contextmenu` (the menu key, Shift+F10, Android's long press), whose own menu it keeps shut. A press is
 * judged by its own event times, so a page busy when the 500 ms come neither turns a tap into a hold nor a hold into a
 * tap. The click that ends a hold, or a press that moved, never reaches the button's onClick, and a finger lifted after a
 * hold sends no click to whatever `onHold` put under it. Only that press's own click is eaten: a click from the keyboard,
 * a script or assistive tech always steps. The finger that pressed first owns the hold: another finger's tap on the
 * button meanwhile steps nothing and ends nothing. Spread the handlers on the button.
 */
export function useHold<T extends HTMLElement>(onHold: () => void) {
  const held = useRef(onHold);
  held.current = onHold;
  const timer = useRef(0);
  const press = useRef<Press | null>(null);
  /** The pointers whose click is eaten: a press that held or moved, or a second finger. */
  const swallow = useRef(new Set<number>());
  const timerFiredAt = useRef(-Infinity);
  const fingerHeld = useRef(false);
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    press.current = null;
  }, []);
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    press.current = null;
  };
  const fire = () => {
    const id = press.current?.id;
    if (id !== undefined) {
      fingerHeld.current = true;
      swallow.current.add(id);
    }
    cancel();
    held.current();
  };
  const holdNow = () => {
    timerFiredAt.current = performance.now();
    fire();
  };
  /** The press is still down at 500 ms. If the page stalled meanwhile, a lift may still be on its way, so wait for it. */
  const due = () => {
    const start = press.current!;
    if (Math.max(start.gap, performance.now() - start.frame) < BUSY_GAP_MS) holdNow();
    else timer.current = window.setTimeout(holdNow, HOLD_LATE_MS);
  };
  /** Each frame while the press lasts, notes the longest wait between frames. */
  const beat = (start: Press) => {
    if (press.current !== start) return;
    const now = performance.now();
    start.gap = Math.max(start.gap, now - start.frame);
    start.frame = now;
    requestAnimationFrame(() => beat(start));
  };
  const ends = (event: ReactPointerEvent<T>) => {
    const start = press.current;
    if (start?.id !== event.pointerId) return;
    if (event.timeStamp - start.at >= HOLD_MS) holdNow();
    else cancel();
  };
  return {
    onPointerDown(event: ReactPointerEvent<T>) {
      if (event.button !== 0) return;
      if (press.current) {
        swallow.current.add(event.pointerId);
        return;
      }
      swallow.current.clear();
      fingerHeld.current = false;
      const start = { x: event.clientX, y: event.clientY, id: event.pointerId, at: event.timeStamp, frame: performance.now(), gap: 0 };
      press.current = start;
      requestAnimationFrame(() => beat(start));
      timer.current = window.setTimeout(due, HOLD_MS);
    },
    onPointerMove(event: ReactPointerEvent<T>) {
      const start = press.current;
      if (!start || start.id !== event.pointerId || Math.hypot(event.clientX - start.x, event.clientY - start.y) <= HOLD_SLOP_PX) return;
      if (event.timeStamp - start.at >= HOLD_MS) return holdNow();
      swallow.current.add(start.id);
      cancel();
    },
    onPointerUp: ends,
    onPointerCancel: ends,
    onPointerLeave: ends,
    onTouchEnd(event: ReactTouchEvent<T>) {
      if (!fingerHeld.current) return;
      event.preventDefault();
      if (event.touches.length === 0) fingerHeld.current = false;
    },
    onContextMenu(event: ReactMouseEvent<T>) {
      event.preventDefault();
      if (performance.now() - timerFiredAt.current < HOLD_ECHO_MS) return;
      fire();
    },
    onClickCapture(event: ReactMouseEvent<T>) {
      const id = (event.nativeEvent as Partial<PointerEvent>).pointerId;
      if (id === undefined || !swallow.current.delete(id)) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
