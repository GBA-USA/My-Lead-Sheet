## HANDOFF
GOAL: The account, settings, session and route checks prove the walled app: after Sign out, on a new phone, and on a phone whose launch probe is refused, the player is on the sign-in screen and their data is still on the phone; no case depends on a signed-out app. Tests only.
DECIDED: Writer: Claude Duet (moved from Neon, t2081u and t2084u, Dec 18 2026). Each owned check that starts a Worker passes `ACCOUNT_REQUIRED: "1"` in its own `startApi` call (check:ux-preview-entry and check:account-signout-handles: the Preview-off Workers only). A check that answers `/api/me` from its own stub adds `accountRequired: true` to the stub's `401` body; check:session-probe stops seeding `leadSheetsAccountRequired` "0". Every signed-out case gets one fate: **wall**, **stays** or **retired**, below. CoS re-pin ruling `m_mxtkzuzb05666cb750` (Dec 18 2026) for check:save-on-exit: the 26 `freshPhone()` cases run **signed in** to a throwaway password account, X21c is **retired**, X12's signed-out middle step is **retired**.
REJECTED: any product change; a skip flag or a two-mode branch inside a case; weakening an assert that is still true.
Ruled out: the bands, songs and links checks; `scripts/app-page.ts` and `scripts/api-session.ts`; Preview behaviour (plan section 9 Q5); the product's signed-out screens.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2, 4.1 and 4.2; Terry decisions 1 and 2, Dec 15 2026; CoS re-pin ruling, Dec 18 2026.
NEEDS TERRY: none.
Changes: none in the product. Eleven owned checks converted; `reports/signin-flip-account/` (this report, the EC row, `bite.mjs`).

STATUS: DONE. All eleven checks green 3 runs each in required mode on this box (with the local 502 shim described below; GitHub CI is the shim-free proof). Bite proof and privacy mutations below.

## What changed (`scripts/` and `reports/` only)

Start head `ee84b712212a8d8dc636767dd07a92997327e30d` (origin/mls-int-20261113). The earlier gate commit `1bd82ff` (REPIN-NEEDED for save-on-exit) is in the branch history; its two temporary gate logs are removed here (the gate result is kept in "The save-on-exit gate" below). Nothing under `src/`, `worker/`, `functions/`, `package.json`, `scripts/app-page.ts`, `scripts/api-session.ts` or `scripts/chrome.ts` is changed (see "This sandbox's 502" for a local-only shim that is **not** committed).

| File | Lever | Main change |
|---|---|---|
| check-save-on-exit.ts | `ACCOUNT_REQUIRED: "1"` (1 startApi) | `freshPhone()` signs in one throwaway password account ("Fresh Phone") with `leadSheetsLibraryV2` seeded (old body is now `seedPhone()`, used as-is by `signedInPhone` and the two X19 setups that bring their own cookie). `DRAFT(id)` defaults to the fresh phone's account, so every draft assert line stays byte-identical. X12 middle step → `signOutToWall()`. X21c deleted. Unused `signOutHere` / `signInHere` removed. |
| check-session-probe.ts | stub 401 `accountRequired: true`; "0" seed removed | App part: `launch()` waits for app, hold or wall; `signedOutAsToday` → `walledAsRequired`; the sign-in screen's own `GET /api/auth/config` and opening `GET /api/me` (no abort signal) are counted apart from the probe. Node part: the hook's `required`/`waiting` are read; `refused` 401 carries the field. |
| check-headless-edit.ts | stub 401 `accountRequired: true` (was `false`) | HE5 signed-out half → wall; HE13 seeds the signed-out draft as an earlier build left it. |
| check-headless-text-size.ts | stub 401 `accountRequired: true` | `freshPhone` signs in a throwaway stub account; HT7 signed-out reads retired; HT3's stored-key assert reads the account, not `""`. |
| check-routes.ts | `ACCOUNT_REQUIRED: "1"` | App part signs up from the wall (`appPage().signUp`) and runs every route signed in. |
| check-search.ts | `ACCOUNT_REQUIRED: "1"` | Setup waits for the wall, then signs Sam up. |
| check-delete-account-wipe.ts | `ACCOUNT_REQUIRED: "1"` | `closeSheets` → waits for the wall; "not listed" reads come from storage (signed out) and from the next account's My Songs. |
| check-ux-preview-entry.ts | `ACCOUNT_REQUIRED: "1"` on the Preview-off Worker only | Flag-off browser half → wall. Lines 148 onward unchanged. |
| check-account-signout-handles.ts | `ACCOUNT_REQUIRED: "1"` on `closed` and `bare` (not `open`, Preview on) | `fresh`/`openAccount`/`closeSheet` know the wall; `toAccount()` reopens Account from Settings after a sign-in from the wall; `steps()` leaves out the new sheet's `loading`. |
| check-password.ts | `ACCOUNT_REQUIRED: "1"` (screen part) | `openSignIn` = the wall; `toAccount()` after sign-in/make account; :321 block asserts no ✕. |
| check-settings-panel.ts | `ACCOUNT_REQUIRED: "1"` | `fresh()` signs in a throwaway account; signed-out P1 ×5, P3, P11, P16 and the `"guest"` door form retired; P5/P7 personal-key reads re-pinned to the account; P9, P22, P24 wall after Sign out; Lee's leader phone waits for the wall before signing in. |

