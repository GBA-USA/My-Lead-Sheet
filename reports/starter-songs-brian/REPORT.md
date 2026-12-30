# starter-songs-brian

GOAL: The three starter songs are the ones Brian picked on Dec 30, 2026: a major-key song, a minor-key arpeggio song and a fast song, for trying transpose, Nashville numbers and the metronome.

`data/starter-songs.json` now holds Amazing Grace, House of the Rising Sun and Oh! Susanna, in that order. Players see no change, because the app does not read the file yet. Branch `cook/starter-songs-brian`, base `ad041dd2`, red check at `04405c3b`, songs at `6be36c90`, phone-width fix at `a61dbbbd`. Nothing was pushed, merged or deployed.

There is no REPIN-NEEDED. Every check I ran outside the owned files passed.

## Two things a person must still do

1. **Play the charts through.** I placed the chords from my knowledge of each tune. No check can hear a wrong chord, so Brian's approval is UNPROVEN.
2. **Decide on the dialect spelling in Oh! Susanna.** The chart keeps "wid" and "g'wan" from the 1848 words, because the brief allowed only four spelling changes. New players will see those words. "With" and "going" would need Brian's yes.

## The songs

| Song | Key | Tempo | Length | Chords | Words from |
|---|---|---|---|---|---|
| Amazing Grace | G major | 80 bpm, 3/4 | 72 bars, 162 s | G C D | *Olney Hymns*, 1779 |
| House of the Rising Sun | A minor | 72 bpm, 3/4 | 56 bars, 140 s | Am Dm Em | *Adventure* magazine, 1925 |
| Oh! Susanna | D major | 160 bpm, 4/4 | 64 bars, 96 s | D G A | 1848 printing |

- Amazing Grace keeps its words and tempo. The old Em bars are now G. The playing notes match.
- House of the Rising Sun sings the 1925 words twice, with an instrumental between them. The second time is labelled as the same words.
- Oh! Susanna runs at 160 bpm because each line of the tune fills four bars of 4/4. At 120 bpm one line would take 8 seconds.
- `docs/STARTER-SONGS.md` lists the sources and four UNVERIFIED points. The 1937 and 1941 history has its own section there, outside the song's source entry. The check's 1930 limit is unchanged.

I left the hymn number and hymn title out of the Amazing Grace entry. They were in the old note but not in the sources supplied for this job.

## Rule flips

All of these are in `scripts/check-starter-songs.ts`.

| Rule | Before | After | Why |
|---|---|---|---|
| Song keys | amazing-grace, wayfaring-stranger, when-the-saints | amazing-grace, house-of-the-rising-sun, oh-susanna | Brian's songs |
| Order | not checked | must be Brian's order | "Keep Brian's order" |
| Key of each song | any key that matches its own label | G major, A minor, D major | Brian's roles |
| Chords | any of I, IV, V and vi | the old rule stays, and each song uses exactly its three chords | "exactly three chords" |
| Meter | any | 3/4 for Amazing Grace, 3/4 or 6/8 for House of the Rising Sun, 2/4 or 4/4 for Oh! Susanna | the brief |
| Tempo | any whole number | 60 to 100, 60 to 90, and 120 to 200 bpm | the brief gives 120 as the floor for the fast song. I chose the other limits. |

No rule was loosened. All seven older failure cases stay, and so do the length formula and the 1930 limit. There are six new failure cases: a fourth chord in Amazing Grace, a chord that is never played, an arpeggio song in 4/4, a fast song at 119 bpm, songs out of order, and a 1937 source.

## Self-check

Two passes. No P0 or P1 found.

- P2, fixed: the first Oh! Susanna chart scrolled sideways at 360 px, and most of its long lines wrapped. Every existing check was green. Drawing the charts in the app found it. Each long line is now two lines of two bars.
- P2, fixed before the first data commit: the Oh! Susanna playing notes gave a wrong bar count for D.
- P3, left as is: `check:starter-songs` does not compare the words with the brief. A one-time script did, and all the words match.

The drawing proof covers 60 views: 3 songs, 5 widths, 2 themes and 2 text sizes. In all 60, chords are over their syllables and nothing scrolls sideways. The script and its 30 images are in the run folder under `proof/`, because the brief's owned files do not include them.

I also ran `check:seed-fixture`, `check:check-names`, `check:file-urls`, `check:lint-watch`, `check:plan-docs` and eslint on the changed check. All exit 0. I did not run the full `npm run verify`, as `CLAUDE.md` says for laptop cooks.

`context/INDEX.md` is not in the repo. I read the copy in `cooks/context/`.

## Skills

pstack skills loaded: poteto-mode with its feature playbook, principle-prove-it-works, principle-sequence-verifiable-units, principle-test-behavior-not-implementation, principle-laziness-protocol, unslop, technical-writing and no-comments.

- Prove It Works led me to draw the charts in the app, which found the 360 px problem.
- Sequence Work into Verifiable Units put the red check in its own commit.
- Test Behavior led me to break the real file with a fourth chord, not only a copy.
- Laziness Protocol kept the 1937 dates in their own section, so the check needed no exception.

Skipped in Claude Code: delegating the code and the no-comments reviewer, because this session has no Agent tool. `/deslop` is not installed.

## HANDOFF

Log paths are under `cooks/runs/my-lead-sheet_starter-songs-brian_20261230-074549/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| Commit 1 fails by case name on the old songs | check:starter-songs, exit 1, 7 FAIL lines | PASS | tool-logs/starter-songs-red.log |
| Three chosen songs with readable chords, keys, tempos and meters | check:starter-songs, exit 0 | PASS | tool-logs/starter-songs.log |
| A fourth chord in Amazing Grace is rejected | G changed to Em in the real file, exit 1, then put back | PASS | tool-logs/bite-fourth-chord.log |
| Existing chord layout still holds | check:chords, exit 0 | PASS | tool-logs/chords.log |
| Starter chords sit over syllables as drawn | 60 of 60 views in the built app | PASS | tool-logs/render.log |
| Words match the brief | words compared by script, exit 0 | PASS | tool-logs/words.log |
| Dated public-domain sources and unverified items | docs/STARTER-SONGS.md, held by check:starter-songs | PASS | tool-logs/starter-songs.log |
| Words match the original printings | nobody has opened a scan | UNPROVEN | none |
| Brian approves how the charts play | play-through comes later | UNPROVEN | none |
| Build, portable and one-copy green | build, check:portable and check:one-copy, all exit 0 | PASS | tool-logs/gates.log |

## Review decision

Chief of Staff changed the two remaining dialect spellings in Oh! Susanna to standard spelling (wid to with, g'wan to going) for readability, keeping every chord over the same syllable. Amazing Grace already uses modern spelling.
