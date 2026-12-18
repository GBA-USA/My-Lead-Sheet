# EDGE-CASES row: signin-flip-songs

Ready to paste into cooks/EDGE-CASES.md. Take the next free EC number when pasting (EC-247 was the highest claimed, by signin-move-songs, on Dec 18 2026); re-check before pasting.

| EC | Edge case | Found by | Covered by | Applies to |
|---|---|---|---|---|
| EC-next | A signed-in phone syncs after every local save (share-sync.ts `FOLLOW_AFTER_SAVE_MS`, 800 ms), so a check that says "this action asked the network for nothing" must still catch the action's own `/api/backup` call. Filtering `/api/backup` and `/api/bands` by path hid exactly that. Count every fetch after the action as its own, except a backup or bands sync that starts at least 800 ms after the last drop. | signin-flip-songs self-check (Dec 18 2026, judge P0-1) | check:setlist-builder B45, B46; `reports/signin-flip-songs/bite.mjs` rows p0-1-old-head-misses and p0-1-fixed-catches | any check that asserts "no network" for a signed-in action |
