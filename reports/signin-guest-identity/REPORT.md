## HANDOFF
GOAL: The Worker can tell who a guest is without an account: accepting a live, unclaimed guest pass with no session gives the phone a signed guest cookie, that cookie opens the pass's gig, pack, live list, setlists, chat and room socket exactly as the pass allows, and every other route stays closed to it.
DECIDED: Opus high (Worker data path and identity). A guest is a second kind of caller, never a `users` row. New `worker/guest-session.ts` signs and reads an `mls_guest` cookie (`<guestId>.<version>.<issuedAt>.<signature>`, HMAC-SHA-256 with `SESSION_SECRET` over `guest:<guestId>.<version>.<issuedAt>`, `Path=/; HttpOnly; Secure; SameSite=Lax`, Max-Age 8 days), importing `cookieValue` and `hmacKey` from `worker/session.ts`. Guest id: `guest_` + 22 base64url characters. New Directory table `guests (guest_id, version, created_at, last_pass_end)`. `Context` gains `guest`; new `caller(c)` in `worker/directory-http.ts` returns the account when the session is current, else the guest whose cookie verifies and whose row has that version, else throws `401 signed-out`. Only these routes move from `signedIn` to `caller`: `POST /api/bands/gig/open`, `/api/bands/gig/pack`, `/api/bands/gig/live`, `/api/bands/library`, `/api/chat/open` and `/api/chat/send` (band rooms only: a guest naming a `dm_` room is refused `403 not-a-member` before `allowRoom`). `POST /api/guest/open` needs no identity. `POST /api/guest/claim` takes an account (as today), a guest cookie, or nobody plus a `claimKey` (22 base64url characters): for nobody the Directory draws a guest id, the Room claims in its one-step write and stores the SHA-256 of the key in a new `guest_passes.claim_key` column (added the way `worker/room-chat.ts:25` adds a column), and only then does the Directory insert `guests` and `guest_gigs` and set the cookie. The same `claimKey` again for the same pass returns the same guest and a fresh cookie. `enterRoom` in `worker/index.ts` accepts the guest cookie for room paths only (never the backup path) through a new Directory method `authorizeGuestRoom(guestId, version, roomId)` that needs a `guest_gigs` row for that band. A guest's chat name is the pass's `name`, or "Guest" when blank. A third traffic kind, `guest`, in `worker/usage-limits.ts`: 30 a minute per code id and 600 a minute globally for `guest/open` and `guest/claim`, refused with the existing `429 busy` reply. Pass length rules do not change here.
REJECTED: a guest account or any `users` row for a guest; a guest sign-in; reading the guest cookie in `signedIn`; a guest id stored in `localStorage` as the proof of identity; trusting a name the guest sends; a "make me a guest" route with no pass.
Ruled out: the flat 7 days and the gig-end rule (cook signin-guest-week); any file under src/ except `src/data-kinds.ts`; moving a pass to an account (cook signin-guest-keep); the session cookie and `worker/session.ts`.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 3 (3.1 to 3.4, 3.7 to 3.9); Terry decisions 3 and the REJECTED line, Dec 15 2026; re-read `worker/room-guest.ts`, `worker/directory-http.ts` and `worker/index.ts` at your start head.
NEEDS TERRY: none to start. The chat name follows the plan's default (plan section 9 Q4); if Terry picks typed names it is a later cook.
Context budget: 300K, reason: 14 files, 13 checks, a route sweep over 85 routes.
Changes: `POST /api/guest/open` and `/api/guest/claim` no longer answer `401` to a phone with no session; six routes and the room socket accept a guest cookie; new table `guests`, new column `guest_passes.claim_key`, new cookie `mls_guest`.

---

# signin-guest-identity report

