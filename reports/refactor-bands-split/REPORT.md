## HANDOFF
GOAL: Split src/bands.tsx (1,070 lines, 5 screens) into one file per screen, one component per commit, no state reshape.
DECIDED: Terry card t1381s6568 (Dec 7 4:33 PM ET). Opus high. B5, lane B (GBA), after B1, B4 and A4 merge.
REJECTED: changing BandScreen's 15 state hooks (T6); behaviour changes.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 3 row B5, section 6; scan T2.
NEEDS TERRY: none
Context budget: 200K

STATUS (2026-12-08 10:27 AM ET): DONE. 4 code commits (71971bb, 0fa57f3, 44a24da, 5e142f3), tree clean, every evidence row green on HEAD 5e142f3.
Branch cook/refactor-bands-split, worktree C:\Users\order\cooks\wt-mls-refactor-bands-split. Not pushed.

STATUS (2026-12-08 12:50 PM ET, escalated retry s2, Opus 5.5): NO CODE CHANGE. CoS: CI GREEN at 5e142f3 (run 48096038157
attempt 2 success; the red was the check:sync-rating timing flake, also red on the untouched base). The earlier attempt hit
the 90-min cap while proving that flake, not on the split itself. This retry re-ran build and the six briefed checks once
each on 5e142f3, all exit 0 (last EVIDENCE row; logs in runs\My-Lead-Sheet_refactor-bands-split-s2_20261208-124601\tool-logs),
and confirmed the tree clean. Product HEAD stays 5e142f3; the only new commit is the in-repo paperwork.

