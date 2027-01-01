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

## Bite proof
28 mutants in the Worker, each run against its own case in a scratch tree, all red. Every case has at least one. S3 is two cases that share one mutant, and only the End route's was seen red. A 29th put up to 60 ms of error in the Room's clock, and the fan-out case went red at 42.89 ms.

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
| Join, scope, end, remove, reset, limits, sweep, lineup edit | @SG@ |
| Existing guests and invite unchanged | @GATES@ |
| Live sync holds with guests joined | @SYNC@ |
