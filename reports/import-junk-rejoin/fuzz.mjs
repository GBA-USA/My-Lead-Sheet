// Made-up charts pasted with a blank line after every line. Each must read as the lines it was made from: every chord row
// over its own words, and each page number, grid and tab line out and counted.
// node reports/import-junk-rejoin/fuzz.mjs <base dir> [runs]
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const root = fileURLToPath(new URL("../..", import.meta.url));
async function load(dir) {
  const contents = 'export { readPaste } from "./src/song-paste.ts"; export { parseSheet } from "./src/song-text.ts";';
  const out = await build({ stdin: { contents, resolveDir: dir, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}
const readers = { base: await load(resolve(process.argv[2])), head: await load(root) };
let seed = 20261228;
const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (all) => all[Math.floor(next() * all.length)];
const ROWS = ["G", "Em", "G         D", "Em   C   G", "D/F#      Bm7"];
const WORDS = ["Rain on the roof tonight", "Low lamps along the long road", "Carry me home", "and the river runs on by the mill", "Hallelujah", "'Cause I heard the harbor call"];
const NAMES = ["Verse 1", "[Chorus]", "Bridge:", "Verse 2"];
const JUNK = ["Page 1 of 2", "G 320003", "e|--0--1--|"];
const EXTRA = [...JUNK, "Low lamps all along"];
const wrong = { base: 0, head: 0 };
const shown = [];
const runs = Number(process.argv[3] ?? 4000);
for (let run = 0; run < runs; run += 1) {
  const lines = [pick(NAMES)];
  for (let k = 2 + Math.floor(next() * 5); k > 0; k -= 1) {
    if (next() < 0.2) lines.push(pick(NAMES));
    lines.push(pick(ROWS), pick(WORDS));
    if (next() < 0.2) lines.push(pick(EXTRA));
  }
  for (const [name, { readPaste, parseSheet }] of Object.entries(readers)) {
    const pasted = readPaste(lines.join("\n\n"));
    const typed = lines.filter((line) => !JUNK.includes(line));
    const counted = pasted.leftOut.reduce((sum, each) => sum + each.count, 0);
    // A heading's case is style.
    const seen = (chart) => JSON.stringify(parseSheet(chart)).toUpperCase();
    if (seen(pasted.chart) === seen(typed.join("\n")) && counted === lines.length - typed.length) continue;
    wrong[name] += 1;
    if (name === "head" && shown.length < 5) shown.push(`${JSON.stringify(lines)}\n  -> ${JSON.stringify(pasted.chart)}`);
  }
}
console.log(`${runs} charts. read wrong on the base ${wrong.base}, here ${wrong.head}`);
for (const each of shown) console.log(each);
