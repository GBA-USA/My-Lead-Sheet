# Report: int-head-audit-0a97f3d

The review is done and the verdict is **FAIL**, on one P1. The full findings are in
`reports/int-head-deep-review-0a97f3d/VERIFY.md`.

**The P1 (#311):** a member who joins the band while a gig is live has no way to tap through to "Ask to join tonight's
lineup". The ask works, but nothing in the app links that member to the page it is on. The PR's check missed it because it
opens that page by address.

There are no P0 or P2 findings. Eight smaller notes are in VERIFY.md.

## Needs the operator

- #311 needs a follow-up fix: show the ask, or a link to it, on the live strip and the Gigs card.
- #300 leaves an admin with no tap route to Plan a gig. Its brief ordered that, so it is not counted as a defect.
- #309's brief made a review of 40 screenshots a gate before merge. Whether that happened is unknown.

## Departures from the brief

- `pstack:poteto-mode` was not loaded. The Skill tool refused it in the first session, and it was not on the skill list of
  the later ones. The work went on without it.
- The full `npm run verify` was not run, as CLAUDE.md says for Windows.
- `package.json` has no lint script, so there was no lint to run.

Only report files are committed. Nothing was pushed, merged or deployed.
