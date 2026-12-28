// Runs check:paste-junk on copies of the reader with one rule broken in each. Every mutant must fail the check.
// node reports/import-junk-rejoin/mutate.mjs   (writes only under the temp folder)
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
  ["the grid rule", PASTE, 'if (isGrid(text)) return { kind: "counted", what: "tab lines" };', ""],
  ["the grid is counted", PASTE, 'if (isGrid(text)) return { kind: "counted", what: "tab lines" };', 'if (isGrid(text)) return { kind: "gone" };'],
  ["a grid names a real chord", PASTE, '(storedChord(name) ? "" : whole)', '""'],
  ["a grid line holds nothing else", PASTE, '(storedChord(name) ? "" : whole)).trim() === ""', '(storedChord(name) ? "" : whole)).trim() !== text'],
  ["a colon before the marks", PASTE, "(?:\\s*[:=]\\s*|\\s+(?:[-–]\\s+)?)", "\\s+(?:[-–]\\s+)?"],
  ["a dash before the marks", PASTE, "\\s+(?:[-–]\\s+)?)", "\\s+)"],
  ["marks set apart", PASTE, "|(?=[\\d -]*[xX0])(?:[xX]|\\d{1,2})(?:[ -](?:[xX]|\\d{1,2})){5}", ""],
  ["an open or muted string", PASTE, "(?=[\\d -]*[xX0])", ""],
  ["the name starts the token", PASTE, "/(?<!\\S)([A-G][^\\s:=]*)", "/([A-G][^\\s:=]*)"],
  ["page numbers", PASTE, "  /^page\\s+\\d+\\s*(?:of|\\/)\\s*\\d+$/i,\n", ""],
  ["a page number alone on its line", PASTE, "/^page\\s+\\d+\\s*(?:of|\\/)\\s*\\d+$/i", "/page\\s+\\d+\\s*(?:of|\\/)\\s*\\d+$/i"],
  ["a page number is digits", PASTE, "/^page\\s+\\d+\\s*(?:of|\\/)\\s*\\d+$/i", "/^page\\s+\\d+\\s*(?:of|\\/)/i"],
  ["the tab note", PASTE, 'out.push("Note: Tab left out")', "{}"],
  ["the tab note: part ends at a heading", PASTE, 'if (next >= 0 && reads[next].kind !== "heading") return false;', ""],
  ["the tab note: only for tab", PASTE, 'some((read) => read.kind === "counted" && read.what === "tab lines")', "length >= 0"],
  ["the tab note: not beside chords on the heading", PASTE, "heading.notes.length === 0 && !heading.rest && ", ""],
  ["the double-spaced rule", PASTE, "if (doubleSpaced(lines, reads, partAt)) return", "if (false) return"],
  ["the double-spaced rule: line ends", PASTE, "?.kind === \"blank\").map((line) => line.trimEnd())", "?.kind === \"blank\")"],
  ["no two lines touch", PASTE, 'if (reads.some((read, i) => read.kind !== "blank" && i > 0 && reads[i - 1].kind !== "blank")) return false;', ""],
  ["an empty line typed between stanzas stays", PASTE, 'reads[i].kind !== "blank" || reads[i - 1]?.kind === "blank"', 'reads[i].kind !== "blank"'],
  ["two rows over words", PASTE, "if (over.length < 2) return false;", ""],
  ["not in an intro", PASTE, " && !PLAYED.test(partAt(i)) ? [read.row", " ? [read.row"],
  ["an app's copy", PASTE, "return !broken || over.some((chords) => chords > 1);", "return true;"],
  ["rows of chords are typed", PASTE, "return !broken || over.some((chords) => chords > 1);", "return !broken;"],
  ["lower case above the chart", PASTE, 'i > start && (read.kind', '(read.kind'],
  ["a long line in lower case is whole", PASTE, " && line.split(/\\s+/).length <= 4;", ";"],
  ["a chord right under a chord", PASTE, ' : read.kind === "chords" && reads[i + 2]?.kind === "chords"', " : false"],
];

const esbuild = pathToFileURL(createRequire(join(root, "package.json")).resolve("esbuild")).href;
const work = mkdtempSync(join(tmpdir(), "paste-junk-mutants-"));
async function run([name, file, from, to], at) {
  const dir = join(work, String(at));
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const each of ["src", "data", "package.json", "tests/fixtures/import-torture"]) cpSync(join(root, each), join(dir, each), { recursive: true });
  writeFileSync(join(dir, "scripts/check.ts"), readFileSync(join(root, "scripts/check-paste-junk.ts"), "utf8").replace('from "esbuild"', `from ${JSON.stringify(esbuild)}`));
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
