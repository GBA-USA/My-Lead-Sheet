## HANDOFF
GOAL: The Worker lets a band member start a live session from a band setlist with a lineup they chose. Let in, end and roster follow whoever leads now.
DECIDED: One new route, `POST /api/bands/gig/go-live`, on the existing `gigs` row and live room. The contract is PLAN-prealpha.md section 2.1. No new table or column. Planned gigs keep every rule they have. Branch `cook/live-session-server` off `mls-int-20261113` at `b155ab9b`.
REJECTED: Gigs in the band menu. A lineup that defaults to every member. Trusting a role from the request body.
Ruled out: any file under `src/`. `wrangler deploy` or `--remote`.
Changes: Worker only, plus one new check, and one re-pinned case in `check:gig-check-in` (log below).
STATE: done and committed. Not pushed, not deployed. CI Deep verify has not run, because this cook may not push.
NEXT: `live-choice-sheet` and `live-join-banner` call this route from the phone.

## Result

Any active band member can start a live session from a band setlist, and leads it. They name the players, and nobody is
added unasked. A player let in later can be handed the lead, and whoever leads now can end the session.

| File | What changed |
|---|---|
| `worker/room-gig.ts` | The route, `goLive`, and `insertGig`, which plan and go-live share. `mayAdmit` and `mayEnd` are pure functions of the row, the caller and whether the caller is an admin. The roster goes to the lineup, the admins and the leader. |
| `worker/room-relay.ts` | `letIn` adds the player to the live state's lineup. `withLetIn` keeps a song change the leader made before that copy reached their phone. |
| `worker/room.ts` | `gigGoLive`, and the live state sent to every phone in the gig after a let in or an idle end. |
| `scripts/check-live-session-server.ts` | New, 12 cases: the 10 in the brief, `let-in-keeps-taps` and `who-may`. |
| `scripts/check-gig-check-in.ts` | `K8` re-pinned. |
| `package.json` | One line. |

## Read this before merging

1. **The roster rule covers gigs that began as a plan too.** Once any gig is live, its joined lineup members receive the
   roster. The row does not record how a gig started, and plan 2.1 rule 3 names no exception. I read "planned gigs keep
   every rule" as gigs that have not started.
2. **After a hand off, the planned leader and planned backup cannot end a live gig.** They can if they are the live
   leader, the live backup or an admin. This is rule 2 of plan 2.1.
3. **A session nobody opens stays live** until someone ends it, or until it has been idle for 8 hours and a new start on
   that setlist replaces it.
4. **An admin who adds a player with `gig/lineup` during a live gig still does not reach the live state's lineup**, so
   the lead cannot be handed to that player. Only a let in does. The brief did not ask for this one.

## Decisions

- The row and its live state are written together, so the session is live before any phone opens a socket. Waiting for the
  phone's `gig-start` would need a new column to tell a start from a plan.
- `already-live` is `409` with the running `gigId`. A lineup without the caller or with a non-member is
  `400 not-on-lineup`. A missing or malformed lineup is `400 bad-request`. A setlist with no songs is
  `400 not-a-band-song`, and no case covers that one.
- Every refusal comes before any write, so a refused start never ends an idle session.
- The 8 hours comes from `position` in `src/gig-state.ts`, which the phones use too.
- Asks to join still go only to the leader now and the admins.

## Re-pin log: `K8` in `scripts/check-gig-check-in.ts`

`K8` was red on this branch because it pinned the old rule, that only the leader and the admins receive the roster. The
new `K8` is red on the base Worker with "Mo Diaz, a joined lineup member, receives the roster" (log `k8-on-base`, exit 1).

| Old assert | New assert |
|---|---|
| Mo, Bo, Rex and Gus receive no roster in the 3 s after Ada joins | Mo, Bo and Rex each receive one. Gus, a guest, receives none |
| Mo, a plain lineup member, is not answered when he asks | Mo is answered |
| Bo, the backup, is not answered while Lee leads | Bo is answered |
| Rex, removed, received no roster | Rex received no roster made after his removal |

