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

---

# session-security report

Built off `origin/mls-int-20261113` at d100e79 (signin-guest-phone, signin-guest-identity, signin-guest-week and session-end-keep-data merged). Brief: `docs/cooks/session-security.md` at 7a6ffe6. Linux cloud session, run by ClaudeDuet's own Switchboard routine. Nothing was merged or deployed. Wrangler ran only in local mode, through the checks. Live, main, mls-int, Brian's repo and Cloudflare Access were not touched. `/pstack:poteto-mode` and `context/INDEX.md` are not in this container; I worked from the brief and the files it names. Every check ran with the sandbox proxy variables unset for that process.

## STOP: REPIN-NEEDED (2 checks, 3 asserts)

The build is done and check:session-security is green. These checks are now red, and only on asserts the brief does not list as setup-only flips, so I left them as they are and stopped:

- `REPIN-NEEDED check:password:120 "during the wait even the right password is turned away"`. This assert pins the old rule that the brief's DECIDED (4) reverses: the right password now signs in during a name-counter wait and clears that counter. A re-pin is more than one line, because the wait steps that follow (5, 15, 60, 60) rely on the counter not being cleared. Diagnostic only, not committed: with just lines 119-121 removed, the whole of check:password passes, including the setup flips below and the screen flow (`logs/diagnostic-check-password-without-120.log`).
- `REPIN-NEEDED check:account-signout-handles:213` (Delete) and `:238` (Save password). Both flows run on a password account, so the button stays disabled until Current password is filled in. These are setup lines, but scripts/check-account-signout-handles.ts is not in Owned files or Rule flips. Diagnostic only, not committed: adding `await app.type("Current password", PASSWORD)` before each makes it pass (`logs/diagnostic-account-signout-handles-with-current.log`).

## Delivery

This session can push only to its own branch, `claude/sharp-carson-9ohx1s`. 4 commits on d100e79: the red check, the product code, the Rule flips with logs, then this report. CoS can push it on as `cook/session-security` and open the draft PR into `mls-int-20261113`. I opened no PR.

## What changed

