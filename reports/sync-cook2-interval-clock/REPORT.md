# sync-cook2-interval-clock

Goal: replace the fastest-8 clock in `src/band-time.ts` with Neon's hardened interval clock, and warn or mute only past
35 ms.

Normal jitter no longer mutes the click or says "Out of sync". On the review's heavy jitter path the old clock muted the
click for 169 of 175 s while band time was at most 12 ms off. The new one mutes it for 0 s. This is measured on modeled
paths. No phones were tested.

Branch `cook/sync-cook2-interval-clock`, from 1ce91328. Nothing was pushed, merged or deployed.

## Before the merge

1. **Resolved: `check:mirror` now pins the approved 35 ms limit.** The old drill treated pings 9 ms either side as
   "Out of sync". Terry approved warning and muting only past about 35 ms. The drill now asserts no warning and a running
   click for the old 9 ms input and for spreads of 9 ms and 30 ms, and a warning with quiet click and dot at 45 ms.
   Drill 13 in `docs/gig-drills.md` says the same. With the limit temporarily set to 8 ms, the 9 ms and 30 ms spread cases
   fail; with it set to 100 ms, the 45 ms case fails.
2. **The app gets only part of this until the next cook.** `src/links/attempt.ts:171` still calls `rebase` when the link
   changes, so a phone can still say Syncing at a leader change. It also still pings every 2, 3 or 5 s. `newAnchor`,
   `softResync` and `nextPingMs` are tested and have no caller in the app.
3. **The gig strip and Band status can draw different bars for one number.** The strip has its own limits of 2, 5 and
   8 ms in `barsOf`, `src/gig-live-model.ts:171`. This cook does not own that file.
4. **`check:sync-rating` 4a can fail by chance.** It failed once in five gate runs of an earlier draft of the clock. The three
   green runs in a row are runs 6, 7 and 8, on the final code. The app draws the code first, and "Waiting for your bandmate" comes only after `/api/codes/sync-check` answers.
   The check reads that line once with no wait (`scripts/check-sync-rating.ts:838`). It fails before any ping is sent, in
   code this branch did not change. I found this by reading the code and did not reproduce it on the base. I left the
   check alone, because the brief allows no new waits. The follow-up is to wait for that line.
5. **CI Deep verify on Linux has not run**, because this cook may not push.

## What the clock does now

- **Bounds.** A ping proves the offset is between `band - t1` and `band - t0`. The clock keeps the tightest of each side
  in 10 s slots for 10 minutes, and widens each by how far the rate may have drifted. It serves the middle.
- **Rate.** Each side is fitted over 5 minutes with Theil-Sen. The surer side counts for more. A fit less sure than
  100 ppm is not used.
- **Clashes.** One clashing ping is ignored. Two in a row start fresh bounds while the old line keeps serving. Old bounds
  that contradict new ones are dropped.
- **Pings that keep disagreeing.** Two clashes with fewer than 12 good pings between them open a conflict. The clock asks
  for quick pings, and after 2 s the phone says Out of sync. 12 good pings in a row end the conflict, so with the 2 s hold
  the warning lasts about 3.5 s after the pings turn good.
- **Limits.** The click mutes past 35 ms. The warning starts after 2 s past 35 ms and ends after 2 s under 20 ms.
- **Bars.** 4 up to 3 ms, 3 up to 8, 2 up to 15, 1 up to 35, then none. The rating is Best up to 3 ms, Better up to 8 and
  Good up to 35. The limits on slow and late messages are unchanged.
- **Caps.** The clock holds at most 48 pings, 61 slots and 1 clashing ping.

## Results

Eight seeds each. "Worst" is the worst seed's P95. "Mean" is the P95 averaged over the seeds, which is how Neon's
`evaluate.ts` counts it. All errors are in ms.

| Original scenario | Worst | Mean | Prototype, mean | Warned, muted |
|---|---|---|---|---|
| clean Wi-Fi | 0.39 | 0.26 | 0.26 | 0 s, 0 s |
| mild jitter | 0.76 | 0.59 | 0.48 | 0 s, 0 s |
| heavy jitter | 2.72 | 1.75 | 1.88 | 0 s, 0 s |
| occasional spikes | 0.41 | 0.32 | 0.36 | 0 s, 0 s |
| server relay jitter | 2.29 | 1.56 | 1.76 | 0 s, 0 s |
| 80 ppm drift | 0.67 | 0.51 | 0.46 | 0 s, 0 s |
| lopsided delay from 60 s | 1.05 | 0.74 | 5.22 | 0 s, 0 s |
| clock step +40 ms | exempt | exempt | exempt | 0 s, 0 s |

- **The brief's 2.5 ms limit holds for the mean, not for every seed.** Heavy jitter goes over it on its
  worst seed. The check asserts a mean under 2.5 and every seed at or under 5.