Unchanged: Gus is not answered when he asks. The header comment states the new rule.

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_live-session-server_20261228-022445\tool-logs\`, named by label.

| Item | Proof | Result |
|---|---|---|
| Member start, cases 1 to 3 | `member-starts`, `lineup-required`, `start-once` | green in `live-final1`, `live-final2`, `live-final3` |
| One session per setlist, cases 4 and 5 | `already-live`, `stale-session` | green in the same three runs |
| Late joiner can lead and end, cases 6 and 7 | `admitted-can-lead`, `new-leader-ends` | green in the same three runs |
| Roster, case 8 | `roster-to-lineup` | green in the same three runs |
| Non-members blocked, case 9 | `outsiders-refused` | green in the same three runs |
| Old gigs intact, case 10 and the reruns | `planned-gig-unchanged` and the table below | green |
| Fails on the base by case name | `bites` | 11 of 12 cases red on `b155ab9b`. `planned-gig-unchanged` is green there because it pins today's rule |
| Bite: the lineup defaults to everyone | `bites` | red: `lineup-required` |
| Bite: `end` reads the planned leader | `bites` | red: `new-leader-ends`, `who-may` |
| 7 more bites | `bites` | each turns its own case red. `members-may-plan` turns `planned-gig-unchanged` red |
| Plan 6.5, `gig/list` with 30 gigs | `list-time` | 11.53 ms here, 11.77 ms on the base, ratio 0.979, limit 1.25 |

The `gig/list` numbers are medians of 300 reads a side, in 6 alternating blocks of 50. Block medians ran from 11.09 to
12.40 ms across both sides, so the gap is noise. Every read returned all 30 gigs. The reads go one at a time through
local Miniflare over HTTP, so the time includes that overhead.

| Command | Exit | Label |
|---|---|---|
| `npm run build` | 0 | `build` |
| `check:live-session-server`, 3 in a row | 0, 0, 0 | `live-final1` to `live-final3` |
| `check:gig` | 0 | `gig` |
| `check:gig-plan` | 0 | `gig-plan` |
| `check:gig-mode-sync-fixes`, all 24 cases | 0 | `gig-mode-sync-fixes-full` |
| `check:gig-end-first-open` | 0 | `gig-end-first-open` |
| `check:guest` | 0 | `guest` |
| `check:portable` | 0 | `portable` |
| `check:gig-check-in`, every case, in two halves | 0, 0 | `gig-check-in-a`, `gig-check-in-b` |
| Extra: `check:mirror`, `check:gig-corners`, `check:ux-band-status`, `check:guest-identity` | 0 each | same names |
| Extra: `check:one-copy`, `check:fanout`, `check:update-now`, `check:update-now-model` | 0 each | same names |

- `check:gig-mode-sync-fixes` first exited 1, on `S1` only, at 3045 ms against 3000. Four other checks were running. `S1`
  passed alone on this tree and on the base, then the full run passed.
- `check:gig-check-in` first exited 1 in that same batch, on `K8`, `K10` and `K9`. `K8` was the real one, re-pinned above.
  `K10` and `K9` passed alone on this tree and on the base, then passed in the split run.
- eslint is clean on the new check and the three Worker files (`lint2`). `scripts/check-gig-check-in.ts` has 3 errors, the
  same 3 it had before the re-pin.
- The full `npm run verify` was not run, as the brief says.

To rerun the bites: `node reports/live-session-server/bites.mjs b155ab9b`. To rerun the timing:
`node reports/live-session-server/list-time.mjs <base tree>`.

## pstack skills

- Followed: `poteto-mode`, the Claude Code adapter, and the Feature and Session pickup playbooks.
- Read in full: `principle-prove-it-works`, `principle-test-behavior-not-implementation`, `principle-explain-the-number`.
- Read in part: `no-comments`, `unslop`, `technical-writing`, and the openings of `laziness-protocol`,
  `foundational-thinking`, `model-the-domain`, `make-operations-idempotent` and `boundary-discipline`.
- Skipped: the delegated write, the separate review and Comment Sicko. This session has no Agent tool, so nobody but the
  writer has reviewed this change.
