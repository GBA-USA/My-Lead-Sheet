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


# signin-guest-identity: REPORT

Branch `cook/signin-guest-identity` (local), base `origin/mls-int-20261113` at 5107f3c. Brief: docs/cooks/signin-guest-identity.md at 76ae388.
Built in a Claude Duet board-triggered cloud session (Linux container). This session may push only to `claude/sharp-carson-ht88tf`, so the same commits are pushed there for CoS to open the draft PR into `mls-int-20261113`. Nothing merged, deployed, run against Live or Cloudflare, and no wrangler beyond the local Miniflare that the checks start.

Commits: c01262b (the check, red on the old code), 23e823f (the build and the one Rule flip), 95aced7 (privacy row fix), d896fda (cookie-kinds test fix, Decisions 10), then this report.

## What changed

- **worker/guest-session.ts** (new): `signGuest`, `readGuest`, `guestCookie`, `CLEARED_GUEST_COOKIE`, `newGuestId`, `GUEST_ID`. The cookie is `mls_guest=<guestId>.<version>.<issuedAt>.<signature>`. The signature is HMAC-SHA-256 with `SESSION_SECRET` over `guest:<guestId>.<version>.<issuedAt>`. Attributes: `Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=691200` (8 days). It imports `cookieValue` and `hmacKey` from worker/session.ts (one copy). `readGuest` checks the id shape and whole-number fields before it verifies, and returns null, never throws, for any other string.
- **worker/directory-http.ts**:
  - `Context.guest` is read once in `handleDirectoryRequest`, beside `readSession`.
  - New `Caller` type, plus `callerOrNobody(c)` and `caller(c)`. A current session always wins; otherwise the guest counts only when its `guests` row has the cookie's version; otherwise `401 signed-out`.
  - A `429` Refused with `detail.retryAfter` sets the `Retry-After` header.
- **worker/room-guest.ts**:
  - `guest_passes.claim_key` is added only when missing, through `addColumns` from worker/room-chat.ts (the room-chat.ts:25 way).
  - New Directory table `guests (guest_id, version, created_at, last_pass_end)`, made in `createGuestIndex`.
  - `authorizeGuestRoom(sql, guestId, version, roomId)` needs a current `guests` row and a `guest_gigs` row for that band.
  - `usable`, `open` and `claim` take a null caller ("nobody") and a claim-key hash. Nobody may read an unclaimed pass but never a claimed one. The same key hash lets the phone that took the pass claim it again. `claim` stores `claim_key` in the same one-step `UPDATE ... WHERE claimed_by IS NULL` and answers `holder`.
  - `chatAuthor` gives a no-account guest's post the pass name, or "Guest" when that is blank.
  - The `guest/open` and `guest/claim` routes are rebuilt: open needs no identity. Claim takes an account, a guest cookie, or nobody plus a `claimKey` of 22 base64url characters (anything else is `400 bad-request`).
  - For nobody, the order is: the Directory draws a `guest_` id, the Room claims, and only then does the Directory insert `guests` and `guest_gigs` and set the cookie. A guest-cookie claim refreshes the cookie.
  - `passOf` counts each call per code after the signature check (`admitGuestCall`) and refuses `429 busy` with `retryAfter`.
  - Cleanup: on each guest claim, up to 50 guests whose last pass ended more than 30 days ago are deleted, with their `guest_gigs` rows (plan 3.8).
- **worker/room.ts**:
  - `guestOpen(userId: string | null, ...)` and `guestClaim(..., claimKeyHash)` signatures change.
  - `chatPost` passes the author through `chatAuthor`. This is one line beyond the brief's "signatures" note; see Decisions 1.
