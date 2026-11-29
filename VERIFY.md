VERDICT: PENDING (Opus judge not yet run)
P3 | CLASS=behavior-note | src/storage.ts:760 | An empty or all-space `leadSheetsTextScale` used to read as `Number("") = 0`, step 0 (13.6 px). It now reads as unreadable, step 2. The brief's F3 asks for this. The app never writes an empty value (`saveTextScaleIndex` writes `String(index)`), so only a hand-edited phone could hold one.
P3 | CLASS=setup-placement | scripts/check-song-info.ts:274 | check:song-info has no `localStorage.clear()` and no fresh-phone helper. Its setup line sits in the seed block, the file's first storage write, before the reload that opens any song. The page had loaded `#/songs` once before it, because an origin's localStorage cannot be written before that origin has a page. No sheet opens before the line.
P3 | CLASS=windows-only | scripts/check-ux-metronome-sheet.ts:149 | On this Windows laptop check:ux-metronome-sheet and check:ux-sheet-controls-save still fail on the first chord's x (112.00 against 109.59). The FAIL lines are byte-identical on untouched origin/mls-int-20261113, so the cause is the laptop's fonts. The setup line restores the y that the new default moved (220.22 back to 199.30). The CI deep verify on Linux is their real gate.

# Self-check (pass 1 of at most 2)

Assumed wrong and looked for:
- A second fallback to step 1 in src/: `grep TEXT_SCALES|loadTextScaleIndex|textSize` finds only `loadTextScaleIndex`. The size model (`src/song-text-size.ts:39,51`) and Settings read through it. The `scale={1}` in `src/song-editor.tsx:622` and `src/song-import.tsx:165` are fixed previews, left alone as the brief says.
- A write on load: `loadTextScaleIndex` only reads. F1 reads `leadSheetsTextScale` as absent after a song load and after Settings. F4 and F5 read the same after sizing, after Clear song sizes, and after all 15 built-in songs. Mutation M1b (write "2" when absent) turns F1, F4 and F5 red.
- Storage refused: `readRaw` catches and returns null, so the visit opens at step 2.
- Every line changed in an existing check is named change 1 (the setup line). No assertion, timeout, selector or case changed. Diff: 4 files, `+1 -0` each. No change 2 (default literal) was needed.

# Evidence (Windows laptop, Edge headless, run serially)

Fail before (commit 1, 9f26ee2, tests only):
FAIL F1 a fresh phone: with nothing stored song A opened at 16px at 360 px, not 18.4px
ok   F2 a stored size stays (guard)            <- guard, green before by design
FAIL F3 an unreadable stored size: with leadSheetsTextScale = "x" song A opened at 16px, not 18.4px
FAIL F4 song sizes still win: after Clear song sizes song A opened at 16px, not 18.4px
FAIL F5 the built-in songs fit: 30 problems, first built-in song 1 opened at 16px at 360 px, not 18.4px

Pass after (HEAD): check:text-default exit 0 in run 1 (74s), run 2 (70s), run 3 (72s), each with F1-F5 `ok`.

Mutation column (scratch copy of HEAD, one mutation at a time, check:text-default):
| Mutation | Red cases |
|---|---|
| M1a fallback back to 1 | F1, F3, F4, F5 |
| M1b store "2" on first load | F1 (`leadSheetsTextScale is "2" before the first song opens`), F4, F5 |
| M2 ignore the stored value | F2 (`= 0 song A opened at 18.4px, not 13.6px`) |
| M3 return 1 for an unreadable value | F3 (`= "x" song A opened at 16px`) |
| M4 old fallback inside the size model (song-text-size.ts useStored) | F1, F4 (`after Clear song sizes song A opened at 16px`), F5 |

Existing checks edited (setup line only), red without it on the new default, green with it:
- check:song-info (+L274): without, `FAIL I13 fits at 360 px: ... the meta line is one line at 360 px`; with, 26 ok, exit 0.
- check:ux-shell-settings (+L69): without, `FAIL Text size in Settings sets the base ...: Settings A+ stored 3`; with, exit 0.
- check:ux-metronome-sheet (+L149): without, `first chord sits at y 199.36 (now 220.22)`; with, only the Windows x line above (same on base).
- check:ux-sheet-controls-save (+L183): without, `first chord sits at 124.00,220.22 ... not 109.59,199.3`; with, only the Windows x lines (same on base).

All other checks that open a sheet, and the brief's list, exit 0 at HEAD: backup, band-move, band-settings, bar, beat-red,
chordpro-phone, chords, gig-corners, gig-plan, headers, heard, learn-file, learned, look-ahead, new-song, phone-layout,
portable, save-model, screens, search, send-song, song-import, song-search, song-start, song-text-size, stage, teach-screen,
teach, ux-band-page, ux-chat-rooms, ux-chords-only, ux-collapse-everywhere, ux-datamuse-fix, ux-gig-view, ux-layout-fix,
ux-scroll-sync, ux-theme-sweep, ux-theme-tokens, view-pill, personal-settings, storage, routes, fit, scroll, scroll-sync,
one-copy, mirror. npm run build exit 0.

F5 shrink counts (15 built-in songs): nothing stored (18.4px) at 360 px 4 of 656 chart rows shrunk; at 390 px 0 of 608;
stored 1 (16px) at 360 px 0 of 595; at 390 px 0 of 556. No sideways scroll, no row wider than the sheet.
