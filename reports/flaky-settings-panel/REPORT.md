## HANDOFF
GOAL: check:settings-panel stops failing at P9 (:853, "timed out waiting for signed out") and the P3 and P11 reds after it.
DECIDED: Test fix. P9 clicks Sign out by script (:852); src/account.tsx:542 disables the button while busy, so an early click does nothing and the 8 s wait ends. The open sheet then covers the Settings door in P3 and P11 (:240). Opus high.
REJECTED: A longer wait at :853 alone; editing P3 or P11 asserts; src/ edits.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (aa362cf, Dec 12): C:\Users\guard\cooks\briefs\plans\2026-12-12-flaky-checks-plan.md; same three FAIL lines on 0b60062 (Dec 10) and 3c63f18 (Dec 12), green on rerun; logs-shard-2 of runs 48535241768, 48931163788.
NEEDS TERRY: none
Ruled out: weakening the covered-door assert at :240.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (test code only).

## Outcome: fixed, test code only, one round

Branch cook/flaky-settings-panel on origin/mls-int-20261113 (a289035). Laptop (Windows 11, Edge as CHROME). Not pushed.

What changed in scripts/check-settings-panel.ts (P9 only, plus two helpers just above it):
- The Sign out click now happens inside one `until(..., "Sign out to be enabled", 15000)`: each poll looks up the button in
  the account sheet and clicks it only when it shows and is not `disabled`, in the same turn as the check, so no click can land
  on a disabled button. A timeout reads `timed out waiting for Sign out to be enabled at <hash> (account sheet data-step=<step>, Sign out disabled|enabled|not shown)`.
- The existing wait at old :853 is unchanged (same expression, "signed out", 8000 ms). If it runs out after an enabled click,
  the line reads `timed out waiting for signed out at <hash> (account sheet data-step=<step>, Sign out <state>): REAL-RACE Sign out was enabled and clicked, and the app did not sign out`.
- P9's body sits in `try { ... } finally { closeAccountSheet() }`. The finally clicks the sheet's Close (or ✕), then Escape if
  it is still open, each with a 3 s best-effort wait, and never throws, so a P9 failure stays one line and P3 and P11 (signed in)
  no longer inherit a sheet over the Settings door.
- No assert, expected value, cap or timeout ceiling changed; no retry or skip (ASSERT-DIFF.txt).

## How it was proven

- Red before, outside: both CI runs named in SOURCE, logs-shard-2/settings-panel.log lines 22-24, the three FAIL lines
  (`P9 ... timed out waiting for signed out at #/settings/songs`, `P3 nothing lost (signed in): ... covered ...`,
  `P11 sizes (signed in): ... covered ...`). Downloaded with `gh run download <run> -n logs-shard-2`.
- The target case never went red here unmutated (base a289035: exit 0). So the CI runs are the red-before, as the brief
  allows, and the PR's CI Deep verify is the outside proof.
- Red before, here: mutate.mjs `busy2s` holds Sign out disabled for 2 s after the sheet opens. On base it gives the same three
  FAIL lines as CI, word for word; on head it is green. That is the decided mechanism, reproduced and fixed.
- The required failure cases: `stuck` (disabled for good) fails P9 alone with `Sign out disabled` in the line; `swallow`
  (enabled, clicked, the app never sees the click) fails P9 alone with `REAL-RACE` in the line. P3 and P11 pass in both.
- Mutants are scratch copies under scripts/zz-mut-*.ts, deleted after each run, never committed.

## Notes for the reviewer

- Root cause, honestly: in src/account.tsx `busy` starts false (:206) and only `run()` (:270) sets it, and P9 starts no run
  before the click. So I could not show, from the code alone, what holds Sign out disabled at that moment on CI. The fix makes
  the disabled case impossible and, if CI still flakes, the new line says which case it is. One other candidate fits the CI
  line: the sheet's mount-time `/api/me` (src/account.tsx:230-239) answering after a fast sign-out would set the step back to
  `account`. That would now print `REAL-RACE ... data-step=account, Sign out enabled`. Not seen here in 8 + 3 runs; not claimed.
- `pstack:poteto-mode`: the Skill tool refuses it (disable-model-invocation, user-invoke only). I worked the brief without it.
- The SOURCE plan path `C:\Users\guard\cooks\briefs\plans\2026-12-12-flaky-checks-plan.md` does not exist on this laptop; I
  worked from the HANDOFF and the two CI logs.
- `npx prettier --check scripts/check-settings-panel.ts` exits 1 at head, and also on the untouched base file, so it is not new
  and not a pass condition. package.json has no lint script.
- Not run here: the full `npm run verify` (laptop rule in CLAUDE.md) and CI Deep verify (no push).
- EDGE-CASES row: EDGE-CASES-row.md (proposed EC-146; the path jail blocks cooks/EDGE-CASES.md).

## QUESTIONS

None. No REAL-RACE seen, no REPIN-NEEDED: every briefed check passed.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| flake gone | `npm run check:settings-panel` 8 of 8, one after another | 8 of 8 `exit=0`, P9, P3 and P11 (signed in) ok in each, 0 FAIL lines (logs/serial-8x-summary.txt, logs/run8-1..8.log) |
| red before (outside) | CI Deep verify shard 2, runs 48535241768 (0b60062) and 48931163788 (3c63f18) | the same three FAIL lines in both, logs-shard-2/settings-panel.log:22-24 |
| red before, fixed (here) | mutate.mjs busy2s on base vs head | base `exit=1` with the three CI lines word for word; head `exit=0` (logs/mut-base-busy2s.log, logs/mut-head-busy2s.log) |
| disabled past 15 s still fails | mutate.mjs stuck on head | `exit=1`, only P9: `... Sign out to be enabled ... (account sheet data-step=account, Sign out disabled)`; P3 and P11 ok (logs/mut-head-stuck2.log) |
| enabled, clicked, ignored is REAL-RACE | mutate.mjs swallow on head | `exit=1`, only P9: `... signed out ... (account sheet data-step=account, Sign out enabled): REAL-RACE ...`; P3 and P11 ok (logs/mut-head-swallow.log) |
| nothing weakened | ASSERT-DIFF.txt vs origin/mls-int-20261113 | 145 assert lines at base and head, identical; "signed out" 8000 ms unchanged; no retry, skip or cap change |
| neighbours | `npm run check:account-library`, `npm run check:p5-cleanup` | both `exit=0` (logs/nb-check_account-library.log, logs/nb-check_p5-cleanup.log) |
| build | `npm run build` | `exit=0` |
| scope | `git diff --stat origin/mls-int-20261113...HEAD` | scripts/check-settings-panel.ts and reports/flaky-settings-panel/ only |
