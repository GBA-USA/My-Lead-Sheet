# band-back-sweep-stale

**Goal:** a test-only fix of every check left stale by band-back-sweep.

**Result:** three stale Back taps are fixed, in `check:band-page-setlists`, `check:hold-my-songs` and `check:phone-layout`. All three exit 0, and each fails when Back goes to the wrong page.

**Fixed since:** `check:hold-members` was red on 7 cases, from the sweep's Escape handler in `src/band-page.tsx`. A source fix now makes it exit 0, unedited. See [ESCAPE-FIX.md](../band-back-sweep/ESCAPE-FIX.md).

**Fails on some runs:** `check:band-members-menu`. One cause is a timing fault in the test that is older than the sweep. The other was probably the same Escape bug. After the fix it exited 1 once, on the timing case only, and 0 once.

The stale-check work made no `src/` edits. The Escape fix edits `src/band-page.tsx` and `src/route.ts`. No push, merge or deploy. Full stale-check tables, commands, exit codes and logs: [STALE-CHECKS.md](../band-back-sweep/STALE-CHECKS.md).

pstack: `/pstack:poteto-mode` 0.15.46 loaded, Claude Code adapter read, no subagents.
Preview address: https://my-lead-sheet-preview.pages.dev. This branch is not deployed there.
