import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SHARDS = 7;
export const DEFAULT_SECONDS = 60;

// Median seconds per check, green rows only, from the deep-summary artifacts of 9 Deep verify runs
// of Dec 29-30 2026 (52654855675, 52654865793, 52649652296, 52631071498, 52608012236, 52570542968,
// 52527997343, 52455494669, 52441223650). Refreshed Dec 29 2026 because 102 checks were missing and planned at 60 s.
// The previous table is kept in git history. The same numbers as scripts/ci-check-seconds.json
// (check:ci-shard keeps the two equal). Largest first. A check with no entry is planned at DEFAULT_SECONDS; the merge
// step summary lists those with their measured time.
export const SECONDS = {
  "check:timing-autoscroll": 422, "check:import-setlist": 267, "check:learn": 264, "check:gig-corners": 237,
  "check:save-on-exit": 237, "check:guest": 227, "check:lyric-edit": 211, "check:gig-check-in": 199,
  "check:live-scroll-sync": 192, "check:links": 190, "check:update-now": 184, "check:metronome-icon": 176,
  "check:p4-pins": 173, "check:learn-songs": 169, "check:metronome-start": 157, "check:signin-wall": 151,
  "check:ux-theme-sweep": 147, "check:ux-collapse-everywhere": 144, "check:song-paste": 139, "check:headless-driver": 138,
  "check:delete-account-wipe": 133, "check:live-banner": 133, "check:hold-setlists": 131, "check:save-model": 124,
  "check:account-library": 123, "check:hold-band-songs": 121, "check:a11y-bundle": 120, "check:setlist-builder": 120,
  "check:mirror": 116, "check:email-screens": 113, "check:ux-layout-fix": 110, "check:hold-members": 109,
  "check:guest-no-account": 103, "check:backup-periodic-pull": 98, "check:setlist-tap-guard": 97, "check:settings-panel": 97,
  "check:ux-sheet-controls-save": 97, "check:move-songs": 96, "check:song-text-size": 96, "check:stage": 96,
  "check:hold-my-songs": 95, "check:gig-mode-sync-fixes": 93, "check:original-key-button": 93, "check:ux-gig-view": 91,
  "check:live-choice": 87, "check:member-confirms": 86, "check:band-page-setlists": 83, "check:heard": 83,
  "check:ux-band-status": 82, "check:ux-metronome-sheet": 81, "check:session-probe": 77, "check:band-assign": 75,
  "check:live-stage-controls": 74, "check:bands-list-star": 71, "check:gig-plan-record": 71, "check:session-end": 68,
  "check:new-song": 64, "check:song-info": 64, "check:sync-rating": 64, "check:live-key-lock": 63,
  "check:band-song-open": 62, "check:band-invite-sheet": 61, "check:chord-edit": 61, "check:join-links": 59,
  "check:leader-drawer": 58, "check:band-dead-ends": 57, "check:song-editor-focus": 55, "check:text-default": 54,
  "check:ux-chords-only": 53, "check:bands": 52, "check:guest-reminders": 51, "check:band-song-edit": 50,
  "check:live-speed-pill": 50, "check:look-ahead": 48, "check:saved-links": 46, "check:email-reset": 45,
  "check:learn-words": 45, "check:back-sweep": 44, "check:ux-invite-links": 44, "check:tab-retire": 43,
  "check:offline": 42, "check:theme-river": 42, "check:song-import": 41, "check:band-mine-link": 40,
  "check:new-song-draft": 40, "check:song-chrome-unlock": 39, "check:song-search": 39, "check:version-pill": 39,
  "check:password": 38, "check:session-recover": 38, "check:ux-band-page": 38, "check:ux-shell-settings": 37,
  "check:band-setlist-manage": 36, "check:hold-tip": 34, "check:setlist-code": 34, "check:existing-song-cancel": 33,
  "check:shared-setlists": 32, "check:unsaved-edit-guard": 32, "check:account-signout-handles": 31, "check:chat": 30,
  "check:guest-keep": 29, "check:band-members-menu": 27, "check:e2e-walks": 26, "check:guest-week": 26,
  "check:live-session-menu": 26, "check:nav-hamburger": 26, "check:delete-tap-through": 25, "check:fanout": 25,
  "check:guest-pass-revoke": 25, "check:shared-by-me": 25, "check:email-auth": 24, "check:song-notes": 24,
  "check:a11y-basics": 23, "check:removed-member-code": 23, "check:library-consistency": 22, "check:lint-watch": 22,
  "check:nav-bands-tree": 22, "check:routes": 22, "check:backup-on-hide": 21, "check:gig-end-first-open": 21,
  "check:search": 21, "check:chordpro-phone": 20, "check:ux-chat-rooms": 20, "check:gig-songs": 19,
  "check:phone-layout": 19, "check:ux-plan-gig-route": 19, "check:account-delete": 18, "check:gig-plan": 18,
  "check:view-pill": 18, "check:build-once": 17, "check:chat-songs": 17, "check:my-songs-per-account": 17,
  "check:auth": 16, "check:band-header-menu": 16, "check:headless-edit": 16, "check:friends": 15,
  "check:gig-date-display": 15, "check:gig-past-dates": 15, "check:live-bar-slim": 15, "check:band-creator-gates": 14,
  "check:band-song-dupes": 14, "check:guest-identity": 14, "check:headers": 14, "check:learned": 14,
  "check:share-revoke-friend": 14, "check:band-library": 13, "check:bottom-sheet-keyboard": 13, "check:chords": 13,
  "check:headless-text-size": 13, "check:nav-helpers": 13, "check:tabs-session-end": 13, "check:send-song": 12,
  "check:band-chart-room": 11, "check:band-db-truth": 11, "check:band-status": 11, "check:chordpro-worker": 11,
  "check:gig-date-window": 11, "check:session-security": 11, "check:setlist-band-refs": 11, "check:song-start": 11,
  "check:ux-preview-entry": 11, "check:backup": 10, "check:band-move": 10, "check:bar": 10,
  "check:list-rows": 10, "check:privacy": 10, "check:security-headers": 10, "check:share-revoke": 10,
  "check:song-import-pdf": 10, "check:time": 10, "check:band-settings": 9, "check:codes": 9,
  "check:sheet-double-tap": 9, "check:sheet-keyboard-resize": 9, "check:stale-takeover": 9, "check:abuse-hardening": 8,
  "check:display-name-clean": 8, "check:edit-cleanup": 8, "check:gig-pack-band": 8, "check:teach-screen": 8,
  "check:ux-passkey-msg-fix": 8, "check:settle": 7, "check:ux-theme-tokens": 7, "check:band-invite-forever": 6,
  "check:google": 6, "check:learn-file": 6, "check:live-session-server": 6, "check:theme-river-chip": 6,
  "check:account": 5, "check:my-songs-az": 5, "check:plan-docs": 5, "check:seed-and-labels": 5,
  "check:api": 4, "check:band-creator": 4, "check:scroll-sync": 4, "check:sql-audit": 4,
  "check:ux-datamuse-fix": 3, "check:beat-red": 2, "check:fit": 2, "check:p5-cleanup": 2,
  "check:setlist-song-length": 2, "check:styles-text": 2, "check:bpm": 1, "check:check-names": 1,
  "check:chordpro": 1, "check:file-urls": 1, "check:import-safety": 1, "check:import-torture": 1,
  "check:portable": 1, "check:screens": 1, "check:song-chart-polish": 1, "check:teach": 1,
  "check:ux-settings-only-old-build": 1, "check:windows-safe": 1, "check:ci-deep": 0, "check:ci-shard": 0,
  "check:data": 0, "check:deep-verify-reuse": 0, "check:gig": 0, "check:learn-local": 0,
  "check:legal-audit": 0, "check:metronome": 0, "check:music": 0, "check:one-copy": 0,
  "check:paste-chords": 0, "check:paste-header": 0, "check:paste-junk": 0, "check:paste-sections": 0,
  "check:personal-settings": 0, "check:share": 0, "check:share-cleanup": 0, "check:stage-selectors": 0,
  "check:storage": 0, "check:theme-river-brand": 0, "check:update-now-model": 0,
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
  const retries = rows.filter((r) => Number(r[3]) > 1).map((r) => "RETRY " + r[0] + ": " + (r[1] === "0" ? "passed" : "failed") + " on attempt " + r[3] + " after failing the first attempt (shard " + r[4] + ")");
  for (const line of retries) console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY && retries.length) appendFileSync(process.env.GITHUB_STEP_SUMMARY, [""].concat(retries.map((line) => "- " + line), [""]).join("\n"));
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
