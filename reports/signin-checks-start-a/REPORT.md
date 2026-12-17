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

## RESULT: STOPPED, REPIN-NEEDED (2 of 10)

Run inside the Claude Duet routine session, Dec 17 2026 02:36-02:52 UTC. Branch built off mls-int-20261113 at 7d0148b; brief read at bee6540. Runs used `npm run check:<name>` (no `q`). Chrome: /usr/bin/google-chrome, headless.

REPIN-NEEDED check-bar:299 "opening More closes the song menu" reads 0 menus open with the seed (45 cases green before; red after-1 and on its one rerun). Same run: check-bar:173 (openChooser, called from the "Learn by listen" scenario at :306-308) finds no `[role=dialog] button "Learn this song"`, so that scenario's 6 cases never run. Neither is one of the three known differences; the song "More" menu / song sheet is not the sign-in sheet.
REPIN-NEEDED check-delete-tap-through:204 and :275 "a My Songs row under the finger" does not come within 5000 ms after Delete confirm, at all 4 sizes/themes (8 FAIL, 40 green before; red after-1 and on its one rerun). After deleting a song a seeded phone does not land back on a My Songs row under the finger.

Per the brief I stopped there: no after-2/after-3, no bite runs. The two red checks are left unchanged on the branch; the attempted edit is in reports/signin-checks-start-a/red-attempt.diff and its logs are kept. Not diagnosed further; a likely place to look is src/account.tsx launch check (the static site these checks serve has no Worker, so `GET /api/me` gets no real answer).

## Done and left
Seeded, green before-1 and after-1, same case count: heard, learn-file, learned, offline, privacy, scroll-sync, settle, sheet-double-tap.
Left: after-2 and after-3 for those 8; bar and delete-tap-through need a re-pin decision; bite proof not run.

Per moved check, first screen and changes (no wait or assert changed in any file; each gets one import and one `await returningPhone(site)` call, `chrome` in check-offline):
- heard: My Songs (`#/songs`) then a song sheet. No change.
- learn-file: My Songs then a song sheet. No change.
- learned: My Songs then a song sheet. No change.
- offline: the app at / and /sub/ offline; code link still opens the sign-in sheet (:165-172 green), `/api/` never cached (:188 green). No change.
- privacy: My Songs privacy link (:174-185). No change.
- scroll-sync: Setlists (`#/setlists`). No change.
- settle: My Songs. No change.
- sheet-double-tap: My Songs then song 9001. No change.

## Rule flips
None. No assertion, wait or selector changed.

## Counts (ok / FAIL lines; heard's 5 FAIL are "pending until l3" cases, exit 0 both runs; offline and privacy print one summary line)
| Check | before-1 | after-1 | rerun |
|---|---|---|---|
| bar | 45 ok, exit 0 | 38 ok 2 FAIL, exit 1 | same, exit 1 |
| delete-tap-through | 40 ok, exit 0 | 32 ok 8 FAIL, exit 1 | same, exit 1 |
| heard | 31 ok 5 pending, exit 0 | 31 ok 5 pending, exit 0 | |
| learn-file | 18, exit 0 | 18, exit 0 | |
| learned | 56, exit 0 | 56, exit 0 | |
| offline | summary, exit 0 | summary, exit 0 | |
| privacy | summary, exit 0 | summary, exit 0 | |
| scroll-sync | 30, exit 0 | 30, exit 0 | |
| settle | 58, exit 0 | 58, exit 0 | |
| sheet-double-tap | 28, exit 0 | 28, exit 0 | |

Case titles (node -e over the ok/FAIL lines of before-1 vs after-1): no title missing after the edit in the 8 seeded checks. In bar, 6 Learn-by-listen titles did not run after the edit.

## Files
Edited: scripts/check-heard.ts, check-learn-file.ts, check-learned.ts, check-offline.ts, check-privacy.ts, check-scroll-sync.ts, check-settle.ts, check-sheet-double-tap.ts. Created: reports/signin-checks-start-a/ (REPORT.md, red-attempt.diff, logs/).

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| 10 checks seeded | grep -c `returningPhone(`: 1 in 8 files, 0 in bar and delete-tap-through | FAIL (8/10) | REPORT |
| each green before and after, same case count | table above; after-2/3 not run | FAIL (bar, delete-tap-through REPIN-NEEDED); UNPROVEN for after-2/3 | reports/signin-checks-start-a/logs/ |
| no case skipped, renamed or deleted | node -e title diff, 8 seeded checks identical | PASS | logs/*-before-1.log, *-after-1.log |
| product untouched | git diff --name-only origin/mls-int-20261113...HEAD: 8 Owned scripts + reports/signin-checks-start-a/ | PASS | REPORT |

BITE-THROWAWAY search: no bite run.
BITE-THROWAWAY lines in scripts/: 0
