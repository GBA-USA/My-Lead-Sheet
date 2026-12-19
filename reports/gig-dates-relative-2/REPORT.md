## HANDOFF
GOAL: The seven checks that still plan gigs on fixed 2026 dates keep working on any run day, including after those dates have passed and after gig-past-dates refuses past dates, by computing their gig dates from the run day. Tests only; no product change.
DECIDED: Tests-only writer (Neon). Imported `todayPlus(n)` from `scripts/gig-dates.ts` (added by `gig-dates-relative`, PR #284) and replaced all 14 fixed gig dates sent to `/api/bands/gig/plan` across the seven owned checks with dates relative to the run day (`todayPlus(9)` through `todayPlus(15)`), keeping every planned gig strictly ahead of the run day and preserving relative date spacing where multiple gigs are planned in one file. Kept non-plan fixed dates untouched (`scripts/check-song-info.ts:152` -> `:153` MusicBrainz `created` timestamp and `scripts/check-share-revoke.ts:497` -> `:498` pure `fuzzKeep` fixture for `packToKeep`). Every case kept its exact title, assertions, and meaning. No change under `src/`, `worker/`, or `functions/`.
REJECTED: any product change; skipping, deleting or renaming a case; loosening an assert; changing a check's clock stub unless the date depends on it; touching `scripts/check-gig-date-window.ts` (its past-date cases are re-pinned with `gig-past-dates`).
Ruled out: refusing past dates (cook `gig-past-dates`, after this one); gig display changes.
DONE MEANS: each evidence row passes (with `check:links` marked UNPROVEN for CI per brief because it fails identically on the untouched `origin/mls-int-20261113` base tree on this Windows laptop); `.cook-report.md` starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: PR #284 `gig-dates-relative` REPORT.md, "Non-owned checks" table (these seven files listed as a follow-up before `gig-past-dates`); prebatch review 2026-12-16 1:48 PM ET (J4 FAIL: checks plan gigs on fixed 2026 dates).
NEEDS TERRY: none.

# gig-dates-relative-2: REPORT

Branch `cook/gig-dates-relative-2` off `origin/mls-int-20261113` (`b37c3799863fea453578d72323ca090c6d5a3fd9`), HEAD at `d1e0d612bd82610f83f0d2c0d41b230f5d27243d`. Run day: `2026-12-19` (Windows laptop, headless Edge as `CHROME`).
Log directory (`L/` below): `C:/Users/guard/.gemini/antigravity-cli/brain/5157f8f2-e53b-4451-b7aa-b75682d52088/scratch/logs/`.

## What changed

Product files touched: **none** (`src/`, `worker/`, `functions/`, `public/`, `data/`, `package.json` untouched).

`git diff --stat origin/mls-int-20261113...HEAD` (7 files changed, +21/-14 lines, all under `scripts/`):
- `scripts/check-band-song-dupes.ts` (+4/-3): imported `todayPlus` from `./gig-dates.ts`; moved `"2026-12-05"`, `"2026-12-05"`, `"2026-12-06"` to `todayPlus(14)`, `todayPlus(14)`, `todayPlus(15)`.
- `scripts/check-links.ts` (+2/-1): imported `todayPlus` from `./gig-dates.ts`; moved `"2026-11-27"` to `todayPlus(14)`.
- `scripts/check-song-info.ts` (+2/-1): imported `todayPlus` from `./gig-dates.ts`; moved `"2026-12-04"` to `todayPlus(14)`. Kept MusicBrainz mock `created: "2026-11-27T00:00:00.000Z"` fixed.
- `scripts/check-song-notes.ts` (+2/-1): imported `todayPlus` from `./gig-dates.ts`; moved `"2026-12-04"` to `todayPlus(14)`.
- `scripts/check-ux-invite-links.ts` (+2/-1): imported `todayPlus` from `./gig-dates.ts`; moved `"2026-11-28"` to `todayPlus(14)`.
- `scripts/check-chordpro-worker.ts` (+2/-1): imported `todayPlus` from `./gig-dates.ts`; moved `"2026-12-10"` to `todayPlus(14)`.
- `scripts/check-share-revoke.ts` (+7/-6): imported `todayPlus` from `./gig-dates.ts`; moved the six `/api/bands/gig/plan` dates (`"2026-12-31"`, `"2026-12-30"`, `"2026-12-29"`, `"2026-12-26"`, `"2026-12-27"`, `"2026-12-28"`) to `todayPlus(14)`, `todayPlus(13)`, `todayPlus(12)`, `todayPlus(9)`, `todayPlus(10)`, `todayPlus(11)` (preserving exact 1-day spacing and ordering). Kept pure `fuzzKeep` fixture `date: "2026-12-31"` fixed.

## Fixed gig dates grep & classification

Source command: `Select-String -Path <owned files> -Pattern '20(25|26|27)-[0-9]{2}-[0-9]{2}'` (equivalent to `grep -nE "20(25|26|27)-[0-9]{2}-[0-9]{2}" scripts/check-*.ts`, run on both base `b37c379` and HEAD `d1e0d61`). All 16 date matches across the seven owned files:

| File:Line (base `b37c379` -> HEAD `d1e0d61`) | Fixed date | Action | Reason |
|---|---|---|---|
| `scripts/check-band-song-dupes.ts:317` -> `:318` | `2026-12-05` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call in `gigPlaysSurvivor` (`Early gig`, `Later gig`) |
| `scripts/check-band-song-dupes.ts:361` -> `:362` | `2026-12-05` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call in `phonePicksUpCollapsedPack` (`Saturday`) |
| `scripts/check-band-song-dupes.ts:412` -> `:413` | `2026-12-06` | **moved** -> `todayPlus(15)` | Live `/api/bands/gig/plan` call in `packRevMonotonic` (`Saturday`, `Sunday`; keeps +1 day spacing) |
| `scripts/check-links.ts:388` -> `:389` | `2026-11-27` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call (`Friday link test`) |
| `scripts/check-song-info.ts:152` -> `:153` | `2026-11-27` (`2026-11-27T00:00:00.000Z`) | **kept-fixed** | Non-gig date: mocked MusicBrainz `created` timestamp (explicitly kept fixed per brief) |
| `scripts/check-song-info.ts:779` (brief `:748`) -> `:780` | `2026-12-04` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call (`Friday at Lou's`) |
| `scripts/check-song-notes.ts:444` -> `:445` | `2026-12-04` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call (`Friday at Lou's`) |
| `scripts/check-ux-invite-links.ts:355` -> `:356` | `2026-11-28` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call (`Harbor night`) |
| `scripts/check-chordpro-worker.ts:320` -> `:321` | `2026-12-10` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call (`W5 Gig`) |
| `scripts/check-share-revoke.ts:203` -> `:204` | `2026-12-31` | **moved** -> `todayPlus(14)` | Live `/api/bands/gig/plan` call (`Friday at the Elks`) |
| `scripts/check-share-revoke.ts:315` -> `:316` | `2026-12-30` | **moved** -> `todayPlus(13)` | Live `/api/bands/gig/plan` call (`Saturday at the Elks`; keeps -1 day relative spacing) |
| `scripts/check-share-revoke.ts:356` -> `:357` | `2026-12-29` | **moved** -> `todayPlus(12)` | Live `/api/bands/gig/plan` call (`Station bar`; keeps -1 day relative spacing) |
| `scripts/check-share-revoke.ts:398` -> `:399` | `2026-12-26` | **moved** -> `todayPlus(9)` | Live `/api/bands/gig/plan` call (`Closing night`; keeps relative spacing) |
| `scripts/check-share-revoke.ts:497` -> `:498` | `2026-12-31` | **kept-fixed** | Pure in-memory `StoredGigPack` fixture in `fuzzKeep` for `packToKeep(held, fresh, order)` (`src/gig-pack.ts:119-130`); never sent to `/api/bands/gig/plan` and `packToKeep` does not read `gig.date` |
| `scripts/check-share-revoke.ts:630` -> `:631` | `2026-12-27` | **moved** -> `todayPlus(10)` | Live `/api/bands/gig/plan` call (`Sunday brunch`; keeps relative spacing) |
| `scripts/check-share-revoke.ts:671` -> `:672` | `2026-12-28` | **moved** -> `todayPlus(11)` | Live `/api/bands/gig/plan` call (`Late show`; keeps relative spacing) |

## Rule flips / changed assertions

**None.** No assertion was removed, skipped, loosened, or weakened, and none of the seven owned checks asserted on any of the moved gig date string literals. Every `await check(...)` and `pass(...)` title in source and in run output is byte-for-byte identical between base `b37c379` and HEAD `d1e0d61`.

### Throwaway bite-edit log

To produce direct old-vs-new baseline and `2027-03-01` clock-shim runs against untouched base `b37c379`, the seven owned files in `scripts/` were temporarily replaced with `git show b37c379:scripts/<file>`, tested, and then immediately restored to exact `d1e0d61` bytes. Post-restore verification: `git status --short` and `git diff --stat` against `HEAD` (`d1e0d61`) are completely empty.

## Forward-clock proof (`2027-03-01`, old vs new)

A throwaway Node preload shim (`scratch/clock-shim.mjs`, outside the worktree) shifted zero-argument `new Date()` (used by `todayPlus`) to `2027-03-01` local noon (keeping `Date.now()` on wall clock so native `workerd` timestamps and expirations match Node timers), logged every `POST /api/bands/gig/plan` date, and rejected dates `< "2027-03-01"` with `400 {"error":"bad-date"}` (`SHIM_TODAY=2027-03-01 SHIM_REJECT_PAST=1`).

| Check | Old code (`b37c379`) on `2027-03-01` | New code (`d1e0d61`) on `2027-03-01` | Dates sent on new code (`2027-03-01`) | Logs |
|---|---|---|---|---|
| `check:band-song-dupes` | **FAIL** (exit 1; `Early gig` `2026-12-05` PAST, `400 !== 200`) | **PASS** (exit 0, 15 ok) | `2027-03-15`, `2027-03-15`, `2027-03-15`, `2027-03-16`, `2027-03-16` | `L/old-2027-band-song-dupes.log`, `L/new-2027-band-song-dupes.log` |
| `check:links` | **FAIL** (exit 1 in `setup`; `Friday link test` `2026-11-27` PAST, `400 !== 200`, 0 link cases ran) | **UNPROVEN** (exit 1; `setup` succeeded with `2027-03-15` UPCOMING, 23/24 ok; same Windows laptop case 1 WebRTC connect timer `8334 ms > 5 s`) | `2027-03-15` | `L/old-2027-links.log`, `L/new-2027-links.log` |
| `check:song-info` | **FAIL** (exit 1; `Friday at Lou's` `2026-12-04` PAST, `Terry plans a gig ({"error":"bad-date"})`) | **PASS** (exit 0, 26 ok) | `2027-03-15` | `L/old-2027-song-info.log`, `L/new-2027-song-info.log` |
| `check:song-notes` | **FAIL** (exit 1; `Friday at Lou's` `2026-12-04` PAST, `400 !== 200`) | **PASS** (exit 0, 14 ok) | `2027-03-15` | `L/old-2027-song-notes.log`, `L/new-2027-song-notes.log` |
| `check:ux-invite-links` | **FAIL** (exit 1; `Harbor night` `2026-11-28` PAST, `400 !== 200`) | **PASS** (exit 0, 12 ok) | `2027-03-15` | `L/old-2027-ux-invite-links.log`, `L/new-2027-ux-invite-links.log` |
| `check:chordpro-worker` | **FAIL** (exit 1; `W5 Gig` `2026-12-10` PAST, `W5` `400 !== 200`) | **PASS** (exit 0, 14 ok) | `2027-03-15` | `L/old-2027-chordpro-worker.log`, `L/new-2027-chordpro-worker.log` |
| `check:share-revoke` | **FAIL** (exit 1, 7 failed: `2026-12-31`, `2026-12-30`, `2026-12-29`, `2026-12-26`, `2026-12-27`, `2026-12-28` all PAST + dependent `500 seeds` case) | **PASS** (exit 0, 11 ok) | `2027-03-15`, `2027-03-14`, `2027-03-13`, `2027-03-10`, `2027-03-11`, `2027-03-12` | `L/old-2027-share-revoke.log`, `L/new-2027-share-revoke.log` |

## Verification runs (base & after x3, case counts & exit codes)

Note: `q` was not used on this Windows laptop; every check ran in the foreground, one at a time, stdout/stderr redirected to `L/`, and exit codes and case counts recorded.

| Command | Base (`b37c379`) | After run 1 | After run 2 | After run 3 | Case count & title diffs (base vs after 1/2/3) | Logs |
|---|---|---|---|---|---|---|
| `npm run build` | — | exit 0 (`base-build.log`) | — | exit 0 (`after-build.log`) | — | `L/base-build.log`, `L/after-build.log` |
| `npm run check:band-song-dupes` | exit 0, 15 ok | exit 0, 15 ok | exit 0, 15 ok | exit 0, 15 ok | 15 cases; 0 / 0 / 0 diffs | `L/base-band-song-dupes.log`, `L/after-band-song-dupes-{1,2,3}.log` |
| `npm run check:links` | exit 1, 23 ok / 1 fail (case 1: `9093 ms`) | exit 1, 23 ok / 1 fail (case 1: `9082 ms`) | exit 1, 23 ok / 1 fail (case 1: `8392 ms`) | exit 1, 23 ok / 1 fail (case 1: `8981 ms`) | 24 cases; 0 / 0 / 0 title diffs (UNPROVEN for CI) | `L/base-links.log`, `L/after-links-{1,2,3}.log` |
| `npm run check:song-info` | exit 0, 26 ok | exit 0, 26 ok | exit 0, 26 ok | exit 0, 26 ok | 26 cases; 0 / 0 / 0 diffs | `L/base-song-info.log`, `L/after-song-info-{1,2,3}.log` |
| `npm run check:song-notes` | exit 0, 14 ok | exit 0, 14 ok | exit 0, 14 ok | exit 0, 14 ok | 14 cases; 0 / 0 / 0 diffs | `L/base-song-notes.log`, `L/after-song-notes-{1,2,3}.log` |
| `npm run check:ux-invite-links` | exit 0, 12 ok | exit 0, 12 ok | exit 0, 12 ok | exit 0, 12 ok | 12 cases; 0 / 0 / 0 diffs | `L/base-ux-invite-links.log`, `L/after-ux-invite-links-{1,2,3}.log` |
| `npm run check:chordpro-worker` | exit 0, 14 ok | exit 0, 14 ok | exit 0, 14 ok | exit 0, 14 ok | 14 cases; 0 / 0 / 0 diffs | `L/base-chordpro-worker.log`, `L/after-chordpro-worker-{1,2,3}.log` |
| `npm run check:share-revoke` | exit 0, 11 ok | exit 0, 11 ok | exit 0, 11 ok | exit 0, 11 ok | 11 cases; 0 / 0 / 0 diffs | `L/base-share-revoke.log`, `L/after-share-revoke-{1,2,3}.log` |

### Failure rerun & explanation

- `npm run check:links`: failed identically on untouched base `b37c379` (`L/base-links.log`, exit 1: 23/24 ok, `FAIL 1. two tabs on one machine open a data channel labeled Wi-Fi link within 5 s` — `linked 9093 ms after the leader arrived`), on all 3 HEAD runs (`L/after-links-1.log` `9082 ms`, rerun `L/after-links-2.log` `8392 ms`, `L/after-links-3.log` `8981 ms`, 23/24 ok each), and on the `2027-03-01` forward-clock new-code run (`L/new-2027-links.log`, `8334 ms`, 23/24 ok after planning `"Friday link test"` on `2027-03-15`). On this Windows laptop, local WebRTC ICE connection setup between two headless Edge tabs takes ~8.3–9.1 s instead of `< 5 s`, unrelated to the single planned gig date at `scripts/check-links.ts:389`. Per the brief ("A check red on this laptop that is also red on an untouched origin/mls-int-20261113 tree: show the base run and mark it UNPROVEN for CI"), `check:links` is marked **UNPROVEN** for CI (Deep verify on Linux).

## EDGE-CASES rows

- **EC-pending (gig-dates-relative-2)**: Remaining `/api/bands/gig/plan` callers in non-gig-focused checks (`check-band-song-dupes`, `check-links`, `check-song-info`, `check-song-notes`, `check-ux-invite-links`, `check-chordpro-worker`, `check-share-revoke`) must also compute planned gig dates via `todayPlus(n)` (`n >= 9`, preserving multi-gig relative spacing) so `gig-past-dates` does not break them once fixed 2026 dates pass; pure in-memory fixtures whose target function ignores `gig.date` (such as `fuzzKeep` -> `packToKeep` in `check-share-revoke.ts:498`) and non-gig timestamps (such as MusicBrainz `created` in `check-song-info.ts:153`) stay fixed.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| fixed gig dates found and classified | Full grep of `20(25\|26\|27)-[0-9]{2}-[0-9]{2}` across all 7 owned checks on base `b37c379` vs HEAD `d1e0d61`: 14 `/api/bands/gig/plan` dates moved to `todayPlus(9..15)`, 2 non-plan dates (`check-song-info.ts:153`, `check-share-revoke.ts:498`) kept fixed with reasons | PASS | `L/grep-dates.log` (classified in report) |
| moved dates follow the run day | Forward-clock `2027-03-01` runs with `SHIM_REJECT_PAST=1`: all 7 old-code runs FAIL (exit 1) on fixed 2026 dates (`400 bad-date`); all 7 new-code runs send `2027-03-10..2027-03-16` UPCOMING (6/7 exit 0 with identical case counts; `check:links` passes `setup` and 23/24 cases, hitting only its pre-existing Windows laptop case 1 timer) | PASS | `L/old-2027-*.log`, `L/new-2027-*.log` |
| each owned check still green, same case count | 6/7 owned checks pass on base `b37c379` and 3/3 on HEAD `d1e0d61` with identical case counts (15, 26, 14, 12, 14, 11) and 0 case-title diffs; `npm run build` exit 0; `check:links` has 0 case-title diffs (24 cases) and fails identically on base `b37c379` and 3/3 HEAD runs at case 1 (`8.4–9.1 s > 5 s` WebRTC timer on this laptop) — marked UNPROVEN for CI | UNPROVEN (`check:links` CI; PASS for the other 6 + `build`) | `L/base-*.log`, `L/after-*-{1,2,3}.log`, `L/after-build.log` |
| product untouched | `git diff --name-only origin/mls-int-20261113...HEAD` lists only the 7 owned `scripts/check-*.ts` files (+21/-14); `git status --short` and `git diff --stat` against HEAD are empty | PASS | `L/diff-name-only.log` |
