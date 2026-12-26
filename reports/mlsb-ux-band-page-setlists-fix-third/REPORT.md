# band-page-setlists, third fix (PR 300)

Goal: on `#/band/<id>`, an open setlist shows the server's latest version right after a refused save, the next save works, and Save never overwrites a change made on another phone.

## What changed

- `src/shared-setlists.ts`: after a save, `latest()` puts the server's row in the open view (`setFresh`), saves the rows on the phone, and calls the new optional `onChanged`. `editBaseRev` holds the revision the editor opened on, and Save sends it. Cancel, a good save and a refusal clear it. A lost answer keeps it, so `Try again` sends the same revision.
- `src/band-setlists.tsx`: passes `onChanged` on, so the band page reads its library again.
- `scripts/check-band-page-setlists.ts`: seven new cases, R7 to R9. No existing case lost an assert. One assert message was reworded.

Setlists > Shared with me passes no `onChanged`. It gets the pinned revision and shows the server's row from the same code.

## Runs, all on the laptop

| Run | Exit | Result | Log |
|---|---|---|---|
| `check:band-page-setlists`, new cases on the 3a557ab source (tests commit `b7efe6b`) | 1 | 29 ok, 7 FAIL: R7, R8 and R9 | `logs/check-band-page-setlists-red.log` |
| `npm run build`, fixed | 0 | clean | `logs/build.log` |
| `check:band-page-setlists`, fixed | 0 | 36 of 36 ok | `logs/check-band-page-setlists.log` |
| `check:shared-setlists`, fixed | 0 | 14 of 14 ok | `logs/check-shared-setlists.log` |

The three fixed-source runs ran at the same time. `npm run verify` and the other checks were not run, per the brief. They run at the merge gate.

## Notes

- Paths: the runner's rule puts this round's REPORT.md and FIX-PROOF.txt in this folder. The fix round 4 rows exist only in `reports/band-page-setlists/REPORT.md`, so they are corrected there, with a short fix round 5 section. `reports/band-page-setlists/FIX-PROOF.txt` still holds the round 4 proof.
- Exit codes: `check:ux-band-page` and `check:e2e-walks` were not rerun. Their scripts print "passed" only on exit 0, and both logs end with it. `check:tab-retire` has no such line, so its row still says "not saved".
- From reading, not run: if the refused save's setlist was removed from the band meanwhile, the band page now returns to the list and the refusal words go with the closed view. Shared with me takes its rows from the phone store and does the same.
- No check covers the pinned revision from Shared with me itself. R9 runs the same component on the band page.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| refused save shows the latest row and the next save works | R7 at 390 and 360 px, red then green | PASS | `logs/check-band-page-setlists.log` |
| lost answer shows the landed name | R8 at 390 and 360 px, red then green | PASS | `logs/check-band-page-setlists.log` |
| no silent overwrite after a refresh behind the editor | R9 at 390 and 360 px and after a lost answer, red then green | PASS | `logs/check-band-page-setlists.log` |
| Shared with me unchanged | `check:shared-setlists` | PASS | `logs/check-shared-setlists.log` |
| nothing else broke | CI Deep verify at the merge gate | UNPROVEN | none yet |
