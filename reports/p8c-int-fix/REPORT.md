## HANDOFF
- GOAL: Find and fix why check:setlist-guest-phone P8c fails on the merged integration tip.
- DECIDED: The app is right and P8c's setup was wrong. The fix is in the check only. No file in `src/` changed.
- REJECTED: Weakening P8c, retries, sleeps, wider timeouts. Also rejected: accepting either path in P8c, because it would then pass without ever testing the held answer.
- DONE MEANS: Root cause and fix committed, named checks green, this report and its evidence table.
- SOURCE: CI runs 53180925409 and 53180928906, base 7bf08c33, `reports/p8c-int-fix/proof/`.
- NEEDS TERRY: none.
- NEXT: The finisher pushes cook/p8c-int-fix and opens the PR into mls-int-20261113. PR #377 and PR #381 need the new tip to clear their P8c failure.

EVIDENCE

| objective | proof | PASS/FAIL/UNPROVEN | log path |
|---|---|---|---|
| Reproduce the CI failure on 7bf08c33 | proof/quick-answer.mjs: P8c fails 2 of 6 with the CI message, exit 1 | PASS | tool-logs/p8c-before.log |
| Explain it | proof/trace.mjs: the closing page heard the end 8 of 8 times as the case stood, 0 of 8 with the wait | PASS | tool-logs/*p8c-trace-2.log |
| Fix holds on the same repro | P8c passes 12 of 12, exit 0 | PASS | tool-logs/*p8c-after-quick.log |
| P8c still goes red when the behavior breaks | proof/mutants.mjs: M1 to M4 caught | PASS | tool-logs/*p8c-mutants-2.log, *p8c-mutant-M4.log |
| check:setlist-guest-phone, full | final run, exit 0, P8 and P8b to P8i all ok | PASS | tool-logs/*final-setlist-guest-phone.log |
| check:guest | final run, exit 0 | PASS | tool-logs/*final-guest.log |
| check:live-guests with PR #377 | scratch merge of 52212fdd, exit 0 | PASS | tool-logs/*final-377-live-guests.log |
| check:setlist-guest-phone with PR #377 | scratch merge of 52212fdd, exit 0 | PASS | tool-logs/*final-377-setlist-guest-phone.log |
| The CI runs themselves had this cause | inferred from the same message and the trace, CI was not traced | UNPROVEN | briefs/p8c-int-fix-diag/ |

Model: claude-opus-5-6.
pstack skill loaded by command: poteto-mode. Read from file: its bug-fix playbook, the Claude Code adapter, tdd, fix-root-causes, test-behavior-not-implementation, prove-it-works, and the openings of unslop, technical-writing and no-comments. This session had no agent tool, so no subagents ran and the no-comments review was not done.

# P8c ended the set before the phone had closed

P8c now waits for the old page to be gone before the band ends the set. The app needed no change.

## Root cause

P8c closes the guest's page, ends the set, then opens the app again and waits for it to ask the server about the set. The close is `Page.navigate` to `about:blank`. That command comes back about 20 ms later, while the old page is still running.

The old page then hears "ended" on its socket and asks the server itself. Usually it unloads before the answer lands, and P8c passes. When the answer wins, the old page does what #380 built: it saves "the set is over" and drops its pass. The next page shows the message and has no pass to ask about. P8c waited 20 s for a request that the app rightly never sent.

One traced run on the base, in ms from the close:

`21 close returned | 50 socket says ended | 52 asks gig/open | 82 writes setOver | 91 pagehide | 359 next page finds passes:[], setOver:true`

#378 and #379 are not the cause. 71b0ba29, where P8c passed, and 7bf08c33 have the same tree, 4ea6777e. The same code passed once and failed twice, so this is a race in the check.

Unmodified, P8c passed here 3 of 3 alone and once in the full run. The repro makes the server's answer reach the closing page at once and leaves the rest of P8c alone.

## What changed

`scripts/check-setlist-guest-phone.ts` only:
- P8c waits for `location.href === "about:blank"` after the close and before the end. It waits on a state, not a time. In the trace the old page's `pagehide` came before that state every time.
- P8i is new and covers the earlier path. The open page hears the end, the phone closes, and the next open says the set is over with the server's answer held, no sign-in screen and no request. It passes on the base app too, because that behavior was already right.
- The script that holds the answer is now `holdAnswer`, used by both cases. Its text is the same.

P8c is the only case that ends a set after a close, so no other case needed the wait.

## Rule flips

| case | before | after | why |
|---|---|---|---|
| P8c, setup | the set ends as soon as `close` returns | the set ends once the closed page is gone | the case is about a phone that was closed at the end, and it was not |

No P8c assertion, hold, wait or time limit changed. The brief allowed a change to "P8c's observation of that answer". This changes the step before it, so a strict reader may call it outside that line. Changing the observation would have meant accepting the message without the held answer, which weakens P8c.

## For the reviewer

- `npm ci` ran in this worktree. `node_modules` was a link to an empty folder in the main checkout. npm replaced the link with a real folder here, and the main checkout's folder is unchanged.
- eslint reports 3 errors in the check file, all on lines this branch did not touch. The base has the same 3.
- No screen changed, so no size or theme pass was needed.
- EC-308 was the next free id on Jan 1. Check it again when pasting.

RESULT: GREEN
