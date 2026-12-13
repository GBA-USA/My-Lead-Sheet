## HANDOFF
GOAL: After an admin revokes a guest pass its QR and link go away, Revoke asks first, and the pass end time shows its date.
DECIDED: Neon writer (agy gemini-4-neon-high; Terry t1734u, Dec 13 2:03 AM ET). The Opus judge reviews; Opus takes over after 2 Neon failures. This cook runs in the agy sandbox: no Bash outside it, npm run only, no network tools. Add only new checks; never edit an existing check (if one goes red, write REPIN-NEEDED <check>:<line> <reason> in REPORT.md and stop). UI only: no Worker change.
REJECTED: Worker or pass-rule changes; the date picker question (Claude saw none; real-phone retest, not this cook).
Ruled out: Make admin confirm (cook member-confirms); D41 (cook gig-end-first-open owns gig-view.tsx).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
STATUS (self-check fix pass 1, Opus, Dec 13 2026): DONE. All 3 evidence rows PASS at 5ed0626 (product tree identical to 4069765 and 13a6e1b outside scripts/check-guest-pass-revoke.ts). Each case has a bite-proof mutation with its log. Product code unchanged this pass. Runs used Edge on Windows (the box verify uses Chrome on Linux); no full verify, per the runner rule.
STATUS (CI fix round, Opus, Dec 13 2026): check:send-song FIXED test-only (a reproduced /api/me race in `openDm`). check:sync-rating WHY NOT (known 4a CI flake, EC-105). See "CI fix round". Product code unchanged.
STATUS (deep fix round, Opus, Dec 13 2026): P1 stalled revoke FIXED in 803a52c (test first 357da8e). Revoke now sends `within(api(...), SEND_TIMEOUT_MS)`, and check:guest-pass-revoke "stalled revoke" proves it. P2 paperwork FIXED: new pending row EC-169 plus an EC-77 addition. See "Deep fix round".
EDGE-CASES: EC-163 landed (cooks/EDGE-CASES.md:121). Pending row EC-169 and an EC-77 "Where it bit" addition are in reports/guest-pass-revoke/EDGE-CASES-row.md (cooks/EDGE-CASES.md is outside the write jail).

## What changed
The Neon writer's two commits (3b91b83 tests first, 13a6e1b code) are unchanged. They touch only the owned files: `src/guest-pass.tsx`, the new `scripts/check-guest-pass-revoke.ts` and one `package.json` line.

- `src/guest-pass.tsx`: `endLine` adds `month: "short", day: "numeric"`, so the line reads like "Ends Sun, Dec 20, 7:00 PM". Revoke opens "Revoke this pass?" with Yes, revoke and Cancel, and sends nothing until Yes. On success the made-pass QR and link panel closes when it shows the revoked pass, and the row reads "Ended by the band". On failure the pass stays live, its QR stays up, the offline line shows and Revoke comes back.
- Fix pass 1 adds one assert to the check's width and theme sweep: every listed button (Yes, revoke and Cancel) is at least 44 px tall at each of 360, 390, 768, 1024 and 1280 px, day and stage.
- Deep fix round: `src/guest-pass.tsx` `revoke` sends `within(api("/api/bands/guests/revoke", ...), SEND_TIMEOUT_MS)` (15 s), so a revoke with no answer lets go, shows the offline line and gives Revoke back (803a52c). `scripts/check-guest-pass-revoke.ts` gains a stub that holds the "Stall test pass" revoke open and the "stalled revoke" case (357da8e).

No Worker, storage or SQL change. No existing check edited.

## Fix pass 1
| Finding | What was done | Fail before | Pass after |
|---|---|---|---|
| P2 paperwork, REPORT.md missing | This folder: REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, mutate.sh and proof/paperwork.mjs | paperwork.mjs on the 13a6e1b tree: 25 FAIL, exit 1, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113450-303580-paperwork-base-13a6e1b.log` | `node reports/guest-pass-revoke/proof/paperwork.mjs .` on the fix head, log named in FIX-PROOF.txt |
| P3 sweep skips 44 px | New assert in the sweep, `scripts/check-guest-pass-revoke.ts:337` | M6 below | M6 exit 1 and three head greens, see Fix pass 1 proof |
| P3 failed revoke closes the ask | No change. It is the intended behaviour, and the check pins it (`scripts/check-guest-pass-revoke.ts:506`) | n/a | n/a |

## Fix pass 1 proof
All runs go through `q`. Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs`.

