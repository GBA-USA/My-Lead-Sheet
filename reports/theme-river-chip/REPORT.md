## HANDOFF
GOAL: My Songs rows show a short key and tempo chip (`A · 116`).
DECIDED: Terry card t1381s6568 (Dec 7 4:33 PM ET), Fable defaults. Opus high. A5, lane A (CaptainAwesome), after A4 merges; beside B5. Chip = `keyName(song)` from src/search.ts + " · " + tempo. No tempo: key alone; no key: tempo alone; neither: no chip.
REJECTED: copying keyName or parsing `keyLabel`; passing null to keyName; changing the 5 `facts` callers.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 3 (A5), 4.4 table.
NEEDS TERRY: none
Context budget: 200K

# A5 theme-river-chip: report (2026-12-08)

Branch `cook/theme-river-chip`, base `0febf86` (origin/mls-int-20261113, A4 theme-river-shapes merged). Nothing pushed.

## What changed

- `src/song-row.tsx`: `chipText(song)` returns `keyName(song)` (imported from src/search.ts, not copied), then ` · `, then
  the tempo. A blank or missing `keyRoot` drops the key part, so `keyName` is only called on a song with a key root (it
  never sees null, and a minor song with no root never shows a bare `m`). A null tempo drops the tempo part. With
  neither, it returns null. `SongRowText` takes an opt-in `chip` prop. The prop type is a union, so `chip` requires a
  full `Song` and the no-chip callers keep the narrow `SongRowSong`. With a chip, the text is wrapped in
  `.song-row-text` and `.song-chip` comes after it. With no chip text, the component returns exactly the base markup.
- `src/song-row.css`: `.song-row:has(> .song-chip)` lays the row out as a row: text on the left, a centred chip on the
  right. `.song-chip` is a full pill in `var(--chip)` / `var(--chip-text)` with no literal colour, `white-space: nowrap`
  and tabular numbers.
- `src/library-lists.tsx` lines 176 and 180: the two My Songs rows (a held band song's button and a local song's link)
  pass `chip`. No other caller changed.
- `scripts/check-theme-river-chip.ts` (new) and one `check:theme-river-chip` line in package.json.

## The check (written first, red at base)

`check:theme-river-chip` renders the real `SongRowText` in node (esbuild + react-dom/server) and also reads the real
built app in headless Edge at 360 px:

- C1: each of the 15 built-in songs' chip equals the PLAN 4.4 table, both from the component and from the My Songs page.
- C2: no tempo gives the key alone (`Gm`). No key root gives the tempo alone (`96`); a blank or minor-only key does the
  same (`88`, `120`). Neither gives no chip element, and the row is byte-identical to the plain row. The widest chip is
  `F#m · 240` (9 characters).
- C3: in all five themes at 360 px, all 19 rows fit: the 15 built-in rows (song 13 with its 47-character label among
  them) and 4 probe rows from the real component, one of them a 60-character title beside `F#m · 240`. "Fit" means no
  overflow, nothing past the row or the screen, the chip on one line and unclipped, and no text under the chip. The
  check measures geometry only and pins no pixel values.
- C4: the 88 no-chip renderings (`facts` with both title classes, the plain row, and `chip={false}`, over the built-in
  and edge songs) hash to the value measured at base (`7a31abcf…27b8`). Song 1's facts markup is also pinned in full.
  Only the two library-lists rows pass `chip`, and the 5 `facts` call lines equal the base's.
- C5: the chip paints `--chip` / `--chip-text` as a full pill in every theme. The text reads at 4.5:1 or more on its
  fill over the tile: stage 6.76, day 4.53 (thin, as PLAN 4.3 measured), cb-rg 11.78, cb-by 12.29, contrast 21.00.
- C6 (state-machine lesson): typing a search and then clearing it, going My Songs → Setlists → My Songs, and switching
  the theme stage → day → stage all keep each row's chip equal to the table. Setlists' `facts` rows never gain a chip.

The check runs red at base: 35 FAIL (`…101035-201945-chip-table-base.log`). It was committed first (693c592), with the
base hash pinned from that run. The code is in 0422ea6.

Mutation (not committed): changing the facts separator ` · ` to ` - ` in song-row.tsx turned C4 red (2 FAIL,
`…101613-202194-callers-mutant.log`). The file was restored with `git checkout` and the tree is clean.

A look check (screenshots in %TEMP%\chip-shot, not committed): Stage and Day at 360 px match the mockup's right-side
pill chip (`A · 116`, `Em`, `Eb · 76`).

## Cook lessons

- lesson:ci:check:setlist-builder: `check:setlist-builder` exit=0 before the final commit
  (`…101317-202161-setlist-builder.log`, "all passed").
- lesson:weakened-check: no existing check was edited. The only scripts/ change is the new file.
- lesson:paperwork: there was no fix round, so no FIX-PROOF.txt is needed. The edge cases this cook covers are listed in
  `EDGE-CASES-row.md` beside this report. C:\Users\guard\cooks\EDGE-CASES.md is outside the write jail, so the row is
  ready there to be copied.
- lesson:cap-after-build: the code was committed (0422ea6) with a clean tree before any proof run.
- lesson:state-machine: covered by C6, listed above.

## Notes

- The brief asked to load `pstack:poteto-mode` through the Skill tool. The tool refused (`disable-model-invocation`: only
  a user can start it), so this session ran without it.
- Only the named checks ran: `check:theme-river-chip`, `check:setlist-builder` (from the lessons) and `npm run build`.
  `check:theme-river` (A4's R12/R15 tile checks on My Songs rows) and `check:list-rows` also look at these rows. They
  were not run here and are worth running on CI at the PR head. Tile padding, radius and min-height did not change.
- package.json has no `lint` script, only `lint:report`, so the lint condition does not apply.
- `npm ci` ran in the worktree because it had no node_modules (`…100806-201897-npm-ci.log`, exit=0).

## EVIDENCE

Logs are in C:\Users\guard\cooks\runs\My-Lead-Sheet_theme-river-chip_20261208-100624\tool-logs\.

| Objective | One proof | Result |
|---|---|---|
| chip per spec | check:theme-river-chip 4.4 table cases; red at base `20261208-101035-201945-chip-table-base.log` (exit=1, 35 FAIL); green `20261208-101150-202017-chip-table.log` (exit=0, 73 ok, 0 FAIL): "C1 My Songs at 360 px: 15 rows, chip text equals the 4.4 table" | PASS |
| missing parts | same log, C2: "noTempo: chip ["Gm"]", "noKey: chip ["96"]", "neither: chip [], want no chip element", "neither: the row's markup is the plain row's" | PASS |
| long label | `20261208-101252-202103-chip-long.log` (exit=0): "C3 stage 360 px: song 13 (47-char label) row fits, chip "A"", the same in day, cb-rg, cb-by and contrast; all 19 rows fit | PASS |
| callers unchanged | `20261208-101304-202132-callers.log` (exit=0): "C4 88 no-chip renderings hash to the base's: 7a31abcf…27b8", "the 5 facts callers are the base's lines: 5"; mutant red `20261208-101613-202194-callers-mutant.log` (exit=1) | PASS |
| build | `20261208-101132-201988-build.log`: `npm run build` exit=0 | PASS |
| lesson check | `20261208-101317-202161-setlist-builder.log`: `check:setlist-builder` exit=0 | PASS |
