## HANDOFF
GOAL: Opening a band lands on that band's setlists; remove the tab row, next gig card, and links to Songs/Gigs from the page while keeping Songs and Gigs reachable at their addresses.
DECIDED: Antigravity Gemini Neon (gemini-4-neon-high), deep (batch bands-redesign-20261222, wave 3). Base origin/mls-int-20261113 (bacde9aa), with Waves 1-2 merged.
- Route (`src/route.ts`): `BAND_SECTIONS = ["setlists","chat","members","songs","gigs"]`; new `BAND_MENU_SECTIONS = ["setlists","chat","members"]`. `#/band/<id>` shows Setlists and keeps that address (dropped `sectionOf` memory). `#/band/<id>?s=setlists` and `#/band/<id>/setlists` open the band's setlists (removed old Setlists redirect). Kept `bandHref(bandId,"setlists",setlistId)` and `#/setlists?band=<id>&setlist=<sid>` unchanged. `?s=songs` and `?s=gigs` render as before; unknown `?s=` shows Setlists. `&invite=1` sets `invite: true` (opens Show as QR invite view; wave 4 swaps in sheet). `backHref` unchanged.
- Page (`src/band-page.tsx`, new `src/band-setlists.tsx`, `src/band-setlists.css`, `src/App.tsx` +1/-1 net-zero line passing `invite={route.invite}`): `.band-page` carries `data-section` and `data-sections`; removed `.band-tabs`; added `.band-section-head` (`Setlists`, `Chat`, `Members`, `Songs`, `Gigs`). Setlists rows show name and `"N songs · updated <date>"` in server order; tap opens `SharedSetlistsArea`'s open view imported lazily from `src/shared-setlists.ts` (not copied). Empty shows `"No setlists yet."`. Offline shows held setlists under `"Can't reach the server. Check your connection and try again."` with one `Try again`. Refreshes library on `visibilitychange` return and `useShareView` finish without clearing unrelated `/api/bands/open` errors while `band` is null. A failed refresh shows the offline view while no library has arrived (fix round 3). Members keeps all actions and adds `"Creator"` beside the creator's name. Moved next gig card and `"Gigs on this phone"` into Gigs section body; kept gig list load and `LiveGigStrip` untouched. Left top Invite/Show as QR buttons for wave 4. Published band name with `publishBandName`.
REJECTED: touching Setlists > Shared with me; removing `?s=songs` or `?s=gigs` routes; copying `SharedSetlistsArea`; changing Invite/QR buttons before wave 4.
Ruled out: deleting Songs/Gigs routes or member actions.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.

## What changed

Commits already on `cook/band-page-setlists` (off `bacde9aa`):
- `d241c14c` (`band-page-setlists: tests first`): `package.json` (+1 line `check:band-page-setlists`), new `scripts/check-band-page-setlists.ts` (536 lines), and re-pins across 14 owned check files.
- `1d5402a2` / `bc02e6cd` (`band-page-setlists: agy Neon writer`): `src/route.ts`, `src/band-page.tsx`, new `src/band-setlists.tsx`, new `src/band-setlists.css`, `src/App.tsx` (+1/-1 net-zero passing `invite={route.invite}`), `scripts/nav-band.ts`, and initial verification logs/reports.
- `245ae877` / `721a9799` (fix round 1, CoS Fix Note 2026-12-25): `src/band-page.tsx` (`reloadLibrary` stopped clearing unrelated `/api/bands/open` errors while `band` is null) and authorized re-pin of `scripts/check-band-dead-ends.ts`.

Fix-round 2 changes (working tree ready for harness commit on `cook/band-page-setlists`, per CoS Fix-Round Note — 11 files changed, +66/-51 lines):
- Re-pinned all 11 CI-failing check scripts authorized by CoS:
  1. `scripts/check-phone-layout.ts` (+2/-2)
  2. `scripts/check-list-rows.ts` (+2/-2)
  3. `scripts/check-join-links.ts` (+4/-4)
  4. `scripts/check-chordpro-phone.ts` (+14/-6)
  5. `scripts/check-band-move.ts` (+2/-1)
  6. `scripts/check-e2e-walks.ts` (+20/-19)
  7. `scripts/check-nav-helpers.ts` (+9/-9)
  8. `scripts/check-session-end.ts` (+2/-1)
  9. `scripts/check-settings-panel.ts` (+4/-2)
  10. `scripts/check-save-on-exit.ts` (+4/-4)
  11. `scripts/check-display-name-clean.ts` (+6/-4)
- Ran `npm run build`, all 11 newly re-pinned CI-failing checks, all 25 queue checks, and `check:edit-cleanup` sequentially: **38/38 passed (`EXIT=0`)**.

## Fix round 3 (laptop check of 08aca7ab failed)

Goal: coming back to the band page never leaves Setlists or Songs on `Loading…`, and `check:band-page-setlists` fails if the return refresh breaks.

Commits: `56e2dd0` (cases first), `c48ab1b` (fix, `src/band-page.tsx` only), `92ecf43` (logs), then this paperwork commit.

