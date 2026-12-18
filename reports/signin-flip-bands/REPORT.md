## HANDOFF
GOAL: The band and gig checks prove the walled app: a visitor with no account who opens a band, gig or setlist link sees the sign-in screen, nothing of the band, and lands where the link pointed after signing in. Tests only.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (batch signin-batch-20261216). Each owned check starts its Worker with `ACCOUNT_REQUIRED: "1"` in its own `startApi` call, so it is green whatever the harness default is. Every signed-out case listed under Rule flips gets one of three fates, written in REPORT per case: **wall** (the visitor sees the sign-in screen with no close button, nothing of the app behind it, the link kept and run once after sign-in); **stays** (an assert that is still true and still worth having, such as "the link joined no one" or "nothing of the band shows", is kept word for word); **retired** (the case's subject is a signed-out app screen that no longer exists; the case is deleted and REPORT names the `check:signin-wall` case that covers the replacement). Sign-ups go through `signUp` in `scripts/app-page.ts`, which already starts from an open sign-in screen. A returning phone (`returningPhone`) is only for pages with no Worker answer; on a page that talks to a Worker a signed-in start is `signUp` (a mark with no session reads 401 and shows the session-ended sheet). A check page starts as a brand-new phone (the harness seeds no library), so it shows the hold and then the wall. A case that seeds `leadSheetsLibraryV2` before its first load starts at "0": it shows the app until the `401` arrives, so wait for the wall there and never assert it at first paint (plan section 4.2, the launch table).
REJECTED: any product change; a skip flag or a "run only when not required" branch (convert or retire, never both modes in one case); weakening an assert that is still true; re-pinning anything outside the listed sites.
Ruled out: the songs, links and account checks (the other three signin-flip cooks); `scripts/app-page.ts` and `scripts/api-session.ts`; the product's signed-out screens, which stay in src/ until cook signin-screens-cleanup.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2 and 4.1; `node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor` at your start head; Terry decision 1, Dec 15 2026.
NEEDS TERRY: none.
Decisions locked (planning grill): Terry decision 1 (Dec 15 2026): a phone with no account gets the sign-in screen and cannot use the app signed out, so each signed-out case here becomes wall, stays or retired as listed. Terry go on NEXT-BATCH-PLAN v3 (t1971u, Dec 16 2026), which puts this tests-only cook on Neon.
Context budget: 250K, reason: 10 check files, several over 500 lines, each run three times.
Changes: none in the product. Ten checks run against a Worker that requires accounts; their signed-out cases are converted or retired.

**Resolved on base:** the one blocker the earlier retries hit, stock `check:signin-wall` red on Windows (EPERM at `scripts/check-signin-wall.ts:474`), was fixed on origin/mls-int-20261113 by `f56404f` (`"junction"` type) and merged here as `0cb441e`. This cook did not edit that file. The run-time preload `win-junction-shim.mjs` is deleted, and the third retry below runs every check stock at the merged head.

## Who did what

- `d48020f` "tests first": the Neon writer (gemini-4-neon-high) converted the ten checks. It stopped on the runner's UNCOMMITTED gate: its REPORT.md was staged, never committed, and its proof logs (`scratch/logs/...`) were not kept anywhere in the worktree.
- Escalated retry (Claude Opus 5.5, Dec 18 2026): I reviewed every hunk of `d48020f` against the brief, added one assert to each of two cases (below), committed, then reran every proof from scratch. Every number in this report comes from this retry's own logs under `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-flip-bands_20261218-022610\tool-logs\`. None of the earlier attempt's claims are reused.
- `/pstack:poteto-mode`: the Skill tool refuses it (`disable-model-invocation`, user-invoke only). The brief was worked without it.

## What changed (scripts/ and reports/ only)

- Every owned check passes `ACCOUNT_REQUIRED: "1"` to its own `startApi` call: check-bands (2 calls), check-band-dead-ends (`closed`), check-gig-plan, check-gig-plan-record (3 calls), check-gig-check-in, check-phone-layout, check-ux-band-page, check-ux-plan-gig-route, check-e2e-walks and check-setlist-code (2 calls). The one Worker left as it was is check-band-dead-ends `open` (`PREVIEW_OPEN_ACCESS: "1"`, :85), which the brief puts out of bounds ("Its Preview lines ... are not yours to change").
- Setup steps that walked a signed-out app to reach Sign in now start at the wall and call `app.signUp` (check-gig-plan, check-phone-layout x2, check-setlist-code `finishSignUp`, check-band-dead-ends `freshPlayer`, check-gig-plan-record's no-keystroke sign-up, check-e2e-walks `signIn` / `backToSongs`, check-gig-check-in `pageAs(null)` and `switchInApp`). These are setup only; no assert in them changed meaning.
- This retry added one assert to each of two cases: `check-ux-band-page` asserts "the wall keeps the link's address <hash>" and `check-ux-plan-gig-route` asserts "the wall keeps the plan link's address". The brief's wall definition includes "the link kept". Those two cases open routes, not codes, and the earlier attempt only showed the wall itself.
- (Removed in the third retry) `reports/signin-flip-bands/win-junction-shim.mjs`, a run-time preload used only until base `f56404f` fixed check:signin-wall:474. It was never imported by any check.

## Rule flips: fate per listed case

Lines are at the start head `1f062f4` (= merge-base with origin/mls-int-20261113; session-end-keep-data's setlist-code flip had already landed, and the lines were re-read there).

| # | File : base lines | Fate | Old title / assert | New title / assert | check:signin-wall case covering a retired one |
|---|---|---|---|---|---|
| 1 | check-bands.ts:208-211 (`openMenu()` = `["Sign in"]`) | **retired** | "signed out, Settings has no Bands" | (deleted: with no account there is no Settings to open) | `new phone: required, a new phone holds on Checking…, then the sign-in screen with no ✕; … nothing behind it can be reached by Tab or tap` |
| 2 | check-bands.ts:213-218 | **wall** | "a signed-out visitor can close the sign-in screen a band link opened" / "and is back in the app, still signed out" | "a signed-out visitor cannot close the sign-in screen a band link opened", "nothing of the app shows behind the sign-in screen", "nothing of the band shows before sign-in", "the band link joined no one before sign-in"; then `app.signUp("Sam Rivera")`, the band page opens, "You joined The Blue Notes." and members = Terry, Sam (joined once) | — |
| 3 | check-bands.ts:221-226 (the nudge steps after the band link) | **wall** (setup) | "a new player sees the add-a-password nudge before the band opens" / "after Not now the sign-in sheet closes itself, with no Join step on the way" | sign-up through `app.signUp`; "after sign-up the sign-in sheet closes itself, with no Join step on the way". The nudge assert is no longer true in required mode. Probe (scratch copy of check-bands with the old Create-account taps in place of `app.signUp`, required Worker): `PROBE step after sign-up from the band-link wall: no sheet | bands-sheet: false | band-page: true` (log `20261218-025239-2425-probe-nudge-bands.log`). The band opens with no nudge, so this is not a weakened still-true assert | — |
| 4 | check-bands.ts:318-322 (after Sign out) | **wall** | `app.click("✕")` + "after Sign out the Bands item is gone" | "after Sign out the sign-in screen has no close button", "after Sign out nothing of the app or Bands shows" | — |
| 5 | check-band-dead-ends.ts:320-329 (:326 `.bands-tab-note`, :327 title) | **wall** | "no preview: the band link asks to sign in, never trapped" | "no preview: the band link shows the sign-in wall with no close button and no app behind it", "no preview: nothing of the band shows behind the wall", "no preview: the wall offers Create an account, never trapped". `assert.equal(await me(), undefined, "no preview: the phone is signed out")` and the Preview lines :16, :85, :308-315 unchanged | — |
| 6 | check-gig-plan.ts:412-426 (:413 wait, :416, :417) | **wall** | "a signed-out visitor can close the sign-in screen the gig link opened" / "and is back in the app, still signed out" | "a signed-out visitor cannot close the sign-in screen the gig link opened", "nothing of the app or gig shows behind the sign-in screen", "nothing of the gig shows before sign-in"; `app.signUp("Pat Lee")` and the kept gig link lands on "This gig is for tonight's lineup" with no card for Pat. Lineup asserts around it unchanged | — |
| 7 | check-gig-plan-record.ts:693 | **stays** | "the app does not show Sam signed out" | byte-identical (now :691); green in required mode, so no flip | — |
| 8 | check-gig-check-in.ts:1068, 1101-1103 (K12, :1101 wait) | **wall** | "…; a signed-out gig link can sign in or close" (clicked ✕, "the visitor back in the app") | "…; a signed-out gig link shows the sign-in wall with no close button and runs after sign-in": "the sign-in screen has no close button", "nothing of the app or gig shows behind the sign-in screen", "nothing of the band or gig shows before sign-in", then password sign-in as Lee and "the kept gig link to run after sign-in" (band page or gig view of that gig). The :1101 wait keeps its words "the sign-in path for a signed-out visitor" | — |
| 9 | check-gig-check-in.ts:1242ff (K24 shared phone) | **stays** (setup only) | K24 asserts | K24 asserts unchanged; `switchInApp(null)` no longer taps ✕ after Sign out (the wall has none); `switchInApp(who)` signs the next player in from the wall | — |
| 10 | check-phone-layout.ts:128-133 | **retired** | "signed out, the Bands tab shows Sign in at least 44px tall, not a New band sheet" | (deleted: no signed-out Bands tab exists) | `screens: the sign-in screen at 360, 390, 768, 1024 and 1280 px, light and dark: no sideways scroll, every control 44 px, one line per button at 360 px` |
| 11 | check-ux-band-page.ts:171-183 (:174 wait) | **wall** | "signed out, the Bands tab shows Sign in and nothing is trapped" | "signed out, the Bands tab and band route show the sign-in wall with no close button and nothing of the band": per route (`#/band/<id>`, `#/bands`) "the wall keeps the link's address", "no close button", "nothing of the app shows behind the wall", "nothing of the band shows", "Create an account is available" | — |
| 12 | check-ux-plan-gig-route.ts:177-187 (:179 wait) | **wall** | "signed out, the Plan gig route shows Sign in and closing it leaves nothing on screen" | "signed out, the Plan gig route shows the sign-in wall with no close button and nothing of the band": "the wall keeps the plan link's address", "no close button on the sign-in wall", "nothing of the app shows behind the sign-in wall", "nothing of the band or setlist shows signed out", "Create an account is available on the sign-in wall" | — |
| 13 | check-e2e-walks.ts:43 `SIGN_IN_TO_BANDS` | **retired** (constant) | `const SIGN_IN_TO_BANDS = "Sign in to see your bands."` | removed: no case reads it after the flips | `variants: the wall on #/songs, #/bands, #/band/<id>, …` |
| 14 | check-e2e-walks.ts:163-187 walk 1 twin (:181) | **wall** | "walk 1 start twin: offline start shows the offline note" ("offline, no sheet over the list", "offline, a guest still gets the song list", "the sheet closes: not trapped") | "walk 1 start twin: offline start shows the sign-in wall with the offline note and Try again": "offline, the sign-in wall has no close button", "offline, nothing of the app shows behind the wall", "offline, no song list shows behind the wall", "the sign-in wall shows the offline note", "the sign-in wall offers Try again"; "nothing signs in while offline" **stays** byte-identical | — |
| 15 | check-e2e-walks.ts:197-205 walk 1 start (not a listed line; flipped by the required Worker) | **wall** | "a guest opens on the song list", "no login wall: no sheet over the list", "a guest sees songs", "the sheet ends on the account", "the account shows the player's @name" | "login wall: no close button on the sign-in screen", "login wall: nothing of the app behind the sign-in screen", "login wall: no songs show before sign-in"; after sign-in "the phone is signed in as the player" and "the song list shows" are unchanged. The two account-sheet asserts cannot be true here: signed in from the wall, `walled` turns false and `accountOpen` was never set (`src/App.tsx:157,268`), so the sheet unmounts. Probe (scratch copy of check-e2e-walks with both asserts put back after the wall sign-in, required Worker): `PROBE after wall sign-in: sheet step = no sheet | shell-header: 1` and `FAIL walk 1 start @ Fold 7 folded 344x882: the sheet ends on the account`, the same at 884x1104 (log `20261218-030227-2978-probe-walk1-account-asserts.log`). They are false in required mode, not weakened | — |
| 16 | check-e2e-walks.ts:489-516 walk 5 twin (:495, :496, :501-514, :506, :516) | **wall** + **stays** | "walk 5 band twin: a signed-out visitor opens the band link, closes the sheet and continues" (:495 "the sheet closes: not trapped", the band page offering Sign in, "the sign-in sheet closes again", "on the same address", "and asks to sign in") | "walk 5 band twin: a signed-out visitor opening the band link sees the sign-in wall, nothing of the band, and joins once after sign-in": "the sign-in wall has no close button", "nothing of the app shows behind the wall", per route `#/band/<id>?s=gigs` and `#/bands` "the wall has no close button" and "nothing of the app or band shows", then a password sign-in: "after sign-in the kept band link opens the band", "the kept band link joined the visitor once" (3 members), "the visitor is signed in". **Stays**, byte-identical: :496 "the visitor is still signed out", :504 "and shows no band page", :506 "nothing of the band shows to a signed-out visitor", :516 "the link joined no one while signed out" | — |
| 17 | check-e2e-walks.ts sheet-close helper lines :25, :266, :495, :501, :510 | :25 header words rewritten for the wall; :495, :501, :510 removed with the case they closed (row 16); :266 unchanged | — | — | — |
| 18 | check-setlist-code.ts:30 header comment | **wall** (words) | "signed out says "Sign in to see your bands." with Sign in" | "signed out the sign-in wall covers the app" | — |
| 19 | check-setlist-code.ts:244-260 (:248 wait) | **wall** + **stays** | "the top menu has Songs, Setlists and Bands tabs, and Bands lists the player's bands" (waited on "Sign in to see your bands.") | same title; "signed out on Bands, the sign-in wall has no close button", "signed out on Bands, nothing of the app shows behind the wall", then sign-up from the wall. "three tabs: My Songs, Setlists, Bands" and "the Bands tab has its own address" kept word for word, now asserted after sign-up (there are no tabs behind the wall) | — |
| 20 | check-setlist-code.ts:503-524 | **wall** | "a signed-out visitor who opens a setlist link can sign in or close the sheet and keep using the app" | "a signed-out visitor who opens a setlist link sees the sign-in wall with no close button, and lands on the link after signing in": "the sign-in wall has no close button", "nothing of the app or setlist shows behind the wall", "nothing of the band or setlist shows before sign-in", sign-up from the wall, then "the landing after signing in" (`NOT_IN_BAND` on the band sheet) | — |
| 21 | check-setlist-code.ts sheet-close lines :203-204, :303, :334, :341, :390, :402, :437, :443, :500, :522, :541 | unchanged | — | every one is present byte-identical at head; `closeSheets()` calls base 10, head 10. :503 and :512 are row 20's own title and close step | — |
| 22 | storage keys / cookie clears in the ten | unchanged (setup or mark reads) | `leadSheetsSignedIn` (e2e-walks :92, gig-check-in :475, gig-plan-record :588-704, setlist-code :496), `Network.setCookie` (gig-plan-record :497, :583), `clearBrowserCookies` (band-dead-ends :119, e2e-walks :101, phone-layout :179, setlist-code :497) | each is setup or a read of the mark; gig-plan-record :704 "the mark gone after a reply with account: null" is a wait on the mark being null and is followed only by "Sam's plan form is gone", which still holds | — |

### Case counts, before (base `1f062f4`) and after (head)

`check(` cases, plus `assert.` lines as a second measure (check-bands has no named cases: two blocks, `apiChecks` and `appChecks`).

| File | cases before | cases after | asserts before | asserts after | Note |
|---|---:|---:|---:|---:|---|
| check-bands.ts | 0 (2 blocks) | 0 (2 blocks) | 91 | 92 | rows 1-4 |
| check-band-dead-ends.ts | 6 | 6 | 41 | 43 | row 5 |
| check-gig-plan.ts | 12 | 12 | 77 | 78 | row 6 |
| check-gig-plan-record.ts | 18 | 18 | 134 | 134 | row 7 stays |
| check-gig-check-in.ts | 30 | 30 | 97 | 100 | rows 8-9 |
| check-phone-layout.ts | 11 | 10 | 19 | 17 | row 10 retired |
| check-ux-band-page.ts | 21 | 21 | 75 | 79 | row 11 |
| check-ux-plan-gig-route.ts | 13 | 13 | 45 | 49 | row 12 |
| check-e2e-walks.ts | 11 (x2 sizes) | 11 (x2 sizes) | 112 | 109 | rows 13-17 |
| check-setlist-code.ts | 11 | 11 | 85 | 88 | rows 18-21 |

### Visitor pins (`measure-checks.mjs pins visitor`)

At the start head (base archive): band-dead-ends 326; e2e-walks 43, 503, 514; gig-plan-record 693; setlist-code 30, 248; ux-band-page 174; ux-plan-gig-route 179. At head, only `check:gig-plan-record visitor 1: 691` is left: row 7's "stays" assert, moved up two lines. No pin was added or removed in any other check.

## check:signin-wall on Windows (history; fixed on base by `f56404f`)

Before `f56404f`, `check:signin-wall` case `off` runs `symlinkSync(join(root, "node_modules"), join(baseRoot, "node_modules"))` with no type (`scripts/check-signin-wall.ts:474`). On Windows, Node makes that a directory symlink, which needs Developer Mode or admin, so the earlier attempt saw `EPERM` and 20 of 21. On Linux (CI Deep verify) it runs as written. For this laptop I run it with a preload, `reports/signin-flip-bands/win-junction-shim.mjs`. On win32 only, it turns a typeless directory `symlinkSync` into a junction, which resolves the same way and needs no privilege. The check's own code and asserts are untouched. Stock run on this laptop, no preload, at 5ac905e: `exit=1`, "20 of 21 cases ok, 1 FAIL". The FAIL is `off: … EPERM: operation not permitted, symlink '…\node_modules' -> '…'` (log `20261218-030220-2957-signin-wall-stock-no-shim.log`). Developer Mode is off (`AllowDevelopmentWithoutDevLicense` unset) and the account lacks `SeCreateSymbolicLinkPrivilege` (`whoami /priv`), so no run of the stock check can pass `off` here. `scripts/check-signin-wall.ts` is not in this branch's diff. Shown, not inferred: the stock check on an untouched base worktree (`origin/mls-int-20261113` at `0c4af10`, scratch under %TEMP%) gives the same `exit=1`, "20 of 21 cases ok, 1 FAIL", `off: … EPERM: operation not permitted, symlink` (log `20261218-030528-3070-base-0c4af10-signin-wall-stock.log`). The red is this laptop's symlink privilege, the same with or without this branch. It is not a flip and not one of this cook's sites. The flag is added on top of the launcher's own `NODE_OPTIONS`:
`NODE_OPTIONS="$NODE_OPTIONS --import file:///C:/Users/order/cooks/wt-mls-signin-flip-bands/reports/signin-flip-bands/win-junction-shim.mjs" q -l check-signin-wall -- npm run check:signin-wall`

## Runs (this retry, head e96f5de; every exit code is the `q:` line's own)

All logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-flip-bands_20261218-022610\tool-logs\`. Two lanes ran at a time on the laptop (Edge as `CHROME`). No run was red, so no rerun was needed to tell a flake from a real failure.

| Command | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `npm run build` | `exit=0` `20261218-022831-2043-build.log` | — | — |
| `npm run check:signin-wall` (junction shim) | `exit=0`, 21 of 21 cases ok, `20261218-025022-2284-check-signin-wall-1.log` | (an earlier run, `20261218-022852-600-check-signin-wall-1.log`: 21 of 21 cases ok) | — |
| `npm run check:band-dead-ends` | `exit=0` `20261218-024717-2124-check-band-dead-ends-1.log` | `exit=0` `20261218-024819-2187-check-band-dead-ends-2.log` | `exit=0` `20261218-024920-2250-check-band-dead-ends-3.log` |
| `npm run check:bands` | `exit=0` `20261218-024419-1875-check-bands-1.log` | `exit=0` `20261218-024519-1938-check-bands-2.log` | `exit=0` `20261218-024618-2061-check-bands-3.log` |
| `npm run check:e2e-walks` | `exit=0` `20261218-024244-1677-check-e2e-walks-1.log` | `exit=0` `20261218-024316-1776-check-e2e-walks-2.log` | `exit=0` `20261218-024350-1842-check-e2e-walks-3.log` |
| `npm run check:gig-check-in` | `exit=0` `20261218-023139-867-check-gig-check-in-1.log` | `exit=0` `20261218-023517-1244-check-gig-check-in-2.log` | `exit=0` `20261218-023903-1444-check-gig-check-in-3.log` |
| `npm run check:gig-plan-record` | `exit=0` `20261218-023248-1151-check-gig-plan-record-1.log` | `exit=0` `20261218-023407-1209-check-gig-plan-record-2.log` | `exit=0` `20261218-023531-1277-check-gig-plan-record-3.log` |
| `npm run check:gig-plan` | `exit=0` `20261218-023141-888-check-gig-plan-1.log` | `exit=0` `20261218-023205-1034-check-gig-plan-2.log` | `exit=0` `20261218-023227-1118-check-gig-plan-3.log` |
| `npm run check:phone-layout` | `exit=0` `20261218-023856-1409-check-phone-layout-1.log` | `exit=0` `20261218-023920-1477-check-phone-layout-2.log` | `exit=0` `20261218-023941-1510-check-phone-layout-3.log` |
| `npm run check:setlist-code` | `exit=0` `20261218-023650-1310-check-setlist-code-1.log` | `exit=0` `20261218-023731-1343-check-setlist-code-2.log` | `exit=0` `20261218-023812-1376-check-setlist-code-3.log` |
| `npm run check:ux-band-page` | `exit=0` `20261218-024002-1543-check-ux-band-page-1.log` | `exit=0` `20261218-024047-1576-check-ux-band-page-2.log` | `exit=0` `20261218-024131-1609-check-ux-band-page-3.log` |
| `npm run check:ux-plan-gig-route` | `exit=0` `20261218-024217-1642-check-ux-plan-gig-route-1.log` | `exit=0` `20261218-024246-1710-check-ux-plan-gig-route-2.log` | `exit=0` `20261218-024313-1743-check-ux-plan-gig-route-3.log` |

In each run the converted case itself printed `ok`, counted across the three logs per check. "sign out mid-read" 3/3. "a gig link lands lineup members…" 3/3. "K12 on the phone…" 3/3. "K24" 3/3. "signed out, the Bands tab and band route…" 3/3. "signed out, the Plan gig route…" 3/3. "a signed-out visitor who opens a setlist link…" 3/3. "the top menu has Songs…" 3/3. The gig-plan-record "stays" case "Reload with the launch check cut off…" 3/3. e2e-walks "walk 1 start twin: offline…", "walk 1 start" and "walk 5 band twin" each 6/6, at both Fold 7 sizes (344x882 and 884x1104, the sizes the old cases ran at): 22 ok and 0 FAIL in every run. check-bands prints "check:bands passed" in all three.

### Final reruns at be5f252 (after the shim lint fix and the band-dead-ends formatting)

| Command | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| `npm run build` | `exit=0` `20261218-030108-2905-build-final.log` | — | — |
| `npm run check:signin-wall` (final shim) | `exit=0`, 21 of 21 cases ok, `20261218-025759-2754-check-signin-wall-1.log` | — | — |
| `npm run check:band-dead-ends` | `exit=0` `20261218-025758-2733-check-band-dead-ends-1.log` | `exit=0` `20261218-025901-2816-check-band-dead-ends-2.log` | `exit=0` `20261218-030006-2849-check-band-dead-ends-3.log` |

The other nine checks' files have the same bytes at be5f252 as at e96f5de, where their three runs each were made (`git diff --stat e96f5de be5f252 -- scripts/` lists only check-band-dead-ends.ts).

### Merge seam: the ten checks on the moved base

During the cook, origin/mls-int-20261113 moved from the merge-base `1f062f4` to `0c4af10` (10 abuse-hardening commits: no-room for bare rooms, pack keys, paces). None of them touches the ten owned files or check-signin-wall (`git diff --stat 1f062f4 origin/mls-int-20261113 -- <those 11 files>` is empty). I laid this branch's ten check files over a scratch worktree at `0c4af10` and ran each once: all `exit=0`. gig-check-in `20261218-030750-3179-merged-check-gig-check-in-1.log`, e2e-walks `…031135-3402…`, bands `…031208-3453…`, band-dead-ends `…031305-3486…`, gig-plan `…030752-3200…`, gig-plan-record `…030816-3235…`, setlist-code `…030933-3268…`, phone-layout `…031014-3301…`, ux-band-page `…031040-3334…`, ux-plan-gig-route `…031128-3367…`. signin-wall with the preload: `…031405-3519…`, `exit=0`.

## Converted cases bite (off-switch runs)

`/tmp/sfb/bite.sh` writes a temp copy `scripts/_bite-check-<name>.ts` with `ACCOUNT_REQUIRED: "1"` removed (`vars-left=0` for every copy), runs it once with `node --experimental-strip-types`, then deletes it. check-gig-check-in ran with `GIG_CHECK_IN_CASES=K12`. No copy is left in `scripts/`.

| Check | Exit | Converted case red by name (first FAIL line of that case) | Log |
|---|---|---|---|
| bands | `exit=1` | `AssertionError [ERR_ASSERTION]: a signed-out visitor cannot close the sign-in screen a band link opened` | `20261218-024347-1817-bite-bands.log` |
| band-dead-ends | `exit=1` | `FAIL sign out mid-read: … timed out waiting for no preview: the band link shows the sign-in wall with no close button and no app behind it` | `20261218-024426-1913-bite-band-dead-ends.log` |
| gig-plan | `exit=1` | `FAIL a gig link lands lineup members on the card and others on 'This gig is for tonight's lineup': a signed-out visitor cannot close the sign-in screen the gig link opened` | `20261218-024537-1976-bite-gig-plan.log` |
| gig-check-in (K12) | `exit=1` | `FAIL K12 on the phone: … a signed-out gig link shows the sign-in wall with no close button and runs after sign-in: the sign-in screen has no close button` | `20261218-024558-2006-bite-gig-check-in.log` |
| ux-band-page | `exit=1` | `FAIL signed out, the Bands tab and band route show the sign-in wall with no close button and nothing of the band: timed out waiting for the sign-in wall on #/band/…` | `20261218-024611-2036-bite-ux-band-page.log` |
| ux-plan-gig-route | `exit=1` | `FAIL signed out, the Plan gig route shows the sign-in wall with no close button and nothing of the band: timed out waiting for the sign-in wall on the plan route` | `20261218-024713-2099-bite-ux-plan-gig-route.log` |
| e2e-walks | `exit=1` | `FAIL walk 1 start twin: offline start shows the sign-in wall with the offline note and Try again @ …: not idle: no .account-sheet[data-step=start]`, `FAIL walk 1 start @ …` (both sizes). Walk 5 twin is red too, but on "walk 5 made the band and its link": a knock-on from walk 1, so see the targeted run below | `20261218-024745-2162-bite-e2e-walks.log` |
| e2e-walks walk 5 twin, targeted | `exit=1` | Walks 1-5 on the required Worker, then the twin on an off Worker over the same persisted state (`/tmp/sfb/make-walk5-bite.mjs`): `ok walk 5 band`, then `FAIL walk 5 band twin: … @ Fold 7 folded 344x882: the sign-in wall has no close button`, and the same at 884x1104 | `20261218-025347-2493-bite5b-e2e-walks.log` |
| setlist-code | `exit=1` | `FAIL the top menu has Songs, Setlists and Bands tabs, and Bands lists the player's bands: timed out waiting for the signed-out sign-in wall`; `FAIL a signed-out visitor who opens a setlist link sees the sign-in wall with no close button, and lands on the link after signing in: timed out waiting for the sign-in wall` | `20261218-024837-2225-bite-setlist-code.log` |

check:gig-plan-record has only a **stays** case and check:phone-layout only a **retired** one, so neither has a converted case to bite.

## Still-true asserts untouched

Each "stays" line was taken from the base file and searched for as a whole line (`grep -cxF`) in the head file: 1 match each. Lines: gig-plan-record "the app does not show Sam signed out". e2e-walks "nothing of the band shows to a signed-out visitor", "the link joined no one while signed out", "the visitor is still signed out", "and shows no band page", `const words = await p.evaluate<string>("document.body.innerText");`, `const band = await player.call("/api/bands/open", { bandId });` and "nothing signs in while offline". `git diff origin/mls-int-20261113...HEAD -U0 -- scripts/check-gig-plan-record.ts | grep -c "the app does not show Sam signed out"` = 0, and no gig-plan lineup line is in the diff. The setlist-code sheet-close lines are unchanged (row 21).

Settle: the branch adds no fixed sleep (`git diff … scripts/ | grep '^+' | grep -cE 'sleep\(|settle\(|setTimeout'` = 0). It removes two `settle()` waits that served the old close-the-sheet steps.

## Lint

package.json has no `lint` script (`npm run lint` prints "Missing script"). The watch-only `npm run lint:report` (always exit 0) reported 25 errors on the changed files at e96f5de. 24 of them sit on lines the branch never touched: intersected with the diff's added lines, 0 match. The 25th was the shim's empty `catch`, now fixed. `prettier --check` already fails on 9 of the 10 base files (pre-existing). The tenth, check-band-dead-ends, differed only on the branch's own lines, so it was formatted. ESLint and prettier are both clean on the shim and check-band-dead-ends.

## Product untouched

`git diff --name-only origin/mls-int-20261113...HEAD` lists only the ten `scripts/check-*.ts` files and `reports/signin-flip-bands/` (see the evidence table). Nothing under `src/`, `worker/`, `functions/`, nor `package.json`, `scripts/app-page.ts` or `scripts/api-session.ts`.

## EDGE-CASES row (ready to paste; this jailed cook cannot write cooks/EDGE-CASES.md)

See `reports/signin-flip-bands/EDGE-CASES-row.md`, row **EC-250**. A copy is in `C:\Users\order\cooks\reports\signin-flip-bands\EDGE-CASES-row.md`. EC-249 was first claimed here, but abuse-hardening (`0666cf5`, now on origin/mls-int-20261113) already holds it. The PATH JAIL lets this cook write only its worktree, temp and `cooks\reports`, so the paste into `cooks/EDGE-CASES.md` is left for the CoS.

## REPIN-NEEDED (outside this cook's files): resolved by base `f56404f`

Kept for the record. The owner's fix landed on origin/mls-int-20261113 as `f56404f` and was merged here (`0cb441e`), so nothing is open. The original line was:
`REPIN-NEEDED check:signin-wall:474 symlinkSync(join(root, "node_modules"), join(baseRoot, "node_modules")) has no type, so on Windows without Developer Mode or admin case "off" dies EPERM (stock: 20 of 21 on this branch and on untouched base 0c4af10); environment, not a sign-in flip; a "junction" type on win32 would make it run on laptops; owner: the signin-wall cook.` The brief forbids editing that file here. The only way this cook got it to exit 0 is the run-time preload described above.

## Second escalated retry (Claude Opus 5.5, run s2, Dec 18 2026)

The runner stopped the first retry with "G1-goal-impossible": its salvage step runs stock `npm run check:signin-wall`, which is red here for the environment reason above. I re-checked for a fix inside this cook's bounds:
- `check-signin-wall.ts` is not an owned file, and the brief says REPIN-NEEDED and stop. Editing it would trade goal item 1 for items 4 and 5.
- Developer Mode and `SeCreateSymbolicLinkPrivilege` are machine settings outside the path jail.
- `cooks\context\INDEX.md` and `topics\known-traps.md` have no Windows known-red rule for this case. The signin-wall cook's own green `off` run (`git:0c4af10:reports/signin-wall/logs/green-1.log` line 21) was on the Linux box.

So the REPIN-NEEDED stands and no check outside the ten was edited. This retry changed only this REPORT.

Checked again in s2:
- Stays asserts: `git diff 1f062f4..HEAD -- scripts/ | grep -E '^[+-]'` matched none of "nothing of the band shows to a signed-out visitor", "the link joined no one while signed out" or "the app does not show Sam signed out" (count 0). Each is present at head (check-e2e-walks.ts:497, :499; check-gig-plan-record.ts:691).
- Dropped nudge assert (fate row 3): this is the wall's design, not a bug in this cook's cases. `src/App.tsx:157` computes `walled` as `owner === null && required && …`, and `:268` mounts the sheet only while `accountOpen || forced || walled`. Once sign-up sets the owner, the wall sheet unmounts and the link runs, so `afterCreate`'s `nudge` step (`src/account.tsx:409`) is never shown on the wall. `docs/PLAN-signin-guest.md` defines the wall in 4.1 and does not mention the add-a-password nudge after sign-up. Question for the signin-wall owner: should a walled new account still see the nudge? It is not one of this brief's wall-misbehaviour cases (closable, band behind it, link lost), so this cook does not stop on it.
- `npm run lint`: package.json has no `lint` script (only `lint:report`), so goal item 2 is n/a; the run below shows "Missing script".

s2 proof runs (one run each, serially; logs in `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-flip-bands-s2_20261218-032326\tool-logs\`). The 3-run proof is the first retry's 30 of 30 logs, which still exist in `…_20261218-022610\tool-logs\`. The exit codes and log names are in the transcript of this run.

| Command (s2, at 0699157) | Exit | Log (`…-s2_20261218-032326\tool-logs\`) |
|---|---|---|
| `npm run build` (alone) | 0 | `20261218-034233-4195-s2-build-alone.log` |
| `npm run lint` | 1, `Missing script: "lint"` (no such script; n/a) | `20261218-032802-3790-s2-lint.log` |
| `npm run check:gig-plan` | 0 | `20261218-032811-3820-s2-check-gig-plan.log` |
| `npm run check:bands` | 0 | `20261218-032832-3854-s2-check-bands.log` |
| `npm run check:band-dead-ends` | 0 | `20261218-032928-3884-s2-check-band-dead-ends.log` |
| `npm run check:gig-plan-record` | 0 | `20261218-033029-3914-s2-check-gig-plan-record.log` |
| `npm run check:gig-check-in` | 0 | `20261218-033147-3944-s2-check-gig-check-in.log` |
| `npm run check:phone-layout` | 0 | `20261218-033518-3976-s2-check-phone-layout.log` |
| `npm run check:ux-band-page` | 0 | `20261218-033539-4006-s2-check-ux-band-page.log` |
| `npm run check:ux-plan-gig-route` | 0 | `20261218-033622-4036-s2-check-ux-plan-gig-route.log` |
| `npm run check:e2e-walks` | 0 | `20261218-033646-4066-s2-check-e2e-walks.log` |
| `npm run check:setlist-code` | 0 | `20261218-033715-4096-s2-check-setlist-code.log` |
| `npm run check:signin-wall` (stock) | 1: 20 of 21, only `off`: `EPERM: operation not permitted, symlink` | `20261218-033753-4126-s2-check-signin-wall-stock.log` |
| `npm run check:signin-wall` (junction preload) | 0: 21 of 21 | `20261218-033958-4161-s2-check-signin-wall-preload.log` |

Also checked in s2:
- The first retry's 3x logs: 0 `FAIL` lines in all 30 `*-check-<name>-{1,2,3}.log` files, and the last line of each is its final `ok`. The only `scripts/` commit after the 3x head `e96f5de` is `be5f252`, which reformatted band-dead-ends lines; that check was rerun x3, with 0 FAIL.
- The bite logs name each converted case `FAIL` (for example: "signed out, the Bands tab and band route show the sign-in wall…", "a signed-out visitor who opens a setlist link sees the sign-in wall…", "walk 5 band twin…").
- EC-250 appears only in this cook's `EDGE-CASES-row.md`, in neither `cooks/EDGE-CASES.md` nor any other pending row file, so it is still free.

## Third escalated retry (Claude Opus 5.5, run s3, Dec 18 2026)

- The runner stopped s2 on "the agy Neon writer failed twice". The real blocker was stock check:signin-wall red on Windows (see above). Base `f56404f` fixed it, and `0cb441e` merged it in together with abuse-hardening (`0c4af10..f56404f`, which also changes src/ and worker/). So every check is rerun stock at the merged head, x3 for the ten, with no preload.
- `/pstack:poteto-mode`: the Skill tool refused it again (`disable-model-invocation`).
- This retry changed only `reports/signin-flip-bands/` (the shim deleted, this REPORT). No `scripts/` line changed after `4684bc2`.

### s3 runs (head `b582527`, merged base `f56404f`, stock, no preload)

Logs: `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-flip-bands_20261218-035510\tool-logs\` (names `<stamp>-s3-check-<name>-<n>.log`). Runs 1-3 ran in two lanes. Each check exits 1 on any FAIL. The lane script's q-exit capture had a case typo, so for runs 1-3 the proof is the log itself: 0 `FAIL` lines and the check's own final "passed" line. Run 4 (lanes C and D) and every band-dead-ends rerun printed q's own `exit=` line in the transcript.

| Check | Run 1 | Run 2 | Run 3 | Run 4 (q exit shown) |
|---|---|---|---|---|
| `npm run build` | `exit=0` `20261218-035628-6148-s3-build.log` | — | — | — |
| `npm run lint` | n/a: `exit=1` `Missing script: "lint"` (package.json has no `lint` script) `20261218-035702-6263-s3-lint.log` | — | — | — |
| check:signin-wall (stock) | 21 of 21 cases ok, 0 FAIL `…035647-6187…` | — | — | `exit=0` 21 of 21 `…041557-7848…` |
| check:bands | passed `…035650-6210…` | passed `…040056-6613…` | passed `…040447-6893…` | `exit=0` `…041252-7621…` |
| check:band-dead-ends | passed `…035800-6403…` | passed `…040153-6649…` | **FAIL** 1 case, see below `…040547-6995…` | rerun `exit=0` `…040911-7362…`; extra `exit=0` `…041023-7435…`, `exit=0` `…041125-7533…` |
| check:gig-plan | passed `…035903-6441…` | passed `…040255-6689…` | passed `…040650-7035…` | `exit=0` `…041350-7666…` |
| check:setlist-code | passed `…035927-6506…` | passed `…040319-6757…` | passed `…040711-7069…` | `exit=0` `…041412-7700…` |
| check:phone-layout | passed `…040010-6543…` | passed `…040358-6793…` | passed `…040750-7105…` | `exit=0` `…041454-7736…` |
| check:ux-plan-gig-route | passed `…040030-6577…` | passed `…040419-6827…` | passed `…040812-7139…` | `exit=0` `…041519-7770…` |
| check:gig-check-in | passed `…035926-6475…` | passed `…040545-6963…` | passed `…041155-7566…` | `exit=0` `…042100-8166…` |
| check:gig-plan-record | passed `…040303-6723…` | passed `…040922-7397…` | passed `…041533-7806…` | `exit=0` `…041942-8124…` |
| check:e2e-walks | passed `…040423-6859…` | passed `…041041-7468…` | passed `…041655-7889…` | `exit=0` `…041913-8088…` |
| check:ux-band-page | passed `…040500-6927…` | passed `…041110-7502…` | passed `…041729-7925…` | `exit=0` `…041828-8050…` |

**band-dead-ends run 3: flake, not a flip.** The red case is `500 try again` (`scripts/check-band-dead-ends.ts:196`), which is not a Rule-flips site and has no line in this branch's diff (the hunks are :86, :121 setup, :322-339). Its final assert `"no notice on the way"` (:220) saw `["This band isn't there any more."]`, a notice left over from the case before it (`malformed band id`, which opens the band-gone page). The converted case `sign out mid-read` passed in that same run. Per CLAUDE.md rule 5, one rerun: `exit=0`. Two more: `exit=0`, `exit=0`. In all: 5 green out of 6 at this head, plus 8 of 8 green across the earlier retries. A stale notice from the case before is an order race in the base case, so it is left for whoever owns band-dead-ends' non-visitor cases: `FLAKE check:band-dead-ends:220 "500 try again" sees the prior case's gone notice, 1 in 6 on the laptop under two lanes`.

## QUESTIONS

- Nudge after a walled sign-up (fate row 3). The merged helpers accept either ending: `scripts/app-page.ts:106` ("closes itself … or taps Not now") and `scripts/check-signin-wall.ts:262` ("the sheet closes itself, or Not now and the invite close it"). The code at `src/App.tsx:157,268` unmounts the wall once sign-up sets the owner, so a walled new account with a pending link never sees the add-a-password nudge. Is that intended? For the signin-wall owner. It does not change any fate here.

## Brief pass conditions, item by item

| Brief text | Holds? | Proof in this report |
|---|---|---|
| "Each owned check starts its Worker with `ACCOUNT_REQUIRED: "1"` in its own `startApi` call" | yes | "What changed": all ten files; the only Worker left as it was is band-dead-ends `open` (Preview, :85), which the brief puts out of bounds |
| "Every signed-out case listed under Rule flips gets one of three fates, written in REPORT per case" | yes | fate table, rows 1-22, every listed site |
| retired: "REPORT names the `check:signin-wall` case that covers the replacement" | yes | rows 1, 10, 13: `new phone`, `screens`, `variants` |
| wall: "no close button, nothing of the app behind it, the link kept and run once after sign-in" | yes | each wall case asserts no `.account-close`, no `.shell-header`/band page, no band words, and the address kept (ux routes) or the code run once after sign-in (bands, gig-plan, K12, e2e walk 5, setlist-code) |
| stays: "kept word for word" | yes | "Still-true asserts untouched": `grep -cxF` = 1 for all 8 |
| "Sign-ups go through `signUp` in `scripts/app-page.ts`" | yes, except where the old code deliberately avoided it | bands, gig-plan, phone-layout, setlist-code, band-dead-ends, ux-* use `app.signUp`. gig-plan-record keeps its own no-keystroke sign-up (its comment: "so the page never gets a real keystroke"). gig-check-in and e2e-walks sign in by password, as they did before |
| REJECTED "weakening an assert that is still true" | not done | the three asserts dropped are proven false in required mode by probes (`probe-nudge-bands.log`; `probe-walk1-account-asserts.log`, which covers both walk 1 asserts) |
| REJECTED "a skip flag or a 'run only when not required' branch" | none | no env switch or mode branch added in the diff |
| REJECTED "any product change" | none | name-only diff: scripts/ and reports/ only |
| "Each of the ten is green 3 runs with `ACCOUNT_REQUIRED` '1'" | yes | "Runs": 30 of 30 `exit=0` |
| "A table in REPORT … Case counts before and after per file" | yes | fate table + "Case counts" |
| "Each converted case is red … with its Worker's var removed … by name" | yes | "Converted cases bite", plus the walk 5 targeted run |
| "Every assert marked 'stays' is byte-identical" | yes | as above |
| "Settle before taps and reads; no fixed sleeps added" | yes | 0 added sleep/settle/setTimeout lines |
| "`check:gig-plan` and `check:bands` … one rerun before a red run is called real" | n/a | neither was ever red (3 of 3 green each) |
| "converted cases keep the widths the old cases ran at" | yes | each case runs at its check's own size setup, unchanged; e2e-walks at both Fold 7 sizes (344x882, 884x1104), 22 of 22 ok; no screen code changed |
| "grep each of the ten for its storage keys and cookie clears" | yes | fate row 22 |
| "Anything red outside these files: `REPIN-NEEDED <check>:<line> <reason>`" | yes, none open | check:signin-wall:474 was fixed on base by `f56404f` and is green stock in s3. Nothing outside the ten is red |
| "Never push, deploy, run wrangler …; no edit under src/, worker/ or functions/" | yes | no push, deploy or wrangler; diff as above |
| "REPORT.md starts with this HANDOFF and ends with the EVIDENCE table" | yes | first line `## HANDOFF`; last section `## EVIDENCE` |

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| ten checks green in required mode | s3 at the merged head `b582527`: each of the ten green x3 plus a 4th run with q's `exit=0` (band-dead-ends: one red on the unrelated `500 try again` case, then 3 of 3 `exit=0`; see "s3 runs"). Earlier, at `e96f5de`: `q -l check-<name>-<n> -- npm run check:<name>` x3 each: 30 of 30 `exit=0`, plus an s2 pass at 0699157 with 10 of 10 `exit=0` (s2 run table) (band-dead-ends x3 again at be5f252, all `exit=0`); every converted case prints `ok` in every run | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-flip-bands_20261218-022610\tool-logs\*-check-<name>-{1,2,3}.log` (each listed in "Runs") |
| every signed-out case has a written fate | "Rule flips: fate per listed case": 22 rows covering every listed site, old and new titles, the check:signin-wall case for each retired one (`new phone`, `screens`, `variants`), plus case and assert counts before/after per file | PASS | this file |
| converted cases bite | off-switch runs: 8 of 8 checks `exit=1`, each with its converted case red by name; walk 5 twin also red at its own first wall assert in a targeted run on a shared-state off Worker | PASS | `…\tool-logs\*-bite-*.log`, `20261218-025347-2493-bite5b-e2e-walks.log` |
| still-true asserts untouched | each "stays" line is present byte-identical at head (`grep -cxF` = 1 for all 8); `git diff … -U0` shows no change on gig-plan-record :693 or the gig-plan lineup lines; the dropped nudge assert is false in required mode (probe) | PASS | `20261218-025239-2425-probe-nudge-bands.log` |
| product untouched | `git diff --name-only origin/mls-int-20261113...HEAD` lists only the ten owned `scripts/check-*.ts` files and `reports/signin-flip-bands/*`; `npm run build` `exit=0` | PASS | `20261218-030108-2905-build-final.log` |
| check:signin-wall green | s3, stock, no preload, at the merged head (base `f56404f` added the `"junction"` type at :474): run 1 21 of 21 cases ok; run 2 `exit=0`, 21 of 21. The earlier EPERM red (s1/s2) is gone, and the preload is deleted | PASS | `…_20261218-035510\tool-logs\20261218-035647-6187-s3-check-signin-wall-1.log`, `20261218-041557-7848-s3-check-signin-wall-2.log` |
| merge seam on the moved base | s3: the branch now contains origin/mls-int-20261113 `f56404f` (merge `0cb441e`), so the ten checks and signin-wall ran on the merged tree itself: all green x3, plus run 4 with q's `exit=0` (see "s3 runs"; the one band-dead-ends red is the unrelated `500 try again` flake, green on rerun). Earlier: 11 of 11 on `0c4af10` | PASS | `…_20261218-035510\tool-logs\*-s3-check-*.log` |
