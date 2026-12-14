// Bite proof for check:gig-date-window: each mutant is one edit to the fixed code in a scratch copy of HEAD.
// Usage (from the worktree): node C:/Users/order/cooks/reports/gig-date-window/mutate.mjs <logDir> [name...]
// Prints, per mutant, the cases the check fails. A mutant the check does not catch prints SURVIVED.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const tree = process.cwd();
const logDir = process.argv[2];
const only = process.argv.slice(3);
const MUTANTS = [
  ["window-off-worker", "worker/room-gig.ts", 'if (value < FIRST_GIG_DATE || Date.parse(`${value}T00:00:00Z`) > last) throw new Refused("bad-date");', ""],
  ["calendar-off-worker", "worker/room-gig.ts", " || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value", ""],
  ["slack-two-days", "worker/room-gig.ts", "+ 86_400_000;", "+ 2 * 86_400_000;"],
  ["leap-refused-worker", "worker/room-gig.ts", "const last = Date.parse", 'if (value.endsWith("-02-29")) throw new Refused("bad-date");\n  const last = Date.parse'],
  ["first-1900-both", "src/gig-plan-model.ts", 'FIRST_GIG_DATE = "2000-01-01"', 'FIRST_GIG_DATE = "1900-01-01"'],
  ["window-off-form", "src/gig-plan-model.ts", 'if (draft.date < FIRST_GIG_DATE || draft.date > lastGigDate(today)) return "Pick a date within the next two years.";', ""],
  ["past-refused-form", "src/gig-plan-model.ts", "if (draft.date < FIRST_GIG_DATE ||", "if (draft.date < today ||"],
  ["form-one-day-over", "src/gig-plan-model.ts", "draft.date > lastGigDate(today)", "draft.date > lastGigDate(today).replace(/..$/, (d) => String(Number(d) + 1).padStart(2, \"0\"))"],
  ["max-gone", "src/gig-plan.tsx", "max={lastGigDate(today)}", "data-max={lastGigDate(today)}"],
];

mkdirSync(logDir, { recursive: true });
const results = [];
for (const [name, file, from, to] of MUTANTS) {
  if (only.length && !only.includes(name)) continue;
  const scratch = join(tmpdir(), "gdw-mut", name);
  if (!existsSync(scratch)) {
    mkdirSync(scratch, { recursive: true });
    execFileSync("sh", ["-c", `git archive HEAD | tar -x -C "${scratch.replaceAll("\\", "/")}"`], { cwd: tree });
    execFileSync("cmd", ["/c", "mklink", "/J", join(scratch, "node_modules"), join(tree, "node_modules")], { stdio: "ignore" });
  } else {
    execFileSync("sh", ["-c", `git show HEAD:${file} > "${join(scratch, file).replaceAll("\\", "/")}"`], { cwd: tree });
  }
  const path = join(scratch, file);
  const text = readFileSync(path, "utf8");
  const hits = text.split(from).length - 1;
  if (hits !== 1) {
    results.push(`${name}: pattern found ${hits} times in ${file}, not run`);
    continue;
  }
  writeFileSync(path, text.replace(from, to));
  const run = spawnSync("node", ["--experimental-strip-types", "scripts/check-gig-date-window.ts"], { cwd: scratch, encoding: "utf8", env: { ...process.env, SEED: "20261214" }, timeout: 900_000 });
  const out = `${run.stdout}\n${run.stderr}`;
  writeFileSync(join(logDir, `mutant-${name}.log`), out);
  const fails = out.split("\n").filter((line) => line.startsWith("FAIL ")).map((line) => line.slice(5, line.indexOf(":") > 0 ? line.indexOf(":") : 80));
  results.push(`${name} (${file}): exit ${run.status}; ${fails.length ? `KILLED by ${fails.length}: ${fails.join(" | ")}` : "SURVIVED"}`);
  console.log(results.at(-1));
}
writeFileSync(join(logDir, "mutants-summary.txt"), `${results.join("\n")}\n`);
