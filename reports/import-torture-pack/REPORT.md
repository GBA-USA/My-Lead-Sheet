## HANDOFF
GOAL: Lock the 40-chart importer torture pack into the repo as `check:import-torture`, so every later importer fix proves itself by the marks it removes.
DECIDED: Tests and fixtures only. One want file per chart, with a `red` list of the aspects that fail today. An aspect in `red` must fail and any other aspect must pass. Branch `cook/import-torture-pack` off `mls-int-20261113` (e98f3135).
REJECTED: Any change under `src/` or `worker/`. One shared expectations file. A snapshot of today's wrong output as the expected value.
Ruled out: fixing a chart. Editing `scripts/check-song-paste.ts` or `scripts/check-song-import.ts`. The full `npm run verify` on a laptop.
Changes: 40 chart files, 40 want files, `scripts/check-import-torture.ts`, one `package.json` line, and this report folder.
NEEDS TERRY: none. Four judgment calls are under "Where a want differs from the report".

## Result

`check:import-torture` is in the repo and prints `clean 2/40`. The clean charts are 35 and 38. The other 38 charts carry 96 `red` marks.

A parser cook runs the check and removes the marks that `ratchet-stale` names. For each `red` aspect the check prints what the importer gives and what the want asks for.

**One named check is red on this laptop.** `check:song-import` exits 1 on `perf 2`, a speed limit. It exits 1 on the same case on a clean checkout of the base, and this branch changes nothing under `src/`. CI on Linux has not run on this branch.

## How the wants were made

- I wrote each want from the chart's text and the report. I wrote the `red` lists before the first complete run of the check, and that run agreed with all of them.
- A `red` mark proves only that today's value differs from the want. It does not prove that the want is right. So I hand-edited the source of the 21 charts with a red `sections`, `chords`, `brackets` or `junk` mark into the right chart, and read it with the app's own `parseSheet` and `chordCount`. All 21 match their wants on sections, chord count and junk.
- That step caught one wrong want. Chart 01 said 162 chords, because my count took `[Coda]` and `[Finale]` for chords. The right number is 160, and a separate count of the source agrees. The scratch script is not committed.

## Where a want differs from the report

1. **Section counts on 01, 02 and 37.** The report's table asks for 11, 7 and 3. The wants hold 10, 6 and 2. Chart 01 has 10 headings in its text. Chart 02 has 6, and the seventh is the fake section the report complains about. In chart 37 the report calls the auto `Verse 2` the fault, so its last two lines belong to CHORUS.
2. **Key on 15.** The want is G major and `key` is red. The report shows C major and does not flag it. The chart names no key. With all its chords read, the app's own `keyFromChords` gives G major. The mark goes away with the chord fix, not the header fix.
3. **Junk on 24.** The chord rows `D Em` and `D G` are in `absent`. They put two chords over one lyric line. The chord count is right today, so no other aspect shows that fault.
4. **Heading spelling.** The chart does not settle these, so I followed the app's present style: `SOLO - 12 bars` (05), `OUTRO - fade` (16), and `REPEAT CHORUS` as the fourth section the report counts (20). If `import-sections` picks another spelling, it changes the want and says so.

## What each aspect measures

- **brackets** counts a bracket left in the chart that is no chord and no wanted heading, and any unclosed bracket. Bar counts such as `[8 M]` are left to `sections` and `junk`, because `import-sections` owns them. So 36 has no `brackets` mark, although plan check S1 lists it. Chart 15 has none either, because no stray bracket is left in it. Its fault shows in `chords`.
- **junk** compares whole lines, with each run of spaces as one. The `absent` lists also hold header, tab and directive lines that stay out today, so a leak there fails the check.
- **chords** is a count. It does not see a chord over the wrong syllable. `check:chords` and `check:song-paste` cover placement.
- **Chart 22** has one more case, `number-lines 22`. A count of 0 chords would also pass if the number lines were lost.
- **Chart 23** wants its columns split. Plan assumption I2 flags such a paste and does not split it, so 23 stays red and the pack ends at 39 of 40.

## Fixture bytes

This laptop has `core.autocrlf=true`, which would strip the CRLF line ends of charts 01 and 08. I staged the charts with it off. All 40 committed blobs have the same SHA-256 as the corpus files.

