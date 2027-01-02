/pstack:poteto-mode

## HANDOFF
GOAL: A band cannot plan a gig on a day that has already passed, gig dates show their year when it is not this year, and two reported gig-flow bugs are reproduced before anything is changed for them.
DECIDED: UI and Worker writer (Neon). (1) The gig form and the Worker refuse a date before today in the band's day (worker/room-gig.ts:468-477 today lets "a past day inside that still plans" through with a warning): refusal `gig-date-past` 400; the form disables past days and says "Pick today or a later day." Today stays allowed. Editing an existing past gig's other fields still works. (2) Gig dates outside the current year show the year (next-gig-card.tsx:81 and the gig lists). (3) Reproduce first, fix only if real: "live gig resets to Hold to start after refresh or sign-out mid-gig" (V4-21) and "a gig shows 0 songs" (V4-7). Write a failing check for each one you reproduce; if you cannot reproduce one, write that in REPORT with the steps tried and change nothing for it.
REJECTED: deleting past gigs; changing how ended gigs are listed; a server time zone other than the band's day rule already in room-gig.ts.
Ruled out: guest pass end rules (guest chain); sign-in flips (signin-flip-bands, merged before this).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-14, V4-21, V4-7 at 5107f3c; Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.
Context budget: 200K.
Changes: new refusal `gig-date-past`; past days disabled in the gig date picker; year shown on non-current-year dates.

## Owned files
worker/room-gig.ts, worker/refused.ts, src/gig-plan.tsx, src/gig-plan-model.ts, src/next-gig-card.tsx, src/gig-view.tsx (year only), src/gig-live.tsx and src/gig-state.ts only for a reproduced V4-21 fix, new scripts/check-gig-past-dates.ts, package.json (one line).

## Required test cases
- POST a gig dated yesterday: `gig-date-past`; today and tomorrow: accepted (around midnight in the band's day too).
- Edit an existing past gig's name: still saves.
- A gig next January shows "Jan 8, 2027"; one this year shows no year.
- The form at 360/390/768/1024/1280 px, light and dark: past days disabled, message on one line at 360 px.
- V4-21 and V4-7: a reproduction case each, or REPORT says not reproduced.
### Tests the reviewer will expect
- Timing bounds at the day edge with a fixed clock; a seeded loop of 500 random dates against the rule.
- Also run: build, check:gig-plan, check:gig-date-window, check:gig-date-display, check:gig, check:gig-check-in, check:gig-songs, check:ux-gig-view.
- Bite proof: remove the server refusal and show the yesterday case red.

## Evidence checklist
| Objective | One proof |
|---|---|
| past days refused on the server | check:gig-past-dates "yesterday refused" |
| past days disabled in the form | check:gig-past-dates "form" at five widths |
| year shown when needed | check:gig-past-dates "year" |
| V4-21 and V4-7 settled | check:gig-past-dates "live reset" / "zero songs", or REPORT not-reproduced note |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/gig-past-dates worktree off origin/mls-int-20261113, after gig-dates-relative (J4a, a tests-only cook that makes the checks fixed 2026 gig dates relative to the run day), signin-guest-identity and signin-flip-bands have merged. Not yet re-scoped: the prebatch review of Dec 16 2026 1:48 PM ET failed this brief (a server past-date refusal turns unowned checks red; no band day rule exists; the next-gig card already shows the year). Held in batch signin-batch-20261216-rescope until rewritten. Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Parameterized SQL only; a new column or table is added only when missing, no row rewritten, down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Never remove, skip or loosen an existing check; re-pin only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/gig-past-dates/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/gig-past-dates/EDGE-CASES-row.md.
