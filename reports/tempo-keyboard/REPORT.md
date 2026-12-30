# tempo-keyboard

GOAL: The Tempo sheet's bpm field stays visible above the on-screen keyboard when the metronome asks for a tempo, on phones, the unfolded Fold, tablets and laptops.

On a setlist song with no tempo, a tap on the metronome now opens the Tempo sheet directly above the keyboard, with the bpm field focused. Before, the keyboard covered the whole sheet. Branch `cook/tempo-keyboard`, code at `7cea95db`, base `837802ef`. Nothing was pushed, merged or deployed.

**Not tested on a real phone.** Headless Edge has no on-screen keyboard, so the check replaces `visualViewport` with a stand-in that shrinks. One look on the Fold 7 closes this.

## Cause

The cause in the brief is right. `.bottom-backdrop` is fixed to the page, and Android's keyboard shrinks only the visual viewport. The page keeps its height, so the sheet stays at the bottom edge, under the keyboard. On an 884x870 page with the keyboard's top at 468, the bpm field sat at 784 to 832. `before/884x870.png` shows the same picture as `after-tap.jpg`.

## Fix

- `useBottomBackdrop()` in `src/hooks.ts` returns the backdrop's class and the keyboard's height, which it reads with the existing `useKeyboardInset()`.
- All five bottom sheets use it: Tempo, Scroll, Learn this song, Band status and Tonight's players.
- `.bottom-backdrop` in `src/sheet-extras.css` pads its bottom by that height. The sheet also drops the home-bar space while the keyboard covers the home bar.

`preventScroll` and the viewport meta did not change. Only the Tempo sheet has a text field today. The other four use the hook so that a field added later is safe.

The first version of the hook wrote `--keyboard:0px` on every sheet. `check:band-status`, which the brief did not list, failed because it requires no inline style. The hook now sets the value only while a keyboard is open. No existing check was edited.

## New check

`check:bottom-sheet-keyboard` takes about 33 seconds and blocks like every other check. It is not watch-only.

- It opens the song through the setlist's Live link and taps the metronome with a real touch event.
- It runs at 360x780, 390x844, 768x1024, 1024x768, 1280x800, 884x1104, 884x870 and 600x590. The last two have the shape of the Fold screenshots.
- The keyboard covers 46% of the page, measured from `after-tap.jpg`.
- At each size the sheet, the bpm field and the ✕ are above the keyboard, nothing covers the field or the ✕, and the field has focus. A typed 96 is kept, and the sheet returns to the bottom edge when the keyboard closes.
- One case covers the Scroll and Learn sheets. One covers the home bar.
- One fails if any file except `src/hooks.ts` names the `bottom-backdrop` class.

A one-off run at 780x360, 844x390 and 915x412, with the keyboard at 55%, also passed. It ran on the first version of the hook. Those sizes are not in the check.

## Open items

- Band status and Tonight's players were not opened with a keyboard up. They use the same hook, and their own checks pass.
- `check-phone-layout.ts`, `check-ux-chat-rooms.ts` and `check-lyric-edit.ts` each have their own `visualViewport` stand-in, and this check adds a fourth. Moving them to one shared helper is a follow-up, outside this cook's files.
- While the empty field has focus, "bpm" shows twice, as the placeholder and as the unit. It did so before this change.
- The full `npm run verify` was not run, as `CLAUDE.md` says for the laptop. CI Deep verify is the gate.

## Skills

pstack loaded: poteto-mode with its bug-fix playbook, tdd, no-comments, unslop, technical-writing, and the principles fix-root-causes, laziness-protocol, prove-it-works and test-behavior-not-implementation. This session had no subagent tool, so the no-comments review by a separate agent did not run.

## Evidence

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_tempo-keyboard_20261229-185747\tool-logs\`. Every row except the bite proof ran on the final code or, where stated, on the base.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| The new check is red on 837802ef | 11 of 11 cases fail, exit 1 | PASS | `20261229-192149-285848-final-red-base.log` |
| The new check is green after the fix | `npm run check:bottom-sheet-keyboard`, exit 0 | PASS | `20261229-191347-285212-check_bottom-sheet-keyboard.log` |
| Bite proof: without the shared CSS line | 9 of 11 cases fail, exit 1 (first version of the hook) | PASS | `20261229-190307-284663-bite-css-line.log` |
| Build | `npm run build`, exit 0 | PASS | `20261229-191347-285215-build.log` |
| Tempo sheet behavior kept | `npm run check:ux-metronome-sheet`, exit 0 | PASS | `20261229-192036-285783-final-check_ux-metronome-sheet.log` |
| Metronome | `npm run check:metronome`, exit 0 | PASS | `20261229-191514-285487-check_metronome.log` |
| Metronome start | `npm run check:metronome-start`, exit 0 | PASS | `20261229-191543-285557-final-check_metronome-start.log` |
| Lyric edit with a keyboard | `npm run check:sheet-keyboard-resize`, exit 0 | PASS | `20261229-191443-285332-check_sheet-keyboard-resize.log` |
| Screens | `npm run check:screens`, exit 0 | PASS | `20261229-191504-285456-check_screens.log` |
| One copy | `npm run check:one-copy`, exit 0 | PASS | `20261229-191445-285363-check_one-copy.log` |
| Portable | `npm run check:portable`, exit 0 | PASS | `20261229-191453-285394-check_portable.log` |
| Band status sheet | `npm run check:band-status`, exit 0 | PASS | `20261229-191347-285209-check_band-status.log` |
| Band status sheet in the app | `npm run check:ux-band-status`, exit 0 | PASS | `20261229-191931-285744-final-check_ux-band-status.log` |
| Tonight's players sheet | `npm run check:gig-check-in`, exit 0 | PASS | `20261229-191543-285555-final-check_gig-check-in.log` |
| Edit cleanup | `npm run check:edit-cleanup`, exit 0 | PASS | `20261229-191501-285425-check_edit-cleanup.log` |
| Screenshots of the fixed sheet | One PNG per size in this folder, and two of the base in `before/` | PASS | `reports/tempo-keyboard/` |
| A real Galaxy Z Fold 7 keyboard | Not run, no device here | UNPROVEN | none |
