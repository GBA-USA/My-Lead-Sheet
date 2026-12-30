# Proposed EDGE-CASES.md rows for add-songs-az

`C:\Users\guard\cooks\EDGE-CASES.md` is outside this cook's write jail, so the CoS pastes these. On Dec 30 the last id in that file was EC-262. Check the ids before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-263 | A second list of the same songs reads in stored order while the main list is A to Z. My Songs was sorted, but the three Add songs lists only filtered, so a player had to hunt for a title. | `src/band-song-picker.tsx`, `src/setlist-builder.tsx`, `src/band-library.tsx` | `check:add-songs-az` "same order as My Songs" for each list, and "a search finding three songs keeps A to Z" | A change that adds a list of songs, or changes the order of one |
| EC-264 | Rows built with one shared placeholder id (`id: 0`) have no last tie-break, so two songs with the same title and artist fall back to the order they arrived in. | Band rows in `src/band-song-picker.tsx` | `check:add-songs-az` "same title and artist, by song id · band setlist, In this band" | A change that sorts band songs with `songsInOrder` |
| EC-265 | A 44 px field in a flex column with a height limit shrinks when the list under it is long. The band sheet's search field was 20 px tall with 20 songs, at every width. | `.band-assign` sheet, `src/band-setlists.css` | `check:add-songs-az` "search field at least 44 px" at five sizes in both themes | A change that puts a field or button in a sheet whose list scrolls inside it |
