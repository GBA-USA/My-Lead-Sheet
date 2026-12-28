// Runs check:paste-chords on copies of the reader with one rule broken in each. Every mutant must fail the check.
// node reports/import-chord-tokens/mutate.mjs   (writes only under the temp folder)
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const PASTE = "src/song-paste.ts";
const MUTANTS = [
  ["none, the control", PASTE, "", ""],
  ["triangle sign", PASTE, '.replace(/[∆△]/g, "Δ")', ""],
  ["slashed O", PASTE, '.replace(/Ø/g, "ø")', ""],
  ["ordinal as degree", PASTE, '.replace(/º/g, "°")', ""],
  ["held bar", PASTE, "|:%…]+$/", "|:%]+$/"],
  ["repeat sign", PASTE, "|:%…]+$/", "|:…]+$/"],
  ["question mark", PASTE, "(?:\\?+|", "(?:"],
  ["time signature", PASTE, "|\\d{1,2}\\/\\d{1,2})$/;", ")$/;"],
  ["lone bar line is a box", PASTE, '(chords.length > 0 || inside.includes("|"))', "chords.length > 0"],
  ["past end beside brackets", PASTE, "brackets(past ? ", "brackets(false && past ? "],
  ["glued A in a chord row", PASTE, "\\](?!\\S)|\\S+/g", "\\]|\\S+/g"],
  ["A alone outside brackets", PASTE, 'token !== "A" && boxIn', "boxIn"],
  ["sung A in a barred line", PASTE, 'boxed ? tokens.includes("A") && !playsOutside(tokens) : !timed', "boxed ? false : !timed"],
  ["two bar lines after a time", PASTE, '"|").length > 1', '"|").length > 0'],
  ["repeat count in a bar row", PASTE, "REPEAT.test(token) ? [] : boxIn", "boxIn"],
  ["row opens with a bar line", PASTE, 'row.startsWith("|") ? row : `| ${row}`', "row"],
  ["timed row opens with a bar line", PASTE, "line : `| ${text}`", "line : text"],
  ["brackets-only row stays", PASTE, "if (boxed && !playsOutside(line.match(TOKEN)!)) return null;", ""],
  ["mixed row", PASTE, 'return row ? { kind: "chords", row } : { kind: "bracket" };', 'return { kind: "bracket" };'],
  ["chord box is no heading", PASTE, "boxed && !boxOf(boxed[1])", "boxed && !storedChord(boxed[1].trim())"],
  ["bar row under Intro:", PASTE, "chordRowOf(split[2]) || barRowOf(split[2])", 'chordRowOf(split[2]) || split[2].startsWith("|")'],
  ["bar row after [Intro]", PASTE, 'if (heading && barRowOf(heading.rest)) return { kind: "heading", heading, made: true };', ""],
  ["chords after a part name", PASTE, ' ?? line.match(/^(\\S.{0,29}?)\\s{3,}(.+)$/)', ""],
  ["raised chord padding", PASTE, "sound(name).trim()", "sound(name)"],
  ["space around a lone bar line", PASTE, "? space : \"\";", "? space : space;"],
  ["lone bar line inside a word", PASTE, "? space : \"\";", '? " " : "";'],
  ["past end under a row", PASTE, "const past = below === undefined ? null : pastEnd(below);", "const past = null as ReturnType<typeof pastEnd>;"],
  ["past end with no row", PASTE, "PLAYED.test(part) ? null : pastEnd(line)", "null as ReturnType<typeof pastEnd>"],
  ["past end order", PASTE, ".sort((a, b) => a.at - b.at)", ""],
  ["past end gap of two", PASTE, "\\s{3,}(?=", "\\s{2,}(?="],
  ["past end column", PASTE, "at: from + at", "at"],
  ["past end mark", PASTE, "&& !REPEAT.test(piece)) break", ") break"],
  ["sung A", PASTE, '=== "A" && read.row', '=== "a" && read.row'],
  ["sung A in an intro", PASTE, "read.row.chords.length > 1 && !PLAYED.test(part)", "read.row.chords.length > 1"],
  ["sung A as brackets", PASTE, "warning || storedChord(lyric.trim())", "warning"],
  ["unclosed bracket", "src/song-text.ts", "if (!unclosed && (", "if (("],
];

const esbuild = pathToFileURL(createRequire(join(root, "package.json")).resolve("esbuild")).href;
const work = mkdtempSync(join(tmpdir(), "paste-chords-mutants-"));
async function run([name, file, from, to], at) {
  const dir = join(work, String(at));
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const each of ["src", "data", "package.json", "tests/fixtures/import-torture"]) cpSync(join(root, each), join(dir, each), { recursive: true });
  writeFileSync(join(dir, "scripts/check.ts"), readFileSync(join(root, "scripts/check-paste-chords.ts"), "utf8").replace('from "esbuild"', `from ${JSON.stringify(esbuild)}`));
  const source = readFileSync(join(root, file), "utf8");
  if (from && source.split(from).length !== 2) return { name, verdict: `BAD ANCHOR (${source.split(from).length - 1} matches)` };
  writeFileSync(join(dir, file), source.replace(from, () => to));
  const child = spawn(process.execPath, ["--experimental-strip-types", join(dir, "scripts/check.ts")], { env: { ...process.env, NODE_PATH: join(root, "node_modules") } });
  let out = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (out += data));
  const code = await new Promise((done) => child.on("close", done));
  const caught = out.split("\n").filter((line) => line.startsWith("FAIL")).map((line) => line.match(/^FAIL (\w+)/)?.[1]);
  return { name, verdict: caught.length > 0 ? `killed by ${caught.join(", ")}` : code === 0 ? "survived" : `BROKEN ${out.slice(0, 200)}` };
}
const results = [];
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (next < MUTANTS.length) { const at = next++; results[at] = await run(MUTANTS[at], at); } }));
rmSync(work, { recursive: true, force: true });
for (const { name, verdict } of results) console.log(`${verdict.padEnd(28)} ${name}`);
const [control, ...rest] = results;
const bad = rest.filter(({ verdict }) => !verdict.startsWith("killed"));
console.log(`control ${control.verdict}; ${rest.length - bad.length} of ${rest.length} mutants killed`);
process.exitCode = control.verdict === "survived" && bad.length === 0 ? 0 : 1;
