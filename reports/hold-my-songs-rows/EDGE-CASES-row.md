# hold-my-songs-rows: EDGE-CASES row, ready to paste

On Dec 12 2026 the highest claimed id across cooks/EDGE-CASES.md, cooks/reports/*/ and every reports/*/EDGE-CASES-row.md
(grep -rhoE "EC-1[5-9][0-9]" --include=*.md over cooks/) was EC-153. Paste this row as EC-154, or as the next free id.
Grep those places again first.

| ID | Edge case | Where found | Test | Who must check |
|---|---|---|---|---|
| EC-154 | A menu choice that opens a sheet on another page (Edit on a My Songs row opens the song editor on the song page) cannot set the sheet and the hash together: App's page-change effect puts every sheet away (`setEditing(null)` on a new page), so the editor would open and close at once. The menu sets the hash first, then opens the editor once the song page names itself (document.title starts with the song's title, src/library-lists.tsx `editOnSongPage`). A press outside a hold menu closes it and still reaches what is under it (src/hold-menu.tsx closes on pointerdown and does not swallow the click), so an outside tap that lands on another row opens that row; checks must aim outside taps at plain text. | hold-my-songs-rows build, Dec 12 2026. | check:hold-my-songs: "Edit opens the song editor on that song" (the editor on Porch Song at #/song/{id}, h2 "Edit song"); "a tap still opens the song; the menu key and a right-click open the menu; Escape closes it, focus back on the row" (outside tap on .shell-title, still on #/songs) | Any cook that adds a menu choice opening a sheet on another page, or a check that taps outside a hold menu. |
