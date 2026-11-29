# VERIFY: song-paste-regression self-check, pass 1 (head b17d849 + QUESTIONS 4ea9e4e)

## Open
- **P2-1 (blocking, test defect).** `check:song-paste` R3s, the DataMuse B1 row, fails at 360 px:
  - drawn: `['Harbor lamps burning low', 'tonight']`; expected: `['Harbor lamps burning low tonight']`;
  - the reader joins B1 into one line; R13, R13i and R10s pass, before Save and after a ChordPro reload;
  - the sheet wraps any line longer than its column count by design (src/sheet.tsx:110, :229), and the R3s helper counts each wrapped `.pair` as a sung line;
  - the brief forbids editing committed tests, so the fix waits on a CoS ruling (QUESTIONS.md, top entry).

## Checked and holding
- New cases failed on 262daee for the missing behavior (9 paste, 3 import). Old cases were green there (`.verify-logs/before/`).
- At b17d849 every new case passes except P2-1. Also passing:
  - 12k–12r, 13, 14b, 14c and 31–36;
  - X11;
  - R14s "Use it as pasted".
- The check drives `readPaste`, as `takePaste` calls it, then `ownSong`, `songToChordPro`, `normalizeChordPro` and `chordProToSong` (R7 pins the import).
- Title fill uses the existing `facts.title` → `formWithPaste` / `open("title")` → `draftOf` path. The only change is `headerFacts`; there is no second filler.
- One paste reader: the new logic lives in `readPaste`'s `rejoin` path. `pageCopy` and `chordpro.ts` are untouched.
- check:song-paste and check:song-import are still package.json check lines, and package.json is unchanged.
- check:new-song, check:portable, check:one-copy and the build exit 0. There is no lint script.

## Not done (waits on P2-1)
- 3 green runs in a row.
- The raw-view mutation (revert `asPasted ??` in src/song-editor.tsx; R14s should go red).
- Pass 2.
