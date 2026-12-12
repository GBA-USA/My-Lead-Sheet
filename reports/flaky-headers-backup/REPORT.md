## HANDOFF
GOAL: check:headers stops dying in cleanup (scripts/check-headers.ts:148, ENOTEMPTY) and check:backup stops failing at random.
DECIDED: Test fix. headers: rmSync of the Chrome profile has no maxRetries while Chrome's helper still writes. backup: until() (scripts/check-backup.ts:481) returns false silently; :527, :535, :537 read after a fixed settle; backedUpOnB (:493) returns at once once `at` is set. Opus high.
REJECTED: Touching the headers asserts or measures; any src/ edit.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (aa362cf, Dec 12): C:\Users\guard\cooks\briefs\plans\2026-12-12-flaky-checks-plan.md; headers ENOTEMPTY on ad69bcd (run 48909322498); backup red then green on 4742c77 (Dec 8) and 8f233d3 (Dec 11, 14 s, run 48799744479).
NEEDS TERRY: none
Ruled out: removing the profile cleanup; longer settle values.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (test code only).

## Fix round, PR #222 (2026-12-12, laptop, Opus 5.5)

Goal: get `check:lyric-edit` green at the PR head e56d449. It failed in CI Deep verify runs 48962649962 and 48964478752.
The fix changes test code only, `scripts/check-lyric-edit.ts`. There are no `src/` edits and no package.json edits.
Not pushed.

| Failing item | Answer |
|---|---|
| Failing checks: check:lyric-edit | FIXED in `be001f1`. The proof is `npm run check:lyric-edit`, case L24, added in `abc46ca`. Red at the head: `q: [l24-red] exit=1`, `FAIL L24 a swipe scrolls with the finger: the first 30 px swipe scrolled the sheet 5 px`. Green after the fix: `q: [lyric-green] exit=0`, `check:lyric-edit passed: L1-L24 and G1-G3 ok`. `npm run build` gives `exit=0`. |

- What failed. L1 read `a 30 px vertical swipe did not scroll the sheet (0 -> 0; page heard the first move ~118 ms after the start)`.
  It failed in both CI runs. This failure is in base code, not in PR #222's diff, which only touches `check-headers.ts` and `check-backup.ts`.
  The merge e56d449 brought no `src/` or `scripts/` change. 418ad5d passed with the same files.
- Why it failed (measured on local Edge). `touchClock` started at `Date.now()/1000 + 100`, so every touch was stamped more than 100 s ahead of real time.
  A 30 px swipe stamped 0.5 s or more ahead scrolls 5 px every time. Stamped within 0.1 s of now, it scrolls 31-36 px.
  With a 5 px margin, a single scroll correction from the browser (5 then 0, with no JS write, caught twice in about 100 swipes) leaves L1 at 0.
- Fix. `sendTouch` is now the one `Input.dispatchTouchEvent` call in the check, and it waits until real time reaches a stamp before it sends it.
  `nextGesture` starts each gesture at least 1 s after the last stamp, which is past the 400 ms double-tap window and the 500 ms hold window.
  L22 and L23 still stall the driver for 700 ms between touchstart and the moves, and both pass.
- No assert, expected value or timeout changed. L24 was added and no case was removed.
- Runtime. 2m55s at `be001f1`, against 2m41s for the base run before L24. The extra is the gesture waits, at most 1 s per gesture (inferred).
  CI ran this check in 76 s, and its cap is 480 s.
- Not run, per the brief: the full suite and `npm run verify`. CI Deep verify on Linux is the gate.

# flaky-headers-backup report (2026-12-12, laptop cook, Opus 5.5)

Branch `cook/flaky-headers-backup`, fix commit `75f893e` on `b187311` (= `origin/mls-int-20261113`). Test code only:
`scripts/check-headers.ts` and `scripts/check-backup.ts`. No `src/`, no shared helper, no package.json line. Not pushed.

Ran on Windows 11 with Edge as `CHROME` and the mute import on NODE_OPTIONS. Neither check needs the path shim (both use
`fileURLToPath`). The box and CI verify use Chrome on Linux; CI Deep verify on the PR is the outside proof.

## What failed, and why

**check:headers**: CI run 48909322498 (ad69bcd), shard 2:
`Error: ENOTEMPTY, Directory not empty: '/tmp/check-headers-chrome-nEXPhH'`, thrown by the `finally` after every
view had passed (`logs/ci-48909322498-shard2-headers.log`). `chrome.kill()` plus the wait for `exit` covers the main
process only; a helper can still be writing into the profile when `rmSync` walks it.

