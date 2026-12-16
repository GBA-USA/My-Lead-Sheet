/pstack:poteto-mode

## HANDOFF
GOAL: Checks get one shared way to start the app as a phone that signed in before, and one `signUp` that works whether the sign-in screen is already open or not, so the same checks pass on today's app and on the walled app. Tests only.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (the helper is read by 95 checks; the Antigravity Opus review runs each moved check). `scripts/app-page.ts` gains `returningPhone(site, userId = "check-player")`: before the first load it adds a new-document script that writes the `leadSheetsSignedIn` mark when the key is absent, on every new document in that tab, so a check that clears localStorage between cases and reloads (scripts/check-learned.ts:169, check-heard.ts:303, check-learn-file.ts:115, check-bar.ts:134, check-ux-datamuse-fix.ts:55) is still a returning phone after the reload. It is only for checks that never sign in or out; the doc comment says so, and a check that signs out must not call it. `returningPhone` throws "returningPhone must run before the first load" when `location.href` is not `about:blank`. Use it only on a page whose `/api/me` gets no answer (no `apiBase`, a 404, or a stub): since PR 264 a mark plus a `401` from a real Worker is a session that ended (src/account.tsx:148-158) and shows the locked sign-in sheet. Say this in the helper's doc comment. That is the real state of a phone that signed in before and has no signal (`useAccount` in `src/account.tsx` opens the app from the mark when `GET /api/me` gives no account answer and no 401). `signUp` in `scripts/app-page.ts` becomes two-start: if `.account-sheet` is already open when it is called it uses that sheet; otherwise it goes through Settings and Sign in as today. It is also two-end: after the `account` step it taps ✕ only when the sheet shows one, then waits until no `.account-sheet` is open (a walled phone's sheet is `locked`, src/account.tsx:825, and has no ✕). `startApi` in `scripts/api-session.ts` passes `ACCOUNT_REQUIRED=1` to the Worker when the environment has `MLS_ACCOUNT_REQUIRED=1`, and nothing otherwise (the Worker ignores the var until cook signin-wall). Seven never-sign-in checks that use `app-page.ts` move to `returningPhone`.
REJECTED: any product change; a query flag, global, build flag or route that lets a check skip sign-in; seeding the mark inside `openSite` for every check (the checks that sign out and reload would be re-seeded behind their back); skipping or deleting a case.
Ruled out: the 28 other never-sign-in checks (cooks signin-checks-start-a and signin-checks-start-b); any signed-out case inside a check that signs in (the signin-flip cooks); `scripts/chrome.ts` and `scripts/headless.ts`.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2.3 and 2.4; `node reports/signin-guest-plan-fable/measure-checks.mjs fallout` (re-run at your start head).
NEEDS TERRY: none.
Context budget: 200K, reason: 9 files, 12 checks to run.
Changes: none in the product. Checks only: seven checks start as a returning phone; `signUp` accepts an already-open sign-in screen.

## Owned files
scripts/app-page.ts, scripts/api-session.ts, scripts/check-beat-red.ts, scripts/check-edit-cleanup.ts, scripts/check-seed-and-labels.ts, scripts/check-song-start.ts, scripts/check-text-default.ts, scripts/check-version-pill.ts, scripts/check-view-pill.ts. No package.json line (no new check).

## Rule flips
None are planned: the product does not change, so no assert should flip. Three things differ for a check that starts as a returning phone (plan 2.3): My Songs shows "+ Add a song" instead of the "Sign in to add songs" line; per-account keys are read under the seeded id; the first paint waits for the launch `GET /api/me` to fail. If one of the seven needs an assert, wait or selector changed for exactly one of those reasons, change only that line and log it under Rule flips (check:line, old, new, which of the three). Lines that pin the old start and are yours to change: `signUp` in scripts/app-page.ts 82-95 (`openMenu()` at 83, `pick("Sign in")` at 84, `click("✕")` at 93); `library` at 42 (lines at 5107f3c) (waits for the Settings door); scripts/check-song-start.ts 156-157 (its own `/api/me` stub already names an account; keep it and seed the same id). Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the seven checks is green on your start head before your change and green after, 3 runs each, with the same case count (print both counts).
- `returningPhone` re-seeds: seed, load, `localStorage.clear()`, reload: the mark is back with the same id; a mark already there before the first load is left unchanged (a case in check:seed-and-labels or a 10-line probe in REPORT).
- A check red here gets one rerun; if it is also red on an untouched origin/mls-int-20261113 tree on this laptop (Windows/Edge: check:song-info I17 is known), show the base run and mark it UNPROVEN for CI, not REPIN-NEEDED.
- Two-start `signUp`: run 5 callers unchanged (check:a11y-basics, check:hold-tip, check:list-rows, check:song-info, check:ux-layout-fix): green.
- The knob: with `MLS_ACCOUNT_REQUIRED=1`, `startApi` puts `ACCOUNT_REQUIRED: "1"` in the Worker's vars; without it the var is absent (print the vars object in REPORT).
### Tests the reviewer will expect
- Happy path and one failure: a check that calls `returningPhone` after the first load fails with a clear message, not silently.
- Bite proof: remove the `returningPhone` call from one moved check and show which wait or assert the seed was feeding (it may be none today; say so plainly).
- UI widths, light and dark: does not apply, no screen changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| seven checks start as a returning phone | grep of `returningPhone(` in the seven files, in REPORT |
| each still green, same case count | `q -l <check> -- npm run check:<name>` x3 for each of the seven; before and after counts table |
| `signUp` callers unaffected | the five named checks green |
| knob passes the var only when set | REPORT lines from a 2-run probe |
| product untouched | `git diff --name-only origin/mls-int-20261113...HEAD` lists only scripts/ and reports/ |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-checks-helpers worktree off origin/mls-int-20261113. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. Never skip, rename or delete a case. Any red check outside the Rule flips note: write `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. If the work raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only, through `q`. Report: reports/signin-checks-helpers/REPORT.md.
