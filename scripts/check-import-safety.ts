import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * The review list's six safety checks (`src/import-safety.ts`), each through the way a picked file goes: `readFiles`,
 * `draftOf`, `judge`, and the row itself.
 *
 * The pack rule reads the 40 charts of `check:import-torture` and their want files. A chart with any `red` aspect says
 * Check this with a reason, and a chart with none says Looks good. So the rule follows the want files as parser fixes
 * take their marks out, and no fix has to edit this check.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const pack = join(root, "tests", "fixtures", "import-torture");

type Draft = { title: string; artist: string; keyRoot: string; keyMode: string; bpm: string; timeSignature: string; chart: string; keyNote: string; lengthSec: number | null; leftOut: { count: number; what: string }[]; flags: string[]; unread: string[] };
type Extracted = { text: string; doubts: string[]; title?: string };
type State = { is: string; draft: Draft; verdict: string; reasons: string[]; skipped: boolean };
type Row = { id: string; name: string; state: State };
type Pile = { rows: Row[] };
type Song = { officialRuntimeSec: number | null; title: string };
type Module = {
  readFiles: (files: { name: string; size: number; bytes: () => Promise<Uint8Array> }[], emit: (event: { do: string }) => void) => Promise<void>;
  draftOf: (extracted: { text: string }, name: string) => Draft;
  judge: (draft: Draft, extracted: { doubts: string[] }, songs: unknown[], rows: Row[]) => { verdict: string; reasons: string[] };
  songOf: (draft: Draft, before?: Song) => Song;
  chordCount: (chart: string) => number;
  pileReducer: (pile: Pile, action: object) => Pile;
  saveable: (row: Row) => boolean;
  EMPTY_PILE: Pile;
  readingOf: (text: string, made: Draft, chords: number) => object;
  safetyFlags: (reading: object) => string[];
  unreadHeader: (reading: object) => string[];
  headerDoubts: (draft: { title: string; artist: string; unread: string[] }) => string[];
  CHECK_MESSAGES: Record<string, (draft: Draft) => string>;
  PileRow: unknown;
  createElement: (type: unknown, props: object) => unknown;
  renderToStaticMarkup: (element: unknown) => string;
};
type Want = { title: string; artist: string; key: string; bpm: number | null; time: string | null; capo: number | null; lengthSec: number | null; red: string[] };

/** The six checks, S1 to S6, by the reason each gives. */
const SAFETY = { S1: "brackets", S2: "headings", S3: "sections", S4: "header", S5: "lost-chords", S6: "page-marks" } as const;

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
const js = JSON.stringify;

