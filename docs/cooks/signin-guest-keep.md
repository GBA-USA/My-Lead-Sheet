/pstack:poteto-mode

## HANDOFF
GOAL: A guest who creates an account while their pass is still live keeps that gig, under the new account, until the pass's own end; a guest who creates one after the 7 days gets nothing back.
DECIDED: Opus high (Worker data path). New route `POST /api/guest/keep`, in `GUEST_ROUTES` (`worker/room-guest.ts`): it needs a current session (`signedIn`) and a valid guest cookie in the same request. For each `guest_gigs` row of that guest the Directory asks the band's Room to move `claimed_by` from the guest id to the account, in one write, only for passes that are live now (not revoked, not past `expires_at`); `expires_at` and `claimed_at` do not change. An account that is already an active member of that band takes no pass (a member is never a guest); that pass is left as it is. The Directory then moves the `guest_gigs` rows of moved passes to the account, deletes the `guests` row and answers with the cleared guest cookie. Calling it again, or with nothing live, moves nothing and answers `{ moved: 0 }`. The phone calls it once, from `src/guest-phone.ts`, right after an account is set on a phone whose `leadSheetsGuest` key holds a pass; on a `200` it removes the key, and on no answer it tries again at the next launch (at most 3 tries per launch, the cap `useAccount`'s retries use). The guest's earlier chat messages stay under the guest id with the name stored on each message.
REJECTED: bringing back a pass that has ended (Terry decision 8); extending a pass; moving a pass to an account that did not just prove the guest cookie; doing the move inside the sign-up routes (three sign-up paths would each need it).
Ruled out: the reminders and their words (cook signin-guest-reminders); the sign-in screen itself and `src/account.tsx`; `src/App.tsx` (the call starts from `src/guest-phone.ts` on the account change it already watches; if that needs an App.tsx line, stop and say so).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 3.6; Terry decisions 3 and 8 (card t1923s8733, Dec 15 2026 8:10 PM ET).
NEEDS TERRY: plan section 9 Q2, whether a guest who creates an account inside the 7 days keeps the gig to its end. Do not start until CoS writes the answer here. If the answer is no, this cook is dropped and the reminder words already say the gig is not kept.
Context budget: 200K, reason: 6 files, one route, 5 checks.
Changes: new route `POST /api/guest/keep`; a pass can change holder once, from a guest id to an account.

## Owned files
worker/room-guest.ts, worker/room.ts (one new method beside `guestClaim`), src/guest-phone.ts, src/data-kinds.ts (the `guest_passes` line: "or the account the guest made while it was live"), new scripts/check-guest-keep.ts, package.json (one line). `worker/index.ts` is not needed: `/api/guest` is already in `DIRECTORY_PATH`.

## Rule flips
None are planned: today no pass changes holder. Lines that pin "one holder for life" and must stay true for every other caller, at 106e0cd: scripts/check-guest.ts 263-281 "the pass binds to the first account that opens it and a second account with the same code is refused" and 444-452 "a band member or the admin can't use up a guest pass meant for someone else"; the sweep in scripts/check-guest-identity.ts (its allow list of guest-open routes: `POST /api/guest/keep` needs a session, so with only a guest cookie it must answer `401` and the allow list does not grow); scripts/check-sql-audit.ts audits every new SQL statement as written. Storage key touched: `leadSheetsGuest`. Cookie cleared: `mls_guest`, by the Worker only. Anything red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Day 3, guest creates an account: the gig, its pack and (switch on) chat and setlists open under the account; the end is the same millisecond as before; the guest cookie is cleared; the `guests` row is gone.
- Day 8, guest creates an account and the phone calls keep: `{ moved: 0 }`; every gig route refuses `pass-ended`; `POST /api/bands/gig/live` lists nothing.
- A revoked pass on day 3: not moved.
- The account is already a member of that band: the pass is not moved and the member's own access is unchanged.
- The proof is the cookie itself: a session with no guest cookie, a guest cookie that fails its signature, or a guest cookie with no session: `400` or `401`, nothing moved. (Whoever holds both cookies is the guest who just made that account; there is no other proof to ask for.)
- Called twice, and called at once from two tabs: one move, no error on the second.
- The answer is lost: the next launch calls again and ends with the key removed and the gig under the account.
- The admin's Guests panel after the move: the pass shows the account's name as it does for account guests today.
### Tests the reviewer will expect
- Happy path and failure per input; a seeded loop of 500 mixes of live, ended and revoked passes over two bands, checking that only live ones move; print the failing seed.
- No UI change in this cook (widths, light and dark: does not apply).
- Also run: build, check:guest-identity, check:guest-week, check:guest-no-account, check:guest, check:sql-audit, check:privacy.
- Bite proof: the mutation that turns each case red (for "day 8": drop the live test from the move).

## Evidence checklist
| Objective | One proof |
|---|---|
| a live pass moves to the new account with the same end | check:guest-keep "inside the seven days" |
| nothing comes back after day 7 | check:guest-keep "after the seven days" |
| revoked and member cases move nothing | check:guest-keep "not moved" |
| only the guest's own proof moves a pass | check:guest-keep "proof" |
| safe to repeat and to retry | check:guest-keep "twice" and "lost answer" |
| the route is closed to a guest cookie alone | check:guest-identity "sweep" (allowed count still 8) |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-guest-keep worktree off origin/mls-int-20261113, after signin-guest-phone has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No screen is touched in this cook; if one must be, stop and say so (theme tokens only, 44 px hit boxes, no gradients, glows, glassy panels or card stacks would apply). The session is read again in the same synchronous step as the write (`signedIn` in `worker/directory-http.ts` says why). No schema change. Every retry has a cap. The check starts with `tsc -p worker`. Commit the new check first; each case red on the old code by name, then green 3 runs. Any red check outside this cook's new one: `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-guest-keep/REPORT.md.
