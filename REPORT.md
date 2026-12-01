# PR #154 focused fix: Settings closes after a menu-key open (M7, M18, M22 on Linux CI)

## HANDOFF

- GOAL: Make PR #154 (p5-metronome-icon, branch cook/p5-metronome-icon, head 2d7900f) pass check:metronome-icon M7, M18 and M22 on Linux/CI so Settings closes after a menu-key or long-press contextmenu open, then pass a fresh Deep verify and merge into mls-int-20261113.
- DECIDED: Terry Dec 1, 2026, 10:54 AM ET (card t1014s4842): one more focused fix, this scope only. claude-opus-5-5, effort high, 90-minute cap, context 140K. Work in this detached worktree at 2d7900f; commit here; the launcher plain-pushes cook/p5-metronome-icon and re-queues a fresh Deep verify. If that verify FAILs, park PR 154 for good and tell Terry.
- REJECTED: weakening, skipping, renaming or loosening any check; retries, wider timeouts or looser until() waits; new product behavior outside the Settings-close path; a new PR; force-push; Preview or Live; touching main or Brian's repo; editing PR #155; merging current int.
- Ruled out: a green Windows run as done; redoing the f80d901 pointer/click-swallow work unless comparison shows it is the cause; naming this cook -fix-deep; a fourth fix.
- DONE MEANS: (0) comparison map and cause here; (1) a case red on this head, green after; (2) build, check:portable, check:metronome-icon exit 0, three runs if possible; (3) one EDGE-CASES row; (4) this report.
- SOURCE: CI run 46598341398 at 2d7900f, scripts/check-metronome-icon.ts closePanel().
- NEEDS TERRY: none (but see "Premise" below: the cause is in the check, not the product).

## Map (written before any change)

### What CI says

