## HANDOFF
GOAL: The link, invite, chat and share checks prove the walled app: a visitor with no account who opens a friend, band or code link sees the sign-in screen with the line that says what signing in will do, cannot close it, and the link's action runs once after sign-in; a guest invite never shows that screen. Tests only.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (batch signin-batch-20261216). Each owned check that starts a Worker passes `ACCOUNT_REQUIRED: "1"` in its own `startApi` call. Every signed-out case listed under Rule flips gets one fate, written in REPORT per case: **wall** (sign-in screen, no close button, nothing of the app behind it, the invite line shown, the link kept and run once after sign-in or sign-up); **stays** (an assert still true and worth having is kept word for word, such as "the link added no one"); **retired** (its subject is a signed-out app screen, or closing the sign-in screen, which no longer exists; the case is deleted and REPORT names what covers the replacement). The old rule "closing the sign-in screen drops the invite" has no replacement: the screen cannot be closed, so an invite ends only by use, refusal or its 24 hours, and one converted case proves the 24 hours. A check page starts as a brand-new phone (the harness seeds no library), so it shows the hold and then the wall. A case that seeds `leadSheetsLibraryV2` before its first load starts at "0": it shows the app until the `401` arrives, so wait for the wall there and never assert it at first paint (plan section 4.2, the launch table).
REJECTED: any product change; a skip flag or a two-mode branch inside a case; weakening an assert that is still true; sending a guest invite to the sign-in screen in any case.
Ruled out: the bands, songs and account checks (the other three signin-flip cooks); `scripts/app-page.ts` and `scripts/api-session.ts`; scripts/check-guest.ts cases other than 581-599 (the guest cooks own the rest); the product's signed-out screens, which stay in src/ until cook signin-screens-cleanup.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2, 4.1 and 1.5 (the new wording of "Never trapped"); `node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor`; Terry decisions 1 and 3, Dec 15 2026.
NEEDS TERRY: none.
Decisions locked (planning grill): Terry decisions 1 and 3 (Dec 15 2026): a phone with no account gets the sign-in screen it cannot close, and an invite is used once after sign-in; each signed-out case here becomes wall, stays or retired as listed. Terry go on NEXT-BATCH-PLAN v3 (t1971u, Dec 16 2026), which puts this tests-only cook on Neon.
Context budget: 250K, reason: 11 check files, each run three times.
Changes: none in the product. Eleven checks run in required mode; their signed-out cases are converted or retired.

## What changed (`scripts/` and `reports/` only)

Start head: `551b68c` on branch `cook/signin-flip-links`. Diff across `scripts/`: 11 owned check files (`164 insertions(+), 191 deletions(-)`). Nothing under `src/`, `worker/`, `functions/`, `package.json`, `scripts/app-page.ts`, or `scripts/api-session.ts` was edited.

- Every owned check that starts a Worker passes `ACCOUNT_REQUIRED: "1"` in every `startApi` call:
  - `scripts/check-friends.ts` (2 calls: `apiChecks`, `appChecks`)
  - `scripts/check-links.ts` (1 call)
  - `scripts/check-ux-invite-links.ts` (2 calls: `main`, `short`, via `vars`)
  - `scripts/check-chat.ts` (2 calls: `apiChecks`, `appChecks`)
  - `scripts/check-ux-chat-rooms.ts` (1 call)
  - `scripts/check-tab-retire.ts` (1 call)
  - `scripts/check-sync-rating.ts` (1 call)
  - `scripts/check-share-follow.ts` (4 calls: 3 model/backup Workers + 1 browser Worker)
  - `scripts/check-shared-by-me.ts` (1 call)
  - `scripts/check-guest.ts` (2 calls: main + short-day Worker, via `apiVars`)
