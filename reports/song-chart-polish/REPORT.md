# REPORT: song-chart-polish

## HANDOFF
GOAL: Song lengths make sense, search finds common songs, chart parsing handles two reported inputs, and a handful of small labels and limits behave.
DECIDED: Writer is @ClaudeDuet (in place of the brief's old writer line). Every item was reproduced first, and only what reproduced inside the owned files was fixed. No new length field: the length is the existing `officialRuntimeSec`. src/types.ts and src/storage.ts were not touched.
- Fixed (3): catalog total past an hour reads "5 h 18 min" (`setlistRuntimeLabel` only); catalog search puts an exact title first (the sort in `songsOf`, src/song-search-model.ts:152); the song editor refuses a time signature such as 99/99 with a message.
- Guards, green on the old code (5): Song timing length 3:45 / 3:75; "VERSE 1" heading; a 2,000-character single line (lowercase, bracketed, chords); BPM 0 in the song editor; a 500-seed parser fuzz. Each one has a named mutation that turns it red (Bite proofs below).
- Reproduced, but the fix is outside the owned files, so no failing case is committed (follow-ups): see Follow-ups.
DONE MEANS: every EVIDENCE row is PASS, or is UNPROVEN with the reason given.
NEEDS TERRY: none. One product question is listed under Follow-ups (prose chords). It is not a blocker because its fix is outside this cook's files.
Branch: `claude/sharp-carson-xq3iop` (this session can push only there). CoS pushes it on as `cook/song-chart-polish`. Base `origin/mls-int-20261113` @ 33f4aea.

## What changed
| File | Change |
|---|---|
| scripts/check-song-chart-polish.ts | new check, committed first (b66456f), red on the old code by name |
| package.json | one line: `check:song-chart-polish` |
| src/setlist-builder-model.ts | new `totalText`: m:ss under an hour, then `H h M min`. Only `setlistRuntimeLabel` uses it. `formatMmSs` and `songLengthText` are unchanged |
| src/song-search-model.ts | `songsOf(body, typed)`: a recording whose title is word-for-word what was typed (`plainWords`) sorts first. After that, the order is the catalog's (score, then releases) |
| src/song-editor.tsx | exported `detailsProblem(form)`: the existing BPM refusal plus a time signature check. When the field starts with N/D, N must be 1-32 and D must be 1, 2, 4, 8, 16 or 32. Words after the numbers are kept (the library has "7/4 on the verse riff — count 7, not 4"). Save shows the message and unfolds Song details, the same way the BPM refusal already does |

Words on screen: the new message sits beside the file's existing `BAD_BPM` constant, because that is how this file keeps its screen words. src/messages.tsx is the chat list, not a words map.

## Reproduction
| Item | On the old code | Outcome |
|---|---|---|
| V4-27 length (Song timing) | 3:45 saves as 225 s and shows 3:45. 3:75 is refused. Not reproduced | guard "length" |
| catalog total | 318 min shows `318:00` | fixed, case "total" |
| search exact title | `Wagon Wheel Blues` (score 100) listed before `Wagon Wheel` (90) | fixed, case "exact title" |
| VERSE 1 heading duplicated | one heading when typed, pasted, or sent through ChordPro and back. Not reproduced | guard "verse heading" |
| 2,000-char single line | lowercase, bracketed and chord lines give one section that saves. An ALL-CAPS line is read as a heading and fails "Add at least one section" | guard for the first three; ALL-CAPS is a follow-up |
| BPM 0 (song editor) | refused with the BPM message. Not reproduced | guard "small items: BPM 0" |
| 99/99 time signature | saved silently | fixed, case "small items: 99/99" |
| Sample label on starter songs | no "Sample" label anywhere in src | follow-up |
| prose chords transpose | a chord named in a Note line does not transpose. It shows the original-key hint instead | follow-up / product question |

## Bite proofs
Log: reports/song-chart-polish/logs/bite.log. Each mutation was applied by itself, the check was run, and the file was restored.
| Case | Mutation | Result |
|---|---|---|
| length (guard) | src/song-data-editor.tsx `parseRuntime`: `([0-5]\d)` → `(\d\d)` | length FAIL "3:75 is refused" |
| verse heading (guard) | src/chordpro.ts `songToChordPro`: remove `labelled = true;` | verse heading FAIL "ChordPro and back keeps one VERSE 1" |
| single line (guard) | src/song-text.ts `parseSheet`: a lyric row sets `current = null` instead of adding | single line FAIL |
| BPM 0 (guard) | src/song-editor.tsx: remove the BPM line of `detailsProblem` | BPM 0 FAIL |
| fuzz (guard) | src/song-paste.ts `readPaste` throws on some inputs | fuzz FAIL, prints "seed 7" and the text |
| total (fix) | `totalText` → `formatMmSs` | total FAIL |
| exact title (fix) | drop `b.exact - a.exact ||` | exact title FAIL |
| 99/99 (fix) | `if (false && meter && …)` | 99/99 FAIL |

## Checks
| Check | Result | Log |
|---|---|---|
| check:song-chart-polish (old code) | 4 FAIL by name (total, exact title, both small items), 4 ok guards | logs/red-old-code.log |
| check:song-chart-polish × 3 | all passed, 3 of 3 | logs/green-run-{1,2,3}.log |
| build | pass | logs/build.log |
| check:chordpro | pass | logs/chordpro.log |
| check:song-paste | pass | logs/song-paste.log |
| check:song-search | pass | logs/song-search.log |
| check:setlist-song-length | pass, 9 cases (L4 draws the MIX set, whose total is now `1 h 6 min + …`, at 360/390/768/1024/1280 px in day and stage themes with no sideways page scroll) | logs/setlist-song-length.log |
| check:data | pass | logs/data.log |
| check:chordpro-phone | red in this sandbox: "timed out waiting for the end of Create account" | logs/chordpro-phone.log |
| check:song-import | red in this sandbox: 4 cases time out on sign-in or the session | logs/song-import.log |
| check:search | red in this sandbox: the same Create account timeout | logs/search.log |
| check:new-song | red in this sandbox: the same Create account timeout | logs/new-song.log |
| check:setlist-builder (extra; it pins `setlistRuntimeLabel`) | red in this sandbox: the same Create account timeout | logs/setlist-builder.log |

The red checks are the sandbox, not this change. check:search and check:new-song were run on the untouched base commit 33f4aea, and both fail at the same Create account step (logs/base-search.log, logs/base-new-song.log). The sandbox proxy refused workers.cloudflare.com while these ran. None of them reached an assert this change touches, so no REPIN-NEEDED is written. CI Deep verify on the PR is the proof for these five.

Rule flips: none. No existing assert was changed.

## Follow-ups (outside the owned files; no edits, no failing case committed)
1. src/song-text.ts `read()` (lines 46-48): a long single line in capitals reads as a heading with no lines, so Save says "Add at least one section". Suggested rule: a line over a heading's usual length (for example 60 characters) is a lyric.
2. src/song-row.tsx or src/library-lists.tsx: starter songs have no "Sample" label.
3. src/song-data-editor.tsx: Song timing turns down BPM 0 and 3:75 silently (Save is disabled, and the field only gets aria-invalid). It also saves 99/99 unchecked (lines 44-45). It could reuse `detailsProblem` from src/song-editor.tsx.
4. src/song-paste.ts: a pasted `{start_of_verse: label="VERSE 1"}` gives the heading `LABEL="VERSE 1"`.
5. src/sheet.tsx:385-388 and src/music.ts: a chord named inside a prose note is not transposed. It shows the original-key hint, which looks deliberate. Product question for whoever owns the sheet: should prose chords transpose?

Not done: screenshots of each changed screen at 5 widths in light and dark. The only screen changes are one text (the total) and one alert message that reuses the existing `.song-editor-problem` style. check:setlist-song-length L4 covers the total partly; nothing covers the editor alert.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| song length | check:song-chart-polish "length" (guard, bite: parseRuntime `\d\d`) | PASS | reports/song-chart-polish/logs/green-run-1.log, bite.log |
| catalog total | check:song-chart-polish "total" (red → green) | PASS | reports/song-chart-polish/logs/red-old-code.log, green-run-1.log |
| search exact first | check:song-chart-polish "exact title" (red → green) | PASS | reports/song-chart-polish/logs/red-old-code.log, green-run-1.log |
| chart parse | check:song-chart-polish "verse heading" / "single line" (guards, bitten). The ALL-CAPS single line is follow-up 1 | PASS (guards); the reproduced ALL-CAPS case is a follow-up | reports/song-chart-polish/logs/green-run-1.log, bite.log |
| small items | check:song-chart-polish "small items" (BPM 0 guard; 99/99 red → green). Sample label and prose chords are follow-ups 2 and 5 | PASS for BPM 0 and 99/99; Sample and prose chords are follow-ups | reports/song-chart-polish/logs/green-run-1.log |
| parser fuzz | check:song-chart-polish "fuzz" (500 seeds, bitten) | PASS | reports/song-chart-polish/logs/green-run-1.log, bite.log |
| 3 green runs | check:song-chart-polish × 3 | PASS | reports/song-chart-polish/logs/green-run-{1,2,3}.log |
| existing checks | build, chordpro, song-paste, song-search, setlist-song-length, data | PASS | reports/song-chart-polish/logs/*.log |
| existing checks (browser sign-in) | chordpro-phone, song-import, search, new-song | UNPROVEN (sandbox: Create account times out, also on the base commit); CI Deep verify | reports/song-chart-polish/logs/*.log, base-*.log |
| screens 360-1280 px, light and dark | check:setlist-song-length L4 (total, partly); editor alert not covered | UNPROVEN | reports/song-chart-polish/logs/setlist-song-length.log |