| Run | Head | Deep verify | check:metronome-icon |
|---|---|---|---|
| 46564648407 | 844d1fb (PR tip before the int merge) | success | green |
| 46592988722 | 5c98758 (merge of 844d1fb + int 4bd95af, #152 drawer in) | success | `check:metronome-icon 0 98s 1` (green, first attempt) |
| 46598341398 | 2d7900f (5c98758 + f80d901) | failure | `1 281s 2`: M7, M18, M22 "timed out waiting for Settings to close over the song at #/settings/song/801", same 3 on the retry |

So the #152 merge is not the cause: the merge head 5c98758 already holds src/stage-bar.tsx and src/stage.css and passed
check:metronome-icon on Linux. The break arrives with f80d901 (5c98758..2d7900f).

### Files per range

- 844d1fb..5c98758 (the int merge): FIX-PROOF.txt, REPORT.md, VERIFY.md, package.json, scripts/check-leader-drawer.ts,
  scripts/check-setlist-builder.ts, src/band-setlist-view.tsx, src/library-lists.tsx, src/setlist-builder-model.ts,
  src/setlist-builder.css, src/setlist-builder.tsx, src/setlist-runtime-total.tsx, src/stage-bar.tsx, src/stage.css.
  Nothing on the Settings open or close path (settings.tsx, settings.css, controls.tsx, hooks.ts unchanged).
- 5c98758..2d7900f (f80d901): src/hooks.ts (useHold judges a press by its event times, swallow per pointer id),
  src/metronome-view.tsx (one comment), scripts/check-metronome-icon.ts, scripts/check-gig-check-in.ts, scripts/chrome.ts
  (EPERM-tolerant profile cleanup).

### How the menu key opens Settings

M7, M18 and M22 send the menu key as `icon.dispatchEvent(new MouseEvent("contextmenu"))`. `useHold.onContextMenu`
(src/hooks.ts) prevents the browser menu and calls `fire()`; with no press down it adds nothing to `swallow` and calls
`onHold`, which is `openSettings(METRONOME_GROUP)` (src/controls.tsx:372). Settings mounts `dialog.settings-panel`
(src/settings.tsx:204) and scrolls its Metronome group under the sticky header.

### How Close is meant to close it

Close is the header's `button[aria-label=Close]` with `onClick={closeSettings}` (src/settings.tsx:207). closeSettings
puts the song back in the address, the panel unmounts, and the song's metronome icon is back. Nothing in useHold
touches that button: its handlers sit on the icon only.

### What breaks it

`.settings-panel` slides in over 220 ms from `translateX(100%)` (src/settings.css:233, :263); `prefers-reduced-motion:
reduce` turns that off (src/settings.css:474). Linux CI Chrome runs with motion; laptop Edge reports reduced motion.

f80d901 changed the check, not only the hook. Before it, M7 and M18 slept 300 ms after the menu key, then asserted
Settings and tapped Close: by then the 220 ms slide was over. f80d901 replaced each `sleep(300)` with a 50 ms poll
`until(SETTINGS_AT_METRONOME)` and added M22's menu-key part the same way, so `closePanel()` now measures Close's
rect within a frame or two of the panel mounting, while it is still sliding in from the right. `touch()` reads
`getBoundingClientRect()` once and taps that point one CDP round trip later. The panel has moved left meanwhile, so the
tap lands to the right of Close (at 360 px it can land off the panel's button entirely). Close never gets a click, the
address stays `#/settings/song/801`, and the until() times out. On Windows the slide never runs, so the stale point is
the real point and the cases pass. That is why three Windows runs at f80d901 were green and CI is red every time.

## Premise

The handoff's premise was "the #152 merge broke the product's Close path". CI history refutes it (5c98758 green).
The product's Close path is unchanged and works; the check taps a moving target. The fix is in the check's tap helper,
and the proof is a check that runs with CI's motion on the laptop too.

The premise was tested directly before any fix: with motion pinned, removing `.settings-panel`'s slide (scratch
mutation, reverted) turns M7, M18 and M22 green on this head. The slide alone decides them.

## Fix

Two commits on 2d7900f, check-only. No product file changed (`git diff 2d7900f -- src` is empty).

1. 3be7285, test first. `scripts/check-metronome-icon.ts` pins `prefers-reduced-motion: no-preference` (`MOTION`)
   on all three sites and restores it after M12's reduced-motion probe, so the laptop runs what Linux CI runs.
2. c09c931, the fix. `touch()` waits for finite running animations on the target or its ancestors to finish, then
   scrolls it into view, measures, and taps. closePanel()'s until(), its 8 s limit and every assertion are unchanged.
   No retry was added. The wait is the slide itself (220 ms); an infinite animation (the beat dot) is never awaited.

Why the check, not the product. The product's Close path is unchanged since 5c98758, which passed on CI. The slide is
the shipped design (06cc00a "Settings slides in as a panel"). Removing it would be new product behavior the handoff
rejects. A person aims at where Close is, so a tap measured one frame into a slide is not a thing a player does.

## Red, then green (all logs in runs/...fix-focused_20261201-110419/tool-logs)

| Run | Tree | Result |
|---|---|---|
| red-motion | 2d7900f + 3be7285 | exit=1, `FAIL M7`, `FAIL M18`, `FAIL M22`, each "timed out waiting for Settings to close over the song at #/settings/song/801" (CI's text) |
| mut-noslide | 3be7285 + `.settings-panel { animation: none }` | exit=0, M7 M18 M22 ok (premise test, reverted) |
| green-1 | c09c931 | exit=1, M7 M18 M22 ok; `FAIL M23` "a tap through a busy page: data-state reads off, not sound (Settings panels open: 1)" |
| green-2 | c09c931 | exit=1, M7 M18 M22 ok; `FAIL M12` "1280 px tap 2: data-state reads sound, not dot (Settings panels open: 1)" |
| green-3, green-4, green-5 | c09c931 | exit=0, 24 ok each, three in a row |
| mut-close-dead | c09c931 + Close's onClick removed | exit=1, FAIL M6 M7 M15 M17 M18 M19 M22 M23 (the fixed tap still guards Close) |
| build, build3 | c09c931 | exit=0 |
| portable | c09c931 | exit=0 |

## Open: M12 and M23 on the laptop under motion

Runs green-1 and green-2 each failed one case where a 40 ms CDP touch tap on the icon opened Settings instead of
stepping. That is `useHold`'s busy-page judgment from f80d901 (src/hooks.ts `due`, `BUSY_GAP_MS`). Those taps go
through `tapIcon` in scripts/metronome-page.ts, not the `touch()` this fix changed, so the motion pin is the only
change of mine that reaches them.
Each case passed in the other five motion runs on this machine, and CI passed both in both attempts at 2d7900f (with
motion). The handoff rules out reworking the f80d901 hold timing, so I left it alone. If the fresh Deep verify fails
M12 or M23, that is this, not the close path: a press delivered late enough that the hook's 500 ms timer fires with
no frame gap it can see.

## Lessons

- test-pair: the happy path is M7/M18/M22 green; the failure case is mut-close-dead (a dead Close fails 8 cases).
- state-machine: the bad transition here is a tap during the panel's entrance; M18 also runs open, Close, reopen.
- layout-width, hit-target, stale-ui, data-shape: no screen, control, shared state or stored shape changed.

## Principles

- Attack the Premise: the handoff assumed the #152 merge broke Close. CI history (5c98758 green) and the no-slide
  mutation tested it before any fix, which moved the fix from the stage bar to the check's tap helper.
- Fix Root Causes: reproduce first (motion pinned), and fix the pattern. `touch()` serves every Close in the check,
  so one helper change covers M7, M18, M22 and the other closePanel/closeSheet callers.

## EDGE-CASES

EC-60 appended to cooks\EDGE-CASES.md and copied to cooks\reports\pr154-focused-fix\EDGE-CASES-rows.md.
