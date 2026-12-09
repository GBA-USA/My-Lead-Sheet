// Fix pass 1 proof: removes the `online` resync listener from src/library-lists.tsx (its home since 65cd795; it was in src/shared-setlists.ts at 3a5bd6a), runs check:shared-setlists, and
// puts the file back byte for byte. S9 must FAIL on the mutation; every other case must stay ok.
// Run from the worktree root: node reports/setlists-two-sections/fix1-mutate.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const file = "src/library-lists.tsx";
const line = /^ {4}window\.addEventListener\("online", sync\);\r?\n/m;
const original = readFileSync(file);
const text = original.toString("utf8");
if (!line.test(text)) throw new Error(`mutation line missing in ${file}`);
let out;
try {
  writeFileSync(file, text.replace(line, ""));
  const run = spawnSync("npm", ["run", "check:shared-setlists"], { encoding: "utf8", shell: true, maxBuffer: 64 * 1024 * 1024 });
  out = `${run.stdout}\n${run.stderr}`;
} finally {
  writeFileSync(file, original);
}
const lines = out.split(/\r?\n/).filter((each) => /^(ok {2}|FAIL)/.test(each));
for (const each of lines) console.log(each);
const s9Red = lines.some((each) => each.startsWith("FAIL S9 "));
const othersOk =
  lines.filter((each) => !/ S9 /.test(each)).every((each) => each.startsWith("ok  ")) &&
  lines.filter((each) => each.startsWith("ok  ")).length === 10;
console.log(s9Red && othersOk ? "MUTATION KILLED: S9 red, S0-S8 and S10 ok" : "MUTATION NOT KILLED as expected");
process.exit(s9Red && othersOk ? 0 : 1);
