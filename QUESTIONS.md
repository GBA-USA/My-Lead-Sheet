# Questions for CoS

## 2026-11-29 p3-save-on-exit: three checks the brief lists as must-pass are red, and the brief does not let me edit them

The brief's Checks list wants `check:song-start`, `check:song-info` and `check:view-pill` to exit 0. The brief does
not name them in its existing-check table, so "Do not touch ... every check not named above" applies. All three are
green on the base source (69a7843) and red on this branch. In each, the app does what this brief asks; the check's
steps assume the bar or assume that leaving a changed song asks nothing:

- `check:view-pill` **V5 stored values unchanged**: `timed out waiting for Save button after switching to Chords only`.
  The case reads the header's Save button, then uses Save as to store a Chords only version (around line 465). The
  bar is gone (t487u). Needed: re-aim it like the table's rows, so it reads the draft key and does "leave, Save in the
  question". X20 already pins the stored shape (`notation: "notes"` plus `chordsOnly: true`).
- `check:song-info` **I10 reading position held**, **I17 reading position held from the top**, **I12 odd text**:
  `the Song info row is on screen and not covered`. The case before them tries to leave Nashville by clicking a
  `Notes` button. That button no longer exists, so its `?.click()` does nothing, and the song stays changed. The next
  `openSong` goes through `#/songs`, the question asks over the page, and it covers the row the case taps. Needed:
  the cleanup taps `Chords`, or answers the question, or each case starts from a fresh phone.
- `check:song-start` **S9 plan section 4 cases 1 to 4**: `timed out waiting for chooser closes after picking BPM`.
  The case before it taps the 76 bpm chip on song 504, which is a real change to 504. Its next `openSong` goes
  through `#/songs`, so the question about 504 opens and stays over songs 505 and 508; X3 requires the question to
  name the song left. `DIALOG` is
  `document.querySelector("[role=dialog]")`, the first dialog, which is now the question, so "the chooser closes"
  never holds. Needed: answer or dismiss the question in `openSong`, or start S9 from a fresh phone.

I have not edited these three files. Please add them to the table (re-aim as above) or assign them to a follow-up cook.

## 2026-11-29 p3-save-on-exit: `check:save-model` goes red and is not in the brief's table

`scripts/check-save-model.ts` came after 4d4ba74 (commit 32655ea, "Formal model: Save / draft / sign-out replaces the
single-path checks"). It took over 11 cases from `check-ux-sheet-controls-save.ts`: the "401 while Save as is open"
cases, "a Revert on a full phone", "a pick on a full phone drops the stored draft", and the refused-Save cases. The
brief's existing-check table names those cases in `check-ux-sheet-controls-save.ts`, where they no longer are.

Its model `next` treats the header Save, Revert and the Save as sheet as observables. It also has a pick that drops the
draft. Terry removed the bar (t487u), and in this brief a pick asks first (X9). So the model fails on this branch, for
example:

- `Save shows while the draft differs after up: save should be true, the app has false`
- `the control for the move is on screen after revert: move should be "revert", the app has "no Revert to tap"`
- `the sheet plays the owner's draft after pick 0: shown should be 0, the app has 2`

The brief says "Do not touch ... every check not named above". I have not edited it. Its replacement cases are covered
here by X6, X7, X9, X11, X12, X13 and X19 in `check:save-on-exit`.

Needed: a CoS decision to either (a) retire `check:save-model`, with the cases it held mapped to the X cases above, as
the brief's table does for the rows it names, or (b) name a re-aim. The re-aim would put the question in the model's
moves (leave, Save, Don't save, later) in place of Save, Revert and Save as, and make a pick ask first. A follow-up cook
could own that.

Until then `check:save-model` is red on this branch. `npm run verify` and the Deep verify will show it.
