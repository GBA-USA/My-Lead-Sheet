import type { ChartLine, ChartSection, KeyMode, Song } from "./types";

/**
 * The chart as text, the way a player types or pastes it. The two-line form is the chart's own: a chord line over
 * its lyric line, columns as typed. Inline brackets, `[A]Honey, load [E]up`, become that pair. A blank line ends a
 * section; a heading line (VERSE 1, Chorus:, [Bridge]) starts one. `Note:` and `Bars:` lines keep a note and a bar
 * row that would otherwise read as words.
 */

export type SheetWarning = { line: number; message: string };
export type ParsedSheet = { sections: ChartSection[]; warnings: SheetWarning[] };

const CHORD = /^(?:[A-G][#b]?(?:maj|min|m|dim|aug|sus|add)?(?:6\/9|\d*)(?:(?:sus|add|b|#)\d+)*(?:\/[A-G][#b]?)?|N\.C\.)$/;
const SECTION_WORD = /^(?:intro|verse|pre-?chorus|chorus|bridge|middle 8|outro|solo|interlude|instrumental|tag|ending|hook|refrain|coda|break)(?:\s+\d+)?(?:\s*\(.*\))?:?$/i;

/** Whether a token is a chord as the chart stores it. */
export const isChord = (token: string) => CHORD.test(token);
/** Whether a line names a section by its usual word, such as Verse 2 or Chorus:. */
export const isSectionWord = (text: string) => SECTION_WORD.test(text.trim());
const NOTE = /^\s*note: ?/i;
const BARS = /^\s*bars: ?/i;
/** A chord in brackets. A `[` just before it is the lyric's own, so `[[D]` is a bracket and then the chord. */
const BRACKET = /\[([^[\]\s]+)\]/g;

type Read =
  | { kind: "blank" }
  | { kind: "heading"; text: string; raw: string }
  | { kind: "note"; text: string }
  | { kind: "bars"; text: string }
  | { kind: "chords"; text: string }
  | { kind: "bracket"; text: string }
  | { kind: "lyric"; text: string };

const isChordLine = (text: string) => text.trim() !== "" && text.trim().split(/\s+/).every((token) => CHORD.test(token));

function read(raw: string): Read {
  const text = raw.trimEnd();
  const trimmed = text.trim();
  if (trimmed === "") return { kind: "blank" };
  if (NOTE.test(text)) return { kind: "note", text: text.replace(NOTE, "") };
  if (BARS.test(text)) return { kind: "bars", text: text.replace(BARS, "") };
  if (trimmed.startsWith("|")) return { kind: "bars", text };
  if (isChordLine(text)) return { kind: "chords", text };
  const boxed = trimmed.match(/^\[([^\]]+)\]$/);
  if (boxed && !CHORD.test(boxed[1])) return { kind: "heading", text: boxed[1].trim(), raw: text };
  if ([...text.matchAll(BRACKET)].some((match) => CHORD.test(match[1]))) return { kind: "bracket", text };
  // A bracket that never closes is a slip in a line of words, such as [G RAIN, and no name.
  const unclosed = /\[[^\]]*$/.test(trimmed);
  if (!unclosed && ((/[A-Z]/.test(trimmed) && !/[a-z]/.test(trimmed)) || trimmed.endsWith(":") || SECTION_WORD.test(trimmed))) {
    return { kind: "heading", text: trimmed.replace(/:$/, "").trim(), raw: text };
  }
  return { kind: "lyric", text };
}

export type PlacedChord = { name: string; at: number };

/** Puts each chord name at its column, one space at least after the one before. */
function chordRow(chords: PlacedChord[]): string {
  let row = "";
  for (const { name, at } of chords) row = row.padEnd(at) + name;
  return row;
}

/** One bracket line as a two-line pair. A chord sits on the letter after its bracket. */
function fromBrackets(text: string): { line: ChartLine; warning?: string } {
  const chords: PlacedChord[] = [];
  let lyrics = "";
  let cursor = 0;
  for (const match of text.matchAll(BRACKET)) {
    if (!CHORD.test(match[1])) continue;
    lyrics += text.slice(cursor, match.index);
    chords.push({ name: match[1], at: lyrics.length });
    cursor = match.index + match[0].length;
  }
  lyrics = (lyrics + text.slice(cursor)).trimEnd();
  if (lyrics.trim() === "") return { line: { bars: chords.map((chord) => chord.name).join(" ") } };
  return placeChords(chords, lyrics);
}

/**
 * Chords at their lyric columns as a chord row over the lyric. When a name would run into the next chord, spaces go
 * into the lyric at a word gap between the two, which moves the later words right and keeps every chord on its
 * syllable. With no gap (two chords inside one word) the lyric stays and the line is warned.
 */
export function placeChords(placed: PlacedChord[], text: string): { line: { chords: string; lyrics: string }; warning?: string } {
  const chords = placed.map((chord) => ({ ...chord }));
  let lyrics = text;
  let warning: string | undefined;
  for (let k = 1; k < chords.length; k += 1) {
    const before = chords[k - 1];
    const short = before.at + before.name.length + 1 - chords[k].at;
    if (short <= 0) continue;
    if (chords[k].at >= lyrics.length) {
      chords[k].at += short;
      continue;
    }
    const gap = lyrics.lastIndexOf(" ", chords[k].at);
    if (gap > before.at) {
      lyrics = lyrics.slice(0, gap) + " ".repeat(short) + lyrics.slice(gap);
      for (const later of chords.slice(k)) later.at += short;
      continue;
    }
    const word = [...lyrics.matchAll(/\S+/g)].find((each) => each.index + each[0].length > chords[k].at)?.[0] ?? "";
    warning ??= `Chords too close inside '${word}'`;
    chords[k].at += short;
  }
  return { line: { chords: chordRow(chords), lyrics }, warning };
}

/** Tabs to spaces at the 8-column stops a text box draws them at, so a pasted chord keeps its column. */
export function untab(line: string): string {
  let out = "";
  for (const char of line) out += char === "\t" ? " ".repeat(8 - (out.length % 8)) : char;
  return out;
}

export function parseSheet(text: string): ParsedSheet {
  const rows = text.replace(/\r\n?/g, "\n").replace(/\xa0/g, " ").split("\n").map((line) => read(untab(line)));
  const sections: ChartSection[] = [];
  const warnings: SheetWarning[] = [];
  let current: ChartSection | null = null;
  const start = (heading: string) => {
    current = { heading, lines: [] };
    sections.push(current);
  };
  const add = (line: ChartLine) => {
    if (!current) start(`Verse ${sections.filter((section) => /^verse\b/i.test(section.heading)).length + 1}`);
    current!.lines.push(line);
  };
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (row.kind === "blank") current = null;
    else if (row.kind === "heading") start(row.text);
    else if (row.kind === "note") add({ note: row.text });
    else if (row.kind === "bars") add({ bars: row.text });
    else if (row.kind === "lyric") add({ lyrics: row.text });
    else if (row.kind === "bracket") {
      const { line, warning } = fromBrackets(row.text);
      add(line);
      if (warning) warnings.push({ line: i + 1, message: warning });
    } else {
      const below = rows[i + 1];
      if (below?.kind === "lyric" || below?.kind === "heading") {
        add({ chords: row.text, lyrics: below.kind === "heading" ? below.raw : below.text });
        i += 1;
      } else add({ bars: row.text });
    }
  }
  return { sections, warnings };
}