## The save-on-exit gate (start head, before any edit)

`check:save-on-exit` at `ee84b71` with `MLS_ACCOUNT_REQUIRED=1`: EXIT=1, 31 FAIL / 17 ok; control (empty): EXIT=1, 5 FAIL / 43 ok. 26 cases outside X12 red only in required mode (`freshPhone()` walled). CoS ruled them SIGNED IN (`m_mxtkzuzb05666cb750`). The 5 control reds (X10, X12, X21c, X22, X22-gig) were this sandbox's 502 (next section), not the wall.

## This sandbox's 502 (CoS ruling item 4)

Exact cause, reproduced with a probe script: the site server in `scripts/chrome.ts` `forward()` forwards the browser's `content-length` header to Node's `fetch`, and this box's Node (v22.23.5) undici refuses it:

```
FWD-ERR POST /api/auth/sign-out TypeError: fetch failed
  [cause]: InvalidArgumentError: invalid content-length header  code: 'UND_ERR_INVALID_ARG'
```

`forward()` catches that and answers **502** with an empty body. So every POST with a body that goes through the page (`/api/bands/join`, `/api/auth/sign-out`, password sign-in from a sheet) answers 502 here; the Worker never sees it (from Node directly, the same join and sign-out answer 200). The Worker's own stderr shows only the harmless `Unable to fetch the Request.cf object` warning (workers.cloudflare.com is blocked by this sandbox's network policy).

`scripts/chrome.ts` is not an owned file, so it is **not** changed in this branch. To run the checks here, the runs below used an **uncommitted local shim** that drops `content-length` from the forwarded headers (one line, `entry[0] !== "content-length"`). With it, X10, X12, X22 and X22-gig are green. GitHub CI on the PR runs without the shim; CI is the proof for those cases.

## Fate table

Base lines at `ee84b71`. "Stays" = the assert line is byte-identical in `git diff ee84b71`.

