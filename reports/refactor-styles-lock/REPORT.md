## HANDOFF
GOAL: Tests-only lock for the styles split. The 6 checks that read src/styles.css as text read the hub's resolved text through one helper, so no absence assert goes vacuous when rules move into slices.
DECIDED: Terry card t1381s6568, Dec 7 2026 4:33 PM ET: queue all 10. Opus high. A1, lane A (CaptainAwesome). Base origin/mls-int-20261113. No product code changes.
REJECTED: changing any assert's strength; editing src/*.css; moving rules.
Ruled out: measuring UI pixel pins on Windows. Touching scripts/ci-shard.mjs or ci-check-seconds.json.
DONE MEANS: the evidence rows pass; REPORT starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: cooks\river-inputs\PLAN.md section 3 row A1 and section 1 T1 of REPORT-refactor-scan-20261207.md.
NEEDS TERRY: none
Context budget: 200K

# refactor-styles-lock (A1), 2026-12-07

Branch `cook/refactor-styles-lock`, base `origin/mls-int-20261113` = `88b819c`. Logs are in
`C:\Users\guard\cooks\runs\My-Lead-Sheet_refactor-styles-lock_20261207-165055\tool-logs\` (called `tool-logs/` below).

## Commits

| Commit | What |
|---|---|
| `26b54ec` | `scripts/check-styles-text.ts` + the `check:styles-text` line in package.json. Tests first: red, 15 FAIL, before the helper existed. |
| `32c3fa6` | `scripts/styles-text.ts` (the helper) + 5 readers pointed at it. |
| `d2b8366` | check-edit-cleanup R5: runs check:one-copy on Windows too (see "Scope notes"). |
| `3eb3b6a` | this report (first version). |
| `eaeda73` | check-metronome.ts: its 2 eslint errors cleared, no assert changed (see note 3). |
| `aaa01e2` | this report, turn-2 results. |
| `16dbd99` | fix round 1: the helper refuses an `@import` after a rule; S3 changed, S8 added (red first at aaa01e2). |
| `c5db040` | this report, fix round 1, FIX-PROOF.txt, EDGE-CASES-rows.md, VERIFY.md. |
| `4b70d36` | laptop-verify fix round: one HEAD grammar before every `@import`; a twice-imported slice and `@IMPORT` throw; S8-S10 added (red first at c5db040). |
| last commit | this report, the laptop-verify fix round, FIX-PROOF.txt, EDGE-CASES-rows.md, VERIFY.md. |

`git diff --stat origin/mls-int-20261113...HEAD`: package.json (+1), scripts/check-edit-cleanup.ts, check-fit.ts, check-metronome.ts,
check-one-copy.ts, check-scroll-sync.ts, check-styles-text.ts (new), styles-text.ts (new), and this report. No file under src/, worker/,
index.html, public/, .github/, scripts/verify.sh, scripts/ci-shard.mjs.

## What the helper does

`stylesText(hub = "src/styles.css")` reads the hub and replaces each plain `@import "./x.css";` / `@import url("./x.css");` line,
in place, with the slice's text, depth-first. So a hub of contiguous slices reads as the one file it replaced, and a hub with no
`@import` (today) reads as itself, byte for byte. It throws, naming the file, on a missing slice, an import cycle, a slice imported
twice, a URL import, an import with a media query or layer, an uppercase `@IMPORT`, and an import that the HEAD grammar does not
allow. HEAD is what CSS allows before an `@import`: an optional `@charset`, then `@layer` statements, then `@import`s. So an import
after a rule, or after an `@layer` statement that follows an earlier import, throws, because Vite and esbuild drop it. An `@import`
inside a comment stays text. A check never reads "" because a slice moved or vanished, and never reads a slice the build drops.

## The 6 readers (judgment: which asserts are absence asserts)

| Reader | Assert | Kind | Change |
|---|---|---|---|
| check-metronome.ts:610/613 | `.beat-dot` is 12 px; no opacity/transition/animation on `.beat-dot` | presence; absence | `readFileSync(new URL("../src/styles.css"))` -> `stylesText()` |
| check-fit.ts:28/29 | html touch-action pan-x pan-y; no `.chart` overflow-x | presence; absence | `read("src/styles.css")` x2 -> `stylesText()` |
| check-scroll-sync.ts:781 | `css` feeds the scroll-speed rule scans at :1224, :1256 | presence | `readFileSync(join(ROOT,"src","styles.css"))` -> `stylesText()` |
| check-one-copy.ts:80 N9 | no `.bass` left | absence | `readFileSync(join(root,"src/styles.css"))` -> `stylesText()` |
| check-edit-cleanup.ts:515 R2 | no `.revert-btn` / `.save-btn` / `.song-save` | absence | `read("src/styles.css")` -> `stylesText()`; the `existsSync` guard is kept as it was, so the assert's strength is unchanged |
| check-p5-cleanup.ts:20 | none | n/a | **Unchanged on purpose.** `"src/styles.css"` sits in `PLAN5_FILES`, whose only use is `PLAN5_TS = PLAN5_FILES.filter(/\.tsx?$/)` (:24). The CSS scans read only `PLAN5_CSS` (settings.css, metronome.css). styles.css is never read, so no assert there can go vacuous. Rewriting a list entry nobody reads would be noise. check:p5-cleanup is run as evidence anyway. |

Every changed line in the 5 readers is the read itself plus one import line. No regex, message, or branch changed (see the diff above).

`check:styles-text` S7 locks the wiring. Each of the 5 readers must import `stylesText` and contain no `read(`/`readFileSync(` of
styles.css, so a later cook cannot quietly switch a reader back (mutation c below).

## Proofs

- **Red before the helper**: `26b54ec` run: exit=1, 15 FAIL. The only ok row was the S2 control ("the hub file alone does not name .revert-btn"). `tool-logs/styles-text-order.log`, top section.
- **Green after**: `check:styles-text` exit=0, 15 ok (S1 order x2, S2 x2, S3 nested, S4 no-import identity with CRLF and an `@import` inside a comment, S5 missing/cycle/media/URL, S6 default hub, S7 wiring x5).
- **Mutations** (scratch worktree, reverted; tree clean after):
  - a) helper returns the hub file, ignoring `@import`: exit=1, S1, S2, S3, S5 red.
  - b) helper returns slices in reverse order: exit=1, S1 x2, S3 red.
  - c) check-one-copy.ts switched back to a direct read: exit=1, S7 red for check-one-copy.ts.
- **Absence asserts follow the hub, end to end** (`tool-logs/styles-text-planted.log`): in the scratch LF worktree, src/styles.css was made a hub `@import "./styles-slice.css";` over the original text plus a planted `.revert-btn {}` (not committed). With the head reader, check:edit-cleanup gives `FAIL R2 dead styles gone: src/styles.css still names .revert-btn`. With the base reader (88b819c's check-edit-cleanup.ts), the same tree gives `ok   R2 dead styles gone`, the vacuous pass this lock exists to stop.
- **Helper equals today's file at base** (`tool-logs/styles-text-base-equal.log`): in an LF checkout (`core.autocrlf=false`) of HEAD, whose src/ has 0 diff lines against 88b819c, `stylesText()` written to a file vs `git show 88b819c:src/styles.css`: both sha256 `de1929bea8b18c4343ec4cf4911ba79375eb19d8f75d33568e67e27f3ae5d3fa`, 34,125 bytes, `cmp` exit 0.
- **Assert counts unchanged** (`tool-logs/readers.log`). Static count of `check(`/`report(`/`fail(` calls and `.test(` calls, base vs d2b8366 (at eaeda73, metronome is 75 calls, see note 3): metronome 76/76 and 4/4, fit 29/29 and 5/5, scroll-sync 71/71 and 11/11, one-copy 22/22 and 12/12, edit-cleanup 15/15 and 15/15, p5-cleanup 10/10 and 8/8. Run output, base vs head: ok/FAIL/total line counts are equal, with 0 differing lines for fit, one-copy, metronome, p5-cleanup and scroll-sync.

## Final runs at code HEAD eaeda73, this worktree (q exit lines, tool-logs/readers.log "TURN 2")

`npm run build` exit=0 · `check:styles-text` exit=0 · `check:edit-cleanup` exit=0 (9/9 ok) · `check:fit` exit=0 · `check:one-copy` exit=0 ·
`check:metronome` exit=0 · `check:scroll-sync` exit=0 · `check:p5-cleanup` exit=0 · eslint on the 7 touched scripts exit=0.
Before this run, src/App.tsx in this worktree was restored to its committed bytes (`rm` + `git -c core.autocrlf=false checkout`; `git hash-object --no-filters` = blob
`ce4c247`, status clean, no diff). That gives R3 the same LF bytes Linux CI reads; see note 1. Output vs base: fit, one-copy, metronome,
p5-cleanup, scroll-sync identical (0 differing lines); edit-cleanup differs only in R3 and R5, both FAIL -> ok.

## Earlier runs at d2b8366 (kept for the record)

`npm run build` exit=0 · `check:styles-text` exit=0 · `check:fit` exit=0 · `check:one-copy` exit=0 · `check:metronome` exit=0 ·
`check:p5-cleanup` exit=0 · `check:scroll-sync` exit=0 · `check:edit-cleanup` exit=0 in the LF checkout (all 9 ok). In this CRLF worktree it is exit=1 on R3 only,
the same failure as base (see note 1). At base the same worktree also failed R5; after d2b8366 R5 is ok.

## Scope notes and environment (Windows laptop)

1. **CRLF working copy.** This machine's system gitconfig sets `core.autocrlf=true`, so every working-tree file is CRLF. Two effects:
   - check:edit-cleanup R3 reads App.tsx's longest line as 373 (372 + `\r`, pin 372). It fails at base and head alike in this worktree. That is the line endings, not code. In an LF checkout (what Linux CI sees) R3 is ok.
   - `stylesText()` in this worktree returns CRLF text, so the byte-for-byte proof was run in an LF checkout. S4 shows the helper passes CRLF through untouched.
2. **check:edit-cleanup R5 on Windows** (`d2b8366`, a file this brief owns). `spawnSync("npm", ...)` with no shell cannot start `npm.cmd`, so R5 read status `null` and failed without running check:one-copy, at base too (`tool-logs/*-base-edit-cleanup.log`). On win32 it now runs `process.execPath npm_execpath run check:one-copy`. Other platforms keep the exact same call. The assert (`oneCopy.status === 0` and the rest of R5) is unchanged, so R5 now really runs here instead of failing blind. Without this, `npm run check:edit-cleanup` cannot exit 0 on this laptop.
3. **Lint.** package.json has no `lint` script (only `lint:report`), so the goal's lint clause does not apply. I ran `npx eslint` on the 7 touched scripts anyway. First run: 2 errors, both in check-metronome.ts and both already at base (:184 `buttonIn` assigned but never used; :348 a ternary used as a statement). The goal's stop hook asked for them cleared, so in a separate commit I deleted `buttonIn` (defined, never called) and rewrote the ternary as if/else with the same two branches. eslint on all 7 now exits 0 (`tool-logs/*-eslint-touched2.log`). Effect on the static count: check-metronome.ts `check(`/`report(`/`fail(` calls go from 76 to 75. The one removed is the `fail(` inside the never-called `buttonIn`, so it could never run. The executed asserts are unchanged: check:metronome's output is line for line the same as base (readers.log).
4. **poteto-mode.** The brief says to load `pstack:poteto-mode` with the Skill tool. The tool refused (`disable-model-invocation`: user-invoked only), so this cook ran without it.
5. **Scratch worktree.** `%TEMP%\mls-styles-lf` (detached, `core.autocrlf=false` per command, node_modules junction to this worktree). It is used only for the LF proofs and mutations, and it is clean.

## Cook lessons, proved

- **weakened-check**: no assert removed, skipped, loosened or re-timed. The assert-call counts are equal (above), and the diff only swaps the read call. edit-cleanup's `existsSync(...) ? ... : ""` guard is kept as written. The new check is added, not swapped in.
- **paperwork**: this report starts with the HANDOFF and ends with the EVIDENCE table. Every proof names its log. The PATH JAIL blocks writes to `C:\Users\guard\cooks\EDGE-CASES.md`, so no EDGE-CASES row was written. The edge cases this cook covers are S4/S5 in the check: CRLF, `@import` in a comment, missing slice, cycle, media, URL.
- **cap-after-build**: the check and the helper were committed before any proof runs. The tree was clean after each commit.
- **state-machine**: the helper's bad inputs are tested as cases (missing slice, cycle, media import, URL import, nested import, no import), not just the happy path.

## Self-check fix round 1 (2026-12-07, run `My-Lead-Sheet_mlsb-ux-refactor-styles-lock-self-fix1_20261207-171227`)

Logs for this round are in that run's `tool-logs\` (called `fix-logs/` here).

**Which findings apply.** The fix brief's pasted Findings are other cooks' VERIFY blocks: p5-cleanup, p5-metronome-start and
p3-lyric-edit. Their only open P0 is the 15000 ms sign-in wait at `scripts/check-lyric-edit.ts:492`. It is not in this tree.
`grep -n "15000\|15_000" scripts/check-lyric-edit.ts` prints nothing, and this branch does not touch that file (`git diff --stat
origin/mls-int-20261113...HEAD`). Their P2 paperwork rows name p3-lyric-edit's own files. The finding for this worktree is the
self-check's `reports/refactor-styles-lock/VERIFY.md`, and this round fixes it:

- (fixed) P2 | CLASS=data-shape | scripts/styles-text.ts:33, pinned wrongly by check-styles-text.ts S3. A hub such as
  `:root { --probe: 1; }` followed by `@import "./slice.css";` was inlined, but CSS ignores an `@import` after a rule and esbuild drops it,
  so presence asserts could pass on a slice that never ships.
  - Test first: S3 now nests with a valid head import, and a new S8 has the late hub, a late nested slice, an allowed head
    (`@charset`, a comment, `@layer a, b;`), an `@import` inside a multi-line comment, and esbuild itself as the judge (it drops the
    late slice and keeps the head one). On aaa01e2: `q: [red-styles-text] exit=1` with 3 FAIL, both S8 late lines and S8 comment
    (`fix-logs/20261207-171325-179765-red-styles-text.log`). The two esbuild lines were already ok, which confirms the premise.
  - Fix (16dbd99): before inlining, the helper strips comments, earlier imports, `@charset` and `@layer` statements from the text
    ahead of the import. Anything left over is a rule, so the helper throws and names the slice. An `@import` line inside an open
    comment is left as text, which also closes the P3 nit at styles-text.ts:16. The P3 diamond (a slice imported twice is inlined
    twice) is still open. It over-includes, which is safe for absence asserts.
  - After: `q: [green-styles-text] exit=0`, all ok (`...171340-179797-green-styles-text.log`).
  - Mutation: with the throw disabled (`if (false && rule)`), `q: [mut-no-late-throw] exit=1`. Both S8 late lines go red
    (`...171351-179833-mut-no-late-throw.log`). The file was restored with `git checkout`.
  - Readers still green on today's hub, which has no `@import`, so the new path never runs there:
    `npm run verify -- check:styles-text check:one-copy check:metronome check:fit check:scroll-sync check:edit-cleanup check:portable`
    gives `q: [readers] exit=0` and "build and all 7 checks passed" (`...171404-179896-readers.log`). `npx eslint` on both touched
    files: `q: [lint] exit=0`.
- Weakened-check scan: check-styles-text.ts is new on this branch (absent at base 88b819c), and S3's old input was invalid CSS.
  It moved to S8, where the helper now has to throw on it. No base check was touched this round.
- Still-open nits from VERIFY.md, unchanged: S7's regex misses a read through a variable; check-p5-cleanup.ts:20's dead list
  entry; the check-metronome 76 -> 75 static count; R5's win32 spawn; edit-cleanup R2's pre-existing `existsSync` guard.
- EDGE-CASES: the PATH JAIL blocks writes to `C:\Users\guard\cooks\EDGE-CASES.md`. This round's rows are in
  `reports/refactor-styles-lock/EDGE-CASES-rows.md` for the CoS to copy.

## Laptop-verify fix round (2026-12-07, run `My-Lead-Sheet_mlsb-ux-refactor-styles-lock-fix_20261207-175030`)

The laptop verify of c5db040 failed with 3 P2s. Logs are in that run's `tool-logs\` (called `fix2-logs/` here). Only
`scripts/styles-text.ts` and `scripts/check-styles-text.ts` changed, both files this PR already owns.

- (fixed) Finding 1, P2 data-shape, styles-text.ts:40. Round 1 stripped every `@layer` statement before an import, wherever it sat.
  So `@import "./a.css"; @layer x, y; @import "./b.css";` inlined b.css, while Vite and esbuild drop it.
  - Test first: S8 layer between (must throw and name b.css), with esbuild as the judge. Also S8 charset, where a `"/*"` inside a
    quoted `@charset` hid the import. That is the round's P3 nit at :37.
  - Fix (4b70d36): one regex, `HEAD`, is the whole rule for what may come before an import: an optional `@charset`, then `@layer`
    statements, then `@import`s. `withoutComments` now skips quoted strings, so the open-comment test and the HEAD test agree on what
    a comment is. (Correction, deep fix round: that held only for strings with no letter n and no backslash. See below.)
- (fixed) Finding 2, P2 other. check:styles-text now has S10. P1 makes 500 seeded random line splits of the real resolved styles into
  2-9 slices, as a flat hub with 4 import spellings or a chained hub, and each must read back byte for byte. P2 builds 500 seeded random
  hubs from comments, `@charset`, `@layer` statements and blocks, rules, three import spellings, imports inside comments and `@IMPORT`.
  Slice keys come from 0..19, so duplicates occur. Whenever the helper reads a hub, its slice order must equal esbuild's bundle. The
  verifier's probe found 7 differences: the `@layer` case and the P3 duplicate case (helper 19,74, esbuild 74,19). So S9 also refuses
  a slice imported twice (postcss-import keeps the first copy, esbuild the last) and an uppercase `@IMPORT` (esbuild inlines it, Vite
  does not). This closes the P3 nits at :17-18 and :42. The escaped `@im\port` stays open.
- Red at c5db040, with the cases added and the helper unchanged: `q: [styles-text-red] exit=1`, 5 FAIL (S8 layer between, S8 charset,
  S9 twice, S9 upper, and S10 P2 with 73 differences). S8 bundler was already ok, so esbuild does drop the slice.
  (`fix2-logs/20261207-175255-180839-styles-text-red.log`)
- Green at 4b70d36: `q: [styles-text-green] exit=0`. S10 P1 has 0 differences. S10 P2 read 265, refused 235, and has 0 differences.
- Mutant: HEAD changed to allow `@layer` anywhere among the imports. `q: [mutant-layer-anywhere] exit=1`, with S8 layer between and
  S10 P2 red, each on its own. The file was restored from a copy and compared with `cmp`.
- The verifier's own `prop.mts` against this tree: `q: [probe-fixed] exit=0`, "P1 ... 0 mismatches", "P2 ... 384 read, 116 refused,
  0 silent differences".
- Named checks only, per the brief (no full suite, no verify): `q: [build] exit=0`, `q: [check-metronome] exit=0`,
  `q: [check-fit] exit=0`. `npx eslint` on both touched files gives `q: [eslint] exit=0`.
- (paperwork) Finding 3: EDGE-CASES-rows.md now uses the EDGE-CASES.md columns (id, Edge case, Where it bit, Test, Trigger). It holds
  the 3 round-1 rows and 3 new ones (`@layer` between imports, twice or `@IMPORT`, and the seeded loop for any CSS parser). The PATH
  JAIL blocks `C:\Users\guard\cooks\EDGE-CASES.md` itself, so the same file is also at
  `C:\Users\guard\cooks\reports\EDGE-CASES-rows-refactor-styles-lock.md`, next to other cooks' proposed rows, for the CoS to paste.
  VERIFY.md now marks its findings fixed, and "What the helper does" names every refusal.
- Weakened-check scan (lesson:weakened-check): no existing case was removed, skipped or loosened. `git diff c5db040 4b70d36 --
  scripts/check-styles-text.ts` only adds lines (87+, 0-). The reader checks are untouched this round.
- Lesson:paperwork: FIX-PROOF.txt has exactly one unprefixed `CHECK=` line. The round-1 record is kept under a `  | ` prefix, so the
  runner's parser cannot pick up an old check.
- Still open, unchanged (P3): S7's regex misses a read through a variable; check-p5-cleanup.ts:20's dead list entry; the
  check-metronome 76 -> 75 static count from the dead `buttonIn`; R5's win32 spawn; edit-cleanup R2's pre-existing `existsSync`
  guard (:516); the escaped `@im\port` spelling.

## Deep fix round (2026-12-07, run `My-Lead-Sheet_mlsb-ux-refactor-styles-lock-fix-deep_20261207-181442`)

The laptop verify of bc3e4e2 failed with one P2 (data-shape, styles-text.ts:20). Logs are in that run's `tool-logs\` (called
`deep-logs/` here). Only `scripts/styles-text.ts` (2 lines) and `scripts/check-styles-text.ts` (lines added only) changed.

- Root cause. In `COMMENT_OR_STRING`, `"(?:[^"\\n]|\.)*"` sits in a regex literal, so `\\n` is a backslash then the letter n, and
  `\.` is a literal dot. A quoted string with an n or a backslash was not a string. Its quotes then paired with quotes elsewhere:
  - fail closed: `@import "./tokens.css";` `/* "layout" slices below */` `@import "./layout.css";` read as a late import, while Vite
    ships both slices;
  - fail open: `@charset "un/*8";` or `.n::before { content: "n/*"; }` let the `/*` open a fake comment that hid a later `@import`.
  The round-2 tests missed it because every string in S8 and S10 P2 avoided n and backslashes, and P2 counted every refusal as fine.
- Fix (c75a498): `"(?:[^"\\\n]|\\[\s\S])*"`, and the same for `'`. A string is any char but its quote, a backslash or a real
  newline, or a backslash plus any one char (CSS escapes, including an escaped newline). The late-import message now says "after a
  rule or a later @layer" (the P3 nit at :47).
- Tests first (12c8729, tests only). S8 adds quote-n, apostrophe, charset-n, late-n and late-escape, each with an esbuild line.
  S10 P3 (lesson:state-machine) builds 500 seeded hubs from typed tokens (neutral, layer, body, import(k), refuse) and a model of
  what CSS allows: head (`@charset`, `@layer` statements) -> imports -> body, with an import in body, a slice imported twice or an
  `@IMPORT` illegal. A refusal of a legal hub fails, a read of an illegal hub fails, and on a read the helper, the model and esbuild
  must agree on slice order. Slice names (`tokens<k>`, `n<k>`, `main-<k>`), comments (`"layout"`, `it's`, `\"x\"`, `'n'`) and rule
  strings (`"n/*k"`, `"\"/*\""`, `'it\'s /*'`) hold the characters the old pattern got wrong. P3 has its own seed (1880) and folder,
  so P2 runs byte for byte as before.
- Red at 12c8729: `q: [styles-text-red] exit=1`. All 5 new S8 cases FAIL, and S10 P3 FAILs with 97 disagreements. Every new S8
  bundler line was ok, so esbuild confirms each expected read or drop. (`deep-logs/20261207-182251-181481-styles-text-red.log`)
- Green at c75a498: `q: [styles-text-green] exit=0`. S10 P3 read 285, refused 215, and has 0 disagreements. P1 and P2 are unchanged
  (0 differ; P2 265 read, 235 refused).
- Mutants, each alone, restored from a copy and compared with `cmp`: (a) the letter-n exclusion back, `q: [mutant-a] exit=1` (S8
  quote-n, apostrophe, charset-n, late-n, S10 P3 red); (b) `\.` back, `q: [mutant-b] exit=1` (S8 late-escape, S10 P3 red).
- End to end, the verifier's r2 in this worktree: the real src/styles.css split at line 914 into tokens.css and layout.css (their
  concatenation is byte-equal to the original), with the hub above. check:metronome gives `q: [e2e-split-fixed-metronome] exit=0`
  with the fix and `q: [e2e-split-head-helper-metronome] exit=1` with 12c8729's helper ("imports ./layout.css after a rule").
  Everything was restored and compared with `cmp`, and the tree was clean after.
- Named readers at c75a498: `q: [reader-metronome] exit=0`, `q: [reader-fit] exit=0`, `q: [reader-one-copy] exit=0`,
  `q: [reader-scroll-sync] exit=0`. `q: [reader-edit-cleanup] exit=1`, and its rerun was also exit=1, both with only "R3 App.tsx
  room: longest line 373 (want at most 372)". R2, the styles reader, is ok. src/App.tsx is not in this PR. The blob is LF with its
  longest line 372, but `core.autocrlf=true` puts it on disk as CRLF, so R3 counts the `\r`. With an LF copy of App.tsx in place,
  `q: [reader-edit-cleanup-lf-app] exit=0`. The copy was restored and compared with `cmp`. This is the Windows CRLF effect, not this change.
- Runner proof. Test-FixProof overlays every `scripts/` file changed since the failed head onto that head. The product file here,
  scripts/styles-text.ts, lives in `scripts/`, so the overlay carries the fix and the failed-head run is green. That is why
  the last round logged `holds=False` while its own red was real. The red here comes from the tests-only commit 12c8729.
- Weakened-check scan (lesson:weakened-check): `git diff --numstat bc3e4e2 HEAD -- scripts/` gives check-styles-text.ts 108+ 0-, styles-text.ts 2+ 2-. `npx eslint` on both gives `q: [eslint] exit=0`.
  No reader check changed.
- Lesson:paperwork: FIX-PROOF.txt has exactly one unprefixed `CHECK=` line, with the earlier record under `  | `. EDGE-CASES-rows.md
  has a new row, copied to `C:\Users\guard\cooks\reports\EDGE-CASES-rows-refactor-styles-lock.md`. VERIFY.md marks the finding fixed.
- Refusals judged by esbuild too (08dda99, plus a counter here). The verifier asked that a refusal count as a failure when
  esbuild keeps the slice and the hub is head-legal. S10 P3 now builds every refused hub that has no `@IMPORT` and no slice twice,
  and fails if esbuild ships every imported slice in order. It also requires more than 50 such hubs, so the judge cannot be
  vacuous. `q: [styles-text-green3] exit=0`: 285 read, 215 refused (103 judged by esbuild), 0 disagree
  (`deep-logs/20261207-183310-182073-styles-text-green3.log`). This judge guards the model. A wrong helper refusal of a legal hub
  is already red through the model branch. No isolated mutant was run for the judge, because it needs the helper and the model
  wrong together.
- Mutant a rerun on this P3: `q: [mutant-a2] exit=1`, with S8 quote-n, apostrophe, charset-n and late-n red, and S10 P3 red with 67
  disagreements (`deep-logs/20261207-183415-182134-mutant-a2.log`). Restored from a copy, `cmp` exit 0.
- Why P3 and not a wider P2 (lesson:weakened-check). The verifier asked to widen the S10 P2 alphabet. Changing P2's alphabet would
  shift its seeded stream, so every P2 input would change. P3 adds the wider alphabet with its own seed and folder instead, and P2
  stays byte for byte, still 265 read and 235 refused.
- Still open (P3, not handled on purpose, contrived for a styles hub). Probe `reports/refactor-styles-lock/probes/probe-limits.mts`
  (run `node --experimental-strip-types <probe> <worktree>`), `q: [probe-limits] exit=0` from %TEMP%
  (`deep-logs/20261207-183341-182105-probe-limits.log`) and `q: [probe-limits-repo] exit=0` from the repo copy
  (`deep-logs/20261207-183804-182253-probe-limits-repo.log`). All three are measured fail-closed, each a loud refusal and none a silent read:
  - one line, `@import "./tokens.css"; /* "x" */ @import "./layout.css";`: refused "has an @import the helper cannot inline"
    (an import must start a line), while esbuild ships both;
  - an escaped quote in the charset name: HEAD's `@charset\s+"[^"]*"` stops early, refused "imports ./tokens.css after a rule";
  - a `;` inside a quoted path: `@import\b[^;]*;` stops at it, and the later import is refused.
  The finding writes its suggested S8 case on one line, but that was shorthand. The verifier's own probe
  (`reports/mlsb-ux-refactor-styles-lock-verify/probes/string-probe.mts:39`, case A1) and its r2 repro put each import on its own
  line, `'@import "./tokens.css";\n/* see "app.tsx" */\n@import "./layout.css";\n'`. S8 quote-n is that case. The true one-line
  form is the first probe above. The helper refused it before this round as well (an import must start a line), and it still fails
  closed. The earlier open P3s listed above are unchanged.

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| helper resolves imports in order | check:styles-text order case -> tool-logs/styles-text-order.log (red before the helper) | red at 26b54ec (exit=1, S1 FAIL); green at HEAD (exit=0, S1 ok x2); mutations a, b red |
| absence asserts follow the hub | check:styles-text planted `.revert-btn {}` case -> tool-logs/styles-text-planted.log | S2 ok (found: .revert-btn); end to end, head reader R2 FAIL "still names .revert-btn", base reader R2 vacuous ok |
| helper equals today's file at base | REPORT: helper text for src/styles.css equals `git show 88b819c:src/styles.css` | sha256 de1929be…d3fa both, 34,125 bytes, cmp exit 0 -> tool-logs/styles-text-base-equal.log |
| late `@import` is refused, not inlined (fix round 1) | check:styles-text S8 -> fix-logs/...171325...red-styles-text.log | red at aaa01e2 (exit=1, S8 late x2 + S8 comment FAIL); green at 16dbd99 (exit=0); throw disabled -> exit=1, S8 late x2 red; 7 reader checks + build exit=0 |
| readers unchanged in strength | check:edit-cleanup, check:fit, check:one-copy, check:metronome, check:scroll-sync, check:p5-cleanup green, assert counts equal -> tool-logs/readers.log | at eaeda73, this worktree: edit-cleanup, fit, one-copy, metronome, scroll-sync, p5-cleanup all exit=0; build exit=0; check:styles-text exit=0; outputs identical to base except edit-cleanup R3/R5 FAIL -> ok; assert-call counts equal in 5, metronome 76 -> 75 only by the dead `buttonIn` helper's never-run `fail(` (eaeda73, lint), executed asserts unchanged |
| `@layer` between imports refused, and the helper matches esbuild on random hubs (laptop-verify fix round) | check:styles-text S8 layer between, S9, S10 -> fix2-logs/...175255...styles-text-red.log | red at c5db040 (exit=1, 5 FAIL, P2 73 differences); green at 4b70d36 (exit=0, P1 0 and P2 0 differences); layer-anywhere mutant exit=1; build, check:metronome, check:fit, eslint exit=0 |
| a quoted string with an n, a backslash or a quote in a comment is read as a string (deep fix round) | check:styles-text S8 quote-n, apostrophe, charset-n, late-n, late-escape, S10 P3 -> deep-logs/...182251...styles-text-red.log | red at 12c8729 (exit=1, 5 S8 FAIL, P3 97 disagree); green at c75a498 (exit=0, P3 285 read, 215 refused, 0 disagree); mutants a and b exit=1; split-styles check:metronome exit=0 fixed, exit=1 at 12c8729's helper; metronome, fit, one-copy, scroll-sync exit=0; edit-cleanup R2 ok, R3 red only from the CRLF App.tsx (LF copy exit=0); refusals judged by esbuild (103), green3 exit=0, mutant-a2 exit=1 |