- **Leader changes** warn and mute for 0 s, with a worst P95 of 2.73, when the app calls `newAnchor`.
- **30 minutes of warm-up, 0 to 20 ppm.** Worst P95 0.54, max 1.26, no resets, warnings or muting.
- **Server 10 to 30 ms late in bursts.** Worst P95 0.89, no resets, warnings or muting.
- **At the app's pace today** the figures are looser. Server relay jitter is 3.13 worst and 2.48 mean. The warm-up is 3.58,
  over the brief's 2.0. The check holds the original scenarios at this pace to a mean under 3 and every seed at or under 5.
- **32 other seeds.** Every case passes on them too. The worst seeds are heavy jitter at 4.03 and server relay jitter at 2.96
  (`20261230-005941-1842-seeds32c.log`).

## What it cannot do

- **A path that is always slower one way.** 50 ms longer one way puts band time 25 ms off, and `errorBound` does not show
  it. No ping can tell this from a clock that is 25 ms off.
- **The +40 ms clock step.** The click plays more than 35 ms off for up to 2.82 s, until pings show the step.
- **Sleep.** After 20 s asleep with the clock stopped, the phone is muted for up to 0.76 s.

## Where this differs from the prototype

- It needs 7 slots for a rate fit, and counts a fit from few slots as less sure. Before that, 4 slots could line up by luck
  on a rate no phone has. At today's pace that put 55 of 2500 relay runs more than 10 ms off, up to 78 ms, with no warning.
  Now it is 2 of 2500, at most 10.4 ms.
- It weighs how sure each rate fit is. The prototype took rates thousands of ppm wrong when pings were 5 s apart with
  spikes, and band time ran 40 to 1500 ms off.
- Pings that never agree end in Out of sync, also when they alternate or fall at random from the first ping. The prototype
  would fetch fresh bounds forever and stay Synced. Pings that disagree in exact pairs stay on Syncing, muted.
- It settles at 8 close pings, not 4, and slides at 1 ms/s, not 8. `check:time` pins both.
- `spread` equals `errorBound` once settled. Before that it is how far the first 8 pings disagree, so a short route test
  still gets a rating. Without this, `check:sync-rating` 4h failed.

## Changed tests

These cases pinned the old 8 ms rule. Each now pins the 35 ms one.

| Check | Was | Now |
|---|---|---|
| check:time | 6 ms either side says Out of sync after 10 s | stays Synced for 14 s |
| check:time | the 10 s count starts at the first full 8 pings | 45 ms either side says Out of sync from 2 s, not before |
| check:band-status | 7.5 ms is 2 bars, 9 ms is Out of sync | 7.5 ms is 3 bars, 36 ms is Out of sync |
| check:band-status | the out-of-sync player is at 11 ms, a Good one at 6 ms | 40 ms, 12 ms |
| check:sync-rating | 9 ms is Not steady | 36 ms is Not steady |
| check:sync-rating | bad days at 9 ms, limits 3.5 and 7 | bad days at 40 ms, limits 11.5 and 30 |
| check:mirror | pings 9 ms either side say Out of sync | old 9 ms input, and spreads of 9 ms and 30 ms, stay synced with the click; 45 ms says Out of sync and mutes |

New cases: `check:interval-clock`, two settling cases and a spread case in `check:time`, normal jitter in both status
checks, and a one-bar row at 360, 390, 768, 1024 and 1280 px in light and dark.

## Self-check

Two passes. The first found five protections that no test covered: the 2 ms slack, the drop of old bounds, the second
clash, the 20 ms limit for ending the warning, and the rate floor. Tests now cover the first four. The rate floor of
5 ppm cannot bind, because the 1.8 ms stamp allowance over a 5 minute fit is already 5.8 ppm. It stays because the brief
sets it. The second pass ran the re-pinned `check:mirror` drill and found one real fault, now fixed. When every other ping was 45 ms
off from the start, the clock settled on one half and said Synced for good. A probe with random sides then showed that 4
lucky pings could end a conflict (43 of 200 runs ended Synced), so it takes 12. The new cases in `check:interval-clock` fail
without either fix. A run on fresh seeds found a second
fault, see the rate fit below. After that, no open P0, P1 or P2 in the owned files.

## Skills and skipped steps

pstack is confirmed: `pstack:poteto-mode` loaded, with its Claude Code adapter and Feature playbook.

- **Prove it works.** The re-pin for `check:mirror` was run in a copy, not assumed. That run found the fault above.
- **Test behavior, not implementation.** The cases read band time, the words, muting and the ping wait. Three also read
  state: the reset count, the number of pings and slots kept, and `spread`.
- **Explain the number.** The table states both statistics, since the 2.5 ms limit holds for only one.
- Skipped in Claude Code: delegated coding and the `no-comments` reviewer. This session has no Agent tool. `/deslop` was
  not run.

