/pstack:poteto-mode

## HANDOFF
GOAL: Every guest pass runs a flat 7 days from the moment the guest accepts it, even if its gig ends sooner, and the admin no longer picks a length.
DECIDED: Opus high (Worker data path). `guest_passes` gains `claimed_at INTEGER` (added only when missing, the way `worker/room-chat.ts:25` adds a column). Making a pass: the Worker sets `expires_at` to the invite deadline: the end of the gig's date on the latest clock any phone can be on (UTC−12: `Date.parse(date+"T00:00:00Z") + 36 h`), the mirror of the UTC+14 rule in worker/room-gig.ts `dateIn` (Terry's Q1 answer, card t1962s8884, Dec 16 2026: an unaccepted invite stays open until its gig's date; this replaces the old 7-days-from-making default); an `expiresAt` in the request from an older cached app is accepted and ignored. Accepting: the one-step claim write also sets `claimed_at = now` and `expires_at = now + 7 days`. A pass with a `claimed_at` ends only by time or Revoke: `stateOf`, `usable`, `guestIn`, `holdsLivePass` and `liveGuestGigs` in `worker/room-guest.ts` stop reading the gig's status for it, so the guest keeps an ended gig's setlist, charts and whatever its two switches open until day 7. An invite nobody accepted still cannot be accepted once its gig has ended (`pass-ended`), and `create` still refuses an ended gig (`gig-ended`). A pass claimed before this ships has no `claimed_at`: it keeps its stored end and the old ends-with-the-gig rule, so no ended pass comes back (Terry's Q10 answer, card t1962s8884, Dec 16 2026: passes accepted before the change keep their old end). Day length for checks: a Worker var `GUEST_DAY_MS` (unset means 24 hours), the pattern of `CODE_MINUTE_MS` in `worker/index.ts` `Env`. Removed: `PAST_GIG_MS`, `FLOOR_MS`, `MAX_PASS_MS`, `latestPassEnd`, the `pass-too-long` refusal; on the phone `PassLength`, `passEnds`, `lastPickDay`, `TOO_LONG` and the length picker in `src/guest-pass.tsx`. The Guests panel says "A guest gets 7 days from when they accept." and, on its own line, "An invite stays open until the gig." and lists each pass as "Not accepted yet" or "Accepted" with its end from `endLine`.
REJECTED: any admin-picked length; ending a claimed pass when its gig ends (Terry decision 7); extending a pass; rewriting the end of a pass that was claimed before this ships.
Ruled out: who a guest is (cook signin-guest-identity, merged before this); the guest's own phone screens (cook signin-guest-phone); reminders; Revoke and its confirm (PR 241).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 3.5; Terry decisions 3 and 7 (card t1923s8733, Dec 15 2026 8:10 PM ET).
NEEDS TERRY: none. Answered by Terry, card t1962s8884, Dec 16 2026 10:16 AM ET: Q1, an unaccepted invite stays open until its gig's date and cannot be accepted after the gig ends; Q10, passes accepted before this ships keep their old end.
Context budget: 250K, reason: 11 files, 9 checks, re-pins in three guest checks.
Changes: the pass length picker (Tonight only, One week, date) is removed from the Guests panel; the Worker no longer reads `expiresAt` from `POST /api/bands/guests/create`; refusal `pass-too-long` is gone; check `check:guest-pass-cap` retires.