- `scripts/check-screens.ts` has no Worker: removed the `signin-wall` setup stand-in that returned `"0"` for `leadSheetsAccountRequired`, and removed `"leadSheetsAccountRequired": "0"` from `store`, so it runs with no stored answer.
- Setup steps that previously booted into a signed-out app before signing up now wait for `.account-sheet[data-step="start"]` and sign up/in from the wall (`check-friends`, `check-ux-invite-links` `fresh`/`createWithPasskey`/`signInFromWall`, `check-chat`, `check-ux-chat-rooms`, `check-tab-retire` startup & `signOut`, `check-sync-rating` signing in `phoneA`/`phoneB` before `2b` so Settings > Connection tests run signed in, `check-share-follow`, `check-shared-by-me` startup & `signOutBrowser`, `check-guest` `fresh`).

## Rule flips: fate per listed case

Base lines are at start head `551b68c`.

| # | File : base lines | Fate | Old title / assert | New title / assert | What covers a retired case |
|---|---|---|---|---|---|
| 1 | `check-friends.ts`:155-160 | **retired** | `openMenu()` is `["Sign in"]` `"signed out, Settings holds only Sign in"`, `"signed-out use calls only the one GET /api/me"`, `pass("signed out, there is no Friends item and the app is unchanged")` | (deleted: no signed-out Settings screen exists; startup waits for the wall before `app.signUp("Sam Rivera")`) | `check:signin-wall` `"new phone"` and `"one request"` |
| 2 | `check-friends.ts`:247-256 (after Sign out) | **wall** | `app.click("✕")`, `openMenu()` = `["Sign in"]`, `"after Sign out the Friends item is gone"`, `"and stays gone after a reload"` | `"after Sign out the sign-in screen has no close button"`, `"after Sign out nothing of the app or Friends shows"`, reload -> `"after a reload the sign-in screen still has no close button"`, `"and Friends stays gone after a reload"`, `pass("signing out returns to the sign-in wall and takes Friends away again")` | — |
| 3 | `check-friends.ts`:258-267 | **stays** + **wall** | `:260` `"the sign-in screen says signing in adds the friend"` (`"Sign in to add your friend."`); `:263` `"a signed-out visitor can close the sign-in screen a friend link opened"`, `:264` `"and closing it leaves no invite waiting"`, `:265` `"still signed out"`, `:267` `"closing drops the invite"` | `:260` **stays** byte-identical; wall asserts: `"a signed-out visitor cannot close the sign-in screen a friend link opened"`, `"nothing of the app or Friends shows behind the sign-in screen"`, `"the friend link waits on the phone until sign-in"`, `"the friend link added no one before sign-in"`; then `app.signUp("Pat Lee")`, `"You and Mike Keys are friends."`, `"using the friend link leaves no invite waiting"`, `"Mike is on Pat's list after sign-up"`, `"and the friend link added Pat once on Mike's side"`, `pass("a signed-out visitor on a friend link sees the sign-in wall with the invite line and adds the friend once after sign-up")` | — |
| 4 | `check-links.ts`:30, 559-571 | **stays** (stranger) + **wall** (signed out) + **retired** (constant) | `:30` `SIGN_IN_TO_JOIN_WORDS`; `"8b. a phone the room refuses before its socket opens says why and stops asking (a stranger, then signed out)"` | `:30` constant removed; title `"8b. a phone the room refuses before its socket opens says why and stops asking (a stranger), and a signed-out phone sees the sign-in wall"`; stranger half (`stan`, `NOT_IN_BAND_WORDS`, 1 socket) **stays**; signed-out half opens the real app on `#/gig/<bandId>/<gigId>` and asserts sign-in wall, no close button, no `.shell-header`/`.gig-view`, route kept, and no gig text | Constant retired; wall replaces signed-out gig screen (`check:signin-wall` `"variants"`) |
| 5 | `check-ux-invite-links.ts`:17-18 | **stays** | `FRIEND_LINE`, `BAND_LINE` | byte-identical (same lines on the wall) | — |
| 6 | `check-ux-invite-links.ts`:190-215 | **stays** + **wall** | `"a signed-out phone that opens either link sees the sign-in sheet with Create account and the invite line, and closing it keeps the app usable with nothing pending"` | `"a signed-out phone that opens either link sees the sign-in wall with Create account and the invite line, cannot close it, and keeps the invite"`; firstLine, Create account, pending asserts **stay** byte-identical; closing/app-usable replaced with no close button, no app behind wall, Escape keeps wall & invite, reload keeps invite line & wall | — |
| 7 | `check-ux-invite-links.ts`:217-239 | **stays** | `"creating an account from that sheet connects the friend or joins the band"` (incl. `:223` `"the sign-in sheet closed itself"`) | byte-identical (starts from the wall via `fresh()`; `createWithPasskey` accepts either `nudge` or auto-closed sheet as `app.signUp` does) | — |
| 8 | `check-ux-invite-links.ts`:263-287 | **stays** + **wall** (24h proof) | `"a pending invite older than 24 hours is dropped"` | `"a pending invite older than 24 hours is dropped on the wall and not before"`; `:269` `"within the day, reopening the app brings the invite back"` and `:279` `"and the stale invite is gone"` **stay** byte-identical; drives clock +23h (invite line & key still kept on wall, no close button) and +25h (still on wall, no close button, no app behind it, invite line gone, `pending()` null); back on today's clock stays gone; `app.signUp("Zoe Late")` does not join the band | — |
| 9 | `check-ux-invite-links.ts`:289-332 | **stays** | `"an expired or stopped link shows the refusal once and leaves nothing pending"` | byte-identical (starts from the wall; stopped & expired codes fail kindly once, name nobody/no band, leave nothing pending, no repeat after reload) | — |
| 10 | `check-ux-invite-links.ts`:381-413 | **retired** (part A) + **stays** (part B) | `"a second account on the same phone never inherits the first's pending invite"`: Part A closed the sign-in sheet to drop the band invite before Bob signed in; Part B had Yan fail offline, sign out, close sheet, then Bob signed in | Part A deleted (closing the sign-in screen no longer exists; an invite ends only by use, refusal, or 24 hours, proven by case 7); Part B setup waits for the wall after Yan's Sign out and signs Bob in via `signInFromWall("bobreed")`, keeping all Part B asserts byte-identical | Closing-to-drop has no replacement (brief DECIDED); 24h expiry covered by `"a pending invite older than 24 hours is dropped on the wall and not before"` |
| 11 | `check-chat.ts`:299 | **retired** | `openMenu()` is `["Sign in"]` `"signed out, Settings has no Messages"` | (deleted: startup waits for the wall before `app.signUp("Sam Rivera")`) | `check:signin-wall` `"new phone"` |
| 12 | `check-ux-chat-rooms.ts`:12, 164-182 | **wall** + **stays** | `:12` header comment; `"signed out, #/messages shows Sign in and nothing is trapped"` (`:167` `"Sign in to see your messages."`) | `:12` header updated for wall; `"signed out, #/messages shows the sign-in wall with no close button and nothing of Messages"`: per route (`#/messages`, `#/messages/<bandId>`) asserts wall, route kept, no close button, no `.shell-header`/`.messages`, `"no room shows signed out on <hash>"` **stays** byte-identical, Create an account available; returns to `#/songs` after `app.signUp("Sam Rivera")` | — |
| 13 | `check-tab-retire.ts`:34, 42, 493, 589-604 | **retired** (constant) + **wall** + **stays** | `:42` `SIGN_IN`; `:493` `signOut()` closed `.account-sheet .account-close`; `"signed out is not trapped"` (`:599` closed `.account-sheet .account-close`) | `:42` constant removed; `:493` `signOut()` waits for the wall with no close button; `"signed out shows the sign-in wall with no close button and no band rows"`: per hash (`#/band/<id>?s=setlists`, `#/band/<id>/setlists`, `#/setlists?band=<id>&setlist=<legacy>`) asserts wall, hash kept, no close button, no `.shell-header`/`.shared-setlists`, `"no band row signed out"` **stays** byte-identical, Create an account available | Constant retired; wall covers signed-out Setlists (`check:signin-wall` `"variants"`) |
| 14 | `check-sync-rating.ts`:793-806 | **wall** | `"4e. a signed-out phone is told to sign in and can close the sheet and carry on"` (`:798` `/Sign in to test with a bandmate/`) | `"4e. a signed-out phone sees the sign-in wall and cannot carry on without signing in"`: clears `phoneB` cookies & storage, verifies `#/settings` shows the wall with no close button and no `.settings`/`.gig-plan-route` and offers Create an account, then opens a `sync-check` link and verifies `"Sign in to test your connection with your bandmate."` on the wall with no close button, no bandmate sheet, and `leadSheetsPendingInvite` set | — |
| 15 | `check-share-follow.ts`:1293-1301 | **retired** | `"signed out, the builder has no Share with a band"` | (deleted: startup waits for the wall before `app.signUp("Sam Rivera")`) | `check:signin-wall` `"new phone"` |
| 16 | `check-shared-by-me.ts`:165-174 | **retired** | `"signed out shows no button"` (`:172-173`) | (deleted: startup waits for the wall; `signOutBrowser()` waits for the wall instead of `.shell-header`; sheet-close lines `:192` onward untouched) | `check:signin-wall` `"new phone"` |
| 17 | `check-screens.ts`:44-60, 132-139 | **hold** | `leadSheetsAccountRequired: "0"` stand-in & store entry; `:137-138` `"is titled Messages"`, `"signed out asks the player to sign in"` | Removed `"0"` stand-in and store entry (runs with no stored answer); for `#/messages` and `#/messages/dm_x` signed out asserts `"Checking…"` launch hold renders and no `<h1>Messages</h1>` or `"Sign in to see your messages."` renders | Wall itself proven by `check:signin-wall` `"new phone"` |
| 18 | `check-guest.ts`:581-598 | **stays** + **wall** (after close) | `"a signed-out visitor who opens a pass link can close the sheet and keep using the app"` | `"a signed-out visitor who opens a pass link sees the pass sheet with no sign-in screen, and closing it leaves them on the sign-in wall"`: asserts `!signInSheet` while `.guest-pass-sheet` is open on the new phone, closes pass sheet via `✕`, asserts wall open with no close button and no `.shell-header`, reload keeps wall and does not reopen pass sheet; `"the pass is not kept to reopen the sheet"` and `"and nobody holds the pass"` **stay** byte-identical | — |

