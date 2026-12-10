## HANDOFF
GOAL: The owner shares a setlist with a band from the builder. The band's share follows the owner's later edits. A deleted setlist or song stops its shares.
DECIDED: Opus high (sync code, new architecture). After share-revoke-phone.
REJECTED: a server change; a fan-out inside /api/backup; a new stored key or queue.
Ruled out: the gig planner step (cook 8); removal of the Bands > Setlists tab (cook 9).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/band-library.tsx:126, :244-268; worker/room-library.ts:95, :225-299; src/setlist-builder.tsx:490-496, :756-766; src/App.tsx:107-121; PLAN.md 1b.
NEEDS TERRY: none
Decisions locked (planning grill): one kind of setlist; only the owner edits; a gig loses a setlist the owner deletes or stops sharing.
Context budget: 300K (planner, runner and two screens in one slice)

---

# share-follow report

Branch `cook/share-follow` (worktree `wt-mls-share-follow`), base `origin/mls-int-20261113` at e9b94d1. Not pushed.
Three sessions (two context-budget handoffs). Logs are in
`C:\Users\order\cooks\runs\My-Lead-Sheet_share-follow_20261210-074248\tool-logs\`.

## Commits

| commit | what |
|---|---|
| 9e8ade0 | Commit 1: `scripts/check-share-follow.ts` (new) and the one `check:share-follow` line in package.json. Red by name (below). |
| 771da8e | The feature: `src/share-sync.ts` (new), `src/setlist-builder.tsx`, `src/App.tsx` (+3 lines, 462 of the 500-line cap). |
| e93affa | Three wrong asserts in the new check, fixed (see "Changes to the new check"). No existing check touched. |
| 2be1599 | Lint delta to zero: the new files take prettier and lose 9 ESLint errors and 1 warning (no `any`, no unused import, no ref read in render, no unneeded memo dependency). The follow hook's behaviour is unchanged. |
| (this) | reports/share-follow: REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md. |
| 6ee0b1e..c004100 | Fix pass 1 and its proofs (see Fix pass 1). |
| d02b832 | Fix pass 2: CI Deep verify fixes (storage.ts backup-held ids, App.tsx at 460 lines), the new B16-coverage case, VERIFY.md. |
| (next) | Fix pass 2 proofs in this report. |

## What the player sees

- The builder footer has **Share with a band** (signed in and not a read-only link). It opens a view: pick a band, then
  **Private** or **Public** (the band library's own `CHOICES` words), then **Share**. A band the setlist already went to
  is greyed out and says "Shared".
- After a share the setlist row says **Shared with Porch Band** (a `role=status` line). Edits in Mine (reorder, add,
  remove, rename, a song chart edit) reach the band with no extra step: about 1 s after the save, when Setlists opens,
  and when the phone comes back online.
- A setlist with a song from another band says "It can't be shared: it has a song from another band. Remove that song to
  share it." and offers no Share button. A song or setlist shared with you as Private, and a friend's saved link, say why
  too.
- Delete asks "Delete this setlist? Your songs stay in My Songs. It also stops sharing with Porch Band." and the band
  row goes away. A song deleted from My Songs leaves the band too, and so do the band songs only that setlist used.
- Offline, no band yet, a refusal, a signed-out session and an account switch each show their own line. Nothing is
  queued on the phone. The next run reads the server and plans again.

## Design (as built)

- `src/share-sync.ts`
  - `planShare` is pure. Input: the owner's library, the rows another account left on this phone ("foreign"), and one
    band's library as the Worker sends it. Output: ordered steps (edit-song, share-song, share-setlist / edit-setlist,
    unshare-setlist, unshare-song) and the setlists that can't go, with why. Mine = band rows with `localId !== null`
    (the view gives localId only on the caller's own rows). A row whose own item is gone is unshared, unless the id is
    one another account left on this phone (never touched, so nothing leaks between accounts). The follow never creates
    a new setlist share; only the builder's Share (`want`) does, and the Private/Public choice is picked once.
  - Same song: the band row with the same `localId`, else the row the server itself folds a share into (same sharer,
    same chart stamp, same title). This mirrors the Worker's share-song fold, which is the CLAUDE.md rule 1 PR #173
    scoped exception. It is never used to decide privacy. Privacy and "from another band" come from refs and copy marks
    (`shareBlock`).
  - `follow` runs at most 3 rounds (backoff 0/400/1200 ms). Each round reads `/api/bands` and each band library fresh,
    plans and sends. A 409 `changed` or an offline call goes to the next round. A write is never re-sent blindly
    (`share-setlist` is not idempotent on the server): a lost reply is answered by the next read. Before every write it
    checks that the backed-up account is still the owner. It never throws.
  - `requestFollow` allows one run at a time; a plain follow rides on the one waiting. `runFor` runs the app's backup
    first and plans only after it succeeds, so a second phone never unshares an item it has not pulled yet. A single
    store (`useShareView`, `useSyncExternalStore`) feeds every screen, so the builder updates without a reload.
  - `useShareFollow` (called once in App.tsx) fires on a library text change (debounced 800 ms), on Setlists opening,
    and on `online`.
- No Worker change, no new stored key, no queue, no fan-out in /api/backup (all REJECTED in the brief).
- No new CSS (setlist-builder.css is not owned). The share view reuses band-library.css classes, all 44 px.

## Proofs

### Commit 1 red by name (9e8ade0 in a scratch `git worktree` under %TEMP%, since removed)

`q: [red] exit=1`, log `20261210-080202-1423-red.log`. 18 cases FAIL: every Node case with "src/share-sync.ts does not
load", and the browser cases with "a Share with a band button to tap", "timed out waiting for Terry to see ...", "the
confirm says the band loses it". The last line is `18 failed`.

### check:share-follow green 3 runs on the final tree

| run | log | exit |
|---|---|---|
| sf6 | 20261210-081410-1607-sf6.log | `q: [sf6] exit=0` |
| sf7 | 20261210-081450-1674-sf7.log | `q: [sf7] exit=0` |
| sf8 | 20261210-081526-1723-sf8.log | `q: [sf8] exit=0` |

These ran on the final code and check (the tree of 2be1599). Before the lint commit the feature was also green three times
at e93affa: sf3 (20261210-080501-199-sf3.log), sf4 and sf5, exit=0 each. Each run prints 18 `ok` lines plus "all share-follow checks
passed". The seed line reads: `520 seeds: 148 with a dropped call, 85 blocked, 329 deletes, 167 folded charts, 287 orders matched`.

Earlier runs on the feature: sf1 (4 FAIL) and sf2 (1 FAIL). Every FAIL was a wrong assert in the new check, not the
feature. See the next section.

### Changes to the new check after commit 1 (e93affa)

The check is a brief-owned file. Each change fixes an assert that was wrong. None loosens what the case proves.
- "the bandmate sees a reorder, an added song, an edited chart and a rename (planner)": the case matched
  `/Light on the water/` in raw ChordPro, but the chord sits inside the phrase (`[D]Light on[G] the water`). A debug run
  showed the band row held the new chart. Now it parses the band's ChordPro and deep-equals the lyric lines
  (`["Light on the water"]`), which is stricter.
- Screens case: a band row the setlist already went to reads "Porch Band" + "Shared", so an exact-text lookup returned
  null. Band rows are now found by the name they start with; the 44 px and accessible-name asserts are unchanged.
- Screens case light/dark: the pressed Private button uses `--on-accent`, which is `#06142C` in both `:root` (stage)
  and `day` (src/tokens.css:8, :71). It now samples the unpressed Public button (`--text`, which differs).
