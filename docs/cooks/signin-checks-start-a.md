/pstack:poteto-mode

## HANDOFF
GOAL: Fourteen checks that open the app and never sign in start as a phone that signed in before, so the wall will not replace the screen they test. Tests only.
DECIDED: Opus high; Sonnet-eligible if the routing script allows it (tests only, no hard-gate file). Each check calls `returningPhone(site)` from `scripts/app-page.ts` (cook signin-checks-helpers) once, before its first load. A check that turns out to open no app screen at all (the grep is an upper bound; `scripts/check-file-urls.ts:158` matches on a quoted string) is left unchanged and listed in REPORT with the reason.
REJECTED: any product change; a second copy of the seeding code in a check (import the helper); skipping or deleting a case; changing what a case asserts beyond the three known differences below.
Ruled out: `scripts/app-page.ts` and `scripts/chrome.ts` (not yours; if the helper is missing something, stop and say what); the 11 checks of signin-checks-start-b.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2.2 to 2.4; `node reports/signin-guest-plan-fable/measure-checks.mjs fallout`.
NEEDS TERRY: none.
Context budget: 200K, reason: 14 files, 14 checks, three runs each.
Changes: none in the product. Checks only.

## Owned files
scripts/check-bar.ts, scripts/check-build-once.ts, scripts/check-delete-tap-through.ts, scripts/check-file-urls.ts, scripts/check-heard.ts, scripts/check-learn-file.ts, scripts/check-learned.ts, scripts/check-look-ahead.ts, scripts/check-offline.ts, scripts/check-privacy.ts, scripts/check-scroll-sync.ts, scripts/check-setlist-song-length.ts, scripts/check-settle.ts, scripts/check-sheet-double-tap.ts. (Over 10 files: each gets the same one import and one call. No package.json line.)

## Rule flips
None are planned. The line each check opens the app on, at 106e0cd (the seed goes before it): check-bar.ts:5, check-build-once.ts:324, check-delete-tap-through.ts:3, check-file-urls.ts:158, check-heard.ts:6, check-learn-file.ts:12, check-learned.ts:6, check-look-ahead.ts:5, check-offline.ts:8, check-privacy.ts:9, check-scroll-sync.ts:20, check-setlist-song-length.ts:3, check-settle.ts:16, check-sheet-double-tap.ts:6 (these are the import lines; find each first `openSite(` call below them). A returning phone differs from a signed-out one in three ways (plan 2.3): "+ Add a song" replaces the "Sign in to add songs" line on My Songs; per-account keys are read under the seeded id; the first paint waits for the launch `GET /api/me` to fail. A wait, selector or pixel pin that moves for one of those reasons may change, that line only, logged under Rule flips with the reason. Known sheet-close helper lines in these files: check-bar.ts:222, check-learned.ts:221 (they close the Learn sheet, not the sign-in sheet; expect no change). check-privacy.ts reads the stored-keys list: the seeded `leadSheetsSignedIn` key is already described in `src/data-kinds.ts`, so its list should still match. check-offline.ts:188 pins that `/api/` is never answered from the cache; the seed must not change that. Anything else red: `REPIN-NEEDED <check>:<line> <reason>` and stop.

## Required test cases
- Each of the 14 is green on your start head before the change and after, 3 runs, same case count (table in REPORT).
- For each moved check, one line in REPORT: what its first screen is and whether any wait or assert changed.
### Tests the reviewer will expect
- Bite proof for the group: with `returningPhone` removed from one check, name what the wall will cover (the first selector the check waits for).
- Known flaky under load are not in this group; a red run gets one rerun before it is called real (CLAUDE.md repeat-mistake rule 5).
- UI widths, light and dark: does not apply, no screen changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| 14 checks seeded, or listed as opening no app screen | grep of `returningPhone(` per file, in REPORT |
| each green before and after, same case count | `q -l <check> -- npm run check:<name>` x3 each; counts table |
| no case skipped, renamed or deleted | `git diff --stat` plus a grep of case titles before and after |
| product untouched | name-only diff lists only scripts/ and reports/ |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-checks-start-a worktree off origin/mls-int-20261113, after signin-checks-helpers has merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No edit under src/, worker/ or functions/. Any red check outside the Rule flips note: `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop. Named checks only, through `q`. Report: reports/signin-checks-start-a/REPORT.md.
