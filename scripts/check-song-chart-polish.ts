import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * check:song-chart-polish — song lengths, the setlist total, an exact title first in catalog search, two chart inputs,
 * and the time signature and BPM limits. Every case runs on the models alone: no browser, no network, no lyrics (the
 * songs here are made up).
 *
 * - length: a hand-added song's Song timing takes "3:45" as 225 s, keeps it through a chart edit and shows "3:45";
 *   "3:75" is refused.
 * - total: a setlist total of an hour or more reads "5 h 18 min", never "318:00"; under an hour it stays m:ss.
 * - exact title: searching "wagon wheel" lists the recording titled exactly Wagon Wheel first, ahead of a higher
 *   scored "Wagon Wheel Blues".
 * - verse heading: a "VERSE 1" heading reads as one heading, typed, pasted, and through ChordPro and back.
 * - single line: a 2,000-character chart on one line is one section that saves.
 * - small items: BPM 0 is refused with the BPM message, and a time signature such as 99/99 with its own message.
 * - fuzz: 500 seeded random chart texts (chords inside words, curly quotes, empty lines) go through every reader
 *   without throwing. A failure prints its seed.
 */

const root = fileURLToPath(new URL("..", import.meta.url));

const ENTRY = `
export { parseSheet, sheetProblem, ownSong } from "./src/song-text.ts";
export { readPaste } from "./src/song-paste.ts";
export { songToChordPro, chordProToSong } from "./src/chordpro.ts";
export { setlistRuntimeLabel, songLengthText } from "./src/setlist-builder-model.ts";
export { parseRuntime, parseBpm, songDataFromForm } from "./src/song-data-editor.tsx";
export { catalogSearcher } from "./src/song-search-model.ts";
export { detailsProblem } from "./src/song-editor.tsx";
`;

