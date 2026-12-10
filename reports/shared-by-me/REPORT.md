## HANDOFF
GOAL: A "Shared by me" sheet lists each thing the player shares, with whom, and a Stop sharing button.
DECIDED: Neon (gemini-4-neon-high, agy): client-only screen, no hard gate. Opus reviews. After share-revoke-phone.
REJECTED: a server change; a new stored key; gradients, glows, neon, glass.
Ruled out: hold menu items (cooks 13, 15, 16); edits to src/App.tsx (mount from library-lists.tsx with lazySheet).
DONE MEANS: each evidence row passes; the report starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/library-lists.tsx:230-234, :297-306; src/friends.tsx (sheet pattern); worker/shares.ts routes from cook 4.
NEEDS TERRY: none (paste EC-126 to EC-129 from EDGE-CASES-row.md into cooks/EDGE-CASES.md; the jail blocks it here)
Decisions locked (planning grill): Stop sharing is in a "Shared by me" list and in the hold menu; only the owner stops sharing.
Status (PR #210 fix round, Opus 5.5, Dec 10 2026): DONE. Laptop check P2 (refusal words untested) fixed at 9071384 + b8f66ed, detached at the PR head. Not pushed.

# shared-by-me: REPORT

## PR #210 fix round: refusal words had no case (Dec 10, 2026)

### Exact failing items

- [x] P2 | CLASS=other | `errorWords` 401 / not-yours / offline / 4xx words have no case. **FIXED** in 9071384 (case)
  and b8f66ed (one MESSAGES table plus guard). Proof: `check:shared-by-me`, cases "each refusal shows its own words,
  keeps the row, and Close still works" and "every sentence in the MESSAGES table of src/shared-by-me.tsx is shown by a case".

### How it was proved

The product code at d27797c already showed the right words, so the defect was the missing case. Run as-is at head, a
correct case passes. So I reproduced the finding the way the reviewer stated it: delete or swap the branches and see
which check notices. Mutants come from `%TEMP%\pr210\mutate.mjs`, and `%TEMP%\pr210\chain.sh` runs them on the
worktree's `src/shared-by-me.tsx` and restores it with `git checkout` at the end.

| Step | Commit | Proof |
|---|---|---|
| Reproduce: the head check (`git show d27797c:scripts/check-shared-by-me.ts`) against `drop-all` (401, not-yours and offline branches deleted) | d27797c check | `RESULT old-check_drop-all exit=0`, 15 ok, 0 FAIL (`q: [mutant-chain2] exit=0`, 20261210-075339-3083-mutant-chain2.log). The finding holds |
| New case. Stop stubbed on `unshare-song` with 401 `signed-out`, 403 `not-yours`, a network failure (`TypeError`, status 0) and 404 `not-found`. Load stubbed on `/api/shares/mine` with 401, a network failure and 400. Each one must show its exact sentence. On a stop, Porch Jam keeps its row and Stop sharing. Close must shut the sheet every time, and Porch Jam must still be in The Band on the server | 9071384 (check only) | At d27797c src: `q: [head-newcase] exit=0` (the words were right). Against mutants: `drop-401` exit=1 (`stop 401 signed-out words`), `drop-not-yours` exit=1 (`stop 403 not-yours words`), `drop-offline` exit=1 (`stop no answer (offline) words`), `swap-401-not-yours` exit=1 (`stop 401 signed-out words`). Each time this is the only FAIL, 15 ok (mutant-chain2 and mutant-chain logs) |
| Structure: `refusalOf(caught)` returns one `Refusal` (`signed-out`, `offline`, `not-yours`, `other`), and `MESSAGES[action][refusal]` holds the words. This is the CLAUDE.md MESSAGES-map pattern, with the same words and the same precedence as the old if-chain | b8f66ed | `q: [build-final] exit=0`, `q: [check-final] exit=0`, 17 ok, `check:shared-by-me passed` (20261210-080009-3318-check-final.log) |
| Guard case: reads `const MESSAGES` from `src/shared-by-me.tsx` and fails if any sentence in it was never shown in a `role=alert` during the run, or if the table is gone | b8f66ed | `q: [guard-chain2] exit=0`: with d27797c src, `failed-head-src2 exit=1`, 16 ok, FAIL only the guard (no MESSAGES table). With an added `too-many` refusal sentence and no case for it, `uncovered-sentence exit=1`, 16 ok, FAIL only the guard (`each MESSAGES sentence needs a case`). At b8f66ed, ok |

No existing case was edited: `git diff d27797c HEAD -- scripts/check-shared-by-me.ts` has 0 removed lines. I ran
only `npm run build` and `npm run check:shared-by-me`, as the brief says, not the full suite.

One slip, caught and redone: the first guard chain's `git checkout -- src/shared-by-me.tsx` restore reset the MESSAGES
edit while it was still uncommitted. I reapplied it, committed (b8f66ed), and reran build, check and the guard chain on
the commit. All proof rows above come from those reruns. The first chain's CRLF-blind mutants (`mutant-apply-failed`)
were redone in mutant-chain2.

### Reviewer nits (P3), not taken

The brief says to fix the failing items and touch nothing else. These are left for the batch-end pass:
the reload that fires while a stop is still out (`src/shared-by-me.tsx` load effect), Escape closing the sheet during a
stop, old rows kept under a failed reload, and 1440 px missing from the width table.

## Corrective retry 2: the stale load P2 (Dec 10, 2026)

Finding: the `/api/shares/mine` load effect never checked `seqRef`. A load still out when a stop landed could put the
stopped row back (`src/shared-by-me.tsx:67`).

| Step | Commit | Proof |
|---|---|---|
| New case "an older load that answers after a stop does not bring the row back". Load 1 lists Race Song with `skipped:1`. Try again sends load 2, which is held. Race Song is stopped, then load 2 answers with Race Song still in it. The case expects no rows, one unshare request and the empty state | 2c47521 (check only) | `q: [before-fix2] exit=1`. Only this case FAILs (`the late reply does not bring Race Song back`) and the other 14 pass (log `20261210-064407-154-before-fix2.log`) |
| Fix: the load takes a ticket `seq = seqRef.current`. If a stop moved the ticket on, the reply or error is stale: it is dropped and the list is asked for again (`setLoadTick`), so the sheet never sticks on Loading | d19cc5e | `q: [build-fix2] exit=0`, `q: [after-fix2] exit=0` with 15 ok |

No existing case was edited. `git diff 0b60062 HEAD -- scripts/check-shared-by-me.ts` shows only `+` lines.
VERIFY.md (the judge's verdict, left uncommitted) is committed as the CoS asked.

Deep verify also named `check:settings-panel` and `check:metronome-icon` as red. The CoS note says to fix only the P2, so I
did not touch them. Neither check mentions `library-lists`, `shared-by-me` or the Setlists actions (grep). See QUESTIONS.

## History (short)

- Commit 1 `6ced902` holds tests only. The agy Neon writer stopped twice after it. This retry committed its sheet code,
  which passed the first 8 cases (`check1` exit 0). It also added the double-tap, old-shape and two-screen cases and
  fixed the double tap with `stoppingRef` (red `check2`, green `check3`).
- Self-check fix pass 1 (`836b013`) added four cases. `skipped>0` and the failed chunk only lacked cases (mutations M4 to M7).
  Escape over an open confirm now cancels it, and a slow stop says "Stopping…". Both were red before the fix
  (`before-fix` exit=1, `after-fix` exit=0).

## What the player sees

- Setlists, signed in: a "Shared by me" button next to "+ New setlist" (`src/library-lists.tsx`). Signed out: no button.
- The sheet (`src/shared-by-me.tsx`, lazy through `lazySheet`, so the main script keeps its size) reads `POST /api/shares/mine`
  through `api()` and lists each item: title, "Song" or "Setlist", "with The Band" / "with Mike" (copy codes: "with anyone
  who has the code").
- Stop sharing opens an inline confirm "Stop sharing {title} with {name}?" with "Yes, stop" and "Cancel". Yes calls the
  existing routes (`/api/bands/library/unshare-song|unshare-setlist`, `/api/chat/unsend-song|unsend-setlist`); the row
  leaves at once. Only the owner can stop: the Worker refuses others (`not-yours`), and the sheet words that refusal.
- Empty: "You share nothing yet." Errors: plain words (`role=alert`) and "Try again", for both the list load and a stop.
- Escape (`useEscape`) and an outside tap close it; focus returns to the button.
- A band stop calls `shared.refresh()`, so the player's own Shared with me drops the setlist with no reload.

## Cook lessons

| Lesson | Proof |
|---|---|
| weakened-check | `git diff --stat origin/mls-int-20261113...HEAD` lists only package.json (one line), the new check, and the three sheet files. No existing check touched. |
| stale-ui | "Stop sharing removes it on both phones": Sam's Shared with me updates without a reload; Mike's Shared with me loses it. |
| hit-target | "screens: ..." asserts every sheet button (Close, Stop sharing, Yes, stop, Cancel, Try again, the trigger) is >= 44 x 44 with a name, at 360/390/768/1024/1280, day and stage, touch and mouse. |
| state-machine | "double tap on Yes, stop sends one request" (red then green, above). Out-of-order reply: "an older load that answers after a stop does not bring the row back" (red at 2c47521, green after the fix). Account switch: the sheet is keyed by `userId` and opens only for `sharedByMeFor === userId`. Load replies after close are dropped (`live` / `aliveRef`). |
| data-shape | "an older server reply without codes or skipped still lists". |

## Must handle in every feature

- Signed out: no button ("signed out shows no button"). No link enters this sheet, so nobody is trapped.
  Signed out while the sheet is open (session expired): a stop or load that gets 401 says "You're signed out. Sign in
  and try again.", keeps the row, and Close still shuts the sheet ("each refusal shows its own words, ...").
- Second phone / account switch: covered above; the sheet never shows another account's rows.
- Offline or slow: a failed load or stop shows plain words and Try again, the row stays ("server error keeps the row").
  A double tap sends one stop (no duplicate on retry either: Try again reuses the same guarded `stopItem`).
- Empty and error states: "empty state shows You share nothing yet.", "server error keeps the row".

## DEVIATIONS

- The brief says to load `pstack:poteto-mode` first. The Skill tool refused it (`disable-model-invocation`: only the user
  can start it). I worked the brief directly.
- Size: 844 inserted lines against the Neon "under 800" rule; 605 of them are the check. The product code is 241 lines.
  Self-check fix pass 1 adds four cases (about 150 lines) and 4 product lines, so the total is now about 1,000.
  Corrective retry 2 adds one case (about 50 lines) and 8 product lines, and cuts about 40 lines from this report.
  The brief puts "under 800 changed lines" under the Neon rules; this retry ran as Opus. It cannot be met now without
  cutting cases from the check, which the retry forbids ("Do not edit tests written first"). The product code is 250 lines.
- Copy codes show as rows "with anyone who has the code" because `/api/shares/mine` returns them. The brief's examples
  name only bands and friends.
- Checks ran on Windows with headless Edge (`CHROME` = msedge.exe), not Chrome on Linux. CI Deep verify is the gate.
  `npm run lint` does not exist in package.json, so there is no lint step. The full `npm run verify` was not run (runner rule).

## Brief pass conditions, one by one

| Brief line | Holds? | Proof |
|---|---|---|
| GOAL: sheet lists each share, with whom, Stop sharing | yes | "band and friend shares are listed" (title, Song/Setlist, "with The Band"/"with Mike", Stop sharing on every row) |
| REJECTED: server change, new stored key, gradients/glows/neon/glass | yes | diff has no `worker/` file and no localStorage key; `src/shared-by-me.css` uses only `var(--...)` tokens from `src/tokens.css`, no gradient/shadow/blur |
| Ruled out: hold menu items (cooks 13, 15, 16) | yes, not built here | the hold-menu half of the locked decision belongs to cooks 13, 15, 16; `grep "Stop sharing" src` finds only this sheet |
| Ruled out: src/App.tsx edits; mount from library-lists.tsx with lazySheet | yes | App.tsx not in the diff; `SharedByMeSheet = lazySheet(...)` in `src/library-lists.tsx`; build emits `shared-by-me-*.js` as its own chunk |
| Only the owner stops sharing | yes | the Worker routes refuse others (`not-yours`); the sheet lists only `/api/shares/mine` and words that refusal |
| What the player sees: wording, row leaves at once, empty, error + Try again | yes | "Cancel keeps the share" (exact "Stop sharing Friday Set with The Band?", "Yes, stop", "Cancel"), "Stop sharing removes it on both phones" (`__noReload`), "empty state shows You share nothing yet.", "server error keeps the row" |
| Owned files only | yes | `git diff --stat origin/mls-int-20261113...HEAD`: the five owned files plus `reports/shared-by-me/*` (paperwork path the runner asks for) |
| Commit 1 = new cases, red by name; then green | yes | 6ced902 is tests only; red-at-6ced902 exit=1 with 9 FAIL by name; check-final exit=0 |
| Tests the reviewer will expect (happy, failure, Escape/outside tap, 44 px, screens) | yes | the 15 cases in the evidence table, all ok in `after-fix2` |
| Each evidence row passes | yes | lists shares / stop works / cancel safe / errors kind: ok in `check-final` and in the rerun under the `check2` label (exit=0) |
| Report starts with HANDOFF, ends with the evidence table | yes | first line `## HANDOFF`; last section is the evidence table |
| EDGE-CASES row | ready, not pasted | the PATH JAIL forbids writing `cooks/EDGE-CASES.md`; the row is in `reports/shared-by-me/EDGE-CASES-row.md` and `cooks/reports/shared-by-me/EDGE-CASES-row.md` |

## QUESTIONS

- None blocking. The out-of-order `/api/shares/mine` race is now guarded on the main load too, and it has a case.
- Deep verify at 0b60062 also failed `check:settings-panel` (P9 timed out, then P3 and P11) and `check:metronome-icon`
  (M4 "off in day: 1.09:1"). Per the CoS note and the weakened-check lesson, I edited neither. Both are outside the
  brief's named checks. Laptop evidence that this branch does not cause them (Edge on Windows; logs in the run's tool-logs
  folder and `%TEMP%\sbm-m4.txt`, `%TEMP%\sbm-sp.txt`):
  - metronome-icon M4 reads colors 60 ms after a theme switch (`check-metronome-icon.ts:418-420`), so a reading taken
    mid-transition gives about 1:1. Run alone (`CASE="M4 four looks"`), alternating, at untouched base e9b94d1 it FAILs 2 of 3
    (1.01:1, 1.09:1) and at head 2 of 3 (1.01:1, 1.03:1). Full runs: head FAIL M4 twice (2.85:1, 2.89:1), base M4 ok twice.
  - settings-panel at head passes 2 of 2 locally (`head-settings-panel` exit=0, then 34 ok). Base passes P3, P9 and P11.
    Its only FAIL, R1, comes from the scratch repo lacking commit c37ec28, which R1 reads from git.
  - The sheet's CSS has only `.shared-by-me-*` selectors, and `src/library-lists.tsx` touches only the Setlists list.
  - Why M4 flips: `.metronome-pill` has `transition: background-color 150ms` (`src/song-controls.css:331-333`), and M4
    reads its colors 60 ms after the theme switch. Whether a frame ran in that gap decides the ratio. M4 runs on
    `#/song/<id>`. This branch's sheet code and CSS load only when the sheet first opens (`React.lazy` in
    `src/lazy-sheet.tsx:11-23`), so none of it is on that page.
  - CI history: of the last 40 failed Deep verify runs, `check:settings-panel` also failed on `fix/band-song-dupes`
    (twice, d5d9833) and `cook/band-bar-revert` (e31e451). `check:metronome-icon` failed elsewhere only on its own branch.
  - No CI run exists at this head, because CI runs only after a push and this cook may not push.
  - Resume session (same code as aaf12f0): the full `npm run check:metronome-icon` at head FAILed once on M24 only
    (finger hold 1249 ms against the 1000 ms limit; the untouched base failed M24 the same way at 1151 ms in
    `base-metronome-icon2`). M4 was ok. The one rerun passed: `q: [s2-head-metronome-icon-rerun] exit=0`,
    `check:metronome-icon passed`, M4 ok, M24 721/518 ms. A third run passed too: `q: [s2-head-metronome-icon-3] exit=0`,
    M4 ok, M24 707/509 ms. That makes 2 passes in a row at head.
  - Lint: package.json has no `lint` script (`npm run lint`: `Missing script: "lint"`). `lint:report` exits 0 with
    1 error and 5 Prettier diffs. The error is `src/library-lists.tsx` react-hooks/set-state-in-effect, and the base copy
    has the same error at line 132 (this branch adds one import line above it). `library-lists.tsx` and `package.json`
    already fail Prettier at base, and so does the brief's pattern file `src/friends.tsx`. The corrective brief says
    "No other changes", so I left the three new files unformatted. House style is not Prettier: 111 of the 170
    top-level `src/` files this branch does not touch fail `prettier --check`.
  - Every file in the diff is required by a brief line: the owned files (src/shared-by-me.tsx, .css, src/library-lists.tsx,
    scripts/check-shared-by-me.ts, package.json one line), "Commit VERIFY.md (left uncommitted)", and "Write REPORT.md and
    FIX-PROOF.txt under reports/shared-by-me/" plus "EDGE-CASES-row.md". The 800-line rule is listed under "Neon:".
    This run is Opus, and the product code is 251 changed lines (plus 799 check lines and 186 lines of paperwork).
  - Owner steps outside this cook: a CI rerun needs a push (forbidden), and the EC-126..128 paste goes into
    cooks/EDGE-CASES.md, outside the write jail. The brief asks only for the row file.
  Suggest one CI rerun. If M4 stays red there, its 60 ms wait is the thing to fix (in its own cook, since that check is not owned here).
- VERIFY.md is in the diff because the corrective brief says "Commit VERIFY.md (left uncommitted)".

## Proof runs

Mutation runs use `%TEMP%\sbm-mutate.mjs` on a `git archive HEAD` scratch tree with a junctioned `node_modules`; logs
are in the run's `tool-logs` folder. The first M3 run (`mut-M3`) also failed the old-shape case, because a failed case
left the sheet open; 56f4583 moves each case's close into `finally`, and `mut-M3b` shows the cases are now independent.

Self-check fix pass 1 uses `%TEMP%\sbm-mutate2.mjs` (M4 to M7) the same way, on a `git archive` of the fix commit.

## Evidence table (proofs: check:shared-by-me)

| Objective | Proof case | Result |
|---|---|---|
| builds | `npm run build` | `q: [build] exit=0` (20261210-060323-283-build.log) |
| lists shares | "band and friend shares are listed" | ok (check3, exit=0) |
| stop works | "Stop sharing removes it on both phones" | ok (check3, exit=0) |
| cancel safe | "Cancel keeps the share" | ok (check3, exit=0) |
| errors kind | "server error keeps the row" | ok (check3, exit=0) |
| signed out | "signed out shows no button" | ok (check3, exit=0) |
| close + 44 px | "Escape and outside tap close the sheet", "screens: ..." | ok (check3, exit=0) |
| double tap | "double tap on Yes, stop sends one request" | red check2 exit=1, green check3 exit=0 |
| old shape | "an older server reply without codes or skipped still lists" | ok (check3, exit=0) |
| red at tests-first | this head's check run on a `git archive 6ced902` scratch tree | `q: [red-at-6ced902] exit=1`, 9 FAIL by name (all but "signed out shows no button", which holds with no button at all) |
| stale-ui mutation | M1: drop `onBandChanged={shared.refresh}` | `q: [mut-M1] exit=1`, only "Stop sharing removes it on both phones" FAILs (Friday Set stays in Sam's own Shared with me) |
| data-shape mutation | M2: `(reply.codes ?? [])` -> `reply.codes` | `q: [mut-M2] exit=1`, only "an older server reply without codes or skipped still lists" FAILs |
| state-machine mutation | M3: drop `if (stoppingRef.current) return;` | `q: [mut-M3b] exit=1`, only "double tap on Yes, stop sends one request" FAILs |
| final head | `npm run build`, `npm run check:shared-by-me` at 5ae5963 (same code as this head) | `q: [build-final] exit=0`, `q: [check-final] exit=0`, 10 ok |
| fix1 red before | 4 new cases, src at b2614b2 | `q: [before-fix] exit=1`, FAIL Escape-confirm and Stopping… only |
| fix1 green after | `npm run check:shared-by-me` at 836b013 | `q: [after-fix] exit=0`, 14 ok (20261210-062017-1017-after-fix.log) |
| fix1 one-copy | `npm run check:one-copy` at 836b013 (Escape still goes through `useEscape`) | `q: [one-copy] exit=0` |
| fix1 skipped notice mutation | M4: never show the `skipped` notice | `q: [mut-M4] exit=1`, 13 ok, only the skipped case FAILs (`the sheet says some rooms were not checked`) |
| fix1 skipped Try again mutation | M5: drop the notice's Try again | `q: [mut-M5] exit=1`, 13 ok, only the skipped case FAILs (`a 44 px Try again beside the notice (null)`) |
| fix1 empty-state guard mutation | M6: drop `&& skipped === 0` from the empty state | `q: [mut-M6] exit=1`, 13 ok, only the skipped case FAILs (`no "You share nothing yet." while rooms are unchecked`) |
| fix1 failed-chunk mutation | M7: the failed chunk shows "Opening…" instead of "couldn't load" | `q: [mut-M7] exit=1`, 13 ok, only the blocked-code case FAILs (`timed out waiting for the couldn't-load sheet`) |
| fix2 red before | new case at 2c47521, src still at 0b60062 | `q: [before-fix2] exit=1`, 14 ok, FAIL only "an older load that answers after a stop does not bring the row back" |
| fix2 build | `npm run build` at d19cc5e | `q: [build-fix2] exit=0` (20261210-064550-41-build-fix2.log) |
| fix2 green after | `npm run check:shared-by-me` at d19cc5e | `q: [after-fix2] exit=0`, 15 ok, `check:shared-by-me passed` (20261210-064601-491-after-fix2.log) |
| deep-verify settings-panel | `npm run check:settings-panel` at head code | `q: [head-settings-panel] exit=0`, 34 ok (20261210-064712-416-head-settings-panel.log) |
| deep-verify metronome-icon | `npm run check:metronome-icon` at head code, resume session | first run FAIL M24 only (1249 ms, base flakes the same); then two passes in a row: `q: [s2-head-metronome-icon-rerun] exit=0` and `q: [s2-head-metronome-icon-3] exit=0`, M4 ok in both (20261210-071327-220-…-rerun.log, 20261210-071658-860-…-3.log) |
| fix2 no check weakened | `git diff 0b60062 HEAD -- scripts/check-shared-by-me.ts` | 0 removed lines |
| pr210 reproduce | head check vs `drop-all` mutant (401, not-yours, offline branches deleted) | `RESULT old-check_drop-all exit=0`, 15 ok: the finding holds (`q: [mutant-chain2] exit=0`, 20261210-075339-3083-mutant-chain2.log) |
| pr210 new case, head | "each refusal shows its own words, keeps the row, and Close still works" at d27797c src | `q: [head-newcase] exit=0`, 16 ok (words were right; the gap was the case) |
| pr210 new case vs mutants | `drop-401`, `drop-not-yours`, `drop-offline`, `swap-401-not-yours` | each exit=1, 15 ok, the new case the only FAIL (mutant-chain2, mutant-chain) |
| pr210 build | `npm run build` at b8f66ed | `q: [build-final] exit=0` (20261210-075950-3289-build-final.log) |
| pr210 green after | `npm run check:shared-by-me` at b8f66ed | `q: [check-final] exit=0`, 17 ok, `check:shared-by-me passed` (20261210-080009-3318-check-final.log) |
| pr210 guard red | guard case with d27797c src, and with an uncovered `too-many` sentence | `failed-head-src2 exit=1`, `uncovered-sentence exit=1`, guard the only FAIL in both (`q: [guard-chain2] exit=0`, 20261210-080052-3347-guard-chain2.log) |
| pr210 no check weakened | `git diff d27797c HEAD -- scripts/check-shared-by-me.ts` | 0 removed lines |
