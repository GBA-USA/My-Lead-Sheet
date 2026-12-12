## HANDOFF
GOAL: check:sync-rating stops failing at case 4a (:818, "B: Over the internet is rated (Not tried yet)").
DECIDED: Test fix. Case 4a reads the rows once, right after Done and a Close click (:810-:815), before the saved rows reach the list. Opus high.
REJECTED: Editing RATED or the :818 assert; known_flaky; any src/ edit.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (aa362cf, Dec 12): C:\Users\guard\cooks\briefs\plans\2026-12-12-flaky-checks-plan.md; green on rerun after red at 63df1b4, 5e142f3, d16f0b3, 26cd1d2, ad21dc4, 79d6ffa; artifact logs-shard-4 of run 48722223514; src/sync-bandmate.tsx:46 saveRun, :280 onSaved.
NEEDS TERRY: none
Ruled out: widening the 3500 ms or 60 s waits.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (test code only).

## Outcome: STOPPED after the baseline, no fix round (REPIN-NEEDED, round 2)

`scripts/check-sync-rating.ts` is unchanged. This round ran the baseline the repinned way, 8 runs one after another.
Run 6 went red, and not on 4a: case **3c** failed at `:653` with `Server is rated (Not tried yet)`. The brief's rule
("Any other red check: `REPIN-NEEDED <check>:<line> <reason>`, stop") applies, so I did not start the fix round.

- **4a:** `ok` in 8 of 8 runs, so it has still never gone red on this laptop (0 of 8 sequential, 0 of 8 at 4 at once, 0 of 1 solo, over both rounds).
- **3c:** red in 1 of 8. The plan in SOURCE does not list it. It is the same kind of race as 4a, but in a different place:
  - `runTest` in `src/connection-setting.tsx` awaits `testNow` (which saves the runs), then calls `setTested("Tested just now…")` (:100), and only then calls `refresh()` (:105). `refresh` reads IndexedDB with `loadSummaries(...).then(setSummaries)` (:79), which is async.
  - 3c waits for the status to read `Tested` (`check-sync-rating.ts:650`), then reads the rows once (`:651-:654`). When that read comes before `setSummaries` renders, Server still reads `Not tried yet`.
  - This is a test-ordering race, not an app race: the store is written before the status reads Tested. The same fix as 4a would cover it (poll the rows until they read rated, then run the unchanged asserts).
- **4a diagnosis** (from round 1, rechecked in the code this round): both sides save before they show Done (`src/sync-bandmate.tsx:106-108` showing side, `:239-240` scanning side). `closeBandmate` in `src/connection-setting.tsx:108-111` calls `refresh()`, the same async reload. The decided fix is right but was not applied: after Close, poll up to 20 s for the three rows to read RATED, then run the unchanged asserts at :816-:823. On timeout the error dumps `rows(phone)` and `store(phone)`. Before the poll, a store with no `internet`, `server` or `wifi` row at Done fails at once as `REAL-RACE`.

## QUESTIONS

- `REPIN-NEEDED check:sync-rating:653` 3c "Server is rated (Not tried yet)", red in 1 of 8 sequential runs (sync-rating-before-6). The rows are read once right after the `Tested` status (:650), before `refresh()` (src/connection-setting.tsx:105) has re-read the store. Proposed repin: widen this brief's one fix to "poll the rows until rated, then the unchanged asserts" at both 4a (:815-:818) and 3c (:650-:654). The same once-only read after a status or Close is also at 3e/3f (:690, via `testNowWhileSlow`), 4h (:865-:867) and 4i (:892-:893). None of those went red here, but the planner may want them in the same row.
- `REPIN-NEEDED check:sync-rating:818` 4a still has no red-before on this laptop (0 of 17 runs over both rounds). Under the brief's fallback, the red CI runs in SOURCE are the red-before. I did not use that fallback this round because the 3c stop rule fired first.
- `check:sync-check` is gone (removed in 8446316, 2026-12-06), as round 1 found. This brief's neighbours row only names `check:time`, so it is not an open item now.
- The brief asked me to load `pstack:poteto-mode` first. The Skill tool refused it ("disable-model-invocation … reserved for explicit user invocation"), so this session ran without it.

## Evidence

Full logs: `reports/flaky-sync-rating/logs/` (copies of the q logs from `runs/My-Lead-Sheet_flaky-sync-rating_20261212-015307/tool-logs`). Per-run lines: FIX-PROOF.txt.

| Objective | One proof | Result |
|---|---|---|
| flake gone | `npm run check:sync-rating`: 8 of 8 exit 0, one after another | **NOT MET, no fix applied.** Unchanged script: exit 0,0,0,0,0,1,0,0 (7 of 8). Run 6 red on 3c :653, not 4a. 4a ok in 8 of 8. Stopped on REPIN-NEEDED. |
| nothing weakened | git diff vs origin/mls-int-20261113 on scripts/check-sync-rating.ts (ASSERT-DIFF.txt) | **MET.** ASSERT-DIFF.txt is empty (0 bytes): the script is unchanged. |
| neighbours | check:time exit 0 | **MET.** `q: [check-time] exit=0` |
| build | `npm run build` | **MET.** `q: [build] exit=0` |
| lint | `npm run lint` | n/a: package.json has no `lint` script (only `lint:report`). |