- **worker/room-gig.ts**: `gig/open` and `gig/pack` use the new `readGig` (`caller`), and `gig/live` uses `caller(c).id`. Every other gig route keeps `inGig` on `signedIn`.
- **worker/room-library.ts**: `POST /api/bands/library` uses `caller(c).id`.
- **worker/directory-inbox.ts**: `chat/open` and `chat/send` go through the new `allowCaller`. A guest naming a `dm_` room is refused `403 not-a-member` before anything is read. An account goes through `allowRoom` as before, and posts as `who(user)` as before.
- **worker/index.ts**: `enterRoom` gets its caller from the new `roomCaller`. That is the session when the Directory still honours it; otherwise, for room paths only (never the backup), the guest, through `Directory.authorizeGuestRoom`. The connect and probe gates count the guest id the way they count an account id.
- **worker/directory.ts**: `ROUTES` is exported (for the sweep), and there is a new `authorizeGuestRoom` method. The usage-table helpers moved out; see Decisions 2.
- **worker/usage-limits.ts**:
  - New traffic kind `guest`: `CODE_GUEST_CALLS = 30` per code and `GLOBAL_GUEST_CALLS = 600` per minute, plus `codeScope` and `admitGuestCall`.
  - `countOf`, `bump` and `addDay` moved here from directory.ts, unchanged.
  - `capsFor` still answers only `connect` and `backup`, so check:api's deepEqual holds.
- **src/data-kinds.ts**:
  - New `guests` row, which also describes the `mls_guest` cookie.
  - `guest_passes` now says "the account or guest phone" and describes the claim-key hash.
  - `guest_gigs` now says "your account or guest phone".
- **scripts/check-guest-identity.ts** (new), **package.json** (one line), **scripts/check-guest.ts** (the one Rule flip).

## Schema and down path

The changes only add, never rewrite. `guests` is `CREATE TABLE IF NOT EXISTS`. `guest_passes.claim_key TEXT` is added through `addColumns`, only when missing. No row is rewritten.
Down path: older code ignores both. `SELECT *` on `guest_passes` carries one extra column that nothing reads, and nothing reads `guests`. A guest's `guest_passes.claimed_by` is then an id with no account behind it, which old code treats as a pass held by nobody it knows (the admin list shows no name). Old routes refuse the guest cookie as signed out, because `readSession` never parses `mls_guest`.

## Decisions

1. **The chat name is set in the Room** (`chatAuthor` in room-guest.ts, called from `Room.chatPost`). Only the Room holds `guest_passes.name`, and the brief rejects trusting a name sent by the guest. The Directory sends `{ userId: guestId, name: "" }`, and the Room replaces the name. Accounts, including account guests, post under their display name exactly as before. The `room.ts` edit is one call beyond the brief's "signatures" note.
2. **The usage helpers moved to usage-limits.ts.** The guest gate runs inside a Directory route (worker/room-guest.ts). Importing it from directory.ts would make a cycle: directory → room-members → room-guest → directory. Through codes.ts, that cycle reaches `ROUTES` before `BAND_ROUTES` is initialised (a load-order error at Worker start). Moving `countOf`, `bump` and `addDay` unchanged into usage-limits.ts keeps one copy and no cycle. The header comment now says the Directory is still the only writer.
3. **"The session wins" on the socket too.** `Directory.authorizeGuestRoom` takes the session as a fourth argument and refuses the guest path while that session is current. Without it, a signed-in non-member with a guest cookie would enter the room as the guest.
4. **The `mls_guest` cookie is described inside the `guests` privacy row, not as a key of its own.** check:privacy needs every data-kind key to be found as stored by its scan of localStorage, IndexedDB and Worker tables. It does not scan cookies, and `mls_session` is not listed either. A separate `mls_guest` key failed "data kind is still stored somewhere" (logged run, fixed in 95aced7). The page text also avoids apostrophes, because build-privacy escapes them.
5. **The sweep compares, not hard-codes.** The plan says every other route answers `401` (or `404`). On this base, 31 of the 77 other routes check their input before identity, or need none (sign-in itself). With the sweep's body they answer 400, 200, 302 or 503, and the same with no cookie at all. The check pins the stronger rule: outside the 8 allowed routes, a guest cookie gets exactly the answer of no cookie. It prints the 31 routes and their answers, and fails on any 2xx outside the allow list except `/api/auth/*`. A route that moves to `caller` makes the two answers differ, and the check goes red (bite proof row "sweep").
6. **After revoke or end, the 8 refuse as follows**, which the check pins:
   - `gig/open` and `gig/pack`: `410 pass-revoked` or `410 pass-ended`.
   - `guest/open` and `guest/claim`: `410` from the code, `code-stopped` or `code-ended`. Revoke stops the code (room-guest.ts revoke route), and the code ends with the pass, so the code check answers before the Room.
   - `library`, `chat/open` and `chat/send`: `403 guest`.
   - `gig/live`: `200` with no gigs.
   - The socket is refused.
