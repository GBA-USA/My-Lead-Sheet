# REPORT: gig-end-first-open (PR #246)

## HANDOFF
GOAL: Only an admin can end a gig that has not started, and a guest or member opening a gig that is missing or not yet on the phone sees a plain page, and a guest whose pass ended is not offered Back to the band.
DECIDED: Opus high (Worker data path and permissions; hard gate). The End ask in the gig view already exists ("End the gig for everyone?"); the gap is the missing status rule. Verify D8 in code first; if it does not reproduce, report it and drop it.
REJECTED: a new ask dialog; changing who may end a live gig; ending-state changes in the Room storage.
Ruled out: Worker date rules (cook gig-date-display is client-only).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D13 (C P1-4), D8 (C P2-7), D43 (G P2-5), re-read at your start head: worker/room-gig.ts:410-418 end() lets admin, leader or backup end at any status; src/gig-view.tsx:222 mayEnd ignores status, :34 and :256/:258 first-open line (pack === null) with Get ready; NOT_ON_PHONE at :110 (a missing stage song) stays; D41 (C P2-21): gig-view.tsx:211-213 shows "Back to the band" to a guest whose pass was revoked. Checks that end gigs: check-gig-plan-record:360, check-gig-check-in:315, check-fanout:1282, check-ux-gig-view:359-372 and :435-442, check-share-revoke:384 and :459.
NEEDS TERRY: none. Default: a planned gig can be ended by an admin only; a live gig by leader, backup or admin as today.
Decisions locked (planning grill): none needed (Terry go, Dec 13 1:01 AM ET, pt1718u).
Context budget: 200K
Changes: end() refuses not-allowed for non-admins on a planned gig; End hides for them in gig-view; the first-open line at gig-view.tsx:256 (pack === null) says the gig is getting ready, NOT_ON_PHONE at :110 unchanged; missing gig id shows a plain not-found page; a guest whose pass ended sees a plain line, not Back to the band.

## How this report was made

The original cook left no REPORT.md and none of its logs are on this laptop. The deep fix round (Dec 13-14) wrote this file.
It re-ran every red and green below at a named SHA. Those are this round's logs, not the cook's.
- Commit-1 red ran at 7670ef3.
- The mutants and the head greens ran at cee2cd1, the PR head.
- The 15 first mutants ran in a scratch worktree (%TEMP%\gefo-scratch, with `npm ci`). W2b ran later in a second one (%TEMP%\gefo-scratch2, node_modules junctioned to this worktree's, as the runner's `Invoke-CheckAt` does). Both are removed: `git worktree list | grep -c gefo-scratch` prints 0.
- The tool is reports/gig-end-first-open/mutants.mjs, a copy of the %TEMP%\gefo-mut\apply.mjs the mutants ran with, plus W2b. Run `node reports/gig-end-first-open/mutants.mjs <scratch-worktree> <ID>`. It makes one exact string replacement per mutant and exits 2 if the target is not found exactly once.
- The check runs on this Windows laptop with CHROME set to Edge.

This round changed no product or check code. `git diff --stat cee2cd1 HEAD` lists only reports/gig-end-first-open/.

Log folder for this round, called LOGS below: `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-end-first-open-fix-deep_20261213-235632/tool-logs/`

## Exact failing items from the verify at cee2cd1

| Item | Answer |
|---|---|
| P2 CLASS=paperwork: reports/gig-end-first-open/REPORT.md is missing (HANDOFF, EVIDENCE table, Rule flips, bite proof, commit-1 red log) | **FIXED** by this file, in deep-fix commit 2d19b61 on top of cee2cd1 (with a second paperwork commit after it). Proof: `git ls-tree -r --name-only HEAD \| grep gig-end-first-open` now lists reports/gig-end-first-open/REPORT.md. At cee2cd1 it listed only EDGE-CASES-row.md, FIX-PROOF.txt and the check. Each missing field has its own section below. |
| Probe P1: the refresh keys on the `pack` object instead of `pack === null` (G2 risk) | **WHY NOT.** The verifier measured this and found no defect. Probe log line 1: `PROBE P1 gig/open calls in 40 s on an open view (expect about 2-3): 2`. That is the first read plus one 15 s poll, with no read-write-read loop. `pack` comes from useGigPack and changes only when the phone's data or a pack round changes. The `pack` dependency is load-bearing. Mutant U5 puts back `pack === null`, and "backup at go-live" goes red (see Bite proof). So it stays. |
| Probe P2: the leader opens a planned gig's view with no signal and the pack on the phone. No End | **WHY NOT.** This is the brief's rule ("a planned gig can be ended by an admin only"), measured working. Probe log lines 4-5: `PROBE P2 now: Opener` and `PROBE P2 Next works offline; ... needs-connection line: true`. The buttons are Open sheet, Metronome and Opener, with no End. "pre-read End" pins this, and mutant U1 turns it red. |

