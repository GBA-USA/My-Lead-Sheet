# key-control-findable

## HANDOFF

GOAL: The band leader can easily find and change the key during Live.

The leader now has a key button at the top of Live, with the bottom drawer closed. One tap opens Down and Up. One more tap moves the key a semitone on every phone in the gig. Members and guests see the key as plain words and cannot change it.

The fix round's checks ran on `07bdbd8a`. The commit after it adds results and new pictures. Nothing was pushed, merged or deployed.

### Fix round, Dec 30 2026 (Deep verify 52809004498)

CI failed `runs-on` with "the sheet still moves after the key changed (41 to 40)". The scroll had not stopped. A key change made the sheet jump, in two ways.

- **Undo resized the sheet.** The Undo row took 64 px from the sheet for 5 seconds. The scroll plans against the sheet's height, so the chart could jump about 30 px when Undo came, and back when it went. A key change's landing chip and Undo now float above the bar, as they already did with the drawer open. The bar keeps its height.
- **The details line lost a line.** "Key: Ab major • Time: 4/4 • Tempo: ~120 bpm" just fits on one line in A major and not in Ab major, depending on the phone's font. The chart then moved up 22 px. In a live gig under 600 px wide that line now keeps room for two lines.

CI took its first reading in the 15 ms between the key change and that jump. Text 0.05 px wider on this laptop gives the same numbers, 41 px, then 23 px a frame later, then 40 px.

What a player notices: Undo covers a little of the chart's foot for 5 seconds, and a song whose details fit on one line has a 22 px gap under it on a phone.

The new case `steady` sets up the line wrap from measured text widths, so it does not depend on the font. No existing assertion changed.

Not covered: a details line that needs three lines, or one that wraps from 600 px wide with large text, can still change height with the key. The scroll keeps the chart in place on screen when that happens, except in the first few pixels of a song.

#### The other CI failures

I found no sign that this change caused them. No test or code was changed for them.

| Failure | What I found | Rerun here |
|---|---|---|
| chordpro-phone P18 | Known flake. The same case failed on cook/seed-fixture (run 52733370341) and cook/live-tempo-save (run 52753089168). | Not rerun |
| lyric-edit L4 | Timed out opening a song from My Songs, with no live gig on screen. Cause not found. | Whole check, exit 0 |
| message-alerts c | It read "1 more in Ada Lowe", the row Settings shows while messages are still loading. The case does not wait for them. | Case c, exit 0 |
| band-members-menu refused-kind | It opened the member menu before the list had been read again, by the look of the case. It never opens a gig. | Whole check, exit 0 |

The last three did not turn up in any other failed run among the latest 60 Deep verify runs. One pass here does not prove they are flakes. The next Deep verify is the test. This change touches only `src/stage-bar.tsx` and `src/live-key-control.*`, which draw nothing outside a gig.

### One thing to decide

**From 600 px wide, the button says "Change key", not "Key: Ab major".** The title right beside it already shows the key, as in "1 of 4 · Ab major · ~120 bpm", and the brief says not to show the key twice. An existing check, check:gig-mode-sync-fixes, also requires the key to be in the title at those widths. I recommend keeping it this way. Putting the key inside the button would mean taking it out of the title and changing that check.

On a phone the button does read "Key: Ab major · ~120 bpm".

### How it behaves

- **Phones, under 600 px:** the button is a pill around the key and BPM. A tap anywhere on it opens the panel.
- **600 to 699 px:** there is less room, so the button says "Key".
- **Folded bar on a phone:** the bar folds to one row when the sheet scrolls, and there is no room for the button. A tap on the bar opens it, as before.
- **Panel:** it closes on Escape, a tap outside, a second tap on the button, or a change of screen size. A tap outside still does what it was for, so Next still goes to the next song. Scrolling and the metronome keep going.
- **Open panel on a phone:** it covers part of the yellow "You're leading" strip and the "not ready" line until it closes.
- **Stage lock:** the button goes away while the stage is locked.
- **Songs with no known key:** no button. A song whose chart names no key is stored as C major, so it does get the button.
- **390 to 599 px:** the title still repeats the key where it fits, as it did before. Existing checks fix that text.

### Undo changed for key moves

A key change lands 150 ms after the tap, and Undo used to disappear when it landed. Nobody could tap it in time. Undo for a key change now stays for 5 seconds and puts the old key back with an ordinary key change. This also applies to key changes made in the drawer. It goes away early if the band makes another move. Undo for other moves is as it was. No sync code changed.

