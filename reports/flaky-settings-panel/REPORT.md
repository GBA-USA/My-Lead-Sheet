## HANDOFF
GOAL: check:settings-panel stops failing at P9 ("timed out waiting for signed out") and the P3 and P11 reds after it.
DECIDED (fix pass 1, after the self-verify FAIL at 67b762b): the flake is a REAL-RACE in src/account.tsx. The sheet's opening GET /api/me can answer after the player's Sign out reply. Its success path then ran onAccount(account) and setStep("account"), so the sheet went back to Ana's account with nobody signed in on the server. Fix in src: a reply older than the player's first tap is ignored. Test side: a new case P22 forces that order, and P9's finally signs Bo in when P9 fails, so P3 and P11 (signed in) never inherit a P9 failure.
REJECTED: another test-only round (the judge showed it cannot meet the GOAL); a request counter or AbortController (one boolean ref covers the only race, since the sheet sends /api/me once, at mount).
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE: self-verify findings for 67b762b (runs/My-Lead-Sheet_mlsb-ux-flaky-settings-panel-self-verify_20261212-143743, probe meslow.mjs); round 1 SOURCE: CI runs 48535241768, 48931163788 (logs-shard-2, lines 22-24).
NEEDS TERRY: none
Changes: src/account.tsx (product fix), scripts/check-settings-panel.ts, reports/flaky-settings-panel/.

## Outcome: fixed in src, fix pass 1 of 1

Branch cook/flaky-settings-panel on origin/mls-int-20261113 (a289035). Laptop (Windows 11, Edge as CHROME). Not pushed.

### Finding 1 (P2, REAL-RACE src/account.tsx:239)
- src/account.tsx: one `acted` ref. `go()` and `run()` set it, and they are the only two ways a tap moves the sheet. Both
  handlers of the opening /api/me read check it first and drop the reply, and so does the path after the config wait. A reply
  that lands after the player has tapped is older than the tap, so it no longer brings back the account step, the account in
  App (onAccount), or a stale Google error.
- scripts/check-settings-panel.ts, new case `P22 a late account reply that lands after Sign out does not put the account back
  on the sheet`. It holds the sheet's GET /api/me until 20 ms after the Sign out reply (the order the judge's meslow probe
  used), then asserts the sheet stays at `start`, the server says 401, and the panel's Account group reads `Sign in`. It
  asserts at least one reply was held, so it cannot pass because nothing was late.

### Finding 2 (P2, P9's finally)
- P9 sets `done` at the end of its body. When P9 fails, the finally closes the sheet and then signs Bo in with `pageAs(bo)`,
  the state P3 and P11 (signed in) start from. A failure after the server sign-out therefore stays one FAIL line.

### Nits
- REAL-RACE wording now reads "Sign out was clicked while enabled, and the sheet did not stay signed out".
- EC id: EDGE-CASES-row.md no longer claims EC-146 (hold-setlists-rows proposes it too). The CoS gives the next free id.
- The P3 pre-existing nit (stale account step after a finished sign-out) is the same bug as finding 1 and is fixed with it.

## How it was proven

Paperwork was committed before any proof run (runner rule). Results: see the evidence table, filled in after the runs.

- Fail before: the new check (P22 and the P9 finally) against src/account.tsx at 67b762b, in a scratch tree under %TEMP%.
- Finding 2 fail before / pass after: meslow-p9.mjs (the judge's probe, anchored on P9) on the 67b762b check and on the new
  check, both with the 67b762b src, so P9 still fails and only the finally differs.
- Pass after: the new check and the meslow-p9 copy on the worktree (fixed src).

## Notes for the reviewer

- This round edits src/account.tsx, outside round 1's "test only" scope. The judge routed the finding there ("needs an src/
  fix, not another test-only round"), and the fix brief says "fix the code".
- `pstack:poteto-mode`: loaded this time through the slash command.
- Not run here: the full `npm run verify` (laptop rule) and CI Deep verify (no push).

## QUESTIONS

None.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| finding 1 red before | new check, src at 67b762b (scratch) | pending |
| finding 2 red before | meslow-p9 on the 67b762b check, src at 67b762b | pending |
| finding 2 fixed | meslow-p9 on the new check, src at 67b762b | pending |
| finding 1 fixed | `npm run check:settings-panel` on the worktree | pending |
| CI order on the fixed app | meslow-p9 on the new check, fixed src | pending |
| neighbours | account, account-delete, account-library, ux-passkey-msg-fix, ux-shell-settings, p5-cleanup | pending |
| types | `npx tsc --noEmit -p .`, `npx tsc -p worker --noEmit` | both `exit=0` |
| scope | `git diff --stat origin/mls-int-20261113...HEAD` | pending |
