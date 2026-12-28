import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * The lines above a pasted chart give the song's artist, title, key, tempo, time, capo and runtime, however the page
 * wrote them on one line. Every case goes through `readPaste`, as a paste and a picked file do. Each chart here is made
 * up. A case that says a fact is missing sits beside one where the same fact is read.
 */

type Facts = { title?: string; artist?: string; keyRoot?: string; keyMode?: string; tempo?: number; timeSignature?: string; capo?: number; lengthSec?: number };
type Pasted = { facts: Facts; chart: string; leftOut: { count: number; what: string }[] };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const bundle = await build({
  stdin: { contents: `export { readPaste } from "./src/song-paste.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
});
const { readPaste }: { readPaste: (text: string) => Pasted } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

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

/** A chart in G under the header, with a heading first. */
const CHART = ["[Verse 1]", "G                C", "Paper lanterns on the water", "D                G", "Drifting slowly out to sea"];
/** The same chart with no heading, so the line above it could be sung. */
const BARE = CHART.slice(1);
const over = (header: string[], chart = CHART) => readPaste([...header, ...chart].join("\n"));
/** Compares only the facts `want` names. Undefined asks that the fact is missing. */
function gives(header: string[], want: Facts, chart = CHART) {
  const { facts } = over(header, chart);
  const got = Object.fromEntries(Object.keys(want).map((name) => [name, facts[name as keyof Facts]]));
  assert.deepEqual(got, want, `${js(header)} gives ${js(want)} (got ${js(facts)})`);
}
/** The header leaves the chart, and the chart keeps every line of its own. */
function leaves(line: string) {
  const plain = over(["Lantern Song", ""]).chart;
  assert.equal(over(["Lantern Song", line, ""]).chart, plain, `${js(line)} leaves the chart and nothing else does`);
}
const fixture = (chart: string) => readPaste(readFileSync(join(root, "tests", "fixtures", "import-torture", `${chart}.txt`), "utf8")).facts;

const B3 = "4/4 TIME @ 106 BPM (4 Min. 5 Sec. or 4 Min. 9 Sec.) in 'G'.";
check("1. B3: one line gives 4/4, 106, the key of G and 245 seconds, the first of its two runtimes", () => {
  gives([B3], { timeSignature: "4/4", tempo: 106, keyRoot: "G", keyMode: "major", lengthSec: 245 });
  gives([B3.replace("'G'", "'Bbm'")], { keyRoot: "Bb", keyMode: "minor", tempo: 106 });
  leaves(B3);
});

const LINES: [line: string, facts: Facts][] = [
  ["Key: A | Tempo: 72 | Time: 4/4", { keyRoot: "A", keyMode: "major", tempo: 72, timeSignature: "4/4" }],
  ["Key: Bbm | BPM: 92 | 6/8", { keyRoot: "Bb", keyMode: "minor", tempo: 92, timeSignature: "6/8" }],
  ["Key - D | Tempo - 88 | Time Signature - 2/4", { keyRoot: "D", tempo: 88, timeSignature: "2/4" }],
  ["Key: E Tempo: 104 Time: 3/4 Capo: none", { keyRoot: "E", tempo: 104, timeSignature: "3/4", capo: undefined }],
  ["Key: Em, 76 bpm, 4/4", { keyRoot: "E", keyMode: "minor", tempo: 76, timeSignature: "4/4" }],
  ["A minor • 120 BPM • 3:45", { keyRoot: "A", keyMode: "minor", tempo: 120, lengthSec: 225 }],
  ["6/8 time at 60 bpm in the key of Ab", { timeSignature: "6/8", tempo: 60, keyRoot: "Ab" }],
  ["Tuning: Eb Ab Db Gb Bb Eb | Tempo: 118", { tempo: 118 }],
  ["Tempo: Moderate | Key: D", { keyRoot: "D", tempo: undefined }],
  ["In 'Em' | 76 BPM | Duration: 4:12", { keyRoot: "E", keyMode: "minor", tempo: 76, lengthSec: 252 }],
];
check("2 and 4. facts joined by a bar, a dot, a comma, a dash or only their labels are each read, and the line leaves the chart", () => {
  for (const [line, facts] of LINES) {
    gives([line], facts);
    leaves(line);
  }
});

check("2b. a line on its own is still read: a runtime by its label, a key, a tempo, a time and a capo", () => {
  for (const [line, facts] of [
    ["Duration: 3:45", { lengthSec: 225 }],
    ["Running Time: 3 min 5 sec", { lengthSec: 185 }],
    ["Key: F#m", { keyRoot: "F#", keyMode: "minor" }],
    ["Tempo: 96 bpm", { tempo: 96 }],
    ["Time Signature: 12/8", { timeSignature: "12/8" }],
    ["Capo 3rd fret", { capo: 3 }],
  ] as [string, Facts][]) gives([line], facts);
});

check("3. Key of E - 128 bpm - Capo 4 applies the capo: shapes in C sound in E", () => {
  const shapes = ["Verse 1", "C                F", "Turn it up and let it play", "G                C", "Till the morning takes the day"];
  const { facts, chart } = over(["Key of E - 128 bpm - Capo 4"], shapes);
  assert.deepEqual([facts.keyRoot, facts.keyMode, facts.tempo, facts.capo], ["E", "major", 128, 4], js(facts));
  assert.match(chart, /^E {16}A$/m, `the first row sounds four frets up (${js(chart)})`);
  const chart28 = fixture("28-hyphenated-punctuation-title");
  assert.deepEqual([chart28.keyRoot, chart28.tempo, chart28.capo], ["E", 128, 4], js(chart28));
});

check("5. facts at the end of a title line are read and cut off the title and the artist", () => {
  const song = { title: "Copper Kettle", artist: "The Ridge Runners" };
  gives(["Copper Kettle - The Ridge Runners (Key of G, 110 BPM)"], { ...song, keyRoot: "G", tempo: 110 });
  gives(["Copper Kettle - The Ridge Runners (Key: G, 110 BPM)"], { ...song, keyRoot: "G", tempo: 110 });
  gives(["Copper Kettle | The Ridge Runners | Capo 2 | 3/4 time"], { ...song, capo: 2, timeSignature: "3/4" });
  gives(["Copper Kettle (3:45)", "by The Ridge Runners"], { ...song, lengthSec: 225 });
  gives(["Copper Kettle (Slow Down)"], { title: "Copper Kettle (Slow Down)", tempo: undefined });
});

check("6. the artist comes from a label, a by line, a credit, a bare line under the title, or after a dash", () => {
  for (const [header, artist] of [
    [["Lantern Song", "Artist: The Night Owls"], "The Night Owls"],
    [["Lantern Song", "", "Artist: Earth, Wind and Lanterns"], "Earth, Wind and Lanterns"],
    [["Title: Lantern Song | Artist: The Night Owls | Key: G"], "The Night Owls"],
    [["Lantern Song", "Artist: Harry Marsh Jr. | Key: G"], "Harry Marsh Jr."],
    [["Lantern Song", "by The Night Owls"], "The Night Owls"],
    [["Lantern Song", "By the Night Owls"], undefined],
    [["Lantern Song", "Written by: Hannah Cole"], "Hannah Cole"],
    [["Lantern Song", "Words & Music by Redd Marsh and Pee Wee Holt"], "Redd Marsh and Pee Wee Holt"],
    [["Lantern Song", "Written By: Harry Marsh Jr."], "Harry Marsh Jr."],
    [["Lantern Song", "The Night Owls"], "The Night Owls"],
    [["Lantern Song", "", "The Night Owls", ""], "The Night Owls"],
    [["Title: Lantern Song", "The Night Owls"], "The Night Owls"],
    [["Lantern Song - The Night Owls"], "The Night Owls"],
    [["Lantern Song — The Night Owls (1981)"], "The Night Owls"],
    [["Lantern Song", "by The Night Owls - 1981"], "The Night Owls"],
  ] as [string[], string | undefined][]) gives(header, { title: "Lantern Song", artist });
  gives(["Lantern Song", "John Newton"], { artist: "John Newton" }, BARE);
});

check("6b. a performer wins over a writer, wherever each one is", () => {
  gives(["Lantern Song", "Written by: Hannah Cole", "Artist: The Night Owls"], { artist: "The Night Owls" });
  gives(["Lantern Song", "The Night Owls", "Written by: Hannah Cole"], { artist: "The Night Owls" });
});

check("7. # Lantern Song is the title, with its artist under it", () => {
  gives(["# Lantern Song", "by The Night Owls"], { title: "Lantern Song", artist: "The Night Owls" });
  gives(["# Lantern Song", "The Night Owls"], { title: "Lantern Song", artist: "The Night Owls" });
});

check("7b. a sung line is never an artist, first in the paste or under a title", () => {
  for (const header of [
    ["Lanterns on the river tonight"],
    ["By the river I sat down"],
    ["By the Rivers of Babylon"],
    ["Lantern Song", "By the Rivers of Babylon"],
    ["Lantern Song", "Lanterns on the river tonight"],
    ["Lantern Song", "Hold Me Now", "and never let me go"],
    ["Lantern Song", "Hallelujah"],
    ["Lantern Song", "Oh My Darling"],
    ["Lantern Song", "Paper Lanterns"],
    ["Lantern Song chords", "Lanterns are burning tonight"],
  ]) gives(header, { artist: undefined }, BARE);
  gives(["Lantern Song", "Paper Boats Are Sailing", "and never coming home"], { title: "Lantern Song", artist: undefined });
});

check("7c. a version, a license line or a player's note beside the title is no artist", () => {
  for (const line of ["Acoustic Version", "Version 2", "Album: Blue Album", "Tempo: Moderate", "Standard Tuning", "CCLI Song # 7123456", "Copyright 1999 Lantern House", "Learn this one slowly."]) gives(["Lantern Song", line], { title: "Lantern Song", artist: undefined });
  gives(["Lantern Song - Live"], { title: "Lantern Song - Live", artist: undefined });
});

check("7d. a ChordPro title or artist wins over every header line, above or under it", () => {
  const tags = ["{title: Small Hours}", "{artist: Clara June}"];
  const page = ["Lantern Song - The Night Owls (Key of G, 110 BPM)", "Artist: The Night Owls", "Title: Lantern Song | Artist: The Night Owls"];
  gives([...tags, ...page], { title: "Small Hours", artist: "Clara June", tempo: 110 });
  gives([...page, ...tags], { title: "Small Hours", artist: "Clara June", tempo: 110 });
});

check("8. a header key that disagrees with the chords wins, and with no header key the chords give it", () => {
  gives(["Lantern Song", "In 'D' | 90 BPM"], { keyRoot: "D", keyMode: "major" });
  gives(["Lantern Song"], { keyRoot: "G", keyMode: "major" });
  assert.equal(fixture("01-brian-stop-draggin-my-heart-around").keyRoot, "G", "chart 01 is in G, as its header says");
});

check("9. the charts of the torture pack that name a runtime give it in seconds, and one that names none has none", () => {
  for (const [chart, lengthSec] of [
    ["01-brian-stop-draggin-my-heart-around", 245],
    ["06-combined-metadata-header", 222],
    ["34-credits-and-duration", 225],
    ["40-key-minor-in-quotes-and-runtime", 252],
    ["07-tabs-between-chords", undefined],
  ] as [string, number | undefined][]) assert.equal(fixture(chart).lengthSec, lengthSec, chart);
});

check("10. a line in the chart that only looks like a header stays", () => {
  for (const line of ["4/4", "In A", "3 minutes", "Meet me at 4:05 in the morning", "Key of my heart, 100 bpm", "120 miles, 4/4 on the floor"]) {
    const { chart, facts } = over([], [...CHART, "", "[Bridge]", line]);
    assert.ok(chart.split("\n").includes(line), `${js(line)} stays (${js(chart)})`);
    assert.deepEqual([facts.tempo, facts.timeSignature, facts.lengthSec], [undefined, undefined, undefined], `${js(line)} gives no fact (${js(facts)})`);
  }
});

check("11. a line of 20,000 spaces is read in under three seconds", () => {
  const start = performance.now();
  over(["Lantern Song", `1${" ".repeat(20000)}x`]);
  const took = performance.now() - start;
  assert.ok(took < 3000, `${took.toFixed(0)} ms`);
});

console.log(failed === 0 ? "check:paste-header: all passed" : `check:paste-header: ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