let loaded: Module | null = null;
try {
  const bundle = await build({
    stdin: {
      contents: `
        export * from "./src/song-import-model.ts";
        export { readFiles } from "./src/import-read.ts";
        export { readingOf, safetyFlags, unreadHeader, headerDoubts } from "./src/import-safety.ts";
        export { CHECK_MESSAGES, PileRow } from "./src/song-import.tsx";
        export { createElement } from "react";
        export { renderToStaticMarkup } from "react-dom/server.browser";
      `,
      resolveDir: root,
      loader: "ts",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty", ".woff2": "empty", ".woff": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  loaded = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
} catch (error) {
  console.log(`     src/import-safety.ts does not load: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
}
const M = (): Module => {
  assert.ok(loaded, "src/import-safety.ts and the import modules load");
  return loaded;
};

const songOfText = (text: string) => M().draftOf({ text }, "song.txt");
const judged = (draft: Draft) => M().judge(draft, { doubts: [] }, [], []);
const safetyOf = (text: string) => judged(songOfText(text)).reasons.filter((reason) => (Object.values(SAFETY) as string[]).includes(reason));

/** Reads files into a pile the way the sheet does. */
async function pileOf(files: { name: string; text: string }[]): Promise<Pile> {
  let pile = M().EMPTY_PILE;
  const picked = files.map(({ name, text }) => {
    const bytes = new TextEncoder().encode(text);
    return { name, size: bytes.length, bytes: async () => bytes };
  });
  await M().readFiles(picked, (event) => (pile = M().pileReducer(pile, { ...event, songs: [] })));
  return pile;
}
const markup = (row: Row) => M().renderToStaticMarkup(M().createElement(M().PileRow, { row, actions: { onOpen() {}, onTitle() {}, onSkip() {}, onKeep() {}, onReplace() {}, onOther() {} } }));

// Case 1: the smallest input that raises each check, and a near miss beside it.
const SMALLEST: { id: keyof typeof SAFETY; what: string; raises: string; near: string; nearly: string }[] = [
  { id: "S1", what: "a bracket that is no chord", raises: "[Verse 1]\n[G]Sun is [H]up", near: "[Verse 1]\n[G]Sun is [Am]up", nearly: "a chord in brackets" },
  { id: "S1", what: "a bracket that never closes", raises: "[Verse 1]\n[G]Sun is [C up", near: "[Verse 1]\n[G]Sun is [C]up\n\n[Vamp]\nG C", nearly: "a part's name alone in brackets" },
  { id: "S2", what: "a bar count for a heading", raises: "[8 bars]\nG\nSun is up", near: "[Verse 8]\nG\nSun is up", nearly: "a verse with a number" },
  { id: "S2", what: "a time signature for a heading", raises: "Intro\n2/4 | G / | C / |\n\nVerse 1\nG\nSun is up", near: "Intro\n| G / | C / |\n\nVerse 1\nG\nSun is up", nearly: "a bar row under its heading" },
  { id: "S2", what: "a row of chords for a heading", raises: "[Verse 1]\nG\nSun is up\nC∆7 Bø7\nG\nSun is down", near: "[Verse 1]\nG\nSun is up\nCmaj7 Bm7b5\nSun is down", nearly: "the same chords spelled as the chart stores them" },
  { id: "S2", what: "a part with nothing in it", raises: "[Verse 1]\nG\nSun is up\n\n[Bridge]", near: "[Chorus]\nG\nSun is up\n\n[Verse 1]\nG\nMoon is up\n\n[Chorus x2]", nearly: "a part named again to play it again" },
  { id: "S3", what: "a verse made up after a named part", raises: "[Verse 1]\nG\nSun is up\n\nC\nMoon is up", near: "G\nSun is up\n\nC\nMoon is up", nearly: "a chart that names no part" },
  { id: "S3", what: "three more parts than the file names", raises: "[Verse 1]\nG\nSun is up\nWE RUN\nWE FLY\nWE FALL", near: "[Verse 1]\nG\nSun is up\nWE RUN\nG\nMoon is up", nearly: "one shouted line" },
  { id: "S4", what: "an artist left out", raises: "Sun Song\nby The Larks\n\n[Verse 1]\nG\nSun is up", near: "Sun Song chords by The Larks\n\n[Verse 1]\nG\nSun is up", nearly: "an artist that was read" },
  { id: "S4", what: "a tempo and a time left out", raises: "Key: G | 92 BPM | 6/8\n\n[Verse 1]\nG\nSun is up", near: "Key: G\n92 BPM\nTime: 6/8\n\n[Verse 1]\nG\nSun is up", nearly: "both on lines the reader knows" },
  { id: "S4", what: "a key the chart does not have", raises: "Played in 'E'\n\n[Verse 1]\nG C G\nSun is up", near: "Played in 'G'\n\n[Verse 1]\nG C G\nSun is up", nearly: "the chart's own key" },
  { id: "S4", what: "a capo left out", raises: "Tuning standard, capo 3\n\n[Verse 1]\nG\nSun is up", near: "Capo 3\n\n[Verse 1]\nG\nSun is up", nearly: "a capo that was read" },
  { id: "S4", what: "a length left out", raises: "Duration: 3:45\n\n[Verse 1]\nG\nSun is up", near: "Psalm 3:45\n\n[Verse 1]\nG\nSun is up", nearly: "a verse number" },
  { id: "S4", what: "a title that holds the artist", raises: "Sun Song - The Larks\n\n[Verse 1]\nG\nSun is up", near: "Sun-Song\n\n[Verse 1]\nG\nSun is up", nearly: "a title with a hyphen" },
  { id: "S5", what: "a chord past the end of the words", raises: "[Verse 1]\nG\nSun is up          C", near: "[Verse 1]\nG                  C\nSun is up", nearly: "the same chord on its row" },
  { id: "S5", what: "a spelling the chart does not know", raises: "[Verse 1]\nG (C)\nSun is up\nG C7alt\nMoon is up", near: "[Verse 1]\nG (C)\nSun is up\nG C7\nMoon is up", nearly: "one it knows" },
  { id: "S5", what: "a sung A read as a chord", raises: "[Verse 1]\nG C\nA\nD G\nBad day", near: "[Verse 1]\nG C\nA day\nA\nBad day", nearly: "an A over its words" },
  { id: "S6", what: "a chord diagram", raises: "[Verse 1]\nG\nSun is up\nEm 022000", near: "[Verse 1]\nG\nSun is up\nCall 555022000", nearly: "a longer number" },
  { id: "S6", what: "a page number", raises: "[Verse 1]\nG\nSun is up\nPage 1 of 2", near: "[Verse 1]\nG\nSun is up\nPage 1 of my heart", nearly: "a page that is sung" },
  { id: "S6", what: "a printed credit", raises: "[Verse 1]\nG\nSun is up\nPrinted from Example", near: "[Verse 1]\nG\nSun is up\nPrinted on my heart", nearly: "print that is sung" },
  { id: "S6", what: "markdown", raises: "[Verse 1]\nG\nSun is up\n**Loud**", near: "[Verse 1]\nG\nSun is up\nLoud *", nearly: "one star" },
  {
    id: "S6",
    what: "two columns of words",
    raises: "[Verse 1]\nG\nSun is up now       moon is down\nSky is blue now     sea is green\nBird is far now     fish is near",
    near: "[Verse 1]\nG\nSun is up now       moon is down\nSky is blue\nBird is far",
    nearly: "one wide gap",
  },
];
for (const { id, what, raises, near, nearly } of SMALLEST) {
  await check(`${id} ${SAFETY[id]}: ${what} raises it, and ${nearly} does not`, () => {
    assert.ok(safetyOf(raises).includes(SAFETY[id]), `raised (${js(safetyOf(raises))})`);
    assert.ok(!safetyOf(near).includes(SAFETY[id]), `not raised (${js(safetyOf(near))})`);
    const said = M().CHECK_MESSAGES[SAFETY[id]](songOfText(raises));
    assert.ok(said.length > 10 && said.endsWith("."), `the row has words for it (${said})`);
  });
}

// Case 2: the pack rule.
const charts = readdirSync(pack)
  .filter((file) => file.endsWith(".txt"))
  .sort()
  .map((file) => file.slice(0, -".txt".length));
const wantOf = (chart: string) => JSON.parse(readFileSync(join(pack, `${chart}.want.json`), "utf8")) as Want;
const textOf = (chart: string) => readFileSync(join(pack, `${chart}.txt`), "utf8");
const numbered = (id: string) => charts.find((chart) => chart.startsWith(`${id}-`)) ?? id;

await check("pack: all 40 charts are here", () => assert.equal(charts.length, 40));
const listed = loaded ? await pileOf(charts.map((chart) => ({ name: `${chart}.txt`, text: textOf(chart) }))) : null;
for (const [at, chart] of charts.entries()) {
  const { red } = wantOf(chart);
  await check(`pack ${chart}: ${red.length > 0 ? "Check this" : "Looks good"}`, () => {
    assert.ok(listed, "src/import-safety.ts and the import modules load");
    const { state, name } = listed.rows[at];
    assert.equal(state.is, "ready", `${name} is read`);
    console.log(`     ${chart} | ${state.verdict === "good" ? "Looks good" : "Check this"} | ${state.reasons.map((reason) => `${reason}: ${M().CHECK_MESSAGES[reason]?.(state.draft) ?? ""}`).join(" / ") || "no reason"}`);
    const flags = state.reasons.filter((reason) => (Object.values(SAFETY) as string[]).includes(reason));
    if (red.length > 0) assert.ok(state.verdict === "check" && state.reasons.length > 0, `red ${red.join(", ")}, so it says Check this with a reason`);
    else assert.deepEqual(flags, [], "nothing is red, so no check flags it");
  });
}

/** The safety reasons of a chart once its top lines are read right, which is what the header fixes will give. */
function withHeaderRead(chart: string): string[] {
  const want = wantOf(chart);
  const [keyRoot, keyMode] = want.key.split(" ");
  const read = M().draftOf({ text: textOf(chart) }, `${chart}.txt`);
  const made: Draft = {
    ...read,
    title: want.title,
    artist: want.artist,
    keyRoot,
    keyMode,
    bpm: want.bpm === null ? "" : String(want.bpm),
    timeSignature: want.time ?? "",
    keyNote: want.capo === null ? "" : `Capo ${want.capo} for guitar`,
    lengthSec: want.lengthSec,
  };
  const reading = M().readingOf(textOf(chart), made, M().chordCount(read.chart));
  const header = M().headerDoubts({ ...made, unread: M().unreadHeader(reading) });
  return [...M().safetyFlags(reading), ...(header.length > 0 ? [SAFETY.S4] : [])];
}
const BODY = ["sections", "chords", "brackets", "junk"];
await check("pack: with its top lines read right, a chart with a red body is still flagged and every other chart has no flag", () => {
  const wrong = charts.filter((chart) => withHeaderRead(chart).length > 0 !== wantOf(chart).red.some((aspect) => BODY.includes(aspect)));
  assert.deepEqual(wrong, []);
});

// Bite: with the one check off, the chart it names has no reason left. 15 and 36 also lack their artist, so S4 is quiet once that is read.
const BITES: { id: keyof typeof SAFETY; chart: string; headerRead?: true }[] = [
  { id: "S1", chart: "03" },
  { id: "S2", chart: "36", headerRead: true },
  { id: "S3", chart: "37" },
  { id: "S4", chart: "32" },
  { id: "S5", chart: "15", headerRead: true },
  { id: "S6", chart: "02" },
];
for (const { id, chart, headerRead } of BITES) {
  const name = numbered(chart);
  // A chart a parser fix has turned right carries no flag, so it proves nothing here any more.
  if (wantOf(name).red.length === 0) continue;
  await check(`bite ${id} ${SAFETY[id]}: it alone flags ${name}${headerRead ? ", its artist read" : ""}`, () => {
    assert.deepEqual(headerRead ? withHeaderRead(name) : safetyOf(textOf(name)), [SAFETY[id]]);
  });
}

// Case 3: what was left out, in the editor's words.
await check("row: chart 21 shows Left out 6 tab lines and 2 lines above the first section, and a chart that left out nothing shows no such line", async () => {
  const name = numbered("21");
  const { rows } = await pileOf([
    { name: `${name}.txt`, text: textOf(name) },
    { name: "one.txt", text: "Sun Song\n{define: X}\n[Verse 1]\nG\nSun is up\n" },
    { name: "none.txt", text: "[Verse 1]\nG\nSun is up\n" },
  ]);
  assert.ok(markup(rows[0]).includes("Left out 6 tab lines and 2 lines above the first section."), markup(rows[0]));
  assert.ok(markup(rows[1]).includes("Left out 1 line above the first section and 1 directive."), markup(rows[1]));
  assert.ok(!markup(rows[2]).includes("Left out"), markup(rows[2]));
});
await check("one home: the words for a left-out line are in src/import-safety.ts, and the editor and the row take them from there", () => {
  const holds = readdirSync(join(root, "src")).filter((file) => /\.tsx?$/.test(file) && /"site line"/.test(readFileSync(join(root, "src", file), "utf8")));
  assert.deepEqual(holds, ["import-safety.ts"]);
  for (const file of ["song-editor.tsx", "song-import.tsx"]) assert.match(readFileSync(join(root, "src", file), "utf8"), /import \{[^}]*\bleftOut(?:Parts|Line)\b[^}]*\} from "\.\/import-safety"/, file);
});

// Case 4: the runtime.
await check("runtime: lengthSec 245 gives a new song 245, and Replace keeps the old song's, a blank one too", () => {
  const draft = { ...songOfText("[Verse 1]\nG\nSun is up"), title: "Sun Song", lengthSec: 245 };
  const made = M().songOf(draft);
  assert.equal(made.officialRuntimeSec, 245, "a new song");
  assert.equal(M().songOf(draft, { ...made, officialRuntimeSec: 180 }).officialRuntimeSec, 180, "Replace keeps 180");
  assert.equal(M().songOf(draft, { ...made, officialRuntimeSec: null }).officialRuntimeSec, null, "Replace keeps none");
  assert.equal(M().songOf({ ...draft, lengthSec: null }).officialRuntimeSec, null, "a file with no length gives none");
});

// Case 5: a flag never stops a Save or a Skip.
await check("save: a row every check flags still saves, Skip sets it aside, and Undo brings it back flagged", async () => {
  const text = "Sun Song - The Larks\n92 BPM | 6/8\n\n[8 bars]\nG\nSun is [H]up          C\n\nD\nMoon is up\nPage 1 of 2\n\n[Verse 1]\nG\nStar\n\nC\nSky\n";
  let pile = await pileOf([{ name: "flagged.txt", text }]);
  const { id } = pile.rows[0];
  assert.deepEqual([...pile.rows[0].state.reasons].sort(), Object.values(SAFETY).sort(), "all six reasons");
  assert.ok(M().saveable(pile.rows[0]), "Save takes it");
  assert.ok(M().songOf(pile.rows[0].state.draft).title, "and it makes a song");
  pile = M().pileReducer(pile, { do: "skip", id, skipped: true, songs: [] });
  assert.ok(!M().saveable(pile.rows[0]) && markup(pile.rows[0]).includes("Set aside"), "Skip sets it aside");
  pile = M().pileReducer(pile, { do: "skip", id, skipped: false, songs: [] });
  assert.ok(M().saveable(pile.rows[0]) && markup(pile.rows[0]).includes("Check this"), "Undo brings it back");
});
await check("title: typing the title over one that held the artist takes the reason away", async () => {
  let pile = await pileOf([{ name: "joined.txt", text: "Sun Song - The Larks\n\n[Verse 1]\nG\nSun is up\n" }]);
  assert.deepEqual(pile.rows[0].state.reasons, [SAFETY.S4]);
  assert.ok(markup(pile.rows[0]).includes("Check the title and artist against the top of the file."), markup(pile.rows[0]));
  pile = M().pileReducer(pile, { do: "title", id: pile.rows[0].id, title: "Sun Song", songs: [] });
  assert.equal(pile.rows[0].state.verdict, "good", js(pile.rows[0].state.reasons));
});

// Case 6: words that name chords.
await check("lyrics: a line that names a chord in a sentence raises nothing", () => {
  const text = "Sun Song\n\n[Verse 1]\nG          C\nI went from G to C and back to D\nD        G\nThen an Am rang out in E\nA man in a cab\n\n[Chorus]\nC        G\nA B C, easy as can be\n";
  assert.deepEqual(judged(songOfText(text)), { verdict: "good", reasons: [] });
});

console.log(failed > 0 ? `check:import-safety: ${failed} failed` : "check:import-safety: all passed");
if (failed > 0) process.exitCode = 1;
