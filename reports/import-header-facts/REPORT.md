## HANDOFF
GOAL: The lines above a chart give the import its artist, title, key, tempo, time, capo and runtime, however the page wrote them on one line.
DECIDED: One header reader in the new `src/paste-header.ts`. It cuts a line into parts and reads each part with one table of fields. `readLine` and `headerFacts` call it. `readPaste` sets `facts.lengthSec`.
REJECTED: One more whole-line pattern per header shape. Guessing an artist from a sung line.
Ruled out: `src/song-import-model.ts`, `src/song-import.tsx`, `src/song-editor.tsx`, `src/song-text.ts`. None of them changed.
Changes: `src/paste-header.ts`, the header half of `src/song-paste.ts`, `red` marks in 35 want files, `scripts/check-paste-header.ts`, one `package.json` line, this folder.
NEEDS TERRY: none.

## Result

`check:import-torture` prints `clean 19/40`. The base prints `clean 2/40`. Every header mark is gone except `key` on chart 15. That chart names no key, and the torture-pack report gives the mark to the chord cook.

One briefed check is red on this laptop. `check:song-import` fails `perf 2`, a speed limit, and the base fails the same case.

## How a line is read

1. `readHeader` tries the whole line as one field, such as `Key: G`.
2. If that fails, it cuts the line at bars and dots, then at field labels, then at commas, brackets and dashes, then at words such as `at` and `in`.
3. Every part must be a field. One unknown part means the line is no header and it stays where it was.
4. A part such as `4/4` or `in G` counts only beside another fact, because a chart can hold it on a line of its own.

The artist comes from the first of these that names one: a ChordPro tag, an `Artist:` or `by` line, a dash on the title line, a bare line under the title, a songwriting credit.

## Limits to know

- A bare line under the title must be written as a name. If the chart has no heading, it also needs two words, none that singers use often (`you`, `me`, `oh`), and none the chart sings. So `Hello` over `Adele` over a chord row leaves the artist blank.
- A title-cased sung line with none of those signs can still pass as an artist, for example `Lantern Song`, `Morning Has Broken`, then a chord row.
- `Artist - Title` is read as `Title - Artist`. The text does not say which it is.
- `By the Night Owls`, with a capital B and a small t, is left blank, because `By the river` is sung.
- `{duration: 4:05}` is still counted as a directive. The ChordPro branch was outside this brief.
- `Draft` has no runtime yet, so the review list does not show `lengthSec`. `import-safety-net` adds that.

## EVIDENCE

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_import-header-facts_20261228-033221\tool-logs\`.

| Checklist item | Result | Proof |
|---|---|---|
| B3 read | 4/4, 106, G major, 245 seconds | `check:paste-header` case 1 |
| Combined headers read | cases 2 to 5 pass | `check:paste-header` |
| Artist kept, none false | cases 6, 6b, 7, 7b, 7c, 7d pass. All 33 red `artist` marks are gone | `check:paste-header`, `check:import-torture` |
| Runtime set | 01: 245, 06: 222, 34: 225, 40: 252 | `check:paste-header` case 9 |
| Pack moved | `clean 2/40` to `clean 19/40` | `-base-torture.log`, `-ftort.log` |

| Command | Result | Log |
|---|---|---|
| `check:paste-header`, three runs in a row | exit 0 each | `-done1.log`, `-done2.log`, `-done3.log` |
| `check:paste-header` on the base source | exit 1, 12 of 14 cases fail | `-done-base.log` |
| `check:import-torture` | exit 0 | `-ftort.log` |
| `check:song-paste`, unmodified, run alone | exit 0, 86 of 86 cases | `-official-paste.log` |
| `check:chords` | exit 0 | `-fchords.log` |
| `check:one-copy` | exit 0 | `-fonecopy.log` |
| `check:song-import` | **exit 1**, 60 of 61 cases pass. `perf 2` took 14.2 s and 16.8 s, base 16.6 s, limit 5 s | `-fsi.log`, `-fsip.log`, `-base-import.log` |
| Extra: `npm run build`, `check:song-import-pdf`, `check:check-names`, `check:ci-shard`, eslint on the changed files | exit 0 | `-fbuild.log`, `-fpdf.log`, `-fnames.log`, `-fshard.log`, `-lint7.log` |
| 15 mutants of the reader, in temp copies | all killed | `-mutants2.log` |
| Chart text, base against branch, 49 pastes | 48 byte for byte the same. Chart 28 changes, because its capo now applies | `-same3.log` |

### Speed

`readPaste` on chart 25 takes 1.16 to 1.18 times base. Each figure is the median of 200 runs, base and branch in turn, over three rounds (`-done-bench.log`). An earlier set on a busier machine gave 1.12 to 1.31. The limit is 1.5.

The first version took 2.0 times base. 51 of the chart's 156 lines hold a number or a field word, and each was read again for every cut that did not apply. `partsOf` now skips those cuts.

A line of 20,000 spaces takes 646 ms, against 898 ms on the base (`-spaces.log`). No check pins this, because the time rises tenfold on a loaded machine.

### Runs that failed on the way

- I ran the slow browser checks as parallel shards to save time. The shards were temp copies of the check scripts, now deleted, with each case in one shard.
- `R14s` timed out once, waiting for the library to load, with six lanes running. It passed on the rerun.
- `16. chords sit over their syllables` failed once, in a shard where it ran first. The branch gives the same chart text as the base for that paste, so the parser did not move a chord. My reading, not proven, is that the preview was measured before its font had loaded.
- `P. perf` failed once on the slow first version, beside four other checks. Run alone on the final reader it passes, 620 ms against 641 ms for typed text.

## Skills and principles

- Loaded: `poteto-mode` with its Feature playbook, `no-comments`, `unslop`, `technical-writing`, and the principles named here.
- `principle-model-the-domain`: fields and cuts are two tables, so a new header shape is one row.
- `principle-explain-the-number`: a profile found the repeated reads behind the 2.0 ratio.
- `principle-test-behavior-not-implementation`: every case goes through `readPaste`, so the check runs on the base and fails there for the right reason.
- `principle-laziness-protocol`: no new directive, no change to `Draft`.
- Skipped: subagents, and so the Comment Sicko pass of `no-comments`. This session has no Agent tool. `/deslop` is not installed. No independent reviewer has read the diff.
- Not done: push, pull request, deploy, full `npm run verify`.
