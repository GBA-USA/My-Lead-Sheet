## HANDOFF
GOAL: check:edit-cleanup case R3 (App.tsx room) passes on a Windows checkout. It fails there only because CRLF files add one character to every line the case measures.
DECIDED: Test fix. Strip a trailing \r from each App.tsx line before taking its length, in R3 (:523-:524) and in the captured block (:457). Line counts stay as they are. Opus high.
REJECTED: Changing PINS, the 20-line budget, the 372 cap or any assert text; editing src/; skipping R3 on Windows.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (f5e8ba2, Dec 12): scripts/check-edit-cleanup.ts :457, :466 (PINS appLines 484, appMax 372), :523-:528; Dec 11 scan VETTING.md item PF-4/PF-5 (App.tsx:284 is exactly 372 characters; CRLF makes R3 read 373).
NEEDS TERRY: none

Result: done. One commit, 1fc14bb on cook/check-edit-cleanup-cr, on top of f5e8ba2 (= origin/mls-int-20261113). Not pushed.
EDGE-CASES row: EC-151 (or the next free id), ready to paste in `reports/check-edit-cleanup-cr/EDGE-CASES-row.md`.
The jail does not allow writes to cooks/EDGE-CASES.md.

## What changed

`scripts/check-edit-cleanup.ts` only (3 insertions, 2 deletions):

- :457 captured block: `appMax` maps `line.replace(/\r$/, "").length` instead of `line.length`.
- :524-:525 R3: the same change, plus one comment line saying why.

`appLines` still counts `split("\n")`, which is the same for CRLF and LF. PINS, `- 20`, the 372 cap (`PINS.appMax`) and every
`report(...)` string are byte-identical to the base (`ASSERT-DIFF.txt`). Nothing under `src/` changed. On a Linux LF checkout
the strip does nothing, so CI reads the same numbers as before.

## Runs (Windows 11 laptop, Edge via `CHROME`, no path shim needed: the check uses `fileURLToPath`)

- Red-before, the unchanged check at f5e8ba2 (`red-before.log`): exit 1. The only FAIL is
  `R3 App.tsx room: src/App.tsx has 460 lines (want at most 464) and longest line 373 (want at most 372)`. N1-N4, R1, R2, R4
  and R5 are ok. This matches the brief's expected red.
- Still guards (`mutate.mjs`, `MUTATION.txt`). The script appends one CRLF line of N characters to a throwaway src/App.tsx, runs
  the check, then writes the original bytes back from memory ("src/App.tsx restored byte-identical"; `git status` after showed only
  the check file):
  - N=400: exit 1, `FAIL R3 ... longest line 400 (want at most 372)` (`mut-400-crlf.log`), the only FAIL.
  - N=373: exit 1, `FAIL R3 ... longest line 373 (want at most 372)`, the only FAIL.
  - N=372: exit 0, `ok   R3 App.tsx room`.
- Green-after: `npm run check:edit-cleanup` 5 times one after another, exit=0 each (`GREEN-5.txt`, about 12 s a run).
- `npm run build`: exit 0.
- Lint: package.json has no `lint` script.

## Notes

- The brief asked me to load the pstack poteto-mode skill. The Skill tool refused it ("disable-model-invocation", user-invoke
  only), so I worked the brief without it.
- The worktree had no `node_modules`. `npm ci` fixed that (exit 0).

## QUESTIONS

None. No REAL-RACE, no REPIN-NEEDED.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| R3 green on Windows | npm run check:edit-cleanup: 5 of 5 exit 0, one after another | PASS: `GREEN-5.txt`, exit=0 x5 (red-before was exit 1, R3 373 vs 372: `red-before.log`) |
| still guards | the 400-character copy turns R3 red; log saved | PASS: `mut-400-crlf.log`, exit 1, R3 "longest line 400"; 373 red, 372 green (`MUTATION.txt`) |
| nothing weakened | diff vs origin/mls-int-20261113: only the line split or strip changed; PINS, 20 and 372 untouched | PASS: `ASSERT-DIFF.txt`, no changed line touches PINS, `- 20`, 372 or a report string; the PINS line hash is the same at base and head |
| build | npm run build exit 0 | PASS: exit=0 |
