// Repro for Deep verify run 48993821796's check:sync-rating red (case 4a, :818, "B: Over the internet is rated
// (Not tried yet)"). Neither the check nor src/sync-bandmate.tsx is owned by this branch, so nothing here is committed
// into them: R1 edits src/sync-bandmate.tsx in memory, runs the UNCHANGED check:sync-rating, and restores the file
// (never git checkout).
//   R1: the bandmate test's internet route gets too few pings (as when the STUN/UDP link does not come up in time on a
//       loaded CI box), so it is saved as a failed try with no numbers.
//   Phone A already has today's internet numbers from its earlier Test now cases; saveRun keeps those numbers and stamps
//   the source "bandmate", so A's three rows pass. Phone B has no internet history, so its row reads Not tried yet.
// Run from the worktree root:  node reports/hold-setlists-rows/repro-sync-rating.mjs
// Prints the check's exit code and its FAIL lines.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const file = "src/sync-bandmate.tsx";
const from = /if \(pings\.length >= ENOUGH_PINGS\) \{/;
const to = 'if (pings.length >= ENOUGH_PINGS && route !== "internet") {';

const before = readFileSync(file, "utf8");
const hits = before.match(new RegExp(from.source, "g"))?.length ?? 0;
if (hits !== 1) throw new Error(`R1: ${hits} matches in ${file}, want 1`);
writeFileSync(file, before.replace(from, to));
try {
  const run = spawnSync("npm", ["run", "--silent", "check:sync-rating"], { encoding: "utf8", shell: true, timeout: 900_000 });
  const out = `${run.stdout}\n${run.stderr}`;
  const fails = out.split(/\r?\n/).filter((line) => /FAIL|Not tried yet\)/.test(line));
  console.log(`R1 ${file} exit=${run.status}\n  ${fails.join("\n  ")}`);
  const ci = /B: Over the internet is rated \(Not tried yet\)/.test(out);
  console.log(ci ? "R1 matches CI's line: B: Over the internet is rated (Not tried yet)" : "R1 does NOT match CI's line");
  process.exitCode = run.status !== 0 && ci ? 0 : 1;
} finally {
  writeFileSync(file, before);
}
