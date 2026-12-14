## HANDOFF
GOAL: A gig can't be planned for an absurd year (1900, 9999): the Worker and the form both refuse dates outside a sane window.
DECIDED: Opus high. Window: 2000-01-01 through today (UTC) + 2 years + 1 day slack. worker/room-gig.ts dateIn (:468-472) throws bad-date outside it. src/gig-plan-model.ts draftProblem (:129-135) gets an optional second argument today (YYYY-MM-DD, default the phone's local today; the one-argument calls at scripts/check-gig-plan-record.ts:90-92 stay unchanged) and returns "Pick a date within the next two years." outside it; src/gig-plan.tsx date input gets max = today + 2 years (min stays a hint).
REJECTED: refusing past dates in the Worker or the form, and hiding Start gig on a passed gig: about 20 checks plan and start gigs on fixed 2026 dates (check-gig-plan.ts:237,266, check-gig-plan-record.ts:298,404, check-e2e-walks.ts:46) and gig-date-display (PR 239) chose client-only steering for that reason; that needs a separate check-date cook first (CoS follow-up). Changing gigLine text (pinned).
Ruled out: guest-pass length (cook guest-pass-cap); next-gig-card.tsx.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-2 (lane 1 R6/N4/N18, Claude B CALL, board P1b): dateIn checks format only; draftProblem never checks the day; a 9999 pass fails 'Something went wrong' (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: the Plan gig form refuses out-of-window dates with "Pick a date within the next two years."; the Worker returns bad-date for them.

# gig-date-window: REPORT

Branch `cook/gig-date-window`, off `origin/mls-int-20261113` at bb5c5f5. Code head after self-check fix 1: **663335c** (paperwork commits follow it). Laptop cook (Windows 11, Edge as `CHROME`). Not pushed.

Log folders (all `q` logs): the first pass is `C:/Users/order/cooks/runs/My-Lead-Sheet_gig-date-window_20261214-153225/tool-logs/` (`L/` below). Self-check fix 1 is `C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-date-window-self-fix1_20261214-155543/tool-logs/` (`F/` below).

## Self-check fix 1 (verdict FAIL at 15f38b4, two P2s)

| Finding | Case that reproduces it (red at 1518171, before the fix) | Fix (663335c) |
|---|---|---|
| P2 worker/room-gig.ts:476. The Worker's bound was `lastGigDate(UTC day) + 1 day`. On a UTC Feb 28 before a leap year, a phone at UTC+1..+14 is already on Mar 1. Its form takes Mar 1 two years on, and the Worker said bad-date. | New `"phone ahead of UTC"`: FAIL at "UTC 2026-02-28 11:00, phone at UTC+14 on 2026-03-01: the Worker takes 2028-03-01". `"leap day"` also goes red, because its old assert pinned the wrong slack day (Worker taking 2030-03-02 on UTC Feb 29 2028, a day no phone's form takes). | `dateIn` refuses after `lastGigDate(the UTC day after now)`. The latest day any phone can be on is the UTC day after (UTC+14), and `lastGigDate` never goes down from one day to the next, so this is exactly the largest picker `max` any phone shows. |
| P2 scripts/check-gig-date-window.ts:210. The 500 loop fed the form and the Worker the same day. | `"500 loop"` now seeds a UTC instant and a phone offset from UTC-12 to UTC+14 per case, so the phone's day is the UTC day before, on or after. Red at 1518171 with seed 19170064: 36 disagreements. Case 20 is the finding itself: "UTC 2038-02-28T23:07, phone at UTC+4 on 2038-03-01, 2040-03-01, form null, worker bad-date". It now also asserts its own coverage: at least 100 phones ahead and 100 behind, at least 10 phones ahead on the form's last day, and at least 3 of those on a Feb 28 before a leap year. | Same fix. |
| P3 src/gig-plan.tsx:130. `draftProblem(draft)` ignored the form's `today` prop. | New `"form today"`: a form given 2030-01-01 has max 2032-01-01. On the head, 2031-06-01 showed the window words, because draftProblem used the machine's clock. | `draftProblem(draft, today)`. |
| P3 check:338. The in-app "worker window" took today from Node's clock before the requests. | Not reproducible on demand: it needs a run across UTC midnight. | The case reads the UTC day again after its requests and judges them again on the new day if it changed. Its refused day is now `workerLast(today) + 1`. That equals today + 2y + 2d except on a Feb 28 before a leap year, where the Worker's last day is Mar 1. |
| P3 check:236. WIDTHS stopped at 1280. | — | 1440 added. |
| P3 src/bands-model.ts:30. A window refusal reads "Pick the date of the gig." | — | Not changed: the file is not owned by this brief. After the fix the form never sends a day the Worker refuses, so only clock skew past a day reaches that text. CoS follow-up if wanted. |

Commits in this pass: **1518171** (check only, red), **663335c** (fix), then the paperwork.

## Commits

| Commit | What |
|---|---|
| 5482a36 | `check:gig-date-window`, committed first (failing on the old code) + its one package.json line |
| 5af4aec | The fix: `lastGigDate` / `FIRST_GIG_DATE` in gig-plan-model.ts, `draftProblem(draft, today)`, `dateIn(value, now)`, picker `max` |
| 3bcf898 | Prettier format of the new check (no case changed) |
| 15f38b4 | Pure `max` / `min` asserts match the attribute itself, not `data-max` (found by mutant max-gone) |
| 1518171 | Self-check fix 1, check only: "phone ahead of UTC", "form today", the 500 loop with a phone offset, a midnight-safe in-app "worker window", 1440 px |
| 663335c | Self-check fix 1 fix: the Worker's bound is `lastGigDate(UTC day after now)`; the form passes `today` to draftProblem |

`git diff --stat origin/mls-int-20261113...HEAD`: package.json +1, scripts/check-gig-date-window.ts +434 (new), src/gig-plan-model.ts 17, src/gig-plan.tsx 4, worker/room-gig.ts 10. These are exactly the owned files.

## What changed

- **src/gig-plan-model.ts**: adds `FIRST_GIG_DATE = "2000-01-01"` and `lastGigDate(today)` (today two years on; a Feb 29 lands on Mar 1). `draftProblem(draft, today = todayOf(new Date()))` returns "Pick a date within the next two years." for a well-formed day before 2000-01-01 or after `lastGigDate(today)`. The one-argument calls in check-gig-plan-record.ts:90-92 are unchanged and still pass.
- **worker/room-gig.ts** `dateIn(value, now = Date.now())`: the format and calendar test is unchanged. It then refuses `bad-date` before 2000-01-01 or after `lastGigDate(the UTC day after now)` (fix 1; it was `lastGigDate(UTC day at now)` + 1 day, which is a day short on a UTC Feb 28 before a leap year). It is now exported so the check can drive it with a fixed clock. Its call site `fieldsIn` is unchanged.
- **src/gig-plan.tsx**: `draftProblem(draft, today)` uses the form's own `today` (fix 1). The Date input gets `max={lastGigDate(today)}`. `min` stays today, and `noValidate` stays, so it is still a hint. I also corrected the `noValidate` comment one line above, from "the Worker takes any valid date" to "any real day from 2000 to two years on". A comment left as it was would now be wrong.
- One shared window helper lives in gig-plan-model.ts, which the Worker already imports values from (`KIND_WORDS`, `gigLine`). The form, the picker and the Worker therefore cannot drift, and `check:one-copy` sees no second copy.

## Check: check:gig-date-window (13 cases after fix 1, plus the seed line)

Pure part (an esbuild bundle of gig-plan-model.ts, gig-plan.tsx and `dateIn` from worker/room-gig.ts):
1. `"worker window" (pure, fixed today 2026-12-14)`: 1900-01-01, 1999-12-31, 9999-12-31, today+2y+2d, 0000-01-01 and 2100-06-15 are bad-date. 2000-01-01, 2026-11-20, today, today+2y and today+2y+1d (the slack day) are taken.
2. `"leap day"`: the Worker and the form both take 2028-02-29. With today = Feb 29 2028, the form's last day is Mar 1 2030. Since fix 1, the Worker's last day on UTC Feb 29 2028 is also Mar 1 2030: a phone a day ahead is on Mar 1 2028, whose last day is Mar 1 2030 too.
2a. `"phone ahead of UTC"` (fix 1): at 11:00 and 23:59 UTC on Feb 28 of each year 2026-2041, with phones at UTC+14, +1, 0 and -12, the form takes its last day and the Worker takes that day too.
2b. `"form today"` (fix 1): a form given today 2030-01-01 takes 2031-06-01 and keeps Send to band on, matching its max 2032-01-01. 2032-01-02 shows the words and turns Send off.
3. `"malformed"`: "", 2026-1-5, 26-01-01, 2026-02-30, 2027-02-29, 2026-13-01, a time suffix, a leading space, a word, a number, null, undefined and an array are all bad-date.
4. `"form 9999" (pure)`: the words, Send to band disabled, `max="2028-12-14"`, `min` still today.
5. `"past 2026 unchanged" (pure)`: 2026-11-20 seen on 2026-12-14 keeps the passed-day note, gets no window words, and keeps Send to band on.
6. `"500 loop"`: 500 seeded days around 2000-01-01, the last day, the slack day, today and random years 1900-9999, with five fixed todays (including Feb 29 2028 and Dec 31). The rule checked is "form takes ⇒ Worker takes", which is the same as "Worker refuses ⇒ form refuses". Each side is also checked against an oracle written in the check itself (`twoYearsOn`, `addDays`), and every refusal must use the right words and the right reason. Each failure prints `seed N case i: today, date, form, worker`. `SEED=N` reruns a loop. **Fix 1:** each case now picks a UTC day (four of the nine are a Feb 28 before a leap year), whether the phone is a day behind, on or a day ahead, then an offset (UTC-12..+14) and an instant that put it there. The form judges the phone's day and the Worker judges the instant. The Worker's oracle is `workerLast(utcDay) = twoYearsOn(utcDay + 1)`. The loop asserts its own coverage (see Self-check fix 1).

App part (real Worker via `startApi`, Edge headless):
7. `"worker window"`: through `POST /api/bands/gig/plan` with the UTC today, the four absurd days get 400 bad-date. 2026-11-20 and today+2y get 200, and the band's gig list holds nothing outside the window. Since fix 1 the fourth day is `workerLast(today) + 1`, and a run that crosses UTC midnight is judged again on the new day.
8. `"worker edges"`: 2028-02-29 plans. 2026-02-30, 2026-1-5, "", a word, a number and null get 400 bad-date.
9. `"form 9999" in the app`: `max` is the phone's day two years on. Typing 9999-01-01 shows the words, and Send to band is disabled; clicking it sends nothing. 1999-12-31 shows the words too. Today+2y clears them, re-enables the button and sends. The words are swept at 360, 390, 768, 1024 and 1280 px in the day and stage looks: on screen, inside the page, no sideways scroll, exactly one line, and text colour ≠ page colour.
10. `"past 2026 unchanged" in the app`: 2026-11-20 shows the passed-day note, no window words, and sends ("Sent Last Month to the band."). The band holds it on Nov 20.
11. `no page errors`.

## Bite proof

**Red on the old code, by name.** The final check (15f38b4) ran against an archive of base bb5c5f5 in `%TEMP%/gdw-red`: exit 1, **7 FAIL / 4 ok** (`L/20261214-154904-460928-final-red-on-base.log`). The first-written check gave the same 7 at 5482a36 (`L/20261214-153729-459974-red-old-2.log`).
- Red: `"worker window"` (pure) and `"leap day"`, `"malformed"`, `"500 loop"` ("worker/room-gig.ts exports no dateIn(value, now)"). Also red: `"form 9999"` (pure), where draftProblem returned null for 9999-01-01. `"worker window"` in the app failed at "1900-01-01 (UTC today 2026-12-14)": [200, undefined] where [400, "bad-date"] was expected. `"form 9999"` in the app failed at "max is the phone's day two years on": '' !== '2028-12-14'.
- Green on the old code by design: `"past 2026 unchanged"` (pure and app), `"worker edges"` (the leap day and malformed strings were already handled by the old `dateIn`), and `no page errors`. These guard behaviour the brief says must not change, so they cannot be red before the fix. The mutants below show each of them fails when that behaviour breaks.
- The first red run (`L/20261214-153640-459939-red-old.log`) had an 8th fail: `"past 2026 unchanged"` in the app timed out on "Keep editing your draft?". The case before it had left an unsent draft behind. `openPlan` now taps Start over, and the 9999 case ends by sending its gig.

**Mutants** (`reports/gig-date-window/mutate.mjs`): one edit each to the fixed code in a `git archive HEAD` copy under %TEMP%, run with SEED=20261214. Summary: `reports/gig-date-window/mutants/mutants-summary.txt` plus `mutants-max/` for the rerun. 9 of 9 were killed:

| Mutant | Killed by |
|---|---|
| window-off-worker (drop the window line in dateIn) | worker window (pure), leap day, 500 loop, worker window (app) |
| calendar-off-worker (drop the round-trip test) | malformed, worker edges |
| slack-two-days | worker window (pure), leap day, 500 loop, worker window (app) |
| leap-refused-worker | leap day, worker edges |
| first-1900-both (FIRST_GIG_DATE 1900) | worker window ×2, form 9999 ×2, 500 loop |
| window-off-form (drop the draftProblem line) | leap day, form 9999 ×2, 500 loop |
| past-refused-form (refuse days before today) | form 9999 (pure), past 2026 unchanged ×2, 500 loop |
| form-one-day-over | leap day, form 9999 (pure), 500 loop |
| max-gone (`max` to `data-max`) | first run: only form 9999 in the app, because the pure regex also matched `data-max`. I fixed that in 15f38b4. Rerun: form 9999 (pure) and form 9999 in the app |

**Green 3 runs on the final head 15f38b4**: `L/20261214-154602-460639-final-1.log`, `L/20261214-154618-460689-final-2.log`, `L/20261214-154634-460729-final-3.log`. Each is exit 0, 11 ok, 0 FAIL. The 500-loop seeds were 209343201, 251118399 and 1498400384, each with about 245 days taken and about 250 refused by both sides. Earlier, at 5af4aec, there were three more green runs before the format and regex commits (green-1/2/3).

## Briefed checks on 15f38b4 (each through `q`)

| Command | Exit | Log |
|---|---|---|
| npm run build | 0 | L/20261214-154650-460763-final-build.log |
| npm run check:gig-date-window | 0 (×3) | L/…-final-1/2/3.log |
| npm run check:gig-plan | 0 (12 ok) | L/20261214-154658-460795-final-gig-plan.log |
| npm run check:gig-plan-record | 0 (18 ok) | L/20261214-154723-460833-final-gig-plan-record.log |
| npm run check:gig-date-display | 0 (16 ok) | L/20261214-154844-460893-final-gig-date-display.log |
| npm run lint | no `lint` script in package.json | — |
| npm run lint:report (watch-only, always exit 0) | 0: "lint: 0 errors, 7 warnings; format: 5 files differ" | L/20261214-154141-460309-lint-report.log |

The lint:report delta against base:
- All 7 warnings are the existing `react-refresh/only-export-components` at gig-plan.tsx:42-73. None is on a line I touched.
- I ran Prettier on the committed blobs at base and at head. gig-plan-model.ts and gig-plan.tsx differ by 66 and 67 lines, the same as at base, so my change adds no new formatting differences.
- room-gig.ts goes 126 → 128: the long import line was already over the width at base, and my two added names only lengthen it.
- package.json goes 402 → 404: my line copies the file's existing 20-space indent, which Prettier rejects on every line.
- The new check is Prettier-clean ("All matched files use Prettier code style!").

## Rule flips

None. The check map has no MAY-RE-PIN checks, and no other check went red, so there is no REPIN-NEEDED.

## UI

- The words are the existing `account-note` line above Send to band, with no new CSS, so theme tokens only. Nothing moves, so prefers-reduced-motion does not apply.
- The words stay on one line at 360 px in both looks; case 9 asserts that.
- Shots are in `reports/gig-date-window/shots/window-words-{360,390,768,1024,1280}-{day,stage}.png`. I looked at 360 day and 1280 stage. Fix 1 adds 1440 px to the sweep (REVIEW.md's desktop pair), in `cooks/reports/gig-date-window/shots-fix1/`.
- The 768 and 1024 widths stand in for the Fold unfolded and tablets.
- Hit boxes are unchanged; the date input and button are the existing ones.

## Notes and QUESTIONS

- **poteto-mode:** `/pstack:poteto-mode` cannot be loaded with the Skill tool (it is user-invoke-only). The brief was worked without it.
- **VET3 source:** `/workspace/groovist-qa-2026-12-14/VET3.md` is a Linux-box path and is not on this laptop, so I could not re-read it. The code at bb5c5f5 matches what it says: `dateIn` checked format only, and `draftProblem` never checked the day.
- **The 9999 "Something went wrong" text:** the brief's SOURCE says a 9999 pass fails with that text. After this change the form never sends such a day. The phone's text for a raw `bad-date` reply is unchanged and out of scope.
- **How the windows relate (corrected in fix 1):** the first pass said the Worker's window was UTC today + 2 years + 1 day and that this never refuses a day the form allowed. That was false. On a UTC Feb 28 before a leap year, a phone at UTC+1..+14 is on Mar 1, and its form takes Mar 1 two years on, a day past that bound. Now the form's window is the phone's local today + 2 years, and the Worker's last day is the form's last day on the UTC day after its own. A phone at UTC+14 is at most one day ahead of UTC, and `lastGigDate` never goes down from one day to the next, so the Worker takes exactly the days some phone's form can take, no more.
- **Deviation from DECIDED:** the HANDOFF says "today (UTC) + 2 years + 1 day slack". Fix 1 matches that on every day but two kinds. On a UTC Feb 28 before a leap year the Worker takes one more day (Mar 1 two years on, +2 days), which the finding requires. On a UTC Feb 29 it takes one fewer (Mar 1, not Mar 2), a day no phone's form takes.
- **Windows run:** this was a laptop run with Edge on Windows. CI Deep verify on Linux is the gate. The new check builds its root with `fileURLToPath`, so it needs no path shim.
- **EDGE-CASES:** the proposed row is in `reports/gig-date-window/EDGE-CASES-row.md` as EC-224. EC-220 to EC-223 are already claimed in repo reports, so grep before pasting.

## Fix 1 proof runs

On the committed head 29ad501 (code 663335c), each through `q`:

| Command | Exit | Log |
|---|---|---|
| check:gig-date-window at 1518171 (check only, old code) | 1: 4 FAIL (leap day, phone ahead of UTC, form today, 500 loop seed 19170064) | F/20261214-155931-461991-red-1518171.log |
| check:gig-date-window, SHOTS=shots-fix1 | 0, 13 ok, seed 1066544475 (aheadOnLastBeforeLeap 17) | F/20261214-160240-462161-fix1-green-1.log |
| check:gig-date-window | 0, 13 ok, seed 1805784712 (aheadOnLastBeforeLeap 19) | F/20261214-160302-462190-fix1-green-2.log |
| check:gig-date-window | 0, 13 ok, seed 88225246 (aheadOnLastBeforeLeap 15) | F/20261214-160318-462219-fix1-green-3.log |
| npm run build | 0 | F/20261214-160337-462249-fix1-build.log |
| check:gig-plan | 0, 12 ok | F/20261214-160346-462279-fix1-gig-plan.log |
| check:gig-plan-record | 0, 18 ok | F/20261214-160409-462309-fix1-gig-plan-record.log |
| check:gig-date-display | 0, 16 ok | F/20261214-160529-462339-fix1-gig-date-display.log |
| npx tsc -p worker / tsc -p . --noEmit | 0 / 0 | F/20261214-160009-462023-tsc-worker.log, -160013-462052-tsc-app.log |
| mutate-fix1.mjs (12 mutants, SEED=20261214) | 12/12 KILLED, each mutant run exit 1, 0 survived | F/20261214-160557-462379-fix1-mutants.log; cooks/reports/gig-date-window/mutants-fix1/mutants-summary.txt |

Mutants (each is one edit to the fixed head; "killed by" lists the cases that failed):

| Mutant | File | Killed by |
|---|---|---|
| old-slack-worker (the exact pre-fix bound, lastGigDate(UTC day) + 1 day) | worker/room-gig.ts | leap day, phone ahead of UTC, 500 loop |
| no-slack-worker | worker/room-gig.ts | worker window (pure), phone ahead of UTC, 500 loop |
| slack-two-days-worker | worker/room-gig.ts | worker window (pure + app), leap day, 500 loop |
| window-off-worker | worker/room-gig.ts | worker window (pure + app), leap day, 500 loop |
| calendar-off-worker | worker/room-gig.ts | malformed, worker edges |
| leap-refused-worker | worker/room-gig.ts | leap day, 500 loop, worker edges |
| first-1900-both | src/gig-plan-model.ts | worker window (pure + app), form 9999 (pure + app), 500 loop |
| window-off-form | src/gig-plan-model.ts | leap day, form today, form 9999 (pure + app), 500 loop |
| past-refused-form | src/gig-plan-model.ts | form 9999 (pure), past 2026 unchanged (pure + app), 500 loop |
| form-one-day-over | src/gig-plan-model.ts | leap day, form today, form 9999 (pure), 500 loop |
| form-ignores-today (the P3 at src/gig-plan.tsx:130) | src/gig-plan.tsx | form today |
| max-gone | src/gig-plan.tsx | form today, form 9999 (pure + app) |

The red-1518171 run is the deliberate fail-before for this pass, not an open failure.
Shots at 1440 px day and stage: the words are on one line and Send to band is off (looked at both).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| worker refuses absurd years | check:gig-date-window "worker window" (pure + app: 1900-01-01, 1999-12-31, 9999-12-31, today+2y+2d → 400 bad-date; 2026-11-20, today+2y → 200), red on base, 3 green runs | PASS | F/20261214-160240-462161-fix1-green-1.log (+ green-2, green-3) |
| form refuses | check:gig-date-window "form 9999" and "form today" (pure + app: the words, Send to band off, nothing sent, max = today+2y, one line at 360-1440 px day/stage) | PASS | F/20261214-160240-462161-fix1-green-1.log; shots in cooks/reports/gig-date-window/shots-fix1/ |
| past 2026 dates unchanged | check:gig-plan-record, plus check:gig-date-window "past 2026 unchanged", check:gig-plan, check:gig-date-display | PASS | F/20261214-160409-462309-fix1-gig-plan-record.log (18 ok) |
| both sides agree | check:gig-date-window "500 loop" with a phone from UTC-12 to UTC+14, plus "phone ahead of UTC"; red at 1518171 (seed 19170064, 36 disagreements); mutants 12/12 killed, old-slack-worker by "500 loop" among others | PASS | green: F/20261214-160240-462161-fix1-green-1.log (+2); red: F/20261214-155931-461991-red-1518171.log; mutants: F/20261214-160557-462379-fix1-mutants.log |
