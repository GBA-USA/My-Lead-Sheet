# REPORT: live-speed-pill

## HANDOFF
GOAL: While a song scrolls, the speed control rests as one 44 px chip that shows the percent, so it stops covering lyrics. A tap opens the same minus, percent, plus control. It closes itself three seconds after the last tap.
DECIDED: Cook 9 of 14, wave 2. Same dark look and gradient. Merge waits for the operator's review.
REJECTED: a new stepper pattern; changing what a step does to the speed; changing the leader's corner pair on Band Live; a hit area under 44 px; editing `src/gig-live.css`, `src/hooks.ts` or `src/gig-corners.tsx`; a new library.
DONE MEANS: the song-page pill rests as a 44 x 44 chip, opens on a tap, and closes three seconds after the last tap. Checks outside the owned files that still pin the old always-open 56 px pill are named `REPIN-NEEDED` below.

Preview: `https://my-lead-sheet-preview.pages.dev`. Nothing was deployed, no `wrangler deploy`, no `--remote`, no secret read, `main` not touched.

Branch point: `53348fbb` on `mls-int-20261113`. `PLAN.md` was not in the repo or the uploads folder, so this cook followed the brief.

## What changed
| File | Change |
|---|---|
| `src/controls.tsx` | `SpeedSteps` with `readout` renders the song-page pill. Without `readout` the corner pair markup is unchanged. The pill loads through `lazyPart`, so the main script stays inside +0.2 KB. |
| `src/song-speed-pill.tsx` (new) | Chip at rest, minus / percent / plus when open. Pure `speedPillNext` over `(open, lastActionAt, focusInside, now)`. A tap closes after 3 s even if the button keeps focus. Keyboard focus holds it open. Escape closes and returns focus to the chip. |
| `src/song-controls.css` | `.scroll-speed` is 8 px from the right. Chip 44 x 44. Open at most 148 x 48, steps 44 x 44. `bottom` is unchanged. Reduced motion turns the open/close transition off. |
| `src/song-editor.css` | The kept-note lift uses the 48 px open height. |
| `scripts/check-live-speed-pill.ts` (new), `package.json` (one line) | Unit reducer, live Chrome cases, Band Live corners, editor note. |

`src/gig-live.css`, `src/hooks.ts` and `src/gig-corners.tsx` were not edited. The pill's `bottom` was not set here.

A tap used to leave focus on `+`, which counted as focus inside and blocked the 3 s close. Pointer focus no longer holds the pill open. Keyboard focus still does.

## Main script (`check:song-import` perf 1)
- Base `53348fbb`: `main script 272.98 KB gzipped, 0.78 KB over the branch point (847221 bytes raw)` / gzip 272979 bytes.
- Head: `main script 273.03 KB gzipped, 0.83 KB over the branch point (847279 bytes raw)` / gzip 273030 bytes.
- Delta from the branch point: **+0.051 KB**, inside +0.2 KB. Absolute size 273.03 KB is under the 287.2 KB cap (`MAIN_BASELINE_KB` 272.2 + 15).

The brief's 272.2 KB stop line is already below the branch point, as noted for PR #332. This cook used the +0.2 KB delta from `53348fbb`.

## Rule flips
None. `check:timing-autoscroll` and `check:bar` stayed green, so they were not re-pinned.

## REPIN-NEEDED
The brief allows re-pin only in `scripts/check-timing-autoscroll.ts` and `scripts/check-bar.ts`. These checks still expect the old always-open 56 px pill, 12 px from the right:

- `REPIN-NEEDED check:scroll-sync:230` rest state is one chip, not three buttons (`the group has 1 buttons, not − , the speed and +`). Log: `logs/check-scroll-sync.log`.
- `REPIN-NEEDED check:scroll-sync:260` song page sits 8 px from the right, not 12. Same log.
- `REPIN-NEEDED check:scroll-sync:1260` static markup of Scroll On no longer includes the speed group, because the pill loads with `lazyPart` and the Suspense fallback is empty. Same log.
- `REPIN-NEEDED check:p4-pins:592` song speed and Live speed still expect Scroll slower / readout / Scroll faster at 56 px. Log: `logs/check-p4-pins.log`.
- `REPIN-NEEDED check:unsaved-edit-guard:670` case 19 looks for Scroll slower on the closed pill. Log: `logs/check-unsaved-edit-guard.log`.

