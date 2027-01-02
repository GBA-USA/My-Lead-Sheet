/pstack:poteto-mode

## HANDOFF
GOAL: Song lengths make sense, search finds common songs, chart parsing handles two reported inputs, and a handful of small labels and limits behave.
DECIDED: Polish writer (Hydrogen). Reproduce each item first with a failing case; fix only what reproduces and list the rest in REPORT as not reproduced. (1) Hand-added songs can already take a length in Song timing (src/song-data-editor.tsx:113-125, opened as editing "timing", src/song-editor.tsx:261; "3:75" is refused by `parseRuntime`): reproduce V4-27 against it and add no second length field; a catalog total never shows a nonsense value like "318:00" (find where the total is summed and show hours as "5 h 18 min" past 60 minutes) in `setlistRuntimeLabel` only; `formatMmSs` and `songLengthText` stay as they are (per-song "62:05" is pinned at scripts/check-setlist-song-length.ts:361). (2) Search ranks an exact title match ("Wagon Wheel") first. (3) Chart parse: a "VERSE 1" heading is not duplicated; a long single-line chart becomes one section instead of failing "Add at least one section". (4) Small items: starter songs carry a "Sample" label; BPM 0 is refused with a message (already true in the song editor, src/song-editor.tsx:531, pinned by scripts/check-new-song.ts:916; if Song timing, src/song-data-editor.tsx:20-23, refuses it silently, that file is a follow-up); values like 99/99 that are out of range are refused with a message; prose chords transpose with the key.
REJECTED: changing the stored song shape; a new search engine; touching real lyrics (made-up songs only in tests).
Ruled out: sign-in flips (signin-flip-songs, merged before this); per-song length in the setlist builder beyond the total's format.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-27, V4-28, V4-29 at 5107f3c (not traced in code: reproduce first); Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.
Context budget: 200K.
Changes: a length field in the song editor; catalog total format; "Sample" label on starter songs.

## Owned files
src/song-editor.tsx, src/chordpro.ts (parse fixes only), src/import-read.ts, src/song-search-model.ts (the sort at :152), src/setlist-builder-model.ts (`setlistRuntimeLabel`, `formatMmSs`), no new field: the length is the existing `officialRuntimeSec` (src/types.ts:34; validator src/storage.ts:120), new scripts/check-song-chart-polish.ts, package.json (one line).

## Required test cases
- A time signature like "99/99" is refused with a message.
- A chord inside a prose line transposes with the key.
- A hand-added song saves "3:45" and shows it; "3:75" is refused. (if green on the old code, it is a guard: name the mutation that turns it red instead of a red run)
- Catalog total of 318 minutes shows "5 h 18 min".
- Search "wagon wheel" ranks the exact title first.
- "VERSE 1" heading parses to one heading; a 2,000-character single line parses to one section.
- BPM 0 refused with a message; starter songs show "Sample". (if green on the old code, it is a guard: name the mutation that turns it red instead of a red run)
- Each changed screen at 360/390/768/1024/1280 px, light and dark.
### Tests the reviewer will expect
- A seeded loop of 500 random chart texts (mid-word chords, curly quotes, empty lines) through the parser with no throw; print the failing seed.
- Also run: build, check:chordpro, check:chordpro-phone, check:song-import, check:song-paste, check:search, check:song-search, check:new-song, check:setlist-song-length, check:data.
- Bite proof per fix.

## Evidence checklist
| Objective | One proof |
|---|---|
| song length | check:song-chart-polish "length" |
| catalog total | check:song-chart-polish "total" |
| search exact first | check:song-chart-polish "exact title" |
| chart parse | check:song-chart-polish "verse heading" / "single line" |
| small items | check:song-chart-polish "small items" |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
A reproduced item whose fix lies outside your owned files (for example the Sample label in src/song-row.tsx or transposition in src/music.ts): keep its failing case out of the commit, name the file in REPORT as a follow-up, do not edit it. Own cook/song-chart-polish worktree off origin/mls-int-20261113, after signin-flip-songs has merged. Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Parameterized SQL only; a new column or table is added only when missing, no row rewritten, down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Never remove, skip or loosen an existing check; re-pin only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/song-chart-polish/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/song-chart-polish/EDGE-CASES-row.md.
