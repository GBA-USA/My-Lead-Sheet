// Self-check fix pass 1 proof: runs check:import-setlist with src/gig-setlist-pick.tsx swapped for the pre-fix head
// (RED) or one mutant (M1-M5), then puts the file back. Usage, from the worktree root:
//   node reports/import-setlist/proof/mutate.mjs RED M1 M2 M3 M4 M5
// Prints one line per run: name, exit code, FAIL lines. Expect every run to exit 1 with the named case FAIL.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "src/gig-setlist-pick.tsx";
const PRE_FIX = "a7f586b";
const MUTANTS = {
  // The share-words map loses offline and signed-out: both read "refused".
  M1: [`  offline: WORDS.offline,\n  "signed-out": WORDS.signedOut,\n`, ``],
  // shareBlock is never asked: a setlist the band can't take gets Private and Public.
  // (Each mutant keeps every name in use, because the build type-checks and refuses an unused import or setter.)
  M2: [
    `const block = asked ? shareBlock(asked, own.songs, bandId) : null;`,
    `const block = asked ? (shareBlock(asked, own.songs, bandId) && null) : null;`,
  ],
  // No Escape in the question.
  M3: [`  useEscape(() => {\n    if (mode.name === "ask") cancel();\n  });\n`, ``],
  // A 401 on the step's read reads as offline.
  M4: [`error.status === 401 ? WORDS.unreadSignedOut`, `error.status === 999 ? WORDS.unreadSignedOut`],
  // The step forgets the share landed: a retry shares again.
  M5: [`      setLanded((ids) => [...ids, setlist.id]);\n`, `      setLanded((ids) => ids);\n`],
};

const original = readFileSync(FILE, "utf8");
const npm = (args) => spawnSync("npm", args, { encoding: "utf8", shell: true, maxBuffer: 1 << 28 });
try {
  for (const name of process.argv.slice(2)) {
    let text;
    if (name === "RED") text = execFileSync("git", ["show", `${PRE_FIX}:${FILE}`], { encoding: "utf8", maxBuffer: 1 << 28 });
    else {
      const [from, to] = MUTANTS[name];
      const lf = original.replace(/\r\n/g, "\n");
      if (lf.split(from).length !== 2) throw new Error(`${name}: the pattern is not in ${FILE} exactly once`);
      text = lf.replace(from, to);
    }
    writeFileSync(FILE, text);
    const built = npm(["run", "build"]);
    if (built.status !== 0) {
      console.log(`${name} build exit=${built.status}`);
      for (const line of `${built.stdout}\n${built.stderr}`.split(/\r?\n/).filter((l) => l.includes("error TS"))) {
        console.log(`  ${line.slice(0, 300)}`);
      }
      continue;
    }
    const run = npm(["run", "check:import-setlist"]);
    const out = `${run.stdout}\n${run.stderr}`;
    const fails = out.split(/\r?\n/).filter((line) => line.startsWith("FAIL"));
    console.log(`${name} exit=${run.status} ok=${out.split(/\r?\n/).filter((l) => l.startsWith("ok ")).length} FAIL=${fails.length}`);
    for (const line of fails) console.log(`  ${line.slice(0, 300)}`);
  }
} finally {
  writeFileSync(FILE, original);
  npm(["run", "build"]);
}
