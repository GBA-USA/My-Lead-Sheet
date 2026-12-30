# key-control-findable: test race fix

## HANDOFF

GOAL: Fix likely test races in check:lyric-edit and check:a11y-bundle without changing product behavior.
DECIDED: Wait for the actual new document and stable dialog state; test files only.
REJECTED: Product changes, sleeps as a fix, retries, skips, wider timeouts, weaker or removed assertions, re-pinning.
DONE MEANS: Both changes committed, all 20 required check runs green, clean tree, report with EVIDENCE table.
SOURCE: PR #370 head 7817695b; Deep verify 52821902336, Dec 30, 2026; C:\Users\order\cooks\briefs\DIAG-key-control-testfix.md.
NEEDS TERRY: none
Ruled out: a page left over from before the navigation, as the cause of the CI failures. It was never seen in 24 loads.

Players see no change. Only two test files and the reports changed. The report on the key button itself is now `REPORT-feature.md` in this folder.

## What was wrong

The CI failures have one likely cause, a late reply from `/api/auth/config`. Delaying that reply by 700 ms on this laptop makes the old checks fail with CI's messages. I infer that CI's replies were late. Its logs do not record it.

- **Lyric editing, L22 and L4.** On a phone with no account, the app shows first and the sign-in wall replaces it. The wall offers its ways to sign in once `/api/auth/config` answers. The check waited a fixed 300 ms, saw no wall yet, skipped the sign-in and waited for a chart that could not come. That is why CI stopped at `?n=8`, one page before the sign-in finishes at `?n=9`. L4 was not reproduced by itself. It opens its songs through the same function.
- **Signing in on the second phone, L13.** The first throttled run here failed with "timed out waiting for the gear". `signInPassword` took the app that shows before the wall as the end of the launch. It is the same mistake in a second place, so both now share one wait, `LAUNCHED`, and the 20 runs started again.
- **Account focus trap.** The Account sheet adds an Add button when the same reply arrives. The check counted the controls before that.
- **New setlist would not close.** This followed from the focus trap failure, which left the Account sheet open. The next Escape closed the Account sheet, and New setlist stayed open.

I found no product bug.

## What changed

- `openHash` returns only when the page with the new `?n=` has loaded. A page that never changes fails with its own message.
- `seedAndOpen` and `signInPassword` wait for the app or the sign-in wall, whichever this phone ends on. The fixed 300 ms wait is gone.
- The password sign-in waits for its button before it taps.
- Keys go to the Account sheet and New setlist only when the dialog is on top, holds focus, has no request out and has kept the same controls for 300 ms.
- New setlist gets one Escape, then the check waits for it to be gone.
- The focus trap case closes its own dialogs when it fails, so one failure does not cause a second.
- `CHECK_CPU_THROTTLE=4` slows the page 4 times and prints the rate. Without it nothing is slowed.

No assertion, screen width or existing time limit changed. `openHash` has its own 8 second limit, the same as the wait that followed it.

## Notes for the reviewer

- The throttle code is in both test files because the brief limits it to those two.
- L12 still loads four pages without `openHash`, near "Phone B". They were outside this brief and did not fail here.
- `context/INDEX.md` is not in the repo. I read the copy in `cooks/context`.
- `prove.mjs` runs short copies of the old and new checks with one fault each. `run20.mjs` makes the 20 runs. `nav-probe.ts` measured the page loads.
- pstack skills loaded: poteto-mode, the bug-fix playbook, unslop, and the principles fix-root-causes, prove-it-works, laziness-protocol and test-behavior-not-implementation. No subagents were used.
- Legal checklist: does not apply. Nothing was pushed, merged or deployed.

## EVIDENCE

Logs are in `cooks/runs/my-lead-sheet_key-control-findable-testfix_20261230-161946/tool-logs/`.

| Objective | Proof | Result | Log path |
|---|---|---|---|
| Lyric navigation | `reports/key-control-testfix/results.json`: 10 check:lyric-edit runs on `ee2708ad`, 5 normal and 5 at 4x, all exit 0 | PASS | 20261230-164120-2150-run20.log, run20-b/lyric-edit-*.log |
| Dialog stability | `reports/key-control-testfix/results.json`: 10 check:a11y-bundle runs on `ee2708ad`, 5 normal and 5 at 4x, all exit 0 | PASS | 20261230-164120-2150-run20.log, run20-b/a11y-bundle-*.log |
| Old checks fail as CI did, new ones pass, real faults still fail | `prove.mjs`, exit codes and messages in FIX-PROOF.txt | PASS | 20261230-162456-1498-prove.log, 20261230-163025-1821-prove-lyric2.log, 20261230-164034-2106-prove-l13b.log, 20261230-174737-2719-prove-final.log |
| Test-only diff | `git diff --stat 7817695b..HEAD`: the two test files, `reports/key-control-testfix/` and `reports/key-control-findable/` | PASS | none, run the command |
