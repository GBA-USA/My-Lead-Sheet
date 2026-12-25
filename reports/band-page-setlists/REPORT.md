## HANDOFF
GOAL: Opening a band lands on that band's setlists; remove the tab row, next gig card, and links to Songs/Gigs from the page while keeping Songs and Gigs reachable at their addresses.
DECIDED: Antigravity Gemini Neon (gemini-4-neon-high), deep (batch bands-redesign-20261222, wave 3). Base origin/mls-int-20261113 (bacde9aa), with Waves 1-2 merged.
- Route (`src/route.ts`): `BAND_SECTIONS = ["setlists","chat","members","songs","gigs"]`; new `BAND_MENU_SECTIONS = ["setlists","chat","members"]`. `#/band/<id>` shows Setlists and keeps that address (dropped `sectionOf` memory). `#/band/<id>?s=setlists` and `#/band/<id>/setlists` open the band's setlists (removed old Setlists redirect). Kept `bandHref(bandId,"setlists",setlistId)` and `#/setlists?band=<id>&setlist=<sid>` unchanged. `?s=songs` and `?s=gigs` render as before; unknown `?s=` shows Setlists. `&invite=1` sets `invite: true` (opens Show as QR invite view; wave 4 swaps in sheet). `backHref` unchanged.
- Page (`src/band-page.tsx`, new `src/band-setlists.tsx`, `src/band-setlists.css`, `src/App.tsx` +1/-1 net-zero line passing `invite={route.invite}`): `.band-page` carries `data-section` and `data-sections`; removed `.band-tabs`; added `.band-section-head` (`Setlists`, `Chat`, `Members`, `Songs`, `Gigs`). Setlists rows show name and `"N songs · updated <date>"` in server order; tap opens `SharedSetlistsArea`'s open view imported lazily from `src/shared-setlists.ts` (not copied). Empty shows `"No setlists yet."`. Offline shows held setlists under `"Can't reach the server. Check your connection and try again."` with one `Try again`. Refreshes library on `visibilitychange` return and `useShareView` finish without clearing unrelated `/api/bands/open` errors while `band` is null. Members keeps all actions and adds `"Creator"` beside the creator's name. Moved next gig card and `"Gigs on this phone"` into Gigs section body; kept gig list load and `LiveGigStrip` untouched. Left top Invite/Show as QR buttons for wave 4. Published band name with `publishBandName`.
REJECTED: touching Setlists > Shared with me; removing `?s=songs` or `?s=gigs` routes; copying `SharedSetlistsArea`; changing Invite/QR buttons before wave 4.
Ruled out: deleting Songs/Gigs routes or member actions.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.

## What changed

Commits already on `cook/band-page-setlists` (off `bacde9aa`):
- `d241c14c` (`band-page-setlists: tests first`): `package.json` (+1 line `check:band-page-setlists`), new `scripts/check-band-page-setlists.ts` (536 lines), and re-pins across 14 owned check files (`scripts/check-routes.ts`, `check-tab-retire.ts`, `check-ux-band-page.ts`, `check-a11y-basics.ts`, `check-ux-theme-sweep.ts`, `check-ux-collapse-everywhere.ts`, `check-ux-layout-fix.ts`, `check-ux-band-status.ts`, `check-ux-plan-gig-route.ts`, `check-gig-date-display.ts`, `check-gig-past-dates.ts`, `check-import-setlist.ts`, `check-metronome-start.ts`, `check-ux-gig-view.ts`; `check-gig-plan-record.ts` passed without edits).
- `1d5402a2` / `bc02e6cd` (`band-page-setlists: agy Neon writer`): `src/route.ts`, `src/band-page.tsx`, new `src/band-setlists.tsx`, new `src/band-setlists.css`, `src/App.tsx` (+1/-1 net-zero passing `invite={route.invite}`), `scripts/nav-band.ts`, and initial verification logs/reports.

