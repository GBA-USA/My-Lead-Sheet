# Setlist code guests, server side

## HANDOFF
- GOAL: A non-member with a live setlist code follows that setlist's Live session until it ends, and whoever may end the set can list guests, remove one and reset the code. Server side only.
- DECIDED: Opus (run claude-opus-5-6), branch cook/setlist-guest-server off origin/mls-int-20261113 at 35ffa4ee. PLAN.md section 4, changed by its ADDENDUM, which wins. A walk-in is a guest_passes row with nullable walk_in = 1 that ends with its gig. 90-minute cap, one fix round max.
- REJECTED: a second guest table or cookie; band invite changes; worker/room-library.ts edits; new socket message kinds; any guest cap.
- DONE MEANS: check:setlist-guest S1 to S22 (without S10) green 3 runs in a row, named checks green, this report opens with the HANDOFF and ends with the evidence table.
- SOURCE: PLAN.md with its ADDENDUM (Dec 31 2026 5:25 PM ET), sections 4 to 7 and 9.
- NEEDS TERRY: none.
- Ruled out: src/ beyond data-kinds.ts, new packages, deploys, `--remote`, fixed sleeps, weakened checks, a set-full answer.
- Context budget: 200K
- Decisions locked: a scan is enough; 6 hours at most; no guest cap; guests follow the leader's key; removal is per set; old printed codes admit guests; Reset stops every member's copy and new joins only; walk-ins get no secret, venue, address or notes, and are left out of the admin Guests list, its revoke and everAGuest; storage only adds, plus the 8-day sweep.
- Changes: five new routes under /api/guest/setlist and /api/bands; guest_passes gains walk_in; package.json adds check:setlist-guest.

## What changes for people
- Someone outside the band scans a setlist code and is in that setlist's Live session at once, with or without an account. Before the start the phone is told to wait.
- They follow the leader's song and key until the set ends, 6 hours at most. After that the pass opens nothing.
- Whoever may end the set sees the guests, can take one out, and can reset the code. An admin can reset it any time.
- A lineup edit mid-set no longer disconnects guests.
- No screen uses this yet. Cooks 2 and 3 build those.

## How it is built
- `worker/setlist-guest.ts` (new) holds the five routes, the limits, name cleaning and the Directory sweep.
- A walk-in reuses the guest pass, its cookie and every existing guest gate. `followsGig` is now true for it, so the pass ends with the gig.
- The Room lets ended walk-ins go after they hear the end, holds each to 3 sockets per gig, and ignores what a follower has no reason to send.
- `SETLIST_GUESTS` turns it on. Anything but "1" gives members-only answers as before.
- Bounds, with no cap: 120 joins and 2,400 looks per network and 240 joins per code in 10 minutes, the sweep, 3 sockets, and 2,000 characters per message.

## Where this differs from the plan
- The list routes answer `{guests: [...]}`, not a bare array, to match `{passes: [...]}` elsewhere.
- A walk-in whose 6 hours ran out while the set is still live gets new hours on the same pass row, not a second row.
- No index on `codes (kind, target_id)`. `codes.ts` is not an owned file and Reset is rare.
- `bandOn`, `Sock` and a few helpers now live in `scripts/api-session.ts`. The copies in existing checks stay, since those files were off limits.
- `context/INDEX.md` does not exist in this tree.

## What the checks caught
- **A clock ping read storage.** `check:live-session-server` went red twice. The walk-in guard looked at the pass table for a ping over 2,000 characters. The socket now remembers at join whether it is a walk-in's.
- **Three cases proved too little.** The first bite round left S4, S20 and S21 green with the code broken. S4 now measures the 6 hours from the join itself. S20 ages the gig in the saved database, so the first read is really the first. S21 now has an invited guest who is refused, which shows the chart matches the band's. The test songs had been empty charts.
- **Two cases misread the guest cookie.** S9 and S22 failed on the first run because the check decoded the id wrongly. Only that helper changed.

## Live sync
Limits: 0 out of sync, median 2, P95 5, max 10 ms.

The new fan-out case joins 12 walk-ins while the leader makes 20 changes, with 100 readings per player. It reads the Room's clock, the one every phone follows on stage.

