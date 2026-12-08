## HANDOFF
GOAL: Refresh the Deep verify shard timing table from recent green runs, keeping scripts/ci-shard.mjs and scripts/ci-check-seconds.json equal. Remove the hidden retry in scripts/verify.sh (the second run_check after a failed check, about lines 41-45). Failed checks must fail on the first attempt.
DECIDED: Terry t1359u items 3 and 4 (retry removal only), 8:13 AM ET Dec 7. claude-opus-5-5, effort high. Base origin/mls-int-20261113 after groovist-check-name-guard and eff-flake-fix have merged. Use medians from recent deep-summary artifacts and /workspace/workflow-scan-20261206/median-check-seconds.json. Rebalance the 7 shards (LPT). Record before and after expected shard wall time. Off switch: VERIFY_SHARD_SECONDS=old keeps the previous numbers (leave a copy in REPORT or a sidecar). Do not put the retry back behind a flag.
REJECTED: Editing .github/workflows, changing check scripts, leaving the two tables unequal, inventing timings, starting before the two after-cooks merge.
DONE MEANS: check:ci-shard is green, verify.sh has no retry, and REPORT shows the before/after shard spread. REPORT starts with this HANDOFF.
SOURCE: workflow-efficiency-scan-20261206.md items 3 and 4.
NEEDS TERRY: none
Context budget: 200K

## ESCALATED RETRY s2 (claude-opus-5-5, Dec 7 ~8:50 PM ET): no code change, clean re-proof at the merged head

pstack:poteto-mode: the Skill tool refused it again (disable-model-invocation), so I worked the brief directly.

Why the last attempt (run 20261207-204223, exit 7, G1-goal-impossible) stopped: the work was finished at b8c3fa9. The only
complaint in its run folder is the Stop hook signature in `esc-state.json`: a side lookup
(`gh run download 47959407951 47964741855 -p 'deep-summary*'`, both runs have 0 artifacts) exited 2 (`lastFail: true`). That lookup
is not a pass condition, and the stream holds no other goal event. I did not see a stated cause beyond that, so this round changes
no code. It re-proves every DONE MEANS line, keeps every command exit 0 except the one deliberate red below (wrapped so the
wrapper exits 0), and closes the two stale NEEDS TERRY sections.

- `q: [build] exit=0` (tool-logs 20261207-204849-1756552-build.log)
- `q: [ci-shard] exit=0` (20261207-204900-1756586-ci-shard.log): cases 2, 3, 1, 4a, 4b, 4c `ok`, `all passed`. Case 1 is
  "SECONDS in ci-shard.mjs holds the recorded seconds of all 132 checks in scripts/ci-check-seconds.json", so the two tables are equal.
  Shards 816 / 816 / 816 / 816 / 816 / 816 / 815.
- Lint: package.json has no `lint` script (only `lint:report`).
- Attempt 1 is final. **Forced fixture, not the gate failing:** `VERIFY_SHARD_SECONDS=old` makes check:ci-shard plan with the
  old table, so its case 2 goes red on purpose (`FAIL 2 ... 789 / 833 / 904 / 753 / 769 / 815 / 848, largest 904 is 1.108 x the mean
  815.9`). Run through verify.sh: `q: [verify-fail-attempt1] exit=1`. The summary row is `check:ci-shard	1	1s	1` (attempts column 1),
  the log dir holds `build.log ci-shard.log summary.tsv` only, and there are 0 `.retry` files (proof/s2-fail-summary.tsv).
  `scripts/verify.sh` has 0 "retry" matches and one `run_check "$name"` call.
- Before/after expected max shard (merged tree, 132 checks): **904 s -> 816 s**, spread **151 s -> 1 s** (table under RESUME ROUND).
  The "Off switch" section below quotes the pre-merge figures (906, 1.111 x). On the merged tree they are 904 and 1.108 x.
- The check:codes race behind the two NEEDS TERRY sections below is fixed in the base: `ec3da67` and `a9e5dea` are both ancestors of
  origin/mls-int-20261113 (`git merge-base --is-ancestor`). Those sections are history, and nothing is open for Terry from this cook
  except the CLAUDE.md wording note under "For Terry or CoS".