Fix-round changes (working tree ready for harness commit on `cook/band-page-setlists`, per CoS Fix Note 2026-12-25):
- `src/band-page.tsx` (`reloadLibrary`, line 227, -1 line): removed `setError("")` on library read success so that when `/api/bands/open` returns `429 busy` and `/api/bands/library` resolves `200` immediately afterward, the `/api/bands/open` error is preserved while `band` is still `null`, showing the refusal words with `Try again` and `Back to bands` instead of sticking on `Loading…`.
- `scripts/check-band-dead-ends.ts` (authorized re-pin, +5/-5 lines): updated `onBand` (lines 133–134) to wait for `data-section === "setlists"` (message `"${name}'s page with Setlists"`) instead of `.bands-members`, and updated lines 213, 244, and 270 to assert `location.hash === \`#/band/${bandId}\`` instead of `\`#/band/${bandId}?s=members\``.
- Re-ran `npm run build`, all 25 required checks (`check:band-page-setlists` 3/3 runs green), and `check:edit-cleanup` sequentially: **27/27 passed (`EXIT=0`)**. Removed the resolved `REPIN-NEEDED` section.

## Check exit codes

| Check | Exit | Notes | Log path |
|---|---|---|---|
| `npm run build` | 0 | `tsc --noEmit && vite build` clean | `reports/band-page-setlists/logs/build-fixround.log` |
| `npm run check:band-page-setlists` (run 1) | 0 | P1–P13 + UI proof + no page errors all ok | `reports/band-page-setlists/logs/check-band-page-setlists-fixround.log` |
| `npm run check:band-page-setlists` (run 2) | 0 | P1–P13 + UI proof + no page errors all ok | `reports/band-page-setlists/logs/check-band-page-setlists-fixround-run2.log` |
| `npm run check:band-page-setlists` (run 3) | 0 | P1–P13 + UI proof + no page errors all ok (3/3 green) | `reports/band-page-setlists/logs/check-band-page-setlists-fixround-run3.log` |
| `npm run check:routes` | 0 | all passed | `reports/band-page-setlists/logs/check-routes-fixround.log` |
| `npm run check:tab-retire` | 0 | all 12 cases ok | `reports/band-page-setlists/logs/check-tab-retire-fixround.log` |
| `npm run check:ux-band-page` | 0 | all 21 cases ok | `reports/band-page-setlists/logs/check-ux-band-page-fixround.log` |
| `npm run check:a11y-basics` | 0 | all 9 cases ok | `reports/band-page-setlists/logs/check-a11y-basics-fixround.log` |
| `npm run check:ux-theme-sweep` | 0 | 13,720 contrast + 430 overflow checks ok | `reports/band-page-setlists/logs/check-ux-theme-sweep-fixround.log` |
| `npm run check:ux-collapse-everywhere` | 0 | all 6 cases ok | `reports/band-page-setlists/logs/check-ux-collapse-everywhere-fixround.log` |
| `npm run check:ux-layout-fix` | 0 | all 11 cases ok | `reports/band-page-setlists/logs/check-ux-layout-fix-fixround.log` |
| `npm run check:ux-band-status` | 0 | all 24 cases ok | `reports/band-page-setlists/logs/check-ux-band-status-fixround.log` |
| `npm run check:ux-plan-gig-route` | 0 | all 13 cases ok | `reports/band-page-setlists/logs/check-ux-plan-gig-route-fixround.log` |
| `npm run check:gig-date-display` | 0 | all 16 cases ok | `reports/band-page-setlists/logs/check-gig-date-display-fixround.log` |
| `npm run check:gig-past-dates` | 0 | all 14 cases ok | `reports/band-page-setlists/logs/check-gig-past-dates-fixround.log` |
| `npm run check:import-setlist` | 0 | all 37 cases ok | `reports/band-page-setlists/logs/check-import-setlist-fixround.log` |
| `npm run check:metronome-start` | 0 | all 24 cases ok (incl. G1 App.tsx line guard) | `reports/band-page-setlists/logs/check-metronome-start-fixround.log` |
| `npm run check:ux-gig-view` | 0 | all 18 cases ok | `reports/band-page-setlists/logs/check-ux-gig-view-fixround.log` |
| `npm run check:gig-plan-record` | 0 | all 18 cases ok | `reports/band-page-setlists/logs/check-gig-plan-record-fixround.log` |
| `npm run check:bands` | 0 | all 12 cases ok | `reports/band-page-setlists/logs/check-bands-fixround.log` |
| `npm run check:shared-setlists` | 0 | all 15 cases ok | `reports/band-page-setlists/logs/check-shared-setlists-fixround.log` |
| `npm run check:share-follow` | 0 | all 31 cases ok | `reports/band-page-setlists/logs/check-share-follow-fixround.log` |
| `npm run check:setlist-code` | 0 | all passed | `reports/band-page-setlists/logs/check-setlist-code-fixround.log` |
| `npm run check:chat` | 0 | all 17 cases ok | `reports/band-page-setlists/logs/check-chat-fixround.log` |
| `npm run check:hold-members` | 0 | all 31 cases ok | `reports/band-page-setlists/logs/check-hold-members-fixround.log` |
| `npm run check:band-dead-ends` | 0 | all 6 cases ok (fixed `reloadLibrary` + CoS-authorized re-pin) | `reports/band-page-setlists/logs/check-band-dead-ends-fixround.log` |
| `npm run check:gig-pack-band` | 0 | all 6 cases ok | `reports/band-page-setlists/logs/check-gig-pack-band-fixround.log` |
| `npm run check:one-copy` | 0 | all passed (`src/App.tsx` 434 lines) | `reports/band-page-setlists/logs/check-one-copy-fixround.log` |
| `npm run check:edit-cleanup` | 0 | all 9 pins ok (N1–N4, R1–R5) | `reports/band-page-setlists/logs/check-edit-cleanup-fixround.log` |

