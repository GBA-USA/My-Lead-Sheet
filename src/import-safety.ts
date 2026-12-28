import { pitchClass } from "./music";
import { storedChord, type LeftOut } from "./song-paste";
import { isChord, isSectionWord, parseSheet, untab } from "./song-text";
import type { KeyMode } from "./types";

/**
 * The review list's second look at an import. Six fixed checks compare a file's own text with the song made from it and
 * say what may have come out wrong. Text in, reasons out: no DOM, no network, and a reason never stops a Save. The
 * words for what a reading left out live here too, so the editor and the review row say them the same way.
 */

/** One line of each kind a paste leaves out. The kind's own name is the word for more than one. */
const ONE_LEFT_OUT: Record<LeftOut["what"], string> = { "tab lines": "tab line", "lines above the first section": "line above the first section", directives: "directive", "site lines": "site line" };

/** Parts as a sentence names them: "a", "a and b", "a, b and c". */
export const inWords = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);

/** Each kind a reading left out, counted in the player's words: "2 tab lines", "1 directive". */
export const leftOutParts = (leftOut: LeftOut[]): string[] => leftOut.map(({ count, what }) => `${count} ${count === 1 ? ONE_LEFT_OUT[what] : what}`);

/** The line a review row shows, as the editor says it: "Left out 2 tab lines and 1 directive." Empty when nothing was left out. */
export const leftOutLine = (leftOut: LeftOut[]): string => (leftOut.length === 0 ? "" : `Left out ${inWords(leftOutParts(leftOut))}.`);

/** Why a chart's own text says the import may be wrong. S4, `header`, is the one a new title can settle, so `judge` asks it again. */
export type SafetyReason = "brackets" | "headings" | "sections" | "header" | "lost-chords" | "page-marks";
/** The details a file's top lines can name, in the player's words. */
export type HeaderField = "title" | "artist" | "key" | "tempo" | "time signature" | "capo" | "length";

/** The parts of a draft the checks read. */
type Made = { title: string; artist: string; keyRoot: string; keyMode: KeyMode; bpm: string; timeSignature: string; chart: string; keyNote: string; lengthSec: number | null; leftOut: LeftOut[] };
/** One import: the file's lines as the reader cleans them, the draft made from them, and the count of the draft's chords. */
export type Reading = { lines: string[]; made: Made; chords: number };

/** A line longer than any in a song is not read, so no pattern here can run long on a file of junk. */
const LONGEST = 500;
const linesOf = (text: string) => text.split("\n").map((line) => (line.length > LONGEST ? "" : line));

export const readingOf = (text: string, made: Made, chords: number): Reading => ({
  lines: linesOf(
    text
      .replace(/\r\n?/g, "\n")
      .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
      .replace(/[\u00a0\u2007\u202f]/g, " ")
      .replace(/♯/g, "#")
      .replace(/♭/g, "b"),
  ).map(untab),
  made,
  chords,
});

