## HANDOFF
GOAL: Lines that are not the chart stay out of it. A double-spaced Word paste comes back as chord rows over their lyrics.
DECIDED: A fingering grid is found by its shape. A page number with a total is left out and counted. A paste counts as double-spaced only when no two of its lines touch. Two-column text is flagged, not split.
REJECTED: Matching a site by name. Splitting columns by gap width. Dropping a line without counting it in `leftOut`. Re-pinning case R17 of `check:song-paste`.
Ruled out: `src/song-text.ts`, `src/paste-header.ts`, the review screen. `src/import-safety.ts` needed no change.
Changes: `src/song-paste.ts`, the `red` marks of chart 02, `scripts/check-paste-junk.ts`, one `package.json` line, this folder.
NEEDS TERRY: two pins in a file this cook does not own, and one decision on chart 30. Both are next.

## The pack ends at 38 of 40, not 39

`check:import-torture` prints `clean 38/40`. The base prints `clean 37/40`. Chart 02 is now clean. Charts 23 and 30 are red.

Chart 23 is red by design. Chart 30 has two brackets that never close, `[G Amazing grace? No:` and `[C outside my door`. Its want file asks for G and C as chords. `check:paste-chords` case 6 pins the same text as words, with a flag on the import. Both cannot hold, and this cook owns neither rule.

**Decide:** should the reader repair a bracket that never closes? If yes, change case 6 and the reader. If no, change chart 30's want file.

## CI will be red until two pins change

`check:paste-sections` exits 1 on two expected values that this brief contradicts. The file is not on the owned list, so I did not edit it.

| Pin in `scripts/check-paste-sections.ts` | It expects | This brief asks for |
|---|---|---|
| line 203, case 6c | 4 of chart 24's 8 chords over lyrics | all 8 (case 4) |
| line 215, case 7 | chart 21's INTRO with nothing in it | no empty section (case 7) |

The fix is to list all eight pairs at line 203, and to write `["INTRO", "Tab left out"]` for `["INTRO"]` at line 215. A temp copy with only those two changes passes (`-final-pin.log`).

## What the reader does now

| Pasted | Chart |
|---|---|
| `Cadd9  x32033`, `G: 320003`, `C x 3 2 0 1 0`, several on one line | left out, counted under "tab lines" |
| `Page 1 of 2`, `page 2 / 3` | left out, counted under "site lines" |
| a part that held only tab | keeps its heading, with the note "Tab left out" |
| a blank line after every line | the blank lines go, and each chord row sits over its lyric |
| two columns side by side | imported as before, less the page numbers, and the row says Check this |

Chart 02 failed because `x32033` matched the repeat mark `x 32033`. The grid line was read as a chord row, and it started the chart.

## Limits to know

- A bare `Page 3` stays in the chart, and the safety net flags it.
- An app's copy also has a blank line after every line. The reader tells the two apart by a short line in lower case, or by a chord under a chord. A copy with neither reads as a Word paste. That is 2 of the 600 seeded copies in R17. In both, the words and chords keep their order, but a chord with no words after it goes on its own row. Before, it sat past the end of the last lyric.
- A Word paste with one chord to a line and a lyric of four words or fewer in lower case is still read as an app's copy.
- With seeds other than the one R17 uses, a few copies change when their chart is pasted again: 1 of 600 on seeds 1, 3 and 5. The base has the same count.

## The R17 failure, fixed in session 1

`check:song-paste` R17 failed at run 167. The new path kept a no-break space or a tab at the end of a line, and the older path drops it. The new path now drops it too. `check:paste-junk` case 4b covers it, and failed before the fix (`-red-trim.log`).

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_import-junk-rejoin_20261228-073121\tool-logs\`. Every row ran on the final source.

| Checklist item | Proof |
|---|---|
| Fingering grid out | `check:paste-junk` cases 1, 2 and 3 |
| Word paste rejoined | cases 4, 4b, 5 and 5b |
| Page marks and empty sections out | cases 6 and 7 |
| Two columns flagged | case 8 |
| Pack end state | `clean 38/40`, **not the 39/40 the brief asks for** |

| Command | Result | Log |
|---|---|---|
| `check:paste-junk` on the base source | exit 1, 7 of 12 cases fail | `-final-base-red.log` |
| `check:paste-junk`, three runs in a row | exit 0 each | `-final-junk1.log`, `-final-junk2.log`, `-final-junk3.log` |
| `check:song-paste` | exit 0, 86 cases pass, R17 included | `-song-paste3.log` |
| `check:import-torture` | exit 0, clean 38/40 | `-final-torture.log` |
| `check:import-safety`, `check:chords`, `check:one-copy` | exit 0 | `-final-safety.log`, `-final-chords.log`, `-final-one-copy.log` |
| `check:paste-sections` | **exit 1**, the two pins above | `-final-sections.log` |
| `check:paste-chords`, `check:paste-header`, `check:portable` | exit 0 | `-final-<name>.log` |
| `check:song-import`, `check:song-import-pdf` | exit 0 | `-final-import.log`, `-final-import-pdf.log` |
| `tsc --noEmit`, eslint on the two source files | exit 0 | `-final-tsc.log`, `-final-eslint.log` |
| `mutate.mjs`, one rule broken at a time | 27 of 27 killed, control passes | `-final-mutate.log` |
| `fuzz.mjs`, 4,000 double-spaced charts | 0 read wrong, 3,970 on the base | `-final-fuzz.log` |
| `r17.ts`, 600 app copies | 2 charts differ from the base, no variant differs | `-final-r17.log` |
| `reports/import-chord-tokens/same.mjs` against the base | library 60 of 60 the same. In the pack only charts 02, 21, 23 and 24 differ | `-final-same.log` |

Not run: the full `npm run verify`, by the laptop rule. CI is the gate for it. Nothing was pushed. This session has no Agent tool, so no separate reviewer read the diff.
