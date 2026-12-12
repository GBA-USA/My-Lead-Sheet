## HANDOFF
GOAL: check:lyric-edit stops failing at L1 (:861, swipe "0 -> 0") and L13 (:2214, "Phone A had 1 versions, want 2").
DECIDED: Test fix, two causes. L1 reads scrollTop once right after touchSwipe (:325-347). L13's triggerSync (:530-542) exits when leadSheetsBackupV2.at is set, true after the first sync, so later calls wait only settle(400). Opus high.
REJECTED: Touching the app's chord hold (fixed Dec 8, a605052); L22 or L23; a longer settle.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (aa362cf, Dec 12): C:\Users\guard\cooks\briefs\plans\2026-12-12-flaky-checks-plan.md; red on 6a1d09b, 4fe1724, ad21dc4 (Dec 11; first move heard 118 ms after start), 1237ec0 (L13); artifacts logs-shard-4 of runs 48711814874, 48926490400.
NEEDS TERRY: none
Ruled out: re-pinning L22 or L23; a wait that only adds time.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (test code only).

# flaky-lyric-edit report (2026-12-12, laptop cook, Opus 5.5)

Branch `cook/flaky-lyric-edit`, base `origin/mls-int-20261113` 56e0800. The fix is commit 19dc253, which changes
only `scripts/check-lyric-edit.ts` (+20/-4). This folder holds the paperwork. Nothing was pushed.

## What failed, and why

- **L1** read the sheet's `scrollTop` once, straight after `touchSwipe` and its `settle(180)`. On a loaded CI runner
  the page heard the first move late (118 ms after the start on ad21dc4), and Chrome applied the scroll frames
  after that read, so L1 saw `0 -> 0`.
- **L13**: `triggerSync` left its wait loop as soon as `leadSheetsBackupV2.at` was non-null. `src/backup.ts:431`
  stamps `at` at the end of every clean sync, so after a site's first sync `at` is always set, and every later
  call waited only `settle(400)`. On a slow runner Phone A's version sync (:2213) had not landed when Phone B
  pulled, so B (or A, after the cross-sync) held 1 version instead of 2.

## The fix (19dc253)

- `scrollTopAfterSwipe(site, before, waitMs = 3000)` polls `scrollTop` every 50 ms until it passes `before`, or
  returns the last value after 3 s. L1 calls it in place of the single read. The assert
  `afterScroll > beforeScroll` and its message did not change.
- `triggerSync` reads `at` and fires `visibilitychange` in the same evaluate, so no sync can stamp `at` between the
  two. It then waits, up to 15 s, for `at` to be non-null and different from that value. That works because
  `App.tsx:118` `onShow` runs a full `runBackup()`, not `onlyIfChanged`. `at` moves only when a sync ends with
  nothing pending (`backup.ts:429-431`), so a moved `at` proves a clean sync that read the rows written before the
  call. `settle(400)` is unchanged.
- I did not touch L22, L23, L24, `src/` or any shared helper.

## Evidence

All runs were on this Windows laptop with Edge as `CHROME`. The box and CI use Chrome on Linux.

- `npm run build`: exit=0.
- `npm run check:lyric-edit`: 9 runs at 19dc253, one alone and then 8 one after another, all exit=0. Each log has
  `ok   L1 opens where tapped`, `ok   L13 an older build's write` and 0 FAIL lines. Each run takes about 2 min 15 s.
- `npm run check:backup`: exit=0 after the 8 runs.
- Timing probe (`make-probe.mjs timing`, an untracked instrumented copy, deleted after the run): all 10
  `triggerSync` calls in L12 and L13 found `at` already set 0 to 10 ms in, so the old loop would have left at once.
  The new wait held 151 to 170 ms, until the call's own sync stamped a new `at`. L1's swipe scrolled 0 -> 36 on the
  first poll.
- Failure probe (`make-probe.mjs fail`): a 0 px swipe in L1 fails after 3041 ms with the old message
  (`did not scroll the sheet (0 -> 0; page heard no touchmove)`). Phone A offline before L13's version sync gives
  two 15 s `TIMEOUT`s, then the old `Phone A had 1 versions, want 2`. L14 also fails in that run, because the
  mutation leaves Phone A offline.
- Red before: neither case went red on this laptop. Syncs land in about 160 ms here, inside the old `settle(400)`,
  and the swipe scrolls on the first read. As the brief allows, the red CI runs in SOURCE serve as the red before,
  and the PR's CI Deep verify is the outside proof.
- REAL-RACE: none seen. No run heard a swipe on time and still scrolled 0.

## DEVIATIONS

- The brief's first line asks to load `pstack:poteto-mode`. The Skill tool refused it (disable-model-invocation:
  only the user can start it), so I worked the brief directly.
- `triggerSync`'s `waitMs` went from 6000 to 15000. The DECIDED fix asks for "bounded 15 s", but the "nothing
  weakened" row says no timeout ceiling changes. I followed the decided fix. The bound gates no assert: both loops
  fall through silently when it runs out, and the old 6 s only ever covered a site's first sync. ASSERT-DIFF.txt
  covers this in its "reading" section.
- The SOURCE plan path (`C:\Users\guard\...`) does not exist on this laptop, so I worked from the HANDOFF text.

## QUESTIONS

None. No REAL-RACE and no REPIN-NEEDED.

## Evidence table

| Objective | Proof | Result |
|---|---|---|
| flake gone | `npm run check:lyric-edit` 8 runs one after another at 19dc253 (plus 1 earlier) | PASS: 8 of 8 exit=0, L1 and L13 ok in each (logs/*-lyric-run1..8.log) |
| nothing weakened | `git diff origin/mls-int-20261113 19dc253 -- scripts/check-lyric-edit.ts` | PASS: no assert text, expected value or cap changed; triggerSync bound 6 s -> 15 s per the decided fix, noted (ASSERT-DIFF.txt) |
| neighbours | `npm run check:backup` | PASS: exit=0 (logs/20261212-124257-166264-backup.log) |
| failure paths kept | make-probe.mjs fail | PASS: L1 `0 -> 0` and L13 `had 1 versions, want 2` still fail with their old messages (logs/*-probe-fail.log) |
| build | `npm run build` | PASS: exit=0 |
