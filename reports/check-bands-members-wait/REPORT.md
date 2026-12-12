## HANDOFF
GOAL: check:bands stops failing if the Members list is read once before Sam's band page has refreshed (the read at :274, "Mike and Dana are on Sam's Members").
DECIDED: Test fix. After Back and view("band"), poll the Members list up to 20 s until it shows the three names, then run the unchanged assert. Same wait-then-assert pattern as the other waits in the file. Opus high.
REJECTED: Editing any expected value or assert text; any src/ edit; widening the 15000 ms view wait or any cap; adding a retry or skip.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (f5e8ba2, Dec 12): scripts/check-bands.ts members() :187-190, the read :274; Dec 11 scan VETTING.md (one-shot read, rate unproven). CI history: 54 runs and 0 reds in the Dec 9 count; the only earlier flake in this file was the random-band-code name fragment (PR 196, a different cause).
NEEDS TERRY: none

# check-bands-members-wait report

Branch `cook/check-bands-members-wait`, base f5e8ba2 (= `origin/mls-int-20261113`). Laptop (Windows 11). Only `scripts/check-bands.ts` changed in code.

## What changed

`scripts/check-bands.ts`: 5 lines added right before the "Mike and Dana are on Sam's Members" assert. It was at :274 and is now at :279.

```ts
await app.click("Members", `document.querySelector(".band-page .band-tabs")`);
const trioNames = ["Sam RiveraAdmin", "Dana Drums", "Mike Keys"];
await app
  .until(`(() => { const shown = [...]; return trioNames.every((n) => shown.includes(n)); })()`, "Mike and Dana on Sam's Members", 20000)
  .catch(async (error: Error) => console.log(`${error.message}; Members shows ${JSON.stringify(await app.texts(...))}`));
assert.deepEqual(await members(), ["Sam RiveraAdmin", "Dana Drums", "Mike Keys"], "Mike and Dana are on Sam's Members"); // unchanged
```

- The poll uses the file's own `app.until` (`scripts/app-page.ts:25`, 100 ms steps). It waits only for the three names to be present. The unchanged `deepEqual` still checks exact order and nothing extra.
- On a 20 s timeout it prints the `until` message plus the Members texts, then the unchanged assert runs and fails the check. It does not retry or skip.
- Tapping Members twice is safe: the tab button only calls `toSection(key)` (`src/band-page.tsx:425`).
- Unchanged: the assert text, the expected value, the 15000 ms `view` wait and every other cap (see ASSERT-DIFF.txt).

## The flake did not show here

The brief allowed for this. Before the fix, 10 runs of the **unchanged** check, one after another, gave **10 of 10 exit 0** (UNCHANGED-10-RUNS.txt). So the one-shot read never lost the race on this laptop, and the failure rate is still unproven (matches VETTING.md and the 0 reds in 54 CI runs). The change went in anyway, as small as I could make it.

Setup note: my first batch of 10 (16:22) all exited 1 within about 2 s with `'tsc' is not recognized`. The new worktree had no `node_modules`. `npm ci` exited 0 (its install-scripts warning listed esbuild and workerd), and one probe run then exited 0. That batch is setup noise, not data on the race, and I re-ran all 10.

## REAL-RACE check

After the fix, 10 of 10 runs exit 0, and no "timed out waiting for Mike and Dana on Sam's Members" line appears (FIXED-10-RUNS.txt). No run left Dana or Mike missing after 20 s, so I have no REAL-RACE to raise.

## QUESTIONS

- None blocking. One process note: the brief says to load the pstack poteto-mode skill first. The Skill tool refused it ("disable-model-invocation"; only the user can run it), so this session ran without it.
- The timeout path was exercised on purpose (see "Timeout path proof" below), not only read from the code.

## Timeout path proof

The race never fired, so I forced the 20 s poll to time out. I made a throwaway copy, `scripts/zz-timeout-probe.ts`, identical except that `trioNames` gained a fourth name, "Nobody Here", which can never appear. I ran it once with node and deleted it. It was never committed, and `git status --porcelain` was empty afterwards. Log: `tool-logs/20261212-165121-14719-bands-timeout-probe.log`, line 11:

```
timed out waiting for Mike and Dana on Sam's Members at http://localhost:64877/#/band/band_…?s=members; Members shows ["Sam RiveraAdmin","Dana Drums","Mike Keys"]
ok   Remove and Make admin work from Members
```

