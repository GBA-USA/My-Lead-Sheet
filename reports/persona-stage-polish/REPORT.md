# persona-stage-polish

## HANDOFF

- GOAL: Make Groovist easier for a real musician at a gig: "Not now" after signup closes, every High contrast switch looks like a switch, the metronome icon pulses on the beat, and, only if Terry agrees, no text-size buttons cover the leader's lyrics.
- DECIDED: claude-opus-5-6 high, budget_min 120, in your own worktree C:/Users/order/cooks/wt-mls-persona-stage-polish on cook/persona-stage-polish from origin/mls-int-20261113. Approved plan, section 9, Cook B. One fix round max.
- REJECTED: changes to pinch zoom, starting the band's click automatically, decorative additions, items 1, 2, 6 and 7 (Cook A and later work).
- DONE MEANS: parts committed, named checks green, reports/persona-stage-polish/REPORT.md opens with this HANDOFF, names the model and pstack skills loaded, and ends with the evidence table.
- SOURCE: C:/Users/order/cooks/persona-fixes-plan-fable-20270101/PLAN.md (read-only), sections 4, 5, 6 and 9; screenshots in its inputs folder.
- NEEDS TERRY: part 4 only, through the answer file below.

Model: claude-opus-5-6. pstack skills loaded: poteto-mode with its Claude Code adapter, unslop, principle-prove-it-works.

## Result

Parts 1 to 3 are done and committed. One named check, check:ux-theme-sweep, is red because of part 2 and needs a re-pin I may not make (see REPIN-NEEDED). Part 4 was not started, because `Q3-ANSWER.txt` does not exist (see Part 4 below).

| Part | What the player gets | Commit |
|---|---|---|
| 1 | After signup, "Not now" closes the account sheet. The player lands on My Songs, or in the band they were invited to. | 2f16bc53 |
| 2 | In High contrast every Settings switch is a 56 by 48 px switch with its knob inside the track. | ba212448 |
| 3 | While Beat dot is on, the metronome icon fills with red for 100 ms on each beat. The small beat dot stays. | 00ba54e0, test fix fcd0af85 |

Commit 00ba54e0 is named "wip: context-budget handoff", and it holds all of part 3.

## Decisions

- **Three High contrast rules changed, not two.** The plan named `src/base.css:7` and `:11`. The `:checked` rule at line 25 also painted the switch's input, so it has the same exclusion.
- **The lit icon uses `--danger`, not the plan's `--danger-solid`.** Measured by B5, `--danger-solid` is 2.93 to 1 against the unlit icon in Stage. The plan asks for 3 to 1. The metronome drawing turns `--bg` while lit.
- **The icon does not follow the dot's battery colors.** The plan allowed either. In the screenshots the dot is green for a full battery and the icon is red.
- **The icon's 150 ms color ease is off while it pulses.** Otherwise a 100 ms pulse would fade in and out without reaching full color.
- **A leader who counts the band in with their own click off** sees the icon pulse only when their Beat dot is on. The dot follows the same rule.
- **Prove It Works.** I ran sign-in and Settings again on the final source, because their earlier passes came before part 3. I also opened the screenshots.

## REPIN-NEEDED

REPIN-NEEDED check:ux-theme-sweep:149 the High contrast border case reads the border of the switch's `<input>`, and the approved fix moves that border to the track, which is the input's `::before`.

- The case is "in high contrast every control has a 2 px border". It reports 6 problems, and all of them are `input (settings-switch)`: three switches on the Settings and Friends stops at 390, 768 and 1280 px. The other 9 cases pass.
- Part 2 caused it. Before part 2, High contrast drew a 2 px box on the input itself, which is the box that broke the switch.
- The player still sees a 2 px white outline. H2 in check:settings-panel asserts it on the track, on and off.
- The re-pin I suggest keeps the case as strict. For a switch, line 149 reads the track: `getComputedStyle(el, el.matches(".settings-switch") ? "::before" : null)`.
- I ran a throwaway copy of the check with that one line changed. All 10 cases pass (`20270101-013401-521-ux-theme-sweep-repin-trial.log`). The unchanged check failed the same way on its one rerun (`20270101-013356-497-ux-theme-sweep-rerun.log`).
- I did not edit the check, because this brief does not own it. I did not add a transparent border to the input, because that would satisfy the check without drawing anything.