### Helper pins in `check-ux-invite-links.ts` (`pins helper`)
At start head: `130` (`pick("Sign in")` inside `signInFromSettings` — replaced by `signInFromWall`), `156`, `166`, `181`, `336`, `362`, `394` (six `app.signUp(...)` calls, all unchanged and starting from the wall).

### Storage keys and cookie clears audit
- `leadSheetsPendingInvite`: `check-friends.ts` (asserted present on wall before sign-up, `null` after friend link runs on sign-up), `check-ux-invite-links.ts` (kept on wall through Escape/reload/23h, `null` after use, refusal, or 25h), `check-sync-rating.ts` (asserted present for `sync-check` link on wall, cleared before `phoneB` signs in for `4f`), `check-guest.ts` (`null` after closing guest pass sheet — stays byte-identical).
- `leadSheetsSignedIn`: `check-tab-retire.ts`:492 (`signOut` wait — unchanged), `check-shared-by-me.ts`:85,108 (`signOutBrowser`/`signInAs` — unchanged), `check-screens.ts`:60,134,136 (unchanged seed/delete/restore; `"leadSheetsAccountRequired"` removed), `check-guest.ts`:544 (`signedInAs` — unchanged).
- `Network.setCookie` / `Network.clearBrowserCookies`: `check-links.ts`:355,359 (stranger/member cookie seed — unchanged), `check-ux-invite-links.ts`:99 (`fresh()` — unchanged), `check-chat.ts`:411 (session-end account switch — unchanged), `check-sync-rating.ts`:526 (`signIn` — unchanged; plus `clearBrowserCookies` in `4e` to test signed-out wall), `check-guest.ts`:534,543 (`fresh()`/`signedInAs` — unchanged).

