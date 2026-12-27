## HANDOFF
GOAL: A mailed 8-digit code sets a new password and signs out every other phone, and a signed-in account adds or changes its email with a 6-digit code.
DECIDED: Model claude-opus-5-6. after=email-auth-worker. Build PLAN 2.7 and 4 as written, on cook 1's helpers. Reset is one transaction. Adding an email needs the proof a password change needs.
REJECTED: a link; a reply or delay that differs for an unknown address; a reset code that works twice; copying cook 1's helpers; joining accounts by matching addresses.
Ruled out: every file under src/, the running cooks' files, Bands files, deploying, wrangler, any secret's value.
DONE MEANS: every evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: PLAN-email-auth.md in the cooks briefs folder, next to this brief (C:\Users\order\cooks\briefs\PLAN-email-auth.md on GBA, C:\Users\guard\cooks\briefs\PLAN-email-auth.md on CaptainAwesome; outside the repo, read only), sections 2.7, 3.2-3.4, 4, 6.2.
Context budget: 200K, reason: 6 files, one long check.
Changes: new `POST /api/auth/email/forgot`, `/api/auth/email/reset`, `/api/me/email` and `/api/me/email/confirm`. No screen changes.

# email-auth-reset

The four routes work against the mock mail service, and `check:email-reset` passes all 17 cases. One rerun the PLAN names, `check-account-delete`, exits 1, with the same single failure as at the branch point. No mail has been sent through the real Resend.

