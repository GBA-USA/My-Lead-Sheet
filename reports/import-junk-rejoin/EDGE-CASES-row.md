# Proposed EDGE-CASES.md row for import-junk-rejoin

EDGE-CASES.md is outside this cook's path jail. Paste this after the last row. On Dec 28 2026 the highest id in the file and the pending row files was EC-266. Check again before pasting.

| ID | Edge case | Where found | How it is tested | Applies to |
|---|---|---|---|---|
| EC-267 | A blank line after every line can be a double-spaced Word file or an app's copy that breaks each lyric at its chord. Read the wrong way, chords leave their words. Each path must also drop the same line ends: a no-break space or a tab kept at the end of a line gave a different chart. In the same paste, the fret marks `x32033` read as a repeat mark, so a fingering grid became chord rows. | import-junk-rejoin, torture charts 02 and 24, `check:song-paste` R17 runs 27 and 167 | check:paste-junk, check:song-paste R17, and `reports/import-junk-rejoin/mutate.mjs` | any cook that changes `rejoin`, `doubleSpaced` or the repeat mark in `src/song-paste.ts` |
