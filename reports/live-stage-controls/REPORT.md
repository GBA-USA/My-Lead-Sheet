# REPORT: live-stage-controls

## HANDOFF
GOAL: On Band Live every phone has a working metronome button, and a button that says Leave (band member) or End (leader). One tap, one question. Nothing opens a menu whose rows are all off.
DECIDED: The metronome icon and the exit sit on the gig's top bar, the exit in the place of the song's ⋯. The icon, the exit's question and what follows it load with the ••• panels, so the main script grows by 0.44 KB. Leaving lands on the band page (a guest lands on the gig's page). Merge waits for CoS.
REJECTED: a second metronome, a new op or any change to `src/gig-state.ts` or `src/gig-live.tsx`, a hold to exit, a Leave that is off, an exit only in the drawer or •••, a third row in the top bar.
DONE MEANS: every row of the Evidence table is PASS, and what could not be tested here is listed as UNPROVEN.

Preview: `https://my-lead-sheet-preview.pages.dev`. Nothing was deployed, no `wrangler deploy`, no `--remote`, no secret read, `main` and Live not touched.

## What changed
**Leader.** The metronome button counts the band in and stops it for everyone. It reads on while the band's click runs, whoever started it, so it agrees with Count in and Stop in the drawer. On a song with no tempo it asks for one first. End asks "End Live for everyone?" with Keep playing and End for everyone.

**Band member.** The metronome button turns the band's click off or back on for that phone alone and sends nothing. With the click stopped it can be turned on ahead of the count-in. Leave asks "Leave the live session? The band keeps playing." with Stay and Leave. A guest has the same two buttons, and no •••, which would have opened on nothing.

**•••.** Keeps the asks, the roster, Hand off, Change backup and Take the lead. Leave and End are gone from it.

| File | Change |
|---|---|
| `src/live-exit.tsx` (new) | The Leave / End button, and which word a phone gets |
| `src/live-session-menu.tsx` | Leave and End rows out. The gig's metronome button and the exit's question in |
| `src/stage-bar.tsx` | The icon beside the key and BPM. ••• is hidden when it would be empty. The lazy panels load through one hook |
| `src/App.tsx` | The exit in place of ⋯ on a gig. 424 lines, same as before |
| `src/controls.tsx` | The word `export` on `MetronomeButton` |
| `src/metronome-view.tsx` | CoS approved this file, gig route only. `toggleBand` mutes the band's click on this phone for this gig and saves nothing. Any tap on the gig stage unlocks sound |
| `src/gig-live.css`, `src/settings.css`, `src/stage.css` | One row from 600 px, two rows below it |
| `scripts/check-live-stage-controls.ts` (new), `package.json` (one line) | The new check, 19 cases, two real phones on a real local Worker |

**A bug found on the way.** A phone that got back into the gig by itself after a reload stayed silent for the whole gig, because the browser had never been tapped. Any tap there now lets it sound. Case `locked-sound`.

## Main script (`check:song-import` perf 1)
- Base `1f6a3839`: 272.53 KB gzipped (272,526 bytes).
- Head: 272.98 KB gzipped (272,979 bytes). **+0.44 KB**, inside the brief's +0.5 KB.
- For CoS: the brief also says to stop above 272.2 KB. The base is already over that, since #332 made 272.2 the baseline and the check's cap 287.2. I went by the +0.5 KB rule.

## Rule flips
Each is in a check the brief allows to be re-pinned.

| Check | Old | New |
|---|---|---|
| `check-stage.ts` (two asserts) | a member's and the backup's ••• has `leave`, `cancel` | `cancel` only |
| `check-live-session-menu.ts` roster-shows | a guest's ••• has Leave only | a guest has Leave on the top bar and no ••• |
| same, hand-off | the leader's ••• has `end`, and `leave` off | the top bar says End, and Leave once the lead is handed off |
| same, player-leaves | lands on the gig's page | lands on the band page |
| same, leader-must-hand-off | Leave is off and says why | the leader has End and no Leave anywhere, and End waits for an answer |
| same, end-for-all | a hold on End | End, then End for everyone |
| same, offline | "No signal, so the gig is still on." and "Hold to try again" | "Ending needs a signal, so the gig is still on." and "Try again" |
| `check-metronome-icon.ts` M14 | no metronome icon on the stage | exactly one, on the stage's top bar |

