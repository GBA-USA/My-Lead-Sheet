# REPIN: live-bar-slim

Goal: make the checks that still pinned the old Live bar sizes match the slimmer bar, which was a deliberate change.
Only `scripts/check-stage.ts` and `scripts/check-ux-gig-view.ts` changed. No file in `src/` changed.

## Asserts

| Where | Old | New |
|---|---|---|
| `check-stage.ts:47` `SOLO_NAV.heights` | `[64, 64, 64]` | `[44, 44, 44]` |
| `check-stage.ts:48` `SOLO_NAV.chrome` (bar height past its count line) | `83` | `58` |
| `check-stage.ts:49` `SOLO_NAV.count` | `{ fontSize: "12px", lineHeight: "normal" }` | `{ fontSize: "11px", lineHeight: "12px" }` |
| `check-stage.ts:409-419` every stage bar target | fails any target with `height < 56` | fails any target with `height < 44` |
| `check-stage.ts:749` `StageBar` Prev, Scroll: Off, Next | `height: 64` each, exact | `height: 44` each, exact |
| `check-ux-gig-view.ts:144` `stageBar()`, gig-mode sheet | `button.height >= 63.5` | `button.height >= 44` |
| `check-ux-gig-view.ts:475` `#/live` bar | `button.height >= 63.5` | `button.height >= 44` |

Line 409's target list is the same: Previous song, Next song, Scroll: Off and undo, with at least 4 targets measured.

Words that changed with the numbers:
- `check-stage.ts` case title and message "at least 56 px tall" now say "at least 44 px tall". "each 64 px" now says "each 44 px". The comment above `SOLO_NAV` gives the new sizes.
- `check-ux-gig-view.ts` case title "Prev, Scroll, Next at 64 px" now says "at 44 px". Both messages say "at least 44 px tall". Two lines in the header comment say 44 px.

## Worth knowing

- The undo button is still 56 px (`.stage-btn` in `src/stage.css`). Line 409 now allows it to shrink to 44 px, as briefed. No assert in that case holds undo at 56 px any more.
- `scripts/check-one-copy.ts:40` still describes the stage bar as "at 64 px". That is a label, not an assert, so it was left alone.

## Other checks

No other check needed a re-pin among those run here. `check:band-chart-room`, `check:ux-band-page` and `check:ux-collapse-everywhere` passed on the branch. `check:p4-pins` and `check:scroll-sync` passed on the merged tree.
The full `npm run verify` was not run, because CI Deep verify on Linux is the gate for that.

## The new pins still catch a wrong size

| Pins | Bar buttons | Result |
|---|---|---|
| old `check:stage`, 3 re-pinned cases | 44 px (this branch) | all 3 red, on the old sizes only |
| new `check:stage`, 3 re-pinned cases | cut to 43 px in a scratch tree | all 3 red |
| new `check:ux-gig-view` | cut to 43 px in a scratch tree | red in 3 cases (gig sheet, gig sheet offline, `#/live`), each on the 43 px height |
| new, both checks in full | 44 px (this branch) | green |

The first try at the old pins failed before any assert, because the page missed its 1.5 s load limit on a cold build. The rerun gave the result above.
