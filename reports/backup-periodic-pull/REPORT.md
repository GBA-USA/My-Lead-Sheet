# backup-periodic-pull

A phone with Groovist open, visible, signed in and idle now pulls another device's songs and edits on the next 60 s tick. No reload or tab switch is needed.

Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_backup-periodic-pull_20261226-134032/tool-logs/` (`tool-logs/` below).

## Fix round on f0bb70ec: the missing test

**P2 CLASS=state-machine, a visible tick that cannot reach the server has no test: FIXED** in ae254f18, proved by `check:backup-periodic-pull`. This round changed no product code.

- **Two new cases:** no signal (Chrome set offline) and a server that answers 503. In each, an idle visible tick changes the Settings line from "Backed up" to the failure words and leaves the library as it was. Once the server is back, the other device saves, and the next tick pulls that song and shows "Backed up" again. No reload or tab switch.
- **Not red at the failed head:** the brief asks for a case that fails there first. Both new cases pass on f0bb70ec's `src/`, because the product already worked and only the test was missing (`20261226-194054-162262-new-case-on-head.log`).
- **Red on the old behavior:** with the old timer line (M1) both new cases fail (`20261226-194320-162328-mutant-M1.log`).
- **Red on two new breaks:** M8 hides a failed sync from the status line (`20261226-194320-162330-mutant-M8.log`). M9 treats any failed sync as a sign-out (`20261226-195335-162453-mutant-M9.log`). Both new cases fail under each.
- **Green:** exit 0, 8 of 8 at ae254f18 (`20261226-195558-162534-check-at-commit.log`). `npm run build` exit 0 (`20261226-194320-162331-build.log`).
- **Discarded mutant:** the first M9 never cleared the running sync, which froze the page and hung the run, so it was stopped and replaced. Its log is empty.
- **Not rerun:** M2 to M7 and every other check. The full suite runs at the merge gate.
- **Guard level:** a check, not a structure or type change, because there was no wrong state in the code to remove.
- **Left alone:** the P3 nits, as told. The Song timing overwrite (`src/song-data-editor.tsx:85`) needs its own cook: this PR makes it easier to hit.

Logs for this section are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-backup-periodic-pull-fix_20261226-193936/tool-logs/`.

## Change

- `src/App.tsx:118`: the backup timer calls `runBackup(document.visibilityState !== "visible")`. Visible is a full sync; hidden is still `runBackup(true)`. One line changed, line count the same.
- `src/backup.ts` and `worker/` are untouched, so `onlyIfChanged`, the hide and pagehide flush, and the signed-out and session-ended guards are as they were.
- New `check:backup-periodic-pull` (6 cases, 8 since the fix round). Case 1 waits for the app's own 60 s timer. The later cases fire the page's one-minute timer by hand.

## Red, green, mutants

- **Red:** the committed check with `src/App.tsx` from cd0c2e27 (`src/` and `worker/` identical to the base), exit 1. Only the two pull cases fail; the four guard cases pass (`tool-logs/20261226-143214-148133-red-base-committed-check.log`).
- **Green:** 157d0936, exit 0, 6 cases (`tool-logs/20261226-142300-147340-final-check-backup-periodic-pull.log`).
- **Mutants:** `reports/backup-periodic-pull/mutate.mjs`, 7 of 7 killed, each by its named case (`tool-logs/20261226-140153-146842-mutants.log`).

## Failures on the way, all in the check

- First drafts counted requests as they reached the mock, so a slow request could be counted in the next step. The check now waits until the page has every answer.
- One of three early runs on the fix failed in setup: "timed out waiting for the app" after 8 s (`tool-logs/20261226-135707-146659-green-3.log`). A startup loop hit it again with the page on "Checking…" while the script's own event loop stalled for up to 2 s; the CPU read 72% just after (`tool-logs/20261226-135801-146709-startup-loop.log`). Setup waits are now 30 s, and the loop then passed 25 of 25 (`tool-logs/20261226-135914-146741-startup-loop2.log`).

## One red rerun of check:backup-on-hide: a race already on the base

