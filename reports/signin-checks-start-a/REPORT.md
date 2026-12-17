## HANDOFF
GOAL: Ten checks that open the app and never sign in start as a phone that signed in before, so the wall will not replace the screen they test. Tests only.
DECIDED: written by Claude Duet as a task inside Claude Duet (Terry, card t1997s9065, Dec 16 9:30 PM ET); the laptop Opus review and the Claude Code Opus merge call stay as usual. Each check calls `returningPhone(site)` from `scripts/app-page.ts` (cook signin-checks-helpers) once, before its first load. A check that turns out to open no app screen at all is left unchanged and listed in REPORT with the reason.
REJECTED: any product change; a second copy of the seeding code in a check (import the helper); skipping or deleting a case; changing what a case asserts beyond the three known differences below.
Ruled out: `scripts/app-page.ts` and `scripts/chrome.ts` (not yours; if the helper is missing something, stop and say what); the 11 checks of signin-checks-start-b; `scripts/check-build-once.ts` (opens fixture sites, :313, never the app) and `scripts/check-file-urls.ts` (imports only node:fs/path/url; its :158 match is a quoted string); `scripts/check-look-ahead.ts` (mounts components in its look-ahead harness page, :229-262 and :324, navigated at :375) and `scripts/check-setlist-song-length.ts` (mounts setlist components in a harness, :94-101 and :157, navigated at :270): neither mounts `App`, so the wall cannot cover them.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2.2 to 2.4; `node reports/signin-guest-plan-fable/measure-checks.mjs fallout`.
NEEDS TERRY: none.
Context budget: 200K, reason: 10 files, 10 checks, three runs each.
Changes: none in the product. Checks only.

## RESULT: GREEN, 10 of 10 seeded

Fix-up run inside the Claude Duet routine session, Dec 17 2026 ~05:00 UTC, on top of 2735937 (first run: Dec 17 02:36-02:52 UTC off 7d0148b, brief read at bee6540). CoS reproduced both REPIN-NEEDED stops, found both are signed-in layout shifts (not app bugs) and approved the two rule flips below. Runs used `npm run check:<name>`. Chrome: /usr/bin/google-chrome, headless. No browser run timed out, so nothing is UNPROVEN.

## Done and left
Seeded, green before-1 and after-1, same case count (first run): heard, learn-file, learned, offline, privacy, scroll-sync, settle, sheet-double-tap. These 8 files are untouched in the fix-up.
Seeded with an approved rule flip, green before-1 and after-1/2/3, same case count, bite red: bar, delete-tap-through.
Left: after-2 and after-3 for the 8 files above were not run (the fix-up was scoped to the 2 files; CI runs them).

Per moved check, first screen and changes (each gets one import and one `await returningPhone(site)` call, `chrome` in check-offline):
- bar: song sheet version line. Rule flip 1 below.
- delete-tap-through: My Songs then a song's Delete question. Rule flip 2 below.
- heard: My Songs (`#/songs`) then a song sheet. No change.
- learn-file: My Songs then a song sheet. No change.
- learned: My Songs then a song sheet. No change.
- offline: the app at / and /sub/ offline; code link still opens the sign-in sheet (:165-172 green), `/api/` never cached (:188 green). No change.
- privacy: My Songs privacy link (:174-185). No change.
- scroll-sync: Setlists (`#/setlists`). No change.
- settle: My Songs. No change.
- sheet-double-tap: My Songs then song 9001. No change.

