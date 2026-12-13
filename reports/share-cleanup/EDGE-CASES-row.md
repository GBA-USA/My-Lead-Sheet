# EDGE-CASES row: share-cleanup

Ready to paste into cooks/EDGE-CASES.md. EC-156 was the next free number on Dec 13 2026 (EC-155 the highest in EDGE-CASES.md and every pending reports/*/EDGE-CASES-row.md). Re-check before pasting; take the next free one if it is gone.

| EC | Edge case | Found by | Covered by | Applies to |
|---|---|---|---|---|
| EC-156 | A retired screen leaves its model exports behind (the band Setlists tab's sort table, sort type, filter, tag list and an unused type in src/band-library-model.ts). They compile, tree-shake out of the build and read as live API to the next cook. Sibling of EC-57, which covers CSS rules. | share-cleanup (Dec 13 2026) | check:share-cleanup "no removed name has a hit": SETLIST_SORTS, SetlistSort, visibleSetlists, setlistTags and CopiedSong have no hit under src/, worker/ or scripts/. Red by name on 34742ca; a planted use in src/ turns it red again. | A cook that retires a screen, tab or component: list the exports it leaves with no caller and remove them, or keep one that still has a caller (scripts included) and say so. |
