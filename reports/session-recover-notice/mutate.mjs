// Bite proof: each mutant breaks one rule of the useAccount retry; the named case of check:session-recover (fake-dom
// part) must go red on it. src/account.tsx is restored byte for byte after every mutant and at the end.
// Run from the repo root: node reports/session-recover-notice/mutate.mjs > reports/session-recover-notice/mutate-results.txt
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "src/account.tsx";
const original = readFileSync(FILE, "utf8");
const MUTANTS = [
  ["M1 no cap (RETRIES 3 -> 99)", "const RETRIES = 3;", "const RETRIES = 99;", "still offline"],
  ["M2 no one-at-a-time (drop `if (out) return`)", "      if (out) return;\n", "", "still offline"],
  ["M3 a retry 401 ignored", "if (!live() || !(error instanceof ApiError && error.status === 401)) return;", "return;", "retry 401"],
  ["M4 late replies kept (live always true)", "const live = () => !cut.signal.aborted && stillOpen();", "const live = () => true;", "late reply"],
  ["M5 no online listener", 'addEventListener("online", retry);\n', "", "online restores"],
  ["M6 a hidden screen retries too", 'if (event.type === "visibilitychange" && document.visibilityState !== "visible") return;', "", "online restores"],
  ["M7 a retry turns checking on", "      tries += 1;\n", "      tries += 1;\n      setChecking(true);\n", "online restores"],
];

let bad = 0;
try {
  for (const [name, from, to, want] of MUTANTS) {
    const text = original.replace(/\r\n/g, "\n");
    if (!text.includes(from)) {
      console.log(`SKIP ${name}: pattern not found`);
      bad += 1;
      continue;
    }
    writeFileSync(FILE, text.replace(from, to));
    const run = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-session-recover.ts"], {
      env: { ...process.env, SESSION_RECOVER_PART: "node" },
      encoding: "utf8",
    });
    const fails = run.stdout.split("\n").filter((line) => line.startsWith("FAIL ")).map((line) => line.slice(5).split(":")[0]);
    const killed = fails.includes(want);
    if (!killed) bad += 1;
    console.log(`${killed ? "KILLED" : "SURVIVED"} ${name}: exit=${run.status}; red cases: ${fails.join(" | ") || "none"}; wanted red: ${want}`);
  }
} finally {
  writeFileSync(FILE, original);
}
console.log(readFileSync(FILE, "utf8") === original ? "restored src/account.tsx" : "RESTORE FAILED");
process.exit(bad ? 1 : 0);
