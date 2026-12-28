## HANDOFF
GOAL: During a live session, one three-dot menu shows who is connected and synced, lets the leader or an admin let in a late joiner, lets the leader hand off or end, and lets a player leave.
DECIDED: The stage menu grew. There is no second menu. Leave closes this phone's session only. End is a hold and calls `POST /api/bands/gig/end`. The leader's Leave is off until they hand off or end.
REJECTED: A second menu beside the stage menu. A leader who leaves with nobody leading. Gigs in the band menu.
Ruled out: worker files, `src/App.tsx`, `src/band-page.tsx`, `src/band-setlist-view.tsx`, `src/shared-setlists.ts`. None of them changed.
Changes: the stage menu, the live hook's leave, one new check, one re-pinned check.
STATE: done and committed on `cook/live-session-menu`, base `a6b5bde6`. Not pushed, not deployed. CI Deep verify has not run.
NEXT: push and let CI Deep verify run.

## Result

Every player in a live session now has a three-dot button on the stage bar. The menu lists each lineup player as Connected,
Not connected or Not synced. The leader also sees who is waiting, Hand off, Change backup and Hold to end for everyone. An
admin who is not leading also sees who is waiting. A plain player gets the list and Leave. A guest gets Leave only.

| File | What changed |
|---|---|
| `src/live-session-menu.tsx` | New, loaded lazily. The menu and its panels, the roster, the asks, End and Leave. The Order list moved here unchanged in behavior. |
| `src/stage-bar.tsx` | Loads that file as the bar mounts. Puts the three-dot button in Next's place on a follower's bar. Escape and focus. `stageMenu` is unchanged. |
| `src/gig-live.tsx` | `leave`, `useStageLive`, and asks that follow the lead. Every earlier export is kept. |
| `src/stage.css` | The roster and the button. |
| `scripts/check-live-session-menu.ts` | New, 11 cases on five real phones. |
| `scripts/check-stage.ts` | Two asserts re-pinned. Log below. |
| `package.json` | One line. |

## Read this before merging

1. **`src/live-session-menu.tsx` is outside the owned list.** With the panels in the main script the build was 272.390 KB
   gzipped, over the 272.2 cap. As a lazy file the main script is 272.06 KB.
2. **A guest's chart now turns with the band's section, as a member's does.** `src/App.tsx` passes the bar no session for a
   phone with no account, so the bar reads one from `useStageLive`, and that brings the turn with it. I read this in the code
   and did not test it.
3. **A session the player left is forgotten on reload.** The phone may then join again by itself, as it already does for a
   gig the player dismissed.
4. **The leader sees an ask twice.** It shows on the strip under the header, as before, and in the menu. The brief asked for
   it in the menu, and the strip was not mine to change.
5. **The brief's plan file was not read.** `PLAN-prealpha.md` was not found on this laptop, so sections 1.1, 2.1 and 6.11
   were not checked against the result.

## Decisions

- When the lead moves, the Room does not send the waiting asks again. The new leader's phone asks for them, and the old
  leader's phone drops them unless that player is an admin.
- Leave goes to the gig's page, which offers Join gig. The band setlist's Live offers Join Live. The phone does not go back
  in by itself.
- End shows for the current leader only. The server also allows an admin and the backup, and the gig page still has End for
  an admin.
- With no signal, a failed let-in says "That didn't go through. Try again." and a failed End says "No signal, so the gig is
  still on." with Hold to try again. The menu also shows a no-signal line. Leave works with no signal.
- Escape closes the menu first. On the leader's phone the next Escape closes the drawer.

## Re-pin log

The brief gives every joined player a menu, so two asserts in `scripts/check-stage.ts` had to change. Before the change the
check failed on those two lines only.

| Old assert | New assert |
|---|---|
| a member gets no three-dot button and no stage bar | a member's menu holds exactly `leave` and `cancel`, and there is no stage bar |
| the backup gets no three-dot button while the leader is answering | the backup's menu holds exactly `leave` and `cancel`, so there is no Take the lead |

`check:leader-drawer` and `check:stage-selectors` passed without a change.

## Found and fixed in the last session

- **Let in and Not now looked like plain text in the menu**, because they had the same color as the card behind them. They
  are now a shade apart, and the `screens` case fails if they match again. It failed before the fix and passes after.
