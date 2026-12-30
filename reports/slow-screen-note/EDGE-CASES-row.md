# Proposed EDGE-CASES.md row for slow-screen-note

EDGE-CASES.md is outside this cook's files. The CoS should paste this after the last row and give it the next free id.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | A warning worked out from frame speed with no minimum duration flashes on phones whose refresh rate dips for a moment. A screen that always runs at 48 Hz (20.8 ms a frame) set it off for good, and the words blamed a setting nobody had read. Also: the app in the background during a slow moment, stalls over 50 ms, two short slow stretches, and longer words on a 360 px phone or beside the landing chip and Undo. | slow-screen-note, Terry's Fold: about 11 flashes in one clip, about every 6.8 s. | check:stage "slow screen (a)" to "(e)": dips never show the note, 5 s of slow frames do, 5 s of well frames clear it, stalls and background time do not count, and the words fit at 360 to 1280 px. | any cook that touches the frame loop or note row in src/stage-bar.tsx, or shows a warning from a live measurement |
