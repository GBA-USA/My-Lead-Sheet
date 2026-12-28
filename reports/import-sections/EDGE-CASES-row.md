# Proposed EDGE-CASES.md row for import-sections

EDGE-CASES.md is outside this cook's path jail. Paste this after the last row. On Dec 28 2026 the last id in the file was EC-256 and the highest id in the pending row files was EC-265. Check again before pasting.

| ID | Edge case | Where found | How it is tested | Applies to |
|---|---|---|---|---|
| EC-266 | A pasted chart names its parts, but a bar count such as `[8 M]` became a section of its own, a heading drawn as `**Chorus**` stayed words, and each blank line inside a named verse started a new Verse. Chart 01 read as 31 sections instead of 10. If a blank line no longer ends a part, sung words can fall under INTRO, where the stored chart reads them as notes. | import-sections, torture charts 01, 04, 05, 16, 17, 18, 20, 21, 24, 31, 36, 37, 39 | check:paste-sections, and `reports/import-sections/mutate.mjs` | any cook that changes what counts as a heading, a note or a blank line in `src/song-paste.ts` |