Probe log: `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-end-first-open-verify_20261213-234125/tool-logs/20261213-234741-477-probe-gig-end.log`

## Commit 1 red by name

Commit 7670ef3 holds the new check and its package.json line, on the base code.
`q: [gefo-commit1-red] exit=1`, 5 failed, log `LOGS/20261214-000334-2037-gefo-commit1-red.log`. The five FAIL lines (log lines 5, 18, 20-22):
- `FAIL raw end by backup 403 ...: Bo Backup may not end a planned gig`
- `FAIL End on a planned gig ...: no End for Bo Backup (["End","Get ready",...])`
- `FAIL missing gig ...: timed out waiting for 360 px stage: "This gig isn't there any more."`
- `FAIL first open ...: timed out waiting for 360 px stage: "Getting this gig ready"`
- `FAIL revoked guest ...: 360 px stage: no link, so no Back to the band`

At commit 1, the guard cases were green on the base code, as they should be: admin ends a planned gig, ending twice, long gig id, leader ends live and no page errors.
Four cases came in later commits, so commit 1 cannot hold them. Their red is their mutant below.
- "pre-read End" and "stale ask" came in 761197f (commit 4, red by name per its message).
- "ask goes with End" and "backup at go-live" came in e356489 (commit 7).

## Green at head (cee2cd1)

| Run | q line | Log |
|---|---|---|
| 1 | `q: [gefo-head] exit=0`, 14/14 ok | `LOGS/20261213-235759-1977-gefo-head.log` |
| 2 | `q: [gefo-head-green2] exit=0`, check passed | `LOGS/20261214-002922-3166-gefo-head-green2.log` |
| 3 | `q: [gefo-head-green3] exit=0`, check passed | `LOGS/20261214-003033-3251-gefo-head-green3.log` |

## Bite proof per case

Each mutant ran alone in the scratch worktree at cee2cd1, with `npm run check:gig-end-first-open` through q. Afterwards `git checkout` restored the file.
The driver (%TEMP%\gefo-mut\status.txt) printed `scratch porcelain: []` after the last mutant (line 378), so the scratch tree was clean. Then it ran the two head checks, printed `wt porcelain: [] head cee2cd1`, and its last line is `DONE`. All logs are under LOGS.
Under "Bites" the target case comes first. Other reds are cascades.

