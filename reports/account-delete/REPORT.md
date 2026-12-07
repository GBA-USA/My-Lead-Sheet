# Account delete

A signed-in player can delete their account from Settings > Account. The @name stays taken for 30 days. Band songs and setlists stay with the band.

`POST /api/me/delete` requires the current session and `{confirm:"DELETE"}`. A signed-out caller gets 401. The handler leaves every band, bumps the session, closes room sockets, deletes the users row and the sign-in rows, and clears the cookie.

A sole admin with other members hands admin to the longest-standing active member. Public Leave still returns 409 `last-admin`. The mode rides on the sign of `now` passed to the existing `leaveBand` call, because `worker/room.ts` is not this cook's file.

Backup clear is UNPROVEN. `cook/relay-spend-cap` is not on origin, so this branch does not add a Room method and does not delete `backup_items`.

Tip is recorded in the pull request. Proofs ran with `node_modules/.bin/tsc -p worker` and `node --experimental-strip-types scripts/check-account-delete.ts` under `flock /tmp/mls-auth-checks.lock`.

| Objective | Proof | Result |
|---|---|---|
| delete endpoint | check-account-delete "delete removes account and sign-in rows; old session 401" -> tool-logs/delete.log | pass |
| @name hold | check-account-delete "held handle refused day 29, free day 31" -> tool-logs/hold.log | pass |
| bands | check-account-delete "leaves bands; sole admin hands off; setlists stay" -> tool-logs/bands.log | pass |
| backup | check-account-delete "self-room backup rows gone" -> tool-logs/backup.log | UNPROVEN |
| UI | Playwright 390x844 hasTouch: confirm, typed DELETE, signed-out start -> artifacts/delete-confirm-390.png | pass (headless Chrome, touch on, 390x844; Playwright is not installed and package.json was not changed) |