## Bite proof
Both were done in a spare copy, never on this branch.
- Render open at rest: `chip-size` goes red (`the control is 136.0 x 48.0 px, not 44 x 44`). `logs/bite-open.log`.
- Remove the focus rule: `keyboard` goes red (`it stays open while focus is inside`). `logs/bite-focus.log`.

## Runs
Headless Chrome on Linux. `q` was not on the path. Headless checks used the default `CHROME` (`/usr/bin/google-chrome`).

| Check | Result |
|---|---|
| `chip-size` / `lyrics-clear` on base | red: 184.0 x 64.0 px, covers 11776 square px. `logs/base-red.log` |
| `check:live-speed-pill`, three runs | all 14 cases ok. `logs/green-1.log`, `green-2.log`, `green-3.log` |
| `npm run build` | pass. `logs/build-head.log` |
| `check:song-import` | perf 1 ok. `logs/song-import-base.log`, `logs/song-import-head.log` |
| `timing-autoscroll`, `gig-corners`, `bar`, `stage`, `ux-theme-tokens`, `a11y-basics`, `chords`, `one-copy` | pass. `chords` first died on Chrome profile cleanup (`ENOTEMPTY`); a retry passed. Logs under `logs/check-*.log` |
| `scroll-sync` | red, see REPIN-NEEDED |
| `npm run verify` | not run, as the brief says |

Browser click-through at 390 px: chip 100%, tap opens, plus reads 105%, wait returns to a 105% chip, keyboard Enter holds it open, Escape returns to the chip.

## EDGE-CASES
PLAN.md was missing, so these ids are mapped from the brief's live cases:
- EC-14: opening the pill during a scroll still lets `steps-work` measure pace at 100% and 110%.
- EC-42: a step counts from the percent on screen (`steps-work`, `chip-shows-change`).
- EC-98: take hides the control (`take`).
- EC-77: Tab, Enter, focus hold, Escape (`keyboard`).
- EC-153: 360 to 1280 px, day and stage (`widths`, screenshots).

## Screenshots
`shots/chip-{360,390,1280}-{day,stage}.png` and `shots/open-{360,390,1280}-{day,stage}.png`.

## Not tested
- No real phone and no Safari.
- CI Deep verify on Linux is the gate after merge.
- Checks named under REPIN-NEEDED stay red until those files are re-pinned.

## Evidence
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| the pill no longer covers lyrics at rest | `chip-size`, `lyrics-clear`, screenshots | PASS | `logs/green-1.log`, `shots/` |
| the same stepper opens on a tap and closes itself | `opens`, `closes-itself`, `steps-work` | PASS | `logs/green-1.log` |
| keyboard and reduced motion work | `keyboard`, `reduced-motion` | PASS | `logs/green-1.log` |
| the leader's corners and the editor are untouched | `corner-pair-same`, `editor-note`, `take` | PASS | `logs/green-1.log` |
| widths and both themes hold | `widths` | PASS | `logs/green-3.log` |
| the main script holds | base 272.98 KB, head 273.03 KB, +0.051 KB | PASS | `logs/song-import-base.log`, `logs/song-import-head.log` |
| red on base | `chip-size` 184 x 64, `lyrics-clear` 11776 | PASS | `logs/base-red.log` |
| three green runs | 14 of 14, three times | PASS | `logs/green-1.log`, `green-2.log`, `green-3.log` |
| the check bites | open at rest; focus rule removed | PASS | `logs/bite-open.log`, `logs/bite-focus.log` |
| listed regression checks | timing-autoscroll, gig-corners, bar, stage, ux-theme-tokens, a11y-basics, chords, one-copy pass; scroll-sync red | FAIL | `logs/check-scroll-sync.log` |
| no deploy, no secret read | tool-log grep | PASS | this report |
| CI Deep verify | runs after merge into `mls-int-20261113` | UNPROVEN | GitHub Actions |
