# REPORT: live-speed-pill

## HANDOFF
GOAL: While a song scrolls, the speed control rests as one 44 px chip that shows the percent, so it stops covering lyrics. A tap opens the same minus, percent, plus control. It closes itself three seconds after the last tap.
DECIDED: Cook 9 of 14, wave 2. Same dark look and gradient. Merge waits for the operator's review.
REJECTED: a new stepper pattern; changing what a step does to the speed; changing the leader's corner pair on Band Live; a hit area under 44 px; editing `src/gig-live.css`, `src/hooks.ts` or `src/gig-corners.tsx`; a new library.
DONE MEANS: the song-page pill rests as a 44 x 44 chip, opens on a tap, and closes three seconds after the last tap. Checks that failed only because they pinned the old always-open pill are re-pinned under Terry's Dec 10 rule. Every changed assert is under Rule flips.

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
| `scripts/check-scroll-sync.ts`, `scripts/check-p4-pins.ts`, `scripts/check-unsaved-edit-guard.ts` | Re-pinned only where they asserted the old pill shape, names, or closed rest state. Speed steps, pace, focus, and take-hidden asserts are unchanged. |

`src/gig-live.css`, `src/hooks.ts` and `src/gig-corners.tsx` were not edited. The pill's `bottom` was not set here.

A tap used to leave focus on `+`, which counted as focus inside and blocked the 3 s close. Pointer focus no longer holds the pill open. Keyboard focus still does.

## Main script (`check:song-import` perf 1)
- Base `53348fbb`: `main script 272.98 KB gzipped, 0.78 KB over the branch point (847221 bytes raw)` / gzip 272979 bytes.
- Head: `main script 273.03 KB gzipped, 0.83 KB over the branch point (847279 bytes raw)` / gzip 273030 bytes.
- Delta from the branch point: **+0.051 KB**, inside +0.2 KB. Absolute size 273.03 KB is under the 287.2 KB cap (`MAIN_BASELINE_KB` 272.2 + 15).

The brief's 272.2 KB stop line is already below the branch point, as noted for PR #332. This cook used the +0.2 KB delta from `53348fbb`.

## Rule flips
`check:timing-autoscroll` and `check:bar` stayed green, so they were not re-pinned. The five asserts below failed only because they pinned the old always-open pill. Behavioral asserts for speed steps, pace, focus, and take-hidden were left as they were.

### `scripts/check-scroll-sync.ts`
- Line 230. Old: `if (group.buttons.length < 3) wrong.push(\`the group has ${group.buttons.length} buttons, not − , the speed and +\`)`. New: `if (group.buttons.length !== 1 || group.buttons[0].name !== "Scroll speed, 100%") wrong.push(\`the group has ${group.buttons.length} buttons (${group.buttons.map((b) => b.name).join(", ")}), not one chip named Scroll speed, 100%\`)`. The 44 px tap-target loop, blocked-tap checks, and Next still run.
- Line 260. Old: `Math.abs(right - 12) > 0.5` and the message `not 12 and ${12 + phone.bottom}`. New: `Math.abs(right - 8) > 0.5` and the message `not 8 and ${12 + phone.bottom}`. Bottom stays `12 + phone.bottom`.
- Line 1256 title. Old: `the speed buttons are at least 48 px and reachable while scrolling`. New: `the speed buttons are at least 44 px and reachable while scrolling`.
- Line 1259. Old: `const group = on.match(/<div class="scroll-speed"[^>]*>([\s\S]*?)<\/div>/); assert(group, "Scroll: On shows the speed group")`. New: that pair is gone. Static markup of Scroll On no longer holds the group, because the pill loads with `lazyPart`.
- Lines 1262–1268. Old: find Scroll slower and Scroll faster in that static group, then `assert(sizes.length > 0 && Math.max(...widths) >= 48 && Math.max(...heights) >= 48, ...)`. New: for `.speed-chip`, `.scroll-speed .step`, and `.scroll-speed .speed-readout`, `assert(widths.length > 0 && heights.length > 0 && Math.max(...widths) >= 44 && Math.max(...heights) >= 44, ...)`.
- Line 1269. New assert, no old counterpart: `assert(groupRules.some((each) => /(?:^|;|\s)right:\s*8px/.test(each)), "the group sits 8 px from the right edge")`.
- Kept: Scroll Off hides the group, the Scroll pill still reads Scroll: On, the group is `position: fixed`, and no rule hides the group.