| File | Change |
|---|---|
| worker/session.ts | The cookie payload gains `sid` (16 random bytes, base64url) and `signedInAt` after `issuedAt`: `userId.version.issuedAt.sid.signedInAt.sig` (6 parts). An old 4-part cookie still verifies. The HMAC covers every part, so changing a sid breaks the signature. `sessionKey` is the sid, or `old-<version>-<issuedAt>` for an old cookie. `renewed()` keeps sid and signedInAt (an old cookie's renewal takes its `sessionKey` as its sid, so the original and a renewed copy are one session). `freshSession`: signed in during the last 10 minutes. |
| worker/directory-http.ts | `currentUser` also refuses a session in `revoked_sessions` (401). A sign-in issues a new sid with `signedInAt = now`. Renewal goes through `renewed()`. |
| worker/directory-account.ts | New table `revoked_sessions (user_id, sid, until)` plus an index on `until`. `room_closes` gains `sid TEXT NOT NULL DEFAULT ''`, added only when missing. Plain sign-out (now takes `c`) prunes old rows, revokes this session, queues a sid close for each room in `open_rooms`, and runs `closeRooms`. `POST /api/me/password` checks the proof, stores the password and bumps `session_version` in one transaction. Proof helpers `readProof`/`proofProblem`/`refuseProof`: with a password row, `currentKey` must match, and a wrong one is a miss on the name counter (`wrong-password` 401, or `wait` 429 during a wait). With no password row, the session must be fresh, else `reauth-needed` 403. Sign-in checks the address counter first; the name-counter wait no longer blocks the right password. `authorizeRoom` refuses a revoked sid. `closeRooms` sends a sid row to `closeSession` and any other row to `closeUser`. `bumpSession` keeps its behaviour through the new `queueVersionClose`. |
| worker/account-delete.ts | Same proof as a password change: checked before anything is touched, and again inside the delete transaction. A deleted account's `revoked_sessions` rows are removed with it. |
| worker/room.ts, worker/index.ts, worker/directory.ts | The room close path, so the sid can reach the socket (the brief's allowance). index.ts sends the sid in `X-MLS-Sid` (and strips any the caller sent) and passes it to `authorizeRoom`. The socket attachment stores `sid`. New `Room.closeSession(userId, sid)` closes only that session's sockets. directory.ts: the RPC wrapper takes the sid as an optional 4th argument. |
| src/sign-in-methods.ts | `currentKey(handle, typed)` is keyed with the salt from the existing `POST /api/auth/password/salt`. `setPassword(typed, current?)` sends `currentKey`. No new route. |
| src/account.tsx | "Current password" field on Change password (when the account has a password) and on Delete account (same rule). Save and Delete stay disabled until it is filled in. New words `wrong-current` and `reauth-needed` go through `MESSAGES`. On these two screens a `wrong-password` refusal shows "That current password isn't right." The delete's key is worked out before the request, so a lost salt request is never taken for an unanswered Delete. |
| src/data-kinds.ts | New `revoked_sessions` entry. `room_closes` reworded to cover plain Sign out. |
| scripts/check-session-security.ts (new), package.json (one line) | 10 named cases. |

Decisions inside the brief's scope, for review:
1. **`signedInAt` in the cookie.** Without it, a daily renewal resets `issuedAt`, so a stolen two-day-old copy could turn itself "fresh" with one request and set a first password. Renewals keep `signedInAt`; old cookies and their renewals have 0, so they are never fresh. The "reauth" case proves a renewed session stays not fresh.
2. **`until` is the sign-out time + 90 days**, not `issuedAt` + 90 days. A copy renewed later than the phone that signed out lives up to 90 days from its own renewal, which can only happen before the sign-out, so now + 90 days covers every copy.
3. **No sid column on `open_rooms`.** Plain sign-out sends `closeSession(user, sid)` to every room the account has open, and the Room closes only sockets whose attachment carries that sid. The account's other sessions keep their `open_rooms` rows.
4. **Known gaps, not fixed.** (a) The `room_closes` key is still (user_id, room_id). If a sid close for one session is still queued (its Room RPC failed) when a second session of the same account signs out in the same room, the second close is dropped (`DO NOTHING`). That session's cookie is still revoked; only its live socket stays open until it reconnects. A version close always takes over a pending sid close. (b) The Room keeps no per-sid floor. A socket that passed `authorizeRoom` just before sign-out and attaches just after it is not closed. `authorizeRoom` refuses every later attempt.
5. **"reauth" uses a passkey-only account,** not Google-only: same no-password-row path, with no mock Google needed.
6. **check:auth tamper case "a changed signature"** builds a 4-part string from the new cookie's first four parts, so the sid is now read as the signature. It is still 401 (the HMAC fails), and check:auth is green, but that case no longer tampers with the real signature. check-auth.ts is not mine to change; noted for CoS.

## Rule flips (setup lines only; each call now sends `currentKey` or types Current password; no assert changes meaning)

| Site (at d100e79) | Change |
|---|---|
| scripts/check-account-delete.ts:117 | the delete of the account that just added a password sends `currentKey` |
| scripts/check-account-delete.ts:155 | the password account `heldname` reads its salt and sends `currentKey` |
| scripts/check-password.ts:164 | `recover` sends `currentKey: patKey` (key of the password it just signed in with) |
| scripts/check-password.ts:175 | `keeper` reads its salt and sends `currentKey` for "a brand new passphrase" |
| scripts/check-password.ts:366 (screen flow) | types Current password before New password |
| scripts/check-session-end.ts:638, :728, :742 | type Current password (the mock account has a password way) before New password / Type DELETE |
| scripts/check-save-on-exit.ts:1174 (at 20c42be; outside Owned files, approved by CoS in the fix round) | before the `late` block, Sam signs in again by password through the API (`sam.cookie = (await sessionFor(sam)).cookie`): X21c's `signOutHere()` now revokes Sam's session on the server, so `/api/bands/join` with the old cookie answered 401. The join assert is unchanged |

No flip needed: check-account-delete.ts :92, :101, :114, :235, :273 (signed out, a passkey account's first password with a fresh session, bad-confirm, and passkey-only Terry with a fresh session); check-password.ts :140 and :192-193 (passkey accounts with fresh sessions; the race still yields only the serial outcomes); check-setlist-builder.ts:1716 (fresh session, green as written); check-delete-account-wipe.ts (green as written).

## Fix round (Deep verify run 50131164345, on 20c42be)

- `check:one-copy` (and `check:edit-cleanup` R5, `check:song-start` S11): worker/directory-account.ts was 625 lines, over the 600 cap. Moved the proof helpers (`Proof`, `readProof`, `proofProblem`, `refuseProof`) and what they need (`bytesField`, `Counter`, `waitLeft`, `longestWait`, `recordMiss`) into worker/auth-password.ts, unchanged in behaviour; worker/account-delete.ts now imports the proof helpers from there. worker/directory-account.ts is now 561 lines. scripts/check-one-copy.ts untouched.
- `check:save-on-exit:1177`: setup flip above (Rule flips).
- Local exit codes after the fix (sandbox proxy vars unset): build 0, check:one-copy 0, check:edit-cleanup 0, check:song-start 0, check:save-on-exit 0, check:session-security 0, check:password 0, check:account-signout-handles 0, check:auth 0, check:session-end 0.

## Red first, then green

- Commit 0b6376c (the check and its package.json line, no product code): 10 of 10 cases FAIL by name on d100e79 (`logs/red-on-base.log`, the final check file re-run on a clean d100e79 tree).
- HEAD: green 3 runs, 10 of 10 ok each, cookie-loop seeds 89049236, 89066203, 89083098 (`logs/green-run-1..3.log`).

## Bite proof

Each mutation was applied alone in a scratch worktree, only its case was run, and the mutation was reverted (`logs/bite-proof.md`):

| Case | Mutation | Exit | Result |
|---|---|---|---|
| copy refused | worker/directory-http.ts: drop the revoked check in currentUser | exit 1 | FAIL copy refused: the copied cookie gets 401 at once after Sign out |
| renewed copy | worker/session.ts: renewal mints a new sid | exit 1 | FAIL renewed copy: the renewed cookie keeps the session id |
| old cookie | worker/session.ts: readSession refuses the old 4-part shape | exit 1 | FAIL old cookie: a no-sid cookie signed with the session secret still signs in |
| socket closes | worker/room.ts: closeSession closes nothing | exit 1 | FAIL socket closes: the signed-out session's socket closes |
| password needs current | worker/directory-account.ts: password route skips the proof | exit 1 | FAIL password needs current: no currentKey: 401 |
| reauth | worker/session.ts: every session counts as fresh | exit 1 | FAIL reauth: an 11-minute-old session: reauth-needed 403 |
| delete needs current | worker/account-delete.ts: delete skips the proof (early check) | exit 1 | FAIL delete needs current: a wrong currentKey: refused |
| lockout | worker/directory-account.ts: the name-counter wait blocks before the key is compared again | exit 1 | FAIL lockout: the right password from address B signs in during the wait ({"error":"wait","waitMs":987}) |
| cookie loop | worker/session.ts: new-shape cookies skip the signature check | exit 1 | FAIL cookie loop: seed 88191796: 74 of 500 payloads answered wrong (replay with SEED=88191796) |
| password form | src/account.tsx: Change password drops the Current password field | exit 1 | FAIL password form: Change password asks for the current password first |

## Also run (exit codes; `logs/also-run/`)

| Check | Exit | Note |
|---|---|---|
| build | 0 | |
| check:auth | 0 | |
| check:password | 1 | REPIN-NEEDED :120 (above) |
| check:account | 0 | |
| check:account-signout-handles | 1 | REPIN-NEEDED :213, :238 (above) |
| check:session-end | 0 | after the setup flips (first run 1: the two flows that now need Current password) |
| check:session-probe | 0 | |
| check:delete-account-wipe | 0 | |
| check:google | 0 | |
| check:chat | 0 | |
| check:sql-audit | 0 | |
| check:privacy | 0 | after rewording the new data-kinds line (first run 1: the apostrophe in "phone's" is escaped in the page) |
| check:setlist-builder | 0 | |
| `node --experimental-strip-types scripts/check-account-delete.ts` (after `tsc -p worker`) | 0 | with the setup flips |

## Down path for the new table and column

`DROP INDEX IF EXISTS revoked_sessions_by_until; DROP TABLE IF EXISTS revoked_sessions; ALTER TABLE room_closes DROP COLUMN sid;`. Code from before this cook ignores both, so a rollback may also leave them in place. On rollback, 6-part cookies fail the old 4-part reader, so phones signed in since the deploy must sign in once more. A queued sid close that old code reads becomes `closeUser(user, version)` at the current version, which closes nothing.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| sign-out ends the copied session only | check:session-security "copy refused" | PASS | reports/session-security/logs/green-run-1.log |
| renewal cannot revive it | check:session-security "renewed copy" | PASS | reports/session-security/logs/green-run-1.log |
| old cookies still work | check:session-security "old cookie" | PASS | reports/session-security/logs/green-run-1.log |
| this session's sockets close | check:session-security "socket closes" | PASS | reports/session-security/logs/green-run-1.log |
| password change needs the current password | check:session-security "password needs current" | PASS | reports/session-security/logs/green-run-1.log |
| first password needs a fresh session | check:session-security "reauth" | PASS | reports/session-security/logs/green-run-1.log |
| delete needs the current password | check:session-security "delete needs current" | PASS | reports/session-security/logs/green-run-1.log |
| the right password is never locked out | check:session-security "lockout" | PASS | reports/session-security/logs/green-run-1.log |
