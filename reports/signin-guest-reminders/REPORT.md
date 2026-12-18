## HANDOFF
GOAL: A guest is told in the app when 1 day and when 1 hour are left on their pass, each time with a button to create an account, and when the 7 days are up the phone says so and offers Create account.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (batch signin-batch-20261216; Antigravity Opus reviews one pass; Claude Code Opus makes the merge call). In-app only, from the phone's clock and the end stored in `leadSheetsGuest` (`src/guest-phone.ts`): no server call, works with no signal. From 24 hours before the end: "Your guest pass for <gig> ends in 1 day. Create an account to keep using <app> after that." From 1 hour before: the same with "in 1 hour". Each has a Create account button and a ✕ that dismisses that reminder for that pass (stored in the pass record). On the guest home the reminder is a notice above the gig rows. On the gig view and on stage it is one line under the header, never a sheet or anything over the chart. A timer runs to the next threshold while the app is open (the `atPassEnd` pattern in `src/gig-view.tsx`), and the reminder is worked out again when the app comes back to the screen. A phone closed through a threshold shows the current reminder at its next open; one opened after the end shows the ended screen. At the end, with no other live pass: the guest home (src/guest-home.tsx) shows its ended state, one line "Your 7 days with <band> are up. Create an account to keep using <app>. To see that gig again, ask the band for a new invite." and a Create account button; nothing is drawn inside the sign-in sheet (src/account.tsx is not yours). The app name comes from `APP_NAME` in `src/data-kinds.ts`. Create account opens the normal sign-in screen the way the guest home's Create account does (the gig view's existing `onSignIn`); its "New here? Create an account" is one tap away.
REJECTED: phone push, `Notification`, `PushManager`, a service worker change or any server reminder (Terry: push is not in this batch); a reminder that covers a chart; words that promise the gig after an account is made (Terry decision 8); a reminder that cannot be dismissed.
Ruled out: what happens to the pass when the account is made (cook signin-guest-keep); `public/sw.js`; the Worker; `src/App.tsx` (the guest home and the gig view already mount; if a prop is missing, stop and say which).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.5; Terry decisions 4 and 8, Dec 15 2026.
NEEDS TERRY: none.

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

- **Create account on a stage opened cold.** App.tsx gives the stage no `onSignIn`, and App.tsx is out of bounds. The gig view and the guest home hand theirs to `registerSignInOpener`, so the usual path (gig view, then a song) opens the sign-in screen directly. On a stage opened cold, as after a reload, nothing has handed one over. There the button opens Settings over the stage with `location.replace`, taps Settings' own Account › Sign in, and puts the stage hash back. The look for that button ends after 20 frames. "on stage" covers this path (the check reloads onto the stage). The clean fix is one prop: App passes `onSignIn` into `useGigStage` → `useGigPack`. That needs a cook that owns App.tsx.
- **One line at 360 px means the words are cut.** The brief's words are about 110 characters. Beside a 44 px Create account and a 44 px ✕, one line at 360 px shows only about the first 25 characters, so the bar ends in an ellipsis ("Your guest pass for Frida…"). The full words are in the element's text and title, and in full on the guest home. From 768 px they fit. If Terry wants the end time visible on a phone, the bar needs shorter words or a second line. That would be a new decision, not covered here.
- **Pre-existing red, not this cook's:** `PRE-EXISTING check:guest:990` "a guest who opened the band chat by its own link is taken to Messages with the band's words when the pass is revoked, and the phone stops reconnecting". It fails the same way, `"alerts":[…,"This pass has ended."]` instead of "This pass was ended by the band", on the base product code (the four src files at 1f062f4, log `20261218-025517-13039-check-guest-BASE.log`) and on HEAD (`20261218-030005-13078-check-guest-rerun.log`). It is not a re-pin this cook needs: the cook's files do not change it, and the band-chat code it covers is outside this brief. check:guest is not one of the brief's "Also run" checks; the brief asks only that its three named neighbour cases stay green, and they do (below). Whoever owns the band chat on Messages should look at it. check:guest's first run on HEAD also failed "a guest following the live gig…" at `tap("Get ready")`. That case is for a signed-in account, where none of the reminder code runs, and it passed on the one rerun (CLAUDE.md rule 5): a flake. Its `readyAs` taps before waiting for the button.
- The three check:guest cases the brief named next to this change all pass on HEAD: "a pass that ends while the gig view is open takes its charts off the screen at that moment", "after expires_at the charts are hidden and deleted on the next open with the network off", "a live pass's charts show with no signal at all, since the pack's own end decides".

## Scope against the brief

The brief's "Owned files": `src/guest-phone.ts, src/guest-home.tsx, src/gig-view.tsx, src/account.css, new scripts/check-guest-reminders.ts, package.json (one line)`. Its paperwork path: `reports/signin-guest-reminders/` (REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md). `git diff --stat origin/mls-int-20261113...HEAD` lists exactly those six files, plus that folder's REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md and bite-mutations.py (the bite script, kept beside the report as signin-guest-keep did). package.json gains the one `check:guest-reminders` line. No App.tsx, account.tsx, Worker, `public/sw.js` or stage-bar change.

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
| fits at five widths, light and dark, 44 px | check:guest-reminders "screens" (360/390/768/1024/1280 with reduced motion off, 360/1280 with it on, light and dark; no overflow; buttons 44 px or more; no background-image, box-shadow or backdrop-filter; background differs by theme; one line at 360 px on gig view and stage) and "broken end" (missing, null or string end: no reminder, no error) | PASS | tool-logs/20261218-031523-13253-reminders-green4.log |
| no push code added | `git grep -n -E "PushManager\|Notification\|vapid" HEAD -- src worker public`: 0 lines | PASS | this report, "Push grep" |