So a timeout dumps the Members texts. Then the unchanged `deepEqual` runs once with no retry; it passed here only because the real list was correct. On a real lack of Dana or Mike, that same assert fails the check, and that is the REAL-RACE signal.

## Fix effect proof (forced stale Members list)

The race never fired on its own, so I forced it without touching `src/`. Two throwaway copies got one probe line straight after the `view("band")` that follows Back. The line taps Members, takes the Dana and Mike `li` nodes out of `.bands-members`, and puts the same nodes back 2 s later. One copy came from `origin/mls-int-20261113` (old one-shot read), the other from the fixed file. Each ran once with node; both were deleted and never committed, and `git status --porcelain` was empty after.

| Copy | Exit | Log (tool-logs/) | What happened |
|---|---|---|---|
| old (one-shot read) | 1 | 20261212-165356-14765-stale-probe-old.log | `AssertionError: Mike and Dana are on Sam's Members`, `actual: [ 'Sam RiveraAdmin' ]`: exactly the flake in the HANDOFF |
| fixed (poll then assert) | 0 | 20261212-165443-14788-stale-probe-fixed.log | `PROBE: Dana and Mike rows held back 2 s`, then `ok   Remove and Make admin work from Members`, `check:bands passed` |

So the new wait turns a stale first read into a pass, and the assert stays as strict as before.

## Brief pass conditions

| Brief condition (quoted) | Holds? | Proof |
|---|---|---|
| "poll the Members list up to 20 s until it shows the three names, then run the unchanged assert" | yes | `app.until(..., 20000)` on the three names, then the untouched `assert.deepEqual` (ASSERT-DIFF.txt) |
| "Same wait-then-assert pattern as the other waits in the file" / "using the file's own app.until" | yes | uses `app.until` from `scripts/app-page.ts:25`; no new helper |
| "one poll before the :274 assert" / "as small as you can" | yes | 5 added lines, 0 removed, one poll |
| REJECTED "Editing any expected value or assert text" | not done | ASSERT-DIFF.txt: 0 assert lines changed |
| REJECTED "any src/ edit" | not done | diff stat: only `scripts/check-bands.ts` plus this reports folder |
| REJECTED "widening the 15000 ms view wait or any cap" | not done | ASSERT-DIFF.txt: 15000 once before and after; only new number is the 20000 poll |
| REJECTED "adding a retry or skip" | not done | `.catch` only logs; the assert runs once (timeout probe above) |
| "Run the unchanged check 10 times one after another and save the log. It may never go red; say so in REPORT and still make the change" | yes | UNCHANGED-10-RUNS.txt: 10/10 exit 0; said above; change made |
| "On timeout the message dumps the Members texts, then the unchanged assert runs" | yes | timeout probe log line 11, then the next `ok` line |
| "REAL-RACE ... if the list still lacks Dana or Mike after 20 s" | none seen | FIXED-10-RUNS.txt: no "timed out" line in 10 runs |
| "Owned files: scripts/check-bands.ts only" / "Test code only" | yes | diff stat |
| "REPORT.md opens with this HANDOFF and ends with the evidence table" | yes | this file |
| "No push, deploy, Live, main, Brian's repo, Access or secrets" | yes | only a local commit on `cook/check-bands-members-wait` |
| "One fix round" | yes | one commit of the fix |

## Files

- `scripts/check-bands.ts` (the fix)
- `reports/check-bands-members-wait/REPORT.md`, `FIX-PROOF.txt`, `ASSERT-DIFF.txt`, `UNCHANGED-10-RUNS.txt`, `FIXED-10-RUNS.txt`
- Full logs: `C:/Users/guard/cooks/runs/My-Lead-Sheet_check-bands-members-wait_20261212-162141/tool-logs/`

## Evidence

| Objective | One proof | Result |
|---|---|---|
| no one-shot read | npm run check:bands: 10 of 10 exit 0, one after another | PASS: fixed file 10/10 `exit=0`, 16:39 to 16:50 (FIXED-10-RUNS.txt). Unchanged file was also 10/10 `exit=0` (UNCHANGED-10-RUNS.txt). Forced stale list: old exit=1, fixed exit=0 (Fix effect proof) |
| nothing weakened | diff vs origin/mls-int-20261113: no assert text, expected value, cap or timeout changed (reports/check-bands-members-wait/ASSERT-DIFF.txt) | PASS: 5 lines added, 0 removed, 0 assert lines touched, 15000 view wait unchanged |
| build | npm run build exit 0 | PASS: `q: [build] exit=0` (tool-logs/20261212-163819-14214-build.log) |