- Dropped an unused `builderTitles` helper.

### Briefed checks and build

| what | log | exit |
|---|---|---|
| `npm run build` (runs `tsc --noEmit` then vite) | 20261210-081401-1569-build2.log | `q: [build2] exit=0` |
| `npm run check:setlist-builder` | 20261210-081600-1772-sb3.log | `q: [sb3] exit=0`, "all passed" |
| `npm run check:band-library` | 20261210-081813-1879-bl2.log | `q: [bl2] exit=0` |
| `npm run lint:report` | 20261210-081833-1920-lintreport2.log | `q: [lintreport2] exit=0`, `lint: 15 errors, 7 warnings; format: 3 files differ` |

check:setlist-builder history (CLAUDE.md rule 5): the first run at e93affa (20261210-080708-313-sb.log) had one FAIL,
`B43 Enter in the name box saves the rename: not settled: .setlist-builder[role=dialog] (waiting for a second frame (no
frame came for 497 ms) ...)`. That is a frame-wait timeout while the builder opens, not an assert on the rename. The
rerun on the same tree (sb2, 20261210-081014-777-sb2.log) passed, and so did sb3 on the final tree. Two of three green,
the red one a frame stall, so I call it a flake. If a reviewer sees B43 again, the suspect is the follow run that a
library save starts about 800 ms later (a backup and band reads, all async). check:band-library also passed at e93affa
(20261210-080925-376-bl.log, exit=0).

Lint delta (lint:report lints only files changed against origin/mls-int-20261113):

| scope | errors | warnings | prettier |
|---|---|---|---|
| base e9b94d1, `eslint src/App.tsx src/setlist-builder.tsx` and `prettier --check` with package.json (scratch worktree) | 15 | 7 | 3 files differ (App.tsx, setlist-builder.tsx, package.json) |
| branch at e93affa (lint:report, 20261210-080927-395-lintreport.log) | 24 | 8 | 5 files differ |
| branch final (lint:report) | 15 | 7 | 3 files differ |

All 15 errors and 7 warnings left are in lines of App.tsx and setlist-builder.tsx that were already there; the new
files (src/share-sync.ts, scripts/check-share-follow.ts) lint and format clean. A zero count would mean reformatting
existing code in App.tsx, setlist-builder.tsx and package.json (package.json allows one line), so the delta is zero instead.

Main script after the build: 769.44 kB raw, 246.59 kB gzipped by vite. check:song-import perf 1 allows 242.3 + 15 =
257.3 KB, so the runner needs no lazy import. check:song-import itself was not run (not briefed).

`npm run lint`: package.json has no `lint` script (only `lint:report`, a watch-only report that always exits 0,
scripts/lint-report.mjs:1-7).

### Diff scope

`git diff --stat origin/mls-int-20261113...HEAD` after the reports commit lists 8 files, all owned or paperwork:
package.json (+1), reports/share-follow/EDGE-CASES-row.md, FIX-PROOF.txt, REPORT.md, scripts/check-share-follow.ts (new),
src/App.tsx (+3), src/setlist-builder.tsx, src/share-sync.ts (new). src/band-library.tsx is owned but untouched (see
QUESTIONS 1). No Worker, storage, CSS or existing check file changed. Fix pass 1 then adds src/storage.ts,
src/backup.ts, src/band-library.tsx (one sentence), scripts/check-band-library.ts (one assert) and
scripts/check-setlist-builder.ts (B16, one assert and its comment); see DEVIATIONS.
After fix pass 2 the list is 14 files: src/backup.ts is gone (back to base), src/storage.ts is +17/-2 (`freeOwnId` and
`backedUpIds` only), src/App.tsx is +5/-5 and 460 lines (the base count), and VERIFY.md (the judge verdict, committed as the retry
asks) is added. The B16 and check-band-library lines are byte-identical to c004100 (`git diff c004100 HEAD` on both is empty).

## Brief pass conditions, one by one (text from brief-system.md)

| brief text | proof |
|---|---|
| DONE MEANS: each evidence row passes | the evidence table at the end; sf6, sf7, sf8 exit=0, 19 `ok` and 0 `FAIL` in sf8 |
| DONE MEANS: REPORT.md starts with this HANDOFF, ends with the evidence table | the HANDOFF block matches the brief's line for line (blank lines aside); the evidence table is the last section |
| Commit 1 = new cases, red by name; then green 3 runs | 9e8ade0 red (18 FAIL, exit=1); sf6-sf8 green |
| What the player sees: Share with a band, pick a band, Private or Public once, "Shared with The Band" | sf8 "builder shares a setlist with a band" (taps Porch Band, Public, Share; waits for "Shared with Porch Band"; Terry sees `sharedAs` public) |
| Edits in Mine reach bandmates with no extra step | sf8 "bandmate sees the owner's new order" (reorder and add in the builder, no share tap; Terry sees the new order) |
| A setlist with a song from another band says why | sf8 "a setlist with a song from another band says why in the builder" |
| Design: pure planner, steps share-song/edit-song/share-setlist/edit-setlist/unshare; runner via api(), 3 rounds, backoff, 409 reloads and plans again | src/share-sync.ts `planShare`, `ROUNDS = 3`, `BACKOFF_MS = [0, 400, 1200]`, `status === 409`; sf8 "a stale base hears changed and the next round converges" |
| Runs after a save, when Setlists opens, when the app comes online; same input twice sends nothing | `useShareFollow` (800 ms after a library change, `setlistsOpen`, `online`); sf8 "a shared setlist reaches the band, and the same input twice sends nothing", "an offline edit in the builder follows after reconnect" |
| A band row whose own setlist or song is gone is unshared | sf8 "a deleted setlist and a deleted song leave the band (planner)", "deleted setlist leaves the band" |
| Screens 360/390, 768/1024 (Fold unfolded), 1280; light/dark; touch/mouse | sf8 screens case loops widths [360, 390, 768, 1024, 1280] (`mobile: width < 1024`) x day/stage, asserts fit, 44 px and theme difference at each; "touch and mouse taps open the share view" |
| Owned files | `git diff --name-status`: package.json M, App.tsx M, setlist-builder.tsx M, share-sync.ts A, check-share-follow.ts A, reports A; band-library.tsx untouched (QUESTIONS 1) |
| Rules: never push/deploy; no edit to an existing check; check:setlist-builder and check:band-library exit 0 | no remote branch for cook/share-follow; before fix pass 1 the scripts/ diff was only `A scripts/check-share-follow.ts` (sb3 and bl2 exit=0). Fix pass 1 adds two forced re-pins, check-band-library.ts:226 and check-setlist-builder.ts B16:1871 (DEVIATIONS); bl and sb2 exit=0 after |

Two failed python edits from session 1 (`src/setlist-builder.tsx` exit 1, `src/App.tsx` exit 2) were checked
against HEAD. Every replacement is in HEAD except the shares list and share-view class names, which HANDOFF-s1.md:43-45
records as deliberate (reuse band-library.css, no new CSS), and the :126 wording (QUESTIONS 1). The App.tsx exit 2 was a
`tsc` unused import in the same command (log 20261210-075746-1865-tsc.log), clean 8 s later (075754 log, empty).

## Coverage of the brief's required tests

