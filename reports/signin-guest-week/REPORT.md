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

---

# signin-guest-week report

Branch `claude/sharp-carson-gyx1e3`, started fresh from `origin/mls-int-20261113` at aa92c0e (signin-guest-identity merged). Run by ClaudeDuet's own Switchboard routine in a Linux cloud container. Nothing was merged or deployed. Wrangler ran only in local mode inside the checks. Live, main, mls-int, Brian's repo and Cloudflare Access were not touched. `worker/wrangler.jsonc` is unchanged.

`/pstack:poteto-mode` and the laptop's `context/INDEX.md` are not in this container. I worked from the brief and the files it names, re-read at aa92c0e.

**Two items stop this short of DONE:** two `REPIN-NEEDED` (below) and one product question in `QUESTIONS.md`. Every other evidence row passes.

## What changed

| File | Change |
|---|---|
| worker/room-guest.ts | `claimed_at INTEGER` added with `addColumns` (only when missing). `create` stores `inviteEnd(gig.date)` = gig's UTC day start + 36 h and ignores any `expiresAt`. `fieldsIn` no longer reads `expiresAt`, so an older app's request is accepted. `claim(..., dayMs)` sets `claimed_at = now` and `expires_at = now + PASS_DAYS * dayMs` in the same one-step `UPDATE ... WHERE claimed_by IS NULL` (a repeated claim changes nothing) and answers the new end. New exported `stateOf(row, gigStatus, now)`: revoked, or ended when `expires_at <= now`, and only for a pass with no `claimed_at` (an invite, or an old pass) also ended when the gig is gone or ended. `passesHeld` and `usable` both use it, so `guestIn`, `guestOpens`, `holdsLivePass`, `liveGuestGigs` and `open`/`claim` all follow one rule. `guestDayMs(value)` reads `GUEST_DAY_MS` (unset or empty = 24 h). Removed `MAX_PASS_MS`, `PAST_GIG_MS`, `FLOOR_MS`, `latestPassEnd`, `pass-too-long`. `GuestPassView` gains `claimedAt`. |
| worker/room.ts | `guestClaim` passes `guestDayMs(this.env.GUEST_DAY_MS)`. |
| worker/index.ts | `GUEST_DAY_MS?: string` in `Env`. |
| worker/refused.ts | `pass-too-long` removed. |
| src/guest-pass.tsx | Picker, `PassLength`, `passEnds`, `lastPickDay`, `TOO_LONG` removed. The create call sends no `expiresAt`. The form and the Guests panel show `WEEK_LINE` and, on its own line, `INVITE_LINE`. Each row reads "Accepted" (plus "Held by <name>" when the Directory knows the account) or "Not accepted yet", with its `endLine`. The two switches sit in a 44 px row (`SWITCH_ROW`, layout only, no colours). The words are exported constants. |
| src/data-kinds.ts | `guest_passes` also keeps "when it was accepted (the guest gets 7 days from then)". |
| scripts/check-guest-week.ts (new), package.json | 11 named cases (Evidence). `check:guest-week` added, `check:guest-pass-cap` removed (two lines). |
| scripts/check-guest-pass-cap.ts | Deleted: its whole subject was the removed cap. |
| scripts/check-guest.ts | Rule flips (below). |

