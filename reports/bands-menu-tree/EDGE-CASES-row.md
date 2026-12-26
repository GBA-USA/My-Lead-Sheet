# EDGE-CASES rows: bands-menu-tree

Row for `cooks/EDGE-CASES.md`. EC-260 was the next free id on 2026-12-25; take the next one if it is used.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-260 | A quiet refresh of a cached list can fail in four ways: no signal, a 5xx, a 429, and a 200 reply that is not our JSON, such as a Wi-Fi sign-in page. `api()` returns `{}` for the last one, so `reply.list ?? []` stores an empty list over the good one. Treat a reply with no list as a failed refresh, and type the field as optional. Also leave the screen open while the signal returns, because closing it first hides a missing `online` listener. | PR #301 `bands-menu-tree` laptop verify 2026-12-25 (P2, no test for a failed refresh); the fix round found the 200 case replaced the bands with "No bands yet." | check:nav-bands-tree T12 (all four failures keep the cached bands) and T13 (the open menu updates on `online`) | A list cached in memory or storage and refreshed from the server, or a new caller of `api()` that reads a list |

What this menu does in each case:

| Edge case | What happens | Where it is checked |
|---|---|---|
| Signed out | Plain Bands button, no request | check:nav-bands-tree T6 (signed out) |
| Session ended with no signal | Cached list, no request | check:nav-bands-tree T6 (kept) |
| Offline, nothing cached | Plain Bands button, no error text; the list loads once back online | check:nav-bands-tree T7 |
| Refresh fails with a cached list | The cached bands stay, no error text | check:nav-bands-tree T12 |
| Signal returns with the menu open | The list updates in place and stays expanded | check:nav-bands-tree T13 |
| Account switch on one phone | The prior player's bands never appear | check:nav-bands-tree T8 |
| Removed from a band while the menu is closed | The band is gone after the next open refreshes | check:nav-bands-tree T9 |
| No bands | "No bands yet." | check:nav-bands-tree T1 (empty state) |
| `created` missing from the reply | Invite is hidden | check:nav-bands-tree T1 |
| Guest pass | No Bands row and no request | check:nav-bands-tree T1 (guest pass) |
| 20 bands at 344x600 | The menu scrolls inside itself and My Songs stays reachable | check:nav-bands-tree T10 |