| Player | Median | P95 | Max | Out of sync |
|---|---|---|---|---|
| Fran | 0.17 ms | 0.67 ms | 0.67 ms | 0 |
| Gus | 0.23 ms | 0.47 ms | 0.57 ms | 0 |
| Sam | 0.30 ms | 0.50 ms | 0.60 ms | 0 |

- My first version read the older per-link clock, which the app now only falls back on. Sam's median there was 1.47 and 1.81 ms with 12 guests and 2.18 ms with none, so the guests were not the cause. I switched the clock that is read, not the limits.
- `check:sync-cook4a-room-clock` gives the same numbers before and after. It runs on a virtual clock with a stand-in Room, so the fan-out case is the one that shows the effect of real guests.
- The unchanged branch had no walk-in case, so it has no matching numbers. Its `check:fanout` was green.

- **One later run went red.** In round 3 Fran's median was 4.22 ms (P95 4.63, max 4.93, 0 out of sync). My own probes and another cook's checks were running beside it. The rerun was green at 0.25 ms.
- Guests are not the likely cause. I ran the case with 0 and with 12 guests side by side, three clock settles each, on a busy laptop. Medians were 0.17 to 0.34 ms with none and 0.16 to 0.37 ms with 12.
- The 4.22 ms did not come back, so its cause is not shown. The reading was shifted, not scattered, which fits one badly timed clock settle. That is a guess.

## Named checks, three rounds
All three rounds ran on the final Worker code. **The named checks were not green 3 runs in a row.** `check:setlist-guest` was.

| Check | Round 1 | Round 2 | Round 3 | Rerun |
|---|---|---|---|---|
| `check:guest` | green | red | red | green |
| `check:auth-hardening` | green | red | green | |
| `check:fanout` | green | red | red | green |
| build | green | exit 127 | green | green |
| the other 17 | green | green | green | |

- **`check:guest`, rounds 2 and 3.** This race is older than this cook. The case revokes a pass as soon as the post shows. If the chat socket is still connecting, the phone says "This pass has ended." where the case expects "This pass was ended by the band." On the unchanged base commit it failed by itself in 1 of 6 tries, the one try where the socket was still connecting. It failed 2 of 2 with the socket held back 1.5 s.
- **`check:fanout`, round 2.** Also in an older case, "admin: the leader's op that names another admin". It waits for Gus's copy, then counts Fran's. Holding Fran's copy back 60 ms on the base commit gives the same failure. Round 3 is the walk-in case described under Live sync.
- **`check:auth-hardening`, round 2.** Its 10-minute window is 2 seconds in the test, so a slow burst can outlast it. That is my reading of the code. I did not prove it.
- **build, round 2.** It stopped with exit 127 and printed no error. Cause not known.
- I changed none of these existing cases, since they are off limits here. The `check:guest` one is worth its own small fix, in the case or in the phone's wording, because it can turn CI red.

## Bite proof
28 mutants in the Worker, each run against its own case in a scratch tree, all red. Every case has at least one. S3 is two cases that share one mutant, and both went red. A 29th put up to 60 ms of error in the Room's clock, and the fan-out case went red at 42.89 ms.

## Before any band prints codes
- **Change the signing key first, and never during a set.** A key change makes every printed code and guest cookie stop working. No key was changed here.
- Cook 2 must always send `claimKey` on join. A cookie whose guest was swept counts as no identity.

## Not proven here
- A scan with a real iPhone or Android phone.
- That `CF-Connecting-IP` reaches the Worker through the live service binding. The check sends the header itself.
- The full `npm run verify`. It does not run on this laptop, so CI Deep verify is the gate. `check:ci-deep` is known to go red here from Windows line endings.

## Skills
Loaded from pstack: poteto-mode, its feature playbook and the Claude Code adapter, and the leaves model-the-domain, test-behavior-not-implementation, prove-it-works, laziness-protocol (session 1) and explain-the-number (session 2).

## Evidence
| Objective | One proof |
|---|---|
| Join, scope, end, remove, reset, limits, sweep, lineup edit | tool-logs/setlist-guest.log: red 22 of 22 before the code, then all 22 green 3 runs in a row |
| Existing guests and invite unchanged | tool-logs/gates.log: every named check green at least twice, with the reds listed above |
| Live sync holds with guests joined | tool-logs/sync.log: green in 3 of 4 runs of the walk-in case, one red at a 4.22 ms median |
