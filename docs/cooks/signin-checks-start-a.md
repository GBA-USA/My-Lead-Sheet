/pstack:poteto-mode

## HANDOFF
GOAL: Ten checks that open the app and never sign in start as a phone that signed in before, so the wall will not replace the screen they test. Tests only.
DECIDED: Neon gemini-4-neon-high per MODEL-RULES.md (AGY-TRIAL-ALLOW cook/signin-checks-start-a); Antigravity Opus reviews in one pass; Claude Code Opus makes the merge call. Each check calls `returningPhone(site)` from `scripts/app-page.ts` (cook signin-checks-helpers) once, before its first load. A check that turns out to open no app screen at all is left unchanged and listed in REPORT with the reason.
REJECTED: any product change; a second copy of the seeding code in a check (import the helper); skipping or deleting a case; changing what a case asserts beyond the three known differences below.
Ruled out: `scripts/app-page.ts` and `scripts/chrome.ts` (not yours; if the helper is missing something, stop and say what); the 11 checks of signin-checks-start-b; `scripts/check-build-once.ts` (opens fixture sites, :313, never the app) and `scripts/check-file-urls.ts` (imports only node:fs/path/url; its :158 match is a quoted string); `scripts/check-look-ahead.ts` (mounts components in its look-ahead harness page, :229-262 and :324, navigated at :375) and `scripts/check-setlist-song-length.ts` (mounts setlist components in a harness, :94-101 and :157, navigated at :270): neither mounts `App`, so the wall cannot cover them.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2.2 to 2.4; `node reports/signin-guest-plan-fable/measure-checks.mjs fallout`.
NEEDS TERRY: none.
Context budget: 200K, reason: 10 files, 10 checks, three runs each.
Changes: none in the product. Checks only.

## Owned files
scripts/check-bar.ts, scripts/check-delete-tap-through.ts, scripts/check-heard.ts, scripts/check-learn-file.ts, scripts/check-learned.ts, scripts/check-offline.ts, scripts/check-privacy.ts, scripts/check-scroll-sync.ts, scripts/check-settle.ts, scripts/check-sheet-double-tap.ts. (Over 10 files: each gets the same one import and one call. No package.json line.)

## Rule flips
None are planned. The line each check imports its opener on, at 7d0148b (unchanged since 106e0cd): check-bar.ts:5, check-delete-tap-through.ts:3, check-heard.ts:6, check-learn-file.ts:12, check-learned.ts:6, check-offline.ts:8, check-privacy.ts:9, check-scroll-sync.ts:20, check-settle.ts:16, check-sheet-double-tap.ts:6 (import lines; put the one `returningPhone(site)` call right after the first `openSite(` below each returns, before its first `Page.navigate`; check-offline.ts names that site `chrome`, :85). A returning phone differs from a signed-out one in three ways (plan 2.3): "+ Add a song" replaces the "Sign in to add songs" line on My Songs; per-account keys are read under the seeded id; the first paint waits for the launch `GET /api/me` to fail. A wait, selector or pixel pin that moves for one of those reasons may change, that line only, logged under Rule flips with the reason. Known sheet-close helper lines in these files: check-bar.ts:222 (a tap closes a menu list) and check-learned.ts:221 (Learn's Save closes the Learn sheet); neither is the sign-in sheet, so expect no change. check-offline.ts:165-172 expects the sign-in sheet after a code link; src/App.tsx:163-164 still opens it for a seeded phone with no account, so expect it green. check-privacy.ts builds its stored-keys list from a static scan of src/ (:110-149), so the seed cannot change it; its only app screen is the My Songs privacy link (:174-185). check-offline.ts:188 pins that `/api/` is never answered from the cache; the seed must not change that. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the 10 is green on your start head before the change and after, 3 runs, same case count (table in REPORT).
- For each moved check, one line in REPORT: what its first screen is and whether any wait or assert changed.
### Tests the reviewer will expect
- Bite proof for the group: with `returningPhone` removed from one check, name what the wall will cover (the first selector the check waits for).
- Known flaky under load are not in this group; a red run gets one rerun before it is called real (CLAUDE.md repeat-mistake rule 5).
- UI widths, light and dark: does not apply, no screen changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| 10 checks seeded | grep of `returningPhone(` per file, in REPORT |
| each green before and after, same case count | `npm run check:<name> *> reports/signin-checks-start-a/logs/<name>-<before|after>-<n>.log` x3 each (use `q -l` instead only if `q` runs in your shell; say which); counts table |
| no case skipped, renamed or deleted | a `node -e` list of case titles per file, before and after |
| product untouched | git does not run in this sandbox: REPORT lists every file you created or edited (only the Owned files and reports/signin-checks-start-a/); the Opus review runs `git diff --name-only origin/mls-int-20261113...cook/signin-checks-start-a` after the harness commit |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-checks-start-a worktree off origin/mls-int-20261113, after signin-checks-helpers has merged. This cook runs in the agy sandbox: only this worktree is readable and writable, git and commits do not run; npm run and node only. Open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. Existing checks (Terry t1991u, this batch only): you may edit the check files this brief names, but never delete, skip, loosen or weaken any existing assertion or change what pass/fail means; every changed assertion goes in REPORT with a reason. A throwaway bite edit is allowed only for a bite run, reverted before you commit, and logged as a bite. Metronome sound during check runs is allowed for this batch (Terry, t1987u, Dec 16 5:20 PM ET: "Let it play. I can turn the volume down"). Any red check outside the Rule flips note: `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. Named checks only, one at a time, each run's full output saved under reports/signin-checks-start-a/logs/. Report: reports/signin-checks-start-a/REPORT.md, and the same text in .cook-report.md at the worktree root (the harness reads that copy). docs/cooks/signin-checks-start-a.md in the repo can be an older draft; this prompt wins wherever they differ.