All code is in 3de6f6a5. The branch point is 0830377d. Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_email-auth-reset_20261227-033031/tool-logs/`.

## Needs a decision

**`check-account-delete` needs the same waiver CoS gave cook 1, or a fix to the script.** I have seen no waiver for this cook.

- It is not an npm script. Only `scripts/check-account-delete.ts` exists, so I ran it directly.
- Its 4 API cases pass. The screen case fails with "timed out waiting for the library", here and at the branch point.
- Cause: the script starts the Worker with accounts required, so the sign-in wall covers the library it waits for. A scratch copy with `ACCOUNT_REQUIRED: ""` and no screenshot files passes all 5 cases on this branch. The copy is deleted.
- The fix is that one setting, in `screenProof`. The script is not one of this cook's files, so I left it alone.
- CoS's waiver for cook 1 is in `cooks/briefs/BRIEF-email-auth-worker-closeout.md`. It covers "this cook" only and says "A later cook fixes that script." I searched the briefs, state and reports folders and found no waiver that names email-auth-reset. No branch in this clone has changed the script since the branch point.

## What changed

| File | Change |
|---|---|
| `worker/auth-email.ts` | The four routes. The steps that check a typed code moved out of the sign-up route into `typedCode` and `spendCode`, which sign-up, reset and add-email all use. |
| `worker/README.md` | The four routes, their answers and refusals. |
| `scripts/check-email-reset.ts` | New, 17 cases. |
| `scripts/verify.sh` | `check:email-reset` added to `AUTH_FAMILY`. |
| `package.json` | The one `check:email-reset` line. |

`worker/directory-account.ts` did not need a new export.

## Where it goes past the PLAN, or the PLAN is silent

- **Changing the address also ends the account's waiting codes.** A reset code mailed to the old address stops working. The PLAN asks for this only on a reset.
- **An add-email code tried from another account is 401 and is used up.** The PLAN says only 401.
- **Adding the address the account already has** gets the notice mail and the usual reply, like any taken address.
- **Reset does the same hashing for an unknown ticket as for a live one,** so the time it takes does not tell them apart.

## Bite proof

Each bug was planted alone in `worker/auth-email.ts`, run with `ONLY=<case>`, and reverted. These runs skipped `tsc`, because some of the bugs leave an unused name. The full check passed again afterwards (`20261227-034644-957-email-reset-final.log`).

| Planted bug | Case that went red | Log |
|---|---|---|
| `queueVersionClose` removed from reset (named in the brief) | `other-phones`: phone A is signed out | 20261227-034430-1809-mutant-no-version-close.log |
| Row kept after use (named in the brief) | `once`: the second use worked | 20261227-034434-1833-mutant-row-kept.log |
| Reset leaves the account's other codes | `once`: an add-email code from before the reset | 20261227-034445-1857-mutant-attach-code-survives-reset.log |
| Reset keeps the wrong-password waits | `waits-cleared` | 20261227-034456-1881-mutant-waits-kept.log |
| Any account can use an add-email code | `wrong-account` | 20261227-034500-1905-mutant-any-account-attaches.log |
| Forgot answers 404 for an unknown address | `no-tell` | 20261227-034503-1929-mutant-forgot-tells.log |
| Forgot waits for the mail service | `no-tell` | 20261227-034508-1953-mutant-forgot-awaits-mail.log |
| Adding an email needs no proof | `add-email`: a wrong `currentKey` | 20261227-034516-1977-mutant-no-proof.log |
| Room sockets not closed at once | `other-phones`: sockets closed within 5 seconds | 20261227-034519-2001-mutant-no-room-close.log |

Two deletes remove a used reset row, the last line of `takeCode` and `dropCodes` in the reset. The "row kept" bug takes out both.

## CPU per try

| Try | CPU | Bar |
|---|---|---|
| Reset, wrong code on a live ticket | 0.298 ms | 2 ms |
| Reset, unknown ticket | 0.187 ms | 2 ms |
| Sign-in, right password (`check:password`, this machine) | 0.251 ms | 2 ms |

Cook 1 recorded 0.579 ms for that sign-in in its own run. Compare the reset with the 0.251 ms measured here.

## Reruns

| Check | Exit | Log |
|---|---|---|
| `npm run build` | 0 | 20261227-033943-876-build.log |
| check:email-reset, before the bite proof | 0 | 20261227-033952-906-email-reset-full.log |
| check:email-reset, after it | 0 | 20261227-034644-957-email-reset-final.log |
| check:email-auth | 0 | 20261227-034043-935-email-auth.log |
| check:password | 0 | 20261227-034118-1250-password.log |
| check:session-security | 0 | 20261227-034253-1279-session-security.log |
| check:guest-identity | 0 | 20261227-034318-1308-guest-identity.log |
| `scripts/check-account-delete.ts` | **1**, screen case only | 20261227-034336-1337-account-delete-head.log |
| The same, at the branch point | **1**, same case | 20261227-033256-1616-baseline-account-delete.log |
| All 5 of its cases with the wall off (scratch copy) | 0 | 20261227-034538-668-account-delete-wall-off.log |
| Extra: check:one-copy, check:portable, check:privacy | 0 | 20261227-034610-777, -034612-807, -034615-837 |
| Extra: check:sql-audit, check:ci-shard, check:edit-cleanup | 0 | 20261227-034626-867, -034632-897, -034633-927 |
| ESLint and Prettier on the two touched `.ts` files | 0 | 20261227-034605-719, -034608-748 |
| `npm run lint:report` | 0 errors, 0 warnings | 20261227-034559-690-lint-report.log |

- package.json has no `lint` script, only `lint:report`. Its one format note is `package.json`, which fails the format check at the branch point too.
- `flock` is not installed on this laptop, so the auth-family checks ran one at a time without the lock.
- The full `npm run verify` was not run, as CLAUDE.md says for laptops.
- UI widths do not apply: no screen code changed.

## For later

- `src/data-kinds.ts` says "If you sign up with an email address" for `account_emails`. An address can now also be added later. `src/` is ruled out here, so this is for cook 3 or the owner.
- CLAUDE.md's list of auth-family checks does not name `check:email-reset`. The PLAN leaves that edit to Terry.

## Process notes

- `pstack:poteto-mode` was not used. The Skill tool refused it in the first session, because only the user can start it.
- The work took two sessions. The first stopped on its context budget after committing 3de6f6a5.
- The deploy and secret search reads every shell command from both sessions, up to when it ran. It found no deploy, push, `wrangler` or `gh` command, and no read of a secrets file. The checks do start the Worker locally with made-up keys.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| reset sets the password and signs in | `reset`, `once`, `once: expired` | PASS | tool-logs/20261227-034644-957-email-reset-final.log |
| every other session ends | `other-phones`; `race`, 40 rounds, only the two serial orders (21 and 19) | PASS | tool-logs/20261227-034644-957-email-reset-final.log |
| no reply tells | `no-tell` (10 replies compared; forgot took 15 ms known, 16 ms unknown, with mail taking 1,500) and `add-taken` | PASS | tool-logs/20261227-034644-957-email-reset-final.log |
| passkey-only accounts | `adds-a-password` | PASS | tool-logs/20261227-034644-957-email-reset-final.log |
| old accounts add an email under proof | `add-email`, `wrong-account` | PASS | tool-logs/20261227-034644-957-email-reset-final.log |
| reset CPU under 2 ms | 0.298 ms and 0.187 ms | PASS | tool-logs/20261227-034644-957-email-reset-final.log |
| no deploy, no secret read | search of both sessions' 40 distinct commands and all logs | PASS | tool-logs/20261227-034806-831-tool-log-grep.log |
| the PLAN's other cases | `limit rule`, `waits-cleared`, `shared-limits` | PASS | tool-logs/20261227-034644-957-email-reset-final.log |
| bite proof | both named bugs turn their case red, and 7 more | PASS | tool-logs/20261227-034430-1809-mutant-no-version-close.log, tool-logs/20261227-034434-1833-mutant-row-kept.log |
| PLAN reruns, 4 of 5 | exit 0 each | PASS | Reruns table above |
| PLAN rerun `check-account-delete` | 4 of 5 cases; the screen case is red here and at the branch point, and passes with the wall off | FAIL, not caused by this branch | tool-logs/20261227-034336-1337-account-delete-head.log |
| a real mail through Resend | needs the live key; ruled out here | UNPROVEN | none |
