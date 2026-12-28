import type { Song } from "./types";

/** Case-insensitive, digits as numbers, fixed locale so the order is the same on every run. */
const names = new Intl.Collator("en", { numeric: true, sensitivity: "accent" });

/**
 * My Songs display order: title A to Z, then artist, then song id. The input array is left as it is, so stored
 * library order, setlists, backup and sync stay unchanged.
 */
export function songsInOrder(songs: readonly Song[]): Song[] {
  return [...songs].sort(
    (a, b) => names.compare(a.title, b.title) || names.compare(a.artist, b.artist) || a.id - b.id,
  );
}
