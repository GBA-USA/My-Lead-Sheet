# hold-band-songs-rows: EDGE-CASES row, ready to paste

On Dec 12 2026 (fix round for PR #234) the highest claimed id across cooks/EDGE-CASES.md, cooks/reports/*/ and every
reports/*/EDGE-CASES-row.md was EC-151 (reports/check-edit-cleanup-cr). Paste this row as EC-152, or as the next free id.
Grep those places again first.

| ID | Edge case | Where found | Test | Who must check |
|---|---|---|---|---|
| EC-152 | An "add to a setlist" picker reads each setlist when it opens, but the setlist can gain the song before the player taps it (another tab, a sync). That tap must write nothing and say "{title} is already in {setlist}.", not "Added". The picker (src/setlist-picker.tsx) owns its words and hands the caller `onDone(said)`, so a caller cannot say "Added" by itself. A phone always keeps its built-in setlists (src/storage.ts `mergeSeed`; `removeOwnSetlist` refuses them), so "No setlists you can change yet" shows only when stored saved links sit at the built-in ids. | PR #234 light verify at 4d3a3d6, Dec 12 2026 (P2-1, P2-3, P3 nit 1). At 4d3a3d6 the tap said "Added Sam Tune to Worship Set." and wrote nothing. | check:hold-band-songs: "a setlist that took the song after the picker opened says already in it and adds nothing" (red at 4d3a3d6), "a phone with no setlists of its own lists the built-in setlists, and a built-in one takes the band song", "only saved links on the phone: the picker says none can change; Cancel adds nothing" (red when the `.setlist-picker-none` line is deleted) | Any cook that reuses SetlistPicker (hold-my-songs-rows) or adds another way to put a song in a setlist from a menu. |
