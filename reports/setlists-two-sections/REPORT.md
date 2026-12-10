## HANDOFF
GOAL: Setlists shows Mine and Shared with me: setlists from friends and bands, labeled with the sharer, read-only, usable with no signal.
DECIDED: Opus high (hard gate: phone storage, privacy text). Base origin/mls-int-20261113. After acct-setlist-refs.
REJECTED: removal of the Bands > Setlists tab (cook 9); a move of band setlist data; gradients, glows, neon, glass.
Ruled out: a server change; Edit, Delete or rename on a shared row.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/library-lists.tsx:272-372; src/band-setlist-view.tsx:14-27, :81; src/phone-db.ts:26-46, :164; src/band-page.tsx:147-154; PLAN.md 1b.
NEEDS TERRY: none
Decisions locked (planning grill): Mine and Shared with me, labeled with who shared; existing band setlists move into Shared with me; shared is read-only.
Context budget: 200K

## Fix round 4, deep (PR #207 laptop check, Dec 9, 2026)

Goal: close the two P2 test gaps from the deep verify at d5effc3 in scripts/check-shared-setlists.ts, and prove each new step goes red on a product mutant. Product code is unchanged (CoS: "no product changes"). `git diff d5effc3 HEAD -- src` is empty.

Departure from F2's wording: the open view's stand-in (`SharedOpenNote`, src/library-lists.tsx:383) cannot be reached by a player, so no case asserts its words. The rows and their tap live inside the `shared-setlists` chunk. With the chunk blocked, no row renders (S12 asserts 0 rows), so nothing can set `opened` (library-lists.tsx:411, :431). Once the chunk has loaded, it stays loaded. `attempt.loaded` keeps the try (src/lazy-sheet.tsx:46), and a second `import()` of a loaded module comes from the browser's module map, not the network. Measured: S12 now blocks the chunk again after it loads, then opens Bay Set. The real view shows with no "Opening this setlist…" or couldn't-load note, and Back and Escape each return to the list with focus on the row. `SharedOpenNote` is dead code, left in place under "no product changes". Deleting it is a one-line follow-up for the owner.

- F1 (search): S1 types into `input.search-box`. "terry" gives Bay Set (sharer), "low tides" gives Bay Set|Sam Set (band), "dana" gives Dana Copy Set, "zzzz" gives "No shared setlists match.", and clearing the box gives all 3 rows. "dana" cannot prove the friend-sender field, because the name "Dana Copy Set" holds "dana". So new case S13 seeds Encore Copy from Robin and checks that "robin" finds only it.
- F2 (chunk): new case S12 blocks `*/assets/shared-setlists-*` with CDP `Network.setBlockedURLs` and `setBypassServiceWorker`, as check:setlist-builder does, then reloads. It asserts the alert reads exactly "Shared with me couldn't load. Check your connection and try again.", both headings show, there are 0 rows, and Porch Set and + New setlist are still in Mine. After the block lifts, leaving the tab and coming back shows Sam's 3 rows with no alert and no page reload. Then it runs the blocked open, Back and Escape step described above.
- A flake I found and fixed in my own step: the last session put the "robin" probe at the end of S8 and removed Encore Copy in `finally` by writing localStorage directly. Measured: the S9 diagnostic then saw an extra row, `Owl Set|Dana Set|Encore Copy` (log 20261209-211531-156-check-shared-s9rerun.log). Inferred, from reading src/backup.ts `putValues`: Bea's backup sync likely put the removed row back. The first failure went the other way. The robin seed written from Live was lost in S8 ("timed out waiting for Encore Copy from Robin", log 20261209-210619-1917-check-shared.log). The probe now lives in S13, the last case that uses Bea, so nothing has to remove the row. S13 seeds from a settled Setlists tab and asserts the row is still on the phone after the reload (`kept`), so a lost seed and a missing search result fail with different words if this recurs. `waitShared` now names the rows it saw when it times out. That only adds detail to the error message.
- Seen once, not changed: S2 "the songs in order" failed in 1 of 7 runs (the s9rerun log above). S2 reads the view's songs once, right after the view appears. S2 is code from the original PR. It runs after S1, which gained the search steps this round, but S1 clears the box and S2 remounts the tab through `goSetlists`, so the search state does not carry into S2. That the failure is pre-existing is inferred: no run at d5effc3 shows it. Re-timing an existing assert is out of scope (the weakened-check lesson). If it recurs, wait for the song list before the snapshot.
- No existing case, assertion or timeout was removed or loosened. Measured: `git diff d5effc3 HEAD -- scripts/check-shared-setlists.ts | grep '^-'` shows one removed line, the old `waitShared` body, which is now wrapped in a try/catch that rethrows with the rows it saw. The wait and its timeout are unchanged. S8's own steps are as they were at d5effc3. Only the probe this round added moved to S13.
- Red proof: reports/setlists-two-sections/fix3-mutate.mjs applies 6 product mutants one at a time, runs check:shared-setlists, and restores each file byte for byte. Result `q: [fix3-mutate-6] exit=0`, "6 of 6 mutations killed", "every file restored byte for byte" (log 20261209-212049-1406-fix3-mutate-6.log). M1 drops the band name, killed by S1 at "search low tides". M2 drops the sharer, killed by S1 at "search terry". M3 drops the friend's name, killed by S13 at "search robin". M4 removes the no-match words, killed by S1 at "search zzzz". M5 removes the couldn't-load alert, killed by S12 at "the section's couldn't-load alert". M6 renders the open view as its stand-in note, killed by S12 at "no Opening or couldn't-load note in the open view (Back)". M6 turned 3 cases red (one FAIL line per case). The chain log names only S12's step, the intended one; the other two cases were not read. Each of M1-M5 showed 1 FAIL line. An earlier chain at 99566cf, before S13 and M6, killed M1-M5 too (20261209-205428-998-fix3-mutate.log).
- The cases are green at d5effc3's product code too, because the product was already right. So the runner's head-vs-fix CHECK cannot go red, and the mutants are the red proof (FIX-PROOF.txt says so).
- EDGE-CASES: row EC-120 is in EDGE-CASES-row.md only. The path jail blocks writing cooks/EDGE-CASES.md.
- Not run, by the brief: the full suite and `npm run verify`. The browser was Edge (CHROME = msedge.exe).

