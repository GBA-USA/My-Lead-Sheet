// check:check-names — a watch-only report of removed or renamed check names that docs and comments still name.
//
// The names come from git history, not from a list: every scripts/check-<name>.ts that a commit deleted or renamed
// away, kept only when package.json has no "check:<name>" today. Each tracked .md/.ts/.tsx/.mjs/.js/.yml/.json file
// is then searched for `check:<name>`. A sentence that marks the name as old (was, were, replaces, replaced, old)
// is history and is not counted; a marker in another sentence of the same line does not count. History files (VERIFY.md, the trim ledger, REPORT*, QUESTIONS.md, DECISIONS.md, the
// changelog, docs/handoff/, reports/, cooks/reports/, package-lock.json) are not searched.
//
// Watch-only: it always exits 0, on hits and on a tool error alike, so it never fails verify or CI.
// The last line is `check-names: <n> stale names`. VERIFY_CHECK_NAMES=0 prints `check-names: skipped`.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

const SCANNED = /\.(md|ts|tsx|mjs|js|yml|json)$/;
const SKIPPED_FILES = new Set([
  "CHANGELOG.md",
  "VERIFY.md",
  "QUESTIONS.md",
  "DECISIONS.md",
  "FIX-PROOF.txt",
  "docs/check-trim-ledger.md",
  "package-lock.json",
]);
const SKIPPED_DIRS = ["docs/handoff/", "reports/", "cooks/reports/"];
const skipped = (file: string) =>
  SKIPPED_FILES.has(file) || SKIPPED_DIRS.some((dir) => file.startsWith(dir)) || /^REPORT[^/]*$/.test(file.split("/").pop()!);

// A whole check name: the name scroll must not match inside scroll-sync, nor check: inside a longer word.
const NAME = /(?<![\w-])check:([a-z0-9]+(?:-[a-z0-9]+)*)/g;
const MARKED_OLD = /\b(was|were|replaces|replaced|old)\b/i;
// A marker word marks only the names in its own sentence. A semicolon does not end one.
const SENTENCE_END = /(?<=[.!?])\s+/;

const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** Names whose scripts/check-<name>.ts a commit deleted (D) or renamed away (R, the old side). */
function goneNames(log: string): Set<string> {
  const gone = new Set<string>();
  for (const line of log.split(/\r?\n/)) {
    const [status, oldPath] = line.split("\t");
    if (!status || !oldPath || !/^[DR]/.test(status)) continue;
    const m = /^scripts\/check-(.+)\.ts$/.exec(oldPath);
    if (m) gone.add(m[1]);
  }
  return gone;
}

type Hit = { file: string; line: number; name: string };

/** Mentions of a stale name in one file's text, skipping sentences that mark the name as old. */
function hitsIn(file: string, text: string, stale: Set<string>): Hit[] {
  const hits: Hit[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const sentence of line.split(SENTENCE_END)) {
      if (MARKED_OLD.test(sentence)) continue;
      for (const m of sentence.matchAll(NAME)) if (stale.has(m[1])) hits.push({ file, line: i + 1, name: m[1] });
    }
  });
  return hits;
}

/** Fixed lines with the hit count the rule must give. A FAIL line is a rule bug, printed but never an exit 1. */
function cases() {
  const stale = new Set(["chordpro-plan", "scroll", "share-guard"]);
  const C = "check" + ":"; // split so the scan below does not read these lines as mentions
  const CASES: [string, string, number][] = [
    ["K1 a marker in another sentence does not hide the name",
      `The map was drawn from the Worker's side. Two sweeps found them, and \`${C}chordpro-plan\` repeats both.`, 1],
    ["K2 a marker in the name's sentence marks it old", `// ---- was ${C}chordpro-plan`, 0],
    ["K3 replaces marks every name in its sentence", `This file replaces ${C}share-guard and ${C}scroll.`, 0],
    ["K4 a clause after a semicolon stays in the sentence",
      `the list of old cases removed; npm run ${C}chordpro-plan passes with src/chordpro.ts in place.`, 0],
    ["K5 a name inside a longer word is not a name", `Run x${C}scroll and ${C}scroll-sync.`, 0],
    ["K6 a plain mention counts", `Run ${C}scroll. Then ${C}share-guard!`, 2],
  ];
  for (const [label, line, want] of CASES) {
    const got = hitsIn("case", line, stale).length;
    console.log(`${got === want ? "ok  " : "FAIL"} ${label}${got === want ? "" : `: got ${got} hits, want ${want}`}`);
  }
}

function report() {
  const live = new Set(
    Object.keys(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts as Record<string, string>)
      .filter((key) => key.startsWith("check:"))
      .map((key) => key.slice("check:".length)),
  );
  const log = git(["log", "--diff-filter=DR", "--name-status", "--format=", "--", "scripts/check-*.ts"]);
  const stale = new Set([...goneNames(log)].filter((name) => !live.has(name)));
  console.log(`check-names: watching ${stale.size} removed or renamed names: ${[...stale].sort().join(", ") || "none"}`);

  const files = git(["ls-files", "-z"])
    .split("\0")
    .filter((file) => file && SCANNED.test(file) && !skipped(file));
  const hits: Hit[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(join(root, file), "utf8");
    } catch {
      continue; // tracked but deleted in the working tree
    }
    hits.push(...hitsIn(file, text, stale));
  }
  for (const hit of hits) console.log(`stale ${hit.file}:${hit.line} check:${hit.name}`);
  console.log(`check-names: ${hits.length} stale names`);
}

if (process.env.VERIFY_CHECK_NAMES === "0") {
  console.log("check-names: skipped");
} else {
  try {
    cases();
    report();
  } catch (error) {
    console.log(`check-names: tool error, nothing reported (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  }
}
process.exitCode = 0;
