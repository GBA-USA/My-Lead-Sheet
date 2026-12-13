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
EDGE-CASES: EC-149, ready to paste from reports/flaky-lyric-edit/EDGE-CASES-row.md (self-check fix pass 1). The jail blocks writing cooks/EDGE-CASES.md.

# flaky-lyric-edit report (2026-12-12, laptop cook, Opus 5.5)

Branch `cook/flaky-lyric-edit`, merge-base 56e0800. `origin/mls-int-20261113` is now a289035 (PR #223, key menu).
That PR does not touch `scripts/check-lyric-edit.ts`, and `git merge-tree` with it is clean. The fix is in two
commits, both test code only and both in `scripts/check-lyric-edit.ts`: 19dc253 and e3cc81e (which keeps the old
6 s ceiling). Nothing was pushed.

## What failed, and why

- **L1** read the sheet's `scrollTop` once, straight after `touchSwipe` and its `settle(180)`. On a loaded CI runner
  the page heard the first move late (118 ms after the start on ad21dc4), and Chrome applied the scroll frames
  after that read: `0 -> 0`.
- **L13**: `triggerSync` left its wait loop as soon as `leadSheetsBackupV2.at` was non-null. `src/backup.ts:431`
  stamps `at` at the end of every clean sync, so after a site's first sync every later call waited only
  `settle(400)`. Phone B's merge sync needs 2 rounds. Once those took more than 400 ms, Phone A's last sync pulled a
  server without B's merge, so A ended with 1 version.

## The fix

- `scrollTopAfterSwipe(site, before, waitMs = 3000)` polls `scrollTop` every 50 ms until it passes `before`, or
  returns the last value after 3 s. L1 uses it for its one read. The assert `afterScroll > beforeScroll` and its
  message did not change.
- `triggerSync(site, waitMs = 6000, movedMs = 15000)` reads `at` and fires `visibilitychange` in the same evaluate.
  It then waits for `at` to be non-null and different from that value:
  - first sync (`at` was null): up to the unchanged `waitMs = 6000`, as before;
  - later sync: up to `movedMs = 15000`, the bound the brief decided.

  `App.tsx:118` `onShow` runs a full `runBackup()`, and `at` moves only when a sync ends with nothing pending
  (`backup.ts:429-431`). So a moved `at` means a clean sync landed. `settle(400)` is unchanged.
- I did not touch L22, L23, L24, `src/` or any shared helper.

## Evidence

All local runs used Edge as `CHROME` on this Windows laptop. CI uses Chrome on Linux.

- Red before (CI, from the SOURCE artifacts, downloaded read-only to a temp folder):
  - run 48711814874 (ad21dc4) logs-shard-4 `lyric-edit.log:5`: `FAIL L1 opens where tapped: a 30 px vertical swipe did not scroll the sheet (0 -> 0; page heard the first move 118 ms after the start)`
  - run 48926490400 (1237ec0) logs-shard-4 `lyric-edit.log:25`: `FAIL L13 an older build's write: Phone A had 1 versions, want 2 (["My version"])`
- Red before → green after on this box, for L13. The probe `make-probe.mjs` makes an untracked copy of the check
  and deletes it afterwards. It adds 400 ms network latency to both phones for L13 only:
  - base 56e0800: exit=1, `FAIL L13 ... Phone A had 1 versions, want 2` (logs/*-probe-lat400-base.log).
  - head: L13 ok in both runs. B's merge sync took 946–949 ms; the old loop would have exited at 0–3 ms
    (`oldExitAt`) and settled 400 ms (logs/*-probe-lat400-head*.log).
- L1 never went red here, even with a 20x CPU throttle on the swipe (stress runs on base and head: L1 ok). Its red
  before is the CI run above, as the brief allows.
- Green at e3cc81e: `npm run build` exit=0. `npm run check:lyric-edit` 8 runs one after another, all exit=0, each
  with L1 ok, L13 ok and 0 FAIL. `npm run check:backup` exit=0. Before that, 19dc253 also passed 9 of 9.
- The failure paths keep their old messages (probe `fail`, logs/*-probe-fail*.log):
  - a 0 px swipe: `FAIL L1 ... did not scroll the sheet (0 -> 0; page heard no touchmove)` after a 3041 ms poll.
  - Phone A offline before its version sync: two 15 s `TIMEOUT`s, then `FAIL L13 ... Phone A had 1 versions, want 2`.
  - L14 also fails in that run, because the mutation leaves Phone A offline.
- REAL-RACE: none. No run heard a swipe on time and then scrolled 0.

## DEVIATIONS

- The brief's first line asks to load `pstack:poteto-mode`. The Skill tool refused it (disable-model-invocation:
  only the user can start it), so I worked the brief directly.
- The SOURCE plan path (`C:\Users\guard\...`) does not exist on this laptop. I worked from the brief and the CI
  artifacts.
- 19dc253 first raised `triggerSync`'s `waitMs` from 6000 to 15000. That clashed with "no timeout ceiling changed".
  e3cc81e restores `waitMs = 6000` for the first sync, and the 15 s bound now covers only the new wait.

## QUESTIONS

1. A second L13 failure path exists, found under 1000 ms emulated latency. It is not a REAL-RACE, and I left it
   unfixed because the brief allows one fix round and no retries.
   - What happens: Phone B's app starts its own sync (from mount, or `setAccount` → `runBackup()` at
     `App.tsx:131`, landing late under latency). The test then writes B's chartless version and fires
     `visibilitychange` while that sync is still in flight. `syncBackup` returns the running sync
     (`src/backup.ts:448`), and that sync started before the write.
   - Result: the write is left pending, `at` never moves, and nothing else syncs B. The new wait times out at
     15 s, and L13 fails with its old message (logs/*-probe-stress-fetch.log, fetch log:
     B `541906 sent=0 rows=1 rev=5`, then no B call after its write).
   - Base fails the same case at that latency too.
   - Why it is not an app race: real edits also wait for the next trigger (the 60 s interval), so the app only
     promises an eventual sync.
   - A test-side fix would be to fire `visibilitychange` again once the coalesced sync ends without moving `at`.
     That is a re-trigger, which the brief's rules may count as a retry, so it needs a decision.
   - I did not see this path at 400 ms latency or in any of the 17 plain runs.
2. Once, in a 400 ms probe run on head, L12 (not in this brief) typed "old " one word early on Phone A:
   `Phone B My version showed "Paper boats on old a silver tide"`. That happened before any latency was applied.
   The rerun passed, and so did all 17 plain runs (19dc253 and e3cc81e). It looks like a tap-position flake,
   unrelated to `triggerSync`. Logged here, not chased.

## Self-check fix pass 1 (paperwork)

The self-check at 3e680c9 failed on one P2 of CLASS=paperwork. The flake fix added no EDGE-CASES row. Code was
judged clean (the judge's own 400 ms L13 probe was green at head), so this pass changes only files under reports/.

- Case first: `reports/flaky-lyric-edit/proof/edge-row.mjs` checks for the row file, one row, all 5 columns, the
  next free id (EDGE-CASES.md plus every pending reports/*/EDGE-CASES-row.md), the CI runs and tests it must name,
  the HANDOFF line, and this report carrying the row byte for byte. At 3e680c9 it exits 1 with 13 FAIL.
- Fix: `EDGE-CASES-row.md` with EC-149. EDGE-CASES.md ends at EC-142, and pending row files claim up to EC-148
  (hold-setlists-rows). cooks/EDGE-CASES.md is outside the write jail, so the CoS pastes the row.
- Nits left as they are. The residual 1000 ms L13 path is still QUESTIONS 1 and needs a CoS call on re-triggering.
  The 15 s `movedMs` bound only adds wait time when a sync can't end clean, and the unchanged asserts still decide.
  The committed run logs are the evidence FIX-PROOF.txt cites, so removing them would leave its lines pointing
  at nothing. The one L12 early-word run stays unchased (QUESTIONS 2).

The row:

| EC-149 | A check's "sync done" wait must wait for leadSheetsBackupV2.at to move off its pre-call value, not for `at` to be set. After a phone's first clean sync, `at` is always set (src/backup.ts:431), so triggerSync's old `at != null` exit returned at once (0-3 ms) and a later assert read a server that did not have the other phone's merge yet. Also, on a loaded runner a swipe's scroll can land after touchend, so poll scrollTop (up to 3 s) instead of reading it once. Still open: under about 1000 ms latency a write made while the phone's own sync is in flight is coalesced into that sync (src/backup.ts:448), `at` never moves, and the wait runs out at 15 s (REPORT QUESTIONS 1, needs a CoS call). | flaky-lyric-edit cook (19dc253 + e3cc81e, Dec 12 2026). CI run 48926490400 logs-shard-4 lyric-edit.log:25 "FAIL L13 an older build's write: Phone A had 1 versions, want 2" and CI run 48711814874 logs-shard-4 lyric-edit.log:5 "FAIL L1 ... (0 -> 0 ...)". With 400 ms latency on both phones (make-probe.mjs stress), L13 is red on base 56e0800 and green on head 3e680c9, where B's merge sync lands 946-961 ms after the call. | check:lyric-edit L13: triggerSync waits up to 15 s for `at` to move (6 s kept for a first sync), and the unchanged assert "Phone A had N versions, want 2" decides. check:lyric-edit L1: scrollTopAfterSwipe polls up to 3 s, and the unchanged `afterScroll > beforeScroll` assert decides. | Any cook that changes src/backup.ts `at` stamping, syncBackup coalescing or `running`, or scripts/check-lyric-edit.ts triggerSync or touchSwipe, or that writes a "wait for sync" or "read scroll after swipe" helper in another check. |

## Evidence table

| Objective | Proof | Result |
|---|---|---|
| red before | CI SOURCE runs 48711814874 / 48926490400 logs-shard-4; probe lat400 on base 56e0800 | RED: L1 `0 -> 0` and L13 `had 1 versions, want 2` (CI); L13 same message on base here |
| flake gone | `npm run check:lyric-edit` 8 runs one after another at e3cc81e | PASS: 8 of 8 exit=0, L1 and L13 ok in each (logs/*-lyric-e3cc-run1..8.log) |
| nothing weakened | `git diff origin/mls-int-20261113 e3cc81e -- scripts/check-lyric-edit.ts` | PASS: no assert text, expected value, cap or timeout ceiling changed; `waitMs = 6000` kept (ASSERT-DIFF.txt) |
| neighbours | `npm run check:backup` at e3cc81e | PASS: exit=0 (logs/*-backup-e3cc.log) |
| failure paths kept | probe `fail` | PASS: L1 and L13 still fail with their old messages (logs/*-probe-fail*.log) |
| build | `npm run build` at e3cc81e | PASS: exit=0 (logs/*-build-e3cc81e.log) |
| EDGE-CASES row (fix pass 1) | `node reports/flaky-lyric-edit/proof/edge-row.mjs .` | RED at 3e680c9: exit=1, 13 FAIL (logs/*-edge-row-red-3e680c9.log); green after: see FIX-PROOF.txt |
