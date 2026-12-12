## HANDOFF
GOAL: check:sync-rating stops failing when a case reads the rows once right after a "Tested" status or a Close click, before the saved rows reach the list (4a :818, 3c :653).
DECIDED: Test fix. After the status or Close, poll the rows up to 20 s until they show the saved result, then run the unchanged asserts. Sites at 56e0800: 4a (:815-:818), 3c (:650-:654), 3e/3f (:690), 4h (:865-:867), 4i (:892-:893). Opus high.
REJECTED: Editing RATED or any assert; known_flaky; any src/ edit; widening the 3500 ms, 60 s or 30 s waits.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (56e0800, Dec 12): reports/flaky-sync-rating/REPORT.md at b187311 (PR 220 stopped, script unchanged); 2026-12-12-flaky-checks-plan.md; CI red run 48993821796 and heads 63df1b4, 5e142f3, d16f0b3, 26cd1d2, ad21dc4, 79d6ffa.
NEEDS TERRY: none

## Outcome: DONE

Fix commit `413a40d` on `cook/flaky-sync-rating-2`, on top of `56e0800` (= `origin/mls-int-20261113`). The only code change is in
`scripts/check-sync-rating.ts`. Not pushed.

### Cause (unchanged from b187311, rechecked at 56e0800)
After Test now (`runTest`) or a bandmate-sheet Close (`closeBandmate`), `src/connection-setting.tsx` re-reads the history
with `refresh()` (`loadSummaries(...).then(setSummaries)`, :78-:80), which is async. The store is already written by then
(`testNow` saves before it returns; both bandmate sides `await save(...)` before they show Done, `src/sync-bandmate.tsx`
:106-:108 and :239-:240). The race is in the test, not the app: a case that reads the rows once, right after the status or
the Close, can see the rows from before the save.

### The fix (scripts/check-sync-rating.ts at 413a40d)
- `rowsShow(phone, names, shows, what)` (:583) polls `rows(phone)` every 100 ms for up to 20 s until every named row passes
  `shows`. On a timeout it prints `rows(phone)` and `store(phone)` and returns, and the case's own asserts then run unchanged.
  `rated` (:590) is `RATED.includes(row.word)`.
- 3c (:665): Server and Over the internet read RATED, after the `Tested` wait.
- 3e/3f (:705): `testNowWhileSlow` takes the asserted row name (`"Server"` for 3e, `"Over the internet"` for 3f) and polls it
  until RATED before it returns the rows.
- 4a (:829-:835): after both phones show Done and before any Close, if `store(phone)` is missing today's `internet`, `server`
  or `wifi` row, the case fails at once with `REAL-RACE ...` and the store dump. No wait. Then after each Close (:839) all
  three rows are polled until RATED.
- 4h (:890): Server is polled until RATED after the Close.
- 4i (:919): one failed try reads `Not tried yet`, the same word the row shows before the store is read, so the poll waits
  for the row's age to read `tested with a bandmate today` (its saved source). Then the unchanged `!RATED` and store asserts run.
- No assert text, expected value, `RATED`, cap or timeout changed. The only removed lines are the `testNowWhileSlow` signature
  and its two call sites, which gained the row-name argument (ASSERT-DIFF.txt: 0 of 172 base assert/wait lines changed).

### Red-before
- The unchanged script went 8 of 8 green here (sync-rating-base-1..8). Under the brief, the CI red runs in SOURCE are the
  red-before (run 48993821796; heads 63df1b4, 5e142f3, d16f0b3, 26cd1d2, ad21dc4, 79d6ffa).
- Forced red-before on this laptop, in a scratch worktree under %TEMP% (since removed, nothing committed): I delayed the
  `refresh` re-read by 1.5 s (`logs/demo-slowread-app.diff`). The **unchanged** script failed 3c, 3e, 3f, 3h, 4a
  (`A: Wi-Fi link is rated (Not tried yet)`, the CI message's form) and 4h. The **fixed** script passed 3c, 3e, 3f, 4a, 4h
  and 4i. Only 3h was still red (see QUESTIONS).

### Notes
- `npm ci` was needed in this worktree (no `node_modules`). A first 8-run loop exited 1 in about 2 s per run with
  `'tsc' is not recognized`. That was setup, not a test result (log `sync-rating-before-1`). The baseline was rerun as
  `sync-rating-base-1..8`.
- `npm ci` skipped the esbuild/workerd postinstall scripts (allowScripts). Every check ran fine without them.
- The brief asked me to load `pstack:poteto-mode` first. The Skill tool refused it ("disable-model-invocation … reserved
  for explicit user invocation"), so this session ran without it.

## QUESTIONS

- **3h has the same read-once pattern, outside this brief's sites.** `testNowFailing` (`:722` at 56e0800) returns
  `rows(phoneB)` read once right after the status, and 3h asserts `the server row is still rated` (`:741`). It never went
  red in 16 real runs here (8 base + 8 after). Under the forced 1.5 s re-read delay it fails with both the old and the
  fixed script (`logs/*demo-slowread-fixed-script.log`, :757 in the fixed file). I did not widen the decided site list.
  Proposed next row: in `testNowFailing`, when the status reads `Tested`, poll the Server row until RATED with the same
  `rowsShow` before reading the rows. 3g needs no poll: its rows stay unchanged by design.
- No REAL-RACE: the 4a store check never fired, and both sides save before Done in the code.

## Evidence

Full logs: `reports/flaky-sync-rating-2/logs/`. Per-run lines: FIX-PROOF.txt.

| Objective | One proof | Result |
|---|---|---|
| flake gone | npm run check:sync-rating: 8 of 8 exit 0, one after another | **MET.** sync-rating-after-1..8: `exit=0` ×8 (53 ok, 0 FAIL, 0 poll timeouts each). Red-before: the CI runs in SOURCE (base here 8 of 8 green), and a forced slow re-read where the old script fails 3c/3e/3f/4a/4h and the fixed one passes them. |
| nothing weakened | diff vs origin/mls-int-20261113: no assert text, expected value, cap or timeout changed (reports/flaky-sync-rating-2/ASSERT-DIFF.txt) | **MET.** ASSERT-DIFF.txt: 3 removed lines (helper signature and 2 call sites), 0 of 172 base assert/wait lines missing. |
| neighbours | check:time and npm run build exit 0 | **MET.** `q: [check-time] exit=0`, `q: [build] exit=0`. Lint: no `lint` script in package.json. |
