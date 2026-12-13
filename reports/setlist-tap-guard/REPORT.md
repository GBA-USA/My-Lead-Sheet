## HANDOFF
GOAL: A fast second or third tap on Save setlist, Add songs or Create never opens Delete setlist, Yes delete or Share.
DECIDED: Neon writer (agy gemini-4-neon-high; Terry t1734u, Dec 13 2:03 AM ET). The Opus judge reviews; Opus takes over after 2 Neon failures. This cook runs in the agy sandbox: no Bash outside it, npm run only, no network tools. Add only new checks; never edit an existing check (if one goes red, write REPIN-NEEDED <check>:<line> <reason> in REPORT.md and stop). Fix by layout and state: after a view change in the builder dialog, the control under the finger is harmless. Delete setlist keeps its two-step ask. Test double and triple taps 60 to 250 ms apart.
REJECTED: a timer delay as the whole fix; removing the delete ask; any storage or Worker change.
Ruled out: src/hold-menu.tsx and src/library-lists.tsx (another cook's files).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D6 (Muse M#2), re-read at your start head (origin/mls-int-20261113, d992d80 on Dec 13): src/setlist-builder.tsx (Save in the name form ~:670-677; add commit ~:513-535 then view songs; delete ask ~:759-780; Delete setlist button ~:910-921), src/setlist-builder.css:294-315.
NEEDS TERRY: none.
STATUS (self-fix pass 1, Opus, Dec 13 2026): both self-verify P2 findings closed. Commits: 3e0a66c tests first, 36c70d0 Neon writer, d158c58 case 6 (test only), then the fix commit removing the dead deletingRef guard plus this paperwork. EDGE-CASES row EC-158 in reports/setlist-tap-guard/EDGE-CASES-row.md (pending paste). Bite proofs rerun with `bash reports/setlist-tap-guard/mutate.sh all`.

# setlist-tap-guard

## What changed for the player
Tap Save setlist two or three times fast: one setlist is made, the builder opens on it, and the
extra taps land on nothing harmful. Save now sits in the same footer slot that + Add songs takes
in the songs view, and Delete setlist moved to its own row at the far right, so it is never under
the finger after Save. Delete setlist still asks, and only Yes, delete deletes.

## Files
- src/setlist-builder.tsx: Save wrapped in the footer row; songs footer split into a main row
  (+ Add songs, Share with a band, Show code) and an end row (Delete setlist / built-in note);
  `creatingRef` stops a same-tick second Save; `addingRef` is cleared on every way into the
  picker, not after a successful Add.
- src/setlist-builder.css: `.setlist-builder-songs-footer`, `-footer-main`, `-footer-end`, and
  `justify-content: space-between` on the delete ask, so Keep and Yes, delete sit apart.
- scripts/check-setlist-tap-guard.ts (new, 6 cases), package.json (+1 line).

## Self-fix pass 1
Finding 1, P2 paperwork: this folder did not exist. Now: HANDOFF first, red-by-name table for
commit 1, a bite-proof row per case, EVIDENCE table last, plus FIX-PROOF.txt and EDGE-CASES-row.md.

Finding 2, P2, src/setlist-builder.tsx:573, deletingRef had no test.
- Reproduced: d158c58 adds case 6, "real delete: synchronous double Yes, delete removes one
  setlist with no error". It clicks Yes, delete twice in one task, watches for any
  `.setlist-builder .account-error`, and asserts one setlist gone, its sibling kept, no dialog.
- Head d158c58 with the guard: 6/6 ok, exit=0. Same tree with the guard removed: 6/6 ok, exit=0.
  The finding was right: nothing depends on the guard.
- Why (from reading, consistent with both runs): React re-renders only after both clicks. The
  second `confirmDelete` calls `removeOwnSetlist` on an id already gone, which returns false
  before any write, and its `setError` lands in a builder that `onClose` is unmounting
  (library-lists.tsx:1135 and gig-setlist-pick.tsx:330 both mount it conditionally).
- Fix: removed `deletingRef` (declaration, the check, and its 7 resets). `confirmDelete` is the
  base 34742ca text again. Case 6 stays as the pin for a double Yes, delete; its own red is M6.

## DEVIATIONS
- The finding asked for a test of the guard. The guard covered no reachable state, so I deleted it
  and kept the test as a behaviour pin, rather than test dead code.
- pstack:poteto-mode loaded this time (typed by the runner as a slash command); no refusal.

## Commit 1 red by name (3e0a66c, tests before the fix)
Log 20261213-062956-275930-commit1-3e0a66c.log, exit=1, 3 FAIL:

| Case | At 3e0a66c | First failing assert |
|---|---|---|
| happy: Save makes one setlist and Add adds picked songs once | ok (regression guard) | none |
| double and triple tap (signed out, all widths, light and dark) | FAIL | signed-out 360x780 day Save x2 (60ms): delete ask never opened |
| double and triple tap: synchronous double Save creates one setlist | FAIL | synchronous double-click on Save creates strictly 1 setlist |
| double and triple tap (signed in, all widths, light and dark) | FAIL | signed-in 360x780 day Save x2 (60ms): delete ask never opened |
| real delete: Delete setlist then Yes, delete removes the setlist | ok (regression guard) | none |

Case 6 did not exist at 3e0a66c; its red is M6 below.

## Bite proof (mutate.sh, one mutation per case, at the fix commit)
PENDING: filled in from the mutate-M* logs after the proof run.

## Nits from self-verify
- P3 Save gaps 60 and 250 ms run only at 360 and 1280 day; other screens run 80 ms. Kept: the
  brief asks for 80 ms at every width.
- P3 commitAdd no longer clears addingRef after a successful Add; every way into the picker
  clears it. Measured by M4 below.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| fast taps never reach Delete or Share | check:setlist-tap-guard "double and triple tap" (all widths) | UNPROVEN (pending fix-commit runs) | |
| delete still works | check:setlist-tap-guard "real delete" | UNPROVEN (pending fix-commit runs) | |
