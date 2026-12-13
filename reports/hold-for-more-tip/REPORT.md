## HANDOFF
GOAL: One plain "Hold for more" tip, shown once for the whole app, the first time a player sees a list with a hold menu.
DECIDED: Opus high (hard gate: privacy text for the new stored key). Brian Dec 8 (once per device, m_mxexhdxu2e4148a6a7). After hold-band-songs-rows, hold-my-songs-rows, hold-members-rows.
REJECTED: one tip per list; a modal that blocks the list; server or account storage; backing up the flag.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE (8f233d3, Dec 11; re-read at your start head): src/storage.ts:36 readRaw, :45 writeRaw; src/data-kinds.ts:13 DATA_KINDS (the privacy page is built from it); src/backup-keys.ts:7-16; scripts/chrome.ts:121 openSite; scripts/headless.ts:158; scripts/check-privacy.ts:116-117 (scans only files naming localStorage).
NEEDS TERRY: none
Ruled out: edits to any existing check file.
Decisions locked (planning grill): hold menus come last; plain solid surfaces.
Context budget: 200K
Changes: adds the stored flag `leadSheetsSeenHoldTip` (export const HOLD_TIP_KEY in src/data-kinds.ts so scripts/chrome.ts imports it; scripts cannot import .tsx; `Seen` keeps check:settings-panel:553 green) and the tip line; no existing selector or text moves.

# hold-for-more-tip report (PR #236, Dec 13 2026, laptop fix round, Opus 5.5)

The PR adds one "Hold for more" tip above My Songs and Setlists. A phone shows it once. It goes away on its close button or when the first hold menu opens, for every account on that phone. The flag `leadSheetsSeenHoldTip` is listed on the privacy page and is never backed up.

The cook did not write this report. The laptop verify at 6d308dc failed for two reasons. The empty-state gate had no test (finding 1), and this file was missing (finding 2). This fix round closes both. The sections below rebuild the record from runs made in this session.

## Fix round 1 (laptop verify FAIL at 6d308dc)

### Finding 1: the empty-state gate had no test

New case in `scripts/check-hold-tip.ts`: "no tip on a list with no rows; one above search results". It runs on a phone that never saw the tip:

- My Songs search with no match ("Nothing matches"): no tip.
- My Songs search for "Fire Away": one tip, above the first search group, with its words and a 44 px close button.
- Setlists search with no match ("No setlists match."): no tip.
- Setlists with the search cleared: the tip is back, since a list with no rows does not put it away.
- Nothing was written to the flag.

Red, then green. At 6d308dc the product was already right, so the case passes there. The red runs use the mutants the finding names. Each was rebuilt from source, because the check builds its own copy through `scripts/build-cache.ts`.

| Tree | Case result | Log (tool-logs/) |
|---|---|---|
| 6d308dc + M1: line 222 is `{true ? <HoldTip /> : null}` | exit=1, `FAIL ... a My Songs search with no match shows no tip` | 20261213-025309-1203-case-m1.log |
| 6d308dc + M2: Setlists `<HoldTip />` moved out of its non-empty branch | exit=1, `FAIL ... a Setlists search with no match shows no tip` | 20261213-025557-779-case-m2b.log |
| 6d308dc, unchanged | exit=0, `ok` | 20261213-025151-1798-case-head2.log |
| fix + M3: HoldTip without `rows === 0` | exit=1, `FAIL ... a My Songs search with no match shows no tip` | 20261213-030054-880-case-m3.log |
| fix | exit=0, all 10 cases `ok` (3 runs) | 20261213-025849-880, 20261213-030208-952, 20261213-030803-360 (hold-tip-fix1..3) |

One part of the suggested case was not added: a Setlists or My Songs list that is empty with no search. Seed setlists and songs merge back on every read (`src/storage.ts` mergeSeed), so a real empty list needs the seeds deleted through hold menus, and a hold menu puts the tip away. `check:setlist-builder` mounts an empty SetlistList in its own harness for that state. Here, a search with no match gives each list the same zero-rows state. The structural change below makes "no rows" one rule inside HoldTip, so the zero-rows search cases cover the plain empty list as well.

