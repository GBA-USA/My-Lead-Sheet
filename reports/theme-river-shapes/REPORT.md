## HANDOFF
GOAL: River gradient surfaces, panels and tiles in stage and day; accessibility themes take the shapes and keep today's colours.
DECIDED: Terry card t1381s6568 (Dec 7 4:33 PM ET), Fable defaults. Opus high. A4, lane A (CaptainAwesome), after A3 merges; beside B4. Card 1: navy #06142C labels on every gradient. Card 4: accessibility themes keep colours. Steppers stay 48 px.
REJECTED: 34 px steppers; white labels; gradients on other accent fills; gradients in cb-rg, cb-by, contrast; a `.step` shadow.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 3 (A4), 4.2-4.3.
NEEDS TERRY: none
Context budget: 200K

Self-check fix pass 1 of 1, judge round 3, 2026-12-08: the three round-3 P2s are fixed. The song-search results box keeps divided rows instead of River tiles (src/song-search.css). New check:theme-river R15 reads every song row in every context against its real backdrop. Red on 89a31ce (30 FAIL), green after (exit 0). Commits 04e9db2 (verdict), 2b82bef (R15), 8b1b773 (fix). Not pushed.

# Self-check fix pass 1 of 1, judge round 3 (2026-12-08)

`tool-logs\` in this section means C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-theme-river-shapes-self-fix1_20261208-065302\tool-logs. FIX-PROOF.txt item 5 has the full account.

| Commit | What |
|---|---|
| 04e9db2 | VERIFY.md: the judge's round-3 verdict, as the runner wrote it, unedited (it was in the tree at start) |
| 2b82bef | check:theme-river R15, plus the NEW_TOKENS space nit. Product code unchanged. Red on head. |
| 8b1b773 | src/song-search.css: inside `.song-search-results` a result is a full-width divided row (no fill, `--row-rule` under each row but the last). Plus the screenshot probe `search-results-shot.ts`. |
| (last) | This section, FIX-PROOF item 5, EDGE-CASES-row.md |

| Finding | Case (2b82bef) | Red before | Fix (8b1b773) | Green after |
|---|---|---|---|---|
| P2 results run together, src/lists.css:25 | R15: every visible `.song-row`, against the `.app` ground with painted ancestors composited over it. A tile's fill must stand off that backdrop, or it needs a full 3:1 edge. | 24 FAIL (stage, day, cb-rg, cb-by x 6 widths): "tile rgb(20, 37, 66) on rgb(20, 37, 66) (ul.song-search-results), border 0/0/0/0" | Results are divided rows inside their box again | 90 R15 ok |
| P2 last contrast result open, src/lists.css:26 | R15, same: a tile that blends into its backdrop needs all four edges | 6 FAIL (contrast x 6 widths): "search results button (last): tile rgb(0, 0, 0) on rgb(0, 0, 0), border 2/2/0/2" | Same. The last row has no tile edge to lose; the box's own edge closes it | ok, "divided row in ul.song-search-results that reads apart" |
| P2 R12 too narrow, scripts/check-theme-river.ts:508 | R15 covers My Songs, search groups (real, by typing in the search box), Setlists, a missing-song `div.song-row`, the results box and the bands tab (probes copying the TSX markup, since they need an account or a broken setlist), 5 themes x 6 widths | the 30 FAILs above. These are the first lines that can turn red on either bug. | n/a | 90 ok, each sweep asserts every listed context had rows |

Screenshots at 360 (stage, day, contrast): %TEMP%\river-fix1\search-results-*-360.png. Divided results in a box that stands apart from the River tiles below. I looked at all three.

Nits this pass:
- NEW_TOKENS space: fixed (2b82bef).
- EDGE-CASES rows now also sit at reports/theme-river-shapes/EDGE-CASES-row.md (this folder, EC-next to EC-next+5). EC-next+5 is new and was appended to cooks\reports\EDGE-CASES-rows-theme-river-shapes.md too.
- `.live-nav` solid `--bg` on Live pages: not changed. It is a bottom bar with a `--divider` top rule. The stage wash ends on `--bg` (#081A38), so there is no step in stage. Day ends 6 units off, under the rule. R14 does not cover Live, and widening it is a new brief.
- Day shadows, CI not run (no push), check:chords font race, `.step:disabled` opacity: as before (see "Nits (P3)" below).
- The round-2 "tool-logs61208" typo is no longer in either REPORT.md (grep finds nothing).
- pstack poteto-mode: the Skill tool does not list it, so this pass followed the brief directly.

Lessons this pass: setlist-builder, `q: [setlist-builder] exit=0` (tool-logs\20261208-070006-198820-setlist-builder.log), before the paperwork commit and inside the full verify. weakened-check: the diff removes only three lines (header widths line, NEW_TOKENS, pass message); R1 to R14 are otherwise unchanged. paperwork: FIX-PROOF item 5 and EC-next+5. cap-after-build: the fix was committed before the proof runs. state-machine: R13 unchanged and green. No path-jail block.

Corrective retry 2 (t730u), 2026-12-08: CI Deep verify at 6a1d09b failed only check:lyric-edit L1 ("a 30 px vertical swipe did not scroll the sheet (0 -> 0)"). It reproduces at the same rate on the base, without this branch's CSS, so it is a check timing flake on a loaded box, not this branch. No product code changed. Nothing is waiting on Terry for this branch, but see "Retry 2" below for a proposed follow-up in check:lyric-edit (a file this brief does not own).

# Retry 2: check:lyric-edit on CI (2026-12-08)

Full account in FIX-PROOF.txt item 4. In short:
- CI run 48045286087, shard 4: lyric-edit was the one failing check. Its only red line was L1's swipe line, and the other 24 cases were ok.
- Probe `l1-swipe-probe.ts` (this folder) runs L1's exact swipe 30 times. Tallies are in `l1-swipe-tally.txt`. At CPU throttle 6: head 10/30 zero, base 7c0fd54 10/30 zero. Unthrottled: head 0/30, base 1/30. Same hit element and maxScroll (803) on both trees.
- The real check at head, locally: exit 0 twice, L1 ok.
- Not fixed, by design of the retry brief. The only levers are re-timing or re-sizing L1's swipe (a check this brief does not own, and the weakened-check rule forbids it) or changing sheet scrolling (out of A4's scope). The brief says to stop and say why, so I did.
- The pstack poteto-mode skill could not be loaded: the Skill tool refuses it as user-invoke only. This pass followed the brief directly.
- Tree: VERIFY.md (the judge's round-2 verdict, as the runner wrote it, unedited) is committed in its own commit so the tree is clean. Its three P2s are outside this retry's "fix ONLY" scope and are not addressed.
- The scratch base worktree under %TEMP% was removed. node_modules was linked by junction and unlinked first. No path-jail block.

# REPORT theme-river-shapes (A4), self-fix pass 1, 2026-12-08

Branch `cook/theme-river-shapes`, base 7c0fd54. Not pushed. The build report for the first pass is
C:\Users\guard\cooks\reports\theme-river-shapes\REPORT.md (commits fa366ef, 6f4d189, afb051c; the
check:chords font-settle race analysis is there). This file covers the fix pass.

| Commit | What |
|---|---|
| a33c6cc | check:theme-river: R12 tile edge where the fill blends in, R14 screen seam, six layout widths. Product code unchanged. Red on head. |
| 42da023 | src/lists.css `.song-row` border `var(--control-border)`; src/song-controls.css `.song-chrome-bar` paints `--bg-wash` sized to the app. |
| (last) | This REPORT and FIX-PROOF.txt. |

`tool-logs\` means C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-theme-river-shapes-self-fix1_20261208-042320\tool-logs.

## Findings and what happened

| Finding | Case added (a33c6cc) | Red before | Fix (42da023) | Green after |
|---|---|---|---|---|
| P2 contrast tiles black on black, src/lists.css:26 | R12 reads `a.song-row` on My Songs and Setlists. Where the fill equals the ground, four borders of 1 px or more at 3:1 are required. Elsewhere all four borders must be 0. | 12 FAIL: contrast, both pages, six widths, "border 0/0/0/0" | `border: var(--control-border)`: `2px solid #fff` in contrast, `0` elsewhere | "border 2/2/2/2 px rgb(255, 255, 255) at 21.00:1", 60 R12 ok |
| P2 seam under `.song-chrome-bar`, src/base.css:83 | R14 compares a screenshot column at x = 3 with the same column while everything in `.app` is hidden | 12 FAIL: stage and day song page, six widths. Stage @360 "rgb(8, 26, 56) over rgb(8, 37, 57)", bar ends y=296, the judge's pixels | `background-image: var(--bg-wash)`, `background-size: 100% 100dvh` over the opaque `--bg` | 60 R14 ok, "every pixel equal" |
| P2 widths, scripts/check-theme-river.ts:443 | R9, R10, R11, R12, R14 loop over 360, 390, 768, 1024, 1280, 1440. R12 adds a tile inset of 12 px per side within its list, and no overrun past the screen. | Shown by the 12 contrast FAILs at every width. Geometry held at 768 to 1440 (inset 12.0/12.0). | none needed beyond the two above | R9 12, R10 1 (six widths), R11 18, R12 60, R14 60 ok |

