## HANDOFF
GOAL: A guest pass can't outlive its gig by months.
DECIDED: Opus high. worker/room-guest.ts fieldsIn (:230-236): besides MAX_PASS_MS, refuse expiresAt later than max(the gig day 00:00 UTC + 15 days 18 hours, now + 8 days) so the picker's gig + 14 (ends 06:00 local next morning) passes in every time zone, reading the gig's date from the room; unknown gig stays refused as today. src/guest-pass.tsx: the Last day picker (:225) gets max = gig date + 14 days; a refused pick shows "Pick a day within two weeks of the gig."
REJECTED: changing Tonight or One week lengths (passEnds, pinned at check-guest.ts:234-235); revoking existing long passes.
Ruled out: gig date window (cook gig-date-window).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-11 (Claude B note, lane 2): MAX_PASS_MS 366 days (room-guest.ts:17,234), no gig bound (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: the Last day picker gets a max; the Worker refuses passes past gig + 14 days.

# REPORT: guest-pass-cap (round 2 fix F9, VET3 V3-11), PR #250

Written by CoS on 2026-12-14 (8:50 AM ET) as the paperwork fix for the laptop verify at 1a0de7e (FAIL, paperwork only). The code was written by Claude Duet on cook/duet-guest-pass-cap (commits 498e831, b09b995, 8fb6c67, 1a0de7e) and pushed by CoS from GBA. Duet's own run logs are not on the laptops, so the proofs below are CoS's own runs on CaptainAwesome and the laptop verify's runs.

## What changed
- worker/room-guest.ts: `latestPassEnd` (:172) = max(gig day 00:00 UTC + 15 days 18 hours, now + 8 days), enforced in `guestRoom.create` (:189) after `requireAdmin` and before the INSERT; refusal `pass-too-long` (400). The cap lives in the Room, not `fieldsIn`, because `fieldsIn` runs in the Directory and the gig date is in the Room. MAX_PASS_MS is kept. Unknown gig still gives not-found.
- src/guest-pass.tsx: `lastPickDay` (:42); the Last day picker gets `max` = gig date + 14 days; an over-max pick shows "Pick a day within two weeks of the gig." (`.account-error`, role=alert) and the button is disabled.
- worker/refused.ts (+1 refusal code) and worker/room.ts (passes `now`): one-line plumbing outside the Owned files, needed by the change.
- scripts/check-guest-pass-cap.ts (new, 10 cases), package.json (+1 script line).

## Bite proof (new check against the old code)
Old code = src/guest-pass.tsx, worker/room-guest.ts, worker/refused.ts, worker/room.ts from c82c5e2 with the new check kept; CHROME = Windows Chrome.
- Old code: exit 1, 8 of 10 FAIL by name (picker max; refused over-max pick; gig today; New York; gig a month ago; 1-year pass; picker; screens). Log: C:\Users\guard\cooks\logs\cos-pr250-bite-old-20261214-084422.log
- "Asia/Tokyo: a picked Last day of gig + 14 is made" and "a non-admin asking for an over-long pass is told not-admin, not pass-too-long" pass on the old code by design: they guard against a cap that is too tight or checked before admin (the round 2 gaps), and they bite on the round 1 code b09b995 (commit 8fb6c67 was committed failing first).
- New code (1a0de7e): exit 0, 10 of 10 ok. Log: C:\Users\guard\cooks\logs\cos-pr250-bite-new-20261214-084441.log
- Laptop verify at 1a0de7e: 10 of 10 ok, exit 0 (C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-cap-verify_20261214-083554\tool-logs\20261214-083822-1566-check-guest-pass-cap.log). Seeded time-zone loop (600 gig/now pairs, 14 zones): 1800 offered choices, 0 refused (C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-cap-verify_20261214-083554\tool-logs\20261214-083806-1205-prop-tz.log); with the Worker slack mutated 18 h to 6 h it finds 121 refused, exit 1 (C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-guest-pass-cap-verify_20261214-083554\tool-logs\20261214-083816-360-prop-tz-mutant.log).

## Also run
- build, check:guest, check:guest-pass-revoke: passed in CI Deep verify run 49294349564 at 1a0de7e (per the laptop verify, state\verify-guest-pass-cap-pr250-findings.md). The diff does not change those checks.

## Rule flips
None. No existing check or assertion was changed or re-pinned.

## Proof-name map
The brief's proof names map to these case names: "gig plus 15 refused" = "gig today: ... refused 400 ..." and "New York: ... gig + 15 is refused 400"; "past gig floor" = "gig a month ago: a pass ending now + 1 day still works (8-day floor) ..."; "picker" = "picker max: ..." and "picker: Last day has max gig + 14 days ...".

## Known nits (P3, left as is)
- A gig more than 14 days past and never ended: the picker min (today) is past its max (gig + 14), so every picked day shows the two-week line; One week still works (the brief chose this max).
- A phone clock more than a day fast can push One week past the Worker's now + 8 days floor for a gig over about a week old.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| cap at gig + 14 days | check:guest-pass-cap "gig today: ... refused 400" and "New York: ... gig + 15 is refused 400" (red on old code, green at 1a0de7e) | PASS | C:\Users\guard\cooks\logs\cos-pr250-bite-new-20261214-084441.log |
| past gig floor | check:guest-pass-cap "gig a month ago: a pass ending now + 1 day still works (8-day floor) ..." (red on old code, green at 1a0de7e) | PASS | C:\Users\guard\cooks\logs\cos-pr250-bite-new-20261214-084441.log |
| picker max | check:guest-pass-cap "picker max: ..." and "picker: Last day has max gig + 14 days ..." (red on old code, green at 1a0de7e) | PASS | C:\Users\guard\cooks\logs\cos-pr250-bite-new-20261214-084441.log |
