/pstack:poteto-mode

## HANDOFF
GOAL: On a server that requires accounts, a phone with no account and no guest pass sees the sign-in screen (sign in or create an account) and cannot close it; a phone that signed in before still opens from the phone with no signal. The rule ships turned off, so nothing changes for anyone until the setting is turned on.
DECIDED: Opus high (sign-in, src/App.tsx). Worker var `ACCOUNT_REQUIRED` (`worker/index.ts` `Env`; empty in the test and production blocks of `worker/wrangler.jsonc`, described in `worker/README.md`); "1" means required. The Worker reports it in two answers the phone already asks for, adding no request: `GET /api/auth/config` gains `accountRequired: true | false`, and the `401` of `GET /api/me` carries `accountRequired` in its body through `Refused`'s detail. The phone keeps the last answer in a new key, `leadSheetsAccountRequired`, "1" or "0", written only from a reply that carries the field. No stored answer means required. "0" keeps today's signed-out app exactly. A phone is walled when it has no account mark, no live guest pass (`src/guest-phone.ts`), no guest invite waiting, and the stored answer is not "0". Walled: `AccountSheet` opens in the cannot-close mode session-end-keep-data added (no close button; Escape and a backdrop tap do nothing), with no "signed out" line. With no signal it shows the sheet's existing `offline` words and Try again. A walled phone's first launch shows the existing "Checking…" hold until the no-mark probe in `useAccount` answers or its 5 seconds pass, so the app never flashes before the wall. A phone whose storage was cleared but whose session lives is still found by that probe and opens signed in, with no wall. A band, friend, code or setlist link opened on a walled phone is kept by `src/pending-invite.ts` and runs after sign-in or sign-up; nothing drops it but use, refusal or its 24 hours. A tapped Sign out on a required server returns to the wall. The session-ended state, Sign out and Delete account work as session-end-keep-data left them. `usePreviewEntry` is not touched.
REJECTED: any "signed out" notice (Terry t1918u); a wall a guest invite can hit; a second sign-in sheet; a query flag or build flag for the mode; treating a missing answer as "not required"; an extra launch request; clearing or hiding any data when the wall shows.
Ruled out: session-end handling (session-end-keep-data owns it; build on its sheet mode, do not redo it); the V3-7 founder rule; the asked song move (cook signin-move-songs); converting other checks' signed-out cases (the four signin-flip cooks); turning the setting on (cook signin-wall-on); deleting the signed-out screens (cook signin-screens-cleanup); Preview servers (plan section 9 Q5).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 4.1 and 4.2; Terry decisions 1, 2 and 6, Dec 15 2026; re-read `useAccount`, `AccountSheet`, `usePreviewEntry` in src/account.tsx and `App` in src/App.tsx at your start head (session-end-keep-data has changed them).
NEEDS TERRY: plan section 9 Q9, the go for shipping the wall dark behind a server setting. Do not start until CoS writes the answer here.
Context budget: 300K, reason: 11 files, App.tsx net-zero, 12 checks, auth-family checks one at a time.
Changes: with `ACCOUNT_REQUIRED` "1", or with no stored answer and no reply, the app no longer opens for a phone with no account: the sign-in screen opens and has no close button. With "0" nothing visible changes. New key `leadSheetsAccountRequired`; new field `accountRequired` in two Worker answers.

## Owned files
worker/directory-account.ts (`GET /api/me`, `GET /api/auth/config`), worker/index.ts (`Env`), worker/wrangler.jsonc, worker/README.md, src/account.tsx, src/App.tsx, src/sign-in-methods.ts (`AuthConfig`, and `ApiError` carrying the field), src/data-kinds.ts (describe the new key), new scripts/check-signin-wall.ts, scripts/check-session-probe.ts (the flip below), package.json (one line). (11 files: the rule is one Worker answer, one stored key and one sheet mode, and each lives in a different file.)