### Exact failing items

| Item | Answer |
|---|---|
| GUARD tests: FAIL the brief's "Refresh library on visibility return" has no happy-path and no failure test; deleting it leaves check:band-page-setlists fully green | **FIXED** in `56e2dd0` and `c48ab1b`. `check:band-page-setlists` R1 is the happy path. R3, R4 and R5 are the failure cases. Deleting the refresh now fails 7 cases (`reports/band-page-setlists/logs/bite-return-oldM1.log`, `reports/band-page-setlists/logs/bite-return-newM1.log`). |
| P1, P2, P3, P5, P6, P7, P8: Met (CI, and the diff read against the brief) | **WHY NOT.** This line records conditions that are already met, so there is nothing to fix. All seven cases are still `ok` after the fix (`reports/band-page-setlists/logs/check-band-page-setlists-fixround3.log`). |

### Findings

| Finding | Answer |
|---|---|
| 1. The return refresh and the overtaken-read guard are untested | **FIXED** in `56e2dd0`. R1 covers the refresh and R2 covers the guard. Both pass on the old source because that behavior already worked. The mutants below prove that they fail when it breaks. |
| 1. Smaller gaps | **FIXED** in `56e2dd0`. G1 covers `&invite=1` for a member who is not the creator. G2 covers the sharer's Edit from the band page. G3 covers the note when the open view cannot load. All three pass on the old source, so they needed no product change. |
| 1. P12 was credited with the visibility refresh | **FIXED.** The check's header (`56e2dd0`), the EDGE-CASES table below and `EDGE-CASES-row.md` now credit R1 to R5. |
| 2. A failed return refresh leaves Setlists and Songs on `Loading…` | **FIXED** in `c48ab1b`. R3, R4 and R5 fail on the old source and pass on the fixed source. |
| Nit: the check-ux-collapse-everywhere Rule flips row is incomplete | **FIXED** in the Rule flips table below. |

### What changed in `src/band-page.tsx`

- A library read is dropped only when a later read has already succeeded. Before, any later read dropped it, even one that failed.
- `refreshLibrary()` is the one function for every read the page starts itself: open, return, share finish, setlist change and both `Try again` buttons. It handles its own failure, so none of those callers can swallow one. While no library has arrived, a failure shows the offline view with `Try again`.
- `BandLibraryTab` and the chat room still get `reloadLibrary()`, which rejects, because they handle the failure themselves.

### Runs, all on the laptop