### Case counts before (`551b68c`) and after

| File | cases before | cases after | asserts before | asserts after | Note |
|---|---:|---:|---:|---:|---|
| `scripts/check-screens.ts` | 24 (`check(`) | 24 (`check(`) | 0 | 0 | row 17 (uses `check(ok, msg)`) |
| `scripts/check-friends.ts` | 0 (2 blocks) | 0 (2 blocks) | 71 | 75 | rows 1-3 |
| `scripts/check-ux-invite-links.ts` | 12 | 12 | 47 | 53 | rows 5-10 |
| `scripts/check-links.ts` | 24 | 24 | 95 | 99 | row 4 |
| `scripts/check-chat.ts` | 0 (3 blocks) | 0 (3 blocks) | 110 | 109 | row 11 |
| `scripts/check-ux-chat-rooms.ts` | 14 | 14 | 76 | 78 | row 12 |
| `scripts/check-tab-retire.ts` | 12 | 12 | 52 | 55 | row 13 |
| `scripts/check-sync-rating.ts` | 34 | 34 | 125 | 129 | row 14 |
| `scripts/check-share-follow.ts` | 32 | 31 | 136 | 134 | row 15 (1 retired) |
| `scripts/check-shared-by-me.ts` | 17 | 16 | 72 | 70 | row 16 (1 retired) |
| `scripts/check-guest.ts` | 31 | 31 | 156 | 160 | row 18 (only 581-599 touched) |

