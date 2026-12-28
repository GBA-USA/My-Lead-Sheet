## HANDOFF
GOAL: A leader who goes live on a second setlist never leaves the first session live with nobody leading. A session idle for 8 hours is no longer offered on the band page, and Join Live never opens a dead session.
DECIDED: The phone ends the session it leads on the server before it takes the next one. The room ends a session idle for 8 hours the first time it reads it, using `position` from `src/gig-state.ts`, so there is one 8 hour rule.
REJECTED: A warning sheet. A leader who leaves with nobody leading. A filter in the banner only.
Changes: `src/gig-live.tsx`, `settled` in `worker/room-gig.ts`, cases in three live checks, this folder.
Ruled out: `src/live-banner.tsx` needed no change. The six P2 findings in `reports/prealpha-final-review/VERIFY.md` are untouched.
NEXT: One follow-up for the owner of `goLive`, under Limits.

## What was broken

1. `takeIn` left any session the phone was in and joined the next one. It never asked whether this phone led the old one.
2. The room marked a gig ended only when its state said so. The 8 hour rule lived on the phones, so `gig/list` kept saying `live`.

## What happens now

| Situation | Result |
|---|---|
| Sam leads Friday and goes live on Sunday | Friday ends for everyone, then Sam leads Sunday |
| A player in one session joins another | The first session goes on, and no end is sent |
| The leader opens the same session again, or a start's reply is lost | Nothing ends. Try again ends the first session once, when Sam gets in |
| The end call fails | Sam still leads the first session, and the strip says so with an error. Join Live on the second tries again |
| The server answers 403 or 404 to the end | Someone else leads it now, or Sam is out of the band. Sam's phone just leaves |
| Nobody touches a session for 8 hours | The list, the live poll, the banner, an ask and a joining phone all hear that it ended |

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_prealpha-p1-live-fixes_20261228-090513\tool-logs\`. The base is `fa3f892e` source with this branch's checks.

| Required case | Check and case | Base | Branch |
|---|---|---|---|
| 1. Second setlist ends the first | `check:live-choice` `second-setlist`, `slow-end`, `end-fails` | FAIL by name | ok |
| 2. A player just leaves | `player-switches` | ok, a guard | ok |
| 3. Same session, or a retry | `same-session` | FAIL by name | ok |
| 4. Idle 9 hours | `check:live-banner` `idle-not-offered`, `idle-while-shown`; `check:live-session-server` `idle-ends-on-read` | FAIL by name | ok |
| 5. Idle under 8 hours | `check:live-banner` `nearly-idle` | ok, a guard | ok |
| 6. Planned gigs and a normal End | `idle-ends-on-read` (a planned gig stays planned), `planned-gig-unchanged`, `check:gig`, `check:gig-plan` | ok | ok |

`second-setlist` runs Mike's phone in a real second browser. It records every strip that phone shows. The strip reaches "ended" and never shows "phone isn't answering" in the 12 seconds after.

Two cases are guards. They pass on the base because the base did not have the fault they watch for. The mutations below show that each can fail.

### Mutations

`mutate.py` breaks one line in a scratch tree.

| Mutation | Caught by |
|---|---|
| M1 end the session even when this phone only plays in it | `player-switches` |
| M2 no early return for the same session | `same-session` |
| M3 a late answer to the end still acts | `slow-end` |
| M4 the band page may join the new session by itself during the wait | `slow-end` |
| M5 leave even when the end failed | `end-fails` |
| M6 treat 403 as a failure | `end-fails` |
| M7 end the row but not the live state | `idle-while-shown`, `idle-ends-on-read`, `stale-session` |
| M8 no idle rule in the room | `idle-not-offered`, `idle-while-shown` |

### Runs

| Check | Exit | Logs (`*-<label>.log`) |
|---|---|---|
| `check:live-choice`, three rounds | 0, 0, 0 | `r1` to `r3`, `-choice-new` and `-choice-old` |
| `check:live-banner`, three rounds | 0, 0, 0 | `r1-banner` to `r3-banner` |
| `check:live-session-server`, three rounds | 0, 0, 0 | `r1-server` to `r3-server` |
| `check:live-session-menu` | 0 | `live-session-menu` |
| `check:gig`, `check:gig-plan`, `check:guest`, `check:screens`, `check:a11y-basics` | 0 each | `gig`, `gig-plan`, `guest`, `screens`, `a11y` |
| `tsc --noEmit`, `npm run build` | 0 each | `final-tsc`, `final-build` |
| `check:song-import`, which holds the size cap | 0 | `song-import` |
| Also run: `gig-end-first-open`, `gig-mode-sync-fixes`, `gig-plan-record`, `update-now`, `portable` | 0 each | same names |
| The three live checks on the base | 1 each | `final-base-choice`, `final-base-banner`, `final-base-server` |

Two extra checks went red once and passed on the one rerun.
- `check:gig-check-in` K10 and K9 failed while three other lanes ran ("Hold to start on Lee's strip: not within 15 s"). The rerun passed on this branch (`gci-rerun`) and on the base (`gci-base`).
- `check:one-copy` counted `worker/.wrangler/tmp` files that Workers running at the same time had made. It passed with none running (`one-copy-alone`).

The full `npm run verify` was not run. CI on Linux is the gate for that.

`check:live-choice` ran whole once, before `slow-end` was added. The three rounds then ran it as two parallel halves that share no case except `no page errors`.

Main script: 272.11 KB gzipped, as `check:song-import` perf 1 measures it. The base is 272.01 and the cap is 272.2.

Shots: `shots/strip-<width>-<theme>.png` show the one new mix, the leader's strip with the error line, at 360, 390, 768, 1024 and 1280 px in both themes. Nothing scrolls sideways.

## One existing case changed

`stale-session` in `check:live-session-server` pinned the old behaviour twice.
- It read the idle session and expected `live`. The "a refused start ends nothing" part now runs at one minute short of 8 hours.
- It expected the end to be pushed when the new session started. The phone now asks for the state first.

## Limits to know

- **Follow-up for `goLive`.** A new start on a setlist with an idle session used to push the end to phones still in the old one. `settled` now ends it first, so `goLive` finds nothing to announce. Those phones hear it from the 30 second live poll or the next time they ask. Its own idle loop is now dead code. Both are outside the part of the file this brief owns.
- If the end call fails, both sessions are live on the server until Sam taps Join Live again. The start has already landed by then.
- While the end call is unanswered, for up to 15 seconds, the strip still says "You're leading" and nothing says it is waiting.
- The error line reuses "Can't get the setlist now · try again on Wi-Fi". New words would eat into the 0.09 KB left under the cap.
- A leader whose phone is not in the first session, because the app was reloaded or the click question is still open, is not covered. The phone cannot tell that it leads.
- The leader's phone clock stamps the last change. A clock 8 hours or more behind would get its session ended on the next read.
