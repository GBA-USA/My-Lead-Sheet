# PR #299, third fix: check:delete-tap-through

Goal: fix the one P1 from the independent verify at 8e7c6b0 without editing check:delete-tap-through or check:lyric-edit.

**Result.** The quick-edit `pointerdown` listener moved from `window` to `document` (`src/quick-edit.tsx:395-396`, 2 lines). Build and
all four named checks exit 0. The cause and the ordering argument are in `reports/nav-hamburger/REPORT.md`, "Fix round 4".

**The red run had 7 failures, not 5.** Five are the P1. The other two are both at 360x780 stage: a triple tap whose third tap came
690 ms after Delete, where the check needs 300 to 500 ms, and the 600 ms tap after it. Other projects' test suites were holding the CPU
at 100% when it was sampled a few minutes later, so load is the likely cause (inferred). Both cases pass in the run with the fix.

**Not run.** `npm run verify`, other named checks and iOS Safari. CI Deep verify has not run on this commit. check:links was red in CI at
8e7c6b0 and green on the verifier's local rerun. It was not looked at here.

| Objective | Proof | PASS/FAIL/UNPROVEN |
|---|---|---|
| App builds | `npm run build` exit 0 | PASS |
| Delete shield check | check:delete-tap-through: exit 1 before, exit 0 after, 40 ok | PASS |
| Take-ending gesture opens nothing | check:lyric-edit exit 0, 28 ok, with L7 and L7b | PASS |
| Menu | check:nav-hamburger exit 0, 20 ok | PASS |
| Guest identity | check:guest-identity exit 0, 16 ok | PASS |
| CI Deep verify on this commit | runs after the push | UNPROVEN |

Log paths are in `FIX-PROOF.txt`.