### Visitor pins (`node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor`)
- Before (`551b68c`) in owned files: `check:friends` (260), `check:links` (30, 560), `check:screens` (138), `check:sync-rating` (798), `check:tab-retire` (42), `check:ux-chat-rooms` (12, 167), `check:ux-invite-links` (17, 18).
- After in owned files: `check:friends` (254 — stays invite line), `check:ux-invite-links` (17, 18 — stays `FRIEND_LINE`, `BAND_LINE`), `check:sync-rating` (808 — wall invite line for `sync-check`), `check:screens` (124 — negated assert proving no Messages text renders during hold). `check:links`, `check:ux-chat-rooms`, and `check:tab-retire`: 0 pins.

## Verification runs (all logs in `.verify-logs/signin-flip-links/`)

One initial failure during development: `check:ux-chat-rooms` pass 1 initially failed (`EXIT=1`) on `"the room list shows every band room and DM..."` because removing the old signed-out `#/messages` Back-navigation left `location.hash` at `#/messages/<bandId>` during `app.signUp("Sam Rivera")` instead of `#/songs`. Restoring `location.hash = "#/songs"` right after `app.signUp("Sam Rivera")` fixed it; `check:ux-chat-rooms` then passed 3/3 (`EXIT=0`). No other check failed in any final run.

| Command | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `npm run build` | `EXIT=0` (`build.log`) | — | — |
| `npm run check:screens` | `EXIT=0` (`pass1-screens.log`) | `EXIT=0` (`pass2-screens.log`) | `EXIT=0` (`pass3-screens.log`) |
| `npm run check:friends` | `EXIT=0` (`pass1-friends.log`) | `EXIT=0` (`pass2-friends.log`) | `EXIT=0` (`pass3-friends.log`) |
| `npm run check:ux-invite-links` | `EXIT=0` (`pass1-ux-invite-links.log`) | `EXIT=0` (`pass2-ux-invite-links.log`) | `EXIT=0` (`pass3-ux-invite-links.log`) |
| `npm run check:links` | `EXIT=0` (`pass1-links.log`) | `EXIT=0` (`pass2-links.log`) | `EXIT=0` (`pass3-links.log`) |
| `npm run check:chat` | `EXIT=0` (`pass1-chat.log`) | `EXIT=0` (`pass2-chat.log`) | `EXIT=0` (`pass3-chat.log`) |
| `npm run check:ux-chat-rooms` | `EXIT=0` (`pass1-ux-chat-rooms.log`) | `EXIT=0` (`pass2-ux-chat-rooms.log`) | `EXIT=0` (`pass3-ux-chat-rooms.log`) |
| `npm run check:tab-retire` | `EXIT=0` (`pass1-tab-retire.log`) | `EXIT=0` (`pass2-tab-retire.log`) | `EXIT=0` (`pass3-tab-retire.log`) |
| `npm run check:sync-rating` | `EXIT=0` (`pass1-sync-rating.log`) | `EXIT=0` (`pass2-sync-rating.log`) | `EXIT=0` (`pass3-sync-rating.log`) |
| `npm run check:share-follow` | `EXIT=0` (`pass1-share-follow.log`) | `EXIT=0` (`pass2-share-follow.log`) | `EXIT=0` (`pass3-share-follow.log`) |
| `npm run check:shared-by-me` | `EXIT=0` (`pass1-shared-by-me.log`) | `EXIT=0` (`pass2-shared-by-me.log`) | `EXIT=0` (`pass3-shared-by-me.log`) |
| `npm run check:guest` | `EXIT=0` (`pass1-guest.log`) | `EXIT=0` (`pass2-guest.log`) | `EXIT=0` (`pass3-guest.log`) |