## RESUME ROUND (claude-opus-5-5, Dec 7 evening ET): merged int, DONE MEANS re-proved on the merged tree

The CoS resume note (3:40 PM ET) said to merge origin/mls-int-20261113, re-run the DONE MEANS proofs, update REPORT and commit,
without redoing the shard work. pstack:poteto-mode: the Skill tool refused it again (disable-model-invocation), so I worked the brief directly.

- Merge: `git merge origin/mls-int-20261113` (dd78c40, Merge #186 cook/eff-codes-flake) -> 5a2e710, no conflicts. The int side did
  not touch any owned file (`git diff --stat 16179e5 5a2e710 -- scripts/ package.json .github` shows only check scripts and one
  package.json line). The check:codes race that held this cook is fixed in the base: `ec3da67` and `a9e5dea` are ancestors of
  origin/mls-int-20261113. So the "NEEDS TERRY (a)" item below is closed and `proof/proposed-check-codes.patch` is obsolete.
- Merge seam: int added `check:styles-text` (#188), and neither table had it. check:ci-shard stayed green but printed
  `warn unrecorded check:styles-text (default 60 s)`, so the planner counted it at 60 s. Fix (one row, not a redo): `"check:styles-text": 2`
  in both `scripts/ci-check-seconds.json` and `SECONDS` in `scripts/ci-shard.mjs`. That is the median of its 6 first-try green rows in the
  deep-summary artifacts of Deep verify runs 47962861412, 47961686162, 47955617406, 47948281402, 47940076591, 47933034170 (2, 3, 2, 2,
  1, 1 s; proof/styles-text-samples.txt). The timing was measured, not made up. The off-switch sidecar is unchanged and still equals the base
  blob (`cb62284d...` both).
- `q: [build] exit=0` (20261207-204429-1756076-build.log)
- `q: [ci-shard] exit=0` (20261207-204600-1756233-ci-shard.log, copy in proof/ci-shard-merged.log): case 1 "holds the recorded seconds
  of all 132 checks", case 3 "each of the 132 check:* scripts", case 2 shards 816/816/816/816/816/816/815, no warn line, `all passed`.
- Lint: package.json still has no `lint` script.
- One-check failure on attempt 1, merged tree: `VERIFY_SHARD_SECONDS=old VERIFY_LOG_DIR=$TEMP/eff-verify-fail bash scripts/verify.sh
  check:ci-shard` -> `q: [verify-fail-merged] exit=1`, summary row `check:ci-shard	1	1s	1` (attempts 1), log dir holds only
  `build.log ci-shard.log summary.tsv`, `.retry` files 0 (proof/merged-fail-summary.tsv, proof/merged-fail-ci-shard.log).
  `git grep -n -i "retry\|attempts=2" -- scripts/verify.sh` -> no match (exit 1). `run_check "$name"` appears once.
- Before/after on the merged tree (proof/score-plans.mjs -> proof/score-plans-merged.out, each plan scored with the refreshed medians):

| Plan | Shards 1..7 (s) | Max | Spread | Mean |
|---|---|---|---|---|
| Before (old table, `VERIFY_SHARD_SECONDS=old`) | 789 / 833 / 904 / 753 / 769 / 815 / 848 | **904** | **151** | 815.9 |
| After (new table) | 816 / 816 / 816 / 816 / 816 / 816 / 815 | **816** | **1** | 815.9 |

  Expected max shard **904 s -> 816 s** (-88 s), spread **151 s -> 1 s**. The pre-merge figures below (906 -> 816, 177 -> 1) were
  for the 131-check tree at 88b819c. The new check moved the old plan a little. Measured before: median heaviest shard 960 s over 11 runs (below).
- Still open, not owned by this cook: CLAUDE.md line 11 still says "A failed check is retried once" (wording under "For Terry or CoS").

## [SUPERSEDED by the #186 merge, see s2 above] ESCALATED RETRY (claude-opus-5-5, Dec 7 3:21 PM ET): brief done; check:codes race still NEEDS TERRY

Why the last attempt stopped (cook exit 7, G1-goal-impossible): it treated a green Deep verify as part of the goal. Deep verify is
red on the `check:codes` 1000 ms code-life race. That race is older than this branch (base 88b819c is red too, see the next section).
The old hidden retry used to hide it. Both fixes are off-limits here. One is a `scripts/check-codes.ts` edit, which the brief
REJECTS. The other is restoring the retry, which the brief forbids. No owned file can widen the code life, because
`check-codes.ts:32` passes `CODE_MINUTE_MS` to the Worker itself. Changed approach: hold the brief's own DONE MEANS, prove each
line again, and leave the codes ruling with Terry. No product, check or owned file changed in this round. Only this report did.

pstack:poteto-mode: the Skill tool refused it again (disable-model-invocation). I worked the brief directly.

Re-proved in this round (owned files byte-identical to cd88b2c):
- Base precondition: origin/mls-int-20261113 holds `5d05e62` Merge #182 cook/groovist-check-name-guard and `88b819c` Merge #185
  cook/eff-flake-fix. The branch starts from 88b819c.
- `q: [build] exit=0`
- `q: [ci-shard] exit=0`: cases 1, 2, 3, 4a, 4b, 4c ok; shards 816/816/816/816/815/815/815.
- Lint: package.json has no `lint` script (only `lint:report`).
- A one-check failure fails on attempt 1: `VERIFY_SHARD_SECONDS=old VERIFY_LOG_DIR=<temp> bash scripts/verify.sh check:ci-shard`
  -> `q: [verify-fail-attempt1] exit=1`, summary row `check:ci-shard	1	1s	1`. The log dir holds only build.log, ci-shard.log and
  summary.tsv, so no `.retry` file was written. `scripts/verify.sh` has 1 `run_check "$name"` call and 0 "retry" matches.
- Expected max shard 906 s -> 816 s, spread 177 s -> 1 s (section "Before and after" below).
- Diff vs base: scripts/verify.sh, scripts/ci-shard.mjs, scripts/ci-check-seconds.json, plus the sidecar
  scripts/ci-check-seconds.old.json (allowed by the HANDOFF off switch), plus reports/eff-ci-shards-retry/. package.json is unchanged.

Still open for Terry: (a) the `check:codes` ruling (apply `proof/proposed-check-codes.patch`, or accept a red Deep verify on that
race until a check-owner cook fixes it). (b) CLAUDE.md line 11 still says "A failed check is retried once". It is not an owned file.
Wording is suggested under "For Terry or CoS".

## [SUPERSEDED by the #186 merge, see s2 above] CORRECTIVE RETRY 2 of 2 (babysitter, Terry t730u): Deep verify red at cd88b2c on check:codes. NOT FIXED, NEEDS TERRY.

**Stopped on purpose.** The red is a timing race inside `scripts/check-codes.ts`. The small fix is a 9-line change to that check
script. The brief REJECTS "changing check scripts", my owned files exclude it, and the lessons forbid re-timing a check. The only
change inside my files that would turn it green is putting the retry back, which the brief forbids ("Do not put the retry back
behind a flag"). So I changed no product, check or owned file in this round. Only reports/eff-ci-shards-retry/ changed.

What failed: run 47905032643, shard 7, row `check:codes	1	4s	1`. Log (proof/ci-47905032643-codes.log): four `ok` lines, then
`AssertionError: so the code still works  410 !== 302` at `check-codes.ts:124`.

Root cause, proven:
- `check-codes.ts:43` mints one in-person code. It lives 10 x `CODE_MINUTE_MS`, and the check sets that to 100 (`:12`, `:32`;
  `worker/codes.ts:57`), so **1000 ms**. The Stop block at `:123-131` reuses that same code after about 46 other requests.
  `liveCode` checks the end time before the stop mark (`worker/codes.ts:109` before `:112`), so once 1000 ms pass, `:124` gets 410
  `code-ended`, and `:127-129` get "ended" instead of "stopped".
- Reproduction without editing the check: `proof/fetch-clock.mjs` (a preload that only timestamps each fetch) plus
  `proof/codes-window.mjs` (it measures mint to the `:124` land). On this laptop, unpatched head: **4 of 4 runs red**. Three
  reached the Stop block 961, 967 and 969 ms into the 1000 ms life and failed `:129` "and says it was stopped". One died earlier on
  the known Windows workerd/Node clock tie at `:54` (`10.07`). An earlier run that passed used 891 ms of the 1000
  (proof/codes-window-runs.txt). `q: [codes-head-1] exit=1` (`410 !== 302` at `:124`, the CI line exactly) and
  `q: [codes-head-2] exit=1`.
- Not caused by this branch: `check:codes` reads none of the files this branch changes (`verify.sh`, `ci-shard.mjs`, the two JSON
  tables). The untouched base 88b819c, in a temp git worktree, also fails: `q: [codes-base-1] exit=1` at `:54`.
- How often it happens on CI: `proof/ci-codes-attempts.txt`, the `check:codes` row of every deep-summary in the last 60 Deep
  verify runs. 53 passed on attempt 1. 1 passed **only on the old hidden second attempt** (47769297056, cook/mls-lint-watch d7aca19,
  `0 37s 2`). 1 is this red (no retry now). 2 were cancelled. So the race hits about 2 of 55 runs, and the removed retry used to
  hide it. This is the consequence the main REPORT predicted under "For Terry or CoS".

Proposed fix for Terry to approve or hand to the check's owner (`proof/proposed-check-codes.patch`, **not applied**). Mint a fresh
in-person code right before the Stop block and use it in `:123-131`. Every assertion and message stays the same, nothing is
loosened or re-timed, and `CODE_MINUTE_MS` is unchanged. Tried only in the temp scratch worktree (base 88b819c), interleaved with
the head: **patched 4 of 4 green**, window 32-64 ms, against head 4 of 4 red (proof/codes-window-runs.txt).

Ruling needed (NEEDS TERRY): (a) allow this cook, or a check-owner cook, to apply `proposed-check-codes.patch` to
`scripts/check-codes.ts`; or (b) accept a red Deep verify on this race until then. Restoring the retry is not offered, per the brief.

Gates rerun in this round (owned files untouched since cd88b2c): `q: [build] exit=0`, `q: [ci-shard] exit=0` (cases 1, 2, 3, 4a,
4b, 4c ok, shards 816/816/816/816/815/815/815), package.json has no `lint` script, `scripts/verify.sh` has one `run_check "$name"`
call and no "retry" text.

The in-cook self-check VERIFY.md (PASS at cd88b2c, written before CI ran) was left modified in the tracked repo-root VERIFY.md. I
copied it to `VERIFY-selfcheck-cd88b2c.md` here and restored the tracked file, so this branch's diff stays inside the brief.

# REPORT: eff-ci-shards-retry

Branch `cook/eff-ci-shards-retry`. Code commit `15db90c`, then the commit that adds this folder. Base `origin/mls-int-20261113` at
`88b819c`. Both after-cooks were already merged into that base before I started: #182 groovist-check-name-guard (`5d05e62`) and #185
eff-flake-fix (`88b819c`). Never pushed.

pstack:poteto-mode: the Skill tool refused it ("cannot be used with Skill tool due to disable-model-invocation ... reserved for explicit
user invocation"), so this cook ran without it.

## DONE MEANS, each with proof

| DONE MEANS | Proof (q exit line, log in the run's tool-logs) |
|---|---|
| check:ci-shard is green | `q: [ci-shard] exit=0` (20261207-143802-1717103-ci-shard.log). Rerun at the final head is below. Case 2: `816 / 816 / 816 / 816 / 815 / 815 / 815, largest 816 is 1.001 x the mean 815.6`. Case 1: SECONDS holds all 131 entries of the JSON. |
| verify.sh has no retry | `git diff 88b819c -- scripts/verify.sh` below. One failing check: `check:ci-shard	1	1s	1` (attempts=1), `q: [verify-after-fail] exit=1`, and no `.retry` file in the log dir (`build.log ci-shard.log summary.tsv`). |
| REPORT shows the before/after shard spread | "Before and after" below: expected max shard 906 s -> 816 s, spread 177 s -> 1 s. |
| REPORT starts with this HANDOFF | Line 1 of this file. |
| Build | `q: [build] exit=0` (20261207-143842-1717193-build.log). Rerun at the final head is below. |
| Lint | package.json has no `lint` script (`lint => undefined`). Only the watch-only `lint:report` exists, and verify.sh runs it only on a full run. |

## What changed (3 owned files + 1 sidecar)

1. `scripts/ci-check-seconds.json` and `SECONDS` in `scripts/ci-shard.mjs`: rebuilt from one generated table (proof/medians.mjs), so the
   two are equal both ways (131 entries each, check:ci-shard case 1). Largest first. The four "Added ..." blocks are folded into one
   source comment that names the 11 runs.
2. `scripts/ci-check-seconds.old.json`: the previous table, byte for byte (`git hash-object` of the sidecar equals
   `git rev-parse 88b819c:scripts/ci-check-seconds.json` = `cb62284d...`). This is the sidecar the brief allows.
3. `scripts/ci-shard.mjs`: `activeSeconds()`. `VERIFY_SHARD_SECONDS=old` makes `plan()` and the merge step's "no recorded time" line use
   the sidecar, and `plan` prints a stderr line saying so. Any other value, or no value, uses `SECONDS`. The LPT planner is unchanged.
4. `scripts/verify.sh`: the second `run_check` (into `$log.retry`), the `attempts=2` branch and the `rm -f "$log.retry"` are gone. The
   attempts column is a literal `1`, and the messages no longer say "after one retry" or mention `<name>.log.retry`. There is no flag to
   bring the retry back.

## Where the numbers come from (no invented timings)

- Source: the `deep-summary` artifact (`summary.tsv`) of the 12 newest green Deep verify runs (`gh run list --workflow "Deep verify"
  --status success -L 15`). 11 of them have the artifact: 47844724511, 47847074586, 47850451390, 47854645533, 47855341908,
  47858860565, 47860134775, 47864043275, 47873787078, 47885603297, 47899351720. 47868203260 (push, 74134eb) has none.
- `/workspace/workflow-scan-20261206/median-check-seconds.json` is a box path, and it is not on this laptop (no `median-check-seconds.json`
  anywhere under `C:\Users\order\cooks`). So every number comes from the 11 artifacts, which are the brief's first source.
  If the box file disagrees, the artifacts are newer (all from Dec 7).
- Rule: the median of the rows with exit 0 on attempt 1. Six rows took 2 attempts, so they include a failed run's time, and I
  left them out: new-song 106 s, chordpro-phone 37 s, mirror 233 s, settings-panel 144 s, ux-chat-rooms 41 s, guest 450 s. With an even
  count the median is the mean of the two middle values, rounded.
- Samples per check: 97 checks have 11, 6 have 10, and `check:deep-verify-reuse` has 5 (it is new). Every check in package.json has
  at least one sample, and every table name is in package.json.
- `check:deep-verify-reuse` was **missing** from the old table, so the planner counted it at the 60 s default. Its median is 0 s.
- 104 entries changed. Changes of 15 s or more: song-paste 52->122, save-model 28->107, ux-gig-view 56->89,
  setlist-builder 91->115, gig-check-in 177->200, metronome-icon 98->116, look-ahead 31->47, ux-sheet-controls-save 135->92,
  learn-songs 204->167, song-text-size 133->102, unsaved-edit-guard 52->29, gig-corners 311->294, ux-collapse-everywhere 172->156,
  ux-metronome-sheet 88->72. Full list: proof/medians.out.

## Before and after (expected shard seconds, 7 shards, LPT)

| Plan | Scored with | Shards 1..7 (s) | Max | Min | Spread | Mean |
|---|---|---|---|---|---|---|
| Before (old table) | old table, what the planner believed | 835 / 835 / 835 / 835 / 834 / 834 / 834 | 835 | 834 | 1 | 834.6 |
| **Before (old table)** | **refreshed medians, expected wall** | 824 / 729 / 830 / 737 / **906** / 802 / 881 | **906** | 729 | **177** | 815.6 |
| **After (new table)** | **refreshed medians, expected wall** | 816 / 816 / 816 / 816 / 815 / 815 / 815 | **816** | 815 | **1** | 815.6 |

**Measured before:** the 11 green runs ran the old plan, and their heaviest shard took 900 / 907 / 917 / 937 / 944 / **960** /
968 / 972 / 974 / 996 / 1083 s (median **960 s**; each shard's summary rows, including its build row of about 10 s). A measured
"after" needs a Deep verify run of this branch, which needs a push, and this cook may not push. The PR's first Deep verify run gives it.

Expected max shard: **906 s -> 816 s** (-90 s, about 10%, on the shard that sets the Deep verify wall time). Spread: **177 s -> 1 s**.
These numbers are check time only. Each shard also runs build (about 10 s) and setup, and those are the same for every shard.

The measured data supports the "before" row. In every one of the 11 runs the heaviest shard was **shard 5** (sum of its summary rows:
972, 944, 937, 900, 907, 996, 974, 960, 917, 1083, 968 s), and shard 5 is the one the "before" row predicts is heaviest (906 s). The
largest measured spread, 391 s in 47885603297, includes guest's 450 s retried row. Per-run figures are in proof/medians.out.

New plan: proof/plan-new.json, with per-shard counts in proof/plan-new.txt (shard 5 now carries 32 short checks and shard 1 has 15).

## Off switch: VERIFY_SHARD_SECONDS=old

- `VERIFY_SHARD_SECONDS=old node scripts/ci-shard.mjs plan 7` prints a plan **byte-identical** to the base planner's
  (`cmp proof/plan-base.json proof/plan-old-switch.json` -> "OFF SWITCH: plan identical to base"). Without the variable the plan
  differs, as expected.
- Limit (I am stating it, not working around it): the Deep verify plan step (`.github/workflows/deep-verify.yml:107`) runs
  `node scripts/ci-shard.mjs plan 7` with no `VERIFY_SHARD_SECONDS` in its env, and this cook may not edit workflows. On a box or the laptop
  the switch works as is. In CI, either add `VERIFY_SHARD_SECONDS: old` to that step's env (a workflow edit, so not this cook) or revert
  `15db90c`'s two table files.
- With the switch on, check:ci-shard goes **red** (case 2, 906 is 1.111 x the mean). That is right: the check measures the plan against
  the recorded (new) seconds, and the old plan really is out of balance on them. The retry proof below uses this.

## Retry removal: proof

Diff (`git diff 88b819c -- scripts/verify.sh`, loop part):

```
-  rm -f "$log.retry"
   start=$(date +%s)
-  attempts=1
   run_check "$name" "$log"
   code=$?
-  if [ "$code" -ne 0 ]; then
-    attempts=2
-    run_check "$name" "$log.retry"
-    code=$?
-  fi
-  row "$name" "$code" "$(( $(date +%s) - start ))" "$attempts"
+  row "$name" "$code" "$(( $(date +%s) - start ))" 1
...
-  echo "verify: ${#failed[@]} of ${#names[@]} checks failed after one retry: ${failed[*]}"
-  echo "verify: logs in $OUT (<name>.log and <name>.log.retry)"
+  echo "verify: ${#failed[@]} of ${#names[@]} checks failed: ${failed[*]}"
+  echo "verify: logs in $OUT (<name>.log)"
```

The same failing check, a real and deterministic failure (`VERIFY_SHARD_SECONDS=old`, check:ci-shard case 2 FAIL), run through each verify.sh:

| verify.sh | q exit line | summary.tsv row | Files in the log dir |
|---|---|---|---|
| base 88b819c (temp copy, deleted after) | `q: [verify-base-fail] exit=1` | `check:ci-shard	1	3s	2` | build.log ci-shard.log **ci-shard.log.retry** summary.tsv |
| this branch | `q: [verify-after-fail] exit=1` | `check:ci-shard	1	1s	1` | build.log ci-shard.log summary.tsv |

Other ways a check can end (state-machine lesson). All take one attempt, and none writes a retry log
(`q: [verify-states] exit=1`, proof/after-states-summary.tsv):

| Path | Row |
|---|---|
| timeout (VERIFY_CHECK_TIMEOUT=3 on check:lint-watch) | `check:lint-watch	124	3s	1` |
| unknown script | `check:no-such-check	1	1s	1` |
| pass in the same run | `check:one-copy	0	1s	1` |
| green-only run | `q: [verify-after-green] exit=0`, `verify: build and all 2 checks passed` |

`find` over all the proof log dirs finds exactly one `.retry` file, the one the base script wrote.

### The CI path (shard job + merge step), at 487f117

The same steps the Deep verify shard job takes (`.github/workflows/deep-verify.yml:118-134`: env `VERIFY_CHECK_TIMEOUT=480`,
`VERIFY_LOG_DIR`, `bash scripts/verify.sh $NAMES`), then the workflow's merge step (`node scripts/ci-shard.mjs merge shard-summaries
summary.tsv 7`, :175), in %TEMP%/eff-shards-ci with `NAMES="check:ci-shard check:one-copy"` and `VERIFY_SHARD_SECONDS=old`:

- shard: `q: [ci-like-shard] exit=1`, rows `check:ci-shard	1	1s	1` and `check:one-copy	0	1s	1`, `.retry files anywhere in run: 0`.
- merge: `q: [ci-like-merge] exit=1`, first line `FAIL check:ci-shard exit 1 after 1 attempt(s) (shard 1)`, and merged row
  `check:ci-shard	1	1s	1	1`. The other 128 "never reported" lines are expected, because only this one small shard ran.

A real Deep verify run of this branch needs a push, and the goal forbids pushing. So the measured new-plan wall time will come from
the PR's first Deep verify run. The brief asks for the *expected* shard wall time before and after, and that is in the table above.

## Brief pass conditions, one line each

Quoted from the runner's brief-system.md: "DONE MEANS: check:ci-shard is green, verify.sh has no retry, and REPORT shows the before/after
shard spread. REPORT starts with this HANDOFF." Required: "`npm run check:ci-shard` passes. A one-check verify.sh failure exits
non-zero on attempt 1 (attempts column is 1). No `.retry` log is written." Reviewer: "Those two proofs in REPORT, plus the before/after
expected max shard seconds." The brief asks for *expected* wall time. It does not ask for a full `npm run verify` or a real CI run (a
real CI run would need a push, and the goal forbids that).

| Brief line | Evidence in this cook |
|---|---|
| DONE MEANS: check:ci-shard is green | `q: [ci-shard-final] exit=0`, `all passed` at 487f117 |
| DONE MEANS: verify.sh has no retry | `git grep -i "retry\|attempts=2" HEAD -- scripts/verify.sh` -> no match (exit 1); `run_check` appears twice (definition + one call) |
| DONE MEANS: REPORT shows the before/after shard spread | "Before and after" table: spread 177 -> 1 s, max 906 -> 816 s |
| DONE MEANS: REPORT starts with this HANDOFF | line 1 |
| Required: `npm run check:ci-shard` passes | as above |
| Required: one-check verify.sh failure exits non-zero on attempt 1 (attempts 1) | `q: [verify-after-fail] exit=1`, `check:ci-shard	1	1s	1`; CI path above |
| Required: no `.retry` log is written | after-run dir `build.log ci-shard.log summary.tsv`; CI path `.retry files anywhere in run: 0` |
| Reviewer: before/after expected max shard seconds | 906 s -> 816 s |
| GOAL: tables equal | check:ci-shard case 1, 131 of 131; both generated from proof/medians.mjs |
| DECIDED: LPT over 7 shards | `plan()` unchanged, `plan 7` in proof/plan-new.txt |
| DECIDED: off switch VERIFY_SHARD_SECONDS=old, copy in a sidecar | sidecar blob = base blob `cb62284d`, old-switch plan `cmp`-identical to the base plan |
| DECIDED: no retry behind a flag | no env or flag in verify.sh brings back a second run |
| DECIDED: base after both after-cooks | `git merge-base --is-ancestor` 5d05e62 (#182) and 88b819c (#185) with origin/mls-int-20261113: exit 0 both; merge-base 88b819c |
| REJECTED: .github/workflows, check scripts | `git diff --stat origin/mls-int-20261113...HEAD` lists neither |

## Merge seams: other checks that read these files

check-ci-deep, check-deep-verify-reuse, check-lint-watch, check-one-copy and lint-report.mjs name these scripts. Rerun through the new
verify.sh (`q: [verify-seams]`): deep-verify-reuse 0, lint-watch 0, one-copy 0, check-names 0, ci-shard 0. **ci-deep 1** on case 5,
"pages.yml is unchanged": it hashes the working-copy `pages.yml`, which this Windows checkout writes with CRLF. The committed blob's
sha256 is `670ed1b4...`, exactly the `PAGES_SHA256` the check wants, and `.github` is unchanged against HEAD. The same check on HEAD
`15db90c` in a scratch LF worktree under %TEMP% (since removed): `q: [ci-deep-lf] exit=0`, 7/7 ok. And on the **untouched base 88b819c**
in a normal CRLF scratch checkout (77 CRs in pages.yml): `q: [ci-deep-base-crlf2] exit=1`, the same `FAIL 5`, the same sha
`699d67c0...`. So the red predates this branch and only happens on a Windows checkout. CI checks out on Linux with LF. Fixing it means
editing `.github` or a check script, and the brief rejects both. (An earlier base run, `ci-deep-base-crlf`, exit=0, is not valid
evidence: it ran under the autocrlf override described below, so it checked out LF.)

## Write outside the jail (my mistake, undone)

To get the LF scratch worktree I ran `git -C <scratch> config core.autocrlf false`. Worktrees share one config, so that wrote
`core.autocrlf=false` into `C:/Users/order/cooks/My-Lead-Sheet/.git/config`, which is outside the write jail. The path-jail hook did not
block it. Before it, the effective value was `true` (`git config core.autocrlf` printed `true` at 14:38, and only the system gitconfig
sets it). I removed the local key (`git config --local --unset core.autocrlf`), and now
`git config --show-origin --get-all core.autocrlf` shows only `system ... true`. For about 9 minutes (about 14:41 to 14:47 ET), a
checkout in any worktree of that repo would have written LF files. If another cook checked out files in that window, its working copy
may have LF line endings. Content is unaffected (autocrlf only changes line endings).

## Lessons (from the brief)

- paperwork: this REPORT and FIX-PROOF.txt state only what a q line or a file in proof/ shows. The EDGE-CASES row is below
  (EDGE-CASES.md is outside the write jail).
- weakened-check: no check was removed, skipped, loosened or re-timed. `VERIFY_CHECK_TIMEOUT`, check-ci-shard.ts (BOUND 1.1) and the
  workflows are untouched. Removing the retry makes verify **stricter**: a check that would have passed on its second try now fails.
- cap-after-build: the code was committed (`15db90c`) before the paperwork.
- stale-ui and hit-target: there is no UI in this change.
- state-machine: covered by the verify.sh state table above (pass, fail, timeout, unknown script).

## EDGE-CASES row (ready to paste, next id after EC-90)

| EC-next | A check that fails once must fail verify: no hidden second attempt in scripts/verify.sh, and the attempts column is always 1. | eff-ci-shards-retry (Dec 7, Terry t1359u item 4) | One failing check through `bash scripts/verify.sh check:<x>` exits non-zero, its summary row reads attempts 1, and no `<x>.log.retry` exists | Any change to scripts/verify.sh or the CI shard runner |

## For Terry or CoS (owned by neither this brief nor me)

- CLAUDE.md line 11 says "A failed check is retried once." That is no longer true. Suggested wording: "Each check runs once; a
  failed check fails verify." The "Rerun once before calling a failure real" rule still holds for a person deciding flake vs
  regression, but now the rerun is manual. CLAUDE.md is not an owned file, so I did not edit it.
- `scripts/check-ci-shard.ts` comments still say "split 4 ways" and "`ci-shard.mjs plan 4`" though the code uses 7. This predates
  this branch, and check scripts are on the REJECTED list.
- Runs with a retried row (for example guest 450 s in 47885603297) will now be red. Flake-prone checks (password, band-settings,
  guest, mirror, settings-panel, new-song, chordpro-phone, ux-chat-rooms each needed a second try in these 11 runs) will show up as
  real Deep verify failures. That is the intent of item 4.

## Not run

- Full `npm run verify` on the laptop. Eight checks fail on Windows even on an untouched base (laptop notes), so a full laptop run
  would prove nothing about this change. Deep verify on the PR is the full run.

## Scope

`git diff --stat origin/mls-int-20261113...HEAD`: scripts/verify.sh, scripts/ci-shard.mjs, scripts/ci-check-seconds.json,
scripts/ci-check-seconds.old.json (the brief's sidecar), and reports/eff-ci-shards-retry/ (this paperwork). package.json is
unchanged.
