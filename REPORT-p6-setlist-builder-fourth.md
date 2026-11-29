# REPORT p6-setlist-builder fourth fix

## HANDOFF

GOAL: Make PR #136 (p6-setlist-builder; branch cook/ab-gemini-p6-setlist-builder, head d1cb6d1) pass GitHub Deep verify so it can merge into mls-int-20261113. The only failure is check:ci-shard case 4b in scripts/check-ci-shard.ts (CI run 46200668181, shard 3).

DECIDED: CoS fourth fix (2026-11-28 7:10 PM ET). Model claude-opus-5-5, effort high, 45-minute cap. Work in the detached worktree at d1cb6d1 and commit there. The launcher pushes the branch plainly and re-queues the deep verify. Diagnosis confirmed (measured). The old 4b set check:guest and check:learn-songs to 20 s. With check:setlist-builder (91 s) in the table, the mutant plan is 1138 / 1123 / 939 / 939, so the largest shard is 1138 / 1034.75 = 1.0998 x the mean. That is just under BOUND 1.1, so the mutant stayed green. The fault is in the test, not in setlist-builder.

REJECTED: Changing BOUND, ci-shard.mjs's planner, SECONDS, or scripts/ci-check-seconds.json. Editing src/ or any other check. Removing or skipping 4b. Retries, wider timeouts, looser comparisons. Force-push, gh, Preview/Live, main, Brian's repo.

DONE MEANS, with status:
1. Done. 4b builds its mutant from `recorded` (scripts/ci-check-seconds.json). It sorts checks by seconds, heaviest first with ties broken by name, and sets them to 20 s one at a time. It stops once the mutant is over `CLEARLY_OVER` (BOUND + 0.05 = 1.15 x the mean) or `MAX_STALE` (8) checks are stale. The printed line names the checks it shrank.
2. Done. 4b passes on this head, and it goes red when the mutant is a no-op. Both lines are below.
3. Done. `npm run check:ci-shard` exited 0 on three runs in a row. `node scripts/ci-shard.mjs plan 4` printed the same bytes before and after the change (`cmp` matched).
4. Done. Only scripts/check-ci-shard.ts and this report change.
5. Done. This file.

SOURCE: C:\Users\guard\cooks\tmp-ci136\logs-shard-3\ci-shard.log.retry.

NEEDS TERRY: none.

## The failing line (CI run 46200668181, shard 3, before the change)

```
FAIL 4b case 2 goes red with check:guest and check:learn-songs back at 20 s (recorded shard seconds 1138 / 1123 / 939 / 939, largest 1138 is 1.100 x the mean 1034.8)
```

## Green after the change (3 of 3 runs exit 0)

```
ok   4b case 2 goes red with check:learn back at 20 s (recorded shard seconds 960 / 1259 / 960 / 960, largest 1259 is 1.217 x the mean 1034.8)
all passed
```

## Red with the mutant made a no-op (each stale check kept at its SECONDS value), then reverted

```
FAIL 4b case 2 goes red with check:learn, check:guest, check:learn-songs, check:gig-check-in, check:ux-collapse-everywhere, check:links, check:ux-theme-sweep, check:ux-sheet-controls-save back at 20 s (recorded shard seconds 1035 / 1035 / 1035 / 1034, largest 1035 is 1.000 x the mean 1034.8)
       - case 2 stays green when the plan thinks check:learn, ... take 20 s (recorded shard seconds 1035 / 1035 / 1035 / 1034, largest 1035 is 1.000 x the mean 1034.8)
1 failed
```

The no-op run also shows the cap at work. The loop stopped after 8 checks and did not run on. After the revert, the file matched the saved green copy byte for byte (`cmp`), and 4b was green again.

## What stays inferred

- I did not run the full `npm run verify` here. This change touches only check:ci-shard, and the Deep verify re-queue runs everything else.
- One heavy check at 20 s gives 1.217 x on today's table. A future table where even 8 checks at 20 s stay under 1.1 would turn 4b red. That red is correct, because it means the bound can no longer catch stale seconds.