## Rule flips
At 106e0cd. scripts/check-session-probe.ts answers `/api/me` from its own stub, which carries no `accountRequired`, so its no-mark phone would hold and then wall. Its cases are about the open app ("the first screen was never held" :68, "stays signed out and usable" :71, "the first screen shows at once" :72, "leave the phone signed out as today" :73, "a refused probe leaves the phone signed out" :74, "exactly one anonymous GET /api/me per launch" :76), so flip only its setup: the page-open helper seeds `leadSheetsAccountRequired` to "0" before the first load (the state of a phone whose server said accounts are not required); every case name and assert stays. Its request count at :76 must stay exactly one. Run these and flip only if this change turns them red, the same way (seed "0" in setup, nothing else): scripts/check-session-recover.ts (its `/api/me` stubs), scripts/check-save-model.ts 161-167 (the model of what each `/api/me` answer does; a `401` body with the new field must not change its rows), scripts/check-gig-plan-record.ts 565 and 693 (its test shim's `/api/me`), scripts/check-ux-preview-entry.ts 93-147 (its first case reads the `GET /api/auth/config` body when Preview is off, near :96-100: if it compares the whole object, the new field is added to the expected object, that line only). Checks that start a real Worker get `accountRequired: false` and store "0" on the first reply; their first paint now waits for that reply on a fresh profile. Shared helpers that wait for the first screen: `library` in scripts/app-page.ts:43 (15 s, enough). Storage keys to grep in every check before you finish: `leadSheetsSignedIn`, `leadSheetsAccountRequired`, `leadSheetsPendingInvite`. Find visitor pins with `node reports/signin-guest-plan-fable/measure-checks.mjs pins visitor`; they belong to the flip cooks and must stay green here untouched. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Required, new phone, online: the hold, then the sign-in screen; no close button; Escape and a backdrop tap leave it open (360 px touch and 1280 px mouse); nothing of My Songs or the tabs can be reached behind it by tab key or tap.
- Required, new phone, no signal: the same screen with the offline words and Try again; signal back and Try again: sign-in works.
- Required, create an account: the app opens; relaunch with no signal: the app opens from the phone.
- Required, Sign out: the wall. Sign in again: the app.
- Required, a band link and a friend link on a new phone: the wall says what signing in will do (the invite line), and after sign-up the link's action runs once.
- Required, a guest invite on a new phone: the pass sheet, never the wall. A phone with a live guest pass: the guest home, never the wall.
- Required, storage cleared with a live session: signed in, no wall.
- Not required ("0" stored, or the Worker answers false): today's app, byte for byte in the page text of `#/songs`, `#/bands` and `#/messages`.
- No stored answer and a reply with no field (an older Worker): walled.
- The setting flips from false to true while a no-account phone is in use: the wall at the next answer, and every song still on the phone after sign-up (count them).
- Session ended (a mark and the session-ended key): exactly session-end-keep-data's behaviour.
- One request: a new phone's launch sends exactly one `GET /api/me` and no `GET /api/auth/config` until the sheet opens.
- The sign-in screen at 360/390/768/1024/1280 px, light and dark: every control 44 px, one line per button at 360 px.
### Tests the reviewer will expect
- Happy path and one failure (offline, server error, a cut-off reply) for the launch answer.
- Timing bounds from real event times: the hold ends by 5 s + 250 ms with no answer, and is not shown at all when "0" is stored.
- Input variants: the wall on `#/songs`, `#/bands`, `#/band/<id>`, `#/messages`, a missing route, `?google=` returns, a trailing slash.
- UI: 360/390 px phones, 768/1024 px tablets (Fold unfolded), 1280 px laptop, light and dark; theme tokens only; no gradients, glows, glassy panels or card stacks.
- Also run: build, check:session-probe, check:session-end, check:session-recover, check:account, check:password, check:google (the three auth-family ones one at a time), check:ux-preview-entry, check:guest-no-account, check:privacy, check:portable, check:metronome-start.
- Bite proof: the mutation that turns each case red (for "cannot close": let Escape close the walled sheet).

## Evidence checklist
| Objective | One proof |
|---|---|
| new phone, required: wall, cannot close | check:signin-wall "new phone" |
| first open needs a signal, says so | check:signin-wall "no signal" |
| after sign-in the app opens offline | check:signin-wall "offline after sign-in" |
| links kept through sign-in | check:signin-wall "link kept" |
| guests are never walled | check:signin-wall "guest invite" and "guest pass" |
| not required: nothing changes | check:signin-wall "off" (page text equal on three routes) |
| a missing answer is treated as required | check:signin-wall "no answer" |
| no added launch request | check:signin-wall "one request"; check:session-probe :76 green |
| session-ended path unchanged | check:session-end green, untouched |
| screens fit, 44 px, light and dark | check:signin-wall "screens" |
| new key on the privacy page | check:privacy |
| App.tsx net-zero | check:metronome-start G1 |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-wall worktree off origin/mls-int-20261113, after session-end-keep-data, the three signin-checks cooks and signin-guest-phone have merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets; the new var holds no origin or id (check:portable). Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Auth-family checks run one at a time (on the box under `flock /tmp/mls-auth-checks.lock`). Commit the new check first; each case red on the old code by name (the guard cases "off" and "one request" pass on the old code: name the mutation that turns each red instead), then green 3 runs. Re-pin only the Rule flips sites above, only the setup or assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. App.tsx net-zero: check:metronome-start G1 (no more lines than the merge-base on origin/mls-int-20261113; change existing lines in place); no App.tsx line over 372 characters (measure on LF). If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-wall/REPORT.md.
