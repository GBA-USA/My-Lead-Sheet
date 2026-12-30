## HANDOFF
GOAL: Phones can read the Room's own clock over the socket (`kind: "time"`), and every phone in a live gig is told whether the leader's phone still answers (`kind: "leader-presence"`).
DECIDED: Cook 3 of the approved sync plan (Terry t2798u, Dec 29 2026). The clock answer comes right after the `BEAT` check in `webSocketMessage`, before any storage, Directory call or usage count. Branch `cook/sync-cook3-room-time` off `mls-int-20261113` at `1ce91328`.
REJECTED: Any client change. A usage count on a clock ping. A per-socket rate cap (see Decisions).
Ruled out: `src/`, `package.json`, `wrangler` config, migrations, deploys.
Changes: `worker/room.ts` and `scripts/check-live-session-server.ts`, plus this folder.
STATE: done and committed. Not pushed, not deployed. CI Deep verify has not run, because this cook may not push.
NEEDS TERRY: none.
NEXT: Cook 4A calls both from the phone. Read "For Cook 4A" first.

## Result

Players see no change until Cook 4A uses this. The commits are `6acb76fd` (tests only), `e5166654` (code) and `268b5a99` (one more assertion in the check).

- **Clock.** A phone sends `{kind:"time", n, t0}`. The Room answers that socket alone with `{kind:"time", n, t0, at}`, where `at` is the Room's receive time plus 0.5 ms. The answer reads no storage and counts no usage.
- **Presence.** The Room sends `{kind:"leader-presence", gigId, leader, state, quietMs}`. `state` is `answering` under 10 s of silence, `quiet` from 10 s and `dropped` from 30 s, or when the leader has no phone in the gig. A leader with two phones is `answering` while either one beats.

## For Cook 4A

1. **`quietMs` can be null.** It is null when the leader has no phone in the gig, because there is no silence to measure.
2. **A leader's phone that never beats reads `quiet` 10 s after it joins and `dropped` after 30 s.** A build from before the heartbeat does this, while the roster still calls that phone connected. Do not mute on `dropped` without allowing for it.
3. **Beats that resume are noticed up to 5 s late.** A beat never wakes the Room, so it learns at its next look.
4. **Every `join-gig` sends the presence to every phone in the gig,** changed or not. Otherwise a phone hears only changes.
5. **Guests in the gig hear it too.** A planned or ended gig sends none.
6. **A broken ping gets `{kind:"error", error:"bad-message"}`,** the reply any bad message gets. It carries no `n`.

## Decisions

- The Room takes the time before it parses the message, then recognises `kind: "time"` after one parse, so the key order does not matter. Text that is not JSON but starts `{"kind":"time"` is refused on the same uncounted path. A ping over 256 characters is refused.
- There is no per-socket rate cap. The brief left it to need. No other message has one, and a dropped ping would hurt the clock sync. The cost is that a flood of pings does not show in the usage count.
- "The leader's sockets" means sockets joined to that gig. The leader's other phones in the band's room do not count.
- The real-Worker case allows 100 ms on the stamp, because `reports/enforce-watch-guards/REPORT.md` measured the Worker's clock up to 8 ms off Node's on this laptop. The exact `rx + 0.5` is asserted on a fake clock.

## Not done, or worth knowing

- This does not prove the 2 ms, 5 ms and 10 ms sync targets. Those need Cook 4A and real phones.
- `BUILD-PLAN.md` and the timeprobe `RESULT.md` are files on the box. I did not read them, and worked from the brief's summary. `context/INDEX.md` is not in the worktree, so I read the copy in `cooks/context/`.
- No second agent reviewed the diff. The sessions had no Agent tool, so the playbook's delegated implementation, architect and comment-review steps were not done.
- `check:links` is not in the brief, and it is red on this laptop with or without this change. Run side by side, the untouched base and this branch failed the same 11 cases (`links-base`, `links-head`). An earlier lone run on this branch failed 8. CI has to answer for `check:links`.
- `check:fanout` failed twice before its three green runs, on two different cases. `fanout-r3` timed out in setup while I had too many checks running at once. `fanout-final1` failed case 7, where the leader's phone also heard a `repeat` refusal with `opId: null`. `reports/gig-dates-relative/REPORT.md` records that exact failure from before this branch and calls it a message-order flake. I did not reproduce either one on the base. `fanout-again1` to `fanout-again3` then passed in a row, run alone.
- `check:gig-check-in` failed K10 and K9 once on the untouched base, then passed on the one rerun. `reports/prealpha-p1-live-fixes/REPORT.md` records the same pair failing under load.
- The path jail logged four WOULD-BLOCK lines for the first session and stopped none of the commands.
- The mutant "quiet one ms late" made the Room's alarm fire forever and hung the check. The shipped code does not do this. `268b5a99` makes the check fail by name if it ever does.

pstack files read across both sessions: poteto-mode, the Claude Code adapter, playbooks/feature, unslop, and the laziness-protocol, test-behavior-not-implementation, boundary-discipline, model-the-domain and prove-it-works principles. In part: technical-writing and no-comments.

## EVIDENCE

Logs are in `C:\Users\guard\cooks\runs\my-lead-sheet_sync-cook3-room-time_20261229-234523\tool-logs\`, named by label.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| New cases fail without the code | `check:live-session-server` at `6acb76fd`: exit 1, the 8 new cases red, 13 old cases ok | PASS | `20261230-000946-301893-red-at-tests-commit-final.log` |
| `kind:"time"` accuracy, sender only, no Directory usage | `time-ping`, `time-malformed`, `time-touches-nothing`, `seeded-loop`: exit 0, 3 in a row at `268b5a99` | PASS | `20261230-012053-305415-live-server-final1.log`, `20261230-012302-305570-live-server-final2.log`, `20261230-012425-305775-live-server-final3.log` |
| `leader-presence` at 10 s and 30 s, two phones, return, new leader, new joiner | `presence-edges`, `presence-sockets`, `leader-presence`, `presence-to-guest`, `seeded-loop` | PASS | the same three logs |
| The cases bite | 19 of 19 mutants caught, control green | PASS | `20261230-012039-305403-mutants-final.log` |
| `check:gig-check-in` | exit 0, 3 in a row at `e5166654`. `worker/room.ts` has not changed since | PASS | `20261230-000903-301831-gig-check-in-1.log`, `20261230-001258-302155-gig-check-in-2.log`, `20261230-001709-302450-gig-check-in-3.log` |
| `check:fanout` | exit 0, 3 in a row at `268b5a99`, after the two failures above | PASS | `20261230-013529-306872-fanout-again1.log`, `20261230-013655-306982-fanout-again2.log`, `20261230-013808-307115-fanout-again3.log` |
| `tsc -p worker`, build, `check:portable`, `check:one-copy` | 12 of 12 exit 0, 3 rounds at `268b5a99` | PASS | `gate1-*`, `gate2-*`, `gate3-*` |
| eslint on both files | exit 0 | PASS | `20261230-013948-307292-gate-eslint.log` |
| `check:update-now` (extra) | exit 0 | PASS | `20261230-012236-305506-update-now.log` |
| `check:links` (extra) | exit 1 on the base and on this branch, the same 11 cases | UNPROVEN, needs CI | `20261230-012725-306181-links-base.log`, `20261230-012725-306182-links-head.log` |
| Phones within 2 ms, 5 ms and 10 ms, and no false warnings | not in this cook | UNPROVEN, needs Cook 4A | none |
