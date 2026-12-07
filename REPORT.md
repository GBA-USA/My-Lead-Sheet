# REPORT: eff-ci-pages-reuse self-check fix pass 1 (verify at cbb1d3f)

Goal: `npm run verify` now turns red when anyone weakens the Deep verify post-merge reuse decision or its workflow wiring.
Before this pass, nothing in the repo exercised them.

## HANDOFF
Branch cook/eff-ci-pages-reuse, not pushed (the brief says do not push). This pass is cbb1d3f..HEAD. 13e10f7 adds
check:deep-verify-reuse (test only, red on one case). 4167dfc is the helper fix. dbade42 and b20eea7 are a check
modelling fix and lint. The last commit holds FIX-PROOF.txt and this section. VERIFY.md has an uncommitted change that the
runner wrote before this pass started. It is not mine and stays uncommitted.

## Exact failing items
- P2 (deep-verify-reuse.mjs:87, no check): fixed. scripts/check-deep-verify-reuse.ts (`check:deep-verify-reuse`, about 1 s, 48 lines):
  1-6 call `decide()` with a fake GitHub API. They cover the same tree, another tree, a SHA-named marker, a wrong-name
  marker, off/log/unset/unknown, pull_request and workflow_dispatch, nine bad marker runs (failed, in progress, other
  workflow, fork, no head repository, no shards, a failed, skipped or cancelled shard), expired, own run, the
  newer-failed fallback, and three error paths. 7 runs the helper as CI runs it (env in, `GITHUB_OUTPUT` out, through its
  recorded-reply fixture) for push, a pull request, off, and a dead API. 8 replays the guard, reuse, build, shard and report
  jobs and the report steps from deep-verify.yml's real `if:` strings, including the `success()` GitHub implies in a bare
  `if:`. 9 ties the reuse job's `skip` output to the helper step, the marker name to the tree build tests, and
  `actions: read`.
  Proof: 22 of 24 mutations red (cooks/reports/eff-ci-pages-reuse/fix1/mutate.log). The finding's two mutations are both
  killed: `if (bad.length)` -> `if (false)` turns 3 lines red and `event !== "push"` -> `false` turns 3 red. M8 and W4
  survive and are equivalent (see FIX-PROOF.txt).
- P3 :76 (a run with no head_repository was accepted): fixed in 4167dfc (`from !== repo`). Case 5 "names no head
  repository" was red at 13e10f7 and is green at 4167dfc.
- P3 :108 (`found.tree === tree` can never be false): deleted in 4167dfc. The exact-name filter is now the only guard,
  and M13 (drop that filter) turns case 2 red.
- P3 check-ci-deep.ts:11 pin move: untouched in this pass. It needs an owner ruling.
- P3 no deep-summary artifact on a reuse run, and P3 reuse drops the second sample of a flaky check: intended by the
  brief, left as is.

## Cook lessons
- weakened-check: no existing check changed. check-ci-deep.ts is byte-identical to cbb1d3f, and the new check is add-only.
- paperwork: EC-74 is appended to cooks/EDGE-CASES.md, FIX-PROOF.txt has the red, green and mutation lines, and the proof
  files are in cooks/reports/eff-ci-pages-reuse/fix1.
- cap-after-build: the check and the fix were committed before the mutation runs.
- state-machine: the decision is a table of event x mode x marker-run state, and case 8 walks the job graph's bad
  transitions (a failed shard the merge missed, a failed reuse job, the guard saying no).
- stale-ui, hit-target: no UI in this change.

## Not done, and why
- No full `npm run verify` on this laptop: eight checks fail on Windows on an untouched base. The subset (build,
  check:deep-verify-reuse, check:ci-deep, check:ci-shard, check:portable, check:one-copy) passes except check:ci-deep
  case 5. That case is the CRLF pages.yml hash, and an LF checkout of b20eea7 passes it.
- check:ci-shard warns `unrecorded check:deep-verify-reuse (default 60 s)`. That is a warning, not a fail.
  scripts/ci-check-seconds.json is outside this brief's files.

---

# REPORT: PR #178 deep fix (mls-lint-watch), on top of bc40ee6

Goal: a local verify reports lint and format only for the change under test. At the base tip with local edits, that
change is the edits. The last merged PR is not part of it. Deep verify keeps its HEAD^1 report on a clean checkout.

## HANDOFF
Worktree wt-fix-deep-pr178, detached. The base is bc40ee6 (the quick fix round's commit, which never reached
`origin/cook/mls-lint-watch`; origin is still 5971aae). This round's commits are bc40ee6..HEAD: the fix 7244d0c, then
paperwork only (f1e21d4, 813706a and the proof commit holding this line). **Push bc40ee6 and every commit after it to
`cook/mls-lint-watch` before the merge gate.** Not pushed here (the brief says do not push).

## Root cause
`changedFiles()` in scripts/lint-report.mjs inferred "this is a CI checkout of the base tip" from one fact, merge base
== HEAD. A new cook worktree made at the int tip has the same topology until its first commit. The two states differ only in the
working tree: CI's is clean after `npm ci` and `npm run build` (measured on Windows here: `git status --porcelain` is empty after
`q: [build] exit=0`; node_modules and dist are gitignored. Inferred, not measured, for the Linux runner. It matters only for a
dispatch of the int head or a push with no usable `before`, since every other trigger passes a base and skips the fallback). A local cook's tree holds its edits. The fallback now also
requires a clean tree (`git status --porcelain -z --untracked-files=all` empty). The base choice has four states:

| State | Base | Case |
|---|---|---|
| HEAD ahead of the base | merge base | 1-11 |
| HEAD == base tip, clean tree (CI push without `before`, dispatch of the head) | HEAD^1 | 12b-12d, 13a, 13h |
| HEAD == base tip, any local edit (new, changed or deleted file) | merge base (= HEAD), so only the edits | 13b, 13c, 13e, 13f, 13g |
| explicit LINT_BASE (CI push) | that sha, plus local edits | 12a, 13d |

## Exact failing items
- [x] P2 CLASS=other, Deep verify on push reports a clean zero. **FIXED** in bc40ee6 (reviewer: FIXED). This round keeps it
  fixed: 12a-12d and ci-deep 7 are green after this round's change (`q: [lint-watch-green] exit=0`, `q: [ci-deep] exit=1` on case 5 only, see below).
- [x] P2 CLASS=paperwork, REPORT evidence rows UNPROVEN. **FIXED** in bc40ee6 (reviewer: FIXED). The rows are kept below, and
  cooks\reports\REPORT-mls-lint-watch.md is refreshed with this section.
- [x] P2 CLASS=other, a local verify at the base tip with uncommitted edits reports the last merged PR's files too.
  **FIXED** in 7244d0c (on bc40ee6) (`mls-lint-watch: at the base tip, report local edits, not the last merge`).
  - Tests first. New case 13 (13a-13h) was written before the fix and run on bc40ee6's script:
    `q: [lint-watch-red-bc40] exit=1`, FAIL 13b, 13c, 13e, 13f, 13g (13a, 13d, 13h are controls and pass).
  - After the fix: `q: [lint-watch-green] exit=0`, all 46 cases ok, including 12a-12d and 13a-13h.
    Rerun with the committed code (scripts/, .github, package.json and eslint.config.js equal to 813706a):
    `q: [lint-watch-head] exit=0`, all passed; `q: [ci-deep-head] exit=1`, FAIL 5 only (the CRLF case below).
  - The reviewer's own repro, rerun on a scratch worktree at `origin/mls-int-20261113` = 97fd374 with this PR's lint
    configs copied in and one badly formatted line added to src/handle.ts:
    bc40ee6 script `lint: 0 errors, 0 warnings; format: 5 files differ`, changed files (9) including PR #179's
    package.json, scripts/check-e2e-walks.ts, scripts/headless.ts, src/test-driver.ts, and the `HEAD^1 (31bd92f...)` line.
    Fixed script `lint: 0 errors, 0 warnings; format: 1 files differ`, changed files (5): the 4 copied tooling files and
    src/handle.ts, no HEAD^1 line. The junction was removed first, then the worktree. The real node_modules is still present.
  - check:ci-deep: `q: [ci-deep] exit=1`, FAIL 5 only (pages.yml hash). This is PRE-EXISTING and Windows-only (CRLF checkout):
    `git show HEAD:.github/workflows/pages.yml | sha256sum` = 1bb8e787..., equal to `PAGES_SHA256`. Not touched.

## Case 12 fixture change (weakened-check lesson, disclosed)
Adding the clean-tree gate turned 12b, 12c, 12d red (`q: [lint-watch-fix-case12-old-setup] exit=1`). Case 12's fixture was
`fixture(failing)`, which leaves an untracked `src/ugly new.ts` and a deleted `src/gone.ts` in the working tree. A CI checkout
never has either, so case 12 was asserting the dirty-tree fallback this finding calls the bug. The only change is the fixture
call: it now commits those two paths too (`fixture((dir) => [...failing(dir), "src/ugly new.ts", "src/gone.ts"])`). `want` and
the four `check(...)` lines of 12a-12d are byte-identical (`git diff bc40ee6 -- scripts/check-lint-watch.ts`). The dirty shape
case 12 used to run is now asserted with the correct answer by 13b-13g. No other case changed. check-ci-deep.ts is untouched.
Case 12 still has teeth after the fixture change: 5971aae's lint-report.mjs (no fallback at all) under the current check gives
`q: [mut-5971aae-case12] exit=1`, FAIL 12b, 12c, 12d, 13a, 13h (tool-logs 20261207-014457-166927-mut-5971aae-case12.log).
Restored with `git checkout -- scripts/lint-report.mjs`.

## Narrowed claim from bc40ee6
bc40ee6's FIX-PROOF said the script "never diffs HEAD against itself". That is now narrower by design. At the base tip with
local edits, the base is HEAD and the report covers only the edits. A tree whose only edit is a delete has nothing to lint, so
it reports zero (13g). A clean tree at the base tip still diffs HEAD^1 (12b, 13a, 13h).

## FIX-PROOF parse
The runner's `Read-FixProof` (cooks\laptop-cycle.ps1:1059) keeps the last `CHECK=`/`CLASS=`/`WHY=` line in the file. The
carried PR #165 block had three unprefixed lines (16-18), so the runner would have read `CHECK=none`, `CLASS=paperwork`.
They now carry the `  | ` prefix like the other old blocks, so only lines 1-3 (`check:lint-watch`, `other`) match.