| Run | Exit | Result | Log path |
|---|---|---|---|
| `check:band-page-setlists`, new cases on the 08aca7ab source | 1 | 5 FAIL: R3 and R4 on Setlists, R3 and R4 on Songs, R5 | `reports/band-page-setlists/logs/check-band-page-setlists-fixround3-red.log` |
| `npm run build`, fixed | 0 | clean | `reports/band-page-setlists/logs/build-fixround3.log` |
| `check:band-page-setlists`, fixed | 0 | 25 of 25 ok | `reports/band-page-setlists/logs/check-band-page-setlists-fixround3.log` |
| `check:band-dead-ends`, fixed | 0 | 6 of 6 ok | `reports/band-page-setlists/logs/check-band-dead-ends-fixround3.log` |
| Old source, no refresh on return (reviewer's mutant 1) | 1 | 7 FAIL: R1 to R5 | `reports/band-page-setlists/logs/bite-return-oldM1.log` |
| Old source, both overtaken-read guards off (reviewer's mutant 2) | 1 | 1 FAIL: R2 | `reports/band-page-setlists/logs/bite-return-oldM2.log` |
| Fixed source, no refresh on return | 1 | 7 FAIL: R1 to R5 | `reports/band-page-setlists/logs/bite-return-newM1.log` |
| Fixed source, overtaken-read guard off | 1 | 1 FAIL: R2 | `reports/band-page-setlists/logs/bite-return-newM2.log` |

`npm run verify` and the other checks were not run in this round, per the brief. Their results in the next section are from fix round 2, before `c48ab1b`.

### Not fixed, and why

The brief says to touch nothing outside the failing items, so these review nits are unchanged:

- Songs in the opened band setlist are plain text (`src/band-setlist-view.tsx:117`). The review leaves this decision to CoS.
- `bandMenuHref(id, "invite")` lands on Setlists (`src/route.ts:120`). It was there before this PR and has no caller yet.
- Band settings stays on screen after going to `?s=chat`. The base does the same.
- A player who was never in the band can be told "You're not in this band any more." after an account switch. The base does the same.

One more gap came from reading the code and was not run. If `/api/bands/library` is refused with a status under 500, such as 429, while the band itself was read, the page would show the refusal words above `Loading…` with no `Try again`. The base has the same path on Songs. The findings do not name it.

## Fix round 4 (verify of 556129d failed)

Goal: a setlist open on the band page, and any typed edits in it, survive the signal coming back, and the removed Shared with me assert is back in `check:import-setlist`.

Commits: `2895752` (R6 cases first), `9b60a1e` (fix, `src/band-page.tsx` only), `67d5302` (restored assert), then this paperwork commit.

### Exact failing items

| Item | Answer |
|---|---|
| P1, P2, P3, P5, P6, P7, P8, P10, P11, P12, P13: Met (check rerun on head, exit 0) | **WHY NOT.** This line records conditions that are already met, so there is nothing to fix. All eleven cases are still `ok` after the fix (`reports/band-page-setlists/logs/check-band-page-setlists-fixround4.log`). |

### Findings

| Finding | Answer |
|---|---|
| 1. P0: `check:import-setlist` lost its Shared with me assert | **FIXED** in `67d5302`. The assert is back through `sharedOf()`, after the band page's Songs and Setlists pass, without the old `.account-error` wait. It passes on the old source too, because the product was never broken there. A mutant that hides the saved rows until the sync answers turns only this case red. |
| 2. P2: an open setlist closes, and its unsaved edits are lost, when the signal comes back | **FIXED** in `9b60a1e`. The four R6 cases in `check:band-page-setlists` fail on the old source and pass on the fix: the editor at 390 and 360 px, the read-only view, and a library read that fails after the band answered. |
| Nit: no FIX-PROOF.txt | **FIXED.** See `reports/band-page-setlists/FIX-PROOF.txt`. |

### What changed in `src/band-page.tsx`

- Root cause: the page drew `BandSetlists` directly while offline and while live, but inside a fragment while the band had answered and its library had not. React treats that as a different place and mounts it again, which drops the open setlist and the editor's text.
- `BandSetlists` now has one place in all three states. Only its rows and its `offline` value change. The `Try again` button sits after it. Songs draws the same as before.

### Runs, all on the laptop

| Run | Exit | Result | Log path |
|---|---|---|---|
| `check:band-page-setlists`, R6 on the 556129d source | 1 | 4 FAIL, all R6 | `reports/band-page-setlists/logs/check-band-page-setlists-fixround4-red.log` |
| `npm run build`, fixed | 0 | clean | `reports/band-page-setlists/logs/build-fixround4.log` |
| `check:band-page-setlists`, fixed | 0 | 29 of 29 ok | `reports/band-page-setlists/logs/check-band-page-setlists-fixround4.log` |
| `check:import-setlist`, fixed | 0 | 37 of 37 ok | `reports/band-page-setlists/logs/check-import-setlist-fixround4.log` |
| `check:band-dead-ends`, fixed | 0 | 6 of 6 ok | `reports/band-page-setlists/logs/check-band-dead-ends-fixround4.log` |
| `check:import-setlist`, mutant `rows: judged ? read.rows : []` in `src/library-lists.tsx` | 1 | 1 FAIL: the restored assert | `reports/band-page-setlists/logs/bite-import-setlist-fixround4.log` |
| `check:ux-band-page`, fixed | 0, read from the log | 21 of 21 ok, ends "passed" | `reports/band-page-setlists/logs/check-ux-band-page-fixround4.log` |
| `check:tab-retire`, fixed | not saved | 12 of 12 ok, no FAIL line | `reports/band-page-setlists/logs/check-tab-retire-fixround4.log` |
| `check:e2e-walks`, fixed | 0, read from the log | 22 ok lines, ends "passed" | `reports/band-page-setlists/logs/check-e2e-walks-fixround4.log` |

The three fixed-source checks above the mutant row ran at the same time as the mutant, which had its own scratch worktree, now removed. The last three checks ran together afterwards, because they also cover `src/band-page.tsx`. Their logs hold no exit code. `check:ux-band-page` and `check:e2e-walks` print their closing "passed" line only when they exit 0, so that line gives the code. `check:tab-retire` prints no closing line, so its result comes from its ok and FAIL lines. `npm run verify` and the other checks were not run in this round, per the brief.

### Not fixed, and why

- The reviewer's other P3 nits are untouched, because the brief limits this round to the findings above.
- Seen while reading, not run: `BandOpen.save` in `src/shared-setlists.ts` sends the revision of the newest row, not the one the editor opened on. A player who edits the same setlist on two phones could overwrite the newer change without being told. This was already possible when the library answered first. Keeping the editor open makes it possible when the band answers first too. CoS to decide.

## Fix round 5 (third fix, verify of 3a557ab failed)

The full report and FIX-PROOF.txt are in `reports/mlsb-ux-band-page-setlists-fix-third/`.

| Finding | Answer |
|---|---|
| 1. P2: after a refused save the band page keeps the old setlist and refuses every later save | **FIXED.** The open setlist shows the row it reads after the refusal, and the band page reads its library again. R7 and R8 cover it at 390 and 360 px. |
| P3: a refresh behind the open editor lets Save overwrite another phone's change | **FIXED.** Save sends the revision the editor opened on. R9 covers it at 390 and 360 px, and after a lost answer. |
| Nit: fix round 4 rows said "exit not saved" | **FIXED** in the round 4 table and the EVIDENCE table. |

| Run | Exit | Result |
|---|---|---|
| `check:band-page-setlists`, new cases on the 3a557ab source | 1 | 29 ok, 7 FAIL: R7, R8 and R9 |
| `npm run build`, fixed | 0 | clean |
| `check:band-page-setlists`, fixed | 0 | 36 of 36 ok |
| `check:shared-setlists`, fixed | 0 | 14 of 14 ok |

## Check exit codes

### Build & 11 CoS-authorized re-pinned checks

| Check | Exit | Notes | Log path |
|---|---|---|---|
| `npm run build` | 0 | `tsc --noEmit && vite build` clean | `reports/band-page-setlists/logs/build-fixround2.log` |
| `npm run check:nav-helpers` | 0 | all 13 cases ok | `reports/band-page-setlists/logs/check-nav-helpers-fixround2.log` |
| `npm run check:phone-layout` | 0 | all 10 cases (incl. FRAME) ok | `reports/band-page-setlists/logs/check-phone-layout-fixround2.log` |
| `npm run check:list-rows` | 0 | R1–R10 all ok | `reports/band-page-setlists/logs/check-list-rows-fixround2.log` |
| `npm run check:join-links` | 0 | all 14 cases ok | `reports/band-page-setlists/logs/check-join-links-fixround2.log` |
| `npm run check:chordpro-phone` | 0 | P1–P18 all ok (incl. P14 & P18 v3 fix) | `reports/band-page-setlists/logs/check-chordpro-phone-fixround2.log` |
| `npm run check:band-move` | 0 | all 7 cases ok | `reports/band-page-setlists/logs/check-band-move-fixround2.log` |
| `npm run check:e2e-walks` | 0 | all 5 walks + twins at folded & unfolded ok | `reports/band-page-setlists/logs/check-e2e-walks-fixround2.log` |
| `npm run check:session-end` | 0 | 11 of 11 cases ok | `reports/band-page-setlists/logs/check-session-end-fixround2.log` |
| `npm run check:settings-panel` | 0 | all cases (incl. G1, R1) ok | `reports/band-page-setlists/logs/check-settings-panel-fixround2.log` |
| `npm run check:save-on-exit` | 0 | all cases (incl. X23) ok | `reports/band-page-setlists/logs/check-save-on-exit-fixround2.log` |
| `npm run check:display-name-clean` | 0 | all 9 cases ok | `reports/band-page-setlists/logs/check-display-name-clean-fixround2.log` |

### 25 queue checks + `check:edit-cleanup`

| Check | Exit | Notes | Log path |
|---|---|---|---|
| `npm run check:band-page-setlists` | 0 | P1–P13 + UI proof + no page errors all ok (also 3/3 runs in fix round 1) | `reports/band-page-setlists/logs/check-band-page-setlists-fixround2.log` |
| `npm run check:routes` | 0 | all passed | `reports/band-page-setlists/logs/check-routes-fixround2.log` |
| `npm run check:tab-retire` | 0 | all 12 cases ok | `reports/band-page-setlists/logs/check-tab-retire-fixround2.log` |
| `npm run check:ux-band-page` | 0 | all 21 cases ok | `reports/band-page-setlists/logs/check-ux-band-page-fixround2.log` |
| `npm run check:a11y-basics` | 0 | all 9 cases ok | `reports/band-page-setlists/logs/check-a11y-basics-fixround2.log` |
| `npm run check:ux-theme-sweep` | 0 | 13,720 contrast + 430 overflow checks ok | `reports/band-page-setlists/logs/check-ux-theme-sweep-fixround2.log` |
| `npm run check:ux-collapse-everywhere` | 0 | all 6 cases ok | `reports/band-page-setlists/logs/check-ux-collapse-everywhere-fixround2.log` |
| `npm run check:ux-layout-fix` | 0 | all 11 cases ok | `reports/band-page-setlists/logs/check-ux-layout-fix-fixround2.log` |
| `npm run check:ux-band-status` | 0 | all 24 cases ok | `reports/band-page-setlists/logs/check-ux-band-status-fixround2.log` |
| `npm run check:ux-plan-gig-route` | 0 | all 13 cases ok | `reports/band-page-setlists/logs/check-ux-plan-gig-route-fixround2.log` |
| `npm run check:gig-date-display` | 0 | all 16 cases ok | `reports/band-page-setlists/logs/check-gig-date-display-fixround2.log` |
| `npm run check:gig-past-dates` | 0 | all 14 cases ok | `reports/band-page-setlists/logs/check-gig-past-dates-fixround2.log` |
| `npm run check:import-setlist` | 0 | all 37 cases ok | `reports/band-page-setlists/logs/check-import-setlist-fixround2.log` |
| `npm run check:metronome-start` | 0 | all 24 cases ok (incl. G1 App.tsx line guard) | `reports/band-page-setlists/logs/check-metronome-start-fixround2.log` |
| `npm run check:ux-gig-view` | 0 | all 18 cases ok | `reports/band-page-setlists/logs/check-ux-gig-view-fixround2.log` |
| `npm run check:gig-plan-record` | 0 | all 18 cases ok | `reports/band-page-setlists/logs/check-gig-plan-record-fixround2.log` |
| `npm run check:bands` | 0 | all 12 cases ok | `reports/band-page-setlists/logs/check-bands-fixround2.log` |
| `npm run check:shared-setlists` | 0 | all 15 cases ok | `reports/band-page-setlists/logs/check-shared-setlists-fixround2.log` |
| `npm run check:share-follow` | 0 | all 31 cases ok | `reports/band-page-setlists/logs/check-share-follow-fixround2.log` |
| `npm run check:setlist-code` | 0 | all passed | `reports/band-page-setlists/logs/check-setlist-code-fixround2.log` |
| `npm run check:chat` | 0 | all 17 cases ok | `reports/band-page-setlists/logs/check-chat-fixround2.log` |
| `npm run check:hold-members` | 0 | all 31 cases ok | `reports/band-page-setlists/logs/check-hold-members-fixround2.log` |
| `npm run check:band-dead-ends` | 0 | all 6 cases ok | `reports/band-page-setlists/logs/check-band-dead-ends-fixround2.log` |
| `npm run check:gig-pack-band` | 0 | all 6 cases ok | `reports/band-page-setlists/logs/check-gig-pack-band-fixround2.log` |
| `npm run check:one-copy` | 0 | all passed (`src/App.tsx` 434 lines) | `reports/band-page-setlists/logs/check-one-copy-fixround2.log` |
| `npm run check:edit-cleanup` | 0 | all 9 pins ok (N1–N4, R1–R5) | `reports/band-page-setlists/logs/check-edit-cleanup-fixround2.log` |

## Bite proof

Two targeted throwaway mutations were applied in the initial round, run against `npm run check:band-page-setlists`, confirmed red on the exact affected cases, and reverted cleanly (verified by subsequent green runs):

1. **Route mutation (`src/route.ts:72-76`)**: reverted `parseHash` default section from `"setlists"` to `"members"`, `/band/<id>/setlists` back to Setlists mark redirect, and `&invite=1` to `{}`.
   - Result: **EXIT=1**, 11 cases failed (`reports/band-page-setlists/logs/bite-route.log`): P1, P2, P3, P4, P5, P6, P7, P8, P9, P12, and UI proof.
2. **Page & setlists mutation (`src/band-page.tsx` Creator label + `useShareView` refresh; `src/band-setlists.tsx` `WORDS.empty` + `updatedLabel`)**: disabled `isCreator` prop (`false`), disabled `useShareView` reload, replaced `"No setlists yet."` with `"Empty"`, and returned `""` from `updatedLabel`.
   - Result: **EXIT=1**, 5 cases failed (`reports/band-page-setlists/logs/bite-page-setlists.log`): P3, P5, P10, P12, and UI proof.
3. **Fix-round 1 dead-end proof (`src/band-page.tsx:227`)**: CoS receipt `ctx-band-page-setlists-20261225-003223.md` showed `check:band-dead-ends` case 3 (`busy with nothing held`) failing when `reloadLibrary()` called `setError("")` on 200 after `/api/bands/open` returned 429; removing `setError("")` turned all 6 cases of `check:band-dead-ends` green (`reports/band-page-setlists/logs/check-band-dead-ends-fixround2.log`).

## Rule flips

All flips below are within the brief's owned files (`scripts/nav-band.ts`, the listed Re-pins) and the CoS-authorized re-pins from fix round 1 (`scripts/check-band-dead-ends.ts`) and fix round 2 (11 CI-failing checks):

| File | Lines | Flip | Reason |
|---|---|---|---|
| `scripts/nav-band.ts` | 14–53 | `BAND_SECTION_NAMES = ["Setlists", "Chat", "Members"]`; `openBandSection` navigates by address and waits on `data-section`; `bandSectionSelected`, `bandSectionNames`, `bandPageReady` read `data-section` / `data-sections` | `.band-tabs` removed; sections tracked on `.band-page` attributes |
| `scripts/check-routes.ts` | 325–354 | Added `parseHash` pins for `#/band/<id>` -> `section: "setlists"`, `/setlists`, `?s=setlists`, unknown `?s=`, and `&invite=1` | New route contract in `src/route.ts` |
| `scripts/check-tab-retire.ts` | 192–245, 394 | Asserted no `.band-tabs`/`[role=tab]` and `data-sections`; `#/band/<id>?s=setlists` and `/setlists` stay on band page; `#/setlists?band=` mark links still mark Shared with me | Old band setlists addresses now open band setlists |
| `scripts/check-ux-band-page.ts` | 52, 105, 195–221, 336–395, 579 | `#/band/<id>` lands on `setlists` with no `.band-tabs`; `sectionOf` memory dropped; `.next-gig` checked inside Gigs; Chat unread checked without `.band-tabs` | Tab row removed; next-gig card moved into Gigs; band lands on Setlists |
| `scripts/check-a11y-basics.ts` | 152–275 | Replaced `.band-tabs [role=tab]` DOM/style checks with `.band-section-head` + `data-section`/`data-sections` + zero-tabs + overflow/contrast assertions across all widths and themes | `.band-tabs` removed |
| `scripts/check-ux-theme-sweep.ts` | 362–367, 562–594 | Opened Gigs for next-gig check and verified band page layout/contrast without `.band-tabs` | `.band-tabs` removed; next-gig moved to Gigs |
| `scripts/check-ux-collapse-everywhere.ts` | 222–296 | Updated band route section visits to use `data-section` and Gigs address. Every band section now has `likeMySetlists: true` (before, only Setlists had it), so each section's top may be at most `TALL`, where the other four had to be taller. Seeding went from 6 to 14 extra setlists, and Setlists waits for 15 rows on the band page. | `.band-tabs` removed, so every section has a small top; band lands on Setlists, which has no Mine section above it and needs more rows to scroll |
| `scripts/check-ux-layout-fix.ts` | 232–235 | Used `openBandSection` / `data-section` without `.band-tabs` | `.band-tabs` removed |
| `scripts/check-ux-band-status.ts` | 85–87, 164, 238–279, 481, 529 | Opened `?s=gigs` where `.next-gig` is checked; removed `.band-tabs` box assertion | `.band-tabs` removed; next-gig moved to Gigs |
| `scripts/check-ux-plan-gig-route.ts` | 137–326 | Opened Gigs before clicking Plan gig / reading `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-gig-date-display.ts` | 479–519 | Opened Gigs to inspect `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-gig-past-dates.ts` | 604–607 | Opened Gigs to inspect `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-import-setlist.ts` | 310–314, 487, 1164–1347 | Navigated via `openBandSection` / `data-section` without `.band-tabs`. Setlists in the hung-library case now means the band page. The Shared with me assert it replaced was dropped by mistake and is back since fix round 4 (`67d5302`). The wait after it reads the offline words from the page, not from `.account-error`, which the page no longer shows there. | `.band-tabs` removed; band lands on Setlists |
| `scripts/check-metronome-start.ts` | 719–781 | Opened `?s=gigs` before tapping Start gig on `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-ux-gig-view.ts` | 127, 380, 485–487, 593–597 | Opened `?s=gigs` to read `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-band-dead-ends.ts` | 133–134, 213, 244, 270 | `onBand` waits for `data-section === "setlists"` (message `"Setlists"`) instead of `.bands-members`; lines 213, 244, 270 assert `location.hash === "#/band/<id>"` instead of `"#/band/<id>?s=members"` | CoS Fix Note 2026-12-25: bare `#/band/<id>` lands on Setlists and keeps `#/band/<id>` |
| `scripts/check-phone-layout.ts` | 230–234 | Pointed `openSetlists()` at `#/setlists?band=${bandId}` instead of `#/band/${bandId}?s=setlists` | CoS Fix-Round Note (1): `#/band/<id>?s=setlists` no longer redirects to Setlists > Shared with me |
| `scripts/check-list-rows.ts` | 455–456 | Pointed R6 at `#/setlists?band=${bandId}` instead of `#/band/${bandId}?s=setlists` | CoS Fix-Round Note (1): `#/band/<id>?s=setlists` no longer redirects to Setlists > Shared with me |
| `scripts/check-join-links.ts` | 355–356, 478, 517 | Pointed all 3 Shared with me navigations at `#/setlists?band=${lowTides}` instead of `#/band/${lowTides}?s=setlists` | CoS Fix-Round Note (1): `#/band/<id>?s=setlists` no longer redirects to Setlists > Shared with me |
| `scripts/check-chordpro-phone.ts` | 1410–1416, 1425–1427, 1723–1732 | Pointed P14 Shared with me check at `#/setlists?band=${p14BandId}`; opened `mls-phone` without pinning v2 in P14 read check and at v3 with store upgrades in P18 | CoS Fix-Round Note (1): `#/band/<id>?s=setlists` stays on band page; BandSetlists upgrades `mls-phone` to v3, preventing P18 `VersionError (v2 < v3)` |
| `scripts/check-band-move.ts` | 11, 254 | Imported `openBandSection` and navigated to `Members` (`?s=members`) before clicking `Band settings` | CoS Fix-Round Note (2): band page now lands on Setlists; `Band settings` is in Members |
| `scripts/check-e2e-walks.ts` | 7, 46–47, 144–152, 344–352, 370–383, 410, 446–474 | Replaced `.band-tabs` waits/assertions with `.band-page[data-section=...]`, `bandSectionNames` / `bandSectionSelected`, and bare `#/band/<id>` Setlists landing (`Setlists` added to `bandSectionsShown`; reload test visits Gigs after reopening on Setlists and checks band-page `.band-setlist-row`) | CoS Fix-Round Note (3): `.band-tabs` removed; band opens on Setlists; `sectionOf` memory dropped |
| `scripts/check-nav-helpers.ts` | 7–17, 99, 116, 175–181 | Allowed `Setlists` on bare `#/band/<id>` instead of `Songs`; matched `/no Chat section/` instead of `/no Chat tab/`; hid `.band-page` instead of removed `.band-tabs`; tested `aria-disabled` on `bandInviteButton("qr")` / `openBandInvite` instead of removed `bandSectionTab` | CoS Fix-Round Note (4): re-pinned all 4 cases to the new `nav-band.ts` |
| `scripts/check-session-end.ts` | 500–502 | Pointed offline relaunch `bandPage()` at `#/band/${BAND.bandId}?s=gigs` instead of `#/band/${BAND.bandId}` | CoS Fix-Round Note (5): next gig card (`Open Friday`) moved into `?s=gigs` |
| `scripts/check-settings-panel.ts` | 413–417 | Allowed intentional `parseHash` diff in R1 where bare `#/band/<id>` (no `?s=`) now parses as `section: "setlists"` vs base default | CoS Fix-Round Note (6): intentional `#/band/<id>` default section change in `src/route.ts` |
| `scripts/check-save-on-exit.ts` | 1210–1218 | Updated X23 `leaveByTyping(hash)` to expect settled `hash` (plain `#/band/<id>`, `?s=members`, or trailing slash `#/band/<id>/`) instead of rewritten `MEMBERS` | CoS Fix-Round Note (7): `#/band/<id>` and `#/band/<id>/` no longer rewrite to `?s=members` |
| `scripts/check-display-name-clean.ts` | 370–389, 424–426 | Selected `@handle` with `:scope > small:not(.band-member-creator)` and allowed `.band-member-creator` between the name `span` and `@handle` | CoS Fix-Round Note (8): Members creator row renders `<small class="band-member-creator">Creator</small>` before `@handle` |

## EDGE-CASES rows

See also `reports/band-page-setlists/EDGE-CASES-row.md`.

| Area | Edge case | Behavior | Covered by |
|---|---|---|---|
| Band page setlists | Opening `#/band/<id>`, `#/band/<id>?s=setlists`, `#/band/<id>/setlists`, or unknown `?s=<other>` | Lands on the band page's Setlists section (`data-section="setlists"`) with no `.band-tabs`, no top `.next-gig` card, no circles, and no links to Songs/Gigs; bare `#/band/<id>` keeps that hash; header reads `Groovist – <name>`. Mark links (`#/setlists?band=<id>&setlist=<sid>`) still mark Shared with me. | `check:band-page-setlists` P1, P2, P7, P8; `check:routes`; `check:tab-retire` |
| Band page setlists | Band has 0 setlists, or phone opens `#/band/<id>` offline | 0 setlists renders `"No setlists yet."` inside the band page. Offline renders held setlists under `"Can't reach the server. Check your connection and try again."` with one `Try again` button. | `check:band-page-setlists` P5, P6 |
| Band page setlists | `/api/bands/open` returns `429 busy` while `/api/bands/library` resolves `200` with no cached band | `reloadLibrary()` does not wipe `error` on library success, so the refusal words remain visible with `Try again` and `Back to bands` instead of sticking on `Loading…`. | `check:band-dead-ends` (busy with nothing held) |
| Band page setlists | Owner renames a shared setlist in Mine and returns immediately to `#/band/<id>` | `BandPage` refreshes library on `useShareView` finish so the updated name appears without reload. | `check:band-page-setlists` P12 |
| Band page setlists | The player leaves the app and comes back (`visibilitychange`) after a setlist was renamed or added on the server | The page reads the library again, and the new name and the new row show with no reload. If an older read answers after a newer one, the page drops the older answer. | `check:band-page-setlists` R1, R2 |
| Band page setlists | The library read sent on the return fails, or no read answers within 15 s, before any library has arrived | If an earlier read works, its rows show, on Setlists and on Songs. If every read fails, the offline words and one `Try again` show, and `Try again` recovers. The page never stays on `Loading…`. | `check:band-page-setlists` R3, R4, R5 |
| Band page setlists | The sharer opens a setlist that exists only in the band (`localId` is null) from the band page | `Edit` renames it and the row on the band page shows the new name. | `check:band-page-setlists` G2 |
| Band page setlists | The code for the open setlist view cannot load | The page says `"This setlist couldn't load. Check your connection and try again."` with `Back`. The next tap opens the setlist once the signal is back. | `check:band-page-setlists` G3 |
| Band page setlists | The signal comes back while a setlist, or its editor with unsaved text, is open on the band page, and the band answers before the library | The setlist stays open and the typed text stays, both while the library read is out and after it lands or fails. Save then works. | `check:band-page-setlists` R6 |
| Setlists > Shared with me | The library read never answers | The band's setlists saved on this phone show, not `Loading…` for good. | `check:import-setlist` ("the band page whose /api/bands/library never answers") |
| Band page setlists | Opening `#/band/<id>?invite=1` or `#/band/<id>?s=members&invite=1` | Opens invite view (`data-view="invite"`); `Back` closes it and clears `invite=1`, keeping the section. A member who is not the creator sees who can invite, with no QR code. | `check:band-page-setlists` P9, G1 |
| Band page setlists | Members section Creator label | Renders `Creator` beside the creator's name on one row without altering `li > span:first-child` text; all member actions stay intact. | `check:band-page-setlists` P10; `check:bands`; `check:hold-members`; `check:display-name-clean` |

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| band lands on Setlists, no tabs/gig card | `check:band-page-setlists` P1, P2 (+ bite proof) | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround2.log`, `reports/band-page-setlists/logs/bite-route.log` |
| rows, open view, offline, share-finish refresh | `check:band-page-setlists` P3, P4, P5, P6, P12, G2, G3 (+ bite proof) | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround3.log`, `reports/band-page-setlists/logs/bite-page-setlists.log` |
| return refresh, never left on `Loading…` | `check:band-page-setlists` R1 to R5, red on the old source, green on the fix (+ 4 mutants) | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround3-red.log`, `reports/band-page-setlists/logs/check-band-page-setlists-fixround3.log`, `reports/band-page-setlists/logs/bite-return-oldM1.log`, `reports/band-page-setlists/logs/bite-return-oldM2.log`, `reports/band-page-setlists/logs/bite-return-newM1.log`, `reports/band-page-setlists/logs/bite-return-newM2.log` |
| open setlist and typed edits survive the signal coming back | `check:band-page-setlists` R6, red on the old source, green on the fix | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround4-red.log`, `reports/band-page-setlists/logs/check-band-page-setlists-fixround4.log` |
| Shared with me shows its saved rows while the library read hangs | `check:import-setlist`, green on the fix (+ 1 mutant) | PASS | `reports/band-page-setlists/logs/check-import-setlist-fixround4.log`, `reports/band-page-setlists/logs/bite-import-setlist-fixround4.log` |
| routes, &invite=1, unlinked Songs/Gigs | `check:band-page-setlists` P7, P8, P9, `check:routes`, `check:tab-retire`, `check:nav-helpers`, `check:settings-panel`, `check:save-on-exit` | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround2.log`, `reports/band-page-setlists/logs/check-routes-fixround2.log`, `reports/band-page-setlists/logs/check-tab-retire-fixround2.log`, `reports/band-page-setlists/logs/check-nav-helpers-fixround2.log`, `reports/band-page-setlists/logs/check-settings-panel-fixround2.log`, `reports/band-page-setlists/logs/check-save-on-exit-fixround2.log` |
| Members Creator label + actions | `check:band-page-setlists` P10, P11, P13, `check:bands`, `check:hold-members`, `check:display-name-clean`, `check:band-move` | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround2.log`, `reports/band-page-setlists/logs/check-bands-fixround2.log`, `reports/band-page-setlists/logs/check-hold-members-fixround2.log`, `reports/band-page-setlists/logs/check-display-name-clean-fixround2.log`, `reports/band-page-setlists/logs/check-band-move-fixround2.log` |
| App.tsx net-zero | `check:edit-cleanup`, `check:metronome-start` G1, `check:one-copy` (`src/App.tsx` +1/-1, 434 lines) | PASS | `reports/band-page-setlists/logs/check-edit-cleanup-fixround2.log`, `reports/band-page-setlists/logs/check-metronome-start-fixround2.log`, `reports/band-page-setlists/logs/check-one-copy-fixround2.log` |
| nothing else broke | Fix round 4 reran only `npm run build`, `check:band-page-setlists`, `check:import-setlist` and `check:band-dead-ends`, all `EXIT=0`, plus `check:ux-band-page`, `check:tab-retire` and `check:e2e-walks`, all with no FAIL line (the first and last end "passed", which they print only on exit 0; the `check:tab-retire` exit code was not saved). Fix round 3 reran only `npm run build`, `check:band-page-setlists` and `check:band-dead-ends`, all `EXIT=0`. The rest is from fix round 2, before `c48ab1b`: `npm run build`, all 11 CoS-authorized re-pinned CI checks, all 25 queue checks, `check:edit-cleanup`, and UI proof all `EXIT=0` (38/38 green). CI Deep verify on the fix is pending at the merge gate | PASS for the reruns, UNPROVEN for the rest on the fixed source | `reports/band-page-setlists/logs/build-fixround3.log`, `reports/band-page-setlists/logs/check-band-page-setlists-fixround3.log`, `reports/band-page-setlists/logs/check-band-dead-ends-fixround3.log`, `reports/band-page-setlists/logs/build-fixround2.log`, `reports/band-page-setlists/logs/check-e2e-walks-fixround2.log`, `reports/band-page-setlists/logs/check-chordpro-phone-fixround2.log`, `reports/band-page-setlists/logs/check-session-end-fixround2.log` |
