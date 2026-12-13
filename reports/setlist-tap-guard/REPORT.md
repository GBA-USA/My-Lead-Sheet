## HANDOFF
GOAL: A fast second or third tap on Save setlist, Add songs or Create never opens Delete setlist, Yes delete or Share.
DECIDED: Neon writer (agy gemini-4-neon-high; Terry t1734u, Dec 13 2:03 AM ET). The Opus judge reviews; Opus takes over after 2 Neon failures. This cook runs in the agy sandbox: no Bash outside it, npm run only, no network tools. Add only new checks; never edit an existing check (if one goes red, write REPIN-NEEDED <check>:<line> <reason> in REPORT.md and stop). Fix by layout and state: after a view change in the builder dialog, the control under the finger is harmless. Delete setlist keeps its two-step ask. Test double and triple taps 60 to 250 ms apart.
REJECTED: a timer delay as the whole fix; removing the delete ask; any storage or Worker change.
Ruled out: src/hold-menu.tsx and src/library-lists.tsx (another cook's files).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D6 (Muse M#2), re-read at your start head (origin/mls-int-20261113, d992d80 on Dec 13): src/setlist-builder.tsx (Save in the name form ~:670-677; add commit ~:513-535 then view songs; delete ask ~:759-780; Delete setlist button ~:910-921), src/setlist-builder.css:294-315.
NEEDS TERRY: none.
STATUS (self-fix pass 1, Opus, Dec 13 2026): both self-verify P2 findings closed. Commits: 3e0a66c tests first, 36c70d0 Neon writer, d158c58 case 6 (test only), af9628d removes the dead deletingRef guard plus this paperwork, caefbf2 mutate.sh CRLF fix, then one commit restoring commitAdd's addingRef resets (P3 nit, base text). EDGE-CASES row EC-158 in reports/setlist-tap-guard/EDGE-CASES-row.md (pending paste). Bite proofs rerun with `bash reports/setlist-tap-guard/mutate.sh all`.
STATUS (self-fix round 2, Opus, Dec 13 2026): the P2 state-machine finding (creatingRef failure-path reset untested) is closed by case 7, test only; its red is M7. No src change.

# setlist-tap-guard

## What changed for the player
Tap Save setlist two or three times fast: one setlist is made, the builder opens on it, and the
extra taps land on nothing harmful. Save sits at the left of the name form's one-row footer. The
songs view footer is now two rows: + Add songs, Share with a band and Show code on top, and
Delete setlist alone at the right of the lower row. Save's spot maps to the empty left of that
lower row, so nothing is under the finger after Save. Delete setlist still asks, and only Yes,
delete deletes. If the phone is full, Save shows the save-failed words and a later Save works.

## Files
- src/setlist-builder.tsx: Save wrapped in the footer row; songs footer split into a main row
  (+ Add songs, Share with a band, Show code) and an end row (Delete setlist / built-in note);
  `creatingRef` stops a same-tick second Save. `commitAdd` and its `addingRef` guard are the
  base text.
- src/setlist-builder.css: `.setlist-builder-songs-footer`, `-footer-main`, `-footer-end`, and
  `justify-content: space-between` on the delete ask, so Keep and Yes, delete sit apart.
- scripts/check-setlist-tap-guard.ts (new, 7 cases), package.json (+1 line).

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

## Self-fix round 2
Finding P2, CLASS=state-machine, src/setlist-builder.tsx:418: the `creatingRef.current = false;`
reset on the failed-write path had no case. Without it, a Save refused by a full phone leaves the
ref set, and every later Save does nothing until the sheet is closed and reopened.
- Reproduced: case 7, "full phone: a refused Save shows the words and the next Save makes one
  setlist". It makes `setItem` throw for leadSheetsLibraryV2, taps Save at its measured box, waits
  for the alert, asserts the exact save-failed words and that no setlist exists, restores
  `setItem`, taps Save again, and asserts the builder opens on the setlist, exactly 1 exists and
  the alert is gone.
- The head code was already right, so the case is green at head and its fail-before is M7
  (mutate.sh drops the reset at :418). A test-only fix reads holds=False in the FIX-PROOF harness
  by design.
- No src change. The reset stays: it handles a legitimate state (a refused write).

Nits from round 2:
- P3 REPORT wording at "What changed": fixed above (two-row footer, Save's spot is the empty left
  of the lower row).
- P3 gig-setlist-pick mount and its New setlist button not swept: not taken, and left open.
  - Footer half: that mount renders the same `SetlistBuilder` and footer code, and only Show code
    is absent (no `onShowCode`). This is from reading. No case lays that footer out.
  - Button half: a double tap on that mount's "+ New setlist" button (src/gig-setlist-pick.tsx:327)
    was not checked. That file is not in this brief's owned files, and no case drives it. What a
    fast second tap there does is unknown. It is left open for a cook that owns gig-setlist-pick.
- P3 Save gaps 60 and 250 ms only at 360/1280 day: kept, as in round 1 (the brief allows it).
- P3 the built-in note's footer-end row is never laid out: not taken. Built-in setlists show a
  note in place of Delete setlist, so no destructive control sits there; the row keeps its
  min-height 44 from the same `.setlist-builder-footer-end` rule that lays out the Delete setlist row
  the sweep taps.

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

Cases 6 and 7 did not exist at 3e0a66c. Case 6's red is M6 below, and case 7's red is M7.

## Bite proof (mutate.sh, one mutation per case; M1 to M6 run at caefbf2, M7 run at 52462c0)
Every "6/6" count in this report (Self-fix pass 1, this table and the EVIDENCE rows) is a round 1 run, before case 7 existed. The 7/7
run at 52462c0 (tool-logs/20261213-085044-289447-head-52462c0.log) re-covers cases 1-6 on the
current src and scripts.

`bash reports/setlist-tap-guard/mutate.sh all` builds each mutant in its own scratch worktree under
%TEMP% and removes it afterwards. M1 to M6 logs are tool-logs/20261213-06*-mutate-M<n>.log in the
round 1 run folder. The M7 log is 20261213-085245-289553-mutate-M7.log in the round 2 run folder.

| Mutation | What it breaks | Case it must turn red | Result (exit) |
|---|---|---|---|
| M1 | handleCreate makes two setlists | happy | FAIL "Save creates exactly 1 setlist ... (got 2)" (also cases 2-6), exit=1 |
| M2 | `.setlist-builder-footer-end` display: contents, so Delete setlist rejoins the button row | double and triple tap, signed out and signed in | both FAIL "360x780 day Save x2 (60ms): delete ask never opened"; cases 1, 3, 5, 6 ok, exit=1 |
| M3 | drop `if (creatingRef.current) return;` | synchronous double Save | only case 3 FAIL "synchronous double-click on Save creates strictly 1 setlist", exit=1 |
| M5 | Delete setlist deletes at once, no ask | real delete | FAIL "timed out waiting for day: delete ask opens" (also 2, 4, 6), exit=1 |
| M6 | Yes, delete deletes but reports saveFailed | synchronous double Yes, delete | only case 6 FAIL "double Yes, delete shows no error (got [\"This phone couldn't save the setlist. ...\"])", exit=1 |
| M7 (round 2) | drop `creatingRef.current = false;` on the failed-write path | full phone | only case 7 FAIL "timed out waiting for Save after room frees opens the new setlist"; cases 1-6 ok, exit=1 |
| M4 (neutrality, at caefbf2 it put the reset back) | addingRef reset after a successful Add | none expected | 6/6 ok, exit=0 |

M4 is what decided the P3 nit: putting the reset back changes nothing a case or a player can see
(a same-tick second Add rewrites the same refs). So fix pass 1 restores both resets and
`commitAdd` is the base 34742ca text again, with no hidden state left. In the script, M4 now drops
the reset again, the state before this pass, and is expected to stay green.

## Nits from self-verify
- P3 Save gaps 60 and 250 ms run only at 360 and 1280 day; other screens run 80 ms. Kept: the
  brief asks for 80 ms at every width.
- P3 commitAdd's success paths no longer cleared addingRef. Fixed: both resets restored (see M4);
  `commitAdd` matches base byte for byte (diff of the function against 34742ca is empty).

## Other checks
- check:setlist-builder at caefbf2: exit=0 (tool-logs/20261213-064030-277900-setlist-builder-caefbf2.log); at ce48192: exit=0.
- mutate.sh's first M4 rerun exited 2 in setup: `git worktree remove` had left each scratch folder
  holding its node_modules junction. The script now drops the junction (cmd rmdir, the target is
  untouched) before removing the worktree; the eight leftover folders were cleared the same way.
- No existing check edited: package.json +1 line, the only new script is check-setlist-tap-guard.ts.
- No storage, Worker or SQL change. Full `npm run verify` not run (runner rule; CI Deep verify is the gate).

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| fast taps never reach Delete or Share | check:setlist-tap-guard "double and triple tap" (signed out and signed in, all widths, day and stage) + "synchronous double Save creates one setlist"; 3/3 runs green at caefbf2, red at 3e0a66c, red under M2/M3 | PASS | tool-logs/20261213-063403-276533-head-caefbf2-run1.log, -063621-277041-...-run2.log, -063822-277492-...-run3.log; 20261213-062956-275930-commit1-3e0a66c.log |
| delete still works | check:setlist-tap-guard "real delete" + "real delete: synchronous double Yes, delete removes one setlist with no error"; 3/3 green at caefbf2, red under M5/M6 | PASS | same three head logs; tool-logs/20261213-063930-277732-mutate-M5.log, 20261213-064024-277877-mutate-M6.log |
| final head (addingRef resets restored) still green | check:setlist-tap-guard at ce48192: 6/6 ok, exit=0; check:setlist-builder at ce48192: exit=0; M4 at ce48192 (reset dropped again): 6/6 ok, exit=0 | PASS | tool-logs/20261213-064403-278086-head-ce48192.log, 20261213-064604-278215-setlist-builder-ce48192.log, 20261213-065454-278690-mutate-M4.log |
| a refused Save does not block the next Save | check:setlist-tap-guard at 52462c0: 7/7 ok, exit=0; M7 at 52462c0: only case 7 FAIL, exit=1 | PASS | runs/My-Lead-Sheet_mlsb-ux-setlist-tap-guard-self-fix1-s2_20261213-084850/tool-logs/20261213-085044-289447-head-52462c0.log, 20261213-085245-289553-mutate-M7.log |
