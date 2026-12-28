import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * Lines that are not the chart stay out of it and are counted: a fingering grid, a page number, a tab. A paste with a
 * blank line after every line comes back as chord rows over their lyrics. Every case goes through `readPaste` and
 * `parseSheet`, as a paste and a picked file do. Each chart here is made up.
 */

type Line = { chords?: string; lyrics?: string; bars?: string; note?: string };
type Section = { heading: string; lines: Line[] };
type LeftOut = { count: number; what: string };
type Draft = { chart: string; keyNote: string; leftOut: LeftOut[] };
type Modules = {
  readPaste: (text: string) => { chart: string; facts: { title?: string; artist?: string; capo?: number; keyRoot?: string }; leftOut: LeftOut[] };
  parseSheet: (text: string) => { sections: Section[] };
  draftOf: (extracted: { text: string }, name: string) => Draft;
  judge: (draft: Draft, found: { doubts: string[] }, songs: unknown[], others: unknown[]) => { verdict: string; reasons: string[] };
};

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const bundle = await build({
  stdin: {
    contents: `
      export { readPaste } from "./src/song-paste.ts";
      export { parseSheet } from "./src/song-text.ts";
      export { draftOf, judge } from "./src/song-import-model.ts";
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
const { readPaste, parseSheet, draftOf, judge }: Modules = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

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

/** The sections a paste makes, headings in capitals. The chart it writes must read back as the same sections. */
function read(text: string): Section[] {
  const { chart } = readPaste(text);
  const { sections } = parseSheet(chart);
  assert.equal(js(parseSheet(readPaste(chart).chart).sections), js(sections), `${js(text)}: the chart reads back as itself (${js(chart)})`);
  return sections.map((section) => ({ ...section, heading: section.heading.toUpperCase() }));
}
const headings = (text: string) => read(text).map((section) => section.heading);
const left = (text: string, what: string) => readPaste(text).leftOut.find((each) => each.what === what)?.count ?? 0;
/** The chart's lines, each run of spaces as one. */
const linesOf = (chart: string) => chart.split("\n").map((line) => line.trim().replace(/\s+/g, " "));
const fixture = (chart: string) => readFileSync(join(root, "tests", "fixtures", "import-torture", `${chart}.txt`), "utf8").replace(/\r\n/g, "\n");
/** What the review row says about a file: Check this, or Looks good. */
const verdictOf = (text: string, name: string) => judge(draftOf({ text }, name), { doubts: [] }, [], []);
/** Word's double spacing: a blank line after every line. */
const doubled = (lines: string[], blank = "") => lines.flatMap((line) => [line, blank]).join("\n");

const VERSE = ["[Verse 1]", "G         D", "Rain on the roof tonight"];
const GRID = ["G      320003", "Cadd9  x32033", "Em     022000", "D      xx0232", "Dsus4  xx0233"];

check("1. High 4: chart 02, a fingering grid under a capo line is out of the chart and counted, and the capo holds", () => {
  const text = fixture("02-ug-copy-paste-nav-junk");
  const { chart, facts } = readPaste(text);
  assert.ok(!/\d{3}/.test(chart), `no fret mark is left (${js(chart)})`);
  assert.deepEqual(headings(text), ["INTRO", "VERSE 1", "PRE-CHORUS", "CHORUS", "SOLO", "OUTRO"]);
  assert.deepEqual([facts.capo, facts.keyRoot, linesOf(chart)[1]], [2, "A", "A Dadd9 F#m E"], "the capo raises the chords");
  assert.equal(left(text, "tab lines"), 5, "the five grid lines are counted");
  assert.deepEqual(verdictOf(text, "02.txt"), { verdict: "good", reasons: [] }, "the row says Looks good");
});

check("2. the grid with no capo line, in each way a page writes it, and a tab block are left out and counted", () => {
  const forms = [GRID, ["G: 320003", "Cadd9 = x32033"], ["G - 320003", "G/B – X20033"], ["G 320003  Cadd9 x32033   Em 022000"], ["C (x32010)", "F#m7b5 2x221x"], ["C x 3 2 0 1 0", "Bm x-10-12-11-10-x"], ["F 133211"]];
  for (const grid of forms) {
    for (const [where, text] of [["above", [...grid, "", ...VERSE]], ["below", [...VERSE, "", ...grid]], ["above, under a capo", ["Capo: 2", "", ...grid, "", ...VERSE]]] as const) {
      const pasted = text.join("\n");
      assert.deepEqual(read(pasted).map(({ heading, lines }) => [heading, lines.length]), [["VERSE 1", 1]], `${js(grid)} ${where}`);
      assert.equal(left(pasted, "tab lines"), grid.length, `${js(grid)} ${where} is counted`);
    }
  }
  const tab = ["e|---0---3---|", "B|---1---0---|", "G|---0---0---|"];
  const pasted = [...VERSE, "", ...tab].join("\n");
  assert.deepEqual([read(pasted).length, left(pasted, "tab lines")], [1, 3], "a tab block");
});

check("3. a lyric with digits and an x stays a lyric, and a chord row with a repeat mark stays a chord row", () => {
  for (const line of ["Call 555-123 x42", "Call me at 555 0123 x 12", "Dial 867530 tonight", "A call to 1-800-555-0199", "A 555 0123 for you", "Room 320003", "Am 5 5 5 0 1 2 3", "Be x32033", "Gm 1 2 3 4 5 6"]) {
    const pasted = [...VERSE, line].join("\n");
    assert.deepEqual(read(pasted)[0].lines.slice(1), [{ lyrics: line }], line);
    assert.deepEqual(readPaste(pasted).leftOut, [], `${line} leaves nothing out`);
  }
  assert.deepEqual(read("[Intro]\nG  D  x2")[0].lines, [{ bars: "G  D" }, { note: "x2" }]);
});

check("4. chart 24: a blank line after every line gives chord rows over their lyrics", () => {
  const text = fixture("24-double-spaced-word-paste");
  const pair = (chords: string, lyrics: string) => ({ chords, lyrics });
  assert.deepEqual(read(text), [
    { heading: "VERSE 1", lines: [pair("G", "Morning sun through the kitchen window"), pair("D", "Coffee on the stove"), pair("Em", "Radio playing soft and low"), pair("C", "Nowhere else I'd rather go")] },
    { heading: "CHORUS", lines: [pair("C", "Stay a little longer"), pair("G", "Stay a little more"), pair("D", "Morning's just begun"), pair("G", "Don't walk out that door")] },
  ]);
  const { facts } = readPaste(text);
  assert.deepEqual([facts.title, facts.artist], ["Kitchen Window", "Nora Blake"]);
});

check("4b. a double-spaced paste reads as the same paste single-spaced, whatever its blank lines hold", () => {
  const charts: [string, string[]][] = [
    ["rows of chords", ["Tin Roof", "The Larks", "[Verse 1]", "G         D", "Rain on the roof tonight", "Em   C", "Low lamps along the road", "[Chorus]", "C    G", "Carry me on home"]],
    ["words in lower case under rows of chords", ["Verse 1", "G         D", "rain on the roof", "Em   C", "low lamps glow", "Chorus", "C    G", "carry me home"]],
    ["one chord a line, and a long line that starts in lower case", ["Verse 1", "G", "Rain on the roof tonight", "D", "and the low lamps along the road", "C", "Carry me on home again"]],
    ["a lower-case line above the chart", ["Tin Roof", "by the larks", "G", "Rain on the roof tonight", "D", "Low lamps along the road"]],
    ["a line with no chord", ["Verse 1", "G", "Rain on the roof tonight", "Low lamps along the long road", "C", "Carry me on home again"]],
    ["an intro and a tab", ["Intro", "e|--0--1--|", "G   D", "Verse 1", "G", "Rain on the roof tonight", "D", "Low lamps along the road"]],
  ];
  for (const [what, lines] of charts) {
    const want = read(lines.join("\n"));
    assert.ok(want.some((section) => section.lines.some((line) => line.chords && line.lyrics)), `${what}: has a pair`);
    for (const blank of ["", " ", "\u00a0", "\t"]) assert.deepEqual(read(doubled(lines, blank)), want, `${what}, blank ${js(blank)}`);
    for (const end of [" ", "\u00a0", "\t"]) assert.equal(readPaste(doubled(lines.map((line) => line + end))).chart, readPaste(doubled(lines)).chart, `${what}, each line ending in ${js(end)}`);
  }
  const stanzas = ["G  D", "Rain on the roof", "", "C  G", "Carry me home"];
  assert.deepEqual(read(doubled(stanzas)), read(stanzas.join("\n")), "an empty line typed between two stanzas still parts them");
  assert.equal(read(doubled(stanzas)).length, 2);
});

check("5. a paste with a blank line only between sections is not rejoined", () => {
  const sections = ["G  D", "Rain on the roof tonight", "", "C  G", "Carry me on home", "", "Em  C", "Low lamps along the road"].join("\n");
  assert.equal(readPaste(sections).chart, sections, "it stays as pasted");
  assert.equal(read(sections).length, 3);
  const one = "G  D\n\nRain on the roof tonight";
  assert.equal(readPaste(one).chart, one, "one chord row over one line is too little to tell by");
  // One pair of lines that touch is enough: this blank line under a chord row was typed.
  const typed = [...VERSE, "", "Em  C", "", "Low lamps along the road", "", "G  D", "", "Carry me on home"].join("\n");
  assert.deepEqual(read(typed)[0].lines.slice(1), [{ bars: "Em  C" }, { lyrics: "Low lamps along the road" }, { bars: "G  D" }, { lyrics: "Carry me on home" }]);
});

check("5b. an app's copy, a blank line after each chord and each few words, still joins its words into lines", () => {
  const copy = doubled(["[Verse 1]", "G", "Harbor lamps", "D", "burning low", "C", "Carry me", "G", "back home"]);
  assert.deepEqual(read(copy)[0].lines.map((line) => line.lyrics), ["Harbor lamps burning low", "Carry me back home"]);
  const chords = doubled(["Chorus", "D", "G", "Window on the water", "C", "Me and the tide"]);
  assert.deepEqual(read(chords)[0].lines.map((line) => line.chords?.split(/\s+/)), [["D", "G"], ["C"]], "lone chords in a run go on one row");
  const intro = doubled(["[Intro]", "G  D", "Play it twice", "C  G", "Let it ring", "[Verse 1]", "G", "Harbor lamps", "D", "burning low"]);
  assert.deepEqual(read(intro).at(-1)!.lines.map((line) => line.lyrics), ["Harbor lamps burning low"], "rows of chords in an intro do not make it a typed chart");
});

check("6. a page number is left out and counted, and a page that is sung is not", () => {
  for (const mark of ["Page 1 of 2", "page 2 / 3", "PAGE 10 OF 12"]) {
    const pasted = [...VERSE, "", mark, "", "Em        C", "Low lamps along the road"].join("\n");
    assert.deepEqual(read(pasted), read([...VERSE, "", "Em        C", "Low lamps along the road"].join("\n")), mark);
    assert.deepEqual(readPaste(pasted).leftOut, [{ count: 1, what: "site lines" }], `${mark} is counted`);
  }
  for (const sung of ["Page 1 of my heart", "Turn to page 1 of 2", "Page one of two"]) {
    assert.deepEqual(read([...VERSE, sung].join("\n"))[0].lines.slice(1), [{ lyrics: sung }], sung);
  }
});

check("7. chart 21: an INTRO that held only tab says so, so no section is empty", () => {
  const sections = read(fixture("21-tablature-and-stage-cues"));
  assert.deepEqual(sections.map((section) => section.heading), ["INTRO", "VERSE 1", "CHORUS", "BRIDGE"]);
  assert.deepEqual(sections[0].lines, [{ note: "Tab left out" }]);
  assert.equal(left(fixture("21-tablature-and-stage-cues"), "tab lines"), 6);
  const tab = ["e|---0---3---|", "B|---1---0---|"];
  const lines = (text: string[]) => read(text.join("\n"))[0].lines;
  for (const under of [tab, ["", ...tab, ""], ["{sot}", ...tab, "{eot}"]]) {
    assert.deepEqual(lines(["[Solo]", ...under, ...VERSE]), [{ note: "Tab left out" }], js(under));
    assert.deepEqual(read([...VERSE, "", "[Solo]", ...under].join("\n"))[1].lines, [{ note: "Tab left out" }], `${js(under)} at the end`);
  }
  assert.deepEqual(lines(["[Solo]", ...tab, "G  D", ...VERSE]), [{ bars: "G  D" }], "a part that keeps a line gets no such note");
  assert.deepEqual(lines(["[Solo] G  D", ...tab, ...VERSE]), [{ bars: "G  D" }], "nor one with chords on its heading");
  assert.deepEqual(lines(["[Solo]", ...VERSE]), [], "nor one the page left empty itself");
  assert.deepEqual(lines(["[Solo]", "Page 1 of 2", ...VERSE]), [], "nor one with only a page number under it");
});

check("8. chart 23: two columns import as today less the page numbers, and the row says Check this", () => {
  const text = fixture("23-pdf-two-column-page-numbers");
  const { chart, leftOut } = readPaste(text);
  const from = text.split("\n").slice(5).filter((line) => !/^Page \d/.test(line));
  assert.deepEqual(linesOf(chart).filter(Boolean), linesOf(from.join("\n")).filter(Boolean), "each line across both columns stays whole");
  assert.deepEqual(leftOut, [{ count: 4, what: "lines above the first section" }, { count: 2, what: "site lines" }]);
  assert.deepEqual(verdictOf(text, "23.txt"), { verdict: "check", reasons: ["page-marks"] });
});

check("9. a long line of letters, spaces or fret marks is read in under a second", () => {
  for (const line of ["A".repeat(60000), `A${" ".repeat(20000)}x`, "A 0 ".repeat(5000), `A ${"0".repeat(20000)}`]) {
    const start = performance.now();
    readPaste(`[Verse 1]\n${line}`);
    const took = performance.now() - start;
    assert.ok(took < 1000, `${js(line.slice(0, 12))}: ${Math.round(took)} ms`);
  }
});

if (failed > 0) process.exitCode = 1;
console.log(failed > 0 ? `check:paste-junk: ${failed} failed` : "check:paste-junk: all passed");