## Off-switch bite proofs (throwaway copies, deleted immediately after each run)

Each throwaway copy `scripts/_bite-check-<name>.ts` removed `ACCOUNT_REQUIRED: "1"` (or restored `leadSheetsAccountRequired: "0"` in `check:screens`), ran once with `node --experimental-strip-types`, and was removed in `finally` (verified 0 `_bite*` files remain). `check:chat`, `check:share-follow`, and `check:shared-by-me` have only retired signed-out cases (no converted wall case).

| Check | Exit | Red case(s) by name | Log |
|---|---|---|---|
| `check:screens` | `EXIT=1` | `FAIL #/messages signed out renders the launch hold`, `FAIL #/messages signed out renders no Messages text`, `FAIL #/messages/dm_x signed out renders the launch hold`, `FAIL #/messages/dm_x signed out renders no Messages text` | `.verify-logs/signin-flip-links/bite-screens.log` |
| `check:friends` (superseded, see "Fix pass 1") | `EXIT=1` | `Error: timed out waiting for the sign-in wall after Sign out`. This log (08:09) predates the committed check file (41fc1c0, 08:49), which added the new-phone wall wait at `:154` | `.verify-logs/signin-flip-links/bite-friends.log` |
| `check:friends` wall 1 of 3, new phone (`:154`; fix pass 1) | `EXIT=1` | `Error: timed out waiting for the sign-in wall at http://localhost:49951/#/songs` (setup of "signed in, Settings offers Friends, also after a reload"; the flag-off file reaches no later case) | runs `...-self-fix1_20261218-090700/tool-logs/20261218-090928-47043-bite-friends-link-off.log` |
| `check:friends` wall 2 of 3, sign-out (fix pass 1) | `EXIT=1` (control `on`: `EXIT=0`) | `FAIL signing out returns to the sign-in wall and takes Friends away again: timed out waiting for the sign-in wall after Sign out at http://localhost:64798/#/settings/songs` | `...-091235-47181-bite-friends-signout-off.log`; control `...-091304-47205-bite-friends-signout-on.log` |
| `check:friends` wall 3 of 3, friend link (fix pass 1) | `EXIT=1` (control `on`: `EXIT=0`) | `FAIL a signed-out visitor on a friend link sees the sign-in wall with the invite line and adds the friend once after sign-up: a signed-out visitor cannot close the sign-in screen a friend link opened` (the 14 cases before it `ok`) | `...-091216-47155-bite-friends-link-off3.log`; control `...-091156-47133-bite-friends-link-on2.log` |
| `check:ux-invite-links` | `EXIT=1` | `FAIL a signed-out phone that opens either link sees the sign-in wall with Create account and the invite line, cannot close it, and keeps the invite: a friend link: the sign-in wall has no close button`; `FAIL a pending invite older than 24 hours is dropped on the wall and not before: at 23 hours the wall still has no close button`; `FAIL a second account on the same phone never inherits the first's pending invite: timed out waiting for the sign-in wall after Sign out` | `.verify-logs/signin-flip-links/bite-ux-invite-links.log` |
| `check:ux-chat-rooms` | `EXIT=1` | `FAIL signed out, #/messages shows the sign-in wall with no close button and nothing of Messages: timed out waiting for the sign-in wall on #/messages` | `.verify-logs/signin-flip-links/bite-ux-chat-rooms.log` |
| `check:tab-retire` | `EXIT=1` | `FAIL signed out shows the sign-in wall with no close button and no band rows: timed out waiting for the sign-in wall at #/band/...?s=setlists` | `.verify-logs/signin-flip-links/bite-tab-retire.log` |
| `check:sync-rating` | `EXIT=1` | `FAIL 4e. a signed-out phone sees the sign-in wall and cannot carry on without signing in` | `.verify-logs/signin-flip-links/bite-sync-rating.log` |
| `check:guest` | `EXIT=1` | `FAIL a signed-out visitor who opens a pass link sees the pass sheet with no sign-in screen, and closing it leaves them on the sign-in wall: timed out waiting for the pass sheet closed and the sign-in wall open` | `.verify-logs/signin-flip-links/bite-guest.log` |
| `check:links` | `EXIT=1` | `FAIL 8b. a phone the room refuses before its socket opens says why and stops asking (a stranger), and a signed-out phone sees the sign-in wall` | `.verify-logs/signin-flip-links/bite-links.log` |