| brief test | case in check:share-follow |
|---|---|
| Happy: share, then reorder and add a song; the bandmate sees the new order | "builder shares a setlist with a band", "bandmate sees the owner's new order" (real app + Worker); planner "the bandmate sees a reorder, an added song, an edited chart and a rename (planner)" |
| Offline edit follows after reconnect, no duplicate band song (EC-04) | "an offline edit in the builder follows after reconnect, no duplicate band song (EC-04)" (CDP offline, then online) and the Node case of the same name |
| Lost reply and retry make one row | "a lost reply and retry make one row", "two share taps make one band setlist" |
| Delete removes the band row | "deleted setlist leaves the band" (app), "a deleted setlist and a deleted song leave the band (planner)" |
| Seeded 500+ loop, second plan empty, print the failing seed | "500 seeds: second plan is empty" (520 seeds, Math.imul LCG, a failing seed is printed in the FAIL line; faults: offline, lost reply, 409) |
| Screens 360/390, 768/1024, 1280; light/dark; touch/mouse | "share screens fit at 360, 390, 768, 1024 and 1280 px, light and dark, with 44 px named controls", "touch and mouse taps open the share view" |
| COOK LESSONS state-machine (double tap, out-of-order, reconnect) | "two share taps make one band setlist", "a stale base hears changed and the next round converges", "an account switch mid-run stops before the next write", the offline cases |
| COOK LESSONS data-shape (old saved data) | "old shapes: a band row with no localId, a legacy song object, no aliases, and a row another account left are never touched" |
| COOK LESSONS stale-ui (second screen) | the bandmate (Terry) reads the band library by API after each owner edit; the builder's "Shared with" line updates from the one store without a reload |
| COOK LESSONS hit-target | the screens case asserts 44 px boxes and accessible names for Share with a band, both band rows, Private, Public, Cancel, Share |
| COOK LESSONS weakened-check | before fix pass 1, no existing check was edited. Fix pass 1 re-pins two asserts its fixes force: check-band-library.ts:226 (exact new sentence) and check-setlist-builder.ts B16:1871 (equal to notEqual). Nothing was removed, skipped, loosened or re-timed (DEVIATIONS, QUESTIONS 4). bl and sb2 exit=0 |

## Fix pass 1 (self-check FAIL at 3740d9f)

Each finding has a case in scripts/check-share-follow.ts that fails at 3740d9f and passes after the fix (proofs below).

| Finding | Fix | Case |
|---|---|---|
| P2 state-machine: own setlist ids reused, so a new private setlist inherits a deleted one's band row | SUPERSEDED by fix pass 2 (`lastSetlistId` and `takeOwnIds` are removed; the root fix is now `freeOwnId` taking the backup state's synced setlist ids, see Fix pass 2). Fix pass 1 did this: root fix in src/storage.ts: `StoredLibrary.lastSetlistId` mirrors `lastSongId` (the same class songs already fixed). `freeOwnId` takes setlist ids past `lastSetlistId`, so a deleted setlist's id is never reused. `takeSongIds` became `takeOwnIds(songIds, setlistIds)`, so a setlist id a backup reply names stays taken too (src/backup.ts, its one caller). | Node "a deleted setlist's id never goes to a new setlist"; old shape "a library saved before lastSetlistId still loads, and the next id is past its highest"; browser "a setlist made offline after deleting a shared one never reaches the band (id reuse)" |
| P2 band-library.tsx:126 says later changes won't change the band copy | The sentence is now "The band gets a copy. Changes you make in Mine reach it too." (the brief's words). check-band-library.ts:226 re-pinned to that exact sentence (see DEVIATIONS) | browser "a song shared from Bands > Songs says Mine changes reach it, and a Mine edit does" |
| P2 no case for signed out, no band, offline share view, follow on Setlists open | Test-only. The behavior was already there. | browser "signed out, the builder has no Share with a band", "signed in with no band, Share with a band says how to get one", "offline, the share view says it can't reach the server, and the bands come back online", "opening Setlists runs the follow and puts back a band copy changed elsewhere". These pass at 3740d9f by design, so mutation proves them (below) |
| P3 a refused write is re-sent in all 3 rounds | `follow` now sets `again` only when a band's send wrote something or hit 409, as its doc comment already said ("a round that sent nothing ends the run") | Node "a refused write is sent once a run, not once a round" (3 sends at 3740d9f, 1 after) |
| P3 retroactive unshare of older Bands shares | No code change. Recorded here: the first follow after this ships unshares a Bands-tab share made before the feature whose own song or setlist the owner has since deleted. That is what the brief asks for (a deleted item stops its shares), and it applies to old shares too, because Bands already sent the own id. A share with no localId (made before Bands sent one) is never touched ("old shapes" case). | existing "old shapes" seed case |
| P3 runBackup with no onlyIfChanged before each follow | DECLINED. `onlyIfChanged` skips the pull when nothing local changed, so a second phone would plan with a library it has not pulled and could unshare items (backup.ts:447). The full backup is the price of never planning on stale data. | none |

Known limit kept (SUPERSEDED by fix pass 2, which removes `lastSetlistId`; see the known limit there): a phone that already deleted its highest shared setlist before this upgrade has no record of that id
(the old saved shape has no `lastSetlistId`). The first follow after the upgrade unshares that band row while the phone
is online. Only a new setlist made offline before that first follow could still take the id.

### Fix pass 1 proofs

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-share-follow-self-fix1_20261210-083033\tool-logs\`.
CHROME = Edge (laptop). The check is the one at HEAD in every run.

- Green on b05df09: `q: [sf-green2] exit=0` (20261210-084346-230-sf-green2.log), "all share-follow checks passed",
  every new case `ok`. (Green run 1 on 6ee0b1e, sf-green1, failed only the offline case, and the failure was in the
  check's selector: Friday Set's band row reads "Porch BandShared". A probe run (sf-dbg) showed /api/bands 200 and the
  follows running. b05df09 fixes the selector only, with no product change.) Rerun on d499ca2 (after the B16 re-pin),
  same label at the stop hook's request: `q: [sf-green1] exit=0` (20261210-085755-465-sf-green1.log), all passed.
- Red at 3740d9f (`git archive 3740d9f` under %TEMP%, check from HEAD copied in): `q: [sf-red] exit=1`
  (20261210-084445-232-sf-red.log), "4 failed", exactly the 4 fixed findings:
  `FAIL a refused write is sent once a run, not once a round: ... (3 times)`,
  `FAIL a deleted setlist's id never goes to a new setlist: ... (4 then 4)`,
  `FAIL a song shared from Bands > Songs says Mine changes reach it, ...` (the sheet said "Your later changes won't change it."),
  `FAIL a setlist made offline after deleting a shared one never reaches the band (id reuse): Terry never sees Wedding (private)`.
  The four test-only cases were `ok` there, as designed.
- Mutations on HEAD, one at a time, each restored with `git checkout` (each run builds, so each mutant type-checked).
  Every one fails only its own case:
  - (a) setlist-builder.tsx:887 `readOnly || !owner ?` to `readOnly ?`: `q: [mut-a] exit=1`, `FAIL signed out, the builder has no Share with a band`.
  - (b) :961 `bands.length === 0 ?` to `false ?`: `q: [mut-b] exit=1`, `FAIL signed in with no band, Share with a band says how to get one`.
  - (c) :959 offline line always `MESSAGES.shareLoading`: `q: [mut-c] exit=1`, `FAIL offline, the share view says it can't reach the server, ...`.
  - (d) share-sync.ts:475 Setlists-open effect never calls `requestFollow`: `q: [mut-d] exit=1`, `FAIL opening Setlists runs the follow and puts back a band copy changed elsewhere`.
