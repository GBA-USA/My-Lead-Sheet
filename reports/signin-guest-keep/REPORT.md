# REPORT: signin-guest-keep

## HANDOFF
GOAL: A guest who creates an account while their pass is still live keeps that gig, under the new account, until the pass's own end; a guest who creates one after the 7 days gets nothing back.
DECIDED: Opus high (Worker data path). New route `POST /api/guest/keep`, in `GUEST_ROUTES` (`worker/room-guest.ts`): it needs a current session (`signedIn`) and a valid guest cookie in the same request. For each `guest_gigs` row of that guest the Directory asks the band's Room to move `claimed_by` from the guest id to the account, in one write, only for passes that are live now (not revoked, not past `expires_at`); `expires_at` and `claimed_at` do not change. An account that is already an active member of that band takes no pass (a member is never a guest); that pass is left as it is. The Directory then moves the `guest_gigs` rows of moved passes to the account, deletes the `guests` row and answers with the cleared guest cookie. Calling it again, or with nothing live, moves nothing and answers `{ moved: 0 }`. The phone calls it once, from `src/guest-phone.ts`, right after an account is set on a phone whose `leadSheetsGuest` key holds a pass; on a `200` it removes the key, and on no answer it tries again at the next launch (at most 3 tries per launch, the cap `useAccount`'s retries use). The guest's earlier chat messages stay under the guest id with the name stored on each message.
REJECTED: bringing back a pass that has ended (Terry decision 8); extending a pass; moving a pass to an account that did not just prove the guest cookie; doing the move inside the sign-up routes (three sign-up paths would each need it).
Ruled out: the reminders and their words (cook signin-guest-reminders); the sign-in screen itself and `src/account.tsx`; `src/App.tsx` (the call starts from `src/guest-phone.ts` on the account change it already watches; if that needs an App.tsx line, stop and say so).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 3.6; Terry decisions 3 and 8 (card t1923s8733, Dec 15 2026 8:10 PM ET).
NEEDS TERRY: none. Answered by Terry, card t1962s8884, Dec 16 2026 10:16 AM ET: Q2, yes, a guest who creates an account inside the 7 days keeps the gig to its end.

(Brief: docs/cooks/signin-guest-keep.md on cos/briefs-signin-batch-20261216 at 7a6ffe6, file last changed at c583e30.)

STATUS: **STOPPED at REPIN-NEEDED** (brief Rules). The build is done; check:guest-keep is 7 of 7 green three runs in a row (seeded loop of 500); every case has a bite; check:guest-identity "sweep" stays at 8 allowed routes. One check outside this cook's own turns red with this change and is green on the base. I did not edit it. CoS decides the next step.
Base: origin/mls-int-20261113 at b91695a222508ea4bc7a891b849b5afefd6584ec. Branch: claude/sharp-carson-4g8gjc (CoS to push it on as cook/signin-guest-keep). Nothing deployed; worker/wrangler.jsonc untouched; ACCOUNT_REQUIRED not set.

## STOP: REPIN-NEEDED (1 check)

- `REPIN-NEEDED check:guest-no-account:356 "the guest home again after sign-out, while the pass lives"` (case "shared phone", sign-up at :334-335). The case has the guest tap **Create account** on the guest home (`app.signUp("Ann Shared")`), then signs out and expects the guest home and its pass back. That is exactly this cook's scenario: a guest who makes an account while the pass is live. With this cook the phone calls `POST /api/guest/keep`, the pass moves to Ann's account, the guest cookie is cleared and the `leadSheetsGuest` key is removed, so after sign-out there is no guest left to show. The old line pins "the pass stays the guest phone's after an account is made on it", the opposite of Q2.
  - Red here: logs/also-guest-no-account.log ("shared phone" only; the other 6 cases ok).
  - Green on b91695a: logs/guest-no-account-on-base.log (7/7).
  - Cause proven: the same head with only the one `keepGuestPasses()` call in `useGuestPhone` removed is 7/7 green (logs/guest-no-account-phone-unwired.log).
  - Likely repin (for CoS to decide, not done): after sign-out, expect no guest home, and instead (signed back in as Ann) the gig opens under the account; or have that case's account sign in to a *different*, already-existing account if the point is a shared phone. Note the server cannot tell the guest from another person on the same phone: the brief's rule is that whoever holds both cookies is the guest.

