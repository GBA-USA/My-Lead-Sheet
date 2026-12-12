## HANDOFF
GOAL: check:sync-rating stops failing at case 4a (:818, "B: Over the internet is rated (Not tried yet)").
DECIDED: Test fix. Case 4a reads the rows once, right after Done and a Close click (:810-:815), before the saved rows reach the list. Opus high.
REJECTED: Editing RATED or the :818 assert; known_flaky; any src/ edit.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (aa362cf, Dec 12): /workspace/process-decisions/2026-12-12-flaky-checks-plan.md; green on rerun after red at 63df1b4, 5e142f3, d16f0b3, 26cd1d2, ad21dc4, 79d6ffa; artifact logs-shard-4 of run 48722223514; src/sync-bandmate.tsx:46 saveRun, :280 onSaved.
NEEDS TERRY: none
Ruled out: widening the 3500 ms or 60 s waits.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (test code only).

## Outcome: STOPPED after the baseline, no fix round (REPIN-NEEDED)

`scripts/check-sync-rating.ts` is unchanged. I stopped before the fix round on the brief's rule: "Any other red check: `REPIN-NEEDED <check>:<line> <reason>`, stop."

What the baseline showed on this laptop (Windows 11, Edge as CHROME, HEAD aa362cf = origin/mls-int-20261113):

- **4a never went red here.** It passed in 8 of 8 runs at 4 at once, and in the solo run. So the decided fix has no red-before on this box.
- **Other cases went red under 4-at-once load in every run.** Seven of the 8 runs exited 1, all on cases other than 4a. The solo run exited 0 (53 `ok`, 0 `FAIL`). That pattern means box load, not a regression. Either way they are outside this brief, and the "8 of 8 exit 0, 4 at once, twice" row cannot pass without touching their caps or waits, which the brief forbids.
- **`check:sync-check` no longer exists.** `npm run check:sync-check` exits 1 with `Missing script: "check:sync-check"`. It was removed with `src/sync-check.tsx` in 8446316 (2026-12-06, "groovist-reduction: remove Sync check screens and spike/ experiment"), which is already in this branch.

### Diagnosis of 4a (read from the code, not reproduced)

The handoff's reading holds in the source:
- Both phones save before they say Done. The showing side runs `save(...)`, then `onStatus(done)` and `onDone()` (src/sync-bandmate.tsx:106-108). The scanning side runs `await save(results)`, then `onStatus(done)` (:239-240). So `store(phone)` already holds all three rows when Done shows.
- The list rows update later. `onDone` calls `onSaved` (:280), which is `refresh` in src/connection-setting.tsx:177. `refresh` calls `loadSummaries(...).then(setSummaries)` (:78-79), an async IndexedDB read plus a React render. Case 4a reads `rowOf` once after `closeBandmate` + `settle()` (scripts/check-sync-rating.ts:815-818). If that read lands first, the row still shows its earlier word ("Not tried yet").
- This needs no app change. A `store(B)` without an internet row at Done would be a real app race. The code above says it cannot happen, but this has not been shown in a red log, because 4a never went red here.

The fix the brief describes stays the right one once the box question is settled: after Close, poll up to 20 s until all three rows read a RATED word, then run the unchanged asserts at :816-:823, and on timeout throw with `rows(phone)` and `store(phone)`. It is not applied.

## QUESTIONS

- `REPIN-NEEDED check:sync-rating:739` 3h "Test now ended 9204 / 10039 / 10771 ms after the tap, want under 6000". Red in 3 of 8 runs at 4 at once (before1-1, before1-3, before1-4); passes solo. It is a timing cap, and the brief forbids raising caps.
- `REPIN-NEEDED check:sync-rating:699` 3e "a server that answers every try late is not Can't test now". Red in 3 of 8 runs at 4 at once (before1-1, before1-3, before2-3); passes solo.
- `REPIN-NEEDED check:sync-rating:579 (until at :531)` 2b "timed out waiting for Settings with the Connection row" (scripts/app-page.ts:27). Red in 4 of 4 runs in round 2; passes solo.
- `REPIN-NEEDED check:sync-rating:595 (until at :535)` 2c "timed out waiting for the Connection sheet". Red in 3 of 4 runs in round 2; passes solo.
- `REPIN-NEEDED check:sync-rating:650 (from :645)` 3c "timed out waiting for Test now to finish". Red in 1 of 8 (before2-4); passes solo.
- `REPIN-NEEDED check:sync-check:package.json` The script was removed in 8446316 (2026-12-06). The neighbours row needs a replacement check, or should drop it.
- `REPIN-NEEDED check:sync-rating:818` 4a has no red-before on this laptop (0 of 8 at 4 at once, 0 of 1 solo). The red evidence is on Linux CI (artifact logs-shard-4 of run 48722223514), which I cannot open here. The SOURCE plan file /workspace/process-decisions/2026-12-12-flaky-checks-plan.md is also not on this laptop. Options: rerun this brief on the Linux box, or accept the 4a poll on code reading alone. The 4-at-once proof row needs a box where the other cases hold under that load.
- The brief asked me to load the `pstack:poteto-mode` skill first. The Skill tool refused it ("disable-model-invocation ... reserved for explicit user invocation"), so this session ran without it.
- Setup note: the worktree had no node_modules. I ran `npm ci` inside it (exit 0; esbuild/workerd install scripts were skipped by allowScripts, and their platform packages were present and worked).

## Evidence

Full logs: reports/flaky-sync-rating/logs/ (copies of the q logs from runs/My-Lead-Sheet_flaky-sync-rating_20261212-013102/tool-logs).

| Objective | One proof | Result |
|---|---|---|
| flake gone | `npm run check:sync-rating`: 8 of 8 exit 0 (4 at once, twice) | **NOT MET.** Unchanged script: round 1 exit 1,0,1,1; round 2 exit 1,1,1,1. 4a `ok` in all 8; the reds are 2b/2c/3c/3e/3h (see QUESTIONS). Solo run exit 0. No fix applied (stopped on REPIN-NEEDED). |
| nothing weakened | git diff vs origin/mls-int-20261113 on scripts/check-sync-rating.ts (ASSERT-DIFF.txt) | **MET.** ASSERT-DIFF.txt is empty (0 bytes); the script is unchanged. |
| neighbours | check:sync-check, check:time exit 0 | **PARTLY.** `check:time` exit 0. `check:sync-check` exit 1: `Missing script`, removed in 8446316. |
| build | `npm run build` | exit 0 |
| lint | `npm run lint` | No `lint` script in package.json (only `lint:report`). |
