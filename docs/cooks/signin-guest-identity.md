/pstack:poteto-mode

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

## Owned files
New worker/guest-session.ts; worker/directory-http.ts, worker/directory.ts, worker/index.ts, worker/room-guest.ts, worker/room.ts (`guestClaim`, `guestOpen` signatures), worker/room-gig.ts (`inGig` and the live route), worker/room-library.ts (the library route), worker/directory-inbox.ts (chat open and send), worker/usage-limits.ts, src/data-kinds.ts (describe `guests`, the `mls_guest` cookie and `claim_key`; reword the `guest_passes` and `guest_gigs` lines from "the account" to "the account or guest phone"), new scripts/check-guest-identity.ts, scripts/check-guest.ts (the one flip below), package.json (one line). (14 files: one identity must reach every guest route in one PR; a half-open set would let a guest open a gig and not its pack.)

## Rule flips
At 106e0cd: scripts/check-guest.ts:264 `assert.equal(... "/api/guest/claim" ... .status, 401, "nobody joins as a guest signed out: there is no name-only path")` flips to: a claim with no session and no `claimKey` is `400 bad-request`, and with a `claimKey` it joins as a guest (the case at 263-281 keeps its name and its second-account refusal). scripts/check-guest.ts:243 (a signed-out phone makes no pass, `401`) does not flip. Run these too and flip only if this change turns them red, same rule: check-guest.ts 444-452 (a member can't use up a pass), 283-311 (second phone of the same account); scripts/check-sql-audit.ts 652-677 (its guest-route calls; new SQL must pass the audit as written); scripts/check-codes.ts:117 (`bad-kind` for a minted guest code: must stay). Shared helpers that pin the old rule: none in scripts/app-page.ts; `Phone` in scripts/api-session.ts keeps one cookie jar, so a guest phone in the new check is a `new Phone(base)` that never signs up. Find pins again with `node reports/signin-guest-plan-fable/measure-checks.mjs pins guest`. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Nobody plus a live unclaimed pass: claim answers the gig and sets `mls_guest`; the pass's `claimed_by` is a `guest_` id; no `users` row was made (count before and after).
- Lost answer: the same `claimKey` claims again and gets the same guest id; a different key hears `pass-claimed`.
- Each of the 8 guest routes and the socket, with the cookie: allowed for the pass's gig; refused for another gig, another band, a `dm_` room, and when the pass's switch is off (`guest`).
- The sweep: every key of the Worker's `ROUTES` called with only a guest cookie; all but the allow list answer `401` (or `404`). Again with the pass revoked and with it past its end: the allowed ones refuse too (`pass-revoked`, `pass-ended`).
- A session and a guest cookie on one phone: the session wins on every route.
- A guest cookie edited in any of its four parts, a session cookie's value pasted into `mls_guest`, and a guest cookie pasted into `mls_session`: all `401`.
- A band member, signed in, opening the code: `in-band`, as today.
- Rate limit: call 31 of `guest/open` for one code inside a minute: `429 busy` with `Retry-After`; another code still answers.
- Chat: a guest's message is stored under the pass name, or "Guest" when the pass has none; a guest still reads members by first name.
- `GET /api/me` and `POST /api/backup` with only a guest cookie: `401`.
### Tests the reviewer will expect
- Happy path and failure per route; a seeded loop of 500 random cookie strings against `readGuest` (print the failing seed).
- Input variants: a `claimKey` that is empty, too long, or has a character outside base64url; a code with a trailing slash or `?query`.
- No timing bound; no UI in this cook (widths, light and dark: does not apply).
- Also run: build, check:guest, check:guest-pass-cap, check:guest-pass-revoke, check:chat, check:gig-plan, check:api, check:codes, check:join-links, check:sql-audit, check:privacy, check:one-copy, check:portable.
- Bite proof in REPORT: the mutation that turns each case red (for the sweep: add one route to `caller`).

## Evidence checklist
| Objective | One proof |
|---|---|
| a guest is made only by accepting a live pass, and is not an account | check:guest-identity "claim with no account" |
| a lost answer does not lock the guest out | check:guest-identity "same key again" |
| every guest route checks the pass on the server | check:guest-identity "each route" |
| every other route is closed to the cookie | check:guest-identity "sweep" (allowed count printed: 8) |
| cookies cannot stand in for each other | check:guest-identity "cookie kinds" |
| revoke and end close all 8 | check:guest-identity "sweep after revoke" and "sweep after end" |
| rate limit | check:guest-identity "busy" |
| existing guest behaviour for accounts unchanged | check:guest green with only the :264 flip |
| privacy page lists the new table, column and cookie | check:privacy |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-guest-identity worktree off origin/mls-int-20261113, after session-end-keep-data has merged (both edit src/data-kinds.ts). Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets; no hard-coded origin, domain or id (check:portable). No screen is touched in this cook; if one must be, stop and say so (theme tokens only, 44 px hit boxes, no gradients, glows, glassy panels or card stacks would apply). Schema: add, never rewrite; the new table and column are created only when missing, and the down path (ignore them) is written in REPORT. Every new route input is checked; refuse with `Refused` and a machine word. The check starts with `tsc -p worker`. Commit the new check first; each case red on the old code by name, then green 3 runs. Re-pin only the Rule flips sites above, only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-guest-identity/REPORT.md.