/** A token shaped like a chord, in more spellings than the chart stores: C∆7, (C), G*, |Am, Csus2|…. */
const CHORD_SHAPE = /^[A-G][#b]?(?:maj|Maj|MAJ|min|Min|MIN|dim|aug|sus|add|alt|omit|no|m|M|[ø°o∆Δ+*-]|[#b\d]|\/[A-G][#b]?|\/9|[()])*$/;
const bare = (token: string) => token.replace(/^[|(]+|(?::?\||…|\.)+$/g, "").replace(/^([^(]*)\)$/, "$1");
const chordShaped = (token: string) => storedChord(token) !== null || CHORD_SHAPE.test(bare(token));
/** What a row of chords holds besides chords: bar marks, beats, repeat counts and a time signature. */
const ROW_MARK = /^(?:[-–—~>.,/|:%…]+|\(?(?:x\s*\d{1,2}|\d{1,2}\s*x)\)?|\d{1,2}\/\d{1,2})$/i;
const tokensOf = (text: string) => text.split(/[\s|]+/).filter((token) => token !== "" && !ROW_MARK.test(token));
/** The chords of a line that holds nothing else, however they are spelled, or none. */
function rowChords(text: string): string[] {
  const tokens = tokensOf(text);
  return tokens.every(chordShaped) ? tokens : [];
}

const DIRECTIVE = /^\{.*\}$/;
const isTab = (text: string) => /^(?:[A-Ga-g][#b]?\s*)?[|:]/.test(text) && text.includes("--");
/** Names a part of a song starts with, more than the reader knows, so a heading it missed still counts as one. */
const PART_NAME = /^(?:intro|verse|pre-?\s?chorus|post-?\s?chorus|chorus|bridge|middle|outro|solo|interlude|instrumental|tag|ending|hook|refrain|coda|break|vamp|turnaround|repeat|finale|link|riff)\b/i;
/** A heading's words with the marks a page draws around them gone. */
const plainHeading = (line: string) => line.trim().replace(/^[#*=_[(\s–—-]+|[*=_\])\s:–—-]+$/g, "");
/** A heading without what a page writes after it: CHORUS (quarter notes) and CHORUS — repeat twice are both CHORUS. */
const partTitle = (heading: string) => heading.trim().split(/\s*\(|\s+[-–—]\s/)[0];
const boxedName = (line: string) => {
  const inside = line.trim().match(/^\[([^[\]]+)\]/)?.[1];
  return inside !== undefined && rowChords(inside).length === 0 && tokensOf(inside).length > 0;
};
/** Whether the file itself names a part of the song on this line. */
const namesPart = (line: string) =>
  boxedName(line) || /^\{\s*(?:so[cvb]|start_of_(?:chorus|verse|bridge))\b/i.test(line.trim()) || (PART_NAME.test(plainHeading(line.replace(/^\s*\{\s*c(?:omment)?\s*:/i, ""))) && partTitle(line).split(/\s+/).length <= 6);

const bracketsIn = (line: string) => line.match(/\[[^[\]]*\]?|\]/g) ?? [];
const closed = (token: string) => /^\[.*\]$/.test(token);
/** The chords in a line's brackets. An unclosed bracket gives the one it opens with. */
const bracketChords = (line: string) => bracketsIn(line).flatMap((token) => (closed(token) ? rowChords(token.slice(1, -1)) : tokensOf(token.slice(1)).slice(0, 1).filter(chordShaped)));

/** Where the file's chart starts: the first heading, chord row, bar row or line with chords in brackets. -1 for words alone. */
const chartStart = (lines: string[]) =>
  lines.findIndex((line) => {
    const text = line.trim();
    if (text === "" || DIRECTIVE.test(text)) return false;
    return boxedName(text) || isSectionWord(text) || (PART_NAME.test(plainHeading(text)) && /^[#*=[(–—-]|:$/.test(text)) || text.startsWith("|") || rowChords(text).length > 0 || bracketChords(text).length > 0;
  });

/** A line that is one name in brackets, which the chart reads as a heading. */
const boxedLine = (line: string) => /^\s*\[[^[\]]+\]\s*$/.test(line);
/** The brackets of a line that hold no chord the chart stores, or never close. */
const strays = (line: string) => bracketsIn(line).filter((token) => !closed(token) || !isChord(token.slice(1, -1)));
/** S1. A bracket left in the chart that is no chord. A name alone in brackets is a heading. */
const strayBracket = ({ made }: Reading) => linesOf(made.chart).some((line) => !(boxedLine(line) && !line.includes("|")) && strays(line).length > 0);

const MEASURES = /^\(?\s*\d+(?:\s*(?:or|-)\s*\d+)?\s*(?:M|bars?|measures?)\b/i;
/** A part's name with its number and repeat count gone, so a bare Chorus is known as the chorus above it. */
const partName = (heading: string) => partTitle(heading).toLowerCase().replace(/\bx\s*\d+|\b\d+\s*x\b|\d+/g, "").trim();
/** S2. A heading that is a bar count, a time signature or a row of chords, or a part with nothing in it. */
const wrongHeading = ({ made }: Reading) => {
  const { sections } = parseSheet(made.chart);
  const tabs = made.leftOut.some(({ what }) => what === "tab lines");
  return sections.some(({ heading, lines }) => {
    const chords = rowChords(heading);
    if (MEASURES.test(heading) || /^\d{1,2}\/\d{1,2}(?!\d)/.test(heading) || heading.includes("|") || chords.length > 1 || (chords.length === 1 && chords[0].length > 1)) return true;
    if (lines.length > 0 || /^repeat\b/i.test(heading)) return false;
    // A part named again with nothing under it means play it again, and one whose tab was left out is counted as such.
    return !tabs && !sections.some((other) => other.lines.length > 0 && partName(other.heading) === partName(heading));
  });
};

/** S3. Verses the reader made up after a part the file names, or three more parts than the file names. */
const splitSections = ({ lines, made }: Reading) => {
  const { sections } = parseSheet(made.chart);
  const written = new Set(linesOf(made.chart).map((line) => plainHeading(line)));
  const added = sections.map(({ heading }) => /^Verse \d+$/.test(heading) && !written.has(heading));
  const named = added.indexOf(false);
  if (named >= 0 && added.lastIndexOf(true) > named) return true;
  const parts = lines.filter(namesPart).length;
  return parts > 0 && sections.length - parts >= 3;
};

/** S5. Chords written in the file that the chart does not hold, or a sung A taken for one. */
const lostChords = ({ lines, made, chords }: Reading) => {
  const start = chartStart(lines);
  if (start < 0) return false;
  let count = 0;
  let tab = false;
  let sung = false;
  for (let at = start; at < lines.length; at += 1) {
    const text = lines[at].trim();
    if (/^\{\s*(?:sot|start_of_tab)\b/i.test(text)) tab = true;
    else if (/^\{\s*(?:eot|end_of_tab)\b/i.test(text)) tab = false;
    if (tab || DIRECTIVE.test(text) || isTab(text)) continue;
    if (text === "A") {
      // The one chord that is a word too. It never counts, and between two rows of chords it is sung.
      sung ||= rowChords(lines[at - 1] ?? "").length > 1 && rowChords(lines[at + 1] ?? "").length > 1;
      continue;
    }
    const inBrackets = bracketChords(text);
    // A heading can carry its chords: Intro: G D Em C.
    const row = text.replace(/^[^:|[\]]{1,30}:\s*(?=\S)/, (label) => (PART_NAME.test(label) ? "" : label)).replace(/\[([^[\]]*)\]/g, " $1 ");
    const alone = rowChords(row);
    // A chord written past the end of a line of words is on that line too.
    const past = text.match(/\S\s{3,}(\S+(?:\s+\S+)*)$/)?.[1];
    count += alone.length > 0 ? alone.length : inBrackets.length > 0 ? inBrackets.length : past ? rowChords(past).length : 0;
  }
  // A chord still in its stray bracket is on the sheet, and S1 has said so.
  const stray = linesOf(made.chart).flatMap((line) => (boxedLine(line) ? [] : strays(line).flatMap(bracketChords))).length;
  return count > chords + stray || (sung && parseSheet(made.chart).sections.some((section) => section.lines.some((line) => line.bars?.trim() === "A")));
};

const SHAPE = /^[xX\d]{6}$/;
const PAGE_LINES = [
  /^page\s+\d+(?:\s*(?:of|\/)\s*\d+)?$/i,
  /^(?:printed|downloaded)\s+(?:(?:from|by)\b|on\b.*\d)/i,
  /^(?:copyright\b|©)/i,
  /\ball rights reserved\b/i,
  /^(?:https?:\/\/|www\.)\S+$/i,
  /^#{1,6}\s/,
  /^(?:\*\*|__).+(?:\*\*|__)$/,
  /^[-=]{3,}\s*\w.*[-=]{3,}$/,
];
/** Three lines of words that all start again at one column, after a wide gap: a page of two columns read across. */
const twoColumns = (lines: string[]) => {
  const starts = new Map<number, number>();
  for (const line of lines) {
    if (rowChords(line).length > 0) continue;
    const gap = line.match(/^(.*\S)( {4,})(?=\S*[a-z])/);
    if (gap && /[a-z]{2}/.test(gap[1])) starts.set(gap[0].length, (starts.get(gap[0].length) ?? 0) + 1);
  }
  return [...starts.values()].some((count) => count >= 3);
};
/** S6. What a page prints around a chart, left inside it: chord diagrams, page numbers, print credits, markdown, two columns. */
const pageMarks = ({ made }: Reading) => {
  const lines = linesOf(made.chart);
  return (
    twoColumns(lines) ||
    lines.some((line) => {
      const text = line.trim().replace(/^note:\s*/i, "");
      const tokens = text.split(/\s+/);
      return PAGE_LINES.some((page) => page.test(text)) || (tokens.some((token) => SHAPE.test(token)) && tokens.every((token) => SHAPE.test(token) || chordShaped(token)));
    })
  );
};

/** Each check but S4, which `headerDoubts` runs. */
export const SAFETY_CHECKS: Record<Exclude<SafetyReason, "header">, (reading: Reading) => boolean> = {
  brackets: strayBracket,
  headings: wrongHeading,
  sections: splitSections,
  "lost-chords": lostChords,
  "page-marks": pageMarks,
};
export type SafetyFlag = keyof typeof SAFETY_CHECKS;

/** The checks one import fails, in order. */
export const safetyFlags = (reading: Reading): SafetyFlag[] => (Object.keys(SAFETY_CHECKS) as SafetyFlag[]).filter((flag) => SAFETY_CHECKS[flag](reading));

const TEMPO = /\b\d{2,3}\s*bpm\b|\b(?:tempo|bpm)\b\W{0,3}\d{2,3}\b/i;
const TIME = /(?<![\d/.])(?:[2-9]|12)\/(?:2|4|8|16)(?![\d/.])/;
const CAPO = /\bcapo\b\D{0,12}?(\d{1,2})(?!\d)/i;
const LENGTH = /\b\d{1,2}\s*min\w*\.?\s*\d{1,2}\s*sec|\b(?:duration|length|runtime|running time|time)\b\W{0,3}\d{1,2}:\d{2}\b/i;
const KEY = /(?:\b[Kk](?:ey|EY)\b(?:\s+of)?\W{0,3}|\b[Ii]n\s+['"‘“])([A-G][#b]?)\s*(m(?:in(?:or)?)?|maj(?:or)?)?(?![A-Za-z#])/;
const CREDIT = /^(?:(?:words|lyrics|music|written|composed|performed|recorded|words\s*(?:&|and)\s*music|music\s*(?:&|and)\s*(?:words|lyrics))\s+)?by\b\W*\p{L}|^artists?\s*:\s*\S/iu;
/** A name on a line of its own: a few words, each long one with a capital, and no digit or label. */
const nameShaped = (text: string) => /^\p{Lu}[^\d:|{}[\]]*$/u.test(text) && !/[.,;!?]$/.test(text) && text.split(/\s+/).length <= 6 && text.split(/\s+/).every((word) => word.length <= 3 || /^\P{L}*\p{Lu}/u.test(word));

/** S4. The details the file's top lines name that the draft holds blank, or holds another way. */
export function unreadHeader({ lines, made }: Reading): HeaderField[] {
  const start = chartStart(lines);
  const top = lines.slice(0, Math.max(0, start)).map((line) => line.trim());
  const says = (pattern: RegExp) => top.some((line) => !DIRECTIVE.test(line) && pattern.test(line));
  const capo = Number(top.map((line) => line.match(CAPO)?.[1]).find(Boolean) ?? 0);
  const named = top.map((line) => (DIRECTIVE.test(line) ? null : line.match(KEY))).find(Boolean);
  const keyDiffers = () => {
    if (!named) return false;
    if (!made.keyRoot) return true;
    const apart = (pitchClass(made.keyRoot) - pitchClass(named[1]) + 12) % 12;
    // With a capo, a page names the key as it sounds or as it is fingered.
    return (named[2] !== undefined && /^m(?!aj)/.test(named[2])) !== (made.keyMode === "minor") || (apart !== 0 && !(capo > 0 && (apart === capo % 12 || apart === (12 - capo) % 12)));
  };
  const first = top.findIndex((line) => line !== "" && !DIRECTIVE.test(line));
  const under = first >= 0 && nameShaped(top[first + 1] ?? "");
  return [
    ...(made.artist === "" && (says(CREDIT) || under) ? (["artist"] as const) : []),
    ...(keyDiffers() ? (["key"] as const) : []),
    ...(made.bpm === "" && says(TEMPO) ? (["tempo"] as const) : []),
    ...(made.timeSignature === "" && says(TIME) ? (["time signature"] as const) : []),
    ...(made.keyNote === "" && capo >= 1 && capo <= 11 ? (["capo"] as const) : []),
    ...(made.lengthSec === null && says(LENGTH) ? (["length"] as const) : []),
  ];
}

/** S4 as the row stands now: what the top lines name, and a title that holds the artist, the key or the tempo as well. */
export function headerDoubts({ title, artist, unread }: { title: string; artist: string; unread: HeaderField[] }): HeaderField[] {
  const joined = artist === "" && /\S\s+[-–—]\s+\S/.test(title);
  const stuffed = joined || /\bkey of [A-G]\b|\b\d{2,3}\s*bpm\b|\bcapo \d/i.test(title);
  return [...(stuffed ? (["title"] as const) : []), ...(joined && !unread.includes("artist") ? (["artist"] as const) : []), ...unread];
}