7. **`gig/live` lists only live gigs** (as before). The "each route" case starts the gig from the leader's socket and asserts that the guest's socket hears the state and that the live list names the gig.
8. **Rate limit**: open and claim share one counter per code. The claimKey is checked before the counter, so a malformed request does not use up a code's minute. The busy body also carries `retryAfter`, next to the header.
9. **The Rule flip site is `check-guest.ts:263` at 5107f3c.** The brief names :264 at 106e0cd; it is the same assert.
10. **The cookie-kinds case now edits the first character of the signature, not the last** (d896fda). A 32-byte HMAC is 43 base64url characters, and the last one carries 2 unused bits. Swapping a final `A` and `B` therefore decodes to the same signature, so about 1 run in 32 the "edited" cookie still verified. The first bite run caught it: a mutation that should not have touched that assert turned it red. This is not a weakness in the cookie, because the bytes that are checked are unchanged. The `mls_session` cookie decodes the same way.
11. **`guests.version` is checked, but nothing bumps it yet.** `caller` and `authorizeGuestRoom` refuse a cookie whose version differs from the row. No route changes the version in this cook (the plan has no guest sign-out), so no case can reach that check from outside. Its use comes with a later cook.

## Rule flips

| Check | Line (5107f3c) | Was | Now | Red before flip |
|---|---|---|---|---|
| check:guest | :263, "the pass binds to the first account that opens it..." | signed-out `guest/claim` is `401` ("there is no name-only path") | A signed-out claim with no `claimKey` is `400 bad-request`, and a signed-out phone with a `claimKey` joins (200, cookie `mls_guest=`). The join uses a fresh pass on the brunch gig, so Sam's pass and the second-account refusal stay as they were. The case keeps its name. | Yes: on the build the old assert answers 400, not 401 |

The other sites the brief named stayed green and were not touched: check-guest.ts 243 (a signed-out phone makes no pass, `401`), 444-452 and 283-311; check-sql-audit 652-677; check-codes:117. The `check:guest` Worker cases (13 `ok`) are the same before and after. No REPIN-NEEDED.

## Bite proof

Each case was made red by one mutation, run in a separate worktree and reverted. Raw results: logs/bite-proof.jsonl. On 5107f3c all 14 cases are red (logs/check-guest-identity-red.log).

| Case | Mutation | Red |
|---|---|---|
| random cookies | readGuest skips the HMAC verify | random cookies (prints seed 190), cookie kinds |
| claim with no account | a nobody claim with no claimKey gets a made-up key | claim with no account (+ 4 downstream) |
| same key again | `sameKey = false` in `usable` | same key again |
| each route | `bands/library` back on `signedIn` | each route, sweep, sweep after revoke, sweep after end |
| sweep | `GET /api/chat` on `caller(c)` (one route added to caller) | sweep, sweep after revoke, sweep after end; every per-route case stays green |
| sweep after revoke | `stateOf` ignores `revoked` | sweep after revoke |
| sweep after end | `stateOf` ignores `expires_at` | sweep after end |
| cookie kinds | `readGuest` also reads the `mls_session` cookie | cookie kinds |
| session wins | `callerOrNobody` prefers the guest cookie when both are present | session wins |
| in-band | `usable` drops the in-band refusal | in-band |
| busy | the `admitGuestCall` refusal is ignored | busy |
| chat name | `Room.chatPost` posts the Directory's author unchanged | chat name |
| me and backup | `roomCaller` lets the guest through on the backup path and `authorizeGuestRoom` skips the band row (two edits; either alone is still refused by the other) | me and backup |
| input variants | `CLAIM_KEY` accepts 0-23 characters and `+` | input variants |

