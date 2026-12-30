/**
 * Takes the tempo save apart one rule at a time and shows which cases of check:live-tempo-save turn red. Each mutant is
 * its own copy of HEAD in a scratch folder, so the tree is never touched. Two run at once.
 *   node reports/live-tempo-save/proof/mutants.mjs <repo> <empty scratch folder>
 * The copies share the repo's node_modules through a junction: remove that link before deleting the scratch folder.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [repo, scratch] = process.argv.slice(2);
const LIVE = "src/live-tempo-save.ts";
const SAVE = "src/band-song-save.ts";
const TRY = "if (!row?.canEdit || hasTempo(row))";
const KEEP = "  setWaiting(me, { ...waitingFor(me), [ref]: bpm });\n";

/** The cases that must turn red, then the edits. */
const MUTANTS = {
  "save-removed": [["(a)", "(a2)", "(d)", "(d2)", "(d3)", "(e)", "(f)", "(f2)", "(g)"], [LIVE, "void send(me, ref, bpm).then(", 'void Promise.resolve("").then('], [LIVE, KEEP, ""]],
  "can-edit-removed": [["(c)"], [SAVE, TRY, "if (!row || hasTempo(row))"]],
  "row-tempo-test-removed": [["(e)", "(d2)"], [SAVE, TRY, "if (!row?.canEdit)"]],
  "both-tempo-tests-removed": [["(b)"], [SAVE, TRY, "if (!row?.canEdit)"], [LIVE, "had.has(ref) || ", ""]],
  "song-span-ignored": [["(b2)"], [LIVE, " && step.at < until && (click[i + 1]?.at ?? Infinity) > from", ""]],
  "nothing-kept": [["(d)", "(d3)"], [LIVE, KEEP, ""]],
  "leader-not-asked": [["(f)"], [LIVE, "const leads = state.leader === me && !over;", "const leads = !over;"], [LIVE, "if (led && state.leader === me)", "if (led)"]],
};

async function run(name) {
  const dir = join(scratch, name);
  mkdirSync(dir, { recursive: true });
  const tar = join(scratch, `${name}.tar`);
  execFileSync("git", ["archive", "-o", tar, "HEAD", "--", ".", ":!reports"], { cwd: repo });
  execFileSync(process.platform === "win32" ? "C:/Windows/System32/tar.exe" : "tar", ["-xf", tar, "-C", dir]);
  symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"), "junction");
  const [expected, ...edits] = MUTANTS[name];
  for (const [file, from, to] of edits) {
    const text = readFileSync(join(dir, file), "utf8").replaceAll("\r\n", "\n");
    if (text.split(from).length !== 2) throw new Error(`${name}: not once in ${file}: ${from}`);
    writeFileSync(join(dir, file), text.replace(from, () => to));
  }
  let out = "";
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, ["--experimental-strip-types", "scripts/check-live-tempo-save.ts"], { cwd: dir, env: { ...process.env, ONLY: "(" } });
    child.stdout.on("data", (data) => (out += data));
    child.stderr.on("data", (data) => (out += data));
    child.on("close", done);
  });
  const red = [...out.matchAll(/^FAIL (\S+)/gm)].map((match) => match[1]);
  const met = code === 1 && expected.every((each) => red.includes(each)) && !red.includes("setup:");
  console.log(`===== ${name}: exit=${code} ${met ? "RED as expected" : "NOT AS EXPECTED"}; red: ${red.join(" ")}; expected at least: ${expected.join(" ")}\n${out}`);
  return met;
}

const names = Object.keys(MUTANTS);
const results = [];
await Promise.all([0, 1].map(async () => {
  for (let name; (name = names.shift()); ) results.push(await run(name));
}));
console.log(`===== ${results.filter(Boolean).length} of ${results.length} mutants red as expected`);
process.exit(results.every(Boolean) ? 0 : 1);
