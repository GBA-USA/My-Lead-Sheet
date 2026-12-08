// Mutation table for the capsFor fallback. Run from the worktree root: node reports/eff-codes-flake/proof/mutate-capsfor.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { execSync, spawnSync } from "node:child_process";
const caps = "worker/usage-limits.ts";
const api = "scripts/check-api.ts";
const line = "  if (!Number.isInteger(accountBackups) || accountBackups <= 0) return CAPS;";
const M1 = "  if (!Number.isInteger(accountBackups) || accountBackups <= 0) return { ...CAPS, backup: { ...CAPS.backup, account: 1000 } };";
const muts = [
  ["M1 fallback gives account backup cap 1000", { [caps]: [line, M1] }],
  ["M2 drop Number.isInteger", { [caps]: [line, "  if (accountBackups <= 0) return CAPS;"] }],
  ["M3 drop <= 0", { [caps]: [line, "  if (!Number.isInteger(accountBackups)) return CAPS;"] }],
  ["M4 = M1 with the pure capsFor asserts removed (Worker line alone)", {
    [caps]: [line, M1],
    [api]: [/  assert\.deepEqual\(capsFor\(\{\}\)[\s\S]*?replaces only the account backup cap"\);\r?\n/, ""],
  }],
];
const rows = [];
for (const [name, edits] of muts) {
  for (const [file, [from, to]] of Object.entries(edits)) {
    const text = readFileSync(file, "utf8");
    const next = text.replace(from, to);
    if (next === text) throw new Error(`${name}: pattern not found in ${file}`);
    writeFileSync(file, next);
  }
  const run = spawnSync("npm", ["run", "check:api"], { encoding: "utf8", shell: true });
  const out = `${run.stdout}\n${run.stderr}`;
  const why = (out.match(/AssertionError[^\n]*/) || ["(no assertion line)"])[0];
  rows.push(`${name}: exit=${run.status} ${run.status === 1 ? "RED" : "SURVIVED"} | ${why}`);
  execSync(`git checkout -- ${Object.keys(edits).join(" ")}`);
}
console.log(rows.join("\n"));
console.log(`git status: ${execSync("git status --short").toString().trim() || "clean"}`);