| Run | Tree | Result | Log |
|---|---|---|---|
| paperwork.mjs, before | 13a6e1b (scratch worktree) | exit 1, 25 FAIL | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113450-303580-paperwork-base-13a6e1b.log` |
| check:guest-pass-revoke, head 1/3 | 4069765 (scratch worktree, `mutate.sh head`) | exit 0, 7 ok | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113601-303637-head-4069765.log` |
| check:guest-pass-revoke, head 2/3 | 5ed0626 worktree | exit 0, 7 ok | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114148-304215-head-5ed0626-run2.log` |
| check:guest-pass-revoke, head 3/3 | 5ed0626 worktree | exit 0, 7 ok | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114201-304245-head-5ed0626-run3.log` |

`git diff --stat 4069765 5ed0626 -- . ':!reports'` is empty, so the three head runs cover one product and check tree.

The 44 px assert took three tries to bite, and that is a finding. The ask buttons get their height from three overlapping rules: `.band-page button` sets 48 px (`src/band-library.css:27`), `.gig-ask .account-primary` sets 64 px (`src/gig-live.css:215`), and `.account-link` sets 44 px (`src/account.css:100`). The `.friends-actions` flex row stretches Cancel to Yes, revoke's height, so the `.account-link` rule the nit names never decides Cancel's height here (inferred from the CSS; M6a staying green fits it). M6a (that rule alone) and M6b (both class names stripped) survived. A probe measured both buttons at 48 px under M6b (`C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114029-304104-probe-m6-heights.log`). Only M6, which removes all three layers, turns the case red. Any single CSS slip keeps 44 px, so the case guards the combined regression.

## Bite proof
Each mutation runs in its own scratch worktree under %TEMP% (`bash reports/guest-pass-revoke/mutate.sh <id>`), and the tree is removed afterwards. M1 to M5 and M6a ran on 4069765, M6b on fd04bb3 and M6 on 5ed0626, all the same product tree. That tree predates the within wrap (803a52c). M5 mutates the error handler right next to the wrap, so it was rerun on 85c04d8 (product tree = 803a52c): exit 1, with FAIL on offline revoke failure and on stalled revoke, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-183155-329704-mutate-M5.log`. "Red" names the FAIL lines from the log.

| # | Mutation | Must turn red | Exit | Log |
|---|---|---|---|---|
| M1 | `endLine` drops `month: "short", day: "numeric", ` | "end line date" pure, "end line date" in app (also "qr closes", whose panel end line needs the date) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113621-303702-mutate-M1.log` |
| M2 | revoke drops the `setView(... ? "list" : current)` line | "qr closes" (timed out waiting for QR and link to go), revoking a different pass | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113635-303753-mutate-M2.log` |
| M3 | revoke closes the panel always: `setView("list")` | revoking a different pass (QR panel for the live pass must stay) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113710-303804-mutate-M3.log` |
| M4 | Revoke button calls `revoke(pass.passId)` with no ask | "cancel keeps", "qr closes", revoking a different pass, offline revoke failure (all wait for "Revoke this pass?") | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113729-303855-mutate-M4.log` |
| M5 | revoke error handler becomes `() => {}` | offline revoke failure (timed out waiting for the offline line) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113816-303906-mutate-M5.log` |
| M6 | `src/band-library.css` drops `.band-page button,` and `src/guest-pass.tsx` strips `account-primary` and `account-link` from Yes, revoke and Cancel | "qr closes" sweep, 44 px tap target ("Yes, revoke" at 360px day: height 26) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-114121-304177-mutate-M6.log` |
| M6a | `src/account.css` `.account-link` min-height 44px -> 24px | none expected after the probe: survived, Cancel stretches to 64 px | exit 0 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113843-303957-mutate-M6.log` |
| M6b | `src/guest-pass.tsx` strips both button classes only | none expected after the probe: survived, `.band-page button` holds 48 px | exit 0 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-self-fix1_20261213-113237\tool-logs\20261213-113944-304047-mutate-M6.log` |
| M7 | revoke drops the `within(..., SEND_TIMEOUT_MS)` wrap and sends a bare `api()` (deep fix round, on 803a52c) | stalled revoke (timed out waiting for the offline line after a revoke with no answer) | exit 1 | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182553-329319-mutate-M7.log` |