## Bite proof

Two targeted throwaway mutations were applied, run against `npm run check:band-page-setlists`, confirmed red on the exact affected cases, and reverted cleanly (verified by `git diff` empty and subsequent 3/3 green runs):

1. **Route mutation (`src/route.ts:72-76`)**: reverted `parseHash` default section from `"setlists"` to `"members"`, `/band/<id>/setlists` back to Setlists mark redirect, and `&invite=1` to `{}`.
   - Result: **EXIT=1**, 11 cases failed (`reports/band-page-setlists/logs/bite-route.log`):
     - `FAIL P1 #/band/<id> shows Setlists, hash stays, header 'Groovist – <name>'`
     - `FAIL P2 no tab row, gig card, circles, or links to Songs/Gigs`
     - `FAIL P3 rows show name, song count, updated date in server order`
     - `FAIL P4 member opens setlist read-only, Live plays, song opens, return lands on band setlists`
     - `FAIL P5 empty shows 'No setlists yet.' (present, not whole page)`
     - `FAIL P6 offline held rows + note + Try again once`
     - `FAIL P7 old band setlists addresses open band setlists; mark link still marks Shared with me`
     - `FAIL P8 ?s=songs and ?s=gigs render (gig card in Gigs); unknown ?s= shows Setlists`
     - `FAIL P9 &invite=1 opens invite view via nav-band helpers and closes back`
     - `FAIL P12 owner rename in Mine shows on return`
     - `FAIL UI proof: 360/390/768/1024/1280 px, light and dark, tap boxes >= 44 px, no horizontal scroll`
2. **Page & setlists mutation (`src/band-page.tsx` Creator label + `useShareView` refresh; `src/band-setlists.tsx` `WORDS.empty` + `updatedLabel`)**: disabled `isCreator` prop (`false`), disabled `useShareView` reload, replaced `"No setlists yet."` with `"Empty"`, and returned `""` from `updatedLabel`.
   - Result: **EXIT=1**, 5 cases failed (`reports/band-page-setlists/logs/bite-page-setlists.log`):
     - `FAIL P3 rows show name, song count, updated date in server order: Zebra Set meta ("2 songs")`
     - `FAIL P5 empty shows 'No setlists yet.' (present, not whole page)`
     - `FAIL P10 Members shows Creator on one row; all member actions work: actual [] vs expected ['Sam Rivera']`
     - `FAIL P12 owner rename in Mine shows on return`
     - `FAIL UI proof: 360/390/768/1024/1280 px, light and dark, tap boxes >= 44 px, no horizontal scroll`
