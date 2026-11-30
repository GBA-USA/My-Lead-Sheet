VERDICT: PENDING (self-check below; the Opus judge writes line 1)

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
