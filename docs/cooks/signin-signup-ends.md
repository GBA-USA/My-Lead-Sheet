/pstack:poteto-mode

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

## Owned files
scripts/app-page.ts (only `signUp` and the selectors it reads). No package.json line.

## Rule flips
None are planned: the product does not change and no caller changes. Lines that pin the old `signUp` and are yours to change: scripts/app-page.ts 101-114 at 7d0148b (`openMenu()` at 102, `pick("Sign in")` at 103, the `.account-sheet` reads at 104 and 109-110, `click("✕")` at 112). Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Five callers unchanged (check:a11y-basics, check:hold-tip, check:list-rows, check:song-info, check:ux-layout-fix): green before and after, 3 runs each, same case count (print both counts).
- Already-open start (required probe): open the sign-in sheet first (Settings, then Sign in), wait until `.account-sheet[data-step]` is in the page, then call `signUp`: it signs up on that sheet, ends with no sign-in sheet open, and the account is signed in; print the steps it took.
- Locked end (required probe): a phone with a real Worker (`startApi`, set up as one of the five callers does) holds a mark and `leadSheetsSessionEnded` = "1" before its first load, so the locked sheet (src/account.tsx:825) opens at launch (App.tsx:155). The probe waits until `.account-sheet[data-step]` is in the page before calling `signUp`, and its printed steps must show the already-open start (Settings never opened). `signUp` signs up on it with no ✕ tap and returns once the sheet is gone.
  Red first (named mutation): run the same probe on a throwaway copy of the new `signUp` that keeps today's end read alone (app-page.ts:109, `nudge` or `account`, no "or gone"). That copy must time out at "the end of Create account", because the locked sheet unmounts once the account is set (App.tsx:352, src/account.tsx:134). Run today's whole `signUp` on the probe once too and print the result as it is: it may be green, because its Settings start sets `accountOpen` (App.tsx:456) and keeps the sheet open. Drop the throwaway copy afterwards.
- Other sheets (required probe): the already-open probe, run once from an already-open sign-in sheet and once from the library with no sign-in sheet open, each with a second `<section class="account-sheet">` appended to `document.body` before the call: `signUp` still signs up on the sign-in sheet and returns with the extra section still present (print both counts).
- A check red here gets one rerun; if your before run on the start head (taken before any edit) shows the same red (Windows/Edge: check:song-info I17 is known), show that log and mark it UNPROVEN for CI, not REPIN-NEEDED.
### Tests the reviewer will expect
- Bite proof: the named mutation above (today's end read alone) turns the locked-end probe red.
- UI widths, light and dark: does not apply, no screen changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| five callers unaffected | `npm run check:<name> *> reports/signin-signup-ends/logs/<name>-<before|after>-<n>.log` x3 each (use `q -l` instead only if `q` runs in your shell; say which); before and after counts table |
| `signUp` works on an already-open sheet, a locked sheet and beside other sheets | the three probes' steps and results, the locked one red with today's end read |
| product untouched | git does not run in this sandbox: REPORT lists every file you created or edited (only the Owned files and reports/signin-signup-ends/); the Opus review runs `git diff --name-only origin/mls-int-20261113...cook/signin-signup-ends` after the harness commit |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-signup-ends worktree off origin/mls-int-20261113, after signin-checks-helpers has merged. This cook runs in the agy sandbox: only this worktree is readable and writable, git and commits do not run; npm run and node only. Open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. Existing checks (Terry t1991u, this batch only): you may edit the check files this brief names, but never delete, skip, loosen or weaken any existing assertion or change what pass/fail means; every changed assertion goes in REPORT with a reason. A throwaway bite edit is allowed only for a bite run, reverted before you commit, and logged as a bite. Metronome sound during check runs is allowed for this batch (Terry, t1987u, Dec 16 5:20 PM ET: "Let it play. I can turn the volume down"). Never skip, rename or delete a case. Any red check outside the Rule flips note: write `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. If the work raises a product question, write it in QUESTIONS.md at the worktree root and stop (the harness commits). Named checks and the probes this brief names only, one at a time, each run's full output saved under reports/signin-signup-ends/logs/. Report: reports/signin-signup-ends/REPORT.md, and the same text in .cook-report.md at the worktree root (the harness reads that copy). docs/cooks/signin-signup-ends.md in the repo can be an older draft; this prompt wins wherever they differ.