### `scripts/check-p4-pins.ts`
- Line 592. Old: `"song speed": 56, "Live speed": 56`. New: `"song speed": 44, "Live speed": 44`. Corner speed stays 56. The P1 box loop still requires each rest button to match that size.
- Lines 597–598. Old: `"song speed"` and `"Live speed"` buttons `["Scroll slower", "Speed 100%. Tap for 100%.", "Scroll faster"]`. New: buttons `["Scroll speed, 100%"]`, texts `["100%"]`.
- Line 617. Old: `g!.buttons[1]?.text === "100%"` with `the readout reads`. New: `g!.buttons[0]?.text === "100%"` with `the chip reads`.
- Setup, not a weakened step assert: `openSongPill()` taps `.speed-chip` when the pill is closed, then waits for Scroll slower. P2 calls it before each song-speed sequence and after a song change. P4 calls it before look, `toEnd`, and `fromEnd`, so the open-step look pins still measure the open control. `speedWant` is unchanged: readout `${p}%`, label `Speed ${p}%. Tap for 100%.`, 5% steps, 50% and 150% ends.

### `scripts/check-unsaved-edit-guard.ts`
- Case 19 title. Old: `... Scroll slower, the speed readout, Scroll faster, Keep editing and Discard changes are each the top element ...`. New: `... the speed chip opens, then Scroll slower, the speed readout, Scroll faster, Keep editing and Discard changes are each the top element ...`.
- Lines 666–670 and the two width loops. Old: case 19 probed Scroll slower on the closed pill. New: `openChip()` taps the chip named `Scroll speed, <percent>` and waits for Scroll slower, then the same top-element probes and the same real taps run. Kept: Scroll slower leaves 95%, the readout returns 100%, Scroll stays on, the note stays, and the unsaved change stays kept.

## Bite proof
Both were done in a spare copy, never on this branch.
- Render open at rest: `chip-size` goes red (`the control is 136.0 x 48.0 px, not 44 x 44`). `logs/bite-open.log`.
- Remove the focus rule: `keyboard` goes red (`it stays open while focus is inside`). `logs/bite-focus.log`.

## Runs
Headless Chrome on Linux. `q` was not on the path. Headless checks used the default `CHROME` (`/usr/bin/google-chrome`).

| Check | Result |
|---|---|
| `chip-size` / `lyrics-clear` on base | red: 184.0 x 64.0 px, covers 11776 square px. `logs/base-red.log` |
| `check:live-speed-pill`, three runs, then after the re-pin | all 14 cases ok. `logs/green-1.log`, `green-2.log`, `green-3.log`, `logs/green-repin.log` |
| `npm run build` | pass. `logs/build-head.log` |
| `check:song-import` | perf 1 ok. `logs/song-import-base.log`, `logs/song-import-head.log` |
| `timing-autoscroll`, `gig-corners`, `bar`, `stage`, `ux-theme-tokens`, `a11y-basics`, `chords`, `one-copy` | pass. `chords` first died on Chrome profile cleanup (`ENOTEMPTY`); a retry passed. Logs under `logs/check-*.log` |
| `scroll-sync`, `p4-pins`, `unsaved-edit-guard` after the re-pin | pass. `logs/check-scroll-sync.log`, `logs/check-p4-pins.log`, `logs/check-unsaved-edit-guard.log` |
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

## Files
Against `53348fbb`, every changed path is on the brief's FILES line, one of the three re-pinned checks, or under `reports/live-speed-pill/`, except `src/song-speed-pill.tsx`. That file is the lazy chunk that keeps the main script inside +0.2 KB. Untracked `artifacts/song-timing-*.png` screenshots were removed. No lockfile changed.

## Not tested
- No real phone and no Safari.
- CI Deep verify on Linux is the gate after merge.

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
| listed regression checks | timing-autoscroll, gig-corners, bar, stage, ux-theme-tokens, a11y-basics, chords, one-copy, scroll-sync, p4-pins, unsaved-edit-guard pass | PASS | `logs/check-scroll-sync.log`, `logs/check-p4-pins.log`, `logs/check-unsaved-edit-guard.log`, `logs/check-timing-autoscroll.log`, `logs/check-bar.log`, `logs/check-gig-corners.log` |
| no deploy, no secret read | tool-log grep | PASS | this report |
| CI Deep verify | runs after merge into `mls-int-20261113` | UNPROVEN | GitHub Actions |