CI runs this check, so it stays red there until the line is re-pinned.

## Part 4: skipped

`C:/Users/order/cooks/persona-fixes-plan-fable-20270101/Q3-ANSWER.txt` was missing when I looked after part 3 was committed, and missing again just before the report commit. The brief says to stop after part 3 in that case. C1 to C5 were not written, and no part 4 file was changed.

## Largest text size, for Terry

Both screens have an overlap. Nothing was fixed from them, as the plan asks. `leader-text-shots.mjs` in this folder makes the four screenshots and the measurements.

| Live sheet, leading, text at 170% | At the top of the song | Scrolled through in 40 px steps |
|---|---|---|
| 360 by 800 | A− and A+ cover part of the intro note and the E7 bar line. The drawer handle overlaps the chart too. | A button covers chart text at 187 of 188 stops |
| 1024 by 768 | A− covers an E7 chord. A− and A+ touch the verse note. | A button covers chart text at 138 of 139 stops |

The covering buttons are A−, A+ and the drawer handle. Part 4 would move A− and A+ off the chart. It would not move the handle. Neither screen scrolls sideways.

The measurement counts any button box that crosses a text box by more than 1 px, so some of those stops are slight. It used one song, "Born on the Bayou", with a test band room in place of the real server.

## Rule flips

None. No existing assertion was changed in parts 1 to 3.

