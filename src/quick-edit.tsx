import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { chartFont } from "./chart-fit";
import { HOLD_MS, trapTab, useEscape, useKeyboardInset } from "./hooks";
import { displayChordLine, type Notation } from "./music";
import { chordListForSong, editSongChart, editSongChord, retypeLine, type SheetEdit } from "./quick-edit-model";
import { debounceSheetTap, sheetTapDragged } from "./sheet-tap";
import { isChord } from "./song-text";
import type { ChartLine, Song } from "./types";
import "./quick-edit.css";

export type { SheetEdit };

const WORDS = {
  done: "Done",
  switchToChords: "Switch to Chords to edit",
  editLyrics: "Edit lyrics",
  changeChord: "Change chord",
  inThisSong: "In this song",
  inThisKey: "In this key",
  use: "Use",
  cancel: "Cancel",
  notAChord: "That is not a chord name",
} as const;

const DOUBLE_TAP_MS = 400;
const DOUBLE_TAP_SLOP_PX = 30;
const MOVE_SLOP_PX = 10;
const HINT_MS = 2500;
/** Touch area of a chord, centred on its drawn box. Where it reaches over a lyric row, only a hold lifts the chord. */
const CHORD_TOUCH_PX = 44;

interface ActiveEdit {
  section: number;
  line: number;
  caret: number;
}

interface ChordTarget {
  section: number;
  line: number;
  token: number;
  kind: "chords" | "bars";
  shown: string;
}

interface LiftedChord extends ChordTarget {
  targetCol: number | null;
  targetPieceFrom: number | null;
  targetLocalCol: number | null;
}

export interface ChordEditController {
  lifted: LiftedChord | null;
  onKeyDown: (target: ChordTarget, event: KeyboardEvent<HTMLButtonElement>) => void;
}

interface TouchTrack {
  id: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  moved: boolean;
  key: string;
  section: number;
  line: number;
  from: number;
  element: HTMLElement;
}

interface LastTap {
  at: number;
  x: number;
  y: number;
  key: string;
}

type ChordGesture =
  | {
      phase: "pressed";
      source: "touch" | "mouse";
      id: number;
      startX: number;
      startY: number;
      startTime: number;
      timer: number;
      target: ChordTarget | "hint";
    }
  | {
      phase: "lifted" | "dragging";
      source: "touch" | "mouse";
      id: number;
      startX: number;
      startY: number;
      startTime: number;
      target: ChordTarget;
      targetCol: number | null;
      targetPieceFrom: number | null;
      targetLocalCol: number | null;
    };

/** Finds the character index in `element` under `(clientX, clientY)` so a tap on a character places the caret before it. */
function caretIndexAt(element: HTMLElement, clientX: number, clientY: number, from: number, maxLength: number): number {
  const node = element.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE) return Math.min(maxLength, from);
  const text = node.textContent ?? "";
  if (text.length === 0) return Math.min(maxLength, from);

  const range = document.createRange();
  let bestLineDist = Infinity;
  let bestIdx = text.length;
  let foundInLine = false;
  let lineEndIdx = text.length;
  let lineFirstLeft = Infinity;
  let lineFirstIdx = 0;

  for (let i = 0; i < text.length; i += 1) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const midY = (rect.top + rect.bottom) / 2;
    const distY = clientY >= rect.top && clientY <= rect.bottom ? 0 : Math.abs(clientY - midY);
    if (distY + 2 < bestLineDist) {
      bestLineDist = distY;
      foundInLine = false;
      lineFirstLeft = rect.left;
      lineFirstIdx = i;
      lineEndIdx = i + 1;
      bestIdx = i + 1;
    } else if (Math.abs(distY - bestLineDist) <= 2) {
      if (rect.left < lineFirstLeft) {
        lineFirstLeft = rect.left;
        lineFirstIdx = i;
      }
      lineEndIdx = i + 1;
    } else {
      continue;
    }
    if (!foundInLine && clientX >= rect.left && clientX < rect.right) {
      bestIdx = i;
      foundInLine = true;
    }
  }

  const local = foundInLine ? bestIdx : clientX < lineFirstLeft ? lineFirstIdx : lineEndIdx;
  return Math.max(0, Math.min(maxLength, from + local));
}

/** Monospace character column under `clientX` inside a chord or lyric row element. */
function columnIndexAt(element: HTMLElement | null, clientX: number): number {
  if (!element) return 0;
  let node: ChildNode | null = element.firstChild;
  while (node && node.nodeType !== Node.TEXT_NODE) node = node.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE) return 0;
  const text = node.textContent ?? "";
  if (text.length === 0) return 0;
  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, text.length);
  const full = range.getBoundingClientRect();
  if (full.width <= 0) return 0;
  if (clientX < full.left) return 0;
  const advance = full.width / text.length;
  return Math.max(0, Math.min(text.length, Math.floor((clientX - full.left) / advance)));
}