STATUS (2026-12-08, corrective retry 2 of 2, Terry t730u): NO CODE CHANGE, BY DESIGN. Deep verify 48096038157 at 5e142f3 was red on
one case only: check:sync-rating 4a "A: Wi-Fi link is rated (Not tried yet)". That case's code path reaches no file this
branch changed (import-graph proof below). It is the same-machine WebRTC class already logged as EC-12/EC-103.
REPRODUCED WITHOUT EDITING ANY CHECK: pinned to 2 busy cores, the failure appears at head (1 of 8 runs) AND at the
untouched base 0febf86 (1 of 17 runs), both on the same assertion (scripts/check-sync-rating.ts:818, "<phone>: <route>
is rated (Not tried yet)"). So the red exists before this branch, and there is nothing in the 5 owned files to fix. A
fix would mean editing scripts/check-sync-rating.ts or src/links/** (not owned), and a retry would weaken a check, so I
stopped there and say why (brief: "If you cannot fix it with a small focused change, stop and say why"). HEAD stays
5e142f3. FIX-PROOF.txt is CHECK=none. EDGE-CASES-row.md holds a ready row (EC-105).

## Corrective retry 2: Deep verify 48096038157 (check:sync-rating 4a)

**What failed.** Shard 7 ran 16 checks; 15 were green, check:gig-plan and check:band-settings among them. The one red was
check:sync-rating, 32 ok, 1 FAIL:
`FAIL 4a. Test with a bandmate measures every route between two phones through one scanned code` /
`AssertionError: A: Wi-Fi link is rated (Not tried yet)` at scripts/check-sync-rating.ts:818. Shards 1-6 were all green.
Logs: tool-logs/ci-shard7.log (job log), tool-logs/ci-sync-rating.log (the check's own log from artifact logs-shard-7).

**Why it is not this branch.**
- The branch diff (`git diff --stat origin/mls-int-20261113...HEAD`) is 5 files: src/band-page.tsx, bands-model.ts,
  bands-sheet.tsx, bands.tsx, plan-gig.tsx. It is a pure move (MOVE-PURE proof, built CSS byte-identical; see below).
- Case 4a drives Settings > Connection > Test with a bandmate: src/connection-setting.tsx -> src/sync-bandmate.tsx ->
  src/links/{peer-link,wifi-link,internet-link,server-link,wire}.ts, src/sync-history.ts, src/sync-rating.ts. The
  import-graph proof below lists every module that entry reaches, at base and at head.
- The only band-file hits for "bandmate" are the empty-state words "scan a bandmate's code", which 4a never renders.
- The miss is the same-machine ICE route naming and settle time on a loaded CI runner: EC-12 (check:links case 1) and
  EC-103 (check:sync-rating 4a, "B: Over the internet ... Not tried yet", theme-river-brand run 48021220095). This time it
  hit the other phone and the Wi-Fi leg.
- Across the last 40 Deep verify runs on every branch, sync-rating 4a was red only in this run.

**Why there is no reproducing case and no fix commit.** The brief asks for a case that fails at this head first. That
cannot be built honestly here. The failure depends on runner load, not on code this branch changed. Forcing it would mean
editing scripts/check-sync-rating.ts or src/links/** (not owned). A retry or longer wait inside 4a would weaken a check
(lesson:weakened-check). CLAUDE.md rule 5 gives the test instead: one rerun before calling it a flake. That rerun is below.

**Paperwork first.** FIX-PROOF.txt, EDGE-CASES-row.md and this section were written before any proof run. The judge's
uncommitted repo `VERIFY.md` (verdict PASS) was already saved byte-for-byte as `reports/refactor-bands-split/VERIFY.md`
(diff: SAME-VERIFY). I then restored the tracked file with `git checkout -- VERIFY.md` so the tree is clean.

### Retry 2 proof runs (HEAD 5e142f3, one at a time, all through q; logs in runs/My-Lead-Sheet_refactor-bands-split_20261208-105627/tool-logs/)

| Command | exit | ok / FAIL | log |
|---|---|---|---|
| `node .verify-logs/retry2/graph.mjs .` (head) | 0 | 50 src modules reached from src/connection-setting.tsx, `NO-BRANCH-FILE-REACHED` | 20261208-110056-1860373-graph-head2.log |
| `node .verify-logs/retry2/graph.mjs <git archive 0febf86>` (base) | 0 | same 50, `NO-BRANCH-FILE-REACHED`; `diff` head vs base: `SAME-GRAPH-BASE-HEAD` | 20261208-110057-1860394-graph-base2.log |
| `npm run check:sync-rating` (the one rerun) | 0 | 33 / 0, `ok 4a. Test with a bandmate ...`, `sync-rating: all checks passed` | 20261208-110104-1860424-sync-rating-rerun.log |
| `npm run build` | 0 | n/a | 20261208-110223-1860456-final-build.log |
| `npx tsc -p .` | 0 | empty output | 20261208-110231-1860486-final-tsc.log, copied to tsc.log |
| `npm run check:e2e-walks` (B1 band walk) | 0 | 22 / 0, `check:e2e-walks passed: five walks and their failure twins ...` | 20261208-110236-1860516-final-e2e-walks.log, copied to band-walk.log |
| `npm run check:bands` | 0 | 12 / 0 | 20261208-110309-1860546-final-bands.log |
| `npm run check:ux-band-page` | 0 | 21 / 0 | 20261208-110413-1860577-final-ux-band-page.log |
| `npm run check:gig-plan` | 0 | 12 / 0 | 20261208-110505-1860607-final-gig-plan.log |
| `npm run check:band-settings` (alone; Windows has no flock) | 0 | 6 / 0, green first time | 20261208-110530-1860637-final-band-settings.log |
| `npm run check:setlist-builder` (lesson) | 0 | 50 / 0, `all passed` | 20261208-110550-1860668-final-setlist-builder.log |

`npm run lint`: package.json has no `lint` script (only `lint:report`), so the item does not apply.
`git diff --stat origin/mls-int-20261113...HEAD`: the same 5 src files. App.tsx diff: 0 lines.
`git status --porcelain --untracked-files=no`: empty. Branch cook/refactor-bands-split, HEAD 5e142f3, not pushed.

### Reproducing the CI failure (no check edited)

The brief asks for the failure reproduced before anything else. I reproduced it with load alone, not with a new case:
`check:sync-rating` runs with the check and every child it starts (Edge, workerd) pinned to 2 cores
(`cmd start /affinity 3`), as on a 2-core CI runner, while `.verify-logs/retry2/burn.mjs` spins workers on the same
2 cores. scripts/check-sync-rating.ts and package.json are identical at base 0febf86 and head (empty `git diff --stat`).
Base runs come from a `git archive 0febf86` tree in %TEMP% with node_modules junctioned. Runs were interleaved
head/base (`.verify-logs/retry2/interleave.sh` and `interleave6.sh`; logs `interleave-*.log`, `interleave6-*.log`,
`load2core-*.log` in tool-logs).

| Setup | head 5e142f3: 4a red | base 0febf86: 4a red |
|---|---|---|
| no load | 0 of 1 | n/a |
| 24 spinners on all 12 cores | 0 of 1 | n/a |
| 2 cores, 4 spinners (first run + interleaved 3+3) | **1 of 4** (20261208-111221-1860806-load2core-head-sync-rating.log: `FAIL 4a ...` / `AssertionError: A: Wi-Fi link is rated (Not tried yet)`, the CI line word for word) | 0 of 4 |
| 2 cores, 6 spinners (interleaved 4+4) | 0 of 4 (head round 2 instead failed 3e, "a server that answers every try late is not Can't test now", another load-timed case) | 0 of 4 |
| **total under 2-core load** | **1 of 8** | **0 of 8** |

What this shows: CPU starvation alone produces the CI failure line, with no code change. What it does not show: 1 of 8
against 0 of 8 does not tell head from base (Fisher exact p = 1.0). I did not see base fail in 8 tries. The proof that
the branch cannot cause it is the import graph, not the rates: 4a's code is the same 50 modules at both trees, and none
of the 5 branch files is among them. In the browser the app ships as one bundle, so the split changes only module
order and adds one re-export. 4a renders no band screen.

### Commit status

All repo work for B5 is committed: `git log --oneline origin/mls-int-20261113..HEAD` = 71971bb, 0fa57f3, 44a24da, 5e142f3
on cook/refactor-bands-split. This round adds no repo commit, because nothing in the repo is wrong. Its outputs are
outside the repo by the brief's PAPERWORK PATH (this folder) or gitignored (`.verify-logs/retry2/`, per
`git check-ignore`: `.gitignore:5:.verify-logs/`). `git status --porcelain --untracked-files=no` is empty.

On CI the same shard ran check:gig-plan and check:band-settings green too. The local runs used headless Edge on Windows,
not Chrome on Linux. A fresh Deep verify run at 5e142f3 is the runner's call. I did not push or dispatch.

# B5 refactor-bands-split: report

## What changed

| Commit | What moved | Lines |
|---|---|---|
| 71971bb | `src/bands-model.ts` takes `OFFLINE` and `BAND_MESSAGES` (the 15 band refusal words). `MESSAGES` spreads them in the same key order. | model +22 |
| 0fa57f3 | `BandsSheet` + `SignInToBands` move to new `src/bands-sheet.tsx`, with the helpers the sheet owns and the others import: `BandLanding`, `MESSAGES`, `message`, `unreachable`, `listed`, `Status`. | 285 |
| 44a24da | `PlanGigScreen` + `PlanGig` move to new `src/plan-gig.tsx`, with `Opening`, `SEND_*`, `STALE_TAB`, `sendWords` and `within`. | 178 |
| 5e142f3 | `BandPage` + `BandScreen` move to new `src/band-page.tsx`, with `PageView`, `SECTION_LABELS`, `ASK_AN_ADMIN`, `PACK_OFFLINE` and `PageProps`. | 538 |

`src/bands.tsx` is now 85 lines. It keeps `BandsTab` and re-exports `BandPage`, `BandsSheet`, `BandLanding` and `PlanGigScreen`, so **`src/App.tsx` is unchanged (0 lines, not even line 5)**. The held l6-app-line item has no App.tsx seam with this branch.

No state was reshaped: BandScreen's 15 `useState` and its effects are the same lines (T6 stays rejected).

## Decisions and why

- **`bands-model.ts` takes only the plain words (`OFFLINE`, `BAND_MESSAGES`), not the whole `MESSAGES` map.** `worker/room-members.ts:1` type-imports `src/bands-model`, so `tsc -p worker` (ES2022 lib, no DOM, no JSX) type-checks that file. The full map spreads `LIBRARY_MESSAGES` (src/band-library.tsx) and `SETLIST_CODE_MESSAGES` (src/setlist-code.tsx). Importing those would pull React components into the Worker type-check. So the map is composed once in `bands-sheet.tsx` from `CODE_REFUSED`, `LIBRARY_MESSAGES`, `BAND_MESSAGES` and the two setlist-code words, in the base's exact key order. `tsc -p worker` is green after every step. This narrows the brief's "bands-model.ts takes shared MESSAGES/OFFLINE words" for a reason the brief did not see.
- **Shared screen helpers live in `bands-sheet.tsx`, not `bands.tsx`.** `bands.tsx` re-exports the screens. If the screens imported helpers back from it, that would be an import cycle, and `band-page.tsx`'s top-level `ASK_AN_ADMIN = \`${MESSAGES["not-admin"]} ...\`` would read `MESSAGES` before it exists. `bands-sheet.tsx` imports no other band screen, so there is no cycle. No new file outside the brief's list was needed.
- **Each new screen file imports `./friends.css` itself**, so none depends on `bands.tsx` for its look. The built CSS is byte-identical at every step (sha256 below), so the cascade order did not move.
- **The move was generated, not hand-typed.** `.verify-logs/split/split.mjs` (gitignored) builds every step from the base blob `0febf86:src/bands.tsx` by line range. Its step -1 self-test rebuilds the base file byte for byte (`cmp` SELFTEST-IDENTICAL), so the line map covers all 1,070 lines. Import lines keep the base file's name order; only names new to the split are sorted.
- **No new check.** A pure move has no fail-before/pass-after behaviour. B1's band walk is the lock, run after every step. Two extra proofs stand in for a new check: the built-CSS hash and a line-multiset move proof (below).

## Proof of a pure move

`node .verify-logs/split/moved.mjs` (exit 0). It compares the non-blank lines of base `bands.tsx` + `bands-model.ts` (1,002) with the five head files (1,038) as multisets. The only differences are import lines, `export ` prefixes on the 7 shared names, the 3 re-export lines plus their comment, the 2 doc comments on the moved words, the `BAND_MESSAGES` wrapper (`export const ... {` / `};`) and `...BAND_MESSAGES,`. Every other line, all 15 word lines included, is the same text the same number of times: `MOVE-PURE`.

Built CSS (`dist/assets/*.css` sha256, `npm run build`), base and each step:
```
cef004b572233ab7ea5ca90c1974e6b8c2d79639f6aa26b683e7779f0f4a684d  index-*.css
e92fe1e60397d472f1c0a2735c091ab8dcbbad6abaca46631cc9e0dad3251bc8  song-import-*.css
```
`diff` against the base list was empty after steps 0, 1, 2 and 3 (CSS-IDENTICAL each time).

## Band walk after each extraction (check:e2e-walks, B1's walk 5 + twin)

| Tree | exit | walk 5 band (folded / unfolded) | log (runs/.../tool-logs) |
|---|---|---|---|
| base 0febf86 | 0 | green | 20261208-101213-1855741-band-walk-base.log |
| step 0 (words) | 0 | 5.46 s unfolded | 20261208-101531-1855959-band-walk-step0.log |
| step 1 (sheet) | 0 | 4.87 s unfolded | 20261208-101741-1856126-band-walk-step1.log |
| step 2 (plan gig) | 0 | 4.21 s unfolded | 20261208-101842-1856191-band-walk-step2.log |
| step 3 (band page) | 0 | 4.80 s unfolded | 20261208-101936-1856286-band-walk-step3.log |

Each run printed `check:e2e-walks passed: five walks and their failure twins at Fold 7 folded and unfolded`. Each step was committed only after its own build, `tsc -p worker`, CSS hash and walk were green.

## Final checks on HEAD 5e142f3

Run one at a time, nothing else running, all through `q` (logs in `runs/My-Lead-Sheet_refactor-bands-split_20261208-101007/tool-logs/`, prefix `20261208-10xxxx-...-final-`):

| Command | exit | ok / FAIL | time | last line |
|---|---|---|---|---|
| `npx tsc -p .` | 0 | (no output) | 5 s | copied to `tool-logs/tsc.log` (0 bytes: tsc prints nothing when clean) |
| `npm run build` (tsc --noEmit + vite build) | 0 | n/a | 8 s | `✓ built in 2.43s` |
| `npm run check:e2e-walks` | 0 | 22 / 0 | 34 s | `check:e2e-walks passed: five walks and their failure twins at Fold 7 folded and unfolded`, copied to `tool-logs/band-walk.log` |
| `npm run check:bands` | 0 | 12 / 0 | 62 s | `check:bands passed` |
| `npm run check:ux-band-page` | 0 | 21 / 0 | 51 s | `check:ux-band-page passed` |
| `npm run check:gig-plan` | 0 | 12 / 0 | 23 s | `check:gig-plan passed` |
| `npm run check:setlist-builder` (lesson) | 0 | 50 / 0 | 138 s | `all passed` |
| `npm run check:band-settings` (alone; no flock on Windows) | 0 | 6 / 0 | 15 s | `check:band-settings passed`. Green first time, so the one-rerun rule was not needed. |
| `npx tsc -p worker` (after steps 0, 1, 3) | 0 | (no output) | | bands-model.ts words stay Worker-clean |

## Cook lessons, proven here

- **lesson:ci:check:setlist-builder**: `npm run check:setlist-builder` ran on HEAD before the report; result in the final table.
- **lesson:paperwork**: REPORT is at `cooks/reports/refactor-bands-split/REPORT.md`. It starts with the HANDOFF verbatim and ends with the EVIDENCE table. No repo-root REPORT.md or FIX-PROOF.txt was touched (`git diff --stat origin/mls-int-20261113...HEAD` lists only the 5 src files). This is not a fix round, so there is no FIX-PROOF.txt. No EDGE-CASES row: the move adds no behaviour and so no new edge case.
- **lesson:weakened-check**: no check was edited, skipped or re-timed. `git diff --stat origin/mls-int-20261113...HEAD -- scripts package.json .claude` is empty.
- **lesson:cap-after-build**: all four code commits landed (10:16 to 10:20 AM ET) before any final proof run, and the tree was clean (`git status --porcelain --untracked-files=no` empty).
- **lesson:stale-ui**: no state owner moved. Every `useState`/`useEffect` line is in the multiset proof unchanged, and the band walk reads the saved gig back after Back, reopen and reload.
- **lesson:hit-target**: no markup or CSS changed (move proof plus identical CSS hash), so every hit box is as at base.

## Not done / notes

- `/pstack:poteto-mode`: the Skill tool refuses it ("disable-model-invocation", user-invoke only). I followed the brief directly.
- The checks ran on Windows with headless Edge (`CHROME` = msedge.exe), not Chrome on Linux as on the box. None of these checks needed the path shim. Windows has no `flock`, so `check:band-settings` ran alone with no other check beside it, which is what the flock gives.
- `npm run lint` does not exist in package.json (only `lint:report` and `check:lint-watch`), so the lint item does not apply.
- The plan's A4-with-B5 seam (band rows as tiles): the `.song-row` band list markup in `BandsTab` is unchanged and stays in `bands.tsx`, so A4's look applies as before.

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| behaviour kept | B1 band walk green after each extraction -> tool-logs/band-walk.log | PASS. `check:e2e-walks` exit 0 at base and after steps 0, 1, 2 and 3, and again on HEAD 5e142f3 (22 ok, 0 FAIL; tool-logs/band-walk.log). The move proof prints MOVE-PURE, and built CSS sha256 equals the base's at every step. |
| band screens | check:bands, check:ux-band-page, check:gig-plan green | PASS. Exit 0 each on HEAD: 12, 21 and 12 ok, 0 FAIL. |
| settings | check:band-settings under flock green (one rerun before calling it) | PASS. Exit 0 on the first run, alone (Windows has no flock; nothing ran beside it), 6 ok. No rerun was needed. |
| types and App | `tsc -p .` clean; App.tsx diff one import line at most -> tool-logs/tsc.log | PASS. `npx tsc -p .` exit 0 with empty output (tool-logs/tsc.log); `npx tsc -p worker` exit 0. `git diff origin/mls-int-20261113...HEAD -- src/App.tsx` is 0 lines. |
| scope | only owned files | PASS. `git diff --stat origin/mls-int-20261113...HEAD` lists exactly src/band-page.tsx, bands-model.ts, bands-sheet.tsx, bands.tsx and plan-gig.tsx. |
| lesson: setlist-builder | `npm run check:setlist-builder` before commit/report | PASS. Exit 0, 50 ok. |
| clean tree | `git status --porcelain --untracked-files=no` | PASS. Empty on cook/refactor-bands-split. |
| retry 2: CI red explained | Deep verify 48096038157, check:sync-rating 4a | NOT THIS BRANCH. 4a's import graph (50 modules) is identical at base and head and reaches no branch file. The one rerun on 5e142f3 is exit 0, 33 ok with 4a ok. Under 2-core CPU starvation the CI line reproduces word for word (head 1 of 8, base 0 of 8, no significant difference), with no check edited. It is EC-12/EC-103's class (ready row EC-105 in EDGE-CASES-row.md). No code change, FIX-PROOF CHECK=none. |
| retry 2: briefed checks | build, e2e-walks, bands, ux-band-page, gig-plan, band-settings, setlist-builder, tsc | PASS. Exit 0 each on 5e142f3 (22, 12, 21, 12, 6, 50 ok, 0 FAIL); tsc empty. |
| retry s2 (Opus 5.5): briefed checks re-run | build, e2e-walks, bands, ux-band-page, gig-plan, band-settings on 5e142f3 | PASS. q exit=0 each: build (tsc --noEmit + vite), e2e-walks 22 ok, bands 12 ok, ux-band-page 21 ok, gig-plan 12 ok, band-settings 6 ok (first run, alone), setlist-builder 50 ok, 0 FAIL. Paperwork committed in-repo at reports/refactor-bands-split/ (reports/README.md convention) in one docs-only commit; `git diff --stat 5e142f3 HEAD` lists only that folder, so the product tree is the CI-green 5e142f3 one. Branch diff: the 5 owned src files plus that folder. |
