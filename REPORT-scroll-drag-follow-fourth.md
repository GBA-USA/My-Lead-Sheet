# REPORT: scroll-drag-follow, fourth fix (PR #140)

## HANDOFF

GOAL: Make PR #140 (scroll-drag-follow, branch cook/scroll-drag-follow, head eab2dc3) pass its deep verify so it can merge into mls-int-20261113. The verify of 2026-11-29 1:00 AM ET FAILed on one P2 only (`verify-scroll-drag-follow-pr140-findings.md`).
DECIDED: CoS fourth fix (2026-11-29 1:10 AM ET). Claude Opus 5.5, effort high, 45-minute cap. Detached worktree at eab2dc3. One commit here, not pushed.
DONE: on a lift with no move under that press, return before `resync()`, solo as well as band. Also, a solo press clears `moved` (see "One step past the brief"). D10 and D11 were added after D9 in `scripts/check-scroll.ts`. The P3 at :659 (a still tap in even pace's 2 s opening hold) is closed and D11 covers it.
REJECTED, not touched: other src/ files, other checks, CI, package.json, the other P3 nits. No skips, retries, wider timeouts or looser comparisons. No push, no gh.
DONE MEANS, status:
1. D10 and D11 pass. Done.
2. Red at eab2dc3's `src/scroll-timing.ts`, green after the fix. Done, lines below.
3. `npm run build`, check:scroll, check:scroll-sync, check:look-ahead (CHROME from set-mute-chrome-env.ps1), check:gig and check:fit all exit 0. check:scroll was green three runs in a row before the final `settle()` cleanup and three more after it. Done.
4. Only `src/scroll-timing.ts`, `scripts/check-scroll.ts` and this report change. Done. The EDGE-CASES row is outside the repo, in `cooks/reports/pr140-fourth-fix/EDGE-CASES-rows.md` (EC-40).
5. `probe-hold.mjs` pointed at this worktree prints two `ok` lines and no FAIL. Done.
6. This file. Done.
SOURCE: findings file, `probe-hold.mjs` and `probe-hold.log` in `cooks/verify-probes/pr140-eab2dc3/`.
NEEDS TERRY: none.

## What was broken

Solo, `lift` always called `resync()`. `resync` re-reads the clock from the sheet's top through `startAt` (`timeAt`), and `timeAt` maps any spot inside a hold to the hold's end. So a still tap at 45 s in a 40 to 60 s taught hold jumped the clock to 60 s, and the sheet ran ahead for the rest of the take. `resync` also sets `hold = 0`, so a still tap in even pace's 2 s opening hold dropped the rest of that hold (the :659 P3).

## Fix

```diff
   const press = () => {
     if (takes()) return stop();
     held = true;
     clearTimeout(settling);
+    // Solo, only a move under this press re-reads the clock on the lift. A band phone keeps its move until settle sends it.
+    if (!band) moved = false;
   };
   const lift = () => {
     if (!held) return;
     held = false;
     touching = false;
-    if (band && !moved) return;
+    if (!moved) return;
     resync();
-    if (moved) settle();
+    settle();
   };
```

Solo already freezes the clock while held (`tick` adds no time when `band` is unset), so a lift with no move leaves the clock and the place exactly right. The band path is unchanged. `band && !moved` returned before and still returns. A band lift after a move still calls `resync()` then `settle()`. `if (moved) settle()` became `settle()` because `moved` is always true at that line now.

### One step past the brief

The brief's one-line fix (`if (!moved) return;`) is not enough on its own. Solo, `moved` is set by any hand scroll and cleared only in `settle`'s timeout, which returns early without `band.moved`. So after one hand scroll, every later solo still tap counted as moved and still lost the hold. I checked this by running it. With only the one-line change, D10's second case stays red:

```
FAIL D10 a solo still tap in a taught hold keeps the hold, then goes on at the version's pace (after a hand scroll: 398.75 px off the held spot 14.5 s after the lift, want 0)
ok   D11 a solo still tap in even pace's 2 s opening hold keeps the rest of the hold (0.00 px off the top 0.7 s after the lift, want 0; then 11.28 px in 1 s, want 11.28)
```

Clearing `moved` on a solo press makes "no move" mean no move under this press. Solo reads `moved` nowhere but `lift` (`settle` returns before using it), so nothing else changes. A band phone keeps `moved` across a press so that a drag, then a tap before `SETTLE_MS`, still publishes the drag.

## Checks added (scripts/check-scroll.ts, after D9)

- D10, "a solo still tap in a taught hold keeps the hold". Marks `[0,0] [40,0.5] [60,0.5] [100,1]`, solo, from the chord section's top. Two cases: a fresh run to 45 s, and a run with a hand scroll to the quarter mark at 10 s, then 25 s more (clock 45 s). Each does pointerdown, 0.2 s, pointerup with no move. The sheet must sit within 0.05 px of the tapped spot 14.5 s after the lift. Then, 1.5 s past the hold's end, it must move 27.5 px in 1 s (half the section over 40 s), within one frame plus 0.05 px, as D9 allows. It must not stop.
- D11, "a solo still tap in even pace's 2 s opening hold keeps the rest of the hold". Even pace, a tap at 1 s held 0.2 s. The sheet is 0 px (within 0.05) off the top 0.7 s after the lift. 0.5 s later it moves at section / 195 s in 1 s.

## Red before (eab2dc3's src/scroll-timing.ts, new checks only)

```
FAIL D10 a solo still tap in a taught hold keeps the hold, then goes on at the version's pace (on a fresh run: 398.75 px off the held spot 14.5 s after the lift, want 0; after a hand scroll: 398.75 px off the held spot 14.5 s after the lift, want 0)
FAIL D11 a solo still tap in even pace's 2 s opening hold keeps the rest of the hold (7.82 px off the top 0.7 s after the lift, want 0; then 11.17 px in 1 s, want 11.28)
2 scroll check(s) failed
```

## Green after

```
ok   D10 a solo still tap in a taught hold keeps the hold, then goes on at the version's pace
ok   D11 a solo still tap in even pace's 2 s opening hold keeps the rest of the hold (0.00 px off the top 0.7 s after the lift, want 0; then 11.28 px in 1 s, want 11.28)
```

Gate after the final edit (Windows laptop, CHROME from set-mute-chrome-env.ps1):

```
build exit 0
check:scroll exit 0
check:scroll exit 0
check:scroll exit 0
check:scroll-sync exit 0
check:look-ahead exit 0
check:gig exit 0
check:fit exit 0
```

Probe (`node cooks/verify-probes/pr140-eab2dc3/probe-hold.mjs <this worktree>`):

```
ok   a solo still tap in a taught hold keeps the hold (control moved 0.0 px, tapped moved 0.0 px)
ok   a leader still tap in a taught hold keeps the hold (moved 0.0 px)
```

## Notes

- The probe's leader line shows the clock at 45.20 after a 0.2 s leader tap. A band phone runs the clock while held, so this is the carried P3 at :734, not this fix.
- CLAUDE.md and the plan do not disagree on anything this fix touches.
- The full `npm run verify` was not run here. CI passed all 110 checks at eab2dc3, and this change touches only `runScroll`'s press and lift.
