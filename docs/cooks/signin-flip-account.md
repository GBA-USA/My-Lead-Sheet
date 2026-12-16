/pstack:poteto-mode

## HANDOFF
GOAL: The account, settings, session and route checks prove the walled app: after Sign out, on a new phone, and on a phone whose launch probe is refused, the player is on the sign-in screen and their data is still on the phone; no case depends on a signed-out app. Tests only.
DECIDED: Opus high (auth-family checks). Each owned check that starts a Worker passes `ACCOUNT_REQUIRED: "1"` in its own `startApi` call; a check that answers `/api/me` from its own stub adds `accountRequired: true` to the stub's `401` body and stops seeding `leadSheetsAccountRequired` "0" (cook signin-wall added that seed to check:session-probe). Every signed-out case listed under Rule flips gets one fate, written in REPORT per case: **wall** (sign-in screen, no close button, nothing of the app behind it, every song, draft and setting still in storage); **stays** (an assert still true and worth having is kept word for word: nothing leaks between accounts, nothing is written by a refused probe, exactly one launch request); **retired** (its subject is a signed-out app screen that no longer exists; deleted, with what covers the replacement named in REPORT). A "shared phone" case keeps its account A and account B halves; only the step in between, where someone used the app signed out, changes. A check page starts as a brand-new phone (the harness seeds no library), so it shows the hold and then the wall. A case that seeds `leadSheetsLibraryV2` before its first load starts at "0": it shows the app until the `401` arrives, so wait for the wall there and never assert it at first paint (plan section 4.2, the launch table).
REJECTED: any product change; a skip flag or a two-mode branch inside a case; weakening an assert that is still true; touching the cases session-end-keep-data flipped except where listed here.
Ruled out: the bands, songs and links checks (the other three signin-flip cooks); `scripts/app-page.ts` and `scripts/api-session.ts`; Preview behaviour (plan section 9 Q5: check-ux-preview-entry keeps its Preview-on cases as they are, on a Worker with `ACCOUNT_REQUIRED` empty); the product's signed-out screens, which stay in src/ until cook signin-screens-cleanup.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2, 4.1 and 4.2; `node reports/signin-guest-plan-fable/measure-checks.mjs pins mark`; Terry decisions 1 and 2, Dec 15 2026.
NEEDS TERRY: none.
Context budget: 300K, reason: 11 check files, four of them auth-family and slow, each run three times one at a time.
Changes: none in the product. Eleven checks run in required mode; their signed-out cases are converted or retired.

## Owned files
scripts/check-settings-panel.ts, scripts/check-session-probe.ts, scripts/check-headless-edit.ts, scripts/check-headless-text-size.ts, scripts/check-save-on-exit.ts, scripts/check-routes.ts, scripts/check-password.ts, scripts/check-search.ts, scripts/check-delete-account-wipe.ts, scripts/check-ux-preview-entry.ts, scripts/check-account-signout-handles.ts. No package.json line. (11 files: one area, one kind of change.)

