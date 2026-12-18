## HANDOFF
GOAL: The band and gig checks prove the walled app: a visitor with no account who opens a band, gig or setlist link sees the sign-in screen, nothing of the band, and lands where the link pointed after signing in. Tests only.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (batch signin-batch-20261216). Each owned check starts its Worker with `ACCOUNT_REQUIRED: "1"` in its own `startApi` call (except `check-band-dead-ends.ts:85` Preview worker, untouched per brief), so it is green whatever the harness default is. Every signed-out case listed under Rule flips received one of three fates documented below (**wall**, **stays**, or **retired**). Sign-ups go through `signUp` in `scripts/app-page.ts` where applicable.
REJECTED: any product change; a skip flag or a "run only when not required" branch; weakening an assert that is still true; re-pinning anything outside the listed sites.
Ruled out: the songs, links and account checks (the other three signin-flip cooks); `scripts/app-page.ts` and `scripts/api-session.ts`; the product's signed-out screens, which stay in `src/` until cook `signin-screens-cleanup`.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.

## What changed

Tests-only edits across the 10 owned files in `scripts/` (+143 / -166 lines, 309 changed lines total; zero edits to `src/`, `worker/`, `functions/`, `package.json`, `scripts/app-page.ts`, or `scripts/api-session.ts`):

- `scripts/check-bands.ts` (+13/-24): added `ACCOUNT_REQUIRED: "1"` to both `startApi` calls (`:64`, `:180`); retired signed-out Settings check; converted band-link signed-out check and post-Sign-out check to wall assertions; routed band-link sign-up through `app.signUp("Sam Rivera")`.
- `scripts/check-band-dead-ends.ts` (+6/-4): added `ACCOUNT_REQUIRED: "1"` to `closed` (`:86`), leaving `open` (`PREVIEW_OPEN_ACCESS: "1"` at `:85`) untouched; updated `freshPlayer` startup wait to accept library or wall before `app.signUp`; converted no-preview band-link check in `sign out mid-read` to wall assertions.
- `scripts/check-gig-plan.ts` (+7/-14): added `ACCOUNT_REQUIRED: "1"` to `startApi` (`:109`); signed up Sam before reading the song list and setting `leadSheetsScrollVersions`; converted signed-out gig-link check to wall assertions + `app.signUp("Pat Lee")`, keeping all lineup assertions byte-identical.
- `scripts/check-gig-plan-record.ts` (+10/-12): added `ACCOUNT_REQUIRED: "1"` to all three `startApi` calls (`:144`, `:790`, `:815`); updated initial Sam sign-up setup to start from the wall and handle wall self-close while preserving the no-keystroke `setField` name input; left `:693` (`"the app does not show Sam signed out"`) and `:565` shim completely untouched.
- `scripts/check-gig-check-in.ts` (+21/-11): added `ACCOUNT_REQUIRED: "1"` to `startApi` (`:203`); updated initial page wait (`:634`), `pageAs(null)` wait (`:479`), and `switchInApp(null)` (`:625-627`, setup only for K24 shared-phone sign-out); converted K12 signed-out gig link check to wall assertions + password sign-in verifying the kept gig link runs after sign-in.
- `scripts/check-phone-layout.ts` (+3/-8): added `ACCOUNT_REQUIRED: "1"` to `startApi` (`:91`); retired the signed-out Bands tab 44 px case (`:128-133`, covered by `check:signin-wall` `"screens"`); updated both fresh-phone startup waits (`:126`, `:188`) to wait for the sign-in screen before `app.signUp`.
- `scripts/check-ux-band-page.ts` (+12/-11): added `ACCOUNT_REQUIRED: "1"` to `startApi` (`:81`); updated initial startup wait (`:169`); converted signed-out Bands tab / band route case (`:171-183`) to wall assertions.
- `scripts/check-ux-plan-gig-route.ts` (+12/-10): added `ACCOUNT_REQUIRED: "1"` to `startApi` (`:80`); updated initial startup wait (`:175`); converted signed-out Plan gig route case (`:177-187`) to wall assertions.
- `scripts/check-e2e-walks.ts` (+44/-46): added `ACCOUNT_REQUIRED: "1"` to `startApi` (`:87`); removed unused `SIGN_IN_TO_BANDS`; updated `signIn` / `backToSongs` helpers to start from the wall; converted walk 1 offline twin, walk 1 start, and walk 5 band twin to wall assertions while keeping `:496`, `:504`, `:506`, `:516` (`stays`) byte-identical; kept both Fold 7 folded (344x882) and unfolded (884x1104) viewports.
- `scripts/check-setlist-code.ts` (+15/-26): added `ACCOUNT_REQUIRED: "1"` to both `startApi` calls (`:104`, `:108`); updated header comment (`:30`); routed `finishSignUp` through `app.signUp`; converted signed-out Bands tab check (`:244-259`) and signed-out setlist link case (`:503-523`) to wall assertions while preserving all other sheet-close lines untouched.

