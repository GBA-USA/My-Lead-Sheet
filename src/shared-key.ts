import { useSyncExternalStore } from "react";
import type { SongRef } from "./types";

/**
 * The key that outranks the phone's own for the song on screen: the band setlist's, or a Live session's. One publisher
 * holds it at a time, from a layout effect whose cleanup publishes null, so the song's first painted frame is in this
 * key and the next screen's is not.
 */
export type SharedKey = { ref: SongRef; semitones: number; from: "setlist" | "live" };

let shared: SharedKey | null = null;
const listeners = new Set<() => void>();

export function shareKey(key: SharedKey | null): void {
  shared = key;
  for (const listener of listeners) listener();
}

function onSharedKey(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The shared key while it is this song's. A key published for another song never reaches this one. */
export const sharedKeyFor = (ref: SongRef | null): SharedKey | null => (ref !== null && shared?.ref === ref ? shared : null);

export function useSharedKey(ref: SongRef | null): SharedKey | null {
  const now = () => sharedKeyFor(ref);
  return useSyncExternalStore(onSharedKey, now, now);
}

/** The key a song shows in: the shared one, else the player's own choice, else Settings' Transpose default. */
export const shownSemitones = (own: number | null, transposeDefault: number, key: SharedKey | null): number => key?.semitones ?? own ?? transposeDefault;