### Make it impossible: the rule moved into HoldTip

`HoldTip` takes a required `rows: number` and renders nothing when it is 0 (`src/hold-menu.tsx`). Each mount passes its row count: `rows={searching ? groups.length : songs.length}` on My Songs and `rows={shown.length}` on Setlists (`src/library-lists.tsx`). The Setlists mount moved above its ternary, and the `<>` wrapper the PR added is gone, so that block is back to its pre-PR shape. That also clears the P3 indent nit. The DOM is the same: the tip still sits inside `.setlists-mine`, above `.setlists`.

- A bare `<HoldTip />` mount fails tsc: `error TS2741: Property 'rows' is missing` (20261213-025728-789-tsc-bare-mount.log, exit=2).
- HoldTip ignoring `rows` fails tsc: `error TS6133: 'rows' is declared but its value is never read` (20261213-030026-852-build-m3.log, exit=2).
- `npm run build` at the fix: exit=0 (20261213-030127-913-build-fix2.log).
- Prettier check of `scripts/check-hold-tip.ts` and `src/hold-menu.tsx`: exit=0.

### Finding 2: this report

This file. FIX-PROOF.txt sits next to it, uncommitted, because git does not track it on this branch.

## Tests (commit 1 is red by name)

Commit 1 (e447481) adds `scripts/check-hold-tip.ts` before any product code. I ran it again this session in a temp worktree at e447481. Result: exit=1, and all 9 cases fail by name. The import does not crash, because the check reads HOLD_TIP_KEY through the namespace (20261213-030645-446-commit1-red2.log):

- FAIL the flag is not a backup key: src/data-kinds.ts exports HOLD_TIP_KEY = leadSheetsSeenHoldTip
- FAIL privacy page describes the key: a DATA_KINDS row for leadSheetsSeenHoldTip
- FAIL tip shows once, gone after reload: timed out waiting for the tip on My Songs
- FAIL first hold menu hides the tip: timed out waiting for the tip on My Songs
- FAIL a refused write does not loop: timed out waiting for the tip on My Songs
- FAIL the tip fits every screen, light and dark, touch and mouse: the tip on #/songs 360 px stage
- FAIL second list and second account show no tip: timed out waiting for the tip on My Songs
- FAIL Band Songs and Members show no tip; their hold menu puts it away too: Dana joins Porch Band (signed-out)
- FAIL the helper seed hides the tip from every other check: openSite seeds the flag

"Green 3 runs": the three full runs at the fix above, 10 of 10 cases `ok` each time. The verify session ran the 9 PR cases green once at 6d308dc.

## Notes

- Rule flips: none. No existing check was edited or re-pinned.
- Seed-safe row: not re-run on this laptop. The fix round runs only the named checks, and this fix does not touch the seed (`scripts/chrome.ts`, `scripts/headless.ts`). CI Deep verify run 49080700666 ran check:settings-panel, check:list-rows and check:phone-layout green at 6d308dc (152/152). This fix changes only where HoldTip decides to render nothing, and the seed keeps every other check's tip hidden anyway.
- The P3 nits from the verify (no `storage` event listener, the "EC-29" citation, inline styles, close-mark contrast, 1440 px, a second CDP target) are not fixed here. They are left for the batch-end pass.

## Evidence

| Objective | One proof | Result at the fix |
|---|---|---|
| shown once | check:hold-tip "tip shows once, gone after reload" | ok (3 runs) |
| hold dismisses | check:hold-tip "first hold menu hides the tip" | ok (3 runs) |
| whole app | check:hold-tip "second list and second account show no tip" | ok (3 runs) |
| privacy | check:hold-tip "privacy page describes the key" | ok (3 runs) |
| seed safe | check:settings-panel, check:list-rows, check:phone-layout exit 0 | green in CI Deep verify 49080700666 at 6d308dc; not re-run here |
| no tip with no rows (fix round 1) | check:hold-tip "no tip on a list with no rows; one above search results" | ok (3 runs); red on M1, M2, M3 |
