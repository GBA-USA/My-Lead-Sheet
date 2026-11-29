## HANDOFF
GOAL: When a pasted sheet leaves out a title line above the first section and the Title field is empty, that line becomes the Title. "Paste a sheet" never silently does nothing when the clipboard is blocked: it opens a visible paste box the player can paste into, or shows a clear message.
DECIDED: Opus 5.5 (`claude-opus-5-5`, effort high), branch `cook/paste-title-fallback` off `origin/mls-int-20261113` (f7a4716). Terry's title rule (card t829s3741): the title comes from the sheet itself, stays blank if there is none, stays editable, and never overwrites a typed title. The fallback is the first left-out line of words above the first section, trimmed. It counts only when written as a title: each word of four letters or more starts with a capital or a digit, no colon, no comma or full stop at the end, any length. A chord row or a section label starts the chart, so it is never that line. The clipboard fallback makes the chart box itself the paste place. It is scrolled on screen, holds the cursor, gets an accent border and a 2 px accent ring that replaces the browser's focus ring (escalated retry: the focus ring hid the border, so the screen did not change), and is described by the words "Paste your sheet into the box. The app could not read what you copied. Press Ctrl+V, or touch and hold the box." A paste there is taken as the sheet: cleaned, with its facts filling the fields, after any chart the box holds.
REJECTED: loosening `titleShaped` as the only fix (it stays as it was and still guards `rejoin`); taking the left-out line with no title-case test (mutation M1: "Lantern road is winding slow" over a chord row becomes a title, which breaks R8); a title from a sung line, a chord row or a section label; overwriting a typed title; any change to the import file-name or ChordPro `{title:}` / `Title:` paths; Fable; a second, separate paste textarea (`check:new-song` 2b, a file this cook does not own, needs the cursor in the Chart box after a refused clipboard).
DONE MEANS: met, except `check:song-import`. R18, R18s, R19s and R20s fail on f7a4716 for the brief's reason and pass at 57430c9. The R8 and R11s no-title forms, R12s and R19 stay green. A typed title is never overwritten (R19s, R12s). A refused or empty clipboard gives the marked paste place (R20s), and a real screenshot shows the accent ring round the box (R21s, red at cb75946 with 0 accent pixels, green at 1d17bf5). Three runs in a row at 1d17bf5: build, `check:portable`, `check:one-copy`, `check:song-paste` (86 ok), `check:new-song` and `check:song-start` exit 0 every time. `check:song-import` exits 1 every time, on perf 2 only (100 files within 5 s at 4x CPU slowdown: 11738, 6874 and 8095 ms). Perf 1 is ok at 242.30 KB. The unchanged base fails perf 2 on this laptop too: 7248 ms in the escalated retry (7386, 8554 and 6735 ms in pass 1). `readPaste` costs about 75 ms of it at 4x. VERIFY.md has no open P0-P2. There is no lint script.
SOURCE: DataMuse real-paste rerun m_mx1wewomcafbffcdec, 8:48-8:52 AM ET Nov 29 2026 (C7 Major; "Paste a sheet" did nothing twice); Terry title card t829s3741; `src/song-paste.ts` `headerFacts`, `titleCased`, `titleShaped`; `src/song-editor.tsx` `paste()`, chart box `onPaste`, `initialEditor`.
NEEDS TERRY: none. Needs the runner: `check:song-import` perf 2 should run on the CI box or a faster machine, because this laptop fails it at base too. Perf 1 (main script size) has about 1 byte left at this head, and the base already uses 14.89 of its 15 KB, so the next cook that grows the main script will trip it. To fit the ring, the touch words lost "and choose Paste" and the waiting box lost its "Paste your sheet here" placeholder; restore them once perf 1 has room. With Google Chrome instead of Edge, perf 2 is still red (7010 ms).

## What changed

- `src/song-paste.ts`
  - `titleCased` holds the word rule `titleShaped` used. `titleShaped` is now `titleCased` plus at most eight words, so `rejoin`'s title guard is unchanged.
  - `headerFacts` takes the first text line above the first section as the title when it is `titleCased`, whatever sits under it. Before, it had to be `titleShaped` with a blank line under it.
  - A `Chords by` line, a `Title:` line and a ChordPro tag still come first.
- `src/song-editor.tsx`
  - `pasteNote` is now `waiting`: a count of the times Paste a sheet read nothing, or 0.
  - While waiting, the chart box shows the words, gets the accent border and a 2 px accent outline in place of the focus ring, and `aria-describedby` points at the words. The placeholder stays the usual one (perf 1 size budget, VERIFY P2-2). An effect focuses the box and centres the words on screen each time.
  - A paste into the waiting box is taken even when the box holds text. The sheet goes after that text, as the button does. A paste over the whole box still replaces it.
  - The waiting ends when a paste is taken or the player types a chart.
  - A start-panel paste with a refused clipboard (`initialPaste` empty) opens in the same waiting state.
- `scripts/check-song-paste.ts` (163 lines added, none removed): R18 and R19 (unit), and R18s, R19s and R20s (screen).

## Notes

- `/pstack:poteto-mode`: the Skill tool refused it ("disable-model-invocation"), so the session ran without it.
- `npm ci` was needed in this worktree, which had no `node_modules`. Install scripts were blocked by npm policy; esbuild and vite still worked.
- Merge seam: `unsaved-edit-guard` also owns `src/song-editor.tsx`. This branch touches `initialEditor`, the `pasteNote` state (renamed to `waiting`), `set`, `show`, `paste` and the chart textarea.
- No push, no deploy, no Live.

## Commits

- ab129c8: check:song-paste C7 and clipboard cases (test only)
- 57430c9: song paste title fallback and Paste a sheet paste place
- cb75946: REPORT.md and VERIFY.md, pass 1
- b424ad7: R21s, a screenshot must show the paste place (test only; red at cb75946)
- 1c6f73b: R21s measure corrected: box on screen, ring band only, thresholds unchanged (test only)
- 71b4e75: accent ring on the waiting chart box
- 1d17bf5: main script back within perf 1's size budget
- this commit: REPORT.md and VERIFY.md, pass 2

## Escalated retry (Opus 5.5, Nov 29 2026)

- The first attempt stopped (cook exit 7) because `check:song-import` perf 2 cannot pass on this laptop. That is still true, and it is red at the base too (see VERIFY pass 2).
- A 360 px screenshot of the refused-clipboard state showed the words but no visible mark on the box, because the focus ring covered the amber border. Fixed test first (R21s), see VERIFY P2-1.
- The ring fix pushed the main script 27 bytes over `check:song-import` perf 1's size line. 1d17bf5 trims it back under (VERIFY P2-2). The margin is about 1 byte, because the base already uses 14.89 of the 15 KB.
- The temporary screenshot scripts (`scripts/tmp-shot-paste.ts`) were deleted straight after each run.