## Rule flips
Lines at 106e0cd; session-end-keep-data flips several of these files first (check-session-probe :627, check-save-on-exit 250-255 and X13, check-search 356-368 and 400-419, check-delete-account-wipe 484-498, check-account-signout-handles 239-245), so re-read each before changing it. Fate in brackets is the plan's proposal; the cook confirms each by running it.
- check-settings-panel.ts: :346 `if (form === "guest") assert.ok(door.drawn && door.text === "Guest", ...)` and every caller that passes the `guest` form [retired: no Settings door without an account]; 918-933 and :1017 (Sign out leaves the sheet signed out) [wall: Sign out lands on the sign-in screen].
- check-session-probe.ts: the case names at 66-76. `valid` (:68) [stays]; `offline` (:71 "the app stays signed out and usable ... never asks again") [wall: the sign-in screen with the offline words, nothing written, no retry storm]; `slow` (:72) [the hold, then the answer]; `server` (:73) and `refused` (:74 "leaves the phone signed out, writes nothing and has no sign-out side effects") [wall; "writes nothing" and "no clearPhone, no backup off" stay]; `late` (:75) [stays]; `once` (:76 "exactly one anonymous GET /api/me per launch") [stays, exactly one]; the `["200 with no account", ...]` row at :573.
- check-headless-edit.ts 245-291 "HE5 (old case 5): signed out: the reload restore works with no account and no sign-in wall, and each account (and signed out) sees only its own unsaved change" (:259 and :381 remove the mark, :262, :270) [the per-account half stays; "works with no account and no sign-in wall" becomes: with no account the sign-in screen shows and the unsaved change is still in storage under its account].
- check-headless-text-size.ts 253-277 "HT7 (old S4): accounts" (:257 "signed out, song 11 is 20.8px", :265 "signed out, song 10 does not open at Ana's 24px") [the signed-out reads are retired; "does not open at Ana's size" stays as a read of account B].
- check-save-on-exit.ts 588-613 "X12 shared phone: account A's change stays A's through a sign-out, the signed-out player and account B" (:598 "signed out, leaving the song asked") [the signed-out player step is retired; A and B stay]; its helpers at :264, :286 and the sign-in helper at :292.
- check-routes.ts: the header :12 "then the real app, signed out, from 360 px" and 536-547 "9b. `#/setlists/nope/` opened fresh (a reload, signed out) is the same missing page" (:541 asserts the mark is null) [signed in: routes are the same for an account; run the app part after `signUp` (its page talks to a Worker, so a returning phone would read 401 and show the session-ended sheet) and keep every route assert].
- check-password.ts: the block that starts at :317 ("signed-out visitor can make an account or close it") and :348 "no account is made" [wall: can make an account, cannot close; "no account is made" stays].
- check-search.ts 356-368 and 369-436 (:363, :413-418: waits on the mark being null and "no band group shows once the phone learns it is signed out") [after session-end-keep-data these are session-end cases; convert only a step that still searches a signed-out app].
- check-delete-account-wipe.ts: :336 ("Bea used this phone first and signed out") and :428 "signed out, My Songs does not list Eve's song" [wall: after Delete account the phone is on the sign-in screen; "does not list Eve's song" stays, read from storage and from the next account's list]; its `closeSheets` helper at :274-279 and its uses (:355, :396, :418, :451, :462, :491).
- check-ux-preview-entry.ts 93-147: the :136 wait on "Sign in to see your bands." with a Sign in button when Preview is off [wall]; 148-200 and :201 onward (Preview on) [unchanged, on a Worker without `ACCOUNT_REQUIRED`].
- check-account-signout-handles.ts 290-350 "no way back asks: a Preview account with no way to sign back in asks before Sign out and Sign out everywhere; Keep keeps it" [stays; after a confirmed Sign out the phone is on the wall]; :276 "no account was made" [stays].
Also grep each file for its storage keys and cookie clears before finishing: `leadSheetsSignedIn` (waits on it being null after Sign out still hold), `leadSheetsAccountRequired`, `leadSheetsBackupV2`, `clearBrowserCookies`, `Max-Age=0`. Anything red outside these files: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the eleven is green 3 runs in required mode. `check:password` and `check:settings-panel` are known to fail under load: run them alone, and rerun once before calling a red run real.
- The fate table in REPORT: every listed case, fate, old title, new title, what covers a retired case. Case counts before and after per file.
- check:session-probe keeps its request count: exactly one `GET /api/me` per launch for a phone with no account, in required mode.
- After Sign out and after Delete account, in required mode: the sign-in screen; another account signs in from it and sees none of the first account's songs.
- Each "wall" case is red with the Worker's var removed or the stub's field removed (show it by name).
### Tests the reviewer will expect
- Every assert marked "stays" is byte-identical (`git diff` shows no change on that line).
- Nothing leaks between accounts on a shared phone: the A and B halves of X12, HE5 and HT7 still run and still bite (name the mutation for each).
- UI: converted cases keep the widths the old cases ran at (360/390/768/1024/1280 px where they had them), light and dark; no screen code changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| eleven checks green in required mode | `q -l <check> -- npm run check:<name>` x3 each, auth-family ones one at a time |
| every signed-out case has a written fate | the fate table in REPORT |
| the launch probe still sends exactly one request | check:session-probe `once`, green, untouched assert |
| shared-phone privacy still proven | X12, HE5, HT7 A and B halves green, with their mutations |
| Preview-on cases unchanged | check:ux-preview-entry 148 onward: `git diff` empty |
| product untouched | name-only diff lists only scripts/ and reports/ |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-flip-account worktree off origin/mls-int-20261113, after signin-wall and signin-move-songs have merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. Auth-family checks run one at a time (on the box under `flock /tmp/mls-auth-checks.lock`). If a converted case shows the wall misbehaving, that is a product bug: write it in REPORT with the case and stop. Any red check outside your eleven: `REPIN-NEEDED <check>:<line> <reason>` and stop. Named checks only, through `q`. Report: reports/signin-flip-account/REPORT.md.