## Rule flips
Both approved by CoS in thread duet-cook-signin-checks-start-a. No assertion deleted, skipped or loosened; what pass/fail means is unchanged.
1. scripts/check-bar.ts:297, scenario "one menu at a time": the real tap on "More version options" is now a DOM click (`evaluate(find(BUTTONS, MORE).click())` + `pause(60)`). Reason: signed in, the Settings button is 48 px wide instead of 92.5 px ("☰ Guest"), which shifts the open song More menu ~45 px right so it covers the version More button (2 px left uncovered). The real tap hit "Song timing", opened its sheet, and that sheet also blocked openChooser (:173, "Learn this song"). The assertion at :299 (exactly 1 menu open, the version list) is unchanged. Fixes :299 and :173.
2. scripts/check-delete-tap-through.ts, `openDelete`: records the My Songs row boxes while My Songs is on screen; after measuring the Delete confirm button, if its centre is not over a row, the tap point moves up or down (inside the button, 2 px margin) to the nearest point over a row (4 lines). Reason: signed in, the 44 px "Sign in to add songs" line (52 px with gap) is gone, so rows start at y 176 with an 80 px pitch and 8 px gaps; at 360x780 and 768x1024 the button centre fell in a gap, so no row was ever under the finger (:204/:275). Every wait and assert is unchanged.

## Counts (ok / FAIL lines; heard's 5 FAIL are "pending until l3" cases, exit 0 both runs; offline and privacy print one summary line)
| Check | before-1 | after-1 | after-2 | after-3 | bite |
|---|---|---|---|---|---|
| bar | 45 ok, exit 0 | 45 ok, exit 0 | 45 ok, exit 0 | 45 ok, exit 0 | 38 ok 2 FAIL, exit 1 |
| delete-tap-through | 40 ok, exit 0 | 40 ok, exit 0 | 40 ok, exit 0 | 40 ok, exit 0 | 32 ok 8 FAIL, exit 1 |
| heard | 31 ok 5 pending, exit 0 | 31 ok 5 pending, exit 0 | | | |
| learn-file | 18, exit 0 | 18, exit 0 | | | |
| learned | 56, exit 0 | 56, exit 0 | | | |
| offline | summary, exit 0 | summary, exit 0 | | | |
| privacy | summary, exit 0 | summary, exit 0 | | | |
| scroll-sync | 30, exit 0 | 30, exit 0 | | | |
| settle | 58, exit 0 | 58, exit 0 | | | |
| sheet-double-tap | 28, exit 0 | 28, exit 0 | | | |

bar and delete-tap-through after-N logs are `logs/<check>-fix-after-N.log`; the earlier red `logs/<check>-after-1*.log` are kept as the record of the stop.

Bites (each one `// BITE-THROWAWAY` line, one run, reverted right after):
- bar: put the real tap back at :297 → red exactly as the stop (":299 0 open", ":173 no Learn this song"). Proves the flip is what makes it green.
- delete-tap-through: turned the nudge off (`if (false && ys.length)`) → 8 FAIL "a My Songs row under the finger did not come within 5000 ms" at 360x780 and 768x1024. Proves the nudge is what makes it green and the wait still bites.

Case titles (node -e over ok/FAIL lines, numbers masked, before-1 vs after-3): bar 0 of 43 unique titles missing; delete-tap-through 0 of 40 missing. The 8 other checks: no title missing (first run).

## Files
Edited: scripts/check-bar.ts, check-delete-tap-through.ts, check-heard.ts, check-learn-file.ts, check-learned.ts, check-offline.ts, check-privacy.ts, check-scroll-sync.ts, check-settle.ts, check-sheet-double-tap.ts. Created: reports/signin-checks-start-a/ (REPORT.md, logs/). red-attempt.diff removed now both are green.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| 10 checks seeded | grep -c `returningPhone(`: 1 in each of the 10 files | PASS | REPORT |
| each green before and after, same case count | table above; bar and delete-tap-through after-1/2/3; the 8 others after-1 | PASS (after-2/3 for the 8 others not run in this fix-up) | reports/signin-checks-start-a/logs/ |
| rule flips bite | bite run red per file, reverted | PASS | logs/bar-bite.log, logs/delete-tap-through-bite.log |
| no case skipped, renamed or deleted | node -e title diff, all 10 identical | PASS | logs/*-before-1.log, *-after-*.log |
| product untouched | git diff --name-only origin/mls-int-20261113...HEAD: 10 Owned scripts + reports/signin-checks-start-a/ | PASS | REPORT |

BITE-THROWAWAY search: `node -e` over every file in scripts/ counting lines with BITE-THROWAWAY.
BITE-THROWAWAY lines in scripts/: 0
