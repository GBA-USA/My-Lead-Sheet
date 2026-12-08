## HANDOFF
GOAL: Fix round for the PR #192 verify at 6a85f07 (P2 CLASS=paperwork): EDGE-CASES.md has no row for this cook.
DONE: the row is paste-ready as EC-80 in `reports/refactor-styles-split/EDGE-CASES-rows.md` and below. The edge case it names is now a registered check, check:styles-text S11.
NEEDS CoS: paste the EC-80 row after EC-79 in `C:\Users\order\cooks\EDGE-CASES.md`, byte for byte. The path jail blocks that write from this worktree, so I did not attempt it. After the paste, `node reports/refactor-styles-split/proof/edge-row.mjs` passes every line.
NEEDS TERRY: none

## Fix round 1 (PR #192 verify at 6a85f07)

### Exact failing items

- [x] ### P2. CLASS=paperwork. EDGE-CASES.md has no row for this cook. FIXED on the branch side in the fix-round commit on top of 6a85f07 (`reports: PR #192 fix round, EC-80 row and check:styles-text S11`). Proof is `reports/refactor-styles-split/proof/edge-row.mjs`. The last step, the paste into cooks/EDGE-CASES.md, is the CoS's: that file is outside the path jail.

The row:

| EC-80 | A CSS file cut by line number at brace depth 0 can still fall inside a selector list. The slice above ends on `.song-list,`, the slice below opens at `.setlists {`, and the build ships `.song-list,{}`, so `.song-list` loses list-style, margin and its safe-area padding. A depth-only seam check passes it. | PR #192 refactor-styles-split (A2, Dec 7): the brief's seam 978/979 in src/styles.css (line 978 `.song-list,`, line 979 `.setlists {`). The cook caught it with an esbuild before/after and cut at 977/978. The verify at 6a85f07 (P2 CLASS=paperwork) found no row here; the fix round added the registered case. | check:styles-text S11 seams: every slice src/styles.css imports opens and closes at depth 0 and ends on `}`. The brief's literal cut fails S11 on src/song-controls.css (reports/refactor-styles-split/proof/mutate-seam.mjs), and the built CSS hash must still equal base. | Any split, move or re-slice of CSS by line number: src/styles.css, tokens.css, base.css, song-controls.css, lists.css, gig-live.css, sheet.css, sheet-extras.css, or a new slice behind the hub. |

### Test first

`proof/edge-row.mjs [tree] [edge-cases.md]` has two parts. Part A checks that the branch carries a paste-ready row: one row, 5 columns, the next free id, named in the HANDOFF, the same bytes in REPORT.md, and FIX-PROOF.txt opening with CHECK=/CLASS=/WHY=. Part B checks that the row is in EDGE-CASES.md.

| run | result | log |
|---|---|---|
| 6a85f07, real EDGE-CASES.md | exit 1, 13 FAIL (no numeric row, no id, HANDOFF silent, no CHECK= lines, part B missing) | `*-edge-row-before.log` |
| fix, real EDGE-CASES.md | part A all ok, part B 1 FAIL (waits on the CoS paste) | `*-edge-row-after.log` |
| fix, a temp copy of EDGE-CASES.md with the row appended | exit 0, all ok | `*-edge-row-pasted.log` |

### Make it impossible

The paperwork miss itself cannot be encoded in this repo, because EDGE-CASES.md lives outside it, so FIX-PROOF.txt says CHECK=none. The edge case the row is about is now encoded. The row's "test that must exist" used to be a one-off slice-depth script in the cook's tool-logs. Now it is check:styles-text S11. For each slice the real hub imports, S11 strips comments and strings and checks that the brace depth never drops below 0, ends at 0, and that the slice ends on `}`.

- At 6a85f07 plus S11: `npm run check:styles-text` exit 0. All 7 slices are ok, and every earlier case still passes (`*-styles-text-2.log`).
- Mutation, the brief's literal 978/979 cut (`.song-list,` moved to the end of song-controls.css): exit 1. The only FAIL is S11 on src/song-controls.css, with `depth 0, lowest 0, ends "...break-word; } .song-list,"`. A depth-only check would have passed this cut. Both files are restored byte for byte (`proof/mutate-seam.mjs`, `*-mutate-seam-2.log`).
- My first S11 draft blanked strings before reading the hub's `@import` paths, so it read the hub as one slice and failed at head. The mutation run reported that failure as "caught", so mutate-seam.mjs now accepts only a single FAIL that names song-controls.css.

No check was removed, skipped, loosened or re-timed. S11 is appended to check-styles-text.ts after S7. Reruns: `npm run build` exit 0, and the built CSS is still `index-D7aFhzII.css`, sha256 `8ae6fec1582a8370…`, the base hash (`*-build.log`). check:styles-text exit 0. Nothing else was run, as the brief asks. The three COOK LESSONS that apply: paperwork (the row check above), weakened-check (S11 only adds), and cap-after-build (committed before the report pass). stale-ui, hit-target and state-machine do not apply to a stylesheet move.

