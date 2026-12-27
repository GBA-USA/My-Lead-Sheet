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

The four routes work against the mock mail service, and `check:email-reset` passes all 17 cases. CoS waived the one red rerun, `check:account-delete`, for this cook (see "Needs a decision"). No mail has been sent through the real Resend.

All code is in 3de6f6a5. The branch point is 0830377d. The third session (the escalated retry) changed only this report. Its logs, marked S2 below, are in `C:/Users/order/cooks/runs/My-Lead-Sheet_email-auth-reset-s2_20261227-035022/tool-logs/`. The others, marked S1, are in `C:/Users/order/cooks/runs/My-Lead-Sheet_email-auth-reset_20261227-033031/tool-logs/`.

## Needs a decision

**Decided: CoS waived `check:account-delete` for this cook (Dec 27 2026).** It is not an npm script, its screen case is red at the branch point 0830377d too, and its 4 API cases pass. The patch below is not applied here; a separate later cook registers and fixes that script. The rest of this section is the question as it was asked.

**Allow the two-file patch below, or waive `check:account-delete` for this cook.** A waiver must also take the name off the queue item. The runner compares those names with package.json (`cooks/queue-io.ps1`, `Resolve-QueueChecks`), so it stops with "unknown check" whatever this branch does.

- **Why I did not apply it:** the brief allows package.json "the `check:email-reset` line only", and the script is not an owned file. CoS rejected both edits for cook 1, waived the check for that cook only, and wrote "A later cook fixes that script" (`cooks/briefs/BRIEF-email-auth-worker-closeout.md`). I found nothing that names this cook as the later one.
- **Why the file fails:** its 4 API cases pass. The screen case starts the Worker with accounts required, so the sign-in wall covers the library it waits for.
- **What the patch does:** adds the npm script, turns the wall off for the screen case, and drops a second screenshot written to `/opt/cursor/artifacts`, a folder outside the repo.
- **Proof:** in a scratch copy of this branch, since deleted, `npm run check:account-delete` exits 0 with all 5 cases. `check:one-copy` and `check:ci-shard` stay green with it.
- **Side effect:** each run rewrites the tracked file `artifacts/delete-confirm-390.png`.

```diff
diff --git a/package.json b/package.json
index 628f7cff..687506b2 100644
--- a/package.json
+++ b/package.json
@@ -7,6 +7,7 @@
                     "build":  "tsc --noEmit \u0026\u0026 vite build",
                     "check:abuse-hardening":  "tsc -p worker && node --experimental-strip-types scripts/check-abuse-hardening.ts",
                     "check:account":  "node --experimental-strip-types scripts/check-account.ts",
+                    "check:account-delete":  "tsc -p worker && node --experimental-strip-types scripts/check-account-delete.ts",
                     "check:account-library":  "tsc -p worker \u0026\u0026 node --experimental-strip-types scripts/check-account-library.ts",
                     "check:account-signout-handles":  "tsc -p worker && node --experimental-strip-types scripts/check-account-signout-handles.ts",
                     "check:api":  "tsc -p worker \u0026\u0026 node --experimental-strip-types scripts/check-api.ts",
diff --git a/scripts/check-account-delete.ts b/scripts/check-account-delete.ts
index 4378121a..b973e81c 100644
--- a/scripts/check-account-delete.ts
+++ b/scripts/check-account-delete.ts
@@ -293,7 +293,7 @@ async function screenProof() {
   let apiBase = "";
   const site = await openSite(root, "check-account-delete", () => apiBase);
   const origin = site.origin.replace("127.0.0.1", "localhost");
-  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost" });
+  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", ACCOUNT_REQUIRED: "" });
   apiBase = base;
   const js = JSON.stringify;
   const until = async (expression: string, what: string, ms = 15000) => {
@@ -334,9 +334,7 @@ async function screenProof() {
     await until(`!document.querySelector(".account-sheet button.account-primary")?.disabled`, "Delete enables");
     const shot = Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64");
     mkdirSync(join(root, "artifacts"), { recursive: true });
-    mkdirSync("/opt/cursor/artifacts", { recursive: true });
     writeFileSync(join(root, "artifacts/delete-confirm-390.png"), shot);
-    writeFileSync("/opt/cursor/artifacts/delete-confirm-390.png", shot);
     const box = await site.evaluate<{ width: number; height: number }>(`({ width: innerWidth, height: innerHeight })`);
     assert.deepEqual(box, { width: 390, height: 844 }, `viewport (${box.width}x${box.height})`);
     assert.equal(await click("Delete"), true, "Delete");
```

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

The third session planted the two named bugs again in a scratch copy: S2 20261227-035655-1630-bite-no-version-close.log and 20261227-035700-1658-bite-row-kept.log, both red. Clean code passed there (20261227-035710-1683-bite-clean-control.log). The logs in the table are S1.

## CPU per try

| Try | S1 | S2 | Bar |
|---|---|---|---|
| Reset, wrong code on a live ticket | 0.298 ms | 0.343 ms | 2 ms |
| Reset, unknown ticket | 0.187 ms | 0.203 ms | 2 ms |
| Sign-in, right password (`check:password`, this machine) | 0.251 ms | 0.281 ms | 2 ms |

