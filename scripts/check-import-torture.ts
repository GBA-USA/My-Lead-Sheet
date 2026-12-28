import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * The importer torture pack: 40 charts in tests/fixtures/import-torture, each read the way a picked file is
 * (`readFiles`, `draftOf`, `parseSheet`) and compared with the want file beside it. A want says what the right import
 * is, never what today's importer gives. Its `red` list names the aspects that are wrong today.
 *
 * `ratchet-stale`: an aspect in `red` that is right now. Take it out of `red`.
 * `ratchet-regress`: an aspect not in `red` that is wrong. Fix the importer.
 *
 * The last line is `clean N/40`, the charts with every aspect right.
 */

const ASPECTS = ["title", "artist", "key", "bpm", "time", "capo", "lengthSec", "sections", "chords", "brackets", "junk"] as const;
type Aspect = (typeof ASPECTS)[number];
type Want = {
  title: string;
  artist: string;
  key: string;
  bpm: number | null;
  time: string | null;
  capo: number | null;
  lengthSec: number | null;
  /** The headings parseSheet should give, in order. */
  sections: string[];
  /** The chordCount of the right chart. */
  chords: number;
  /** Lines the chart must not hold, compared with each run of spaces as one. */
  absent: string[];
  red: Aspect[];
};
const WANT_FIELDS = ["title", "artist", "key", "bpm", "time", "capo", "lengthSec", "sections", "chords", "absent", "red"];

type Draft = { title: string; artist: string; keyRoot: string; keyMode: string; bpm: string; timeSignature: string; chart: string; keyNote: string };
type Extracted = { text: string; title?: string };
type Importer = {
  readFiles: (files: { name: string; size: number; bytes: () => Promise<Uint8Array> }[], emit: (event: { do: string; results?: { extracted?: Extracted; why?: string }[] }) => void) => Promise<void>;
  draftOf: (extracted: Extracted, name: string) => Draft;
  chordCount: (chart: string) => number;
  readPaste: (text: string) => { facts: { lengthSec?: number } };
  parseSheet: (text: string) => { sections: { heading: string; lines: { chords?: string; lyrics?: string }[] }[] };
  isChord: (token: string) => boolean;
};

const root = fileURLToPath(new URL("..", import.meta.url));
const pack = join(root, "tests", "fixtures", "import-torture");

