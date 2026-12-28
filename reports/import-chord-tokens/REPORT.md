## HANDOFF
GOAL: Every chord a pasted chart writes lands over its syllable or in a bar row. None stays in the lyric text, becomes a heading, or is dropped.
DECIDED: `storedChord` stays the one chord rule. `chordsIn` and `boxOf` apply it to a bracket, `barRowOf` to a bar row, `chordRowOf` to a row over words, `pastEnd` to chords after the words.
REJECTED: A second chord rule. A bar mark inside a chord name. Reading the chord out of an unclosed bracket, because case 6 says it stays as words.
Ruled out: `src/paste-header.ts`, `src/import-read.ts`, the review screen. `src/import-safety.ts` and `scripts/check-song-paste.ts` needed no change.
Changes: `src/song-paste.ts`, one rule in `src/song-text.ts`, 14 `red` marks in nine want files, `scripts/check-paste-chords.ts`, one `package.json` line, this folder.
NEEDS TERRY: one choice, chart 30 below.

## Result

`check:import-torture` prints `clean 24/40`. The base prints `clean 19/40`. The new clean charts are 03, 10, 11, 14 and 15. Every `chords` and `brackets` mark on the nine charts is gone except on chart 30.

## Chart 30: the brief asks for two things that cannot both hold

- Case 6 says an unclosed `[G words` or `[C` stays as words, and the safety net flags it.
- The reviewer list says the `chords` and `brackets` marks come off all nine charts. Chart 30's want file counts those two chords and allows no unclosed bracket.

I followed case 6. Chart 30 keeps both marks and says Check this. Its false heading is gone, so its `sections` mark is removed. To clear the other two, someone must decide that the reader repairs an unclosed bracket. Then case 6 changes.

## What the reader does now

| Pasted | Chart |
|---|---|
| `[\|A] [\|A] [\|Csus2] [G/B] [Csus2\|…] [\|Em] [\|G] [A] [\|]` | `\| A \| A \| Csus2 G/B Csus2 \| … \| Em \| G A \|` |
| `[\|A]Rain on [\|] the roof` | A over Rain, no mark |
| `[Bb(add9)]`, capo 2 | `[Cadd9]`. The base wrote `[Cadd9 ]` |
| `C∆7`, `Bø7`, also `△`, `Ø`, `º` | `Cmaj7`, `Bm7b5` |
| `[G \| D \| Em \| C]`, `2/4 \| D / \| G / \|` | bar rows, with a bar line put first |
| `(G)   [C]   G*   N.C.` | four chords |
| a chord three spaces or more past the words | on the row above, at its own column |
| `A` alone under a row of two chords or more | sung, except in a part nobody sings, such as an intro |

The `…` is a held bar, not decoration. With it counted, chart 01's intro has the 12 measures its label says and its interlude has 14.

`src/song-text.ts` changed because `[G Amazing grace? No:` ends in a colon and `[C` is all capitals, so the stored-chart reader took both for headings.

## Limits to know

- A chord `A` alone on a line under a longer chord row, with words below it, is now read as sung. That is case 8 as written. The text does not say which it is.
- A chord two spaces past the words stays in the words. Three is the gap the safety net uses.
- `[G x2]` and `[G, D]` are still headings. `C7alt` has no stored spelling.
- `G | D | Em` with no bracket and no time signature still loses its bar lines, as on the base.
- The rules run on a paste and a picked file. `[|A]` typed by hand into the chart box is not rewritten.
- `check:import-safety` has two bite cases, S1 on chart 03 and S5 on chart 15, that now say "the chart is right now". Its small S1 and S5 cases still run.

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_import-chord-tokens_20261228-055435\tool-logs\`.

| Checklist item | Proof |
|---|---|
| B1 fixed, chart 01's intro lines | `check:paste-chords` cases 1, 1b, 1c |
| Spellings, bar rows, bad brackets | cases 2, 3, 4, 5, 5b, 5c, 6 |
| No lyric lost or gained | cases 7 and 8 compare the words as well as the chords |
| Old pastes unchanged | `same.mjs`: `tests/fixtures/paste` 16 of 16 readings the same, built-in library 60 of 60. In the torture pack only the lines this brief names differ |

| Command | Result | Log |
|---|---|---|
| `check:import-torture`, `check:import-safety` on the base, turn 1 | exit 0, exit 0 | `-base-torture.log`, `-base-safety.log` |
| `check:paste-chords`, three runs in a row | exit 0 each | `-done-pc1.log`, `-done-pc2.log`, `-done-pc3.log` |
| `check:paste-chords` on the base source | exit 1, 11 of 13 cases fail. 5b and 9 are guards | `-done-base.log` |
| `check:import-torture` | exit 0, clean 24/40 | `-done-torture.log` |
| `check:import-safety` | exit 0 | `-done-safety.log` |
| `check:chords` | exit 0 | `-done-chords.log` |
| `check:song-paste`, unmodified | exit 0 | `-done-songpaste.log` |
| `check:song-import` | exit 0 | `-done-songimport.log` |
| `check:chord-edit` | exit 0 | `-done-chordedit.log` |
| Extra: `check:paste-header`, `check:one-copy`, `check:song-import-pdf`, `tsc --noEmit`, eslint on the changed files | exit 0 | `-done-header.log`, `-done-onecopy.log`, `-done-pdf.log`, `-done-tsc.log`, `-done-lint.log` |
| `mutate.mjs`, one rule broken at a time | 35 of 35 killed, control passes | `-done-mutation.log` |

`readPaste` on chart 25 takes 1.19 to 1.20 times base, the median of 200 runs over three rounds (`-y-bench.log`). The limit for the sibling cook was 1.5.

Not run: the full `npm run verify`, by the laptop rule. CI is the gate for it. Nothing was pushed.