All named checks passed at 157d0936. In a second full round at a19b7057 (reports only added) `check:backup-on-hide` failed once, in "offline", on a run that took about 2 minutes instead of 30 s (`tool-logs/20261226-143953-148636-turn2-check-backup-on-hide.log`). The other named checks passed again.

- **Cause:** when the network comes back, the browser's `online` event makes `useShareFollow` sync (`src/share-sync.ts:499`). On a slow machine that sync carries the saved change before the check starts counting, so the next visible sync has nothing left to send.
- **Proof:** a scratch copy of the check with a 1 s pause at that point gives the same failure on the base `src/App.tsx`, with 0 timer ticks (`tool-logs/20261226-144700-149220-onhide-base-pause.log`).
- **At the head:** the real check then passed 3 of 3 (`tool-logs/20261226-144822-149380-onhide-head-1.log`, `-144850-149566-onhide-head-2.log`, `-144921-149712-onhide-head-3.log`).
- **Not fixed:** `scripts/check-backup-on-hide.ts` is outside this brief. Reading `back` before the network returns would fix it.
- **New exposure:** if that check runs past 60 s, a visible tick can now add an empty request to its counts. Not seen.

## CI Deep verify at d00398d6: not caused by this change

Deep verify ran twice on this commit and failed on different checks, then passed on one rerun of the failed shard. Nothing was edited in answer: neither failure comes from this change, and the checks are outside this brief. No reproducing case was added, because there is no fault in the owned files to reproduce.

| Run | Red | Verdict |
|---|---|---|
| 52001238030 | check:settings-panel P8 | Known flake: same case and message on cook/band-invite-sheet (51938175801) and cook/band-page-setlists (51779353629, 51776024461). `update-now` and `mirror` passed in this run. |
| 52004793187 | check:mirror case 4, "timed out waiting for Ben's hello" | Known flake: same case and message on the base branch mls-int-20261113 (51874436476) and two cooks (51913677282, 51800399321). The check never loads `src/App.tsx`. |
| 52004793187 | check:update-now U5, U8 | The new timer had not fired yet (below). `settings-panel` passed in this run. |

- **update-now U5** ("Bo's page to reload, not within 15 s"): the check took 182 s. Its passing cases took 147.9 s and U5's wait 15 s, so at most 19.1 s is left for all setup. The cases before U5 took 29.7 s. Bo's page was therefore at most 48.8 s old at the tap, and the timer first fires at 60 s. The reload path (`src/app-build.ts`) also never touches backup, and `public/sw.js` ignores `/api/`.
- **update-now U8** needs Bo already updated, so it most likely fails because U5 did.
- **Root cause of U5: not found.** No other run is confirmed to have failed on U5. Five December runs on other branches have `update-now` red, but their logs have expired. It passed at this head in run 52001238030 and on this laptop.
- **On this laptop, under heavy load from other jobs:** `update-now` exit 0 at the head. `mirror` is red at the head (cases 1, 2, 10) and on the untouched base (1, 2, 3, 10 and t739u); case 4 passed in both.
- **Did not work:** `update-now` in a scratch copy with a faster timer, meant to stress U5, failed twice in setup before any case ran. It proves nothing either way.
- **Rerun:** the failed shard of run 52004793187 was rerun once (attempt 2) with no code change. `update-now` and `mirror` exit 0, and the merged report says "build and all 201 checks passed in 7 shards". The other six shards kept their attempt 1 results.