| Mutant | Change | Exit | Bites (FAIL by name) | Log |
|---|---|---|---|---|
| W1 | worker/room-gig.ts end(): drop `row.status !== "planned" &&` | 1 | raw end by backup 403 ("Bo Backup may not end a planned gig") | 20261214-000443-2128-gefo-mut-W1.log |
| W2 | end(): run the UPDATE even when the gig is already ended | 0 | **survived** (see below) | 20261214-000609-2223-gefo-mut-W2.log |
| W2b | end(): refuse a gig that is already ended (`if (row.status === "ended") throw refused("not-found");`) | 1 | ending twice ("Terry ends Planned A again (404 not-found)"); leader ends live ("Bo ends it again (404)", cascade) | 20261214-003552-282-gefo-mut-W2b.log |
| W3 | end(): leader or backup never allowed (`false && (...)`) | 1 | leader ends live ("Lee ends the live gig (403 not-allowed)"); backup at go-live | 20261214-000736-2273-gefo-mut-W3.log |
| W4 | end(): admin refused on a planned gig | 1 | admin ends a planned gig ("Terry ends Planned A (403)"); ending twice ("Terry ends Planned A again (403)"); revoked guest (cascade, the gig never ends) | 20261214-000907-2338-gefo-mut-W4.log |
| W5 | GIG_ID shape `{22}` becomes `{22,}` | 1 | long gig id ("the end") | 20261214-001027-2409-gefo-mut-W5.log |
| U1 | src/gig-view.tsx mayEnd: drop `&& status === "live"` for leader/backup | 1 | End on a planned gig ("no End for Bo Backup"); pre-read End ("no End before the read"); stale ask ("no End ask left on screen"); backup at go-live ("no End before the gig starts") | 20261214-001136-2454-gefo-mut-U1.log |
| U2 | `known` drops `pack?.gig.status` | 0 | **survived** (see below) | 20261214-001241-2494-gefo-mut-U2.log |
| U3 | delete `if (asking && !mayEnd) setAsking(false)` | 1 | ask goes with End ("timed out waiting for the ask and End gone once the signal is back") | 20261214-001346-2528-gefo-mut-U3.log |
| U4 | the band read no longer re-runs on `online` | 1 | ask goes with End (same line) | 20261214-001524-2564-gefo-mut-U4.log |
| U5 | refresh deps: `pack` back to `pack === null` | 1 | backup at go-live ("timed out waiting for End on Bo's open view once the gig is live") | 20261214-001645-2607-gefo-mut-U5.log |
| U6a | MESSAGES drops `"bad-request"` | 1 | missing gig ("timed out waiting for the long gig id's words") | 20261214-001758-2670-gefo-mut-U6a.log |
| U6b | `"not-found"` words back to the base's "That gig isn't in the band any more." | 1 | missing gig ("timed out waiting for 360 px stage: This gig isn't there any more.") | 20261214-001942-2726-gefo-mut-U6b.log |
| U7 | first-open line `GETTING_READY` back to `NOT_ON_PHONE` | 1 | first open ("timed out waiting for 360 px stage: Getting this gig ready"); pre-read End ("timed out waiting for Lee's first open") and stale ask ("timed out waiting for the pack's gig on screen") (cascade) | 20261214-002052-2762-gefo-mut-U7.log |
| U8 | Back to the band always shown | 1 | revoked guest ("360 px stage: no link, so no Back to the band") | 20261214-002235-2808-gefo-mut-U8.log |
| U9 | an unhandled rejection on GigViewScreen mount | 1 | no page errors ("the page logged no errors") | 20261214-002342-2863-gefo-mut-U9.log |

Each case and what turns it red:

| Case | Turned red by |
|---|---|
| raw end by backup 403 | W1, and commit 1 |
| admin ends a planned gig | W4 |
| ending twice changes nothing and answers the same | W2b, and W4 by cascade |
| long gig id | W5 |
| End on a planned gig | U1, and commit 1 |
| leader ends live | W3 |
| missing gig | U6a, U6b, and commit 1 |
| first open | U7, and commit 1 |
| revoked guest | U8, and commit 1 |
| pre-read End | U1 |
| stale ask | U1 |
| ask goes with End | U3, U4 |
| backup at go-live | U5, W3, U1 |
| no page errors | U9 |

Every one of the 14 cases has a mutant that turns it red. Two of the 16 mutants survived. Neither is a product defect. Both stay UNPROVEN as guards.
- **W2 survived.** end() has `if (row.status !== "ended")` before the UPDATE. Without that guard a second end only stamps `ended_at` again, and `GigView` never shows `ended_at`. So "ending twice" cannot see W2: the answer and the read stay deepEqual. A re-stamped `ended_at` could only reorder the band's list of past gigs (worker/room-gig.ts:303 sorts by `ended_at DESC`). The case's own behavior, "answers the same", is bitten by W2b: a second end that is refused turns it red by name.
- **U2 survived.** `known` falls back from `opened` to `pack?.gig.status` to "planned". Every pre-read case runs on a planned gig, so dropping the pack fallback still yields "planned", and the check cannot tell the two apart. The pack fallback matters only for a live gig before gig/open lands: the leader would then wait for the read to see End. No case pins that. "pre-read End" and "stale ask" are bitten by U1, not U2.
- The brief says touch nothing else, so this round added no case for either. They are listed here for the next cook.