## What changed

- `worker/room-guest.ts`
  - `guestRoom.keep(band, guestId, accountId, now)`: inside the Room's transaction, moves `claimed_by` from the guest id to the account for each pass the guest holds whose `stateOf` is `live` (`WHERE pass_id = ? AND claimed_by = ?`). `expires_at`, `claimed_at`, `revoked` are not written. An account that is not `shutOut` (an active member) takes nothing. Returns `{ moved, gigIds }`, where `gigIds` is every gig the account follows here on a live pass now, so a retry after a half-finished call can still index them.
  - `POST /api/guest/keep`: `signedIn` first (so a guest cookie alone answers `401 signed-out`, the same as no cookie, and the sweep's allow list stays at 8); no verified guest cookie: `400 bad-request`; a verified cookie whose `guests` row is already gone (kept before, or a second tab): `{ moved: 0 }` and the cleared cookie. Otherwise each band of the guest's `guest_gigs` rows is asked to `guestKeep`; then, with `signedIn` read again in the same synchronous step as the writes, the account's `guest_gigs` rows are added (`INSERT OR IGNORE`), the guest's `guest_gigs` rows and its `guests` row are deleted, and `mls_guest` is cleared (`Max-Age=0`).
  - Reading of the brief: it says the Directory "moves the guest_gigs rows of moved passes"; I also delete the guest's rows for passes that did not move (ended, revoked, member), since the `guests` row goes too and that guest id can never be used again. Nothing for that guest id is reachable afterwards.
- `worker/room.ts`: `guestKeep(guestId, accountId, now)` beside `guestClaim`, in `transactionSync`.
- `src/guest-phone.ts`: `keepGuestPasses(send = fetch)`: does nothing unless the `leadSheetsGuest` record holds a pass; posts `/api/guest/keep`; on 200 removes the key; on no answer (network error) waits 1 s, 2 s and tries again, 3 tries per launch at most (module-level counter); any other answer waits for the next launch. `useGuestPhone(active)` calls it in an effect when `active` is false (App passes `owner === null`, so false means an account is on the phone) and the record holds a pass. **No App.tsx line was needed.**
- `src/data-kinds.ts`: `guest_passes` line: "the account or guest phone that first opened it, or the account the guest made while it was live".
- `scripts/check-guest-keep.ts` (new) and `package.json` `check:guest-keep` (one line).
- No schema change. No new SQL beyond one `UPDATE`, one `INSERT OR IGNORE` and two `DELETE`s, all bound (`check:sql-audit` 0).

Day-8 reading: the brief's case says "every gig route refuses `pass-ended`". Before the account is made the guest cookie gets `410 pass-ended` (asserted). After keep moves nothing, the account holds no pass for that gig, so the Room answers it `403 not-a-member`, not `pass-ended`; making the account hear `pass-ended` would mean tying the ended pass to it, which Q2 and decision 8 rule out. The check asserts every gig route refuses the account (status >= 400) and gig/live lists nothing. Flagging it so CoS can say if the words matter.

## Red first, then green

- Red on b91695a (commit 1, check plus package.json line only): `npm run check:guest-keep` exit 1, **7 of 7 cases FAIL by name** (logs/red-on-base.log): seeded loop (no `guestRoom.keep`), inside the seven days, after the seven days, not moved, proof, twice (route 404 / no 400), lost answer (no `keepGuestPasses`).
- Green on the implementation, 3 runs in a row: exit 0, 7/7 ok each (logs/green-run-1.log, -2, -3).

## Bite proof

Each mutation applied alone to the implementation, check:guest-keep run, file restored (reports/signin-guest-keep/bite-mutations.py, logs/bite.log):

| Mutation | Cases red |
|---|---|
| day8-drop-live-test: move every pass the guest holds, not only `live` ones | seeded loop; after the seven days; not moved |
| day3-end-restarts: the move also writes `claimed_at` | seeded loop; inside the seven days |
| day3-no-index-move: Directory writes no `guest_gigs` rows for the account | inside the seven days; twice |
| member-guard-dropped: no `shutOut` test | seeded loop; not moved |
| proof-guest-cookie-not-required | proof |
| proof-session-not-required (`callerOrNobody` instead of `signedIn`) | proof |
| twice-second-call-refused (gone `guests` row answers 400) | twice; lost answer |
| lost-answer-no-retry | lost answer |
| lost-answer-key-kept (200 does not remove the key) | lost answer |
| lost-answer-uncapped (5 tries) | lost answer |
| phone-not-wired (`useGuestPhone` does not call keep) | lost answer |
| sweep: answer `{ moved: 0 }` to a guest cookie with no session | check:guest-identity "sweep", "sweep after end", "sweep after revoke" (logs/bite-sweep-guest-identity.log) |

## Also run (proxy variables unset, one at a time)

| Check | Exit | Log |
|---|---|---|
| build | 0 | logs/build.log |
| check:guest-identity | 0 (15 ok; sweep: 86 routes, allowed 8) | logs/also-guest-identity.log |
| check:guest-week | 0 | logs/also-guest-week.log |
| check:guest-no-account | **1** ("shared phone", REPIN-NEEDED above; 6 other cases ok) | logs/also-guest-no-account.log |
| check:guest | 0 (33 ok, incl. "the pass binds to the first account..." and "a band member or the admin can't use up a guest pass...", unchanged) | logs/also-guest.log |
| check:sql-audit | 0 | logs/also-sql-audit.log |
| check:privacy | 0 | logs/also-privacy.log |
| check:portable | 0 | logs/also-portable.log |

Box note: the browser checks need Chrome; this box runs as root, so `CHROME` pointed at a scratch wrapper that adds `--no-sandbox` (no repo change). The first pass without it failed only at Chrome start-up.

Not run: the full `npm run verify`; CI is the gate.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| a live pass moves to the new account with the same end | check:guest-keep "inside the seven days" (+ seeded loop, 500) | PASS | reports/signin-guest-keep/logs/green-run-1.log (-2, -3) |
| nothing comes back after day 7 | check:guest-keep "after the seven days" | PASS (account hears 403 not-a-member, not pass-ended; see Day-8 reading) | reports/signin-guest-keep/logs/green-run-1.log |
| revoked and member cases move nothing | check:guest-keep "not moved" | PASS | reports/signin-guest-keep/logs/green-run-1.log |
| only the guest's own proof moves a pass | check:guest-keep "proof" | PASS | reports/signin-guest-keep/logs/green-run-1.log |
| safe to repeat and to retry | check:guest-keep "twice" and "lost answer" | PASS | reports/signin-guest-keep/logs/green-run-1.log |
| the route is closed to a guest cookie alone | check:guest-identity "sweep" (allowed count still 8) | PASS | reports/signin-guest-keep/logs/also-guest-identity.log |
| no other check turns red | also-run list | FAIL: check:guest-no-account:356 REPIN-NEEDED | reports/signin-guest-keep/logs/also-guest-no-account.log |

## Fix Round 1 (approved re-pin, EC-248)

Base: `198e803e4585fc452b43266e9e1a495b5d1bcedd` (the 3 earlier commits kept as ancestors; no rebase, no force-push). Only `scripts/check-guest-no-account.ts` (case "shared phone") and this report changed. No product file touched; nothing deployed.

Re-pin (comment `Re-pin (signin-guest-keep fix round 1)` in the case), to match the Q2 decision:
1. While Ann is signed in: `leadSheetsGuest` is gone, the gig address opens as Ann, `Get ready` is tapped and "Elks Opener" shows (the live pass moved to her new account). The old "sees none of the guest's charts" asserts are dropped.
2. After Ann signs out: no `.guest-home`, `leadSheetsGuest` stays `null`, and the signed-out library shows (Settings offers only Sign in). Replaces the old wait for the guest home.
3. Ann signs back in with Face ID: the gig still opens under her account and no guest key comes back.

Bite: with the one `keepGuestPasses()` call in `useGuestPhone` replaced by a no-op, the re-pinned case fails ("timed out waiting for the guest key gone once the account is on the phone"); restored, it passes.

Exit codes (proxy variables unset, Chrome via a scratch `--no-sandbox` wrapper as before): build 0, check:guest-no-account 0 (twice), check:guest-keep 0, check:guest-identity 0, check:guest-week 0, check:guest 0, check:portable 0.
