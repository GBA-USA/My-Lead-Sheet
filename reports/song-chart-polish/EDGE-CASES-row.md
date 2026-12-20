# song-chart-polish: edge cases

One row per edge case. The Case column names the check:song-chart-polish case that covers it, or says where it is open.

| Area | Input | Result | Case |
|---|---|---|---|
| total | 318 min across 3 songs | `5 h 18 min` | total |
| total | 318 min + 1 song with no length | `5 h 18 min + 1 song untimed` | total |
| total | exactly 3600 s | `1 h 0 min` (an hour reads in hours from 60:00 on) | total |
| total | 3599 s | `59:59` (under an hour unchanged) | total |
| total | 2 × 240 s | `8:00` (short sets unchanged) | total |
| total | 3725 s for one song's row | `62:05`: `songLengthText`/`formatMmSs` unchanged, as pinned at scripts/check-setlist-song-length.ts:361 | total |
| total | seconds past the last minute (5 h 18 min 59 s) | `5 h 18 min`: minutes are floored, as m:ss floors seconds | by reading `totalText` (not a case) |
| length | Song timing `3:45` on a hand-added song | stored as `officialRuntimeSec` 225, kept through a chart edit, row shows `3:45` | length |
| length | Song timing `3:75` | refused (`parseRuntime` null, Save disabled) | length |
| exact title | typed `wagon wheel`, catalog scores `Wagon Wheel Blues` 100, `Wagon Wheel` 90 | `Wagon Wheel` first | exact title |
| exact title | `Wagon Wheel (live)` | counts as exact (round brackets set aside, as `askedWords` already does) | exact title |
| exact title | `Wheel of the Wagon` (same words, other order) | not exact; stays in catalog order | exact title |
| exact title | curly apostrophe or capitals in the title | folded the same way as the query (`plainWords`) | by reading (not a case) |
| verse heading | `VERSE 1`, `VERSE 1:`, `[VERSE 1]` typed or pasted | one heading `VERSE 1` | verse heading |
| verse heading | VERSE 1 with sung, bars, sung, note lines through ChordPro and back | one `VERSE 1`, 4 lines | verse heading |
| verse heading | `Verse 1` then `VERSE 1` on the next line | two sections: the player typed two headings. Not counted as the reported bug | not a case |
| verse heading | pasted `{start_of_verse: label="VERSE 1"}` | heading reads `LABEL="VERSE 1"` (src/song-paste.ts). Seen while reproducing, outside the owned files | follow-up, no case committed |
| single line | 2,000-char lowercase lyric line | one section, saves | single line |
| single line | 2,000-char line with inline [chords] | one section, saves | single line |
| single line | 2,000-char chord-only line | one section (bars), saves | single line |
| single line | 2,000-char ALL-CAPS line | read as a heading with no lines, so it fails "Add at least one section". Fix belongs in src/song-text.ts `read()` (lines 46-48) | follow-up, failing case kept out of the commit |
| small items | BPM `0` in the song editor | `BPM must be a whole number the metronome can play` | small items (BPM) |
| small items | BPM `0` in Song timing | Save is disabled with no message (src/song-data-editor.tsx:20-23, 138) | follow-up |
| small items | time `99/99`, `4/3`, `0/4`, `4/0`, `33/4`, `4/128` in the song editor | `Time signature must be beats over 1, 2, 4, 8, 16 or 32, like 4/4 or 6/8`, details unfold | small items (99/99) |
| small items | `4/4`, `3/4`, `6/8`, `7/4`, `12/8`, `5/16`, ` 2/2 ` | saves | small items (99/99) |
| small items | library texts `7/4 on the verse riff — count 7, not 4`, `3/4 — waltz, count 1-2-3` | saves (only the leading numbers are checked) | small items (99/99) |
| small items | empty, or words only (`free`) | saves (no numbers to check) | small items (99/99) |
| small items | `99/99` typed in Song timing | saved with no check (src/song-data-editor.tsx:44-45) | follow-up |
| small items | starter songs show "Sample" | no such label anywhere in src (grep for Sample/starter) | follow-up: src/song-row.tsx / src/library-lists.tsx |
| small items | chord named in a prose note ("Note: play G here") under transpose | not transposed; the note shows the original-key hint (src/sheet.tsx:385-388, `namesChords` in src/music.ts), on purpose | follow-up / product question |
| fuzz | 500 seeded texts: chords inside words, curly quotes, empty lines, directives, stray brackets | no throw in parseSheet, readPaste, chordProToSong, songToChordPro round trip; a throw prints its seed | fuzz |