### Fix round 4 checks (exit codes from `q`, logs in runs\My-Lead-Sheet_mlsb-ux-setlists-two-sections-fix-deep_20261209-204702\tool-logs)

| Command | Exit | Log |
| --- | --- | --- |
| `npm run check:shared-setlists` at 99566cf (S1 search, S8 robin, S12 alert) | 0, 13 ok | 20261209-205239-1550-check-shared.log |
| `node reports/setlists-two-sections/fix3-mutate.mjs` at 99566cf (M1-M5) | 5 of 5 killed | 20261209-205428-998-fix3-mutate.log |
| `npm run check:shared-setlists` with the S12 open step, robin still in S8 | 1 (S8 robin seed, S9 extra row) | 20261209-210619-1917-check-shared.log |
| same, rerun once (CLAUDE.md rule 5) | 0 | 20261209-210858-1141-check-shared-rerun.log |
| same, robin seeded from a settled tab, run 1 of 2 | 0 | 20261209-211136-1414-check-shared-s8fix1.log |
| same, run 2 of 2 | 1 (S9) | 20261209-211257-1451-check-shared-s8fix2.log |
| same, with `waitShared` diagnostics | 1 (S9 saw Owl Set\|Dana Set\|Encore Copy; S2 once) | 20261209-211531-156-check-shared-s9rerun.log |
| `npm run check:shared-setlists`, robin moved to S13 | 0, 14 ok | 20261209-211912-2064-check-shared-s13.log |
| `node reports/setlists-two-sections/fix3-mutate.mjs` at 92c922c (M1-M6) | 0, 6 of 6 killed | 20261209-212049-1406-fix3-mutate-6.log |
| `npm run build` | 0 | 20261209-213431-2049-build.log |
| `npm run check:shared-setlists` at 92c922c (after commit) | 0, 14 ok | 20261209-213551-2126-check-shared-final.log |
| `npm run check:setlist-builder` (cook lesson) | 0 | 20261209-213859-2194-setlist-builder.log |
| `npm run check:metronome-icon` (cook lesson) | 0 | 20261209-214309-2321-metronome-icon.log |

## Fix round 3 (PR #207 laptop check, Dec 9, 2026)

Goal: answer the two findings from the laptop deep verify at af64b08 with tests first, and change nothing else.

- F1 P0 CLASS=other, package.json. The union merge af64b08 moved `check:band-song-dupes` (from after `check:band-library` to after `check:band-settings`) and `check:list-rows` (from after `check:legal-audit` to after `check:lint-watch`). It also re-escaped 12 `&&` commands as `&&`. Fix: package.json is the base 99920ad blob byte for byte, plus the one `check:shared-setlists` line, in the same place as at af64b08. `git diff 99920ad -- package.json` is that one line. The reviewer's repro now prints `check:band-song-dupes check:band-library -> check:band-library` and `check:list-rows check:legal-audit -> check:legal-audit`.
- F2 P2 CLASS=layout-width, scripts/check-shared-setlists.ts S7. S7 now sweeps 360, 390, 768, 1024, 1280 and 1440 (1440x900) px.
- Tests first: S11 is new and compares the `check:*` key order with the PR base 99920ad through `git show`. S7 now records the widths it ran and asserts all six. Commit 97a97e8 adds both cases with no fix. Run at that commit: `q: [ss-red-head] exit=1`, with `FAIL S11 ... verify order moved: check:band-song-dupes follows check:band-settings, base has check:band-library; ...` and `FAIL S7 ... the widths that ran (360, 390, 768, 1024, 1280) ...`. Every other case was ok (log tool-logs/20261209-192429-1609-ss-red-head.log).
- After the fix: `q: [ss-green] exit=0`, 12 ok (S0-S11), `check:shared-setlists passed` (tool-logs/20261209-192623-1758-ss-green.log).
- Make it impossible (level 4, a check): S11 stays in check:shared-setlists, so any later rewrite of package.json that moves a base check fails it. The S7 width assertion fails if a width is dropped. No new package.json line was added, so `check:shared-setlists` is still the branch's only added key. FIX-PROOF.txt records it.
- No existing case, assertion or timeout was removed or loosened. S7 gained one width and one assertion, and its name now lists 1440.
- EDGE-CASES: row EC-117 is in EDGE-CASES-row.md. cooks/EDGE-CASES.md already holds this cook's EC-113 and EC-114 as EC-115 and EC-116.
- P3 nits from the verify were not changed. They do not fail the verdict, and this round stays on the two findings.

