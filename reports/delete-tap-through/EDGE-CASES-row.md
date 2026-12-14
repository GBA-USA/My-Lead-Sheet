# Proposed EDGE-CASES.md row for delete-tap-through

From the delete-tap-through cook (cook/delete-tap-through, Dec 14 2026). The CoS should paste it after the last row in EDGE-CASES.md with the next free id. It was EC-230 when written. On Dec 14 EDGE-CASES.md ended at EC-220, and pending report rows claimed up to EC-229, so grep the id before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-230 | A button whose tap swaps the screen at once (Delete sends the page to My Songs) lets the same finger's fast second or third tap land on whatever is now under it: a My Songs row opened the next song. A stacked press that stays down would start the row's 500 ms hold menu. The shield must start only after the action went through (never on a failed write or Cancel, so a retry works at once), must eat pointerdown as well as pointerup and click, and must remove itself. | VET3 V3-14; src/song-editor.tsx DeleteSong.remove, src/hooks.ts shieldTaps | check:delete-tap-through "triple tap", "600 ms", "listener removed" (DevTools listener count), "triple tap held", "Cancel", "can't write" | Any tap that changes route or swaps a sheet for a list under the finger (Delete, Save, Add, Yes delete), shieldTaps, useHold/useHoldMenu rows, or a check that taps within 500 ms after a Delete confirm |
