/pstack:poteto-mode

## HANDOFF
GOAL: Sign out really ends that phone's session on the server, a password change or account delete needs the current password, and wrong tries by someone else never lock out the right password.
DECIDED: Hard gate (sign-in, Worker data path). (1) Per-session ids: the signed cookie payload in worker/session.ts gains a random session id `sid` (16 bytes, base64url) after `issuedAt`; a daily renewal keeps the same `sid`. Old cookies with no `sid` still verify. (2) Plain sign-out (`POST /api/auth/sign-out`, worker/directory-account.ts:508-510) writes that `sid` to a new Directory table `revoked_sessions (user_id, sid, until)` (`until` = issuedAt + 90 days; rows past `until` are pruned on write); an old no-`sid` cookie is revoked by its exact `(user_id, version, issuedAt)`. `currentUser` (worker/directory-http.ts:34-37) treats a revoked session as signed out (401), so a copied cookie stops working at once, while the account's other phones stay signed in. Room sockets opened under that session close (record `sid` with `open_rooms` and close only that session's sockets, the way `closeRooms` retries). (3) `POST /api/me/password` (:500-506) needs `currentKey` (the phone's key for the current password) when a password row exists; wrong → `wrong-password` 401, counted as a miss on the name counter. An account with no password row (Google or passkey only) may set its first password only with a session issued in the last 10 minutes, else `reauth-needed` 403 and the phone asks to sign in again. Account delete (worker/account-delete.ts) follows the same rule. (4) Lockout (worker/auth-password.ts, directory-account.ts:483-494): the address counter still runs first; the name-counter wait no longer blocks a correct password: check the key, a match signs in and clears the name counter, a miss during a wait is refused `wait` 429 and still counts.
REJECTED: signing out every phone on plain sign-out (that is Sign out everywhere); a per-name lock that also blocks the owner; storing raw cookies or raw passwords; asking the current password on first-password setup when none exists.
Ruled out: other tabs noticing sign-out (cook tabs-session-end); the sign-in wall (signin-wall, after this merges); session-end screens (PR 264).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-1, V4-2, V4-10 (groovist-qa-2026-12-16, Dec 16 2026) at 5107f3c; Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.
Context budget: 250K, reason: cookie format, three routes, socket close, lockout rule.
Changes: `POST /api/me/password` and account delete need `currentKey` or a fresh session; the password-change form in src/account.tsx gains a "Current password" field; new refusal `reauth-needed`. The Delete account step gains the same Current password field.

## Owned files
src/sign-in-methods.ts (`setPassword` sends `currentKey`, keyed with the salt from the existing `POST /api/auth/password/salt` route); setup lines only in scripts/check-account-delete.ts, scripts/check-delete-account-wipe.ts, scripts/check-password.ts, scripts/check-session-end.ts, scripts/check-setlist-builder.ts (see Rule flips); worker/session.ts, worker/directory-http.ts, worker/directory-account.ts, worker/auth-password.ts, worker/account-delete.ts, worker/refused.ts (new code line), worker/room-members.ts or the room close path only if `sid` must reach it, src/account.tsx (Current password field and messages), src/data-kinds.ts (`revoked_sessions`), new scripts/check-session-security.ts, package.json (one line).

## Rule flips
Setup-only flips (the call now sends `currentKey`; no assert changes meaning): the `/api/me/delete` and `/api/me/password` calls in scripts/check-account-delete.ts (7 sites), scripts/check-delete-account-wipe.ts, scripts/check-password.ts, scripts/check-session-end.ts and scripts/check-setlist-builder.ts. Log each under Rule flips in REPORT. scripts/check-account-delete.ts is not registered (EC-79): run it as `node --experimental-strip-types scripts/check-account-delete.ts` (after `tsc -p worker`) and log the exit code in REPORT.

## Required test cases
- Copy a signed-in cookie, sign out with the original: the copy gets 401 at once; a second phone on the same account stays signed in.
- Renewal keeps the `sid`: a renewed copy of a revoked session is still refused.
- An old no-`sid` cookie (signed straight with the test secret) still signs in, and plain sign-out revokes it.
- Plain sign-out closes that session's open room socket and no other session's.
- Password change with no `currentKey`, or a wrong one: 401, password unchanged, `session_version` unchanged.
- Google-only account: first password with a 2-minute-old session works; with an 11-minute-old session: `reauth-needed` 403.
- Account delete with a wrong `currentKey`: refused, nothing deleted.
- Lockout: after 6 wrong tries on @name from address A, the right password from address B signs in; a wrong try during the wait gets 429.
- The password form at 360/390/768/1024/1280 px, light and dark.
### Tests the reviewer will expect
- A seeded loop of 500 random cookie payloads (old and new shape, tampered bytes): only untampered, unrevoked ones pass; print the failing seed.
- Server-side auth on every changed route; raw requests with and without the cookie.
- Also run: build, check:auth, check:password, check:account, check:account-signout-handles, check:session-end, check:session-probe, check:delete-account-wipe, check:google, check:chat, check:sql-audit, check:privacy, check:setlist-builder.
- Bite proof: drop the revoked check in `currentUser` and show the copy case red.

## Evidence checklist
| Objective | One proof |
|---|---|
| sign-out ends the copied session only | check:session-security "copy refused" |
| renewal cannot revive it | check:session-security "renewed copy" |
| old cookies still work | check:session-security "old cookie" |
| this session's sockets close | check:session-security "socket closes" |
| password change needs the current password | check:session-security "password needs current" |
| first password needs a fresh session | check:session-security "reauth" |
| delete needs the current password | check:session-security "delete needs current" |
| the right password is never locked out | check:session-security "lockout" |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/session-security worktree off origin/mls-int-20261113, after signin-guest-identity has merged (both edit worker/directory-http.ts and src/data-kinds.ts). Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Parameterized SQL only; a new column or table is added only when missing, no row rewritten, down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Never remove, skip or loosen an existing check; re-pin only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/session-security/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/session-security/EDGE-CASES-row.md.
