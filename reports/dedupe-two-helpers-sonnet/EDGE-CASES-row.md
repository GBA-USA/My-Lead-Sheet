# Ready-to-paste EDGE-CASES row (dedupe-two-helpers-sonnet)

From reports/dedupe-two-helpers-sonnet/REPORT.md "EDGE-CASES row (ready to paste, fix pass 1)". Paste the row below after EC-79
(the last row on Dec 8, 2026) in cooks/EDGE-CASES.md. If EC-80 is taken by then, use the next free id.

| EC-80 | dedupe-two-helpers-sonnet fix 1 | A helper the brief asks to dedupe is left in two files because the brief's guard on one file ("one `export` only") conflicts with the worker type-check | check:one-copy "freezing a parsed song so no screen edits the shared parse" (pattern `Object.freeze(song.body)`, home src/band-library-model.ts) | red at 90e7a5b, green at 6710447 |

Added by CoS on Dec 8, 2026, 1:05 AM ET (PR 197 verify paperwork finding at 079d747).
