# REPORT: p6-setlist-builder fifth fix (PR #136)

## HANDOFF
GOAL: Make PR #136 (p6-setlist-builder; branch cook/ab-gemini-p6-setlist-builder, head 1db62eb) pass its deep verify so it can merge into mls-int-20261113. The newest verify (C:\Users\guard\cooks\state\verify-p6-setlist-builder-pr136-findings.md, 2026-11-28 8:18 PM ET) FAILed on two P2 test gaps only.
DECIDED: CoS fifth fix (2026-11-28 8:30 PM ET). Tests only. Two cases added to scripts/check-setlist-builder.ts, B43 "Enter in the name box saves the rename" and B44 "picker empty states".
REJECTED: Any change to src/, other checks, BOUND, seconds tables or CI config. Skips, retries, wider timeouts, looser comparisons. Fixing the P3 nits. Force-push, gh, Preview/Live, main, Brian's repo.
DONE MEANS, filled in:
1. B43 and B44 pass on 1db62eb plus this commit. Done, see Green.
2. Red-before. B43 is red with `onKeyDown={onNameKeyDown}` removed, and B44 is red with "No songs match." changed. src/ is reverted, and `git diff src/` is empty. Done, see Red.
3. `npm run check:setlist-builder` exits 0 three runs in a row. Done, see Green.
4. Only scripts/check-setlist-builder.ts and this report change. Done.
5. This report. Done.
SOURCE: the findings file above; src/setlist-builder.tsx:370, :600, :674; scripts/check-setlist-builder.ts.
NEEDS TERRY: none.

## What changed
- `scripts/check-setlist-builder.ts` gains B43 and B44, and both names are added to `BROWSER_CASES`, so a failed start reports them too.
- **B43.** It opens Worship Set (built-in setlist id 1), selects the name, types "Enter Renamed" with `Input.insertText`, and presses Enter with a real CDP key event and no blur. It then asserts three things. Stored setlist 1 in `leadSheetsLibraryV2` is named "Enter Renamed". Focus is still in the name box. After Close, the Setlists screen has a `section.setlist[aria-label="Enter Renamed"]`.
- **B44, part 1.** It makes "Empty States Set" with + New setlist, opens + Add songs and searches for "zzqx no such song". It asserts that `.setlist-picker [role=status]` reads "No songs match." and that the picker shows no rows.
- **B44, part 2.** It mounts the real `SetlistList` (from `src/library-lists.tsx`) with one setlist and `songs: []`, built the way B24 builds its harness. It taps the setlist, opens + Add songs, and asserts that the status reads "My Songs has no songs yet.".

## Departures from the handoff, and why
- **Placement.** Both cases run after B24, before the page-errors check and B33. They do not run directly after B42, which sits after B3 in the file. B42 is the last case by number, not by position. Running last on the main page keeps the Worship Set rename and the extra setlist away from every earlier case. It also puts both cases under the page-errors check.
- **B44's search half uses its own setlist.** My first draft opened Drag Trio, and it failed with `setlist name "Drag Trio" is not a tappable button`, because B13 signs out and Drag Trio is gone by then. There are only two built-in setlists. B43 renames one and B17 renames the other, so B44 makes its own setlist with + New setlist instead. B44 now depends on no other case.
- **B44's empty library is mounted, not stored.** The app can't reach an empty library through storage. `storedLibrary` in `src/storage.ts` always merges the built-in songs back in. So the real screen and builder are mounted with `songs: []`, the same way B24 tests "No setlists yet." The red-before for this half was not asked for and was not run.

## Red (src/ mutated, then reverted)
B43, with `onKeyDown={onNameKeyDown}` deleted at src/setlist-builder.tsx:674 (`.verify-logs/fifth/red-b43.log`, exit 1):
```
FAIL B43 Enter in the name box saves the rename: Enter saves the typed name
ok   B44 picker empty states
1 failed
```
B44, with `noSongsMatch: "No songs match."` changed to `"No songs matched."` (`.verify-logs/fifth/red-b44.log`, exit 1):
```
ok   B43 Enter in the name box saves the rename
FAIL B44 picker empty states: a search with no match says so
1 failed
```
After each run, `git checkout -- src/setlist-builder.tsx` put the file back, and `git diff src/` is empty.

## Green (three runs in a row, stock check, Windows laptop, CHROME = Google Chrome)
`.verify-logs/fifth/green-run{1,2,3}.log`:
```
run 1 exit 0   44 ok, 0 FAIL, all passed
run 2 exit 0   44 ok, 0 FAIL, all passed
run 3 exit 0   44 ok, 0 FAIL, all passed
ok   B43 Enter in the name box saves the rename
ok   B44 picker empty states
```
No retries, skips or timeout changes. The P3 nits are untouched.