// The models import a stylesheet or two; they are empty here. React is bundled as its production build.
const bundle = await build({
  stdin: { contents: ENTRY, resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  loader: { ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "silent",
}).catch((error: { errors?: { text: string }[] }) => {
  // A missing export is a failing case below, not a broken check: build again without the line that names it.
  const missing = error.errors?.map((each) => each.text).join("; ") ?? String(error);
  console.log(`note ${missing}`);
  return build({
    stdin: { contents: ENTRY.split("\n").filter((line) => !line.includes("detailsProblem")).join("\n"), resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m: any = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const META = { title: "Porch Light Waltz", artist: "Made Up Band", keyRoot: "G", keyMode: "major", tempo: 96, timeSignature: "4/4" };
const CHART = "VERSE 1\nG        C\nporch light on the hill\n";

// ------------------------------------------------------------------ length
await check("length: Song timing takes 3:45 for a hand-added song, keeps it through a chart edit and shows 3:45; 3:75 is refused", () => {
  assert.equal(m.parseRuntime("3:45"), 225, "3:45 reads as 225 s");
  assert.equal(m.parseRuntime("3:75"), null, "3:75 is refused");
  const sections = m.parseSheet(CHART).sections;
  const own = { ...m.ownSong(META, sections), ref: "local/1", id: 1 };
  assert.equal(own.officialRuntimeSec, null, "a new hand-added song has no length");
  const data = m.songDataFromForm(own, { runtime: "3:45", bpm: "", timeSignature: "" });
  assert.deepEqual(data, { officialRuntimeSec: 225 }, "Song timing stores the length on the existing field");
  assert.equal(m.songDataFromForm(own, { runtime: "3:75", bpm: "", timeSignature: "" }), null, "Song timing will not save 3:75");
  const timed = { ...own, ...data };
  const edited = m.ownSong({ ...META, title: "Porch Light Waltz (slow)" }, sections, timed);
  assert.equal(edited.officialRuntimeSec, 225, "a chart edit keeps the length");
  assert.equal(m.songLengthText(edited.officialRuntimeSec), "3:45", "the row shows 3:45");
});

// ------------------------------------------------------------------ total
await check("total: a setlist of 318 minutes reads 5 h 18 min, never 318:00", () => {
  const secs: Record<string, number | null> = { a: 200 * 60, b: 100 * 60, c: 18 * 60 };
  assert.equal(m.setlistRuntimeLabel(["a", "b", "c"], (ref: string) => secs[ref]), "5 h 18 min");
  assert.equal(m.setlistRuntimeLabel(["a", "b", "c", "d"], (ref: string) => secs[ref] ?? null), "5 h 18 min + 1 song untimed", "the untimed count still follows");
  assert.equal(m.setlistRuntimeLabel(["x"], () => 3600), "1 h 0 min", "an hour exactly reads in hours");
  assert.equal(m.setlistRuntimeLabel(["x"], () => 3599), "59:59", "under an hour stays m:ss");
  assert.equal(m.setlistRuntimeLabel(["x", "y"], () => 240), "8:00", "a short set is unchanged");
  assert.equal(m.songLengthText(3725), "62:05", "one song's length stays m:ss");
});

// ------------------------------------------------------------------ exact title
await check("exact title: searching wagon wheel lists the recording titled exactly Wagon Wheel first", async () => {
  const recordings = [
    { id: "r1", title: "Wagon Wheel Blues", score: 100, "artist-credit": [{ name: "Made Up Trio" }] },
    { id: "r2", title: "Wheel of the Wagon", score: 99, "artist-credit": [{ name: "Made Up Duo" }] },
    { id: "r3", title: "Wagon Wheel", score: 90, "artist-credit": [{ name: "Made Up Band" }] },
    { id: "r4", title: "Wagon Wheel (live)", score: 80, "artist-credit": [{ name: "Made Up Band" }] },
  ];
  const states: { kind: string; songs?: { title: string }[] }[] = [];
  const searcher = m.catalogSearcher({
    fetch: async () => new Response(JSON.stringify({ recordings }), { status: 200, headers: { "Content-Type": "application/json" } }),
    now: () => Date.now(),
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    online: () => true,
    origin: "https://example.test",
  });
  await new Promise<void>((done) => {
    searcher.search("wagon wheel", (state: { kind: string; songs?: { title: string }[] }) => {
      states.push(state);
      if (state.kind !== "searching") done();
    });
  });
  const found = states[states.length - 1];
  assert.equal(found.kind, "found");
  assert.deepEqual(
    found.songs!.map((song) => song.title),
    ["Wagon Wheel", "Wagon Wheel (live)", "Wagon Wheel Blues", "Wheel of the Wagon"],
    "exact titles first, the rest in the catalog's order",
  );
});

// ------------------------------------------------------------------ verse heading
await check("verse heading: VERSE 1 reads as one heading, typed, pasted and through ChordPro", () => {
  for (const typed of ["VERSE 1", "VERSE 1:", "[VERSE 1]"]) {
    const text = `${typed}\nG        C\nporch light on the hill\n`;
    assert.deepEqual(m.parseSheet(text).sections.map((s: { heading: string }) => s.heading), ["VERSE 1"], `typed ${typed}`);
    const pasted = m.readPaste(text);
    assert.deepEqual(m.parseSheet(pasted.chart).sections.map((s: { heading: string }) => s.heading), ["VERSE 1"], `pasted ${typed}`);
  }
  const song = {
    ...m.ownSong(META, [
      { heading: "VERSE 1", lines: [{ chords: "G        C", lyrics: "porch light on the hill" }, { bars: "| G | C |" }, { lyrics: "and the screen door swings" }, { note: "slow down" }] },
      { heading: "CHORUS", lines: [{ lyrics: "hold on" }] },
    ]),
  };
  const back = m.chordProToSong(m.songToChordPro(song));
  assert.deepEqual(back.body.map((s: { heading: string }) => s.heading), ["VERSE 1", "CHORUS"], "ChordPro and back keeps one VERSE 1");
  assert.equal(back.body[0].lines.length, 4, "every line stays in VERSE 1");
});

// ------------------------------------------------------------------ single line
await check("single line: a 2,000-character chart on one line is one section that saves", () => {
  const lines = [
    "porch light on the hill and the screen door swings ".repeat(40).slice(0, 2000),
    "[G]porch light on the [C]hill and the [D]screen door swings ".repeat(40).slice(0, 2000),
    "G C D Em ".repeat(250).slice(0, 2000),
  ];
  for (const line of lines) {
    assert.equal(line.length, 2000);
    for (const text of [line, m.readPaste(line).chart]) {
      const sections = m.parseSheet(text).sections;
      assert.equal(sections.length, 1, `one section for ${line.slice(0, 20)}...`);
      assert.equal(m.sheetProblem(META, sections), null, `it saves: ${line.slice(0, 20)}...`);
    }
  }
});

// ------------------------------------------------------------------ small items
await check("small items: BPM 0 is refused with the BPM message", () => {
  assert.equal(m.parseBpm("0"), null, "0 is not a BPM");
  assert.equal(typeof m.detailsProblem, "function", "the editor's detail limits are exported");
  assert.equal(m.detailsProblem({ bpm: "0", timeSignature: "4/4" }), "BPM must be a whole number the metronome can play");
  assert.equal(m.detailsProblem({ bpm: "96", timeSignature: "4/4" }), null, "96 in 4/4 saves");
  assert.equal(m.detailsProblem({ bpm: "", timeSignature: "4/4" }), null, "no BPM saves");
});

await check("small items: a time signature such as 99/99 is refused with a message", () => {
  assert.equal(typeof m.detailsProblem, "function", "the editor's detail limits are exported");
  for (const time of ["99/99", "4/3", "0/4", "4/0", "33/4", "4/128"]) {
    assert.equal(m.detailsProblem({ bpm: "", timeSignature: time }), "Time signature must be beats over 1, 2, 4, 8, 16 or 32, like 4/4 or 6/8", time);
  }
  for (const time of ["4/4", "3/4", "6/8", "7/4", "12/8", "5/16", " 2/2 ", "7/4 on the verse riff — count 7, not 4", "3/4 — waltz, count 1-2-3", "", "free"]) {
    assert.equal(m.detailsProblem({ bpm: "", timeSignature: time }), null, `${time} saves`);
  }
});

// ------------------------------------------------------------------ fuzz
await check("fuzz: 500 seeded random chart texts go through every reader without throwing", () => {
  const PIECES = ["G", "C", "D/F#", "Em7", "[G]", "[Am]", "VERSE 1", "Chorus:", "[Bridge]", "\u201cquoted\u201d", "it\u2019s", "lo[C]ve", "wa[G]gon", " ", "  ", "\n", "\n\n", "\t", "|", "Note: x", "Bars: | G |", "{c: hi}", "{start_of_verse}", "{end_of_verse}", "#", "\\", "]", "[", "la", "LA"];
  for (let seed = 1; seed <= 500; seed += 1) {
    let state = seed;
    const random = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
    let text = "";
    const count = 1 + Math.floor(random() * 80);
    for (let i = 0; i < count; i += 1) text += PIECES[Math.floor(random() * PIECES.length)] + (random() < 0.3 ? " " : "");
    try {
      const sections = m.parseSheet(text).sections;
      m.parseSheet(m.readPaste(text).chart);
      m.chordProToSong(text);
      m.chordProToSong(m.songToChordPro(m.ownSong(META, sections)));
    } catch (error) {
      throw new Error(`seed ${seed} threw ${error instanceof Error ? error.message : String(error)}: ${JSON.stringify(text)}`);
    }
  }
});

console.log(failed ? `check:song-chart-polish: ${failed} failed` : "check:song-chart-polish: all passed");
process.exit(failed ? 1 : 0);
