# Relay spend cap

The mls-rooms Worker refuses a new room socket or a backup sync when that account or the whole relay is over its minute cap. A pause stops the same traffic and does not delete rows.

An account may open 60 room sockets and send 30 backup syncs in one UTC minute. The relay may open 600 sockets and take 300 backup syncs in that minute. The next attempt is HTTP 429 `{"error":"busy"}` with `Retry-After`. The phone treats that as close 4429, shows "Server is busy, try again later", and does not try again before 30 seconds. A socket that is already open stays open.

`RELAY_PAUSED=1`, or the Directory flag set by `POST /api/admin/usage`, returns 503 `{"error":"busy"}` for a new socket and a backup sync. Sign-in still answers.

Directory SQLite keeps one row per UTC day for connects, socket messages, backup syncs, bytes, and busy refusals, for 31 days. Heartbeats are not messages. A refusal does not use up a connect or a backup slot. `GET /api/admin/usage` returns those rows only when `Authorization: Bearer` matches the `ADMIN_TOKEN` secret. Every other caller gets 404.

The code these proofs ran against is `2d97ee3`. `check:bands` failed once because a fresh band code contained the letters "sam", which that check rejects. The rerun passed. No assertion was removed.

| Objective | Proof | Result |
|---|---|---|
| limits | `node --experimental-strip-types scripts/check-usage-limits.ts "per-account and global limits refuse busy"` | pass, `tool-logs/limits.log` |
| kill switch | `node --experimental-strip-types scripts/check-usage-limits.ts "paused refuses sockets and backup, keeps data"` | pass, `tool-logs/pause.log` |
| counter + admin | `node --experimental-strip-types scripts/check-usage-limits.ts "daily counter; admin route needs token"` | pass, `tool-logs/counter.log` |
| user-facing | Playwright 390x844, `hasTouch`, `artifacts/busy-390.png` | pass. The paused room shows "Server is busy, try again later", and the next socket waits 30 seconds |
| no regression | `npm run check:api`, `npm run check:backup`, `npm run check:bands` | pass. `check:bands` passed on the rerun |
