# add-songs-az

GOAL: Every Add songs list reads A to Z in the same order as My Songs, and the band sheet's Search songs field stays at least 44 px tall.

All three Add songs lists now read A to Z, and a search keeps that order. The band sheet's search field is 44 px tall at every size tested. It was 20 px before. Branch `cook/add-songs-az`, check at `2830b25a`, app change at `0ddc035b`, base `7725a6bf`. Nothing was pushed, merged or deployed.

**One existing check needs a re-pin before CI can go green.** See the next section.

## REPIN-NEEDED

REPIN-NEEDED check:library-consistency:412 the band Songs list is now A to Z, and this line expects stored order

- The case is "condition 3a: with no query the picker lists the catalog, A's own song and A's friend copy". It failed the same way in both runs, and it is the only red case in that check.
- The song titles are the same. Only their order changed, as the brief asks.
- The file already has an `az()` helper at line 23, and line 384 already uses it for My Songs. The re-pin is one line: `assert.deepEqual(rows, az([...CATALOG, "Night Owl", "Owl From Kim"]), js(rows));`
- I did not edit it. The file is outside this cook's owned files.

## Fix

- `src/band-song-picker.tsx`, `src/setlist-builder.tsx` and `src/band-library.tsx` import `songsInOrder` from `src/song-order.ts` and sort before `matchingSongs` filters.
- Band rows all have `id: 0`, so `BandSongPicker` sorts them by `songId` first. `songsInOrder` keeps that order for rows with equal titles and artists.
- `.band-song-picker-search` in `src/band-setlists.css` sets `flex: none` and `min-height: 44px`.

Picked songs still go in as tapped. My Songs, stored order, setlist order and `songsInOrder` did not change.

## New check

`check:add-songs-az` opens the built app in a headless browser against a small band server inside the check. It runs the brief's cases for each list, then the ten size and theme pairs. On base it exits 1 with 48 cases failing by name.

Each mutant below was one edit to the app code, and the check exited 1 for each.

| Mutant | Cases that failed |
|---|---|
| My Songs in the band sheet not sorted | 10 |
| In this band not sorted | 18 |
| No `songId` tie-break | 1 |
| Picked songs added in reverse | 3 |
| Setlist in Mine not sorted | 10 |
| Band Songs not sorted | 10 |
| Sort made 30 times slower | 1, the 2,000-song case |
| Search field can shrink | 10 |

## Cost with 2,000 songs

One sort of 2,000 songs took about 5 ms in Node. In the browser, opening a sorted list was 7 to 23 ms slower than an unsorted one, across three lists and three runs with nothing beside them. Opening took about 150 to 235 ms in total.

"Slower than base" compares two turns in one build. In the second turn every comparison answers "equal", so the list draws in stored order as base does. The limit is the brief's 50 ms.

The first version took the median of five rounds, and one run read 49 ms while the laptop was busy. The check now times eleven rounds and compares each sorted turn with the stored turn beside it. On base, where neither turn sorts, that reading was still up to 31 ms with another suite running. A busier machine could therefore still push it near the limit.

## Open items

- `check:setlist-builder` failed once, in B45 ("the reorder asked the network for nothing"), while another browser suite ran beside it. The other five runs passed, three of them in a row with nothing beside them. The new sort runs only while the Add songs list is open, and B45 drags songs in the setlist view. The call that landed was not identified.
- `check:chordpro-phone` timed out once at the sign-in wall, before it reached any Add songs list. Its one rerun passed.
- `check:edit-cleanup` was red once because its `check:one-copy` step found a running Worker's bundle in `worker/.wrangler/tmp`. It passed after the Workers stopped.
- The browser on this laptop is Edge. No real phone was used.
- The full `npm run verify` was not run, as `CLAUDE.md` says for the laptop. CI Deep verify is the gate.
- `context/INDEX.md` does not exist in this worktree.

## Skills

pstack loaded: poteto-mode with its feature playbook, unslop, technical-writing, no-comments, and the principles prove-it-works, test-behavior-not-implementation, laziness-protocol and explain-the-number. This session had no subagent tool, so the no-comments review by a separate agent did not run.

