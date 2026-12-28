import { displayChordLine, parseChord, pitchClass } from "./music";
import { bareArtist, creditOf, cutFacts, keyOf, merged, readHeader, runsOn, titleLine, titleOf, type Credit, type Key } from "./paste-header";
import { headingLine, isChord, isSectionWord, KEY_ROOTS, ownSong, parseSheet, placeChords, untab, type PlacedChord, type SongFacts } from "./song-text";
import type { ChartSection, KeyMode, Song } from "./types";

/**
 * Smart paste: any chart copied from the web becomes the chart text `parseSheet` reads, plus the facts found on the
 * way. Pure text to text, so the editor's box stays the one editable copy of the chart. A chart that already reads
 * right, with nothing to clean, comes back as pasted.
 */

/** Every kind of line a paste leaves out and counts, in the order the status line names them. */
export const LEFT_OUT = ["tab lines", "lines above the first section", "directives", "site lines"] as const;
export type LeftOut = { count: number; what: (typeof LEFT_OUT)[number] };
/** `asPasted`, when there, is the paste's own lines with a copy's line breaks undone: what "Use it as pasted" shows. */
export type Pasted = { facts: SongFacts; chart: string; leftOut: LeftOut[]; asPasted?: string };
/** A capo chart's chords as they sound, or as the guitar shapes the page wrote. */
export type CapoView = "sounding" | "shapes";

/** Decision D6: a bass has no capo, so a capo chart shows the chords as they sound. */
export const CAPO_VIEW: CapoView = "sounding";

/** How web pages spell chords the chart stores another way, one row per spelling, rooted on C. */
export const SPELLINGS: readonly (readonly [pasted: string, stored: string])[] = [
  ["CM7", "Cmaj7"],
  ["CM9", "Cmaj9"],
  ["CΔ", "Cmaj7"],
  ["CΔ7", "Cmaj7"],
  ["CΔ9", "Cmaj9"],
  ["C-", "Cm"],
  ["C-7", "Cm7"],
  ["Cmin", "Cm"],
  ["Cmin7", "Cm7"],
  ["Csus", "Csus4"],
  ["C7sus", "C7sus4"],
  ["C°", "Cdim"],
  ["C°7", "Cdim7"],
  ["Co", "Cdim"],
  ["Co7", "Cdim7"],
  ["Cø", "Cm7b5"],
  ["Cø7", "Cm7b5"],
  ["Cm7(b5)", "Cm7b5"],
  ["C+", "Caug"],
  ["C(add9)", "Cadd9"],
];