## Original HANDOFF (A2 cook)
GOAL: Split src/styles.css into 7 contiguous slices behind an `@import` hub, in source order, with byte-identical built CSS.
DECIDED: Terry card t1381s6568 (Dec 7 4:33 PM ET). Opus high. A2, lane A (CaptainAwesome), after A1 refactor-styles-lock merges. Base origin/mls-int-20261113. No new tokens, no rule changes.
REJECTED: regrouping out of source order; a src/styles/ subfolder (blinds check:ux-theme-tokens); moving rules into feature CSS; editing main.tsx.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 3 row A2; REPORT-refactor-scan-20261207.md T1 (seams).
NEEDS TERRY: none
Context budget: 200K

# REPORT: refactor-styles-split (A2)

Branch `cook/refactor-styles-split`, base `origin/mls-int-20261113` at 351a5ef (A1 #188 is merged there).
Code commit 737d4d6. Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_refactor-styles-split_20261207-200442\tool-logs\`.

## What changed

`src/styles.css` is now 7 `@import` lines. The 1,824 lines moved, byte for byte, into 7 files in `src/`, in source order:

| slice | lines of the old file | lines |
|---|---|---|
| src/tokens.css | 1-275 | 275 |
| src/base.css | 276-462 | 187 |
| src/song-controls.css | 463-**977** | 515 |
| src/lists.css | **978**-1059 | 82 |
| src/gig-live.css | 1060-1360 | 301 |
| src/sheet.css | 1361-1576 | 216 |
| src/sheet-extras.css | 1577-1824 | 248 |

No rule, token, selector or whitespace changed. `main.tsx`, `scripts/`, `package.json`, `index.html`, `public/` and the other CSS files are untouched.

## One deviation from the brief: the song-controls / lists seam is one line higher

The brief says song-controls 463-978 and lists 979-1059. Line 978 is `.song-list,` and line 979 is `.setlists {`: one rule written over two lines. Brace depth there is 0, so a depth-only check passes it, but the cut leaves a dangling `.song-list,` at the end of song-controls.css. esbuild, minified, in temp (log `*-seam-978.log`):

- literal 978/979 cut: `...break-word}.song-list,{}.setlists{list-style:none;...` (`.song-list` loses list-style, margin and its safe-area padding)
- committed 977/978 cut: same bytes as base

So the cut moved to the blank line 977, and the whole rule goes to lists.css. That is also where the scan put it ("lists 979-1059 (setlists, .song-row)"). Seven slices, contiguous, source order, as decided. FIX-PROOF.txt has the details. A proposed EDGE-CASES row is in `EDGE-CASES-rows.md` here and in `C:\Users\guard\cooks\reports\EDGE-CASES-rows-refactor-styles-split.md` (EDGE-CASES.md itself is outside the path jail).

## How each cut was confirmed

- Brace depth at the end of lines 275, 462, 977 (and 978), 1059, 1360, 1576, 1824 is 0, outside a comment or string.
- Each slice was checked on its own: it opens and closes at depth 0, never goes below 0, and ends on `}` (log `*-slice-depth.log`, 7 of 7 ok). The `}` test is the one that rejects the literal 978 cut.
- The slices concatenated are `cmp`-identical to the old file on disk.
- The split was done by a script that slices the old file's own bytes by line, so the CRLF endings of this checkout are kept. The committed blobs are LF, like every other file.

## A1 helper (check:styles-text) used first

`scripts/styles-text.ts` `stylesText()` resolves the new hub:
- over the committed blobs (`git show HEAD:src/*.css` in temp) it returns exactly `git show origin/mls-int-20261113:src/styles.css`, 34,115 chars;
- over this CRLF checkout it returns exactly the base checkout's styles.css, 35,939 chars.

`check:styles-text` itself passed 40 of 40 at head, including S6 (the default hub resolves) and S7 (each text reader goes through the helper). So the six text-reading checks see every rule in the slices.

## Built CSS, base and head

`npm run build` (tsc, then `vite build`) at base and at head on this worktree. dist has two CSS files:

| | base 351a5ef | head 737d4d6 | reorder mutant |
|---|---|---|---|
| assets/index-*.css | 8ae6fec1…c240, 109,717 B | 8ae6fec1…c240, 109,717 B | **ac204fc8…6393**, 109,717 B |
| assets/song-import-*.css | e92fe1e6…1bc8, 3,034 B | e92fe1e6…1bc8 | e92fe1e6…1bc8 |

The CSS file name is the same too (`index-D7aFhzII.css`). The JS chunk names change because `vite.config.ts` stamps `__BUILD_ID__` from a hash of the source files, so any source edit renames them. The CSS does not change.

The mutation swapped `song-controls.css` and `lists.css` in the hub (working tree only, restored with `git checkout`). Same size, new hash, so the hash proof sees cascade order and not only content.

## check:edit-cleanup R3 on Windows: pre-existing, not from this change

On this worktree `check:edit-cleanup` exits 1 on one assert: `R3 App.tsx room: ... longest line 373 (want at most 372)`. The rerun gives the same result, so it is deterministic, not a flake.

- R3 measures `read("src/App.tsx").split("\n")`. With `core.autocrlf=true` every line keeps its `\r`, so the longest line measures 373. The committed blob's longest line is 372.
- At **base** 351a5ef, in a CRLF scratch worktree under temp: the same FAIL R3, 373 > 372 (`*-check-edit-cleanup-base-crlf.log`, exit 1).
- At **HEAD** 737d4d6, in an LF scratch worktree under temp (the committed bytes, as CI checks them out): exit 0, 9 of 9 ok, including R2 dead styles gone (`*-check-edit-cleanup-head-lf.log`).

This change does not touch App.tsx or the check (`git diff --stat` lists only CSS and this folder). This is the same CRLF class of problem as the ci-deep pages.yml hash case. I did not edit the check or App.tsx.

Resolved on this worktree without a commit: the on-disk `src/App.tsx` was rewritten with its committed bytes (`git show HEAD:src/App.tsx > src/App.tsx`). `git hash-object src/App.tsx` = `HEAD:src/App.tsx` = ce4c247e, and `git status --porcelain` is empty. The check is unchanged and now measures what is committed. Then `npm run build` and all nine named checks were rerun on this worktree. q printed `exit=0` for all ten (`*-wt2-*.log`; check:edit-cleanup 9 ok, 0 FAIL), and the CSS hash is still 8ae6fec1…c240. A later checkout may restore CRLF on that one file. The fix for Windows boxes is for the check to count lengths without `\r`; that is outside this brief's files and is offered as a follow-up, not done.

## Full named set on the committed bytes (LF checkout of HEAD)

So that every named check has a green run on exactly what is committed, the build and all nine named checks also ran in the LF scratch worktree of HEAD 737d4d6. All ten exit 0: lf-build, ux-theme-tokens, styles-text, edit-cleanup, fit, one-copy, metronome, scroll-sync, chords, portable. That build's CSS is also `8ae6fec1…c240` / `e92fe1e6…1bc8`. Both scratch worktrees were removed afterwards, junction first, and the real node_modules is intact.

`check:ux-theme-tokens` now scans 34 stylesheets (27 + 7 slices) and still finds 0 stray color literals and 51 tokens in all five themes. It reads every `src/*.css`, which is why the slices are flat in `src/` and not in a subfolder.

## Notes

- The brief asked to load the pstack poteto-mode skill first. The Skill tool refused it (`disable-model-invocation`, user-invoked only), so this cook ran without it.
- `npm ci` ran first, because the worktree had no node_modules.
- No lint script exists in package.json, so there is no lint step.
- A stray `cat >` in one of my shell lines waited on stdin. I stopped that task myself (TaskStop) and reran the step. Nothing was written to the repo.
- No write was blocked by the path jail.
- Lessons: no check was removed, skipped, loosened or re-timed (`git diff --stat` has no scripts/ or package.json). The code was committed first (737d4d6), before any proof work. state-machine: not applicable, no feature states.

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| built CSS unchanged | `vite build` CSS sha256, base vs head -> tool-logs/css-hash.log | PASS. `RESULT: SAME index css 8ae6fec1582a837044a621ed8cd25ea11283e5d68404bfede5c575c8994bc240; song-import css e92fe1e6…1bc8` (base 351a5ef, head 737d4d6). The LF build of HEAD gives the same hashes (checks.log). |
| hash catches cascade | slice-reorder mutation changes the hash -> tool-logs/css-hash-reorder.log | PASS. `RESULT: CHANGED 8ae6fec1… -> ac204fc8c9b5856d820deb4fd2be0cad8536ff8adc753617dbc513032f066393 (mutation caught)`. lists.css was moved before song-controls.css; same 109,717 bytes. |
| hub text unchanged | A1 helper text for the hub equals `git show <base>:src/styles.css` -> tool-logs/hub-text.log | PASS. `ok committed blobs at HEAD vs git show origin/mls-int-20261113:src/styles.css: ... 34115 chars ... identical`, and the CRLF checkout matches too (35,939 chars). q exit=0. |
| existing checks green | the nine named checks -> tool-logs/checks.log | PASS on this worktree: build + all nine exit=0 (`*-wt2-*.log`) after the on-disk App.tsx was restored to its committed LF bytes (status clean). Also all exit=0 in an LF scratch checkout of HEAD. Before the restore, check:edit-cleanup R3 failed (373 with `\r` against 372); it fails identically at base on CRLF, so that was pre-existing and came from the checkout. |
| each cut at depth 0 (scope) | slice-depth script -> tool-logs/*-slice-depth.log | PASS. 7 of 7 slices balanced and ending on `}`. The song-controls/lists cut is at 977/978, not 978/979 (see FIX-PROOF.txt). |
| only owned files | `git diff --stat origin/mls-int-20261113...HEAD` | src/styles.css + 7 new slices + reports/refactor-styles-split/ only. |
