# Chord view switch on the Live screen

The goal: every musician in Live can switch the chart between Chords, Nashville and Chords only without leaving Live.

**The leader, members and guests now have the switch in Band Live, directly under the key and BPM.** One tap redraws that
musician's own chart. Nothing is sent to the band, and everyone stays in the leader's key.

- Branch `cook/live-chord-mode-switch`, base `86dc49e6`. The code is final at `3560ddaa`, after fix round 1. The last commit is paperwork only.
- Nothing was pushed, merged or deployed. CI Deep verify on Linux has not run on this branch.
- `origin/mls-int-20261113` has since moved to `7bd935c6`. That merge touches four files in `scripts/`, none of them changed here.
- pstack: this cook ran `/pstack:poteto-mode` from pstack 0.15.46 on `claude-opus-5-6`, in three sessions. Skills read:
  poteto-mode, its feature playbook, unslop, and the principles laziness-protocol, prove-it-works and
  test-behavior-not-implementation. No Agent tool was offered, so nothing was delegated.

## Fix round 1, PR #371

The goal: a gig's sheet outside a running Band Live session shows the song as the band planned it, as it did before this branch.

**A planned gig's sheet no longer shows a player's own Nashville or Chords only view.** Deep verify 52815696395 shard 4 was right.
check:band-song-open `gig-as-planned` failed the same way here at `7e38cf19`, with `["6m","1","6m","1","6m","5"]`.

- Cause: `useSongVersion` knew only that a sheet belonged to a gig, not whether its session was running. So the kept view was laid
  over every gig sheet.
- Fix: `useGigStage` now says whether a gig's sheet is `live` or `planned`. It is `live` while this phone follows the session, and
  on a page reloaded in the session until the server says the session is over. A `planned` sheet takes the song's default view,
  as on base.
- A planned sheet, a session that ended and a live gig this phone is not in all show the band's view. The switch is absent there too.
- New case `planned` in check:live-chord-mode-switch. It was red at `7e38cf19`, committed first in `c15f2e1d`. It also records every
  chart painted during a reload in a session, so a flash of chords before the player's own view turns it red.
- The first version of the fix, `005931e4`, broke the "guest" case: after a reload a guest has to tap Join, and their chart was in
  chords until then. The rule above replaced it. The full check caught it, and no assert was changed for it.
- Files outside the original brief's owned list: `src/gig-live.tsx` (which sheet it is, and `isOver`) and `src/song-page.ts` (one type).
  In `src/App.tsx` two existing lines pass the value on. No file on the ruled-out list changed.
