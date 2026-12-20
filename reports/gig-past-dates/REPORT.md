## HANDOFF
GOAL: A band cannot plan a new gig on a day that has already passed, the gig line shows the year when the gig is not in this year, and two reported gig-flow bugs are reproduced before anything is changed for them.
DECIDED: UI and Worker writer (Neon). (1) Server: leave `dateIn` (worker/room-gig.ts:472-477) untouched. Add the past-day check inside `gigRoom.plan` *after* the existing-gig `made` return (worker/room-gig.ts:257), using its `now`, via a new exported helper: refuse a new gig dated before the UTC day of `now - 12 h` (the earliest day any phone can be on, the mirror of its UTC+14 upper bound) with `gig-date-past` 400, and add `"gig-date-past": 400` to `ROOM_REFUSALS` in `worker/refused.ts` so the error crosses from the room to the Directory cleanly. That bound day itself stays allowed, so a phone whose today is behind UTC is never refused its own today. Repeat POST of an existing gig id still returns that gig even if its day has passed, and other changes to an existing past gig (lineup, leader, songs) still work. No "band's day rule" exists today; this is the rule. (2) Form: keep `draftProblem` untouched. Gate Send with the existing `passed` flag in `src/gig-plan.tsx:131` so past days before the phone's `todayOf` keep Send to band off and show the note "Pick today or a later day." (replacing "That day has passed." for a new plan). Today stays allowed. Add `"gig-date-past": "Pick today or a later day."` to the messages map in `src/bands-model.ts:20-35` so the phone never shows a raw error key. (3) Year: `gigLine` (src/gig-plan-model.ts:68-76) takes an optional `now`; with `now`, a date outside `now`'s year shows the year ("Gig · Fri Jan 8, 2027"); without `now` its text is byte-identical to today. The phone callers (gig-plan.tsx:340/:419, gig-view.tsx:345) pass `now`. The Worker's chat text (worker/room-gig.ts:255) keeps calling it without `now`. The next-gig card already shows the year through `shownDate` (next-gig-card.tsx:79); keep its "Date passed" note (next-gig-card.tsx:81) as it is. (4) Reproduce first, fix only if real: "live gig resets to Hold to start after refresh or sign-out mid-gig" (V4-21) and "a gig shows 0 songs" (V4-7). Write a failing check for each one you reproduce; if you cannot reproduce one, write that in REPORT with the steps tried and change nothing for it.
Decisions locked (planning grill): server lower bound = UTC day of `now - 12 h` inside `gigRoom.plan` after `made` return (not `dateIn`); form gates Send via `passed` flag (not `draftProblem`) using the phone's own `todayOf`; today allowed; `gig-date-past` in `ROOM_REFUSALS` and `src/bands-model.ts` messages map; the year goes on `gigLine` with optional `now`, not on the next-gig card; V4-21 and V4-7 reproduce first (prebatch review Dec 16 2026 1:48 PM ET re-scope + Dec 19 2026 10:14 AM ET prebatch review fixes; Terry go on NEXT-BATCH-PLAN v3, t1971u, Dec 16 2026).
REJECTED: putting the past check in `dateIn`; putting past-day refusal in `draftProblem`; deleting past gigs; changing how ended gigs are listed; a server time zone or "band's day" lookup; refusing a repeat send of an existing gig id; changing the next-gig card.
Ruled out: guest pass end rules (guest chain); sign-in flips (signin-flip-bands, merged before this); making fixed check dates relative (gig-dates-relative PR #284 and gig-dates-relative-2, both merged before this).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-14, V4-21, V4-7 at 5107f3c; prebatch review Dec 16 2026 1:48 PM ET (gig-past-dates FAIL, re-scope J4a/J4b); prebatch review Dec 19 2026 10:14 AM ET (m_mxuk4808ec1e0fb43e); PR #284 gig-dates-relative merged 329325b9; Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.

# gig-past-dates: REPORT (PR #288, fix round 1)

Branch `cook/gig-past-dates`. Base `33f4aea` (merge of PR #286). Failed laptop verify at `b37acb7`. This fix round adds one commit on top of `b37acb7`. Run day 2026-12-19, Windows laptop, Edge headless through `CHROME`.

Log folders:
- `F/` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-past-dates-fix_20261219-212225/tool-logs/` (this fix round)
- `V/` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-gig-past-dates-verify_20261219-211034/tool-logs/` (the failed verify)

## What changed in this fix round

- `scripts/check-gig-past-dates.ts`, the PR's own new check. No existing check was touched.
  - The one "live reset" (V4-21) case is split in two: "after refresh" and "session ends (401) mid-gig, the leader signs back in".
  - The sign-out case first proves the state it tests. It waits for `leadSheetsSessionEnded` to be set while the gig route stays on screen, then for the strip to be back on "leading" with the key cleared. It records both phases and asserts them together, so a flash in the first phase cannot hide the second.
  - New case "zero songs" (V4-7).
- `reports/gig-past-dates/REPORT.md` (this file) and `reports/gig-past-dates/EDGE-CASES-row.md`.
- Product code: none changed in this round. `src/` and `worker/` are byte-identical to `b37acb7`.

## Failing items from the verify

| Item | Answer | Proof |
|---|---|---|
| P2-1 REPORT missing | FIXED in the fix commit on top of `b37acb7` | This file: HANDOFF first, red-on-old-code per case, 3 green runs, down path, log path in every EVIDENCE row |
| P2-2 Rule flips not logged | FIXED in the fix commit | "Rule flips" table below lists every CoS re-pin in `b37acb7`, with the 3 renamed cases. `check:gig-date-window` and `check:gig-date-display` green at head (logs in the table) |
| P2-3 V4-7 unproven | FIXED in the fix commit | New case `"zero songs" (V4-7)` in `check:gig-past-dates`. Not reproduced: ok on the full base code (`F/20261219-213533-1032-v47-base-newcheck.log:87`) and at head. Steps tried are under "V4-7" below. No product change for it |
| P2-4 EDGE-CASES row missing | FIXED in the fix commit | `reports/gig-past-dates/EDGE-CASES-row.md` (EC-257, after EC-256) |
| P2-5 sign-out half of V4-21 cannot fail | FIXED in the fix commit, with one correction to the finding | See "V4-21" below. Measured: the old sign-out half could fail, but it never ran under the bite because it shared a case with the refresh half. Now it is its own case and fails by itself on the old `src/gig-live.tsx` |

## V4-21: live gig resets to "Hold to start the gig"

Reproduced on the base code and fixed in `b37acb7` (`src/gig-live.tsx`: `gigs` starts as `null`, not `[]`, and `startable` waits for `gigs !== null`).

On P2-5:
- The finding inferred from a code read that the sign-out half could not fail, because `me` is null after the 401. That inference is wrong, measured. I took the `b37acb7` check, deleted only the refresh half (lines 557-562, the finding's smallest repro), and ran it against the base `src/gig-live.tsx`. It fails with `Hold to start appeared after 401 reload: [null,"start | Live Persist Gig · You're leading tonightHold to start the gig"]` (`F/20261219-213351-1968-p25-reviewer-repro-oldlive.log:14`).
- The real gap was the case shape. Under the verify's bite, the refresh half threw first, so the sign-out half never ran (`V/20261219-211624-1726-bite-livereset.log:18`). No log showed it red on its own.
- After the split, on the base `src/gig-live.tsx`, both cases fail by name. The sign-out case shows both phases flashing (`F/20261219-213412-1993-both-oldlive-newcheck4.log:18,24-31`):
  - `Hold to start flashed while the session was ended: [null,"start | Live Persist Gig · ..."]`
  - `Hold to start flashed after signing back in: [null,"start | ...","join | ...","syncing | Syncing","leading | You're leading"]`
- Both cases are ok at head (green runs below).
- How the sign-out is driven: delete the `mls_session` cookie and reload on the gig route. `/api/me` answers 401, `endSession` sets `leadSheetsSessionEnded`, and App keeps the gig on screen with no sign-in sheet (App.tsx:154-155). Then put the same cookie back and reload. The launch `/api/me` answers the account and `remember` clears the ended key. That is the same path a sign-in that answers this account takes.

## V4-7: "a gig shows 0 songs"

Not reproduced. No product change for it.

Steps tried, all in the new `"zero songs" (V4-7)` case. The leader Sam plans gigs from "Friday set", a 3-song band setlist, and one of them ("Live Persist Gig") is started and its pack is held.
1. Band page: the next-gig card's song line starts with "3 songs", and the page text never matches `(^|\D)0 songs`. The case does not match "Pack 0 of 3 downloaded", which is a pack count and correct before a download.
2. Gigs tab (`?s=gigs`): no gig card text matches `(^|\D)0 songs` (5 planned or live gigs).
3. Gig view of the live gig: `.gig-count` reads "3 songs on this phone".
4. A page refresh on the gig view: still "3 songs on this phone".

Result: ok on the full base code `33f4aea` `src/` and `worker/` (`F/20261219-213533-1032-v47-base-newcheck.log:87`) and ok at head (green runs).

Not tried: a member who is not the leader, a second phone, a setlist edited or emptied after the gig was planned, and an offline cold open. The VET4 note gives no steps beyond "a gig shows 0 songs", so the case keeps the leader's own surfaces. One lead for a later round: the next-gig card counts the setlist's current `songIds` (src/next-gig-card.tsx:70) while the gig froze its own `songIds` at plan time (worker/room-gig.ts:181). A setlist emptied after planning would make the card say "0 songs" for a gig that still has 3. That is inferred from the code read and not run. It is outside this brief's files (`src/next-gig-card.tsx` is read only).

## Red on old code, per case

One run of the final `check:gig-past-dates` against the full base `src/` and `worker/` from `33f4aea`, rebuilt (`F/20261219-213511-1002-v47-build-base.log` exit=0). Result: `F/20261219-213533-1032-v47-base-newcheck.log`, exit=1.

| Case | On base `33f4aea` | Log line |
|---|---|---|
| "before bound refused" (direct room) | FAIL: requireNotPastDate not exported | :5 |
| "ET evening today" | FAIL: ET yesterday refused | :11 |
| "timing bounds" | FAIL: UTC-12 day before bound refused | :20 |
| "repeat POST and past gig lineup" | FAIL: a brand-new gig on 2026-12-10 is refused | :29 |
| "500 loop" | FAIL: requireNotPastDate exported | :38 |
| "year" | FAIL: next year shows year | :44 |
| "form" (pure) | FAIL: PASSED_DAY updated | :51 |
| "before bound refused" (Worker) | FAIL: before bound (2026-12-18) refused | :59 |
| "form" (in app, five widths) | FAIL: timed out waiting for the new note | :69 |
| "year" in app | FAIL: next-year GigCard shows 2027 | :70 |
| "live reset" (V4-21) after refresh | FAIL: Hold to start flashed on refresh | :71 |
| "live reset" (V4-21) session ends mid-gig | FAIL: flashed while ended and after signing back in | :77 |
| "zero songs" (V4-7) | ok (not reproduced) | :87 |
| no page errors | ok (guard case, not a pass condition) | :88 |

Server bite from the verify, still valid for this check's server cases: commenting out `requireNotPastDate(fields.date, now)` turns 5 cases red (`V/20261219-211708-1097-bite-server.log`).

## Green runs at the fix commit

Product code is `b37acb7`. The check is the fix commit's.

- `npm run build`: exit=0 (`F/20261219-213609-1066-rebuild-head3.log`)
- `check:gig-past-dates` run 1: exit=0 (`F/20261219-213643-1729-green1.log`)
- run 2: exit=0 (`F/20261219-213711-1773-green2.log`)
- run 3: exit=0 (`F/20261219-213736-1803-green3.log`)
- `check:gig-date-window`: exit=0, 13 ok, 0 FAIL (`F/20261219-213802-1842-gig-date-window.log`)
- `check:gig-date-display`: exit=0, 16 ok, 0 FAIL (`F/20261219-213823-1872-gig-date-display.log`)

Per the fix brief, no other checks were run in this round. The original brief's "Also run" list is for the merge gate.

## Rule flips (CoS re-pins in `b37acb7`)

Every flip is at a site the brief lists as MAY-RE-PIN. Each changes only the assert this change forces. Case counts are unchanged. Repro: `git diff 33f4aea b37acb7 -- scripts/check-gig-date-window.ts scripts/check-gig-date-display.ts`.

| File:line at `b37acb7` | Case name (old → new if renamed) | Old assert | New assert | Why forced |
|---|---|---|---|---|
| check-gig-date-window.ts:35 | (constant `PASSED_WORDS`) | "That day has passed." | "Pick today or a later day." | Brief (2): the note's words change |
| check-gig-date-window.ts:228,233 | RENAMED: `"past 2026 unchanged" (pure): 2026-11-20 seen on 2026-12-14 keeps the passed-day note and Send to band on` → `... shows the passed-day note and keeps Send to band off` | `!sendOff(html)` "Send to band stays on" | `sendOff(html)` "Send to band stays off" | Brief (2): `passed` gates Send |
| check-gig-date-window.ts:396,409-412 | `"worker window": ... 2026-11-20 and today + 2 years plan` (name kept, now out of date, P3) | `PAST_DATE` (todayPlus(-24)) and today + 2 years both 200 | `PAST_DATE` is `[400, "gig-date-past"]`, today + 2 years 200, and no kept gig equals `PAST_DATE` | Brief (1): server refuses a new past-day gig |
| check-gig-date-window.ts:463,474-483 | RENAMED: `"past 2026 unchanged" in the app: 2026-11-20 shows the passed-day note and still sends` → `... past date shows the passed-day note and keeps Send to band off` | click Send, "Sent Last Month to the band.", band has it on `PAST_DATE` | Send disabled, band has no "Last Month" | Brief (2) |
| check-gig-date-display.ts:32 | (constant `PASSED_WORDS`) | "That day has passed." | "Pick today or a later day." | Brief (2) |
| check-gig-date-display.ts:279,287 | `a day before today shows the passed-day note under the Date field; today and later do not` (name kept) | Send not disabled, "Send to band stays on" | Send disabled, "Send to band stays off" | Brief (2) |
| check-gig-date-display.ts:420,431-439 | RENAMED: `a past date typed in the form still sends with Send to band, and the passed-day note shows` → `a past date typed in the form shows the passed-day note and keeps Send to band off` | click Send, "Sent New Year's Eve to the band.", band has it on 2026-12-31 | Send disabled, band has no past-day gig | Brief (2) |

The case `"picker min": ... the form does not block a past day` (check-gig-date-display.ts:271) was not re-pinned. It still passes, because it checks the picker's `min` and `noValidate`, not Send. Its name now reads wrong next to the new rule. That is a P3 for CoS and is left unchanged here (never edit an existing check).

## Down path

No table, column, index or row is added, changed or rewritten. The new refusal only stops a write before it happens. Down path is `git revert` of the PR's commits. Gigs planned while it was live stay valid under the old rule, and nothing needs a data fix.

## Make this bug impossible

`reports/gig-past-dates/FIX-PROOF.txt` (not tracked, per the fix brief). CHECK=check:gig-past-dates, CLASS=state-machine. Each phase of a V4-21 path is its own case, or is recorded and asserted together. So an early phase failing cannot hide a later one, and the precondition (session really ended, leader really back) is proven before the "never flashed" assert counts. It fails on the bite that the `b37acb7` check let through: the `b37acb7` check reports only the refresh half red on the old `src/gig-live.tsx`, and the fix commit's check reports the sign-out path red too, in both phases (`F/20261219-213412-1993-both-oldlive-newcheck4.log`). It passes at the fix commit (green runs above). A type or structure fix was already made in `b37acb7`: `gigs: GigPlan[] | null` makes "not answered yet" different from "no gigs".

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| past days refused on the server | check:gig-past-dates "before bound refused" (direct room and Worker); red on base :5, :59 | PASS | F/20261219-213643-1729-green1.log, F/20261219-213711-1773-green2.log, F/20261219-213736-1803-green3.log; red F/20261219-213533-1032-v47-base-newcheck.log |
| a phone behind UTC keeps its today | check:gig-past-dates "ET evening today", "timing bounds", "500 loop"; red on base :11, :20, :38 | PASS | F/20261219-213643-1729-green1.log (same 3 green runs); red F/20261219-213533-1032-v47-base-newcheck.log |
| past days disabled in the form | check:gig-past-dates "form" (pure) and "form" at five widths, light and dark; red on base :51, :69 | PASS | F/20261219-213643-1729-green1.log (same 3 green runs); red F/20261219-213533-1032-v47-base-newcheck.log |
| year shown when needed | check:gig-past-dates "year" and "year" in app; red on base :44, :70 | PASS | F/20261219-213643-1729-green1.log (same 3 green runs); red F/20261219-213533-1032-v47-base-newcheck.log |
| V4-21 and V4-7 settled | check:gig-past-dates "live reset" after refresh and "live reset" session ends mid-gig (each red on base `src/gig-live.tsx` by itself); "zero songs" (V4-7 not reproduced, steps above) | PASS | F/20261219-213412-1993-both-oldlive-newcheck4.log (red), F/20261219-213351-1968-p25-reviewer-repro-oldlive.log (P2-5 repro), F/20261219-213533-1032-v47-base-newcheck.log:87 (V4-7 ok on base), F/20261219-213643-1729-green1.log (same 3 green runs) |
| CoS re-pins logged and green | Rule flips table; check:gig-date-window, check:gig-date-display at head | PASS | F/20261219-213802-1842-gig-date-window.log, F/20261219-213823-1872-gig-date-display.log |
