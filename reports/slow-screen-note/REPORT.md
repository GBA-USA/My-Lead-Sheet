# slow-screen-note

The stage no longer flashes "Turn off Low Power Mode for tight timing". If the screen stays slow for 5 s, one line says
"Screen is running slow · battery saver can cause this". It goes away after 5 s of normal frames.

**Ready for review.** Terry's Fold is still to be tried, on Preview, by the Chief of Staff. Nothing was pushed.

## What was wrong

The stage read the median of the last 30 frame gaps on every frame and warned as soon as it passed 20 ms. Replaying the
Fold's pattern (0.3 s of 22 ms frames every 6.8 s) through the old code flashes the warning 26 times in 3 minutes. The
code never read a battery or power setting.

## What changed

- The limit is 25 ms, so a 48 Hz screen is normal.
- `slowScreen` in `src/stage-bar.tsx` is the whole rule. It takes the median and the time, and turns the note on or off
  only after 5 s of agreement. It adds no sort, and makes a new object only when its state changes.
- `lowPower` and `LOW_POWER` are now `slow` and `SLOW_SCREEN`. The note order is unchanged.
- The new words are too long for one line on a 360 px phone, so there the note takes two. Beside the landing chip and
  Undo it keeps to one line and is cut short with "…", as every note there is today, until the move lands.

## Please check these choices

1. **The words.** The brief shows `slow ? battery`. PLAN.md C2 has `slow · battery`, so the "?" is a mangled middle dot.
   The dot is what shipped.
2. **The 5 s count frame time, not clock time.** Stalls over 50 ms and time in the background add nothing. Without this,
   a player who left the app during a slow moment could come back to the note at once.
3. **The dip in case (a) is 15 frames, 0.33 s.** Exactly 0.3 s is 14 frames, and the old code needs 15 to flash. With 15
   the old flash lasts about 0.27 s, which matches the 0.1 to 0.3 s seen on the Fold.
4. **The two-line style is inline in `src/stage-bar.tsx`,** because `src/stage.css` was not an owned file.

## Checks

- `scripts/check-stage.ts` replays exact frame patterns through the real stage bar's own frame loop, so the 3-minute case
  takes seconds. Case (d) uses a really busy page, for the leader, the leader's open drawer, and a follower.
- The wake-lock half of the old case is kept as its own case, with the same asserts.
- `check:leader-drawer`, `check:live-bar-slim`, and `check:gig-corners` also pass, once each. They cover the same bar.
- The full `npm run verify` was not run. The repo rules leave that to CI on Linux.
- No check outside the owned files went red, so there is no REPIN-NEEDED.
- `context/INDEX.md` is not in this worktree. The copy in `cooks\context` was read.

## Frame cost

Three alternating pairs, 300 idle frames each, in headless Edge on the laptop. The median gap was 16.7 ms on base and head
every time, a rise of 0. The 60 Hz screen sets that number, so the work per frame was timed as well: 0.072 to 0.084 ms on
base and 0.067 to 0.099 ms on head, over 4,000 frames a run. The ranges overlap, so no added cost was seen.

## Screenshots

30 files in `shots/`: `leader`, `leader-drawer`, and `follower`, at 360, 390, 768, 1024, and 1280 px, in stage and day.
At each one the check also reads that the note is whole, takes at most two lines, covers no control, that the bar's and
drawer's buttons are at least 44 px, and that nothing scrolls sideways.

## pstack

Loaded: poteto-mode with its bug-fix playbook, tdd, unslop, technical-writing, no-comments, benchmark-checklist, and the
principles named here.
- Test Behavior, Not Implementation: the cases read the note on screen and never call `slowScreen`.
- Model the Domain: the note and its start time are one value with one function that changes it.
- Laziness Protocol: no new file, setting, or check line.
- Explain the Number: the work per frame was timed because the 60 Hz screen hides it in the gap.
- Sequence Work into Verifiable Units: the red cases are the first commit.

Skipped in Claude Code: subagents, including Comment Sicko from no-comments. This session has no Agent tool, so the
self-review was done in this session. `/deslop` was skipped because `cursor-team-kit` is not installed here.

## HANDOFF

Self-check: one pass, no P0 to P2 open. To repeat a mutation, run
`node --experimental-strip-types reports/slow-screen-note/proof/variant.mjs no-hold`. Logs are in
`C:\Users\guard\cooks\runs\my-lead-sheet_slow-screen-note_20261230-005113\tool-logs\`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| No flash on Terry's pattern; 5 s show and clear | check:stage (a), (b), (c), (e), 3 runs in a row | PASS | tool-logs/stage.log |
| New words, no "Low Power" | check:stage (d), 3 runs in a row | PASS | tool-logs/stage.log |
| Red on base, and every mutation red | variant.mjs base and ten mutants | PASS | tool-logs/mutants.log |
| Note layout at five widths, both themes | check:stage (d) and 30 screenshots | PASS | reports/slow-screen-note/shots/ |
| Frame cost within 0.5 ms | busy-frame page, base and head, three pairs | PASS | tool-logs/frames.log |
| Build, portable, one-copy, stage-selectors | 3 runs in a row | PASS | tool-logs/gates.log |
| No flash in 3 minutes on Terry's Fold | Chief of Staff, on Preview | UNPROVEN | none |
