import { songToChordPro } from "./chordpro";
import { placeChords, type PlacedChord } from "./song-text";
import type { ChartLine, ChartSection, Song } from "./types";

export interface LyricEdit {
  section: number;
  line: number;
  lyrics: string;
}

export interface SheetEdit {
  onOpen: () => void;
  onCommit: (chart: string | undefined) => void;
}

/**
 * Retypes one chart line's lyrics by diffing old and new text, keeping chords outside the changed span on
 * their syllables, moving chords whose syllable was deleted onto the first character after the cut, and
 * enforcing chord spacing through `placeChords`.
 */
export function retypeLine(line: ChartLine, nextLyrics: string): ChartLine {
  const oldLyrics = line.lyrics ?? "";
  const cleaned = nextLyrics.replace(/\r\n?|\n/g, " ").trimEnd();
  if (cleaned === oldLyrics && line.lyrics !== undefined) return line;

  const { chords: rawChords, lyrics: _lyrics, ...rest } = line;
  const tokens: PlacedChord[] = rawChords
    ? [...rawChords.matchAll(/\S+/g)].map((match) => ({ name: match[0], at: match.index }))
    : [];

  if (tokens.length === 0) return { ...rest, lyrics: cleaned };

  let prefix = 0;
  const minLen = Math.min(oldLyrics.length, cleaned.length);
  while (prefix < minLen && oldLyrics[prefix] === cleaned[prefix]) prefix += 1;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLyrics[oldLyrics.length - 1 - suffix] === cleaned[cleaned.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const oldEnd = oldLyrics.length - suffix;
  const newEnd = cleaned.length - suffix;
  const delta = newEnd - oldEnd;

  const placed: PlacedChord[] = tokens.map(({ name, at }) => ({
    name,
    at: at < prefix ? at : at >= oldEnd ? at + delta : Math.min(at, newEnd),
  }));

  const { line: out } = placeChords(placed, cleaned);
  return out.lyrics === "" ? { ...rest, chords: out.chords } : { ...rest, chords: out.chords, lyrics: out.lyrics };
}

/** Applies a single lyric edit to a song body without changing section or line counts. */
export function applyLyricEdit(body: ChartSection[], edit: LyricEdit): ChartSection[] {
  const section = body[edit.section];
  const current = section?.lines[edit.line];
  if (!section || !current) return body;
  const nextLine = retypeLine(current, edit.lyrics);
  if (nextLine === current) return body;
  return body.map((sec, s) =>
    s !== edit.section ? sec : { ...sec, lines: sec.lines.map((ln, l) => (l === edit.line ? nextLine : ln)) },
  );
}

/** Returns the updated song as ChordPro text, or null when the line did not change. */
export function editSongChart(song: Song, edit: LyricEdit): string | null {
  const nextBody = applyLyricEdit(song.body, edit);
  if (nextBody === song.body) return null;
  const { ref: _ref, id: _id, copy: _copy, ...content } = song;
  return songToChordPro({ ...content, body: nextBody });
}
