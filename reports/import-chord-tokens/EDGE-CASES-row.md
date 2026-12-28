# Proposed EDGE-CASES.md row for import-chord-tokens

EDGE-CASES.md is outside this cook's path jail. Paste this after the last row and give it the next free id. EC-256 was the last id in the file on Dec 28 2026.

| ID | Edge case | Where found | How it is tested | Applies to |
|---|---|---|---|---|
| EC-next | A pasted chord with a mark the reader did not know (`[\|A]`, `[G \| D]`, `C∆7`, a chord past the end of a lyric) stayed in the words, became a heading or was dropped. A header line such as `4/4 \| G` looks like a bar row, and a line of 5,000 chords makes a scan that restarts at each gap take seconds. | import-chord-tokens, torture charts 01, 03, 05, 10, 11, 14, 15, 30, 31 | check:paste-chords cases 1 to 9, and `reports/import-chord-tokens/mutate.mjs` | any cook that changes what counts as a chord, a bracket, a bar row or a heading in `src/song-paste.ts` |
