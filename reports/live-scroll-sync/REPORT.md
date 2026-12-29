# REPORT: live-scroll-sync

## HANDOFF
GOAL: In a Band Live session the leader's Scroll pill and speed act on every phone. No drift, a stop stays stopped, and a phone that joins late lands at the leader's place.
DECIDED: The leader's Scroll button always works for the band. The band setting now only decides whether a count-in also starts the scroll. A follower's pill pauses and rejoins on that phone alone. The three checks that held the old rule are re-pinned (see Re-pinned checks). The main script's +0.52 KB is accepted.
REJECTED: a new source file to move code out of the main script, and cutting behaviour to save 0.2 KB.
DONE MEANS: every row of the Evidence table is PASS or accepted.

Nothing was pushed or deployed, and no PR was opened. `main` and Live were not touched.

## What changed for players
- **Leader.** Scroll starts all phones from the place on the leader's screen, within 1 s. A second tap stops them all. Minus and plus change the speed on every phone. When the chart ends, the band's scroll stops. Next opens the new song at its top, standing still, at 100%.
- **Follower.** The pill pauses this phone alone. The next tap puts it back at the leader's place. It has no speed steps and sends the room nothing.
- **Late phone.** It lands at the leader's place and keeps pace.
- **Own versions.** A player's own timing version or scroll percent changes nothing while the band's scroll runs. It applies again when that player scrolls alone.
- **Band settings.** "Scroll with the leader" now reads "A count-in also starts the scroll".

## This session
1. `chart-end` passed on its first run.
2. `own-timing` was wrong in its setup, and the code was right. It gave Mo an unsaved draft, but a band song is read only and never reads one, so Mo had no version of his own. The case now gives Mo a saved version in use. The 75 px/s assertion is unchanged and Mo reads 108 px/s. A new assertion holds Ana above 60 px/s, and she reads 76.
3. **A bug fixed in `src/hooks.ts`.** `check:mirror` failed three App cases on this branch and none on the base. The leader's count-in read the scroll's motion through a variable that had no value until a sheet had scrolled. The app always mounts both parts, so players would not have met it. The variable now starts with a value, and the three cases pass.

All runs below are on that final source, commit `aab56155`, unless the row says otherwise.

**Fix pass, Dec 28 2026.** `origin/mls-int-20261113` at `c5e1bd31` is merged in as `226001ac`. `package.json` keeps both `check:live-scroll-sync` and `check:live-speed-pill`. Three checks were re-pinned, and no app code was edited. `REPIN.md` has the runs on the merged tree.

## Evidence
| What | Result | Proof |
|---|---|---|
| New check on the base `dfb64e47` (reducer, places, walks and four live cases) | 12 FAIL. `solo-unchanged` is green there, as it should be | `logs/base-red.log` |
| New check, whole, three times | PASS, 25 of 25 each time | `logs/run1.log`, `run2.log`, `run3.log` |
| Largest gap between phones at 120% over 30 s, three runs | PASS, 26, 27 and 29 px against a limit of 40 | same logs, `speed-all` |
| `npx tsc -p worker`, `npm run build` | PASS, exit 0 | run logs `final-tsc-worker`, `final-build` |
| `check:live-session-menu`, alone | PASS on `b0fb520b`, one line of source before the final commit. Its earlier red did not repeat, so the base was not needed | run log `live-session-menu` |
| `check:gig-corners`, `look-ahead`, `scroll-sync`, `stage`, `chords`, `stage-selectors`, `live-stage-controls`, `live-session-server`, `gig-mode-sync-fixes`, `timing-autoscroll`, `song-import`, `one-copy`, `portable`, `edit-cleanup` | PASS | run logs `n-*`, `size-head` |
| `check:gig-plan`, `check:ux-gig-view` | PASS on `b0fb520b` | run logs `gig-plan`, `ux-gig-view` |
| `check:gig`, `check:mirror`, `check:band-settings`, on merge `226001ac` with the new pins | PASS, exit 0 each | `REPIN.md` |
| `check:live-scroll-sync`, `live-speed-pill`, `song-import`, `gig-plan`, `ux-gig-view`, on the same tree | PASS, exit 0 each | `REPIN.md` |
| Main script, absolute cap 287.2 KB | PASS, 273.24 KB, and 273.28 KB after the merge | `size-head`, `REPIN.md` |
| Main script, at most 0.3 KB over the base | Over, and accepted. Base 272.72 KB, head 273.24 KB, so +0.52 KB | `size-base`, `size-head` |

The size row was not chased. Session 3 took out each new piece in turn, and no single one saved more than 0.09 KB.

## Re-pinned checks
`REPIN.md` lists every old and new assert, the proof that the new pins catch the old refusal, and the search for other checks. No other check held the old rule.

**Follow-up, not done here.** `docs/gig-drills.md` drill 21 still says that with the setting off the leader's scroll is refused. That is now wrong. `src/data-kinds.ts:197` still uses the old name of the setting in words players can read.

## Rule flips, `scripts/check-gig-corners.ts`
| Case | Old | New |
|---|---|---|
| C4 | measures the rate right after the taps | waits for the speed to land on its bar line first. The limits are unchanged |
| C6 | speed taps send the room nothing, and the follower keeps its rate | six speed taps are six changes, and the follower's rate is the leader's 110% within 0.001. Text taps still send nothing |
| H6 | only clock pings leave the phone | exactly six `gig-op`, one for each speed tap, and pings |
| H8 | after the lead moves, the sheet is back at the band's own pace, 1 ± 0.1 | the band keeps the leader's 120%, 1.2 ± 0.1 |

## Bite proofs
Each was one change in a spare copy under temp, never on this branch.

| Change | Red |
|---|---|
| `scrollStart` refuses again when the setting is off | `start-all`: the three sheets don't move within 1 s. Also seven reducer cases |
| A follower's tap sends `scrollStop`, and `MAY.scrollStop` lets it through | `follower-sends-nothing`, and `follower-pause`, where Mo's phone sent `["scrollStop"]` and Lee's sheet stopped |
| `receive` ignores the epoch order | walks, S3 at SEED 20261228: Mo held a stop and shows the ended scroll again |

## Screenshots
`shots/` has the leader and a follower at 390 and 1280 px, in day and stage. I looked at all eight. The leader has the pill with minus and plus, and the follower has the pill alone. Nothing from this change is cut off or covered. The `widths` case also measures six widths in both themes.

At 390 px the leader's gold "You're leading" strip is not in view, while at 1280 px it is. This branch changes no CSS, and I did not check the base for it.

## Known limits
- **Resting gap of 26 px.** This is not drift. Ana's strip has a second row, so her sheet is 50 px shorter, and each phone keeps the sung line in the middle of its own sheet.
- With the click running, a new speed waits for the next bar line. The percent shows at once.
- `src/live-session-menu.tsx:218` (not owned) still counts in at 100%, whatever speed is shown.
- **A stop can come back in one case.** A phone that takes the lead without having heard the stop brings its running scroll with it. That is `receive`'s existing order. The walks allow only this case, and it came up 248 times in 500 walks.
- **An older hole, not touched.** If a hand-off is accepted but its offer never reached the room, the room refuses the new leader for good while every phone follows them (seed 20261242). It needs its own fix.

## UNPROVEN
- Real phones. Every run was headless Edge on Windows.
- A song with no BPM and no length. It should get the leader's speed, but a late phone is not placed. Read in the code, not tested.
- The full `npm run verify`. CI on Linux is the gate.