**check:backup**: CI run 48799744479 attempt 1 (8f233d3), shard 7, 14 s (`logs/ci-48799744479-attempt1-shard7-backup.log`):

    FAIL the merge renamed phone B's Scratch and kept B's Spare after it ({"names":[..."Scratch on phone B","Spare on phone B"],"name":null})
    FAIL My version after a merge that renamed phone B's version, with a newer B version after it, is the renamed version B used, not the newest (got "Scratch on phone B · another phone", want "")

The `merged` list is phone B's own pre-sync list, with no renamed copy. In the `renamed` and `notNewest` cases phone B's
offline version carries the same name as phone A's new one, so the `pulled` wait
(`localStorage ... .includes(fromA.name)`) holds before any pull. Only the fixed `settle(300)` stood between the
`visibilitychange` and the read, so a sync slower than 300 ms reads the list before the merge.
The rest of the HANDOFF's diagnosis also holds in the code: `until()` answered `false` silently, and
`backedUpOnB()` returned at once on its second call because `at` was already set from the first sync.

## The fix (75f893e)

check-headers.ts:149-150: both `rmSync` calls get `maxRetries: 5, retryDelay: 100`. Node retries `EBUSY`, `EMFILE`,
`ENFILE`, `ENOTEMPTY` and `EPERM` with a linear backoff, so the delete waits out a helper that is still writing.
Nothing else in the file changed.

check-backup.ts:
- `until()` (:482) throws `waited <ms> ms and this never held: <expression>` instead of returning false.
- `seen()` (:487) is for waits whose answer a `check()` reads. A timeout becomes `FAIL waited ...` through `check()`, then
  the run goes on, so the check after it still prints its own message.
- `backedUpOnB(since)` (:507) waits for `at` to differ from the value read (`atOnB`, :505) just before the sync was
  started, with no `?` prints left. `at` moves only when a sync ends with nothing left to send (src/backup.ts:431).
- `timingMenu()` (:499): when the More button never shows (one version only), it answers `[]`, so the check prints
  its own message instead of the run dying on `null.click()`.

Each fixed settle is now a wait on the state it stood for:

| Base line | Was | Now | State it stands for |
|---|---|---|---|
| :512 | `backedUpOnB()` | `backedUpOnB(null)` (:532) | first sync after the reload landed (`at` was null) |
| :514 | `until(PILL)` | `seen(PILL)` (:534) | the pill shows; feeds the first check |
| :526-527 | `until(pulled)`, `settle(300)` | `seen(pulled)`, `backedUpOnB(atBeforePull)` (:548) | the pull's sync landed and the sheet was told to re-read |
| :535 | `settle(300)` | `seen(selectedOnB("Mine"))` (:556) | the tap on Mine wrote its selection (`pick()` writes before it redraws, src/song-version.ts:397) |
| :537-538 | `settle(500)`, `backedUpOnB()` (returned at once) | `backedUpOnB(atBeforeTap)` (:559) | the tap's sync landed |
| :569-570 | `until(pulled)`, `settle(300)` | `seen(pulled)`, `backedUpOnB(atBeforeSync)` (:593) | the merge landed; this is the CI race |
| :573-574 | `until(My version, 3000)`, `settle(200)` | `seen(My version, 3000)`, `seen(selected != null)` (:596-597) | My version's selection is stored |

