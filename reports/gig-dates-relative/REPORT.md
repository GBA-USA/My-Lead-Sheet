## HANDOFF
GOAL: Every check that plans, edits or starts a gig on a fixed 2026 date keeps working on any run day, including after that date has passed, by computing its gig dates from the run day. Tests only; no product change.
DECIDED: Tests-only writer (Neon). Added `scripts/gig-dates.ts` exporting `todayPlus(days, now)` (returning `YYYY-MM-DD` from the run day in the phone's local calendar) and `gigDay(date)` (returning the `"Dow Mon D"` display form `gigLine` renders). Replaced every non-pinned fixed gig date in the six owned checks with a date relative to the run day preserving its meaning (future gigs stay ahead of the run day; past gigs in `check-gig-date-window.ts` stay 24 days behind it). Kept all pure functions pinned to a fixed `today` argument (`check-gig-date-window.ts:147-286`) and pure `gigLine` formatting pins (`check-gig-plan-record.ts:73-80`) fixed. Every case kept its exact title, asserts and meaning.
REJECTED: any product change; skipping, deleting or renaming a case; loosening an assert; changing a check's clock stub unless the date depends on it.
Ruled out: refusing past dates (cook gig-past-dates, after this one); gig display changes.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: prebatch review 2026-12-16 1:48 PM ET (J4 FAIL: about 20 checks plan gigs on fixed 2026 dates); reports/gig-date-window/REPORT.md:4 (the earlier cook rejected refusing past dates for this reason and asked for a separate check-date cook first).
NEEDS TERRY: none.

# gig-dates-relative: REPORT

Branch `cook/gig-dates-relative` off `origin/mls-int-20261113` at base commit `24a382c`. Run day: `2026-12-19` (Windows laptop, headless Edge as `CHROME`).
Log directory (`L/` below): `C:/Users/guard/.gemini/antigravity-cli/brain/ac757991-f8b3-4ee9-8d65-31fe8b78f5ba/scratch/logs/`.

## What changed

Product files touched: **none** (`src/`, `worker/`, `public/`, `data/`, `package.json` untouched).

Changed and added files (`git status --short` / `git diff --stat`):
- `scripts/gig-dates.ts` (new, 20 lines; ESLint exit 0, Prettier exit 0):
  - `todayPlus(days: number, now = new Date()): string`: local-calendar date arithmetic (`new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)`) returning `YYYY-MM-DD`, safe across DST, month ends, leap days and year boundaries.
  - `gigDay(date: string): string`: returns `"Dow Mon D"` (e.g. `"Sat Nov 21"`) parsed in UTC from `YYYY-MM-DD` to match `src/gig-plan-model.ts`'s `gigLine`.
- `scripts/check-gig-plan.ts` (+11/-6): moved all four planned gig dates (`2026-11-20`, `2026-11-27`, `2026-12-05`, `2026-12-13`) to `todayPlus(7)`, `todayPlus(14)`, `todayPlus(22)`, `todayPlus(30)`.
- `scripts/check-gig-plan-record.ts` (+27/-17): moved the pure `draftProblem` calls (`2026-11-27` -> `todayPlus(14)` since `draftProblem` defaults `today` to `todayOf(new Date())`) and all planned gig dates in `boxCases` and `beforeColumns` to `todayPlus(2..35)`, with `REHEARSAL_LINE` using `gigDay(REHEARSAL_DATE)` for the card/chat/live-screen assertions. Kept the pure `gigLine` pins (`PLAN` and lines 73-80) untouched.
- `scripts/check-gig-songs.ts` (+6/-5): moved all five planned gig dates (`2026-11-27..30`, `2026-11-13`) to `todayPlus(14..17)` and `todayPlus(2)` (so `gEnded` is planned before `/api/bands/gig/end` moves it to `ended`, keeping it earlier than the other four gigs and valid even after `gig-past-dates` refuses past dates).
- `scripts/check-fanout.ts` (+2/-1): moved `planGig` date (`2026-11-27`) to `todayPlus(14)`.
- `scripts/check-e2e-walks.ts` (+2/-1): moved `GIG.date` (`2026-12-19`) to `todayPlus(7)`.
- `scripts/check-gig-date-window.ts` (+6/-4): moved the non-pinned past gig date in the browser/Worker cases (`2026-11-20`, lines 402, 463, 479) to `PAST_DATE = todayPlus(-24)` (preserving its 24-day lag behind the run day). Pure cases with fixed `today` arguments (lines 146-286) have zero diff.

Total diff: 6 files modified (+54/-34 lines) + 1 new helper (20 lines) = 108 changed lines, all under `scripts/`.

## Fixed gig dates grep & classification

Source command: `Select-String -Path "scripts\check-*.ts" -Pattern "20(25|26|27)-[0-9]{2}-[0-9]{2}"` (equivalent to `grep -nE "20(25|26|27)-[0-9]{2}-[0-9]{2}" scripts/check-*.ts`, run on the start head before edits; 151 total matches).

### Owned checks (6 files)

| File:Line (start head) | Fixed date | Action | Reason |
|---|---|---|---|
| `scripts/check-gig-plan.ts:196` | `2026-11-27` | **moved** -> `todayPlus(14)` | Default gig date in `plan()` helper |
| `scripts/check-gig-plan.ts:224` | `2026-11-20` | **moved** -> `todayPlus(7)` | `needG1()` fallback gig plan |
| `scripts/check-gig-plan.ts:229` | `2026-12-13` | **moved** -> `todayPlus(30)` | `needG3()` Sunday brunch gig plan |
| `scripts/check-gig-plan.ts:238` | `2026-11-20` | **moved** -> `todayPlus(7)` | Plan a gig form Date field for `g1` |
| `scripts/check-gig-plan.ts:248` | `2026-11-20` | **moved** -> `todayPlus(7)` | Assert `seen.gig.date` matches planned `g1` date |
| `scripts/check-gig-plan.ts:267` | `2026-12-05` | **moved** -> `todayPlus(22)` | Plan a gig form Date field for `g2` |
| `scripts/check-gig-plan-record.ts:72` | `2026-11-21` | **kept-fixed** | Pure `PLAN` fixture for `gigLine` and `againDraft` (no clock/today dependency; cross-referenced by `check-gig-date-display.ts:129`) |
| `scripts/check-gig-plan-record.ts:76` | `2026-11-27` | **kept-fixed** | Pure `gigLine` formatting pin (`"Gig · Fri Nov 27"`) |
| `scripts/check-gig-plan-record.ts:77` | `2026-11-21` | **kept-fixed** | Pure `gigLine` formatting pin (`"Gig · Sat Nov 21 · 12:00 PM (call 11:30 AM)"`) |
| `scripts/check-gig-plan-record.ts:78` | `2026-12-31` | **kept-fixed** | Pure `gigLine` formatting pin (`"Gig · Thu Dec 31 · 12:30 AM · The Barn"`) |
| `scripts/check-gig-plan-record.ts:79` | `2026-11-21` | **kept-fixed** | Pure `gigLine` formatting pin (`"Rehearsal · Sat Nov 21 · Call 6:15 PM"`) |
| `scripts/check-gig-plan-record.ts:89` | `2026-11-27` | **moved** -> `todayPlus(14)` | Passed to `draftProblem(ready)` with default `today = todayOf(new Date())` |
| `scripts/check-gig-plan-record.ts:92` | `2026-11-27` | **moved** -> `todayPlus(14)` | Passed to `draftProblem({ ...draft, date })` with default `today` |
| `scripts/check-gig-plan-record.ts:269` | `2026-11-27` | **moved** -> `todayPlus(14)` | Default gig date in `planApi()` |
| `scripts/check-gig-plan-record.ts:288` | `2026-11-21` | **moved** -> `todayPlus(8)` | `needG1()` fallback plan for Thursday rehearsal (`REHEARSAL_DATE`) |
| `scripts/check-gig-plan-record.ts:296` | `2026-11-21` | **moved** -> `todayPlus(8)` | Plan form Date field for Thursday rehearsal; card/chat/live assertions use `gigDay(REHEARSAL_DATE)` |
| `scripts/check-gig-plan-record.ts:352` | `2026-11-27` | **moved** -> `todayPlus(14)` | `gB` Barn dance gig plan |
| `scripts/check-gig-plan-record.ts:402` | `2026-11-28` | **moved** -> `todayPlus(15)` | Plan again form Date field (`AGAIN_DATE`) |
| `scripts/check-gig-plan-record.ts:406` | `2026-11-28` | **moved** -> `todayPlus(15)` | Assert `made.date` equals `AGAIN_DATE` |
| `scripts/check-gig-plan-record.ts:466` | `2026-12-04` | **moved** -> `todayPlus(21)` | Slow night gig plan |
| `scripts/check-gig-plan-record.ts:491` | `2026-12-11` | **moved** -> `todayPlus(28)` | Stale night gig plan |
| `scripts/check-gig-plan-record.ts:531` | `2026-12-18` | **moved** -> `todayPlus(35)` | Side gig plan |
| `scripts/check-gig-plan-record.ts:797` | `2026-11-13` | **moved** -> `todayPlus(2)` | `beforeColumns()` Old Friday gig plan (upcoming gig migrated across old schema) |
| `scripts/check-gig-plan-record.ts:836` | `2026-11-20` | **moved** -> `todayPlus(9)` | `beforeColumns()` New Friday gig plan (7 days after Old Friday) |
| `scripts/check-gig-songs.ts:206` | `2026-11-27` | **moved** -> `todayPlus(14)` | Default gig date in `planApi()` (used for `g1`) |
| `scripts/check-gig-songs.ts:235` | `2026-11-28` | **moved** -> `todayPlus(15)` | `gLive` Saturday at the Barn |
| `scripts/check-gig-songs.ts:236` | `2026-11-29` | **moved** -> `todayPlus(16)` | `gOld` Sunday brunch |
| `scripts/check-gig-songs.ts:237` | `2026-11-30` | **moved** -> `todayPlus(17)` | `gOne` Acoustic slot |
| `scripts/check-gig-songs.ts:238` | `2026-11-13` | **moved** -> `todayPlus(2)` | `gEnded` Last week (planned via `/api/bands/gig/plan` then immediately ended via `/api/bands/gig/end`) |
| `scripts/check-fanout.ts:947` | `2026-11-27` | **moved** -> `todayPlus(14)` | `planGig()` date used for all 6 live fan-out gigs |
| `scripts/check-e2e-walks.ts:45` | `2026-12-19` | **moved** -> `todayPlus(7)` | `GIG.date` planned in walk 5 band at both viewport sizes |
| `scripts/check-gig-date-window.ts:147,149,152` | `2026-12-14`, `2026-11-20` | **kept-fixed** | Pure `"worker window"` pinned to fixed `today = "2026-12-14"` |
| `scripts/check-gig-date-window.ts:158-159` | `2026-12-14` | **kept-fixed** | Pure `"leap day"` pinned to fixed `today = "2026-12-14"` |
| `scripts/check-gig-date-window.ts:200-204,209,211` | `2026-02-30`, `2027-02-29`, `2026-13-01`, `2026-12-14` | **kept-fixed** | Pure `"malformed"` pinned to fixed `today = "2026-12-14"` and invalid date literals |
| `scripts/check-gig-date-window.ts:216-219,224` | `2026-12-14`, `2026-11-20` | **kept-fixed** | Pure `"form 9999"` pinned to fixed `today = "2026-12-14"` |
| `scripts/check-gig-date-window.ts:227-229` | `2026-11-20`, `2026-12-14` | **kept-fixed** | Pure `"past 2026 unchanged"` pinned to fixed `today = "2026-12-14"` |
| `scripts/check-gig-date-window.ts:242` | `2026-12-14`, `2026-02-28`, `2027-12-31` | **kept-fixed** | Pure `"500 loop"` explicit `UTC_DAYS` anchor table |
| `scripts/check-gig-date-window.ts:394` | `2026-11-20` | **kept-fixed** | Case title string (case titles must not be renamed) |
| `scripts/check-gig-date-window.ts:402` | `2026-11-20` | **moved** -> `todayPlus(-24)` | Live Worker check for past date inside window (kept 24 days behind run day) |
| `scripts/check-gig-date-window.ts:418` | `2026-02-30` | **kept-fixed** | Malformed non-existent calendar day (always `400 bad-date`); note `:416` `"2028-02-29"` is also kept fixed (explicit leap-day pin, not 2025-2027, and not every 2-year window contains a leap day) |
| `scripts/check-gig-date-window.ts:460` | `2026-11-20` | **kept-fixed** | Case title string (case titles must not be renamed) |
| `scripts/check-gig-date-window.ts:463,479` | `2026-11-20` | **moved** -> `todayPlus(-24)` | Live app check `"past 2026 unchanged"` Form Date + `gigsOf` assertion (kept 24 days behind run day) |

### Non-owned checks found in repo-wide grep (kept-fixed — out of scope for this brief)

| File:Lines | Kind of date | Status |
|---|---|---|
| `scripts/check-band-song-dupes.ts:317,361,412`, `scripts/check-links.ts:388`, `scripts/check-song-info.ts:748`, `scripts/check-song-notes.ts:444`, `scripts/check-ux-invite-links.ts:355`, `scripts/check-chordpro-worker.ts:320`, `scripts/check-share-revoke.ts:203,315,356,398,497,630,671` | Live `/api/bands/gig/plan` calls with fixed 2026 dates | **kept-fixed** (not in owned files; candidate follow-up before `gig-past-dates`) |
| `scripts/check-band-chart-room.ts:158`, `scripts/check-band-status.ts:87`, `scripts/check-gig-corners.ts:183`, `scripts/check-guest-keep.ts:134`, `scripts/check-leader-drawer.ts:172`, `scripts/check-metronome-icon.ts:1291`, `scripts/check-mirror.ts:1182`, `scripts/check-p4-pins.ts:190`, `scripts/check-session-end.ts:146`, `scripts/check-stage.ts:156` | Stubbed `w.__gig` / fixture / SQLite seed gig records (not calling `/api/bands/gig/plan`) | **kept-fixed** (not in owned files; stubbed state) |
| `scripts/check-gig-date-display.ts:135-503` | Pinned pure `today`/`now` tests + fixed `PAGE_NOW = 2026-12-31T10:30:00Z` clock stub | **kept-fixed** (not in owned files; clock-pinned) |
| `scripts/check-a11y-basics.ts:105`, `scripts/check-ci-deep.ts:11-12`, `scripts/check-deep-verify-reuse.ts:62,178-179`, `scripts/check-existing-song-cancel.ts:62`, `scripts/check-gig-corners.ts:743`, `scripts/check-new-song.ts:496`, `scripts/check-shared-setlists.ts:267,276,286,296,363`, `scripts/check-song-editor-focus.ts:59`, `scripts/check-song-import.ts:484,883`, `scripts/check-song-info.ts:152`, `scripts/check-song-paste.ts:1339`, `scripts/check-song-search.ts:77,96`, `scripts/check-song-start.ts:127`, `scripts/check-sync-rating.ts:210-237`, `scripts/check-usage-limits.ts:190` | Non-gig dates (mock MusicBrainz `created` timestamps, comments, sync history keys, screenshot filenames, pure `oldestKeptDay`) | **kept-fixed** (not gig dates, not in owned files) |

## Rule flips / changed assertions

No assertion was removed, skipped, loosened, or weakened. Per the tests-only exception for `gig-dates-relative`, the only literal expectations updated are the dates that moved from fixed 2026 strings to `todayPlus(...)` / `gigDay(...)`:
- `scripts/check-gig-plan.ts:253` (was `:248`): `seen.gig.date` expects `ELKS_DATE` (`todayPlus(7)`) instead of `"2026-11-20"` — matches the date entered into the form 12 lines above.
- `scripts/check-gig-plan-record.ts:317,347,350,353` (was `:310,340,343,346`): card, band chat card, and live-screen header expect `REHEARSAL_LINE` (`Rehearsal · ${gigDay(REHEARSAL_DATE)} · 7:00 PM (call 6:15) · Elks Lodge`) instead of fixed `"Sat Nov 21"` — matches the date entered into the form (`REHEARSAL_DATE = todayPlus(8)`).
- `scripts/check-gig-plan-record.ts:414` (was `:406`): `made.date` expects `AGAIN_DATE` (`todayPlus(15)`) instead of `"2026-11-28"` — matches the date entered into Plan again.
- `scripts/check-gig-date-window.ts:481` (was `:479`): `gigsOf(blue)` expects `[PAST_DATE]` (`todayPlus(-24)`) instead of `["2026-11-20"]` — matches the past date entered into the form 16 lines above.

## Forward-clock proof (`2027-03-01`, old vs new)

A throwaway Node preload shim (`scratch/clock-shim.mjs`, outside the worktree) shifted `globalThis.Date` to `2027-03-01` local noon (preserving real elapsed time for timers), logged every `POST /api/bands/gig/plan` date, and rejected dates `< "2027-03-01"` with `400 {"error":"bad-date"}` (`SHIM_TODAY=2027-03-01 SHIM_REJECT_PAST=1`, `MLS_BUILD_CACHE=0` so shifted `Date.now()` does not expire Vite cache entries).

| Check | Old code on `2027-03-01` | New code on `2027-03-01` | Dates sent on new code (`2027-03-01`) | Logs |
|---|---|---|---|---|
| `check:gig-plan` | **FAIL** (exit 1, 11 failed: `2026-11-20`, `2026-12-13` PAST) | **PASS** (exit 0, 12 ok) | `2027-03-08`, `2027-03-15`, `2027-03-23`, `2027-03-31` | `L/old-2027-gig-plan.log`, `L/new-2027-gig-plan.log` |
| `check:gig-plan-record` | **FAIL** (exit 1, box cases + `Old Friday` `2026-11-13` PAST) | **PASS** (exit 0, 18 ok; `REHEARSAL_LINE` checked `Tue Mar 9`) | `2027-03-03`, `2027-03-09`, `2027-03-10`, `2027-03-15`, `2027-03-16`, `2027-03-22`, `2027-03-29`, `2027-04-05` | `L/old-2027-gig-plan-record.log`, `L/new-2027-gig-plan-record.log` |
| `check:gig-songs` | **FAIL** (exit 1, `Friday at the Elks` `2026-11-27` PAST) | **PASS** (exit 0, 8 ok) | `2027-03-03`, `2027-03-15`, `2027-03-16`, `2027-03-17`, `2027-03-18` | `L/old-2027-gig-songs.log`, `L/new-2027-gig-songs.log` |
| `check:fanout` | **FAIL** (exit 1, `Friday fan-out` `2026-11-27` PAST) | **PASS** (exit 0, 39 ok) | `2027-03-15` (all 6 planned gigs) | `L/old-2027-fanout.log`, `L/new-2027-fanout.log` |
| `check:e2e-walks` | **FAIL** (exit 1, 2 failed: `Walk Night at the Mill` `2026-12-19` PAST at both Fold 7 sizes) | **PASS** (exit 0, 22 ok) | `2027-03-08` (both Fold 7 sizes) | `L/old-2027-e2e-walks.log`, `L/new-2027-e2e-walks.log` |
| `check:gig-date-window` | Node-only clock shim not possible for the live cases: `workerd` (native binary) and `msedge.exe` read the OS wall clock (`2026-12-19`), so shifting only Node to `2027-03-01` creates intentional clock skew against the live Worker's `today+2y` max (`2028-12-20` vs `2029-03-01`) and Edge's passed-day check (`2027-02-05` looks future to an unshifted browser). Computed `PAST_DATE = todayPlus(-24)`: on `2026-12-19` -> `"2026-11-25"` (3/3 live runs green); on `2027-03-01` -> `"2027-02-05"` (always 24 days behind run day). | — | `2026-11-25` (on `2026-12-19`) / `2027-02-05` (on `2027-03-01`) | `L/after-gig-date-window-{1,2,3}.log` |

## Verification runs (before & after x3, case counts & exit codes)

Note: `q` was not used on this laptop; every check ran in the foreground, one at a time, stdout/stderr redirected to `L/` and exit code recorded.

| Command | Start head (before) | After run 1 | After run 2 | After run 3 | Case title diffs (before vs after 1/2/3) | Logs |
|---|---|---|---|---|---|---|
| `npm run build` | exit 0 | exit 0 | — | — | — | `L/base-build.log`, `L/after-build.log` |
| `npm run check:gig-plan` | exit 0, 12 ok | exit 0, 12 ok | exit 0, 12 ok | exit 0, 12 ok | 0 / 0 / 0 | `L/base-gig-plan.log`, `L/after-gig-plan-{1,2,3}.log` |
| `npm run check:gig-plan-record` | exit 0, 18 ok | exit 0, 18 ok | exit 0, 18 ok | exit 0, 18 ok | 0 / 0 / 0 | `L/base-gig-plan-record.log`, `L/after-gig-plan-record-{1,2,3}.log` |
| `npm run check:gig-songs` | exit 0, 8 ok | exit 0, 8 ok | exit 0, 8 ok | exit 0, 8 ok | 0 / 0 / 0 | `L/base-gig-songs.log`, `L/after-gig-songs-{1,2,3}.log` |
| `npm run check:fanout` | exit 0, 39 ok | exit 0, 39 ok (rerun; see failure note below) | exit 0, 39 ok | exit 0, 39 ok | 0 / 0 / 0 | `L/base-fanout.log`, `L/after-fanout-{1-rerun,2,3}.log` |
| `npm run check:e2e-walks` | exit 0, 22 ok | exit 0, 22 ok | exit 0, 22 ok | exit 0, 22 ok | 0 / 0 / 0 | `L/base-e2e-walks.log`, `L/after-e2e-walks-{1,2,3}.log` |
| `npm run check:gig-date-window` | exit 0, 13 ok | exit 0, 13 ok | exit 0, 13 ok | exit 0, 13 ok | 0 / 0 / 0 | `L/base-gig-date-window.log`, `L/after-gig-date-window-{1,2,3}.log` |
| `npm run check:one-copy` | — | exit 0 | — | — | — | `L/after-one-copy.log` |
| `npx eslint scripts/gig-dates.ts` | — | exit 0 | — | — | — | (inline) |
| `npx prettier --check scripts/gig-dates.ts` | — | exit 0 | — | — | — | (inline) |

### Failure rerun & explanation

- `npm run check:fanout` initial run 1 (`L/after-fanout-1.log`, exit 1): failed in case `7. a repeat opId changes nothing on the room or any phone` at `scripts/check-fanout.ts:1052` (`the room names the repeated op ([{"kind":"gig-refused","opId":null,"refused":"repeat"},{"kind":"gig-refused","opId":"01MA6RT9RG8CS7WC381S7CF7H2-7","refused":"repeat"}])`). This is a pre-existing WebSocket message-arrival ordering flake unrelated to the single gig date changed at `scripts/check-fanout.ts:948`. Rerunning immediately (`L/after-fanout-1-rerun.log`) passed (39 ok, exit 0), followed by runs 2 and 3 (39 ok, exit 0 each) plus the `2027-03-01` forward-clock run (39 ok, exit 0).
- `old-2027-e2e-walks` first attempt (`task-101`): failed at driver boot because shifting `Date.now()` +72 days caused `scripts/build-cache.ts:213` (`now - statSync(donePath).mtimeMs > UNUSED_MS`) to evict the freshly built cache directory. Setting `MLS_BUILD_CACHE=0` resolved the shim artifact; `old-2027-e2e-walks` then failed specifically on `walk 5 band` at both Fold 7 sizes due to `date=2026-12-19` being past (`L/old-2027-e2e-walks.log`), and `new-2027-e2e-walks` passed 22/22 (`L/new-2027-e2e-walks.log`).

## EDGE-CASES rows

- **EC-pending (gig-dates-relative)**: Checks that call `/api/bands/gig/plan`, fill the Plan gig Date input, or call `draftProblem(draft)` with default `today` must compute gig dates from the run day via `scripts/gig-dates.ts` (`todayPlus(days)` and `gigDay(date)`), using `days >= 2` for future gigs so they stay strictly upcoming across UTC-12..UTC+14 timezone skew and year boundaries, and negative `days` only when intentionally testing past-date behavior. Pure formatting or fixed-`today` pins stay fixed.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| fixed gig dates found and classified | Full grep of `20(25\|26\|27)-[0-9]{2}-[0-9]{2}` across `scripts/check-*.ts` classified in table above (all 6 owned checks + non-owned matches) | PASS | `steps/7/output.txt` (classified in report) |
| moved dates follow the run day | Forward-clock `2027-03-01` runs with `SHIM_REJECT_PAST=1`: all 5 shimmed checks FAIL on old code (exit 1, 2026 dates PAST) and PASS on new code (exit 0, same case counts, `2027-03-03..2027-04-05` UPCOMING); `check:gig-date-window` `PAST_DATE = todayPlus(-24)` computes `2026-11-25` on `2026-12-19` and `2027-02-05` on `2027-03-01` (Node-only shim limitation for live `workerd`/Edge explained) | PASS | `L/old-2027-*.log`, `L/new-2027-*.log` |
| each owned check still green, same case count | All 6 owned checks passed on start head and 3/3 after edits with identical case counts (12, 18, 8, 39, 22, 13) and 0 case-title diffs; `build` and `check:one-copy` exit 0 | PASS | `L/base-*.log`, `L/after-*-{1,2,3}.log`, `L/after-fanout-1-rerun.log`, `L/after-build.log`, `L/after-one-copy.log` |
| product untouched | `git status --short` and `git diff --stat` list only `scripts/gig-dates.ts` (new) and the 6 owned `scripts/check-*.ts` files (+54/-34); `check-gig-date-window.ts` pure cases (lines 146-286) have 0 diff | PASS | `steps/235/output.txt`, `steps/239/output.txt` |

## Fix round: PR #284 at 2445329 (CI run 50477501073)

Goal: make `check:song-paste` and `check:password` pass on PR #284. Neither failure comes from this PR's code. Both are one-off timing failures under CI load, so no product or check code changes in this round.

| Failing item | Answer | Proof |
|---|---|---|
| `check:song-paste` | WHY NOT: nothing to fix. Case 21 timed out waiting for the service worker before going offline (`timed out waiting for the service worker at http://127.0.0.1:35973/#/song/19`). All other cases passed. | The tree at 2445329 matches c37a8e5 outside `reports/` (`git diff --stat c37a8e5 2445329` lists only `reports/gig-dates-relative/EDGE-CASES-row.md` and `REPORT.md`). Deep verify run 50472915900 at c37a8e5 passed it (`check:song-paste 0 128s 1`). The one rerun on 2445329 on the laptop passed (`q: [song-paste] exit=0`). |
| `check:password` | WHY NOT: nothing to fix. `assert.ok(await click("Change password"))` at `scripts/check-password.ts:380` returned false once. CLAUDE.md lists `check:password` as known flaky under load. | Same tree identity as above. Run 50472915900 passed it (`check:password 0 39s 1`). The one rerun on 2445329 on the laptop passed (`q: [password] exit=0`). |

- `npm run build`: `q: [build] exit=0`.
- Neither failing check imports `scripts/gig-dates.ts` or any check script this PR changes.
- Repro-first step: no case was added. A case that fails at 2445329 and passes after a fix would have to be invented, because the head already passes both checks and has a green Deep verify on the same tree.
- Make it impossible: CHECK=none. The flake sources are `scripts/check-song-paste.ts` case 21 (the service-worker wait before going offline) and `scripts/check-password.ts:380` (a click right after `toAccount()`). This PR does not touch those files, so they are out of scope here. They are left for the batch-end pass.
- Not run, as briefed: the full suite and `npm run verify`.