## Owned files
worker/room-guest.ts, worker/room.ts (the claim write), worker/index.ts (`GUEST_DAY_MS` in `Env`), worker/refused.ts (only if `pass-too-long` has a line there), src/guest-pass.tsx, src/data-kinds.ts (`guest_passes`: add "when it was accepted"), new scripts/check-guest-week.ts, scripts/check-guest.ts, scripts/check-guest-pass-revoke.ts, scripts/check-guest-pass-cap.ts (deleted) and package.json (add `check:guest-week`, remove `check:guest-pass-cap`: two lines, the removal allowed because that check's whole subject is the removed cap).

## Rule flips
At 106e0cd, in scripts/check-guest.ts: 76-79 (the `passEnds` import from the phone) and the case at 229-237 "passEnds: tonight is 6 AM..." are removed (their subject is gone; `check:guest-week` "no picker" replaces them); 238-262 "only the admin makes a guest pass and picks tonight, one week or a date" becomes "only the admin makes a guest pass, and the Worker sets its end" (the `401` at :243 and the not-admin asserts stay); 398-420 "a guest's socket leaves the gig when the pass ends" and its short pass at :401 (`expiresAt: kitEnds`), 569-583, 619-644, 824-835 and its short passes at :827 and :839, 836-906, 922-932: each reaches the end today with a short admin-picked `expiresAt`; flip only the setup, to a Worker started with a short `GUEST_DAY_MS`, and keep every assert. In scripts/check-guest-pass-revoke.ts: 99-101, 170-223 and 408 pass `expiresAt` in setup and read `endLine`; the setup still works (the field is ignored), flip only an assert that reads a picked end. scripts/check-guest-pass-cap.ts: all 29 pinned lines (13-212) pin the gig date + 14 cap; the file is deleted. These pass `expiresAt` in setup only and should stay green untouched; run them and flip nothing unless red for this reason: check:join-links 59-60 and 141-143, check:gig-pack-band 246-265, check:gig-end-first-open 461-472, check:chordpro-phone 1486-1496, check:update-now 490-491, check:gig-check-in 652-653, check:mirror 1024 and 1207, check:sql-audit 652-654. Find them again: `node reports/signin-guest-plan-fable/measure-checks.mjs pins guest`. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- An invite for a gig dated today is still open at 23:00 in UTC−10.
- Accept now: the end is exactly 7 days of `GUEST_DAY_MS` after the claim, whatever `expiresAt` the admin's phone sent.
- The gig ends on day 1: the guest still opens the gig, its pack and (switch on) the chat and setlists on day 6; all refuse `pass-ended` after day 7.
- Not accepted: an invite made 10 days before its gig is still open on day 9; it is refused `pass-ended` once the gig's date has passed, and at once when its gig has ended.
- An old pass (a row with `claimed_by` set and no `claimed_at`, written straight into the table): keeps its stored end and still ends with its gig.
- Revoke on day 2: refused `pass-revoked` at once, as today.
- An older app's request with `expiresAt` far in the future: accepted, and the end is still the Worker's.
- Config: no block of worker/wrangler.jsonc sets `GUEST_DAY_MS` (a short day must never reach Live).
- The Guests panel at 360/390/768/1024/1280 px, light and dark: no picker, the 7-day line on one line at 360 px, each row "Not accepted yet" or "Accepted" with a dated end, every control 44 px.
### Tests the reviewer will expect
- Timing bounds from real event times: the end is not before 7 days and not after 7 days plus the request time.
- A seeded loop of 500 passes with random claim times and gig end times against the real `stateOf` rule; print the failing seed.
- UI: 360/390 px phones, 768/1024 px tablets, 1280 px laptop, light and dark; theme tokens only, no gradients, glows, glassy panels or card stacks.
- Also run: build, check:guest, check:guest-pass-revoke, check:guest-identity, check:join-links, check:gig-pack-band, check:gig-end-first-open, check:sql-audit, check:privacy.
- Bite proof: the mutation that turns each case red (for "gig ends on day 1": put the gig status back into `stateOf`).

## Evidence checklist
| Objective | One proof |
|---|---|
| flat 7 days from accepting | check:guest-week "seven days from accepting" |
| the pass outlives its gig | check:guest-week "gig ends first" |
| an unaccepted invite stays open until the gig's date, never after the gig ends | check:guest-week "not accepted" |
| old passes keep the old rule | check:guest-week "claimed before" |
| no picker; the panel fits | check:guest-week "panel" at five widths, light and dark |
| older apps still make a pass | check:guest-week "old request" |
| the short test day cannot reach Live | check:guest-week "config" |
| guest checks green with only the listed flips | check:guest, check:guest-pass-revoke |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-guest-week worktree off origin/mls-int-20261113, after signin-guest-identity has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. Schema: add the column only when missing, rewrite no row, write the down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Re-pin only the Rule flips sites above, only the assert or setup your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-guest-week/REPORT.md.
