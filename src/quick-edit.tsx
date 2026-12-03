import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import { chartFont } from "./chart-fit";
import { useEscape, useKeyboardInset } from "./hooks";
import { displayChordLine, type Notation } from "./music";
import { editSongChart, retypeLine, type SheetEdit } from "./quick-edit.js";
import type { ChartLine, Song } from "./types";
import "./quick-edit.css";

export type { SheetEdit };

const WORDS = {
  done: "Done",
  switchToChords: "Switch to Chords to edit",
  editLyrics: "Edit lyrics",
} as const;

const DOUBLE_TAP_MS = 400;
const DOUBLE_TAP_SLOP_PX = 30;
const MOVE_SLOP_PX = 10;
const HINT_MS = 2500;

export interface ActiveEdit {
  section: number;
  line: number;
  caret: number;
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

/**
 * Coordinates double-tap/double-click lyric editing on a chart, the Switch to Chords hint in Nashville/Chords only,
 * and keyboard room via `useKeyboardInset`. Does nothing when `edit` is undefined.
 */
export function useQuickEdit(chartRef: React.RefObject<HTMLDivElement | null>, song: Song, notation: Notation, edit?: SheetEdit) {
  const [active, setActive] = useState<ActiveEdit | null>(null);
  const [hint, setHint] = useState(false);
  const hintTimer = useRef(0);
  const savedScroll = useRef<{ ref: string; top: number } | null>(null);
  const inset = useKeyboardInset();

  const stateRef = useRef({ song, notation, edit, active });
  stateRef.current = { song, notation, edit, active };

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

  useEffect(() => clearHint, [clearHint]);

  useEffect(() => {
    if (savedScroll.current && savedScroll.current.ref !== song.ref) {
      savedScroll.current = null;
    }
    setActive(null);
    clearHint();
  }, [song.ref, clearHint]);

  useEffect(() => {
    if (notation === "notes") clearHint();
    else setActive(null);
  }, [notation, clearHint]);

  const shownActive = edit ? active : null;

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

  // Passive touchstart/touchmove listeners so scrolling is never blocked; double-tap uses event.timeStamp.
  useEffect(() => {
    const el = chartRef.current;
    if (!el || !edit) return;
    let track: TouchTrack | null = null;
    let lastTap: LastTap | null = null;

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) {
        track = null;
        lastTap = null;
        return;
      }
      const target = readTarget(event.target);
      if (!target) {
        track = null;
        lastTap = null;
        return;
      }
      const touch = event.touches[0];
      track = {
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        x: touch.clientX,
        y: touch.clientY,
        moved: false,
        ...target,
      };
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!track) return;
      const touch = [...event.changedTouches].find((t) => t.identifier === track!.id);
      if (!touch) return;
      track.x = touch.clientX;
      track.y = touch.clientY;
      if (Math.hypot(touch.clientX - track.startX, touch.clientY - track.startY) > MOVE_SLOP_PX) {
        track.moved = true;
        lastTap = null;
      }
    };

    const onTouchCancel = () => {
      track = null;
      lastTap = null;
    };

    const onTouchEnd = (event: TouchEvent) => {
      if (!track) return;
      const touch = [...event.changedTouches].find((t) => t.identifier === track!.id);
      if (!touch) return;
      const finished = track;
      track = null;
      if (finished.moved) {
        lastTap = null;
        return;
      }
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

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("touchcancel", onTouchCancel, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: false });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchcancel", onTouchCancel);
      el.removeEventListener("touchend", onTouchEnd);
    };
  }, [chartRef, edit, activate]);

  const onDoubleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      if (!edit) return;
      const target = readTarget(event.target);
      if (!target) return;
      activate(target.section, target.line, target.element, event.clientX, event.clientY, target.from);
    },
    [edit, activate],
  );

  const commit = useCallback(
    (section: number, line: number, nextLyrics: string) => {
      setActive(null);
      const current = stateRef.current;
      if (!current.edit) return;
      const chart = editSongChart(current.song, { section, line, lyrics: nextLyrics });
      if (chart !== null) current.edit.onCommit(chart);
    },
    [],
  );

  const cancel = useCallback(() => setActive(null), []);

  return {
    active: shownActive,
    hint: edit && hint,
    inset,
    onDoubleClick: edit ? onDoubleClick : undefined,
    commit,
    cancel,
  };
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
    const onVisibility = () => {
      if (document.visibilityState === "hidden") finish(true);
    };
    document.addEventListener("pointerdown", onOutside, { passive: true, capture: true });
    document.addEventListener("touchstart", onOutside, { passive: true, capture: true });
    window.addEventListener("resize", onEnd);
    window.addEventListener("popstate", onEnd);
    window.addEventListener("hashchange", onEnd);
    window.addEventListener("pagehide", onEnd);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("pointerdown", onOutside, { capture: true });
      document.removeEventListener("touchstart", onOutside, { capture: true });
      window.removeEventListener("resize", onEnd);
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

/** Transient hint shown when double-tapping a line in Nashville or Chords only view. */
export function QuickEditHint() {
  return (
    <p className="quick-edit-hint" role="status">
      {WORDS.switchToChords}
    </p>
  );
}
