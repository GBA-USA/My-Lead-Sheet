// Bite proof for check:backup-periodic-pull: each mutant breaks one rule, runs the check, and must turn its named case red.
// Run from the worktree: node reports/backup-periodic-pull/mutate.mjs. Restores each file from memory.
// Name mutants to run only those: node reports/backup-periodic-pull/mutate.mjs M1 M8.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const TICK = 'setInterval(() => runBackup(document.visibilityState !== "visible"), BACKUP_EVERY_MS)';
const MUTANTS = [
  { id: "M1", file: "src/App.tsx", from: TICK, to: "setInterval(() => runBackup(true), BACKUP_EVERY_MS)", expect: "open and idle: another device's new song" },
  { id: "M2", file: "src/App.tsx", from: TICK, to: "setInterval(() => runBackup(), BACKUP_EVERY_MS)", expect: "hidden" },
  { id: "M3", file: "src/App.tsx", from: TICK, to: 'setInterval(() => document.visibilityState === "visible" && runBackup(), BACKUP_EVERY_MS)', expect: "hidden" },
  { id: "M4", file: "src/backup.ts", from: "if (localStorage.getItem(SESSION_ENDED_KEY) !== null) return", to: "if (false) return", expect: "session ended" },
  { id: "M5", file: "src/backup.ts", from: "if (!state) return running?.done", to: 'if (!state) void fetch("/api/backup", { method: "POST", body: JSON.stringify({ since: 0, changes: [] }) });\n  if (!state) return running?.done', expect: "signed out" },
  { id: "M6", file: "src/App.tsx", from: "runBackup(true, true)", to: "runBackup(true)", expect: "hide and pagehide" },
  { id: "M7", file: "src/App.tsx", from: "runBackup(true, true)", to: "runBackup(false, true)", expect: "hide and pagehide" },
  { id: "M8", file: "src/App.tsx", from: "setBackup(result);", to: "if (result.ok) setBackup(result);", expect: "no signal" },
  { id: "M9", file: "src/App.tsx", from: "if (result.signedOut) endSession();", to: "if (!result.ok) endSession();", expect: "server 503" },
];

let bad = 0;
const only = process.argv.slice(2);
for (const m of MUTANTS.filter(({ id }) => only.length === 0 || only.includes(id))) {
  const original = readFileSync(m.file, "utf8");
  if (original.split(m.from).length !== 2) throw new Error(`${m.id}: pattern not found exactly once in ${m.file}`);
  writeFileSync(m.file, original.replace(m.from, () => m.to));
  let out = "";
  try {
    out = execSync("npm run check:backup-periodic-pull", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    out = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  } finally {
    writeFileSync(m.file, original);
  }
  const red = out.split("\n").filter((line) => line.startsWith("FAIL")).map((line) => line.slice(5, 60));
  const bit = red.some((name) => name.startsWith(m.expect));
  if (!bit) bad += 1;
  console.log(`${m.id} ${bit ? "KILLED" : "SURVIVED"} expect "${m.expect}" red; red cases: ${JSON.stringify(red)}`);
}
console.log(bad ? `${bad} mutants survived` : "all mutants killed");
process.exit(bad ? 1 : 0);
