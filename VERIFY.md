# VERIFY: paste-title-fallback, self-check pass 1 (head 57430c9, tests ab129c8, base f7a4716)

One pass. No P0, P1 or P2 is open. Logs are in `.verify-logs/` (gitignored).

## Red on the base, green on this head

The tests went in first (ab129c8, test only). They ran against the base reader and editor (f7a4716):
`head-song-paste.log` shows 81 ok and 4 FAIL, each failing for the brief's reason.

| case | brief item | red on the base (f7a4716) | at 57430c9 |
| R18 | 1-4 C7 exact line, all caps, long title, digits, spaces trimmed, over a section label and over a chord row, through Save and a ChordPro reload | `DataMuse C7's exact line over a section label: the title ({"keyRoot":"G","keyMode":"major"})`, so Title is empty | ok |
| R18s | 1-4 in the browser at 360 and 390 px, by Paste a sheet and the empty chart box; Save is not stopped for a title; edit, Save, reload | `360 px, DataMuse C7's exact line by Paste a sheet: the Title field holds the title line` | ok |
| R19s | 6 typed title kept (both ways, Save, reload) and offline paste fills Title | `with the network off the Title field holds the title line` | ok |
| R20s | 7 clipboard refused or empty, at 360 and 390 px | `360 px, the clipboard refused: the chart box is marked as the place to paste` | ok |
| R19 | 5 no-title forms: sung, runs on, full stop, site line, key line, chord row first, section label first | green on the base (a guard) | ok |
| R8, R11s, R12s | 5 and 6, the existing R8 no-title forms and typed-title cases | green | ok, unchanged |
| 20 | the old clipboard-refused case: words, cursor in the box, a keyboard paste into the empty box is cleaned | green | ok, unchanged |

## Mutations (each one reverted after its run)

| id | mutation | result |
| M1 | the fallback takes the first left-out line with no title-case test (the brief's literal wording) | red: "Lantern road is winding slow" over a chord row and over a section, and "Lantern road is winding," all become titles (the R8 and R19 forms) |
| M2 | the fallback is gated on `titleShaped` (eight words at most) | red: the long title gives no title (R18) |
| M4 | the waiting box keeps its border and words but leaves a paste in a box with text to the box | red: R20s `the app takes a keyboard paste into the box that holds a chart` (real check run, `mut-m4.log`) |

M1 and M2 were run with a probe of the pure reader (`readPaste` on the R18/R8/R19 inputs), not the full check. M4 was run with the full `check:song-paste`.

## Brief items

- **Typed title never overwritten.** `formWithPaste` fills Title only when `open("title")`, and that is unchanged. R19s and R12s cover it.
- **Chord line or section label never the title.** These lines start the chart (read kind `chords` or `heading`), so they are never a left-out text line. R19 covers it.
- **Spaces trimmed.** R18 `"   Song 42   "` gives `Song 42`. CRLF, no-break spaces and tabs all give the same title (R18).
- **Offline and signed out.** The facts come from `readPaste`, which is pure. R19s covers offline in the browser. Signed out has no browser case, because New song needs the stub account. The path is the same pure reader.
- **No weakened check.** The diff of `scripts/check-song-paste.ts` only adds lines. No existing assertion, timeout or skip changed, and no other check file changed.
- **Clipboard fallback.** The chart box becomes the paste place: it is scrolled on screen, holds the cursor, gets an accent border, and is described by the words "Paste your sheet into the box. The app could not read what you copied. ...". A paste there is taken as the sheet even when the box already holds a chart. `check:new-song` 2b (the cursor in the Chart box) and `check:song-start` S5 stay green.

## Three runs in a row (`cycle.tsv`)

| check | run 1 | run 2 | run 3 |
| build | 0 | 0 | 0 |
| check:portable | 0 | 0 | 0 |
| check:one-copy | 0 | 0 | 0 |
| check:song-paste | 0 (85 ok) | 0 | 0 |
| check:new-song | 0 | 0 | 0 |
| check:song-import | 1 | 1 | 1 |
| check:song-start (extra) | 0 | 0 | 0 |

`check:song-import` fails on one case only, perf 2: 100 picked text files must reach their last row within 5 s at 4x CPU slowdown. The other 60 cases pass. The base f7a4716 fails the same case on this laptop.

| perf 2 | runs (ms) |
| base f7a4716 | 7386, 8554, 6735 |
| this head | 7165, 9642, 6837, 6769, 6759 |

The machine was idle (CPU about 3%; only the user's own Chrome and a referee process were running). This is the laptop's speed, not this change. The change makes `headerFacts` do less work, not more. It is pre-existing and not P0-P2 for this cook, and it is left for a run on the CI box.