Waits that only set up a case (`.shell-header`, menu items, the pill's Original or My version before a sync) still
use `until()`, so they now throw with their expression instead of letting the case run on.

## Evidence

Baseline: the unchanged script, 8 runs one after another. All 8 passed (logs `*-base-check_backup-{1..8}.log`, each ends
`check:backup passed`, 0 FAIL lines), so no `check()` label failed here. The target never went red on this laptop, so
the CI runs above are the red-before. A local red-before also exists by mutation (below).

After, on 75f893e, one after another, through q:
- `npm run check:backup`: 8 of 8 `exit=0` (12-15 s each).
- `npm run check:headers`: 8 of 8 `exit=0` (16-17 s each, `headers ok: ... across 15 songs x 3 widths x 6 text scales (270 views)`).
- An earlier round on the same logic, before a Prettier-only rewrap, also read 8 of 8 for both checks.
- Resume session (goal turn 1, on 69699d3, same script code as 75f893e), one after another through q:
  `check:headers` 8 of 8 `exit=0` (16-17 s, 0 FAIL lines, logs/*-t1h-{1..8}.log) and `check:backup` 8 of 8 `exit=0`
  (12-14 s, 0 FAIL lines, logs/*-t1b-{1..8}.log). That makes 16 of 16 for each check across two sessions.

Mutations (`mutate.mjs`, throwaway `scripts/zz-backup-*.ts` copies deleted after each run):

| Case | Exit | What it printed |
|---|---|---|
| base-slow: unchanged base script, phone B's page `fetch` delayed 800 ms | 1 | the CI FAIL lines: "phone A took phone B's version name...", "the merge renamed phone B's Scratch...", "My version after a merge... (got "Scratch on phone B", want "")" |
| head-slow: 75f893e, same delay | 0 | `check:backup passed` |
| head-never-pulled: phone A never sends "Learned on iPad" | 1 | `FAIL waited 15000 ms ... includes("Learned on iPad")`, then the old message `an open sheet's version list shows a version pulled from the other phone (["Mine"] then [])` |
| head-never-at: phone B stays offline, so `at` never moves | 1 | `FAIL waited 15000 ms ... state.at !== <n> ...` for each case, each followed by its old message |

A pull that never landed in 15 s while the Worker answered was not seen in any run, so there is no REAL-RACE.

Gates the goal names, on this box: `npm run build` exit=0, `npm run check:lyric-edit` exit=0,
`npm run check:sync-check` exit=1 (`Missing script`), `npm run lint` exit=1 (`Missing script`). See QUESTIONS.
The resumed session's goal names `build`, `check:headers`, `check:backup` and `check:lyric-edit`, plus `lint` only if
package.json has it: build `exit=0` (logs/*-t1-build.log), lyric-edit `exit=0` (`L1-L23 and G1-G3 ok`, logs/*-t1-lyric.log),
headers and backup 8 of 8 each as above. package.json has no `lint` script, so that gate does not apply.

## QUESTIONS

1. `REPIN-NEEDED check:sync-check:- the goal asks for npm run check:sync-check to exit 0, but 92fd3ac ("groovist-reduction: tests first", Dec 6) removed the script and scripts/check-sync-check.ts from the base. It cannot pass without re-adding a check outside this brief's files.` This is not a red check: it does not exist. The briefed work was done, nothing was skipped for it, and the goal line should be re-pinned. (The resumed session's goal was re-pinned to `check:headers` and `check:backup` in its place; all pass.)
2. package.json has no `lint` script, only `lint:report`, which exits 0 and reads `lint: 2 errors, 0 warnings; format: 2 files differ`.
   The 2 ESLint errors are the old `any` at check-headers.ts:56 and :68, which this change did not touch; lint:report lists them
   because it lints changed files. Prettier was already off on the base (304 lines in check-backup.ts, 49 in check-headers.ts) and is 299 / 49 at head.
   None of the flagged lines are new lines. Fixing the old ones would touch lines the brief rejected (the headers asserts and measures).
3. The plan named in SOURCE (`C:\Users\guard\cooks\briefs\plans\2026-12-12-flaky-checks-plan.md`) is not on this laptop. The cook worked from the HANDOFF.
4. The brief asks to load `pstack:poteto-mode` first. The Skill tool refuses it (`disable-model-invocation`, user-invoke-only), so this session ran without it.

## Evidence table

| Objective | One proof | Result |
|---|---|---|
| headers stable | npm run check:headers: 8 of 8 exit 0 (one after another) | PASS: 75f893e, 8 of 8 `exit=0` (logs/*-c75-headers-{1..8}.log), again 8 of 8 on resume (logs/*-t1h-*.log); red-before CI 48909322498 ENOTEMPTY |
| backup stable | npm run check:backup: 8 of 8 exit 0 (one after another) | PASS: 75f893e, 8 of 8 `exit=0` (logs/*-c75-backup-{1..8}.log), again 8 of 8 on resume (logs/*-t1b-*.log); red-before CI 48799744479 att. 1 and local base-slow exit 1, head-slow exit 0 |
| lyric-edit green (fix round) | npm run check:lyric-edit: L24 red at e56d449+abc46ca, green at be001f1 | PASS: red `exit=1` (logs/20261212-062204-4565-l24-red.log, L24 5 px), green `exit=0` with L1/L22/L23/L24 ok (logs/20261212-062625-4673-lyric-green.log); build `exit=0` (logs/20261212-062608-4643-build.log) |
| nothing weakened | git diff vs origin/mls-int-20261113 on both scripts: no assert text, expected value, cap or timeout ceiling changed (ASSERT-DIFF.txt) | PASS: 0 removed `check(` / FAIL / exit lines; 3000 and 15000 ceilings unchanged; never-pulled and never-at still fail with their old messages |
