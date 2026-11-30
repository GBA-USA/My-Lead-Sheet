VERDICT: (pending the fresh Opus judge)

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