/** A heading as a line of chart text that `parseSheet` reads back as that heading. */
export function headingLine(heading: string): string {
  const readsBack = (text: string) => {
    const line = read(text);
    return line.kind === "heading" && line.text === heading;
  };
  return [heading, `${heading}:`, `[${heading}]`].find(readsBack) ?? `${heading}:`;
}

/** A chord row over its lyric as one bracket line, each chord in brackets before the letter it sits over. */
function bracketLine(chords: string, lyrics: string): string {
  let out = lyrics;
  for (const chord of [...chords.matchAll(/\S+/g)].reverse()) out = `${out.padEnd(chord.index).slice(0, chord.index)}[${chord[0]}]${out.slice(chord.index)}`;
  return out;
}

/** A pair as two lines when its lyric reads back as one, and as one bracket line when it would read as chords, a note or bars. */
function pairLines(chords: string, lyrics: string): string[] {
  const below = read(lyrics).kind;
  return below === "lyric" || below === "heading" ? [chords, lyrics] : [bracketLine(chords, lyrics)];
}

/** The chart as the editor's text, which `parseSheet` reads back as the same chart. */
export function sectionsToText(sections: ChartSection[]): string {
  return sections
    .map((section) => {
      const out = [headingLine(section.heading)];
      section.lines.forEach((line, index) => {
        if (line.chords !== undefined) out.push(...(line.lyrics === undefined ? [line.chords] : pairLines(line.chords, line.lyrics)));
        else if (line.lyrics !== undefined) out.push(line.lyrics);
        if (line.bars !== undefined) {
          const next = section.lines[index + 1];
          const pairsWithNext = line.note === undefined && next?.chords === undefined && next?.lyrics !== undefined;
          const bare = line.bars.trim().startsWith("|") || (isChordLine(line.bars) && !pairsWithNext);
          out.push(bare ? line.bars : `Bars: ${line.bars}`);
        }
        if (line.note !== undefined) out.push(`Note: ${line.note}`);
      });
      return out.join("\n");
    })
    .join("\n\n");
}

/** The twelve key roots the editor offers. A typed root could be one the stored-song check refuses, which drops the song. */
export const KEY_ROOTS = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;

export type SongMeta = { title: string; artist: string; keyRoot: string; keyMode: KeyMode; tempo: number | null; timeSignature: string };

/** What one source knows about a song. A missing field means the source does not know. */
export type SongFacts = {
  title?: string;
  artist?: string;
  keyRoot?: string;
  keyMode?: KeyMode;
  tempo?: number;
  timeSignature?: string;
  lengthSec?: number;
  capo?: number;
  sections?: ChartSection[];
  /** A credit the license asks for. It is stored in `Song.sourceNote`, which the sheet already draws. */
  credit?: string;
};

/** The song as stored: what the editor asked for, and every other field empty, so the stored-song check keeps it. */
export function ownSong(meta: SongMeta, sections: ChartSection[], before?: Omit<Song, "ref" | "id">): Omit<Song, "ref" | "id"> {
  return {
    keyNote: "",
    tempoNote: "",
    officialRuntimeSec: null,
    feel: "",
    sourceNote: "",
    atAGlance: "",
    howToPlay: "",
    practiceTip: "",
    ...before,
    title: meta.title.trim(),
    artist: meta.artist.trim(),
    keyLabel: `${meta.keyRoot} ${meta.keyMode}`,
    keyRoot: meta.keyRoot,
    keyMode: meta.keyMode,
    tempo: meta.tempo,
    timeSignature: meta.timeSignature.trim() || "4/4",
    body: sections,
  };
}

/** Why the song can't be saved yet, or null. A warned line still saves. */
export function sheetProblem(meta: SongMeta, sections: ChartSection[]): string | null {
  if (!meta.title.trim()) return "Add a title";
  if (!sections.some((section) => section.lines.length > 0)) return "Add at least one section";
  return null;
}
