import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * Every chord a pasted chart writes lands over its syllable or in a bar row. None stays in the lyric, becomes a heading
 * or is dropped. Every case goes through `readPaste` and `parseSheet`, as a paste and a picked file do. Each chart here
 * is made up. A case that moves or respells a chord also names the words, so a letter lost or gained fails it.
 */

type Line = { chords?: string; lyrics?: string; bars?: string; note?: string };
type Section = { heading: string; lines: Line[] };
type Draft = { chart: string; lengthSec: number | null };
type Modules = {
  readPaste: (text: string) => { facts: { keyRoot?: string }; chart: string };
  parseSheet: (text: string) => { sections: Section[]; warnings: { message: string }[] };
  isChord: (token: string) => boolean;
  draftOf: (extracted: { text: string }, name: string) => Draft;
  chordCount: (chart: string) => number;
  readingOf: (text: string, made: Draft, chords: number) => unknown;
  safetyFlags: (reading: unknown) => string[];
};

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const bundle = await build({
  stdin: {
    contents: `
      export { readPaste } from "./src/song-paste.ts";
      export { parseSheet, isChord } from "./src/song-text.ts";
      export { draftOf, chordCount } from "./src/song-import-model.ts";
      export { readingOf, safetyFlags } from "./src/import-safety.ts";
    `,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  loader: { ".css": "empty" },
  logLevel: "silent",
});
const { readPaste, parseSheet, isChord, draftOf, chordCount, readingOf, safetyFlags }: Modules = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

let failed = 0;
function check(name: string, run: () => void) {
  try {
    run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

/** The one section `lines` make under a heading. A second section means a line became a heading or split the part. */
function part(lines: string[], heading = "Verse 1", header: string[] = []): Line[] {
  const { chart } = readPaste([...header, `[${heading}]`, ...lines].join("\n"));
  const { sections } = parseSheet(chart);
  assert.deepEqual(sections.map((section) => section.heading.toUpperCase()), [heading.toUpperCase()], `${js(lines)} stays in its part (${js(chart)})`);
  assert.equal(parseSheet(readPaste(chart).chart).sections.map((section) => js(section)).join(), js(sections[0]), `${js(lines)}: the chart reads back as itself`);
  return sections[0].lines;
}
/** A line of words with each chord in brackets at the letter it sits over, so one string holds both. */
const sung = ({ chords = "", lyrics = "" }: Line) =>
  [...chords.matchAll(/\S+/g)].reduceRight((words, { 0: name, index }) => `${words.padEnd(index).slice(0, index)}[${name}]${words.slice(index)}`, lyrics);
const words = (lines: Line[]) => lines.map((line) => line.lyrics ?? "").join("\n");
const fixture = (chart: string) => readFileSync(join(root, "tests", "fixtures", "import-torture", `${chart}.txt`), "utf8");
const importOf = (text: string) => {
  const made = draftOf({ text }, "song.txt");
  return { chart: made.chart, flags: safetyFlags(readingOf(text, made, chordCount(made.chart))) };
};

check("1. B1: a line of bar-marked chords and no words is one bar row, with each chord, bar line and held bar in place", () => {
  const rows: [string, string][] = [
    ["[|A]", "| A"],
    ["[|Csus2]", "| Csus2"],
    ["[Csus2|?]", "| Csus2 | ?"],
    ["[Csus2|…]", "| Csus2 | …"],
    ["[A|]", "| A |"],
    ["[|]", "|"],
    ["[|A] [|A] [|Csus2] [G/B] [Csus2|…] [|Em] [|G] [A] [|] ", "| A | A | Csus2 G/B Csus2 | … | Em | G A |"],
    ["[|G*] [|CM7] [|N.C.]", "| G | Cmaj7 | N.C."],
    ["G  [|D]  A [|]", "| G | D A |"],
  ];
  for (const [line, want] of rows) assert.deepEqual(part([line]), [{ bars: want }], `${line} is the bar row ${want}`);
  assert.deepEqual(part(["[|A] [|D]", "Rain on the roof"]), [{ bars: "| A | D" }, { lyrics: "Rain on the roof" }], "the words under a bar row stay their own line");
});

check("1b. B1: a bar-marked chord inside a lyric stays over its syllable and loses the mark", () => {
  const lines: [string, string][] = [
    ["[|A]Rain on the [|Csus2]roof", "[A]Rain on the [Csus2]roof"],
    ["Rain on the [Csus2|?]roof to[|G]night", "Rain on the [Csus2]roof to[G]night"],
    ["Rain on the [Csus2|…]roof", "Rain on the [Csus2]roof"],
    ["[G]Rain on [|] the roof [|]", "[G]Rain on the roof"],
    ["[G]Rain to[|]night", "[G]Rain tonight"],
    ["[|G]A [|C]man", "[G]A [C]man"],
    ["[|G]A [|C]", "[G]A [C]"],
    ["[|G] A [|C]", "[G] A [C]"],
  ];
  for (const [line, want] of lines) assert.deepEqual(part([line]).map(sung), [want], `${line} is ${want}`);
});

check("1c. chart 01: the intro and the interlude are bar rows of 12 and 14 measures with the rest of its chords", () => {
  const { chart } = importOf(fixture("01-brian-stop-draggin-my-heart-around"));
  const rows = parseSheet(chart).sections.flatMap((section) => section.lines.flatMap((line) => (line.bars?.startsWith("|") ? [line.bars] : [])));
  assert.deepEqual(rows, [
    "| A | A | Csus2 G/B Csus2 | … | Em | G A |",
    "| D | Csus2 G | D | Csus2 G | D | Csus2 G | A | A |",
    "| Csus2 G/B Csus2 | … | Em | G A | Em | G A |",
  ]);
  assert.equal(chordCount(chart), 160);
});

check("2. [Bb(add9)] with capo 2 is Cadd9, and no raised chord keeps a space in its bracket", () => {
  assert.deepEqual(part(["[Bb(add9)]Rain on the [G]roof"], "Verse 1", ["Key: F", "Capo 2"]).map(sung), ["[Cadd9]Rain on the [A]roof"]);
  const { chart } = readPaste(fixture("03-chordpro-directives"));
  assert.ok(!/\[[^\]]*\s\]/.test(chart), chart);
  assert.equal(chordCount(chart), 20);
});

check("3. each pasted spelling is stored as the chart spells it, in a row over words and in a bracket", () => {
  const spellings: [string, string][] = [
    ["C∆", "Cmaj7"],
    ["C∆7", "Cmaj7"],
    ["C∆9", "Cmaj9"],
    ["C△7", "Cmaj7"],
    ["CΔ7", "Cmaj7"],
    ["Bø", "Bm7b5"],
    ["Bø7", "Bm7b5"],
    ["BØ7", "Bm7b5"],
    ["Bº7", "Bdim7"],
    ["B♭∆7/D", "Bbmaj7/D"],
  ];
  for (const [pasted, stored] of spellings) {
    assert.ok(isChord(stored), `${stored} is a chord the chart stores`);
    assert.deepEqual(part([`${pasted}        F7`, "Rain on the roof"]).map((line) => line.chords?.split(/\s+/)), [[stored, "F7"]], `${pasted} in a row`);
    assert.deepEqual(part([`Rain on [${pasted}]the roof`]).map(sung), [`Rain on [${stored}]the roof`], `${pasted} in a bracket`);
  }
  assert.equal(chordCount(importOf(fixture("14-unicode-flats-jazz-symbols")).chart), 11, "chart 14");
});

check("4. a row of chords and bar lines in one bracket, or after a time signature, is a bar row and no heading", () => {
  assert.deepEqual(part(["[G | D | Em | C]"], "Outro"), [{ bars: "| G | D | Em | C" }]);
  assert.deepEqual(part(["2/4 | D / | G / |"], "Intro"), [{ bars: "| 2/4 | D / | G / |" }]);
  assert.deepEqual(part(["4/4 | A | D | (4x)"], "Intro"), [{ bars: "| 4/4 | A | D | (4x)" }]);
  assert.deepEqual(part(["| [Am] | [F∆7] |"], "Intro"), [{ bars: "| Am | Fmaj7 |" }], "brackets inside a bar row go");
  assert.deepEqual(part(["|[Am]|[F]|"], "Intro"), [{ bars: "| Am | F |" }], "with no space around a bar line too");
  assert.equal(readPaste("Sun Song\n4/4 | G\n\n[Verse 1]\nG\nRain on the roof").chart.split("\n")[0], "VERSE 1", "a line of facts above the chart is no bar row");
  assert.deepEqual(part(["[G D Em C]"], "Outro"), [{ bars: "G D Em C" }], "with no bar line it is a row of chords");
  for (const line of ["Intro: 2/4 | D / | G / |", "[Intro] [|D] [|G]"]) {
    const [intro, ...more] = parseSheet(readPaste(line).chart).sections;
    assert.deepEqual([intro.heading.toUpperCase(), intro.lines.length, more.length], ["INTRO", 1, 0], line);
    assert.equal(chordCount(readPaste(line).chart), 2, `${line} keeps both chords`);
    assert.match(intro.lines[0].bars ?? "", /^\|/, `${line} is a bar row under its heading`);
  }
  assert.deepEqual(part(["[G D] | la la |"]).flatMap((line) => line.chords?.split(/\s+/)), ["G", "D"], "beside words too");
  assert.deepEqual(part(["[G | D]", "Rain on the roof"], "Verse 1", ["Key: G", "Capo 2"])[0], { bars: "| A | E" }, "a capo raises it");
  for (const name of ["Vamp", "8 bars", "A Section"]) assert.equal(parseSheet(readPaste(`[${name}]\nG\nRain on the roof`).chart).sections[0].heading.toUpperCase(), name.toUpperCase(), `[${name}] is still a heading`);
});

check("5. a row that mixes round, square and starred chords is one chord row, over its words when it has them", () => {
  assert.deepEqual(part(["(G)   [C]   G*   N.C."], "Intro").map((line) => line.bars?.split(/\s+/)), [["G", "C", "G", "N.C."]]);
  assert.deepEqual(part(["[Em]           G*", "Thunder rolls again"]).map(sung), ["[Em]Thunder rolls a[G]gain"]);
  assert.deepEqual(part(["[G D]  Em", "Thunder rolls again"]).flatMap((line) => line.chords?.split(/\s+/)), ["G", "D", "Em"]);
  const { chart } = importOf(fixture("15-parenthetical-optional-chords"));
  assert.deepEqual([chordCount(chart), readPaste(fixture("15-parenthetical-optional-chords")).facts.keyRoot], [13, "G"], "chart 15 has all 13, so its key is G");
});

check("5c. a row with a held bar or a repeat sign is a chord row and no heading", () => {
  for (const row of ["G  %  C", "G  …  C"]) assert.deepEqual(part([row, "Rain on the roof"]).map(sung), ["[G]Rain o[C]n the roof"], row);
});

check("5b. brackets alone in a line stay with the line, and a sung A among them stays a word", () => {
  assert.deepEqual(part(["[G]   [C]", "Rain on the roof"]), [{ bars: "G C" }, { lyrics: "Rain on the roof" }]);
  assert.deepEqual(part(["[G]  A  [C]"]).map((line) => line.lyrics?.trim()), ["A"]);
  assert.deepEqual(part(["[G]A [C]"]).map((line) => line.lyrics?.trim()), ["A"]);
});

check("6. an unclosed [G words or [C stays as words, whatever it ends in, and the safety net flags it", () => {
  for (const line of ["[G Rain on the roof", "[C", "[G Rain on the roof? No:", "[G RAIN", "RAIN [C"]) {
    assert.deepEqual(part([line]), [{ lyrics: line }], `${line} stays as words`);
    assert.ok(importOf(`[Verse 1]\n[D]Rain on the roof\n${line}`).flags.includes("brackets"), `${line} is flagged`);
  }
  assert.deepEqual(part(["[G]Rain on [C the roof"]).map(sung), ["[G]Rain on [C the roof"], "beside a chord that closes");
  const { chart, flags } = importOf(fixture("30-malformed-unclosed-bracket"));
  assert.deepEqual(parseSheet(chart).sections.map((section) => section.heading.toUpperCase()), ["VERSE 1", "VERSE 2"], "chart 30 gains no heading");
  assert.ok(flags.includes("brackets"), "and it is flagged");
});

check("7. a chord typed past the end of a lyric line joins the row above at its own column", () => {
  const row = "Am        F";
  const lyric = "Rain on the roof";
  assert.deepEqual(part([row, `${lyric}          C`]), [{ chords: `${row.padEnd(26)}C`, lyrics: lyric }]);
  assert.deepEqual(part([row, `${lyric}     C   G/B (x2)`]), [{ chords: `${row.padEnd(21)}C   G/B`, lyrics: lyric }, { note: "x2" }]);
  assert.deepEqual(part([`${row.padEnd(30)}G`, `${lyric}     C`]).map((line) => line.chords?.split(/\s+/)), [["Am", "F", "C", "G"]], "in the order they are played");
  assert.deepEqual(part([row, `${lyric}     (ooh)     C     (x2)`]), [{ chords: `${row.padEnd(31)}C`, lyrics: `${lyric}     (ooh)` }, { note: "x2" }], "sung brackets stay sung");
  assert.deepEqual(part([row, `${lyric}     C     x2`]), [{ chords: `${row.padEnd(21)}C`, lyrics: lyric }, { note: "x2" }]);
  assert.deepEqual(part([`[G]${lyric}     C  D (x2)`]), [{ chords: `${"G".padEnd(21)}C D`, lyrics: lyric }, { note: "x2" }], "on a line with chords in brackets too");
  assert.equal(words(part(["[G]A     C"])), "A", "a sung A stays sung");
  assert.deepEqual(part([`${lyric}     C`]), [{ chords: `${"".padEnd(21)}C`, lyrics: lyric }], "with no row above it makes one");
  for (const line of ["Rain on the roof  C", "Rain on the     roof", "Rain   A   roof"]) assert.equal(words(part([row, line])), line, `${line} keeps its words`);
  assert.deepEqual(part(["G  D"], "Chorus"), parseSheet(readPaste("Chorus     G  D").chart).sections[0].lines, "after a part's name they are its row");
  const { chart } = importOf(fixture("11-chords-past-lyric-end"));
  assert.ok(chart.includes("\nAm               F                G        C\nAnd the train pulled out of sight\n"), chart);
  assert.equal(chordCount(chart), 12);
});

check("8. a line that is only A under a chord row is sung, and it is a chord everywhere else", () => {
  assert.deepEqual(part(["G          C", "A", "D          G", "Bad day, bad day"]).map(sung), ["[G]A          [C]", "[D]Bad day, ba[G]d day"]);
  assert.equal(words(part(["G          C", "A"])), "A", "at the end of its part too");
  assert.deepEqual(part(["G  C", "A"], "Intro").map((line) => line.bars), ["G  C", "A"], "nobody sings an intro");
  assert.deepEqual(part(["G  C", "Rain on the roof", "A", "Rain on the road"]).map(sung), ["[G]Rai[C]n on the roof", "[A]Rain on the road"], "under words it is a chord");
  assert.deepEqual(part(["G  C", "Am", "Rain on the road"]).map((line) => line.bars ?? sung(line)), ["G  C", "[Am]Rain on the road"], "no other chord is a word");
  assert.equal(chordCount(importOf(fixture("10-lyric-lines-like-chords")).chart), 12, "chart 10");
});

check("9. a line of 5,000 chords that ends in a word is read in under a second", () => {
  const from = performance.now();
  readPaste(`[Verse 1]\nx   ${"G   ".repeat(5000)}x\nx   ${"G   ".repeat(5000)}`);
  assert.ok(performance.now() - from < 1000, `${Math.round(performance.now() - from)} ms`);
});

console.log(failed > 0 ? `check:paste-chords: ${failed} failed` : "check:paste-chords: all passed");
process.exitCode = failed > 0 ? 1 : 0;
