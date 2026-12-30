/**
 * Runs scripts/check-stage.ts with another src/stage-bar.tsx, in memory. No file in the tree changes, so two can run at once.
 *   node reports/slow-screen-note/proof/variant.mjs base        the stage bar before this branch
 *   node reports/slow-screen-note/proof/variant.mjs <mutant>    this branch's stage bar with one edit, see MUTANTS
 *   node reports/slow-screen-note/proof/variant.mjs head
 * FRAMES=1 runs one added case that measures the leader's idle frames. CHECK_STAGE_ONLY picks cases, as in the check.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const BASE = "1ce91328";
const MUTANTS = {
  "no-hold": ["const SLOW_HOLD_MS = 5_000;", "const SLOW_HOLD_MS = 0;"],
  "limit-20": ["const SLOW_FRAME_MS = 25;", "const SLOW_FRAME_MS = 20;"],
  "clear-at-once": ["if (was.since === null) return", "if (was.shown) return { shown: false, since: null };\n  if (was.since === null) return"],
  "stretches-add-up": ["return was.since === null ? was : { shown: slow, since: null };", "return was;"],
  "background-counts": ["counted);", "t);"],
  "stalls-count": ["if (last >= 0 && t - last <= STALL_MS)", "if (last >= 0)"],
  "old-words": ['"Screen is running slow · battery saver can cause this"', '"Turn off Low Power Mode for tight timing"'],
  "no-second-line": ['style={words === SLOW_SCREEN && !pending ? { whiteSpace: "normal", textWrap: "balance" } : undefined}', ""],
  "wraps-beside-chip": ["words === SLOW_SCREEN && !pending", "words === SLOW_SCREEN"],
  "slow-note-first": ["note.current?.words ?? (leading && !view.signal ? NOT_REACHING : slow ? SLOW_SCREEN : null)", "slow ? SLOW_SCREEN : note.current?.words ?? (leading && !view.signal ? NOT_REACHING : null)"],
};

const swap = (source, from, to) => {
  if (source.split(from).length !== 2) throw new Error(`not in the source exactly once: ${from}`);
  return source.replace(from, () => to);
};

const which = process.argv[2];
const head = readFileSync(join(root, "src", "stage-bar.tsx"), "utf8").replaceAll("\r\n", "\n");
let stageBar = head;
if (which === "base") stageBar = execFileSync("git", ["show", `${BASE}:src/stage-bar.tsx`], { cwd: root, encoding: "utf8" });
else if (which !== "head") stageBar = swap(head, ...MUTANTS[which]);

globalThis.__stageBar = {
  name: "stage-bar-variant",
  setup: (b) => b.onLoad({ filter: /[\\/]src[\\/]stage-bar\.tsx$/ }, () => ({ contents: stageBar, loader: "tsx", resolveDir: join(root, "src") })),
};

const FRAMES = `
  cases.length = 0;
  it("idle frames", async () => {
    await asLeader({ follower: false });
    await settle(evaluate, "[data-stage-bar]");
    const gap = await page(\`new Promise((done) => { const gaps = []; let last = -1; const tick = (t) => { if (last >= 0) gaps.push(t - last); last = t; if (gaps.length < 300) requestAnimationFrame(tick); else done(gaps.sort((a, b) => a - b)[150]); }; requestAnimationFrame(tick); })\`);
    await asLeader({ follower: false, heldFrames: true });
    const ms = await page(\`(async () => { await window.__replay([[16.7, 500]]); const start = performance.now(); await window.__replay([[16.7, 4000]]); return (performance.now() - start) / 4000; })()\`);
    console.log("FRAMES " + JSON.stringify({ medianGapMs: gap, workPerFrameMs: ms }));
  });
`;

const check = pathToFileURL(join(root, "scripts", "check-stage.ts")).href;
registerHooks({
  load(url, context, next) {
    const loaded = next(url, context);
    if (url !== check) return loaded;
    let source = String(loaded.source).replaceAll("\r\n", "\n");
    source = swap(source, "plugins: [wrapLive]", "plugins: [globalThis.__stageBar, wrapLive]");
    if (process.env.FRAMES) source = swap(source, "  // CHECK_STAGE_ONLY=<words>", `${FRAMES}\n  // CHECK_STAGE_ONLY=<words>`);
    return { ...loaded, source };
  },
});
console.log(`stage-bar.tsx: ${which}`);
await import(check);
