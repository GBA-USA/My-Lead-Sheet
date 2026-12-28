// Reads the seeded app copies of check:song-paste case R17 with a base copy of the reader and with this one. It counts the
// charts that differ from the base, and the charts that CRLF, no-break spaces, tabs or a second read change.
// node --experimental-strip-types reports/import-junk-rejoin/r17.ts <base dir> <dir> [seed,seed] [runs]   (SHOW=10 prints ten)
import assert from "node:assert/strict";
import { build } from "esbuild";
import { resolve } from "node:path";
const js = JSON.stringify;
const load = async (dir) => { const out = await build({ stdin: { contents: 'export { readPaste } from "./src/song-paste.ts"; export { parseSheet } from "./src/song-text.ts";', resolveDir: resolve(dir), loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" }); return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`); };
const variants = (text: string): [string, string][] => [
  ["CRLF", text.replace(/\n/g, "\r\n")],
  ["no-break spaces", text.split("\n").map((line) => (line ? `${line.replace(/ /g, " ")} ` : line)).join("\n")],
  ["tabs", text.split("\n").map((line) => (line ? `${line}\t` : line)).join("\n")],
];
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const PROPERTY_SEED = 20261129;
const PROPERTY_RUNS = 600;
/** Made-up words that read as no chord, section word, site line or repeat mark, and chords that read as themselves. */
const PROPERTY_WORDS = ["harbor", "lamps", "burning", "tonight", "paper", "boats", "river", "carry", "home", "lanterns", "water", "nights", "winding", "road", "slow", "rain", "window", "morning", "float", "away", "boots", "wind", "lonely", "me", "on", "the"];
const PROPERTY_CHORDS = ["G", "C", "D", "Em", "Am", "F", "Bm", "D7", "Cmaj7", "Gsus4"];
const PROPERTY_LABELS = [["Verse 1"], ["VERSE"], ["[Chorus]"], ["CHORUS"], ["Bridge"], ["VERSE", "2:"], ["VERSE", "", "2:"]];
type PropertyStanza = { label: string[]; cells: ({ chord: string } | { words: string })[] };
/** One random app copy: stanzas of a chord or one to four words a line with one blank between, two blanks between stanzas. */
/** A title line above it, in one of three forms: a plain title, Title: and a chord page's Chords by line. */
type PropertyTitle = { line: string; title: string; artist?: string };
function propertyPaste(next: () => number): { stanzas: PropertyStanza[]; title: PropertyTitle | null } {
  const pick = <T,>(all: readonly T[]) => all[Math.floor(next() * all.length)];
  const words = () => {
    const count = 1 + Math.floor(next() * 4);
    const out = Array.from({ length: count }, () => pick(PROPERTY_WORDS));
    if (next() < 0.4) out[0] = out[0][0].toUpperCase() + out[0].slice(1);
    if (next() < 0.15) out[out.length - 1] += ",";
    return out.join(" ");
  };
  const stanzas: PropertyStanza[] = [];
  const count = 1 + Math.floor(next() * 3);
  for (let s = 0; s < count; s += 1) {
    // The paste opens on a label or a chord, so no words sit above the chart.
    const label = s === 0 || next() < 0.6 ? (s > 0 || next() < 0.7 ? pick(PROPERTY_LABELS) : []) : [];
    const cells: PropertyStanza["cells"] = [];
    if (s === 0 && label.length === 0) cells.push({ chord: pick(PROPERTY_CHORDS) });
    const length = 3 + Math.floor(next() * 8);
    while (cells.length < length) cells.push(next() < 0.4 ? { chord: pick(PROPERTY_CHORDS) } : { words: words() });
    // A stanza the reader joins has a chord over words somewhere in it.
    if (!cells.some((cell, k) => "chord" in cell && cells[k + 1] !== undefined && "words" in cells[k + 1]!)) cells.splice(Math.floor(next() * cells.length), 0, { chord: pick(PROPERTY_CHORDS) }, { words: words() });
    stanzas.push({ label, cells });
  }
  const named = () => Array.from({ length: 1 + Math.floor(next() * 3) }, () => pick(PROPERTY_WORDS).replace(/^./, (first) => first.toUpperCase())).join(" ");
  let title: PropertyTitle | null = null;
  if (next() < 0.3) {
    const name = named();
    const form = Math.floor(next() * 3);
    if (form === 0) title = { line: name, title: name };
    else if (form === 1) title = { line: `Title: ${name}`, title: name };
    else {
      const artist = named();
      title = { line: `${name} Chords by ${artist}`, title: name, artist };
    }
  }
  return { stanzas, title };
}
const propertyText = ({ stanzas, title }: ReturnType<typeof propertyPaste>) =>
  [
    ...(title === null ? [] : [title.line, ""]),
    ...stanzas.flatMap((stanza, s) => [
      ...(s > 0 ? ["", ""] : []),
      ...(stanza.label.length > 0 ? [...stanza.label, ""] : []),
      ...stanza.cells.flatMap((cell, k) => [...(k > 0 ? [""] : []), "chord" in cell ? cell.chord : cell.words]),
    ]),
  ].join("\n");
const vocab = new Set(PROPERTY_WORDS);
const chordSet = new Set(PROPERTY_CHORDS);
/** The made-up words of a text in order, and its chords in order; heading words are neither. */
const wordsIn = (chart: string) => chart.split(/\s+/).filter((token) => vocab.has(token.replace(/,$/, "").toLowerCase()));
const chordsIn = (chart: string) => chart.split(/\s+/).filter((token) => chordSet.has(token));
const readers = [await load(process.argv[2]), await load(process.argv[3])];
for (const seed of (process.argv[4] ?? String(PROPERTY_SEED)).split(",").map(Number)) {
  const next = seeded(seed); const bad = {}; let diff = 0; const shown = [];
  for (let run = 0; run < Number(process.argv[5] ?? 600); run++) {
    const raw = propertyText(propertyPaste(next));
    const [b, h] = readers.map((r) => r.readPaste(raw));
    if (b.chart !== h.chart) { diff++; shown.push(`${run} CHART ${js(raw)}\n   base ${js(b.chart)}\n   head ${js(h.chart)}`); }
    for (const [name, r] of [["base", readers[0]], ["head", readers[1]]]) {
      const got = r.readPaste(raw);
      const fails = [...variants(raw).filter(([, t]) => r.readPaste(t).chart !== got.chart).map(([w]) => w), ...(r.readPaste(got.chart).chart !== got.chart ? ["roundtrip"] : [])];
      for (const f of fails) { bad[`${name} ${f}`] = (bad[`${name} ${f}`] ?? 0) + 1; if (name === "head") shown.push(`${run} ${f} ${js(r.readPaste(variants(raw).find(([w]) => w === f)?.[1] ?? got.chart).chart)}`); }
    }
  }
  console.log("seed", seed, "charts that differ from the base", diff, "fails", js(bad)); if (process.env.SHOW) for (const s of shown.slice(0, Number(process.env.SHOW))) console.log(s);
}
