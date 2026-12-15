// Bite proof for check:song-editor-focus: each mutant undoes one part of the fix in src/song-editor.tsx, runs the check,
// and records which cases go red. The file is restored from memory after every mutant, and once more on exit.
// Run from the worktree root: node reports/song-editor-focus-trap/mutate.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "src/song-editor.tsx";
const original = readFileSync(FILE, "utf8");
const restore = () => writeFileSync(FILE, original);
process.on("exit", restore);

const MUTANTS = [
  ["M1 no trap", "onKeyDown={trapTab}", "", ["2.", "4."]],
  ["M2 no open focus", "    if (!initial.waiting) dialogRef.current?.focus({ preventScroll: true });", "", ["1.", "4."]],
  ["M3 no More fallback", `: document.querySelector<HTMLElement>('.shell-header [aria-label="More"]');`, ": null;", ["3.", "4."]],
  ["M4 body counts as opener", "opener !== document.body && ", "", ["3."]],
  [
    "M5 open focus overrides a waiting paste",
    "    if (!initial.waiting) dialogRef.current?.focus({ preventScroll: true });",
    "    window.setTimeout(() => dialogRef.current?.focus({ preventScroll: true }));",
    ["1."],
  ],
  ["M6 ring round the editor", `style={{ outline: "none" }}`, "", ["4."]],
];

const lines = [];
for (const [name, from, to, expect] of MUTANTS) {
  if (!original.includes(from)) throw new Error(`${name}: anchor not found`);
  writeFileSync(FILE, original.replace(from, to));
  let out;
  try {
    out = execFileSync("npm", ["run", "check:song-editor-focus"], { encoding: "utf8", shell: true, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    out = String(error.stdout ?? "");
  } finally {
    restore();
  }
  const red = out
    .split("\n")
    .filter((line) => line.startsWith("FAIL "))
    .map((line) => line.slice(5, 7));
  const killed = expect.every((c) => red.includes(c));
  const line = `${name}: red ${red.join(" ") || "none"} (expected ${expect.join(" ")}) -> ${killed ? "KILLED" : "SURVIVED"}`;
  console.log(line);
  lines.push(line);
  for (const fail of out.split("\n").filter((l) => l.startsWith("FAIL "))) lines.push(`    ${fail.slice(0, 400)}`);
}
writeFileSync("reports/song-editor-focus-trap/mutate-results.txt", lines.join("\n") + "\n");