3. **Fix-round dead-end proof (`src/band-page.tsx:227`)**: CoS receipt `ctx-band-page-setlists-20261225-003223.md` showed `check:band-dead-ends` case 3 (`busy with nothing held`) failing when `reloadLibrary()` called `setError("")` on 200 after `/api/bands/open` returned 429; removing `setError("")` turned all 6 cases of `check:band-dead-ends` green (`reports/band-page-setlists/logs/check-band-dead-ends-fixround.log`).

## Rule flips

All flips below are within the brief's owned files (`scripts/nav-band.ts`, the listed Re-pins, and CoS-authorized `scripts/check-band-dead-ends.ts`):

| File | Lines | Flip | Reason |
|---|---|---|---|
| `scripts/nav-band.ts` | 14–53 | `BAND_SECTION_NAMES = ["Setlists", "Chat", "Members"]`; `openBandSection` navigates by address and waits on `data-section`; `bandSectionSelected`, `bandSectionNames`, `bandPageReady` read `data-section` / `data-sections` | `.band-tabs` removed; sections tracked on `.band-page` attributes |
| `scripts/check-routes.ts` | 325–354 | Added `parseHash` pins for `#/band/<id>` -> `section: "setlists"`, `/setlists`, `?s=setlists`, unknown `?s=`, and `&invite=1` | New route contract in `src/route.ts` |
| `scripts/check-tab-retire.ts` | 192–245, 394 | Asserted no `.band-tabs`/`[role=tab]` and `data-sections`; `#/band/<id>?s=setlists` and `/setlists` stay on band page; `#/setlists?band=` mark links still mark Shared with me | Old band setlists addresses now open band setlists |
| `scripts/check-ux-band-page.ts` | 52, 105, 195–221, 336–395, 579 | `#/band/<id>` lands on `setlists` with no `.band-tabs`; `sectionOf` memory dropped; `.next-gig` checked inside Gigs; Chat unread checked without `.band-tabs` | Tab row removed; next-gig card moved into Gigs; band lands on Setlists |
| `scripts/check-a11y-basics.ts` | 152–275 | Replaced `.band-tabs [role=tab]` DOM/style checks with `.band-section-head` + `data-section`/`data-sections` + zero-tabs + overflow/contrast assertions across all widths and themes | `.band-tabs` removed |
| `scripts/check-ux-theme-sweep.ts` | 362–367, 562–594 | Opened Gigs for next-gig check and verified band page layout/contrast without `.band-tabs` | `.band-tabs` removed; next-gig moved to Gigs |
| `scripts/check-ux-collapse-everywhere.ts` | 222–296 | Updated band route section visits to use `data-section` and Gigs address | `.band-tabs` removed; band lands on Setlists |
| `scripts/check-ux-layout-fix.ts` | 232–235 | Used `openBandSection` / `data-section` without `.band-tabs` | `.band-tabs` removed |
| `scripts/check-ux-band-status.ts` | 85–87, 164, 238–279, 481, 529 | Opened `?s=gigs` where `.next-gig` is checked; removed `.band-tabs` box assertion | `.band-tabs` removed; next-gig moved to Gigs |
| `scripts/check-ux-plan-gig-route.ts` | 137–326 | Opened Gigs before clicking Plan gig / reading `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-gig-date-display.ts` | 479–519 | Opened Gigs to inspect `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-gig-past-dates.ts` | 604–607 | Opened Gigs to inspect `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-import-setlist.ts` | 310–314, 487, 1164–1347 | Navigated via `openBandSection` / `data-section` without `.band-tabs` | `.band-tabs` removed; band lands on Setlists |
| `scripts/check-metronome-start.ts` | 719–781 | Opened `?s=gigs` before tapping Start gig on `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-ux-gig-view.ts` | 127, 380, 485–487, 593–597 | Opened `?s=gigs` to read `.next-gig` | `.next-gig` moved into Gigs |
| `scripts/check-band-dead-ends.ts` | 133–134, 213, 244, 270 | `onBand` waits for `data-section === "setlists"` (message `"Setlists"`) instead of `.bands-members`; lines 213, 244, 270 assert `location.hash === "#/band/<id>"` instead of `"#/band/<id>?s=members"` | CoS Fix Note 2026-12-25: bare `#/band/<id>` now lands on Setlists and keeps `#/band/<id>` without rewriting to `?s=members` |