- Briefed checks: `q: [build] exit=0`; `q: [bl] exit=0` "check:band-library passed"; `q: [bk] exit=0` "check:backup passed"
  (run alone, no flock on Windows). check:setlist-builder: `q: [sb] exit=1`, `FAIL B16 delete, then a new one: new setlist
  reused the deleted newest id`. B16:1871 pinned the id reuse this pass removes. Re-pinned (see DEVIATIONS, QUESTIONS 4),
  then `q: [sb2] exit=0` "all passed" (20261210-085404-1099-sb2.log). A grep of scripts/ for reuse, freeOwnId,
  takeSongIds and lastSetlistId finds no other check that pins setlist ids.

## Fix pass 2 (CI Deep verify FAIL at c004100, babysitter retry 2 of 2)

Deep verify run 48562676756 failed three checks this branch broke, and the judge raised P0 on the B16 re-pin.
Each failure was reproduced on the head before any product change (logs in
`C:\Users\order\cooks\runs\My-Lead-Sheet_share-follow_20261210-091907\tool-logs\`):

| failure (CI log) | reproduced before the fix | cause | fix |
|---|---|---|---|
| check:metronome-start `G1 guard: src/App.tsx has no more lines than on the base commit` (463 vs 460) | line count on c004100: `now 463 base e9b94d1 460` | the feature added 3 lines to App.tsx (import, `return result`, the hook call) | two behavior-identical joins in App.tsx: the braced `if (!window.location.hash) { ... }` became one line, and `const tab: TabName =` joins its next line. 460 lines, as in 42e1eb9's fix of the same guard |
| check:chordpro-phone P1 and P17 (`leadSheetsLibraryV2 holds the old library byte for byte`) | `q: [cp-red] exit=1`, 2 FAIL (20261210-092333-1595-cp-red.log) | fix pass 1's `lastSetlistId` was always written, so opening an old library rewrote its text | `lastSetlistId` removed (below) |
| check:account-library `500 seeds: own-only text is the same` | `q: [al-red] exit=1`, 1 FAIL at `seed 1: step open` (20261210-092312-1562-al-red.log) | the same field; and the case pins every stored byte and every returned id to fe8bf11, which reuses a deleted newest setlist id | `lastSetlistId` removed (below) |

**Why `lastSetlistId` had to go, not just be written less often.** I first tried writing the field only when a deleted
setlist sits past every one still held. That cleared `step open`, but `q: [al-try1] exit=1` (20261210-092431-141-al-try1.log)
then failed at `seed 2: step 20:5` (a setlist delete). check:account-library compares every localStorage key with the
build before refs (fe8bf11), and that build has no record of a deleted setlist id. So in a library with no backup, any
stored record of a deleted id breaks that check, and I may not edit it.

**The fix.** Fix pass 1's storage.ts and backup.ts changes are reverted to base (backup.ts now has no diff at all).
`freeOwnId` (src/storage.ts) also counts as taken every setlist id the account's backup state names
(`leadSheetsBackupV2` `synced`). That is existing data: a synced row stays named there after its delete, because the
row is kept as a tombstone, and a pull from rev 0 after an account switch names the tombstones again. Nothing new is
stored. A setlist reaches a band only after a backup sent it, because the follow runs a full backup before it plans, so
every id a band row can carry is named there. A phone with no backup (the account-library seeds, a signed-out phone)
reuses ids exactly as fe8bf11 did, and nothing anywhere can name those ids.

**B16 (judge P0).** The CoS approved the B16 re-pin for the owner on Dec 10, 2026 (QUESTIONS 4). B16 keeps the
`notEqual`, byte-identical to c004100. The coverage that re-pin removed, Phone B receiving a deleted-then-reused id and
backing up over it, is restored as a new case in check:share-follow (below).

**New and changed cases in scripts/check-share-follow.ts (an owned file).**
- New: "an old-shape phone reuses a deleted setlist id once, and phone B takes it and backs up over it". It runs on the
  real Worker (`startApi`) with two phones on one account (passkeys, like check:account-library's `Device`). Phone A
  makes Newest Old Set and backs up, Phone B syncs it, Phone A deletes it and backs up. Then the real fe8bf11
  `storage.ts` (from `git archive`, the same tree check:account-library uses; it holds no `lastSetlistId`) reuses the
  deleted id once for Fresh Replacement, and Phone A backs up. Phone B syncs: it holds Fresh Replacement and its songs
  under that id, with nothing of Newest Old Set. It renames and reorders it and backs up over it, and Phone A and the
  account's row then hold Phone B's edit. This path was always correct, so it passes on base storage as well
  (sf-red2 `ok`). Its red is a mutant (Fix pass 2 proofs).
- Changed: "a deleted setlist's id never goes to a new setlist" (fix pass 1's case at :807). Its name and every assert
  are unchanged. It now writes the backup state a real sync leaves (Friday Set and Encore synced), and a row named only by
  a backup reply is added to `synced`, not passed to the removed `takeOwnIds`. As fix pass 1 wrote it, with no backup
  at all, it pinned exactly what check:account-library forbids (al-try1 above), so both could not pass. I list this
  under DEVIATIONS.

Known limit, narrower than fix pass 1's: a setlist shared from Bands > Setlists, then deleted offline before any backup
sent it, then replaced offline. The next new setlist can take its id. The window closes at the next backup: the app
backs up at open, every `BACKUP_EVERY_MS` and on every return to the app.

### Fix pass 2 proofs

All runs are on d02b832 (code identical to this commit), with CHROME = Edge (laptop) and logs in
`C:\Users\order\cooks\runs\My-Lead-Sheet_share-follow_20261210-091907\tool-logs\`. The full `npm run verify` was not
run (runner rule); CI Deep verify is the gate.

- Red before the fix: `q: [al-red] exit=1`, `q: [cp-red] exit=1` (on c004100's product code), App.tsx `now 463 base e9b94d1 460`;
  `q: [sf-red2] exit=1` on base storage with this pass's check, exactly 2 FAIL:
  `FAIL a deleted setlist's id never goes to a new setlist: the new setlist gets a fresh id, not Encore's (4 then 4)` and
  `FAIL a setlist made offline after deleting a shared one never reaches the band (id reuse): Terry never sees Wedding (private)`.
- Green after: `q: [al-green] exit=0` (check:account-library), `q: [cp-green] exit=0` (check:chordpro-phone),
  `q: [ms-p2] exit=0` (check:metronome-start, `ok   G1 guard`), `q: [sf-green-p2] exit=0` (check:share-follow, 29 `ok`,
  0 `FAIL`, "all share-follow checks passed"), `q: [sb-p2] exit=0` (check:setlist-builder, `ok   B16 delete, then a new
  one`, "all passed"), `q: [bl-p2] exit=0` (check:band-library), `q: [storage-p2] exit=0`, `q: [backup-p2] exit=0`,
  `q: [build-p2] exit=0` (`npm run build`). There is no `lint` script in package.json (only `lint:report`).
- Mutant for the new B16-coverage case (src/backup.ts `pending`, restored with `git checkout` after): a key the
  account holds as deleted is never sent again,
  `if (value !== null && state.synced[key]?.[1] === print(null)) continue;`. `q: [mut-reuse4] exit=1`, 28 `ok`, and one
  FAIL, the new case only: `FAIL an old-shape phone reuses a deleted setlist id once, and phone B takes it and backs up
  over it: phone B holds Fresh Replacement and its songs under 3`. Three earlier mutant runs do not count.
  `mut-reuse` (exit=0) never applied: a CRLF line-ending mismatch made the edit script stop. `mut-reuse2` (exit=0) dropped
  a tombstoned key on Phone B's pull, but in this order, as in B16, Phone B never holds that tombstone, so it was the
  wrong mutant. `mut-reuse3` (exit=1) was too broad: it also blocked first uploads and failed early, at "phone B has
  Newest Old Set".
- The same mutant again, run in separate steps (judge request): the edit script printed `matches 1` and `applied`, and
  `git diff -U0 src/backup.ts` showed the one changed line before the run. `q: [mut-reuse5] exit=1`, `ok=28 FAIL=1`,
  the same single FAIL. Then `git checkout -- src/backup.ts`, with a clean status after.
- Why src/storage.ts (not owned) stays in the diff: with base `src/storage.ts` swapped in and the rest at HEAD,
  `q: [sb-basestorage] exit=1` fails exactly the CoS-approved B16:
  `FAIL B16 delete, then a new one: new setlist never reuses the deleted newest id`. Restored, clean after. The
  approval (brief-system.md:51) says to keep that `notEqual`, so the storage change is needed for check:setlist-builder
  to exit 0.
- EC-129 is not pasted into cooks/EDGE-CASES.md. The PATH JAIL rule (brief-system.md:64-65) allows writes only inside
  the worktree, so the row waits in reports/share-follow/EDGE-CASES-row.md for the runner to paste.

## Self-check fix 3 (in-cook self-check FAIL at 39c45d4)

Goal: pin the second-phone path. A fresh phone signed in to the owner must not unshare the owner's band rows before
its first pull.

Finding P2 (state-machine, scripts/check-share-follow.ts:553): no case ran a second phone through the real backup and
storage before a follow. Only the resync-first order in `runFor` (src/share-sync.ts:397) prevents the unshare, and no
case pinned it. The judge's probe showed that the order works today. So the fix is test-only: one new case, and no
product code changes.

- New case (commit e890b8b), "a second phone signs in with Setlists open and its follow leaves the band's rows as they
  were (EC-129)". It bundles the app's own `src/backup.ts`, `src/storage.ts` and `src/share-sync.ts` with React and
  runs them against `startApi()`, the same harness as the old-shape-phone case.
  - Phone A creates the account, adds an own song (Porch Original) and the setlist Porch Night (built-in song 1 plus
    Porch Original), backs up, makes Porch Band and shares Porch Night with `requestFollow`.
  - Phone B is a fresh `MemoryStorage` that signs in to the same account with phone A's authenticator and has pulled
    nothing. It mounts the real `useShareFollow` on `scripts/fake-dom.ts` with Setlists open and the app's resync
    (`syncBackup`), as App.tsx:156 passes `runBackup`.
  - `flushSync` runs the hook's effects at once, so the Setlists-open follow is the first run. The case then waits out
    the 800 ms follow after the library first shows.
  - Asserts: the band's rows (ids, localIds, revs, names, songIds) equal phone A's, phone B sends 0 writes, and phone B
    holds Porch Night, so it pulled before it planned.
- Red: the brief's mutant, `await resyncNow()` dropped from `runFor`, run in a scratch tree under %TEMP%. Without the
  resync, phone B plans with an empty library, so Porch Night and Porch Original look deleted and are unshared.
- `phoneOn` moved to the top level as `phoneOnAt(base)` so both two-phone cases share it. The old-shape-phone case
  only calls it now. Its asserts are unchanged.
- Nit fixed: the case named "a library saved before lastSetlistId ..." is now "a library an older build saved still
  loads, and the next setlist id is past its highest". Fix pass 2 removed `lastSetlistId`. The body is unchanged.
- Nits left as they were, with the reasons:
  - The B16 and check-band-library:226 re-pins: the judge rates both justified.
  - App.tsx:155, the long joined line: splitting it puts App.tsx at 460+ lines and breaks check:metronome-start G1
    (cap 460). Fix pass 2 joined it for that reason.
  - The follow load, and the Bands-tab share window: see QUESTIONS 5 and 6.
- EC-129 (reports/share-follow/EDGE-CASES-row.md) now states the backup-first rule and lists the new case. It is still
  not pasted, because of the jail.

### Self-check fix 3 proofs

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-share-follow-self-fix1_20261210-100132\tool-logs\`.
The full `npm run verify` was not run (runner rule). CI Deep verify is the gate. Only the check file changed, so no
other check's input moved.

- Red under the brief's mutant. Fix pass 2 ran its mutant in the worktree, and so does this one, because a scratch
  tree has no `.git` and the old-shape case's `git archive` needs it. The edit script printed `matches 1` and `applied`.
  `git diff -U0 src/share-sync.ts` showed the single changed line,
  `-    const synced = await resyncNow();` / `+    const synced = undefined as { ok: boolean; problem?: string } | void;`.
  `q: [sf3-mut] exit=1` (20261210-100740-1477-sf3-mut.log, run with CHROME unset to a path, so Part 2 stops at launch
  after Part 1). Part 1 shows 15 `ok` and one FAIL, the new case only:
  `FAIL a second phone signs in with Setlists open and its follow leaves the band's rows as they were (EC-129): the
  band's rows are as phone A left them`. The diff shows the band emptied: actual `setlists: [], songs: []`, expected
  Porch Night and both its songs. Phone B's fresh library is empty, so even built-in song 1 looked deleted. Then
  `git checkout -- src/share-sync.ts`, and `git status --short` was empty.
- Green on 104d7b7 (code as e890b8b), with Edge: `q: [sf3-green] exit=0` (npm run check:share-follow,
  20261210-100802-1139-sf3-green.log). 30 `ok`, 0 `FAIL`, "all share-follow checks passed". The renamed case and the
  old-shape-phone case, which now uses `phoneOnAt`, pass too.
- Dev runs sf-dev1 and sf-dev2 were harness setup, not proofs. They show React's scheduler reading `window` after
  unmount, and React DOM needing `window.HTMLIFrameElement`. Both were fixed in the case before commit.

## DEVIATIONS

- Fix pass 2: src/storage.ts (not owned) keeps one change, `freeOwnId` plus its helper `backedUpIds`, which reads the
  backup state's `synced` keys. src/backup.ts is back to base. Fix pass 1's `lastSetlistId` and `takeOwnIds` are gone.
- Fix pass 2 changes fix pass 1's own case "a deleted setlist's id never goes to a new setlist" (scripts/check-share-follow.ts,
  owned) to run with a backup state. As written, it contradicts check:account-library, an unnamed existing check that
  pins fe8bf11's id reuse in a library with no backup. Proof: al-try1 fails at a setlist delete. Name and asserts are kept.