## Mutants for the new cases
- M12 no clean-tree gate (bc40ee6's script): 13b, 13c, 13e, 13f, 13g red (the run above).
- M13 gate ignores untracked files (`--untracked-files=no`), on 7244d0c: `q: [mut-M13-no-untracked] exit=1`, FAIL 13b, 13c.
- M14 gate is `git diff --name-only --diff-filter=ACMRT HEAD` (no untracked files, no deletes), on 7244d0c:
  `q: [mut-M14-no-deletes] exit=1`, FAIL 13b, 13c, 13g. Each mutant was restored with `git checkout -- scripts/lint-report.mjs`, and the tree was clean after.

## EDGE-CASES
EC-86 was appended to cooks\EDGE-CASES.md (add-only, after EC-85): the dirty-tree-at-base-tip fallback, with check:lint-watch 13a-13h as the test.

## Cook lessons
- weakened-check: one fixture setup in case 12 changed and was disclosed above. Every assertion is byte-identical. Case 13 is add-only.
- paperwork: EC-86 is written, REPORT has every failing item answered, FIX-PROOF.txt has the red and green lines, and the reports copy is refreshed.
- cap-after-build: the fix, case 13, REPORT and FIX-PROOF are in one commit before the mutant runs.
- state-machine: the base choice is a four-state table above, with a case per state and the dirty-to-clean transition (13g then 13h).

## Not done, and why
- Only `npm run build`, `check:lint-watch` and `check:ci-deep` were run, as the brief says. No full verify.
- The quick round's "Not done" line ("a local run on a clean checkout at the int tip now reports HEAD's own change") still
  holds for a clean tree only. With any local edit it no longer does (13b-13g).
- A cook that has staged nothing new and only has gitignored files (for example .verify-logs) counts as clean and gets the
  HEAD^1 report. That is intended, because gitignored files are not the change under test.

---

# REPORT: PR #178 fix round (mls-lint-watch), fix at the commit holding this section, on top of 5971aae

Goal: Deep verify's lint step reports real ESLint and Prettier drift on every trigger, not a false clean zero on a push,
and the REPORT evidence rows the verify could not find are here.

## Exact failing items

- [x] P2 CLASS=other, Deep verify on push always reports "0 errors, 0 warnings; 0 files differ". **FIXED** in this commit.
  - `.github/workflows/deep-verify.yml`: the lint step's env gains
    `LINT_BASE: ${{ github.event_name == 'push' && github.event.before || '' }}`, so a push diffs the pushed range.
  - `scripts/lint-report.mjs`: when the merge base is HEAD itself (a dispatch of the branch head, or any run where HEAD
    is already in the base), the base becomes HEAD^1 and lint.log says so. An all-zero LINT_BASE (GitHub's `before`
    on a push that created the branch) is ignored and the default base is used.
  - Proof, tests first. New cases written before the fix and run on unfixed 5971aae:
    `q: [before-lint-watch] exit=1` with `FAIL 12b`, `FAIL 12c`, `FAIL 12d` (12a passed; it guards the CI override);
    `q: [before-ci-deep] exit=1` with `FAIL 7 ... the lint step's env LINT_BASE is ""`.
    After the fix: `q: [after-lint-watch] exit=0`, all 38 cases ok; `q: [after-ci-deep]` case 7 ok;
    `q: [after-build] exit=0`. Logs: runs\My-Lead-Sheet_mlsb-ux-mls-lint-watch-fix_20261207-010612\tool-logs\
    20261207-010737-162895-before-lint-watch.log, 20261207-010922-163266-before-ci-deep.log,
    20261207-010942-163309-after-lint-watch.log, 20261207-011139-163680-after-ci-deep.log, 20261207-011143-163722-after-build.log.
  - The reviewer's repro: `LINT_BASE=5971aae npm run --silent lint:report` printed `format: 0 files differ` before and now
    prints `lint: 0 errors, 0 warnings; format: 2 files differ`, with lint.log line `HEAD is already in 5971aae, so the base is HEAD^1 (b44e645...)`.
  - check:ci-deep exits 1 here on case 5 only (pages.yml hash). PRE-EXISTING and Windows-only (CRLF checkout):
    `git show HEAD:.github/workflows/pages.yml | sha256sum` = 1bb8e787..., the expected base hash. Not touched.
- [x] P2 CLASS=paperwork, evidence rows that live in REPORT are UNPROVEN. **FIXED**: the rows below, also copied to
  cooks\reports\REPORT-mls-lint-watch.md where the verify looked, plus edge-case row EC-85 in cooks\EDGE-CASES.md.

## Evidence rows

### Baseline count at 31bd92f, top 10 rules (measured)
Scratch worktree at 31bd92f under %TEMP% with this PR's eslint.config.js, .prettierrc.json, .prettierignore and
scripts/lint-report.mjs copied in, node_modules joined, `node scripts/lint-report.mjs --all` (52.2 s, Windows):
`lint: 456 errors, 132 warnings; format: 291 files differ`. The four copied files are in the --all scope. The worktree was removed afterwards.

| # | Rule | Count |
|---|------|-------|
| 1 | @typescript-eslint/no-unused-vars | 136 |
| 2 | @typescript-eslint/no-explicit-any | 112 |
| 3 | react-hooks/refs | 98 |
| 4 | react-refresh/only-export-components | 79 |
| 5 | react-hooks/exhaustive-deps | 53 |
| 6 | react-hooks/set-state-in-effect | 38 |
| 7 | no-useless-assignment | 16 |
| 8 | react-hooks/purity | 14 |
| 9 | react-hooks/immutability | 10 |
| 10 | no-empty | 8 |

### Measured cost (GitHub API, `gh run view --json jobs`)
- Lint step: 05:06:41Z to 05:06:42Z, about 1 s, run 47753815667 (pull_request at 5971aae, 10 changed files). Second-resolution timestamps, so "1 s" means 0 to 2 s.
- Build job before the PR: 27 s (run 47672985950, push 31bd92f) and 25 s (run 47667895932, push cf5c143).
- Build job after the PR: 26 s (run 47753815667). Within the 25 to 27 s spread of the two before runs, so no cost can be
  measured at n=1. The step's cost grows with the diff. With this fix a push lints the merged range, so a large merge costs
  more. The whole-repo --all run above took 52 s on Windows, under the step's 5-minute timeout.
- Local: the report on this branch ran in 3.1 s (the verify's measurement).

### The mutation that turns each case red
Mutants run by the PR #178 verify, one at a time on the live tree (its table, kept):
M1 lint-report exits 1 -> 1a, 3a, 4b, 6a, 6c, 6d. M2 lint row also on named-check runs -> 4f. M3 VERIFY_LINT off switch
removed -> 5a, 5b. M4 verify.sh exits 1 when lint:report fails -> 7a, 7b. M5 parse errors counted twice -> 8a.
M6 only the last 80-file chunk counted -> 11a. M7 CI step continue-on-error: false -> ci-deep 6. M8 CI step stops writing
to $GITHUB_STEP_SUMMARY -> ci-deep 6.
This round's cases, where the mutant is the unfixed code at 5971aae (run above):
M9 no HEAD^1 fallback when HEAD is in the base -> 12b, 12c. M10 all-zero LINT_BASE used as a ref -> 12d (`lint: tool error`,
`Not a valid commit name 0000...`). M11 no LINT_BASE env on the CI step -> ci-deep 7.

## Make this bug impossible
Structure: one function (`changedFiles` in scripts/lint-report.mjs) decides the base. It can no longer produce the empty
"HEAD vs HEAD" diff whatever the caller passes, so a future trigger or caller that lands on the base tip still gets a real
report. Check: check:lint-watch 12a-12d and check:ci-deep 7, red at 5971aae, green here. FIX-PROOF.txt holds the three lines.

## Cook lessons
- weakened-check: `git diff 5971aae -- scripts/check-lint-watch.ts scripts/check-ci-deep.ts` is add-only (case 12, case 7).
  No existing case changed.
- paperwork: EC-85 is in cooks\EDGE-CASES.md. The evidence rows are in this file and in cooks\reports\REPORT-mls-lint-watch.md.
- cap-after-build: code, checks and paperwork go in one commit, and the tree is clean after it.
- state-machine: the base choice has three states: HEAD ahead of base (merge base), HEAD in base (HEAD^1), base missing
  or a bad sha (tool error, or the default base for the all-zero sha). Each state has a case (1-11, 12b, 6d and 12d).

## Not done, and why
- Only `npm run build`, `check:lint-watch` and `check:ci-deep` were run, as the brief says. No full verify.
- A force push to mls-int-20261113 leaves `before` unreachable, so the step prints `lint: tool error` (watch-only, exit 0).
  Not handled, because force pushes to the integration branch do not happen.
- A local run on a clean checkout at the int tip now reports HEAD's own change (HEAD^1), where it reported nothing before.
  This is intended: it is the same false zero on the box.
- P3 nits from the verify (lint.log after a timeout, Prettier drift in this PR's own files, bash -e vs pipefail) were not
  asked for and are not touched.

HANDOFF: PR #178 fix round. Branch cook/mls-lint-watch, detached worktree wt-fix-pr178. The fix is one commit on 5971aae.
Not pushed. Next is the merge gate's full verify.

---

# REPORT: PR #165 paperwork deep fix (headless-driver)

## HANDOFF

- GOAL: Close the one verify finding at 702e06c, "P2 | CLASS=paperwork | the EDGE-CASES.md rows for this PR are still not in the file". The smallest change that does it is to append real table rows to `C:\Users\order\cooks\EDGE-CASES.md`.
- DONE: Appended EC-65 to EC-68 to `C:\Users\order\cooks\EDGE-CASES.md` as 5-column rows (id, Edge case, Where it bit, Test that must exist, Trigger). Added the repro `C:\Users\order\cooks\reports\pr165-edge-rows.sh`. It was exit 1 before the rows and is exit 0 after. Updated FIX-PROOF.txt (`CHECK=none`, `CLASS=paperwork`) and this REPORT. No `src/` or `scripts/` file changed.
- OPEN: none. Nothing pushed, merged or deployed.
- NEEDS TERRY: nothing. The CoS paste the last two rounds asked for is already done.

## Root cause

The rows were never written for three reasons.
1. Two rounds called `cooks\EDGE-CASES.md` out of reach of the path jail. That was wrong for a tests-first fix round. `cooks\pathjail-lib.ps1:129` adds `cooks\EDGE-CASES.md` to the allow list when the launcher passes the cooks folder as an add-dir, and this run had that add-dir. This round wrote the file through the normal Edit tool, and the hook did not block it (`pathjail.log` holds only the START line).
2. The rows were "for the CoS", and nothing in the cycle turns a REPORT note into a CoS paste, so the same P2 came back.
3. The "paste-ready" rows were bullets with no id and no Trigger column, but the file header asks for a Trigger in every new row. They were not paste-ready.
EC-68 records this so the next paperwork fix round reads the jail policy before deferring.

## Exact failing items

- [x] ### P2 | CLASS=paperwork | the EDGE-CASES.md rows for this PR are still not in the file
  **FIXED**. EC-65 (idle counts every chunk), EC-66 (one unprefixed `CHECK=` line), EC-67 (`import.meta.env` read in esbuild-bundled checks) and EC-68 (fix rounds deferring rows to the CoS) are now in `C:\Users\order\cooks\EDGE-CASES.md`. That file is outside the repo, so the commit for this round carries only FIX-PROOF.txt and REPORT.md.
  - Repro before (rows absent): `q: [edge-rows-before] exit=1`, 4 FAIL lines, one per row (tool-logs `20261203-091701-843242-edge-rows-before.log`).
  - After (rows appended): `q: [edge-rows-after] exit=0`, `ok   ... | EC-65` through `| EC-68` (tool-logs `20261203-091746-843298-edge-rows-after.log`). The script also fails on a duplicate EC id and on a row with fewer than 5 columns.
  - The reviewer's own grep, `grep -c -i "headless\|165" /c/Users/order/cooks/EDGE-CASES.md`, now prints 4. It printed 0 before.
  - Every cited case name was confirmed with grep before writing: `scripts/check-headless-driver.ts:705/750/768`, `scripts/check-setlist-builder.ts:2211` (B24) and `scripts/check-song-import.ts:886` (X5). The Read-FixProof location is `cooks\laptop-cycle.ps1:1021`.

## Checks

None rerun. `src/` and `scripts/` are byte-identical to 702e06c and 25e4243, where the verify found the product and tests clean. This round's only executable proof is `pr165-edge-rows.sh` above.

## Lessons (cook lessons from the brief)

- paperwork: the row is in the file, not in a note, and the repro script proves it (exit 1, then exit 0). FIX-PROOF keeps exactly one unprefixed `CHECK=` line (`grep -c '^CHECK=' FIX-PROOF.txt` = 1).
- weakened-check: no check touched.

## Principles

- Fix Root Causes: I did not reword the deferral a third time. The root was a wrong claim about the jail, so I read `pathjail-lib.ps1` and wrote the file.
- Prove It Works: the reviewer's grep and a 5-column, no-duplicate-id script run against the real file, red then green.
- Laziness Protocol: no repo code and no new in-repo check, because a repo check cannot see a host file.

---

# REPORT: PR #165 paperwork fix round 702e06c (headless-driver), superseded above

## HANDOFF

- GOAL: Address the single paperwork P2 finding from the verify of PR #165 at `25e4243ea3b461004e90bfe233d093d8a293aa92` (`no EDGE-CASES.md row for this PR`).
- DONE: Corrected the two in-repo inaccuracies in `REPORT.md` (removed the invalid `EC-76` citation and the false claim that `cooks\reports\EDGE-CASES-rows-headless-driver.md` exists on disk), answered the exact failing item with WHY NOT for the out-of-worktree `C:\Users\order\cooks\EDGE-CASES.md` edit, updated `FIX-PROOF.txt` with `CHECK=none` (`CLASS=other`, keeping prior records prefixed with `  | `), and verified `npm run build` exits 0. Product code and tests were not touched ("The product and the tests are clean. Do not touch anything else."). Changes left in the working tree on `cook/stretch-fix-02f6506c` for the harness to commit; nothing pushed, merged, or deployed.
- OPEN: `C:\Users\order\cooks\EDGE-CASES.md` and `C:\Users\order\cooks\reports\` are outside this git worktree (`C:\Users\order\cooks\wt-fix-pr165`) and outside the sandbox write boundary, so this session cannot write to `C:\Users\order\cooks\EDGE-CASES.md`.
- NEEDS TERRY: One CoS action (per the verify report: "Per REVIEW.md a paperwork-only FAIL goes to the CoS to fix with a plain push, not to a fix cook"): paste the three rows below (next after `EC-64`) into `C:\Users\order\cooks\EDGE-CASES.md` and assign their real EC IDs.

## Exact failing items

- [ ] ### P2 | CLASS=paperwork | no EDGE-CASES.md row for this PR
  **WHY NOT (out-of-worktree file blocked; in-repo `REPORT.md` citations fixed)**:
  - `C:\Users\order\cooks\EDGE-CASES.md` (last id `EC-64`) and `C:\Users\order\cooks\reports\EDGE-CASES-rows-headless-driver.md` are outside this git worktree (`C:\Users\order\cooks\wt-fix-pr165`) and outside the sandbox write boundary ("Work only here"). This session cannot edit files outside the worktree.
  - The two in-repo inaccuracies named in the finding are fixed in the prior PR #165 section of `REPORT.md` (working tree on `cook/stretch-fix-02f6506c`):
    1. Removed the non-existent EC-76 citation from the "Cases 4k and 4l stay in the permanent suite" heading (CoS assigns the real IDs after `EC-64`).
    2. Removed the false claim that an external `cooks\reports\` row file exists on disk; the three paste-ready rows live directly in `REPORT.md` below.
  - Before edit (`25e4243ea3b461004e90bfe233d093d8a293aa92`): the PR #165 section cited that missing ID on line 53 and the missing `cooks\reports\` file on lines 35 and 127. After edit: 0 remaining citations to that ID or missing row file in the PR #165 section.
  - No product or check code was touched; `npm run build` exited 0.

## EDGE-CASES rows

Superseded by the paperwork deep fix above. The three bullets that stood here are now table rows EC-65 to EC-67 in `C:\Users\order\cooks\EDGE-CASES.md`, and EC-68 adds this stall's own root cause.

---

# REPORT: PR #165 deep fix (headless-driver)

Goal: close the five findings of the 4b5dceb verify with a red-first case for each, then the smallest root fix. `idle()` must count every chunk a loader still waits on, and the tree must stop tracking the runner's install logs.

## HANDOFF

- Done. Commits on the detached worktree at 4b5dceb: da73517 (tests first), 1bdb9eb (fix), f4f24d5 (two check tightenings, below), 49a8d71 (a regression of 1bdb9eb, fixed, below), then the paperwork commit. Not pushed.
- Tree clean after the paperwork commit. `.npm-ci.out` and `.npm-ci.out.err` are untracked and gitignored, so the runner's `npm ci` no longer dirties it.
- Nothing open. The full suite is left to the merge gate, per the brief.

## Root cause

- `idle()` learned that a chunk was loading from three sources: a counter that only `lazySheet` fed, and two DOM-text guesses (`.setlist-builder-wait` and an "Opening…" status).
- The song editor chunk is a plain `import()` in src/song-editor-loader.tsx. With no sheet asked for, it renders nothing, so neither the counter nor the guesses saw it.
- The fix makes one counter the only source and has every loader feed it. `useChunkWait(waiting)` in src/lazy-sheet.tsx counts while a mounted loader waits on its script.
  - `lazySheet`'s `<Later>` calls `useChunkWait(true)` while its Suspense fallback is mounted.
  - `SongEditors` calls `useChunkWait(!Sheets && !failed)`. It counts from mount until the script comes or the couldn't-load note shows.
- The hook reads the test-build flag inside its layout effect, behind `!import.meta.env` (49a8d71). Vite folds the plain member read, so a normal build drops the effect's body and the phone runs no test code. Case 1, "live build has no driver", still finds no `__groovistTest` string in a normal build.

## Exact failing items

- [x] P1 lazy sheet `idle()`. FIXED in dd3ef4e for `lazySheet` sheets, and the residual (the song editor chunk) is FIXED in 1bdb9eb. Proof: check:headless-driver "idle waits for a lazy sheet", "idle rejects when a lazy sheet chunk never loads", "idle waits for the song editor chunk after a reload" (red at 4b5dceb, green at 1bdb9eb) and "idle rejects when the song editor chunk never loads" (red at 4b5dceb, green at 1bdb9eb).
- [x] P2 reloads in the model walk and views. FIXED in dd3ef4e. Proof: "sequences match the model" and "views", ok at 1bdb9eb.
- [x] P2 ports at 360 and 390. FIXED in dd3ef4e. Proof: "headless ports run every case at 360 and 390" ok at 1bdb9eb and f4f24d5, and check:headless-edit and check:headless-text-size exit 0 at 49a8d71 (logs below).
- [x] P2 untested mutation and hashchange caps. FIXED in dd3ef4e. Proof: "idle rejects on non-stop DOM mutations" and "route.go rejects at cap when hashchange never fires", ok at 1bdb9eb.

## Findings of the 4b5dceb verify

| # | Finding | Status | Commit | Case that proves it |
|---|---------|--------|--------|---------------------|
| 1 | `.npm-ci.out*` tracked | FIXED | 1bdb9eb (`git rm --cached`) | "the tree tracks no runner install log", red at 4b5dceb |
| 2 | `idle()` resolves before the song editor chunk | FIXED | 1bdb9eb | "idle waits for the song editor chunk after a reload", red at 4b5dceb with `{"at":224,"frames":2,"waitedMs":26.9}`, the reviewer's 2 frames. Failure pair: "idle rejects when the song editor chunk never loads", red at 4b5dceb. |
| 3 | Untested lazy tracking | FIXED by deletion plus cases | 1bdb9eb | The `lazy()` factory counter and both DOM-text guesses are deleted. The one counter left is covered by new cases for a failed chunk ("idle settles when a lazy sheet chunk fails", "idle settles when the song editor chunk fails"), for leaving while held ("idle settles on My Songs after leaving a held lazy sheet") and for the Opening note ("idle waits for the Opening the song editor note"). Mutants below. |
| 4 | 250 ms sleep in the lazy-sheet case | FIXED | da73517 | The chunk is now held for `HOLD_FRAMES = 12` page frames (`pageFrames`), then released. "headless checks hold chunks by page frames, not sleeps" scans every headless script; its regex matches 4b5dceb's line 240 (measured, `git show 4b5dceb:` piped to the same regex). |
| 5 | No EDGE-CASES row | PROPOSED (CoS action) | paperwork commit | Paste-ready rows live directly in REPORT.md below (`cooks\EDGE-CASES.md` and `cooks\reports\` are outside the worktree/path jail, so the CoS pastes them, as for EC rows from #156). |

Nits fixed on the way: the `lazySheet` doc comment sits on `lazySheet` again; `idle()` names a held chunk `chunk`, not `mutation`.
Nits not taken: P3 :83, the empty `useLayoutEffect` a normal build keeps (now in `Later` and `SongEditors`). WHY NOT: the only way to drop the hook call itself is to choose it at module load, and 1bdb9eb did that and broke every check that bundles src with esbuild (see the regression section). An empty layout effect costs nothing a player can see. Also not taken: the source-reading port case and HT messages without the width (outside the findings; "Do not touch anything else"); the merge commit's rolling-file choice (history).

## Replaced assert (weakened-check lesson)

`lazyIdle.waitedMs >= 200` after a 250 ms sleep is gone. `idleAcrossRelease` asserts something stronger for every held chunk:

- `idle()` did not resolve before the release;
- it settled after the release on the page's own clock (`settled.at > releasedAt`);
- it ran at least `HOLD_FRAMES` frames;
- the chunk's resource entry spans the release (`startTime < releasedAt < responseEnd`), so the hold was real.

The lazy-sheet case also asserts that `.setlist-builder` is not mounted while its chunk is held. In f4f24d5 that read no longer also requires the waiting note to be absent. That half was new in da73517, never in a reviewed head, and it only held while 12 frames stayed under `WAITING_SHOWN_MS = 400`. So it was a timing margin, not behavior.

f4f24d5 also tightens case 4j ("idle settles on My Songs after leaving a held lazy sheet"). After the release, it waits by page frames (at most 120) until the setlist-builder chunk's resource entry has `responseEnd > 0`, plus 2 frames. Only then does it read that no builder appeared, so the absence read can't pass before the chunk has arrived (the EC-63 class). No case was removed or loosened against any reviewed head.

## Cases 4k and 4l stay in the permanent suite (permanent-suite rule; CoS assigns EC id)

- 4k, "headless checks hold chunks by page frames, not sleeps", encodes the brief's standing rule (no `setTimeout` sleep in a headless check) for every headless file. It isn't frozen to this PR's diff.
- 4l, "the tree tracks no runner install log", checks `git ls-files -- .npm-ci.out .npm-ci.out.err` against `.gitignore:9`. The runner rewrites those logs on every `npm ci`, so a later merge that tracks them again would dirty every cook worktree. That makes it a standing repo-hygiene guard, not a one-PR freeze.

## Why a tracked FIX-PROOF read check:fanout last round

`Read-FixProof` (cooks\laptop-cycle.ps1:1022) keeps the last `CHECK=` line in FIX-PROOF.txt. The rolling file kept older rounds verbatim, and line 99 held `CHECK=check:fanout` from PR 160. So round 1's proof ran check:fanout at both heads and logged `holds=False`. This round prefixes every older line with `  | `, so the top `CHECK=check:headless-driver` is the only one that parses (`grep -cE '^\s*CHECK\s*=' FIX-PROOF.txt` gives 1). The second EDGE-CASES row proposes making that a runner guard. The runner is outside the path jail, so I did not edit it.

## Dynamic import sites in src/ (all 6)

| Site | Chunk | Counted by |
|------|-------|-----------|
| src/library-lists.tsx:228 setlist-builder | own chunk, `lazySheet` | `<Later>` |
| src/learn-sheet.tsx:10 learn-song | own chunk, `lazySheet` | `<Later>` |
| src/song-editor.tsx:32 song-import | own chunk, `lazySheet` | `<Later>` |
| src/song-editor-loader.tsx:22 song-editor | own chunk, plain `import()` | `SongEditors` `useChunkWait` (new) |
| src/controls.tsx:379 settings | none: src/App.tsx imports ./settings statically, so it is in the main script | nothing to count |
| src/main.tsx:40 test-driver | test build only | headless.ts `waitForDriverOn` waits for the driver before any call |

## Files outside the brief's Owned list

- src/lazy-sheet.tsx: the counter's home. It held the old factory counter, so the fix had to subtract there, and it is the one home of `useChunkWait`.
- src/song-editor-loader.tsx: the loader finding 2 names. One line calls the hook.

## Mutation proof

Each mutant ran on its own and was restored with `git checkout -- src`. The tree was clean after each one.

| Mutant | q exit line | Cases that went red |
|--------|-------------|---------------------|
| `SongEditors` calls `useChunkWait(false)` | `q: [mutant-songeditors] exit=1` | 3: after a reload, the Opening note, never loads |
| `Later` calls `useChunkWait(false)` | `q: [mutant-later] exit=1` | 4: idle waits for a lazy sheet, lazy chunk never loads, lazy chunk fails, views (360px) |
| `SongEditors` calls `useChunkWait(!Sheets)` (drops `!failed`) | `q: [mutant-nofailed] exit=1` | 1: "idle settles when the song editor chunk fails", with `not idle: chunk (after 10015 ms, cap 10000 ms)` |
| `Later` calls `useChunkWait(false)`, rerun at 49a8d71 (final hook shape) | `q: [mutant-later-49a8d71] exit=1` | the same 4 |

Logs are in tool-logs/: 20261203-043019-146435-mutant-songeditors.log, 20261203-043525-146562-mutant-later.log, 20261203-044705-146729-mutant-nofailed.log and 20261203-052546-148667-mutant-later-49a8d71.log. The first three ran at 1bdb9eb or f4f24d5 src. The reviewer's surviving mutant (F3) targeted code that this fix deletes.

## Checks rerun

At 49a8d71, the final code, run in sequence through q (logs in tool-logs/):

- `q: [final-build] exit=0`
- `q: [final-headless-driver] exit=0`, all passed, including case 1 "live build has no driver" (20261203-051904-148405-final-headless-driver.log)
- `q: [final-headless-edit] exit=0`
- `q: [final-headless-text-size] exit=0`
- `q: [final-one-copy] exit=0`
- `q: [final-portable] exit=0`
- `q: [final-settle] exit=0`
- `q: [envfix2-setlist-builder] exit=0`, all passed
- `q: [envfix2-song-import] exit=1`. Only "perf 2" failed (15285 ms against 5 s). It also failed at the base (below), and song-import perf is a known failure on this laptop. My diff does not touch the import path.

Baselines at 4b5dceb, the PR head, in a temp worktree under %TEMP% (removed after):

- `q: [base-setlist-builder] exit=1`, B44 FAIL.
- `q: [base-song-import] exit=1`, U12 and perf 2 FAIL (14781 ms).

check:settle at f4f24d5: `q: [rerun-settle] exit=1` on one timing cap (1449 ms against cap + 500 ms) right after a build, then `q: [rerun-settle-2] exit=0`. My diff touches no settle file, so that was load (rule 5: one rerun). It is green again at 49a8d71 (`final-settle`).

Not run: the full suite and `npm run verify` (merge gate, per the brief). No auth-family check covers these files.

## Regression found and fixed (49a8d71)

- 1bdb9eb chose `useChunkWait` once, at module load, from `import.meta.env.VITE_GROOVIST_TEST`. Vite defines `import.meta.env`. The checks that bundle src with esbuild (check:setlist-builder, check:song-import) do not, so the read threw at import time.
- Red at f4f24d5:
  - `q: [rerun-setlist-builder] exit=1`: B24 and B44, `TypeError: Cannot read properties of undefined (reading 'VITE_GROOVIST_TEST')`.
  - `q: [rerun-song-import] exit=1`: X5, X8, X13b, B6, B6c and perf 3 with the same TypeError, plus U12 and perf 2.
- 49a8d71 makes `useChunkWait` a plain hook. Its layout effect returns early on `!waiting || !import.meta.env || import.meta.env.VITE_GROOVIST_TEST !== "1"`.
- I prototyped three guard shapes against case 1's rule: no `__groovistTest` in a normal `dist`, and the counter present in the test build.
  - `import.meta.env?.VITE_GROOVIST_TEST` left the string in the normal dist. Rejected.
  - `typeof import.meta.env === "undefined" ||` folded: 0 hits in the normal dist.
  - `!import.meta.env ||` folded the same way. I took it because it is shorter.
- B44 and U12 were already red at the PR head 4b5dceb (baseline above). The inferred cause is the same unguarded effect-time read in `Later` (4b5dceb src/lazy-sheet.tsx:84). Both are green at 49a8d71. perf 2 is red at both heads.

## EDGE-CASES rows

These rows landed as EC-65 to EC-67 in `C:\Users\order\cooks\EDGE-CASES.md` in the paperwork deep fix (2026-12-03). See the top section.

## Lessons (cook lessons from the brief)

- weakened-check: no case removed or loosened. The one replaced assert (`waitedMs >= 200`) is named above with its stronger replacement.
- paperwork: the proposed EDGE-CASES rows in REPORT.md (for CoS to paste into `cooks\EDGE-CASES.md`), this REPORT section, and a FIX-PROOF that parses to this round's check.
- cap-after-build: the fix was committed (1bdb9eb) before the mutant runs.
- state-machine: the loader's states are mounted-waiting, loaded, failed, reloading and left. Each one has a case: held then released, failed, never loads, and left while held. "reloading" never releases, because the page reloads.
- test-pair: the happy case "idle waits for the song editor chunk after a reload" pairs with the failure cases "idle rejects when the song editor chunk never loads" and "idle settles when the song editor chunk fails".

## Principles

- Subtract Before You Add: deleted the `lazy()` factory counter and both DOM-text guesses before adding the one hook. They had covered nothing `<Later>` did not.
- Fix Root Causes: the root was a counter fed by only one of the loaders. The fix feeds it from every loader, with no extra DOM guess for the song page. "Fix the pattern, not the instance": the guarded read in 49a8d71 also covers `Later`, whose unguarded effect-time read at 4b5dceb:84 had already made B44 and U12 red at the PR head.
- Laziness Protocol: one 1-line call in the loader and one shared hook. No new driver API.
- Test Behavior, Not Implementation: the cases hold real chunks over CDP and assert what the player sees (the note, the couldn't-load text), plus resource timing proving the hold.
- Prove It Works: red at 4b5dceb, green at 1bdb9eb, f4f24d5 and 49a8d71, three mutants killed, and the two checks that bundle `lazy-sheet.tsx` rerun. That rerun found my own regression, which the headless check alone could not see.
- Prototype the fork (poteto-mode trigger, not a principle): three guards for the flag read were built and judged by case 1's rule (no `__groovistTest` in a normal build, counter present in the test build). `import.meta.env?.X` kept the string, so it was rejected. `typeof` and `!import.meta.env ||` both folded, and I took the shorter one.

# REPORT: PR #165 fix round (headless-driver)

## HANDOFF
GOAL: Clear the P1 and three P2 findings from the failed PR #165 check at `6518803f535c3697291fa3093210610efd14adba`: make `idle()` wait for real `lazySheet` dynamic imports from 0 ms (and test a real delayed/hung lazy chunk in case 2 and views), raise reload and kept-edit coverage in model sequences and `views` with coverage assertions, run every case in both headless ports at 360 px and 390 px, and test the `not idle: mutation` and `waitForHashChange` cap failure paths.
DONE: All 4 findings reproduced red before fixing (5 FAIL on `check:headless-driver`), then fixed across `src/lazy-sheet.tsx`, `src/test-driver.ts`, `scripts/check-headless-driver.ts`, `scripts/check-headless-edit.ts`, and `scripts/check-headless-text-size.ts`. `npm run build`, `npm run check:headless-driver`, `npm run check:headless-edit`, and `npm run check:headless-text-size` all exit 0. Changes left in the working tree on `cook/stretch-fix-51dc698c` for the harness to commit. Nothing pushed, merged, or deployed.
NEEDS TERRY: none.

## Exact failing items
- [x] ### P1 | CLASS=state-machine | src/test-driver.ts:212-219, scripts/check-headless-driver.ts:159-222 | `idle()` does not wait for a lazy sheet, and case 2 never loads one
  **FIXED** (working tree on `cook/stretch-fix-51dc698c`; proved by `check:headless-driver` cases `"idle waits for a lazy sheet"`, `"idle rejects when a lazy sheet chunk never loads"`, and `"views"`).
  - Repro before fix: updated `runLazySheetCheck` to reload `#/setlists` with service worker & cache bypassed, assert `setlist-builder-*.js` is not preloaded, hold `*setlist-builder-*.js` for 250 ms (< 400 ms `WAITING_SHOWN_MS`) via CDP `Fetch.enable`, click `+ New setlist`, and verify `idle()` does not resolve early; also added `"idle rejects when a lazy sheet chunk never loads"`. On untouched `src/`, `check:headless-driver` exited 1 with `FAIL idle waits for a lazy sheet` (resolved after 12.4 ms), `FAIL idle rejects when a lazy sheet chunk never loads`, and `FAIL views` (resolved after 30.5 ms).
  - Fix: `src/lazy-sheet.tsx` tracks active `lazy()` loads (cleaned up on resolve, reject, or unmount abort) and mounted `<Later>` Suspense fallbacks in `window.__groovistTestLazy`, strictly gated under `import.meta.env.VITE_GROOVIST_TEST === "1"` so Vite eliminates it completely from production builds (proved by Case 1 `"live build has no driver"`). `src/test-driver.ts` `isLazySheetLoading()` checks `(window.__groovistTestLazy ?? 0) > 0`.
  - After fix: `check:headless-driver` exit 0 (`ok idle waits for a lazy sheet`, `ok idle rejects when a lazy sheet chunk never loads`, `ok views`).
- [x] ### P2 | CLASS=state-machine | scripts/check-headless-driver.ts:262-338, :619-638 | The model sequences barely reload, and the `views` runs never do
  **FIXED** (working tree on `cook/stretch-fix-51dc698c`; proved by `check:headless-driver` cases `"sequences match the model"` and `"views"`).
  - Repro before fix: added coverage assertions to `runModelSequences` (`minReloads: 20, minReloadsWithDraft: 10, minTypes: 50` for main; `minReloads: 2, minReloadsWithDraft: 1, minTypes: 2` per view). On the original loop (`step % 25 === 0`, 15 steps in views), `check:headless-driver` failed with `main seed=20261201: expected >= 20 reload steps (got 5)`.
  - Fix: made `reload` a regular action in `runModelSequences` (weighted when a kept draft exists) and raised each `views` walk to 50 steps, yielding 72 reloads / 39 with kept draft in main and 5-12 reloads / 1-10 with kept draft / 4-9 types in every one of the 6 views.
  - After fix: `check:headless-driver` exit 0 (`ok sequences match the model`, `ok views`).
- [x] ### P2 | CLASS=layout-width | scripts/check-headless-edit.ts:140-173, scripts/check-headless-text-size.ts:140-152 | Most ports run at 360 only
  **FIXED** (working tree on `cook/stretch-fix-51dc698c`; proved by `check:headless-driver` case `"headless ports run every case at 360 and 390"`, `check:headless-edit`, and `check:headless-text-size`).
  - Repro before fix: added `"headless ports run every case at 360 and 390"` in `scripts/check-headless-driver.ts` asserting `check()` in both port files loops `WIDTHS = [360, 390]` and calls `setViewport(width, ...)`. Failed on head (`check-headless-edit.ts defines WIDTHS = [360, 390]`).
  - Fix: moved the `for (const width of WIDTHS)` (`WIDTHS = [360, 390]`) loop and `innerWidth === width` assertion directly into `check()` in both `scripts/check-headless-edit.ts` and `scripts/check-headless-text-size.ts`, so every case (HE1, HE2, HE4, HE5, HE6, HE13 and HT1-HT8) structurally runs at both 360 px and 390 px.
  - After fix: `check:headless-driver` exit 0, `check:headless-edit` exit 0 (6 ok), `check:headless-text-size` exit 0 (8 ok).
- [x] ### P2 | CLASS=other | src/test-driver.ts:291-293, :371-376 | Two failure paths have no test, one of them this commit's fix
  **FIXED** (working tree on `cook/stretch-fix-51dc698c`; proved by `check:headless-driver` cases `"idle rejects on non-stop DOM mutations"` and `"route.go rejects at cap when hashchange never fires"`).
  - Added both cases to `scripts/check-headless-driver.ts`: continuous rAF DOM mutations trigger `not idle: mutation` at `IDLE_CAP_MS`, and a capturing `hashchange` blocker calling `stopImmediatePropagation()` triggers `not idle: no hashchange` at `IDLE_CAP_MS`.
  - Mutation proof: temporarily mutating `src/test-driver.ts` (`waitForHashChange` cap `reject(...)` -> `resolve()` and `MutationObserver` `mutated = true` -> `mutated = false`, restored cleanly in `finally`) turned `check:headless-driver` exit 1 with exactly those 2 cases failing and all 12 other cases passing.

---

# REPORT: PR #162 deep fix (settle-checks-rest), B18 and U4 absence windows

## HANDOFF
GOAL: Clear the spec P0 (B18 open/close read with no absence window) and the standards P2 (U4 "no jump" read with no window). Make check:settle red without those windows. File the EC-63 paperwork.
DONE: f5d23a9 is test-only (5 lines in 3 check scripts). 08ba49e and 2ac9e09 add this REPORT and FIX-PROOF.txt. 29684dd is the root-cause sweep (test-only, 3 more builder windows plus 3 ABSENT phrases, see "Sweep" below), with its proof block in the commit after it. 29684dd goes past the nine failing items, and it is a separate test-only commit that can be dropped on its own. Nothing was pushed, merged or deployed. The tree is clean except the untracked .npm-ci.out files that were there at the start. I reran only check:settle, check:setlist-builder, check:song-import and npm run build, as the brief says. I did not run the full suite or npm run verify.
OPEN: cooks/EDGE-CASES.md is outside this session's write jail, and I did not try to write it.
NEEDS TERRY: one CoS action. Append the text of C:\Users\order\cooks\reports\EC-63-seen-pr162.txt to the Seen cell of EC-63 in C:\Users\order\cooks\EDGE-CASES.md. That clears paperwork items 2, 7 and 8 below.

## Failing items
- [x] 1. P0 | scripts/check-setlist-builder.ts:1514 | B18 "opening and closing builder writes 0 times" lost its absence window. **FIXED in f5d23a9**: `await sleep(100)` after that `closeBuilder()`, base's `settle(100)`. Proved by check:settle, red at 2041a84 (`check-setlist-builder.ts:1516 ... right after closeBuilder() at line 1514`) and green at f5d23a9. Also proved by the reviewer's own mutation (Close saves 70 ms late): green twice at 2041a84, and `FAIL B18 one write per drop: opening and closing builder writes 0 times (got 1)` twice at f5d23a9.
- [ ] 2. P2 | CLASS=paperwork | cooks/EDGE-CASES.md has no row for fix round a788ae8, and the B18 open/close miss goes in the same Seen cell (spec reviewer). **WHY NOT**: cooks/EDGE-CASES.md is outside this session's write jail (worktree, temp and cooks/reports only), so I did not try to write it. The paste-ready Seen text is in C:\Users\order\cooks\reports\EC-63-seen-pr162.txt. It covers a788ae8, f5d23a9 and the B18 open/close miss. CoS appends it (HANDOFF, NEEDS TERRY).
- [x] 3. P0 B18 open/close (:1514), CONFIRMED by the reviewer's mutation. **FIXED in f5d23a9**, with the same fix and proof as item 1.
- [x] 4. P0 B18 "dropping back in the same place writes 0 times" (:1529-1531). The reviewer rejected it as a P0 and kept it as a P3. **FIXED anyway in f5d23a9** with `await sleep(150)` after that `holdAndDrag()`, base's post-release 150 ms. The widened guard flags this read (`:1531 ... right after holdAndDrag() at line 1529`), so check:settle could not go green without it. Its proof is the guard red/green. It has no mutation of its own.
- [x] 5. P0 B31 keyOnHandle (:1369) and remove (:1410), REJECTED by the reviewer. **WHY NOT**: the reviewer rejected it, and the brief says to touch nothing else. The reason holds. The setItem stub throws for the library key for the whole try block, and each read first asserts the refusal words are on screen. "a refused write stores nothing" does not match ABSENT either.
- [x] 6. P2 offline reload `app.until("!window.__beforeReload", ..., 500)` (check-song-paste.ts:1585, check-song-import.ts:1324), rejected as a P2 and kept as a P3. **WHY NOT**: the reviewer kept it as a P3, and the brief says to touch nothing else. It is stricter than base's blind sleep(500). A 15 s cap is the owner's call.
- [ ] 7. P2 paperwork EDGE-CASES row, CONFIRMED (spec reviewer). **WHY NOT**: this is the same as item 2. The file is outside the write jail, so I did not try to write it. The paste text is in C:\Users\order\cooks\reports\EC-63-seen-pr162.txt.
- [ ] 8. P2 | CLASS=paperwork | EDGE-CASES.md EC-63, whose Seen cell lists PR #160 only (standards reviewer). **WHY NOT**: this is the same as item 2. The file is outside the write jail, so I did not try to write it. CoS appends C:\Users\order\cooks\reports\EC-63-seen-pr162.txt, which covers a788ae8.
- [x] 9. P2 | scripts/check-song-import.ts:1245-1251 | U4 "the list stays, with no jump to the song" read about two frames after the Save tap. **FIXED in f5d23a9**: `await sleep(200)` right after that `tapIn`, base's 200 ms. ABSENT now matches `no jump`. Proved by check:settle, red at 2041a84 (`check-song-import.ts:1251 ... right after tapIn() at line 1245`) and green at f5d23a9. Also proved by mutation M2 (the editor's done() moves location.hash to the song 180 ms late, through replaceState): the whole check:song-import is green twice at 2041a84, and the one FAIL at f5d23a9 is U4 "the list stays, with no jump to the song", twice. Measured: a 100 ms late jump is red at both heads, so on this laptop the head window was 100-180 ms, not the "about 4 CDP round trips" the reviewer estimated.

The EC-63 Seen text for items 2, 7 and 8 is the same as in the paste file:
  "PR #162 settle-checks-rest, two rounds. (1) tapAt/pressEscape ended in steady(), so B21 'adds nothing' read two frames after Back, Escape and Close. a788ae8 restores sleep(150) and B20's 250 ms. check:settle reads assert lines, 'adds nothing', 'keeps the stored name' and settle-ending helpers. Red at cc46fe3 (6 FAIL), green at a788ae8. (2) closeBuilder() and holdAndDrag() ended in steady(), so B18 'opening and closing builder writes 0 times' and 'dropping back in the same place writes 0 times' read two frames after the close and the drop. tapIn(..., selector) did the same for U4 'the list stays, with no jump to the song'. f5d23a9 restores sleep(100), sleep(150) and sleep(200). check:settle ABSENT adds 'writes 0 times' and 'no jump' (23 found). Red at 2041a84 (3 FAIL), green at f5d23a9. The reviewer's late-Close-save mutation is green at 2041a84 and red at f5d23a9. So is a 180 ms late hash. (3) A sweep of every absence-worded read after a settle-ending helper found 3 more of the same shape in check-setlist-builder.ts: 'nothing asks for sign-in' after openBuilderFor, 'no sign-in asked signed out' after holdAndDrag, and B46 'the reorder asked the network for nothing' after touchHoldDrag. 29684dd restores sleep(100), sleep(150) and sleep(150). ABSENT adds the 3 phrases (28 found). Red at 2ac9e09 (3 FAIL), green at 29684dd."

## Root cause
The first rounds swapped the sleep at the end of shared helpers (closeBuilder, holdAndDrag, tapIn) for a settle. The guard only knows which reads are absence reads from a fixed phrase list. "writes 0 times" and "no jump" were not on it, so these reads went unseen. The fix restores each window at the read site and adds both phrases. A floor of 23 catches a phrase dropped from the list later. It still cannot see an absence read worded some other way. That gap is the same one the last round named for B20.

## Sweep (root cause, third EC-63 instance), commit 29684dd
Each fix round fixed only the sites a reviewer named, and the next reviewer then found another one. So I swept the class instead of the sites. I ran check:settle once with a broad negative ABSENT in the working tree, and then restored it. That run had 136 hits, 104 of them in the 4 PR files (log tool-logs/20261202-051741-606549-sweep.log in this run's folder). By file: builder 71, song-import 17, song-paste 16, song-search 0, plus gig-corners 28, leader-drawer 2 and stage 2 outside the PR. Sessions 2-3 read the builder hits, and session 4 read the import and paste hits, all against base 7c07d57. The verdicts:
- song-import, 17 hits, 0 real. Base `tapIn` always slept 200 ms, and head keeps that when no third argument is passed (:1391, :1626, :1696). The others follow a positive `until` such as "row saved", "N songs saved" or "the B2 row's sheet" (:1416-1419, :1648/:1652, :1922-1953), are positive reads (:1614), read the question that was just drawn (:1487), or are the offline-reload P3 (:1322, item 6).
- song-paste, 16 hits, 0 real. Base `pasteBy` slept 200 ms after a positive preview `until`, and head steadies there. Every read after `pasteBy` reads that same preview or Title (:2154/:2155, :2223, :2307/:2309). For "the typed title stays" (:2287, :2332), the paste handler sets the title in the same React update that draws the preview. The rest are positive reads (:1582, :1887, :2127/:2128, :2139, :2392), reads that expect a change (:2397), or a before-tap ring read (:2478) that nothing can draw before the tap, read after a steady that waits out transitions.
- Positive reads, reads after a reload, render-state reads (no Show code, no Delete), and reads that follow a positive `until` (import :1626, :1930): clean.
- B31 refusal reads: clean, gated by the refusal words (item 5).
- Reads that expect a change (paste :2397 "no longer marked" after steady): clean. A late screen fails them, so they cannot pass falsely.
- Paste :2307 "does not ask for a title": clean, read after the Title field holds the title in the same render.
- Builder :1021 "nothing was added after a reload": clean, `sleep(150)` from a788ae8 comes first.
- Escape-during-drag reads (builder ~:690, :770, :2521-2531): left as is. Both reviewers kept them as P3, and the brief names their `steady(BUILDER_STILL, 150)` wait.
- **3 real sites, fixed in 29684dd** (each reads that a late reaction did not happen, base had a fixed window, the head had a steady, and nothing positive gates the read): builder :1585 "signed out: nothing asks for sign-in" (sleep(100), base openBuilderFor settle(100)), :2152 "no sign-in asked signed out" (sleep(150), base holdAndDrag post-release 150), :2566 B46 "the reorder asked the network for nothing" (sleep(150), base touchHoldDrag post-release 150).
ABSENT now names those three phrases. The floor goes 23 -> 28. check:settle is red at 2ac9e09's check files with exactly those 3 FAIL, and green at 29684dd. check-gig-corners.ts:974 and builder :2535 match the new phrase too. They stay green because a sleep comes before each: `sleep(500)` at gig-corners :968, and `sleep(80)` at builder :2531. Builder line numbers here are at 2ac9e09, so today :2535 is :2537 and :2566 is :2569. On HEAD e934738, check:settle passed (28 found), npm run build is exit 0 and check:song-import is exit 0 (logs in FIX-PROOF.txt). At 29684dd, npm run build is exit 0 and check:setlist-builder is exit 0. These 3 sites have no late-reaction mutation of their own. Their proof is the guard red/green. Logs are in FIX-PROOF.txt.
The guard still sees only the phrases it lists. Making it complete would need a rule for each assert, which is the B20 gap again. I left that for the owner.
Side note: the PATH JAIL hook blocked one Bash heredoc that edited only these two REPORT files, because the script's text named the EDGE-CASES path. I did not retry it that way. I made the same edits with the Edit tool on the in-jail files.

## Lessons (cook lessons from the brief)
- cap-after-build: the fix was committed (f5d23a9) before any mutation run or paperwork.
- state-machine, stale-ui, hit-target, data-shape: these don't apply. The diff touches only check scripts, with no product state, screen or stored shape.
- neon-cleanup: this is not a cleanup cook, so it doesn't apply.

## Principles
The Skill tool loaded pstack:poteto-mode for this session. I read none of its principle leaf skills, so I cite none. The approach was the smallest change the findings named, with the guard widened in the same commit so the class goes red without the windows.

# REPORT: PR #162 fix round (settle-checks-rest), spec P0 B21 absence windows

## HANDOFF
Done. Fix a788ae8 (test-only, 3 check scripts), proof and report in the next commit. Not pushed. Tree clean except the untracked .npm-ci.out files that were there at start. Reran only npm run build, check:settle, check:setlist-builder (clean and with M1) and check:song-search, as the brief says.

## Failing items
- [x] ### P0 CLASS=other: B21 lost the wait before its "adds nothing" asserts (EC-63 repeat). **FIXED in a788ae8.**
  - Repro first: I widened check:settle (`settle: no "sends nothing" assert reads right after a settle`) and ran it against cc46fe3's check files. Exit 1, 6 FAIL: check-setlist-builder.ts:1001, :1002 (after tapAt), :1008, :1009 (after pressEscape), :1015 (after tapAt), and check-song-search.ts:1302 (after steady).
  - Fix: `await sleep(150)` after each of the three B21 closes, which is base's 150 ms. B20 now waits `sleep(250)` before "keeps the stored name", which is base's 150 + 100, after the new steadies. check-song-search "Open adds nothing" gets `sleep(150)`, because the widened guard found the PR's new steady as the nearest wait before it. Base had no window after that `until` either, so the sleep only adds strength.
  - Proof: check:settle is exit 0 at a788ae8 (19 asserts found). The reviewer's M1 (Back saves 110 ms late) makes check:setlist-builder exit 1 at a788ae8, and its one FAIL is `B21 closing the picker adds nothing: Back adds nothing on screen`, the line the reviewer asked for. Clean check:setlist-builder is exit 0 (B20 ok, B21 ok). check:song-search is exit 0. npm run build is exit 0. Logs are listed in FIX-PROOF.txt.

## Make it impossible
CHECK=check:settle (CLASS=other). The guard now:
- reads `assert.x(` lines as well as `check(`;
- matches "adds nothing" and "keeps the stored name";
- treats a local `const f = async (...) => {}` whose last wait is settle-shaped as settle-shaped, through a fixpoint, so tapAt and pressEscape count;
- skips case-title lines and stops its walk-back at `await check(`.
It is red at the failed head and green at the fix (above).
It cannot see B20's shrink, because the nearest wait there was already a sleep(100). Closing that would need a minimum-window rule per assert, and the leader-drawer and stage checks already use 100 ms windows, so I fixed B20 by hand only.

## Not done, on purpose
- Reviewer P3 nits (Escape-during-drag reads near :771, :690, :2521 after `steady(BUILDER_STILL, 150)`): the brief names that wait and says touch nothing else. Left for the owner.
- EDGE-CASES row: cooks/EDGE-CASES.md is outside this session's write jail, so I did not write it. Proposed addendum to EC-63's Seen column: "PR #162 settle-checks-rest: tapAt/pressEscape ended in steady(), so B21 'adds nothing' read two frames after Back, Escape and Close (reviewer M1 passed at cc46fe3). a788ae8 restores sleep(150) and B20's 250 ms. check:settle now also reads assert lines, 'adds nothing' and 'keeps the stored name', and settle-ending helpers. Red at cc46fe3 (6 FAIL), green at a788ae8. M1 fails 'Back adds nothing on screen' at a788ae8."

## Lessons (cook lessons from the brief)
- cap-after-build: the fix was committed (a788ae8) before the proof paperwork.
- state-machine, stale-ui, hit-target, data-shape: these don't apply. The diff touches only check scripts and has no product state, screen or stored shape.
- neon-cleanup: this is not a cleanup cook, so it doesn't apply.

## Principles
I read no principle leaf skill this session, so I cite none. The approach was the smallest change: windows put back at the read sites, plus one guard widening in the PR's own check.

# REPORT: PR 154 deep fix, dead metronome CSS (standards P2)

## HANDOFF
GOAL: Clear the one standards FAIL on PR #154 at 22e3ae6. The finding is dead CSS left in src/styles.css after the metronome pad JSX was deleted. A check case fails before the fix and passes after.
DONE: f429168 adds case S1 to check:metronome-icon and deletes the dead rules. Docs commits 31f56e4 and 1fbcc19 hold this REPORT and FIX-PROOF.txt, and a third commit from fresh session 1 adds its re-proof. Nothing was pushed, merged or deployed.
NEEDS TERRY: none.

## The failing item

- [x] P2 | CLASS=other | src/styles.css:1646 | dead `.metro-pad`, `.metro-name`, `.metro-status`, `.metro-lamp`, `@keyframes metro-blink` (and its reduced-motion block), `.metro-step`.
  **FIXED in f429168.** Proved by `check:metronome-icon` case S1. Red at 22e3ae6: `q: [s1-red] exit=1`, naming the six dead classes and `--metro-bpm`. Green at f429168: `q: [s1-green] exit=0`, then the full check, `q: [metronome-icon] exit=0` (26 ok, 0 FAIL). The exact lines and logs are in FIX-PROOF.txt.

## Root cause

The icon change removed every JSX user of the old pad but left its stylesheet rules in place. No check ties a CSS rule to a user, so nothing noticed. S1 is that tie for the metronome family. It is a pure scan over the src CSS and the src code. It flags a class nobody names, a keyframes nobody plays, and a custom property that is set and never read, or read and never set.

## What was deleted, and two items beyond the reviewer's list

- The reviewer's list: `.metro-pad` (two rules), `.metro-name`, `.metro-status`, `.metro-lamp` (two rules), `@keyframes metro-blink` and its `prefers-reduced-motion` block, `.metro-step` and `.metro-step:disabled`.
- `.metro-stop`. It sat in the same grouped selector as `.metro-step` and had its own rule. The reviewer listed it as P3 PRE-EXISTING, and `git grep` at origin/mls-int-20261113 finds no user in src either. I deleted it because S1 cannot pass with a family member left dead, and an allowlist for one dead rule would be worse than deleting it.
- `--lamp-off`, five theme lines. Its only reader was `.metro-lamp`, so the deletion would have left it set and never read. The midway run proved S1 catches that (`q: [s1-leftovers] exit=1`, "keyframes metro-blink, property --lamp-off (set, never read)"). `check:ux-theme-sweep` stays green after the removal (10 ok, 0 FAIL).
- Kept, because they are live: `.metronome-controls`, `.metro-input` (its grouped rule merged into the next `.metro-input` rule, with no overlapping property and no rule between them), `.metro-input::placeholder`, `.metro-unit` and `.metro-hint`.
- Not touched, but outside this PR's family: a whole-src scan with the same logic also finds `account-mono` and `account-codes` (src/account.css) and `chat-line-mine` (src/chat.css) with no literal user, plus `--paper-2` and `--chord-set-fill` set and never read. They may be built dynamically. They are not in this diff, so they are left for their owners.

## Checks rerun at f429168

`npm run build` exit 0. `check:metronome-icon` exit 0 (26 ok, M24 finger 540 ms, mouse 516 ms). `check:ux-metronome-sheet` exit 0 (17 ok). `check:metronome` exit 0. `check:ux-theme-sweep` exit 0 (10 ok). Each was run once, with no rerun needed.

Fresh session 1 proved it again at 1fbcc19. With the 22e3ae6 `src/styles.css` swapped in, `CASE=S1` printed `q: [s1-red-s1] exit=1`. With the file restored, the full check printed `q: [s1-green-s1] exit=0` (26 ok). Build, `check:ux-theme-sweep`, `check:metronome`, `check:ux-metronome-sheet` and `check:chords` (top rule 1, since styles.css is layout) all exited 0. In FIX-PROOF.txt the earlier block is now prefixed `  | `, as the Incoming block is, so only the top `CHECK=`/`CLASS=` pair is live.

## Lessons (cook lessons from the brief)

- test-pair: S1 carries a happy sample (a used class, keyframes and property give `[]`) and a failure sample (a planted dead class, keyframes and two properties give exactly those four). The real-tree assertion is the third part.
- state-machine: no state or transition changed. This fix deletes CSS only, and the hold and mode cases (M1 to M24, P) all stay green.

## Principles applied

- Subtract Before You Add: this fix deletes 99 lines of CSS and adds one case, with no product line added.
- Fix Root Causes: the fault is deleting JSX without deleting the CSS it used. The fix covers the whole family (metro and lamp classes, keyframes and properties), not just the reviewer's line range, so `--lamp-off`, `--metro-bpm` and `.metro-stop` went too.
- Encode Lessons in Structure: S1 is a scan, not a note, so the next dead metronome rule fails the check.
- Prove It Works: red at 22e3ae6, red midway with the leftovers, green at f429168. The full named checks were rerun on the commit.

## Process notes

- `/deslop` (cursor-team-kit) is not installed in this Claude Code session. Skipped in Claude Code: deslop. The diff was reviewed by hand.
- No subagent was used. The fix was about 100 deleted CSS lines and one static case, smaller than a subagent handoff.
- The reviewer's P3 nits (hooks.ts bang, BeatDot fallbacks, stale header comments, the hard-coded base ref) are untouched, as the brief says "do not touch anything else".

# Earlier PR 154 report: tests-only cook, long-press timing case

## HANDOFF
GOAL: Make PR #154 (p5-metronome-icon, branch cook/p5-metronome-icon, head 3c27626) carry one new check:metronome-icon case that fails if a long-press takes longer than about 1 second to open Settings, then pass a fresh Deep verify so the PR can merge into mls-int-20261113.
DECIDED: Terry Dec 1, 2026, 2:39 PM ET (card t1020s4897): tests-only cook, then a fresh Deep verify. Model claude-opus-5-5, effort high, 60-minute cap, context 140K. Work in this detached worktree at 3c27626 and commit here. The launcher plain-pushes cook/p5-metronome-icon (fast-forward, no force) and re-queues verify:154 (Opus Deep). If that verify FAILs, park PR 154 for good and tell Terry.
REJECTED: Any product-code change (src/, worker/, CSS). Weakening, skipping, renaming or loosening any existing case. Retries, wider until() timeouts or looser comparisons. Importing or copying scripts/settle.ts. Merging current int. A new PR. Force-push. Preview or Live. Touching main or Brian's repo. Editing PR #155 or #156.
Ruled out: Treating M6/M7/M15 as enough. Waiting for settle.ts. Touching files outside scripts/check-metronome-icon.ts, except a row in cooks\EDGE-CASES.md and this REPORT.
DONE MEANS: (1) a new named case records press start and the moment dialog.settings-panel appears and asserts the gap is under about 1000 ms; (2) a named mutation makes it FAIL and the real hold makes it PASS; (3) npm run build, check:portable and check:metronome-icon exit 0; (4) one new EDGE-CASES.md row, copied to reports\pr154-tests-hold\EDGE-CASES-rows.md; (5) this REPORT starts with the HANDOFF. No src/ or other product files in the diff.
SOURCE: scripts/check-metronome-icon.ts (M6 long press ~364, holdIcon from scripts/metronome-page.ts, HOLD_MS 600). The reviewer's finding at 3c27626 was that no case proves a long press opens Settings quickly.
NEEDS TERRY: none.

## Map (written before editing the check)

- The product hold lives in `src/hooks.ts` `useHold`. `HOLD_MS = 500` (:396). There are two ways it opens. The timer path is `onPointerDown` then `setTimeout(due, HOLD_MS)` (:482), then `due`, then `holdNow` (it waits `HOLD_LATE_MS` 250 more only after a busy spell). The lift path is `ends` (:467), which opens on a lift at or past 500 ms.
- Why the existing cases miss a slow open. M6, M7, M19 and M23 use `holdIcon`, a mouse press lifted at 600 ms (the check's `HOLD_MS`). The lift path opens there, whatever the timer does. M15 and M17 hold a finger down but wait up to 3000 ms in `until`, so a 2 s timer passes them.
- New case: **M24**, "a hold opens Settings in time". It runs a finger press (touch) and a mouse press. Each stays down, with no lift, until the panel appears, so the timer path is what gets measured.
  - Press start: a capturing `pointerdown` listener on `document`, installed in the page, records `event.timeStamp`. That is the same clock as `performance.now()` and the same stamp `useHold` keys on.
  - Appear time: a `MutationObserver` on `document` records `performance.now()` the first time `document.querySelector("dialog.settings-panel")` is non-null.
  - Cap: gap < 1000 ms (product 500 ms hold, 250 ms busy-spell wait, 250 ms render slack). Floor: gap >= 450 ms, so a press that opens at once (a tap would too) also fails.
- Named mutation: **MUT-TIMER-2000**. In `src/hooks.ts:482`, `window.setTimeout(due, HOLD_MS)` becomes `window.setTimeout(due, 2000)`. The open is then 2 s late for a held finger, while a 600 ms mouse lift still opens on time. I expect M24 red and M6/M15/M17 green, which proves the reviewer's point. It is applied only in a scratch run and reverted before commit.

## What changed

- `scripts/check-metronome-icon.ts`: one new case, **M24**, appended after M23 (hunk `@@ -788,0 +789,47 @@`, insertions only). No existing case, `until()` limit, helper or comparison changed. No file under `src/`, `worker/` or any CSS is in the diff (`git diff --stat 3c27626` lists only the check and this REPORT).
- M24 prints its two measured gaps on a `     M24 press to panel:` line, so the next verify can read the numbers without a probe.
- The mutation tool is `.verify-logs/tests-hold/mutate.mjs` (gitignored). Rerun it from the worktree root as `node .verify-logs/tests-hold/mutate.mjs` (MUT-TIMER-2000), or with `DELAY=300` or `DELAY=0`. It replaces one exact string in `src/hooks.ts`, runs the check and restores the file from memory. It printed `restored: true` all three times, and `git status --short src` was empty after each run.

## Red, then green (Edge on Windows, motion pinned as on CI)

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-p5-metronome-icon-tests-hold_20261201-144204\tool-logs\`.

| Run | Tree | Result |
|---|---|---|
| m24-real | 3c27626 + M24, `CASE=M24` | exit=0, `ok   M24` |
| mut-timer-2000 | + MUT-TIMER-2000, whole check | exit=1, `check:metronome-icon: 1 failed`, the one FAIL being `M24 ... a finger hold opened Settings 2411 ms after the press, not under 1000`. M1 to M23 and M14 are all ok, M6, M7, M15, M17, M19 and M23 included. That proves the reviewer's point and that M24 closes it. |
| mut-timer-300 | + `setTimeout(due, 300)`, `CASE=M24` | exit=1, `FAIL M24 ... a finger hold opened Settings 330 ms after the press, before 450` (the floor) |
| mut-timer-0 | + `setTimeout(due, 0)`, `CASE=M24` | exit=1, but at M24's setup tap (`tap 1: data-state reads "off"... Settings panels open: 1`), not at the floor. That is why I added the 300 ms mutation. |
| build | 3c27626 + M24 | exit=0 |
| portable | 3c27626 + M24 | exit=0, `check:portable passed` |
| metronome-icon (1) | 3c27626 + M24 | exit=1. `ok M24` (finger 806 ms, mouse 522 ms). `FAIL M4` (off in contrast 1.51:1) and `FAIL M23` (a tap through a busy page opened Settings). |
| metronome-icon (2), the rerun | same | exit=1. `ok M24` (finger 528, mouse 522). M4 and M23 ok. `FAIL M5` (tap 5 opened Settings, panels open 1). |
| metronome-icon (3) | same | **exit=0**, 25 ok, `check:metronome-icon passed`, M24 finger 531 ms and mouse 511 ms |

### The three non-M24 FAILs (rule 5)

- They are three different cases (M4, M23, M5), each red once and green in every other full run (mut-timer-2000, run 2 or 3, run 3).
- All three run before M24. Their lines are byte-identical to 3c27626, since the hunk only adds lines after M23. Measured: CPU load was 66% with no other check of mine running.
- M5 and M23 have the shape the earlier fix round logged under "Open: M12 and M23 on the laptop under motion" (below): a 40 ms CDP tap that `useHold` judges a hold because the page stalled. M4's contrast miss (1.51:1 for off in contrast) has not been seen before on this branch. It passed in the 3 other full runs, and M24 cannot reach it (inferred: M24 runs after it and changes no theme).
- I did not shop for more green runs. Every run is listed above.

### The numbers (Explain the Number)

- Gaps from 3 real-hold runs: finger 806, 528, 531 ms; mouse 522, 522, 511 ms. The cap is 1000 ms and the floor 450 ms.
- What bounds them (inferred from `src/hooks.ts` `due`): the 500 ms timer plus about 10 to 30 ms to mount the panel. 806 ms is 500 + `HOLD_LATE_MS` 250 + about 56 ms. That is the busy-spell path, taken when a frame gap of 50 ms or more was seen during the press. It came in run 1, the same run where M4 and M23 failed under load.
- Risk for the Deep verify: on a loaded Linux runner, the busy path leaves about 190 ms of slack under the 1000 ms cap. Raising the cap is outside the brief (at most about 1000).
- What else the gap could measure, and why it doesn't: `down` is the pointerdown's own `event.timeStamp`, the stamp `useHold` keys on. A CDP lag before the event reaches the page is therefore not counted, and the timer starts from the same stamp. `open` is the first DOM mutation where the panel exists, not a 50 ms poll. Both are on `performance.now()`'s clock. The assertion that both were seen rules out a null subtraction.

## DONE MEANS, one by one

1. A named case records press start and panel appearance and asserts the gap is under 1000 ms: **M24** (`down` = pointerdown timeStamp, `open` = MutationObserver on `dialog.settings-panel`, `CAP_MS = 1000`).
2. A named mutation turns it red and the real hold turns it green: MUT-TIMER-2000 gives exit=1 with only M24 failing at 2411 ms. The real hold gives exit=0 (m24-real, run 3).
3. `npm run build` exit=0, `check:portable` exit=0, `check:metronome-icon` exit=0 (run 3, after runs 1 and 2 above).
4. EC-61 is appended to `cooks\EDGE-CASES.md`, and the same row is in `cooks\reports\pr154-tests-hold\EDGE-CASES-rows.md`.
5. This REPORT starts with the HANDOFF. No src/ or product file is in the diff.

## Lessons (cook lessons from the brief)

- test-pair: the happy path is M24 green on the real hold. The failure cases are the too-slow open (cap, MUT-TIMER-2000) and the too-early open (floor, MUT-TIMER-300).
- state-machine: M24 covers both ways a hold opens. A finger and a mouse press stay down, which is the timer path. The lift path (`holdIcon` lift at 600 ms) stays with M6, M7, M19 and M23. A tap before the hold is in M24's setup.
- hit-target, layout-width, stale-ui, data-shape: no control, screen, shared state or stored shape changed. The existing phone, tablet and computer cases (M12, M19, M21) are untouched.

## Principles applied

- Test Behavior, Not Implementation. M24 asserts what a player sees, the panel appearing a set time after the press, and drives it with real CDP input. It does not read `useHold` internals, so a different timer mechanism that still opens on time stays green. Imagined edit 1 (break the behavior) is MUT-TIMER-2000 and MUT-TIMER-300, and both turn it red.
- Explain the Number. This changed the clock choice: the press's own timeStamp and a MutationObserver instead of Date.now() around CDP calls. It also added the printed gaps, and it is why the 806 ms outlier is written down with its probable path, not dropped.

## Process notes

- The path jail blocked a read-only `awk` of `cooks\EDGE-CASES.md` run with `cooks\` as cwd. I did not retry it in Bash and read the file with the Read tool instead.
- My first Write of REPORT.md replaced the tracked report from earlier rounds. I restored it in full below the separator (`git diff --numstat REPORT.md` shows 0 deletions).
- This ran on Edge for Windows (`CHROME` = msedge.exe, mute import on NODE_OPTIONS, no path shim needed since the check uses `fileURLToPath`), not on CI's Chrome for Linux.

---

# Earlier PR 154 reports (kept as they were at 3c27626)

# PR #154 focused fix: Settings closes after a menu-key open (M7, M18, M22 on Linux CI)

## HANDOFF

- GOAL: Make PR #154 (p5-metronome-icon, branch cook/p5-metronome-icon, head 2d7900f) pass check:metronome-icon M7, M18 and M22 on Linux/CI so Settings closes after a menu-key or long-press contextmenu open, then pass a fresh Deep verify and merge into mls-int-20261113.
- DECIDED: Terry Dec 1, 2026, 10:54 AM ET (card t1014s4842): one more focused fix, this scope only. claude-opus-5-5, effort high, 90-minute cap, context 140K. Work in this detached worktree at 2d7900f; commit here; the launcher plain-pushes cook/p5-metronome-icon and re-queues a fresh Deep verify. If that verify FAILs, park PR 154 for good and tell Terry.
- REJECTED: weakening, skipping, renaming or loosening any check; retries, wider timeouts or looser until() waits; new product behavior outside the Settings-close path; a new PR; force-push; Preview or Live; touching main or Brian's repo; editing PR #155; merging current int.
- Ruled out: a green Windows run as done; redoing the f80d901 pointer/click-swallow work unless comparison shows it is the cause; naming this cook -fix-deep; a fourth fix.
- DONE MEANS: (0) comparison map and cause here; (1) a case red on this head, green after; (2) build, check:portable, check:metronome-icon exit 0, three runs if possible; (3) one EDGE-CASES row; (4) this report.
- SOURCE: CI run 46598341398 at 2d7900f, scripts/check-metronome-icon.ts closePanel().
- NEEDS TERRY: none (but see "Premise" below: the cause is in the check, not the product).

## Map (written before any change)

### What CI says

| Run | Head | Deep verify | check:metronome-icon |
|---|---|---|---|
| 46564648407 | 844d1fb (PR tip before the int merge) | success | green |
| 46592988722 | 5c98758 (merge of 844d1fb + int 4bd95af, #152 drawer in) | success | `check:metronome-icon 0 98s 1` (green, first attempt) |
| 46598341398 | 2d7900f (5c98758 + f80d901) | failure | `1 281s 2`: M7, M18, M22 "timed out waiting for Settings to close over the song at #/settings/song/801", same 3 on the retry |

So the #152 merge is not the cause: the merge head 5c98758 already holds src/stage-bar.tsx and src/stage.css and passed
check:metronome-icon on Linux. The break arrives with f80d901 (5c98758..2d7900f).

### Files per range

- 844d1fb..5c98758 (the int merge): FIX-PROOF.txt, REPORT.md, VERIFY.md, package.json, scripts/check-leader-drawer.ts,
  scripts/check-setlist-builder.ts, src/band-setlist-view.tsx, src/library-lists.tsx, src/setlist-builder-model.ts,
  src/setlist-builder.css, src/setlist-builder.tsx, src/setlist-runtime-total.tsx, src/stage-bar.tsx, src/stage.css.
  Nothing on the Settings open or close path (settings.tsx, settings.css, controls.tsx, hooks.ts unchanged).
- 5c98758..2d7900f (f80d901): src/hooks.ts (useHold judges a press by its event times, swallow per pointer id),
  src/metronome-view.tsx (one comment), scripts/check-metronome-icon.ts, scripts/check-gig-check-in.ts, scripts/chrome.ts
  (EPERM-tolerant profile cleanup).

### How the menu key opens Settings

M7, M18 and M22 send the menu key as `icon.dispatchEvent(new MouseEvent("contextmenu"))`. `useHold.onContextMenu`
(src/hooks.ts) prevents the browser menu and calls `fire()`; with no press down it adds nothing to `swallow` and calls
`onHold`, which is `openSettings(METRONOME_GROUP)` (src/controls.tsx:372). Settings mounts `dialog.settings-panel`
(src/settings.tsx:204) and scrolls its Metronome group under the sticky header.

### How Close is meant to close it

Close is the header's `button[aria-label=Close]` with `onClick={closeSettings}` (src/settings.tsx:207). closeSettings
puts the song back in the address, the panel unmounts, and the song's metronome icon is back. Nothing in useHold
touches that button: its handlers sit on the icon only.

### What breaks it

`.settings-panel` slides in over 220 ms from `translateX(100%)` (src/settings.css:233, :263); `prefers-reduced-motion:
reduce` turns that off (src/settings.css:474). Linux CI Chrome runs with motion; laptop Edge reports reduced motion.

f80d901 changed the check, not only the hook. Before it, M7 and M18 slept 300 ms after the menu key, then asserted
Settings and tapped Close: by then the 220 ms slide was over. f80d901 replaced each `sleep(300)` with a 50 ms poll
`until(SETTINGS_AT_METRONOME)` and added M22's menu-key part the same way, so `closePanel()` now measures Close's
rect within a frame or two of the panel mounting, while it is still sliding in from the right. `touch()` reads
`getBoundingClientRect()` once and taps that point one CDP round trip later. The panel has moved left meanwhile, so the
tap lands to the right of Close (at 360 px it can land off the panel's button entirely). Close never gets a click, the
address stays `#/settings/song/801`, and the until() times out. On Windows the slide never runs, so the stale point is
the real point and the cases pass. That is why three Windows runs at f80d901 were green and CI is red every time.

## Premise

The handoff's premise was "the #152 merge broke the product's Close path". CI history refutes it (5c98758 green).
The product's Close path is unchanged and works; the check taps a moving target. The fix is in the check's tap helper,
and the proof is a check that runs with CI's motion on the laptop too.

The premise was tested directly before any fix: with motion pinned, removing `.settings-panel`'s slide (scratch
mutation, reverted) turns M7, M18 and M22 green on this head. The slide alone decides them.

## Fix

Two commits on 2d7900f, check-only. No product file changed (`git diff 2d7900f -- src` is empty).

1. 3be7285, test first. `scripts/check-metronome-icon.ts` pins `prefers-reduced-motion: no-preference` (`MOTION`)
   on all three sites and restores it after M12's reduced-motion probe, so the laptop runs what Linux CI runs.
2. c09c931, the fix. `touch()` waits for finite running animations on the target or its ancestors to finish, then
   scrolls it into view, measures, and taps. closePanel()'s until(), its 8 s limit and every assertion are unchanged.
   No retry was added. The wait is the slide itself (220 ms); an infinite animation (the beat dot) is never awaited.

Why the check, not the product. The product's Close path is unchanged since 5c98758, which passed on CI. The slide is
the shipped design (06cc00a "Settings slides in as a panel"). Removing it would be new product behavior the handoff
rejects. A person aims at where Close is, so a tap measured one frame into a slide is not a thing a player does.

## Red, then green (all logs in runs/...fix-focused_20261201-110419/tool-logs)

| Run | Tree | Result |
|---|---|---|
| red-motion | 2d7900f + 3be7285 | exit=1, `FAIL M7`, `FAIL M18`, `FAIL M22`, each "timed out waiting for Settings to close over the song at #/settings/song/801" (CI's text) |
| mut-noslide | 3be7285 + `.settings-panel { animation: none }` | exit=0, M7 M18 M22 ok (premise test, reverted) |
| green-1 | c09c931 | exit=1, M7 M18 M22 ok; `FAIL M23` "a tap through a busy page: data-state reads off, not sound (Settings panels open: 1)" |
| green-2 | c09c931 | exit=1, M7 M18 M22 ok; `FAIL M12` "1280 px tap 2: data-state reads sound, not dot (Settings panels open: 1)" |
| green-3, green-4, green-5 | c09c931 | exit=0, 24 ok each, three in a row |
| mut-close-dead | c09c931 + Close's onClick removed | exit=1, FAIL M6 M7 M15 M17 M18 M19 M22 M23 (the fixed tap still guards Close) |
| build, build3 | c09c931 | exit=0 |
| portable | c09c931 | exit=0 |

## Open: M12 and M23 on the laptop under motion

Runs green-1 and green-2 each failed one case where a 40 ms CDP touch tap on the icon opened Settings instead of
stepping. That is `useHold`'s busy-page judgment from f80d901 (src/hooks.ts `due`, `BUSY_GAP_MS`). Those taps go
through `tapIcon` in scripts/metronome-page.ts, not the `touch()` this fix changed, so the motion pin is the only
change of mine that reaches them.
Each case passed in the other five motion runs on this machine, and CI passed both in both attempts at 2d7900f (with
motion). The handoff rules out reworking the f80d901 hold timing, so I left it alone. If the fresh Deep verify fails
M12 or M23, that is this, not the close path: a press delivered late enough that the hook's 500 ms timer fires with
no frame gap it can see.

## Lessons

- test-pair: the happy path is M7/M18/M22 green; the failure case is mut-close-dead (a dead Close fails 8 cases).
- state-machine: the bad transition here is a tap during the panel's entrance; M18 also runs open, Close, reopen.
- layout-width, hit-target, stale-ui, data-shape: no screen, control, shared state or stored shape changed.

## Principles

- Attack the Premise: the handoff assumed the #152 merge broke Close. CI history (5c98758 green) and the no-slide
  mutation tested it before any fix, which moved the fix from the stage bar to the check's tap helper.
- Fix Root Causes: reproduce first (motion pinned), and fix the pattern. `touch()` serves every Close in the check,
  so one helper change covers M7, M18, M22 and the other closePanel/closeSheet callers.

## EDGE-CASES

EC-60 appended to cooks\EDGE-CASES.md and copied to cooks\reports\pr154-focused-fix\EDGE-CASES-rows.md.

---

# Merged from origin/mls-int-20261113 (route-metro-polish and leader-drawer reports, kept as written)

## HANDOFF
GOAL: Check scripts wait for the screen to settle (element on screen, box stable, animations finished) through one shared helper instead of fixed sleeps, so a tap never lands on a panel that is still sliding; first adopted in check:stage, check:leader-drawer and check:gig-corners. DONE on cook/settle-checks (PR #160) at the fix(settle-checks-third) commit on top of e0d58b3. Not pushed; the launcher plain-pushes and re-queues a deep verify.
DECIDED: Terry t1017u, Dec 1 2026 12:48 PM ET ("make those changes") on CoS's plan: timing-safe checks. Model claude-opus-5-5, effort high. Base origin/mls-int-20261113. Helper in the new file `scripts/settle.ts`. `.gitattributes` union lines for the shared logs. CoS third fix (Dec 1 2026 7:10 PM ET): an absence assert keeps settle as its precondition and its old window after it, for all five windows (c5ed017 the four "sends nothing / does not unlock", this round "has not opened by itself").
REJECTED: Wider timeouts, retries, `.skip`, looser or removed asserts, fewer cases, a longer cap than the wait it replaces. Editing scripts/chrome.ts or files an open PR changes. Product code changes. Replacing a sleep that IS the behavior under test. Shortening any absence window.
Ruled out: Fixing the checks on open PRs #154, #155, #156 here. Measuring UI pins on Windows. Re-running the full Windows verify (CI is the gate).
DONE MEANS: `scripts/settle.ts` exports the helper; `scripts/check-settle.ts` proves it, failing first on a stub, and its source guard holds every absence window; `check:settle` is registered with one package.json line; check:stage, check:leader-drawer and check:gig-corners use the helper before every tap or read that follows an open, close, navigation or scroll, with no fixed sleep left there except the absence windows that follow a settle; `.gitattributes` has the four union lines; build and the named checks green; REPORT starts with this filled HANDOFF.
SOURCE: CoS audit Dec 1 2026; PR #154 commit c09c931 as a model; deep verify e0d58b3 findings (cooks/state/verify-settle-checks-pr160-findings.md); cooks/reports/pr160-verify-deep-e0d58b3/mutate.mjs.
NEEDS TERRY: none.

# REPORT: PR #160 settle-checks, third fix (2026-12-01)

Goal: the fifth absence window, "the drawer starts closed and has not opened by itself", gets its old time back after the settle, so a drawer that opens by itself 1.7 s after the lead fails again. Worktree wt-fix-third-pr160, detached at e0d58b3, one commit fix(settle-checks-third). No src/ or worker/ change. Logs in runs/My-Lead-Sheet_mlsb-ux-settle-checks-fix-third_20261201-190716/tool-logs.

## Failing items
- [x] **P0-1 CLASS=state-machine** (the "has not opened by itself" window shrank from about 1.6 s to about 0.15 s): FIXED. check-leader-drawer.ts keeps the steadies and adds `await sleep(1200)` after the `.gig-strip`/TEXT_PAIR steadies and `await sleep(400)` after `steady(SPEED_PAIR, 400)` + `steady(BAR)`, each with a one-line comment. Tests first: check:settle's guard ABSENT pattern now covers "has not opened by itself", and the guard follows both paths around a skippable `if` block (Scroll off skips the `if (scrolling)` block, so the nearest wait on that path is the `:387` steadies). Before the sleeps went back: exit=1 naming `:400` after steady() at 394 and at 387 (settle-red-guard). After: G0 exit=0; G1 (drop sleep(1200)) exit=1 at line 386; G2 (drop sleep(400)) exit=1 at line 394 (guard-mutate2, script in cooks/reports/pr160-third-fix/guard-mutate.sh). The floor rose from 9 to 10 asserts found.
- [x] Bite proof: `mutate.mjs <tree> D1700` then check:leader-drawer: exit=1, 24 FAIL, including "at 430x932 (DPR 2), Scroll off: the drawer starts closed and has not opened by itself (aria-expanded "true", body true)" and "with the drawer left closed nothing jumps" at 360/390/412 (mutD1700-fix). The reviewer measured exit 0 at e0d58b3. `mutate.mjs <tree> none` restored it, the `.orig` copy was removed, and `git status src/` is empty. drawer-1 at the restored tree is exit=0.
- [x] standards P2 dead `w.__frames`: deleted in check-leader-drawer.ts (was :191) and check-gig-corners.ts (was :228). No caller is left in either file.
- [x] P3 REPORT does not start with the HANDOFF: it does now.
- WHY NOT: P3 `value!` in check-settle.ts and P3 `.gitattributes` scope are left as they are. The brief says to leave them unless trivial, and neither changes what a check proves.

## Checks rerun (laptop Edge, one at a time, through q)
- build exit=0. check:leader-drawer exit=0 three in a row (drawer-1..3). check:gig-corners exit=0. check:stage exit=0. check:portable exit=0.
- check:settle: settle-1, settle-2 exit=0. settle-3 exit=1 on case 1 only ("at 390 px ... settings-slide after 1012 ms, cap 1000 ms"), a case and helper this round does not touch (`git diff e0d58b3 -- scripts/settle.ts` is empty). The same tree's slide takes 252-298 ms in every other run. The red-guard run showed a stall too (360 px 717 ms over 16 frames). Rerun per rule 5: settle-4, settle-5, settle-6 exit=0, three in a row. Read as a machine stall under load, not a regression.

## Self-check
- The check-file diff adds two sleeps and deletes two dead `__frames` lines. Every base `check(` line in check-leader-drawer and check-stage is still present (94/94, 99/99). check-gig-corners differs from base in one line only, the `need()` helper from an earlier round that the standards reviewer judged stricter. This round leaves it unchanged.
- check-settle.ts: the ABSENT pattern is wider, the walk is path-aware and the floor is 10. No case is removed.

## Cook lessons
- state-machine: the bad transition is the drawer opening by itself after the lead starts. D1700 is that case and fails the named line.
- test-pair: the guard has its failure cases (G1, G2 red) and its happy path (G0 green), plus floors (files >= 3, asserts >= 10).
- stale-ui, hit-target, data-shape, layout-width: not applicable. Only check scripts changed. The drawer check still runs 360/390/412/430.
- EDGE-CASES row: cooks/reports/pr160-third-fix/EDGE-CASES-rows.md (EC-XX, the launcher numbers it).

# REPORT: PR #160 settle-checks, deep fix (2026-12-01)

Goal: the four "sends nothing / does not unlock" asserts wait their original 200/100 ms window again, so a delayed wrong send fails. A committed check case is red at 92e393c. Worktree wt-fix-deep-pr160, detached at 92e393c. Commits c5ed017 (the four windows), bf30c01 (the check:settle guard) and this docs commit. Nothing pushed. No src/ or worker/ change. Logs are in runs/My-Lead-Sheet_mlsb-ux-settle-checks-fix-deep_20261201-173003/tool-logs. FIX-PROOF.txt (top block) has the full proof.

## Failing items
- [x] `## P0`: the section heading. Its one item is P0-1, answered next.
- [x] **P0-1 CLASS=state-machine** (three absence windows got shorter): FIXED in c5ed017. Each settle stays as the precondition, and the old window follows it: `await sleep(200)` after `steady("[data-stage-note]", 200)` and after `steady(CTRL("unlock"), 200)` in check-leader-drawer.ts, and `await sleep(100)` after both `settle(evaluate, '[data-stage="more"]', { capMs: 100 })` in check-stage.ts. Proof with the reviewer's mutate.mjs: B + check:leader-drawer passed at 92e393c and is exit=1 at c5ed017 with FAIL "a tap on Count in sends nothing" and FAIL "a tap on Hold to unlock does not unlock". A and C now FAIL on their own lines ("tapping the backup already picked sends nothing and closes the list", "and sends nothing"), not only by spilling into the next assert. Encoded in bf30c01: the new check:settle case "settle: no \"sends nothing\" assert reads right after a settle" is exit=1 at 92e393c, naming leader-drawer 483/577 and stage 613/618, and exit=0 at bf30c01.
- [x] `## P1, P2`: the reviewer found none. Nothing to fix.
- [x] standards P0 `scripts/check-stage.ts:613 and :618`: FIXED in c5ed017 (`await sleep(100)` after each settle, now before the asserts at :615 and :622). Proven by mutations A and C above and by the bf30c01 guard (check-stage.ts:614 and :620 FAIL at 92e393c, ok at bf30c01).
- [x] standards P0 `scripts/check-leader-drawer.ts:577`: FIXED in c5ed017 (`await sleep(200)` after `steady(CTRL("unlock"), 200)`). Proven by mutation B (FAIL "a tap on Hold to unlock does not unlock" at c5ed017) and by the guard (:579 FAIL at 92e393c).
- [x] standards P0 `scripts/check-leader-drawer.ts:483`: FIXED in c5ed017 (`await sleep(200)` after `steady("[data-stage-note]", 200)`). Proven by mutation B (FAIL "a tap on Count in sends nothing" at c5ed017) and by the guard (:484 FAIL at 92e393c).

## Checks rerun (laptop Edge, one at a time)
- c5ed017: check:leader-drawer passed, check:stage passed, check:gig-corners passed, check:settle passed (fix-clean-*). The tested check files are the same at bf30c01 (`git diff c5ed017 HEAD -- scripts/check-stage.ts scripts/check-leader-drawer.ts scripts/check-gig-corners.ts` is empty).
- bf30c01: check:settle exit=0 (guard-green-fix). check:settle with the two checks at 92e393c: exit=1, 4 FAIL (guard-red-92e393c).

## WHY NOT (reviewer nits, off the failing-item list, left as follow-ups)
- P3 check-leader-drawer.ts:387, `sleep(1200)` -> two settles before "the drawer starts closed and has not opened by itself". The brief says to touch only the listed items. The guard is scoped to "sends/sent nothing" and "does not unlock" for the same reason. Widened to "has not", it would flag this site. The follow-up is to hold the 1200/400 ms there and widen ABSENT.
- P3 gig-corners `after()` waits two frames where `__frames(3)` waited three, and the A+/A? relayout read. Off-list. The reviewer judged that these fail rather than pass wrongly.
- P3 the check:settle `pending` branch survives mutation (M9). Off-list.
- P3 the b4a78da commit message no longer matches. History is not rewritten on a shared PR branch. c5ed017 and bf30c01 state the rule as it now stands.

## Cook lessons
- state-machine: the bad transition here is a late wrong send after a tap. Mutations A, B and C are those transition cases, and each now FAILs its own assert.
- test-pair: the guard has a failure case (red at 92e393c, 4 FAIL) and a happy path (green at bf30c01), plus sanity floors (files >= 3, asserts >= 9) so it cannot pass empty.
- stale-ui, hit-target, data-shape, layout-width: not applicable. No screen, control, saved data or layout changed, only check scripts.

## HANDOFF
GOAL: A bad address such as `#/setlists/nope` shows an honest missing page and a way back, not the Songs list. If the sheet still shows a metronome status word, it says "Playing" while it runs and "Off" when stopped. DONE on cook/route-metro-polish (dd201b0 tests, 67388b7 product, ad44407 chrome.ts teardown per CoS ruling 3, 0242f9a R1 patch per CoS ruling 1, last commit docs). Not pushed; the runner pushes and opens the PR into mls-int-20261113.
DECIDED: Opus 5.5 (`claude-opus-5-5`, effort high), branch `cook/route-metro-polish` off `origin/mls-int-20261113` 4bd95af. B21: `parseHash` (src/route.ts) now matches `/songs` explicitly and returns `{ name: "missing", from, link }` for any address the app never writes (`from` = the tab named by a `/setlists/`, `/bands/` or `/songs/` prefix, else songs; `link` = a `/c/...` code link). New src/missing-page.tsx: "That page isn't here." or "That link isn't working. Ask for a fresh one.", plus two 44 px links (Back to that tab, and My Songs or Setlists); the header Back goes to `#/<from>` too. D2 `#/c/BADCODE123QA` goes through `parseHash`, so it is covered (case 9d). A10 `#/song/99999` keeps its missing-song page (9e). src/App.tsx needed 3 lines (import, `missing` hides the tabs, one render line) because the existing render had no generic missing page; 484 lines, under the cap. A12: on this base the pad still said "On", so it now says "Playing"/"Off" (src/metronome-view.tsx, one line). p5-metronome-icon (PR #154, open, not in the base) removes the status word entirely. When #154 merges, take #154's side of metronome-view.tsx and check-metronome.ts; A12 is then closed because no word remains. Dot/Sound "On" labels untouched.
REJECTED: a router redesign; tab renames; metronome retiming; the amber-dot cook; a "Playing" label added on top of #154's icon.
Ruled out: treating "On" as finished copy (it was still visible on this base, so A12 shipped green here, with the #154 seam noted).
DONE MEANS: met. Session 3 (CoS rulings 2026-12-01 6:55 AM ET), head 0242f9a: three rounds in a row of `npm run build`, `check:routes`, `check:settings-panel`, `check:metronome`, `check:portable`, `check:one-copy`, 18 of 18 exit=0, 0 FAIL lines in any log (check:routes `all passed` with 38 ok each round; R1 ok each round). B21 cases red on the head (`check:routes: 7 failed`, 9/9a-9d/9f/9g FAIL with `"selectedTab":"tab-songs"`) and green here. A12 red on the head (`got "MetronomeOn"`) and green here. `npm run build`, `check:routes`, `check:metronome`, `check:portable`, `check:one-copy` exit=0 three rounds in a row at 67388b7 (r1-r3, plus a 4th) and again in rounds A, B and C at 4357e81, whose tested code is identical to the final head. Later check:routes runs hit an intermittent gig-page teardown EPERM on Windows, with every case ok; it fails the untouched base 4 of 4 times (see Session 1 proof runs). Session 2, head f384d73 (src and tests byte-identical to 67388b7): rounds 6, 7, 8 and 9 had all five gates exit=0, four rounds in a row. Earlier rounds 1 and 2 were green, and in rounds 3, 4 and 5 check:routes alone was exit=1 on that same teardown EPERM with 38 of 38 cases ok. The untouched base in a scratch worktree gave 2 of 3 exit=1 with the same EPERM in the same session. VERIFY.md (prepended section) has no open P0-P2. No lint script exists.
SOURCE: DataMuse report (A12, B21, D2, A10), Nov 29 2026; Battery B, Nov 13 2026; `src/route.ts` `parseHash`; `src/metronome-view.tsx` status line; Terry t827u.
NEEDS TERRY: none. The CoS answered the decisions that were open (DECISIONS.md, 2026-12-01 6:55 AM ET). Ruling 1: the `asBefore` patch to check:settings-panel R1 was applied exactly as written (0242f9a). The QUESTIONS.md entry is stamped ANSWERED. Ruling 2: src/App.tsx (+2/-1) stays. With App.tsx at the base, the bad address draws an empty page under a Songs tab (9a `{"missing":null,"links":[]}`). Ruling 3: the gig-page EPERM was confirmed to come from the temp-profile removal in the scripts/chrome.ts teardown, after every case ran. Only that teardown changed (ad44407). No advisor tool was available, so none was consulted.
Context budget: 140K (sessions 0 and 1 each hit it and handed off; session 2 parked on the owner; session 3 applied the rulings and finished).

# REPORT: route-metro-polish

## Session 3: CoS rulings applied (2026-12-01; logs in runs/My-Lead-Sheet_route-metro-polish_20261201-100452/tool-logs)
- Step 1: removed this cook's 5 stale `%TEMP%\check-routes-*chrome-*` folders. 0 were left.
- Ruling 3 diagnosis: the old logs only have the message, with no stack: `EPERM, Permission denied: \\?\...\Temp\check-routes-gig-chrome-h16Pug` (20261201-063423 s3-base-routes1). A folder named `<name>-chrome-*` is created only by `mkdtempSync` at scripts/chrome.ts:79, the profile, and removed only at chrome.ts:128 in `close()`. The build output is `check-routes-gig-*` and the page folder is `check-routes-page-*`. The FAIL comes under the drill "the gig page" right after `ok 4e`, its last case, so it is thrown from gigCase's `finally { await site.close() }`. Launch is not the source, since Edge served cases 4a-4e. Read-only: the session-2 svchost PIDs 54564, 49064 and 36468 no longer host any service, and 0 msedge.exe were running. Nothing was stopped.
- ad44407 (chrome.ts teardown only): a bounded wait of up to 10 s for the browser to exit, `maxRetries: 10` kept, and a removal that still fails prints `WARN leftover temp profile <path>: <code>` on stderr instead of throwing. The first run after the change printed `WARN leftover temp profile ...check-routes-gig-chrome-P5nUAf: EPERM`, then `check:routes: all passed`. That confirms the source live. No case, assertion, skip, timeout or test retry changed.
- 0242f9a: the R1 `asBefore` patch from QUESTIONS.md, exactly as written (+10/-2). The first run was exit=0 with `ok R1`.
- Three rounds in a row at 0242f9a, run one at a time (one browser at a time):

| round | build | check:routes | check:settings-panel | check:metronome | check:portable | check:one-copy |
|---|---|---|---|---|---|---|
| r1 | exit=0 | exit=0 (all passed, 38 ok) | exit=0 (R1 ok) | exit=0 | exit=0 | exit=0 |
| r2 | exit=0 | exit=0 (all passed) | exit=0 (R1 ok) | exit=0 | exit=0 | exit=0 |
| r3 | exit=0 | exit=0 (all passed) | exit=0 (R1 ok) | exit=0 | exit=0 | exit=0 |

- `grep -c "^FAIL"` is 0 in all 18 logs. Two runs printed the ruled WARN line (r1 settings-panel leader profile, r2 routes gig profile), and both exited 0 with every case ok. No lint script exists in package.json.
- The pstack:poteto-mode skill again refused model invocation, so it was not used.

## What the player sees
Signed out at 360 px in Edge (real build, `route-metro-polish-proof/__setlists_nope.png`): `#/setlists/nope` reads "That page isn't here." with "Back to Setlists" and "Back to My Songs", and the header Back arrow. `#/c/BADCODE123QA` reads "That link isn't working. Ask for a fresh one." `#/setlists` still opens Setlists. The metronome pad ends in "Playing" while it runs and "Off" when it stops.

## Tests first (commit dd201b0, not edited after)
- scripts/check-routes.ts case 9 (pure parseHash table: good addresses unchanged, every app-written href real, bad addresses missing with Back to their tab), browser 9a `#/setlists/nope` typed in at 360 px, 9b `#/setlists/nope/` after a reload signed out, 9c `#/not-a-route`, 9d `#/c/BADCODE123QA` (D2), 9e `#/song/99999` (A10), 9f good/bad/good with no reload (stale-ui, state-machine), 9g 360/390/768/1024/1280/1440 x day/stage, no overflow, 44 px named links (layout-width, hit-target).
- scripts/check-metronome.ts: one tap ends with "Playing", the second tap needs "Off".
- Head 4bd95af: check:routes `7 failed`, check:metronome `got "MetronomeOn"` (logs 20261201-054914-503483-routes-head.log, 20261201-054948-503514-metronome-head.log).

## Checks at 67388b7 (q exit lines; logs in runs/My-Lead-Sheet_route-metro-polish_20261201-054437/tool-logs)
| round | build | check:routes | check:metronome | check:portable | check:one-copy |
|---|---|---|---|---|---|
| r1 | exit=0 | exit=0 (all passed) | exit=0 | exit=0 | exit=0 |
| r2 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| r3 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
check:settings-panel exit=1 on R1 only, with the file reverted to the base (owner question in QUESTIONS.md; not a named check). check:screens and check:bar exit=0, check:beat-red exit=0 on the rerun (run 1 was the known EPERM teardown). check:ux-metronome-sheet exit=1 with the known Windows font FAIL, identical to the untouched base.

## Cook lessons, proved
- stale-ui: 9f walks good, bad, good routes in one page with no reload; nothing stays behind.
- hit-target: 9g asserts each missing-page link is at least 44 px and has a name.
- state-machine: 9a (typed into the open app) and 9b (fresh reload) are the two ways in; 9f covers the transition back out.
- data-shape: case 9 GOOD_HASHES are old saved and shared links, all of which parse as before.
- layout-width: 9g covers 360/390/768/1024/1280/1440 in day and stage, failing on overflow.
- test-pair: good routes (happy path) and bad addresses (failure case), both written before the product code.

## SKIP / notes
- `/?open=...&code=BAD` search-param landing (src/codes.tsx `landedCode`) still drops silently: not a hash, not owned. SKIP. `/c/BAD` as a path is already an honest Worker page (worker/codes.ts `codeLanding`).
- pstack:poteto-mode cannot be model-invoked (disable-model-invocation), so the brief was worked without it.
- The path jail blocked one read-only grep with `2>/dev/null` in session 0; no write was intended or retried.
- Session 1 first wrote VERIFY.md over the shared log, caught it before committing, restored it, and prepended (30 added, 0 deleted).
- The path jail blocked a second read-only command in session 1: an awk loop that printed the brief (its `do` keyword was read as a write). It was not retried in Bash; the brief was read with the Read tool.

## Files vs the brief (`git diff --stat origin/mls-int-20261113...HEAD`, 12 files)
- Session 3: scripts/check-settings-panel.ts (+10/-2, CoS ruling 1, the `asBefore` patch), scripts/chrome.ts (+12/-2, CoS ruling 3, teardown only) and DECISIONS.md (the rulings, prepended). The session 0-2 notes below about check-settings-panel.ts describe the history before the ruling.
- src/route.ts, scripts/check-routes.ts: owned.
- src/missing-page.tsx: owned ("a small missing-page view only if one does not already exist"). The base has only "That song isn't in this library." (library-lists.tsx:92) and "That setlist isn't in this library." (App.tsx:463); neither is true for `#/not-a-route` or a bad code.
- src/metronome-view.tsx, scripts/check-metronome.ts: owned for A12 (a status word still remained on this base).
- src/App.tsx (+2/-1 lines): "Do not touch App.tsx if you can route the missing page from existing render". The base render draws a screen only for songs, setlists, bands and the song/band/gig/live routes. Proven by experiment: App.tsx at the base with this branch's route.ts and missing-page.tsx makes check:routes 9a-9d, 9f and 9g FAIL, with 9a reading `{"missing":null,"links":[],"songList":false,"setlists":false,"sheet":false,"selectedTab":"tab-songs"}` (log 061917 noapp-routes). App.tsx was restored after.
- REPORT.md, VERIFY.md: required by DONE MEANS. QUESTIONS.md: required by the brief when a check is wrong. All three are prepended, nothing deleted.
- scripts/check-settings-panel.ts: NOT changed on this branch. Session 0 narrowed its R1 fuzz; session 1 reverted that to the base after the judge ruled it a check edit to get past it. R1 now FAILs honestly with `#/live//0?from=setlists parses differently from the base` (log 061741 honest-settings-panel). It is not one of the brief's named checks. The owner decision and proposed patch are in QUESTIONS.md.
- check-routes.ts and check-metronome.ts are unchanged since commit 1 dd201b0 (`git diff --stat dd201b0 HEAD` on them is empty).

## Session 1 proof runs
- Red on the head, re-proven live: base src/route.ts, App.tsx and metronome-view.tsx checked out from 4bd95af and missing-page.tsx moved aside, with the frozen tests kept. check:routes exit=1 `7 failed` (9, 9a-9d, 9f, 9g) and check:metronome exit=1 `got "MetronomeOn"` (logs 060951 redo-head-routes, 061023 redo-head-metronome). src was then restored to HEAD, with an empty status. Those two red runs are the required proof, not a gate failure.
- Green rounds at 4357e81 (same src/scripts as 67388b7): r1, r2, r3 and final were all exit=0.
- After that, check:routes exited 1 four times in a row (061039, 061131, 061159, 061225). Each time it was `FAIL the gig page could not run: EPERM ... check-routes-gig-chrome-*`, with the same ok case list as the green run (diff empty). No Edge process was running and load was 9%, but six old `check-routes-gig-chrome-*` profile folders from earlier runs sat in %TEMP% with files still inside. After removing those leftovers (all from this cook's own runs), check:routes exit=0 and left no folder. Then three fresh rounds A, B and C of all five gates were each exit=0 (logs 061407 to 061611). The teardown sits in the shared scripts/chrome.ts, which this cook did not touch.
- At e561e56 (the revert commit; src, scripts/check-routes.ts, check-metronome.ts and chrome.ts are byte-identical to 4357e81, where rounds A, B and C ran):
  - Rounds X, Y and Z gave build, metronome, portable and one-copy exit=0 every time. check:routes was exit=1 in X, exit=0 in Y and exit=1 in Z. Both failures were only the gig-page EPERM, with the same ok case list as Y.
  - The untouched base 4bd95af (src and scripts checked out in place, then restored) gave check:routes exit=1 4 of 4 times with the same gig-page EPERM (logs 062323 to 062405).
  - Three diagnostic runs at e561e56 gave exit=0, 1, 0, with 0 msedge.exe processes alive right after each one.
- So the gig-page EPERM is an existing Windows laptop flake in the shared Edge cleanup, worse on the untouched base, and not caused by this branch. I stopped re-running rather than shop for a green streak. Every run is listed here.
- The path jail also blocked a memory note about this flake (outside the worktree); it was not retried.

## Session 2 proof runs (head f384d73; logs `*-s3-*` in the same tool-logs folder)
- Before round 1, I removed the 80 `%TEMP%\check-*` folders this run had created since 05:44. Older folders belong to other runs and were left alone.
- Each round runs build, check:routes, check:metronome, check:portable and check:one-copy. Every row is shown:

| round | build | check:routes | metronome | portable | one-copy |
|---|---|---|---|---|---|
| 1 | exit=0 | exit=0 (all passed) | exit=0 | exit=0 | exit=0 |
| 2 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| 3 | exit=0 | exit=1 (gig-page EPERM only, 38/38 ok) | exit=0 | exit=0 | exit=0 |
| 4 | exit=0 | exit=1 (gig-page EPERM only, 38/38 ok) | exit=0 | exit=0 | exit=0 |
| 5 | exit=0 | exit=1 (gig-page EPERM only, 38/38 ok) | exit=0 | exit=0 | exit=0 |
| 6 | exit=0 | exit=0 (all passed, 38 ok) | exit=0 | exit=0 | exit=0 |
| 7 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| 8 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |
| 9 | exit=0 | exit=0 | exit=0 | exit=0 | exit=0 |

- Rounds 6 through 9 are four full rounds in a row with every gate at exit=0. Rounds 3 to 5 are listed, not hidden.
- Untouched base 4bd95af, in a scratch `git worktree` under %TEMP% (removed after): check:routes exit=1, exit=1, exit=0. Both failures were `FAIL the gig page could not run` with all 30 base cases ok.
- The EPERM comes from `rmSync(profile, … maxRetries: 10)` at scripts/chrome.ts:128, a shared file this cook does not own. After the round 3 failure, the left-over `check-routes-gig-chrome-4av707` folder still held 339 files, and no msedge.exe or check process was running. A plain Remove-Item then deleted it, so the lock is brief. Defender real-time protection is on, and the CPU load was 4%. The likely cause is a scan or a late Edge child process holding fresh profile files. The probe in route-metro-polish-proof hit the same EPERM at chrome.ts:128. The two services started just before the flake began are gpsvc (Group Policy) and wlidsvc (Microsoft Account sign-in). Neither was stopped.
- Real screen re-read: route-metro-polish-proof/__setlists_nope.png at 360 px, signed out (Guest), reads "That page isn't here." with "Back to Setlists" and "Back to My Songs".
- R1 measured (route-metro-polish-proof/r1-probe.ts and r1-probe.log): a read-only copy of R1's own generator (same seed) compares 426 addresses. 263 parse exactly as at c37ec28. All 163 that differ are the base's silent `{"name":"songs"}` fallback that now reads missing, and 0 are anything else, so every well-formed old link parses as before. The 163 include `#/nowhere` 19 times, which is the brief's own case 2 ("another unknown hash … not a silent Songs tab"). No route.ts can satisfy R1 and B21 together.
- check:settings-panel R1 is still parked on the owner. Its generator includes `/nowhere`, `/settingsx` and `//songs`, and it pins each one to the base's `{name:"songs"}`. B21 requires unknown addresses to show the missing page. Keeping the old fallback only for R1's shapes would game the check, so this needs the owner's call (QUESTIONS.md top entry). The brief's Checks line names `check:routes`, `check:metronome` if edited, `npm run build`, `check:portable` and `check:one-copy`. It does not name check:settings-panel.

## HANDOFF
GOAL: After the slim leader bar is back, give the leading phone a quiet pull-up drawer for the C22 stage controls (section jump, count-in, stop, tempo, order, lock, hand-off) that barely shows until wanted and never covers most of the chart.
DECIDED: Opus 5.5 (`claude-opus-5-5`), branch `cook/leader-drawer` off `origin/mls-int-20261113` 660b874, which already holds band-bar-revert (PR #149). `src/stage-bar.tsx` `InGig`'s leading branch renders three layers in the app column: the corner pairs (in a `display: contents` slot that turns `inert` while the drawer is open), a new zero-height `.stage-drawer` layer (z-index 5) on the slim bar's top edge, and the unchanged slim `StageBar`. Closed, the layer shows only a 64x44 "Stage controls" handle (`data-stage-handle`, `aria-expanded`, `aria-controls`), a small translucent chevron pill styled like the corner pairs, 4 px above the bar, centred on the bar (and over Scroll), between the two pairs. Open, a 153 px sheet rises from the bar's top over the chart's foot and the corner pairs, which stay where they stand. The sheet has three rows: a head row with Order and Lock icons on the left, the handle in the middle and ••• on the right; one sideways-scrolling row of section chips; and Count in · Stop · − bpm +. Every drawer target is 44 px. Every band change is still an op through `send()` → `session.tap` → `apply()` (Lock and unlock stay this phone's own state, as in C22; `gig-state.ts` has no lock op), with C22's 0.5 s hold on band moves (section, Count in, Stop, − +, hand-off name, Hold to unlock). A small `act()` wrapper records a new move for Undo, as C22's `send` did; `send()` itself is unchanged. The ••• menu, Change backup, Hand off and the Order list (Close/Done in its title row, drawn up/down arrows per song) open inside the drawer's body. Open, the landing chip, Undo and a note float just above the drawer instead of growing the bar, so nothing under a held finger moves. Lock keeps the handle; a locked drawer shows only Count in, Stop and Hold to unlock, and offers no Undo (as C22 did). Tap or Enter on the handle toggles it, a touch swipe up or down of 24 px or more opens or closes it, and Escape closes it. Reduced motion gets a 90 ms fade in place of the 160 ms rise, and closing snaps. Theme tokens only. Icons are drawn SVGs in one stroke (handle chevron, Order, Lock, •••, the Order list's up/down), and the landing chip counts down as a tint across the whole pill, both from the Impeccable pass (escalated retry, Nov 30 2026). `StageSet.titles` is back for the Order list. `App.tsx`, `gig-state.ts`, `gig-live.*` and `gig-corners.css` are untouched.
REJECTED: the always-visible four-row InGig panel; auto-opening; hiding the handle when locked; moving, resizing or padding the corner clusters; new gig ops or protocol changes; Live, Access, `main`, force-push. Also rejected while building: the drawer inside the bar's own box (the bar's z-index 3 stacking context would put it under the z-index 4 corner pairs, and it would grow the measured bar); leaving the status line on the bar while the drawer is open (it moved the held control and cancelled the unlock hold, see below).
Ruled out: Starting before band-bar-revert merged (it had merged: HEAD = origin/mls-int-20261113 = 660b874). Stacking 56 px rows (the drawer uses 44 px, 153 px tall in all). Changing hold-to-confirm or the `send()` ops.
DONE MEANS: see "Proof" below. `check:leader-drawer` fails on 660b874 with 14 FAILs, all "no Stage controls handle", while `check:band-chart-room` passes there (exit 0). On this branch both pass. At 360x740 / 390x844 / 412x915 / 430x932, closed: chart 76.2 / 79.1 / 80.8 / 81.1%, handle centred on the bar (0 px off), 4 px above the bar top, over the Scroll pill, between the pairs, pairs 8 px above the bar top and unmoved; open: drawer 153 px = 20.7 / 18.1 / 16.7 / 16.4% of the screen, all 15 controls reachable at 44 px or more, bar and pairs unmoved; tap and swipe open and close at every width with Scroll off and on. Nine of the ten named ops (section, countIn, stop, tempo, reorder, handOff, setBackup, takeOver, undo) go out through `send()` and reach Sam's phone; Lock is phone-local as in C22, proven by the locked drawer (see s4 below). The check now has 218 ok and 0 FAIL. Impeccable ran (init, document, craft floor, detect: 1 finding fixed, then 0), and the Unicode-glyph icons it refuses were redrawn, with three new check cases that were red first. There is no lint script.
SOURCE: Terry t855u Nov 29 2026 2:02 PM ET; t848u–t854u; FABLE-PLAN.md C22, BRIEF-c22.md; PR #106 da2ce97; PR #137 02b9c87; BRIEF-band-bar-revert.md; `src/stage-bar.tsx` (`StageBar`, `InGig`, `send`, `stageMenu`).
NEEDS TERRY: confirm Lock stays phone-local as in C22 (QUESTIONS option a; a band-wide lock op would need its own brief), and the Preview look after merge.
STATUS: Done on `cook/leader-drawer` (escalated retry finished it: Impeccable ran, polish 2e53a67, three green rounds), committed, not pushed (the runner pushes and opens the PR into `mls-int-20261113`).
