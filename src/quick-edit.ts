import { songToChordPro } from "./chordpro";
import { chordsOfKey, displayChordLine, transposeChordSymbol } from "./music";
import { isChord, placeChords, type PlacedChord } from "./song-text";
import type { ChartLine, ChartSection, Song } from "./types";

export interface LyricEdit {
  section: number;
  line: number;
  lyrics: string;
}

export type ChordEdit =
  | { kind: "replace"; section: number; line: number; token: number; chord: string; semitones?: number }
  | { kind: "move"; section: number; line: number; token: number; column: number };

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

/** Every chord token the song holds, chord rows and bar rows, in order of use. */
function* songChordTokens(song: Song): Generator<string> {
  for (const section of song.body) {
    for (const line of section.lines) {
      if (line.chords !== undefined) for (const match of line.chords.matchAll(/\S+/g)) if (isChord(match[0])) yield match[0];
      if (line.bars !== undefined) for (const match of line.bars.matchAll(/[^\s|]+/g)) if (isChord(match[0])) yield match[0];
    }
  }
}

/**
 * Converts a chord picked in a transposed view back into the song's own key. A chord the song already holds keeps the
 * song's spelling (a C major song's Bb shown 2 up as C stays Bb, not A#); any other name is spelled for the key.
 */
export function storedChordName(picked: string, song: Song, semitones: number): string {
  const clean = picked.trim();
  if (((semitones % 12) + 12) % 12 === 0) return clean;
  for (const token of songChordTokens(song)) {
    // A shorter transposed name is padded so its column stays put ("Bb" shows as "C "), and the picker shows the name alone.
    if (displayChordLine(token, song, semitones, "notes").trim() === clean) return token;
  }
  const flats = chordsOfKey(song.keyRoot, song.keyMode).some((chord) => chord.includes("b"));
  return transposeChordSymbol(clean, -semitones, flats);
}

/** Lists chords in first-use order from the song, then the remaining diatonic chords of the shown key. */
export function chordListForSong(song: Song, semitones: number): { inSong: string[]; inKey: string[] } {
  const seen = new Set<string>();
  const inSong: string[] = [];
  const addLine = (raw: string, pattern: RegExp) => {
    const shown = displayChordLine(raw, song, semitones, "notes");
    for (const match of shown.matchAll(pattern)) {
      const token = match[0];
      if (!isChord(token) || seen.has(token)) continue;
      seen.add(token);
      inSong.push(token);
    }
  };
  for (const section of song.body) {
    for (const line of section.lines) {
      if (line.chords !== undefined) addLine(line.chords, /\S+/g);
    }
  }
  if (inSong.length === 0) {
    for (const section of song.body) {
      for (const line of section.lines) {
        if (line.bars !== undefined) addLine(line.bars, /[^\s|]+/g);
      }
    }
  }
  const inKey = chordsOfKey(song.keyRoot, song.keyMode, semitones).filter((chord) => !seen.has(chord));
  return { inSong, inKey };
}

/** Replaces a single chord token by index in a chord row or bar row, keeping spacing and bar lines intact. */
export function replaceChordInLine(line: ChartLine, tokenIndex: number, nextName: string): ChartLine {
  const name = nextName.trim();
  if (!isChord(name) || tokenIndex < 0) return line;
  if (line.chords !== undefined) {
    const tokens: PlacedChord[] = [...line.chords.matchAll(/\S+/g)].map((m) => ({ name: m[0], at: m.index }));
    if (tokenIndex >= tokens.length || !isChord(tokens[tokenIndex].name)) return line;
    if (tokens[tokenIndex].name === name) return line;
    const placed = tokens.map((tok, i) => (i === tokenIndex ? { ...tok, name } : tok));
    const { chords: _c, lyrics: rawLyrics, ...rest } = line;
    const baseLyrics = (rawLyrics ?? "").trimEnd();
    const { line: out } = placeChords(placed, baseLyrics);
    return rawLyrics === undefined || out.lyrics === ""
      ? { ...rest, chords: out.chords }
      : { ...rest, chords: out.chords, lyrics: out.lyrics };
  }
  if (line.bars !== undefined) {
    const matches = [...line.bars.matchAll(/[^\s|]+/g)];
    const match = matches[tokenIndex];
    if (!match || !isChord(match[0]) || match[0] === name) return line;
    const bars = line.bars.slice(0, match.index) + name + line.bars.slice(match.index + match[0].length);
    return { ...line, bars };
  }
  return line;
}

/** Moves one chord token in a chord row to `targetCol`, preserving every other chord's syllable and spacing. */
export function moveChordInLine(line: ChartLine, tokenIndex: number, targetCol: number): ChartLine {
  if (line.chords === undefined || tokenIndex < 0) return line;
  const tokens = [...line.chords.matchAll(/\S+/g)].map((m, id) => ({ id, name: m[0], at: m.index }));
  if (tokenIndex >= tokens.length || !isChord(tokens[tokenIndex].name)) return line;
  const col = Math.max(0, Math.round(targetCol));
  if (col === tokens[tokenIndex].at) return line;
  const ordered = tokens
    .map((tok) => ({ ...tok, at: tok.id === tokenIndex ? col : tok.at, moved: tok.id === tokenIndex }))
    .sort((a, b) => a.at - b.at || (a.moved === b.moved ? a.id - b.id : a.moved ? 1 : -1))
    .map(({ name, at }) => ({ name, at }));
  const { chords: _c, lyrics: rawLyrics, ...rest } = line;
  const baseLyrics = (rawLyrics ?? "").trimEnd();
  const { line: out } = placeChords(ordered, baseLyrics);
  const next: ChartLine =
    rawLyrics === undefined || out.lyrics === ""
      ? { ...rest, chords: out.chords }
      : { ...rest, chords: out.chords, lyrics: out.lyrics };
  if (next.chords === line.chords && next.lyrics === line.lyrics) return line;
  return next;
}

/** Applies one chord replace or move to a song body without changing section or line counts. */
export function applyChordEdit(song: Song, edit: ChordEdit): ChartSection[] {
  const section = song.body[edit.section];
  const current = section?.lines[edit.line];
  if (!section || !current) return song.body;
  const nextLine =
    edit.kind === "replace"
      ? replaceChordInLine(current, edit.token, storedChordName(edit.chord, song, edit.semitones ?? 0))
      : moveChordInLine(current, edit.token, edit.column);
  if (nextLine === current) return song.body;
  return song.body.map((sec, s) =>
    s !== edit.section ? sec : { ...sec, lines: sec.lines.map((ln, l) => (l === edit.line ? nextLine : ln)) },
  );
}

/** Returns the updated song as ChordPro text after a chord edit, or null when nothing changed. */
export function editSongChord(song: Song, edit: ChordEdit): string | null {
  const nextBody = applyChordEdit(song, edit);
  if (nextBody === song.body) return null;
  const { ref: _ref, id: _id, copy: _copy, ...content } = song;
  return songToChordPro({ ...content, body: nextBody });
}
