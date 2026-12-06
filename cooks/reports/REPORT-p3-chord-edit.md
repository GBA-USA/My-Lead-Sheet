# REPORT: p3-chord-edit (PR 169 review findings 1-6)

Fix round on `cook/p3-chord-edit` for the strict review of PR 169. Findings 1 to 6 only. Findings 7 to 26 stay for a later cleanup cook.

## HANDOFF
GOAL: fix PR 169 review findings 1-6.
DECIDED: 1. Guard G4 uses the line-limit form of `check:lyric-edit` G3 (`src/App.tsx` at most 483 lines) instead of an exact sha256 pin. 2. `.chart.is-editable { isolation: isolate; }` keeps the editable rows under the sticky metronome beat pill. Case C19 taps the pill's left edge at 360, 768 and 1280 px with the metronome on. 3. `storedChordName` maps a shown name back to the song token that displays as that name, and respells only a name the song does not hold. The compare trims, because `displayChordLine` pads a shorter transposed name (`Bb` viewed 2 up is `"C "`). 4. Case C20 is the literal: a C major song with Bb, viewed 2 up, picking the shown C stores Bb. The same case checks that an in-key pick (Bm) is still respelled (Am). 5. The Change chord backdrop is padded by `useKeyboardInset()` (`--keyboard`), and the focused field is brought back into view when the keyboard opens, the same way the band sheet does it. 6. This report. The real one-paragraph description is on PR 169 after the brief. `gh pr edit` returns 403, so the laptop's opening line `Replaces True.` is still there.
REJECTED: deleting G4 and leaving no guard; raising `.beat-rail`'s z-index; changing `chordListForSong` to return shown/stored pairs (the picker still hands the shown name to `storedChordName`, which is the one place a replace is stored); a new check that emulates the phone keyboard (review finding 23, later cook).
Ruled out: findings 7-26 (later cleanup cook), full suite.
DONE MEANS: findings 1-6 fixed, named checks green, report file present, PR body real.

## Commits

Branch `cook/p3-chord-edit`, on top of `6bb507e`.

- `9442773` — Finding 1. `scripts/check-chord-edit.ts` G4: line limit, not a sha256 pin.
- `e0e4bc9` — Findings 2 and 4, tests first. C19 (beat pill) and C20 (literal spelling). Both FAIL on the unfixed product.
- `50e5515` — Finding 2. `src/quick-edit.css`: `isolation: isolate` on `.chart.is-editable`.
- `0583e5c` — Finding 3. `src/quick-edit.ts`: an in-song pick keeps the song's token.
- `ee00fe2` — Finding 3, follow-up. Trim the shown name before comparing, so the column padding does not hide the match.
- `cf089eb` — Finding 5. `src/quick-edit.tsx` and `src/quick-edit.css`: pad the picker with `useKeyboardInset()`.
- `9963598` — Finding 6. This report.
- This commit — Finding 6, note. `gh pr edit` cannot replace the laptop's opening line.

## What changed

- `scripts/check-chord-edit.ts`: G4 counts lines of `src/App.tsx` and fails only when the file grows past 483, the same limit `check:lyric-edit` G3 uses. C19 turns the metronome on, sweeps 60 scroll positions at 360, 768 and 1280 px, hit-tests the beat pill's left edge (2 px in from the left), and taps that point. C20 builds a C major song whose tokens are C, Bb, F and G, views it 2 up (shown D, C, G, A), replaces the F by picking the shown C, and expects the stored row `C        Bb      Bb`. Picking the in-key Bm expects `C        Bb      Am`.
- `src/quick-edit.css`: `.chart.is-editable` sets `isolation: isolate` so the rows at z-index 2 (lyrics, headings, notes, bars) stay inside the chart and under the sticky `.beat-rail` (also z-index 2, earlier in the page). The Change chord backdrop pads its bottom by `--keyboard`, and the sheet's bottom padding no longer stacks the safe area on top of that keyboard pad.
- `src/quick-edit.ts`: `storedChordName` walks the song's own chord tokens and returns the first one whose transposed spelling is the picked name. Only a name the song does not hold is respelled from the key signature.
- `src/quick-edit.tsx`: `ChordPicker` reads `useKeyboardInset()`, sets `--keyboard` on the backdrop, and scrolls the focused field into view when the keyboard opens.

