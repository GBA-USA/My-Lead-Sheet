## HANDOFF
GOAL: check:settings-panel stops failing at P9, and P3 and P11 no longer inherit it, without the account sheet hiding a sign-out the server reports.
DECIDED (fix pass 2, after the laptop verify FAIL at 351b0fd): the sheet's opening GET /api/me reply is dropped only once the sheet has set the account itself. Every account write in the sheet goes through one `setAccount`, which records that. A tap that changes no account (Delete account, Cancel, Add a way) no longer hides the reply, so a 401 after such a tap signs the panel out again.
DECIDED (fix pass 3, after the laptop verify FAIL at f1fbb30): no product change (CoS: the code fix is right). P24 turns the error-path gate's reason into a check: a stale 401 must not sign out a player who signed in on the same sheet.
REJECTED: only deleting `|| acted.current` from the error path (the verify's suggested fix). It works for V1, but it keeps "any tap" as the rule and leaves a stale 401 able to undo a sign-in made while the reply was held. A request counter or AbortController is also out, because the sheet sends /api/me once, at mount.
DONE MEANS: each of the two pass 3 failing items is FIXED with a check that shows it; REPORT.md ends with the evidence table.
SOURCE: verify of f1fbb30 (wt-verify-pr228/reports/mlsb-ux-flaky-settings-panel-verify/REPORT.md and make-probe.mjs, probe V2).
NEEDS TERRY: none
Changes this pass: scripts/check-settings-panel.ts (P24, +55 lines) and reports/flaky-settings-panel/. No src change.

## Outcome: fixed, fix pass 3

Laptop (Windows 11, Edge as CHROME), worktree wt-fix-deep-pr228, detached at f1fbb30. Commits c248910 (P24), 9bf237b
(EDGE-CASES row, FIX-PROOF, fix3-proof.sh, mut-error-gate.mjs), ca2271f (fix3 logs, ASSERT-DIFF) and the REPORT commit
after them. Not pushed.

### Failing items

1. **P2 CLASS=stale-ui src/account.tsx:249: FIXED in c248910. Proved by `check:settings-panel` case P24.**
   - P24 is the verify's probe V2, pasted as it is (the String.raw body was evaluated, not hand unescaped, and is contained
     verbatim in the check after the V2 to P24 rename). Ana is signed in with the panel open. She taps Account, and the
     sheet's GET /api/me is held. She taps Sign out, the held GET goes out and the server answers 401, she signs in as Bo
     with a password on the same sheet, and then the 401 lands. Bo must still be signed in.
   - Green at c248910: 8 of 8 serial runs `q: [fix3-run8-N] exit=0`, each with P24, P22, P23, P9, P3 and P11 (signed in) ok
     and 0 FAIL lines (logs/fix3-summary.txt:2-9). logs/fix3-run8-1.log:28 reads "P24 info: sheet step=account, sheet says
     Bo=true".
   - Red with the two error-path gates removed (mut-error-gate.mjs swaps only gates 2 and 3, :249 and :253, for
     `if (!live) return;`, and `accountSet.current` reads drop from 5 to 3): `q: [fix3-mut-no-error-gate] exit=1`, with
     P24 as the only FAIL: "the stale 401 signed Bo out on this phone (sheet step=start, sheet says Bo=false ...)"
     (logs/fix3-summary.txt:10-11, logs/fix3-mut-no-error-gate.log:29). P22, P23 and P9 stay ok.
   - Red with base a289035's src/account.tsx (no gates): `q: [fix3-base-src-new-check] exit=1`, FAIL P22 (log:26) and
     FAIL P24 (log:29), P23 and P9 ok (logs/fix3-summary.txt:12-13).
   - The head can't be red. f1fbb30's product code already has the right gates, so the case can only fail against a
     mutant or base src. This is the red the finding asked for.
   - The runner's FIX-PROOF test will log holds=False, and that is expected. Read from the script:
     C:\Users\guard\cooks\laptop-cycle.ps1 Test-FixProof (:1203-1209, Invoke-CheckAt :1179-1198) overlays the files changed
     under scripts/ (and tests, package.json) between the failed head and the new head onto the failed head f1fbb30,
     and needs a non-zero exit there. f1fbb30's src already passes P24, so that run is green. FIX-PROOF.txt now names
     `CHECK=check:settings-panel` exactly. Pass 2's "(case P23, with P22)" suffix caused the runner's "no npm script" error.

2. **P2 CLASS=paperwork reports/flaky-settings-panel/EDGE-CASES-row.md:9: FIXED in 9bf237b.**
   The Test cell now names P22 (late 200 after Sign out), P23 (late 401 after a tap that set no account) and P24 (late 401
   after Sign out and a sign-in as Bo on the same sheet). It states the rule: the opening GET /api/me reply, 200 or 401, is
   dropped only once this sheet has written the account itself (the `accountSet` ref, set only by `setAccount`). The
   Trigger cell reads "drop the opening read's reply only once this sheet has written the account itself, and test the
   401 and 200 replies both ways". The `acted` wording is gone (0 matches), and the header says fix pass 3.

### Scope and what did not change
- Only `check:settings-panel` ran. src/ is unchanged (`git diff --stat f1fbb30 HEAD -- src scripts package.json` shows only
  scripts/check-settings-panel.ts, +55), so no neighbour check covers a changed file. No `npm run verify` (laptop rule).
- The verify's P3 nits (:245 success path still moves a step after a no-account tap; :504 loading screen after P23's
  Cancel; the inverted assert messages in P22 and P23; the fix2-summary "(head has 4)" label) are untouched, because the
  brief says to touch nothing else.

## Fix pass 2 (history)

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
FIX-PROOF.txt: CHECK=check:settings-panel, CLASS=stale-ui. The structure is the encoding. There is one
function (`setAccount`) for "the sheet changed the account", and both reply paths read the one flag it sets. A new account
write in the sheet that skips `setAccount` would leave a late reply able to undo it, and P22 catches that for sign-out.
Since pass 3, each gate has its own case. P22 guards the success gate, P24 guards the error-path gates (:249, :253), and
P23 guards against the gate widening back to "any tap".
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
| pass 3: P24 green, 8 of 8 | fix3-proof.sh, 8 serial runs at c248910 | `q: [fix3-run8-1..8] exit=0` x8, P24 ok=1, FAIL lines=0 each (logs/fix3-summary.txt:2-9) |
| pass 3: P24 red, error-path gates removed | mutant via mut-error-gate.mjs (reads 5 to 3) | `q: [fix3-mut-no-error-gate] exit=1`, only `FAIL P24 ... the stale 401 signed Bo out on this phone` (logs/fix3-summary.txt:11, logs/fix3-mut-no-error-gate.log:29) |
| pass 3: P24 red, base src | new check, src/account.tsx at a289035 | `q: [fix3-base-src-new-check] exit=1`, FAIL P22 and P24 (logs/fix3-summary.txt:13, log:26 and :29) |
| pass 3: nothing weakened | ASSERT-DIFF.txt at c248910 | assert lines base 145, head 157 (152 at f1fbb30), 0 base asserts missing; `check(` cases base 28, head 31; retry or skip words 0/0 |
| pass 3: scope | `git diff --stat f1fbb30 HEAD -- src scripts package.json` | scripts/check-settings-panel.ts only, +55; src/ untouched |
