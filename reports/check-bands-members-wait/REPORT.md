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
- The timeout path (the dump) was not exercised in a real run, because the race never fired. Its behaviour is read from the code: `app.until` throws an Error, `.catch` logs it, and the assert runs.

## Files

- `scripts/check-bands.ts` (the fix)
- `reports/check-bands-members-wait/REPORT.md`, `FIX-PROOF.txt`, `ASSERT-DIFF.txt`, `UNCHANGED-10-RUNS.txt`, `FIXED-10-RUNS.txt`
- Full logs: `C:/Users/guard/cooks/runs/My-Lead-Sheet_check-bands-members-wait_20261212-162141/tool-logs/`

## Evidence

| Objective | One proof | Result |
|---|---|---|
| no one-shot read | npm run check:bands: 10 of 10 exit 0, one after another | PASS: fixed file 10/10 `exit=0`, 16:39 to 16:50 (FIXED-10-RUNS.txt). Unchanged file was also 10/10 `exit=0` (UNCHANGED-10-RUNS.txt) |
| nothing weakened | diff vs origin/mls-int-20261113: no assert text, expected value, cap or timeout changed (reports/check-bands-members-wait/ASSERT-DIFF.txt) | PASS: 5 lines added, 0 removed, 0 assert lines touched, 15000 view wait unchanged |
| build | npm run build exit 0 | PASS: `q: [build] exit=0` (tool-logs/20261212-163819-14214-build.log) |
