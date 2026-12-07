# EDGE-CASES row for groovist-check-name-guard (self-check fix pass 1)

Added by CoS on Dec 7, 2026 to C:\Users\order\cooks\EDGE-CASES.md as EC-75 (that file is outside the cook's write jail).
Row text, as the cook proposed it in REPORT-groovist-check-name-guard.md:

| EC-75 | A check-name guard's old-marker word (was, were, replaces, replaced, old) exempts only the sentence it sits in, never the whole line. A marker elsewhere on the same line hid a live stale mention (PLAN-chordpro-backbone.md:674). | PR #182 groovist-check-name-guard self-check fix pass 1 (643afa2 tests first, e1d2863 fix), verify at e1d2863 (P2 CLASS=paperwork, Dec 7). | check:check-names cases K1 and K4 (K1 and K5 red on the old line-wide rule). | Any cook that edits scripts/check-check-names.ts (`hitsIn`, the marker list or the skip list), or adds another stale-name or stale-path guard. |
