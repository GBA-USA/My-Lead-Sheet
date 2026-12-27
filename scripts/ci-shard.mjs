import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SHARDS = 7;
export const DEFAULT_SECONDS = 60;

// Median seconds per check, first-try green rows only, from the deep-summary artifacts of the 11 green Deep verify runs
// of Dec 7 2026 (47844724511, 47847074586, 47850451390, 47854645533, 47855341908, 47858860565, 47860134775, 47864043275,
// 47873787078, 47885603297, 47899351720; cook/eff-ci-shards-retry). check:styles-text (new after that window) is the median
// of its 6 first-try green rows in Deep verify runs 47933034170 to 47962861412 (cook/refactor-styles-*). The same numbers as scripts/ci-check-seconds.json
// (check:ci-shard keeps the two equal). Largest first. A check with no entry is planned at DEFAULT_SECONDS; the merge
// step summary lists those with their measured time.
export const SECONDS = {
  "check:learn": 323, "check:gig-corners": 294, "check:guest": 223, "check:save-on-exit": 223,
  "check:gig-check-in": 200, "check:update-now": 175, "check:learn-songs": 167, "check:links": 166,
  "check:metronome-start": 165, "check:ux-collapse-everywhere": 156, "check:p4-pins": 148,
  "check:ux-theme-sweep": 146, "check:headless-driver": 135, "check:song-paste": 122, "check:metronome-icon": 116,
  "check:mirror": 116, "check:setlist-builder": 115, "check:stage": 111, "check:save-model": 107,
  "check:song-text-size": 102, "check:ux-band-status": 93, "check:ux-sheet-controls-save": 92, "check:heard": 90,
  "check:ux-gig-view": 89, "check:ux-layout-fix": 87, "check:lyric-edit": 73, "check:settings-panel": 72,
  "check:ux-metronome-sheet": 72, "check:leader-drawer": 65, "check:song-info": 65, "check:ux-invite-links": 63,
  "check:chord-edit": 61, "check:join-links": 59, "check:bands": 54, "check:text-default": 54, "check:new-song": 52,
  "check:look-ahead": 47, "check:ux-band-page": 47, "check:gig-plan-record": 46, "check:ux-chords-only": 42,
  "check:learn-words": 39, "check:song-search": 39, "check:version-pill": 39, "check:offline": 38,
  "check:song-import": 38, "check:ux-shell-settings": 37, "check:sync-rating": 35, "check:chat": 32,
  "check:setlist-code": 31, "check:password": 30, "check:unsaved-edit-guard": 29, "check:fanout": 25,
  "check:song-notes": 24, "check:library-consistency": 23, "check:search": 22, "check:ux-plan-gig-route": 22,
  "check:ux-chat-rooms": 21, "check:lint-watch": 20, "check:phone-layout": 19, "check:routes": 19,
  "check:chordpro-phone": 18, "check:friends": 18, "check:gig-plan": 18, "check:gig-songs": 18, "check:view-pill": 18,
  "check:chat-songs": 17, "check:headless-edit": 17, "check:auth": 16, "check:ux-theme-tokens": 15,
  "check:band-library": 14, "check:band-song-dupes": 14, "check:headless-text-size": 14, "check:e2e-walks": 13,
  "check:headers": 13, "check:learned": 13, "check:chords": 12, "check:time": 12, "check:backup": 11,
  "check:band-status": 11, "check:build-once": 11, "check:chordpro-worker": 11, "check:list-rows": 11,
  "check:send-song": 11, "check:song-start": 11, "check:ux-preview-entry": 11, "check:band-chart-room": 10,
  "check:band-move": 10, "check:bar": 10, "check:band-settings": 9, "check:codes": 9, "check:ux-passkey-msg-fix": 9,
  "check:sheet-keyboard-resize": 8, "check:edit-cleanup": 7, "check:google": 7, "check:sheet-double-tap": 7,
  "check:teach-screen": 7, "check:settle": 6, "check:account": 5, "check:learn-file": 5, "check:plan-docs": 5,
  "check:privacy": 5, "check:sql-audit": 5, "check:api": 3, "check:beat-red": 3, "check:scroll-sync": 3,
  "check:p5-cleanup": 2, "check:styles-text": 2, "check:ux-datamuse-fix": 2, "check:bpm": 1, "check:check-names": 1, "check:fit": 1,
  "check:legal-audit": 1, "check:music": 1, "check:portable": 1, "check:screens": 1, "check:storage": 1,
  "check:teach": 1, "check:chordpro": 0, "check:ci-deep": 0, "check:ci-shard": 0, "check:data": 0,
  "check:deep-verify-reuse": 0, "check:file-urls": 0, "check:gig": 0, "check:learn-local": 0, "check:metronome": 0,
  "check:one-copy": 0, "check:personal-settings": 0, "check:share": 0, "check:stage-selectors": 0,
  "check:update-now-model": 0, "check:ux-settings-only-old-build": 0,
  "check:windows-safe": 0,
};

