# stale-takeover

Goal: a take-over or hand-off made from a phone with an out-of-date copy must not overwrite newer shared Live state, and
legitimate take-overs and hand-offs must still work.

A stop, key change, song, section, click, order, backup or let-in player that the new leader's phone missed now stays. A
newer change that only the new leader's phone has also stays. Repro B and F no longer start the scroll again.

Branch `cook/stale-takeover`, from 837802ef. Nothing was pushed, merged or deployed. No screen changed.

## Before the merge

1. **No Blood check has run.** The toolchain is not on this laptop. I had no Blood example or manual, so I wrote no Blood
   code. `blood/model.mjs` is the same model in plain JavaScript. It visits every state within its bounds and passes. All 8
   mutants break it. It runs on the box with Node alone. `blood/README.md` lists what a `pkg/verify` version needs.
2. **CI Deep verify and the Light gate on Linux have not run**, because this cook may not push.
3. **`check:import-setlist` failed twice here on one case, "no setlists shows only Create".** The race is older than this
   branch. The check taps "Plan a gig" once, without waiting for the Gigs tab to load. Run by itself with the start order
   alternating, the case lost that race in 6 of 24 runs here and 7 of 24 on 837802ef. With a wait before the tap it
   passed 12 of 12 on each side. The other 36 cases passed. The file is outside this cook, so it is unchanged. The
   follow-up is to wait for the button in `planFromGigs`, `scripts/check-import-setlist.ts:335`.

## The rule in the code

- **Versions.** `GigState.changed` holds a version for each shared field and for each song's key: the band time of its last
  change, and who led then. `reduce` marks every change except a change of leader.
- **Band time, not `rev`.** The brief gave `rev` as an example. Two phones that lead apart each count their own revs, so a
  rev cannot say which change came later.
- **One place to join copies.** `receive` in `src/gig-state.ts` still decides who leads in the same order, claim ties and
  ended included. It then keeps the later change of each field, whichever copy holds it. The Room and every phone call it.
- **A joined copy is newer.** If it kept anything from the copy already held, its rev is one past both.
- **Copies saved before versions.** Their recent ops show whether the new leader had seen the newest op held here. If not,
  the held fields stay.
- **Tempo and undo.** Each only carries on an earlier change of a field. A tempo or undo from a phone that missed the stop
  does not bring the scroll back.
- **The Room.** `withLetIn` in `worker/room-relay.ts` is gone. The join now keeps a player the Room let in.
- **Phones.** `src/leader-fanout.ts` needed a change too. A phone keeps what it showed apart from a new leader's direct
  copy until the Room's copy settles it. A leader the Room corrects passes the correction to phones on a direct link.

## Fixed in this session

- **Two phones could disagree on the backup for good** (seed 6551). A backup who leads is taken off that copy, with no
  change of the field. So one version stood for both "Lee" and "nobody". A copy that still names the backup now wins.
- **A phone could have sent a version named `leader` or `epoch`** and carried that field across copies. Only shared fields
  and song keys count now.

## What to expect

- **Case A.** A stop that reached neither the Room nor the taker is lost, on the old leader's phone too.
- **No Room line at all.** A follower that has the stop stays stopped while the new leader's phone still scrolls. They
  agree again when the Room's copy arrives, or when that leader changes the scroll.
- **A phone on the old app does not mark its changes.** If it takes over offline and changes something before the Room
  hears, the copy held elsewhere can win over that change.
- **Versions use each phone's band clock.** If two phones' clocks disagree, two changes of one field made within that
  difference can land in the wrong order. No test covers this.
- **Older than this cook, not changed.** A phone that accepts an offer, or takes over as a backup, that the Room never
  heard of is refused for good. The random walks that meet this skip the final agreement test: 188 of 500, and 186 of 500
  with undo. They still test every take-over the Room stores, except in the undo walks, which test only the end.
- A leader may send its last change twice after a correction. The Room drops the second.

## The check

`check:stale-takeover` runs real `gigSync` phones against the real Room code, with no browser, in about 14 s. It is
**enforced, not watch-only**: it exits 1 on any failure, and `npm run verify` and CI Deep verify run every `check:*`.

- Cases A to G, B-key, F-key and taker-newer, each with new states and with states saved before versions. I rebuilt them
  from the brief, because the repro source is only on the box.
- Every other shared field, claim ties, ended, undo, tempo, direct copies, and malformed or very deep versions.
- 1,000 seeded random walks. `SEED=<n>` runs others.

No existing check was edited, so `/sharpen` was not needed. No banned pattern was added, and `check:one-copy` found none.
Its planned time is not in `scripts/ci-check-seconds.json`, which this cook does not own. `check:ci-shard` passes without it.

