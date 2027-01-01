/**
 * Breaks the app, or P8c's own hold, one way at a time in a scratch tree and runs P8c and P8i. Each must go red.
 *   node reports/p8c-int-fix/proof/mutants.mjs <scratch tree> [M1]
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const tree = process.argv[2];
const APP = "src/guest-phone.ts";
const CHECK = "scripts/check-setlist-guest-phone.ts";
const MUTANTS = [
  ["M1 no answer in 4 s counts as the end", APP, "if (!(error instanceof ApiError) || error.status < 400", 'if (error instanceof ApiError && error.reason === "timed-out") return "over";\n    if (!(error instanceof ApiError) || error.status < 400'],
  ["M2 the phone does not save that the set is over", APP, "...(setOver ? { setOver } : {}), ", ""],
  ["M3 the answer is not held", CHECK, "await new Promise((go) => { window.__letAnswer = go; }); return reply; }; })()`);", "window.__letAnswer = () => {}; return reply; }; })()`);"],
  ["M4 the reopened page shows sign-in while the answer is out", "src/App.tsx", "required && guest.me === null && guestPass === null", "required && (guest.me === null || window.location.search === \"?slow\") && guestPass === null"],
];
let missed = 0;
const only = process.argv[3];
for (const [name, file, old, next] of MUTANTS) {
  if (only && !name.startsWith(only)) continue;
  const path = join(tree, file);
  const text = readFileSync(path, "utf8");
  if (text.split(old).length !== 2) throw new Error(`${name}: not there exactly once`);
  writeFileSync(path, text.replace(old, () => next));
  const run = spawnSync("npm run check:setlist-guest-phone", { cwd: tree, shell: true, encoding: "utf8", env: { ...process.env, SETLIST_PHONE_ONLY: "P8c,P8i" } });
  writeFileSync(path, text);
  if (run.status === 0) missed += 1;
  console.log(`${name}: exit ${run.status} ${run.status ? "caught" : "MISSED"}\n${run.stdout.split("\n").filter((line) => /^(ok|FAIL) /.test(line)).map((line) => `    ${line.slice(0, 330)}`).join("\n")}`);
}
process.exit(missed ? 1 : 0);
