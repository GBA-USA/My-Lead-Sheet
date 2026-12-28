// Made-up charts from a pool of lines, read with a base copy of the reader and with this one. On each: the chart reads
// back as itself, and every sung word and chord the paste holds is in the chart. The base's own failures are counted too.
// git archive <base> src data package.json | tar -x -C <dir>, then: node reports/import-sections/fuzz.mjs <dir> [runs]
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
const NAMES = ["Intro", "Verse 1", "Chorus", "Bridge", "Solo", "Turnaround", "Post-Chorus", "Vamp", "Finale", "Outro"];
const HEADS = [(n) => n, (n) => `[${n}]`, (n) => `${n}:`, (n) => `## ${n}`, (n) => `**${n}**`, (n) => `--- ${n} ---`, (n) => `[${n}] [8 M]`, (n) => `[${n}][12 M] ** FEMALE Vocal -`, (n) => `${n} - fade`, (n) => `[${n} 2x]`, (n) => `${n} (4x)`, (n) => `[${n}] G  D`, (n) => `(Repeat ${n})`, (n) => `[${n}] [G] [D]`];
const LINES = ["", "", "", " ", "G         D", "Em   C   G   D", "| G | D |", "[G] [D]", "[|A] [|D]", "[G]lanterns on the [D]water", "harbor lamps are burning low", "Bridge over the river", "paper boats (paper boats)", "(paper boats)", "(Softly)", "(4 bars)", "[8 M]", "[4 M] G  D", "Strumming: D DU", "** MALE Vocal -", "G", "A", "{eoc}", "{soc}", "{c: rit.}", "e|--0--1--|", "slow winding road     C", "HEY!"];
const SUNG = new Set("lanterns on the water harbor lamps are burning low over river paper boats slow winding road".split(" "));
const tokens = (text) => text.replace(/[[\]|()]/g, " ").split(/\s+/);
const words = (text) => tokens(text).filter((each) => SUNG.has(each)).join(" ");
const runs = Number(process.argv[3] ?? 20000);
const bad = { base: { stable: 0, words: 0 }, head: { stable: 0, words: 0 } };
const shown = [];
for (let run = 0; run < runs; run += 1) {
  const lines = ["Verse 1", "G  D"].slice(0, Math.floor(next() * 3));
  for (let k = 3 + Math.floor(next() * 12); k > 0; k -= 1) lines.push(next() < 0.2 ? pick(HEADS)(pick(NAMES)) : pick(LINES));
  const text = lines.join("\n");
  for (const [name, { readPaste, parseSheet }] of Object.entries(readers)) {
    const { chart, leftOut } = readPaste(text);
    const wrong = [];
    if (JSON.stringify(parseSheet(readPaste(chart).chart)) !== JSON.stringify(parseSheet(chart))) wrong.push("stable");
    if (!leftOut.some(({ what }) => what === "lines above the first section") && words(chart) !== words(text)) wrong.push("words");
    for (const each of wrong) bad[name][each] += 1;
    if (name === "head" && wrong.length > 0 && shown.length < 6) shown.push(`${wrong} ${JSON.stringify(text)}\n   -> ${JSON.stringify(chart)}\n   -> ${JSON.stringify(readPaste(chart).chart)}`);
  }
}
console.log(`${runs} charts. wrong on the base ${JSON.stringify(bad.base)}, wrong here ${JSON.stringify(bad.head)}`);
for (const each of shown) console.log(each);
process.exitCode = bad.head.words > 0 ? 1 : 0;
