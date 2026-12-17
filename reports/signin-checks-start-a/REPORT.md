## HANDOFF
GOAL: Ten checks that open the app and never sign in start as a phone that signed in before, so the wall will not replace the screen they test. Tests only.
DECIDED: written by Claude Duet as a task inside Claude Duet (Terry, card t1997s9065, Dec 16 9:30 PM ET); the laptop Opus review and the Claude Code Opus merge call stay as usual. Each check calls `returningPhone(site)` from `scripts/app-page.ts` (cook signin-checks-helpers) once, before its first load. A check that turns out to open no app screen at all is left unchanged and listed in REPORT with the reason.
REJECTED: any product change; a second copy of the seeding code in a check (import the helper); skipping or deleting a case; changing what a case asserts beyond the three known differences below.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md sections 2.2 to 2.4; brief docs/cooks/signin-checks-start-a.md at bee6540.
NEEDS TERRY: none for the code. See "Delivery" for the branch/PR.

## Result: STOPPED on REPIN-NEEDED (8 of 10 seeded, after-2/after-3 not run)

REPIN-NEEDED check-bar.ts:297 returning phone: "opening More closes the song menu" sees 0 menus open, and :171 openChooser finds no `[role=dialog] button "Learn this song"` after tapping the caret. Red on after-1 and on its one rerun; green on before-1. Not one of the three plan 2.3 differences named in Rule flips, so not changed.
REPIN-NEEDED check-delete-tap-through.ts:202 (same wait at :273) returning phone: after the Delete confirm, "a My Songs row under the finger did not come within 5000 ms" at all four screen/theme pairs (8 FAILs, 4 cascade from the first). Red on after-1 and its rerun; green on before-1. Likely the My Songs row layout moving for a seeded phone ("+ Add a song" in place of the sign-in line), but that is a guess, not proven; the pin is a position, not one wait line, so left for a repin.

Both files were put back to 7d0148b (unchanged in this branch); their logs are kept.

Process note (honest): the brief says stop at the first red. My run loop finished pass 1 over all 10 checks before I read the bar result, so the 8 checks after bar were seeded and run after the stop point. All 8 were green before and after with identical case titles. They are kept in this branch for review; drop them if the stop rule should have held them back. after-2 and after-3 were not run for any check because of the stop.

Done: heard, learn-file, learned, offline, privacy, scroll-sync, settle, sheet-double-tap (before-1 + after-1 only).
Left / REPIN-NEEDED: bar, delete-tap-through.
Not done for any check: after-2, after-3, bite proof run.

## Moved checks
| Check | Call placed | First screen | Wait/assert changed |
|---|---|---|---|
| heard | :269, right after openSite | My Songs (`#/songs`) then a song | none |
| learn-file | :85 | My Songs then song sheet | none |
| learned | :91 | My Songs then song sheet | none |
| offline | :87 (`chrome`) | app at / offline; code link still shows the sign-in sheet (green, as the brief expected) | none |
| privacy | :156, first line inside try | My Songs privacy link | none |
| scroll-sync | :95, first line inside try | Setlists (`#/setlists`) | none |
| settle | :55, first line inside try before run(site) | My Songs | none |
| sheet-double-tap | :52, first line inside try | My Songs then song 9001 | none |

Rule flips: none. No assertion changed.

## Counts (cases = ok + FAIL lines; offline/privacy print one pass line)
| Check | before-1 | after-1 | after-1 rerun | after-2 | after-3 |
|---|---|---|---|---|---|
| bar | 45 ok, exit 0 | 38 ok + 2 FAIL, exit 1 | 38 ok + 2 FAIL, exit 1 | not run | not run |
| delete-tap-through | 40 ok, exit 0 | 32 ok + 8 FAIL, exit 1 | 32 ok + 8 FAIL, exit 1 | not run | not run |
| heard | 31, exit 0 | 31, exit 0 | | not run | not run |
| learn-file | 18, exit 0 | 18, exit 0 | | not run | not run |
| learned | 56, exit 0 | 56, exit 0 | | not run | not run |
| offline | 1 pass line, exit 0 | 1 pass line, exit 0 | | not run | not run |
| privacy | 1 pass line, exit 0 | 1 pass line, exit 0 | | not run | not run |
| scroll-sync | 30, exit 0 | 30, exit 0 | | not run | not run |
| settle | 58, exit 0 | 58, exit 0 | | not run | not run |
| sheet-double-tap | 28, exit 0 | 28, exit 0 | | not run | not run |

Runs used `npm run check:<name> > logs/<name>-<tag>.log 2>&1` in bash (no `q`). Case titles per run are in `logs/<name>-<tag>.cases.txt`, made by a `node -e` filter of the log (`^ok|not ok|FAIL`, trailing measured detail in parentheses stripped). before-1 and after-1 title lists are identical for all 8 green checks. (bar's case total in its before-1/after-1 cases files was first counted without FAIL lines; the log is the source.)

## grep of returningPhone( per seeded file
```
scripts/check-heard.ts:269:await returningPhone(site);
scripts/check-learn-file.ts:85:await returningPhone(site);
scripts/check-learned.ts:91:await returningPhone(site);
scripts/check-offline.ts:87:await returningPhone(chrome);
scripts/check-privacy.ts:156:  await returningPhone(site);
scripts/check-scroll-sync.ts:95:  await returningPhone(site);
scripts/check-settle.ts:55:    await returningPhone(site);
scripts/check-sheet-double-tap.ts:52:  await returningPhone(site);
```
check-bar.ts and check-delete-tap-through.ts: no call (reverted).

## Files created or edited
Edited: the 8 check files above (one import line, one call line each). Created: reports/signin-checks-start-a/REPORT.md and reports/signin-checks-start-a/logs/*. Nothing under src/, worker/, functions/; no package.json change.

## Bite
No throwaway bite edit made (stopped first).
`node -e` search of scripts/ for BITE-THROWAWAY: `BITE-THROWAWAY lines in scripts/: 0`

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| 10 checks seeded | grep above: 8 of 10 | FAIL (bar, delete-tap-through REPIN-NEEDED) | reports/signin-checks-start-a/logs/ |
| each green before and after, same case count | 8 green before-1/after-1, same counts; after-2/after-3 not run; 2 red after | FAIL | reports/signin-checks-start-a/logs/<name>-<before-1/after-1>.log, bar/delete-tap-through-after-1-rerun.log |
| no case skipped, renamed or deleted | before-1 vs after-1 title lists identical for 8 checks | PASS (for the 8) | reports/signin-checks-start-a/logs/<name>-*.cases.txt |
| product untouched | git diff --name-only origin/mls-int-20261113...HEAD: 8 check files + reports/signin-checks-start-a/ only | PASS | see commit |
| no BITE-THROWAWAY left | node -e search of scripts/: 0 lines | PASS | this report |
