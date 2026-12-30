# message-alerts

Goal: a new message shows on the player's initial soon after it arrives, and Settings lists it as a link that opens the
thread at that message.

It works in headless Edge at five widths, light and dark. `check:message-alerts` was red on the base and is green now, and
the existing checks the brief names are green. Nothing is pushed.

## What changed for the player

- A message shows on the initial within a minute on any screen but the stage, with no tap. The measured wait was 59 s.
- The badge is 22 px with 13 px type and a ring in the background color. Above nine it reads "9+".
- Band messages count during a live session, except on its stage. Direct messages count everywhere.
- Settings starts with "New messages" while anything is unread. It has at most 5 rows a thread and 10 in all, newest first,
  then "7 more in Ada Lowe".
- A row opens the thread at that message with a short highlight. Only that thread clears. Opening Settings clears nothing.
- Back from the thread returns to the screen Settings was over.

## Things to know

- **On the stage a new direct message does not show until the player leaves.** The brief allows no timer there, so the stage
  shows the count the phone already had.
- **With no signal** a thread has one row from the preview the phone holds, then "1 more in Ada Lowe" for the rest.
- **A "7 more" row** opens the thread at its first unread message. The server returns the newest 500, so a thread with more
  unread than that opens at its newest message.
- **On a 360 px phone a long sender and a long band name are both cut short.** Before this was fixed the band's name was lost.
- **The highlight also plays when the phone asks for less motion.** It is a color fade and nothing moves.

## Request cost

On a song for 125 s the phone asked for its inbox 2 times. On the stage and while hidden it asked 0 times in the same 125 s.
The base asked 0 times on a song. Screen changes still ask at once.

## Mutations

`node reports/message-alerts/mutate.mjs <scratch tree> timer|clear` makes the edit.

| Taken out | Result |
|---|---|
| The one-minute timer | `a` red: the initial shows 0 new after 65 s |
| Clearing one thread only | `d` and `e` red: the initial shows 0, not 2 and not 1 |

## Runs that failed on the way

- `d` was red because the check looked at an older message with the same words, left by case `c`. It now takes the newest.
- `screens` was red because the check asked for "4 more" where 8 unread less 5 rows is 3.
- `screens` was then red for a real fault, the lost band name at 360 px. The row was fixed, and the check now asks for 40 px, not 8.
- `check:edit-cleanup` R5 was red once with six other jobs running. It calls `check:one-copy`, which was green by itself.
  Edit-cleanup was green in both later runs. I did not find out why it failed the first time.

The base-red run is from commit 1 after these edits to the check.

## Known base failures

The brief lists `check:settings-panel` P5 and P8 as red on the base. That check passed here with 29 of 29. I did not run
`check:nav-hamburger`, which the brief does not ask to keep green.

## Lint

ESLint, which is watch-only here, has one error in the new file: `Date.now()` during render. `src/room.tsx` already does
the same. I did not compare the other files' counts with the base.

## Not proven

- CI Deep verify on Linux has not run, because this cook may not push.
- No real phones were used. All runs are headless Edge on the laptop.
- `context/INDEX.md`, which the brief says to read first, does not exist in this tree.

## Screenshots

`panel-*` is Settings with the new group, `thread-*` is a thread opened from a row, and `live-*` is the badge beside the Live
button. Each has five widths, `day` for light and `stage` for dark. The `live-*` set came from a throwaway copy of the check.

## HANDOFF

Commits on cook/message-alerts: d7244551 (the check, red on base), dc6d200f (the feature), then this report. Session 0's two
commits were folded into the first two, so commit 1 holds the whole check. Next is a push and CI, which this cook may not do.

pstack skills loaded: poteto-mode. Session 0 also read the feature playbook, architect, unslop, no-comments and the
principles laziness-protocol, model-the-domain, prove-it-works and test-behavior-not-implementation. This session had no
Agent tool, so no second reviewer read the diff.

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_message-alerts_20261230-054636/tool-logs/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| Badge updates and counts the right messages | check:message-alerts a, b, f, j | PASS | tool-logs/message-alerts.log |
| Panel lists and opens messages, clearing only what was shown | check:message-alerts c, d, e, g, h | PASS | tool-logs/message-alerts.log |
| Readable at five widths in both themes | check:message-alerts screens and i, 40 screenshots | PASS | reports/message-alerts/*.png |
| Request cost and existing behavior | case cost (2 in 125 s, 0 on stage, 0 hidden), build, check:portable, check:one-copy, check:chat | PASS | tool-logs/gates.log |
