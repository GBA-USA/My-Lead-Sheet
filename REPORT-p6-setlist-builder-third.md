# PR #136 p6-setlist-builder, third fix report (Nov 28 2026)

## HANDOFF

- GOAL: Make PR #136 (p6-setlist-builder, Setlist builder sheet; branch cook/ab-gemini-p6-setlist-builder, head 2350212) pass its deep verify so it can merge into mls-int-20261113. Close the one P2 finding from the Nov 28 5:48 PM ET verify, which is that the reduced-motion CSS block has no test.
- DECIDED: CoS third fix, tests only, Opus 5.5 high, 60-minute cap. The work and the commit are in the detached worktree at 2350212. The launcher pushes the branch fast-forward and re-queues the deep verify. The P3 owner questions in QUESTIONS.md stay open and are not touched.
- REJECTED: product or CSS changes, edits outside `scripts/check-setlist-builder.ts` and this report, new libraries, force-push, deploys, main, gh.
- Ruled out: weakening, skipping, renaming or loosening B1-B41. Wider timeouts, retries or tolerances. Re-measuring UI pins on Windows. Touching ci-shard.mjs or ci-check-seconds.json.
- DONE MEANS, filled in:
  1. Done. `B42 reduced motion: rows do not slide` is in `scripts/check-setlist-builder.ts` and runs right after B3. It sets `prefers-reduced-motion: reduce` with `Emulation.setEmulatedMedia`, the CDP call this file already uses for its other emulation. It opens Drag Trio, which has three songs, and needs every `[data-builder-row]` to read `transitionDuration` "0s" at rest. Then a real touch hold (600 ms) and partial drag lifts row 3. While the row is held, the case needs the lifted row's `transform` to be exactly `["none"]`, which also proves a row was lifted, and every row's duration to still be "0s". Escape puts the song back, the case checks the order is unchanged, and a `finally` clears the emulation. Later cases see the same data and media as before.
  2. Done. Two mutants each turn B42 red and nothing else (see below). `git diff src/` is empty afterwards.
  3. Done. `npm run build` exit 0, `check:portable` exit 0, `check:setlist-builder` exit 0 three runs in a row.
  4. This file.
- SOURCE: `C:\Users\guard\cooks\state\verify-p6-setlist-builder-pr136-findings.md` (P2 at src/setlist-builder.css:384, probe D).
- NEEDS TERRY: none.

## Mutation runs (logs in `C:\Users\guard\cooks\reports\pr136-third-fix\`)

| Mutant | Edit to src/setlist-builder.css | check:setlist-builder | Red line |
|---|---|---|---|
| Whole block gone (the verify's repro) | delete lines 384-392 | exit 1, only B42 red | `FAIL B42 reduced motion: rows do not slide: every row has no transition at rest` |
| Lifted-row rule gone | delete lines 388-391 (`.is-dragging { transform: none }`) | exit 1, only B42 red | `FAIL B42 reduced motion: rows do not slide: the lifted row does not grow while it is held` |

Each mutant was rebuilt before its run. Afterwards `git checkout -- src/setlist-builder.css` restored the file, `git diff src/ | wc -l` printed 0, and the app was rebuilt from the restored source.

## Green runs (restored source)

| Run | Exit | ok | FAIL | Seconds |
|---|---|---|---|---|
| check:portable | 0 | | | |
| check:setlist-builder 1 | 0 | 42 | 0 | 150 |
| check:setlist-builder 2 | 0 | 42 | 0 | 135 |
| check:setlist-builder 3 | 0 | 42 | 0 | 136 |

Windows laptop, headless Chrome (`CHROME` set to the installed chrome.exe). B42 adds about one second, which is inferred from its hold and settle sleeps and was not timed alone. This run re-measured no UI pins.

## Diff

`scripts/check-setlist-builder.ts` gains 45 lines: the B42 case and its name in `BROWSER_CASES`. No other file changed apart from this report. B1-B41 are byte for byte the same.