## Skills and skipped steps

pstack is confirmed: `pstack:poteto-mode` was loaded, with its Claude Code adapter and session-pickup playbook.

- **Fix root causes.** The backup fault was fixed in the join, where one version had two values, not in the walk that
  showed it.
- **Prove it works.** The bite proof runs the check on the source from before the fix, then with each part of the fix removed.
- **Test behavior, not implementation.** The cases read what the phones and the Room show.
- Skipped in Claude Code: the `no-comments` reviewer. This session has no Agent tool. `/deslop` was not run.
- Two earlier runs of the import-setlist probe showed more losses here (11 of 12 against 5 of 12, then 8 of 14 against 2
  of 14). In both, this branch started first in every pair (`probe-plan-sum.txt`, `probe-plan-sum2.txt`).
- `pathjail.log` has seven WOULD-BLOCK lines and blocked nothing. Each path was in a shell variable that the hook does
  not expand. The real targets were the temp folder and this run's folder.

## EVIDENCE

Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_stale-takeover_20261229-185437/tool-logs/`. App source is 935f8188 for
every "after" row. Later commits hold only `reports/stale-takeover/`. Browser checks ran in Edge on Windows, four at a time.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| New cases are red before the fix | the check at 34699a42, app source as at 837802ef: exit 1. B, F, B-key and F-key red; A, C, D, E, G and taker-newer green | PASS | `20261229-190456-131-red-first.log` |
| New cases are green after it | `npm run check:stale-takeover`: exit 0, 47 ok | PASS | `20261229-193725-4204-check-stale-takeover.log` |
| The check bites | `node reports/stale-takeover/proof/bites.mjs`: exit 0. Old source 29 red, 16 of 16 mutants red | PASS | `20261229-193627-3837-bites.log` |
| Other seeds | 12 seeds each of the stale-takeover, live-scroll-sync and live-key-lock walks: 36 of 36 exit 0 | PASS | `*-seeds-*.log` from 19:27 on |
| The rule holds as a model | `node reports/stale-takeover/blood/model.mjs`: exit 0, 343,254 states, 8 of 8 mutants red | PASS | `20261229-194154-1873-model-final.log` |
| Blood check | not run, no toolchain here | UNPROVEN | none |
| Build, with both type checks | `npm run build` exit 0; `tsc -p worker` runs first in the Worker checks | PASS | `20261229-192910-2658-build.log` |
| fanout | `npm run check:fanout`: exit 0 | PASS | `20261229-193325-3072-check-fanout.log` |
| live-scroll-sync, browser part included | exit 0 | PASS | `20261229-193157-2902-check-live-scroll-sync.log` |
| live-key-lock, browser part included | exit 0 | PASS | `20261229-192921-2720-check-live-key-lock.log` |
| gig | exit 0 | PASS | `20261229-193722-4139-check-gig.log` |
| live-session-server | exit 0 | PASS | `20261229-193435-3298-check-live-session-server.log` |
| live-stage-controls | exit 0 | PASS | `20261229-192921-2716-check-live-stage-controls.log` |
| guest | first run exit 1 on the band chat case "taken to Messages with the band's words when the pass is revoked"; the one rerun exit 0; base exit 0 | PASS on the rerun | `20261229-192921-2708-check-guest.log`, `20261229-194054-1758-check-guest.log`, base `20261229-194054-1759-check-guest.log` |
| import-setlist | exit 1 twice, one case; base exit 0 in one full run | FAIL, a race the base loses too | `20261229-193549-3672-check-import-setlist.log`, `20261229-194054-1761-check-import-setlist.log`, base `20261229-194054-1762-check-import-setlist.log` |
| That race is as common on the base | the one case, order alternating: 6 of 24 red here, 7 of 24 on the base. With a wait: 0 of 12 on each | PASS | `probe-swap-sum.txt`, `probe-time-sum.txt` |
| gig-corners, leader-drawer, gig-end-first-open (not in the brief, they use the changed files) | exit 0 each | PASS | `pool-3-head.tsv` |
| settle, setlist-builder, portable, offline, song-import, song-import-pdf, legal-audit, gig-songs, screens, gig-past-dates, tab-retire, live-choice, chord-edit | exit 0 each | PASS | `*-check-<name>.log`, listed in `pool-1.tsv` |
| one-copy | exit 1 while other checks ran Workers in this worktree, on their temp bundles under `worker/.wrangler`; exit 0 alone | PASS | `20261229-193719-4055-check-one-copy.log`, `20261229-194045-1836-check-one-copy.log` |
| check-names, ci-shard, file-urls | exit 0 each | PASS | `pool-2.tsv` |
| CI Deep verify and Light gate on Linux | not run, no push allowed | UNPROVEN | none |
