# VERIFY: paste-title-fallback, self-check pass 2 (escalated retry, head 1d17bf5)

Pass 2 found one P2, now fixed. No P0, P1 or P2 is open. Logs are in `.verify-logs/` (gitignored).

## Pass 2 finding P2-1 (fixed): the paste place's mark could not be seen

- **What.** After Paste a sheet with a refused clipboard, the chart box's amber border was there in computed style (`rgb(225, 160, 30)`, 1 px). the browser's focus ring (`outline: auto`, near black; the checks here run headless Edge through `CHROME`) is drawn over it, and the box always has focus in this state. A 360 px screenshot showed nothing new under the words. To the eye that is the ruled-out "a note plus focus on the chart". R20s passed because it reads `borderTopColor`, not pixels.
- **Test first.** b424ad7 adds R21s (test only). It takes a real screenshot round the chart box before the tap, after the tap and after the paste is taken, at 360 and 390 px, with the clipboard refused and empty, and with a chart in the box and an empty box. It counts accent-coloured pixels. Red at cb75946: `0 accent pixels on an edge of 2408`.
- **Measure corrected, thresholds unchanged.** 1c6f73b fixes two faults in R21s's own measure. The box is scrolled back on screen before the "ring goes" reading, because the taken paste scrolls the preview into view (box at y = -133). Only the 6 px band outside the box is counted, because LCD text antialiasing gave the chart's own letters 484 orange pixels. With the corrected measure and without the fix, R21s is still red: `0 accent pixels on an edge of 2408` (`t2-r21-red2.log`, 85 ok, 1 FAIL).
- **Fix.** 71b4e75: while the box waits, an inline `outline: 2px solid var(--accent)` takes the focus ring's place (1d17bf5 dropped the 2 px offset; the ring still sits in the band outside the box). R21s, R20s, case 20 and `check:new-song` 2b are green.

## Pass 2 finding P2-2 (fixed, caused by the P2-1 fix): perf 1 size budget

- **What.** `check:song-import` perf 1 needs the main script within 15 KB gzipped of fcffb43, which is 242.3 KB. Base f7a4716 is 242.19 KB and pass 1's head was 242.300 KB, exactly at the line. 71b4e75's outline made it 242.327 KB: `FAIL perf 1 ... 242.33 KB is within 242.3 KB` (`cycle2-1-check:song-import.log`).
- **Fix.** 1d17bf5 brings it to 242.299 KB. The ring loses its offset. The waiting box keeps the usual placeholder, because the bold words right above it say where to paste. The words now read "Paste your sheet into the box. The app could not read what you copied. Press Ctrl+V, or touch and hold the box." No check asserts the dropped words.
- **Left for the runner.** The margin is about 1 byte. The base already uses 14.89 KB of the 15 KB, so the next cook that adds to the main script will trip perf 1 whatever it does.

## Pass 2: three runs in a row at 1d17bf5 (`cycle3.tsv`)

| check | run 1 | run 2 | run 3 |
| build | 0 | 0 | 0 |
| check:song-paste | 0 (86 ok) | 0 (86 ok) | 0 (86 ok) |
| check:new-song | 0 | 0 | 0 |
| check:song-import | 1 (perf 2 only, 11738 ms) | 1 (perf 2 only, 6874 ms) | 1 (perf 2 only, 8095 ms) |
| check:portable | 0 | 0 | 0 |
| check:one-copy | 0 | 0 | 0 |
| check:song-start (extra) | 0 | 0 | 0 |

In each song-import run, perf 1 is ok at 242.30 KB and 60 cases pass. There is no lint script in package.json.

## Pass 2 re-checks of pass 1

- **Title fallback edge cases** (`readPaste`, this pass): title plus artist with no blank gives `Harbor Lights` (the first left-out line wins). The C7 line over a section, and over an artist line and chords, gives `QA TEST C7R Paste Title`. `"   Song 42   "` over chords gives `Song 42`. A sung line, `Capo 2`, a chord row first and a section label first give no title. `{title: Real Name}` still wins over a title line.
- **`check:song-import` perf 2 with the reader doing nothing.** With `readPaste` stubbed for one run to return the text as it came (no reading at all), perf 2 is still 6673 ms, over 5 s (`t2-stub-song-import.log`; the stub breaks the other import cases, as it must, and was removed straight after). The import code does not import `src/song-editor.tsx`. So no change in this cook's files can bring perf 2 under 5 s on this laptop.
- **`check:song-import` perf 2, re-run in this pass.** Head 6857 ms. Base f7a4716 (both src files swapped back, then restored) 7248 ms, the same single FAIL, 60 ok. `readPaste` is called once per file (`draftOf` in the pile reducer, `src/song-import.ts:332`). 100 calls take 18.6 ms in Node, about 75 ms at 4x, so the files this cook owns cannot bring 6.9 s under 5 s. The machine: i7-8550U, on AC at 99%, Balanced plan, CPU load 11%. The memory notes record this case red on this laptop at a CI-green head (PR #136). The checks run headless Edge here; one run with Google Chrome (`CHROME` set to chrome.exe) is also red: 7010 ms, perf 2 only, 60 ok (`t2-chrome-song-import-1.log`).

# Pass 1 (head 57430c9, tests ab129c8, base f7a4716)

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