## Rule flips and Fate table

| Check : original lines | Fate | Old title / assertion | New title / assertion | Replacement in `check:signin-wall` / reason |
|---|---|---|---|---|
| `check-bands.ts:208-211` | **retired** | `assert.deepEqual(await app.openMenu(), ["Sign in"], "signed out, Settings has no Bands")` | *(deleted)* | Covered by `check:signin-wall` `"new phone"` (no Settings or app behind the wall). |
| `check-bands.ts:213-222` | **wall** | `"a signed-out visitor can close the sign-in screen a band link opened"` / `"and is back in the app, still signed out"` | `"a signed-out visitor cannot close the sign-in screen a band link opened"` + no `.shell-header, .band-page` + no `"The Blue Notes"` + joined no one before sign-in; `app.signUp("Sam Rivera")` joins once and lands on The Blue Notes | Band link opens the unclosable wall, keeps the link, and joins once after sign-up. |
| `check-bands.ts:318-322` | **wall** | `app.click("✕")` + `openMenu() === ["Sign in"]` `"after Sign out the Bands item is gone"` | After `Sign out`, wall stays open with no `.account-close` and no `.shell-header, .bands-tab` | Under `ACCOUNT_REQUIRED: "1"`, Sign out returns directly to the unclosable wall (`check:signin-wall` `"sign out"`). |
| `check-band-dead-ends.ts:307-332` (`:320-329`) | **wall** | `.bands-tab-note === "Sign in to see your bands."` (`"no preview: the band link asks to sign in, never trapped"`) | On `#/band/${closedBand}` with `closed` (`ACCOUNT_REQUIRED: "1"`), `.account-sheet[data-step="start"]` has no `.account-close`, no `.shell-header, .band-page`, nothing of `"Dead Ends"`, and offers `"New here? Create an account"` | Preview lines (`:16`, `:85`, `:308-315`) and `assert.equal(await me(), undefined, ...)` untouched. |
| `check-gig-plan.ts:412-426` | **wall** | `"a signed-out visitor can close the sign-in screen the gig link opened"` / `"and is back in the app, still signed out"` | `"a signed-out visitor cannot close the sign-in screen the gig link opened"` + no `.shell-header, .band-page, [data-gig]` + no `"Friday at the Elks"`; `app.signUp("Pat Lee")` runs the kept link and shows `"This gig is for tonight's lineup"` | Surrounding lineup asserts (`:386-405`, `:427-429`) untouched (**stays**). |
| `check-gig-plan-record.ts:686-700` (`:693`) | **stays** | `assert.ok(!(await screenText()).includes("Sign in to see your bands"), "the app does not show Sam signed out");` | *(byte-identical, untouched)* | Still true and green with `ACCOUNT_REQUIRED: "1"`; `:565` shim untouched. |
| `check-gig-check-in.ts:1068, 1099-1104` (K12) | **wall** | `"K12 on the phone: ...; a signed-out gig link can sign in or close"` (clicks `✕`, waits for `.shell-header`) | `"K12 on the phone: ...; a signed-out gig link shows the sign-in wall with no close button and runs after sign-in"` (asserts no `.account-close`, no `.shell-header, .gig-view, .band-page`, no band/gig text; password sign-in as Lee runs the kept gig link) | Proves gig link shows unclosable wall, hides gig, and runs after sign-in. |
| `check-gig-check-in.ts:1242-1269` (K24) | **stays** (setup only) | K24 assertions (`Bo Not connected`, `!(await has(".gig-strip"))`) | Assertions untouched; `switchInApp(null)` skips closing `.account-sheet` when `who === null` | After Sign out on a shared phone, the next player signs in from the wall; no K24 assert changed. |
| `check-phone-layout.ts:128-133` | **retired** | `"signed out, the Bands tab shows Sign in at least 44px tall, not a New band sheet"` | *(deleted)* | Covered by `check:signin-wall` `"screens"` (44 px sign-in controls at 360/390/768/1024/1280 px, light and dark). |
| `check-ux-band-page.ts:171-183` | **wall** | `"signed out, the Bands tab shows Sign in and nothing is trapped"` | `"signed out, the Bands tab and band route show the sign-in wall with no close button and nothing of the band"` | Checks `#/band/${id}` and `#/bands` show the unclosable wall, no app/band behind it, and Create an account. |
| `check-ux-plan-gig-route.ts:177-187` | **wall** | `"signed out, the Plan gig route shows Sign in and closing it leaves nothing on screen"` | `"signed out, the Plan gig route shows the sign-in wall with no close button and nothing of the band"` | Checks `#/band/${id}/plan/...` shows the unclosable wall, no app/band/setlist behind it, and Create an account. |
| `check-e2e-walks.ts:163-186` (walk 1 offline) | **wall** | `"walk 1 start twin: offline start shows the offline note"` (`"the sheet closes: not trapped"`) | `"walk 1 start twin: offline start shows the sign-in wall with the offline note and Try again"` (no `.account-close`, no `.shell-header`, 0 song rows, `OFFLINE_NOTE` + `Try again`, `signedInMark() === null`) | Offline new phone shows walled sign-in screen with offline note and Try again; `:179` (`signedInMark() === null`) untouched. |
| `check-e2e-walks.ts:197-210` (walk 1 start) | **wall** | `"walk 1 start"` (`"no login wall: no sheet over the list"`, `"a guest sees songs"`) | `"walk 1 start"` (asserts login wall with no close button, no `.shell-header`, 0 song rows before password sign-in, then songs show) | Brand-new phone is walled before sign-in; tested at Fold 7 folded (344x882) and unfolded (884x1104). |
| `check-e2e-walks.ts:489-518` (walk 5 twin) | **wall** + **stays** | `"walk 5 band twin: a signed-out visitor opens the band link, closes the sheet and continues"` | `"walk 5 band twin: a signed-out visitor opening the band link sees the sign-in wall, nothing of the band, and joins once after sign-in"` | `:496`, `:504`, `:506` (`"nothing of the band shows to a signed-out visitor"`), `:516` (`"the link joined no one while signed out"`) are **stays** (byte-identical); added wall checks on link/`#/band`/`#/bands` + sign-in joins once. |
| `check-setlist-code.ts:244-259` | **wall** + **stays** | `"the top menu has Songs, Setlists and Bands tabs, and Bands lists the player's bands"` (waited on `"Sign in to see your bands."`) | Same title; checks `#/bands` signed out shows unclosable wall with no `.shell-header, .bands-tab`, signs up via `app.signUp("Sam Rivera")`, then verifies tabs and Bands list | Tabs assert (`["My Songs", "Setlists", "Bands"]`) and `#/bands` hash assert kept word for word. |
| `check-setlist-code.ts:503-523` | **wall** | `"a signed-out visitor who opens a setlist link can sign in or close the sheet and keep using the app"` | `"a signed-out visitor who opens a setlist link sees the sign-in wall with no close button, and lands on the link after signing in"` | Checks unclosable wall, no app/band/setlist text, signs up Pat Lee from the wall without re-navigating, verifies `NOT_IN_BAND` landing. All other sheet-close lines untouched. |