**Two choices the brief did not spell out:**
- `create` answers `409 gig-ended` when the gig's invite deadline has already passed (a gig dated in the past but never ended). Such a pass would be born ended, with a code that had already run out. This uses the brief's existing `gig-ended` refusal and words ("That gig is over.").
- After day 7, `gig/open` and `gig/pack` refuse `410 pass-ended`. `chat/open` and `/api/bands/library` refuse with their existing `403 guest`, as they already did for an ended or revoked pass (see signin-guest-identity's report). check:guest-week asserts they refuse (≥ 400). Changing their word would change what the phone's chat screen does, which this cook does not own.

## Schema and down path

The only change is adding `guest_passes.claimed_at INTEGER`, and only when it is missing. No row is rewritten. A pass accepted before this ships keeps `claimed_at = NULL` and its stored end ("claimed before" proves both by reading the saved table).

**Down path:** old code ignores `claimed_at`. A pass accepted under the new code keeps the 7-day `expires_at` it was given, and old code also ends it with its gig again. Unaccepted invites keep their invite-deadline end, which old code reads as an ordinary end. Nothing has to be undone.

## Rule flips

All in `scripts/check-guest.ts`. Line numbers are at base aa92c0e (the brief's are at 106e0cd).

| Site (aa92c0e) | Was | Now | Why |
|---|---|---|---|
| :54, :74-82 | `PassEnds` type and `passEnds` import from the phone | removed; adds `inviteEnd` (the Worker's rule, for asserts) and `shortDay` | subject gone; check:guest-week "no picker" replaces it |
| :229-236 "passEnds: tonight is 6 AM..." | the picker's lengths | case removed | subject gone (brief) |
| :238-262 "only the admin makes a guest pass and picks tonight, one week or a date" | a past or > 1 year `expiresAt` refused 400; the pass keeps the picked end | renamed "only the admin makes a guest pass, and the Worker sets its end". A past or far `expiresAt` is ignored and the end is `inviteEnd(today)`. Sam's pass sends no end; its end and its code's end are `inviteEnd(today)`. The `not-admin` asserts and the signed-out `401` are kept | the brief's flip |
| :208-219 `makePass` | always sent `expiresAt: now + 1 day` | sends `expiresAt` only when a case passes one | today's phone sends none |
| :398-420 Kit (socket leaves at the end) | `kitEnds = now + 3000` sent as `expiresAt` | runs inside `withShortDay(3000, …)`. `kitEnds` = the claim's answered end. Every assert is kept | brief: short `GUEST_DAY_MS` Worker |
| :588-618 "the pass screen says plainly…" | taps "Tonight only", requires "One week" and "Pick a date" labels; `jo.expiresAt == passEnds(tonight)` | no tap; the label loop keeps the two switches; `jo.expiresAt == inviteEnd(today)` | the picker is gone; this assert read a picked end |
| :619-644 Quinn | `quinnEnds = now + 25 s` sent | `withShortDay(25_000, …)`, Quinn's account made on that Worker, `quinnEnds` = claim's end | brief. One assert stays red: see REPIN-NEEDED |
| :824-835 Noa, :836-857 Ivy | `noaEnds`/`ivyEnds` sent | `withShortDay(20_000 / 50_000, …)`, ends from the claim | brief |
| :862-906 `guestView`/`bandChat`, `chatGuest` | ids fixed at definition; the tonight pass sent `expiresAt = now + lasts` | recomputed when the world swaps (`onSwap`); `expiresAt` = the tonight pass's claimed end | needed so Rue's case can run on the short Worker |
| :922-932 Rue | `guestInBandChat(…, 20_000)` | inside `withShortDay(20_000, …)` | brief |

`withShortDay(lasts, run)` starts a second Worker with `GUEST_DAY_MS = ceil(lasts / 7)`. It sets up the same band there: Terry, Mike, Dana, The Blue Notes, Elks Opener/Closer, Friday set, Friday at the Elks with tonight's gig live and Terry leading. For the case, it points the case's players, ids, sockets and the app's server (`apiBase`) at that Worker, then puts them back and stops it. Every assert in these cases is unchanged. The brief named 569-583 too; at aa92c0e that range is the sign-up cases, which send no `expiresAt` and stayed green untouched.

`scripts/check-guest-pass-revoke.ts`: no flip. It runs on a stub server that falls back to `now + 1 day` when no `expiresAt` is sent. It passes untouched.

Setup-only checks named by the brief, run and green untouched: check:join-links, check:gig-pack-band, check:gig-end-first-open, check:chordpro-phone, check:update-now, check:gig-check-in, check:mirror, check:sql-audit.

## REPIN-NEEDED

- `REPIN-NEEDED check:guest:666 (aa92c0e :636) "and the link says the pass has ended"`. The pass now ends 7 days after it is accepted, but its link (a code with its end signed in) ends when the invite closes. So once an accepted pass ends, its link still lands in the app (302), and the app's pass sheet says "This pass has ended." The landing page's own text no longer does. Every other assert in that case passes (logs/guest-run1.log, logs/guest-run2.log: the same single FAIL). It is a product question, written in `QUESTIONS.md` (Q1, with a recommendation). Not re-pinned.
- `REPIN-NEEDED check:guest-identity:734-739 "sweep after end"`. It makes its short pass with `expiresAt: Date.now() + 4000` and then waits for the pass's listed end. The Worker now ignores that field and the pass lasts 7 days, so the case waits on its own and the check never finishes. logs/guest-identity.log: the 13 cases before it are ok, then the run is stopped at 420 s. The fix is the same setup-only flip used in check:guest: a Worker with a short `GUEST_DAY_MS`. check-guest-identity.ts is not in this cook's owned files or flip list, so I stopped there.

## Red first, then green

- Commit 6f9dbe2 (the new check and its package.json line, on aa92c0e): 11 of 11 cases FAIL by name (`logs/red-on-base.log`).
- The final check file, copied onto a clean aa92c0e worktree: 11 of 11 FAIL by name (`logs/red-on-base-final.log`).
- HEAD: green 3 runs (`logs/guest-week-run1..3.log`).

## Bite proof

`mutate.py` applies each mutation alone in a separate worktree of the cook's commit, runs check:guest-week, and puts the file back (`logs/mutations.log`). Each one compiles and turns its target case red.

| # | Mutation | Target case | Result |
|---|---|---|---|
| M1 | the gig's status back in `stateOf` for every pass (the brief's named mutation) | gig ends first | RED (also seeded loop) |
| M2 | the claim keeps the invite's end | seven days from accepting | RED |
| M3 | 6 days instead of 7 | seven days from accepting | RED (+3) |
| M4 | an invite ends 7 days from making (the old default) | not accepted | RED (+4) |
| M5 | the invite closes at the end of the date in UTC, not UTC−12 | invite today | RED (+7) |
| M6 | an old pass no longer ends with its gig | claimed before | RED (+2) |
| M7 | revoke ignored once a pass is accepted | revoke on day 2 | RED (+1) |
| M8 | a far-future `expiresAt` refused again | old request | RED (+1) |
| M9 | `GUEST_DAY_MS` in the production block of worker/wrangler.jsonc | config | RED |
| M10 | the switches lose their 44 px row | panel | RED |
| M11 | a repeated claim restarts the 7 days | seven days from accepting | RED |
| M12 | rows lose Accepted / Not accepted yet | panel | RED |

The 500-pass loop prints its seed on a failure (`GUEST_WEEK_SEED` replays it).

## Also run

Logs are in `reports/signin-guest-week/logs/`. Every check ran with the sandbox proxy variables unset for that process only (as in signin-signup-ends).

| Check | Result |
|---|---|
| build | exit 0 |
| check:guest-week | exit 0, 3 runs |
| check:guest | 32 ok, 1 FAIL (the REPIN-NEEDED assert above), 2 runs. The browser cases all ran and passed in this container this time |
| check:guest-pass-revoke | exit 0, untouched |
| check:guest-identity | 13 ok, then stops at "sweep after end" (REPIN-NEEDED) |
| check:join-links, check:gig-pack-band, check:gig-end-first-open | exit 0 |
| check:sql-audit | exit 0 (20 ok): the new SQL passes as written |
| check:privacy | exit 0 |
| check:gig-check-in, check:update-now, check:chordpro-phone, check:mirror | exit 0 |

## Not in this cook (follow-ups)

- The pass's own code screen (`PassCode`) still shows `endLine` of the pass just made. That is now the invite's close, not a 7-day end. It could read "An invite stays open until the gig." instead. Left as is: the brief names only the panel's words.
- The guest's own phone screens (cook signin-guest-phone).

## Evidence

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| flat 7 days from accepting | check:guest-week "seven days from accepting" | PASS | reports/signin-guest-week/logs/guest-week-run1.log (also run2, run3) |
| the pass outlives its gig | check:guest-week "gig ends first" | PASS | reports/signin-guest-week/logs/guest-week-run1.log |
| an unaccepted invite stays open until the gig's date, never after the gig ends | check:guest-week "not accepted" (+ "invite today") | PASS | reports/signin-guest-week/logs/guest-week-run1.log |
| old passes keep the old rule | check:guest-week "claimed before" | PASS | reports/signin-guest-week/logs/guest-week-run1.log |
| no picker; the panel fits | check:guest-week "panel" at five widths, light and dark (+ "no picker") | PASS | reports/signin-guest-week/logs/guest-week-run1.log |
| older apps still make a pass | check:guest-week "old request" | PASS | reports/signin-guest-week/logs/guest-week-run1.log |
| the short test day cannot reach Live | check:guest-week "config" | PASS | reports/signin-guest-week/logs/guest-week-run1.log |
| guest checks green with only the listed flips | check:guest, check:guest-pass-revoke | FAIL: check:guest has 1 red assert (REPIN-NEEDED check:guest:666, product question Q1); check:guest-pass-revoke PASS | reports/signin-guest-week/logs/guest-run2.log, reports/signin-guest-week/logs/guest-pass-revoke.log |


## CoS finish after Terry's Q1 answer (Dec 17, 2026, ~8:45 AM ET)

Terry picked option 2 on Q1 (card t2019s9138, 8:23 AM ET): the link lasts invite close + 7 days, the app says when the pass has ended, and the two checks are updated. Branch cook/signin-guest-week, from 04066fe. mls-int-20261113 is still at aa92c0e.

| File | Change |
|---|---|
| worker/room-guest.ts | guests/create stores the code with end = invite close + PASS_DAYS x guestDayMs(GUEST_DAY_MS). On a retry of a pass already accepted, the code row already exists and storeCode keeps it as it was. |
| scripts/check-guest.ts :666 | Re-pin for option 2: the link answers 302 after the pass ends, then the app opened from the link says "This pass has ended". The offline chart asserts after it are unchanged. |
| scripts/check-guest.ts :237 | Pinned "its code ends with it"; now "its link lasts until the invite closes + 7 days". Forced by option 2. |
| scripts/check-guest-week.ts :262 | Pinned "its code lasts as long"; now "its link lasts until the invite closes + 7 days of GUEST_DAY_MS". Forced by option 2. |
| scripts/check-guest-identity.ts :734-739 | Setup only: "sweep after end" runs on a second Worker with a short GUEST_DAY_MS, same band, tonight's gig live. Every assert unchanged. |

Local runs on the box (npm run check:<name>):

| Check | Result |
|---|---|
| build | exit 0 |
| check:guest-week | exit 0, 11 ok |
| check:guest | exit 0, 33 ok |
| check:guest-identity | exit 0, 15 ok (sweep after end now finishes and passes) |
| check:guest-pass-revoke | exit 0, 8 ok |
| check:join-links | exit 0, 14 ok |
| check:gig-pack-band | exit 0, 6 ok |
| check:gig-end-first-open | exit 0, 14 ok |
| check:sql-audit | exit 0, 20 ok |
| check:privacy | exit 0 |
| check:gig-check-in | exit 0, 30 ok |
| check:update-now | exit 0, 21 ok |
| check:chordpro-phone | exit 0, 18 ok |
| check:codes | exit 0, 9 ok |
| check:mirror | exit 1, 3 failed (4, 1, 9: tabs fall back to "Through the server" instead of the Wi-Fi link). The same 3 fail the same way on the base aa92c0e on this box, so this is the box environment, not this cook. Deep verify decides. |

BITE-THROWAWAY lines in scripts/: 0.

Both REPIN-NEEDED items above are now resolved. Evidence row "guest checks green with only the listed flips": PASS.