## Rule flips

These are the MAY-RE-PIN sites the brief allows. Each one is a diff against origin/mls-int-20261113. Line numbers are base, then head (cee2cd1).

| Site (base, then head) | Before | After | Why the rule forces it | Commits |
|---|---|---|---|---|
| check-ux-gig-view.ts :359-372, then :359-381 ("End asks once, ends the gig for everyone ...") | Sam, the planned gig's leader as a plain member, taps End and the gig ends | Sam is made admin first (try/finally remove-admin), the case waits for "End for an admin", then ends as before. The remove-admin assert moved out of `finally` | A planned gig is the admin's alone, so a member-leader has no End there | d9c4eb9 (commit 2), 80139f8 (commit 5) |
| check-ux-gig-view.ts :411, then :420 ("a song missing from the pack shows the Get ready line") | The wait read NOT_ON_PHONE on the first open with no pack | The wait reads "Getting this gig ready", and NOT_ON_PHONE must be absent | The first-open line is the new plain page. NOT_ON_PHONE stays only for a missing stage song (GigSongMissing) | d9c4eb9 (commit 2), 93f3ff4 (commit 3, the absent assert) |
| check-ux-gig-view.ts :419-442, then :427-464 ("the whole flow works offline ... except End which says Needs a connection") | Sam as a member-leader opens offline. End is there, disabled, says why, and comes back with the signal | Step 1 (80139f8): Sam stays a member, so there is no End offline. Step 2, the final state (e356489): Sam is made admin, opens the Late show online, then the signal goes. Every old assert is back: End is there, disabled with no signal, says Needs a connection, and comes back on reconnect | With a member-leader on a planned gig there is no End to test. The admin read keeps the offline End guard covered | 80139f8 (commit 5), e356489 (commit 7) |
| check-share-revoke.ts :384, same line at head | "Mike ends the gig" (`mike.call` gig/end) | "Terry the admin ends the planned gig" (`terry.call`) | The gig is planned, and Mike is not an admin | d9c4eb9 (commit 2) |
| check-share-revoke.ts :459, same line at head | the same as :384 | the same as :384 | the same | d9c4eb9 (commit 2) |

The case names and counts are unchanged: ux-gig-view 18/18 and share-revoke 11/11 (verify at cee2cd1).
The other end-gig checks the brief named (check-gig-plan-record:360, check-gig-check-in:315, check-fanout:1282) needed no change and are not in the diff.

## FIX-PROOF.txt header

The runner reads FIX-PROOF.txt with `Read-FixProof` (C:\Users\guard\cooks\laptop-cycle.ps1:1218). For each of CHECK=, CLASS= and WHY=, the last matching line in the file wins.
`Test-FixProof` (:1208) runs CHECK at the failed head (cee2cd1) and at the new commit, and the proof holds only if CHECK is red at the first and green at the second. CHECK=none skips that run and records WHY (laptop-correct.ps1:393).
No npm script can be red at cee2cd1 and green here, because this round changed only reports/. check:setlist-band-refs is green at cee2cd1, so it would print holds=False.
So FIX-PROOF.txt now starts with a paperwork block (CHECK=none, CLASS=paperwork, WHY=...), the same shape as reports/eff-flake-fix/FIX-PROOF.txt. The fix round's setlist-band-refs block stays below it as history. Its keys are renamed FIXROUND_CHECK, FIXROUND_CLASS and FIXROUND_WHY, which the parser's `^\s*CHECK\s*=` regex does not match, so the file has one live CHECK line.

## Not touched (P3 nits from the verify)

