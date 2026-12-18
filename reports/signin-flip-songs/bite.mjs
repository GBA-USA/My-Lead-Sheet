// Bite proofs for the signin-flip-songs fix pass: each row mutates one file, runs one check, and wants the named case's
// line (`ok   <case>` or `FAIL <case>`). Every file is restored in `finally`, also when a run throws.
// Usage: node reports/signin-flip-songs/bite.mjs [row-name ...]   (no names: every row). Exit 1 when a row's want is not met.
import { spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const HEAD = "384e396"; // the head the findings were written against

/** name | file | find | replace | command | case | want. `want: "ok"` means the run is meant to miss the mutant (a repro). */
const ROWS = [
  // ---- Finding 1: B45/B46 at the old head let a drop that calls /api/backup itself pass; the fixed check catches it.
  {
    name: "p0-1-old-head-misses",
    file: "src/setlist-builder.tsx",
    find: '      setError("");\n    },\n    [setlist, readOnly],',
    replace: '      setError("");\n      void import("./sign-in-methods").then(({ api }) => api("/api/backup").catch(() => undefined));\n    },\n    [setlist, readOnly],',
    headCopy: "scripts/check-setlist-builder.head.ts",
    command: "node --experimental-strip-types scripts/check-setlist-builder.head.ts",
    case: "B45 a mouse drag moves the song and keeps it",
    want: "ok",
  },
  {
    name: "p0-1-fixed-catches",
    file: "src/setlist-builder.tsx",
    find: '      setError("");\n    },\n    [setlist, readOnly],',
    replace: '      setError("");\n      void import("./sign-in-methods").then(({ api }) => api("/api/backup").catch(() => undefined));\n    },\n    [setlist, readOnly],',
    command: "npm run check:setlist-builder",
    case: "B45 a mouse drag moves the song and keeps it",
    also: "B46 a held finger drags the song at 360 and 390 px and keeps it",
    want: "FAIL",
  },
  // ---- Self-check fix pass P0: a drop that calls /api/backup before it saves. 14d45aa's filter dropped every backup
  // with no saving drop before it, so B45/B46 passed; the fixed filter needs a recorded saving drop 800 ms before.
  {
    name: "p0-fetch-before-save-14d45aa-misses",
    file: "src/setlist-builder.tsx",
    find: '      if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {\n        setError(MESSAGES.saveFailed);\n        return;\n      }\n      setError("");\n    },',
    replace: '      void fetch("/api/backup").finally(() => {\n        setError(saveOwnSetlist(setlist.id, setlist.name, nextRefs) ? "" : MESSAGES.saveFailed);\n      });\n    },',
    headCopy: "scripts/check-setlist-builder.head.ts",
    headRev: "14d45aa",
    command: "node --experimental-strip-types scripts/check-setlist-builder.head.ts",
    case: "B45 a mouse drag moves the song and keeps it",
    also: "B46 a held finger drags the song at 360 and 390 px and keeps it",
    want: "ok",
  },
  {
    name: "p0-fetch-before-save-fixed-catches",
    file: "src/setlist-builder.tsx",
    find: '      if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {\n        setError(MESSAGES.saveFailed);\n        return;\n      }\n      setError("");\n    },',
    replace: '      void fetch("/api/backup").finally(() => {\n        setError(saveOwnSetlist(setlist.id, setlist.name, nextRefs) ? "" : MESSAGES.saveFailed);\n      });\n    },',
    command: "npm run check:setlist-builder",
    case: "B45 a mouse drag moves the song and keeps it",
    also: "B46 a held finger drags the song at 360 and 390 px and keeps it",
    want: "FAIL",
  },
  // ---- "signed in" conversions: one product mutation per converted case, the same one that bit it signed out.
  {
    name: "builder-reorder-not-saved",
    file: "src/setlist-builder.tsx",
    find: "      if (nextRefs.every((ref, i) => ref === setlist.songRefs[i])) return;\n      if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {",
    replace: "      if (nextRefs.every((ref, i) => ref === setlist.songRefs[i])) return;\n      if (false) {",
    command: "npm run check:setlist-builder",
    case: "B3 hold and drag",
    also: "B45 a mouse drag moves the song and keeps it",
    want: "FAIL",
  },
  {
    name: "hold-my-songs-saved-link-menu",
    file: "src/library-lists.tsx",
    find: '    ? [\n        { label: SONG_HOLD.addToSetlist, onPick: () => setStep({ name: "pick" }) },\n        { label: SONG_HOLD.removeLink',
    replace: "    ? [\n        { label: SONG_HOLD.removeLink",
    command: "npm run check:hold-my-songs",
    case: "saved link has Add to setlist and Remove link",
    want: "FAIL",
  },
  {
    name: "hold-setlists-saved-link-menu",
    file: "src/library-lists.tsx",
    find: "    ? [{ label: HOLD.live, onPick: live }]",
    replace: "    ? [{ label: HOLD.live, onPick: live }, { label: HOLD.edit, onPick: live }]",
    command: "npm run check:hold-setlists",
    case: "a saved-link setlist under Mine shows Live only",
    want: "FAIL",
  },
  {
    name: "hold-tip-never-shows",
    file: "src/hold-menu.tsx",
    find: "  if (!shown || rows === 0) return null;",
    replace: "  if (!shown || rows >= 0) return null;",
    command: "npm run check:hold-tip",
    case: "tip shows once, gone after reload",
    want: "FAIL",
  },
  {
    name: "list-rows-no-artist",
    file: "src/song-row.tsx",
    find: '      {song.artist ? <span className="song-artist">{song.artist}</span> : null}',
    replace: "      {null}",
    command: "npm run check:list-rows",
    case: "R1 My Songs row",
    want: "FAIL",
  },
  {
    name: "library-3b-no-query-words",
    file: "src/library-lists.tsx",
    find: '{query.trim() ? `Nothing matches "${query.trim()}"` : "Nothing matches"}',
    replace: '{"Nothing matches"}',
    command: "npm run check:library-consistency",
    case: 'condition 3b: My Songs search shows Nothing matches "After" with the query, and the line fits at every width',
    want: "FAIL",
  },
  {
    // Case 2's taps are 60-250 ms apart, so the ref guard below never sees them; what keeps the 2nd tap on Add off a
    // danger button is "Delete setlist" sitting right while Add sits left. Moving it left puts it under the tap.
    name: "tap-guard-delete-under-add",
    file: "src/setlist-builder.css",
    find: ".setlist-builder-footer-end {\n  display: flex;\n  justify-content: flex-end;",
    replace: ".setlist-builder-footer-end {\n  display: flex;\n  justify-content: flex-start;",
    command: "npm run check:setlist-tap-guard",
    case: "double and triple tap (signed in, no bands, all widths, light and dark)",
    want: "FAIL",
  },
  {
    name: "tap-guard-add-not-saved",
    file: "src/setlist-builder.tsx",
    find: "    if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {\n      setError(MESSAGES.saveFailed);\n      addingRef.current = false;",
    replace: "    if (false) {\n      setError(MESSAGES.saveFailed);\n      addingRef.current = false;",
    command: "npm run check:setlist-tap-guard",
    case: "happy: Save makes one setlist and Add adds picked songs once",
    want: "FAIL",
  },
  {
    name: "tap-guard-double-save",
    file: "src/setlist-builder.tsx",
    find: "    if (creatingRef.current) return;",
    replace: "    if (creatingRef.current && false) return;",
    command: "npm run check:setlist-tap-guard",
    case: "double and triple tap: synchronous double Save creates one setlist",
    want: "FAIL",
  },
  // ---- "wall" conversions: the off-switch (the Worker's ACCOUNT_REQUIRED, or the stub's answer) turns each red.
  {
    name: "wall-off-my-songs-per-account",
    file: "scripts/check-my-songs-per-account.ts",
    find: 'MY_SONGS_PER_ACCOUNT, ACCOUNT_REQUIRED: "1" }',
    replace: "MY_SONGS_PER_ACCOUNT }",
    command: "npm run check:my-songs-per-account",
    case: "walled new phone: a phone that never signed in sees the sign-in screen",
    also: "hold tip across an account switch: after A signs out and B signs in",
    want: "FAIL",
  },
  {
    name: "wall-off-new-song-draft",
    file: "scripts/check-new-song-draft.ts",
    find: 'reply(401, { error: "signed-out", accountRequired: true })',
    replace: 'reply(401, { error: "signed-out", accountRequired: false })',
    command: "npm run check:new-song-draft",
    case: "6. account switch: account A's draft never shows for account B",
    want: "FAIL",
  },
  {
    name: "wall-off-library-consistency",
    file: "scripts/check-library-consistency.ts",
    find: 'PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT: "1", ACCOUNT_REQUIRED: "1" }',
    replace: 'PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT: "1" }',
    command: "npm run check:library-consistency",
    case: "switch on: signed out, the shared browser shows the sign-in screen and neither account's songs",
    want: "FAIL",
  },
];

const env = { ...process.env };
for (const key of ["https_proxy", "http_proxy", "no_proxy", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"]) delete env[key];

const only = process.argv.slice(2);
const rows = only.length ? ROWS.filter((row) => only.includes(row.name)) : ROWS;
if (only.length && rows.length !== only.length) throw new Error(`unknown row in ${only.join(", ")}`);

/** The case's own result line: `ok   <title>...` or `FAIL <title>...`, or "missing". */
const verdict = (out, title) => {
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith(`ok   ${title}`) || line.startsWith(`ok  ${title}`)) return "ok";
    if (line.startsWith(`FAIL ${title}`)) return "FAIL";
  }
  return "missing";
};

let missed = 0;
for (const row of rows) {
  const before = readFileSync(row.file, "utf8");
  const eol = before.includes("\r\n") ? "\r\n" : "\n";
  const find = row.find.replace(/\n/g, eol);
  if (before.split(find).length !== 2) throw new Error(`${row.name}: the text to mutate is not in ${row.file} exactly once`);
  const started = Date.now();
  let result;
  try {
    writeFileSync(row.file, before.replace(find, row.replace.replace(/\n/g, eol)));
    if (row.headCopy) writeFileSync(row.headCopy, execFileSync("git", ["show", `${row.headRev ?? HEAD}:scripts/check-setlist-builder.ts`], { encoding: "utf8" }));
    result = spawnSync(row.command, { shell: true, env, encoding: "utf8", timeout: 1_500_000, maxBuffer: 256 * 1024 * 1024 });
  } finally {
    writeFileSync(row.file, before);
    if (row.headCopy) rmSync(row.headCopy, { force: true });
  }
  const out = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  console.log(`\n######## ${row.name}: ${row.file} | ${row.command}`);
  console.log(out);
  const titles = [row.case, row.also].filter(Boolean);
  const got = titles.map((title) => verdict(out, title));
  const met = got.every((v) => v === row.want);
  if (!met) missed += 1;
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`BITE ${met ? "met " : "MISS"} ${row.name}: want ${row.want}, got ${titles.map((t, i) => `${got[i]} "${t}"`).join(", ")}; exit=${result.status} in ${seconds}s`);
}
// The tree must be as it was: every mutated file back to its committed bytes.
const dirty = execFileSync("git", ["status", "--porcelain", "--", "src", "scripts"], { encoding: "utf8" }).trim();
console.log(dirty ? `TREE DIRTY after the bite runs:\n${dirty}` : "tree clean: src/ and scripts/ match the commit");
console.log(missed || dirty ? `bite: ${missed} MISS${dirty ? ", tree dirty" : ""}` : `bite: all ${rows.length} rows met`);
process.exit(missed || dirty ? 1 : 0);