## EVIDENCE

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_import-torture-pack_20261228-022440\tool-logs\`.

| Item | Result | Proof |
|---|---|---|
| `npm run check:import-torture`, three runs in a row | exit 0 each time, `clean 2/40`, about 3 s a run (limit 10 s) | `…-final-run1.log`, `-final-run2.log`, `-final-run3.log` |
| Bite, `ratchet-regress` | exit 1 after `artist` is taken out of chart 07's `red` | `FAIL ratchet-regress 07-tabs-between-chords artist: got "", want "Eli Turner"`, `…-final-bite-regress.log` |
| Bite, `ratchet-stale` | exit 1 after `title` is added to chart 38's `red` | `FAIL ratchet-stale 38-onsong-caps-headings title: it is right now, so take it out of red`, `…-final-bite-stale.log` |
| Wants are right | 21 of 21 right charts match | `…-rightcharts.log`, the last one, `0 differ` |
| Charts are byte for byte | 40 committed blobs, 0 differ from the corpus | SHA-256 of `git cat-file blob` against each corpus file |
| Nothing else moved | 80 files in `tests/fixtures/import-torture`, the check script, one `package.json` line, this folder | `git diff --stat e98f3135` |
| `npm run build` | exit 0 | `…-build.log` |
| `check:song-paste` | exit 0 | `…-song-paste.log` |
| `check:one-copy` | exit 0 | `…-one-copy.log` |
| `check:portable` | exit 0 | `…-portable.log` |
| `check:song-import` | **exit 1**, 60 ok and 1 FAIL, `perf 2` (100 files within 5 s at 4 times CPU slowdown). The base fails the same case | branch 14.8 s and 12.1 s, base e98f3135 12.9 s: `…-song-import.log`, `-song-import-rerun.log`, `-song-import-base.log` |
| Extra: `check:check-names`, `check:ci-shard`, eslint on the new script | exit 0 | `…-check-names.log`, `-ci-shard.log`, `-final-eslint.log` |

### Chart, red aspects and report line

The line is the chart's row in `TORTURE-REPORT.md`.

| Chart | `red` | Report line | Note |
|---|---|---|---|
| 01 | key, bpm, time, lengthSec, sections, chords, brackets, junk | 17 | Note 1 |
| 02 | sections, chords, junk | 18 | Note 1 |
| 03 | chords, brackets | 19 |  |
| 04 | artist, bpm, time, sections | 20 |  |
| 05 | title, artist, sections, chords, brackets, junk | 21 | Note 4 |
| 06 | artist, bpm, time, lengthSec | 22 |  |
| 07 | artist | 23 |  |
| 08 | title, artist | 24 |  |
| 09 | artist | 25 |  |
| 10 | artist, chords | 26 |  |
| 11 | artist, chords | 27 |  |
| 12 | artist | 28 |  |
| 13 | artist | 29 |  |
| 14 | artist, sections, chords | 30 |  |
| 15 | artist, key, chords | 31 | Note 2 |
| 16 | artist, sections | 32 | Note 4 |
| 17 | title, artist, sections, junk | 33 |  |
| 18 | artist, sections | 34 |  |
| 19 | artist | 35 |  |
| 20 | artist, sections | 36 | Note 4 |
| 21 | artist, sections | 37 |  |
| 22 | artist | 38 |  |
| 23 | artist, sections, junk | 39 |  |
| 24 | artist, sections, junk | 40 | Note 3 |
| 25 | artist | 41 |  |
| 26 | artist | 42 |  |
| 27 | artist | 43 |  |
| 28 | title, artist, key, bpm, capo | 44 |  |
| 29 | artist | 45 |  |
| 30 | artist, sections, chords, brackets | 46 |  |
| 31 | artist, sections, chords | 47 |  |
| 32 | bpm, time | 48 |  |
| 33 | title, artist, bpm | 49 |  |
| 34 | artist, lengthSec | 50 |  |
| 35 | none | 51 |  |
| 36 | artist, sections, junk | 52 |  |
| 37 | sections | 53 | Note 1 |
| 38 | none | 54 |  |
| 39 | artist, sections | 55 |  |
| 40 | title, artist, bpm, lengthSec | 56 |  |

## Skills and principles

- Loaded: `poteto-mode` with its Feature playbook, `unslop`, `technical-writing`, `no-comments`, and the principles named here.
- `principle-prove-it-works`: charts go through `readFiles`, the real file path, and the wants were tested against right charts.
- `principle-test-behavior-not-implementation`: no want was computed from today's output.
- `principle-build-the-lever`: a scratch script made the want files and another tested them.
- `principle-laziness-protocol`: one script, no new helper module.
- Skipped: subagents, and so the Comment Sicko pass of `no-comments`. This session has no Agent tool. `/deslop` is not installed. No independent reviewer has read the diff.
- Not done by rule: push, pull request, deploy, full `npm run verify`.
