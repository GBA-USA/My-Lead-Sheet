import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * A pasted chart keeps the sections its writer named. A bar count, a stage cue and the words after a name are notes, and
 * a blank line inside a named section starts no new one. Every case goes through `readPaste` and `parseSheet`, as a paste
 * and a picked file do. Each chart here is made up.
 */

type Line = { chords?: string; lyrics?: string; bars?: string; note?: string };
type Section = { heading: string; lines: Line[] };
type Draft = { chart: string; lengthSec: number | null };
type Modules = {
  readPaste: (text: string) => { chart: string };
  parseSheet: (text: string) => { sections: Section[] };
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
      export { parseSheet } from "./src/song-text.ts";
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
const { readPaste, parseSheet, draftOf, chordCount, readingOf, safetyFlags }: Modules = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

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

/**
 * The sections a paste makes, headings in capitals: a chart that only needs that style stays as pasted. The chart it
 * writes must read back as the same sections.
 */
function read(text: string): Section[] {
  const { chart } = readPaste(text);
  const { sections } = parseSheet(chart);
  assert.equal(js(parseSheet(readPaste(chart).chart).sections), js(sections), `${js(text)}: the chart reads back as itself (${js(chart)})`);
  return sections.map((section) => ({ ...section, heading: section.heading.toUpperCase() }));
}
const headings = (sections: Section[]) => sections.map((section) => section.heading);
const notes = (section: Section) => section.lines.flatMap((line) => (line.note === undefined ? [] : [line.note]));
const words = (section: Section) => section.lines.flatMap((line) => (line.lyrics === undefined ? [] : [line.lyrics.trim()]));
/** Each section as its heading and its notes. */
const outline = (text: string) => read(text).map((section) => [section.heading, ...notes(section)]);

const PAIR = "G         D\nRain on the roof tonight";
const fixture = (chart: string) => readFileSync(join(root, "tests", "fixtures", "import-torture", `${chart}.txt`), "utf8");
function chartOf(name: string) {
  const text = fixture(name);
  const made = draftOf({ text }, `${name}.txt`);
  return { sections: parseSheet(made.chart).sections, flags: safetyFlags(readingOf(text, made, chordCount(made.chart))), chart: made.chart };
}

check("1. B2: a bracket that holds only a bar count is a note on its section, never a heading", () => {
  for (const count of ["8 M", "14 M", "4 or 6 M", "8 bars", "1 bar", "4-6 measures"]) {
    assert.deepEqual(outline(`[Verse 1] [${count}]\n${PAIR}`), [["VERSE 1", count]], `[${count}] after the name`);
    assert.deepEqual(outline(`[Verse 1][${count}]\n${PAIR}`), [["VERSE 1", count]], `[${count}] touching the name`);
    assert.deepEqual(outline(`[Verse 1]\n[${count}]\n${PAIR}`), [["VERSE 1", count]], `[${count}] on its own line`);
    assert.deepEqual(outline(`[Verse 1]\n${PAIR}\n\n[${count}]\n${PAIR}`), [["VERSE 1", count]], `[${count}] after a blank line`);
  }
  assert.deepEqual(outline(`Verse 1 [8 M]\n${PAIR}`), [["VERSE 1", "8 M"]], "a name with no bracket");
  assert.deepEqual(outline(`Verse 1: (8 M)\n${PAIR}`), [["VERSE 1", "8 M"]], "a name with a colon");
  const [intro, ...more] = read("[Intro] [4 M] | G | D |");
  assert.deepEqual([intro, more.length], [{ heading: "INTRO", lines: [{ note: "4 M" }, { bars: "| G | D |" }] }, 0], "bars after a count stay bars");
  assert.deepEqual(read("[Intro]\n[4 M] G  D")[0].lines, [{ note: "4 M" }, { bars: "G  D" }], "so do chords on a line of their own");
  assert.deepEqual(headings(read(`[8 Mile]\n${PAIR}`)), ["8 MILE"], "a name that starts with a number is a heading");
  const copy = ["[8 M]", "", "G", "Porch", " light on the ", "C", "hill", "", "", "D", "Carry", " me on the ", "G", "road"].join("\n");
  assert.equal(read(copy).length, 2, "a phone's copy of a page whose only bracket is a bar count names no part, so its blank line still parts two stanzas");
});

check("1b. chart 01: ten sections in the writer's order, each bar count and vocal cue a note", () => {
  const { sections, flags } = chartOf("01-brian-stop-draggin-my-heart-around");
  assert.deepEqual(
    sections.map((section) => [section.heading, ...notes(section)]),
    [
      ["INTRO", "12 M", "FEMALE Vocal"],
      ["VERSE 1", "8 M"],
      ["CHORUS 1", "12 M"],
      ["VERSE 2", "12 M", "MALE Vocal"],
      ["CHORUS 2", "10 M", "FEMALE Vocal"],
      ["INTERLUDE", "14 M"],
      ["VERSE 3", "12 M", "MALE Vocal"],
      ["CHORUS 3", "12 M", "MALE and FEMALE Vocals"],
      ["CODA", "12 M", "FEMALE Vocal"],
      ["FINALE", "4 or 6 M", "Since the original fades out, there are 2 options"],
    ],
  );
  assert.deepEqual(flags, [], "it is not flagged");
});

check("2. Turnaround, Post-Chorus, Vamp and Finale are headings, bare or boxed", () => {
  for (const name of ["Turnaround", "Post-Chorus", "Vamp", "Finale", "Post Chorus", "Pre Chorus", "Vamp 2"]) {
    for (const line of [name, `${name}:`, `[${name}]`]) assert.deepEqual(headings(read(`Verse 1\n${PAIR}\n\n${line}\n| G | D |`)), ["VERSE 1", name.toUpperCase()], line);
  }
});

check("3. words after a section name are its note, and chords after it are still chords", () => {
  // After a dash the note stays on the heading line, in its own case, as BRIDGE (quiet) does.
  assert.equal(readPaste("OUTRO - fade\nG   C   G").chart.split("\n")[0], "OUTRO - fade:");
  assert.equal(readPaste("Solo - 12 bars\n| A | D |").chart.split("\n")[0], "SOLO - 12 bars:");
  assert.deepEqual(outline("OUTRO - fade\nG   C   G"), [["OUTRO - FADE"]]);
  assert.deepEqual(outline("Solo - 12 bars\n| A | D |"), [["SOLO - 12 BARS"]]);
  assert.deepEqual(outline("[Outro – fade]\nG   C   G"), [["OUTRO – FADE"]]);
  assert.deepEqual(outline(`[Chorus] (16 bars)\n${PAIR}`), [["CHORUS", "16 bars"]]);
  assert.deepEqual(outline(`[Chorus] ** All voices -\n${PAIR}`), [["CHORUS", "All voices"]]);
  assert.deepEqual(outline(`[Chorus]:\n${PAIR}`), [["CHORUS"]], "a colon after the bracket is no note");
  assert.deepEqual(read("Intro - G  D  Em")[0], { heading: "INTRO", lines: [{ bars: "G  D  Em" }] });
  assert.deepEqual(read("[Intro] [G] [D]"), [{ heading: "INTRO", lines: [{ bars: "G D" }] }]);
  assert.deepEqual(read("[Verse 1] [G]Rain on the [D]roof"), [{ heading: "VERSE 1", lines: [{ chords: "G           D", lyrics: "Rain on the roof" }] }]);
});

check("4. a heading drawn with marks is a heading with the marks gone", () => {
  const drawn: [string, string][] = [
    ["## Verse 1", "VERSE 1"],
    ["**Chorus**", "CHORUS"],
    ["--- Bridge ---", "BRIDGE"],
    ["=== Solo ===", "SOLO"],
    ["=== SOLO ===", "SOLO"],
    ["**[Chorus]**", "CHORUS"],
    ["**Chorus:**", "CHORUS"],
    ["— Bridge —", "BRIDGE"],
    ["__Outro__", "OUTRO"],
  ];
  for (const [line, want] of drawn) assert.deepEqual(outline(`${line}\n${PAIR}`), [[want]], line);
  assert.deepEqual(outline(`**Verse 1** [8 M]\n${PAIR}`), [["VERSE 1", "8 M"]]);
  assert.deepEqual(words(read(`[Verse 1]\n${PAIR}\n--- all night ---`)[0]), ["Rain on the roof tonight", "--- all night ---"], "marks around words that name no part stay");
  assert.deepEqual(headings(chartOf("17-markdown-and-decorated-headings").sections), ["VERSE 1", "CHORUS", "BRIDGE", "SOLO"]);
});

check("5. a repeat is told apart from the name it repeats", () => {
  assert.deepEqual(outline(`[Chorus 2x]\n${PAIR}`), [["CHORUS", "x2"]]);
  assert.deepEqual(outline(`Chorus x2\n${PAIR}`), [["CHORUS", "x2"]]);
  // Chart 20's want file names this heading, so the repeat stays on the heading line.
  for (const line of ["(Repeat Chorus)", "[Repeat Chorus]", "Repeat Chorus"]) assert.deepEqual(outline(`[Chorus]\n${PAIR}\n\n${line}`), [["CHORUS"], ["REPEAT CHORUS"]], line);
  assert.deepEqual(outline(`Bridge (2x)\n${PAIR}`), [["BRIDGE (2X)"]], "a count in round brackets stays on the heading");
  assert.deepEqual(outline(`{soc}\n${PAIR}\n{eoc}\n{c: Repeat chorus}`), [["CHORUS", "Repeat chorus"]], "a ChordPro comment to repeat a part is a note");
});

check("6. a blank line ends a named section only before the next heading, and a chart with no heading still splits", () => {
  const verse = `${PAIR}\n\n${PAIR}\n\n\n${PAIR}`;
  const [first, second, ...more] = read(`Verse 1\n${verse}\n\nChorus\n${PAIR}`);
  assert.deepEqual([first.heading, first.lines.length, second.heading, second.lines.length, more.length], ["VERSE 1", 3, "CHORUS", 1, 0]);
  assert.deepEqual(headings(read(verse)), ["VERSE 1", "VERSE 2", "VERSE 3"]);
  assert.deepEqual(headings(read(`${PAIR}\n\nHEY!\n\n${PAIR}\n\n${PAIR}`)), ["VERSE 1", "HEY!", "VERSE 2", "VERSE 3"], "a shouted line names no section");
  assert.deepEqual(headings(read(`${PAIR}\n\n${PAIR}\n\n[Chorus]\n${verse}`)), ["VERSE 1", "VERSE 2", "CHORUS"], "blank lines above the first heading still split");
  assert.deepEqual(headings(read(`{soc}\n${PAIR}\n{eoc}\n\n${PAIR}`)), ["CHORUS"], "the end of a ChordPro part starts none");
  assert.deepEqual(headings(read(`${PAIR}\n{eov}\n${PAIR}`)), ["VERSE 1", "VERSE 2"], "with no name it splits as a blank line does");
  assert.deepEqual(read("[Verse 1]\nG  D\n\nRain on the roof")[0].lines, [{ bars: "G  D" }, { lyrics: "Rain on the roof" }], "chords set apart by a blank line do not move onto the next words");
  assert.deepEqual(read("[Verse 1]\nG    D    C\n\nRain on the roof")[0].lines, [{ bars: "G    D    C" }, { lyrics: "Rain on the roof" }], "however wide the row is");
  assert.deepEqual(read("[Verse 1]\n| G | D |\n\nRain on the roof")[0].lines, [{ bars: "| G | D |" }, { lyrics: "Rain on the roof" }], "a bar row stays as it is");
  assert.equal(readPaste("[Verse 1]\n| G | D |\n\nRain on the roof").chart, "VERSE 1\n| G | D |\nRain on the roof", "in the chart box too");
});

check("6b. charts 18 and 20 hold two and four sections, and chart 19 still splits in three", () => {
  assert.deepEqual(headings(chartOf("18-blank-lines-inside-verse").sections), ["VERSE 1", "CHORUS"]);
  assert.equal(chartOf("18-blank-lines-inside-verse").sections[0].lines.length, 3);
  assert.deepEqual(headings(chartOf("20-repeat-cues").sections), ["VERSE 1", "CHORUS", "REPEAT CHORUS", "CHORUS"]);
  assert.deepEqual(headings(chartOf("19-no-section-headings").sections), ["Verse 1", "Verse 2", "Verse 3"]);
});

check("6d. a part nobody sings ends where the singing starts, and keeps its playing, its cues and its lead-in", () => {
  for (const sung of ["Rain on the roof", PAIR, "[G]Rain on the [D]roof", "[G]Rain on the roof"]) {
    const [intro, verse, ...more] = read(`[Intro]\nG  D\n\n${sung}\n\n${sung}\n\n[Chorus]\n${sung}\n\n${sung}`);
    assert.deepEqual([intro, verse.heading, ...headings(more)], [{ heading: "INTRO", lines: [{ bars: "G  D" }] }, "VERSE 1", "VERSE 2", "CHORUS"], sung);
  }
  assert.deepEqual(headings(read("[Intro]\nG  D\n\nC  D\n\n(Drums enter)\n\n| G | D |\n\n[G]  [D]  Oh, the")), ["INTRO"]);
  assert.deepEqual(outline(`[Solo]\nLet it ring\n\nPlay it twice\nG  D`), [["SOLO", "Let it ring", "Play it twice"]]);
});

check("6c. chart 24: a chord on a line of its own goes with the words after it, not past the end of the line before", () => {
  const { sections, flags } = chartOf("24-double-spaced-word-paste");
  assert.deepEqual(headings(sections), ["VERSE 1", "CHORUS"]);
  const held = sections.flatMap((section) => section.lines.flatMap((line) => `${line.chords ?? ""} ${line.bars ?? ""}`.trim().split(/\s+/).filter(Boolean).map((chord) => [chord, line.lyrics])));
  assert.deepEqual(held.filter(([, sung]) => sung), [["G", "Morning sun through the kitchen window"], ["D", "Coffee on the stove"], ["Em", "Radio playing soft and low"], ["C", "Nowhere else I'd rather go"], ["C", "Stay a little longer"], ["G", "Stay a little more"], ["D", "Morning's just begun"], ["G", "Don't walk out that door"]]);
  assert.deepEqual(held.map(([chord]) => chord), ["G", "D", "Em", "C", "C", "G", "D", "G"], "every chord, in the order it is played");
  assert.deepEqual(flags, []);
});

check("7. a stage cue, a strumming line and a bar count are notes and split nothing", () => {
  for (const [line, note] of [["(Softly)", "Softly"], ["(4 bars)", "4 bars"], ["Strumming: D DU UDU", "Strumming: D DU UDU"], ["Strumming pattern: D DU", "Strumming pattern: D DU"], ["** MALE Vocal -", "MALE Vocal"]]) {
    assert.deepEqual(read(`[Verse 1]\n${line}\n${PAIR}`).map((section) => [section.heading, notes(section), words(section)]), [["VERSE 1", [note], ["Rain on the roof tonight"]]], `${line} under a heading`);
    assert.deepEqual(outline(`[Verse 1]\n${PAIR}\n\n${line}\n\n${PAIR}`), [["VERSE 1", note]], `${line} between two blank lines`);
    assert.deepEqual(outline(`[Verse 1]\n${PAIR}\n\n${line}\nChorus\n${PAIR}`), [["VERSE 1", note], ["CHORUS"]], `${line} right above a heading`);
  }
  const { sections } = chartOf("21-tablature-and-stage-cues");
  assert.deepEqual(sections.map((section) => [section.heading, ...notes(section)]), [["INTRO", "Tab left out"], ["VERSE 1", "Softly", "Drums enter"], ["CHORUS", "Strumming: D DU UDU"], ["BRIDGE", "A capella"]]);
});

check("7b. words in round brackets that are sung stay sung", () => {
  assert.deepEqual(words(read("[Chorus]\nG         D\n(Hold on, hold on)")[0]), ["(Hold on, hold on)"], "under a chord row");
  assert.deepEqual(words(read(`[Chorus]\n${PAIR}\n(all night long)`)[0]), ["Rain on the roof tonight", "(all night long)"], "after a sung line");
  assert.deepEqual(words(read("[Chorus]\n(Na na na)\nRain on the roof tonight")[0]), ["(Na na na)", "Rain on the roof tonight"], "with sung words right under it");
});

check("8. a sung line that starts with a section's name stays a lyric", () => {
  for (const line of ["Bridge over the river, carry me home", "Bridge of sighs", "Vamp it up tonight", "Repeat the words I said", "Break it down, break it down", "Solo I wander - all through the night", "Verse and chorus, that is all I know"]) {
    assert.deepEqual(read(`[Verse 1]\nG         D\n${line}\n${line}`).map((section) => [section.heading, words(section)]), [["VERSE 1", [line, line]]], line);
  }
});

check("9. a line of 20,000 marks, spaces or brackets is read in under a second", () => {
  const from = performance.now();
  for (const run of ["- ", "* ", "   ", "[8 M] ", "(", "=", "x "]) readPaste(`[Verse 1]\nVerse ${run.repeat(20_000 / run.length)}x\n${run.repeat(20_000 / run.length)}x\n[Verse 2] ${run.repeat(20_000 / run.length)}x`);
  assert.ok(performance.now() - from < 1000, `${Math.round(performance.now() - from)} ms`);
});

console.log(failed > 0 ? `check:paste-sections: ${failed} failed` : "check:paste-sections: all passed");
process.exitCode = failed > 0 ? 1 : 0;
