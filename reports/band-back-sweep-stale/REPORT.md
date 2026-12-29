# band-back-sweep-stale

**Goal:** a test-only fix of every check left stale by band-back-sweep.

**Result:** three stale Back taps are fixed, in `check:band-page-setlists`, `check:hold-my-songs` and `check:phone-layout`. All three exit 0, and each fails when Back goes to the wrong page.

**Still red:** `check:hold-members`, 7 cases. The test is right. The sweep's Escape handler at `src/band-page.tsx:58` can close a member's menu and also move the page to Setlists on one key press. It needs a source fix before the branch merges.

**Fails on some runs:** `check:band-members-menu`. One cause is a timing fault in the test that is older than the sweep. The other is probably the same Escape bug.

No `src/` edits, push, merge or deploy. Full tables, commands, exit codes and logs: [STALE-CHECKS.md](../band-back-sweep/STALE-CHECKS.md).

pstack: `/pstack:poteto-mode` 0.15.46 loaded, Claude Code adapter read, no subagents.
Preview address: https://my-lead-sheet-preview.pages.dev. This branch is not deployed there.
