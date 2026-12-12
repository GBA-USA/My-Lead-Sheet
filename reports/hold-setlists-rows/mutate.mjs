// Fail-before for the self-check fix pass: each mutation breaks one rule the new check:hold-setlists cases cover, runs
// those cases, and restores the file from memory (never git checkout). Run from the worktree root:
//   node reports/hold-setlists-rows/mutate.mjs M1 M2 M3 M4      (no labels: all)
// Prints one line per mutation: label, the check's exit code, its FAIL lines.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MUTATIONS = {
  // Show code picks nothing: the menu closes but no code sheet opens.
  M1: { file: "src/library-lists.tsx", from: /onShowCode\(setlist\);/, to: "void setlist;", only: "Show code" },
  // Show code opens the sheet but leaves the menu open.
  M2: { file: "src/library-lists.tsx", from: /dismiss\(\);(\r?\n\s*)onShowCode\(setlist\);/, to: "$1onShowCode(setlist);", only: "Show code" },
  // A friend's row under Shared with me goes to the wrong Live address.
  M3: {
    file: "src/shared-setlists.ts",
    from: /live: `#\/live\/\$\{setlist\.id\}\/0`,/,
    to: "live: `#/live/${setlist.id}/1`,",
    only: "saved link under Shared",
  },
  // A Shared with me row with no songs keeps Live on.
  M4: { file: "src/shared-setlists.ts", from: /disabled: songs === 0,/, to: "disabled: false,", only: "saved link under Shared" },
};

const labels = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(MUTATIONS);
for (const label of labels) {
  const { file, from, to, only } = MUTATIONS[label];
  const before = readFileSync(file, "utf8");
  const hits = before.match(new RegExp(from.source, "g"))?.length ?? 0;
  if (hits !== 1) throw new Error(`${label}: ${hits} matches in ${file}, want 1`);
  writeFileSync(file, before.replace(from, to));
  try {
    const run = spawnSync("npm", ["run", "--silent", "check:hold-setlists"], {
      env: { ...process.env, HOLD_ONLY: only },
      encoding: "utf8",
      shell: true,
      timeout: 600_000,
    });
    const fails = `${run.stdout}`.split(/\r?\n/).filter((line) => /^(FAIL|ok {2})/.test(line));
    console.log(`${label} ${file} exit=${run.status}\n  ${fails.join("\n  ")}`);
  } finally {
    writeFileSync(file, before);
  }
}