Cook 1 recorded 0.579 ms for that sign-in in its own run. Compare the reset with the figures measured here.

## Reruns

| Check | Exit | Log |
|---|---|---|
| `npm run build` | 0 | S2 20261227-035724-1715-build.log |
| `npm run check:email-reset` | 0 | S2 20261227-035111-607-check-email-reset.log |
| `npm run check:email-auth` | 0 | S2 20261227-035202-639-check-email-auth.log |
| `npm run check:password` | 0 | S2 20261227-035231-673-check-password.log |
| `npm run check:session-security` | 0 | S2 20261227-035407-744-check-session-security.log |
| `npm run check:guest-identity` | 0 | S2 20261227-035433-782-check-guest-identity.log |
| `npm run check:account-delete` | **1**, missing script | S2 20261227-035510-820-check-account-delete.log |
| `scripts/check-account-delete.ts`, run directly | **1**, screen case only | S2 20261227-035511-854-account-delete-direct.log |
| The same, at the branch point | **1**, same case | S1 20261227-033256-1616-baseline-account-delete.log |
| `npm run check:account-delete` with the patch (scratch copy) | 0 | S2 20261227-035605-535-account-delete-patched.log |
| check:one-copy, check:ci-shard with the patch (scratch copy) | 0 | S2 20261227-035632-564, -035633-594 |
| ESLint and Prettier on the two touched `.ts` files | 0 | S2 20261227-035638-1787, -035642-1817 |
| Extra: check:one-copy, check:portable, check:privacy | 0 | S1 20261227-034610-777, -034612-807, -034615-837 |
| Extra: check:sql-audit, check:ci-shard, check:edit-cleanup | 0 | S1 20261227-034626-867, -034632-897, -034633-927 |
| `npm run lint:report` | 0 errors, 0 warnings | S1 20261227-034559-690-lint-report.log |

- The close-out session (Dec 27 2026, 4:10 AM ET) ran the first six rows again at 31f46602, once each, and all exited 0. Logs: `C:/Users/order/cooks/runs/My-Lead-Sheet_email-auth-reset_20261227-041026/tool-logs/`. It changed only this report.
- package.json has no `lint` script, only `lint:report`. Its one format note is `package.json`, which fails the format check at the branch point too.
- `flock` is not installed on this laptop, so the auth-family checks ran one at a time without the lock.
- The full `npm run verify` was not run, as CLAUDE.md says for laptops.
- UI widths do not apply: no screen code changed.

## For later

- `src/data-kinds.ts` says "If you sign up with an email address" for `account_emails`. An address can now also be added later. `src/` is ruled out here, so this is for cook 3 or the owner.
- CLAUDE.md's list of auth-family checks does not name `check:email-reset`. The PLAN leaves that edit to Terry.

## Process notes

- `pstack:poteto-mode` was not used. The Skill tool refuses it, because only the user can start it.
- The work took three sessions. The first stopped on its context budget after committing 3de6f6a5, the second on the missing `check:account-delete` script.
- For the first two sessions, the deploy and secret search read every shell command. For the third it read the saved tool logs. My first try there read the runner's `stream.jsonl`, which the path jail logged as WOULD-BLOCK (a protected run record). It found no commands to read, so I do not count it, and I did not try that file again.
- No FIX-PROOF.txt or EDGE-CASES row: no product code was fixed in this retry.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| reset sets the password and signs in | `reset`, `once`, `once: expired` | PASS | S2 20261227-035111-607-check-email-reset.log |
| every other session ends | `other-phones`; `race`, 40 rounds, only the two serial orders (21 and 19) | PASS | same log |
| no reply tells | `no-tell` (10 replies compared; forgot took 17 ms known, 18 ms unknown, with mail taking 1,500) and `add-taken` | PASS | same log |
| passkey-only accounts | `adds-a-password` | PASS | same log |
| old accounts add an email under proof | `add-email`, `wrong-account` | PASS | same log |
| reset CPU under 2 ms | 0.343 ms and 0.203 ms | PASS | same log |
| the PLAN's other cases | `limit rule`, `waits-cleared`, `shared-limits` | PASS | same log |
| no deploy, no secret read | search of the first two sessions' commands and the third's tool logs | PASS | S1 20261227-034806-831-tool-log-grep.log, S2 20261227-035823-569-deploy-secret-grep.log |
| bite proof | both named bugs turn their case red, and 7 more | PASS | S2 20261227-035655-1630-bite-no-version-close.log, 20261227-035700-1658-bite-row-kept.log; S1 for the 7 |
| PLAN reruns, 4 of 5 | exit 0 each | PASS | Reruns table above |
| PLAN rerun `check:account-delete` | no such npm script; run directly, 4 of 5 cases pass, and the red one is red at the branch point too | WAIVED by CoS | S2 20261227-035510-820-check-account-delete.log, 20261227-035511-854-account-delete-direct.log |
| a real mail through Resend | needs the live key; ruled out here | UNPROVEN | none |