Branch: built on `claude/sharp-carson-0tblhy` off `origin/mls-int-20261113` at 5107f3c (the session-end-keep-data merge, so `src/data-kinds.ts` already has its edits). This run may push only to that branch, so the work is pushed there. CoS can push it on as `cook/signin-guest-identity` and open the draft PR (see "Delivery" below). Linux cloud session, run by ClaudeDuet's own Switchboard routine. Nothing was merged or deployed, and wrangler ran only in local mode through the checks. Live, main, mls-int, Brian's repo and Cloudflare Access were not touched.

`/pstack:poteto-mode` (the brief's first line) is not available in this session. I worked the brief without it. `context/INDEX.md` lives on the laptop and is not in this container, so I worked from the brief, `docs/PLAN-signin-guest.md` section 3 and the files it names, re-read at 5107f3c.

## What changed

A phone with no account can now accept a live, unclaimed guest pass. It gets a signed `mls_guest` cookie and becomes a guest: a second kind of caller, never a `users` row. That cookie opens the pass's gig, pack, live list, setlists, chat and room socket as far as the pass allows. Every other route answers it exactly as it answers a phone with no cookie.

| File | Change |
|---|---|
| worker/guest-session.ts (new) | `signGuest`, `readGuest`, `guestCookie`, `isGuestId`. Cookie `<guestId>.<version>.<issuedAt>.<sig>`, HMAC-SHA-256 with `SESSION_SECRET` over `guest:<guestId>.<version>.<issuedAt>`, `Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=691200` (8 days). Imports `cookieValue` and `hmacKey` from `worker/session.ts` (one copy). `readGuest` checks the id shape, number shapes and a 32-byte signature before the HMAC, and refuses a cookie past 8 days or issued more than 5 minutes ahead. |
| worker/directory-http.ts | `Context.guest`, read once beside `readSession`. New `currentGuest` (the `guests` row with the cookie's `version`), `caller(c)` (current session, else current guest, else `401 signed-out`) and `callerOrNobody(c)`. A `Refused` with status 429 and `detail.retryAfter` now sends a `Retry-After` header. |
| worker/directory.ts | `ROUTES` exported (for the sweep). `createGuestIdentity` in the constructor. New `authorizeGuestRoom(guestId, version, roomId)`: a current `guests` row plus a `guest_gigs` row for that band. The minute-counter SQL (`countOf`, `bump`, `addDay`) moved to usage-limits.ts unchanged, so the guest gate can use it without importing the Durable Object module. |
| worker/usage-limits.ts | Third kind `guest`: `CODE_GUEST_CALLS = 30` per code id (scope `c:<codeId>`) and `GLOBAL_GUEST_CALLS = 600` per minute, in `admitGuestCall`. `CAPS`, `capsFor` and `decide` answer exactly as before: check:api pins `capsFor({})`, so the guest cap is its own constant. |
| worker/room-guest.ts | `guests` table (`createGuestIdentity`). `guest_passes.claim_key` is added with `addColumns` (the room-chat.ts:25 way). `usable`/`open` take `null` for nobody, and nobody hears `pass-claimed` for a held pass. `claim(..., keyHash)` returns `holder`: the same key hash on a pass held by a guest id returns that guest. The write is still one `UPDATE ... WHERE claimed_by IS NULL` inside `transactionSync`. `guestAuthor` gives a guest's chat name as the pass name, or "Guest". `guest/open` needs no identity. `guest/claim` takes an account, a guest cookie, or nobody plus a `claimKey`. `passOf` applies the code gate after the signature check. |
| worker/room.ts | `guestOpen(userId \| null, ...)`, `guestClaim(..., keyHash)`; `chatPost` passes the author through `guestAuthor`. |
| worker/room-gig.ts | `gig/open` and `gig/pack` call `inGig(c, guestOrAccount)`; `gig/live` uses `caller`. Every other gig route keeps `signedIn`. |
| worker/room-library.ts | `POST /api/bands/library` uses `caller`. |
| worker/directory-inbox.ts | `chat/open` and `chat/send` use `caller` plus `allowCaller`. A guest naming a `dm_` room gets `403 not-a-member` before anything else; an account goes through `allowRoom` as before. |
| worker/index.ts | `roomCaller`: a current session always wins. Otherwise, on a room path only, a guest cookie plus `authorizeGuestRoom`. The backup path never takes a guest. The Room's own `shutOut(sql, id, true)` and `liveGuestGigs` still decide. The connect gate counts the guest id like an account id. |
| src/data-kinds.ts | New `guests` entry, which also describes the `mls_guest` cookie. `guest_passes` now says "the account or guest phone" and describes `claim_key`; `guest_gigs` is reworded the same way; `usage_minute` now also counts per guest code. |
| scripts/check-guest-identity.ts (new), package.json (one line) | 15 named cases; see the Evidence table. |
| scripts/check-guest.ts | The one Rule flip (below). |

Inputs: `claimKey` must be 22 base64url characters when present (empty, 21, 23, a `+` or a number all get `400 bad-request`). Nobody with no `claimKey` gets `400 bad-request`. The code goes through `liveCode` as before, so a trailing `/` or `?query` is `404 bad-code`. A refused claim stores nothing: the `guests`/`guest_gigs` rows and the cookie are written only after the Room says yes.

## Schema and down path

Add only. `guests` is `CREATE TABLE IF NOT EXISTS` (Directory). `guest_passes.claim_key TEXT` is added only when missing (`addColumns`). No row is rewritten. **Down path:** ignore both. Old code never reads `guests` or `claim_key`. A guest id left in `guest_passes.claimed_by` / `guest_gigs.user_id` matches no account, so old code treats that pass as claimed by someone else, and the guest's cookie is ignored (`signedIn` never reads it).

## Rule flips

| Site | Was | Now | Why |
|---|---|---|---|
| scripts/check-guest.ts:264 | a claim with no session is `401` ("nobody joins as a guest signed out") | no session and no `claimKey` is `400 bad-request`; a fresh pass claimed with a `claimKey` joins as a guest and holds an `mls_guest` cookie, not a session. The case keeps its name and its second-account refusal | the brief's flip: a phone with no account may now accept a pass |

Not flipped, green as written: check-guest.ts:243 (a signed-out phone makes no pass, 401), 444-452 (a member can't use up a pass), 283-311 (second phone of the same account); check-sql-audit.ts 652-677; check-codes.ts:117 (`bad-kind` for a minted guest code). check:api `capsFor({})` would have needed a re-pin if `guest` had joined `CAPS`, so the guest cap was kept out of `CAPS` instead. No `REPIN-NEEDED`.

## Red by name, then green

- Commit aab6086 (the check, the package.json line and the :264 flip) on 5107f3c: 15 of 15 cases FAIL by name (`logs/red-on-base-aab6086.log`).
- The final check file, copied onto a clean 5107f3c worktree: 15 of 15 FAIL by name again (`logs/red-on-base.log`).
- HEAD: green 3 runs (`logs/guest-identity-run1..3.log`). The sweep prints: `85 routes, allowed 8, 45 answered 401 signed-out, the rest answered exactly as they answer no cookie`.

**How the sweep judges "closed".** The brief asks for `401` (or `404`) from every other route. 32 of the 77 other routes check their input before identity (`bandIdIn(c.body)` and similar), so a body-less call gets `400` from those whatever the cookie. The sweep therefore sends every route a body filled with the guest's real ids. It requires the guest-cookie answer to equal, status and word, the answer to the same call with no cookie at all, and `/api/me` and `/api/backup` to be `401`. 45 routes answer `401 signed-out`. The rest answer a guest exactly as they answer nobody (`400` input words, `410` code-ended, `302` Google start, `200` sign-in options, `503 not-configured`, `404` preview-enter). A route that reads the guest cookie would answer differently, which is what mutation M1 shows.

## Bite proof

Each mutation was applied alone, check:guest-identity was run, and the mutation was reverted (`reports/signin-guest-identity/mutate.py`, logs `logs/mutations-1.log`, `logs/mutations-2.log`). Every one compiles (`tsc -p worker`) and turns its target case red.

| # | Mutation | Target case | Red |
|---|---|---|---|
| M1 | one more route on `caller`: `gig/list` | sweep | sweep, sweep after end, sweep after revoke |
| M2 | `mls_guest` without `HttpOnly` | claim with no account | claim with no account (+ later cases that use its phone) |
| M3 | the claim-key retry ignored | same key again | same key again |
| M4 | no `dm_` refusal for a guest | each route | each route |
| M5 | `authorizeGuestRoom` skips the band check | socket | socket |
| M6 | guest cookie read before the session | session wins | session wins, in-band, sweep after revoke |
| M7 | `guests.version` not compared | cookie kinds | cookie kinds |
| M8 | a claim key makes a new guest even for a signed-in caller | in-band | in-band, cookie kinds |
| M9 | the guest's chat name not taken from the pass | chat name | chat name |
| M10 | the backup path takes a guest cookie | me and backup | me and backup, readGuest, sweep x3 |
| M11 | 31 calls per code | busy | busy |
| M12 | a pass past its end still live | sweep after end | sweep after end |
| M13 | a revoked pass still live | sweep after revoke | sweep after revoke |
| M14 | no 8-day end on the cookie | readGuest | readGuest, cookie kinds |
| M15 | a looser claim key (`+`, 21 to 23 chars) | claim key and code variants | claim key and code variants |
| M16 | the guest's gig not noted in `guest_gigs` | claim with no account | claim with no account (+ dependants) |

The 500-cookie loop prints its seed on a failure (`GUEST_FUZZ_SEED` replays a run).

## Also run

Logs in `reports/signin-guest-identity/logs/` (HEAD) and `logs/base/` (a clean 5107f3c worktree, same container, same day).

| Check | HEAD | Base 5107f3c | Reading |
|---|---|---|---|
| build | exit 0 | | |
| check:guest-identity | exit 0, 3 runs | 15 of 15 FAIL by name | new check |
| check:guest | 13 ok; every Worker case ok, the :264 flip included; 20 browser cases time out | the same 20 browser cases time out (`logs/base/guest.log`, FAIL lines identical) | Worker side green. Browser side UNPROVEN here: Chrome in this container never finishes "Create account" or shows "tonight's gig card", on the untouched base too |
| check:guest-pass-cap | 8 ok, 2 browser FAIL | identical | environment (browser) |
| check:guest-pass-revoke | 2 ok, 6 browser FAIL | identical | environment (browser) |
| check:chat | 9 ok, then stops at "timed out waiting for the end of Create account" | identical | environment (browser) |
| check:gig-plan | stops at the same Create account timeout | identical | environment (browser) |
| check:api | exit 0 | | green (after keeping the guest cap out of `CAPS`, see Rule flips) |
| check:codes | 6 ok, then the same Create account timeout | identical | environment (browser) |
| check:join-links | 5 ok, browser FAILs | identical ok/FAIL lines | environment (browser) |
| check:sql-audit | exit 0 (20 ok) | | the new SQL passes the audit as written |
| check:privacy | exit 0 | | green at f1a9002 (the first run flagged two new lines with apostrophes, which the page escapes; reworded) |
| check:one-copy | exit 0 | | `cookieValue`/`hmacKey` imported, not copied |
| check:portable | exit 0 | | no origin, domain or id hard-coded |
| scripts/check-usage-limits.ts (not registered in package.json) | 3 ok; "paused room shows busy words" fails: `Cannot find module 'playwright-core'` under a hard-coded `/tmp/pw` | | environment; the three Worker cases (per-account and global caps, pause, daily counter) are green after the counter SQL moved |

**Whoever runs CI Deep verify on Linux should rerun the browser cases** of check:guest, guest-pass-cap, guest-pass-revoke, chat, gig-plan, codes and join-links. This container could not prove them on the base either. The cook touched no file under `src/` except `src/data-kinds.ts` (text only), and none of those cases sends a `claimKey` or an `mls_guest` cookie.

## Delivery

Commits on `claude/sharp-carson-0tblhy` (pushed), on top of 5107f3c:

| Commit | What |
|---|---|
| aab6086 | the new check, its package.json line and the check-guest.ts:264 flip, red by name on 5107f3c |
| 0c976a5 | the Worker change and `src/data-kinds.ts` |
| 0c32dbc | check lint-clean, usage-limits.ts Prettier-formatted, no case or logic change |
| f1a9002 | data-kinds wording for check:privacy |
| (last) | this report, EDGE-CASES-row.md, logs, mutate.py |

The brief asks for branch `cook/signin-guest-identity` and a draft PR into `mls-int-20261113`. This run may push only to its own branch, so CoS (or Terry) can push it on with `git fetch origin claude/sharp-carson-0tblhy && git push origin FETCH_HEAD:refs/heads/cook/signin-guest-identity` and open the draft PR from that branch.

## Not in this cook (follow-ups)

- **The phone.** No file under `src/` except `src/data-kinds.ts` was touched (brief). The app still sends a phone with no account to sign-up. Making the phone send a `claimKey` and keep the `mls_guest` cookie is a later cook.
- **Cleanup** of `guests`/`guest_gigs` 30 days after `last_pass_end` (plan 3.8) is not in this brief's DECIDED. `last_pass_end` is kept up to date so a later cook can add it.
- **Admin's Guests panel.** `named` finds no `users` row for a guest id, so `claimedName` is `null` for a guest. The panel already shows the pass name. "Accepted" with a date needs `claimed_at` (cook signin-guest-week).
- **Pass refusals for library and chat after revoke or end.** These routes answer `403 guest`, not `pass-revoked`/`pass-ended`. `guestIn` gives the pass's own word only for a gig access, as it does today for account guests. `gig/open` and `gig/pack` answer `410 pass-revoked` / `410 pass-ended`; `gig/live` drops the gig; `guest/open` and `guest/claim` answer `410` (the code is stopped on revoke and ends with the pass).
- The `mls_guest` cookie is not renewed. Each claim, including a same-key retry, sets a fresh one for 8 days.

## Evidence

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| a guest is made only by accepting a live pass, and is not an account | check:guest-identity "claim with no account" | PASS | reports/signin-guest-identity/logs/guest-identity-run1.log (also run2, run3) |
| a lost answer does not lock the guest out | check:guest-identity "same key again" | PASS | reports/signin-guest-identity/logs/guest-identity-run1.log |
| every guest route checks the pass on the server | check:guest-identity "each route" (+ "socket") | PASS | reports/signin-guest-identity/logs/guest-identity-run1.log |
| every other route is closed to the cookie | check:guest-identity "sweep" (prints: 85 routes, allowed 8) | PASS | reports/signin-guest-identity/logs/guest-identity-run1.log |
| cookies cannot stand in for each other | check:guest-identity "cookie kinds" (+ "readGuest" 500-cookie loop) | PASS | reports/signin-guest-identity/logs/guest-identity-run1.log |
| revoke and end close all 8 | check:guest-identity "sweep after revoke" and "sweep after end" | PASS | reports/signin-guest-identity/logs/guest-identity-run1.log |
| rate limit | check:guest-identity "busy" | PASS | reports/signin-guest-identity/logs/guest-identity-run1.log |
| existing guest behaviour for accounts unchanged | check:guest green with only the :264 flip | PASS for the Worker cases; UNPROVEN for the browser cases (they time out on the untouched base in this container too) | reports/signin-guest-identity/logs/guest.log |
| privacy page lists the new table, column and cookie | check:privacy | PASS | reports/signin-guest-identity/logs/privacy.log |
