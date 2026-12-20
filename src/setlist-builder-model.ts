import type { SongRef } from "./types";

export const MAX_SETLIST_NAME = 60;

function formatMmSs(totalSec: number): string {
  const seconds = Math.max(0, Math.floor(totalSec));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** What a setlist row shows, and what it is called, for a song that has no length. */
export const NO_LENGTH = "-:--";
export const NO_LENGTH_LABEL = "No length";

/**
 * One song's length for its setlist row, as m:ss like the running total, or null when it has none: missing, not a
 * finite number (old saved data can hold anything), or under one second, so a row never shows a made-up 0:00.
 */
export function songLengthText(sec: unknown): string | null {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec < 1) return null;
  return formatMmSs(sec);
}

/** A setlist's whole running time: m:ss under an hour, then hours and minutes ("5 h 18 min"), never "318:00". */
function totalText(totalSec: number): string {
  const seconds = Math.max(0, Math.floor(totalSec));
  if (seconds < 3600) return formatMmSs(seconds);
  return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
}

function untimedPhrase(count: number): string {
  return `${count} song${count === 1 ? "" : "s"} untimed`;
}

/**
 * Running time for a setlist from each row's length, as m:ss under an hour and "5 h 18 min" from an hour on. Missing
 * rows and songs without a length count as untimed.
 * Returns null when the setlist has no songs.
 */
export function setlistRuntimeLabel(
  refs: readonly string[],
  runtimeSec: (ref: string) => number | null | undefined,
): string | null {
  if (refs.length === 0) return null;
  let totalSec = 0;
  let untimed = 0;
  for (const ref of refs) {
    const sec = runtimeSec(ref);
    if (typeof sec === "number" && sec > 0) totalSec += Math.floor(sec);
    else untimed += 1;
  }
  if (untimed === refs.length) return untimedPhrase(untimed);
  const timed = totalText(totalSec);
  if (untimed === 0) return timed;
  return `${timed} + ${untimedPhrase(untimed)}`;
}
export const HOLD_MS = 500;
const MOVE_LIMIT_PX = 10;

type NamedResult = { ok: true; name: string } | { ok: false; reason: "empty" | "too-long" };

/** Trims a setlist name and refuses empty names or names over 60 characters. */
export function named(raw: string): NamedResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { ok: false, reason: "empty" };
  if (trimmed.length > MAX_SETLIST_NAME) return { ok: false, reason: "too-long" };
  return { ok: true, name: trimmed };
}

/** Moves the row at `from` to `to`, leaving every other entry intact. */
export function moved(refs: readonly SongRef[], from: number, to: number): SongRef[] {
  if (!Number.isInteger(from) || !Number.isInteger(to)) return [...refs];
  if (from < 0 || from >= refs.length || to < 0 || to >= refs.length || from === to) return [...refs];
  const next = [...refs];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Appends each picked ref that is not already in `refs`, preserving the picked order. */
export function added(refs: readonly SongRef[], picked: readonly SongRef[]): SongRef[] {
  const seen = new Set<SongRef>(refs);
  const next = [...refs];
  for (const ref of picked) {
    if (seen.has(ref)) continue;
    seen.add(ref);
    next.push(ref);
  }
  return next;
}

/** Removes the single row at `index`, never other rows with the same song ref. */
export function removedAt(refs: readonly SongRef[], index: number): SongRef[] {
  if (!Number.isInteger(index) || index < 0 || index >= refs.length) return [...refs];
  return [...refs.slice(0, index), ...refs.slice(index + 1)];
}

export type DragState =
  | { kind: "idle" }
  | { kind: "pressing"; index: number; startY: number; startedAt: number; liftOnMove: boolean }
  | { kind: "dragging"; index: number; over: number };

export const IDLE_DRAG: DragState = { kind: "idle" };

/**
 * A press on a row. A finger lifts the row only after a still `HOLD_MS` hold, so a swipe still scrolls the list
 * and a tap moves nothing. A mouse has no swipe to protect, so moving it `MOVE_LIMIT_PX` lifts the row at once.
 */
export function dragPress(index: number, startY: number, startedAt: number, pointerType: string): DragState {
  return { kind: "pressing", index, startY, startedAt, liftOnMove: pointerType === "mouse" };
}

/** While pressing, a move past the limit lifts a mouse press and drops a finger press; while dragging, it tracks `over`. */
export function dragMove(state: DragState, currentY: number, over: number): DragState {
  if (state.kind === "pressing") {
    if (Math.abs(currentY - state.startY) < MOVE_LIMIT_PX) return state;
    return state.liftOnMove ? { kind: "dragging", index: state.index, over: state.index } : IDLE_DRAG;
  }
  if (state.kind === "dragging") {
    return state.over === over ? state : { ...state, over };
  }
  return state;
}
