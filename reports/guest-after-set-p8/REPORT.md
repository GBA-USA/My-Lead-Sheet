## HANDOFF
- GOAL: Band charts never stay on a guest's phone after the set; member and owner packs are never touched.
- DECIDED: Fix round, claude-opus-5-6 high, budget_min 45, only in C:/Users/order/cooks/wt-mls-guest-after-set-p8 on existing cook/guest-after-set-p8 (PR #380, 14cec3ff). Tests first. Make cleanup idempotent regardless of when the page closed.
- REJECTED: Chasing the timing. Deep verify 53150187261 P8: `opened after the end: the phone still holds {"passes":[],"packs":1}`.
- DONE MEANS: Local commits; REPORT.md, FIX-PROOF.txt and EDGE-CASES-row.md updated and committed before proof runs. REPORT names model and pstack skills and ends with the evidence table.
- SOURCE: Previous REPORT.md; src/main.tsx awaits the pack sweep before first render.
- NEEDS TERRY: none.
Ruled out: pushes, PRs, merges, deploys, contacting anyone, full npm run verify, package.json, sleeps, retries, wider timeouts, weakened checks.

Model: claude-opus-5-6. pstack read: poteto-mode, its bug-fix playbook and Claude Code adapter, tdd, unslop (in part), and the principles make-operations-idempotent, fix-root-causes, test-behavior-not-implementation, prove-it-works and laziness-protocol. No subagents.

# Opening the app removes charts a guest no longer has a pass for

When a guest's page closes part way through its cleanup, the next open now finishes the job before the first screen draws. Nothing on screen changed. Nothing was pushed.

## Root cause

When a set ends, the phone first saves "no pass, set is over", then deletes the charts in a second, slower step (`dropPasses` in `src/guest-phone.ts`). A page that closes between the two leaves the charts. The next open deleted only charts past their own end, which is hours away for a set. Nothing else looked for charts with no pass, so they stayed until that end. That is the state deep verify reported. P8f builds that state directly. The CI run itself was not traced.

## What changed

- `src/guest-phone.ts`: new `sweepGuestPacks`. It deletes a guest's charts when they have ended or when no pass on the phone covers the same band and gig. It reads what is on the phone now, so it does not matter where the last page stopped (make-operations-idempotent).
- `src/main.tsx`: awaits `sweepGuestPacks` before the first render, in place of `dropEndedPacks`.
- `src/gig-pack.ts`: a comment.

How it tells whose charts they are: only a guest's pack carries an end time. A member's or owner's pack has none, and a pack from an older build with no such field counts as having none.

## Cases

- P8f: saved set-over message, no pass, one pack. The message shows, no sign-in screen, no packs.
- P8g: the owner's and a member's own packs, downloaded by the app, stay. Also with the sign-in mark gone, and for an older pack with no end field. The server is blocked, so nothing can download them again and hide a loss.
- P8h (added): a guest still in the set keeps that set's pack while two packs no pass covers go, one of them another band's with the same gig id. An account's guest pack stays.

## For the reviewer

- An account that is a guest in a band has its pass on the server, not on the phone. The phone cannot tell that its pack is an orphan, so at open that pack is left alone until its own end, or until the server refuses it when the gig is opened. Deleting it would take charts from an account whose pass is still good.
- A chart download still in flight when the set ends could be saved after the cleanup. The next open removes it. I did not reproduce this.
- EC-307 was the next free id across the worktrees on Jan 1. Check it again when pasting.

## First round (b6508b95)

### Root cause

When a set ends, the phone removes the guest's pass from storage, but kept the words "The set is over" only in the open page's memory. If that page closes just after it hears the end, the next page finds no pass and no words. It then treats the guest as a stranger and shows sign-in.

P8 meets that by chance. It turns the signal back on while the old page is still closing. A trace on the untouched base (`tool-logs/*base-trace-2.log`) shows the old page coming back online, its socket saying the set ended, and the page closing 28 ms later. One more answer from the server in that gap and the pass is gone. Both CI logs end on the sign-in screen for the full 20 seconds, which fits a lost message and not a slow one. The CI run itself was not traced, so that last link is inferred. P8b forces the order and fails on the base with the same text as CI.

A page held offline does not hear the end (probe, 20 s). So the gap is only between the signal coming back and the page closing.

### What changed

- `src/guest-phone.ts`: the write that removes an ended walk-in's pass also stores `setOver`. Done, a new pass or an account sign-in clears it.
- `src/App.tsx`: a guest with no pass left reads the message at the gig's own address too. Same line count, no line over 372 characters.
- `src/guest-home.tsx`: the set-over screen now has Done for a guest with no account. Done leads to sign-in. Without it the stored message would keep that guest from ever signing in on the phone.

P8 itself is unchanged. Nothing on the server changed.

### Cases

- P8b: the end is heard, then the page closes. Three later opens say the set is over, one of them at the gig's address. It checks 360, 390, 768, 1024 and 1280 px in light and dark, then Done, then a return to Live in the next set after a reload.
- P8c: the server's answer is held for 5 s. No sign-in screen shows, the pass stays, then the words come, and come again at the next open.
- P8d: a new guest's scan after the end opens the name sheet and then the wait, never sign-in. A visitor with no pass gets sign-in.
- P8e: an account signing in on that phone clears the message for good.

### For the reviewer

- A new guest who scans after the end reads "Waiting for the band to start", not that the set is over. The code belongs to the setlist, and the server's answer says only that it is not Live. Saying more needs a Worker change outside the owned files.
- Being removed by the band, or leaving, still shows its words only until the page closes. The brief covers a set that ended.
- `node_modules` was a link to an empty folder. I removed the link and ran `npm ci` in this worktree.
- Check runs went up to three at a time. Each has its own in-process Worker, port and browser profile. No dev server was started.
- `check:setlist-guest-leader` and `check:live-guests` are not in this base, so `check:setlist-guest` ran.
- EC-306 was the next free id across the worktrees on Jan 1. Check it again when pasting.

## Evidence

The app code is 3f6d0ef2 in every run. The last full setlist-guest-phone run used 9be787a5, which only removed an unused name from P8g. Up to four checks ran at a time.

Two related checks failed in the first pass and passed on the one rerun:

- `check:guest` failed its Zoe Finch band chat case (a revoked pass, words on the Messages screen). The rerun passed, and so did a run on the app without this fix. The case reads no charts. My notes already list it as failing now and then on other branches.
- `check:one-copy` counted temporary Worker bundles that other running checks had put in `worker/.wrangler/tmp`. It passed when run alone.

| Objective | One proof | Result |
|---|---|---|
| P8f red before, green after | P8f log in `FIX-PROOF.txt` | exit 1 on 08ba6e28 (`1 !== 0` packs), exit 0 on 3f6d0ef2 |
| Member pack preserved | P8g log in `FIX-PROOF.txt` | exit 0 before and after. Two mutants that delete such packs exit 1. |
| Live and account guest packs preserved (P8h) | P8h log in `FIX-PROOF.txt` | exit 1 before, exit 0 after. Two mutants exit 1. |
| P8 through P8e and the whole guest phone check green | `tool-logs/*final2-setlist-guest-phone.log` | exit 0 |
| Existing named checks green | `tool-logs/*final-*.log` | exit 0: setlist-code, guest-no-account, live-banner, band-song-open |
| Related checks | `tool-logs/*final-*.log`, `*rerun-guest.log`, `*base-guest.log`, `*rerun-one-copy.log` | exit 0: setlist-guest, guest-keep, guest-reminders, signin-wall, gig-pack-band, ux-gig-view, session-end, song-import. exit 0 on the rerun: guest, one-copy. |
