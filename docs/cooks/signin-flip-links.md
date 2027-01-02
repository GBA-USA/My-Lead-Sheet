/pstack:poteto-mode

## HANDOFF
GOAL: The link, invite, chat and share checks prove the walled app: a visitor with no account who opens a friend, band or code link sees the sign-in screen with the line that says what signing in will do, cannot close it, and the link's action runs once after sign-in; a guest invite never shows that screen. Tests only.
DECIDED: Opus high. Each owned check that starts a Worker passes `ACCOUNT_REQUIRED: "1"` in its own `startApi` call. Every signed-out case listed under Rule flips gets one fate, written in REPORT per case: **wall** (sign-in screen, no close button, nothing of the app behind it, the invite line shown, the link kept and run once after sign-in or sign-up); **stays** (an assert still true and worth having is kept word for word, such as "the link added no one"); **retired** (its subject is a signed-out app screen, or closing the sign-in screen, which no longer exists; the case is deleted and REPORT names what covers the replacement). The old rule "closing the sign-in screen drops the invite" has no replacement: the screen cannot be closed, so an invite ends only by use, refusal or its 24 hours, and one converted case must prove the 24 hours. A check page starts as a brand-new phone (the harness seeds no library), so it shows the hold and then the wall. A case that seeds `leadSheetsLibraryV2` before its first load starts at "0": it shows the app until the `401` arrives, so wait for the wall there and never assert it at first paint (plan section 4.2, the launch table).
REJECTED: any product change; a skip flag or a two-mode branch inside a case; weakening an assert that is still true; sending a guest invite to the sign-in screen in any case.
Ruled out: the bands, songs and account checks (the other three signin-flip cooks); `scripts/app-page.ts` and `scripts/api-session.ts`; scripts/check-guest.ts cases other than 551-568 (the guest cooks own the rest); the product's signed-out screens, which stay in src/ until cook signin-screens-cleanup.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2, 4.1 and 1.5 (the new wording of "Never trapped"); `node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor`; Terry decisions 1 and 3, Dec 15 2026.
NEEDS TERRY: none.
Context budget: 250K, reason: 11 check files, each run three times.
Changes: none in the product. Eleven checks run in required mode; their signed-out cases are converted or retired.

## Owned files
scripts/check-friends.ts, scripts/check-links.ts, scripts/check-ux-invite-links.ts, scripts/check-chat.ts, scripts/check-ux-chat-rooms.ts, scripts/check-tab-retire.ts, scripts/check-sync-rating.ts, scripts/check-share-follow.ts, scripts/check-shared-by-me.ts, scripts/check-screens.ts, scripts/check-guest.ts (one case). No package.json line. (11 files: one area, one kind of change.)

## Rule flips
Lines at 106e0cd. Fate in brackets is the plan's proposal; the cook confirms each by running it.
- check-friends.ts: 155-160 (:155 `openMenu()` is `["Sign in"]` "signed out, Settings holds only Sign in", :160 "there is no Friends item and the app is unchanged") [retired]; 260-267 (:260 the sign-in screen says "Sign in to add your friend." [stays], :263 "a signed-out visitor can close the sign-in screen a friend link opened", :265 "still signed out", :267 "closing drops the invite") [wall: cannot close; the friend is added once after sign-in].
- check-links.ts: :30 `SIGN_IN_TO_JOIN_WORDS` and 559-572 "8b. a phone the room refuses before its socket opens says why and stops asking (a stranger, then signed out)" [the stranger half stays; the signed-out half: wall, since a phone with no account never reaches the gig screen]; its cookie seed at :359.
- check-ux-invite-links.ts: :17 `FRIEND_LINE`, :18 `BAND_LINE` [stay: the wall shows the same lines]; 217-240 "creating an account from that sheet connects the friend or joins the band" (:223) [stays; it now starts from the wall]; 289-333 "an expired or stopped link shows the refusal once and leaves nothing pending" (:316) [stays; closing steps become the refusal on the wall]; its seven `signUp(` or `pick("Sign in")` lines (list them with `pins helper`).
- check-chat.ts: :299 `openMenu()` is `["Sign in"]` "signed out, Settings has no Messages" [retired].
- check-ux-chat-rooms.ts 164-195 "signed out, `#/messages` shows Sign in and nothing is trapped" (:167 wait on "Sign in to see your messages."; the header comment :12) [wall].
- check-tab-retire.ts: :42 `SIGN_IN` "Sign in to see the setlists your bands share." and every use of it [wall or retired, per use]; its sheet-close lines :493, :599 close other sheets.
- check-sync-rating.ts 793-806 "4e. a signed-out phone is told to sign in and can close the sheet and carry on" (:798 "Sign in to test with a bandmate") [wall: told to sign in, cannot carry on without it].
- check-share-follow.ts 1291-1302 "signed out, the builder has no Share with a band" (:1295) [retired].
- check-shared-by-me.ts 165-179 "signed out shows no button" (:172-173) [retired]; its sheet-close lines :192 onward close its own sheet.
- check-screens.ts: :120 "signed out asks the player to sign in" on `#/messages`, in the server render [hold: the server render runs no effects, so a phone with no mark and no library renders the launch hold ("Checking…"), never the wall; assert the hold and that no Messages text renders; the wall itself is proven by check:signin-wall "new phone"; cook signin-checks-start-b left this one case unseeded on purpose].
- check-guest.ts 551-568 "a signed-out visitor who opens a pass link can close the sheet and keep using the app" [wall after the close: closing the pass sheet without joining leaves a phone with no account on the sign-in screen; the pass sheet itself still closes].
Also grep each file for its storage keys and cookie clears before finishing: `leadSheetsPendingInvite` (check-friends, check-ux-invite-links: a wait on the key being removed after a close flips to: removed after use, refusal or 24 hours), `leadSheetsSignedIn`, `Network.setCookie` (check-links :359, check-guest :508). Anything red outside these files: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the eleven is green 3 runs with `ACCOUNT_REQUIRED` "1" on its Worker (check:screens has no Worker: green with no stored answer).
- The fate table in REPORT: every listed case, fate, old title, new title, what covers a retired case. Case counts before and after per file.
- One converted case proves an invite is dropped after 24 hours on the wall (drive the clock) and not before.
- One converted case proves a guest invite on the same new phone opens the pass sheet and no sign-in screen.
- Each "wall" case is red with the Worker's var removed (show it by name).
### Tests the reviewer will expect
- Every assert marked "stays" is byte-identical (`git diff` shows no change on that line).
- Old, expired, reset and wrong links still fail kindly on the wall: a clear line, no blank page, no data in the refusal (CLAUDE.md Must handle).
- UI: converted cases keep the widths the old cases ran at (360/390/768/1024/1280 px where they had them), light and dark; no screen code changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| eleven checks green in required mode | `q -l <check> -- npm run check:<name>` x3 each |
| every signed-out case has a written fate | the fate table in REPORT |
| links are kept through the wall and run once | check:friends and check:ux-invite-links converted cases, by name |
| an invite ends only by use, refusal or 24 hours | the 24-hour case, by name |
| a guest invite never meets the sign-in screen | the guest case, by name |
| product untouched | name-only diff lists only scripts/ and reports/ |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-flip-links worktree off origin/mls-int-20261113, after signin-wall has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. If a converted case shows the wall misbehaving (a link lost, the invite line missing, a guest invite walled), that is a product bug: write it in REPORT with the case and stop. Any red check outside your eleven: `REPIN-NEEDED <check>:<line> <reason>` and stop. Named checks only, through `q`. Report: reports/signin-flip-links/REPORT.md.
