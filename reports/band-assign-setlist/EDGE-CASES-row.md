# Proposed EDGE-CASES.md rows for band-assign-setlist

EDGE-CASES.md is outside this cook's path jail. The CoS should paste these after the last row and give them the next free ids.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | `/api/bands/library` gives a row's `localId` only to the person who shared it; everyone else gets null. A check that reads the library as a member and asserts "no row with localId 901" passes whatever the band holds. | band-assign-setlist, first run of check:band-assign: A4 failed on null, and A7's "gone from Porch Band" could not fail. | check:band-assign A4, A7 and A9 read `localId` as the sharer. | any cook that asserts on `localId`, or adds a check with two phones reading one band |
| EC-next+1 | `useHold` drops a contextmenu within 1 s of a hold on the same row, as that hold's echo. A check that presses the menu key right after a hold sees no menu and blames the app. | band-assign-setlist, check:band-assign A4 (`20261226-000921-113288-assign-4.log`). check:hold-band-songs already waits for this. | check:band-assign A4 opens the menu by menu key, then right-click, then hold, and asserts each one. | any cook that adds a hold menu or a check that opens one more than one way |
| EC-next+2 | "It stays in your Setlists." is untrue for a band row with no copy in Setlists (`localId` null, or the copy was deleted). Removing that row deletes the only copy. | band-assign-setlist, while building the row menu. | check:band-assign A12: the band-only row has no Edit, and its question says the remove deletes it. | any cook that adds or rewords a remove or stop-sharing question |