## Still-true asserts untouched & diff hygiene

- Verified via `git diff -U0 -- scripts/`: `0` diff lines touch any of the 11 `"stays"` asserts (`Sign in to add your friend.`, `the sheet's first line says what signing in does`, `Create account is right there`, `the invite waits on the phone while the sheet is open`, `the sign-in sheet closed itself`, `within the day, reopening the app brings the invite back`, `and the stale invite is gone`, `no room shows signed out`, `no band row signed out`, `the pass is not kept to reopen the sheet`, `and nobody holds the pass`).
- No fixed sleeps added (`git diff` matched only the unindented pre-existing `sleep(4000)` and poll interval `sleep(100)` in `check-links.ts`).
- Converted cases preserve all original viewport widths and light/dark loops (`check:tab-retire` 360/390/768/1024/1280 light/dark, `check:share-follow` 360/390/768/1024/1280/1440 light/dark, `check:shared-by-me` 360/390/768/1024/1280 light/dark, `check:sync-rating` 360/390, `check:guest` 360/390).

## Fix pass 1 (self-check P2, paperwork, Dec 18 2026)

Finding: check:friends has two wall cases, and the first bite showed only the sign-out one red. check:friends throws at its first failed assert, so with the flag off it stopped at the sign-out block (`:243`) and never ran the friend-link case (`:252-264`).

The first flag-off run of this pass (b5f7282) found more. At the current head check:friends has three wall points, not two. The old `bite-friends.log` (08:09) ran an earlier draft. The committed file (41fc1c0, 08:49) added a new-phone wall wait at `:154`, and a flag-off run now stops there, before the sign-out case. So each wall point is bitten on its own:

1. New phone, `:154` (setup of "signed in, Settings offers Friends, also after a reload"). A flag-off run of the file as it stands stops here.
2. Sign-out, `:237-250` "signing out returns to the sign-in wall and takes Friends away again".
3. Friend link, `:252-264` "a signed-out visitor on a friend link sees the sign-in wall with the invite line and adds the friend once after sign-up".

Case: `reports/signin-flip-links/bite-friends-link.mjs off|on signout|link` (committed, rerunnable from the worktree root). It builds a throwaway `scripts/_bite-check-friends-link.ts` from the current `scripts/check-friends.ts` with anchored edits. Each anchor must match exactly once or the script aborts. Mode `off` removes both `ACCOUNT_REQUIRED: "1"`. It always swaps the `:154` wall wait for a wait that holds in both modes: the wall at step "start" or the app's gear. A new phone holds on Checking… with neither (`src/App.tsx:157,273`). A first try that cut the line outright made the flag-on control red ("timed out waiting for the gear", `20261218-091108-47105-bite-friends-link-on.log`), because `signUp` ran before the wall was up. For `link` it also cuts the sign-out wall block, from the "the sign-in wall after Sign out" wait to its `pass(...)` line, keeping the Sign out tap and the step "start" wait. It wraps the target case so a throw prints `FAIL <case title>: <assert>`. The copy is deleted in `finally`. Mode `on` keeps the flag. It is the control: the same cut copy is green, so the red comes from the flag and not from the cuts.

