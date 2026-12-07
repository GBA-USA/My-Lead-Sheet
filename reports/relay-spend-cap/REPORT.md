Spend cap in the mls-rooms Worker. Per-account and global rate limits on room, WebSocket, and backup traffic. A global kill switch that pauses without data loss. A daily usage counter. A clear "Server is busy, try again later" state.

Proofs ran at `104089a`. This report is the commit on top of that, and it does not change the worker. Directory SQLite is the only writer for the account cap and the global cap. `worker/usage-limits.ts` only decides. An open socket is never closed by the limiter.

An account may open 60 room sockets and post 30 backup syncs in one UTC minute. The relay may open 600 sockets and take 300 backup syncs in that minute. The next attempt is HTTP 429 `{"error":"busy"}` with `Retry-After` and `Cache-Control: no-store`. A room GET at the cap returns the same 429 and does not consume a connect. The phone maps `error: "busy"` to close 4429, shows "Server is busy, try again later", and waits 30000 ms. Playwright's clock moved 29 seconds with one upgrade, then one more second opened the second. Screenshot `artifacts/busy-390.png`.

`RELAY_PAUSED=1`, or `POST /api/admin/usage` with `{"paused":true}`, returns 503 `{"error":"busy"}` and `Retry-After: 30` for a new socket and a backup sync. Sign-in still returns 200. A signed-out socket still returns 401. Clearing the flag does not delete the backup row.

One Directory row per UTC day stores connects, non-heartbeat socket messages, backup syncs, bytes, and busy refusals, for 31 days including today. Heartbeats are not messages. A refusal increments busy and does not increment connects or backups. `GET /api/admin/usage` returns those days only when `Authorization: Bearer` matches `ADMIN_TOKEN`. Any other caller, or any other method, gets 404.

One earlier `check:bands` run failed because a fresh band code contained the letters sam. The run logged below passed. No assertion was removed.

| Objective | Proof | Result |
|---|---|---|
| limits | `104089a` `flock /tmp/mls-auth-checks.lock` `tsc -p worker && node --experimental-strip-types scripts/check-usage-limits.ts "per-account and global limits refuse busy"` | pass |
| kill switch | `104089a` `flock /tmp/mls-auth-checks.lock` `node --experimental-strip-types scripts/check-usage-limits.ts "paused refuses sockets and backup, keeps data"` | pass |
| counter + admin | `104089a` `flock /tmp/mls-auth-checks.lock` `node --experimental-strip-types scripts/check-usage-limits.ts "daily counter; admin route needs token"` | pass |
| user-facing | `104089a` Playwright 390x844 hasTouch, `artifacts/busy-390.png`, case `paused room shows busy words` | pass |
| no regression | `104089a` `flock /tmp/mls-auth-checks.lock` `npm run check:api`, `npm run check:backup`, `npm run check:bands` | pass |
