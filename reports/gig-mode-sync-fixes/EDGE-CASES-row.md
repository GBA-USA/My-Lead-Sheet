# Proposed EDGE-CASES.md row for gig-mode-sync-fixes

EDGE-CASES.md is outside this cook's path jail. The CoS should paste this after the last row and give it the next free id.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | A check waits for a state in the page, then reads that state's time from a record the page writes once per animation frame. On a loaded machine the frame comes later, the lookup finds nothing, and a case that stops half way leaves the phone set up wrong for the cases after it. | gig-mode-sync-fixes S2, then B1 and L3, CI Deep verify at 507e3f20, Dec 27 2026 | A case that draws the record's frames late (S0), and clean-up in `finally` in any case that changes a phone's set-up | Any check that times the page from a requestAnimationFrame record |
