# Proposed EDGE-CASES.md row for live-settle-fix

`cooks/EDGE-CASES.md` is outside this cook's files. EC-274 was the highest real id found in the sibling worktrees' reports on Dec 29 2026, so EC-275 looked free. Check again before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-275 | A feature rewrites a "sends nothing" assertion into an exact list of what was sent. The part that must still send nothing loses its own assertion, and `check:settle` counts one fewer than its minimum. | live-settle-fix: #341 re-pinned H6 in `check:gig-corners`, and Deep verify shard 7 found 40 of 41 | `check:gig-corners` H6 text-tap assertion, and `check:settle`'s count | any cook that rewords a "sends nothing" or "asked the network for nothing" assertion in a check that imports `scripts/settle.ts` |
