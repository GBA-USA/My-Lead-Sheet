## HANDOFF
- GOAL: A guest whose phone opens after the band's set ended always sees the set-over message, never the sign-in screen.
- DECIDED: claude-opus-5-6 high, budget_min 60, in your own worktree C:/Users/order/cooks/wt-mls-guest-after-set-p8 on cook/guest-after-set-p8 from origin/mls-int-20261113. Diagnose first; treat this as a possible intermittent app bug.
- REJECTED: dismissing it as a flaky test because a rerun passed; longer sleeps, wider timeouts, retries or weakened checks.
- DONE MEANS: root cause reported, fix committed locally, named checks green; reports/guest-after-set-p8/REPORT.md opens with this HANDOFF, names the model and pstack skills loaded, and ends with the evidence table.
- SOURCE: C:/Users/order/cooks/briefs/guest-after-set-p8-diag/ (read-only CI logs for PR #378 run 53130513071 attempt 1 and int run 53141754362 attempt 1), or gh on GBA-USA/My-Lead-Sheet.
- NEEDS TERRY: none.
Ruled out: pushes, PRs, merges, deploys, contacting anyone, package.json, new libraries, full npm run verify, changes that remove server-side guest access limits.

Model: claude-opus-5-6. pstack read: poteto-mode, its bug-fix playbook and Claude Code adapter, unslop (in part), and the principles fix-root-causes, prove-it-works, laziness-protocol and test-behavior-not-implementation. No subagents.

# A late guest reads that the set is over

It was an app bug, and CI hit it by timing. The fix is committed. Nothing was pushed.

## Root cause

When a set ends, the phone removes the guest's pass from storage, but kept the words "The set is over" only in the open page's memory. If that page closes just after it hears the end, the next page finds no pass and no words. It then treats the guest as a stranger and shows sign-in.

P8 meets that by chance. It turns the signal back on while the old page is still closing. A trace on the untouched base (`tool-logs/*base-trace-2.log`) shows the old page coming back online, its socket saying the set ended, and the page closing 28 ms later. One more answer from the server in that gap and the pass is gone. Both CI logs end on the sign-in screen for the full 20 seconds, which fits a lost message and not a slow one. The CI run itself was not traced, so that last link is inferred. P8b forces the order and fails on the base with the same text as CI.

A page held offline does not hear the end (probe, 20 s). So the gap is only between the signal coming back and the page closing.

## What changed

- `src/guest-phone.ts`: the write that removes an ended walk-in's pass also stores `setOver`. Done, a new pass or an account sign-in clears it.
- `src/App.tsx`: a guest with no pass left reads the message at the gig's own address too. Same line count, no line over 372 characters.
- `src/guest-home.tsx`: the set-over screen now has Done for a guest with no account. Done leads to sign-in. Without it the stored message would keep that guest from ever signing in on the phone.

P8 itself is unchanged. Nothing on the server changed.

## Cases

- P8b: the end is heard, then the page closes. Three later opens say the set is over, one of them at the gig's address. It checks 360, 390, 768, 1024 and 1280 px in light and dark, then Done, then a return to Live in the next set after a reload.
- P8c: the server's answer is held for 5 s. No sign-in screen shows, the pass stays, then the words come, and come again at the next open.
- P8d: a new guest's scan after the end opens the name sheet and then the wait, never sign-in. A visitor with no pass gets sign-in.
- P8e: an account signing in on that phone clears the message for good.

## For the reviewer

- A new guest who scans after the end reads "Waiting for the band to start", not that the set is over. The code belongs to the setlist, and the server's answer says only that it is not Live. Saying more needs a Worker change outside the owned files.
- Being removed by the band, or leaving, still shows its words only until the page closes. The brief covers a set that ended.
- `node_modules` was a link to an empty folder. I removed the link and ran `npm ci` in this worktree.
- Check runs went up to three at a time. Each has its own in-process Worker, port and browser profile. No dev server was started.
- `check:setlist-guest-leader` and `check:live-guests` are not in this base, so `check:setlist-guest` ran.
- EC-306 was the next free id across the worktrees on Jan 1. Check it again when pasting.

## Evidence

The final runs used a38bf12a, which holds the code of b6508b95. Only this table changed after them.

P8 passed 20 of 20 before the fix as well, so the 20 runs after it show no regression and do not prove the fix. P8b does.

| Objective | One proof | Result |
|---|---|---|
| Baseline and root cause | `tool-logs/p8-before.log`, `tool-logs/*base-trace-2.log` | 0 of 20 runs failed on 4d194065. The trace shows the old page hearing the end 28 ms before it closed. |
| Forced race fails before and passes after | P8b and P8c in `FIX-PROOF.txt` | Base exit 1 with the CI text. Fixed exit 0. Two mutants exit 1. |
| Related checks green | `tool-logs/*final-*.log` | exit 0: setlist-guest-phone, setlist-code, guest-no-account, live-banner, setlist-guest, signin-wall, guest-keep, guest-reminders, song-import |
| `check:setlist-guest-leader` | absent from this base | UNPROVEN until PR #377 merges. setlist-guest ran in its place. |
| P8 after the fix: 0 of 20 failures | `tool-logs/p8-after.log` | 0 of 20 runs failed on a38bf12a. |
