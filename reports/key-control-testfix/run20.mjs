/**
 * The 20 proof runs: each check 5 times at normal speed and 5 times with CHECK_CPU_THROTTLE=4, one browser at a time.
 *   CHROME=... node reports/key-control-testfix/run20.mjs <log folder>
 * Stops at the first failure, since a failure means fix the cause and start the count again. Writes results.json when all 20 ran.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, openSync, closeSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const logs = process.argv[2];
if (!logs) throw new Error("give a log folder");
mkdirSync(logs, { recursive: true });
const results = [];
for (let run = 1; run <= 5; run += 1)
  for (const mode of ["throttled", "normal"])
    for (const check of ["check:a11y-bundle", "check:lyric-edit"]) {
      const log = openSync(`${logs}/${check.slice(6)}-${mode}-${run}.log`, "w");
      const env = { ...process.env, CHECK_CPU_THROTTLE: mode === "throttled" ? "4" : "" };
      delete env.CASE;
      const started = Date.now();
      const { status } = spawnSync(`npm run ${check}`, { cwd: root, shell: true, env, stdio: ["ignore", log, log] });
      closeSync(log);
      console.log(`${status === 0 ? "ok  " : "FAIL"} ${check} ${mode} ${run}: exit ${status}, ${Math.round((Date.now() - started) / 1000)} s`);
      if (status !== 0) process.exit(1);
      results.push({ check, mode, run, exit: status });
    }
const order = (r) => `${r.check} ${r.mode} ${r.run}`;
results.sort((a, b) => order(a).localeCompare(order(b)));
writeFileSync(`${root}reports/key-control-testfix/results.json`, `[\n${results.map((r) => `  ${JSON.stringify(r)}`).join(",\n")}\n]\n`);
