VERDICT: PENDING (self-check below; the Opus judge writes line 1)

# p3-save-on-exit self-check (cook, pass 2, after judge round 1)

Judge round 1 said FAIL. What was done with each finding:
- P1 four red checks outside the owned files: still open, blocked on CoS (QUESTIONS.md). Not edited, per the brief.
- P1 evidence missing: the mutation list is now complete (below), with three green runs of check:save-on-exit on dc0944f.
- P2 the kept old-rows case read the draft key it had just seeded: fixed in dc0944f. The case now proves the draft
  counts as a change by asking on leaving, the same fact the removed Save button showed.
- P2 no focus trap: fixed in dc0944f. The new case "X16 focus kept" failed first (`[true,true,false,true,true,false]`)
  and passes with the fix.
- P2 check:ux-sheet-controls-save only from a temp copy: still true. Its line 15 (`node_modules/.bin/tsc`) cannot
  spawn on Windows and is outside the table. The only line the copy changes is line 15, and the copy exits 0. Linux runs the real file.
- P2 `nameUnnamed` writes during render: kept. The base already writes during render the same way (`renamed` calls
  `saveDraft`). The write is idempotent (the same draft under the same owner), so a StrictMode double render writes the
  same bytes twice. App holds `owner` in plain state with no transitions, so no render with an owner that never commits.

P1 | CLASS=blocked-by-brief | scripts/check-view-pill.ts, check-song-info.ts, check-song-start.ts, check-save-model.ts | Red here, not editable under the brief. QUESTIONS.md.
P2 | CLASS=weak-case | scripts/check-save-on-exit.ts X16, X17 | The mutations "hard-code a grey fill" and "drop plan from what Save writes" do not turn their own case red (the second turns X20 red). Cases cannot be edited after commit 1. QUESTIONS.md.

Mutation list (apply, build, run check:save-on-exit, undo): X1→X1; X2a→X2..X19; X2b→X2 X3 X5 X12 X15 X16 X18; X3→X3 X5;
X4a→X4; X4b→X4 X14 X20; X5→X5; X6→X6 X9 X18; X7→X7 X10 X11 X17; X8→X8 X20; X9→X9; X10→X10; X11→X11; X12→X12 X13 X20;
X13→X13; X14→X4 X7 X9 X10 X11 X14 X17 X20; X15→X15; X16a→X16; X16b→ALL GREEN; X17→X20; X18 (in `loadSongVersions`, not
on the song page path)→ALL GREEN, rewritten as X18b on the `useStored` load→X18; X19→X19; X20→X20; G1→G1;
G2→X1 X2 X4 X8 X10 X18 G2; G3→G3.

# p3-save-on-exit self-check (cook, pass 1)

Read: `git diff origin/mls-int-20261113...HEAD`, the brief's case table, the existing-check table, the check logs.

P1 | CLASS=blocked-by-brief | scripts/check-view-pill.ts (V5) | Red on this branch, green on base. V5 waits for the header Save button and uses Save as. The brief lists `check:view-pill` as must-pass but does not name it in the edit table, so it is not edited. Raised in QUESTIONS.md (top entry). Needs CoS.
P1 | CLASS=blocked-by-brief | scripts/check-song-info.ts (I10, I12, I17) | Red on this branch, green on base. A cleanup tap leaves the song in Nashville, so the next leave asks (X2, X3 behavior) and the question covers the row. Not edited. Raised in QUESTIONS.md.
P1 | CLASS=blocked-by-brief | scripts/check-song-start.ts (S9) | Red on this branch, green on base. The 76 bpm chip changes song 504; the next open asks about 504 over 505 (X3 behavior), and `DIALOG` picks the first dialog. Not edited. Raised in QUESTIONS.md.
P1 | CLASS=blocked-by-brief | scripts/check-save-model.ts | Red on this branch. Added after 4d4ba74 (32655ea), it models the header Save, Revert and Save as, and a pick that drops the draft. Not in the brief's table. Not edited. Raised in QUESTIONS.md.

Checked and found sound:
- Commit 1 (7045a3d) holds only `scripts/check-save-on-exit.ts` and its package.json line. The check file is byte-unchanged from 7045a3d to HEAD.
- Fail-before on commit 1: X1 to X20 FAIL by behavior (X1: the header still has Revert and Save; X2 to X19: no question after the leave, X10/X15/X18 on their own-song positive control; X20: no Save writer in song-version.ts). G1 to G3 ok.
- `useSongVersion`: the leave is caught where `slot.ref !== ref`; `seen` holds the last committed change; a Live target never asks; a deleted song (no held draft) never asks; an owner change closes the question; a pick waits on the answer; a refused Save keeps the question with `refused`.
- Save writes over the version in use (selected kept) or appends `versionName(...)` and selects it; draft data goes to song data; the draft key is removed only on success. Don't save removes the draft only.
- The sheet: one `WORDS` map, role dialog, aria-modal, aria-labelledby, focus on the sheet, `useEscape` = later, backdrop tap = later, 48 px buttons, flex 1 with nowrap, theme tokens only (all defined in the five themes in styles.css), animation only under `prefers-reduced-motion: no-preference`.
- `SongLine` returns null for an unlocked song with no versions; Revert, the Save menu and SaveAs are gone; `LineMenu` is `"versions"`. No unused export of the removed API (build type-checks).
- App.tsx 481 lines (base 481); 3 lines edited, none added.
- data-kinds string matches the brief exactly; no apostrophe.
- No server call added; no new storage key; no new package.
- Existing-check table followed by case name (the tree differs from 4d4ba74: rows 695, 717, 739, 772, 828 to 877 now live in check-save-model.ts; see QUESTIONS.md).

Nits:
P3 | CLASS=windows-only | scripts/check-ux-sheet-controls-save.ts:15 | Runs `node_modules/.bin/tsc`, which cannot spawn on Windows. Not in the table, left as is; green on Linux, and green here from a temp copy with the line patched.