## Also run

The "base" column is the same check on untouched 5107f3c, in a separate worktree in this container.

| Check | After | Base 5107f3c | Note |
|---|---|---|---|
| build | pass | | |
| check:guest-identity | pass, 3 of 3 runs, 14/14 | 14/14 red | |
| check:sql-audit | pass | | the new SQL passes as written |
| check:privacy | pass | | after 95aced7 |
| check:one-copy | pass | | |
| check:portable | pass | | |
| check:api | pass | | `capsFor` unchanged |
| check:guest | 13 ok, 21 FAIL | 13 ok, 21 FAIL | identical case-by-case; the 13 Worker cases pass, including the flip |
| check:codes | crash after 6 ok | crash after 6 ok | identical |
| check:chat | crash after 9 ok | crash after 9 ok | identical |
| check:gig-plan | crash, 0 ok | crash, 0 ok | identical |
| check:join-links | 5 ok, 9 FAIL | 5 ok, 9 FAIL | identical |
| check:guest-pass-cap | 8 ok, 2 FAIL | 8 ok, 2 FAIL | identical |
| check:guest-pass-revoke | 2 ok, 6 FAIL | 2 ok, 6 FAIL | identical |

Every red row is red the same way on untouched 5107f3c in this container. They are headless-Chrome screen steps: "timed out waiting for the end of Create account", "tonight's gig card", and "Request was cancelled". Miniflare here also cannot reach workers.cloudflare.com, because the proxy refuses it. This change touches no screen, so those screen steps are UNPROVEN here, not failing because of it. CI Deep verify on Linux is the gate for them.

## Not done / for the next cook

- The phone side: making and keeping the `claimKey`, and the guest phone's screens. This cook touches no file under src/ except data-kinds.ts.
- `CLEARED_GUEST_COOKIE` is exported for the plan's later use; nothing sends it yet. A guest has no sign-out; the band's Revoke is the off switch (plan 3.8).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| a guest is made only by accepting a live pass, and is not an account | check:guest-identity "claim with no account" | PASS | reports/signin-guest-identity/logs/identity-green-1.log |
| a lost answer does not lock the guest out | check:guest-identity "same key again" | PASS | reports/signin-guest-identity/logs/identity-green-1.log |
| every guest route checks the pass on the server | check:guest-identity "each route" | PASS | reports/signin-guest-identity/logs/identity-green-1.log |
| every other route is closed to the cookie | check:guest-identity "sweep" (allowed count printed: 8) | PASS | reports/signin-guest-identity/logs/after/check-guest-identity.log |
| cookies cannot stand in for each other | check:guest-identity "cookie kinds" | PASS | reports/signin-guest-identity/logs/identity-green-1.log |
| revoke and end close all 8 | check:guest-identity "sweep after revoke" and "sweep after end" | PASS | reports/signin-guest-identity/logs/identity-green-1.log |
| rate limit | check:guest-identity "busy" | PASS | reports/signin-guest-identity/logs/identity-green-1.log |
| existing guest behaviour for accounts unchanged | check:guest green with only the :264 flip | PASS for the 13 Worker cases (same as base); UNPROVEN for the 21 screen cases, red identically on base 5107f3c in this container | reports/signin-guest-identity/logs/after/check-guest.log, reports/signin-guest-identity/logs/base/check-guest.log |
| privacy page lists the new table, column and cookie | check:privacy | PASS | reports/signin-guest-identity/logs/after/check-privacy.log |