Measured, not inferred: R14 also goes red when the fix is half right. A mutation that deletes the two
`background-size` lines (wash sized to the bar) gives 12 FAIL, exit 1, "rgb(7, 48, 58) over rgb(8, 34, 57)"
(tool-logs\20261208-043007-195484-river-mut-size.log). Restored with `git checkout`.

R9 change, stated plainly: `.song-chrome-bar` may now paint a wash, but only with the same
background-image as `.app` (a new "a wash that is not the page's" failure). Its labels are still
measured at 4.5:1 for text and dim text, and the page wash must still sit on `div.app` itself. Any other
gradient is still a stray. R14 shows the pixels are the page's.

## Nits (P3)

- Day tile and panel shadows: not added. The brief scopes this pass to "song tiles" and the "24 px panel edge". A shadow belongs in a spec change, not a self-fix. Tiles read on the wash at 360 per the judge (songs-day-360.png).
- "Green on CI": CI has not run. The brief forbids pushing. All runs here are local Windows runs.
- check:chords Fire Away @320px: pre-existing font-settle race, red at base under load. See the first-pass report and EDGE-CASES row EC-next+1. This pass changes no `.sheet` rule.
- `.step:disabled` opacity 0.35: pre-existing, not measured by R9. Left for a follow-up. It is a disabled control, which WCAG exempts from the contrast floor.

