// Bite proof for check:backup-on-hide: each mutant undoes one part of the fix, runs the check, and must turn its named case red.
// Run from the worktree: node reports/backup-flush-on-hide/mutate.mjs. Restores each file from memory.
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MUTANTS = [
  { id: "M1", file: "src/backup.ts", from: 'keepalive: new TextEncoder().encode(String(init.body ?? "")).length < KEEPALIVE_BYTES', to: "keepalive: true", expect: "over 64 KB" },
  { id: "M2", file: "src/App.tsx", from: 'window.addEventListener("pagehide", onTurn, { signal: stop.signal });', to: "", expect: "pagehide" },
  { id: "M3", file: "src/App.tsx", from: "runBackup(true, true)", to: "runBackup(false, true)", expect: "two hides" },
  { id: "M4", file: "src/backup.ts", from: "keepalive ? sendKeepalive : undefined", to: "undefined", expect: "save then hide" },
  { id: "M5", file: "src/App.tsx", from: 'event.type === "visibilitychange" && document.visibilityState === "visible" ? runBackup() : runBackup(true, true)', to: 'event.type === "visibilitychange" && document.visibilityState === "visible" ? runBackup() : event.type === "pagehide" && runBackup(true, true)', expect: "offline" },
  { id: "M6", file: "src/backup.ts", from: "running.account === state.account && !keepalive ? running.done", to: "running.account === state.account ? running.done", expect: "slow network" },
];
const only = process.argv.slice(2);
if (only.length) MUTANTS.splice(0, MUTANTS.length, ...MUTANTS.filter((m) => only.includes(m.id)));

let bad = 0;
for (const m of MUTANTS) {
  const original = readFileSync(m.file, "utf8");
  if (original.split(m.from).length !== 2) throw new Error(`${m.id}: pattern not found exactly once in ${m.file}`);
  writeFileSync(m.file, original.replace(m.from, m.to));
  let out = "";
  try {
    out = execSync("npm run check:backup-on-hide", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    out = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  } finally {
    writeFileSync(m.file, original);
  }
  const red = out.split("\n").filter((line) => line.startsWith("FAIL")).map((line) => line.slice(5, line.indexOf(":")));
  const bit = red.includes(m.expect);
  if (!bit) bad += 1;
  console.log(`${m.id} ${bit ? "KILLED" : "SURVIVED"} expect "${m.expect}" red; red cases: ${JSON.stringify(red)}`);
}
console.log(bad ? `${bad} mutants survived` : "all mutants killed");
process.exit(bad ? 1 : 0);
