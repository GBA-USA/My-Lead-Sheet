/pstack:poteto-mode

## HANDOFF
GOAL: A guest is told in the app when 1 day and when 1 hour are left on their pass, each time with a button to create an account, and when the 7 days are up the phone says so and offers Create account.
DECIDED: Opus high. In-app only, from the phone's clock and the end stored in `leadSheetsGuest` (`src/guest-phone.ts`): no server call, works with no signal. From 24 hours before the end: "Your guest pass for <gig> ends in 1 day. Create an account to keep using <app> after that." From 1 hour before: the same with "in 1 hour". Each has a Create account button and a ✕ that dismisses that reminder for that pass (stored in the pass record). On the guest home the reminder is a notice above the gig rows. On the gig view and on stage it is one line under the header, never a sheet or anything over the chart. A timer runs to the next threshold while the app is open (the `atPassEnd` pattern in `src/gig-view.tsx`), and the reminder is worked out again when the app comes back to the screen. A phone closed through a threshold shows the current reminder at its next open; one opened after the end shows the ended screen. At the end, with no other live pass: the guest home (src/guest-home.tsx) shows its ended state, one line "Your 7 days with <band> are up. Create an account to keep using <app>. To see that gig again, ask the band for a new invite." and a Create account button; nothing is drawn inside the sign-in sheet (src/account.tsx is not yours). The app name comes from `APP_NAME` in `src/data-kinds.ts`. Create account opens the normal sign-in screen the way the guest home's Create account does (the gig view's existing `onSignIn`); its "New here? Create an account" is one tap away.
REJECTED: phone push, `Notification`, `PushManager`, a service worker change or any server reminder (Terry: push is not in this batch); a reminder that covers a chart; words that promise the gig after an account is made (Terry decision 8); a reminder that cannot be dismissed.
Ruled out: what happens to the pass when the account is made (cook signin-guest-keep); `public/sw.js`; the Worker; `src/App.tsx` (the guest home and the gig view already mount; if a prop is missing, stop and say which).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.5; Terry decisions 4 and 8, Dec 15 2026.
NEEDS TERRY: none.
Context budget: 200K, reason: 6 files, timers, five widths.
Changes: two reminder lines and the ended line are new on the guest home, the gig view and the stage; the pass record gains its dismissed marks.

## Owned files
src/guest-phone.ts, src/guest-home.tsx, src/gig-view.tsx, src/account.css, new scripts/check-guest-reminders.ts, package.json (one line). If the stage header is drawn in a file not listed, do not edit it: mount the line from `src/gig-view.tsx` or stop and say which file.

## Rule flips
None are planned: nothing today shows a reminder, so no assert should flip. Lines that sit next to the change and must stay green, at 106e0cd: scripts/check-guest.ts 824-835 "a pass that ends while the gig view is open takes its charts off the screen at that moment" (the `atPassEnd` timer you are copying the pattern of), 619-644 (charts hidden and deleted after the end with the network off), 775-786 (a live pass's charts show with no signal); scripts/check-ux-gig-view.ts and scripts/check-stage.ts pin the gig view's and the stage's header heights: a one-line reminder appears only for a guest inside the last 24 hours, so their cases (members, or passes with days left) must not move. If one moves, that is a bug in this cook, not a re-pin. Storage key touched: `leadSheetsGuest` only. Anything red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- 25 hours left: no reminder. 24 hours left: the 1-day line with Create account, on the guest home and on the gig view. 59 minutes left: the 1-hour line. (Drive the clock; no real waiting.)
- The threshold passes while the gig view is open: the line appears with no reload and no tap, and the chart does not move under the player's finger more than the line's own height.
- Dismiss the 1-day line: it stays gone after a reload; the 1-hour line still comes.
- The app closed from 30 hours left to 30 minutes left: the 1-hour line at the next open, not the 1-day one.
- The end: charts gone, the ended line on the guest home; Create account opens the sign-in screen; the line names the band and says a new invite is needed for the gig.
- No signal for all of the above: same result, no request sent for a reminder (count requests).
- Two passes on one phone with different ends: each gig's reminder names its own gig.
- On stage in a live gig with 30 minutes left: one line, the chart's first chord still over its syllable (run check:chords is not needed; assert the sheet's own chord anchor case), no sheet opened.
- All of it at 360/390/768/1024/1280 px, light and dark, reduced motion on and off: the line is one line at 360 px, the button and the ✕ are 44 px.
### Tests the reviewer will expect
- Timing bounds from real event times, lower and upper: not shown at 24 h + 1 s, shown by 24 h - 1 s; the same at 1 hour and at the end.
- Happy path and one failure: a pass record with a broken end (missing, not a number) shows no reminder and no crash.
- UI: five widths, light and dark; theme tokens only; no gradients, glows, glassy panels or card stacks.
- Also run: build, check:guest-no-account, check:ux-gig-view, check:stage.
- Bite proof: the mutation that turns each case red (for "1 hour": change the threshold to 30 minutes).

## Evidence checklist
| Objective | One proof |
|---|---|
| 1 day left, with Create account | check:guest-reminders "one day" |
| 1 hour left, with Create account | check:guest-reminders "one hour" |
| appears while open, never over the chart | check:guest-reminders "while open" and "on stage" |
| dismiss sticks | check:guest-reminders "dismissed" |
| the end says what an account does and does not bring back | check:guest-reminders "seven days up" |
| works with no signal, sends nothing | check:guest-reminders "no signal" |
| fits at five widths, light and dark, 44 px | check:guest-reminders "screens" |
| no push code added | grep of `PushManager`, `Notification`, `vapid` over src, worker, public: 0 lines, in REPORT |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-guest-reminders worktree off origin/mls-int-20261113, after signin-guest-phone has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Every timer is cleared on unmount and has one owner; no polling loop. Commit the new check first; each case red on the old code by name, then green 3 runs. Any red check outside this cook's new one: `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-guest-reminders/REPORT.md.
