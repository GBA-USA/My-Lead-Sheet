GOAL: Nothing changes for the player. The code plan 3 left behind is smaller and easier to change: the version line has its own file, the old bar's styles are gone, no export is left without a user, and src/App.tsx has at least 20 lines of room back.
DECIDED: One branch, cook/p3-edit-cleanup off origin/mls-int-20261113. No behavior change on the cleanup slices. Tests first. Then subtract, then move. PR 169 follow-ups landed after that. Pins N1-N4 were not edited.
REJECTED: any visible change on the cleanup slices; a redesign of the version hook; renaming a class, role or stored key; editing an existing check except the follow-up files the brief names; moving the gig, account, backup, inbox, route, auto-scroll or metronome hooks out of App.tsx; removing the per-song scroll and notation keys; new libraries; a second copy of a helper.
Ruled out: comparing old and new code through git inside a check; pinning pixel positions; deleting saveScrollPercent and saveNotation; folding this into a feature cook.
DONE MEANS: pins N1-N4 green on commit 1 and every later commit, unedited; debt cases R1-R5 printed FAIL on commit 1 and ok at the end; each pin proven by its mutation; npm run build, check:portable, check:one-copy and the named checks exit 0; check:edit-cleanup three times; App.tsx line count before and after; every deleted rule and export.

Commits: c798844 pins; fcba3b1 stop exporting chartBody, versionName, dropChange; 5370b91 move the version line; d7edc7f useSongPage; then the follow-up commit and this report.
Fix round: check:save-model imports SongLine from src/version-line.tsx. C9 waits for a settled sheet, then the hold reaches the chord through the control bar.

Pins on commit 1: N1-N4 ok, R1-R5 FAIL (version line still in teach, version-line.css missing, App.tsx 484 lines, unused exports and missing files, Confirm not yet one home beside the new file).
Pins at the end: check:edit-cleanup exit 0 three times (N1-N4 and R1-R5 ok).
Mutations, each undone: N1 rename song-lock, only N1 red. N2 drop the version-more background, only N2 red. N3 flip differs, seed 1044479006, differs input 0 got false. N4 drop the scroll handler, scroll-faster stayed 100 not 105. R1 export SongLine from teach, only R1. R2 leave .revert-btn, only R2. R3 a 403-character line, only R3 (longest line 403, want at most 372). R4 export unusedPin, only R4. R5 a second Confirm, only R5.

Debt: R1-R5 failed on commit 1 for those reasons and pass at the end.
App.tsx lines: 484 before, 461 after (split on newline). Longest line 372 before and after.

Deleted rule: .chip-name in src/styles.css. .revert-btn, .save-btn and .song-save were already absent. .version-chip stays because scripts/check-version-pill.ts names it.
Moved, not deleted: .song-line, .song-line > .menu-anchor, .song-line .menu button, .song-lock, and the version-pill, version-more, version-delete and song-line menu rules, into src/version-line.css.
Deleted exports: chartBody, versionName, dropChange; LyricEdit, applyLyricEdit; ActiveEdit, ChordTarget, LiftedChord.
Not deleted, not owned: saveScrollPercent and saveNotation in src/storage.ts.

Follow-ups: 7 import HOLD_MS. 8 a lift sooner than HOLD_MS is a tap. 10 ArrowRight clamps to the lyric length. 12 one Tab stop per chord row. 13 preventDefault only while a gesture runs. 14 chord rows are a grid. 15 the picker closes when song.body changes. 17 getSelection() is empty after a real hold. 18 touch hold and drag at 768 and 1024. 19 Nashville after the transposed pick in C7. 20 C22 maps a lyric-less drop back onto the stored columns. 21 C21 repeats the wrapped drag at a larger text size. 23 a shorter visualViewport keeps the picker input on screen. 27 Chrome profile cleanup retries ENOTEMPTY. C9 waits until the sheet height has stayed put and the learn sheet is gone, then the hold passes through the control bar onto the chord. A shift that ends the take first was what let the chord lift in CI.
Finding 16: no undo for one chord edit. A wrong drop is dragged back, or Don't save, which also drops unsaved lyric edits. Same as lyric edit. Not built.
Finding 22: a chord edit saved as My version uses the same sync, backup and send path as lyric edit. check:lyric-edit L12 and L14 passed (exit 0). No new assertion.
Finding 24: C18 was added in 6bb507e against code that already existed, so it was a regression case added afterwards. This cook added the real-hold getSelection() check.
Finding 25: C15 chords-only double-tap. C16 hold on a lyric's top edge. C17 layout at 360, 390, 768, 1024, 1280 and 1440. C18 selection and the context menu. C21-C23 are the cases above.

scripts/ diff also contains scripts/check-chord-edit.ts and scripts/chrome.ts, the files the follow-up exception names, plus the new check.

Checks, each exit 0: npm run build; check:edit-cleanup x3; check:chord-edit x3; check:save-model (SongLine from src/version-line.tsx); check:save-on-exit; check:version-pill; check:lyric-edit; check:teach; check:teach-screen; check:bar; check:song-start; check:view-pill; check:chords; check:portable; check:one-copy.
Not run: the full verify suite, and a real phone for finding 9.

Leftover risk: finding 11, and the chord text still being read twice by a screen reader.

EDGE-CASES rows:
- A short tap whose hold timer fires during a stall does not open the picker.
- ArrowRight stops at the end of the lyric.
- A drop on a lyric-less row uses the stored column, not the wider transposed text.
- Nashville shows a chord picked in a transposed view.
- The picker input stays on screen when the visual viewport is shorter than the window.
