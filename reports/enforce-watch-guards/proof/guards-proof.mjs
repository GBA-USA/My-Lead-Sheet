// Proof for the three guard rows at the end of scripts/check-one-copy.ts (reports/enforce-watch-guards/REPORT.md).
// Usage: node reports/enforce-watch-guards/proof/guards-proof.mjs
// Works on one temp copy of the worktree's src, worker, functions, scripts and package.json, never on the worktree itself.
// It plants one hit per row, runs the check, and takes the hit out again. Exits 1 if any expectation fails.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const copy = mkdtempSync(join(tmpdir(), "guards-proof-"));
for (const name of ["src", "worker", "functions", "scripts", "package.json"]) cpSync(join(repo, name), join(copy, name), { recursive: true });

let bad = 0;
const expect = (ok, message) => {
  if (!ok) bad += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const run = (label, env = {}) => {
  const out = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-one-copy.ts"], {
    cwd: copy,
    env: { ...process.env, ONE_COPY_WATCH: "", IMPORT_WALL_WATCH: "", ...env },
    encoding: "utf8",
  });
  const lines = `${out.stdout}${out.stderr}`.split(/\r?\n/).filter(Boolean);
  const shown = lines.filter((line) => /^(WATCH|FAIL|skip)|failed$|all passed$/.test(line)).map((line) => line.replace(/\. Fix: .*/, ""));
  console.log(`--- ${label}: exit ${out.status}`);
  for (const line of shown) console.log(`    | ${line}`);
  return { status: out.status, fails: lines.filter((line) => line.startsWith("FAIL ")) };
};

/** Each plant is a line added to a file the app already reaches, or a new check script, so only the named row reacts. */
const PLANTS = [
  { row: "W1", file: "src/data-kinds.ts", add: "export const planted = import.meta.env.VITE_PLANTED;\n", says: "import.meta.env" },
  { row: "W2", file: "scripts/check-planted.ts", add: "console.log(1);\n", says: "scripts/check-planted.ts:1" },
  { row: "import wall", file: "src/data-kinds.ts", add: 'export type { TrafficKind } from "../worker/usage-limits";\n', says: "src-imports-worker" },
];
const planted = (plants, body) => {
  const before = plants.map(({ file, add }) => {
    const old = existsSync(join(copy, file)) ? readFileSync(join(copy, file), "utf8") : null;
    writeFileSync(join(copy, file), `${old ?? ""}${old && !old.endsWith("\n") ? "\n" : ""}${add}`);
    return [file, old];
  });
  try {
    body();
  } finally {
    for (const [file, old] of before.reverse()) {
      if (old === null) rmSync(join(copy, file));
      else writeFileSync(join(copy, file), old);
    }
  }
};

try {
  const clean = run("clean copy");
  expect(clean.status === 0 && clean.fails.length === 0, "a clean copy exits 0 with no FAIL");

  for (const plant of PLANTS) {
    planted([plant], () => {
      const hit = run(`${plant.row} planted in ${plant.file}`);
      expect(hit.status === 1, `${plant.row}: the planted hit exits 1`);
      expect(hit.fails.length === 1 && hit.fails[0].includes(plant.says) && hit.fails[0].includes(plant.file), `${plant.row}: one FAIL, and it names the row and ${plant.file}`);
    });
    const after = run(`${plant.row} plant removed`);
    expect(after.status === 0 && after.fails.length === 0, `${plant.row}: exit 0 and no FAIL once the plant is gone`);
  }

  const [w1, w2, wall] = PLANTS;
  planted([w1, w2], () => {
    expect(run("W1 and W2 planted, ONE_COPY_WATCH=0", { ONE_COPY_WATCH: "0" }).status === 0, "ONE_COPY_WATCH=0 skips W1 and W2");
    expect(run("W1 and W2 planted, IMPORT_WALL_WATCH=0", { IMPORT_WALL_WATCH: "0" }).fails.length === 2, "IMPORT_WALL_WATCH=0 leaves W1 and W2 on");
  });
  planted([wall], () => {
    expect(run("wall planted, IMPORT_WALL_WATCH=0", { IMPORT_WALL_WATCH: "0" }).status === 0, "IMPORT_WALL_WATCH=0 skips the import wall");
  });
} finally {
  rmSync(copy, { recursive: true, force: true });
}
console.log(bad ? `${bad} expectations failed` : "all expectations met");
process.exit(bad ? 1 : 0);