const SUFFIXES = SPELLINGS.map(([pasted, stored]) => [pasted.slice(1), stored.slice(1)] as const).sort((a, b) => b[0].length - a[0].length);
const EXTENSIONS = /^(?:(?:sus|add|b|#)\d+)*$/;

/** The chart's spelling of a pasted chord token, or null when the token is no chord. */
export function storedChord(token: string): string | null {
  if (!/^[(A-GNn]/.test(token)) return null;
  if (/^(?:N\.?C\.?|N\/C)$/i.test(token)) return "N.C.";
  const parts = token
    .replace(/\*+$/, "")
    .replace(/^\((.+)\)$/, "$1")
    .replace(/[∆△]/g, "Δ")
    .replace(/Ø/g, "ø")
    .replace(/º/g, "°")
    .match(/^([A-G][#b]?)(.*?)(\/[A-G][#b]?)?$/);
  if (!parts) return null;
  const [, root, rest, bass = ""] = parts;
  const known = (name: string) => (isChord(name) ? name : null);
  for (const [pasted, stored] of SUFFIXES) {
    const tail = rest.startsWith(pasted) ? rest.slice(pasted.length).replace(/[()]/g, "") : null;
    if (tail !== null && EXTENSIONS.test(tail)) return known(root + stored + tail + bass);
  }
  return known(root + rest.replace(/[()]/g, "") + bass);
}

/** Something in brackets, and one space after it. */
const BRACKET = /\[([^[\]]+)\]( ?)/g;
/** A bracket is one token when nothing touches it on the right: the A of [G]A is sung. */
const TOKEN = /\([^)]*\)|\[[^[\]]*\](?!\S)|\S+/g;
/** The same for a bar row, where a bar line needs no space around it. */
const BAR_TOKEN = /\([^)|]*\)|\[[^[\]]*\]|[^\s|]+|\|/g;
const SEPARATOR = /^[-–—~>.,/|:%…]+$/;
/** What a bar row holds besides chords and separators: a time signature, and the ? a lost … leaves. */
const BAR_MARK = /^(?:\?+|\d{1,2}\/\d{1,2})$/;
const REPEAT = /^\(?(?:x\s*(\d+)|(\d+)\s*x)\)?$/i;

/** The chords of a text that holds nothing but chords and the marks of a bar row, or null. */
function chordsIn(text: string): string[] | null {
  const chords: string[] = [];
  for (const token of text.match(/[^\s|]+/g) ?? []) {
    const name = storedChord(token);
    if (name) chords.push(name);
    else if (!SEPARATOR.test(token) && !BAR_MARK.test(token)) return null;
  }
  return chords;
}

/** The chords of a bracket such as [G], [|A], [Csus2|…] or [G | D], none for a lone bar line, and null for a name or words. */
function boxOf(inside: string): string[] | null {
  const chords = chordsIn(inside);
  return chords && (chords.length > 0 || inside.includes("|")) ? chords : null;
}
const boxIn = (token: string) => token.match(/^\[([^[\]]*)\]$/)?.[1];
/** Whether a chord or a bar line stands outside the brackets of a line. An A there may be the word, so it says nothing. */
const playsOutside = (tokens: string[]) => tokens.some((token) => token !== "A" && boxIn(token) === undefined && (token.includes("|") || storedChord(token) !== null));

/** A line of chords and bar lines as one bar row, brackets gone, or null. A row such as G | D, with no bracket and no time signature before it, is a chord row. */
function barRowOf(line: string): string | null {
  if (!line.includes("|")) return null;
  const text = line.trim();
  const tokens = text.match(BAR_TOKEN)!;
  const boxed = tokens.some((token) => boxIn(token) !== undefined);
  if (!text.startsWith("|")) {
    // With one bar line, 4/4 | G is a line of facts above a chart.
    const timed = BAR_MARK.test(tokens[0]) && tokens.filter((token) => token === "|").length > 1;
    if (boxed ? tokens.includes("A") && !playsOutside(tokens) : !timed) return null;
    const held = tokens.map((token) => (REPEAT.test(token) ? [] : boxIn(token) === undefined ? chordsIn(token) : boxOf(boxIn(token)!)));
    if (held.includes(null) || (!boxed && held.flat().length === 0)) return null;
  }
  if (!boxed) return text.startsWith("|") ? line : `| ${text}`;
  const row = text
    .replace(BRACKET, (whole, inside: string) => (boxOf(inside) ? ` ${inside} ` : whole))
    .replace(/:?\|+:?/g, " $& ")
    .replace(/\s+/g, " ")
    .trim();
  return row.startsWith("|") ? row : `| ${row}`;
}

type ChordRow = { chords: PlacedChord[]; notes: string[] };

/**
 * A line where every token is a chord or a row mark, with at least one chord. A mark such as (x2) becomes a note.
 * Chords in brackets count beside bare ones. A line with every chord in brackets keeps them there.
 */
export function chordRowOf(line: string): ChordRow | null {
  const chords: PlacedChord[] = [];
  const notes: string[] = [];
  let boxed = false;
  for (const match of line.matchAll(TOKEN)) {
    const token = match[0];
    const inside = boxIn(token);
    const box = inside === undefined ? null : boxOf(inside);
    const name = storedChord(token);
    const repeat = token.match(REPEAT);
    if (box) {
      boxed = true;
      chords.push(...box.map((each) => ({ name: each, at: match.index })));
    } else if (name) chords.push({ name, at: match.index });
    else if (repeat) notes.push(`x${repeat[1] ?? repeat[2]}`);
    else if (SEPARATOR.test(token)) continue;
    else if (/^\(.+\)$/.test(token)) notes.push(token.slice(1, -1).trim());
    else return null;
  }
  if (boxed && !playsOutside(line.match(TOKEN)!)) return null;
  return chords.length > 0 ? { chords, notes } : null;
}

/** The chords typed after the end of a line of words, three spaces or more past them, each at its own column. */
function pastEnd(line: string): { lyric: string; row: ChordRow } | null {
  let end = line.length;
  let from = end;
  let lyric = "";
  // From the right, piece by piece, so a long line is read once. A mark such as (x2) goes with the chord before it.
  for (const gap of [...line.matchAll(/(?<=\S)\s{3,}(?=\S)/g)].reverse()) {
    const start = gap.index + gap[0].length;
    const piece = line.slice(start, end);
    if (chordRowOf(piece)) {
      from = start;
      lyric = line.slice(0, gap.index);
    } else if (!SEPARATOR.test(piece) && !/^\(.+\)$/.test(piece) && !REPEAT.test(piece)) break;
    end = gap.index;
  }
  const row = lyric ? chordRowOf(line.slice(from)) : null;
  return row && { lyric, row: { ...row, chords: row.chords.map(({ name, at }) => ({ name, at: from + at })) } };
}

/**
 * A chord row over its words. Two chords with no room between them inside a word go into the words, so the editor warns
 * about that line. So do the chords over a sung A, which alone on a line would read as a chord.
 */
function pairLines(chords: PlacedChord[], lyric: string): string[] {
  const { line, warning } = placeChords(chords, lyric);
  return warning || storedChord(lyric.trim()) ? [chords.reduceRight((text, { name, at }) => `${text.padEnd(at).slice(0, at)}[${name}]${text.slice(at)}`, lyric)] : [line.chords, line.lyrics];
}

type Heading = { name: string; notes: string[]; rest: string };

/** Part names the chart itself reads only in capitals, and the word it reads them like. */
const OTHER_PART = /^(?:p(?:re|ost)\s+chorus|post-?chorus|turnaround|vamp|finale)\b/i;
/** Whether a text is a part's name: a section word, a part to repeat, or one of the names above. */
const isPart = (text: string) => isSectionWord(text.trim().replace(/^repeat\s+(?:the\s+)?/i, "").replace(OTHER_PART, "tag"));

/** A bar count in brackets, such as [8 M], (4 bars) or [4 or 6 M]. It tells a part's length and names nothing. */
const BAR_COUNT = String.raw`[[(]\s*(\d+(?:\s*(?:or|to|[-–])\s*\d+)?\s*(?:M|bars?|measures?))\s*[\])]`;
const COUNT_FIRST = new RegExp(`^${BAR_COUNT}\\s*`, "i");
const COUNT_LAST = new RegExp(`\\s*${BAR_COUNT}:?$`, "i");
/** A line longer than any heading is not read as one, so no pattern here runs long on a file of junk. */
const LONGEST_NAME = 80;

/**
 * The one rule for a part's name. It is a name and nothing else, or a name and what the page says about it: a bar count
 * or a repeat count, which become notes, or words after a dash, which stay on the heading as they do in the library.
 */
function sectionName(text: string): { name: string; notes: string[] } | null {
  const whole = text.trim();
  if (whole.length > LONGEST_NAME) return null;
  const count = whole.match(COUNT_LAST);
  const counted = count && sectionName(whole.slice(0, count.index));
  if (counted) return { name: counted.name, notes: [...counted.notes, count[1]] };
  const name = whole.replace(/:$/, "");
  if (isPart(whole)) return { name, notes: [] };
  const repeat = whole.match(/^(.*?)\s*\(?(?:x\s*(\d+)|(\d+)\s*x)\)?$/i);
  if (repeat && isPart(repeat[1])) return { name: repeat[1].trim().replace(/:$/, ""), notes: [`x${repeat[2] ?? repeat[3]}`] };
  const said = name.match(/^(\S.*?)\s+[-–—]\s+(\S.*)$/);
  return said && isPart(said[1]) && !chordRowOf(said[2]) && !barRowOf(said[2]) ? { name, notes: [] } : null;
}

const holdsChords = (text: string) => [...text.matchAll(BRACKET)].some((match) => boxOf(match[1]));
/** Words to the player with the stars and dashes a page draws around them gone: ** FEMALE Vocal - is FEMALE Vocal. */
const plainWords = (text: string) => text.replace(/^[\s*:–—-]+/, "").replace(/(?<![*:–—-])[*:–—-]+$/, "").replace(/^\(([^()]*)\)$/, "$1").trim();

/** What follows a part's name, or a bar count: each bar count is a note, then come chords to play, or words that are one more note. */
function afterName(text: string): { notes: string[]; rest: string } {
  const notes: string[] = [];
  let rest = text.trim();
  for (let count = rest.match(COUNT_FIRST); count; count = rest.match(COUNT_FIRST)) {
    notes.push(count[1]);
    rest = rest.slice(count[0].length);
  }
  if (holdsChords(rest) || chordRowOf(rest) || barRowOf(rest)) return { notes, rest };
  const words = plainWords(rest);
  return { notes: words ? [...notes, words] : notes, rest: "" };
}

/** The marks a page draws around a heading: ## Verse 1, **Chorus**, --- Bridge ---. */
const unmarked = (line: string) => line.replace(/\*\*|__/g, "").replace(/^[#*=_~–—-]+\s*/, "").replace(/(?<![*=_~–—-])[*=_~–—-]+$/, "").trim();

/** [Verse 1], Verse 1:, (Bridge), chorus, Chorus x2, ## Verse 1, and a heading with its chords after it: Intro: G D Em C, or Intro and a wide gap. */
function headingOf(text: string): Heading | null {
  const line = text.trim();
  const plain = unmarked(line);
  const boxed = plain.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (boxed && !boxOf(boxed[1]) && !COUNT_FIRST.test(plain)) {
    const named = sectionName(boxed[1]);
    // Any name in brackets is a heading. Marks drawn around it say so only when it names a part.
    if (!named && !line.startsWith("[")) return null;
    const after = afterName(boxed[2]);
    return { name: named?.name ?? boxed[1].trim(), notes: [...(named?.notes ?? []), ...after.notes], rest: after.rest };
  }
  const round = plain.match(/^\(([^)]+)\)$/);
  const named = sectionName(round ? round[1] : plain);
  if (named) return { ...named, rest: "" };
  const split = plain.match(/^([^:]{1,30}):\s*(.+)$/) ?? plain.match(/^(\S.{0,29}?)\s{3,}(.+)$/) ?? plain.match(/^(\S.{0,29}?)\s+[-–—]\s+(.+)$/);
  const before = split && sectionName(split[1]);
  if (before && (chordRowOf(split[2]) || barRowOf(split[2]))) return { ...before, rest: split[2] };
  return null;
}

/** The section word in capitals, the library's style: Chorus (soft) becomes CHORUS (soft). */
function styled(name: string): string {
  const cut = name.search(/\s*\(|\s[—–-]\s/);
  const head = cut < 0 ? name : name.slice(0, cut);
  return head.toUpperCase() + name.slice(head.length);
}

/** The heading `parseSheet` already reads in a line, or null when it reads the line as something else. */
const headingRead = (line: string) => {
  const [only, ...more] = parseSheet(line).sections;
  return more.length === 0 && only?.lines.length === 0 ? only.heading : null;
};

/** What a chord page prints around a chart: a rating, a sign-in prompt, a credit, a button. Matched by shape, never by a site's name. */
const SITE_LINES = [
  /^\d(?:[.,]\d+)?\s*\/\s*5\b/,
  /^[\d,.]+\s*(?:votes?|ratings?|views|reviews|favou?rites|comments)\b/i,
  /^(?:log\s?in|sign\s?in|sign\s?up|register)\b.*\b(?:to|for)\b/i,
  /\bsongbook\b/i,
  /^(?:tabbed|transcribed|submitted|arranged|uploaded|corrected)\s+by\b/i,
  /^(?:last\s+(?:edit(?:ed)?|updated?)|author|contributors?)\b/i,
  /^page\s+\d+\s*(?:of|\/)\s*\d+$/i,
  /^(?:advertisement|sponsored|print|share|embed|transpose|autoscroll|report (?:bad )?(?:tab|chords|this)|rate this(?: tab| song)?|download (?:pdf|tab))$/i,
];
/** A note or a bar row as the chart itself writes one. */
const CHART_LINE = /^\s*(?:note|bars):/i;
/** The parts a band plays and nobody sings, where a line of words is an instruction to the player. */
const PLAYED = /^(?:intro|solo|interlude|instrumental|riff|break)\b/i;
/** Playing with a word or two to lead into the singing: two chords or more in brackets, then words with no chord. */
const PICKUP = /^\s*(?:\[[^[\]]+\]\s*){2,}[^[\]]*$/;
/** A rule a page draws under a heading or between parts. A line of underscores is a blank to fill in, so it stays. */
const DIVIDER = /^[-–—=*~]{3,}$/;
/** A fretboard shape such as 032010 or xx2010. */
const FRETS = /(?<![\w-])[xX\d]{6}(?![\w-])/;
/**
 * A chord name and its six fret marks: G 320003, Cadd9: x32033, or C x 3 2 0 1 0. Marks set apart need an open or a
 * muted string among them, so a count of six beats is none.
 */
const FINGERING = /(?<!\S)([A-G][^\s:=]*)(?:\s*[:=]\s*|\s+(?:[-–]\s+)?)\(?(?:[xX\d]{6}|(?=[\d -]*[xX0])(?:[xX]|\d{1,2})(?:[ -](?:[xX]|\d{1,2})){5})\)?/g;
/** A line of a fingering grid: one chord's fingering or more, and nothing else. */
const isGrid = (text: string) => text.replace(FINGERING, (whole, name: string) => (storedChord(name) ? "" : whole)).trim() === "";
/** Words to the player, not sung: they name a fretboard shape, or a chord by more than its letter, such as C/E or G#dim. */
const toPlayer = (text: string) =>
  FRETS.test(text) ||
  text.split(/\s+/).some((token) => {
    const name = token.replace(/[.,;:!?]+$/, "");
    return (name.length >= 3 || /[\d#/]/.test(name)) && storedChord(name) !== null;
  });
const TAB_LINE = /^\s*[A-Ga-g][#b]?\s*[|:][-0-9|hpbrsvx/\\~^.()<>=*\s]*$/;
const DIRECTIVE = /^\{\s*([a-z_]+)\s*(?::\s*(.*?))?\s*\}$/i;
const STARTS: Record<string, string> = { soc: "Chorus", start_of_chorus: "Chorus", sov: "Verse", start_of_verse: "Verse", sob: "Bridge", start_of_bridge: "Bridge" };
const ENDS = new Set(["eoc", "end_of_chorus", "eov", "end_of_verse", "eob", "end_of_bridge"]);
const COMMENTS = new Set(["c", "comment", "ci", "comment_italic", "cb", "comment_box"]);

type Read =
  | { kind: "blank" }
  | { kind: "gone" }
  | { kind: "counted"; what: LeftOut["what"] }
  | { kind: "heading"; heading: Heading; made: boolean }
  | { kind: "chords"; row: ChordRow }
  | { kind: "bars"; row: string }
  | { kind: "bracket" }
  | { kind: "note"; notes: string[]; rest: string }
  | { kind: "end" }
  | { kind: "site" }
  | { kind: "text" };

/** `credit` is a title or artist that a line of facts names. A ChordPro one is in `facts`, so it wins. */
type Found = { facts: SongFacts; headerKey?: Key; credit: Credit };

/** What one cleaned line is, with any fact it holds put in `found`. Tab mode runs from {start_of_tab} to {end_of_tab}. */
function readLine(line: string, found: Found, state: { tab: boolean }): Read {
  const text = line.trim();
  const directive = text.match(DIRECTIVE);
  if (directive) {
    const name = directive[1].toLowerCase();
    const value = directive[2]?.trim() ?? "";
    if (name === "sot" || name === "start_of_tab") state.tab = true;
    else if (name === "eot" || name === "end_of_tab") state.tab = false;
    else if ((name === "title" || name === "t") && value) found.facts.title = value;
    else if ((name === "artist" || name === "subtitle" || name === "st") && value) found.facts.artist ??= value;
    else if (name === "key" && /^[A-G][#b]?\s*(?:m|min|minor|maj|major)?$/i.test(value)) {
      const [, root, mode] = value.match(/^([A-G][#b]?)\s*(.*)$/i)!;
      found.headerKey = keyOf(root, mode) ?? found.headerKey;
    } else if (name === "tempo" && /^\d{2,3}$/.test(value)) found.facts.tempo = Number(value);
    else if (name === "time" && /^\d{1,2}\/\d{1,2}$/.test(value)) found.facts.timeSignature = value;
    else if (name === "capo" && /^\d{1,2}$/.test(value)) {
      if (Number(value) > 0) found.facts.capo = Number(value);
    }
    else if (STARTS[name]) return { kind: "heading", heading: { name: value || STARTS[name], notes: [], rest: "" }, made: true };
    else if (ENDS.has(name)) return { kind: "end" };
    else if (COMMENTS.has(name) && value) {
      // A comment that says to repeat a part speaks to the player. It starts nothing.
      const named = /^repeat\b/i.test(value) ? null : sectionName(value);
      return named ? { kind: "heading", heading: { ...named, rest: "" }, made: true } : { kind: "note", notes: [value], rest: "" };
    } else return { kind: "counted", what: "directives" };
    return { kind: "gone" };
  }
  if (state.tab) return text ? { kind: "counted", what: "tab lines" } : { kind: "blank" };
  if (text === "") return { kind: "blank" };
  const header = readHeader(text);
  if (header) {
    Object.assign(found.facts, header.play);
    found.headerKey = header.key ?? found.headerKey;
    found.credit = { ...header.credit, ...found.credit };
    return { kind: "gone" };
  }
  if (TAB_LINE.test(text) && text.includes("--")) return { kind: "counted", what: "tab lines" };
  if (isGrid(text)) return { kind: "counted", what: "tab lines" };
  if (DIVIDER.test(text)) return { kind: "gone" };
  if (COUNT_FIRST.test(text)) return { kind: "note", ...afterName(text) };
  const bars = barRowOf(line);
  if (bars) return { kind: "bars", row: bars };
  const heading = headingOf(text);
  if (heading && (barRowOf(heading.rest) || (isPart(heading.name) && heading.rest))) return { kind: "heading", heading, made: true };
  const row = chordRowOf(line);
  if (holdsChords(text)) return row ? { kind: "chords", row } : { kind: "bracket" };
  if (SITE_LINES.some((pattern) => pattern.test(text))) return { kind: "site" };
  // A heading the chart already reads only takes the library's style.
  if (heading) return { kind: "heading", heading, made: heading.rest !== "" || heading.notes.length > 0 || headingRead(line) !== heading.name };
  return row ? { kind: "chords", row } : { kind: "text" };
}

/** The first line after `at` that the chart keeps, or -1. */
const nextKept = (reads: Read[], at: number) => reads.findIndex((read, i) => i > at && !["blank", "end", "gone", "counted", "site"].includes(read.kind));
/** Whether the part named at `at` holds tab and nothing the chart keeps. */
function onlyTab(reads: Read[], at: number): boolean {
  const next = nextKept(reads, at);
  if (next >= 0 && reads[next].kind !== "heading") return false;
  return reads.slice(at + 1, next < 0 ? undefined : next).some((read) => read.kind === "counted" && read.what === "tab lines");
}

const STRUMMING = /^(?:strum(?:ming)?|picking)(?:\s+pattern)?\s*:/i;
/**
 * Marks as notes the lines of words that speak to the player: a strumming line, a line opened by stars, and a line in
 * round brackets that opens a block with no words right under it. Echoes such as (hold on) sit under a chord row or
 * beside sung lines, so they stay sung. Lines above the chart are `headerFacts`' own.
 */
function withCues(lines: string[], reads: Read[], first: number): Read[] {
  return reads.map((read, i) => {
    if (read.kind !== "text" || first < 0 || i < first) return read;
    const text = lines[i].trim();
    const opens = !["text", "chords", "bracket", "bars"].includes(reads[i - 1].kind) && reads[i + 1]?.kind !== "text";
    const cue = STRUMMING.test(text) || /^\*{2,}[^*]+$/.test(text) || (opens && /^\([^()]+\)$/.test(text));
    return cue ? { kind: "note", notes: [plainWords(text)], rest: "" } : read;
  });
}

/** A song that holds only a key, so the chart's own transpose spells the raised chords for that key. */
const inKey = (key: Key): Song => ({ ...ownSong({ title: "", artist: "", ...key, tempo: null, timeSignature: "" }, []), ref: "paste/key", id: 0 });

/** The chart text for `lines`, each chord raised by `raise` semitones in `key`, and whether anything changed. */
function write(lines: string[], reads: Read[], raise: number, key: Key): { out: string[]; changed: boolean; leftOut: Map<LeftOut["what"], number> } {
  const song = inKey(key);
  const sound = (name: string) => (raise ? displayChordLine(name, song, raise, "notes") : name);
  const chord = (token: string) => {
    const name = storedChord(token);
    return name ? sound(name) : null;
  };
  const bars = (text: string) => text.replace(/[^\s|]+/g, (token) => chord(token) ?? token);
  const brackets = (text: string) =>
    text.replace(BRACKET, (whole, inside: string, space: string, at: number) => {
      const chords = boxOf(inside);
      if (!chords) return whole;
      // A lone bar line goes, with one of the two spaces around it.
      if (chords.length === 0) return /\S$/.test(text.slice(0, at)) ? space : "";
      return chords.map((name) => `[${sound(name).trim()}]`).join("") + space;
    });
  const leftOut = new Map<LeftOut["what"], number>();
  const count = (what: LeftOut["what"]) => leftOut.set(what, (leftOut.get(what) ?? 0) + 1);
  const first = firstSection(reads);
  const out: string[] = [];
  let changed = false;
  let verses = 0;
  let part = "";
  let instructed = false;
  let inNamedPart = false;
  const row = ({ chords, notes }: ChordRow, lyric = "") => {
    const named = chords.map((chord) => ({ ...chord, name: sound(chord.name) }));
    out.push(...(lyric ? pairLines(named, lyric) : [placeChords(named, lyric).line.chords]));
    out.push(...notes.map((note) => `Note: ${note}`));
  };
  /** Chords written after a part's name or a bar count. */
  const played = (rest: string) => {
    const barRow = barRowOf(rest);
    const chords = chordRowOf(rest);
    if (barRow) out.push(bars(barRow));
    else if (chords) row(chords);
    else if (rest) out.push(brackets(rest));
  };
  for (let i = 0; i < lines.length; i += 1) {
    const read = reads[i];
    const line = lines[i];
    const start = out.length;
    if (first >= 0 && i < first && (read.kind === "text" || read.kind === "note" || read.kind === "site")) {
      count("lines above the first section");
      changed = true;
      continue;
    }
    if (read.kind === "blank" || read.kind === "end") {
      // Once the page has named a part, a blank ends it only before the next heading. The one exception is a part nobody
      // sings, such as an intro: it ends where the singing starts, and keeps its playing and its words to the player.
      const next = nextKept(reads, i);
      const words = next >= 0 && reads[next].kind === "text";
      const heads = next < 0 || reads[next].kind === "heading" || (words && headingRead(lines[next]) !== null);
      const sings = !heads && ((words && !instructed) || (reads[next].kind === "chords" && reads[next + 1]?.kind === "text") || (reads[next].kind === "bracket" && !PICKUP.test(lines[next])));
      if (heads || !(inNamedPart || PLAYED.test(part)) || (PLAYED.test(part) && sings)) {
        out.push("");
        // Under words the page gave no name, each blank starts a new part again.
        if (!heads) inNamedPart = false;
        part = "";
      } else {
        // The chart would read a chord row right over these words as theirs.
        const above = out.length - 1;
        if (words && !PLAYED.test(part) && !out[above].startsWith("|") && chordRowOf(out[above])) out[above] = `Bars: ${out[above].trim()}`;
        changed = true;
      }
    } else if (read.kind === "counted") count(read.what);
    else if (read.kind === "site") {
      count("site lines");
      changed = true;
    } else if (read.kind === "note") {
      out.push(...read.notes.map((note) => `Note: ${note}`));
      played(read.rest);
    } else if (read.kind === "text") {
      const past = PLAYED.test(part) || CHART_LINE.test(line) ? null : pastEnd(line);
      if (past) {
        row(past.row, past.lyric);
        changed = true;
        continue;
      }
      // A line the chart reads as a heading starts its own part; in a played part, words are an instruction.
      const own = headingRead(line);
      if (own) {
        part = own;
        instructed = false;
      } else if (PLAYED.test(part)) instructed = true;
      out.push(!own && PLAYED.test(part) && !CHART_LINE.test(line) ? `Note: ${line.trim()}` : line);
    }
    else if (read.kind === "bars") out.push(bars(read.row));
    else if (read.kind === "bracket") {
      const past = pastEnd(line);
      out.push(brackets(past ? line.slice(0, past.row.chords[0].at) + past.row.chords.map(({ name }) => `[${name}]`).join(" ") : line));
      out.push(...(past?.row.notes ?? []).map((note) => `Note: ${note}`));
    }
    else if (read.kind === "heading") {
      const { heading } = read;
      part = heading.name;
      instructed = false;
      inNamedPart = true;
      if (/^verse\b/i.test(heading.name)) verses += 1;
      // A bare Verse is numbered, so two pasted [Verse] markers are two verses the player can tell apart.
      const name = /^verse$/i.test(heading.name) ? `Verse ${verses}` : heading.name;
      // Under a chord row with no words, the chart would read the heading as that row's words.
      if (out.length > 0 && chordRowOf(out[out.length - 1])) {
        out.push("");
        changed = true;
      }
      // A name that is no section word stays boxed, so a second read still takes it for a heading.
      out.push(sectionName(name) ? headingLine(styled(name)) : `[${styled(name)}]`);
      out.push(...heading.notes.map((note) => `Note: ${note}`));
      played(heading.rest);
      if (heading.notes.length === 0 && !heading.rest && onlyTab(reads, i)) out.push("Note: Tab left out");
      if (read.made || name !== heading.name) changed = true;
      continue;
    } else if (read.kind === "chords") {
      // An A alone under a row of chords is the word, but nobody sings an intro.
      const sungA = lines[i + 1]?.trim() === "A" && read.row.chords.length > 1 && !PLAYED.test(part);
      const below = reads[i + 1]?.kind === "text" || sungA ? lines[i + 1] : undefined;
      const past = below === undefined ? null : pastEnd(below);
      if (past) row({ chords: [...read.row.chords, ...past.row.chords].sort((a, b) => a.at - b.at), notes: [...read.row.notes, ...past.row.notes] }, past.lyric);
      else row(read.row, below);
      if (below !== undefined) i += 1;
      const written = out.slice(start).map((each) => each.trimEnd());
      const source = [line, ...(below === undefined ? [] : [below])].map((each) => each.trimEnd());
      if (written.join("\n") !== source.join("\n")) changed = true;
      continue;
    }
    if (out.slice(start).join("\n").trimEnd() !== line.trimEnd()) changed = true;
  }
  return { out, changed, leftOut };
}

/** The first line that starts the chart: a heading, a chord row, a bar line, a line with chords in brackets or chords after a bar count. */
const firstSection = (reads: Read[]) => reads.findIndex((read) => ["heading", "chords", "bars", "bracket"].includes(read.kind) || (read.kind === "note" && read.rest !== ""));

/**
 * The title and artist printed above a chart, in the lines the chart leaves out, and any fact at the end of such a
 * line. A labeled artist comes first, then the title line's own, then a bare line under the title, then the writer. A
 * chord row or a section label starts the chart, so it is never one of these lines. A ChordPro title or artist wins.
 */
function headerFacts(lines: string[], reads: Read[], first: number, found: Found) {
  const above = lines.slice(0, first).flatMap((line, at) => (reads[at].kind === "text" ? [{ at, ...cutFacts(line) }] : []));
  const { key, play, credit } = merged([{ credit: found.credit }, ...above.flatMap(({ words, facts }) => [{ credit: creditOf(words) ?? {} }, facts])]);
  found.facts = { ...play, ...found.facts };
  found.headerKey ??= key;
  const top = titleOf(above.map(({ words }) => words), credit.title);
  if (top) found.facts.title ??= top.title;
  const under = (): string | null => {
    const title = top?.at === undefined ? undefined : above[top.at];
    const next = top?.at === undefined ? undefined : above[top.at + 1];
    if (!top || !title || !next || lines.slice(title.at + 1, next.at).some((line) => line.trim() !== "")) return null;
    if (reads[next.at + 1].kind === "text" && runsOn(lines[next.at + 1].trim())) return null;
    const onChart = reads[first].kind !== "heading" && !reads.slice(next.at, first).some((read) => read.kind === "gone");
    return bareArtist(next.words, top.title, lines.slice(first).join("\n"), onChart);
  };
  const artist = credit.artist ?? top?.artist ?? under() ?? credit.writer;
  if (artist) found.facts.artist ??= artist;
}

/** What a line is to `rejoin`. A lone chord is a chord row of one chord at the line's start. */
type Cell = "blank" | "heading" | "chord" | "words" | "site" | "other";
/**
 * A run of lines with no blank or heading inside, and the blank lines before it. A phone that copies a chord page
 * gives each chord, and the words under it, a line of its own (`copy`), and a blank line where the page broke a lyric
 * line, so one lyric line can come as a `pair` (a lone chord over a word), a lone `chord`, or a whole `copy` block.
 */
type Block = { from: number; to: number; gap: number; kind: "copy" | "pair" | "chord" | "line" | "site" | "other" };
type Piece = { chord: string } | { words: string };

/** Words that start a lyric line: a capital or a digit first. */
const opensLine = (text: string) => /^[\p{Lu}\d]/u.test(text.trim());
/** Words a page copy breaks a lyric line into: a few words, or a run that goes on from the words before it. */
const fragment = (text: string) => text.trim().split(/\s+/).length <= 4 || !opensLine(text);

function blockKind(cells: Cell[], texts: string[]): Block["kind"] {
  if (cells.every((cell) => cell === "site")) return "site";
  if (cells.length === 1 && (cells[0] === "chord" || cells[0] === "words")) return cells[0] === "chord" ? "chord" : "line";
  const pieces = cells.every((cell, k) => cell === "chord" || (cell === "words" && fragment(texts[k])));
  if (!pieces || !cells.some((cell, k) => cell === "chord" && cells[k + 1] === "words")) return "other";
  if (cells.length === 2) return "pair";
  // Lines typed one chord each, or one chord over a line and the next line, stay lines. A copy shows words that run
  // on in lower case, under two chords or more, or under one chord when its words already start mid-line.
  const first = cells.indexOf("words");
  const runsOn = texts.some((text, k) => k > first && cells[k] === "words" && !opensLine(text));
  const chords = cells.filter((cell) => cell === "chord").length;
  return runsOn && (chords >= 2 || !opensLine(texts[first])) ? "copy" : "other";
}

/** One lyric line from its pieces: the words joined by spaces, each chord over the first letter of the words after it. */
function pieceRow(pieces: Piece[]): string[] {
  let lyric = "";
  let waiting: string[] = [];
  const placed: PlacedChord[] = [];
  for (const piece of pieces) {
    if ("chord" in piece) {
      waiting.push(piece.chord);
      continue;
    }
    const at = lyric ? lyric.length + 1 : 0;
    lyric = lyric ? `${lyric} ${piece.words}` : piece.words;
    placed.push(...waiting.map((name) => ({ name, at })));
    waiting = [];
  }
  placed.push(...waiting.map((name) => ({ name, at: lyric ? lyric.length + 1 : 0 })));
  const { line } = placeChords(placed, lyric);
  return lyric ? [line.chords, line.lyrics] : [line.chords];
}

/** A section's number that a copy put on the line under its word: VERSE, then 2:. */
const LABEL_NUMBER = /^\d{1,2}\s*:?$/;

/** A section word and its number that a copy split over two lines, maybe with blank lines between, as one heading: VERSE 2:. */
function labels(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const word = lines[i].trim();
    let next = i + 1;
    while (next < lines.length && lines[next].trim() === "") next += 1;
    if (isPart(word) && !/\d/.test(word) && next < lines.length && LABEL_NUMBER.test(lines[next].trim())) {
      out.push(`${word.replace(/:$/, "")} ${lines[next].trim()}`);
      i = next;
    } else out.push(lines[i]);
  }
  return out;
}

/**
 * Whether a blank line after every line is only the paste's spacing, as in a double-spaced Word file. No two lines of
 * the whole paste touch, and two chord rows or more have words as the next line. An app's copy has blank lines like
 * that too, but it breaks a lyric line at each chord. So it has one chord to a line, and somewhere a few words that go on
 * in lower case or a chord right under a chord.
 */
function doubleSpaced(lines: string[], reads: Read[], partAt: (at: number) => string): boolean {
  if (reads.some((read, i) => read.kind !== "blank" && i > 0 && reads[i - 1].kind !== "blank")) return false;
  const start = firstSection(reads);
  const over = reads.flatMap((read, i) => (read.kind === "chords" && reads[i + 2]?.kind === "text" && !PLAYED.test(partAt(i)) ? [read.row.chords.length] : []));
  if (over.length < 2) return false;
  const goesOn = (line: string) => /^\p{Ll}/u.test(line) && line.split(/\s+/).length <= 4;
  const broken = reads.some((read, i) => i > start && (read.kind === "text" ? goesOn(lines[i].trim()) : read.kind === "chords" && reads[i + 2]?.kind === "chords"));
  return !broken || over.some((chords) => chords > 1);
}

/**
 * The lines of a page copy put back together as the page showed them: each run of pieces becomes a chord row over its
 * lyric line, and the blank lines inside a run go. A run takes a block that goes on in lower case into the line
 * before it. In a part of single lines of words with a blank after each, one blank is a line break and two end a
 * stanza. A double-spaced paste loses its spacing. Anything else stays as pasted.
 */
function rejoin(lines: string[]): string[] {
  const scratch: Found = { facts: {}, credit: {} };
  const state = { tab: false };
  const reads = lines.map((line) => readLine(line, scratch, state));
  const cells: Cell[] = reads.map((read) => {
    if (read.kind === "blank") return "blank";
    if (read.kind === "heading" || read.kind === "end") return "heading";
    if (read.kind === "chords" && read.row.chords.length === 1 && read.row.notes.length === 0 && read.row.chords[0].at === 0) return "chord";
    return read.kind === "text" ? "words" : read.kind === "site" ? "site" : "other";
  });
  /** The part a line is in: the name of the last heading above it. */
  const partAt = (at: number) => {
    for (let i = at; i >= 0; i -= 1) {
      const read = reads[i];
      if (read.kind === "heading") return read.heading.name;
      if (read.kind === "end") return "";
    }
    return "";
  };
  if (doubleSpaced(lines, reads, partAt)) return lines.filter((_, i) => reads[i].kind !== "blank" || reads[i - 1]?.kind === "blank").map((line) => line.trimEnd());
  const skip = new Set<number>();
  const put = new Map<number, string[]>();
  const runOf = (run: Block[]) => {
    const rows: Piece[][] = [];
    for (const block of run) {
      const pieces: Piece[] = [];
      for (let i = block.from; i <= block.to; i += 1) {
        const read = reads[i];
        pieces.push(read.kind === "chords" ? { chord: read.row.chords[0].name } : { words: lines[i].trim() });
      }
      const last = rows[rows.length - 1];
      const words = (each: Piece[]) => each.find((piece): piece is { words: string } => "words" in piece);
      const said = words(pieces)?.words;
      const goesOn = last && (words(last) ? said !== undefined && !opensLine(said) : said === undefined);
      if (goesOn) last.push(...pieces);
      else rows.push(pieces);
    }
    for (let i = run[0].from; i <= run[run.length - 1].to; i += 1) skip.add(i);
    put.set(run[0].from, rows.flatMap(pieceRow));
  };
  /** The pieces of a run one lyric line each: a line of words that opens with a capital starts a new one, with the chords just before it. */
  const sparseOf = (run: Block[]) => {
    const rows: Piece[][] = [[]];
    for (const block of run) {
      for (let i = block.from; i <= block.to; i += 1) {
        const read = reads[i];
        const row = rows[rows.length - 1];
        if (read.kind === "chords") {
          row.push({ chord: read.row.chords[0].name });
          continue;
        }
        const words = lines[i].trim().replace(/\s+/g, " ");
        let last = -1;
        for (let k = row.length - 1; k >= 0 && last < 0; k -= 1) if ("words" in row[k]) last = k;
        if (last >= 0 && opensLine(words)) rows.push([...row.splice(last + 1), { words }]);
        else row.push({ words });
      }
    }
    // The blank lines under a heading go too, so the heading keeps its lines.
    const top = run[0].from - run[0].gap;
    const from = cells[top - 1] === "heading" ? top : run[0].from;
    for (let i = from; i <= run[run.length - 1].to; i += 1) skip.add(i);
    // A lyric line with no chord of its own goes alone: an empty chord row over it would read as a blank and end the stanza.
    const rowLines = (row: Piece[]) => (row.length === 0 ? [] : row.some((piece) => "chord" in piece) ? pieceRow(row) : pieceRow(row).slice(-1));
    put.set(from, rows.flatMap(rowLines));
  };
  /** The paste's first line, when it is a title line with a blank under it: `headerFacts` reads it, so it is no piece. */
  const top = lines.findIndex((line) => line.trim() !== "");
  const titled = (block: Block) => block.from === top && block.to === top && block.kind === "line" && titleLine(lines[top].trim());
  const mend = (blocks: Block[]) => {
    const solid = blocks.filter((block) => block.kind !== "site");
    // An app's copy gives every chord, and every word or two under it, a line of its own with a blank line after
    // each, and two blank lines where a stanza ends. A run of such lines with a chord over words is one stanza.
    const loose = (block: Block) => block.kind === "chord" || (block.kind === "line" && fragment(lines[block.from]) && !titled(block));
    const joined = new Set<Block>();
    for (let k = 0; k < blocks.length; ) {
      let end = k;
      while (loose(blocks[k]) && end + 1 < blocks.length && loose(blocks[end + 1]) && blocks[end + 1].gap === 1) end += 1;
      // A chord at the end of the run belongs to the words after it when those are a whole line.
      const joins = end - k >= 2;
      while (end > k && blocks[end].kind === "chord" && blocks[end + 1]?.kind === "line" && blocks[end + 1].gap === 1) end -= 1;
      const run = blocks.slice(k, end + 1);
      const sung = run.some((block, j) => block.kind === "chord" && run[j + 1]?.kind === "line");
      if (joins && sung && !PLAYED.test(partAt(run[0].from))) {
        sparseOf(run);
        for (const block of run) joined.add(block);
      }
      k = end + 1;
    }
    if (solid.length >= 3 && solid.every((block) => block.kind === "line")) {
      for (const [k, block] of blocks.entries()) if (k > 0 && block.gap === 1 && block.kind === "line" && blocks[k - 1].kind === "line") skip.add(block.from - 1);
    }
    const pieces = (block: Block) => !joined.has(block) && (block.kind === "copy" || block.kind === "pair" || block.kind === "chord");
    for (let k = 0; k < blocks.length; ) {
      let end = k;
      while (pieces(blocks[k]) && end + 1 < blocks.length && pieces(blocks[end + 1]) && blocks[end + 1].gap === 1) end += 1;
      const run = blocks.slice(k, end + 1);
      if (run.some((block) => block.kind === "copy") || (run.length >= 2 && run.every((block) => block.kind === "chord"))) runOf(run);
      k = end + 1;
    }
  };
  let blocks: Block[] = [];
  let gap = 0;
  for (let i = 0; i <= lines.length; i += 1) {
    const cell = cells[i];
    if (cell === undefined || cell === "heading") {
      mend(blocks);
      blocks = [];
      gap = 0;
    } else if (cell === "blank") gap += 1;
    else {
      let to = i;
      while (cells[to + 1] !== undefined && !["blank", "heading"].includes(cells[to + 1])) to += 1;
      blocks.push({ from: i, to, gap, kind: blockKind(cells.slice(i, to + 1), lines.slice(i, to + 1)) });
      gap = 0;
      i = to;
    }
  }
  return lines.flatMap((line, i) => [...(put.get(i) ?? []), ...(skip.has(i) ? [] : [line])]);
}

/** A chord on a line of its own with no space around it, the way a phone copies one from a chord page. */
const loneChord = (line: string | undefined) => (line !== undefined && /^\S+$/.test(line) ? storedChord(line) : null);
const blank = (line: string | undefined) => line !== undefined && line.trim() === "";
/** The one word a page box holds: no chord, no section name. A typed chart puts a heading or a chord row there instead. */
const piece = (line: string | undefined) => line !== undefined && /^\S+$/.test(line) && !storedChord(line) && headingOf(line) === null;
/**
 * A typed chord line over its words: a row of chords in columns over any words, or one chord over words that start
 * the line. A page box holds one chord over one word, so a copy has neither.
 */
const typedPair = (chords: string | undefined, words: string | undefined) =>
  chords !== undefined && words !== undefined && !blank(words) && ((chordRowOf(chords)?.chords.length ?? 0) >= 2 || (loneChord(chords) !== null && /^\S+\s+\S/.test(words)));

/** One line of the page while its pieces come in: the words so far, the spaces since, and the chords that wait for their word. */
type PageRow = { lyric: string; gap: number; placed: PlacedChord[]; waiting: string[] };

/** Puts words on the row. The last chord that waits sits over their first letter, and each chord before it gets room to its left. */
function say(row: PageRow, text: string) {
  const joint = row.lyric && (row.gap > 0 || /^\s/.test(text)) ? " " : "";
  const roomy = joint !== "" || row.lyric === "";
  let at = row.lyric.length + joint.length;
  for (const [k, name] of row.waiting.entries()) {
    row.placed.push({ name, at });
    if (roomy && k < row.waiting.length - 1) at += name.length + 1;
  }
  row.lyric = (row.lyric + joint).padEnd(at) + text.trim().replace(/\s+/g, " ");
  row.waiting = [];
  row.gap = text.length - text.trimEnd().length;
}

/** The chart lines of one page line: a chord row over its words, or chords alone, with any row mark after them. */
function rowLines(row: PageRow): string[] {
  let at = row.lyric ? row.lyric.length + 1 : 0;
  for (const name of row.waiting) {
    row.placed.push({ name, at });
    at += name.length + 1;
  }
  const chords = row.placed.map((chord) => chord.name).join(" ");
  if (!row.lyric) return [chords];
  if (chordRowOf(`${chords} ${row.lyric}`)) return [`${chords} ${row.lyric}`];
  return pairLines(row.placed, row.lyric);
}

/**
 * A phone's copy of a chord page, put back together as the page showed it, or null when the paste is no such copy.
 * The page holds each chord, and the word under it, in a box of its own, and the phone gives every box a line. So a
 * line that is one chord, or the one word after it, goes on with the line before it. The text between two boxes comes
 * as one line for each line of the page it covers: its first line goes on, and each line after it, or an empty line,
 * starts a new line of the page. A gap of two spaces or more before a chord starts a new row. A line with no box that
 * speaks to the player is a note, and a chord row set apart from its words by such lines takes the words, with the
 * notes under the pair. On a page that names its sections a blank line starts none. A copy that kept none of the
 * page's spaces is no such copy, and `rejoin` reads it. A lone chord is a sign of such a copy when the words before
 * it have spaces on both sides, or when a line of spaces under it leads to the next box: a word, or a chord that is
 * itself a sign. A typed chart that ends a stanza on a lone chord over a line of spaces has a heading, a chord row or
 * a sung line there instead. A lone chord right under a typed chord line and its words is the typed chart's own, so
 * a paste that has one is no such copy.
 */
function pageCopy(lines: string[]): string[] | null {
  const spaced = (line: string | undefined) => line !== undefined && line.trim() !== "" && /^\s/.test(line) && /\s$/.test(line);
  const sign: boolean[] = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const leads = lines[i + 1] !== "" && blank(lines[i + 1]) && (piece(lines[i + 2]) || sign[i + 2] === true);
    sign[i] = loneChord(lines[i]) !== null && (spaced(lines[i - 1]) || leads);
  }
  if (sign.filter(Boolean).length < 2) return null;
  const out: { text: string; loose?: true }[] = [];
  const indents: number[] = [];
  let row: PageRow | null = null;
  /** A line of the page with no box on it yet. A chord may still follow on the same line. */
  let held: string | null = null;
  /** What the line before was: a chord, the spaces after a chord, the one word after a chord, or text between boxes. */
  let after: "chord" | "lead" | "word" | "text" = "text";
  const open = (): PageRow => (row ??= { lyric: "", gap: 0, placed: [], waiting: [] });
  const close = () => {
    if (row) out.push(...rowLines(row).map((text) => ({ text })));
    if (held !== null) out.push(blank(held) ? { text: "" } : { text: held, loose: true });
    row = null;
    held = null;
  };
  for (const [i, line] of lines.entries()) {
    const next = lines[i + 1];
    const name = loneChord(line);
    // A word that reads as a chord, such as A: it comes after a chord and the rest of its line follows.
    const word = name !== null && (after === "chord" || after === "lead") && next !== undefined && /^\s+[\p{L}']/u.test(next);
    if (name !== null && !word) {
      if (after === "text") {
        if (typedPair(lines[i - 2], lines[i - 1])) return null;
        const before: string = held ?? "";
        const last = row ? lines[i - 1] : before;
        // Text that ends in a space, or inside a word the chord splits, is on the chord's line of the page.
        const goesOn = /\s$/.test(last) || (/[\p{L}']$/u.test(last) && next !== undefined && /^\p{Ll}\S*$/u.test(next));
        if (!row && blank(before)) {
          if (held !== null) indents.push(before.length);
          held = null;
        } else if (!goesOn) close();
        else if (!row) {
          held = null;
          say(open(), before);
        }
      }
      if (open().lyric && open().gap >= 2) close();
      open().waiting.push(name);
      after = "chord";
    } else if (line === "") {
      const fresh = after === "text";
      close();
      if (fresh) out.push({ text: "" });
      after = "text";
    } else if (after !== "text") {
      const one = /^\S+$/.test(line);
      if (after === "lead" && !one) {
        close();
        held = line;
        after = "text";
      } else if (blank(line)) {
        open().gap += line.length;
        after = after === "chord" ? "lead" : "text";
      } else {
        say(open(), line);
        after = one && after !== "word" ? "word" : "text";
      }
    } else {
      close();
      held = line;
      after = "text";
    }
  }
  close();
  // A line with no box keeps its columns, less the indent the page gives every line.
  const cut = indents.length > 0 ? Math.min(...indents) : 0;
  const shown = out.map(({ text, loose }) => ({ loose, text: loose ? text.slice(Math.min(cut, text.length - text.trimStart().length)) : text }));
  // Above the chart a line is the page's own, and its title may hold a word that reads as a chord.
  const first = shown.findIndex(({ text, loose }) => (loose ? chordRowOf(text) !== null || headingOf(text) !== null : text !== ""));
  const aside = (at: number) => at > first && shown[at]?.loose === true && !chordRowOf(shown[at].text) && toPlayer(shown[at].text);
  const note = (text: string) => `Note: ${text.trim().replace(/\s+/g, " ")}`;
  const page: string[] = [];
  for (let i = 0; i < shown.length; i += 1) {
    const { text, loose } = shown[i];
    page.push(aside(i) ? note(text) : text);
    if (!loose || !chordRowOf(text)) continue;
    let under = i + 1;
    while (shown[under]?.text === "" || aside(under)) under += 1;
    const words = shown[under];
    const asides = shown.slice(i + 1, under).filter((each) => each.text !== "");
    if (asides.length === 0 || !words?.loose || chordRowOf(words.text) || headingOf(words.text)) continue;
    page.push(words.text, ...asides.map((each) => note(each.text)));
    i = under;
  }
  const named = page.some((text) => headingOf(text) !== null);
  return named ? page.filter((text) => text !== "") : page;
}

/** Blank runs fold to one blank line, and the chart starts and ends on a line with something on it. */
const tidy = (out: string[]) => out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");

/** A pasted text as chart text, with the facts it held and a count of what it left out. Run on a paste, not on each key. */
export function readPaste(text: string, view: CapoView = CAPO_VIEW): Pasted {
  const cleaned = text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/♯/g, "#")
    .replace(/♭/g, "b")
    .split("\n")
    .map(untab);
  const page = pageCopy(cleaned);
  const lines = page ?? rejoin(labels(cleaned));
  const found: Found = { facts: {}, credit: {} };
  const state = { tab: false };
  const plain = lines.map((line) => readLine(line, found, state));
  const first = firstSection(plain);
  if (first > 0) headerFacts(lines, plain, first, found);
  const reads = withCues(lines, plain, first);
  const shapes = write(lines, reads, 0, { keyRoot: "C", keyMode: "major" });
  const capo = found.facts.capo ?? 0;
  const fromChords = keyFromChords(parseSheet(tidy(shapes.out)).sections);
  const header = found.headerKey;
  const headerSounds = Boolean(capo && header && fromChords && header.keyMode === fromChords.keyMode && pitchClass(header.keyRoot) === (pitchClass(fromChords.keyRoot) + capo) % 12);
  const shapesKey = headerSounds ? fromChords : (header ?? fromChords);
  const sounding = capo > 0 && view === "sounding" && shapesKey !== null;
  const written = sounding ? write(lines, reads, capo, shapesKey) : shapes;
  const key = shapesKey && sounding ? { keyRoot: KEY_ROOTS[(pitchClass(shapesKey.keyRoot) + capo) % 12], keyMode: shapesKey.keyMode } : shapesKey;
  const facts: SongFacts = { ...found.facts, ...(key ?? {}) };
  const leftOut = LEFT_OUT.flatMap((what) => (written.leftOut.has(what) ? [{ count: written.leftOut.get(what)!, what }] : []));
  const rejoined = lines.length !== cleaned.length || lines.some((line, i) => line !== cleaned[i]);
  const chart = written.changed || rejoined ? tidy(written.out) : cleaned.join("\n");
  // Rejoined, the paste's own lines hold every word it held and nothing more, with the copy's line breaks undone.
  return rejoined && !page ? { facts, chart, leftOut, asPasted: lines.join("\n") } : { facts, chart, leftOut };
}

/** The words `Song.keyNote` takes for a capo chart. */
export function capoNote(capo: number, view: CapoView = CAPO_VIEW): string {
  return view === "sounding" ? `Capo ${capo} for guitar` : `Capo ${capo}. The chords are guitar shapes.`;
}

const TRIADS: Record<KeyMode, [number, "major" | "minor" | "dim"][]> = {
  major: [[0, "major"], [2, "minor"], [4, "minor"], [5, "major"], [7, "major"], [9, "minor"], [11, "dim"]],
  minor: [[0, "minor"], [2, "dim"], [3, "major"], [5, "minor"], [7, "minor"], [7, "major"], [8, "major"], [10, "major"], [11, "dim"]],
};

/**
 * The key whose chords the chart uses most, of the 24. A chord in the key scores one. The first and the last chord
 * score two more when they are the key's own tonic chord. Null for a chart with no chords.
 */
export function keyFromChords(sections: ChartSection[]): Key | null {
  const chords = sections
    .flatMap((section) => section.lines.flatMap((line) => `${line.chords ?? ""} ${line.bars ?? ""}`.split(/[\s|]+/)))
    .flatMap((token) => {
      const chord = isChord(token) ? parseChord(token) : null;
      if (!chord) return [];
      const kind = /^(?:dim|m7b5)/.test(chord.quality) ? "dim" : chord.minor ? "minor" : "major";
      return [{ pc: pitchClass(chord.root), kind }];
    });
  if (chords.length === 0) return null;
  let best: { key: Key; score: number } | null = null;
  for (const keyMode of ["major", "minor"] as const) {
    for (let tonic = 0; tonic < 12; tonic += 1) {
      const fits = (chord: (typeof chords)[number]) => TRIADS[keyMode].some(([step, kind]) => (tonic + step) % 12 === chord.pc && kind === chord.kind);
      const home = (chord: (typeof chords)[number]) => chord.pc === tonic && chord.kind === keyMode;
      const score = chords.filter(fits).length + (home(chords[0]) ? 2 : 0) + (home(chords[chords.length - 1]) ? 2 : 0);
      if (!best || score > best.score) best = { key: { keyRoot: KEY_ROOTS[tonic], keyMode }, score };
    }
  }
  return best!.key;
}
