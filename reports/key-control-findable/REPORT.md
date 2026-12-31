# Keep the leader's scroll speed after the lead moves (PR #370)

## HANDOFF
GOAL: After a hand-off or take-over, the former leader's sheet keeps scrolling at the speed the leader set, with #370 and #371 together.
STATE: Done on the laptop. H8 passes both ways, all named checks and the build exit 0, and the header is unchanged.
DECIDED: The line that names the key takes a second line on a phone only when one of the song's key names needs it. The compact header and both controls did not change.
CORRECTION: The last round's report said H8 was "not from this PR". That was wrong. A style rule from #370 is half of the cause.
NEEDS TERRY: none.
NEXT: The watcher pushes the branch and Deep verify runs. The cook pushed nothing, and H8 has not run on Linux with this fix.

## Root cause
The band kept the leader's speed all along. The band's scroll had a rate of 1.2 on the former leader's phone, on the base and on this branch alike. The chart had moved, and that changed how far the sheet scrolls in the same seconds.

1. A song opens at half pace until the line being sung reaches the middle of the sheet. Then the sheet goes to full pace. How soon that happens depends on where the chart starts and how tall the sheet is.
2. #370 kept a second line free under "Key, Time, Tempo" for every song in a live gig below 600 px (`min-height: 2.8em` in `src/live-key-control.css`). It was there so a shorter key name never pulls the chart up. Where one line was enough, the chart started 19 px lower, on the leader's phone and on the band's.
3. #371 put the Chord view switch in the top bar, which leaves less height for the sheet. The middle of the sheet is then nearer the top. This step is read from the code and the diff. #370 alone was not probed again here.
4. Together, the turn to full pace fell at about 97 px of scroll. The run at 120% got there within the measured seconds and the run at 100% did not, so the check compared full pace with half pace.

| Hand-off, 390 px | Base db1300b7 | 3be39225 |
|---|---|---|
| Band rate after leading at 120% | 1.2 | 1.2 |
| Sheet height after the lead moves | 669 px | 669 px |
| Chart starts at | 172.9 px | 191.7 px |
| The 120% run's pace, start and end of the window | about 6.6 px/s, about 6.6 px/s | about 6.6 px/s, about 11.5 px/s |
| Ratio | about 1.22 | 1.405 |

## Fix
- `src/sheet.tsx`: the key line also carries its text with the song's longest key name, as an attribute. This file is outside the owned list. It is the one place that has both the line and the song's key names.
- `src/live-key-control.css`: below 600 px in a live gig, that longer text sits unseen in the same grid cell, so the line is as tall as the longest name makes it. The blank line is gone and the chart still never moves on a key change.
- 0.2em of spare room covers names of the same length that differ in width. The widest difference measured in the app's font is 0.16em.

A song whose longest key name does need two lines still gets them in every key. Its chart starts as low as before. The song in the 390 px screenshots is one: "Ab major" ends under 1 px from the edge, which is less than the spare room, so the second line is kept.

## Header heights
| Width | Leader before | Leader now | Limit |
|---|---|---|---|
| 360 | 116 px | 116 px | 116 px |
| 390 | 116 px | 116 px | 116 px |
| 768 | 100 px | 100 px | 100 px |
| 1024 | 100 px | 100 px | 100 px |
| 1280 | 100 px | 100 px | 100 px |

The heights are the same in light and dark. `layouts-after.json` holds every control's place. It is byte for byte the last round's file, so the member and guest headers did not move either.

## Tests
- New case `no-blank-line` in check:key-control-findable, committed red before the fix (9e486ccf). It reads the key line in all 12 keys, for the leader and a member.
- No existing assertion in any check was edited.
- `mutate.mjs` breaks the fix three ways, and all three go red. An earlier version of the new case missed one of them, so the case was made stricter and the spare room was cut from 0.5em to 0.2em.

## Notes on the brief
- The brief and the runner's paperwork rule name different folders. REPORT.md and FIX-PROOF.txt are the same in `reports/key-control-findable/` and `reports/key-control-header-fit-scroll/`. The last round's are kept in `reports/key-control-header-fit/`.
- `context/INDEX.md` is in the cooks folder, not in the repo. It was read there, and no topic file was needed.
- check:settings-panel was not touched or run.
- pstack skills loaded: poteto-mode with its Claude Code adapter and the bug-fix playbook. The openings of unslop, principle-fix-root-causes, principle-laziness-protocol and principle-explain-the-number were read, not the full files. Explain the Number shaped the diagnosis: the 1.4 was checked against the band's own rate first, which showed the speed was never lost. Fix Root Causes put the fix on the blank line and not on the scroll code. No subagents were used.

## EVIDENCE
Logs are in `C:\Users\order\cooks\runs\my-lead-sheet_key-control-header-fit-scroll_20261230-213420\tool-logs\`. All ran on the Windows laptop with Edge.

| Objective | Proof | Result | Log |
|---|---|---|---|
| H8 fails on 3be39225 | REGRESSION-CHECK.sh, exit 1: 1.420 after the hand-off, 1.466 after the take-over | PASS (red as expected) | 20261230-222229-1316-fin-r1-before.log |
| H8 and the key line after | REGRESSION-CHECK.sh, exit 0, 3 of 3 | PASS | 20261230-222410-1362-fin-r1-after.log |
| Scroll speed after lead moves | full check:gig-corners, exit 0, H8 at 6.6 over 5.5 px/s both ways | PASS | 20261230-222725-1434-fin-gig-corners.log |
| Key control, Undo, no chart jump, header sizes, member and guest headers | check:key-control-findable, exit 0 | PASS | 20261230-222558-1405-fin-key-control-findable.log |
| Chord view | check:live-chord-mode-switch, exit 0 | PASS | 20261230-223114-1463-fin-live-chord-mode-switch.log |
| Header budget | check:live-stage-controls, exit 0 | PASS | 20261230-223226-1492-fin-live-stage-controls.log |
| Other scrolling | check:live-scroll-sync, exit 0 | PASS | 20261230-223349-1521-fin-live-scroll-sync.log |
| Earlier test fixes | check:lyric-edit, exit 0 | PASS | 20261230-223715-1550-fin-lyric-edit.log |
| Earlier test fixes | check:a11y-bundle, exit 0 | PASS | 20261230-224050-1579-fin-a11y-bundle.log |
| Build | npm run build, exit 0 | PASS | 20261230-222220-1287-fin-build.log |
| The tests catch the fault | mutate.mjs, exit 0, 3 of 3 caught | PASS | 20261230-221946-221-mutate3.log |
| Screens | after-360, 390, 768, 1024 and 1280, each in day and stage | PASS | check:key-control-findable run above |
| H8 on the Linux runner | Deep verify, after the watcher pushes | UNPROVEN | none yet |