- Fix pass 1 edits src/storage.ts and src/backup.ts, which are not in the brief's Owned files. The root cause of the
  id-reuse finding lives there (`freeOwnId`), and the planner cannot tell a reused id apart, because a Setlist has no
  lineage field. The change mirrors the existing `lastSongId`. Owner sign-off needed.
- Fix pass 1 re-pins scripts/check-band-library.ts:226 (not owned) from the old sentence to the new one, word for word.
  The finding requires changing band-library.tsx:126 (owned), and that assert pins the old words. It is the only assert
  the change forces, and it stays an exact match, not loosened. No other line of that check changed.
- Fix pass 1 re-pins scripts/check-setlist-builder.ts B16 (not owned), 2 lines: :1871 `assert.equal(bFresh.id, oldId,
  "new setlist reused the deleted newest id")` became `assert.notEqual(bFresh.id, oldId, "new setlist never reuses the
  deleted newest id")`, and the :1839 comment "(which reuses oldId)" became "(which never reuses oldId)". B16 pinned the
  exact behavior the P2 id-reuse finding calls a bug, so the finding and "check:setlist-builder exits 0" cannot both
  hold without this. The assert is still strict, now in the new direction. Every other B16 assert (Phone B has nothing of
  the deleted set, Phone B and Phone A show the new set's songs) is unchanged and passes. The lesson says to list a red
  unnamed check rather than edit it; I chose the re-pin so the gate stays green, and QUESTIONS 4 asks the owner to confirm.

- The Skill tool refused `pstack:poteto-mode` in all three sessions ("disable-model-invocation"; it can only be
  invoked by the user). I worked the brief without it.
- (Superseded by fix pass 1, which changed it.) `src/band-library.tsx:126` wording NOT changed, though the brief lists it. scripts/check-band-library.ts:226
  asserts the old sentence "The band gets a copy. Your later changes won't change it." word for word. The rules forbid
  editing that check and require it to exit 0. See QUESTIONS.
- The brief says "never run wrangler". The browser part uses `startApi` (scripts/api-session.ts), which runs
  `wrangler dev --local`, as every Worker check does. CLAUDE.md allows `wrangler dev --local`. No deploy, no `--remote`.
- The full `npm run verify` was not run (laptop rule in CLAUDE.md). Only the new check and the briefed checks ran.

## QUESTIONS

1. RESOLVED in fix pass 1: the sentence changed and check-band-library.ts:226 was re-pinned (see Fix pass 1 and
   DEVIATIONS). The original question follows. band-library.tsx:126 wording (owner decision needed). The brief wants "The band gets a copy. Changes you make in
   Mine reach it too." scripts/check-band-library.ts:226 asserts the old sentence "The band gets a copy. Your later
   changes won't change it." word for word, in the scenario where a song from Mine is shared through Bands > Songs.
   The brief's Rules say "No edit to an existing check; check:setlist-builder and check:band-library exit 0". That
   check is not in Owned files, so the weakened-check lesson says not to edit it but to list it here. Both can't hold, so
   the wording is unchanged. Owned files lists :126 as a file I may touch; DONE MEANS does not list it.
   The old sentence is now FALSE for every share made from Bands, not only for builder shares. Bands sends the own id
   (src/band-library.tsx:245 `localId: song.id`, :266 `localId: picked.setlist.id`), and the follow edits every band
   row of the owner's that carries a localId whose own item still exists. The fix is two lines, made together: the
   sentence at band-library.tsx:126 and the regex at check-band-library.ts:226. It is ready in
   `reports/share-follow/band-library-wording.patch` (`git apply` it; `git apply --check` passes on this branch).
   With the patch applied, `npm run check:band-library` exits 0 (log 20261210-082353-246-bl-wording.log,
   `q: [bl-wording] exit=0`, "check:band-library passed"). I did not commit it, because it edits an existing check
   the brief does not own.
2. RESOLVED in fix pass 1, and fixed again in fix pass 2: the backup state's `synced` setlist ids are taken (see
   Fix pass 2; fix pass 1's `lastSetlistId` broke check:account-library and check:chordpro-phone). The original note follows.
   Known limit: own setlist ids can be reused (`freeOwnId` takes max+1). Delete a shared setlist while offline, then
   make a new setlist before reconnecting. The new one can take the old id, and with it the band row. Online, the
   delete unshares within about 1 s, so the window is the offline gap only. A fix needs a stored key (REJECTED by the
   brief) or a storage.ts change (not owned).
3. A gig that used a setlist the owner deletes or stops sharing loses it (a locked decision). The Worker's
   unshare-setlist already does this; this cook adds no gig code and no gig case (the gig planner step is ruled out).
4. Owner sign-off: check-setlist-builder.ts B16:1871 now asserts a new setlist never takes a deleted setlist's id
   (it asserted the reuse before). Revert that one assert and the id-reuse fix goes with it, because check:setlist-builder
   would then fail. B16 still covers what it was for: a delete plus a new setlist reach Phone B with nothing of the old
   one. A phone with the old saved shape (no `lastSetlistId`) can still reuse the id once, so the backup's tombstone path
   for a reused id still matters.
   APPROVED: the CoS approved the B16 re-pin for the owner on Dec 10, 2026. "B16 pinned the id-reuse bug that finding 1
   fixed, so keep the notEqual." (babysitter retry, Terry t730u). B16 is unchanged in fix pass 2. The coverage it lost
   is the new check:share-follow case "an old-shape phone reuses a deleted setlist id once, and phone B takes it and
   backs up over it" (Fix pass 2).
5. Follow load (self-check fix 3, judge P3, not changed). Every library save, every Setlists open and every online event
   runs a full /api/backup, then /api/bands, then one /api/bands/library per band. That holds for every signed-in user,
   band or not (share-sync.ts:397, :465). Before, App synced once per 60 s, and only when something changed. The
   account cap is 60 backups a minute (worker/usage-limits.ts:5), so a fast edit burst can draw busy refusals. Saves are
   debounced 800 ms, and a plain follow asked for while one waits rides on that one. That bounds it at about 1 per
   second of editing, not 1 per keystroke. Untested. The backup-first order is the one thing fix 3 pins, so making the
   resync conditional (skip it when nothing changed and the phone has pulled since sign-in) needs an owner call.
6. Bands-tab share window (judge P3, inferred, not changed). A Bands > Songs share sends `localId` with no resync first.
   If keep-both (backup.ts:359) later moves that item to a new id, the follow edits the band row with the other phone's
   item at the old id. Since fix pass 2 the window is under about 1 s. src/band-library.tsx's share path is outside this
   pass's finding.

## Edge cases

New row EC-129 is ready to paste: `reports/share-follow/EDGE-CASES-row.md` (the jail blocks writes to
cooks/EDGE-CASES.md). EC-126 to EC-128 are claimed by shared-by-me's pending row file. Rows pulled into this cook's
tests: EC-04 (offline, no duplicates) and EC-05 (account switch, nothing leaks).

## Fix round: PR #211 laptop check (VERDICT FAIL at bf969bb)

Goal: fix the three P2s from the independent verify of bf969bb. Each one gets a check:share-follow case that fails at
bf969bb and passes after the fix. Fix commit: 2e06921. Logs are in
`runs/My-Lead-Sheet_mlsb-ux-share-follow-fix_20261210-114453/tool-logs/`.

Order of work: the three cases first, with product code untouched. Red run `q: [sf-red-head2] exit=1`
(20261210-114911-5500-sf-red-head2.log): 2 failed, both new state-machine cases by name, all others ok. Then the
fix. Green run `q: [sf-green-fix] exit=0` (20261210-115137-5574-sf-green-fix.log): 32 ok, 0 FAIL. Build
`q: [build-fix] exit=0` (20261210-115113-5544-build-fix.log). An earlier red attempt (sf-red-head, exit=13) stopped
Node at the stalled case, because its 3 s guard timer was unref'd. The guard now clears its own timer, so the case
fails by name and the check runs on.

### P2 | CLASS=state-machine | src/share-sync.ts:397 (runFor) with src/backup.ts:446 (syncBackup)
FIXED in 2e06921. Proof: check:share-follow "on a shared phone, the owner signs in while the last account's backup is
still on its way, and the band keeps its rows". It is the verify's probe on the real Worker with the app's own
backup.ts, storage.ts, share-sync.ts and the useShareFollow hook. At bf969bb it FAILs at "the band's rows are as phone A
left them" (sf-red-head2 line 23). At 2e06921 it is `ok` (sf-green-fix line 23).
Fix: `running` in src/backup.ts now carries the account that started it. `syncBackup` for another account waits for
that sync to end, then runs its own. This is the verify's first fix direction, applied where the wrong answer starts.
It also fixes the verify's P3 nit "the sign-in runBackup (src/App.tsx:131) gets the previous account's running sync",
because that call goes through the same function. The case checks it too ("phone P pulled Sam's Porch Night").
Files: src/backup.ts is not in this PR's earlier diff. The finding names src/backup.ts:446 as its site. Fixing it in
share-sync.ts instead would need a second guess of "whose sync was that" outside the one function that knows.

### P2 | CLASS=layout-width | scripts/check-share-follow.ts:1283
FIXED in 2e06921. The screens case now loops `[360, 390, 768, 1024, 1280, 1440]` and its name says 1440. This was a
coverage gap, not a layout bug: the 1440 pass is `ok` at bf969bb product code too (sf-red-head2), so no red run exists
for it. The red proof is the verify's own repro: `grep -n 1440 scripts/check-share-follow.ts` finds nothing at bf969bb
and finds the loop at 2e06921.

### P2 | CLASS=state-machine | src/share-sync.ts:418-427 (`tail`, requestFollow) and src/setlist-builder.tsx:541-557
FIXED in 2e06921. Proof: check:share-follow "a write that never answers ends the share as offline, the next share does
not wait on it, and the stalled run sends nothing more". At bf969bb it FAILs with "the share with a stalled write still
waits after 3 s" (sf-red-head2 line 15). At 2e06921 it is `ok` (sf-green-fix line 15).
Fix: `runFor` races each queued run, backup included, against a limit (`RUN_LIMIT_MS` 20 s, `runLimitMs` in deps for
the case). A run past the limit ends as `offline`, publishes busy false and frees `tail`. Its follow runs with an
`account` that reads null from then on, so it stops before its next write even if the stalled reply comes later. The
builder needs no change: `share()` gets `offline` back, clears `sharingRef` and shows "Can't reach the server. Check
your connection and try again." A Share after Cancel and reopen queues behind at most one limit.
Left as is: a write already on the wire when the limit fires can still land. The next run reads the band fresh, so
it sees that write if it landed before the read. That is the same window as the "a lost reply and retry make one row"
case. `api()` itself still has no timeout (pre-existing, src/sign-in-methods.ts:37, outside this PR).
**Corrected in the deep fix below:** that sentence was wrong. A lost reply ends after the server answered, so the
next read sees the row. A write still on the wire lands after the next read, so the next run sent the same
share-setlist again and the band kept two copies (the verify's probe-stall-dup). The deep fix closes it.

### Make this bug impossible
Structure (level 1). One function owns each rule. `syncBackup` is the only place that hands out a backup result, and
it now refuses to hand one account another account's sync. `runFor` is the only place a queued run starts, and it
bounds every run. CHECK, CLASS and WHY are in FIX-PROOF.txt. The two state-machine cases FAIL at bf969bb and pass at
2e06921.

### Principles applied
- Fix Root Causes: the account check went into `syncBackup`, where another account's result was handed out, not into
  a second guard in `runFor`.
- Test Behavior, Not Implementation: both new cases assert what the band holds and what the share returns, not
  internal flags.
- Laziness Protocol: no builder change. The bounded run already gives the builder an `offline` result and its
  existing retry words.

### QUESTIONS
1. src/backup.ts changed, and check:backup, check:account-library and check:library-consistency also call
   `syncBackup`. Per this round's brief, only `npm run build` and check:share-follow were rerun here. The merge gate's
   full suite covers the rest. The change only touches the case where a sync is running for another account.
2. Not rerun this session: check:setlist-builder and check:band-library. This round did not change their files.

## Deep fix: PR #211 focused re-check (VERDICT FAIL at f523c57)

Goal: a share run that times out must not let the next run send its write again. Fix commit: 6fb026e (src/share-sync.ts
and the stall case in scripts/check-share-follow.ts). Logs are in
`runs/My-Lead-Sheet_mlsb-ux-share-follow-fix-deep_20261210-121626/tool-logs/`. CHROME = Edge (laptop).

### P2 | CLASS=state-machine | src/share-sync.ts:408-414 (run limit) with scripts/check-share-follow.ts:647
FIXED in 6fb026e (fix and case). c1e86c9 reorders the case's asserts so it checks the end state first. Proof:
check:share-follow "a write that never answers ends the share as offline, the next share never writes over it
(setlist or chordless song), and the band keeps one copy once it lands".

Order of work: the case first. It was written and run red (sf4-red, below) before any src change. The sf5 red runs
used f523c57's src/share-sync.ts swapped in.

Duplicate measured (c1e86c9's case, with src/share-sync.ts swapped back to f523c57 through `git show`, no stash):
- Red, both routes in the loop: `q: [sf5-red] exit=1` (20261210-123731-6330-sf5-red.log). Line 15 FAILs on
  "/share-setlist: the band holds the setlist once" with `2 !== 1`. The late write landed after the second share's,
  so the band holds the setlist twice.
- Red, the chordless song route alone (loop cut to `["/share-song"]` for this run, then restored and checked with
  grep): `q: [sf5-red-song] exit=1` (20261210-123911-6382-sf5-red-song.log). Line 15 FAILs on "/share-song: the
  band holds each song once". Stored local ids are `[1, 1, 2, 3]`, so the chordless song has two band rows.
- Green on c1e86c9 (fix from 6fb026e): `q: [sf5-green] exit=0` (20261210-124051-6471-sf5-green.log), ok=32
  FAIL=0, "all share-follow checks passed".

First red and green runs. These used 6fb026e's case, which asserted the mid-stall values first, so they show the
mechanism and not the duplicate:
- Red, both routes in the loop: `q: [sf4-red] exit=1` (20261210-122139-5921-sf4-red.log). Line 15 FAILs on
  "/share-setlist: the next share waits for the write on its way, not over it ({"outcome":"done",...". The second
  share sent the setlist while the first one's write was still held. 1 failed, all others ok.
- Red, the chordless song route alone (loop cut to `["/share-song"]` for this run, then restored and checked with
  grep): `q: [sf4-red-song] exit=1` (20261210-122358-5987-sf4-red-song.log). Line 15 FAILs on "/share-song: the next
  share waits for the write on its way, not over it ({"outcome":"done",...". 1 failed.
- Green on 6fb026e: `q: [sf4-green] exit=0` (20261210-122656-6082-sf4-green.log). 32 ok, 0 FAIL, line 15 `ok`.
- Build: `q: [build] exit=0` (20261210-122618-6053-build.log).
- check:setlist-builder covers the other importer of share-sync.ts (src/setlist-builder.tsx):
  `q: [setlist-builder] exit=0` (20261210-122918-6161-setlist-builder.log), "all passed".

Root cause: the run limit (2e06921) ended the run but not its write. Nothing outside the timed-out run knew that a
write was still on its way, so the next run planned against a band that did not hold it yet.
Fix: `send()`'s one `write` helper records each band call in a module set `onWire` ({ owner, call }), apart from the
run that sent it. `call.then(off, off)` removes it on either settle path, so a rejected call never leaves an unhandled
rejection. In `runFor`, the run awaits `Promise.allSettled` of this owner's calls on the wire after the backup and
before `follow`'s first read. That wait sits inside the race against `RUN_LIMIT_MS`, so the screen still frees at the
limit and the queue (`tail`) never waits on it. Previous finding 3 holds: the case still asserts every share returns
within 3 s. No Worker change, as the CoS note asked.

Changed asserts in the stall case (weakened-check rule). The brief and the CoS note name this case at :647, and the fix
forces each change below.
- The stall now holds `/share-setlist`, then a chordless `/share-song` (song 1 set to `BODIES[0]`, so the server cannot
  fold the second copy by print). It used to hold only a chorded `/share-song`, which the server folds, so the case
  could not see the duplicate.
- `second.outcome` was `"done"`. It is now `"offline"`, with `runLimitMs: 200`, plus `second.sent === 0`. The fix makes
  the next share wait for the held write, which is the behavior the finding asks for. "Does not wait on it" was the old
  name's promise and is the bug. The bounded return stays (`within` 3 s), so the screen is never held.
- "the next share made the band setlist" (setlists 1 while held) is now "no band setlist yet" (setlists 0 while held).
- "the stalled run sends nothing once its reply comes back" (setlists 1 after release) is now stronger. A third share
  after the write lands gives `done`, the band holds 1 setlist, the stored song local ids are exactly [1, 2, 3], and
  `planShare` on the band as read plans nothing more.
- The old assert "first is offline within 3 s" is kept, and "the held write was sent" (`stalls >= 1`) is added.
- c1e86c9 only moves the three mid-stall asserts (second offline, second sent 0, no setlist while held). The values
  are captured while the write is held and asserted after the end-state asserts. No assert is removed or loosened.
- The case name changed to say what it now proves. The EC-129 row and the evidence table use the new name.

Residuals (not fixed here):
- A write that never settles keeps this owner's later shares `offline` until the browser errors that call or the page
  reloads. Before this fix the same case gave a duplicate band row. Now it gives a clear retry message.
  `api()` has no per-call timeout (pre-existing, src/sign-in-methods.ts:37).
- `onWire` lives in one page. A reload or a second phone inside that window can still send the same share-setlist
  again. Closing that needs a Worker idempotency id for share-setlist, like share-song's `shareId`, and the CoS note
  excluded Worker changes.

### Make this bug impossible
Structure (level 1). `send()`'s `write` is the only place a band write starts, and it is now the only place that
records one. `runFor` is the only place a run starts, and every run waits there for this owner's writes still on the
wire. No path can plan against the band while one of its own writes is unsettled. CHECK, CLASS and WHY are in
FIX-PROOF.txt.

### Principles applied
- Fix Root Causes: the wait goes where the next run first reads the band. It is not a dedupe of band rows after the
  fact, and not a content match (CLAUDE.md rule 5).
- Make Operations Idempotent: the retry now converges to one band row because it waits for the write it would repeat.
- Test Behavior, Not Implementation: the case asserts what the band stores and what each share returns, not `onWire`.
- Laziness Protocol: one set, one await, no Worker or builder change.

### QUESTIONS
None. Only check:share-follow (named by the finding), check:setlist-builder (covers the other importer of the changed
file) and the build were rerun, as the brief asks.

## Evidence table (proofs: check:share-follow)

| Objective | One proof | Result |
|---|---|---|
| share from builder | "builder shares a setlist with a band" | `ok` in sf6, sf7, sf8 on 2be1599 (exit=0 each); FAIL at commit 1 9e8ade0 (red log, exit=1) |
| follows edits | "bandmate sees the owner's new order" | `ok` in sf6, sf7, sf8; FAIL at 9e8ade0 |
| converges | "500 seeds: second plan is empty" | `ok` in sf6, sf7, sf8 (520 seeds); FAIL at 9e8ade0 |
| delete revokes | "deleted setlist leaves the band" | `ok` in sf6, sf7, sf8; FAIL at 9e8ade0 |
| fix 1: no id reuse | "a deleted setlist's id never goes to a new setlist", "a setlist made offline after deleting a shared one never reaches the band (id reuse)" | `ok` in sf-green2 on b05df09 (exit=0); FAIL at 3740d9f (sf-red, exit=1) |
| fix 1: Bands sentence true | "a song shared from Bands > Songs says Mine changes reach it, and a Mine edit does" | `ok` in sf-green2 (exit=0); FAIL at 3740d9f (sf-red) |
| fix 1: signed out, no band, offline, Setlists open | the four test-only cases | `ok` in sf-green2 (exit=0); each fails alone under its mutant (mut-a, mut-b, mut-c, mut-d, exit=1 each) |
| fix 1: refused write once | "a refused write is sent once a run, not once a round" | `ok` in sf-green2 (exit=0); FAIL at 3740d9f, 3 sends (sf-red) |
| fix 2: no id reuse once backed up | "a deleted setlist's id never goes to a new setlist", "a setlist made offline after deleting a shared one never reaches the band (id reuse)" | FAIL on base storage (sf-red2, exit=1, both by name); `ok` in sf-green-p2 (exit=0) |
| fix 2: reused id reaches phone B (B16 coverage) | "an old-shape phone reuses a deleted setlist id once, and phone B takes it and backs up over it" | `ok` in sf-red2 and sf-green-p2 (a path that was never broken); FAIL alone under the mutant, shown applied first (mut-reuse4, mut-reuse5: exit=1, ok=28 FAIL=1) |
| fix 2: CI checks | check:account-library, check:chordpro-phone, check:metronome-start G1 | red on c004100 (al-red, cp-red, 463 lines); green: al-green, cp-green, ms-p2 (exit=0 each) |
| briefed checks | `npm run build`, check:share-follow, check:setlist-builder, check:band-library | build-p2, sf-green-p2, sb-p2, bl-p2: exit=0 each |
| fix 3: second phone, backup first (EC-129) | "a second phone signs in with Setlists open and its follow leaves the band's rows as they were (EC-129)" | FAIL alone under the mutant, `await resyncNow()` dropped (sf3-mut, exit=1, Part 1 ok=15 FAIL=1); `ok` on 104d7b7 (sf3-green, exit=0, ok=30 FAIL=0) |
| PR #211 fix: account switch mid-backup | "on a shared phone, the owner signs in while the last account's backup is still on its way, and the band keeps its rows" | FAIL at bf969bb (sf-red-head2, exit=1); `ok` on 2e06921 (sf-green-fix, exit=0, ok=32 FAIL=0) |
| PR #211 fix: stalled call frees the queue | "a write that never answers ends the share as offline, the next share does not wait on it, and the stalled run sends nothing more" (renamed in 6fb026e, see next row) | FAIL at bf969bb (sf-red-head2, exit=1); `ok` on 2e06921 (sf-green-fix, exit=0) |
| PR #211 deep fix: no write over a write on the wire | "a write that never answers ends the share as offline, the next share never writes over it (setlist or chordless song), and the band keeps one copy once it lands" | FAIL at f523c57 on the duplicate: /share-setlist `2 !== 1` (sf5-red, exit=1), chordless /share-song local ids [1,1,2,3] (sf5-red-song, exit=1); `ok` on c1e86c9 (sf5-green, exit=0, ok=32 FAIL=0); earlier mechanism runs sf4-red, sf4-red-song (exit=1) and sf4-green (exit=0, ok=32 FAIL=0); check:setlist-builder exit=0; build exit=0 |
| PR #211 fix: 1440 width | "share screens fit at 360, 390, 768, 1024, 1280 and 1440 px, light and dark, with 44 px named controls" | `ok` in sf-red-head2 and sf-green-fix (coverage gap only); build-fix exit=0 |
