/pstack:poteto-mode

## HANDOFF
GOAL: Every check that plans, edits or starts a gig on a fixed 2026 date keeps working on any run day, including after that date has passed, by computing its gig dates from the run day. Tests only; no product change.
DECIDED: Tests-only writer (Neon). Add one small helper (for example `todayPlus(n)` returning `YYYY-MM-DD` from the run day in the phone's local day, plus a matching display form) in a scripts helper file, and replace each fixed gig date in the owned checks with a date relative to the run day that keeps the same meaning (a future gig stays the same number of days ahead of the run day; a past gig stays behind it). Dates that are deliberately fixed because the check pins a pure function to a fixed "today" argument (for example check-gig-date-window.ts:147 and :227, which pass 2026-12-14 as today) stay fixed. Each case keeps its title, its asserts and its meaning.
REJECTED: any product change; skipping, deleting or renaming a case; loosening an assert; changing a check's clock stub unless the date depends on it.
Ruled out: refusing past dates (cook gig-past-dates, after this one); gig display changes.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: prebatch review 2026-12-16 1:48 PM ET (J4 FAIL: about 20 checks plan gigs on fixed 2026 dates); reports/gig-date-window/REPORT.md:4 (the earlier cook rejected refusing past dates for this reason and asked for a separate check-date cook first).
NEEDS TERRY: none.
Context budget: 200K.
Changes: none in the product. Check files and one new scripts helper only.

## Owned files
scripts/check-gig-plan.ts, scripts/check-gig-plan-record.ts, scripts/check-gig-songs.ts, scripts/check-fanout.ts, scripts/check-e2e-walks.ts, scripts/check-gig-date-window.ts (only dates that are not pinned to a fixed today argument), one new scripts helper file. First step: `grep -nE "20(25|26|27)-[0-9]{2}-[0-9]{2}" scripts/check-*.ts` and list in REPORT every gig date found, marked moved or kept-fixed with the reason.

## Required test cases
- Each owned check is green on the start head before the change and after, 3 runs, same case count (table in REPORT).
- Proof the dates move: run each owned check once with the clock moved forward past every old fixed date (for example a date shim to 2027-03-01) on the old code and on the new code; old code red or changed where a date passed, new code green. If a clock shim is not possible for a check, say so and show the computed dates in REPORT.
- check-gig-date-window pure cases with a fixed today argument unchanged (diff shows no change there).
### Tests the reviewer will expect
- No case skipped, renamed or deleted: `git diff` plus a grep of case titles before and after.
- A check red on this laptop that is also red on an untouched origin/mls-int-20261113 tree: show the base run and mark it UNPROVEN for CI.
- UI widths, light and dark: does not apply, no screen changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| fixed gig dates found and classified | REPORT list from the grep |
| moved dates follow the run day | the forward-clock runs, old vs new |
| each owned check still green, same case count | `q -l <check> -- npm run check:<name>` x3 each; counts table |
| product untouched | `git diff --name-only origin/mls-int-20261113...HEAD` lists only scripts/ and reports/ |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/gig-dates-relative worktree off origin/mls-int-20261113. Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Commit nothing to product files. Never remove, skip or loosen an existing check; re-pin only a date literal your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/gig-dates-relative/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/gig-dates-relative/EDGE-CASES-row.md.
