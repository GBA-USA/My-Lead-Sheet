import { pathToFileURL } from "node:url";
const m = await import(pathToFileURL(process.cwd() + "/scripts/ci-shard.mjs").href);
const old = JSON.parse((await import("node:fs")).readFileSync("scripts/ci-check-seconds.old.json", "utf8"));
const score = (p, t) => p.map((s) => s.names.reduce((a, n) => a + (t[n] ?? m.DEFAULT_SECONDS), 0));
for (const [label, p] of [["before", m.plan(7, old)], ["after", m.plan(7, m.SECONDS)]]) {
  for (const [w, t] of [["planner-believed", label === "before" ? old : m.SECONDS], ["refreshed", m.SECONDS]]) {
    const s = score(p, t); const mx = Math.max(...s), mn = Math.min(...s);
    console.log(`${label} scored ${w}: ${s.join(" / ")} max ${mx} min ${mn} spread ${mx - mn} mean ${(s.reduce((a, b) => a + b) / 7).toFixed(1)}`);
  }
}
