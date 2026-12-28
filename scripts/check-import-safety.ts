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

// Case 1: the smallest input that raises each check, and a near miss beside it. Each gives the file's text and the draft
// an import made of it, so a parser that learns to read one of these files right changes nothing here.
type Input = { text: string; chart?: string; made?: Partial<Draft> };
const HEARD = "[Verse 1]\nG\nSun is up";
const EMPTY: Omit<Draft, "chart" | "flags" | "unread"> = { title: "Sun Song", artist: "", keyRoot: "G", keyMode: "major", bpm: "", timeSignature: "", keyNote: "", lengthSec: null, leftOut: [] };
const draftFrom = ({ text, chart = text, made }: Input): Draft => {
  const blank = { ...EMPTY, chart, flags: [], unread: [], ...made };
  const reading = M().readingOf(text, blank, M().chordCount(chart));
  return { ...blank, flags: M().safetyFlags(reading), unread: M().unreadHeader(reading) };
};
const under = (top: string): Input => ({ text: `${top}\n\n${HEARD}`, chart: HEARD });
const SMALLEST: { id: keyof typeof SAFETY; what: string; raises: Input; near: Input; nearly: string }[] = [
  { id: "S1", what: "a bracket that is no chord", raises: { text: "[Verse 1]\n[G]Sun is [H]up" }, near: { text: "[Verse 1]\n[G]Sun is [Am]up" }, nearly: "a chord in brackets" },
  { id: "S1", what: "a bracket that never closes", raises: { text: "[Verse 1]\n[G]Sun is [C up" }, near: { text: "[Verse 1]\n[G]Sun is [C]up\n\n[Vamp]\nG C" }, nearly: "a part's name alone in brackets" },
  { id: "S2", what: "a bar count for a heading", raises: { text: "[8 bars]\nG\nSun is up" }, near: { text: "[Verse 8]\nG\nSun is up" }, nearly: "a verse with a number" },
  { id: "S2", what: "a time signature for a heading", raises: { text: "Intro\n[2/4]\n| G / | C / |" }, near: { text: "Intro\n| G / | C / |" }, nearly: "a bar row under its heading" },
  { id: "S2", what: "a row of chords for a heading", raises: { text: `${HEARD}\n[C∆7 Bø7]\nSun is down` }, near: { text: `${HEARD}\nCmaj7 Bm7b5\nSun is down` }, nearly: "the same chords over their words" },
  { id: "S2", what: "a part with nothing in it", raises: { text: `${HEARD}\n\n[Bridge]` }, near: { text: `[Chorus]\nG\nMoon is up\n\n${HEARD}\n\n[Chorus x2]` }, nearly: "a part named again to play it again" },
  { id: "S3", what: "a verse made up after a named part", raises: { text: `${HEARD}\n\nC\nMoon is up` }, near: { text: "G\nSun is up\n\nC\nMoon is up" }, nearly: "a chart that names no part" },
  { id: "S3", what: "three more parts than the file names", raises: { text: `${HEARD}\nwe run\nwe fly\nwe fall`, chart: `${HEARD}\n[we run]\n[we fly]\n[we fall]` }, near: { text: `${HEARD}\nwe run\nwe fly`, chart: `${HEARD}\n[we run]\nwe fly` }, nearly: "one more" },
  { id: "S4", what: "an artist left out", raises: under("Sun Song\nby The Larks"), near: { ...under("Sun Song\nby The Larks"), made: { artist: "The Larks" } }, nearly: "an artist that was read" },
  { id: "S4", what: "an artist's name alone under the title", raises: under("Sun Song\nThe Larks"), near: under("Sun Song\nplay it slowly"), nearly: "a word to the player" },
  { id: "S4", what: "a tempo left out", raises: under("Key: G | 92 BPM"), near: { ...under("Key: G | 92 BPM"), made: { bpm: "92" } }, nearly: "a tempo that was read" },
  { id: "S4", what: "a time signature left out", raises: under("Key: G | 6/8"), near: under("4.8/5 on 12/24/2026"), nearly: "a rating or a date" },
  { id: "S4", what: "a key the chart does not have", raises: under("Played in 'E'"), near: under("Played in 'G'"), nearly: "the chart's own key" },
  { id: "S4", what: "a capo left out", raises: under("Standard tuning, capo 3"), near: under("Standard tuning, no capo"), nearly: "no capo" },
  { id: "S4", what: "a length left out", raises: under("Duration: 3:45"), near: under("Psalm 3:45"), nearly: "a verse number" },
  { id: "S4", what: "a title that holds the artist", raises: { text: HEARD, made: { title: "Sun Song - The Larks" } }, near: { text: HEARD, made: { title: "Sun-Song" } }, nearly: "a title with a hyphen" },
  { id: "S5", what: "a chord past the end of the words", raises: { text: `${HEARD}          C` }, near: { text: "[Verse 1]\nG                  C\nSun is up" }, nearly: "the same chord on its row" },
  { id: "S5", what: "a spelling the chart does not know", raises: { text: `${HEARD}\nG C7alt\nMoon is up` }, near: { text: `${HEARD}\nG C7\nMoon is up` }, nearly: "one it knows" },
  { id: "S5", what: "a sung A read as a chord", raises: { text: "[Verse 1]\nG C\nA\nD G\nBad day" }, near: { text: "[Verse 1]\nG C\nA day\nA\nBad day" }, nearly: "an A over its words" },
  { id: "S6", what: "a chord diagram", raises: { text: `${HEARD}\nEm 022000` }, near: { text: `${HEARD}\nCall 555022000` }, nearly: "a longer number" },
  { id: "S6", what: "a page number", raises: { text: `${HEARD}\nPage 1 of 2` }, near: { text: `${HEARD}\nPage 1 of my heart` }, nearly: "a page that is sung" },
  { id: "S6", what: "a printed credit", raises: { text: `${HEARD}\nPrinted from Example` }, near: { text: `${HEARD}\nPrinted on my heart` }, nearly: "print that is sung" },
  { id: "S6", what: "markdown", raises: { text: `${HEARD}\n**Loud**` }, near: { text: `${HEARD}\nLoud *` }, nearly: "one star" },
  {
    id: "S6",
    what: "two columns of words",
    raises: { text: "[Verse 1]\nG\nSun is up now       moon is down\nSky is blue now     sea is green\nBird is far now     fish is near" },
    near: { text: "[Verse 1]\nG\nSun is up now       moon is down\nSky is blue\nBird is far" },
    nearly: "one wide gap",
  },
];
for (const { id, what, raises, near, nearly } of SMALLEST) {
  await check(`${id} ${SAFETY[id]}: ${what} raises it, and ${nearly} does not`, () => {
    assert.ok(judged(draftFrom(raises)).reasons.includes(SAFETY[id]), `raised (${js(judged(draftFrom(raises)).reasons)})`);
    assert.ok(!judged(draftFrom(near)).reasons.includes(SAFETY[id]), `not raised (${js(judged(draftFrom(near)).reasons)})`);
    const said = M().CHECK_MESSAGES[SAFETY[id]](draftFrom(raises));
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
  await check(`pack ${chart}: ${red.length > 0 ? "Check this, with a reason" : "no check flags it"}`, () => {
    assert.ok(listed, "src/import-safety.ts and the import modules load");
    const { state, name } = listed.rows[at];
    assert.equal(state.is, "ready", `${name} is read`);
    console.log(`     ${chart} | ${state.verdict === "good" ? "Looks good" : "Check this"} | ${state.reasons.map((reason) => `${reason}: ${M().CHECK_MESSAGES[reason]?.(state.draft) ?? ""}`).join(" / ") || "no reason"}`);
    const flags = state.reasons.filter((reason) => (Object.values(SAFETY) as string[]).includes(reason));
    if (red.length > 0) assert.ok(state.verdict === "check" && state.reasons.length > 0, `red ${red.join(", ")}, so it says Check this with a reason`);
    else assert.deepEqual(flags, [], "nothing is red, so no check flags it");
  });
}

/** The safety reasons of a chart as its body is read now, with its top lines read right, less any detail in `unread`. */
function withHeaderRead(chart: string, unread: Partial<Want> = {}): string[] {
  const want = { ...wantOf(chart), ...unread };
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

// Bite: with the one check off, the chart it names has no reason left. Each is read with its top lines right, so S4 has
// nothing to say about the other five, and chart 32 with its tempo and time unread, as before `import-header-facts`.
const BITES: { id: keyof typeof SAFETY; chart: string; unread?: Partial<Want> }[] = [
  { id: "S1", chart: "03" },
  { id: "S2", chart: "36" },
  { id: "S3", chart: "37" },
  { id: "S4", chart: "32", unread: { bpm: null, time: null } },
  { id: "S5", chart: "15" },
  { id: "S6", chart: "02" },
];
for (const { id, chart, unread } of BITES) {
  const name = numbered(chart);
  const title = `bite ${id} ${SAFETY[id]}: it alone flags ${name}`;
  // A chart a parser fix has turned right carries no flag, so it proves nothing here any more.
  if (!unread && wantOf(name).red.length === 0) console.log(`     ${title}: the chart is right now`);
  else await check(title, () => assert.deepEqual(withHeaderRead(name, unread), [SAFETY[id]]));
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
/** A pile of one song, with `change` made to its draft and the pile judged again. */
async function pileWith(change: Partial<Draft>): Promise<Pile> {
  const pile = await pileOf([{ name: "sun-song.txt", text: `{title: Sun Song}\n${HEARD}\n` }]);
  const [row] = pile.rows;
  return M().pileReducer({ ...pile, rows: [{ ...row, state: { ...row.state, draft: { ...row.state.draft, ...change } } }] }, { do: "songs", songs: [] });
}
await check("save: a row every check flags still saves, Skip sets it aside, and Undo brings it back flagged", async () => {
  const all = Object.values(SAFETY).filter((reason) => reason !== SAFETY.S4);
  let pile = await pileWith({ flags: all, unread: ["artist"] });
  const { id } = pile.rows[0];
  assert.deepEqual([...pile.rows[0].state.reasons].sort(), Object.values(SAFETY).sort(), "all six reasons");
  for (const reason of all) assert.ok(markup(pile.rows[0]).includes(M().CHECK_MESSAGES[reason](pile.rows[0].state.draft)), `the row says ${reason}`);
  assert.ok(M().saveable(pile.rows[0]), "Save takes it");
  assert.equal(M().songOf(pile.rows[0].state.draft).title, "Sun Song", "and it makes the song");
  pile = M().pileReducer(pile, { do: "skip", id, skipped: true, songs: [] });
  assert.ok(!M().saveable(pile.rows[0]) && markup(pile.rows[0]).includes("Set aside"), "Skip sets it aside");
  pile = M().pileReducer(pile, { do: "skip", id, skipped: false, songs: [] });
  assert.ok(M().saveable(pile.rows[0]) && markup(pile.rows[0]).includes("Check this"), "Undo brings it back");
});
await check("title: typing the title over one that held the artist takes the reason away", async () => {
  let pile = await pileWith({ title: "Sun Song - The Larks" });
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
// The bundled renderer leaves a channel open, so the check ends itself.
process.exit(failed > 0 ? 1 : 0);
