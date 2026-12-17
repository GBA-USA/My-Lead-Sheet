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
