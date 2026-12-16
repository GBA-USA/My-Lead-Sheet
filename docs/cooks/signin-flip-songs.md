/pstack:poteto-mode

## HANDOFF
GOAL: The song and setlist checks prove the walled app: every case that used My Songs or Setlists with no account either runs as a signed-in player, proves the wall, or is retired with its replacement named. Tests only.
DECIDED: Opus high. Each owned check that starts a Worker passes `ACCOUNT_REQUIRED: "1"` in its own `startApi` call. Every signed-out case listed under Rule flips gets one fate, written in REPORT per case: **wall** (a phone with no account sees the sign-in screen with no close button and nothing of My Songs or Setlists behind it); **signed in** (the case was only signed out by habit: its subject, such as a double tap or a hold menu, is the same for an account, so it runs after `signUp`; a returning phone only on a page with no Worker answer); **stays** (an assert still true and worth having is kept word for word); **retired** (its subject is a signed-out screen that no longer exists; the case is deleted and REPORT names what covers the replacement). `check:songs-signed-out-prompt` retires whole: its subject is the "Sign in to add songs" line on a signed-out My Songs. A check page starts as a brand-new phone (the harness seeds no library), so it shows the hold and then the wall. A case that seeds `leadSheetsLibraryV2` before its first load starts at "0": it shows the app until the `401` arrives, so wait for the wall there and never assert it at first paint (plan section 4.2, the launch table).
REJECTED: any product change; a skip flag or a two-mode branch inside a case; weakening an assert that is still true; keeping a retired case as a comment.
Ruled out: the bands, links and account checks (the other three signin-flip cooks); `scripts/app-page.ts` and `scripts/api-session.ts`; the asked song move (cook signin-move-songs owns check-my-songs-per-account 271-329; it has merged; re-read that case and leave its ask steps alone); the product's signed-out screens, which stay in src/ until cook signin-screens-cleanup.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2 and 4.1; `node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor`; Terry decision 1, Dec 15 2026.
NEEDS TERRY: none.
Context budget: 300K, reason: 11 check files, check-setlist-builder is over 3,000 lines, each run three times.
Changes: none in the product. Ten checks run in required mode; `check:songs-signed-out-prompt` is removed.

## Owned files
scripts/check-songs-signed-out-prompt.ts (deleted), scripts/check-my-songs-per-account.ts, scripts/check-new-song.ts, scripts/check-new-song-draft.ts, scripts/check-hold-my-songs.ts, scripts/check-hold-setlists.ts, scripts/check-hold-tip.ts, scripts/check-list-rows.ts, scripts/check-setlist-builder.ts, scripts/check-setlist-tap-guard.ts, scripts/check-library-consistency.ts, package.json (remove the `check:songs-signed-out-prompt` line; nothing else). (11 files: one area, one kind of change.)

