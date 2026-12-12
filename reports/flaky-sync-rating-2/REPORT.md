## HANDOFF
GOAL: check:sync-rating stops failing when a case reads the rows once right after a "Tested" status or a Close click, before the saved rows reach the list (4a :818, 3c :653).
DECIDED: Test fix. After the status or Close, poll the rows up to 20 s until they show the saved result, then run the unchanged asserts. Sites at 56e0800: 4a (:815-:818), 3c (:650-:654), 3e/3f (:690), 4h (:865-:867), 4i (:892-:893). Opus high.
REJECTED: Editing RATED or any assert; known_flaky; any src/ edit; widening the 3500 ms, 60 s or 30 s waits.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (56e0800, Dec 12): reports/flaky-sync-rating/REPORT.md at b187311 (PR 220 stopped, script unchanged); 2026-12-12-flaky-checks-plan.md; CI red run 48993821796 and heads 63df1b4, 5e142f3, d16f0b3, 26cd1d2, ad21dc4, 79d6ffa.
NEEDS TERRY: none

## Outcome: DONE

Fix commits `413a40d` (the HANDOFF's sites) and `7e8bb02` (3h, same pattern) on `cook/flaky-sync-rating-2`, on top of
`56e0800` (= `origin/mls-int-20261113`). The only code change is in `scripts/check-sync-rating.ts`. Not pushed.

### Cause (unchanged from b187311, rechecked at 56e0800)
After Test now (`runTest`) or a bandmate-sheet Close (`closeBandmate`), `src/connection-setting.tsx` re-reads the history
with `refresh()` (`loadSummaries(...).then(setSummaries)`, :78-:80), which is async. The store is already written by then
(`testNow` saves before it returns; both bandmate sides `await save(...)` before they show Done, `src/sync-bandmate.tsx`
:106-:108 and :239-:240). The race is in the test, not the app: a case that reads the rows once, right after the status or
the Close, can see the rows from before the save.

### The fix (scripts/check-sync-rating.ts at 7e8bb02)
- `rowsShow(phone, names, shows, what)` (:583) polls `rows(phone)` every 100 ms for up to 20 s until every named row passes
  `shows`. On a timeout it prints `rows(phone)` and `store(phone)` and returns, and the case's own asserts then run unchanged.
  `rated` (:590) is `RATED.includes(row.word)`.
- 3c (:665): Server and Over the internet read RATED, after the `Tested` wait.
- 3e/3f (:705): `testNowWhileSlow` takes the asserted row name (`"Server"` for 3e, `"Over the internet"` for 3f) and polls it
  until RATED before it returns the rows.
- 4a (:830-:836): after both phones show Done and before any Close, if `store(phone)` is missing today's `internet`, `server`
  or `wifi` row, the case fails at once with `REAL-RACE ...` and the store dump. No wait. Then after each Close (:840) all
  three rows are polled until RATED.
- 4h (:891): Server is polled until RATED after the Close.
- 3h (:738): `testNowFailing` takes an optional row name. 3h passes `"Server"` and polls it until RATED after `ms` is measured,
  so the unchanged `ms < 6000` assert still times only the test. 3g passes none: its rows stay unchanged by design.
  3h was not in the HANDOFF's site list. I added it in this same fix round (second commit) because the GOAL covers any
  case that "reads the rows once right after a 'Tested' status", and the forced slow re-read showed 3h red with both the
  old and the first fixed script. The site list was the sites known at 56e0800.
- 4i (:920): one failed try reads `Not tried yet`, the same word the row shows before the store is read, so the poll waits
  for the row's age to read `tested with a bandmate today` (its saved source). Then the unchanged `!RATED` and store asserts run.
- No assert text, expected value, `RATED`, cap or timeout changed. The only removed lines are the `testNowWhileSlow` and
  `testNowFailing` signatures and their three call sites, which gained the row-name argument (ASSERT-DIFF.txt: 0 of 172
  base assert/wait lines changed).

### Red-before
- The unchanged script went 8 of 8 green here (sync-rating-base-1..8). Under the brief, the CI red runs in SOURCE are the
  red-before (run 48993821796; heads 63df1b4, 5e142f3, d16f0b3, 26cd1d2, ad21dc4, 79d6ffa).
- Forced red-before on this laptop, in a scratch worktree under %TEMP% (since removed, nothing committed): I delayed the
  `refresh` re-read by 1.5 s (`logs/demo-slowread-app.diff`). The **unchanged** script failed 3c, 3e, 3f, 3h, 4a
  (`A: Wi-Fi link is rated (Not tried yet)`, the CI message's form) and 4h. The first fixed script (413a40d) passed 3c, 3e, 3f, 4a, 4h
  and 4i, with only 3h still red. The **final** script (7e8bb02) passed every case under the same delay: exit 0, 53 ok,
  0 FAIL (`logs/*demo-slowread-fixed-script-v2.log`).

### Notes
- `npm ci` was needed in this worktree (no `node_modules`). A first 8-run loop exited 1 in about 2 s per run with
  `'tsc' is not recognized`. That was setup, not a test result (log `sync-rating-before-1`). The baseline was rerun as
  `sync-rating-base-1..8`.
- `npm ci` skipped the esbuild/workerd postinstall scripts (allowScripts). Every check ran fine without them.
- The brief asked me to load `pstack:poteto-mode` first. The Skill tool refused it ("disable-model-invocation … reserved
  for explicit user invocation"), so this session ran without it.

- **A slip, caught and undone:** while setting up the second scratch demo, a stray `git apply` in my command applied the
  demo's 1.5 s delay to this worktree's `src/connection-setting.tsx`. I saw it in `git status` within a minute,
  reverted it with `git checkout -- src/connection-setting.tsx` before any run here used it (the job was still in the
  demo's `npm ci`), and confirmed `src/` clean. No commit ever held it; `git diff origin/mls-int-20261113...HEAD -- src/` is empty.

## QUESTIONS

- 3h was outside the HANDOFF's site list and is now in the fix (see above). If the planner wants it as its own row instead,
  revert the second script commit; the first commit alone covers the listed sites.
- No REAL-RACE: the 4a store check never fired, and both sides save before Done in the code.

## Evidence

Full logs: `reports/flaky-sync-rating-2/logs/`. Per-run lines: FIX-PROOF.txt.

| Objective | One proof | Result |
|---|---|---|
| flake gone | npm run check:sync-rating: 8 of 8 exit 0, one after another | **MET.** Final script 7e8bb02, sync-rating-after2-1..8: `exit=0` ×8 (53 ok, 0 FAIL, 0 poll timeouts each). (413a40d also went 8 of 8 as sync-rating-after-1..8.) Red-before: the CI runs in SOURCE (base here 8 of 8 green), and on this laptop a forced 1.5 s slow re-read where the unchanged script fails 3c/3e/3f/3h/4a/4h and the final script passes every case. |
| nothing weakened | diff vs origin/mls-int-20261113: no assert text, expected value, cap or timeout changed (reports/flaky-sync-rating-2/ASSERT-DIFF.txt) | **MET.** ASSERT-DIFF.txt: 5 removed lines (2 helper signatures and 3 call sites), 0 of 172 base assert/wait lines missing. |
| neighbours | check:time and npm run build exit 0 | **MET.** At 7e8bb02: `q: [check-time2] exit=0`, `q: [build2] exit=0`. Lint: no `lint` script in package.json. |