/** A transposed chord row is wider than the stored row. Map a column in the shown text back onto the stored row. */
function mapShownColumn(stored: string, shown: string, shownCol: number): number {
  if (stored === shown) return Math.max(0, Math.min(stored.length, shownCol));
  const storedTokens = [...stored.matchAll(/\S+/g)];
  const shownTokens = [...shown.matchAll(/\S+/g)];
  const col = Math.max(0, shownCol);
  for (let i = 0; i < shownTokens.length; i += 1) {
    const sh = shownTokens[i];
    const st = storedTokens[i];
    if (!sh || !st || sh.index === undefined || st.index === undefined) break;
    const prevShown = i === 0 ? 0 : (shownTokens[i - 1].index ?? 0) + shownTokens[i - 1][0].length;
    const prevStored = i === 0 ? 0 : (storedTokens[i - 1].index ?? 0) + storedTokens[i - 1][0].length;
    if (col < sh.index) {
      const shownGap = sh.index - prevShown;
      const storedGap = st.index - prevStored;
      const into = col - prevShown;
      if (shownGap <= 0) return prevStored;
      return prevStored + Math.min(storedGap, Math.round((into * storedGap) / shownGap));
    }
    if (col < sh.index + sh[0].length) return st.index;
  }
  const lastStored = storedTokens.at(-1);
  const lastShown = shownTokens.at(-1);
  if (lastStored && lastShown && lastStored.index !== undefined && lastShown.index !== undefined) {
    return lastStored.index + lastStored[0].length + Math.max(0, col - (lastShown.index + lastShown[0].length));
  }
  return Math.min(stored.length, col);
}

function readTarget(node: EventTarget | null): { element: HTMLElement; section: number; line: number; from: number; key: string } | null {
  if (!(node instanceof Element)) return null;
  const element = node.closest<HTMLElement>("[data-edit-section][data-edit-line]");
  if (!element) return null;
  const section = Number(element.dataset.editSection);
  const line = Number(element.dataset.editLine);
  const from = Number(element.dataset.editFrom ?? "0");
  if (!Number.isInteger(section) || !Number.isInteger(line)) return null;
  return { element, section, line, from: Number.isFinite(from) ? from : 0, key: `${section}:${line}` };
}

function readChordTarget(node: EventTarget | null): ChordTarget | "hint" | null {
  if (!(node instanceof Element)) return null;
  const hit = node.closest<HTMLElement>(".chord-hit[data-chord-section][data-chord-line][data-chord-token]");
  if (hit) {
    const section = Number(hit.dataset.chordSection);
    const line = Number(hit.dataset.chordLine);
    const token = Number(hit.dataset.chordToken);
    const kind = hit.dataset.chordKind === "bars" ? "bars" : "chords";
    const shown = hit.dataset.chordLabel ?? "";
    if (!Number.isInteger(section) || !Number.isInteger(line) || !Number.isInteger(token) || !shown) return null;
    return { section, line, token, kind, shown };
  }
  if (node.closest("[data-chord-hint='true']")) return "hint";
  return null;
}

/**
 * Coordinates double-tap/double-click lyric editing, press-and-hold chord lift/drag/pick,
 * the Switch to Chords hint in Nashville/Chords only, and keyboard room. Does nothing when `edit` is undefined.
 */
