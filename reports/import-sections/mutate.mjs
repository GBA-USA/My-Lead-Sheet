// Runs check:paste-sections on copies of the reader with one rule broken in each. Every mutant must fail the check.
// node reports/import-sections/mutate.mjs   (writes only under the temp folder)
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
  ["other part names", PASTE, '.replace(OTHER_PART, "tag")', ""],
  ["post chorus with a space", PASTE, "p(?:re|ost)\\s+chorus|", ""],
  ["repeat a part", PASTE, '.replace(/^repeat\\s+(?:the\\s+)?/i, "")', ""],
  ["bar count: or", PASTE, "(?:or|to|[-–])", "(?:to|[-–])"],
  ["bar count: dash", PASTE, "(?:or|to|[-–])", "(?:or|to)"],
  ["bar count: bars", PASTE, "(?:M|bars?|measures?)", "(?:M|measures?)"],
  ["bar count: M", PASTE, "(?:M|bars?|measures?)", "(?:bars?|measures?)"],
  ["bar count: round brackets", PASTE, "String.raw`[[(]", "String.raw`[[]"],
  ["bar count last", PASTE, "if (counted) return", "if (false) return"],
  ["bar count keeps other notes", PASTE, "[...counted.notes, count[1]]", "counted.notes"],
  ["longest name", PASTE, "if (whole.length > LONGEST_NAME) return null;", ""],
  ["repeat count", PASTE, "if (repeat && isPart(repeat[1]))", "if (false && repeat)"],
  ["words after a dash", PASTE, "return said && isPart(said[1])", "return null && said && isPart(said[1])"],
  ["chords after a dash", PASTE, " && !chordRowOf(said[2]) && !barRowOf(said[2])", ""],
  ["the name before a dash", PASTE, "said && isPart(said[1])", "said"],
  ["dash split", PASTE, " ?? plain.match(/^(\\S.{0,29}?)\\s+[-–—]\\s+(.+)$/)", ""],
  ["words after a name are a note", PASTE, "notes: words ? [...notes, words] : notes, rest: \"\"", "notes, rest"],
  ["empty note", PASTE, "words ? [...notes, words] : notes", "[...notes, words]"],
  ["stars off a cue", PASTE, "text.replace(/^[\\s*:–—-]+/, \"\")", "text"],
  ["dash off a cue", PASTE, ".replace(/(?<![*:–—-])[*:–—-]+$/, \"\")", ""],
  ["round brackets off a cue", PASTE, ".replace(/^\\(([^()]*)\\)$/, \"$1\")", ""],
  ["bold marks", PASTE, "line.replace(/\\*\\*|__/g, \"\")", "line"],
  ["marks before a name", PASTE, ".replace(/^[#*=_~–—-]+\\s*/, \"\")", ""],
  ["marks after a name", PASTE, ".replace(/(?<![*=_~–—-])[*=_~–—-]+$/, \"\")", ""],
  ["a bar count is no name", PASTE, " && !COUNT_FIRST.test(plain)", ""],
  ["a bar count line is a note", PASTE, 'if (COUNT_FIRST.test(text)) return { kind: "note", ...afterName(text) };', ""],
  ["a repeat comment is a note", PASTE, "/^repeat\\b/i.test(value) ? null : sectionName(value)", "sectionName(value)"],
  ["chords beside a boxed name", PASTE, " || (isPart(heading.name) && heading.rest)", ""],
  ["strumming line", PASTE, "STRUMMING.test(text) || ", ""],
  ["starred line", PASTE, "/^\\*{2,}[^*]+$/.test(text) || ", ""],
  ["round cue", PASTE, " || (opens && /^\\([^()]+\\)$/.test(text))", ""],
  ["echo after a sung line", PASTE, '!["text", "chords", "bracket", "bars"].includes(reads[i - 1].kind) && ', ""],
  ["echo before a sung line", PASTE, " && reads[i + 1]?.kind !== \"text\";", ";"],
  ["cues above the chart", PASTE, "first < 0 || i < first) return read", "false) return read"],
  ["a named part keeps its blanks", PASTE, "!(inNamedPart || PLAYED.test(part))", "!PLAYED.test(part)"],
  ["an unnamed part splits", PASTE, "!(inNamedPart || PLAYED.test(part))", "false"],
  ["no name after singing starts", PASTE, "if (!heads) inNamedPart = false;", ""],
  ["an intro ends at singing", PASTE, " || (PLAYED.test(part) && sings)", ""],
  ["words to the player go on", PASTE, "(words && !instructed)", "words"],
  ["a pair is singing", PASTE, '(reads[next].kind === "chords" && reads[next + 1]?.kind === "text") || ', ""],
  ["a lead-in is playing", PASTE, " && !PICKUP.test(lines[next])", ""],
  ["the end of a ChordPro part", PASTE, 'read.kind === "blank" || read.kind === "end") {', 'read.kind === "blank") {'],
  ["a row above a blank", PASTE, "chordRowOf(out[above])) out[above]", "false) out[above]"],
  ["a bar row above a blank", PASTE, " && !out[above].startsWith(\"|\")", ""],
  ["Bars: is no lyric", PASTE, "|| CHART_LINE.test(line) ? null", "? null"],
  ["trailing chord of a run", PASTE, "blocks[end + 1].gap === 1) end -= 1;", "false) end -= 1;"],
  ["a cut run still joins", PASTE, "if (joins && sung", "if (run.length >= 3 && sung"],
];

const esbuild = pathToFileURL(createRequire(join(root, "package.json")).resolve("esbuild")).href;
const work = mkdtempSync(join(tmpdir(), "paste-sections-mutants-"));
async function run([name, file, from, to], at) {
  const dir = join(work, String(at));
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const each of ["src", "data", "package.json", "tests/fixtures/import-torture"]) cpSync(join(root, each), join(dir, each), { recursive: true });
  writeFileSync(join(dir, "scripts/check.ts"), readFileSync(join(root, "scripts/check-paste-sections.ts"), "utf8").replace('from "esbuild"', `from ${JSON.stringify(esbuild)}`));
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
