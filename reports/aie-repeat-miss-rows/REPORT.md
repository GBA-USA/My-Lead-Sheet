## HANDOFF
GOAL: Turn logged repeat misses into watch-only rows in scripts/check-one-copy.ts. Start from the dropped EDGE-CASES rows on PRs 182, 183 and 186 (and #165, EC-68) and the check:bands "Sam's Members" race. Add a row only where a static text pattern catches the miss; list the rest with the reason.
DECIDED: Terry t1389u (Dec 7 5:49 PM ET), AIE-talk pick 1. Opus high (judgment over review history). Watch-only for one batch. After import-setlist.
REJECTED: a blocking row; a new package; rows for paperwork or timing races.
Ruled out: fixing the EDGE-CASES write step or the bands race here; editing existing rows.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: fe8bf116; EC-68, EC-77; scripts/check-one-copy.ts:23-55 (table), :57-65 (`pending` prints FAIL, no exit change).
NEEDS TERRY: none
Decisions locked (planning grill): no product line applies; order only: step 3, with import-setlist, before the hold menus.
Context budget: 200K

# aie-repeat-miss-rows: watch-only rows for logged repeat misses

Branch `cook/aie-repeat-miss-rows`, base `ba4e48c` (= origin/mls-int-20261113). Laptop cook (Windows), Opus 5.5.
No product code changed. The only repo code change is a new `WATCH` table at the end of `scripts/check-one-copy.ts`
(42 lines added, 0 removed). The proof script is `reports/aie-repeat-miss-rows/proof/watch-proof.mjs`.

**poteto-mode:** the brief says to load `pstack:poteto-mode` first. The Skill tool refused it ("cannot be used with
Skill tool due to disable-model-invocation ... reserved for explicit user invocation"), so I worked the brief directly.

## What changed

`scripts/check-one-copy.ts` has a new block just before the final exit. It has its own table, `WATCH`. Each row
carries `watch: true`, a `what`, a `fix` and a `hits()` that returns `file:line` places. For each place it prints:

    WATCH <what>: <file:line>. Fix: <root-cause fix>

It never calls `check()` and never touches `failures`, so the exit code is the same with or without hits.
`ONE_COPY_WATCH=0` skips the whole block (any other value, or unset, keeps it on). I left the `ONE_COPY` table, its
loop, the `pending` handling and every later case alone. The diff against base is additions only: `git diff
--numstat ba4e48c -- scripts/check-one-copy.ts` prints `42 0`.

Why a separate table and not `watch: true` entries in `ONE_COPY`: those rows mean "this text lives only in its home",
and the loop that reads them is an existing case. The two misses below are a "must not appear" pattern (EC-67) and a
cross-file rule over `scripts/` and `package.json` (EC-79). Neither fits the home shape without editing the loop.

| Row | What it watches | Pattern | Fix it prints |
|---|---|---|---|
| W1 (EC-67) | an `import.meta.env` read with no `!import.meta.env \|\|` guard, in a src/ file a check can bundle with esbuild | any non-comment line in `src/` (not `src/main.tsx`) matching `import.meta.env.<name>` and not `!import.meta.env \|\|` | read the flag inside the effect behind `!import.meta.env \|\|`; only `src/main.tsx`, the Vite entry that no check bundles, may read it bare |
| W2 (EC-79) | a `scripts/check-<name>.ts` with no `check:<name>` in package.json, so verify and CI never run it | every `scripts/check-*.ts` whose `check:<name>` key is missing from `package.json` scripts | register it, or move its cases into a registered check and delete it |

`src/main.tsx` is exempt from W1 on purpose. Its three bare reads (`:40`, `:42`, `:43`) are in the Vite entry. No
check script bundles `src/main.tsx` with esbuild: `grep -n main.tsx scripts/*` finds only file lists in
check:build-once and fixtures in check:legal-audit.

## Misses sorted

| Logged miss | Times seen (PRs) | Static pattern? | Row or reason |
|---|---|---|---|
| EC-67: a VITE_ flag read from `import.meta.env` at module load or unguarded in an effect throws in every check that bundles src with esbuild | 2, PR #165: 4b5dceb `src/lazy-sheet.tsx:84` (effect read, plus `:33`), then 1bdb9eb `:79` (module load) turned check:setlist-builder and check:song-import red | yes: the read and its missing guard sit on one line | **W1**. It finds exactly those three lines in the real 4b5dceb and 1bdb9eb trees (Before/after below) |
| EC-79: a test-only knob's "unset keeps the default" fallback was untested in CI, because the one check that saw it (`scripts/check-usage-limits.ts`) is not in package.json | 2, PR #186: independent verifies at 619056d and a7d19d9 (P1 G1) | half: "a check script nothing runs" is static; "a fallback branch with no case" is not text | **W2** covers the unregistered script. The fallback half needs a case (check:api now has one), not a pattern |
| EC-68 class: a fix round leaves its EDGE-CASES row in REPORT.md or as bullets and never lands it in `cooks/EDGE-CASES.md` | 5+ PRs: #165 (verifies 25e4243 and 702e06c), #182 (e1d2863, P2 CLASS=paperwork), #183 (EC-76 left ready-to-paste), #186 (EC-77 unpasted at a9e5dea, EC-78 unpasted at 619056d and a7d19d9), #197 (079d747) | text, but not in this tree: `cooks/EDGE-CASES.md` sits outside the repo, and check-one-copy reads only `src/`, `worker/`, `scripts/` and package.json | no row: paperwork (REJECTED in the HANDOFF), and fixing the write step is ruled out |
| EC-66: a rolling FIX-PROOF.txt keeps an older round's `CHECK=` line, so the wrong check proves the fix | 1, PR #165 round 1 (fixed 31ec852) | text in `reports/<slug>/FIX-PROOF.txt` | no row: paperwork (REJECTED); seen once |
| EC-75: a check-name guard's old-marker word exempted the whole line, not its sentence | 1, PR #182 (643afa2 tests first, e1d2863 fix) | no: a logic bug inside a guard script; the bad line reads like any other | no row: covered by check:check-names K1 and K4 |
| EC-76: a workflow step that runs a helper did not pass every env var the helper reads | 1, PR #183 verify at ff0201d | yes, and a check already does it: check:deep-verify-reuse case 9 reads `deep-verify.yml` | no row: a second copy here would duplicate case 9, the kind of copy this check exists to stop |
| EC-77: a check taps a control that shows only after an async reply, after a fixed pause | 2 cases, PR #186 line (eff-codes-flake at ec3da67: check:new-song case 6, then case 5) | no: `settle()` and fixed waits are correct in most places; whether a reply gates the control is not in the text | no row: timing race (REJECTED) |
| EC-78: a merged sibling's per-minute cap trips a check that packs minutes of use into seconds; the sibling's new tables lack a privacy row | 1, PR #186 at 72e8e74 (from #189) | cap: no, it is runtime load. Privacy row: yes, and check:privacy already fails on a stored key with no `src/data-kinds.ts` row | no row: runtime load, and the static half is already a check |
| EC-65: a test driver's idle() missed a loader that renders nothing while its chunk loads | 1, PR #165 | no: timing | no row: timing race (REJECTED) |
| check:bands "Sam's Members" race: `scripts/check-bands.ts:274` reads Members once right after Back, before the band's member list arrives | named in the HANDOFF; no EDGE-CASES row | a one-shot read is text, but whether it races is timing | no row: timing race (REJECTED), and fixing it is ruled out here |

## Findings at head (watch lines, not failures)

W2 prints two WATCH lines at both base and head. Both are real gaps that predate this cook:

- `scripts/check-account-delete.ts` has no `check:account-delete` in package.json (last touched in 57ca3da,
  cook/account-delete).
- `scripts/check-usage-limits.ts` has no `check:usage-limits` (the EC-79 file itself; its cap cases now live in
  check:api).

This cook owns only `scripts/check-one-copy.ts`, so I did not register or delete either one. A later cook should do
one or the other for each.

W1 prints nothing at base or head. The current `src/lazy-sheet.tsx:74` read carries the guard.

## Tests (required cases)

`node reports/aie-repeat-miss-rows/proof/watch-proof.mjs <mode>`. Each copy is a `git archive` of a commit in the
temp folder, with HEAD's `scripts/check-one-copy.ts` (and `scripts/styles-text.ts`) written in. The worktree is never
edited. The script exits 1 if any expectation fails.

1. **Planted old miss prints WATCH, exit 0** (`watch`). The copy gets 1bdb9eb's `src/lazy-sheet.tsx` byte for byte,
   plus 4b5dceb's as `src/lazy-sheet-old.tsx`, imported from the copy's entry so the orphan row stays green.
   Result: exit 0, and W1 names `src/lazy-sheet-old.tsx:33`, `:84` and `src/lazy-sheet.tsx:79`. W2 names both
   unregistered checks, and no existing row FAILs.
2. **Removed, none, exit 0** (`watch`). A fresh HEAD copy with both checks registered in its package.json gives
   exit 0 and 0 WATCH lines.
3. **`ONE_COPY_WATCH=0` prints no WATCH line** (`off`). The planted copy gives exit 0 and 0 WATCH lines.
   `ONE_COPY_WATCH=1` on the same copy keeps all 5.
4. **Existing rows pass unchanged.** I ran base's check on the base tree and HEAD's check on HEAD, with WATCH lines
   dropped, and `diff` showed no difference: 41 `ok` lines, `all passed`, exit 0 at both.

## Before/after (hits per row)

The `hits` mode runs HEAD's check on a ref's tree. On older trees the FAIL lines come from existing rows that were
added after that commit. They are not watch rows.

| Tree | W1 (EC-67) hits | W2 (EC-79) hits | ok / FAIL lines, exit |
|---|---|---|---|
| 4b5dceb (PR #165, first miss) | 2: `src/lazy-sheet.tsx:33`, `:84` | 0 | 31 / 19, exit 1 |
| 1bdb9eb (PR #165, second miss) | 1: `src/lazy-sheet.tsx:79` | 0 | 31 / 19, exit 1 |
| 619056d (PR #186 verify) | 0 | 1: `scripts/check-usage-limits.ts` | 39 / 2, exit 1 |
| ba4e48c (base) | 0 | 2 | 41 / 0, exit 0 |
| 4846920+ (PR head) | 0 | 2 | 41 / 0, exit 0 |

The product code is the same at base and head, so the counts match. On the two trees where each miss actually
happened, the rows catch it.

## Cook lessons

- weakened-check: no existing row, case, loop or exit path was edited. The diff is `42 0` (additions only). Rule flips:
  none. REPIN-NEEDED: none.
- stale-ui, hit-target, state-machine, data-shape: do not apply. No product code, screen or saved data changed.

## Checks run (laptop, Windows; only the briefed ones)

The worktree had no `node_modules`, so I ran `npm ci` first (q `[npm-ci] exit=0`). There is no `lint` script in
package.json, only the watch-only `lint:report`, so I ran that instead: `lint: 0 errors, 0 warnings; format: 1 files
differ`. The one file is `scripts/check-one-copy.ts`, and every prettier hunk left in it sits at lines 42 to 211:
the existing ONE_COPY rows and older cases, which already differed at base. The new WATCH block and the proof script
are prettier-clean. Reformatting the old rows would edit existing rows, which the brief forbids.

Lint, as tool output:

- `npm run lint` prints `npm error Missing script: "lint"` (exit 1). `node -e` on package.json prints
  `has "lint": false | lint-like: lint:report`.
- `scripts/lint-report.mjs:1-3` calls itself "the watch-only lint and format report" that "always exits 0".
- `git blame` on each line where prettier still differs in `scripts/check-one-copy.ts`: 42 and 44 come from
  f5492ad, 47 from f4dd0c1, 56 from 90e7a5b, 70, 73 and 75 from 43c12c4, 77 from ba13d73, and 211 from 92fd3ac.
  All are base commits. None of this branch's commits (4846920, 0cdbaf5, c4e5d3d, 0abc452, ecbaf0b, and this one)
  owns a differing line.
- Brief line 37: "No edit to an existing check row or case." HANDOFF line 7: "Ruled out: ... editing existing rows."

## Static-pattern probe for the two named misses with no row

`node reports/aie-repeat-miss-rows/proof/watch-proof.mjs probe` (q `[probe] exit=0`, `all passed`). It tries the
closest static patterns rather than just asserting that none exists. It then writes both candidates into a temp copy
of `scripts/check-one-copy.ts` as real watch rows and runs the check itself:

- **Clean checkout (no ledger beside it, as in CI), with a dropped row `EC-999` planted at
  `reports/planted-dropped-row/EDGE-CASES-row.md`:** exit 0. The bands candidate prints **29 WATCH lines for 1
  logged race (28 false alarms)**. The EC-68 candidate prints **0 lines**: it misses the planted dropped row.
- **Control, the same copy with a ledger placed beside it (the laptop's `cooks/` layout):** the same EC-68 candidate
  does flag `reports/planted-dropped-row/EDGE-CASES-row.md EC-999`. The code works; the ledger's location outside
  the repo is what blinds it.

| Miss | Candidate pattern | Hits | Why it cannot be a row |
|---|---|---|---|
| check:bands "Sam's Members" race (`scripts/check-bands.ts:274`) | P1 `assert.*(await members()` | 4 in 1 file (234, 248, 274, 281) | Masking the strings leaves 1 distinct text shape: the racy read looks exactly like the three that never raced |
| same | P2 any one-shot `assert.(deepEqual\|equal)(await fn()` | 339 in 39 files | 1 logged race in 339 hits |
| same | P3 P2 within 2 lines after a `click(` or `view(` | 29 in 14 files | 1 logged race in 29 hits. The race is timing (the reply lands after the read), not text. The HANDOFF also REJECTS rows for timing races and rules out fixing this race here |
| EC-68 (an EDGE-CASES row left in REPORT and never landed) | an EC id in a `reports/*/EDGE-CASES-row*.md` that is missing from `cooks/EDGE-CASES.md` | 18 row files in the tree; 0 ledger files tracked; no ledger beside a clean checkout | The pattern must read `cooks/EDGE-CASES.md`, which lives outside the repo, so CI and every clean checkout would run it on nothing. It is also paperwork, which the HANDOFF REJECTS |

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| misses sorted | "Misses sorted" table above, naming PRs #165, #182, #183, #186, #197 | 10 misses: 2 rows (W1, W2), 8 with reasons |
| no-row misses probed | `watch-proof.mjs probe` (candidates run as real rows in a copy of the check) | q `[probe] exit=0`. Bands candidate: 29 WATCH lines, 28 false alarms. EC-68 candidate: 0 lines in a clean checkout despite a planted dropped row; sees it only with a ledger placed beside the copy |
| watch-only | planted copy shows WATCH, exit 0 -> `tool-logs/watch.log` | q `[watch] exit=0`. Planted: 5 WATCH lines, exit 0. Removed: 0 WATCH lines, exit 0. `all passed` |
| off switch | ONE_COPY_WATCH=0 -> `tool-logs/watch-off.log` | q `[watch-off] exit=0`. 0 WATCH lines, exit 0 (`=1` keeps 5). `all passed` |
| before/after | hits per row at base and PR head (`hits` mode, logs `*-hits-ba4e48c.log`, `*-hits-HEAD.log`) | W1 0/0, W2 2/2. Old miss trees: W1 2 at 4b5dceb, 1 at 1bdb9eb; W2 1 at 619056d |
| existing rows unchanged | base check at base vs head check at head, WATCH lines dropped, `diff` | identical, 41 ok, exit 0 both |
| check:one-copy | `npm run check:one-copy` | q `[one-copy] exit=0`, `all passed` |
| build | `npm run build` | q `[build] exit=0` |
| check:portable | `npm run check:portable` | q `[portable] exit=0`, "check:portable passed" |
| lint | no `lint` script (`grep -c '"lint"' package.json` = 0); `npm run lint:report`; eslint and prettier on the changed files | q `[lint-report] exit=0`, 0 errors, 0 warnings. eslint on both changed code files exits 0. Prettier on the proof script exits 0. Prettier on `scripts/check-one-copy.ts` exits 1 at base `ba4e48c` and exits 1 at head: the format delta is zero, and every hunk left is in the old rows (lines 42 to 211) |
