# REPORT: live-settle-fix

`check:settle` is green again. It finds 41 watched assertions, up from 40, and its minimum is still 41.

## Cause
#341 made speed taps go to the band, so it replaced H6's "sent nothing but clock pings" assertion with an exact list of six `gig-op` messages. `check:settle` counts assertions by their "sends nothing" wording, so it found one fewer.

## Fix
Only H6 in `scripts/check-gig-corners.ts` changed. No app code changed.
- After the six speed taps, H6 waits 500 ms and notes how many messages the leader's room has sent.
- After the three text taps, it waits the existing 500 ms. A new assertion says the room sent nothing but clock pings since that mark.
- The exact six `gig-op` assertion and the network assertion are unchanged.

## Failure case
In a temporary worktree, the A+ button was made to send a room message as well. The new assertion failed and named the two `roster-ask` messages from the two A+ taps. A− was not mutated. The exact-list assertion failed too, as it should. The temporary worktree is gone, and `logs/mutation.diff` keeps the edit.

## Limits
- Checks ran on Windows with Edge. The full `npm run verify` was not run, so Deep verify on Linux is still to come.
- `check:settle` and `check:gig-corners` ran at the same time. Neither needed a rerun.
- Nothing was pushed or deployed, and no PR was opened.
- `EDGE-CASES-row.md` proposes EC-275 for pasting. This cook cannot write `cooks/EDGE-CASES.md`.

pstack loaded in this session: yes (`/pstack:poteto-mode`). No subagents were used.

## HANDOFF
GOAL: Make check:settle green again after #341.
DECIDED: Test-only fix in H6. A new assertion covers the three text taps, and the exact six `gig-op` assertion stays.
REJECTED: Changing `scripts/check-settle.ts` or `scripts/settle.ts`, lowering the 41 minimum, dummy assertions, removing an assertion, wider timeouts, retries or skips.
DONE MEANS: Committed test fix; check:settle, check:gig-corners and check:portable pass; REPORT.md records results. All met.
SOURCE: Deep verify 52448513108 on 91e262ef, shard 7.
NEEDS TERRY: nothing.

## EVIDENCE
Base is `91e262ef`. The other runs are on the test code of `5a0aac66`.

| Objective | Proof | Result | Log path |
|---|---|---|---|
| Reproduce the failure | `npm run check:settle` on the base | exit 1, 40 found | `logs/settle-base.log` |
| Restored coverage | `npm run check:settle` | exit 0, 41 found | `logs/settle.log` |
| Preserved behavior | `npm run check:gig-corners` | exit 0, H6 ok | `logs/gig-corners.log` |
| Failure case | H6 with A+ sending a room message | exit 1, new assertion FAIL | `logs/mutation-h6.log`, `logs/mutation.diff` |
| Build | `npm run build` | exit 0 | `logs/build.log` |
| Portable | `npm run check:portable` | exit 0 | `logs/portable.log` |