Undo for a key change floats above Prev and Next, with the drawer open or closed.

### Notes for the reviewer

- Commit 1 is `a8494bf0`. It holds only the new check and its `package.json` line.
- `src/App.tsx` and the other files on the "do not touch" list are unchanged. The row below the key row is free for the chord mode switch.
- The first full run on the new code had two failures, `leader-390` and `member`. Both were faults in the check's own setup, fixed in `a35472f9`. FIX-PROOF.txt has the details.
- One mutant, `one-line`, survived its first run because it broke nothing: another line in the same rule also turns wrapping on. I changed the mutant to force one line, and the `room` case caught it.
- Seven checks beyond the three named ones passed: live-stage-controls, gig-mode-sync-fixes, leader-drawer, song-import, live-return, metronome-icon and gig-corners. No re-pin is needed.
- eslint shows 25 errors across the three changed code files. `src/stage-bar.tsx` alone had 26 before this change, so none are added overall.
- Main script: 283.04 KB gzipped, inside the limit in check:song-import. The panel loads in its own script.
- The full `npm run verify` did not run. CLAUDE.md keeps it off Windows. CI Deep verify is the gate.
- The repo-root `VERIFY.md` is an old verdict for another cook, so the self-check was one read of the diff and the pictures. It found no P0 to P2.
- The session had no Agent tool, so the playbook's delegate and comment-review steps did not run.
- pstack skills loaded: poteto-mode in every session. The first session also read the feature playbook, unslop, technical-writing, laziness-protocol, boundary-discipline, test-behavior-not-implementation, prove-it-works and experience-first.
- `EDGE-CASES-row.md` claims EC-295. EC-294 was the highest id I found in use.

### Evidence, fix round

Logs are in `cooks/runs/my-lead-sheet_key-control-findable_20261230-133915/tool-logs/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| CI failure reproduced on 8748eb2f | 41, 23, 40 px in the per-frame trace | PASS | 20261230-134734-1378-probe-ci.log |
| New case fails before the fix | `steady` FAIL on 0f23971f | PASS | 20261230-134911-979-steady-before.log |
| Scroll and click keep going | check:key-control-findable, exit 0, 23 of 23 ok | PASS | 20261230-135201-1326-key-control-findable.log |
| `runs-on` at four text widths, CI's too | 4 of 4 ok | PASS | 20261230-135318-1357-probe-fixed.log |
| Each rule is tested | 10 of 10 mutants caught | PASS | 20261230-141207-1290-mutants.log |
| Live bar and drawer still work | stage, live-key-lock, leader-drawer, live-tempo-save, gig-corners, live-bar-slim, gig-mode-sync-fixes, live-stage-controls, exit 0 each | PASS | 20261230-*-lane-*.log |
| Build, portable, one-copy | exit 0 each | PASS | 20261230-135138-*-gate-*.log |
| Deep verify on Linux | Not run yet. It needs a push. | UNPROVEN | none |

eslint shows 24 errors in the three changed code files, one fewer than before. The full `npm run verify` did not run.

pstack skills loaded in the fix round: poteto-mode, the bug-fix playbook, unslop, and the principles laziness-protocol, fix-root-causes, test-behavior-not-implementation and prove-it-works. The session had no Agent tool, so nothing was delegated.

### Evidence, first round

Logs are in `cooks/runs/my-lead-sheet_key-control-findable_20261230-114852/tool-logs/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| New check fails on base | Final check on `86dc49e6` source: exit 1, 19 cases red, each for the missing key button | PASS | 20261230-123208-6263-base-final.log |
| Leader finds and changes key; members cannot | check:key-control-findable, exit 0, 22 of 22 ok | PASS | key-control-findable.log |
| Each rule of the button is tested | 8 of 8 mutants caught, `one-line` after its fix | PASS | 20261230-122932-5885-mutants.log, 20261230-123341-6520-mutant-one-line.log |
| Existing Live controls still work | check:live-key-lock, check:stage, check:live-tempo-save, exit 0 each | PASS | existing.log |
| Layout at five widths, both themes | 20 `leader-*` and `open-*` pictures here; the `leader-*` cases measure sizes and overlaps | PASS | key-control-findable.log |
| Other checks that limit the Live bar | 7 of 7 exit 0 | PASS | 20261230-*-lane-*.log |
| Build, portable, one-copy green | exit 0 each | PASS | gates.log |