const bundle = await build({
  stdin: {
    contents: `
      export { readFiles } from "./src/import-read.ts";
      export { draftOf, chordCount } from "./src/song-import-model.ts";
      export { readPaste } from "./src/song-paste.ts";
      export { parseSheet, isChord } from "./src/song-text.ts";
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
const { readFiles, draftOf, chordCount, readPaste, parseSheet, isChord }: Importer = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const fail = (message: string) => {
  failed += 1;
  console.log(`FAIL ${message}`);
};
const show = (value: unknown) => JSON.stringify(value);
const oneSpaced = (line: string) => line.trim().replace(/\s+/g, " ");

/** The one song a picked file gives. */
async function pick(name: string): Promise<Extracted> {
  const bytes = new Uint8Array(readFileSync(join(pack, name)));
  const results: { extracted?: Extracted; why?: string }[] = [];
  await readFiles([{ name, size: bytes.length, bytes: async () => bytes }], (event) => results.push(...(event.results ?? [])));
  const [only, ...more] = results;
  if (!only?.extracted || more.length > 0) throw new Error(`${name} gives one readable song (${results.length} results, ${only?.why ?? "read"})`);
  return only.extracted;
}

/** Bar counts such as [8 M], [8 bars] and [4 or 6 M]. They are no chord, so `sections` and `junk` judge them. */
const BAR_COUNT = /^\[\s*\d+(?:\s+or\s+\d+)?\s*(?:M|bars?)\s*\]$/i;

/** Every bracket left in the chart that holds no chord, no bar count and no wanted heading, and every unclosed one. */
function strayBrackets(chart: string, headings: string[]): string[] {
  const known = new Set(headings.map((heading) => heading.toLowerCase()));
  return (chart.match(/\[[^[\]\n]*\]?|\]/g) ?? []).filter((token) => {
    const inside = token.match(/^\[(.*)\]$/)?.[1];
    return inside === undefined || !(isChord(inside) || BAR_COUNT.test(token) || known.has(inside.trim().toLowerCase()));
  });
}

/** Each aspect as the importer gives it, beside the value the want asks for. */
function compare(extracted: Extracted, name: string, want: Want): Record<Aspect, { got: unknown; want: unknown }> {
  const draft = draftOf(extracted, name);
  const held = new Set(draft.chart.split("\n").map(oneSpaced));
  const capo = draft.keyNote.match(/^Capo (\d+)/);
  return {
    title: { got: draft.title, want: want.title },
    artist: { got: draft.artist, want: want.artist },
    key: { got: `${draft.keyRoot} ${draft.keyMode}`, want: want.key },
    bpm: { got: draft.bpm === "" ? null : Number(draft.bpm), want: want.bpm },
    time: { got: draft.timeSignature || null, want: want.time },
    capo: { got: capo ? Number(capo[1]) : null, want: want.capo },
    // Draft has no runtime yet, so the paste's facts are the only place one can show.
    lengthSec: { got: readPaste(extracted.text).facts.lengthSec ?? null, want: want.lengthSec },
    sections: { got: parseSheet(draft.chart).sections.map((section) => section.heading), want: want.sections },
    chords: { got: chordCount(draft.chart), want: want.chords },
    brackets: { got: strayBrackets(draft.chart, want.sections), want: [] },
    junk: { got: want.absent.filter((line) => held.has(oneSpaced(line))), want: [] },
  };
}

const files = readdirSync(pack).sort();
const charts = files.filter((file) => file.endsWith(".txt")).map((file) => file.slice(0, -".txt".length));
const wants = files.filter((file) => file.endsWith(".want.json")).map((file) => file.slice(0, -".want.json".length));
const alone = [...charts.filter((chart) => !wants.includes(chart)), ...wants.filter((want) => !charts.includes(want))];
if (charts.length !== 40 || alone.length > 0) fail(`pack: 40 charts with one want file each (${charts.length} charts, unpaired: ${alone.join(", ") || "none"})`);
else console.log("ok   pack: 40 charts with one want file each");

let clean = 0;
for (const chart of charts.filter((each) => wants.includes(each))) {
  const want = JSON.parse(readFileSync(join(pack, `${chart}.want.json`), "utf8")) as Want;
  const misfit = [
    ...WANT_FIELDS.filter((field) => !(field in want)).map((field) => `no ${field}`),
    ...Object.keys(want).filter((field) => !WANT_FIELDS.includes(field)).map((field) => `unknown field ${field}`),
    ...(want.red ?? []).filter((aspect, at) => !ASPECTS.includes(aspect) || want.red.indexOf(aspect) !== at).map((aspect) => `bad red mark ${aspect}`),
  ];
  if (misfit.length > 0) {
    fail(`want-shape ${chart}: ${misfit.join(", ")}`);
    continue;
  }
  const extracted = await pick(`${chart}.txt`);
  const aspects = compare(extracted, `${chart}.txt`, want);
  const wrong = ASPECTS.filter((aspect) => show(aspects[aspect].got) !== show(aspects[aspect].want));
  const stale = want.red.filter((aspect) => !wrong.includes(aspect));
  const regressed = wrong.filter((aspect) => !want.red.includes(aspect));
  if (wrong.length === 0) clean += 1;
  for (const aspect of stale) fail(`ratchet-stale ${chart} ${aspect}: it is right now, so take it out of red`);
  for (const aspect of regressed) fail(`ratchet-regress ${chart} ${aspect}: got ${show(aspects[aspect].got)}, want ${show(aspects[aspect].want)}`);
  if (stale.length + regressed.length > 0) continue;
  console.log(`ok   ${chart}: ${wrong.length === 0 ? "clean" : `red ${wrong.join(", ")}`}`);
  for (const aspect of wrong) console.log(`       ${aspect}: got ${show(aspects[aspect].got)}, want ${show(aspects[aspect].want)}`);
}

// Nashville numbers are not chords here. A chord count of 0 would also pass if the number lines were dropped.
const nashville = "22-nashville-numbers.txt";
const numbers = (await pick(nashville)).text.split("\n").map(oneSpaced).filter((line) => /^\d[\dm ]*$/.test(line));
const sung = parseSheet(draftOf(await pick(nashville), nashville).chart).sections.flatMap((section) => section.lines.map((line) => oneSpaced(line.lyrics ?? "")));
const lost = numbers.filter((line) => !sung.includes(line));
if (numbers.length !== 5 || lost.length > 0) fail(`number-lines 22: its 5 number lines stay as lyrics (found ${numbers.length}, lost: ${lost.join(" / ") || "none"})`);
else console.log("ok   number-lines 22: its 5 number lines stay as lyrics");

if (failed > 0) process.exitCode = 1;
console.log(`clean ${clean}/${charts.length}`);
