# Proposed EDGE-CASES.md row for message-alerts

EDGE-CASES.md is outside this cook's path jail, so the CoS should paste this after the last row. EC-292 is claimed by
nav-focus-backup-key on Dec 30 2026. Check that EC-293 is still free.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-293 | A row with two names on one line, sender then band. A long sender name takes the whole line, so the band's name is gone at 360 px, though the text is still in the page and a text assert passes. Give each name its own share of the line. | message-alerts, New messages rows in Settings. | check:message-alerts `screens`: with a long sender and a long band name, every part of a row is at least 40 px wide and inside the row at five widths. | any cook that puts two player-written names on one line |
