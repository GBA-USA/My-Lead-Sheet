# REPORT: PR #183 eff-ci-pages-reuse quick fix round (verify at ff0201d, fix b9773bb)

Goal: the Deep verify reuse off switch (REUSE_POST_MERGE) and the compared commit can no longer be unwired from deep-verify.yml while check:deep-verify-reuse stays green.

## HANDOFF
GOAL: close verify P2-1 at ff0201d (the compare step's env wiring had no check).
DECIDED: test-only fix. Case 9 of scripts/check-deep-verify-reuse.ts reads the helper's own main() and asserts the compare step passes every env.NAME it reads (other than GITHUB_*), REUSE_POST_MERGE is exactly ${{ vars.REUSE_POST_MERGE }}, and TESTED_SHA and the reuse checkout ref equal the build checkout ref. 27 lines added, none removed.
REJECTED: a hand-kept env list in the check (goes stale when the helper gains a var).
Ruled out: a product change. The workflow and helper are byte-identical to ff0201d, so the ff0201d live API runs still stand.
DONE MEANS: V1, V2, V3, V7 green on the old check and red on the new; check:deep-verify-reuse and build exit 0 at b9773bb.
Branch cook/eff-ci-pages-reuse, fix commit b9773bb. This paperwork commit was added by the CoS (the fix cook left REPORT.md and FIX-PROOF.txt uncommitted; verify P2-2 at b9773bb).

## Exact failing items
- P2-1 (ff0201d) CLASS=other: FIXED in b9773bb. The re-check at b9773bb also marks it FIXED (V1-V6, V8, H1, H2 killed; cooks/reports/pr183-verify-deep-b9773bb/mutate.log).
- P2-1 (b9773bb) CLASS=paperwork: EC-76 appended to cooks/EDGE-CASES.md by the CoS; the row is also in reports/eff-ci-pages-reuse/EDGE-CASES-row.md.
- P2-2 (b9773bb) CLASS=paperwork: this file and FIX-PROOF.txt are now committed.
- P3 V7 at b9773bb (deleting GH_TOKEN on the compare step stays green): fails safe (lookup error, every shard runs). Left as a nit.
- P3 check-ci-deep.ts:11 pin move: still needs an owner ruling.

## Not done, and why
- No full npm run verify (the brief asked for named checks only).
