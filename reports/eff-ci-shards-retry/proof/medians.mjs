import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [dir, repo, out] = process.argv.slice(2);
const samples = {}; const shardWall = []; let skipped = []; const runs = [];
for (const id of readdirSync(dir).sort()) {
  const f = join(dir, id, "summary.tsv"); if (!existsSync(f)) continue; runs.push(id);
  const per = {};
  for (const line of readFileSync(f, "utf8").split("\n").filter(Boolean)) {
    const [name, code, secs, att, shard] = line.split("\t");
    if (/^\d+s$/.test(secs)) per[shard] = (per[shard] ?? 0) + parseInt(secs);
    if (!name.startsWith("check:")) continue;
    if (code !== "0" || att !== "1") { skipped.push(`${id} ${name} exit ${code} attempts ${att} ${secs}`); continue; }
    (samples[name] ??= []).push(parseInt(secs));
  }
  shardWall.push([id, per]);
}
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const mod = await import(pathToFileURL(join(repo, "scripts", "ci-shard.mjs")).href);
const old = JSON.parse(readFileSync(join(repo, "scripts", "ci-check-seconds.json"), "utf8"));
const names = mod.checkNames();
const fresh = {}; const noSample = [];
for (const n of names) { if (samples[n]) fresh[n] = median(samples[n]); else { noSample.push(n); if (n in old) fresh[n] = old[n]; } }
const ordered = Object.fromEntries(Object.entries(fresh).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)));
writeFileSync(out, JSON.stringify(ordered, null, 0));
const score = (plan, table) => plan.map((s) => s.names.reduce((t, n) => t + (table[n] ?? mod.DEFAULT_SECONDS), 0));
const oldPlan = mod.plan(7, old), newPlan = mod.plan(7, fresh);
const fmt = (a) => `${a.join(" / ")} | max ${Math.max(...a)} | min ${Math.min(...a)} | spread ${Math.max(...a) - Math.min(...a)} | mean ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)}`;
console.log("runs", runs.length, runs.join(" "));
console.log("samples per check min/max", Math.min(...Object.values(samples).map((a) => a.length)), Math.max(...Object.values(samples).map((a) => a.length)));
console.log("skipped rows (not exit 0 on attempt 1):"); for (const s of skipped) console.log("  " + s);
console.log("checks with no sample:", noSample.join(" ") || "none");
console.log("table names not in package.json:", Object.keys(old).filter((n) => !names.includes(n)).join(" ") || "none");
console.log("BEFORE plan, old table (planner belief):", fmt(score(oldPlan, old)));
console.log("BEFORE plan, refreshed medians (expected):", fmt(score(oldPlan, fresh)));
console.log("AFTER plan, refreshed medians (expected):", fmt(score(newPlan, fresh)));
console.log("AFTER plan, old table:", fmt(score(newPlan, old)));
console.log("measured shard wall (sum of row seconds) per run:");
for (const [id, per] of shardWall) { const v = Object.keys(per).sort().map((k) => per[k]); console.log(`  ${id} ${fmt(v)}`); }
const changed = Object.keys(fresh).filter((n) => fresh[n] !== old[n]).map((n) => `${n} ${old[n]}->${fresh[n]} (n=${samples[n]?.length ?? 0})`);
console.log("changed entries:", changed.length); for (const c of changed) console.log("  " + c);