## Checks

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_persona-stage-polish_20270101-011332/tool-logs/`. Every check ran on the app source of 00ba54e0 unless the table says otherwise. After it only `scripts/check-metronome-icon.ts` and this report folder changed.

| Check | Result | Log |
|---|---|---|
| signin-wall | 26 of 26 | 20270101-012717-1989-signin-wall.log |
| settings-panel | 33 of 33 | 20270101-012718-2009-settings-panel.log |
| metronome-icon | 37 of 37, on fcd0af85 | 20270101-013456-575-metronome-icon.log |
| account | passed, on ba212448 | 20270101-012223-930-account.log |
| join-links | passed, on ba212448 | 20270101-012232-960-join-links.log |
| chords | passed | 20270101-013014-2199-chords.log |
| fit | passed | 20270101-012559-1801-fit.log |
| one-copy | passed | 20270101-012557-1755-one-copy.log |
| song-import | passed, with the main script under its size limit | 20270101-013030-2255-song-import.log |
| metronome | passed | 20270101-012602-1839-metronome.log |
| metronome-start | passed | 20270101-012608-1901-metronome-start.log |
| metronome-choice | passed | 20270101-012605-1870-metronome-choice.log |
| live-stage-controls | passed | 20270101-012558-1776-live-stage-controls.log |
| live-key-lock | passed | 20270101-012743-2054-live-key-lock.log |
| **ux-theme-sweep** | **9 of 10, red, REPIN-NEEDED above** | 20270101-012949-2160-ux-theme-sweep.log |
| type check | exit 0 | 20270101-013015-2226-tsc.log |

The account and join-links runs came before part 3, which changed only the metronome's code and styles.

A second song-import log, 20270101-013043-2314, is a duplicate I stopped. The full run is the one in the table.

Each new case failed on the unfixed source, except N2. N2 covers "Add a password", which must not change, so it passes both before and after. Red logs: `20270101-011514-704-signin-wall-red.log`, `20270101-011717-1335-settings-panel-red2.log` and `*-metronome-icon-red-b12.log`, `-red-b35.log`, `-red-b4.log`. The N and H cases then passed three times in a row: the full run and the `*-new-run2.log` and `*-new-run3.log` repeats.

**B1 failed once, and the fault was in my test.** On its third run it read a first gap of 550 ms where the beat is 625 ms (`20270101-013252-2643-icon-new-run3.log`). B1 waits for a lit dot and then samples, so it had joined the first pulse partway through. B1 and B4 now start timing on a dark frame, and no limit changed. After that B1 to B5 passed in the full run and in three repeats (`*-icon-dark-run1.log` to `run3.log`). With the pulse removed from the source, or stuck on, both B1 and B4 fail (`*-mutant-never-*.log`, `*-mutant-stuck-*.log`).

## Screenshots

- `pulse-lit-<width>-light/dark.png`: a song page on a lit beat at 360, 390, 768, 1024 and 1280 px.
- `pulse-lit-live-<width>-light/dark.png`: a follower in a live gig on a lit beat, same widths. The extra red dot in the middle of the chart is drawn by the test page (`scripts/check-metronome-icon.ts:1460`), not by the app. It was there before this branch.
- `switches-contrast-<width>-on/off.png`: High contrast switches at 360 and 1024 px.
- `not-now-before/after-<width>.png`: the signup step and the screen after "Not now" at 390 and 768 px.
- `leader-largest-text-<width>-light/dark.png`: the plan's section 6 screens.

I opened eight of these at full size. I saw the other 24 only on a small contact sheet, which shows the right screen in each and no blanks.

"Not now" was photographed in the default dark look only, and the switches only in High contrast, where the fault was.

## Not tested

- No real phone or stage was used. Whether the pulse is big enough to catch from a stand is still Terry's call (plan section 10, question 4).
- The full `npm run verify` was not run, as the brief says.

## Evidence

| Objective | Proof | Status |
|---|---|---|
| Not now closes | check:signin-wall, tool-logs/signin-wall.log | Proven |
| High contrast switches | check:settings-panel, tool-logs/settings-panel.log | Proven. The fix turns check:ux-theme-sweep:149 red, REPIN-NEEDED |
| Beat pulse | check:metronome-icon, tool-logs/metronome-icon.log | Proven |
| Part 4 or why skipped | `Q3-ANSWER.txt` is missing, recorded under Part 4 | Skipped as the brief directs |
| Five screen sizes, light and dark | reports/persona-stage-polish/pulse-lit-*.png, 20 files | Saved |

## Fix round for PR #379

Goal: fix the two regressions Deep verify 53129126220 found on this branch. The metronome's lamp is red again while it plays, and the account screen offers a password again after "Not now".

Model: claude-opus-5-6. pstack skills loaded: poteto-mode with its Claude Code adapter and Bug fix playbook, principle-fix-root-causes, principle-laziness-protocol, principle-test-behavior-not-implementation, principle-prove-it-works, unslop.

### What was wrong

- **check:beat-red.** The pulse painted the lamp `currentColor`, which is the page background while the icon is lit. The check reads the lamp once, at any moment. It fails only when that read lands in a 100 ms pulse, so it passed here before the fix and failed in CI.
- **check:google.** On the base, "Not now" showed the account screen in the same sheet, which already held the reply of `/api/auth/config`. On this branch "Not now" closes the sheet, so Account opens a new one. The new sheet knew the account at once but started with no ways to sign in, so "+ Add a password" was missing until the server answered again. This failed here on the first run, at the same line as CI.

### What changed

- `src/song-controls.css`: the lit lamp keeps its own red. It gains a ring in the icon's drawing color, painted under it, because the lit icon is also red in the light theme. The ring is drawn inside the SVG, so nothing moves.
- `src/account.tsx`: the page remembers the last offers the server sent, and a sheet opened again starts from them while it asks again. The offers describe the server, not a player, so nothing passes between accounts.

"Not now" still closes the sheet, and the High contrast switches and the pulse's timing did not change. No existing check line changed.

### New cases

| Case | Before the fix | After |
|---|---|---|
| check:metronome-icon B6, the lamp on a lit frame in all five themes | red, 20270101-064502-278-icon-b6-red.log | ok, 20270101-064857-1969-icon-b56.log |
| check:signin-wall N4, Account after "Not now" with every reply held open | red, 20270101-064513-309-signin-n4-red.log | see FIX-379.md |

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_persona-stage-polish-fix_20270101-064247/tool-logs/`.

### Also run, after the fix

email-screens, account, one-copy and song-import (the size limit) exit 0, and so does the type check. ESLint reports 8 errors in the two edited check files, the same 8 as at 9cc93359, and none in `src/account.tsx`.

I retook the 20 `pulse-lit-*.png` shots and looked at a zoomed crop of the song icon at 360, 390, 768, 1024 and 1280 px, light and dark. I did not open the 10 Live shots one by one.

### Left alone

- The first time Account opens after a launch, "+ Add a password" still appears only when the server answers. The base does the same.
- Part 4 is still held for Terry. `band-song-open` was not touched.

The result of the required checks is in FIX-379.md.
