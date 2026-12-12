# Proposed EDGE-CASES.md row for flaky-settings-panel

Written by the flaky-settings-panel cook on 2026-12-12 (laptop), updated in fix pass 1. The fix round cannot write
cooks/EDGE-CASES.md (path jail), so the CoS should paste this after the last row and give it the next free id.
This row does not claim EC-146: reports/hold-setlists-rows/EDGE-CASES-row.md proposes that id too.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | A sheet's opening read (the account sheet's GET /api/me) answers after the player's own tap has already finished (Sign out). Its success path applied the old account and step, so the sheet showed the account again while the server had nobody signed in. A check that waited for "signed out" timed out, and the next cases inherited a signed-out phone and an open sheet. | check:settings-panel P9 "timed out waiting for signed out", then P3 and P11 (signed in), CI Deep verify shard 2 on 0b60062 (Dec 10) and 3c63f18 (Dec 12); reproduced by holding /api/me until 20 ms after the sign-out reply | check:settings-panel P22: GET /api/me held until 20 ms after the Sign out reply; the sheet stays at `start`, the server says 401, the panel reads `Sign in`. P9's finally closes the sheet and signs Bo in when P9 fails. src/account.tsx drops any opening-read reply once the player has tapped (`acted` ref set in `go` and `run`). | Any sheet or screen that reads the server at mount and also lets the player act before the reply: drop the reply once the player has acted, and test it by holding the read past the action. |
