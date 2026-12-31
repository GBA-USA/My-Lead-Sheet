# Fit the leader's key button and the chord switch into the Live phone header (PR #370)

## HANDOFF
GOAL: Musicians mid-song see and reach both the leader's key button and the Chords / Nashville / Chords only switch in one tap, in a compact Live header.
STATE: Done. At 360 and 390 px the leader's header is 116 px and 2 rows, down from 144 px and 3 rows. All code is in ddf25192. The commits after it are paperwork.
DECIDED: The "Change key" button sits in row 1, between the song count and End.
RED, NOT FROM THIS PR: `check:gig-corners` H8. It is red on the starting merge 1ff8e37f too. See "Known red".
NEEDS TERRY: none. One question is below.
NEXT: The watcher pushes the branch and Deep verify runs. The cook pushed nothing.

## The layout and its tradeoff
On phones (under 600 px) the leader's key button is in row 1 and reads "Change key" with a small arrow. It is 100 by 44 px. The key and BPM line, the chord switch and the metronome icon stand where they do for the rest of the band.

- **The cost:** at 390 px the leader's title loses its tail and reads "1 of 4 · Ab ...". The line under it still shows the whole key and BPM. At 360 px the title was already just the count.
- **The option not taken:** one segmented row for both controls. It would cut the button's label to "Key" and squeeze the three chord labels.

Down and Up now open under the whole header at every width. On the starting merge at 768 px they covered "Chords only" (`fit-768` was red).

| Width | Leader before | Leader after | Limit |
|---|---|---|---|
| 360 | 144 px, 3 rows | 116 px, 2 rows | 116 px, 2 rows |
| 390 | 144 px, 3 rows | 116 px, 2 rows | 116 px, 2 rows |
| 768 | 100 px, 2 rows | 100 px, 2 rows | 100 px |
| 1024 | 100 px, 2 rows | 100 px, 2 rows | 100 px |
| 1280 | 100 px, 2 rows | 100 px, 2 rows | 100 px |

Light and dark measure the same. The folded bar is 58 px and 1 row at every width, before and after. All 12 member, guest and locked bars match the starting layout to 0.1 px. The members and guests were measured in the dark theme. These were measured on Windows, and Deep verify measures them on Linux.

## Rule flips
| Check | Assertion | Old | New | Why |
|---|---|---|---|---|
| none | | | | No existing assertion was edited or removed. The two owned checks only gained lines. |

## A second bug, found on the starting merge
With the leader's stage locked, a tap on the key's name changed the leader's own chart to Nashville. Chrome gives a tap on plain words to the nearest control, and the switch is right below. A tap at 195,64 arrived as a click at 195,73. The existing `locked` case was already red on 1ff8e37f because of it.

The key line now takes its own tap while the leader's stage is locked (`ignore` in `src/stage-bar.tsx`). Row EC-301 in `EDGE-CASES-row.md` records it. `cooks/EDGE-CASES.md` is outside this cook's folders, so the row still has to be pasted there.

## Known red
REPIN-NEEDED scripts/check-gig-corners.ts:1084 (H8) is red with and without this PR. It was not edited, and the cause was not looked for. H8 says that after the lead moves, the old leader's sheet still scrolls 1.2 times as fast, within 0.1.

| Tree | After the hand-off | After the take-over |
|---|---|---|
| Starting merge 1ff8e37f | 2.222 | 2.068 |
| This branch | 1.419 | 1.446 |

The other 23 cases pass, H1 (the leader's top bar) among them. Whether H8 passes on Linux was not checked.

## Not covered
- A browser without CSS subgrid falls back to `display: contents`. That passed the focused cases when the button was 103 px wide. It was not rerun at the final 100 px.
- The open Menu's dimmer covers the key button at 360 and 390 px. A temporary probe showed that. It is not in the committed checks.

## Question
For a member, a tap on the key's name lands on A- and makes their text smaller. It is the same browser behavior. This brief rules out changes to member headers, so it was left alone. Should a later cook fix it? Recommended: yes. It looks like the same small guard, but that was not tried.

## Notes on the brief
- The runner's paperwork rule and the evidence list name different folders. REPORT.md and FIX-PROOF.txt are the same in `reports/key-control-findable/` and `reports/key-control-header-fit/`. The previous round's are kept as `REPORT-testfix.md` and `FIX-PROOF-testfix.txt`.
- `context/INDEX.md` is in the cooks folder, not in the repo. It was read there, and no topic file was needed.
- `src/App.tsx` was not needed.
- pstack skills loaded: poteto-mode with its Claude Code adapter, the bug-fix playbook, unslop, principle-fix-root-causes and principle-test-behavior-not-implementation. No subagents and no nested reviewers.

## EVIDENCE
Logs are in `C:\Users\order\cooks\runs\my-lead-sheet_key-control-header-fit_20261230-191528\tool-logs\`. Every "after" run is on the code of ddf25192.

| Objective | Proof | Result | Log |
|---|---|---|---|
| New cases fail on the starting merge at 360 and 390 px | REGRESSION-CHECK.sh on 1ff8e37f, exit 1, 4 of 10 passed | PASS (red as expected) | 20261230-192825-672-r1-before.log |
| New cases pass after | REGRESSION-CHECK.sh, exit 0, 10 of 10, 68 s | PASS | 20261230-200636-207-last-r1.log |
| Key button, member, guest, locked, Undo, no chart jump | check:key-control-findable, exit 0 | PASS | 20261230-200744-292-last-key.log |
| Chord switch | check:live-chord-mode-switch, exit 0 | PASS | 20261230-200851-322-last-chords.log |
| Header budget | check:live-stage-controls, exit 0 | PASS | 20261230-201003-352-last-stage.log |
| Header budget | check:band-chart-room, exit 0 | PASS | 20261230-201128-382-last-room.log |
| Header budget | check:leader-drawer, exit 0 | PASS | 20261230-201140-412-last-drawer.log |
| Earlier test fix kept | check:lyric-edit, exit 0 | PASS | 20261230-201241-442-last-lyric.log |
| Earlier test fix kept | check:a11y-bundle, exit 0 | PASS | 20261230-201615-472-last-a11y.log |
| Build | npm run build, exit 0 | PASS | 20261230-200627-174-last-build.log |
| A broken header fails the checks | mutate.mjs, 7 of 7 mutants red | PASS | 20261230-201836-502-last-mutate.log |
| Member, guest and locked headers unchanged | compare-layouts.mjs, 12 of 12 the same | PASS | 20261230-203220-1292-last-layouts.log |
| Screenshots | 20 pictures in `reports/key-control-header-fit/`: before and after, 5 widths, day and stage | PASS | the folder |
| Affected check | check:live-key-lock, exit 0 | PASS | 20261230-202458-556-last-aff-live-key-lock.log |
| Affected check | check:gig-mode-sync-fixes, exit 0 | PASS | 20261230-202609-586-last-aff-gig-mode-sync-fixes.log |
| Affected check | check:metronome-icon, exit 0 | PASS | 20261230-202850-616-last-aff-metronome-icon.log |
| Affected check | check:gig-corners, exit 1, 23 of 24 cases passed | FAIL (H8, red on 1ff8e37f too) | 20261230-202111-524-last-aff-gig-corners.log, 20261230-195740-1900-gc-kcf-base-H8.log |
| Header height on Linux | Deep verify, after the push | UNPROVEN | none yet |