- **`end-for-all` printed a false 7 ms.** Its clock started when the hold was released, after End had fired. It now starts at
  the press.

## EVIDENCE

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_live-session-menu_20261228-043738\tool-logs\`, named by label.

| Item | Proof | Result |
|---|---|---|
| Roster, case 1 | `roster-shows` | green in `head-row1`, `head-row2`, `head-row3` |
| Late join approval, case 2 | `let-in` | green in the same three runs |
| Hand off, case 3 | `hand-off-to-admitted` | green in the same three runs |
| Leave and End, cases 4 to 6 | `player-leaves`, `leader-must-hand-off`, `end-for-all` | green in the same three runs. The last phone showed the end 2.5, 2.8 and 2.9 s after the press, hold included |
| No signal and keys, cases 7 and 8 | `offline`, `keys`, and an extra case, `menu-not-loaded` | green in the same three runs |
| All screens | `shots/`, 20 shots, leader and player | 360, 390, 768, 1024 and 1280 px, day and stage. `screens` measures all of them. I opened 14 of the 20 across the three sessions |
| Fails on the base | `bites`, `base-roster` | 10 of 11 cases red |
| 16 one-edit mutants | `bites`, `bites-abc`, `bites-d` | each turns its own case red |

| Command | Exit | Label |
|---|---|---|
| `npm run check:live-session-menu` at `c712c626`, 3 in a row | 0, 0, 0 | `head-row1` to `head-row3` |
| `check:stage`, `check:stage-selectors`, `check:one-copy`, `check:styles-text` at `c712c626` | 0 each | `last-*` |
| `check:leader-drawer` | 0 | `req-leader-drawer2` |
| `check:gig-mode-sync-fixes` | 1, then 0 | `near-gig-mode-sync-fixes`, `alone-gig-mode-sync-fixes` |
| `check:live-choice` | 0 | `near-live-choice` |
| Extra: `check:gig-corners`, `check:band-chart-room`, `check:p4-pins`, `check:metronome-icon`, `check:gig-check-in`, `check:guest-no-account` | 0 each | `near-*` |
| Extra: `check:mirror` | 1, on the base too | `near-mirror`, `alone-mirror`, `base-mirror` |
| Extra: `check:song-import` | 1, on the base too | `alone-song-import`, `base-song-import` |
| `tsc --noEmit -p .` | 0 | `tsc-final` |

- The runs above without a commit used the `src` of `a4639809`. Since then `src` changed by one word, the background of Let in
  and Not now.
- `check:gig-mode-sync-fixes` first ran beside another check, with the CPU at 100%, and six cases went red. It passed 24 of 24
  on the one rerun, with the machine nearly idle. I read the first failure as load.
- **`check:mirror` is red on this laptop with or without this change.** Alone on this branch and alone on the base it fails the
  same three cases, `9`, `3` and `t739u`. They run `src/gig-live-model.ts` and the Worker, which this branch did not touch.
- **`check:song-import` is red on this laptop with or without this change.** Only `perf 2` fails, at 16.5 s here and 15.3 s on
  the base against a limit of 5 s. That is one run each, so the gap between them means nothing. Its size case passes at
  272.06 KB.
- ESLint on `stage-bar.tsx` and `gig-live.tsx` went from 34 errors and 15 warnings on the base to 31 and 19
  (`lint-compare`). The new file had none.
- One run of the new check takes over a minute, most of it five phones signing in.
- The player's menu scrolls inside 40% of the screen's height, and no case has a lineup long enough to need it.
- The checks ran on Windows. The full `npm run verify` was not run, as CLAUDE.md says for laptops.

To rerun the mutants: `node reports/live-session-menu/bites.mjs a6b5bde6`.

## pstack skills

- Followed: `poteto-mode` and the Claude Code adapter.
- `principle-prove-it-works` led to opening the screenshots. That found a blank chart in the test song in the second session,
  and the two buttons that looked like text in the third.
- `principle-explain-the-number` led to the 7 ms correction.
- `principle-test-behavior-not-implementation`, read in the second session, shaped the two re-pinned asserts.
- `unslop` and `technical-writing` shaped this report.
- Skipped: delegated writing, `no-comments` and a separate reviewer. This session has no Agent tool, so only the writer's own
  sessions have reviewed the change.
