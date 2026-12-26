| Edge case | What happens | Where it is checked |
|---|---|---|
| At least one listed band was created by this player | Gold ★ after that band's name; "★ = a band you created" below the last row, in the Bands tab and the Bands sheet | check:bands-list-star S1, S2 (with created), S2 (place) |
| No bands | "No bands yet. Make one, or scan a bandmate's code." and no legend | check:bands-list-star S2 (empty), S9 (0 bands) |
| Admin of a band someone else created | No star, no legend, no "Admin · " prefix | check:bands-list-star S5 |
| Older band list without `created` or `setlists` | Rows show the name and the member count; no star, no legend, no "undefined" | check:bands-list-star S6 |
| A setlist is assigned or unassigned while the list is open | The setlist count follows on the 10 s refresh | check:bands-list-star S4 |
| 40-letter band name, 344 to 1440 px | The name wraps inside its row, the star stays in the row, no sideways scroll, tap boxes at least 44 px | check:bands-list-star S8, S9 |
| Name of several words that fills its line | The star wraps with the last word, never alone | check:bands-list-star S10 (390 px) |
| Name that is one unbroken word and exactly fills its line | The star sits alone on the next line, still inside its row (known limit) | staying in the row: check:bands-list-star S8, S9; the lone star is not checked |
| Short band name (16 letters or fewer) | Name and star stay on one line | check:bands-list-star S2 (place), S8, S9 |
