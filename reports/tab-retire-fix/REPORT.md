# tab-retire-fix report

Goal: make `check:tab-retire` green again on c929d682 by re-pinning the stale test to the #344 contract.

`check:tab-retire` passes: 12 ok, 0 FAIL. `check:band-mine-link` still passes: 24 ok, 0 FAIL. No app code changed.

## What was wrong

#344 changed `src/shared-setlists.ts` to `editable = setlist.canEdit === true`. The Worker sets `canEdit` for the sharer and the band creator (`mayChangeSetlist` in `worker/room-library.ts`). Pat shared Porch Set, so Pat gets Edit on it. The check still asserted the old rule.

The untouched base failed the 7 cases in the diagnosis. The first stopped at `Porch Set offers no Edit`, before it renamed Legacy Set. The other 6 timed out waiting for rows that the rename leads to.

## What changed in `scripts/check-tab-retire.ts`

- Porch Set must now offer Edit.
- Mo Set, shared by Mo in Mo's own band, must still offer Pat no Edit.
- The case is now named "Edit follows canEdit: on both of the sharer's rows, not on another player's". The header comment says the same.
- No case, timeout, retry, or skip changed. The later cases are untouched, and all of them ran and passed.

## Notes for the reviewer

- The brief says tab-retire-run1.log and tab-retire-run2.log sit beside it. They were not in the brief, report, state, or run folders I listed. I compared the local failures with the brief's text, not with those logs.
- The build ran before the edit. It compiles `src/` only, and `src/` did not change.
- Each check ran on Windows with Edge or Chrome. The full `npm run verify` was not run, as briefed. Linux Deep verify is still the gate.
- One principle shaped the edit. Test Behavior, Not Implementation: the case keeps one row that offers Edit beside one that does not, so it fails if Edit shows everywhere or nowhere.

## HANDOFF

GOAL: Make check:tab-retire green again on mls-int-20261113 at c929d682 (#344 band-mine-link), by re-pinning the stale test to the #344 contract.
DECIDED: Test-only re-pin in scripts/check-tab-retire.ts. Edit in a Shared with me band row follows the server's `canEdit`, so the sharer's own Porch Set offers Edit.
REJECTED: Putting `localId === null` back in app code; hiding Edit on a row the sharer may change; deleting cases; loosening timeouts, retries or skips; editing app code.
DONE MEANS: Porch Set is expected to offer Edit, Mo Set still offers Pat no Edit, every later case still runs and checks what it checked, check:tab-retire and check:band-mine-link pass. All met.
SOURCE: Deep verify runs 52471191984 and 52471212279 on c929d682.
NEEDS TERRY: nothing.

## EVIDENCE

| Objective | Proof | Result | Log path |
| --- | --- | --- | --- |
| Same 7 failures on the base | `npm run check:tab-retire` at c929d682 | exit 1, 5 ok, 7 FAIL, as diagnosed | reports/tab-retire-fix/logs/tab-retire-before.log |
| Sharer gets Edit on Porch Set and Legacy Set, none on Mo Set | case "Edit follows canEdit: ..." | ok | reports/tab-retire-fix/logs/tab-retire-after.log |
| Rename, refused save, Try again, screens, late save, account switch | `npm run check:tab-retire` on this branch | exit 0, 12 ok, 0 FAIL | reports/tab-retire-fix/logs/tab-retire-after.log |
| band-mine-link still passes | `npm run check:band-mine-link` on this branch | exit 0, 24 ok, 0 FAIL | reports/tab-retire-fix/logs/band-mine-link-after.log |
| Build | `npm run build` | exit 0 | reports/tab-retire-fix/logs/build.log |

pstack loaded in this session: yes (poteto-mode 0.15.46, bug-fix playbook).