| # | File : base lines | Case | Fate | New title / what it proves | What covers a retired case |
|---|---|---|---|---|---|
| 1 | save-on-exit :185-190 `freshPhone()` | X1, X2, X3, X4, X5, X6, X7, X8, X9, X11, X14, X15, X16, X17, X18, G1, G2, X16 focus kept, X16-fill, X17-marks, X6b, X6c, X6d, X11b, X21, X21b (26) | **signed in** (CoS ruling 1) | names and asserts byte-identical; `DRAFT(id)` now names the fresh phone's account by default | — |
| 2 | save-on-exit :594-619 | X12 shared phone | **wall** (middle) + **stays** (A, B, back-as-A) | "X12 shared phone: account A's change stays A's through a sign-out, the sign-in screen and account B, and asks again when A is back". Old :601-605 (signed-out player reads) replaced by `signOutToWall()` (step start, no ✕, no `.shell-header`) + "after Sign out account A's change is gone from the phone" (A's draft still under A's key). Account B and back-as-A lines byte-identical. | — |
| 3 | save-on-exit :1150-1197 | X21c signed-out drafts key full, then a sign-in | **retired** (CoS ruling 2) | deleted | X21, X21b (signed-in drafts key full) |
| 4 | session-probe :68 | valid | **stays** | unchanged (app: hold, then the app signed in) | — |
| 5 | session-probe :71 | offline | **wall** | "...the phone is on the sign-in screen (airplane mode with the can't-reach words), writes nothing, and never asks again (no retry, no online listener)". App: wall after the probe fails; airplane mode shows `Can't reach the server...`; no more `/api/` after 6 s + `online`. Node: `quietSignedOut` unchanged + required, hold over. | — |
| 6 | session-probe :72 | slow | **hold, then the answer** | "...the phone holds on Checking…; a reply at 4 seconds signs in, the request is cut at 5 seconds and the sign-in screen shows, and a reply at 6 seconds is dropped...". App: Checking… hold, then app; stall: cut at 5 s, then wall; screens at 360/390/768/1024/1280, day and stage: offline and 500 equal the 401's, all fit. Node: `waiting` true at 3.999 s, false at 4 s. | — |
| 7 | session-probe :73 | server | **wall** | "...leave the phone signed out on the sign-in screen, with nothing written and no error shown" | — |
| 8 | session-probe :74 | refused | **wall**; "no clearPhone, no backup off" **stays** | "401 no mark: ...on the sign-in screen, writes only the server's answer and has no sign-out side effects (no clearPhone, no backup off)". Storage = before + `leadSheetsAccountRequired: "1"` (the 401's answer is the only write). | — |
| 9 | session-probe :75 | late | **stays** | unchanged | — |
| 10 | session-probe :76 | once | **stays** | unchanged: exactly one anonymous `GET /api/me` per launch. In the app, the sign-in screen sends its own opening `GET /api/me` and `GET /api/auth/config` once each (no abort signal); asserted separately, no retry. | — |
| 11 | session-probe :575 | `["200 with no account", ...]` row | **stays** (server row → wall via `quietSignedOut`) | unchanged | — |
| 12 | headless-edit :246-292 | HE5 | **wall** (signed-out half) + **stays** (account half) | "HE5 (old case 5): signed out: with no account the sign-in screen shows and the unsaved change is still in storage under its account, and the account sees only its own unsaved change" | signed-out draft restore: no signed-out editor exists |
| 13 | headless-edit :382 (HE13) | HE13 Delete a song | **stays** (asserts) | the signed-out draft is seeded as an earlier build left it (the account's draft, retitled, under the signed-out key); every assert byte-identical | — |
| 14 | headless-text-size :257 | HT7 "signed out, song 11 is 20.8px" | **retired** | the signed-out step 3 for song 11 is seeded as an earlier build left it; "Bo ... inherits signed-out 20.8px" and "signed out keeps step 3" stay | — |
| 15 | headless-text-size :265 | HT7 "signed out, song 10 does not open at Ana's 24px" | **retired** | "Bo does not open song 10 at Ana's 24px" **stays** (the read of account B) | — |
| 16 | headless-text-size HT3 :(dump assert) | HT3 size key | **re-pinned** | `{ "": {...} }` → `{ [FRESH.userId]: {...} }` (fresh phone is signed in) | — |
| 17 | routes :12, :536-547 | header; 9b | **signed in** | header "then the real app, signed in"; "5. ... (signed in)"; "9b. ... (a reload, signed in)"; :541 now "this phone is signed in"; every route assert byte-identical | — |
| 18 | password :321-336 | stalled config block | **wall** | "a stalled /api/auth/config: the sign-in screen has no ✕ and nothing of the app behind it"; make-account path unchanged | closing it: no ✕ exists |
| 19 | password :352 | "no account is made" | **stays** | byte-identical | — |
| 20 | search :356, :369 | two session-end cases | **stays** | unchanged (they search a signed-in or session-ended app, not a signed-out one); only setup signs up from the wall | — |
| 21 | delete-account-wipe :336 | "Bea used this phone first and signed out" | **wall** | after `putPhone`, the phone is on the sign-in screen and Bea's songs are still in storage | — |
| 22 | delete-account-wipe :428 | "signed out, My Songs does not list Eve's song" | **stays** (assert) + **wall** | `eveShown` = listed in storage signed out OR listed in the next account's (Fay's) My Songs. Same for Ana (Dee's list), Fay (Gus's list), Hal (storage). | — |
| 23 | delete-account-wipe :274-279 `closeSheets` | 6 uses | **wall** | waits for the sign-in screen, no ✕, no app | — |
| 24 | ux-preview-entry :136 | "Sign in to see your bands." | **wall** | flag off: a new phone is on the sign-in screen with the usual choices, never asks to enter, stays signed out | the signed-out Bands tab: no app without an account |
| 25 | ux-preview-entry :148 onward | Preview on | **unchanged** | `git diff` empty from :148 | — |
| 26 | account-signout-handles :278 | "no account was made" | **stays** | byte-identical | — |
| 27 | account-signout-handles :292-352 | no way back asks | **stays** | byte-identical, on the Preview-on Worker (no `ACCOUNT_REQUIRED`, plan section 9 Q5). Note: so after its confirmed Sign out the phone is not walled there; see Open issues. | — |
| 28 | settings-panel :346 + callers | `"guest"` door form | **retired** | | band-page / band-song / gig-sheet P1, signed in |
| 29 | settings-panel `fresh()` | P1 ×5 (My Songs, Setlists, Bands, a song, a personal setlist in Live) | **retired** | | P1 a door on a band page / band song / gig sheet |
| 30 | settings-panel | P3 (signed out), P11 (signed out), P16 (signed out) | **retired** | | P3, P11, P16 (signed in) |
| 31 | settings-panel `fresh()` | P2, P4, P5, P6, P7, P10, P12, P13, P14, P15, P19, P20, P21 | **signed in** | names unchanged; P5 and P7 read `leadSheetsPersonal` under the account, not `""` | — |
| 32 | settings-panel :930-947 | P23 | **stays** | unchanged | — |
| 33 | settings-panel :1031-1041 | P9 signed-out middle | **wall** | after Sign out: sign-in screen, no ✕, no app or panel, Ana's theme kept; Ana's and Bo's halves byte-identical | — |
| 34 | settings-panel P22 (not a listed site) | late reply after Sign out | **wall** | the step assert "start" stays byte-identical (after the new sheet leaves "loading"); the panel's "Sign in" read → the phone is on the sign-in screen | — |
| 35 | settings-panel P24 (not a listed site) | stale 401 | **stays** (setup re-pinned) | renamed "...does not sign out a player who signed in after Sign out": only the old sheet's opening `GET /api/me` is held; Bo signs in from the sign-in screen; the stale 401 lands; mark stays Bo, server 200 (asserts byte-identical) | — |
| 36 | settings-panel P8 setup | Lee's leader phone | **wall** | Lee's new phone waits for the sign-in screen before signing in | — |

### Case counts (results printed per run)

| Check | Results before (ee84b71) | After | Retired |
|---|---|---|---|
| check:settings-panel | 37 | 29 | 8: P1 ×5 signed out, P3 (signed out), P11 (signed out), P16 (signed out) |
| check:save-on-exit | 48 | 47 | 1: X21c |
| check:session-probe | 11 | 11 | 0 |
| check:headless-edit | 6 | 6 | 0 |
| check:headless-text-size | 8 | 8 | 0 (two signed-out reads inside HT7) |
| check:routes | 38 | 38 | 0 |
| check:password | 1 (one summary line) | 1 | 0 |
| check:search | 14 | 14 | 0 |
| check:delete-account-wipe | 7 | 7 | 0 |
| check:ux-preview-entry | 3 | 3 | 0 |
| check:account-signout-handles | 14 | 14 | 0 |

## Three runs per check (required mode)

Each check passes `ACCOUNT_REQUIRED: "1"` itself (no environment flag). Run one at a time under `flock /tmp/mls-auth-checks.lock` (no `q` on this box), with the local 502 shim. Logs were in the session sandbox (`/tmp/sb/runs/`), not committed.

| Check | Run 1 | Run 2 | Run 3 |
|---|---|---|---|
| check:session-probe | EXIT=0 (11/11) | EXIT=0 | EXIT=0 |
| check:headless-edit | EXIT=0 (6/6) | EXIT=0 | EXIT=0 |
| check:headless-text-size | EXIT=0 (8/8) | EXIT=0 | EXIT=0 |
| check:routes | EXIT=0 (38/38) | EXIT=0 | EXIT=0 |
| check:search | EXIT=0 (14/14) | EXIT=0 | EXIT=0 |
| check:delete-account-wipe | EXIT=0 (7/7) | EXIT=0 | EXIT=0 |
| check:ux-preview-entry | EXIT=0 (3/3) | EXIT=0 | EXIT=0 |
| check:save-on-exit | EXIT=0 (47/47) | EXIT=0 | EXIT=0 |
| check:account-signout-handles | EXIT=0 (14/14) | EXIT=0 | EXIT=0 |
| check:password (final file) | EXIT=0 | EXIT=0 | EXIT=0 |
| check:settings-panel (final file) | EXIT=0 (29/29) | EXIT=0 | EXIT=0 |

The first full round had two reds, both in this cook's own new code, then fixed and rerun 3× (rows above are the final files):
- check:password round 2: `assert.ok(await click("Change password"))`. `toAccount()` reopened Account from Settings and read the sheet before its `/api/auth/config` answer drew Change password. Fix: wait (up to 15 s, not failing) for that row.
- check:settings-panel round 3: P22 "timed out waiting for the sign-in screen to finish opening". The case's own fetch hook parked a GET /api/me whose reply landed after its release (the sign-in screen's own opening call), so that sheet stayed on "loading". Fix: a reply that lands after the release goes straight through.

