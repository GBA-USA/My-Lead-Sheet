// Writes scripts/zz-probe-lyric-edit.ts from scripts/check-lyric-edit.ts.
// mode "timing": logs every triggerSync wait (before/after at, ms waited, whether the old `at != null` exit fired at once)
//                and every L1 scrollTop poll.
// mode "fail":   timing plus two failure mutations: L1's swipe travels 0 px; Phone A goes offline before L13's
//                version sync, so its `at` never moves.
import { readFileSync, writeFileSync } from "node:fs";

const mode = process.argv[2];
const src = readFileSync("scripts/check-lyric-edit.ts", "utf8");
let out = src;
const swap = (from, to) => {
  const n = out.split(from).length - 1;
  if (n !== 1) throw new Error(`expected 1 match, got ${n}: ${from.slice(0, 80)}`);
  out = out.replace(from, to);
};
const nl = src.includes("\r\n") ? "\r\n" : "\n";

// timing: triggerSync
swap(
  "  const end = Date.now() + waitMs;" + nl + "  while (Date.now() < end) {" + nl + "    const state = await site.evaluate<{ at: number | null } | null>",
  "  const t0 = Date.now(); let oldExit = -1; let polls = 0;" + nl +
    "  const end = Date.now() + waitMs;" + nl + "  while (Date.now() < end) {" + nl + "    const state = await site.evaluate<{ at: number | null } | null>",
);
swap(
  "    if (state?.at != null && state.at !== before) break;",
  "    polls += 1; if (oldExit < 0 && state?.at != null) oldExit = Date.now() - t0;" + nl +
    "    if (state?.at != null && state.at !== before) { console.log(`PROBE triggerSync before=${before} after=${state.at} waited=${Date.now() - t0}ms oldExitAt=${oldExit}ms polls=${polls}`); break; }" + nl +
    "    if (Date.now() + 150 >= end) console.log(`PROBE triggerSync TIMEOUT before=${before} after=${state?.at} waited=${Date.now() - t0}ms oldExitAt=${oldExit}ms`);",
);
// timing: L1 poll
swap(
  "    if (top > before || Date.now() >= end) return top;",
  "    if (top > before || Date.now() >= end) { console.log(`PROBE L1 scrollTop ${before} -> ${top} after ${Date.now() - end + waitMs}ms`); return top; }",
);

if (mode === "fail") {
  // L1: the swipe never scrolls
  swap(
    "    await touchSwipe(siteA, 180, 500, -30);" + nl + "    const afterScroll = await scrollTopAfterSwipe(siteA, beforeScroll);",
    "    await touchSwipe(siteA, 180, 500, 0);" + nl + "    const afterScroll = await scrollTopAfterSwipe(siteA, beforeScroll);",
  );
  // L13: Phone A offline before its version sync, so that sync never lands and `at` never moves
  swap(
    "      selected: 0," + nl + "    }))})`);" + nl + "    await triggerSync(siteA);" + nl + nl + "    // Phone B (before pulling A's version)",
    "      selected: 0," + nl + "    }))})`);" + nl +
      "    await siteA.send(\"Network.emulateNetworkConditions\", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });" + nl +
      "    await triggerSync(siteA);" + nl + nl + "    // Phone B (before pulling A's version)",
  );
} else if (mode !== "timing") throw new Error("mode: timing | fail");

writeFileSync("scripts/zz-probe-lyric-edit.ts", out);
console.log(`wrote scripts/zz-probe-lyric-edit.ts (${mode})`);
