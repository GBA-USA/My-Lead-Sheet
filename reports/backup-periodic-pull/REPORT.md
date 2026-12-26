# backup-periodic-pull

A phone with Groovist open, visible, signed in and idle now pulls another device's songs and edits on the next 60 s tick. No reload or tab switch is needed.

Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_backup-periodic-pull_20261226-134032/tool-logs/` (`tool-logs/` below).

## Change

- `src/App.tsx:118`: the backup timer calls `runBackup(document.visibilityState !== "visible")`. Visible is a full sync; hidden is still `runBackup(true)`. One line changed, line count the same.
- `src/backup.ts` and `worker/` are untouched, so `onlyIfChanged`, the hide and pagehide flush, and the signed-out and session-ended guards are as they were.
- New `check:backup-periodic-pull` (6 cases). Case 1 waits for the app's own 60 s timer. The later cases fire the page's one-minute timer by hand.

## Red, green, mutants

- **Red:** the check on the old timer line, exit 1. Only the two pull cases fail; the four guard cases pass (`tool-logs/20261226-135149-146536-red-base.log`). After that run the check changed only in its wait limits and timeout message. Mutant M1 is the old line under the committed check, and it fails the same two cases.
- **Green:** 157d0936, exit 0, 6 cases (`tool-logs/20261226-142300-147340-final-check-backup-periodic-pull.log`).
- **Mutants:** `reports/backup-periodic-pull/mutate.mjs`, 7 of 7 killed, each by its named case (`tool-logs/20261226-140153-146842-mutants.log`).

## Failures on the way, all in the check

- First drafts counted requests as they reached the mock, so a slow request could be counted in the next step. The check now waits until the page has every answer.
- One of three early runs on the fix failed in setup: "timed out waiting for the app" after 8 s (`tool-logs/20261226-135707-146659-green-3.log`). A startup loop hit it again with the page on "Checking…" while the script's own event loop stalled for up to 2 s; the CPU read 72% just after (`tool-logs/20261226-135801-146709-startup-loop.log`). Setup waits are now 30 s, and the loop then passed 25 of 25 (`tool-logs/20261226-135914-146741-startup-loop2.log`).

## Worth knowing

- **Second request after a pull:** when a pull changes the library, the app syncs once more 0.8 s later (`useShareFollow`, `src/share-sync.ts:485`). Coming back to the tab already does this. So a tick is one request, or two when it brought a library change, against a limit of 60 a minute.
- **Offline wording:** an open, idle phone with no signal should now show "Not backed up · can't reach the server" in the account sheet and Settings within a minute. Before, that waited for a change or a tab switch. Read from the code (`src/account.tsx:440`), not tested.
- **Stale comment:** the comment on `syncBackup` in `src/backup.ts` still says an idle open app costs no requests. That is now true only while hidden. The file is outside this brief, so I left it.
- **Not run:** the full `npm run verify` (Linux CI runs it) and any test on a real phone. package.json has no lint script.
- **Skill not loaded:** the harness refused `pstack:poteto-mode` (user invocation only), so this work followed the brief without it.

## Files changed vs origin/mls-int-20261113

`src/App.tsx` (1 line), `package.json` (1 line), `scripts/check-backup-periodic-pull.ts` (new), `reports/backup-periodic-pull/` (REPORT.md, FIX-PROOF.txt, mutate.mjs).

## Evidence

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| new check bites | exit 1 on the old timer line, exit 0 at 157d0936; 7 of 7 mutants killed | PASS | tool-logs/20261226-135149-146536-red-base.log; tool-logs/20261226-142300-147340-final-check-backup-periodic-pull.log; tool-logs/20261226-140153-146842-mutants.log |
| idle open device pulls | case (a): new song on the app's own 60 s tick, same page, no visibility event; an edit on the next tick | PASS | tool-logs/20261226-142300-147340-final-check-backup-periodic-pull.log |
| no polling hidden, signed out, ended | case (b): 0 requests in each state | PASS | same log |
| hide and pagehide flush kept | case (c): one keepalive request with a change, 0 without; M6 and M7 killed | PASS | same log; tool-logs/20261226-140153-146842-mutants.log |
| check:backup | exit 0 | PASS | tool-logs/20261226-142437-147511-final-check-backup.log |
| check:backup-on-hide | exit 0, 8 cases | PASS | tool-logs/20261226-142505-147681-final-check-backup-on-hide.log |
| check:move-songs | exit 0, 16 cases | PASS | tool-logs/20261226-142535-147756-final-check-move-songs.log |
| check:my-songs-per-account | exit 0 | PASS | tool-logs/20261226-143019-147976-final-check-my-songs-per-account.log |
| check:one-copy | exit 0 | PASS | tool-logs/20261226-143110-148034-final-check-one-copy.log |
| build | exit 0 | PASS | tool-logs/20261226-142241-147297-final-build.log |
