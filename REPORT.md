## HANDOFF
GOAL: When a pasted sheet leaves out a title line above the first section and the Title field is empty, that line becomes the Title. "Paste a sheet" never silently does nothing when the clipboard is blocked: it opens a visible paste box the player can paste into, or shows a clear message.
DECIDED: Opus 5.5 (`claude-opus-5-5`, effort high), branch `cook/paste-title-fallback` off `origin/mls-int-20261113` (f7a4716). Terry's title rule (card t829s3741): the title comes from the sheet itself, stays blank if there is none, stays editable, and never overwrites a typed title. The fallback is the first left-out line of words above the first section, trimmed. It counts only when written as a title: each word of four letters or more starts with a capital or a digit, no colon, no comma or full stop at the end, any length. A chord row or a section label starts the chart, so it is never that line. The clipboard fallback makes the chart box itself the paste place. It is scrolled on screen, holds the cursor, gets an accent border, and is described by the words "Paste your sheet into the box. The app could not read what you copied. Press Ctrl+V in the box, or touch and hold it and choose Paste." A paste there is taken as the sheet: cleaned, with its facts filling the fields, after any chart the box holds.
REJECTED: loosening `titleShaped` as the only fix (it stays as it was and still guards `rejoin`); taking the left-out line with no title-case test (mutation M1: "Lantern road is winding slow" over a chord row becomes a title, which breaks R8); a title from a sung line, a chord row or a section label; overwriting a typed title; any change to the import file-name or ChordPro `{title:}` / `Title:` paths; Fable; a second, separate paste textarea (`check:new-song` 2b, a file this cook does not own, needs the cursor in the Chart box after a refused clipboard).
DONE MEANS: met, except `check:song-import`. R18, R18s, R19s and R20s fail on f7a4716 for the brief's reason and pass at 57430c9. The R8 and R11s no-title forms, R12s and R19 stay green. A typed title is never overwritten (R19s, R12s). A refused or empty clipboard gives the marked paste place (R20s). Three runs in a row: build, `check:portable`, `check:one-copy`, `check:song-paste` (85 ok), `check:new-song` and `check:song-start` exit 0 every time. `check:song-import` exits 1 every time, on perf 2 only (100 files within 5 s at 4x CPU slowdown). The unchanged base fails the same case on this laptop: base 7386, 8554 and 6735 ms; this head 7165, 9642, 6837, 6769 and 6759 ms. VERIFY.md has no open P0-P2. There is no lint script.
SOURCE: DataMuse real-paste rerun m_mx1wewomcafbffcdec, 8:48-8:52 AM ET Nov 29 2026 (C7 Major; "Paste a sheet" did nothing twice); Terry title card t829s3741; `src/song-paste.ts` `headerFacts`, `titleCased`, `titleShaped`; `src/song-editor.tsx` `paste()`, chart box `onPaste`, `initialEditor`.
NEEDS TERRY: none. Needs the runner: `check:song-import` perf 2 should run on the CI box or a faster machine, because this laptop fails it at base too.

## What changed

- `src/song-paste.ts`
  - `titleCased` holds the word rule `titleShaped` used. `titleShaped` is now `titleCased` plus at most eight words, so `rejoin`'s title guard is unchanged.
  - `headerFacts` takes the first text line above the first section as the title when it is `titleCased`, whatever sits under it. Before, it had to be `titleShaped` with a blank line under it.
  - A `Chords by` line, a `Title:` line and a ChordPro tag still come first.
- `src/song-editor.tsx`
  - `pasteNote` is now `waiting`: a count of the times Paste a sheet read nothing, or 0.
  - While waiting, the chart box shows the words, gets the accent border, `aria-describedby` points at the words, and the placeholder reads "Paste your sheet here". An effect focuses the box and centres the words on screen each time.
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
- this commit: REPORT.md and VERIFY.md
