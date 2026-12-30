# starter-charts

GOAL: Three public-domain songs with chord charts written for Groovist, checked in as data with a provenance note, and nothing wired into the app.

The three charts are in `data/starter-songs.json`, and `docs/STARTER-SONGS.md` says where each song comes from. Players see no change, because the app does not read the file. Branch `cook/starter-charts`, songs at `0b5c2835`, check at `84749e52`, base `7725a6bf`. Nothing was pushed, merged or deployed.

## Two things a person must still do

1. **Compare the words with the printed books.** I named the books and years from general knowledge, because network lookups were ruled out. I opened no scan. Verse 2 of Wayfaring Stranger is the line-for-line match I am least sure of.
2. **Play the charts through.** I placed the chords from my knowledge of each tune. No check can hear a wrong chord. Brian's approval is UNPROVEN.

`PLAN.md` C3 also asks for a second read by Gemini. This run did not do that.

## The songs

| Song | Key | Tempo | Length | Chords | Words from |
|---|---|---|---|---|---|
| Amazing Grace | G major | 80 bpm, 3/4 | 72 bars, 162 s | G C D Em | *Olney Hymns*, 1779, verses 1 to 4 |
| Wayfaring Stranger | A minor | 75 bpm, 4/4 | 40 bars, 128 s | Am Dm Em F | *The Christian Songster*, 1858 |
| When the Saints Go Marching In | D major | 120 bpm, 4/4 | 72 bars, 144 s | D G A | *Spirituals Triumphant, Old and New*, 1927 |

- When the Saints uses only its best-known verse. I could not tie the other verses to a printing from 1930 or earlier, and some sung today may come from a 1937 version.
- Amazing Grace leaves out "When we've been there ten thousand years", which Newton did not write.
- F is the only chord that is not an open guitar shape. The practice tip gives the small four-string F.

## The check

`check:starter-songs` runs in about a second and needs no browser. It covers every case in the brief. It also checks four things the brief did not list:

- Every chord is I, IV, V or vi of the song's key.
- No source is later than 1930.
- The key and tempo in the note match the data.
- The bar count in the note, at the song's tempo, gives `officialRuntimeSec`.

Seven cases break a copy of the data and expect the check to notice. Four are the brief's: a missing field, a chord the app cannot read, a repeated `starterKey` and a fourth song. The other three are a chord over no syllable, a tempo that is not whole and a song with one section.

The check cannot tell whether a chord sits on the right syllable, only that it sits on a word.

## Chart images

`proof/render.ts` puts the songs into a test browser's storage as a player's own songs, opens each in the built app, and measures it. It ran 60 views: 3 songs, 5 widths, 2 themes, and text at normal and largest size. In all 60, chords are over their syllables and nothing scrolls sideways. The 30 images are the normal-size views, named `<song>-<width>-<theme>.png`.

At 360 px, four lines of Wayfaring Stranger wrap their last word onto a second row. Each chord moves with its word. This is how the app wraps any long line.

`proof/write-charts.mjs` holds each line with its chords in brackets and writes the JSON. Edit a chord there and rerun it. Do not move spaces in the JSON by hand.

## Self-check

One pass, no P0 or P1 found.

- P2, fixed before the commit: the playing notes for Amazing Grace and Wayfaring Stranger gave wrong bar counts for some chords.
- P3, left as is: the 360 px wrapping above.

I also ran `check:data`'s script, `check:music`, `check:plan-docs`, `check:ci-shard`, `check:check-names`, `check:file-urls`, `check:windows-safe`, `check:lint-watch`, `check:legal-audit` and `check:headless-driver`. All exit 0. No REPIN-NEEDED. I did not run the full `npm run verify`, as `CLAUDE.md` says for laptop cooks.

`check:starter-songs` has no recorded time in `scripts/ci-shard.mjs`, so CI plans it at the default 60 s. That file is outside this brief.

The worktree's `node_modules` was a link to an empty folder in the main checkout. I removed the link and ran `npm ci` in the worktree.

## Skills

pstack skills loaded: poteto-mode, principle-build-the-lever, principle-prove-it-works, principle-test-behavior-not-implementation, principle-laziness-protocol, unslop, technical-writing, no-comments. The first three principles decided three things: the chart writer script, measuring in the real app, and the cases that break the data. Skipped in Claude Code: delegating the code and the no-comments reviewer, because this session has no Agent tool.

## HANDOFF

Log paths are under `cooks/runs/my-lead-sheet_starter-charts_20261230-013520/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| Commit 1 fails because the files are missing | check:starter-songs, exit 1, two FAIL lines | PASS | tool-logs/20261230-013936-1317-starter-songs-base.log |
| Three valid starter songs as data | check:starter-songs, exit 0, 3 runs | PASS | tool-logs/starter-songs.log |
| A nonsense chord turns the check red | "G" changed to "Zq" in the real file, exit 1 | PASS | tool-logs/20261230-014447-1807-mutate-nonsense-chord.log |
| Existing charts still hold | check:chords, exit 0, 3 runs | PASS | tool-logs/chords.log |
| Starter chords sit over syllables as drawn | proof/render.ts, 60 of 60 views | PASS | tool-logs/render.log |
| Chart layout at five widths, both themes | reports/starter-charts/*.png, 30 images | PASS | tool-logs/render.log |
| Provenance entry for each song | docs/STARTER-SONGS.md, held by check:starter-songs | PASS | tool-logs/starter-songs.log |
| Words match the named printings | nobody has compared them with a scan | UNPROVEN | none |
| Brian approval | play-through comes later | UNPROVEN | none |
| Build, portable, one-copy green (3x) | all exit 0 in 3 rounds in a row | PASS | tool-logs/gates.log |
| Size under 30 KB | 12,746 bytes | PASS | tool-logs/starter-songs.log |