None of these are in this round's diff, because the brief says touch nothing else:
- gig-view.tsx:29. The "not-allowed" words say "Until the gig starts" even for a live gig ended by a demoted admin (probe P4).
- gig-view.tsx:24. Every bad-request, a malformed band id included, reads "This gig isn't there any more."
- check-gig-end-first-open.ts:346. "stale ask" taps End only when End shows. It bites through U1 (above).
- check-gig-end-first-open.ts:51. The screens leave out 1440 px.
- check-ux-gig-view.ts:435. The cold offline mount is covered only after the Back from the sheet.
- PRE-EXISTING, check-ux-gig-view.ts:22-24. The header comment still says the leader, backup or an admin ends the gig.
- PRE-EXISTING, gig-view.tsx:218. A guest whose gig is gone sees Back to the band before the first gig/open read lands.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| planned end is admin-only | check:gig-end-first-open "raw end by backup 403". Red at commit 1 and under W1, green at cee2cd1 | PASS | LOGS/20261214-000334-2037-gefo-commit1-red.log (red), LOGS/20261214-000443-2128-gefo-mut-W1.log (bite), LOGS/20261213-235759-1977-gefo-head.log (green) |
| admin ends a planned gig | "admin ends a planned gig". Red under W4 | PASS | LOGS/20261214-000907-2338-gefo-mut-W4.log, LOGS/20261213-235759-1977-gefo-head.log |
| live end unchanged | "leader ends live" and "backup at go-live". Red under W3 and U5 | PASS | LOGS/20261214-000736-2273-gefo-mut-W3.log, LOGS/20261214-001645-2607-gefo-mut-U5.log, LOGS/20261213-235759-1977-gefo-head.log |
| ending twice changes nothing | "ending twice ..." green at head, red by name under W2b (`FAIL ending twice ...: Terry ends Planned A again (404 {"error":"not-found"})`) | PASS | LOGS/20261214-003552-282-gefo-mut-W2b.log, LOGS/20261213-235759-1977-gefo-head.log |
| long gig id is bad-request | "long gig id". Red under W5 | PASS | LOGS/20261214-001027-2409-gefo-mut-W5.log |
| End hidden for leader/backup on a planned gig, shown to admin | "End on a planned gig", "pre-read End", "stale ask", "ask goes with End". Red at commit 1 and under U1, U3, U4 | PASS | LOGS/20261214-001136-2454-gefo-mut-U1.log, LOGS/20261214-001346-2528-gefo-mut-U3.log, LOGS/20261214-001524-2564-gefo-mut-U4.log |
| plain pages | "missing gig" and "first open" at 360/390/768/1024/1280 x stage/day. Red at commit 1 and under U6a, U6b, U7 | PASS | LOGS/20261214-001758-2670-gefo-mut-U6a.log, LOGS/20261214-001942-2726-gefo-mut-U6b.log, LOGS/20261214-002052-2762-gefo-mut-U7.log |
| revoked guest has no Back | "revoked guest". Red at commit 1 and under U8 | PASS | LOGS/20261214-002235-2808-gefo-mut-U8.log |
| no page errors | "no page errors". Red under U9 | PASS | LOGS/20261214-002342-2863-gefo-mut-U9.log |
| new check green 3 runs at head | gefo-head, gefo-head-green2, gefo-head-green3, each exit=0 | PASS | LOGS/20261213-235759-1977-gefo-head.log, LOGS/20261214-002922-3166-gefo-head-green2.log, LOGS/20261214-003033-3251-gefo-head-green3.log |
| re-pinned checks still green | check:ux-gig-view at cee2cd1 `q: [ux-gig-view-head] exit=0`. check:share-revoke at cee2cd1 `q: [share-revoke-head] exit=0` | PASS | LOGS/20261214-002456-2930-ux-gig-view-head.log, LOGS/20261214-002720-2998-share-revoke-head.log |
| CI fix: a sync keeps the band song on screen | check:setlist-band-refs. Red at 10c7ba0, green twice at b7cd6e5 (fix round). Verify mutants M1 and M2 bite | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-end-first-open-fix_20261213-213030/tool-logs/20261213-213357-1791-setlist-band-refs-red.log, C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-end-first-open-fix_20261213-213030/tool-logs/20261213-213459-39-setlist-band-refs-green.log, C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-end-first-open-fix_20261213-213030/tool-logs/20261213-213531-68-setlist-band-refs-green2.log |
| whole suite at the PR head | CI Deep verify run 49211107179, 163/163 green at cee2cd1 (not re-run here, per the brief) | PASS (CI) | https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/49211107179 |
| REPORT.md present (verify P2) | `git ls-tree -r --name-only HEAD \| grep gig-end-first-open` lists reports/gig-end-first-open/REPORT.md | PASS | commit 2d19b61 (git tree), no log |
