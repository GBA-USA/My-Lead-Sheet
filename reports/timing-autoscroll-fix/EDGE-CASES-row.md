# Proposed EDGE-CASES.md row for timing-autoscroll-fix

EDGE-CASES.md is outside this cook's path jail. The CoS should paste this after the last row and give it the next free id
(EC-256 was the last one in the file on Dec 26 2026; other reports already name EC-259 and EC-260).

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | Auto-scroll ignored a song's length unless it had a BPM too, stopped half a screen early because the sheet cannot scroll the chart's end up to the reading line, and gave a solo, a note-only section or an `x0` heading 0 s or `NaN`. PLAN section 4 cases: blank length, blank BPM, both blank, a length of 0, an empty chart, a chart with no rows to measure, repeats of repeats, a count said twice, text size and rotation mid-scroll. | timing-autoscroll-fix, Brian's Groovist Preview report: No Half Steppin' (3:53, no BPM) reached the bottom at 38 s. | check:timing-autoscroll T1 to T14 and B3 to B7: the sheet reaches its bottom at the length, every section has a finite time above 0, and evenPlan, takes, taught and learned versions stay as they were. | any cook that touches src/scroll-timing.ts, section or repeat parsing, song length or BPM entry, or what sits under the chart |
