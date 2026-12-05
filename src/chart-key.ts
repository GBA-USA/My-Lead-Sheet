import type { SongContent } from "./chordpro";

const LINE_FIELDS = ["chords", "lyrics", "bars", "note"] as const;

/**
 * The chart as a sheet shows it, the same text `printOf` hashes. Title and artist are not part of it, and spacing
 * at the end of a line is not either. Two songs with the same stamp are the same chart.
 */
export function chartStamp(song: SongContent): string {
  const shown = song.body
    .map((section) => [section.heading.trim(), section.lines.map((line) => LINE_FIELDS.map((field) => line[field]?.trimEnd() ?? "")).filter((fields) => fields.some(Boolean))] as const)
    .filter(([heading, lines]) => heading || lines.length > 0);
  return JSON.stringify(shown);
}

/**
 * True when `song` would collapse into a row `me` already shared: the chart shows something, and the title matches.
 * A blank chart and a different title are new rows on the server, so the picker does not mark them.
 */
export function chartAlreadyShared(song: SongContent, shared: { sharedBy: string; song: SongContent }[], me: string): boolean {
  const stamp = chartStamp(song);
  if (stamp === "[]") return false;
  return shared.some((item) => item.sharedBy === me && item.song.title === song.title && chartStamp(item.song) === stamp);
}