## Self-check

One pass against P0 to P3. P0, P1 and P2: none open in the owned files. The timing case that could fail at random was a P2, and it is fixed. The re-pin above is the only thing left for someone else.

## HANDOFF

Logs are in `C:\Users\guard\cooks\runs\my-lead-sheet_add-songs-az_20261230-012123\tool-logs\`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| The new check is red on base for the missing behavior | `check:add-songs-az` at `2830b25a`, exit 1, 48 cases | PASS | `20261230-015050-308551-add-songs-az-base-final.log` |
| Three Add songs lists A to Z, search keeps order | `check:add-songs-az`, exit 0, 3 runs in a row | PASS | `20261230-022232-310788-final-add-songs-az-r1.log`, `20261230-022310-310844-final-add-songs-az-r2.log`, `20261230-022347-310900-final-add-songs-az-r3.log` |
| Search field at least 44 px at five widths, both themes | Same runs, and ten screenshots | PASS | `reports/add-songs-az/*.png` |
| 2,000 songs open at most 50 ms slower | Same runs | PASS | Same logs |
| Each sort, the tie-break, tap order and the CSS rule are guarded | Eight mutants, exit 1 each | PASS | `*-mut-*.log` |
| My Songs order unchanged | `check:my-songs-az`, exit 0, 3 runs in a row | PASS | `20261230-020447-309647-my-songs-az-r1.log`, `20261230-020802-309906-my-songs-az-r2.log`, `20261230-021048-310107-my-songs-az-r3.log` |
| Setlist builder | `check:setlist-builder`, exit 0, 3 runs in a row | PASS | `20261230-021428-310377-final-setlist-builder-r1.log`, `20261230-021715-310520-final-setlist-builder-r2.log`, `20261230-021952-310654-final-setlist-builder-r3.log` |
| Band library | `check:band-library`, exit 0, 3 runs in a row | PASS | `20261230-020507-309688-band-library-r1.log`, `20261230-020821-309948-band-library-r2.log`, `20261230-021102-310147-band-library-r3.log` |
| Band setlist manage | `check:band-setlist-manage`, exit 0, 3 runs in a row | PASS | `20261230-020552-309741-band-setlist-manage-r1.log`, `20261230-020857-310015-band-setlist-manage-r2.log`, `20261230-021134-310199-band-setlist-manage-r3.log` |
| Build | `npm run build`, exit 0, 3 runs in a row | PASS | `20261230-022424-310959-final-build-r1.log`, `20261230-022459-311081-final-build-r2.log`, `20261230-022534-311209-final-build-r3.log` |
| Portable | `check:portable`, exit 0, 3 runs in a row | PASS | `20261230-022452-311009-final-portable-r1.log`, `20261230-022526-311138-final-portable-r2.log`, `20261230-022555-311261-final-portable-r3.log` |
| One copy | `check:one-copy`, exit 0, 3 runs in a row | PASS | `20261230-022457-311047-final-one-copy-r1.log`, `20261230-022531-311175-final-one-copy-r2.log`, `20261230-022559-311297-final-one-copy-r3.log` |
| Other checks that read these lists | `check:band-assign`, `check:band-song-dupes`, `check:setlist-band-refs`, `check:ux-band-page`, exit 0 | PASS | `*-also-*.log` |
| ChordPro on the phone | `check:chordpro-phone`, exit 0 on its one rerun | PASS | `20261230-021328-310307-also-chordpro-phone-rerun.log` |
| Library consistency | `check:library-consistency`, exit 1, REPIN-NEEDED at line 412 | FAIL | `20261230-021328-310308-also-library-consistency-rerun.log` |
| Styles and cleanup | `check:styles-text`, `check:ux-theme-tokens`, `check:edit-cleanup`, exit 0 | PASS | `20261230-015432-308776-styles-text.log`, `20261230-015432-308779-ux-theme-tokens.log`, `20261230-022601-311332-final-edit-cleanup.log` |
| A real phone | Not run, no device here | UNPROVEN | none |