## Case counts before and after per file

| File | Before | After | Delta / Note |
|---|---:|---:|---|
| `scripts/check-bands.ts` | 12 `pass` | 12 `pass` | 0 (1 inline signed-out Settings assert retired; band-link & sign-out asserts converted to wall) |
| `scripts/check-band-dead-ends.ts` | 6 | 6 | 0 (`sign out mid-read` no-preview converted to wall) |
| `scripts/check-gig-plan.ts` | 12 | 12 | 0 (gig-link case's signed-out part converted to wall) |
| `scripts/check-gig-plan-record.ts` | 18 | 18 | 0 (`:693` stays untouched) |
| `scripts/check-gig-check-in.ts` | 30 | 30 | 0 (K12 converted to wall; K24 setup-only) |
| `scripts/check-phone-layout.ts` | 11 | 10 | -1 (`"signed out, the Bands tab shows Sign in at least 44px tall..."` retired -> `check:signin-wall` `"screens"`) |
| `scripts/check-ux-band-page.ts` | 21 | 21 | 0 (signed-out case converted to wall) |
| `scripts/check-ux-plan-gig-route.ts` | 13 | 13 | 0 (signed-out case converted to wall) |
| `scripts/check-e2e-walks.ts` | 11 (22 @ 2 sizes) | 11 (22 @ 2 sizes) | 0 (walk 1 offline, walk 1 start, walk 5 twin converted to wall) |
| `scripts/check-setlist-code.ts` | 11 | 11 | 0 (Bands tab signed-out & setlist link cases converted to wall) |

## Check exit codes (build, signin-wall, and 10 owned checks x3 each)

All runs executed sequentially in the foreground with output captured to scratch logs.

| Command | Run 1 | Run 2 | Run 3 | Notes |
|---|---:|---:|---:|---|
| `npm run build` | `EXIT=0` | — | — | Sandboxed (`tsc --noEmit && vite build`, 2.81 s) |
| `npm run check:signin-wall` | `EXIT=1` (20/21 ok) | `EXIT=1` (`SIGNIN_WALL_CASE=off` rerun) | — | Unowned check; 20 of 21 cases pass. Only `off` fails deterministically on Windows with `EPERM: operation not permitted, symlink '...\node_modules' -> '...\Temp\signin-wall-base-...\node_modules'` at `scripts/check-signin-wall.ts:474` (POSIX symlink without Windows Developer Mode; Linux Deep verify runs it cleanly). |
| `npm run check:bands` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:band-dead-ends` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` on `closed` (`open` Preview untouched) |
| `npm run check:gig-plan` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:gig-plan-record` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:gig-check-in` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green (all 30 cases K1–K30) with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:phone-layout` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:ux-band-page` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:ux-plan-gig-route` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:e2e-walks` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green (22/22 walks at Fold 7 folded + unfolded) with `ACCOUNT_REQUIRED: "1"` |
| `npm run check:setlist-code` | `EXIT=0` | `EXIT=0` | `EXIT=0` | 3/3 green with `ACCOUNT_REQUIRED: "1"` |

## Off-switch bite proofs (throwaway removal of `ACCOUNT_REQUIRED: "1"`, reverted before final runs)

Every check with converted (`wall`) cases was run once with `ACCOUNT_REQUIRED: "1"` removed from its Worker `startApi` call, confirmed red by case/assertion name, and immediately restored:

| Check | Exit | Red case / assertion name with wall switched off | Reverted? |
|---|---:|---|---|
| `check:bands` | `1` | `AssertionError [ERR_ASSERTION]: a signed-out visitor cannot close the sign-in screen a band link opened` (`scripts/check-bands.ts:210`) | Yes |
| `check:band-dead-ends` | `1` | `FAIL sign out mid-read: Sign out on a band page with slow band reads shows no "not in this band" words, with PREVIEW_OPEN_ACCESS=1 and without it: timed out waiting for no preview: the band link shows the sign-in wall with no close button and no app behind it` | Yes |
| `check:gig-plan` | `1` | `FAIL a gig link lands lineup members on the card and others on 'This gig is for tonight's lineup': a signed-out visitor cannot close the sign-in screen the gig link opened` | Yes |
| `check:gig-check-in` (`GIG_CHECK_IN_CASES=K12`) | `1` | `FAIL K12 on the phone: 44 px rows with names, a roster of names and words only, nothing sideways; a signed-out gig link shows the sign-in wall with no close button and runs after sign-in: the sign-in screen has no close button` | Yes |
| `check:ux-band-page` | `1` | `FAIL signed out, the Bands tab and band route show the sign-in wall with no close button and nothing of the band: timed out waiting for the sign-in wall on #/band/...` | Yes |
| `check:ux-plan-gig-route` | `1` | `FAIL signed out, the Plan gig route shows the sign-in wall with no close button and nothing of the band: timed out waiting for the sign-in wall on the plan route` | Yes |
| `check:e2e-walks` | `1` | `FAIL walk 1 start twin: offline start shows the sign-in wall with the offline note and Try again` (folded & unfolded); `FAIL walk 1 start` (folded & unfolded); `FAIL walk 5 band twin: a signed-out visitor opening the band link sees the sign-in wall, nothing of the band, and joins once after sign-in` (folded & unfolded) | Yes |
| `check:setlist-code` | `1` | `FAIL the top menu has Songs, Setlists and Bands tabs, and Bands lists the player's bands: timed out waiting for the signed-out sign-in wall`; `FAIL a signed-out visitor who opens a setlist link sees the sign-in wall with no close button, and lands on the link after signing in: timed out waiting for the sign-in wall` | Yes |

(`check:gig-plan-record` had only a `stays` assert and `check:phone-layout` had only a `retired` case, so neither has a converted `wall` case.)

## Still-true asserts untouched & product untouched

- Automated byte-for-byte line check against original copies confirmed all 11 `stays` assertions and Preview lines are **BYTE-IDENTICAL** (0 diff lines on any `stays` assertion).
- `node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor` after edits shows zero visitor pins remaining in our 10 owned checks except `check:gig-plan-record` line 691 (formerly 693, the untouched `stays` assert).
- Files modified in the worktree: only the 10 owned `scripts/check-*.ts` files plus this report (`.cook-report.md` and `reports/signin-flip-bands/REPORT.md`). Zero files modified under `src/`, `worker/`, `functions/`, or `package.json`.

## EDGE-CASES rows

- `signin-flip-bands`: Under `ACCOUNT_REQUIRED: "1"`, signing up from the wall with a band invite (`LINES[kind]` set in `src/pending-invite.ts`) closes `AccountSheet` directly and runs the invite without pausing on the add-a-password nudge; checks must use `app.signUp(...)` rather than asserting `dataset.step === "nudge"` on a walled band link.
- `signin-flip-bands`: Under `ACCOUNT_REQUIRED: "1"`, a gig code (`kind: "gig"`) has no `LINES` entry in `src/pending-invite.ts`, so signing in via password from the wall lands on `data-step="account"` and tapping `.account-close` closes the sheet and fires the kept gig landing (`App.tsx:164-170`).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| ten checks green in required mode | `npm run check:<name>` x3 each, all 30/30 exit 0 (`bands`, `band-dead-ends`, `gig-plan`, `gig-plan-record`, `gig-check-in`, `phone-layout`, `ux-band-page`, `ux-plan-gig-route`, `e2e-walks`, `setlist-code`) | PASS | `scratch/logs/{bands,band-dead-ends,gig-plan,gig-plan-record,gig-check-in,phone-layout,ux-band-page,ux-plan-gig-route,e2e-walks,setlist-code}-{1,2,3}.log` |
| every signed-out case has a written fate | Rule flips and Fate table above (16 rows covering every listed case, plus case counts before/after) | PASS | `.cook-report.md` & `reports/signin-flip-bands/REPORT.md` |
| converted cases bite | Off-switch runs with `ACCOUNT_REQUIRED: "1"` removed: all 8 checks with converted cases exited 1 naming their converted cases red, then reverted | PASS | `scratch/logs/bite-{bands,band-dead-ends,gig-plan,gig-check-in,ux-band-page,ux-plan-gig-route,e2e-walks,setlist-code}.log` |
| still-true asserts untouched | Byte-identical diff audit against original copies: 11/11 `stays` lines matched byte-for-byte; `measure-checks.mjs pins visitor` retains only `check:gig-plan-record:691` | PASS | `scratch/audit.mjs` |
| product untouched | Worktree modification audit lists only the 10 owned `scripts/check-*.ts` files + report; `npm run build` exit 0 | PASS | `scratch/logs/build.log` |