- No existing check was edited, skipped or re-pinned. There is no new stored setting. REPIN-NEEDED does not apply.
- pstack skills loaded: poteto-mode, its Claude Code adapter and bug-fix playbook, tdd, unslop, and the principles fix-root-causes,
  laziness-protocol, prove-it-works and test-behavior-not-implementation. No Agent tool was offered, so nothing was delegated.
  Fix-root-causes put the fix where the session is known, not in the check of the drawn chart. Laziness-protocol kept it to one value.

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_live-chord-mode-switch_20261230-141732/tool-logs/`. Every row but the first two is from `3560ddaa`. Browser checks ran one at a time in headless Edge on Windows.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| The CI failure reproduces | check:band-song-open at `7e38cf19`, exit 1, only `gig-as-planned` red | PASS | `20261230-141815-1826-repro-band-song-open-7e38cf19.log` |
| The new case fails before the fix | check:live-chord-mode-switch "planned" with the source of `7e38cf19`, exit 1 | PASS | `20261230-142035-783-planned-before-fix.log` |
| check:band-song-open | exit 0, `gig-as-planned` ok | PASS | `20261230-143813-952-fix2-band-song-open.log` |
| check:live-chord-mode-switch | exit 0, 14 ok | PASS | `20261230-143925-1065-fix2-live-chord-mode-switch.log` |
| The checks catch a broken fix | `mutate.mjs`, 10 of 10 red. The three mutants of the switch's look and mount were not rerun | PASS | `20261230-145032-1529-fix2-mutants.log` |
| check:stage | exit 0 | PASS | `20261230-144039-1125-fix2-stage.log` |
| check:gig-corners | exit 0 | PASS | `20261230-144644-1395-fix2-gig-corners.log` |
| check:live-key-lock | exit 0 | PASS | `20261230-144238-1204-fix2-live-key-lock.log` |
| check:live-return | exit 0 | PASS | `20261230-144348-1261-fix2-live-return.log` |
| check:song-import | exit 0 | PASS | `20261230-144559-1344-fix2-song-import.log` |
| check:save-model | exit 0 | PASS | `20261230-143814-982-fix2-save-model.log` |
| check:one-copy | exit 0 | PASS | `20261230-143814-972-fix2-one-copy.log` |
| check:portable | exit 0 | PASS | `20261230-143814-975-fix2-portable.log` |
| CI Deep verify on Linux | not run on this head, the branch is not pushed | UNPROVEN | none |

## What a musician sees

- The switch is the one on the song's own page, with the same three words. It shows only in a running session with a song up.
- The choice holds through a reload, and it is the same on the song's own page and in Live, whichever was used last.
- Leaving Live after only switching view asks nothing. A key changed earlier on the song's own page and not saved is still
  there after a switch in Live, and still asks to be saved.
- On a phone the top bar is 116 px tall while it is open, the most check:live-stage-controls allows. The chart has 71.6% of a
  360 x 740 screen with Scroll off. It had 73.8% on base.

## What changed

- `src/live-chord-mode-switch.tsx` and `.css` (new): the existing `NotationSwitch` in the Live top bar.
- `src/controls.tsx`: `NotationSwitch` is exported. Its look and behavior are unchanged.
- `src/App.tsx`: the switch, mounted directly below `{gigTitle?.keyLine}`. The file still has 422 lines.
- `src/song-version.ts`: before, any setting changed in a gig was dropped when the player left the song. A view picked in Live
  now goes in the place the song's unsaved changes already have, per account. If that place holds a real unsaved change, only
  its view changes. If not, it holds the view alone, which never counts as a change to save.
- `scripts/check-live-chord-mode-switch.ts` (new, 13 cases) and its line in `package.json`.

## Found and fixed in the self-check

- check:gig-corners H4 was red at `398e7066`. The phone layout had cut 3 px from the header, 53 px against 56 px on every other
  page. The header is back to 56 px, and the key line under it is 13 px type, down from 15 px. The full check is green at
  `bdfeabc4`.
- check:one-copy was red at `591ce4a8`. It reads only the first import on a line, and the new one was third. It is now first.
- One mutant survived the first mutation run. It showed that three lines in `src/song-version.ts` changed nothing a player or a
  check could see. Those lines and the mutant are gone. The other nine mutants are red.

No existing check was edited or re-pinned.

## Good to know

- While the chart scrolls, the top bar folds to one row and the switch folds with it. Then it takes two taps: open the bar, pick.
- The choice is per song, as it is on the song's own page. It is not one setting for every song.
- After a reload a guest's chart is already in their view, but the switch comes back only when they tap Live again.
- On the song's own page, Don't save or picking a version also clears a view picked in Live.
- The sheet of a gig that has not started, or that this phone is not in, shows the band's planned view, with no switch.

## Questions

1. The parallel cook key-control-findable makes the key a 44 px button in this same bar. With both rows in, a phone's bar would
   likely pass 116 px and the chart would fall under 70%, so check:live-stage-controls, check:band-chart-room and
   check:leader-drawer may go red after the merge. This was not tested. Whoever merges second needs to fit the two together.
2. A player who has both a saved version of a song and an old chord view stored by an earlier build (`leadSheetsNotation`) sees
   the old one in Live until they tap the switch. Base shows the old one in Live too, and check:live-key-lock pins it. Should the saved
   version win in Live as well? That needs a re-pin.

The edge-case rows are EC-296 and EC-299, in `reports/live-chord-mode-switch/EDGE-CASES-row.md`. They still have to be pasted into
`EDGE-CASES.md`.

## HANDOFF

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_live-chord-mode-switch_20261230-114754/tool-logs/`. Browser checks ran one
at a time in headless Edge on Windows. Every PASS below is from `bdfeabc4`,
before fix round 1. The fix round's own results are in its section above.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| New check fails on base | check:live-chord-mode-switch on `86dc49e6`, exit 1, all 12 feature cases red by name | PASS | `20261230-124643-7265-base-final-check.log` |
| All three views in Live for leader, member and guest; one stored choice | check:live-chord-mode-switch, exit 0, 13 ok | PASS | `live-chord-mode-switch.log` |
| The check catches a broken switch | `mutate.mjs`, exit 0, 9 of 9 red | PASS | `20261230-131429-2708-mutants2.log` |
| Existing chord views still work | check:view-pill, check:ux-chords-only, check:live-key-lock, exit 0 each | PASS | `existing.log` |
| Layout at five widths, both themes | 30 screenshots (leader, member, guest), and the "screens" case | PASS | `reports/live-chord-mode-switch/*.png` |
| Build, portable, one-copy green | exit 0 each | PASS | `gates.log` |
| No regression: check:gig-corners | exit 0 | PASS | `20261230-130134-1350-fin2-gig-corners.log` |
| No regression: check:live-stage-controls | exit 0 | PASS | `20261230-130857-2041-fin2-live-stage-controls.log` |
| No regression: check:band-chart-room | exit 0 | PASS | `20261230-131020-2229-fin2-band-chart-room.log` |
| No regression: check:leader-drawer | exit 0 | PASS | `20261230-131033-2288-fin2-leader-drawer.log` |
| No regression: check:gig-mode-sync-fixes | exit 0 | PASS | `20261230-131139-2373-fin2-gig-mode-sync-fixes.log` |
| No regression: check:edit-cleanup | exit 0 | PASS | `20261230-131812-2976-fin2-edit-cleanup.log` |
| No regression: check:song-import | exit 0 | PASS | `20261230-131823-3052-fin2-song-import.log` |
| No regression: check:band-song-edit | exit 0 | PASS | `20261230-131909-3136-fin2-band-song-edit.log` |
| No regression: check:chords | exit 0 | PASS | `20261230-132006-3223-fin2-chords.log` |
| No regression: check:live-bar-slim | exit 0 | PASS | `20261230-132022-3270-fin2-live-bar-slim.log` |
| No regression: check:metronome-start | exit 0 | PASS | `20261230-132044-3365-fin2-metronome-start.log` |
| No regression: check:live-return | exit 0 | PASS | `20261230-132331-3783-fin2-live-return.log` |
| No regression: check:ux-gig-view | exit 0 | PASS | `20261230-132544-4118-fin2-ux-gig-view.log` |
| No regression: check:stage | exit 0 | PASS | `20261230-132724-4381-fin2-stage.log` |
| No regression: check:p4-pins | exit 0 | PASS | `20261230-132924-4659-fin2-p4-pins.log` |
| No regression: check:metronome-icon | exit 0 | PASS | `20261230-133206-5026-fin2-metronome-icon.log` |
| No regression: check:save-on-exit | exit 0 | PASS | `20261230-133520-5213-fin2-save-on-exit.log` |
| No regression: check:save-model | exit 0 | PASS | `20261230-125827-755-save-model2.log` |
| CI Deep verify on Linux | not run, the branch is not pushed | UNPROVEN | none |