No `REPIN-NEEDED`: no check outside the brief's list went red because of this change.

## Bite proof
Both were done in a spare copy, never in this branch.
- The metronome not mounted on a gig: `metronome-leader` goes red (`logs/bite-metronome.log`).
- Leave back in ••• only: `leave` and `menu-keeps-rest` go red (`logs/bite-leave.log`).

## Runs
Headless Chromium 158 on Linux, Node 24, on the final code unless noted.

| Check | Result |
|---|---|
| `check:live-stage-controls` on base | expected red: 18 of 19 cases fail |
| `check:live-stage-controls`, three runs in a row | 19 of 19 each time |
| The brief's list: live-session-menu, live-session-server, stage, stage-selectors, gig, metronome, metronome-icon, metronome-start, edit-cleanup, ux-gig-view, screens, a11y-basics, chords | all pass |
| `check:song-import` | main script line passes. `perf 2` fails on this slow machine on base (6139 ms) and head (6028 ms) alike, against 5 s |
| Also run: gig-corners, leader-drawer, mirror, gig-mode-sync-fixes, look-ahead, live-banner, live-choice, song-chrome-unlock, gig-end-first-open, guest, settings-panel, sync-rating, scroll-sync, timing-autoscroll, ux-layout-fix, ux-collapse-everywhere, ux-theme-tokens, theme-river, one-copy, check-names, p4-pins, styles-text, portable | all pass |
| `tsc --noEmit` | clean |
| `npm run verify` | not run, as the brief says. CI's Deep verify runs after the merge |

edit-cleanup and one-copy went red when run beside a check with a local Worker, on a file in `worker/.wrangler/tmp`. Alone they pass.

## EDGE-CASES rows
The brief's rows, each a case of the new check: EC-44, 51, 59, 77, 108, 153, 169 (`no-signal`: an answer that never comes locks nothing), 170 (`words`: no End before a phone is known to lead), 174, 193, 256 (every refusal line is shown by a named case). Four new rows are in `EDGE-CASES-row.md`.

## Not tested, and good to know
- No real phone and no Safari. Everything ran in headless Chromium, so sound on an iPhone is unproven.
- The end of a gig was timed between two test browsers on one machine, not over a phone network.
- With the panels' script not loaded (no signal on first open), the icon is missing until it loads, and the exit says to check the signal and try again.
- The gig's own page keeps its End, unchanged.
- When someone takes over the lead, the band's click still stops. That was so before.

## Evidence
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Red on base | 18 of 19 cases fail by name | PASS | `logs/base-red.log` |
| Leader's metronome button | `metronome-leader`, `metronome-drawer`, `no-tempo` | PASS | `logs/green-1.log` |
| Member's metronome button | `metronome-follower`, `follower-armed`, `locked-sound` | PASS | `logs/green-1.log` |
| Leave and End, one tap and one question | `leave`, `end`, `stay`, `end-refused`, `end-refused-first`, `handed-the-lead`, `gig-ended-elsewhere`, `no-signal` | PASS | `logs/green-1.log` |
| No menu of dead rows | `no-dead-dots`, `menu-keeps-rest` | PASS | `logs/green-1.log` |
| Fits 360 to 1280 px, day and stage | `widths`, and `shots/` looked at by eye | PASS | `logs/green-1.log` |
| Three green runs | 19 of 19, three times | PASS | `logs/green-1.log`, `green-2.log`, `green-3.log` |
| The check bites | two deliberate breaks go red | PASS | `logs/bite-metronome.log`, `logs/bite-leave.log` |
| Main script within +0.5 KB | 272,526 to 272,979 bytes | PASS | this report |
| No deploy, no secret | none run or read | PASS | this report |
| Works on a real iPhone and Android phone | not possible here | UNPROVEN | none |
| CI Deep verify | runs after the merge into `mls-int-20261113` | UNPROVEN until then | GitHub Actions |