## Checks run (all through q)

| Command | Exit | Log (tool-logs\) |
|---|---|---|
| npm run check:theme-river at a33c6cc (cases added, CSS unfixed) | 1, 24 FAIL (12 R12 + 12 R14), 151 ok | 20261208-042740-195381-river-before.log |
| npm run check:theme-river after the CSS fix | 0, 175 ok, 0 FAIL | 20261208-042851-195428-river-after.log |
| npm run check:theme-river, background-size mutation | 1, 12 FAIL (R14) | 20261208-043007-195484-river-mut-size.log |
| npm run verify -- (16 checks: check:setlist-builder, check:list-rows, check:chords, check:one-copy, check:portable, check:ux-layout-fix, check:ux-collapse-everywhere, check:song-text-size, check:gig-corners, check:search, check:song-search, check:routes, check:view-pill, check:version-pill, check:ux-shell-settings, check:theme-river), after 42da023, one attempt each | 0. Build and all 16 exit 0 (q: [verify-subset] exit=0) | 20261208-043119-195529-verify-subset.log; per-check exit and time in verify-subset-summary.tsv (this folder) |

## Rules and lessons

- ci:check:setlist-builder: run through q before the commit of this paperwork. See the subset row above.
- weakened-check: no case removed, skipped or re-timed. R1 to R8 and R13 are unchanged. R10 keeps 360 and 390 and gains four widths. R12 keeps every non-contrast expectation and tightens "bottom border 0" to "all four borders 0". FIX-PROOF says what changed and why.
- paperwork: FIX-PROOF.txt is in this folder. Three proposed EDGE-CASES rows (EC-next+2 contrast fill equals ground, EC-next+3 opaque bar over a wash, EC-next+4 phone-only layout asserts) were appended to C:\Users\guard\cooks\reports\EDGE-CASES-rows-theme-river-shapes.md, because EDGE-CASES.md itself is outside the path jail.
- cap-after-build: the fix was committed (42da023) before the proof runs.
- state-machine: R13's transition cases are unchanged and green.
- Tree: VERIFY.md at the worktree root carries the judge's verdict as the runner wrote it. I left it uncommitted and unedited. Everything else is committed.
- No push, merge or deploy. Live, main and Brian's repo untouched. No write was blocked by the path-jail hook.
- poteto-mode principles applied: Laziness Protocol (two CSS declarations, no new tokens or selectors), Prove It Works (R14 reads screen pixels, not computed style), Test Behavior (the tile case asks "is there a visible edge", not "is the border 2px").

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| contrast tiles have an edge | check:theme-river R12, My Songs and Setlists, six widths -> tool-logs\...river-before.log (red), ...river-after.log (green) | PASS after, exit 0. Before: exit 1, 12 FAIL |
| no seam over the wash | check:theme-river R14, screenshot column vs bare backdrop, 2 pages x 5 themes x 6 widths -> same logs, plus ...river-mut-size.log | PASS after, 60 ok. Before: 12 FAIL. Mutation: 12 FAIL |
| layout at tablet and desktop | R9 to R12 and R14 at 360, 390, 768, 1024, 1280, 1440 -> ...river-after.log | PASS, 151 width-looped lines ok |
| neighbouring checks | verify subset: check:setlist-builder (lesson), list-rows, chords, one-copy, portable, ux-layout-fix, ux-collapse-everywhere, song-text-size, gig-corners, search, song-search, routes, view-pill, version-pill, ux-shell-settings, theme-river -> tool-logs\20261208-043119-195529-verify-subset.log | PASS locally, exit 0 each, first attempt. CI not run (no push). |
| retry 2: CI check:lyric-edit L1 | probe l1-swipe-probe.ts, 30 trials per run, head vs base -> l1-swipe-tally.txt; run folder My-Lead-Sheet_theme-river-shapes_20261208-061540\tool-logs\...l1n-{head,base}-r{1,6}.log | Not caused by this branch: throttled, 10/30 zero on head and 10/30 on base. Not fixed (outside the owned files, and the fix would re-time a check). |
| retry 2: rerun, same run folder | build exit=0; check:lyric-edit exit=0 (L1 ok); check:theme-river exit=0; check:ux-theme-sweep exit=0; check:p4-pins exit=0; check:list-rows exit=0; check:chords exit=0; check:setlist-builder exit=0 -> 20261208-0625..0637 r2-*.log | PASS locally, first attempt each. `npm run lint`: no such script (exit 1, "Missing script"), so there is no lint gate. |