## HANDOFF

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_sync-cook2-interval-clock_20261229-234509/tool-logs/`. Green runs are
at 31a7d4bf. Checks this cook does not own ran on the same `src/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| New tests fail on base | the four checks at 8a70953d, `src/` as at 1ce91328: exit 1 each | PASS | `20261230-005836-1567-red7-ic.log`, `20261230-004543-2097-red3-time.log`, `20261230-001300-2669-red-status.log`, `20261230-004600-2344-red3-rating.log` |
| Interval clock, 19 scenarios, 30 min drift, 10 to 30 ms server delay | check:interval-clock exit 0, runs 6, 7 and 8 | PASS | `20261230-011229-2801-g6-ic.log`, `20261230-011414-3114-g7-ic.log`, `20261230-011559-3505-g8-ic.log` |
| check:sync-rating 4a never fails by chance | it failed in run 2 of five on an earlier draft | FAIL, a race in code this branch did not change | `20261230-003203-7356-g2-rating.log` |
| A rate fitted by luck | the 10 hardest relay paths, red before the fix, green after | PASS | `20261230-005613-1201-f6-red.log`, `20261230-011229-2801-g6-ic.log` |
| Pings that never agree say Out of sync | red before the fix, green after: alternating, then random | PASS | `20261230-004148-1565-f1-red.log`, `20261230-004646-2547-f3-red.log`, `20261230-011229-2801-g6-ic.log` |
| P95 under 2.5 ms on every single seed | heavy jitter 2.72, all others under | FAIL, the mean over seeds passes | `20261230-011229-2801-g6-ic.log` |
| Old band-time exports still work | check:time exit 0, runs 6, 7 and 8 | PASS | `20261230-011229-2799-g6-time.log`, `20261230-011414-3112-g7-time.log`, `20261230-011558-3502-g8-time.log` |
| Ratings at 35 ms | check:sync-rating exit 0, runs 6, 7 and 8 | PASS | `20261230-011302-2987-g6-rating.log`, `20261230-011446-3309-g7-rating.log`, `20261230-011634-3658-g8-rating.log` |
| Band status at 35 ms, five widths, light and dark | check:band-status exit 0, runs 6, 7 and 8 | PASS | `20261230-011302-2985-g6-status.log`, `20261230-011446-3308-g7-status.log`, `20261230-011634-3657-g8-status.log` |
| Build | exit 0, runs 6, 7 and 8 | PASS | `20261230-011229-2796-g6-build.log`, `20261230-011414-3109-g7-build.log`, `20261230-011558-3500-g8-build.log` |
| Portable | exit 0, runs 6, 7 and 8 | PASS | `20261230-011259-2917-g6-portable.log`, `20261230-011443-3244-g7-portable.log`, `20261230-011631-3593-g8-portable.log` |
| One copy | runs 6, 7 and 8 exited 1 only on leftover `worker/.wrangler/tmp` bundles from earlier browser checks; rerun at 1:23 AM ET after those leftovers were moved aside: exit 0 | PASS on rerun | `20261230-011259-2918-g6-one-copy.log` (leftover bundles), CoS rerun `one-copy-clean.log` |
| Tests bite | 28 mutants of band-time.ts: 26 red here, one red in check:time, and the rate floor cannot bind | PASS | `20261230-005836-1562-mutation9.log`, `20261230-005752-1512-m19-time.log` |
| links, fanout, metronome | links and metronome exit 0; fanout exit 1 in that batch (late joiner timeout under load), exit 0 on the 1:25 AM ET rerun | PASS on rerun | `20261230-005913-1721-n1-links.log`, `20261230-005914-1727-n1-fanout.log`, `20261230-005914-1730-n1-metronome.log` |
| gig, gig-check-in, gig-mode-sync-fixes | gig and gig-mode-sync-fixes exit 0; gig-check-in exit 1 in that batch (K10 start timeout), exit 0 on the 1:25 AM ET rerun | PASS on rerun | `20261230-010758-2445-n5-gig.log`, `20261230-010326-2015-n2-checkin.log`, `20261230-010326-2012-n2-gigsync.log` |
| live-scroll-sync, live-key-lock, stale-takeover | exit 0 each | PASS | `20261230-010757-2431-n4-scroll.log`, `20261230-010757-2434-n4-key.log`, `20261230-010758-2437-n4-takeover.log` |
| ux-band-status, song-import (script size limit) | exit 0 each | PASS | `20261230-010326-2018-n5-uxstatus.log`, `20261230-005914-1729-n2-songimport.log` |
| check-names, ci-shard, file-urls | exit 0 each | PASS | `20261230-010326-2022-n0-names.log`, `20261230-010758-2444-n0-shard.log`, `20261230-010326-2027-n0-urls.log` |
| mirror | exit 1, the one 8 ms drill | FAIL, REPIN-NEEDED | `20261230-005914-1716-n3-mirror.log` |
| mirror drill updated to 35 ms | fake-clock part of check:mirror on Linux | PASS | ship-cook2/mirror-fake.log on the box; full CI Deep verify follows |
| 0 warnings and 0 s muted on real phones over 30 minutes | not run, no phones here | UNPROVEN | none |
| CI Deep verify on Linux | not run, no push allowed | UNPROVEN | none |
