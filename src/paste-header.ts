import { pitchClass } from "./music";
import { KEY_ROOTS, type SongFacts } from "./song-text";
import type { KeyMode } from "./types";

/**
 * The lines above a pasted chart: title, artist, key, tempo, time, capo and runtime, however the page wrote them on
 * one line. A line is cut into parts and each part is read by one table of fields. Pure text to facts.
 */

export type Key = { keyRoot: string; keyMode: KeyMode };
/** How the song is played. */
export type Play = Pick<SongFacts, "tempo" | "timeSignature" | "capo" | "lengthSec">;
/** Whose song it is. A `writer` names the artist only when nothing else does. */
export type Credit = { title?: string; artist?: string; writer?: string };
/** What a header line says. */
export type HeaderFacts = { key?: Key; play: Play; credit: Credit };

/** A key named in a header, or null when the root is no note. */
export function keyOf(root: string, mode: string | undefined): Key | null {
  const note = root[0].toUpperCase() + root.slice(1).toLowerCase();
  if (!/^[A-G][#b]?$/.test(note)) return null;
  return { keyRoot: KEY_ROOTS[pitchClass(note)], keyMode: /^m(?!aj)/i.test(mode ?? "") ? "minor" : "major" };
}

const keyFacts = (root: string, mode: string | undefined): Partial<HeaderFacts> => {
  const key = keyOf(root, mode);
  return key ? { key } : {};
};

const RUNTIME = String.raw`\d{1,2}:[0-5]\d|\d{1,2}\s*min(?:ute)?s?\b\.?(?:\s*[0-5]?\d\s*sec(?:ond)?s?\b\.?)?`;
/** 4:05 and 4 Min. 5 Sec. are both 245. */
const runtimeFacts = (text: string): Partial<HeaderFacts> => {
  const [minutes, seconds = "0"] = text.match(/\d+/g)!;
  const lengthSec = Number(minutes) * 60 + Number(seconds);
  return lengthSec > 0 ? { play: { lengthSec } } : {};
};

/** `alone` is false for words that name a fact only beside another one: a lone 4/4 or "in G" can be part of the chart. */
type Field = { alone: boolean; pattern: RegExp; facts: (match: RegExpMatchArray) => Partial<HeaderFacts> };

const FIELDS: readonly Field[] = [
  { alone: true, pattern: /^key\s*(?:[:=-]|\s+of)?\s*['"‘“]?([A-G][#b]?)\s*(m|min|minor|maj|major)?['"’”]?$/i, facts: ([, root, mode]) => keyFacts(root, mode) },
  { alone: false, pattern: /^[Ii]n\s+(?:the\s+key\s+of\s+)?['"‘“]?([A-G][#b]?)\s*(m|min|minor|maj|major|Minor|Major)?['"’”]?$/, facts: ([, root, mode]) => keyFacts(root, mode) },
  { alone: false, pattern: /^([A-G][#b]?)\s+(minor|major)$/i, facts: ([, root, mode]) => keyFacts(root, mode) },
  { alone: true, pattern: /^(?:tempo|bpm)\s*[:=-]?\s*(\d{2,3})\s*(?:bpm)?$/i, facts: ([, tempo]) => ({ play: { tempo: Number(tempo) } }) },
  { alone: true, pattern: /^(\d{2,3})\s*bpm$/i, facts: ([, tempo]) => ({ play: { tempo: Number(tempo) } }) },
  { alone: true, pattern: /^(?:time(?:\s*signature)?|meter)\s*[:=-]?\s*(\d{1,2}\/\d{1,2})$/i, facts: ([, timeSignature]) => ({ play: { timeSignature } }) },
  { alone: true, pattern: /^(\d{1,2}\/(?:2|4|8|16))\s+time$/i, facts: ([, timeSignature]) => ({ play: { timeSignature } }) },
  { alone: false, pattern: /^(\d{1,2}\/(?:2|4|8|16))$/, facts: ([, timeSignature]) => ({ play: { timeSignature } }) },
  {
    alone: true,
    pattern: /^capo\s*(?:[:=-]|\s+on)?\s*(?:fret\s*)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*fret)?$/i,
    facts: ([, fret]) => (Number(fret) >= 1 && Number(fret) <= 11 ? { play: { capo: Number(fret) } } : {}),
  },
  { alone: true, pattern: /^(?:no capo|capo\s*[:=-]?\s*(?:none|no|off|no capo))$/i, facts: () => ({}) },
  { alone: true, pattern: new RegExp(String.raw`^(?:duration|(?:song\s+)?length|run(?:ning)?\s*time|time)\s*[:=-]?\s*(${RUNTIME})$`, "i"), facts: ([, runtime]) => runtimeFacts(runtime) },
  // Two runtimes, "4 Min. 5 Sec. or 4 Min. 9 Sec.", are two recordings. The first one named is the song's.
  { alone: false, pattern: new RegExp(`^(${RUNTIME})(?:\\s+or\\s+(?:${RUNTIME}))?$`, "i"), facts: ([, runtime]) => runtimeFacts(runtime) },
];

/** The small words inside a name that a page leaves in lower case. */
const JOINER = /^(?:the|and|of|n|feat\.?|ft\.?|featuring|with|y|de|del|der|di|da|la|las|le|les|los|el|van|von|&|\+)$/i;
/** Words written as a name: each one starts with a capital or a digit, or joins two that do. */
const nameShaped = (text: string, most: number) => {
  const words = text.split(/\s+/);
  return words.length <= most && !/[:!?,;]$/.test(text) && words.every((word) => JOINER.test(word) || /^[\p{Lu}\d("'“‘]/u.test(word)) && words.some((word) => /^["'“‘(]?\p{Lu}/u.test(word) && !JOINER.test(word));
};
/** A name less the year of the recording and the full stop of a sentence. The one in Jr. or R.E.M. stays. */
const nameOf = (text: string) => text.trim().replace(/(?<=\p{Ll}{3})\.$/u, "").replace(/\s*(?:\((?:19|20)\d\d\)|[-–—]\s*(?:19|20)\d\d)$/, "");
const named = (field: "artist" | "writer", name: string): Partial<HeaderFacts> => (nameShaped(nameOf(name), 14) ? { credit: { [field]: nameOf(name) } } : {});

/** Fields whose value is free text, so a part is one of these only when it does not cut into smaller fields. */
const LABELED: readonly Field[] = [
  { alone: false, pattern: /^title\s*:\s*(.+)$/i, facts: ([, title]) => ({ credit: { title: title.trim() } }) },
  { alone: false, pattern: /^(?:artists?|band|performed\s+by|recorded\s+by)\s*:\s*([^:|]+)$/i, facts: ([, artist]) => ({ credit: { artist: nameOf(artist) } }) },
  // "By the river" is sung. A page writes "by the Night Owls" or "By The Night Owls".
  { alone: false, pattern: /^(?:by|By(?=\s*:|\s+[\p{Lu}\d])|BY)\s*:?\s+([^:|]+)$/u, facts: ([, artist]) => named("artist", artist) },
  {
    alone: false,
    pattern: /^(?:words|lyrics|music|written|composed)(?:\s*(?:&|and|,|\/)\s*(?:words|lyrics|music|composed))*(?:\s+by\s*:?|\s*:)\s*([^:|]+)$/i,
    facts: ([, writer]) => named("writer", writer),
  },
  { alone: false, pattern: /^(?:(?:tempo|tuning|difficulty|genre|style|feel|album|year|original\s+key)\s*:\s*[^:|]+|standard\s+tuning)$/i, facts: () => ({}) },
];

/** Where a line is cut into parts, the surest mark first. A part that is a field already is cut no more. */
const CUTS: readonly RegExp[] = [
  /\s*[|•·;]\s*|\s+\/{1,2}\s+/,
  /\s+(?=(?:key|tempo|bpm|time(?:\s+signature)?|meter|capo|duration|length|artist|title|tuning)\s*[:=])/i,
  /\s*[@(),]\s*|\s+[-–—]\s+|\s{2,}/,
  /\s+at\s+|(?<!\bthe)\s+(?=(?:in|key|capo|\d{2,3}\s*bpm|\d{1,2}\/\d{1,2})\b)/i,
];

type Part = { alone: boolean; facts: Partial<HeaderFacts> };

function match(fields: readonly Field[], text: string): Part | null {
  for (const { alone, pattern, facts } of fields) {
    const found = text.match(pattern);
    if (found) return { alone, facts: facts(found) };
  }
  return null;
}

/** Every part of a text as a field, or null when one part is none, so a line with other words in it is never a header. */
function partsOf(text: string, cut = 0): Part[] | null {
  // Two spaces are a cut as good as any longer run, and a long run would be searched again from each of its spaces.
  const part = text.trim().replace(/\s{2,}/g, "  ").replace(/[.,]+$/, "");
  const field = match(FIELDS, part);
  if (field) return [field];
  const at = CUTS.findIndex((mark, k) => k >= cut && mark.test(part));
  if (at >= 0) {
    const read: Part[] = [];
    const whole = part.split(CUTS[at]).filter(Boolean).every((piece) => {
      const parts = partsOf(piece, at + 1);
      read.push(...(parts ?? []));
      return parts !== null;
    });
    if (whole && read.length > 0) return read;
  }
  const labeled = match(LABELED, text.trim());
  return labeled && [labeled];
}

/** Two sources of facts as one. The first one wins where both know a fact. */
export const merged = (facts: Partial<HeaderFacts>[]): HeaderFacts => ({
  key: facts.find((each) => each.key)?.key,
  play: Object.assign({}, ...facts.map((each) => each.play).reverse()),
  credit: Object.assign({}, ...facts.map((each) => each.credit).reverse()),
});
const factCount = ({ key, play, credit }: HeaderFacts) => (key ? 1 : 0) + Object.keys(play).length + Object.keys(credit).length;

/** What every line of facts holds: a number or the name of a field. The 7 of G7 is no number. Most lines of a chart hold neither, so they are cut no further. */
const HINT = /(?<![a-z\d#])\d|\b(?:key|capo|tempo|bpm)|\b(?:title|artists?|by)\b/i;

/** The facts of a line that is nothing but facts, or null. A line that only names a title or an artist is null too: `creditOf` reads it. */
export function readHeader(line: string): HeaderFacts | null {
  if (!HINT.test(line)) return null;
  const parts = partsOf(line);
  if (!parts) return null;
  const facts = merged(parts.map((part) => part.facts));
  return parts.some((part) => part.alone) || factCount(facts) >= 2 ? facts : null;
}

/** The title, artist or writer a line names by its label: "Artist: The Night Owls", "by The Night Owls". Null for a line with no label. */
export const creditOf = (line: string): Credit | null => match(LABELED, line)?.facts.credit ?? null;

/** The facts at the end of a line of words, after a dash or in brackets, and the words with them cut off. */
export function cutFacts(line: string): { words: string; facts: HeaderFacts } {
  let words = line.trim();
  const found: Partial<HeaderFacts>[] = [];
  for (;;) {
    const tail = words.match(/^(.*\S)\s*\(([^()]+)\)$/) ?? words.match(/^(.*\S)\s+[-–—|•·]\s+(.+)$/);
    const facts = tail && partsOf(tail[2])?.map((part) => part.facts);
    if (!facts || factCount(merged(facts)) === 0) return { words, facts: merged(found) };
    found.unshift(...facts);
    words = tail[1];
  }
}

/** The title line a chord page prints: "Paper Boats chords", "Paper Boats Chords by The Made Up Band". */
const PAGE_TITLE = /^(.+?)\s+(?:(?:guitar|ukulele|uke|bass|piano)\s+)?(?:chords?|tabs?|chord chart|lyrics)(?:\s+\(.*\))?(?:\s+(?:by|[-–—])\s+(.+))?$/i;
/** The mark Markdown puts before a title. */
const unmarked = (text: string) => text.replace(/^#{1,6}\s+/, "");
/**
 * Words written as a title: each long word starts with a capital or a digit, with no colon and no comma or full stop
 * at the end. A sung line runs in lower case or on into the next line, so it is none.
 */
const titleCased = (text: string) => !/[:]/.test(text) && !/[,;.]$/.test(text) && /^[\p{Lu}\d]/u.test(text) && text.split(/\s+/).every((word) => word.length <= 3 || /^[\p{Lu}\d("'“‘]/u.test(word));
/** What a page prints beside a title that is no artist: a version of the song, a label, a license line, an address. "By the river" is sung. */
const NOT_ARTIST = /^(?:by|live|acoustic|unplugged|demo|version|part|pt|remaster(?:ed)?|copyright|page|ccli)\b|\b(?:version|remix|mix|edit|album|tuning|chords?|tabs?|lyrics|reserved)$|:|©|https?:|www\.|\.com\b/i;

/** A line that can hold the title: a chord page's "X Chords by Y", a "Title:" line, or a few words written as a title. */
export const titleLine = (text: string) => PAGE_TITLE.test(text) || creditOf(text)?.title !== undefined || (text.split(/\s+/).length <= 8 && titleCased(unmarked(text)));

/**
 * The title among the lines of words above a chart, the line it is on, and the artist on the same line. A chord page's
 * "X Chords by Y" comes first, then a "Title:" line, then `named`, the title a line of facts holds, then the first
 * line when it is written as a title, of any length.
 */
export function titleOf(texts: string[], named: string | undefined): { at?: number; title: string; artist?: string } | null {
  const page = texts.findIndex((text) => PAGE_TITLE.test(text));
  if (page >= 0) {
    const [, title, artist] = texts[page].match(PAGE_TITLE)!;
    return { at: page, title: title.trim(), artist: artist?.trim() };
  }
  for (const [at, text] of texts.entries()) {
    const title = creditOf(text)?.title;
    if (title) return { at, title };
  }
  if (named) return { title: named };
  const own = unmarked(texts[0] ?? "");
  if (!titleCased(own)) return null;
  const [title, by, ...more] = own.split(/\s+[-–—|]\s+/);
  const artist = by && nameOf(by);
  return artist && more.length === 0 && nameShaped(artist, 8) && !NOT_ARTIST.test(artist) ? { at: 0, title, artist } : { at: 0, title: own };
}

/** Words a singer sings and a band is seldom called. */
const SUNG = /\b(?:I|I['’]\p{L}+|you|your|my|me|we|oh|yeah|baby)\b/iu;

/**
 * The artist a bare line under the title names, or null. Such a line has no label, so it must be written as a name.
 * `onChart` is true when the chart under it has no heading, so the line can be the first sung one: then it needs two
 * words or more, and none that the chart sings.
 */
export function bareArtist(line: string, title: string, sung: string, onChart: boolean): string | null {
  if (!nameShaped(line, 6) || NOT_ARTIST.test(line) || line === title || creditOf(line)) return null;
  if (onChart && (!/\s/.test(line) || SUNG.test(line) || sung.toLowerCase().includes(line.toLowerCase()))) return null;
  return line;
}

/** Words that run on in lower case, so the line above them is sung too. */
export const runsOn = (line: string) => /^\p{L}/u.test(line) && !titleCased(line) && partsOf(line) === null;