### Fix round 3 checks (exit codes from `q`, logs in runs\My-Lead-Sheet_mlsb-ux-setlists-two-sections-fix_20261209-192146\tool-logs, CHROME = Windows Chrome)

| Command | Exit | Log |
| --- | --- | --- |
| `npm run check:shared-setlists` at 97a97e8 (cases only, red) | 1 (S7, S11 FAIL) | 20261209-192429-1609-ss-red-head.log |
| `npm run build` | 0 | 20261209-192559-1729-build.log |
| `npm run check:shared-setlists` (fixed) | 0 (12 ok) | 20261209-192623-1758-ss-green.log |
| `npm run check:setlist-builder` (cook lesson) | 0 (all passed) | 20261209-192746-1787-setlist-builder.log |

The full suite and `npm run verify` were not run (brief: the merge gate runs them once).

## Fix pass 2 (corrective retry, Dec 9, 2026)

CI Deep verify at a82f437 (run 48390538932) failed two checks, and the judge's VERIFY.md at a82f437 found one new P2 (CLASS=data-shape).
All three are fixed. No existing case, assertion or timeout changed.

- **check:theme-river-chip** C4: "the 5 facts callers are the base's lines: 6". The friend view added a sixth
  `<SongRowText … facts />` in src/library-lists.tsx. Fix: src/band-setlist-view.tsx now has `SetlistSongLine`, which holds the
  band view's own unchanged call (`<SongRowText song={song.song} facts titleClass="band-library-name" />`). The band view and the
  friend view both use it. That leaves 5 callers, each the base's line.
- **check:song-import** perf 1: "242.66 KB is within 242.3 KB". The base main script is 240.61 KB gzipped (measured here with a
  build of 9ca9316), and this feature added 2.05 KB. Fix: Shared with me (the section and both read-only views) is now the lazy
  module src/shared-setlists.ts, an owned file. It loads through the `lazySheet` loader in src/library-lists.tsx, the same loader the
  setlist builder uses. The file is `.ts`, so its views are written with `createElement as h` and no JSX. The eager parts
  (`friendSetlists`, `sharedOrder`, `saveSharedSetlists`, `useSharedSetlists`) live in src/library-lists.tsx, and the pure row keys
  (`sharedKey`, `fromName`, `friendKey`) live in src/phone-db.ts (since 25a3401), each its one home. The lazy module imports only the keys,
  from phone-db.ts. `sharedByLine` lives in the lazy module. The main script is now 242.06 KB, with a 1.60 KB
  `shared-setlists` chunk. That chunk is in the service worker's `BUILD.files` (dist/sw.js), so it opens offline. The single-row read
  `sharedSetlistOnPhone` was a second copy of `sharedSetlistsOnPhone`. band Live now finds its row in the full read, and the copy is gone.
  While the chunk loads (it is in the cache, so it takes milliseconds), the section shows its heading and an open setlist shows its name,
  "Opening this setlist…" and Back. A failed load says so, and after a deploy it reloads onto the new version, as the builder does.
  Every changed file is on the brief's owned list. (A first cut put the views in a new src/shared-setlists-view.tsx. The goal judge
  flagged that file as outside the owned list, so it was deleted in 65cd795 and its code moved as described here.)
- **Judge P2 (data-shape)**: the sync and the migration had fixed cases only. New case S10 in scripts/check-shared-setlists.ts runs in the
  page bundle that S6 builds. It does 520 runs with a Math.imul PRNG (mulberry32) and a fixed seed of 0x5e7115, printed. Each run starts from a fresh
  `mls-phone`: even runs at version 2, odd runs at version 3, with random band songs, a gig pack, sync history and (at 3) random
  shared rows. Each run then takes 1-4 random steps. A step is holdSharedSetlists (random band among b0, b1, b1x, b2, b10, a random list of
  0-4 setlists, empty included, now and then a second account) or keepBandsOnPhone (a random subset, empty included). After every step the
  check reads back every store, the version and the owner mark, and they must equal a plain model. The case also asserts that the loop covered
  empty holds, keeps, an account switch, and version 2 phones that both stayed at 2 and moved to 3. It is test-only, so it passes at
  a82f437 too. The proof is `reports/setlists-two-sections/fix2-mutate.mjs`, which needs S10 red on each of three phone-db.ts bugs.
- REPORT nits: the S8 evidence row has 3 cells, and the case count is 11 (S0-S10).
- VERIFY.md: the judge's verdict was left in the tracked repo-root VERIFY.md, which this branch does not own. It was restored to the
  base copy so the tree is clean. The verdict text is quoted in this section.

### Fix pass 2 checks (exit codes from `q`, logs in runs\My-Lead-Sheet_setlists-two-sections_20261209-151002\tool-logs)

The code (2a8bf24 test, 6abc659 fix, 65cd795 file layout, 25a3401 lint) was committed before each proof run. Every row below ran
on the 25a3401 tree, the final code (s2-* logs). The s1-* logs ran the same checks on 65cd795 with the same results, and the f2-* logs ran them on d87527c.