## Rule flips
Lines at 106e0cd. Fate in brackets is the plan's proposal; the cook confirms each by running it.
- check-songs-signed-out-prompt.ts: every case (its words at :21-22, cases at 144-156 and 166-188, its sheet-close line :90) [retired; "new phone" and "screens" in check:signin-wall cover what a phone with no account sees].
- check-my-songs-per-account.ts: :35 `WORDS.prompt` "Sign in to add songs"; 488-529 "guest unchanged: a phone that never signed in lists the same samples as today, keeps its old songs, opens no sign-in sheet, and shows Sign in to add songs as merged" (:519) [wall for the screen; "keeps its old songs" stays, read from storage]; 271-329 (:314 "both signed out: the samples only") [signed in for the listing; the storage asserts stay]; the hold-tip case that starts at :531 signs A out and B in [setup only: B signs in from the wall].
- check-new-song.ts 627-636 "signed out, My Songs offers no + Add a song, and nothing traps the visitor" [retired].
- check-new-song-draft.ts: the block around :592 "signed out, My Songs has no + Add a song" [retired; the draft asserts beside it stay, run as the account].
- check-hold-my-songs.ts 271-283 "signed out shows no Send, Share or Stop sharing; built-in songs show no Edit or Delete" (:275, :278, the `MENU.signedOutOwn` and `MENU.builtInSignedOut` lists) [retired; the signed-in menus are already pinned in the same check]; its sheet-close lines :219, :562-563.
- check-hold-setlists.ts 227-236 "signed out, a built-in setlist has no Delete" [signed in: a built-in setlist has no Delete for an account either, if that is true today; else retired]; :201.
- check-hold-my-songs.ts 284-306 "saved link has Add to setlist and Remove link" and check-hold-setlists.ts 237-267 "a saved-link setlist under Mine shows Live only": signed out only by position (before each check's `signUp` at :307 / :268) [signed in: move that `signUp` before the case; its asserts stay byte-identical].
- check-hold-tip.ts: the block that starts at :218 "boot, signed out, on a phone that never saw the tip" [signed in: the tip is about the rows, not the account].
- check-list-rows.ts 543-596 "R9 the two buttons": :579 "Signed out: neither shows and the list still works" [retired for the signed-out half; the signed-in half stays]; :577.
- check-setlist-builder.ts: 1578-1626 "B9 Show code moved" (:1579-1591: "signed out: no Show code...", "nothing asks for sign-in") [retired for those four asserts]; 2128-2228 "B13 signed out, and a shared phone" (:340 its name in the list) [the signed-out half retired, the shared-phone half stays]; :2515 "this case runs signed out, after B13" in B45 (2514-2572) and every case after B13 that runs signed out by position [signed in: seed or sign up before them; a mouse drag is the same for an account]. Its sheet-close lines :363, :1622-1623, :1641-1642, :2151, :2855, :2996.
- check-setlist-tap-guard.ts 447-451 "double and triple tap (signed out, all widths, light and dark)" and the helper it calls [signed in].
- check-library-consistency.ts 255-265 "switch on: signed out, the shared browser shows the catalog and neither account's songs" [wall: a signed-out shared browser shows the sign-in screen and neither account's songs; "neither account's songs" stays, read from the page]; 418-423 [setup only].
Also grep each file for its storage keys and cookie clears before finishing: `leadSheetsSignedIn` (check-my-songs-per-account, check-library-consistency, check-setlist-builder), `leadSheetsBackupV2` (check-setlist-builder :2515), `leadSheetsSeenHoldTip` (check-hold-tip), `clearBrowserCookies`. Anything red outside these files: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the ten remaining checks is green 3 runs with `ACCOUNT_REQUIRED` "1" on its Worker (the ones with no Worker: green as a returning phone).
- The fate table in REPORT: every listed case, fate, old title, new title, and for a retired case what now covers it. Case counts before and after per file.
- Each case converted to "wall" is red with the Worker's var removed (show it by name). Each case converted to "signed in" still bites: name the mutation that turns it red (the same one as before the change).
### Tests the reviewer will expect
- Every assert marked "stays" is byte-identical (`git diff` shows no change on that line).
- `check:setlist-builder` is long: run it once before the change to have its baseline time and case count.
- UI: converted cases keep the widths the old cases ran at (360/390/768/1024/1280 px where they had them), light and dark; no screen code changes.
- package.json: exactly one line removed (show `git diff --stat package.json`).

## Evidence checklist
| Objective | One proof |
|---|---|
| ten checks green in required mode | `q -l <check> -- npm run check:<name>` x3 each |
| every signed-out case has a written fate | the fate table in REPORT |
| converted cases bite | the off-switch run or the named mutation, per case |
| the retired check is covered | REPORT table: each of its cases next to a `check:signin-wall` case |
| product untouched | name-only diff lists only scripts/, package.json and reports/ |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-flip-songs worktree off origin/mls-int-20261113, after signin-wall and signin-move-songs have merged (move-songs flips check-my-songs-per-account 271-329 and may flip check-setlist-builder B13 and check-library-consistency 255-265). Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. If a converted case shows the wall misbehaving, that is a product bug: write it in REPORT with the case and stop. Any red check outside your eleven: `REPIN-NEEDED <check>:<line> <reason>` and stop. Named checks only, through `q`. Report: reports/signin-flip-songs/REPORT.md.
