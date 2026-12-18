// Paperwork and dead-code gate for the signin-flip-songs fix pass. Exit 1 on any FAIL.
// Usage: node reports/signin-flip-songs/fate-check.mjs [ref]      ref: a commit to read (default: the working tree)
//        node reports/signin-flip-songs/fate-check.mjs --list [ref] prints every case title per file, base and ref
// Case counts come from the files, never typed by hand: each `check("...")` / `check(\n "...")` is one case.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";

const BASE = "origin/mls-int-20261113";
const list = process.argv[2] === "--list";
const ref = process.argv[list ? 3 : 2];
const REPORT = "reports/signin-flip-songs/REPORT.md";
const FILES = [
  "scripts/check-songs-signed-out-prompt.ts",
  "scripts/check-my-songs-per-account.ts",
  "scripts/check-new-song.ts",
  "scripts/check-new-song-draft.ts",
  "scripts/check-hold-my-songs.ts",
  "scripts/check-hold-setlists.ts",
  "scripts/check-hold-tip.ts",
  "scripts/check-list-rows.ts",
  "scripts/check-setlist-builder.ts",
  "scripts/check-setlist-tap-guard.ts",
  "scripts/check-library-consistency.ts",
];

function read(path, at) {
  if (!at) return existsSync(path) ? readFileSync(path, "utf8") : "";
  try {
    return execFileSync("git", ["show", `${at}:${path}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}
// A quoted string, escapes kept whole so `\"` does not end it; returned unescaped.
const STRING = String.raw`(["\x60])((?:\\.|(?!\1)[^\n\\])+)\1`;
const unescape = (s) => s.replace(/\\(["'\x60\\])/g, "$1");
const strings = (text) => [...text.matchAll(new RegExp(STRING, "g"))].map((m) => unescape(m[2]));
// A case is `check("title", ...)`, or, where titles sit in constants (check-new-song-draft.ts), `check(LOOP_CASE` /
// `check(CASES[i]` with the titles read from `const LOOP_CASE =` and `const CASES = [ ... ];`.
function cases(text) {
  const inline = [...text.matchAll(new RegExp(String.raw`\bcheck\(\s*` + STRING, "g"))].map((m) => unescape(m[2]));
  const loop = /\bcheck\(LOOP_CASE\b/.test(text) ? strings(text.match(/const LOOP_CASE =\s*([^;]+);/)?.[1] ?? "") : [];
  const list = /\bcheck\(CASES\[/.test(text) ? strings(text.match(/const CASES = \[([\s\S]*?)\n\];/)?.[1] ?? "") : [];
  return [...inline, ...loop, ...list];
}

if (list) {
  for (const file of FILES) {
    console.log(`== ${file}`);
    const before = cases(read(file, BASE));
    const after = cases(read(file, ref));
    for (const title of before) console.log(`${after.includes(title) ? "  same" : "  gone"}  ${title}`);
    for (const title of after) if (!before.includes(title)) console.log(`  new   ${title}`);
  }
  process.exit(0);
}

let failed = 0;
const gate = (name, ok, why = "") => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !why ? "" : `: ${why}`}`);
};

const report = read(REPORT, ref);
const builder = read("scripts/check-setlist-builder.ts", ref);
const perAccount = read("scripts/check-my-songs-per-account.ts", ref);

// Finding 1: B45/B46 judge every fetch the reorder made, with the base's own words; no path filter drops the backup.
gate("B45/B46: no filter drops /api/backup or /api/bands", !builder.includes("nonSyncFetchesSince"), "nonSyncFetchesSince is still there");
gate(
  "B45/B46: the network asserts keep the base's words",
  builder.includes(`"the reorder asked the network for nothing; it used this phone's store")`) &&
    builder.includes("`${width} px: the reorder asked the network for nothing`)"),
);
// Finding 2: the sign-up moved to boot, so a branch that signs up and taps Move them later can never run.
gate("setlist-builder: no Move them branch that can no longer run", !/Move them/.test(builder), "a Move them branch is still in the file");
// Finding 6: the account-switch case keeps an assert on what a signed-out phone shows after a sign-in.
gate("my-songs-per-account: the signed-out-after-a-sign-in assert is kept", perAccount.includes('"signed out after a sign-in, My Songs lists nothing behind the sign-in wall"'), "the account-switch case has no assert on what a signed-out phone shows (the :303 assert is another case)");

// Findings 2-7: REPORT exists, starts with HANDOFF, ends with the EVIDENCE table.
gate("REPORT.md exists", report.length > 0, `${REPORT} not found${ref ? ` at ${ref}` : ""}`);
gate("REPORT.md starts with the HANDOFF", /^## HANDOFF\n/.test(report.replace(/^# [^\n]*\n+/, "")));
const tail = report.trimEnd().split("\n");
const evidenceAt = tail.findIndex((line) => line.startsWith("| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |"));
gate("REPORT.md ends with the EVIDENCE table", evidenceAt > 0 && tail.slice(evidenceAt).every((line) => line.startsWith("|")));

// Every case whose title changed, went or came, in every owned file, is named in REPORT word for word.
for (const file of FILES) {
  const before = cases(read(file, BASE));
  const after = cases(read(file, ref));
  const moved = [...before.filter((t) => !after.includes(t)), ...after.filter((t) => !before.includes(t))];
  const missing = moved.filter((title) => !report.includes(title));
  gate(`${file}: every retired, renamed or new case is in REPORT`, missing.length === 0, missing.map((t) => JSON.stringify(t)).join(", "));
  // Case counts before and after, read from the files.
  const row = `| ${file} | ${before.length} | ${after.length} |`;
  gate(`${file}: REPORT case counts are ${before.length} before, ${after.length} after`, report.includes(row), `no row "${row}"`);
}

// Cases whose sign-in state changed by position (the sign-up moved before them), named in the findings.
const BY_POSITION = [
  ...["B1 new setlist", "B2 open and close", "B3 hold and drag", "B42 reduced motion: rows do not slide", "B4 a swipe is not a drag"],
  ...["B5 keyboard and cancel", "B6 add from My Songs", "B7 same title, two songs", "B8 take a song off", "B10 rename", "B11 delete"],
  ...["B14 fits, and a full phone", "B15 one song twice", "B18 one write per drop", "B20 closing mid-rename keeps the stored name"],
  ...["B21 closing the picker adds nothing", "B22 a song missing from the library", "B26 a long drag scrolls the list"],
  ...["B27 a press inside let go on the backdrop keeps the builder open", "B31 every refused write shows the words and what is stored"],
  ...["B45 a mouse drag moves the song and keeps it", "B46 a held finger drags the song at 360 and 390 px and keeps it"],
  'condition 3b: My Songs search shows Nothing matches "After" with the query, and the line fits at every width',
  "R1 My Songs row",
  "R9 the two buttons",
  "second list and second account show no tip",
  "the helper seed hides the tip from every other check",
  "hold tip across an account switch: after A signs out and B signs in, B's My Songs shows the samples",
  "happy: Save makes one setlist and Add adds picked songs once",
  "double and triple tap: synchronous double Save creates one setlist",
  "6. account switch: account A's draft never shows for account B",
  "saved link has Add to setlist and Remove link",
  "a saved-link setlist under Mine shows Live only",
];
const unnamed = BY_POSITION.filter((title) => !report.includes(title));
gate("every case moved behind a sign-up is in REPORT", unnamed.length === 0, unnamed.map((t) => JSON.stringify(t)).join(", "));
gate("REPORT pairs the retired check with check:signin-wall cases", /check:signin-wall/.test(report) && /songs-signed-out-prompt/.test(report));

// Self-check fix pass 2, P2: every EVIDENCE row cites a log that exists. A q log is `<date>-<time>-<pid>-<label>.log`
// under some cooks/runs/*/tool-logs; it is looked up by name, so a folder prefix in REPORT never hides a missing file.
// With no cooks/runs folder (CI), only the shape is checked: a q log name, a `*` glob or a file tracked at ref.
const RUNS = "../runs";
const Q_LOG = /\d{8}-\d{6}-\d+-[A-Za-z0-9._-]+?\.log/g;
const qLogs = new Set(
  existsSync(RUNS)
    ? readdirSync(RUNS).flatMap((run) => (existsSync(`${RUNS}/${run}/tool-logs`) ? readdirSync(`${RUNS}/${run}/tool-logs`) : []))
    : [],
);
const rows = evidenceAt > 0 ? tail.slice(evidenceAt + 2) : [];
const logCell = (row) => row.split("|").at(-2) ?? "";
const scratch = rows.filter((row) => /\.cook-report\.md|\.out\b/.test(row));
gate("no EVIDENCE row rests on a scratch file", scratch.length === 0, scratch.map((row) => row.slice(0, 60)).join(" / "));
const cited = rows.flatMap((row) => logCell(row).match(Q_LOG) ?? []);
const absent = existsSync(RUNS) ? cited.filter((name) => !qLogs.has(name)) : [];
gate(`every q log the EVIDENCE table cites exists${existsSync(RUNS) ? "" : " (no cooks/runs here: shape only)"}`, absent.length === 0, absent.join(", "));
const tracked = (cell) => [...cell.matchAll(/(?:reports|scripts)\/[\w./-]+/g)].some((m) => read(m[0], ref).length > 0);
const unlogged = rows.filter((row) => !new RegExp(Q_LOG.source).test(logCell(row)) && !/\*/.test(logCell(row)) && !tracked(logCell(row)));
gate("every EVIDENCE row cites a log", unlogged.length === 0, unlogged.map((row) => row.slice(0, 60)).join(" / "));

console.log(failed ? `fate-check: ${failed} FAIL` : "fate-check: all ok");
process.exit(failed ? 1 : 0);