Logs for this section are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_backup-periodic-pull_20261226-160216/`: `ci/` for the CI logs; `tool-logs/20261226-161141-153842-update-now-1.log`, `-161748-154204-mirror-1.log`, `-163456-155316-mirror-base.log`, `-162622-154793-update-now-fast-tick.log`, `-165721-156499-update-now-tick3s.log`.

### Named checks rerun at 5d6555cc

Only this report changed since d00398d6. The first round ran with the CPU at or near 100% from other jobs.

- **Exit 0 first time:** build, check:backup-periodic-pull, check:backup, check:my-songs-per-account, check:one-copy.
- **check:backup-on-hide:** exit 1 in "offline", then exit 0 on the one rerun at 49% CPU. The saved change had already gone out before the page was shown again. While hidden, the timer does what it did on the base, so this is the race described above.
- **check:move-songs:** exit 1 in "ask on screen" (no sign-in wall within 15 s of a fresh, signed-out page), then exit 0 with 16 of 16 on the one rerun. The timer first fires at 60 s.

## Worth knowing

- **Second request after a pull:** when a pull changes the library, the app syncs once more 0.8 s later (`useShareFollow`, `src/share-sync.ts:485`). Coming back to the tab already does this. So a tick is one request, or two when it brought a library change, against a limit of 60 a minute.
- **Offline wording:** an open, idle phone with no signal now shows "Not backed up · can't reach the server" in the account sheet and Settings within a minute. Before, that waited for a change or a tab switch. Tested in Settings since the fix round; the account sheet uses the same `backupLine`.
- **Stale comment:** the comment on `syncBackup` in `src/backup.ts` still says an idle open app costs no requests. That is now true only while hidden. The file is outside this brief, so I left it.
- **Not run:** the full `npm run verify` (Linux CI runs it) and any test on a real phone. package.json has no lint script.
- **Skill not loaded:** the harness refused `pstack:poteto-mode` (user invocation only), so this work followed the brief without it.

## Files changed vs origin/mls-int-20261113

`src/App.tsx` (1 line), `package.json` (1 line), `scripts/check-backup-periodic-pull.ts` (new), `reports/backup-periodic-pull/` (REPORT.md, FIX-PROOF.txt, mutate.mjs).

## Evidence

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| new check bites | exit 1 on the old timer line, exit 0 at 157d0936; 7 of 7 mutants killed | PASS | tool-logs/20261226-143214-148133-red-base-committed-check.log; tool-logs/20261226-142300-147340-final-check-backup-periodic-pull.log; tool-logs/20261226-140153-146842-mutants.log |
| idle open device pulls | case (a): new song on the app's own 60 s tick, same page, no visibility event; an edit on the next tick | PASS | tool-logs/20261226-142300-147340-final-check-backup-periodic-pull.log |
| no polling hidden, signed out, ended | case (b): 0 requests in each state | PASS | same log |
| hide and pagehide flush kept | case (c): one keepalive request with a change, 0 without; M6 and M7 killed | PASS | same log; tool-logs/20261226-140153-146842-mutants.log |
| check:backup | exit 0 | PASS | tool-logs/20261226-142437-147511-final-check-backup.log |
| check:backup-on-hide | exit 0, 8 cases, 4 of 5 runs; the red one is the base race above | PASS | tool-logs/20261226-142505-147681-final-check-backup-on-hide.log; tool-logs/20261226-144921-149712-onhide-head-3.log |
| check:move-songs | exit 0, 16 cases | PASS | tool-logs/20261226-142535-147756-final-check-move-songs.log |
| check:my-songs-per-account | exit 0 | PASS | tool-logs/20261226-143019-147976-final-check-my-songs-per-account.log |
| check:one-copy | exit 0 | PASS | tool-logs/20261226-143110-148034-final-check-one-copy.log |
| build | exit 0 | PASS | tool-logs/20261226-142241-147297-final-build.log |
| CI failures explained | same signatures without this change (settings-panel, mirror); timer not yet fired (update-now) | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_backup-periodic-pull_20261226-160216/ci/ |
| tick that cannot reach the server | no signal and 503 cases pass at ae254f18; both red under M1, M8 and M9 | PASS | logs in the fix round section |
| cause of the update-now U5 failure | not found | UNPROVEN | C:/Users/guard/cooks/runs/My-Lead-Sheet_backup-periodic-pull_20261226-160216/ci/b/update-now.log |
| Deep verify green on this branch | run 52004793187 attempt 2 on d00398d6: all 201 checks passed; later commits change only this report | PASS | https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/52004793187 |
| named checks, this round | all seven exit 0; backup-on-hide and move-songs on their one rerun | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_backup-periodic-pull_20261226-160216/tool-logs/ (`retry-*` and `rerun-*`) |
