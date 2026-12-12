// Writes scripts/zz-probe-lyric-edit.ts from a copy of check-lyric-edit.ts.
//   node make-probe.mjs <mode> [source file, default scripts/check-lyric-edit.ts]
// mode "timing": logs every triggerSync wait (before/after at, ms waited, whether the old `at != null` exit fired at once)
//                and every L1 scrollTop poll. Head only.
// mode "fail":   timing plus two failure mutations: L1's swipe travels 0 px; Phone A goes offline before L13's
//                version sync, so its `at` never moves. Head only.
// mode "stress": the CI conditions, on base or head: a 20x CPU throttle on Phone A around L1's swipe, and 1000 ms
//                network latency on both phones for all of L13. No other change.
import { readFileSync, writeFileSync } from "node:fs";

const mode = process.argv[2];
const src = readFileSync(process.argv[3] ?? "scripts/check-lyric-edit.ts", "utf8");
let out = src;
const swap = (from, to) => {
  const n = out.split(from).length - 1;
  if (n !== 1) throw new Error(`expected 1 match, got ${n}: ${from.slice(0, 80)}`);
  out = out.replace(from, to);
};
const nl = src.includes("\r\n") ? "\r\n" : "\n";

if (mode === "timing" || mode === "fail" || mode === "stress-timing") {
  swap(
    "  const end = Date.now() + (before == null ? waitMs : movedMs);" + nl + "  while (Date.now() < end) {",
    "  const t0 = Date.now(); let oldExit = -1; let polls = 0;" + nl +
      "  const end = Date.now() + (before == null ? waitMs : movedMs);" + nl + "  while (Date.now() < end) {",
  );
  swap(
    "    if (state?.at != null && state.at !== before) break;",
    "    polls += 1; if (oldExit < 0 && state?.at != null) oldExit = Date.now() - t0;" + nl +
      "    if (state?.at != null && state.at !== before) { console.log(`PROBE triggerSync t0=${t0 % 1000000} before=${before} after=${state.at} waited=${Date.now() - t0}ms oldExitAt=${oldExit}ms polls=${polls}`); break; }" + nl +
      "    if (Date.now() + 150 >= end) console.log(`PROBE triggerSync TIMEOUT t0=${t0 % 1000000} before=${before} after=${state?.at} waited=${Date.now() - t0}ms oldExitAt=${oldExit}ms`);",
  );
  swap(
    "    if (top > before || Date.now() >= end) return top;",
    "    if (top > before || Date.now() >= end) { console.log(`PROBE L1 scrollTop ${before} -> ${top} after ${Date.now() - end + waitMs}ms`); return top; }",
  );
}

if (mode === "fail") {
  swap(
    "    await touchSwipe(siteA, 180, 500, -30);" + nl + "    const afterScroll = await scrollTopAfterSwipe(siteA, beforeScroll);",
    "    await touchSwipe(siteA, 180, 500, 0);" + nl + "    const afterScroll = await scrollTopAfterSwipe(siteA, beforeScroll);",
  );
  swap(
    "      selected: 0," + nl + "    }))})`);" + nl + "    await triggerSync(siteA);" + nl + nl + "    // Phone B (before pulling A's version)",
    "      selected: 0," + nl + "    }))})`);" + nl +
      "    await siteA.send(\"Network.emulateNetworkConditions\", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });" + nl +
      "    await triggerSync(siteA);" + nl + nl + "    // Phone B (before pulling A's version)",
  );
} else if (mode === "stress" || mode === "stress-timing") {
  // L1: throttle Phone A's CPU for the swipe and its read; back to normal before the double-tap part
  swap(
    "    await touchSwipe(siteA, 180, 500, -30);" + nl + "    const afterScroll",
    "    await siteA.send(\"Emulation.setCPUThrottlingRate\", { rate: 20 });" + nl +
      "    await touchSwipe(siteA, 180, 500, -30);" + nl + "    const afterScroll",
  );
  swap(
    "    // Double-tap on 's' of silver opens one focused input",
    "    await siteA.send(\"Emulation.setCPUThrottlingRate\", { rate: 1 });" + nl + "    // Double-tap on 's' of silver opens one focused input",
  );
  // L13: 1000 ms latency on both phones for the whole case
  const slow = (s) => `    await ${s}.send("Network.emulateNetworkConditions", { offline: false, latency: ${process.env.LAT ?? 1000}, downloadThroughput: -1, uploadThroughput: -1 });`;
  swap(
    "    const mergeUser = await passwordPlayer(base, origin, \"Casey Bass\", \"caseybass\");",
    "    const mergeUser = await passwordPlayer(base, origin, \"Casey Bass\", \"caseybass\");" + nl + slow("siteA") + nl + slow("siteB"),
  );
  if (mode === "stress-timing") {
    // log every /api/backup call (status, ms, changes sent, reply rows/rev/reason) per phone, across navigations
    const hook = String.raw`(() => { const f = window.fetch; const log = (s) => { const a = JSON.parse(sessionStorage.getItem("__bk") ?? "[]"); a.push(s); sessionStorage.setItem("__bk", JSON.stringify(a)); }; window.fetch = async (input, init) => { const url = String(input && input.url ? input.url : input); if (!url.includes("/api/backup")) return f(input, init); const t0 = Date.now(); let n = -1; let keys = ""; try { const b = JSON.parse(init.body); n = b.changes.length; keys = b.changes.filter((c) => c.key.includes("ersion")).map((c) => c.key + "@" + c.base).join(","); } catch {} try { const r = await f(input, init); let info = ""; try { const j = await r.clone().json(); info = "rows=" + (j.rows ? j.rows.length : "?") + " rev=" + j.rev + (j.reason ? " reason=" + j.reason : "") + " vrows=" + (j.rows || []).filter((x) => x.key.includes("ersion")).map((x) => x.key + "@" + x.rev).join(","); } catch {} log((t0 % 1000000) + " " + r.status + " " + (Date.now() - t0) + "ms sent=" + n + " [" + keys + "] " + info); return r; } catch (e) { log((t0 % 1000000) + " ERR " + e); throw e; } }; })()`;
    const inject = (s) => `    await ${s}.send("Page.addScriptToEvaluateOnNewDocument", { source: ${JSON.stringify(hook)} });`;
    swap(
      slow("siteA") + nl + slow("siteB"),
      slow("siteA") + nl + slow("siteB") + nl + inject("siteA") + nl + inject("siteB"),
    );
    swap(
      "    for (const [label, site, page] of [[\"Phone A\", siteA, pageA], [\"Phone B\", siteB, pageB]] as const) {",
      "    for (const [l, s] of [[\"A\", siteA], [\"B\", siteB]] as const) console.log(`PROBE fetchlog ${l}: ${await s.evaluate<string>(`sessionStorage.getItem(\"__bk\") ?? \"[]\"`)}`);" + nl +
        "    for (const [label, site, page] of [[\"Phone A\", siteA, pageA], [\"Phone B\", siteB, pageB]] as const) {",
    );
  }
} else if (mode !== "timing") throw new Error("mode: timing | fail | stress | stress-timing");

writeFileSync("scripts/zz-probe-lyric-edit.ts", out);
console.log(`wrote scripts/zz-probe-lyric-edit.ts (${mode}, from ${process.argv[3] ?? "head"})`);
