# Proposed EDGE-CASES.md row for live-header-key-fit

`C:\Users\guard\cooks\EDGE-CASES.md` is outside the cook's write jail, so the CoS pastes this after the last row and gives it the next free id.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-next | A value that players act on shares one ellipsized line with other text, so a narrow screen shows part of it and it reads as a different value (`Bb minor` as `Bb…`). An older check allowed the cut because a second line repeated the value. | Live top bar title, 390 to 599 px on both phones and 600 px for a member, Dec 31 2026 WebKit pass | `check:key-control-findable` `key-whole-*`: every key name on both phones, whole or in its short form, with no dots, cut or overlap, open and folded | Any change to the Live top bar, its title, its buttons or its font size, or any new key name or label |
