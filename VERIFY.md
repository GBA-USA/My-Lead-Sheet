VERDICT: FAIL
P1 | CLASS=ui-rule-5 | src/metronome-sheet.tsx:31 | The hold still opens a second settings area with the same names as the one settings door. The sheet's h2 is "Metronome" and its nudge row reads "Dot sync" (src/metronome-view.tsx:407). Settings has a "Metronome" group (src/personal-settings.tsx:35) with a "Dot sync" row (:39). Rule 5 says "no two settings areas with overlapping names", and the icon map says dot sync lives behind the one door. M8 itself proves the sheet shows this "Dot sync" row ("the sheet's nudge reads Settings' Dot sync On"). QUESTIONS.md:14 says the sheet "repeats none of Metronome sound, Beat dot and Dot sync" and asks only about rules 2, 7 and 9. So this part of the departure is not asked and not honest. The speed-width reason is measured and true (judge probe: row 336 px, used 275 + 2 x 8 gap, 45 free).
P2 | CLASS=touch-hold | src/hooks.ts:419 | A real touch hold opens the sheet and the lift closes it. Probe .verify-logs/judge1/probe.ts (log probe2.log, Input.dispatchTouchEvent at 360 px): the sheet is open at 650 ms (sheets=1). On lift Chrome sends "mousedown/mouseup/click DIV.bottom-backdrop", so the backdrop closes it (sheets=0), and the same happens at 1500 ms. The hook swallows only a click that reaches the button (onClickCapture), but the new backdrop now sits under the finger. Every check holds with the mouse (scripts/metronome-page.ts:46, where the click goes to BODY), so M6/M7 and all 11 helper callers miss the finger path the helper's own doc names. A phone that sends a click after a long press can never reach the speed, which has no other door.
P2 | CLASS=test-gap | scripts/check-metronome-icon.ts:333 | The brief Rules say "Cover the odd inputs: … two fast taps, a tap during the hold of another finger", and no case does either. Judge probe: two 40 ms taps 80 ms apart step off→dot (works, unpinned). A second finger tapping the icon during a hold fires the first finger's onPointerUp cancel (src/hooks.ts:438), so nothing opens and nothing steps (T3b). That rule may be right or wrong, but no test decides it.
Judge nits:
P3 | CLASS=echo-guard | src/hooks.ts:446 | The menu key within 1 s of an earlier open is ignored. Probe T4a: Shift+F10 opens, Close, menu key → contextmenu fires and sheets=0. After 1.2 s it opens. The guard is equivalent for M7 (mutant M7b green), so it buys only this lost press.
P3 | CLASS=stale-case-name | scripts/check-ux-metronome-sheet.ts:342 | The case name still says the sheet and the pill "read and write the same two settings". The body now asserts the sheet holds neither and the pill writes nothing, and "Settings shows its Sound on" comes right after choosing it in Settings, which is near-tautological. This is within the Nov 27 brief change, so not a P0.
P3 | CLASS=weaker-step | scripts/check-metronome.ts:367 | The refused-resume tap now starts at sound only, so the "no dot" half of offWithNoDot cannot fail on that tap. The off half still guards it.
P3 | CLASS=owner-decision | src/metronome-view.tsx:227 | The stage beat pill shows only if a song's own clock was left running (pre-existing, sheet.tsx:36). M14 mounts BeatDot by hand. QUESTIONS asks about it, honestly.
Judge checks: npm run build 0. check:metronome-icon 16/16 ok (.verify-logs/judge1/icon-run1.log). check:portable, check:one-copy and check:metronome exit 0. The fail-before log and mutation summaries were read (18/19 red, M7b equivalent). The existing-check edits keep their asserts, with no dropped case or wider timeout (no P0). Safety fact holds: gig-live.ts/.tsx, stage-bar.tsx, metronome-audio.ts, App.tsx, sheet.tsx and worker/ are untouched, a stage tap goes setPrefs→return before toMode (metronome-view.tsx), and M14 is ok.

# p5-metronome-icon self-pass (cook's own, 2026-11-29), against origin/mls-int-20261113

Assumed wrong and looked for these:
- A solo tap that reaches `saveMetronomePrefs`: there is none. `step` → `toMode`, which only sets the mode and the
  audio sound flag. Mutant M5a (save in `toMode`) turns M5 red.
- A stage pill tap that sets `playing`: there is none. `stageStep` → `setPrefs`, which returns before `toMode` on the
  stage. Mutant M14 (call `toMode` too) turns M14 red at "leader tap 4: no count-in and no stop is sent".
- A hold that also taps: the click after a fired hold, or after a press that moved, is swallowed. Mutants M6b and M6c
  turn M6 red.
- Width and theme: 360 and 390 px in M12; light and dark shots; the lamp's contrast against the lit button (stage 3.25,
  day 4.37, contrast 4.44, all above 3:1; M4 reads only the body).
- The mutation column: 18 of 19 red. M7b (the 1 s echo guard removed) stays green because it is equivalent here (see
  the P3 below).
- Every changed line in the existing checks: they change steps (tap or hold through `scripts/metronome-page.ts`) and
  the expected order, names and storage that the new behavior defines. No case dropped, no timeout widened.

Fixed in this pass:
- P2 | CLASS=portable | src/metronome.ts:70 | the order's comment named a person; check:portable failed with
  `terry-or-gba: Terry`. Fixed in e2c2bcc, and check:portable now exits 0.
- P2 | CLASS=ui-rule-9 | src/metronome.css:63 | the sheet's − bpm + buttons were painted square on a surface color
  over the app's `.step`, unlike the Transpose stepper. Seen in the 360 px sheet shot. Fixed in 1bb1581: the sheet's
  buttons are the app's `.step` only.

Nits:
- P3 | CLASS=owner-decision | src/controls.tsx:367 | the hold opens the Metronome sheet, not Settings at its Metronome
  group (the brief change of Nov 27). Commit 1's M6, M7 and M10 lock it. Measured: row 2 at 360 px has 45 px free and
  the stepper needs 223.5 px. QUESTIONS.md top entry.
- P3 | CLASS=owner-decision | scripts/check-metronome-icon.ts:531 | M14 uses a page-side band room, not the real Worker
  the brief named. QUESTIONS.md.
- P3 | CLASS=equivalent-mutant | src/hooks.ts:446 | removing the echo guard is not visible for this sheet, because the
  sheet's open state is one value and an early `contextmenu` cancels the timer. The guard keeps the hook's own contract
  (one `onHold` per hold) for a later caller whose `onHold` is not idempotent.
- P3 | CLASS=dead-css | src/styles.css:1647 | the pad and old stepper rules lose their last user. This brief owns only
  the `.metronome-pill` rules there. QUESTIONS.md asks the cleanup cook.
- P3 | CLASS=laptop-only | scripts/check-ux-sheet-controls-save.ts, scripts/check-ux-metronome-sheet.ts | the chord x
  pin reads 112.00 against the Linux 109.59 on this laptop, and the same on the untouched base 69a7843. It must be read
  on Linux.