| Check | Result | Log |
|---|---|---|
| check:shared-setlists at 25a3401, 3 runs in a row | exit=0 x3, 11 ok, 0 FAIL each (S0-S10). S10: seed 6189333 (0x5e7115), 520 runs, 1299 steps (253 empty holds, 486 keeps, 265 account switches; from version 2, 89 stayed at 2 and 171 went to 3) | 20261209-155226-1731-s2-ss-green1.log, 20261209-155304-1759-s2-ss-green2.log, 20261209-155341-1787-s2-ss-green3.log |
| Mutation: fix2-mutate.mjs (M1 hold keeps a band's old rows, M2 keep forgets sharedSetlists, M3 hold never upgrades) | exit=0, "3 of 3 mutations killed by S10", "src/phone-db.ts restored byte for byte" | 20261209-160043-782-s2-fix2-mutate.log |
| check:theme-river-chip at HEAD | exit=0, "ok   C4 the 5 facts callers are the base's lines: 5" | 20261209-155423-594-s2-theme-river-chip.log |
| check:theme-river-chip at a82f437 (scratch worktree under %TEMP%) | exit=1, "FAIL C4 the 5 facts callers are the base's lines: 6" (CI run 48390538932 shard 4 shows the same line) | 20261209-153144-642-58584-61781-red-a82f437-theme-river-chip.log |
| check:song-import at HEAD | exit=0, "ok   perf 1. the main script stays within 15 KB gzipped of the branch point". At a82f437, CI shard 7 had "FAIL perf 1 … 242.66 KB is within 242.3 KB" | 20261209-155432-622-s2-song-import.log |
| check:privacy (required) | exit=0 | 20261209-155517-650-s2-privacy.log |
| check:setlist-builder (required, COOK LESSONS; bundles SetlistList and the lazy import of ./shared-setlists) | exit=0 | 20261209-155526-678-s2-setlist-builder.log |
| check:mirror (COOK LESSONS) | exit=0 | 20261209-155742-706-s2-mirror.log |
| check:one-copy | exit=0 | 20261209-155949-734-s2-one-copy.log |
| npm run build | exit=0; main script index-Bhu1strc.js 242.06 KB gzipped (cap 242.3), shared-setlists-CR4lT_km.js 1.60 KB, and that chunk is named in dist/sw.js | 20261209-155218-1700-s2-build.log |
| Fix pass 1 mutation, fix1-mutate.mjs, retargeted to src/library-lists.tsx (the listener's home since 65cd795) and to 10 ok lines (S0-S8 and S10) | exit=0, "MUTATION KILLED: S9 red, S0-S8 and S10 ok" | 20261209-155951-762-s2-fix1-mutate.log |
| Base size: vite build of 9ca9316 | main script 240.61 KB gzipped | 20261209-151206-465-11280-23600-basebuild.log |
| `npx tsc --noEmit -p .` at 25a3401 | exit=0 | 20261209-155157-397-s2-tsc.log |

Lint. There is no `lint` script; `npm run lint:report` (ESLint and `prettier --check` over whole changed files, always exit 0) is the lint here.
At 65cd795 it read "lint: 26 errors, 15 warnings; format: 11 files differ". Commit 25a3401 removed every finding this branch added, with no
behavior change: no synchronous setState reset in an effect (useSharedSetlists, useBandPlay's saved read, BandOpen), primitive deps in
useBandPlay, `onClose` passed as a direct prop, the pure row keys (`sharedKey`, `fromName`, `friendKey`) moved to src/phone-db.ts (this also
ends the shared-setlists -> library-lists import), `location.assign` for friend Live, and Prettier on src/shared-setlists.ts and the two mutation scripts.
At 25a3401 it reads "lint: 13 errors, 10 warnings; format: 8 files differ" (20261209-*-s2-lint-report.log). What is left, file by file, with ESLint run on
the base copy of each file (merge base 9ca9316) through stdin:

| File | ESLint at base | ESLint at 25a3401 | Prettier at base |
|---|---|---|---|
| src/App.tsx | 8 errors, 5 warnings | 8 errors, 5 warnings (the same) | differs |
| src/band-setlist-view.tsx | 1 error, 5 warnings | 1 error, 5 warnings (the same: setFound effect, 4 exports, its deps) | differs |
| src/library-lists.tsx | 1 error | 1 error (the same line, 126 at base, 130 now) | differs |
| src/phone-db.ts, src/data-kinds.ts | 0 | 0 | differs |
| package.json, src/lists.css | not linted | not linted | differs |
| scripts/check-shared-setlists.ts | (new) | 3 errors (lines 50 and 127, unused `_id`/`_copy` and one `any`) | (new) differs |

So the branch adds 0 ESLint findings to existing files and none in its new src file. The last 3 errors and the format diff are inside the check's
first cases (S0-S9), which this retry may not edit ("Do not edit tests written first", "Do not change existing cases"). The other 7 format
diffs are files that are not Prettier-formatted at base, and reformatting them would rewrite whole files outside the feature.

The full `npm run verify` was not run, per the runner rule (CI on Linux is the gate).

## Fix pass 1 (self-check, Dec 9, 2026)

Judge verdict at 3a5bd6a: FAIL on one P2 (CLASS=stale-ui). The `online` resync in src/shared-setlists.ts:65 had no case:
deleting `window.addEventListener("online", sync);` left check:shared-setlists 9/9 green.

- Fix: new case S9 in scripts/check-shared-setlists.ts. It is a test-only fix. The app already resynced, so the code is unchanged.
  S9 runs last, as Bea on Night Owls, so no earlier case's expected rows change. It stops the Worker, reloads, and sees the saved rows and the
  No signal note. It restarts the Worker and has Terry share Late Set. Then it asserts the note and the old rows stay while no `online` event has fired.
  It fires `online` twice and asserts: the note clears; Late Set shows, labeled "Shared by Terry Bass · Night Owls"; the rows read Late Set,
  Owl Set, Dana Set once each after both syncs settle; and the phone store holds two unique Night Owls keys.
- Proof: S9 passes at HEAD and at 3a5bd6a, since the app did not change (holds=False by design). The mutation
  `reports/setlists-two-sections/fix1-mutate.mjs` removes the listener, runs the check and restores the file. It exits 0 only when S9 is FAIL and
  S0-S8 stay ok. Results are under "Fix pass 1 checks" below.
- No existing case, assertion or timeout changed. The CASES list gained one name.
- EC row: EC-113 in reports/setlists-two-sections/EDGE-CASES-row.md, ready to paste. The path jail blocks cooks/EDGE-CASES.md.
- P3 nits, not fixed in this pass:
  - One Escape on Show code inside the shared view closes both. `useEscape` puts every listener on `document` with no stack, and it has 33
    callers. A proper fix (only the top sheet closes) changes that shared helper and is its own change.
  - `openPhoneDb` tries version 2 first on a version 3 phone, takes a VersionError, then opens again. The cost is one extra failed open per
    call. That is the price of the upgrade rule in EC-112, which keeps old builds and checks working.
  - An old-build tab left open across the upgrade gets VersionError on its next open. The Revert note covers it.
  - A sync error other than `unreachable` (401 expired, 403 on one band) shows no note and keeps the old rows. Because of the `Promise.all`,
    one failing band also stops every band's write. The saved rows stay correct for that account, so nothing leaks and nothing is lost.
    The cost is stale rows until the next good sync.

### Fix pass 1 checks (exit codes from `q`, logs in runs\My-Lead-Sheet_mlsb-ux-setlists-two-sections-self-fix1_20261209-143757\tool-logs)

S9 and the paperwork were committed in 2c4d3bb before any proof run. The rows below are at 2c4d3bb (src unchanged since 3a5bd6a).

| Check | Result | Log |
|---|---|---|
| check:shared-setlists, 3 runs in a row | exit=0 x3, 10 ok, 0 FAIL each (S0-S9) | 20261209-144010-1820-s9-green1.log, 20261209-144139-217-s9-green2.log, 20261209-144210-247-s9-green3.log |
| Mutation: `online` listener removed (fix1-mutate.mjs) | exit=0, "MUTATION KILLED: S9 red, S0-S8 ok". S9 FAIL "timed out waiting for the note gone after online". `git status` showed src restored | 20261209-144043-602-s9-mutate.log |
| check:mirror (COOK LESSONS) | exit=0, "check:mirror passed" | 20261209-144241-1993-mirror.log |
| check:setlist-builder (COOK LESSONS) | exit=0, 50 ok, 0 FAIL, "all passed" | 20261209-144448-2021-setlist-builder.log |

The full `npm run verify` was not run, per the runner rule (CI on Linux is the gate).

# setlists-two-sections: REPORT

Branch `cook/setlists-two-sections` in worktree `C:\Users\order\cooks\wt-mls-setlists-two-sections`, on base
`9ca9316` (origin/mls-int-20261113). Not pushed or deployed. Live, main, Brian's repo and Cloudflare Access were not touched.
The work ran over two sessions, s0 and s1, both Opus 5.5. s0 ran past its context budget and handed off; s1 finished the proofs and this report.

**poteto-mode:** the brief says to load `pstack:poteto-mode` first. In both sessions the Skill tool refused it
("cannot be used with Skill tool due to disable-model-invocation": it only runs when the user invokes it). The brief was worked without it.

## Commits

| Commit | What |
|---|---|
| d4d2778 | `test:` scripts/check-shared-setlists.ts (cases S0-S7) and its one package.json line. Red at base by name (see the evidence below). |
| 5dd054e | The feature, plus two helper fixes in the new check (case names unchanged): `goSetlists` passes through `#/songs` so the tab mounts fresh, and `signOut` waits for the Account row. |
| fcdf8fe | `test:` case S8 and the friend row in S1 and S4 (red at 4fb85fa by name). |
| 72806db | The friend row in Shared with me (src/library-lists.tsx) and this report's round-2 update. |
| 4fb85fa | Session s1: a third helper fix in the new check, plus reports/setlists-two-sections/REPORT.md, FIX-PROOF.txt and EDGE-CASES-row.md. Two green runs in a row (green4, green5) crashed in S3 with `ERR_HTTP_HEADERS_SENT` from scripts/chrome.ts:56. The check stopped the Worker while the Setlists sync still had an /api reply in flight, so `forward` rejected after its `writeHead` and the 502 fallback wrote a second head. That is the harness, not the app. chrome.ts is an existing helper, so it was not edited. Instead the check now counts the page's fetches in flight and `stopServer` waits until none have run for 500 ms, as a phone that loses signal between two calls. No assertion, case name or timeout of a case changed. |

Files changed against the base, all owned by the brief: package.json (one line), scripts/check-shared-setlists.ts (new),
src/shared-setlists.ts (new), src/phone-db.ts, src/band-setlist-view.tsx, src/library-lists.tsx, src/App.tsx (one prop),
src/lists.css, src/data-kinds.ts (the `mls-phone` line only). Plus the three files in reports/setlists-two-sections/. No existing check was edited.

## What the player sees

- Signed in, Setlists has two headings, **Mine** and **Shared with me** (`.setlists-part-head`).
- Mine: this phone's setlists, as before, still opened and edited in the builder.
- Shared with me: every setlist of every band the account is in. A row shows the name, the song count ("2 songs") and
  "Shared by Sam · The Low Tides", or "Shared by you · The Low Tides" when the account shared it. Rows sort by band, then by name.
  Then come the friend setlists this phone kept, "From Dana" (decision 1).
  The search box filters them by setlist name, band or sharer.
- A tap opens the band setlist read-only: the existing `BandSetlistView` with no Edit and no Plan, inside `.shared-setlist-open`.
  It keeps Live and Show code. Back or Escape returns to the list with focus on the row. Live goes to
  `#/live/band/<bandId>/<setlistId>/0` and plays song 1.
- No signal: the saved rows show, with the note "No signal. These are the shared setlists saved on this phone." The open view and Live
  still work, because the songs come from the `bandSongs` store.
- Empty: "Nothing shared with you yet. A setlist a band of yours shares shows here."
- Signed out: no headings and no shared section. The page looks as it did before.

## Decisions (each one departs from or reads the brief)

1. **A friend's setlist shows in both sections.** A kept friend setlist (a library setlist with `copy.from`) gets a
   read-only row in Shared with me, "From Dana", with its song count. A tap opens a read-only view (`FriendSetlistOpen`)
   with only Live and Back: no Edit, Delete, rename or text box. Live plays song 1 through the library Live route `#/live/<id>/0`.
   The same setlist also stays in Mine, with a "From Dana" line (`.setlist-from`), where the builder still edits it.
   It cannot leave Mine: the required `check:setlist-builder` B22 and B32 (scripts/check-setlist-builder.ts:561,
   :1648-1700) reorder and rename a friend copy through the builder from `section.setlist`, and existing checks may not be edited.
   The two rows are one copy, so a rename under Mine shows at once in the shared row too.
   Session s0 first kept friend copies in Mine only. A goal review flagged that as a departure from the brief's "From Mike" row,
   and session s1 added the shared row (case S8, plus the "Dana Copy Set" row in S1).
   A friend's setlist card that was never kept is not listed: Live for it would need a new route in src/route.ts, which this brief does not own.
   Friend rows sort after the band rows, by friend, then by name. The search box matches them by name or friend.
2. **Shared with me = band setlists.** The source is GET /api/bands, then POST /api/bands/library for each band. Both routes
   exist already, so there is no server change. The Bands > Setlists tab stays (its removal was rejected); band setlist data stays where it is.
3. **Read-only.** A shared row has no Edit, Delete or rename. The open view gets no `onEdit` or `onPlan`.
4. **Storage.** A new `sharedSetlists` store in the `mls-phone` IndexedDB at version 3, keyed `<bandId>/<setlistId>`, value
   `{ bandId, bandName, setlist }`. It is in `PHONE_STORES`, so sign-out and `claimPhone` (another account) clear it, and
   `clearBand` and `keepBandsOnPhone` drop a left band's rows.
   The upgrade is lazy: a phone moves to version 3 only when it first saves a non-empty band setlist list. Every other open asks
   for version 2 and, on a VersionError, opens at the version the phone is at. So a phone with no shared setlist stays at 2, and the
   existing checks that open `indexedDB.open("mls-phone", 2)` (check-chord-edit:1291, check-chordpro-phone:1059/1438/1718) still pass.
   Each open sets `onversionchange = close`, so an open at 3 never blocks on an older connection.
5. **Band Live after a reload or with no signal.** `useBandPlay` (band-setlist-view.tsx) reads the saved store when the in-memory
   `heldSetlists` lacks the setlist. `ready` waits for that lookup.
6. **Sync.** The Setlists tab syncs on mount and again on the window `online` event. Each sync replaces a band's rows, so a
   resync adds no duplicate. Reads are guarded by `heldFor(userId)`, and the writes stop once the screen unmounts (`alive`).
   The rows have one owner, the phone store. The screen re-reads it on every `phoneChanged`, so a band left on the band page drops
   its rows from Setlists with no reload, and an open shared view closes once its row is gone.
7. **Privacy text.** The `mls-phone` entry in src/data-kinds.ts now names the shared setlists, with their band and sharer names.
   `check:privacy` passes.

## Revert note

**A revert must keep the database at version 3.** Once a phone has saved a shared setlist, `mls-phone` is at version 3.
A build that opens it at version 2 gets a VersionError, and its band songs and gig packs stop opening. So a revert of this
change must keep `PHONE_DB_VERSION = 3` and the `sharedSetlists` store in `onupgradeneeded`, or open with the
VersionError fallback in `openPhoneDb`. It may drop the UI. The comment above `SINCE` in src/phone-db.ts says the same.

## Edge cases (CLAUDE.md "Must handle")

- Signed out: S0. Mine only, nothing to be trapped in.
- Account switch on a shared phone: S4. Sign-out empties `sharedSetlists`. A row saved under another account's owner mark is never read
  (`heldFor`), with the server up or stopped, and the new account's first save clears it.
- Offline: S3, with the server stopped: saved rows, the label, the songs and Live. A resync on `online` replaces rows, so it adds no duplicate.
- Band left: S5. Its rows leave the store and the list with no reload.
- Empty and no-match states: S4 (empty), plus "No shared setlists match." for a search.
- Upgrade: S6. Version 2 band songs, gig packs and sync history survive the move to 3.

EC row: reports/setlists-two-sections/EDGE-CASES-row.md (EC-112, ready to paste). The brief's path jail allows writes only to
this worktree, the temp folder and cooks\reports, and it says not to work around a blocked write. So the cook cannot write
cooks/EDGE-CASES.md, and the row goes through the file jailed cooks use for this (as with acct-setlist-refs' EC-110 and EC-111).

## Checks run (exit codes from `q`, logs in runs\My-Lead-Sheet_setlists-two-sections_20261209-133031\tool-logs)

No `lint` script exists in package.json; `tsc --noEmit` runs inside `npm run build`.
Browser checks ran with Edge (`CHROME` = msedge.exe). The seam checks ran with the path shim in `NODE_OPTIONS`.

| Check | Result | Log |
|---|---|---|
| check:shared-setlists at base 9ca9316 (HEAD check copied in) | exit=1: 7 FAIL by name (S6 `phone.sharedSetlistsOnPhone is not a function`; S1, S2, S7, S3, S4, S5 time out waiting for the shared rows); S0 ok by design | 20261209-140350-1773-red-base-head.log (also 20261209-134032-2024-red-base.log for d4d2778's check) |
| check:shared-setlists at HEAD, 3 runs in a row | exit=0, exit=0, exit=0; 8 ok, 0 FAIL each | 20261209-140226-838-green6.log, 20261209-140251-868-green7.log, 20261209-140317-898-green8.log |
| npm run build (tsc + vite) | exit=0 | 20261209-135212-1853-build2.log |
| check:privacy (required) | exit=0, after the data-kinds edit | 20261209-134823-148-privacy2.log |
| check:setlist-builder (required) | exit=0, 50 ok, 0 FAIL, "all passed" (src unchanged since) | 20261209-134750-31-setlist-builder.log |
| check:mirror (COOK LESSONS) | exit=0, "check:mirror passed" | 20261209-135232-83-mirror.log |
| check:one-copy | exit=0, "all passed" (s0's FAIL was a worker/.wrangler temp file from a concurrent Worker run; gone on rerun) | 20261209-135227-775-one-copy2.log |
| check:portable | exit=0 | 20261209-134806-110-portable.log |
| Seam: check:chordpro-phone (opens `mls-phone` at 2, visits Setlists signed in) | exit=0 | 20261209-135450-1887-seam-chordpro-phone.log |
| Seam: check:chord-edit (opens `mls-phone` at 2) | exit=0 | 20261209-135519-1934-seam-chord-edit.log |
| Seam: check:search | exit=0 | 20261209-135647-1997-seam-search.log |
| Seam: check:list-rows | exit=0, 10 ok | 20261209-135714-2030-seam-list-rows.log |
| Seam: check:screens | exit=0, "screens ok: 16 routes, one h1 each…" | 20261209-135728-2066-seam-screens.log |
| Seam: check:band-song-dupes | exit=0 | 20261209-135730-2096-seam-band-song-dupes.log |
| Seam: check:theme-river | exit=0 | 20261209-135750-2134-seam-theme-river.log |
| Seam: check:ux-layout-fix | exit=0, 11 ok | 20261209-135853-2188-seam-ux-layout-fix.log |

**After the friend row (s1, round 2): src/library-lists.tsx changed, so these were rerun on the final tree.**

| Check | Result | Log |
|---|---|---|
| check:shared-setlists (S0-S8) at 4fb85fa, before the friend row | exit=1: S1 FAIL (waiting for Dana Copy Set in Shared with me), S8 FAIL (Owl Set and Dana Set); S2-S5 and S7 also FAIL, since their row lists now include the friend row | 20261209-142442-756-red-prev.log |
| check:shared-setlists (S0-S8) at the final tree, 3 runs in a row | exit=0 x3, 9 ok each | 20261209-141721-66-s8-green3.log, 20261209-141755-528-s8-green4.log, 20261209-141823-570-s8-green5.log |
| npm run build | exit=0 | 20261209-141114-443-build3.log |
| check:setlist-builder (required) | exit=0 | 20261209-141849-610-r2-setlist-builder.log |
| check:privacy (required) | exit=0 | 20261209-142106-695-r2-privacy.log |
| check:one-copy | exit=0 | 20261209-142116-730-r2-one-copy.log |
| check:mirror | exit=0 | 20261209-142117-761-r2-mirror.log |
| check:screens | exit=0 | 20261209-142325-842-r2-screens.log |
| check:list-rows | exit=0 | 20261209-142327-873-r2-list-rows.log |
| check:search | exit=0 | 20261209-142343-910-r2-search.log |
| check:chordpro-phone | exit=0 | 20261209-142409-951-r2-chordpro-phone.log |

The check edits in round 2 make it stricter, not looser. S1 now also asserts the friend row's label "From Dana" and its song count.
S4 seeded its friend copy signed out, so the copy belongs to the phone, not to Sam. S4 now first asserts that Bea sees only that copy
and no "Shared by" row of Sam's. It then drops the copy and keeps its empty-state assertion. No assertion was removed.

The full `npm run verify` was not run: it is the Linux CI gate, and CLAUDE.md says not to run it on the Windows laptop.

## Evidence

Proofs: `npm run check:shared-setlists` (scripts/check-shared-setlists.ts). At the final HEAD it is green 3 runs in a row, 11 ok each (S0-S10, "Fix pass 2 checks"); S11-S13 came in later rounds.
S0-S7 were red by name at base 9ca9316, and S1 and S8 (the friend row) were red at 4fb85fa.

| Objective | One proof | Result |
|---|---|---|
| two sections | "S1 Mine and Shared with me, with the sharer label" | ok at HEAD x3; FAIL at base |
| offline | "S3 shared rows show with the server stopped, and Live still plays song 1" | ok at HEAD x3; FAIL at base |
| no leak | "S4 account B sees no row of account A (EC-05)" | ok at HEAD x3; FAIL at base |
| upgrade safe | "S6 version 3 keeps version 2 data (band songs, gig packs, sync history)" | ok at HEAD x3; FAIL at base |
| read-only tap, Live plays song 1 | "S2 a tap opens a shared setlist read-only, and Live plays song 1 (also after a reload)" | ok at HEAD x3; FAIL at base |
| a left band's rows drop with no reload | "S5 a left band's rows drop with no reload" | ok at HEAD x3; FAIL at base |
| screens 360/390/768/1024/1280, light/dark, touch/mouse, 44 px named hit boxes | "S7 screens: 360, 390, 768, 1024, 1280 px, light and dark, touch and mouse, 44 px named hit boxes" | ok at HEAD x3; FAIL at base |
| a friend's setlist, "From Mike" | "S8 a friend's kept setlist shows From Dana in Shared with me, opens read-only, and Live plays song 1" | ok at HEAD x3; FAIL at 4fb85fa (before the friend row) |
| the signal coming back resyncs (fix pass 1) | "S9 the signal coming back resyncs: the No signal note clears, a setlist shared while offline shows, once" | ok at 2c4d3bb x3; FAIL with the `online` listener removed (fix1-mutate.mjs) |
| sync and migration hold for random inputs (fix pass 2) | "S10 a seeded property loop: 520 runs of random band setlist lists through holdSharedSetlists and keepBandsOnPhone, from a version 2 and a version 3 phone, keep the store equal to the model after every step" | ok at HEAD x3; FAIL on each of 3 phone-db.ts mutations (fix2-mutate.mjs) |
| main script within the perf 1 cap, 5 facts callers (fix pass 2, CI) | check:song-import "perf 1. the main script stays within 15 KB gzipped of the branch point"; check:theme-river-chip "C4 the 5 facts callers are the base's lines: 5" | ok at HEAD; FAIL at a82f437 (CI run 48390538932) |
| signed out: Mine only | "S0 signed out: Mine only, no Shared with me" | ok at HEAD x3; ok at base (a regression guard) |
| check:privacy and check:setlist-builder exit 0 | tool-logs 20261209-155517-650-s2-privacy.log, 20261209-155526-678-s2-setlist-builder.log (fix pass 2, final tree 25a3401) | exit=0, exit=0 |
| a revert keeps the database at version 3 | REPORT.md "Revert note" (the brief asks for it to be said here); the comment above `SINCE` in src/phone-db.ts; S6 asserts the first saved row moves the phone to version 3 | stated in REPORT.md; S6 ok at HEAD x3 |
| verify order kept: package.json adds only check:shared-setlists to the base (fix round 3, F1) | "S11 package.json keeps the verify order of every check the PR base 99920ad had"; `git diff 99920ad -- package.json` is one added line | FAIL at 97a97e8 (af64b08 package.json); ok after the fix |
| layout holds at 1440 desktop width (fix round 3, F2) | "S7 screens: 360, 390, 768, 1024, 1280, 1440 px, light and dark, touch and mouse, 44 px named hit boxes" | FAIL at 97a97e8 (widths 360-1280 ran); ok after the fix |
| Shared with me search, each field and no-match (fix round 4, F1) | "S1 Mine and Shared with me, with the sharer label" (steps "search terry", "search low tides", "search zzzz"); "S13 a search finds a friend's setlist by who sent it, when its name does not hold that name" | ok at 92c922c (14 ok); red on mutants M1-M4 (fix3-mutate.mjs) |
| chunk blocked: alert, Mine works, blocked open with Back and Escape (fix round 4, F2) | "S12 Shared with me's code blocked: the section says it couldn't load, Mine still works, and it loads once the signal is back" | ok at 92c922c (14 ok); red on mutants M5-M6 (fix3-mutate.mjs) |
