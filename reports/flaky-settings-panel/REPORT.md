## HANDOFF
GOAL: check:settings-panel stops failing at P9, and P3 and P11 no longer inherit it, without the account sheet hiding a sign-out the server reports.
DECIDED (fix pass 2, after the laptop verify FAIL at 351b0fd): the sheet's opening GET /api/me reply is dropped only once the sheet has set the account itself. Every account write in the sheet goes through one `setAccount`, which records that. A tap that changes no account (Delete account, Cancel, Add a way) no longer hides the reply, so a 401 after such a tap signs the panel out again.
REJECTED: only deleting `|| acted.current` from the error path (the verify's suggested fix). It works for V1, but it keeps "any tap" as the rule and leaves a stale 401 able to undo a sign-in made while the reply was held. A request counter or AbortController is also out, because the sheet sends /api/me once, at mount.
DONE MEANS: each of the three failing items is FIXED with a check that shows it; REPORT.md ends with the evidence table.
SOURCE: verify of 351b0fd (runs/..._mlsb-ux-flaky-settings-panel-verify, wt-verify-pr228/reports/mlsb-ux-flaky-settings-panel-verify/REPORT.md and make-probe.mjs).
NEEDS TERRY: none
Changes this pass: src/account.tsx, scripts/check-settings-panel.ts (P23), reports/flaky-settings-panel/.

## Outcome: fixed, fix pass 2

Laptop (Windows 11, Edge as CHROME), worktree wt-fix-pr228, detached at 351b0fd. Not pushed. Code commit 007f60e, paperwork in the commit after it.

### Failing items

1. **P2 CLASS=stale-ui src/account.tsx:245: FIXED in 007f60e. Proved by `check:settings-panel` case P23.**
   - P23 is the verify's V1, made permanent. Ana is signed in with the panel open. Her other session calls
     `POST /api/auth/sign-out-everywhere`. This phone taps Account (GET /api/me held, it answers 401), taps Delete account,
     the 401 lands, Cancel, the sheet closes. The panel's Account group must read `Sign in`. The case asserts that a reply
     was held, so it cannot pass with nothing late.
   - Red at 351b0fd (P23 added, src unchanged): `q: [red-p23-at-351b0fd] exit=1`, `FAIL P23 ...: timed out waiting for the
     panel to show Sign in after the server answered 401 ...: the panel still shows Ana signed in (Account
     buttons=Account,Friends,Messages)`. It is the only FAIL (logs/fix2-red-p23-at-351b0fd.log:27).
   - Green at 007f60e: `q: [green-settings-panel] exit=0`, then 8 of 8 serial runs exit 0 (item 2).
   - Fix (structure, not a guard): `acted` (set by any tap in `go()`/`run()`) became `accountSet`, set only by `setAccount`.
     All five account-write call sites in the sheet call `setAccount`: `signedIn` (sign in, create, add a way), `signOut`
     (both Sign out buttons), `deleteAccount`, Remove a way, and `run`'s `signed-out` refusal. Only the opening reply calls `onAccount` directly. Both reply paths, success
     and error, check `accountSet`, so one rule decides both.
   - P22 (the original race) still guards it. Mutant `fix2-mut-no-success-gate` takes `accountSet` out of the success
     path, giving `q: [fix2-mut-no-success-gate] exit=1`, with `FAIL P22 ...: after the late reply: account sheet data-step=account,
     Sign out not shown` as the only FAIL (logs/fix2-mut-no-success-gate.log:26).
   - The nit at :234 (a fresh account dropped after any tap) is gone as well. Only a sheet-made account change now drops the
     reply. The :238 `returned === "new"` gate stays, renamed. It is unreachable in practice, as the verify said.

2. **P2 CLASS=paperwork REPORT.md:57 (8 of 8 at the final head): FIXED. Proved by logs/fix2-summary.txt.**
   `npm run check:settings-panel` ran 8 times one after another at 007f60e (fix2-proof.sh). All 8 printed `exit=0` with
   P22, P23, P9, P3 (signed in) and P11 (signed in) ok, and 0 FAIL lines. The run times were 15:50:07 to 16:08:07, about 2 min
   each. The row is back in the evidence table below.

3. **P2 CLASS=paperwork ASSERT-DIFF.txt:19: FIXED. ASSERT-DIFF.txt was regenerated at 007f60e by fix2-proof.sh.**
   It now reads `assert.* lines: base 145, head 152; base assert lines missing at head: 0` (149 at 351b0fd, then 3 more
   from P23). The REAL-RACE line is the current wording. Section A, lines at base not at head, still lists only P9's bare
   `until(... "signed out", 8000)`, and it is still at head with the same text and ms plus a `.catch` that rethrows
   it. The case count uses `await check("` lines (base 28, head 30), and retry or skip words are 0 and 0. The row is
   back in the evidence table.

### Nits from the verify, not changed
- Scope (src/account.tsx outside the round 1 brief): unchanged, CoS decides at merge.
- EDGE-CASES-row.md id `EC-next`: CoS assigns the id.
- logs/mut-head-stuck.log has no FAIL line (that mutant did not apply). mut-head-stuck2.log is the real proof. Kept as is.
- VERIFY.md at the repo root holds other PRs' verdicts. That predates this PR, and it is not this round's file.

## Make this bug impossible
FIX-PROOF.txt: CHECK=check:settings-panel (P23, with P22), CLASS=stale-ui. The structure is the encoding. There is one
function (`setAccount`) for "the sheet changed the account", and both reply paths read the one flag it sets. A new account
write in the sheet that skips `setAccount` would leave a late reply able to undo it, and P22 catches that for sign-out.
No lint rule was added. Telling a sheet-made `onAccount` call apart from the opening reply's call needs the code's
meaning, not its syntax.

## Notes for the reviewer
- fix2-proof.sh's mutant line in logs/fix2-summary.txt says "accountSet reads left 4 (head has 4)". The label was wrong:
  the head has 5 such lines (setAccount plus four gates), so 4 means the mutant applied, and its P22 FAIL shows it. The
  label in fix2-proof.sh was corrected after the run. The summary log is left byte for byte.
- Not run here: the full `npm run verify` (laptop rule; CI Deep verify on Linux is the gate). No neighbour checks were
  rerun. The brief names only `npm run build` and `check:settings-panel`. check:account-library and check:p5-cleanup
  were exit 0 at 351b0fd's src in fix pass 1.
- Pass 1's report text is in git history (351b0fd:reports/flaky-settings-panel/REPORT.md).

## QUESTIONS

None.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| stale-ui red before | `npm run check:settings-panel` with P23, src at 351b0fd | `q: [red-p23-at-351b0fd] exit=1`, only `FAIL P23 ... Account buttons=Account,Friends,Messages` (logs/fix2-red-p23-at-351b0fd.log:27) |
| stale-ui fixed | `npm run check:settings-panel` at 007f60e | `q: [green-settings-panel] exit=0`, P22, P23, P9, P3, P11 ok (logs/fix2-green-settings-panel.log) |
| flake gone, 8 of 8 at the final head | fix2-proof.sh, 8 serial runs at 007f60e | `q: [fix2-run8-1..8] exit=0` x8, FAIL lines=0 each (logs/fix2-summary.txt:2-9) |
| original race still caught | mutant: success path without `accountSet` | `q: [fix2-mut-no-success-gate] exit=1`, only `FAIL P22` (logs/fix2-mut-no-success-gate.log:26) |
| original race red before (pass 1) | new check, src at 67b762b | `q: [fix1-old-src-new-check] exit=1`, `FAIL P22` (logs/fix1-old-src-new-check.log) |
| nothing weakened | ASSERT-DIFF.txt at 007f60e | assert lines base 145, head 152, 0 base asserts missing; only removed wait line still present with a rethrowing `.catch` |
| build and types | `npm run build` (tsc --noEmit + vite build) | `q: [build] exit=0` (logs/fix2-build.log); `tsc -p worker` ran first in every check run |
| scope | `git diff --stat 351b0fd HEAD` | src/account.tsx, scripts/check-settings-panel.ts, reports/flaky-settings-panel/ only |
