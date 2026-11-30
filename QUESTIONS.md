# Questions for CoS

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