## CI fix round (Deep verify 49162392856 at e6692d4)
The merge of mls-int 367f40d into a6601e8 failed two checks. Each side had passed Deep verify alone (runs 49136029886 and 49136319273). The merge changes no file outside this PR's own (`git diff --stat 367f40d e6692d4` lists only `src/guest-pass.tsx`, the new check, one `package.json` line and reports).

| Failing item | Answer | Fail before | Pass after |
|---|---|---|---|
| check:send-song | FIXED in the commit that adds this section, test-only (`scripts/check-send-song.ts`). Cause: `openDm` tapped Settings' Messages row right after a reload. `src/settings.tsx:227` shows that row only once `/api/me` has answered (EC-77 class). The update case now holds the page's `/api/me` reply 1500 ms (`SLOW_ME`), and `openDm` waits up to 15 s for the Messages row before it taps. | Head product code with the new case and the old `openDm`: exit 1, the CI line `FAIL an update offers ...: a Messages button to tap`, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix_20261213-163527\tool-logs\20261213-163947-319965-send-song-repro-before.log` | exit 0 twice: `...\20261213-164023-320027-send-song-after.log`, `...\20261213-164047-320083-send-song-after-2.log` |
| check:sync-rating | WHY NOT: no change. 4a ("B: Over the internet is rated (Not tried yet)") is the known CI-runner WebRTC flake, EC-105/EC-103, on the brief's known-flaky list. This PR's only product change is inside `GuestPasses` and `endLine`. `GuestPasses` is mounted only from the gig plan (`src/gig-plan.tsx:403`), and 4a never opens it. 4a does not reproduce here. | Head e6692d4: exit 0, `...\20261213-163712-319802-sync-rating-head.log` | Final tree: exit 0, 53 ok, `...\20261213-164209-320168-sync-rating-after.log` |

`npm run build` at e6692d4: built, `...\20261213-163639-319732-build-head.log`. The `...` in this section stands for `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix_20261213-163527\tool-logs`. Runs used Edge on Windows (the box verify uses Chrome on Linux). No full suite, per the brief.

Conflict to note: the HANDOFF says "never edit an existing check". This round's brief overrides it for tests ("add a test or check case that reproduces it"; "plus tests, lint rules and checks"), so `scripts/check-send-song.ts` is edited. No case is removed or weakened. `proof/paperwork.mjs` line 51 now also accepts `CHECK=check:send-song`, because FIX-PROOF.txt names this round's check.

No new EDGE-CASES row: this is a repeat of EC-77 (a check taps a control the app shows only after `/api/me`). The PR's EC-163 is already in EDGE-CASES.md (line 121). The deep fix round below added the EC-77 "Where it bit" addition that this round owed.

## Deep fix round (verify FAIL at 669c567)
Findings: P1 stalled revoke (G2), P2 paperwork. The cause is in `src/guest-pass.tsx` `revoke`. It sent a bare `api()`, which never gives up (src/within.ts:3), while `revoking` disabled Yes, revoke and Cancel until `.finally`. A server that never answered locked the ask, with no error line, until a reload. The offline case could not see this: `Network.setBlockedURLs` rejects at once.

Test first 357da8e: the stub holds the revoke for "Stall test pass" open, and the new case "stalled revoke: no answer gives up within 25 s, shows the offline line and gives Revoke back" needs the offline line, the row's buttons to be exactly `[["Revoke", false]]`, the QR still up and the pass live on the server. Fix 803a52c: `within(api("/api/bands/guests/revoke", ...), SEND_TIMEOUT_MS)` with `SEND_TIMEOUT_MS = 15_000`, the src/plan-gig.tsx:145 pattern. `SEND_TIMEOUT_MS` is a local const as in plan-gig.tsx. That file is not this cook's, so the const is not moved to a shared home.

| Failing item | Answer | Fail before | Pass after |
|---|---|---|---|
| GUARD runtime: FAIL | FIXED in 803a52c (the P1 below was its only cause). check:guest-pass-revoke "stalled revoke" | new case on 669c567 product code: exit 1, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-181943-328873-guest-pass-revoke-before.log` | exit 0, 8 ok, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182645-329371-head-803a52c.log` (scratch tree at 803a52c) |
| P1 stalled revoke (G2): NOT FIXED | FIXED in 803a52c, test first 357da8e. check:guest-pass-revoke "stalled revoke". M7 (drop the wrap on 803a52c) turns it red | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-181943-328873-guest-pass-revoke-before.log`; M7 exit 1, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182553-329319-mutate-M7.log` | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182645-329371-head-803a52c.log`; also `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182100-328952-guest-pass-revoke-after-uncommitted.log` |
| P2 paperwork, no EDGE-CASES row | FIXED in this round's paperwork commit. reports/guest-pass-revoke/EDGE-CASES-row.md has new row EC-169 (stall) and an EC-77 "Where it bit" addition for the send-song openDm /api/me race. The brief named EC-168, but EC-168 has since landed (cooks/EDGE-CASES.md:125), so the next free id is EC-169. proof/paperwork.mjs now accepts the landed EC-163 row next to new rows, and it needs a bite row for "stalled revoke" | n/a | `node reports/guest-pass-revoke/proof/paperwork.mjs .` exit 0, all ok, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182758-329416-paperwork.log` |