// Off switch: VERIFY_SHARD_SECONDS=old plans with the table this one replaced, kept as scripts/ci-check-seconds.old.json.
export const OLD_SECONDS_FILE = join(root, "scripts", "ci-check-seconds.old.json");
export const activeSeconds = () =>
  process.env.VERIFY_SHARD_SECONDS === "old" ? JSON.parse(readFileSync(OLD_SECONDS_FILE, "utf8")) : SECONDS;

const BOX_ONLY = {};

export const checkNames = () =>
  Object.keys(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts).filter((k) => k.startsWith("check:") && !(k in BOX_ONLY));

export function plan(n, table = activeSeconds()) {
  const seconds = (name) => table[name] ?? DEFAULT_SECONDS;
  const shards = Array.from({ length: n }, (_, i) => ({ shard: i + 1, names: [], seconds: 0 }));
  const order = checkNames().sort((a, b) => seconds(b) - seconds(a) || (a < b ? -1 : 1));
  for (const name of order) {
    const lightest = shards.reduce((best, s) => (s.seconds < best.seconds ? s : best));
    lightest.names.push(name);
    lightest.seconds += seconds(name);
  }
  return shards;
}

function unrecordedLine(rows) {
  const table = activeSeconds();
  const unrecorded = rows.filter((r) => r[0].startsWith("check:") && !(r[0] in table));
  if (!unrecorded.length) return "Checks with no recorded time: none.";
  return `**Checks with no recorded time** (planned at ${DEFAULT_SECONDS} s; add them to SECONDS in scripts/ci-shard.mjs and scripts/ci-check-seconds.json): ${unrecorded.map((r) => `${r[0]} ${r[2]}`).join(", ")}`;
}

function merge(dir, out, n) {
  const planned = new Map(plan(n).flatMap((s) => s.names.map((name) => [name, s.shard])));
  const rows = [];
  const dirs = existsSync(dir) ? readdirSync(dir).filter((d) => /^summary-\d+$/.test(d)) : [];
  for (const d of dirs.sort((a, b) => Number(a.slice(8)) - Number(b.slice(8)))) {
    const file = join(dir, d, "summary.tsv");
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) rows.push([...line.split("\t").slice(0, 4), d.slice(8)]);
  }
  const reported = new Set(rows.map((r) => r[0]));
  for (const [name, shard] of planned) if (!reported.has(name)) rows.push([name, "missing", "-", "0", String(shard)]);
  writeFileSync(out, rows.map((r) => r.join("\t") + "\n").join(""));

  const bad = rows.filter((r) => r[1] !== "0");
  const shardSeconds = new Map();
  for (const r of rows) if (/^\d+s$/.test(r[2])) shardSeconds.set(r[4], (shardSeconds.get(r[4]) ?? 0) + Number.parseInt(r[2]));
  const lines = [
    `| shard | seconds |`, `|---|---|`, ...[...shardSeconds].map(([s, t]) => `| ${s} | ${t} |`), "",
    unrecordedLine(rows),
    "",
    bad.length ? `**${bad.length} failed:** ${bad.map((r) => `${r[0]} (${r[1]}, shard ${r[4]})`).join(", ")}` : `All ${planned.size} checks passed.`,
  ];
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  for (const r of bad) console.log(`FAIL ${r[0]} ${r[1] === "missing" ? "never reported" : `exit ${r[1]} after ${r[3]} attempt(s)`} (shard ${r[4]})`);
  console.log(bad.length ? `merge: ${bad.length} of ${rows.length} rows failed` : `merge: build and all ${planned.size} checks passed in ${shardSeconds.size} shards`);
  return bad.length ? 1 : 0;
}

// The command line runs only as the main script; scripts/check-ci-shard.ts imports plan and SECONDS.
const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
};

if (isMain()) {
  const [cmd, a, b, c] = process.argv.slice(2);
  if (cmd === "plan" && Number(a) > 0) {
    const shards = plan(Number(a));
    if (process.env.VERIFY_SHARD_SECONDS === "old") console.error(`VERIFY_SHARD_SECONDS=old: planning with ${OLD_SECONDS_FILE}`);
    for (const [name, why] of Object.entries(BOX_ONLY)) console.error(`box-only ${name}: ${why}`);
    for (const s of shards) console.error(`shard ${s.shard}: ${s.names.length} checks, about ${s.seconds} s: ${s.names.join(" ")}`);
    console.log(JSON.stringify(shards.map((s) => ({ shard: s.shard, names: s.names.join(" ") }))));
  } else if (cmd === "merge" && a && b) {
    process.exit(merge(a, b, Number(c ?? SHARDS)));
  } else {
    console.error("usage: ci-shard.mjs plan <shards> | merge <shard-summaries-dir> <out.tsv> [shards]");
    process.exit(2);
  }
}