export function useQuickEdit(
  chartRef: React.RefObject<HTMLDivElement | null>,
  song: Song,
  semitones: number,
  notation: Notation,
  edit?: SheetEdit,
) {
  const [active, setActive] = useState<ActiveEdit | null>(null);
  const [lifted, setLifted] = useState<LiftedChord | null>(null);
  const [picker, setPicker] = useState<ChordTarget | null>(null);
  const [hint, setHint] = useState(false);
  const hintTimer = useRef(0);
  const savedScroll = useRef<{ ref: string; top: number } | null>(null);
  const gestureRef = useRef<ChordGesture | null>(null);
  const inset = useKeyboardInset();

  const stateRef = useRef({ song, semitones, notation, edit, active });
  stateRef.current = { song, semitones, notation, edit, active };

  const clearHint = useCallback(() => {
    window.clearTimeout(hintTimer.current);
    hintTimer.current = 0;
    setHint(false);
  }, []);

  const showHint = useCallback(() => {
    window.clearTimeout(hintTimer.current);
    setHint(true);
    hintTimer.current = window.setTimeout(() => setHint(false), HINT_MS);
  }, []);

  const focusChord = useCallback(
    (target: Pick<ChordTarget, "section" | "line" | "token">) => {
      requestAnimationFrame(() => {
        const selector = `button.chord-hit[data-chord-section="${target.section}"][data-chord-line="${target.line}"][data-chord-token="${target.token}"]`;
        chartRef.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
      });
    },
    [chartRef],
  );

  const cancelChordGesture = useCallback(
    (restoreFocus = false) => {
      const g = gestureRef.current;
      if (!g) return;
      if (g.phase === "pressed") window.clearTimeout(g.timer);
      const returnTo = g.phase !== "pressed" ? g.target : null;
      gestureRef.current = null;
      setLifted(null);
      if (restoreFocus && returnTo) focusChord(returnTo);
    },
    [focusChord],
  );

  useEffect(() => clearHint, [clearHint]);

  useEffect(() => {
    if (savedScroll.current && savedScroll.current.ref !== song.ref) {
      savedScroll.current = null;
    }
    setActive(null);
    cancelChordGesture(false);
    setPicker(null);
    clearHint();
  }, [song.ref, clearHint, cancelChordGesture]);

  useEffect(() => {
    setPicker(null);
  }, [song.body]);

  useEffect(() => {
    if (notation === "notes") clearHint();
    else {
      setActive(null);
      cancelChordGesture(false);
      setPicker(null);
    }
  }, [notation, clearHint, cancelChordGesture]);

  const shownActive = edit ? active : null;
  const shownLifted = edit ? lifted : null;
  const shownPicker = edit ? picker : null;

  const cancelLiftEscape = useCallback(() => {
    if (gestureRef.current && gestureRef.current.phase !== "pressed") cancelChordGesture(true);
  }, [cancelChordGesture]);

  useEscape(cancelLiftEscape);

  // Restore the sheet's scroll position when typing closes on the same song.
  useLayoutEffect(() => {
    if (shownActive !== null) return;
    const saved = savedScroll.current;
    if (!saved) return;
    savedScroll.current = null;
    if (saved.ref !== song.ref) return;
    const scroller = document.getElementById("sheet-scroll");
    if (scroller) scroller.scrollTop = saved.top;
  }, [shownActive, song.ref]);

  // Any tap after the hint appears clears it.
  useEffect(() => {
    if (!hint) return;
    let armed = false;
    const arm = window.setTimeout(() => {
      armed = true;
    }, 0);
    const dismiss = () => {
      if (armed) clearHint();
    };
    document.addEventListener("pointerdown", dismiss, { passive: true, capture: true });
    document.addEventListener("touchstart", dismiss, { passive: true, capture: true });
    return () => {
      window.clearTimeout(arm);
      document.removeEventListener("pointerdown", dismiss, { capture: true });
      document.removeEventListener("touchstart", dismiss, { capture: true });
    };
  }, [hint, clearHint]);

  const activate = useCallback(
    (section: number, line: number, element: HTMLElement, x: number, y: number, from: number) => {
      const current = stateRef.current;
      if (!current.edit) return;
      const chartLine = current.song.body[section]?.lines[line];
      if (!chartLine || chartLine.lyrics === undefined) return;
      if (current.notation !== "notes") {
        showHint();
        return;
      }
      const caret = caretIndexAt(element, x, y, from, chartLine.lyrics.length);
      if (!savedScroll.current) {
        const scroller = document.getElementById("sheet-scroll");
        if (scroller) savedScroll.current = { ref: current.song.ref, top: scroller.scrollTop };
      }
      current.edit.onOpen();
      flushSync(() => setActive({ section, line, caret }));
      const input = chartRef.current?.querySelector<HTMLInputElement>(".quick-edit-input");
      if (input) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(caret, caret);
      }
    },
    [chartRef, showHint],
  );

  const editable = Boolean(edit);

  // Whether each of the last two presses came down while editing was off. A press that ends a take turns editing on before its
  // own touchstart, so only the capture phase of its pointerdown can tell. Such a press starts no double-tap and no hold.
  const offPresses = useRef([false, false]);
  useEffect(() => {
    const onPress = () => {
      offPresses.current = [offPresses.current[1], !stateRef.current.edit];
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, []);

  // Sheet words stay unselectable in read mode, before the first tap. Quiet fold is only for a real tap.
  useLayoutEffect(() => {
    debounceSheetTap(false);
  }, []);

  // Unified gesture listeners: double-tap for lyrics and press-hold/drag/release for chords.
  useEffect(() => {
    const el = chartRef.current;
    if (!el || !editable) return;
    let track: TouchTrack | null = null;
    let lastTap: LastTap | null = null;
    let finger: { id: number; x: number; y: number } | null = null;

    const hitTargetColumn = (target: ChordTarget, clientX: number, clientY: number) => {
      const chartRect = el.getBoundingClientRect();
      if (clientX < chartRect.left - 8 || clientX > chartRect.right + 8 || clientY < chartRect.top || clientY > chartRect.bottom) {
        return null;
      }
      const pieces = [...el.querySelectorAll<HTMLElement>(`[data-chord-row="${target.section}:${target.line}"]`)];
      const piece = pieces.find((p) => {
        const r = p.getBoundingClientRect();
        return clientY >= r.top && clientY <= r.bottom && clientX >= r.left - 8 && clientX <= r.right + 8;
      });
      if (!piece) return null;
      const from = Number(piece.dataset.editFrom ?? "0");
      const lyricEl = piece.querySelector<HTMLElement>(".lyrics");
      const textEl = lyricEl ?? piece.querySelector<HTMLElement>(".chords");
      const localCol = columnIndexAt(textEl, clientX);
      if (lyricEl || !textEl) return { col: from + localCol, from, localCol };
      const current = stateRef.current;
      const stored = current.song.body[target.section]?.lines[target.line]?.chords ?? "";
      const shown = displayChordLine(stored, current.song, current.semitones, current.notation);
      const pieceText = textEl.textContent ?? "";
      const pieceAt = pieceText.length > 0 ? shown.indexOf(pieceText) : 0;
      const storedCol = mapShownColumn(stored, shown, (pieceAt >= 0 ? pieceAt : 0) + localCol);
      return { col: storedCol, from, localCol: storedCol - from };
    };

    /**
     * The chord whose 44 x 44 touch box, centred on the drawn chord, holds the point (nearest centre wins).
     * The box reaches over the lyric rows above and below, which sit on top, so the event target cannot tell.
     */
    const chordHitNear = (x: number, y: number): ChordTarget | null => {
      let best: { target: ChordTarget; dist: number } | null = null;
      for (const hit of el.querySelectorAll<HTMLElement>(".chord-hit")) {
        const r = hit.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const dx = Math.abs(x - (r.left + r.width / 2));
        const dy = Math.abs(y - (r.top + r.height / 2));
        if (dx > Math.max(r.width, CHORD_TOUCH_PX) / 2 || dy > Math.max(r.height, CHORD_TOUCH_PX) / 2) continue;
        const target = readChordTarget(hit);
        if (!target || target === "hint") continue;
        const dist = Math.hypot(dx, dy);
        if (!best || dist < best.dist) best = { target, dist };
      }
      return best?.target ?? null;
    };

    const promotePress = () => {
      const g = gestureRef.current;
      if (!g || g.phase !== "pressed") return false;
      window.clearTimeout(g.timer);
      // A hold is never a tap: the lyric double-tap tracking that ran beside the press ends here.
      track = null;
      lastTap = null;
      const current = stateRef.current;
      if (!current.edit) {
        gestureRef.current = null;
        return false;
      }
      if (g.target === "hint" || current.notation !== "notes") {
        gestureRef.current = null;
        showHint();
        return false;
      }
      const target = g.target;
      current.edit.onOpen();
      const next: ChordGesture = {
        phase: "lifted",
        source: g.source,
        id: g.id,
        startX: g.startX,
        startY: g.startY,
        startTime: g.startTime,
        target,
        targetCol: null,
        targetPieceFrom: null,
        targetLocalCol: null,
      };
      gestureRef.current = next;
      flushSync(() => setLifted({ ...target, targetCol: null, targetPieceFrom: null, targetLocalCol: null }));
      return true;
    };

    const moveLifted = (clientX: number, clientY: number) => {
      const g = gestureRef.current;
      if (!g || g.phase === "pressed") return;
      if (g.phase === "lifted" && Math.hypot(clientX - g.startX, clientY - g.startY) >= MOVE_SLOP_PX) {
        g.phase = "dragging";
      }
      if (g.phase !== "dragging") return;
      if (g.target.kind === "bars") return;
      const hit = hitTargetColumn(g.target, clientX, clientY);
      const nextCol = hit ? hit.col : null;
      const nextFrom = hit ? hit.from : null;
      const nextLocal = hit ? hit.localCol : null;
      if (g.targetCol === nextCol && g.targetPieceFrom === nextFrom && g.targetLocalCol === nextLocal) return;
      g.targetCol = nextCol;
      g.targetPieceFrom = nextFrom;
      g.targetLocalCol = nextLocal;
      setLifted({ ...g.target, targetCol: nextCol, targetPieceFrom: nextFrom, targetLocalCol: nextLocal });
    };

    const finishLifted = () => {
      const g = gestureRef.current;
      if (!g || g.phase === "pressed") return;
      gestureRef.current = null;
      setLifted(null);
      if (g.phase === "lifted") {
        setPicker(g.target);
        return;
      }
      if (g.target.kind === "chords" && g.targetCol !== null) {
        const current = stateRef.current;
        const chart = editSongChord(current.song, {
          kind: "move",
          section: g.target.section,
          line: g.target.line,
          token: g.target.token,
          column: g.targetCol,
        });
        if (chart !== null) current.edit?.onCommit(chart);
      }
    };

    const startChordPress = (source: "touch" | "mouse", id: number, x: number, y: number, time: number, target: ChordTarget | "hint") => {
      cancelChordGesture(false);
      const timer = window.setTimeout(() => promotePress(), HOLD_MS);
      gestureRef.current = { phase: "pressed", source, id, startX: x, startY: y, startTime: time, timer, target };
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        track = null;
        finger = null;
        lastTap = null;
        cancelChordGesture(false);
        return;
      }
      const touch = event.touches[0];
      finger = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
      if (offPresses.current[1]) {
        track = null;
        lastTap = null;
        return;
      }
      // A tap or double-tap acts as before: the lyric tracking runs whether or not a chord press starts too.
      // Only a hold (promotePress) turns the touch into a chord gesture. This start stays passive, so the finger can still scroll.
      const target = readTarget(event.target);
      if (target) {
        track = {
          id: touch.identifier,
          startX: touch.clientX,
          startY: touch.clientY,
          x: touch.clientX,
          y: touch.clientY,
          moved: false,
          ...target,
        };
      } else {
        track = null;
        lastTap = null;
      }
      const chordTarget = readChordTarget(event.target) ?? chordHitNear(touch.clientX, touch.clientY);
      if (chordTarget) startChordPress("touch", touch.identifier, touch.clientX, touch.clientY, event.timeStamp, chordTarget);
    };

    const onTouchMove = (event: TouchEvent) => {
      const dragging = finger ? [...event.changedTouches].find((t) => t.identifier === finger?.id) : undefined;
      if (dragging && finger && Math.hypot(dragging.clientX - finger.x, dragging.clientY - finger.y) > MOVE_SLOP_PX) {
        finger = null;
        sheetTapDragged();
      }
      const g = gestureRef.current;
      if (g && g.source === "touch") {
        const touch = [...event.changedTouches].find((t) => t.identifier === g.id);
        if (!touch) return;
        const dist = Math.hypot(touch.clientX - g.startX, touch.clientY - g.startY);
        const held = event.timeStamp - g.startTime >= HOLD_MS;
        if (g.phase !== "pressed") {
          if (held) {
            event.preventDefault();
            moveLifted(touch.clientX, touch.clientY);
            return;
          }
          // A page stall can fire the hold timer before a move the finger made sooner. That move is not a hold, as in onTouchEnd.
          if (dist < MOVE_SLOP_PX) return;
          cancelChordGesture(false);
        } else if (dist >= MOVE_SLOP_PX) {
          // A scroll or swipe: no chord press; the lyric tracking below sees the move too.
          window.clearTimeout(g.timer);
          gestureRef.current = null;
        } else if (held) {
          if (promotePress()) event.preventDefault();
          return;
        }
      }
      if (!track) return;
      const touch = [...event.changedTouches].find((t) => t.identifier === track!.id);
      if (!touch) return;
      track.x = touch.clientX;
      track.y = touch.clientY;
      if (Math.hypot(touch.clientX - track.startX, touch.clientY - track.startY) > MOVE_SLOP_PX) {
        track.moved = true;
        lastTap = null;
        sheetTapDragged();
      }
    };

    const onTouchCancel = () => {
      track = null;
      finger = null;
      lastTap = null;
      cancelChordGesture(false);
    };

    const onTouchEnd = (event: TouchEvent) => {
      finger = null;
      const g = gestureRef.current;
      if (g && g.source === "touch") {
        const touch = [...event.changedTouches].find((t) => t.identifier === g.id);
        if (!touch) return;
        if (g.phase === "pressed") {
          const dist = Math.hypot(touch.clientX - g.startX, touch.clientY - g.startY);
          window.clearTimeout(g.timer);
          if (dist < MOVE_SLOP_PX && event.timeStamp - g.startTime >= HOLD_MS) {
            promotePress();
          } else {
            // A short touch is a tap: no chord press; the lyric double-tap below decides.
            gestureRef.current = null;
          }
        }
        if (gestureRef.current && gestureRef.current.phase !== "pressed") {
          // A page stall can fire the hold timer before the finger lifts. A lift sooner than the hold is still a tap.
          if (event.timeStamp - gestureRef.current.startTime < HOLD_MS) cancelChordGesture(false);
          else {
            event.preventDefault();
            finishLifted();
            return;
          }
        }
      }
      if (!track) return;
      const touch = [...event.changedTouches].find((t) => t.identifier === track!.id);
      if (!touch) return;
      const finished = track;
      track = null;
      if (finished.moved) {
        lastTap = null;
        return;
      }
      debounceSheetTap();
      const now = event.timeStamp;
      const x = touch.clientX;
      const y = touch.clientY;
      if (
        lastTap &&
        lastTap.key === finished.key &&
        now - lastTap.at <= DOUBLE_TAP_MS &&
        Math.hypot(x - lastTap.x, y - lastTap.y) <= DOUBLE_TAP_SLOP_PX
      ) {
        lastTap = null;
        event.preventDefault();
        activate(finished.section, finished.line, finished.element, x, y, finished.from);
        return;
      }
      lastTap = { at: now, x, y, key: finished.key };
    };

    const onMouseDown = (event: globalThis.MouseEvent) => {
      if (event.button !== 0 || offPresses.current[1]) return;
      const chordTarget = readChordTarget(event.target);
      if (!chordTarget) return;
      startChordPress("mouse", 0, event.clientX, event.clientY, event.timeStamp, chordTarget);
    };

    const onMouseMove = (event: globalThis.MouseEvent) => {
      const g = gestureRef.current;
      if (!g || g.source !== "mouse") return;
      if (g.phase === "pressed") {
        if (Math.hypot(event.clientX - g.startX, event.clientY - g.startY) >= MOVE_SLOP_PX) {
          window.clearTimeout(g.timer);
          gestureRef.current = null;
        }
        return;
      }
      moveLifted(event.clientX, event.clientY);
    };

    const onMouseUp = () => {
      const g = gestureRef.current;
      if (!g || g.source !== "mouse") return;
      if (g.phase === "pressed") {
        window.clearTimeout(g.timer);
        gestureRef.current = null;
        return;
      }
      finishLifted();
    };

    const onContextMenu = (event: globalThis.MouseEvent) => {
      if (gestureRef.current) event.preventDefault();
    };

    // A hold over the edge of a lyric row near a chord must not start a text selection.
    const onSelectStart = (event: Event) => {
      if (gestureRef.current?.source === "touch") event.preventDefault();
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchcancel", onTouchCancel, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: false });
    el.addEventListener("mousedown", onMouseDown);
    el.addEventListener("contextmenu", onContextMenu);
    el.addEventListener("selectstart", onSelectStart);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      cancelChordGesture(false);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchcancel", onTouchCancel);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("mousedown", onMouseDown);
      el.removeEventListener("contextmenu", onContextMenu);
      el.removeEventListener("selectstart", onSelectStart);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [chartRef, editable, activate, showHint, cancelChordGesture]);

  const onDoubleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!edit || offPresses.current.includes(true)) return;
      const target = readTarget(event.target);
      if (!target) return;
      activate(target.section, target.line, target.element, event.clientX, event.clientY, target.from);
    },
    [edit, activate],
  );

  const commit = useCallback((section: number, line: number, nextLyrics: string) => {
    setActive(null);
    const current = stateRef.current;
    if (!current.edit) return;
    const chart = editSongChart(current.song, { section, line, lyrics: nextLyrics });
    if (chart !== null) current.edit.onCommit(chart);
  }, []);

  const cancel = useCallback(() => setActive(null), []);

  const onChordKeyDown = useCallback((target: ChordTarget, event: KeyboardEvent<HTMLButtonElement>) => {
    const current = stateRef.current;
    if (!current.edit || current.notation !== "notes") return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      current.edit.onOpen();
      setPicker(target);
      return;
    }
    if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && target.kind === "chords") {
      event.preventDefault();
      const chartLine = current.song.body[target.section]?.lines[target.line];
      const tokens = [...(chartLine?.chords ?? "").matchAll(/\S+/g)];
      const tok = tokens[target.token];
      if (!tok) return;
      const lyricLen = chartLine.lyrics?.length;
      const nextCol = event.key === "ArrowLeft" ? Math.max(0, tok.index - 1) : lyricLen == null ? tok.index + 1 : Math.min(lyricLen, tok.index + 1);
      current.edit.onOpen();
      const chart = editSongChord(current.song, {
        kind: "move",
        section: target.section,
        line: target.line,
        token: target.token,
        column: nextCol,
      });
      if (chart !== null) current.edit.onCommit(chart);
    }
  }, []);

  const pickChord = useCallback(
    (chordName: string) => {
      const target = picker;
      setPicker(null);
      const current = stateRef.current;
      if (!target || !current.edit) return;
      const chart = editSongChord(current.song, {
        kind: "replace",
        section: target.section,
        line: target.line,
        token: target.token,
        chord: chordName,
        semitones: current.semitones,
      });
      if (chart !== null) current.edit.onCommit(chart);
      focusChord(target);
    },
    [picker, focusChord],
  );

  const closePicker = useCallback(() => {
    const target = picker;
    setPicker(null);
    if (target) focusChord(target);
  }, [picker, focusChord]);

  const chordEdit: ChordEditController | undefined = edit
    ? { lifted: shownLifted, onKeyDown: onChordKeyDown }
    : undefined;

  return {
    active: shownActive,
    hint: Boolean(edit && hint),
    lifted: shownLifted,
    picker: shownPicker,
    chordEdit,
    inset,
    onDoubleClick: edit ? onDoubleClick : undefined,
    commit,
    cancel,
    pickChord,
    closePicker,
  };
}