`src/App.tsx` was not edited. It is 483 lines.

## Tests fail-before and pass-after

C19 and C20 were committed in `e0e4bc9` and run against the product before `50e5515`, `0583e5c` and `ee00fe2`. `npm run check:chord-edit` exited 1 with only those two cases failing:

```text
FAIL C20 a transposed pick keeps the song's spelling: In this song pick C at +2 stored "C        Bb      A#", want "C        Bb      Bb"
     C19 360px rows under edge 25/60, lost 24/60; 360px edge tap -> both; 768px rows under edge 27/60, lost 26/60; 768px edge tap -> both; 1280px rows under edge 27/60, lost 25/60; 1280px edge tap -> both
FAIL C19 beat pill over editable rows (360, 768, 1280): @360px pill's left edge lost 24/60 hit tests to the chart: 156 chart-heading, 221 chart-heading, 260 lyrics
```

At every width a chart row covered the pill's left edge, and a real tap there left the metronome on (`both`). The C major song stored `A#` for the shown C.

After the product fixes, the same check printed:

```text
ok   C20 a transposed pick keeps the song's spelling
     C19 360px rows under edge 25/60, lost 0/60; 360px edge tap -> off; 768px rows under edge 27/60, lost 0/60; 768px edge tap -> off; 1280px rows under edge 27/60, lost 0/60; 1280px edge tap -> off
ok   C19 beat pill over editable rows (360, 768, 1280)
check:chord-edit passed: C1-C20 and G3-G4 ok (C7 seed=20261203 x500, C14 seed=20261204 x500)
```

The edge tap stepped the metronome from `both` to `off` at 360, 768 and 1280 px. The shown C stored as Bb.

G4 was the fix itself (the pin was removed). It is green because `src/App.tsx` is 483 lines, which is the limit. Finding 5 has no new case: the review's keyboard check is finding 23 and was left for the later cook. C17 still measures the picker at 360 to 1440 px and passed with the new padding (the keyboard inset is 0 in that check).

## Check results and exit codes

Run on this branch after `ee00fe2` (product) with `npm run build` rebuilt first. Logs from this run are on the fix VM under `/tmp/pr169-fix-logs/`.

| Check | Exit | Result |
|---|---|---|
| `npm run build` | 0 | `tsc --noEmit` and `vite build` (built in 2.25s) |
| `npm run check:chord-edit` | 0 | C1–C20 and G3–G4 ok. An earlier run in the same session printed every case ok and then exited 1 in `scripts/chrome.ts` profile cleanup (`ENOTEMPTY`, Node 22). That file is not part of this fix. The rerun exited 0. |
| `npm run check:lyric-edit` | 0 | L1–L21 and G1–G3 ok (seed 20261202, 500 runs) |
| `npm run check:one-copy` | 0 | all passed (`src/App.tsx` reported at 484 via `split("\n").length`, under 500) |
| `npm run check:portable` | 0 | planted fixtures caught, 404 page finds its root, deploy config complete, tree clean |

## Real iPhone

A real iPhone was not tested. C19 ran in headless Chrome with touch emulation at 360, 768 and 1280 px. Finding 5 follows the lyric editor, the band sheet and the account sheet: the backdrop is padded by `useKeyboardInset()`. No phone keyboard was opened over the picker on a device.

## PR body

`gh pr edit 169` returned HTTP 403, `Resource not accessible by integration`. The pull-request update this session can make keeps the laptop's opening lines and writes the agent section after them. The body still begins with the old sha and `Replaces True.` The paragraph that replaces that placeholder is the agent section, after the brief:

> On your own song, holding a chord lifts it. Drag it along its line onto another syllable, or release without moving and pick another chord from the song, the key, or a typed name. A pick in a transposed view is stored in the song's own key, and a chord the song already holds keeps the spelling the song uses. The edit is saved as your version; the Original is never written. This fix round also keeps the metronome beat pill tappable over those rows, lifts the chord sheet above the phone keyboard, and replaces the chord-edit check's exact pin of App.tsx with the same line limit the lyric-edit check uses.

## Checks not run

The full verify suite was not run (GitHub Deep verify runs it). `check:chords` was not run. No check other than the five named above was run.
