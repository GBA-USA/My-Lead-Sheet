## HANDOFF
GOAL: One `signUp` in `scripts/app-page.ts` that signs up whether the sign-in sheet is closed or already open, and finishes whether that sheet stays open afterwards or closes itself, so the same callers pass on today's app and on the walled app. Tests only. Split out of signin-checks-helpers on Dec 16 2026.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md, the same writer as signin-checks-helpers (tests only). `signUp` (scripts/app-page.ts:101-114 at 7d0148b, the merged helpers head) becomes two-start: if the sign-in sheet `.account-sheet[data-step]` is already open when it is called, it uses that sheet; otherwise it goes through Settings and Sign in as today (`openMenu()` at :102, `pick("Sign in")` at :103). Only src/account.tsx:822 sets `data-step`; ten other sheets share the `account-sheet` class (for example bands-sheet.tsx:266, setlist-code.tsx:74), so `atStep` (:104) and the end reads (:109-110) use `.account-sheet[data-step]` too.
It is also two-end: after Create it waits until the sign-in sheet shows the `nudge` or `account` step, or is gone. Today a sheet opened through Settings stays open after Create (`accountOpen`, src/App.tsx:352, set by Settings' Sign in, App.tsx:456), and a new account ends on `nudge` or `account` (src/account.tsx:337-338, :486). A locked sheet (no ✕, src/account.tsx:825) opened by the session-ended launch (`forced`, App.tsx:155) unmounts once the account is set, because `remember` clears `ended` (src/account.tsx:134); an invite sheet closes itself at the account step (src/account.tsx:441). On `nudge` it taps Not now. If the sheet is still open at `account`, it taps the ✕ inside `.account-sheet[data-step]`. Then it waits until no `.account-sheet[data-step]` is open (another sheet, such as the one an invite opens after sign-in, App.tsx:162-167, may stay open) and closes Settings if it is open, as today (`closeMenu()`, :113). No fallback key press or backdrop tap: a sheet that stays stuck must fail.
REJECTED: any product change; changing any caller; a skip flag or route that bypasses sign-in; skipping or deleting a case; a new case inside an existing check.
Ruled out: `returningPhone` and `scripts/seeded-keys.ts` (cook signin-checks-helpers); the seven moved checks; `scripts/chrome.ts` and `scripts/headless.ts`.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 2.3; batch -a reviews a2 (HIGH-2), a3 (HIGH-A) and a4 (H-1) on GBA under cooks\reviews\.
NEEDS TERRY: none.
Context budget: 200K, reason: 1 file, 5 checks and 3 probes.
Changes: none in the product. Checks only: `signUp` accepts an already-open sign-in sheet and a sheet that closes itself.

## What was done (Claude Duet run, Dec 17 2026)
Branch `claude/sharp-carson-kuxlen` (this session's assigned push branch) off `origin/mls-int-20261113` at `6472581`. Brief read from `cos/briefs-signin-batch-20261216:docs/cooks/signin-signup-ends.md`.

`signUp` in `scripts/app-page.ts` (the only code change):
- Two-start: if `.account-sheet[data-step]` is already open it works on that sheet; otherwise Settings then Sign in, as before.
- Every sign-in-sheet read and the taps inside it (`New here? Create an account`, `Sign in with Face ID or fingerprint`, `Not now`, `✕`) are scoped to `.account-sheet[data-step]`, so other `account-sheet` sheets are ignored.
- Two-end: after Create it waits until the sign-in sheet shows `nudge` or `account`, or is gone. On `nudge` it taps Not now and waits again; on `account` it taps the ✕ in that sheet's header. It then waits until no `.account-sheet[data-step]` is open (no key press, no backdrop tap: a stuck sheet times out) and closes Settings if open.
- It returns the steps it took (callers ignore the return value; no caller changed).

## Files created or edited
- `scripts/app-page.ts` (edited: `signUp` and the `SIGN_IN` selector it reads)
- `reports/signin-signup-ends/REPORT.md`, `reports/signin-signup-ends/logs/*` (created)
Nothing under `src/`, `worker/`, `functions/`, `package.json` or any caller. Throwaway probe, bite and today's-`signUp` copies lived under `scripts/zz-*.ts` only while running and were deleted; no `.cook-report.md`, no `QUESTIONS.md`.

## Environment notes
- Claude Duet cloud sandbox, Linux, headless Chromium, Node v22.23.5, bash. Checks ran with `npm run check:<name> > logs/<name>-<before|after>-<n>.log 2>&1` (not `q -l`), one at a time.
- The sandbox's outbound proxy env vars make Wrangler/Miniflare route local fetches through the proxy, and the app shows "Can't reach the server" at sign-up. Every check and probe here ran with `HTTPS_PROXY`/`HTTP_PROXY` (and lowercase and `GLOBAL_AGENT_HTTPS_PROXY`) unset for that process only. No code change for this.

## Five callers, before (start head 6472581, no edit) and after
| Check | Before runs 1/2/3 (ok / FAIL) | After runs 1/2/3 (ok / FAIL) | Same count |
|---|---|---|---|
| check:a11y-basics | 9/0, 9/0, 9/0 | 9/0, 9/0, 9/0 | yes |
| check:hold-tip | 10/0, 10/0, 10/0 | 10/0, 10/0, 10/0 | yes |
| check:list-rows | 10/0, 10/0, 10/0 | 10/0, 10/0, 10/0 | yes |
| check:song-info | 17/1, 17/1, 17/1 | 17/1, 17/1, 17/1 | yes (same red) |
| check:ux-layout-fix | 11/0, 11/0, 11/0 | 11/0, 11/0, 11/0 | yes |

check:song-info is red before any edit, identically in all 6 runs: `FAIL the check could not run: timed out waiting for the end of Create account` at its first `signUp` (check-song-info.ts:675), so its later cases never run here. Diagnosis (`logs/song-info-diagnosis.log`): the page's `POST /api/auth/passkey/create/options` gets a 502 from the check server's forwarder because `scripts/chrome.ts` `forward()` passes the browser's content-length to Node's fetch, which this Node/undici rejects ("invalid content-length header"). That is in `scripts/chrome.ts` (ruled out for this cook) and is not caused by `signUp`. Marked UNPROVEN for CI, not REPIN-NEEDED.

## Probes (throwaway script, real Worker via `startApi` as the callers do)
1. Already-open start (`logs/probe-already-open.log`): Settings, Sign in, wait for `.account-sheet[data-step]` (at `start`), then `signUp`. Steps: `sign-in sheet already open (start)`, New here, Face ID, `after Create: nudge`, Not now, ✕, Back from Settings. After: 0 sign-in sheets, Settings closed, `/api/me` 200, signed-in mark set. GREEN.
2. Locked end (`logs/probe-locked-end.log`): mark plus `leadSheetsSessionEnded`=1 before first load; locked sheet opened at launch (no ✕, Settings not open), probe waited for `.account-sheet[data-step]`. Steps: `sign-in sheet already open (loading)`, New here, Face ID, `after Create: sheet gone`. No Settings, no ✕. After: `/api/me` 200, ended flag cleared. GREEN.
   - Red first, named mutation (`logs/probe-locked-end-BITE-red.log`, mutation in `logs/bite-mutation.diff`): the end read reduced to today's `nudge` or `account` only. Result: `signUp FAILED after 8764 ms: timed out waiting for the end of Create account`, PROBE RED (the account was still created: the sheet unmounted). Copy deleted.
   - Today's whole `signUp` on the same probe (`logs/probe-locked-end-today-signUp.log`): returned after 1602 ms, PROBE GREEN, as the brief allows (its Settings start sets `accountOpen` and keeps the sheet open).
3. Other sheets (a `<section class="account-sheet">` appended to `document.body` before the call):
   - From an already-open sign-in sheet (`logs/probe-other-sheets-open.log`): before {signInSheets 1, extra 1, `.account-sheet` 2}; after {signInSheets 0, extra 1, `.account-sheet` 1}; signed in. GREEN.
   - From the library, no sign-in sheet open (`logs/probe-other-sheets-library.log`): before {signInSheets 0, extra 1, `.account-sheet` 1}; steps start with Settings, Sign in; after {signInSheets 0, extra 1, `.account-sheet` 1}; signed in. GREEN.

## REPIN-NEEDED
None.

## UNPROVEN
- check:song-info cases after its first `signUp`: red before and after in this sandbox for a reason outside the owned files (see above). Needs a CI or Terry-machine run.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| five callers unaffected: a11y-basics, hold-tip, list-rows, ux-layout-fix | 3 before + 3 after runs each, same case counts, all green | PASS | reports/signin-signup-ends/logs/<name>-before-<n>.log, <name>-after-<n>.log, summary-before.txt, summary-after.txt |
| five callers unaffected: song-info | same 17 ok / 1 FAIL before and after; red is pre-existing, outside owned files | UNPROVEN | reports/signin-signup-ends/logs/song-info-before-<n>.log, song-info-after-<n>.log, song-info-diagnosis.log |
| `signUp` on an already-open sheet | probe 1 steps and result | PASS | reports/signin-signup-ends/logs/probe-already-open.log |
| `signUp` on a locked sheet that closes itself | probe 2 green, no Settings, no ✕ | PASS | reports/signin-signup-ends/logs/probe-locked-end.log |
| bite: today's end read alone turns the locked probe red | named mutation times out at "the end of Create account" | PASS | reports/signin-signup-ends/logs/probe-locked-end-BITE-red.log, bite-mutation.diff |
| today's `signUp` on the locked probe, printed as is | green | PASS (informational) | reports/signin-signup-ends/logs/probe-locked-end-today-signUp.log |
| `signUp` beside other sheets | both runs green, extra section still present | PASS | reports/signin-signup-ends/logs/probe-other-sheets-open.log, probe-other-sheets-library.log |
| product untouched | `git diff --name-only origin/mls-int-20261113...HEAD` lists only scripts/app-page.ts and reports/signin-signup-ends/ | PASS | this REPORT (Files created or edited) |