/** Accessible interactive overlays over each chord token, leaving the row's Text node untouched. */
export function ChordHits({
  section,
  line,
  kind,
  tokens,
  pieceFrom,
  chordEdit,
}: {
  section: number;
  line: number;
  kind: "chords" | "bars";
  tokens: { token: number; shown: string; localAt: number }[];
  pieceFrom: number;
  chordEdit: ChordEditController;
}) {
  const lifted = chordEdit.lifted;
  const [roving, setRoving] = useState(tokens[0]?.token ?? 0);
  const tokenIds = tokens.map((tok) => tok.token).join(",");
  useEffect(() => {
    const ids = tokenIds.length === 0 ? [] : tokenIds.split(",").map(Number);
    if (!ids.includes(roving)) setRoving(ids[0] ?? 0);
  }, [tokenIds, roving]);
  const showGhost =
    kind === "chords" &&
    lifted &&
    lifted.section === section &&
    lifted.line === line &&
    lifted.targetPieceFrom === pieceFrom &&
    lifted.targetLocalCol !== null;

  return (
    <>
      {tokens.map((tok) => {
        const isLifted =
          lifted !== null &&
          lifted.section === section &&
          lifted.line === line &&
          lifted.token === tok.token &&
          lifted.kind === kind;
        const target: ChordTarget = { section, line, token: tok.token, kind, shown: tok.shown };
        return (
          <button
            key={tok.token}
            type="button"
            className="chord-hit"
            aria-label={`Chord ${tok.shown}`}
            data-chord-section={section}
            data-chord-line={line}
            data-chord-token={tok.token}
            data-chord-kind={kind}
            data-chord-label={tok.shown}
            data-chord-lifted={isLifted ? "true" : undefined}
            tabIndex={tok.token === roving ? 0 : -1}
            style={{ left: `${tok.localAt}ch`, width: `${tok.shown.length}ch` }}
            onFocus={() => setRoving(tok.token)}
            onKeyDown={(event) => chordEdit.onKeyDown(target, event)}
          />
        );
      })}
      {showGhost ? (
        <span
          className="chord-drop-ghost"
          aria-hidden="true"
          data-chord-label={lifted.shown}
          style={{ left: `${lifted.targetLocalCol}ch` }}
        />
      ) : null}
    </>
  );
}