## EDGE-CASES rows

See also `reports/band-page-setlists/EDGE-CASES-row.md`.

| Area | Edge case | Behavior | Covered by |
|---|---|---|---|
| Band page setlists | Opening `#/band/<id>`, `#/band/<id>?s=setlists`, `#/band/<id>/setlists`, or unknown `?s=<other>` | Lands on the band page's Setlists section (`data-section="setlists"`) with no `.band-tabs`, no top `.next-gig` card, no circles, and no links to Songs/Gigs; bare `#/band/<id>` keeps that hash; header reads `Groovist – <name>`. Mark links (`#/setlists?band=<id>&setlist=<sid>`) still mark Shared with me. | `check:band-page-setlists` P1, P2, P7, P8; `check:routes`; `check:tab-retire` |
| Band page setlists | Band has 0 setlists, or phone opens `#/band/<id>` offline | 0 setlists renders `"No setlists yet."` inside the band page. Offline renders held setlists under `"Can't reach the server. Check your connection and try again."` with one `Try again` button. | `check:band-page-setlists` P5, P6 |
| Band page setlists | `/api/bands/open` returns `429 busy` while `/api/bands/library` resolves `200` with no cached band | `reloadLibrary()` does not wipe `error` on library success, so the refusal words remain visible with `Try again` and `Back to bands` instead of sticking on `Loading…`. | `check:band-dead-ends` (busy with nothing held) |
| Band page setlists | Owner renames a shared setlist in Mine and returns immediately to `#/band/<id>` | `BandPage` refreshes library on `useShareView` finish and `visibilitychange` return so the updated name appears without reload. | `check:band-page-setlists` P12 |
| Band page setlists | Opening `#/band/<id>?invite=1` or `#/band/<id>?s=members&invite=1` | Opens invite view (`data-view="invite"`); `Back` closes it and clears `invite=1`, keeping the section. | `check:band-page-setlists` P9 |
| Band page setlists | Members section Creator label | Renders `Creator` beside the creator's name on one row without altering `li > span:first-child` text; all member actions stay intact. | `check:band-page-setlists` P10; `check:bands`; `check:hold-members` |

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| band lands on Setlists, no tabs/gig card | `check:band-page-setlists` P1, P2 (3/3 runs green + bite proof) | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround-run3.log`, `reports/band-page-setlists/logs/bite-route.log` |
| rows, open view, offline, refresh | `check:band-page-setlists` P3, P4, P5, P6, P12 (3/3 runs green + bite proof) | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround-run3.log`, `reports/band-page-setlists/logs/bite-page-setlists.log` |
| routes, &invite=1, unlinked Songs/Gigs | `check:band-page-setlists` P7, P8, P9, `check:routes`, `check:tab-retire` | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround-run3.log`, `reports/band-page-setlists/logs/check-routes-fixround.log`, `reports/band-page-setlists/logs/check-tab-retire-fixround.log` |
| Members Creator label + actions | `check:band-page-setlists` P10, P11, P13, `check:bands`, `check:hold-members` | PASS | `reports/band-page-setlists/logs/check-band-page-setlists-fixround-run3.log`, `reports/band-page-setlists/logs/check-bands-fixround.log`, `reports/band-page-setlists/logs/check-hold-members-fixround.log` |
| App.tsx net-zero | `check:edit-cleanup`, `check:metronome-start` G1, `check:one-copy` (`src/App.tsx` +1/-1, 434 lines) | PASS | `reports/band-page-setlists/logs/check-edit-cleanup-fixround.log`, `reports/band-page-setlists/logs/check-metronome-start-fixround.log`, `reports/band-page-setlists/logs/check-one-copy-fixround.log` |
| nothing else broke | `npm run build`, all 25 named checks (including `check:band-dead-ends`, `check:gig-pack-band`, `check:one-copy`), `check:edit-cleanup`, and UI proof all `EXIT=0` (CI Deep verify pending runner/CI gate) | PASS | `reports/band-page-setlists/logs/build-fixround.log`, `reports/band-page-setlists/logs/check-band-dead-ends-fixround.log`, `reports/band-page-setlists/logs/check-band-page-setlists-fixround-run3.log` |