Also run, for the files changed: check:guest (it loads src/guest-pass.tsx) exit 0, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182149-329075-guest.log`; `npx tsc --noEmit` exit 0, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182134-329016-tsc.log`; check:one-copy exit 0, `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182143-329045-one-copy.log`. No full suite, per the brief. Runs used Edge on Windows (the box verify uses Chrome on Linux), check:guest with the path shim.

The judge's probe (`reports/mlsb-ux-guest-pass-revoke-verify/make-stall-probe.mjs` in the verify worktree) no longer applies. Its first anchor is the old revoke stub (`if (!found) ...` followed directly by `found.revoked = true;`), and 357da8e put the stall hold between those lines, so it stops with `anchor not found`. The built-in "stalled revoke" case replaces it. It uses the same pass name and the same held request, and it asserts what the probe printed: exactly one held request, row buttons `[["Revoke", false]]` and the offline line (in `.account-error[role="alert"]`). It also needs the pass to stay live and its QR to stay up.

lint:report (`node scripts/lint-report.mjs`, base origin/mls-int-20261113, merge base 367f40d, the same 9 changed files at both heads):

| Head | lint | format | Log |
|---|---|---|---|
| 669c567 (scratch tree) | 10 errors, 5 warnings | 5 files differ | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-183054-329531-lint-report-669c567.log` |
| 85c04d8 | 10 errors, 5 warnings | 5 files differ | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-183058-329552-lint-report-head.log` |

Delta zero. With line and column stripped, the file, rule and message lines of the two full lint.log files are identical (`diff` exit 0, 15 lines each). This round adds no lint or format finding.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| QR gone after revoke | check:guest-pass-revoke "qr closes" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182645-329371-head-803a52c.log` |
| revoke asks | check:guest-pass-revoke "cancel keeps" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182645-329371-head-803a52c.log` |
| end date | check:guest-pass-revoke "end line date" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182645-329371-head-803a52c.log` |
| CI send-song race | check:send-song "an update offers Keep mine, Take Terry's or Keep both, and Keep both leaves two songs" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix_20261213-163527\tool-logs\20261213-164047-320083-send-song-after-2.log` |
| CI sync-rating 4a | check:sync-rating "4a. Test with a bandmate measures every route between two phones through one scanned code" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix_20261213-163527\tool-logs\20261213-164209-320168-sync-rating-after.log` |
| revoke gives up on no answer | check:guest-pass-revoke "stalled revoke" | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-revoke-fix-deep_20261213-181819\tool-logs\20261213-182645-329371-head-803a52c.log` |