/** Polite live announcement while a chord is lifted, plus the Change chord picker dialog. */
export function ChordEditOverlays({
  song,
  semitones,
  lifted,
  picker,
  onPick,
  onClose,
}: {
  song: Song;
  semitones: number;
  lifted: LiftedChord | null;
  picker: ChordTarget | null;
  onPick: (chord: string) => void;
  onClose: () => void;
}) {
  return (
    <>
      {lifted ? (
        <p className="quick-edit-sr" role="status" aria-live="polite">
          Moving {lifted.shown}
        </p>
      ) : null}
      {picker
        ? createPortal(
            <ChordPicker song={song} semitones={semitones} current={picker.shown} onPick={onPick} onClose={onClose} />,
            document.body,
          )
        : null}
    </>
  );
}

/** Dialog for changing one chord: In this song, In this key, typed chord + Use, and Cancel. */
function ChordPicker({
  song,
  semitones,
  current,
  onPick,
  onClose,
}: {
  song: Song;
  semitones: number;
  current: string;
  onPick: (chord: string) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const songGroupId = useId();
  const keyGroupId = useId();
  const [typed, setTyped] = useState("");
  const [invalid, setInvalid] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const keyboard = useKeyboardInset();

  useEscape(onClose);

  /** The keyboard opens after the text box takes focus and the sheet then shrinks above it, so bring the box back into view. */
  useLayoutEffect(() => {
    if (!keyboard || !dialogRef.current) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && dialogRef.current.contains(focused)) {
      (focused.closest("form") ?? focused).scrollIntoView({ block: "nearest" });
    }
    dialogRef.current.querySelector("form")?.scrollIntoView({ block: "nearest" });
  }, [keyboard]);

  useLayoutEffect(() => {
    const first =
      dialogRef.current?.querySelector<HTMLElement>('[aria-current="true"]') ??
      dialogRef.current?.querySelector<HTMLElement>("button, input");
    first?.focus({ preventScroll: true });
  }, []);

  const { inSong, inKey } = chordListForSong(song, semitones);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const clean = typed.trim();
    if (!isChord(clean)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    onPick(clean);
  };

  return (
    <div
      className="chord-picker-backdrop"
      style={{ "--keyboard": `${keyboard}px` } as CSSProperties}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="chord-picker" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={trapTab}>
        <h2 id={titleId} className="chord-picker-title">
          {WORDS.changeChord}
        </h2>
        {inSong.length > 0 ? (
          <div className="chord-picker-group" role="group" aria-labelledby={songGroupId}>
            <h3 id={songGroupId} className="chord-picker-heading">
              {WORDS.inThisSong}
            </h3>
            <div className="chord-picker-list">
              {inSong.map((chord) => (
                <button
                  key={chord}
                  type="button"
                  className={chord === current ? "chord-picker-row is-current" : "chord-picker-row"}
                  aria-current={chord === current ? "true" : undefined}
                  onClick={() => onPick(chord)}
                >
                  {chord}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {inKey.length > 0 ? (
          <div className="chord-picker-group" role="group" aria-labelledby={keyGroupId}>
            <h3 id={keyGroupId} className="chord-picker-heading">
              {WORDS.inThisKey}
            </h3>
            <div className="chord-picker-list">
              {inKey.map((chord) => (
                <button
                  key={chord}
                  type="button"
                  className={chord === current ? "chord-picker-row is-current" : "chord-picker-row"}
                  aria-current={chord === current ? "true" : undefined}
                  onClick={() => onPick(chord)}
                >
                  {chord}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <form className="chord-picker-form" onSubmit={onSubmit} noValidate>
          <input
            type="text"
            className="chord-picker-input"
            aria-label={WORDS.changeChord}
            aria-invalid={invalid}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              if (invalid) setInvalid(false);
            }}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button type="submit" className="chord-picker-use">
            {WORDS.use}
          </button>
        </form>
        {invalid ? (
          <p className="chord-picker-error" role="alert">
            {WORDS.notAChord}
          </p>
        ) : null}
        <button type="button" className="chord-picker-cancel" onClick={onClose}>
          {WORDS.cancel}
        </button>
      </div>
    </div>
  );
}

/** Inline unwrapped editor for one chart line, with live re-aligned chords above and a Done button. */
export function LyricEditor({
  line,
  caret,
  song,
  scale,
  semitones,
  notation,
  inset,
  onCommit,
  onCancel,
}: {
  line: ChartLine;
  caret: number;
  song: Song;
  scale: number;
  semitones: number;
  notation: Notation;
  inset: number;
  onCommit: (nextLyrics: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(line.lyrics ?? "");
  const valueRef = useRef(value);
  valueRef.current = value;
  const endedRef = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const chordsRef = useRef<HTMLDivElement>(null);

  const finish = useCallback(
    (save: boolean) => {
      if (endedRef.current) return;
      endedRef.current = true;
      const next = valueRef.current;
      inputRef.current?.blur();
      if (save) onCommit(next);
      else onCancel();
    },
    [onCommit, onCancel],
  );

  const cancel = useCallback(() => finish(false), [finish]);
  useEscape(cancel);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    if (document.activeElement !== input) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(caret, caret);
    }
  }, [caret]);

  // Keep the typing line and Done button inside the visible viewport when the keyboard is up.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const scroller = document.getElementById("sheet-scroll");
    if (!box || !scroller) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const visibleTop = scrollerRect.top + 8;
    const viewportBottom = window.visualViewport
      ? window.visualViewport.offsetTop + window.visualViewport.height
      : window.innerHeight - inset;
    const visibleBottom = Math.min(scrollerRect.bottom, viewportBottom) - 12;
    const rect = box.getBoundingClientRect();
    if (rect.bottom > visibleBottom) {
      scroller.scrollTop += rect.bottom - visibleBottom;
    } else if (rect.top < visibleTop) {
      scroller.scrollTop -= visibleTop - rect.top;
    }
  }, [inset]);

  // End typing on tap outside (via blur), navigation, window resize, or page hide.
  useEffect(() => {
    const onOutside = (event: Event) => {
      if (event.target instanceof Node && boxRef.current?.contains(event.target)) return;
      inputRef.current?.blur();
    };
    const onEnd = () => finish(true);
    // A soft keyboard opening shrinks the window's height only (Android Chrome, Fold 7). That must not end the typing it was opened for.
    // A width change is a real change of screen (rotate, fold or unfold, split view), and still ends it.
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      finish(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") finish(true);
    };
    document.addEventListener("pointerdown", onOutside, { passive: true, capture: true });
    document.addEventListener("touchstart", onOutside, { passive: true, capture: true });
    window.addEventListener("resize", onResize);
    window.addEventListener("popstate", onEnd);
    window.addEventListener("hashchange", onEnd);
    window.addEventListener("pagehide", onEnd);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("pointerdown", onOutside, { capture: true });
      document.removeEventListener("touchstart", onOutside, { capture: true });
      window.removeEventListener("resize", onResize);
      window.removeEventListener("popstate", onEnd);
      window.removeEventListener("hashchange", onEnd);
      window.removeEventListener("pagehide", onEnd);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [finish]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text/plain");
    if (!/[\r\n]/.test(pasted)) return;
    event.preventDefault();
    const clean = pasted.replace(/\r\n?|\n/g, " ");
    const box = event.currentTarget;
    const start = box.selectionStart ?? value.length;
    const end = box.selectionEnd ?? value.length;
    const next = value.slice(0, start) + clean + value.slice(end);
    const nextCaret = start + clean.length;
    flushSync(() => setValue(next));
    box.setSelectionRange(nextCaret, nextCaret);
  };

  const syncScroll = () => {
    if (chordsRef.current && inputRef.current) {
      chordsRef.current.scrollLeft = inputRef.current.scrollLeft;
    }
  };

  const fontSize = `${Math.max(16, chartFont(scale))}px`;
  const preview = line.chords !== undefined ? retypeLine(line, value) : null;

  return (
    <div ref={boxRef} className="quick-edit">
      <div className="quick-edit-track">
        {preview?.chords !== undefined ? (
          <div ref={chordsRef} className="quick-edit-chords" style={{ fontSize }} aria-hidden="true">
            {displayChordLine(preview.chords, song, semitones, notation)}
          </div>
        ) : null}
        <input
          ref={inputRef}
          type="text"
          className="quick-edit-input"
          aria-label={WORDS.editLyrics}
          style={{ fontSize }}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            requestAnimationFrame(syncScroll);
          }}
          onScroll={syncScroll}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onBlur={() => finish(true)}
        />
      </div>
      <button
        type="button"
        className="quick-edit-done"
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => finish(true)}
      >
        {WORDS.done}
      </button>
    </div>
  );
}

/** Transient hint shown when double-tapping a line or holding a chord in Nashville or Chords only view. */
export function QuickEditHint() {
  return (
    <p className="quick-edit-hint" role="status">
      {WORDS.switchToChords}
    </p>
  );
}
