## HANDOFF
GOAL: A guest is told in the app when 1 day and when 1 hour are left on their pass, each time with a button to create an account, and when the 7 days are up the phone says so and offers Create account.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (batch signin-batch-20261216; Antigravity Opus reviews one pass; Claude Code Opus makes the merge call). In-app only, from the phone's clock and the end stored in `leadSheetsGuest` (`src/guest-phone.ts`): no server call, works with no signal. From 24 hours before the end: "Your guest pass for <gig> ends in 1 day. Create an account to keep using <app> after that." From 1 hour before: the same with "in 1 hour". Each has a Create account button and a ✕ that dismisses that reminder for that pass (stored in the pass record). On the guest home the reminder is a notice above the gig rows. On the gig view and on stage it is one line under the header, never a sheet or anything over the chart. A timer runs to the next threshold while the app is open (the `atPassEnd` pattern in `src/gig-view.tsx`), and the reminder is worked out again when the app comes back to the screen. A phone closed through a threshold shows the current reminder at its next open; one opened after the end shows the ended screen. At the end, with no other live pass: the guest home (src/guest-home.tsx) shows its ended state, one line "Your 7 days with <band> are up. Create an account to keep using <app>. To see that gig again, ask the band for a new invite." and a Create account button; nothing is drawn inside the sign-in sheet (src/account.tsx is not yours). The app name comes from `APP_NAME` in `src/data-kinds.ts`. Create account opens the normal sign-in screen the way the guest home's Create account does (the gig view's existing `onSignIn`); its "New here? Create an account" is one tap away.
REJECTED: phone push, `Notification`, `PushManager`, a service worker change or any server reminder (Terry: push is not in this batch); a reminder that covers a chart; words that promise the gig after an account is made (Terry decision 8); a reminder that cannot be dismissed.
Ruled out: what happens to the pass when the account is made (cook signin-guest-keep); `public/sw.js`; the Worker; `src/App.tsx` (the guest home and the gig view already mount; if a prop is missing, stop and say which).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.5; Terry decisions 4 and 8, Dec 15 2026.
NEEDS TERRY: QUESTIONS.md "signin-guest-reminders" question 2. The DECIDED words and "one line at 360 px" cannot both hold (measured, see "Fix round 1"). Pick shorter bar words, or OK the two-line strip.

# signin-guest-reminders: REPORT

Branch `cook/signin-guest-reminders`, off `origin/mls-int-20261113` at 1f062f4. Not pushed.

## Who did what

The Neon writer (gemini-4-neon-high via Antigravity) committed the check first (05f0b9d) and left the product change
staged, then exited 1 twice. Claude Code Opus took over at S0 with that staged work. It already passed all nine cases.
The takeover kept it and changed four things before committing (e5f788e):

1. `src/guest-home.tsx` told the 7-days-up line from a server refusal by cutting the message text at " are up". That test is now `isTimeUp` in `src/guest-phone.ts`, beside the words.
2. `useGuestPhone` had two copies of the "a pass has ended" logic (one on mount, one at each mark). They are one `look()` now.
3. The writer had changed the gig view's own pass-end effect to fall back to the pack's end. Nothing in this brief needs that, so it is back to the base line.
4. The stage fallback (below) used `location.hash =`, which left an extra history entry. It uses `location.replace` now.

## What changed

- `src/guest-phone.ts`: `REMINDER_MESSAGES` (the three lines, Create account, the ✕'s label), `reminderFor`, `remindersFor`, `nextReminderAt`, `dismissReminder` (writes `dismissed: ["1d" | "1h"]` into the pass record in `leadSheetsGuest`), `usePassReminder`, `isTimeUp`. A pass record whose end is not a finite number is dropped when read. `useGuestPhone` owns the app's one reminder timer: it is armed to the next mark (24 h before an end, 1 h before, the end) through `atPassEnd`, cleared on unmount, and paired with a `visibilitychange` re-check. When the last pass ends, the guest home's `over` becomes the 7-days-up line naming that pass's band. `keepPass` clears it when a new invite is accepted.
- `src/guest-home.tsx`: each due reminder is a notice above the gig rows. The 7-days-up line is a status (not the red error), and the "An account keeps your own songs" note is hidden then, so the ended state is the one line plus Create account.
- `src/gig-view.tsx`: `useGigPack`, which App calls once per render through `useGigStage` on both the gig view and the stage, mounts the one-line bar between the header and `#sheet-scroll`. The bar exists only for a guest id inside the last 24 hours, so members and passes with days left are untouched (check:ux-gig-view and check:stage stay green with no re-pin).
- `src/account.css`: the notice, the bar, the 44 px Create account and ✕. Theme tokens only (`--surface`, `--surface-2`, `--border`, `--text`, `--text-dim`, `--control-border`); no gradient, shadow or backdrop.
- `scripts/check-guest-reminders.ts` and the `check:guest-reminders` line in package.json.

## REPIN-NEEDED

REPIN-NEEDED check:guest:990 "a guest who opened the band chat by its own link is taken to Messages with the band's words when the pass is revoked, and the phone stops reconnecting" is red on HEAD and red the same way on the base product code (1f062f4; logs 20261218-025517-13039-check-guest-BASE.log and 20261218-030005-13078-check-guest-rerun.log): the page shows "This pass has ended." where the case waits for "This pass was ended by the band". This cook did not cause it, so it is not re-pinned or patched here. Where the words come from: on Messages the band chat is `src/chat.tsx`, whose `MESSAGES` maps both `guest` and `pass-ended` to "This pass has ended."; the Worker closes the socket with reason `pass-ended` (`worker/room.ts:489`, `ws.close(NOT_ON_LINEUP_CLOSE, "pass-ended")`) whether the pass was revoked or ran out. Neither file is this brief's: chat.tsx is not in "Owned files" and the brief rules out the Worker. The fix belongs to a cook that owns `src/chat.tsx` or `worker/room.ts`. Stopped at this line as the brief says. Every other pass condition holds; see EVIDENCE.

## For the merge call

- **The missing prop, named (QUESTIONS.md, "signin-guest-reminders: 2026-12-18 (self-fix pass 1)", question 1).** App.tsx gives the stage no `onSignIn`. The clean fix is one prop: App passes `onSignIn` into `useGigStage` → `useGigPack`. That needs a cook that owns App.tsx. Until then the stage hands the tap to its gig view (see "Self-check fix pass 1").
- **Two text lines at 360 px (QUESTIONS.md question 2).** The brief's words do not fit one line beside two 44 px buttons. The bar now holds two text lines at most, no taller than its buttons allow, and only the gig name gives way, so the time left always shows. Terry may prefer shorter words on one line.
- **Pre-existing red, not this cook's:** `PRE-EXISTING check:guest:990` "a guest who opened the band chat by its own link is taken to Messages with the band's words when the pass is revoked, and the phone stops reconnecting". It fails the same way, `"alerts":[…,"This pass has ended."]` instead of "This pass was ended by the band", on the base product code (the four src files at 1f062f4, log `20261218-025517-13039-check-guest-BASE.log`) and on HEAD (`20261218-030005-13078-check-guest-rerun.log`). It is not a re-pin this cook needs: the cook's files do not change it, and the band-chat code it covers is outside this brief. check:guest is not one of the brief's "Also run" checks; the brief asks only that its three named neighbour cases stay green, and they do (below). Whoever owns the band chat on Messages should look at it. check:guest's first run on HEAD also failed "a guest following the live gig…" at `tap("Get ready")`. That case is for a signed-in account, where none of the reminder code runs, and it passed on the one rerun (CLAUDE.md rule 5): a flake. Its `readyAs` taps before waiting for the button.
- The three check:guest cases the brief named next to this change all pass on HEAD: "a pass that ends while the gig view is open takes its charts off the screen at that moment", "after expires_at the charts are hidden and deleted on the next open with the network off", "a live pass's charts show with no signal at all, since the pack's own end decides".

## Self-check fix pass 1 (Dec 18 2026)

The self-check gave FAIL with three P2 findings and four P3 nits. Each has a case in `check:guest-reminders` that is red
on the old head's product files (db4e918) and green on the fix. `CHECK_ONLY="case,case"` runs a subset of the cases.
Log paths are in FIX-PROOF.txt and EVIDENCE. The first full run on the fix failed "seven days names" from a race in the case itself:
it edited the record inside the live app. The edit now runs on a same-origin page that is not the app (e4d3736).

| Finding | Fix | Case |
|---|---|---|
| P2 layout-width: at 360 and 390 px the bar cut off "ends in 1 hour" | The bar's words are pieces. Only the gig name (`.guest-reminder-gig`) gives way with an ellipsis, `.guest-reminder-when` never wraps, and the strip holds two text lines at most at 13 px. The text is still the brief's exact words. Product call in QUESTIONS.md question 2. | "time shown" (both pieces inside the text box at 360 and 390 px, gig view and stage, 1 hour and 1 day, short and long gig names, bar ≤ 64 px) |
| P2 other: `openAccountSheet` scraped Settings for its Sign in button and gave up silently after 20 frames | Deleted, with the `registerSignInOpener` registry. Create account calls `askSignIn(bandId, gigId)`. A mounted gig view takes it and calls App's `onSignIn`. On the stage, `location.replace` shows the gig view, which opens sign-in and puts the stage hash back. No Settings and no history entry. The missing prop is named in QUESTIONS.md question 1. | "cold stage" (reloaded stage, Settings' Sign in renamed: sign-in opens, the hash returns to the stage, `history.length` unchanged, no Settings drawn) |
| P2 state-machine: one of two passes ending while the app was open left with no words | `look(open)`: with every pass ended, the 7-days-up line. One of several ending while the app is open (timer or `visibilitychange`) shows "This pass has ended. Ask the band for a new one.", as base did. One that ended while the app was closed leaves silently, as base did. | "one of two ends" |
| P3: the 7-days-up line named the last pass in the array, and an old record with no band name read "with  are up" | `timeUpWords` names the pass with the latest `expiresAt`. An empty band name reads "the band". | "seven days names" (two real joins, first-listed pass ended last; then a record with no `bandName`) |
| P3: `registerSignInOpener` was never unregistered | The registry is gone (row 2). `useSignInAsk` removes its taker on unmount. | covered by "cold stage" and "on stage" |
| P3: a strip React mounts later could land between the header and the bar | The bar goes in with `header.after(bar)`, where header is the child of `#sheet-scroll`'s parent that is or holds `.shell-header`. | "under header" |
| P3 PRE-EXISTING check:guest:990 | Not touched. Still REPIN-NEEDED (above). | none |

Files: `src/guest-phone.ts`, `src/guest-home.tsx`, `src/gig-view.tsx`, `src/account.css`,
`scripts/check-guest-reminders.ts`, and the QUESTIONS.md entry (add-only). No package.json or App.tsx change.

## Fix round 1 (PR #278 laptop check at 1f3c88e, Dec 18 2026)

- [ ] P2-1 CLASS=layout-width "one line at 360 px" not met. **WHY NOT: it is a product call, not code.** Stopped
  as the fix-round brief says. No product or check change is committed.

Reproduction (red first). `reports/signin-guest-reminders/one-line-360.patch` adds the brief's rule to the "time
shown" case: at 360 px the bar's text box is one line tall (at most 1.2 line heights). It is not committed, because it
stays red until Terry picks the words, and a red check on the branch is a partial fix. Edge on Windows, unshimmed.
Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-signin-guest-reminders-fix_20261218-054844/tool-logs/`.

| Run | Tree | Result |
|---|---|---|
| `red-head-one-line` (`20261218-055126-19750`) | 1f3c88e + the patch | FAIL `gig view 360px ... the line is one line at 360 px (text 33.78125px, line 16.9px)`: two lines |
| `proto-one-line-nogig` (`20261218-055145-19785`) | the patch + bar forced to one `nowrap` line + gig name `max-width: 0` (throwaway CSS, restored) | the one-line rule passes, then FAIL `"ends in 1 hour." is cut off`: the words end at x 230, the text box at x 172 |
| `head-time-shown-rerun` (`20261218-055228-19831`) | 1f3c88e as is | `ok time shown` |

Why the words cannot fit (measured in the prototype run). At 360 px the bar's text box is 164 px wide (x 8 to 172)
beside the 44 px Create account and 44 px ✕. With the gig name at zero width, "Your guest pass for " plus "ends in 1
hour." alone needs 222 px (x 8 to 230), 58 px more than the box. The rest of the DECIDED sentence ("Create an account
to keep using <app> after that.") and any gig name come on top of that. Closing a 58 px gap means changing what the bar
says (or the button's label, or a text size under 13 px). That is the open QUESTIONS.md question 2. The reviewer's
fix path says the same: "This needs a decision, not new logic."

Ready to land once Terry answers:
- **Shorter bar words.** Change `REMINDER_MESSAGES` bar words in `src/guest-phone.ts`, set the bar text to one `nowrap`
  line in `src/account.css`, and apply `one-line-360.patch`. "time shown" then also needs its pieces renamed to the
  new words. The full sentence stays on the guest home notice.
- **Two lines OK'd.** Close question 2 with Terry's yes and change the brief line. The check already asserts two lines
  at most.

Side note: the first "time shown" run on the untouched rules (`20261218-055034-19717`) failed `"Your guest pass for" is
cut off` by 1 px at the top of the text box on Edge. The one rerun passed (`head-time-shown-rerun`), and Deep verify
on Linux passed at this sha, so it is a one-off, not a finding (CLAUDE.md rule 5).

## Scope against the brief

The brief's "Owned files": `src/guest-phone.ts, src/guest-home.tsx, src/gig-view.tsx, src/account.css, new scripts/check-guest-reminders.ts, package.json (one line)`. Its paperwork path: `reports/signin-guest-reminders/` (REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md). `git diff --stat origin/mls-int-20261113...HEAD` lists exactly those six files, plus that folder's REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md and bite-mutations.py (the bite script, kept beside the report as signin-guest-keep did). package.json gains the one `check:guest-reminders` line. No App.tsx, account.tsx, Worker, `public/sw.js` or stage-bar change. Self-fix pass 1 adds one add-only QUESTIONS.md entry at the top of that file.

## Runs (exit codes as printed by `q`)

Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_signin-guest-reminders_20261218-023354/tool-logs/`.

| Run | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261218-023902-12510-build.log |
| check:guest-reminders on the base product code (red by name: all 9 cases FAIL) | 1 | 20261218-024026-12576-reminders-red-old.log |
| check:guest-reminders green run 1 | 0 | 20261218-023927-12545-reminders-green1.log |
| check:guest-reminders green run 2 | 0 | 20261218-025331-12952-reminders-green2.log |
| check:guest-reminders green run 3 | 0 | 20261218-025418-12996-reminders-green3.log |
| check:guest-reminders after "broken end" also opens the broken pass's gig view (run 4) | 0 | 20261218-031523-13253-reminders-green4.log |
| check:chords | 0 | 20261218-024324-12616-check-chords.log |
| check:guest-no-account | 0 | 20261218-024348-12647-check-guest-no-account.log |
| check:ux-gig-view | 0 | 20261218-024604-12730-check-ux-gig-view.log |
| check:stage | 0 | 20261218-024750-12801-check-stage.log |
| check:guest on HEAD, run 1 (flake + pre-existing) | 1 | 20261218-024949-12876-check-guest.log |
| check:guest on the base product code (same pre-existing case) | 1 | 20261218-025517-13039-check-guest-BASE.log |
| check:guest on HEAD, rerun (pre-existing case only) | 1 | 20261218-030005-13078-check-guest-rerun.log |
| bite mutations, first pass (8 of 9 bit; "broken end" did not) | 1 | 20261218-030438-13110-bite.log, bite/bite-*.log |
| bite, broken-end mutation alone after the case was strengthened: the case went RED; the script exited 1 only on its own end-of-run tree check, because the check edit was not committed yet | 1 | 20261218-031610-13282-bite-broken-end.log |
| **bite, all 9 mutations again on the committed tree (e5193e9): every case RED, "tree clean", "all bit"** | **0** | 20261218-031812-13326-bite-full-clean.log, bite2/bite-*.log |

No `lint` script in package.json.

## Bite proof

`reports/signin-guest-reminders/bite-mutations.py`: one change in a product file per row, the check run, the file put back with `git checkout HEAD --`.

| Mutation | Case it must turn red | Result | Cases that failed |
|---|---|---|---|
| `ONE_HOUR_MS` = 30 min | one hour | RED | one day, one hour, while open, dismissed, no signal |
| `ONE_DAY_MS` = 23 h | one day | RED | one day, while open, no signal |
| no threshold timer (`atThreshold(null, …)`) | while open | RED | while open |
| bar put inside `#sheet-scroll` (`scroll.prepend(bar)`) | on stage | RED | on stage |
| dismiss not written to `leadSheetsGuest` | dismissed | RED | dismissed, no signal |
| no 7-days-up line (`timeUpWords` returns null) | seven days up | RED | seven days up, no signal |
| a `fetch("/api/guest/reminder")` on each look | no signal | RED | no signal |
| `isPass` and `reminderFor` drop the end-is-a-number guard | broken end | RED (after the fix below) | broken end: "no reminder on the gig view of a pass whose end is not a number" |
| ✕ at 32 px | screens | RED | screens |

The first pass left "broken end" green. On the guest home the live filter (`expiresAt > now`) already drops a non-number end, so the case never reached the guard. The case now also opens the broken pass's own gig view, where `usePassReminder` reads the record directly. It is green on HEAD (run 4) and red under that mutation. The tree was clean after every mutation (`git checkout HEAD --` per row).

## Push grep

`git grep -n -E "PushManager|Notification|vapid" HEAD -- src worker public`: 0 lines (also 0 at the base 1f062f4).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| 1 day left, with Create account | check:guest-reminders "one day" (none at 25 h and at 24 h + 1 s; shown by 24 h - 1 s on the guest home above the rows and on the gig view; Create account opens the sign-in screen; two passes each name their own gig) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| 1 hour left, with Create account | check:guest-reminders "one hour" (1-day at 1 h + 1 s, 1-hour by 1 h - 1 s and at 59 min; closed 30 h to 30 min gives the 1-hour line; visibilitychange re-checks) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| appears while open, never over the chart | check:guest-reminders "while open" (crosses 24 h and 1 h with no reload or tap; content moves no more than the line's height) and "on stage" (live gig, 30 min left: one line between header and `#sheet-scroll`, every chord anchor unchanged, no sheet opened, Create account opens sign-in) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| dismiss sticks | check:guest-reminders "dismissed" (1-day ✕ stored as `dismissed: ["1d"]`, gone after reload on guest home and gig view; 1-hour still comes; its ✕ sticks too) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| the end says what an account does and does not bring back | check:guest-reminders "seven days up" (still live at 1.5 s left; at 1 s past: the exact line naming The Blue Notes and a new invite, charts and pack gone, pass out of `leadSheetsGuest`, Create account opens the sign-in screen with nothing of the line inside it) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| works with no signal, sends nothing | check:guest-reminders "no signal" (`/api/*` blocked: every stage, the dismiss and the end; recorded fetches matching remind/notif/push/guest: 0) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| fits at five widths, light and dark, 44 px | check:guest-reminders "screens" (360/390/768/1024/1280 with reduced motion off, 360/1280 with it on, light and dark; no overflow; buttons 44 px or more; no background-image, box-shadow or backdrop-filter; background differs by theme; two text lines at most at 360 px on gig view and stage, since self-fix pass 1) and "broken end" (missing, null or string end: no reminder, no error) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| no push code added | `git grep -n -E "PushManager\|Notification\|vapid" HEAD -- src worker public`: 0 lines | PASS | this report, "Push grep" |
| self-fix P2: the time left shows at 360 and 390 px | "time shown" red on db4e918 src, green on the fix | PASS | red tool-logs/20261218-040439-14403-red-old.log; green tool-logs/20261218-041006-14697-reminders-full-green.log; FIX-PROOF.txt, self-fix pass 1 |
| self-fix P2: Create account on a cold stage opens sign-in with no Settings scrape | "cold stage" red on db4e918 src, green on the fix | PASS | red tool-logs/20261218-040439-14403-red-old.log; green tool-logs/20261218-041006-14697-reminders-full-green.log; FIX-PROOF.txt, self-fix pass 1 |
| self-fix P2: one of two passes ending while open says so | "one of two ends" red on db4e918 src, green on the fix | PASS | red tool-logs/20261218-040439-14403-red-old.log; green tool-logs/20261218-041006-14697-reminders-full-green.log; FIX-PROOF.txt, self-fix pass 1 |
| self-fix P3: 7-days-up names the latest end, "the band" with no name; bar directly under the header | "seven days names" and "under header" red on db4e918 src, green on the fix | PASS | red tool-logs/20261218-042059-15002-red-old-7days-offapp.log (both nit reasons) and tool-logs/20261218-040439-14403-red-old.log (under header); green tool-logs/20261218-041949-14904-green-7days-offapp1.log, tool-logs/20261218-042015-14939-green-7days-offapp2.log, tool-logs/20261218-041006-14697-reminders-full-green.log (under header); FIX-PROOF.txt, self-fix pass 1 |
| self-fix: all 14 cases and the briefed checks on the fix | check:guest-reminders in full; check:chords, check:ux-gig-view, check:stage, check:guest-no-account | PASS | tool-logs/20261218-042231-15090-reminders-full-green2.log (all 14 ok); tool-logs/20261218-041146-14725-check-chords.log, tool-logs/20261218-041214-14753-check-ux-gig-view.log, tool-logs/20261218-041358-14781-check-stage.log, tool-logs/20261218-041558-14809-check-guest-no-account.log; FIX-PROOF.txt, self-fix pass 1 |
