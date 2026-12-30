# Proposed EDGE-CASES.md row for live-return

EDGE-CASES.md is outside this cook's path jail, so the CoS should paste this after the last row. EC-288 is the highest id in
this tree and EC-290 the highest on cook/metronome-choice-persist (PR #363) on Dec 30 2026. Check that EC-291 is still free.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-291 | A live-list answer that was asked for before a gig ended arrives after the end and still says "live". A control drawn from that list then offers a dead session until the next 30 s poll. Remember the ends this phone saw, and let them win over the list. | live-return, while building the Live button. With that rule taken out, check:live-return `ended` fails on "both gone: not within 2 s". | check:live-return `ended`: the leader ends while a player is on another screen, and both controls are gone within 2 s. | any cook that draws something from `/api/bands/gig/live`, or adds a second place that offers a live session |