check:portable: passed (no owner names, no colon in file names).

## Bite proof

`node reports/signin-flip-account/bite.mjs` copies each check to `scripts/bite-<name>.ts`, removes every `ACCOUNT_REQUIRED: "1"` (stub checks: removes `accountRequired: true` and restores session-probe's "0" seed; headless-edit and headless-text-size: set it back to the pre-cook `false`, since a field merely removed leaves the "1" the headless page stored at its first, library-less launch), runs it, deletes the copy.

| Check | Red by name with the lever removed | Green (not a wall case) |
|---|---|---|
| check:save-on-exit | **X12** ("timed out waiting for the sign-in screen with no ✕ and no app behind it") | the 26 signed-in fresh-phone cases and the rest |
| check:session-probe | **offline, slow, server (in the app)**; **401 no mark** (node: storage differs, no answer written) | valid, late, once; node offline/slow/server (the node part's `required` comes from the empty store at import, not from a lever) |
| check:headless-edit (`false`) | **HE5** ("timed out waiting for the sign-in screen after the 401") | HE1, HE2, HE4, HE6, HE13 |
| check:headless-text-size (`false`) | none: no wall case left in this file (EXIT=0) | all 8 |
| check:routes | **the real app could not run** (its first step waits for the wall on a new phone, outside a case) | the table, source and gig-page cases |
| check:search | whole run stops at setup: "timed out waiting for the sign-in screen on a new phone" (wall wait is setup, outside a case) | pure search cases |
| check:delete-account-wipe | **wipes A, keeps B, delete fails, sign-out, lost reply, lost sync** ("the phone run stopped first: timed out waiting for the sign-in screen on a new phone") | seeded loop |
| check:ux-preview-entry | **when PREVIEW_OPEN_ACCESS is not 1 ...** | both Preview-on cases |
| check:account-signout-handles | **one tap, prefill ×3, reserved (in the app)** | the five no-way-back cases (Preview-on Worker), the four API/loop cases |
| check:password | whole screen part: "timed out waiting for the sign-in screen" | API and CPU parts |
| check:settings-panel | **P9** ("timed out waiting for the sign-in screen after Sign out"), **P22** ("...the phone is on the sign-in screen with no ✕, not Ana's panel"), **P8** (Lee's new phone waits for the wall) | the rest, including P24 (see Open issues) |

As EC-252 notes, a wall wait in setup (routes, search, password) shows up as a red run, not a red case.

## Shared-phone privacy (mutations)

`node reports/signin-flip-account/bite.mjs --mutations`:

| Case | Mutation | Red at |
|---|---|---|
| save-on-exit X12 | account B's step signs in as account A again (`switchTo(await sessionFor(sam))` in place of `switchTo(mike)`) | "account B sees Ab major, not G major" |
| headless-edit HE5 | account A's unsaved draft copied to the signed-out key while walled | "no signed-out draft" |
| headless-text-size HT7 | Bo's step answers as Ana (`switchAccount(p, ANA)` in place of `BO`) | "Bo does not open song 10 at Ana's 24px" |

## Open issues

- **This sandbox's 502** (CoS item 4): `scripts/chrome.ts` `forward()` → `InvalidArgumentError: invalid content-length header` under Node v22.23.5 → 502 on every page POST with a body (`/api/bands/join`, `/api/auth/sign-out`, ...). Not changed here (not an owned file); runs used an uncommitted shim. CI must prove X10, X12, X22, X22-gig and every sign-out flow without it. If CI shows the same 502, `scripts/chrome.ts` needs the one-line fix (drop `content-length` from forwarded headers): `REPIN-NEEDED scripts/chrome.ts:24 forward() passes content-length to fetch`, for CoS to assign.
- **Beyond the listed sites, in owned files** (CoS to confirm): settings-panel P22 and P24 (both sign out inside a `fresh()` case, so they could not stay unchanged), P5 and P7 (`leadSheetsPersonal[""]` → the account), the Lee leader-phone setup; headless-text-size HT3 (`""` → the account); headless-edit HE13 (setup seeds the signed-out draft); account-signout-handles `steps()` leaves out "loading". Each is in the fate table.
- **check:account-signout-handles no-way-back cases** run on the Preview-on Worker, which has no `ACCOUNT_REQUIRED` (Preview behaviour is ruled out, plan section 9 Q5). So "after a confirmed Sign out the phone is on the wall" is not shown there; those cases stay byte-identical and the wall after Sign out is shown by "one tap" and "prefill" on the required Worker.
- **settings-panel P24** does not go red with the lever removed: its subject (a stale 401 does not sign out a later sign-in) holds walled or not. It is a "stays" case with a re-pinned setup, not a wall case.
- **The sign-in screen sends its own GET /api/me** (and GET /api/auth/config) when it opens, beside the launch probe. The probe is still exactly one per launch (`once`, unchanged); session-probe counts the sheet's two calls apart and shows no retry. Product as designed (`src/account.tsx` AccountSheet), noted for the reviewer.
- **Deep verify fix (PR #282, `check:headless-driver` "headless checks hold chunks by page frames, not sleeps")**: `check-headless-edit.ts` `waitFor` polled with a fixed `setTimeout(done, 100)` sleep. It now polls the expression in the page once per `requestAnimationFrame` until true or its deadline, so it follows the page's clock. After the fix: `check:headless-driver` EXIT=0; `check:headless-edit` EXIT=0 three times (6/6); HE5 bite still red by name with the stub field back at `false`; `check:portable` EXIT=0.
- Nothing deployed. No product file changed.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| eleven checks green in required mode | each check ×3, one at a time under flock, `ACCOUNT_REQUIRED: "1"` in the check (local 502 shim; CI is the shim-free proof) | PASS (this box) | sandbox `/tmp/sb/runs/*-run{1,2,3}.log`, `*-final{1,2,3}.log` (not committed) |
| every signed-out case has a written fate | the fate table above (36 rows) and case counts | PASS | this file |
| the launch probe still sends exactly one request | check:session-probe `once`, green, assert untouched; app part counts the probe apart from the sign-in screen's own calls | PASS | `/tmp/sb/runs/session-probe-run*.log` |
| shared-phone privacy still proven | X12, HE5, HT7 A and B halves green; each red under its named mutation | PASS | `/tmp/sb/mut.log` |
| wall cases bite | `bite.mjs`: wall cases red by name (setup-level walls red the run) | PASS (P24 noted) | `/tmp/sb/bite.log`, `/tmp/sb/bite-headless.log` |
| Preview-on cases unchanged | check:ux-preview-entry: `git diff ee84b71 -U0` hunks end at base line 144 | PASS | — |
| product untouched | `git diff --name-only ee84b71` lists only `scripts/check-*.ts` (11 owned) and `reports/signin-flip-account/` | PASS | — |
| X10, X12, X22, X22-gig and page sign-outs without the shim | GitHub CI on the PR | UNPROVEN (this box 502s, see Open issues) | — |