Expected: `off signout` is red at "the sign-in wall after Sign out". `off link` is red at "a signed-out visitor cannot close the sign-in screen a friend link opened" (`:255`), after the "stays" line `:254` passes. Both `on` runs are green.

Measured (logs in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-signin-flip-links-self-fix1_20261218-090700\tool-logs\`): all three wall points red by name with the flag off, both controls green, and the briefed `npm run check:friends` green at this head (`20261218-091321-47226-check-friends.log`, exit=0, 15 `ok` and "check:friends passed"). See the bite table rows above and FIX-PROOF.txt. `scripts/check-friends.ts` is unchanged in this pass (`git diff 10f431d -- scripts/` is empty).

Nits (P3), not changed: the rule 5 strict reading, check-sync-rating 4e, check-links 8b, check-ux-invite-links `:204-206` and the PRE-EXISTING nudge point at `src/account.tsx:410` are the judge's own "accepted as forced" or "covered elsewhere" notes. No edit is owned for them here. The nudge point goes to CoS as a product question.

## EDGE-CASES rows

EC-251, in `reports/signin-flip-links/EDGE-CASES-row.md` (a check that throws at its first assert hides its later wall cases from a flag-off bite).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| eleven checks green in required mode | `npm run build` (`EXIT=0`) + all 11 owned checks green 3 runs each (`33/33` `EXIT=0`) with `ACCOUNT_REQUIRED: "1"` (and no stored answer in `check:screens`); all 8 wall/hold checks proven to bite red (`EXIT=1`) by name with the var removed | PASS | `.verify-logs/signin-flip-links/build.log`, `.verify-logs/signin-flip-links/pass{1,2,3}-<name>.log`, `.verify-logs/signin-flip-links/bite-<name>.log` |
| every signed-out case has a written fate | Fate table above (rows 1-18) covering every listed Rule-flips site, old/new titles, replacement `check:signin-wall` cases for retired ones, and before/after case & assert counts per file | PASS | `reports/signin-flip-links/REPORT.md` |
| links are kept through the wall and run once | `check:friends`: `"a signed-out visitor on a friend link sees the sign-in wall with the invite line and adds the friend once after sign-up"`; `check:ux-invite-links`: `"a signed-out phone that opens either link sees the sign-in wall with Create account and the invite line, cannot close it, and keeps the invite"`, `"creating an account from that sheet connects the friend or joins the band"`, `"a password sign-in and a Google return both complete the pending invite"` (all 3/3 `ok`); the check:friends friend-link case bites red by name with the flag off and is green with it on (fix pass 1, FIX-PROOF.txt) | PASS | `.verify-logs/signin-flip-links/pass{1,2,3}-friends.log`, `.verify-logs/signin-flip-links/pass{1,2,3}-ux-invite-links.log`, `reports/signin-flip-links/FIX-PROOF.txt` |
| an invite ends only by use, refusal or 24 hours | `check:ux-invite-links`: `"a pending invite older than 24 hours is dropped on the wall and not before"` (23h kept on wall, 25h dropped on wall, sign-up after 24h does not join) + `"an expired or stopped link shows the refusal once and leaves nothing pending"` (all 3/3 `ok`) | PASS | `.verify-logs/signin-flip-links/pass{1,2,3}-ux-invite-links.log`, `.verify-logs/signin-flip-links/bite-ux-invite-links.log` |
| a guest invite never meets the sign-in screen | `check:guest`: `"opening a pass with no account shows the pass sheet and Join, with no sign-in screen and no name field"` and converted case `"a signed-out visitor who opens a pass link sees the pass sheet with no sign-in screen, and closing it leaves them on the sign-in wall"` (all 3/3 `ok`) | PASS | `.verify-logs/signin-flip-links/pass{1,2,3}-guest.log`, `.verify-logs/signin-flip-links/bite-guest.log` |
| product untouched | `git diff --name-only` lists only the 11 owned `scripts/check-*.ts` files (+ `reports/signin-flip-links/REPORT.md`); 0 changes under `src/`, `worker/`, `functions/`, `package.json`, `scripts/app-page.ts`, or `scripts/api-session.ts` | PASS | this report |
