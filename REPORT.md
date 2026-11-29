## HANDOFF
GOAL: An unsaved chart or title edit is not silently thrown away. A reload brings the edit back, or the player is honestly warned. Two tabs editing the same song cannot silently overwrite each other.
DECIDED: Opus 5.5 (`claude-opus-5-5`), effort high, branch `cook/unsaved-edit-guard` off `origin/mls-int-20261113` (5138f31). Autosave of the open song's Edit form to `leadSheetsEditDraft.<song id>[.<account id>]` on this phone, per account like `leadSheetsSongDraft` (pattern only; `src/song-version.ts` untouched). After a reload or leaving the song, the song page shows "You have changes to this song that you haven't saved." with Keep editing and Discard changes, and More > Edit opens on the kept change too. Cancel / Escape / Discard throw it away; Save drops it. No draft is kept when the form matches the saved song, or when the chart is only spaces. Two tabs: Save compares the library's stored song with the one the edit began from; if another tab saved since, it says "This song changed since you opened it hereΓÇª" and waits for Replace with mine. A tab whose stored change another tab wrote leaves it alone and says the song is open in another tab; an account change while Edit is open never writes the edit under the new owner's key (d78db00); while a change is not kept, `beforeunload` asks first (second guard only).
REJECTED: redoing `p3-save-on-exit` (version dialog untouched); a new cloud sync; merging two charts; `beforeunload` as the main guard; reading the account mark a second way inside the editor (App passes `owner` on its existing line instead).
DONE MEANS: met. Against the base `src/`, B4 (1, 2, 5, 6, 7) fails on silent loss and B5 (3a, 3b) on a silent overwrite; on this head all 9 cases pass. No false warn (4) passes on both. `npm run build`, `check:unsaved-edit-guard`, `check:portable` and `check:one-copy` exit 0 three runs in a row; `check:song-paste`, `check:new-song`, `check:save-model`, `check:privacy` and `check:storage` exit 0. No lint script. VERIFY.md line 1 is `VERDICT: PASS` from a fresh Opus judge (pass 2, after d78db00 fixed pass 1's one P2: an account's edit copied to the signed-out key on an account change with Edit open). The only test edit after commit 1 is de946a3, authorized by the CoS ruling on cases 5 and 6 (DECISIONS.md).
SOURCE: DataMuse report `mls-battery-chaos-datamuse-2026-11-29.md` (B4, B5, A9), Nov 29 2026; Terry t827u; `src/song-editor.tsx`; `src/song-version.ts` (pattern only); CoS ruling 2026-11-29 (`state/brief-unsaved-edit-guard-resume.md`).
NEEDS TERRY: none. For the CoS, not blocking: QUESTIONS.md asks to keep `src/data-kinds.ts` (one entry; `check:privacy` exits 1 without it), the one file outside the brief's owned list. The note's style moved into `src/song-editor.tsx` (4866b3f), so `src/song-editor.css` is unchanged.
STATUS: Done on `cook/unsaved-edit-guard`, committed, not pushed. This session's goal forbids a push, so the resume brief's push and PR steps are left to the runner. The two judges ran as headless `claude -p --model claude-opus-5-5` sessions with read-only tools.

## unsaved-edit-guard: commits and results (Nov 29 2026)

1. `16a32b2` check:unsaved-edit-guard, tests only, plus its one package.json line. Red on the head 5138f31: 7 of 9 FAIL
   (1, 2, 3a, 3b, 5, 6, 7: after a reload with no Save there is no word and the change is gone; 3a: tab B's Save wins
   over tab A's with no word). 4 (no false warn) and 8 (no page errors) pass on the head, as they should.
   Log: `C:\Users\guard\cooks\reports\unsaved-edit-guard-red-on-head.log`.
2. `d3943e2` the fix: `src/editor-draft.ts` (new), `src/song-editor.tsx`, `src/song-editor.css`, `src/storage.ts`
   (key helper; Delete also removes it), `src/data-kinds.ts` (one entry: check:privacy requires every stored key to be
   described, and the privacy page should say chart text is kept), `src/App.tsx` (`owner={owner}` added on the existing
   SongEditors line; still 488 lines).
3. `1b6f30f` QUESTIONS.md (then open) and this report: parked on the case 5/6 test bug.
4. `de946a3` the CoS-authorized test edit: cases 5 and 6 replace "Paper boats are drifting down the river" (a line
   case 3a leaves in place), and each chart fill there asserts the box holds the new words. No other line changed.
5. `4106fee` QUESTIONS.md stamped ANSWERED, DECISIONS.md entry.
6. `76540b8` VERIFY.md (self-check) and this report.
7. `d78db00` judge pass 1's P2: `useKeptEdit` pins the key it opened for, so an account change with Edit open never
   writes the edit under the new owner's key. Scratch Chrome probe in `.verify-logs/ueg/probe/` (not committed).
8. `f3dde5e`, `4068325`, `de0291a` VERIFY.md (`VERDICT: PASS`, judge pass 2, the bite proof by revert) and this report.
9. `4866b3f` the note's style moves from `src/song-editor.css` into `src/song-editor.tsx` (owned), same values; the
   stylesheet is back to the base. Three green rounds after it.
10. The last commit: QUESTIONS.md, VERIFY.md and this report, HANDOFF in its body.

After d78db00: three more rounds of build, `check:unsaved-edit-guard` (9 ok), `check:portable`, `check:one-copy`, every
one exit 0; `check:song-paste`, `check:new-song`, `check:save-model`, `check:privacy`, `check:storage` exit 0.

Resume results at 4106fee (src unchanged since d3943e2): three rounds of build, `check:unsaved-edit-guard` (9 ok),
`check:portable`, `check:one-copy`, every one exit 0. Bite proof: base `src/` with the edited test gives 7 FAIL
(1, 2, 3a, 3b, 5, 6, 7), exit 1; 5 fails on `signed in: the change is kept` and 6 on `a kept change shows the note`.
`check:song-paste` 80 ok, `check:new-song` 36 ok, `check:save-model` and `check:privacy` exit 0. Logs: `.verify-logs/ueg/`.

The earlier state, kept as the record:

At d3943e2 on this laptop (Edge via `CHROME`): `npm run build` 0, `check:portable` 0, `check:one-copy` 0,
`check:privacy` 0 (61 keys), `check:file-urls` 0, `check:song-paste` 0 (80 ok), `check:save-model` 0,
`check:storage` 0, `check:new-song` 0 (36 ok), `check:song-start` 0 (11 ok). No lint script.
`check:unsaved-edit-guard` exits 1: 7 of 9 ok, 5 and 6 FAIL for the test bug described in QUESTIONS.md. A temporary
copy with only the three `.replace` targets changed passed 9 of 9 (exit 0) and was deleted.
Not done yet, waiting on the ruling: three green runs in a row and VERIFY.md self-check.
The p3 version dialog is unchanged: no edit to `src/song-version.ts`, `src/version-exit.tsx` or `src/teach.tsx`.
The pstack poteto-mode skill could not be loaded (it allows user invocation only), so this session followed the brief directly.

### Escalated retry, Nov 29 2026 (after cook exit 7, G1-goal-impossible)

The retry found the work done and committed at ff8c4b4, so it did not rebuild anything. The first attempt's transcript
confirms the cause of exit 7. Every goal-hook refusal named condition (4): `src/data-kinds.ts` is outside the owned list
and has no ruling. It is required anyway:
- With the base `src/data-kinds.ts` and everything else at HEAD, `check:privacy` exits 1:
  `FAIL stored key "leadSheetsEditDraft" is described in src/data-kinds.ts`. With the one entry restored, it exits 0.
- The brief allows a new draft key in `src/storage.ts`, and says the existing checks must still pass.
- The repo's privacy rule says every stored key is described there, and the privacy page shows that text to the player.
- Hiding the key from the scan, or filing chart text under another key's description, would make the privacy page wrong.

So the entry stays, and the QUESTIONS.md item is for information only. The one test edit after commit 1 (de946a3) only
changes the lyric line it edits and adds three stricter asserts, as the CoS ruling in DECISIONS.md allows.

The retry re-ran everything at ff8c4b4 (logs in `.verify-logs/ueg3/`):
- Three rounds of `npm run build`, `check:unsaved-edit-guard` (9 ok), `check:portable` and `check:one-copy`. Every run exited 0.
- Bite proof, with base `src/` and this head's check: exit 1. Cases 1, 2, 3a, 3b, 5, 6 and 7 FAIL. Cases 4 (no false warn)
  and 8 pass. `src/` was then restored from HEAD.
- `check:song-paste`, `check:save-model`, `check:new-song`, `check:privacy` and `check:storage`: each exited 0.
- There is no diff in `src/version-exit.tsx`, `src/teach.tsx` or `src/song-version.ts`. `src/App.tsx` is 488 lines. There
  is no lint script.

## HANDOFF
GOAL: A player can reorder songs in a personal setlist by dragging a row with a mouse or a finger, and with the keyboard, and the new order is stored and still there after a reload.
DECIDED: Opus 5.5 (`claude-opus-5-5`), effort high, branch `cook/setlist-reorder-drag` off `origin/mls-int-20261113` (f7a4716). A finger keeps the 500 ms still hold (`HOLD_MS`), and a move of 10 px (`MOVE_LIMIT_PX`) inside it still drops the press, so a swipe scrolls and a tap moves nothing. A mouse press now lifts the row as soon as it moves 10 px, instead of being cancelled (`dragPress` records the pointer type; `dragMove` lifts when `liftOnMove`). A still mouse hold also lifts the row, as before. A pen follows the finger rule. Keyboard ArrowUp/ArrowDown is unchanged.
REJECTED: a new setlist screen; changes to Show code, Live Next/Prev or band setlists (no shared handle is involved and no case there went red); removing the keyboard path; treating a mouse drag as a stand-in for a finger (each has its own case); telling testers to hold still.
DONE MEANS: met. B45 (mouse drag) fails on the head because the move cancels the press (`lifted=false after 45 ms`), and passes on this head. B46 (finger, 360 and 390 px), B47 (tap or click) and B48 (ArrowDown then ArrowUp) pass on both. Each goes red on a mutation that drops its behavior. The order survives a reload in B45, B46 and B48. `npm run build`, `check:setlist-builder`, `check:portable` and `check:one-copy` exit 0 three runs in a row. There is no lint script. VERIFY.md has no open P0 to P2.
SOURCE: DataMuse report `/workspace/switchboard-ops/relay/mls-battery-chaos-datamuse-2026-11-29.md` (C6, D1, earlier B5), board `m_mx1letfwa4f082a6f4`, Nov 29 2026; `src/setlist-builder.tsx`, `src/setlist-builder-model.ts`.
NEEDS TERRY: none. Terry t827u (Nov 29 2026 1:59 AM ET) pre-approved fixing what DataMuse finds.
STATUS: Done on `cook/setlist-reorder-drag`, committed, not pushed (the runner pushes `cook/*`).

## Commits

1. `356131f` check:setlist-builder: B45-B48 mouse drag, held finger, tap, arrow keys (tests only). 309 lines added, 0 removed. No file under `scripts/` changed after it.
2. `8a7c8a5` setlist builder: a mouse that moves 10 px lifts the row instead of cancelling the press (`src/setlist-builder-model.ts`, `src/setlist-builder.tsx`, one `cursor: grabbing` line in `src/setlist-builder.css`).
3. `4c29e3f` VERIFY.md and this REPORT.md. This commit replaced both files whole, which dropped the earlier cooks' text.
4. The last commit puts that earlier text back under this cook's section (VERIFY.md is a shared log, see cc76c02), so
   both files only gain lines. The HANDOFF is in its body.

## The cases (all in `check:setlist-builder`; no new `check:*` name)

All run in real headless Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`; this laptop's `CHROME`
pointed at Edge, so the runs set it to Chrome). The phone is signed out (after B13). The songs are the check's made-up
songs. Each expected order is worked out in the check (`expectMove`), not read from the app.

- **B45 a mouse drag moves the song and keeps it.** 1280 x 800, touch emulation off, CDP mouse events. A pointerdown watcher
  asserts every press was `mouse`. Press the handle, move 17 px or more on the first step (checked to be 10 px or more),
  and assert the row is lifted at once, under 500 ms. Then drop it below the third row. Then a drag on the row's song
  words, last song to the top. Then Escape mid-drag: the builder stays open, no row stays lifted, and a later button-up
  move lifts nothing. Each step checks the screen and the stored `songRefs`. No fetch during the reorder. After a reload
  the order is the same on the Setlists screen and through the real reader. Song ids are unchanged.
- **B46 a held finger drags the song at 360 and 390 px and keeps it.** 360 x 800 and 390 x 844, touch emulation on, CDP touch
  events, press on the handle. Asserts a still 650 ms hold lifts the row before any move, then the drag to the top. It
  checks the stored order and that every press was `touch`. No fetch, and the order holds after a reload, at each width.
- **B47 a short tap or click moves nothing.** At 1280 px: a mouse click on the handle, a click on the row, and a click that
  wobbles 3 px. At 360 px: a finger tap on the handle and one on the row. After each, a wait past the hold time, then:
  nothing lifted, the screen and the stored order unchanged, and the same after a reload.
- **B48 arrow keys on the handle move the song both ways and keep it.** Real `Input.dispatchKeyEvent` ArrowDown on handle 0,
  stored, focus follows the moved song, reload. Then ArrowUp on handle 2, stored, focus follows, reload.
- **B1 to B44 kept**, including B3 hold and drag, B4 a swipe is not a drag, B5 keyboard and cancel, B26 a long drag scrolls
  the list, and B28 a sync in the middle of a drag moves nothing.

## Fail before, pass after

| case | f7a4716 code + 356131f cases | 8a7c8a5 |
| --- | --- | --- |
| B45 a mouse drag moves the song and keeps it | FAIL: `a mouse press on the handle that moves 10 px lifts the row at once, not after a 500 ms hold (lifted=false after 45 ms)` | ok |
| B46 a held finger drags the song at 360 and 390 px and keeps it | ok (pin) | ok |
| B47 a short tap or click moves nothing | ok (pin) | ok |
| B48 arrow keys on the handle move the song both ways and keep it | ok (pin) | ok |
| B1 to B44 (44 cases) | ok | ok |

Totals: head 47 ok, 1 FAIL, exit 1. This head: 48 ok, exit 0. The pins and their red mutations are in VERIFY.md (M1 to M5).

## Checks

Three runs in a row on 8a7c8a5 (`/tmp/mut/green3.sh`, one after another, one Chrome at a time):

| run | `npm run build` | `check:setlist-builder` | `check:portable` | `check:one-copy` |
| --- | --- | --- | --- | --- |
| 1 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |
| 2 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |
| 3 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |

There is no `lint` script in package.json.

Not run: the full `npm run verify` (every `check:*`). The brief names four checks, and the auth-family checks need the
flock this Windows laptop does not have. The builder is only mounted from `src/library-lists.tsx`. Two other checks
open it to tap Show code, and both were run once on this head: `check:setlist-code` exit 0 (11 ok), and `check:join-links` exit 0 (14 ok).

## Leftover risk

- P3: a mouse pressed within 10 px of the window edge and let go outside the window, before any lift, sends the page no
  `pointerup`. The hold timer then lifts the row with the button up, until the next click or Escape. The head behaves
  the same way: its hold was its only path. Not fixed, because the cases are frozen after commit 1 and the fix would
  ship untested.
- Pen input keeps the finger rule (a 500 ms hold). No case uses a pen, and DataMuse reported none.
- On a laptop with a touch screen, a finger still needs the hold. A mouse on the same laptop drags at once.
- The checks ran on Windows 11 with Google Chrome headless, not on the Linux `/usr/bin/google-chrome` default.

## pstack skills

`/pstack:poteto-mode` was asked for first. The Skill tool refused it ("disable-model-invocation: ask the user to run it"),
so the session ran without it. No other pstack skill was loaded.

---

## HANDOFF
GOAL: Replace the single-path fixes for Save / draft / sign-out with one formal model that replays every past bug in that area.
DECIDED: Opus, high (MODEL-RULES.md). Terry yes at 5:26 PM ET Nov 21 (t130s642). Batch-end hardening step 2 of 3. Starts after the check-registry PR merges. Runs in CI as a normal check file.
REJECTED: another single-path regression check; deleting any R015-R022 check before the model is proven to fail on that check's original bug; Fable unless a step is stuck (call it out in REPORT.md).
DONE MEANS: a small state model (drafts, Save, Save as, 401 sign-out, offline open, older-build handoff, account named after open) runs as a check; it FAILS on each of the R015-R022 original bugs (pre-fix commits) and PASSES on mls-int; only the R015-R022 checks the model provably covers are retired, the rest stay; REPORT.md starts with this filled HANDOFF and has a table of bug, pre-fix commit, model result.
SOURCE: REGRESSIONS.md rows R014-R022 in briefs\reports\optim-refs; the Save model code in src; existing check files for the sheet controls and save path.
NEEDS TERRY: none for this step. One small open question about current behavior is under "Open" below.
STATUS: Done on cook/model-save-signout, not pushed. `check:save-model` FAILS on all six pre-fix commits (the eight bugs R015-R022). For every bug, that bug's own trace is present at its pre-fix commit and gone at its fix commit. The model PASSES on mls-int: the branch now has mls-int 02b9c87 (PR #137) merged in, and `check:save-model` exits 0 there. 11 Chrome cases are retired from `check:ux-sheet-controls-save` (R015, R016, R018, R019, R020, R022). The 3 cases for R017 and R021 stay. `npm run build` exits 0. There is no lint script. Every number below was re-run in the Nov 28 retry session.
MODEL: Opus 5.5, high. The first attempt stopped with cook exit 7 (G1-goal-impossible). The automatic step-up retry (Opus 5.5 again) found the work done, so it did not rebuild it. Instead it:
- merged the new mls-int tip
- re-ran build, the model on HEAD and all 12 replays
- audited each retired case against the model (table below)
- fixed this report

Fable was not used. No exit note from the first attempt was found under briefs, so its reason is inferred: the likely cause is the three brief items below that no session can meet. None of them is a gap in the model.
DEVIATIONS (the three items this session cannot meet):
- **The registry PR is not merged.** The check-registry PR (#99) is still OPEN (`gh pr view 99`: state OPEN, mergedAt null, Nov 28). The brief says this step starts after it merges, so this step began before it landed. The check uses the discovery the repo has today: `scripts/check-save-model.ts` plus one `check:save-model` line in package.json, which `verify.sh` and `ci-shard.mjs` pick up. Under #99 every check gets a one-line shim, `scripts/checks/<name>.check.ts`, that holds `import "../check-<name>.ts";`, and the check file stays where it is. This branch already ships that shim, `scripts/checks/save-model.check.ts` (`import "../check-save-model.ts";`), so #99's registry discovers the check as soon as it merges. Run directly, the shim exits 0. #99 has no save-model shim of its own, so the two do not conflict. Whoever merges #99 with this branch should drop the `check:save-model` package.json line, as #99 does for every other check line. That is a merge-seam item: `scripts/migrate-check-lines.mjs` ran on #99's own base and does not know this line. `check-save-model.ts` itself needs no change.
- **The skill was refused.** The brief opens with `/pstack:poteto-mode`. The Skill tool refused it in both sessions ("disable-model-invocation: ask the user to run it"), so the work ran without it.
- **No push and no PR.** The escalated-retry instructions and the session goal both say do not push. The PR body is drafted at the end of this report for the push step.

## What the model is

`scripts/check-save-model.ts`, one file of about 480 lines, hand-written, with no new dependency (esbuild and fake-dom already serve check:teach).

- **The model** is a pure function, `next(state)`. It covers:
  - who owns the song visit: an answered account; the account the signed-in mark names (an offline or slow open); a mark `"1"` from an older build that names no account; or the signed-out player
  - each owner's stored draft, and the held draft with its refusal and its Save as
  - the song's versions and which one is picked
  - a phone that refuses version writes or draft writes
- **The moves:**
  - the player's: transpose up and down, Revert, Save ΓåÆ Save asΓÇª, the dialog's Save and Cancel, Save to this version, and picking any version or Default
  - the server's: /api/me answers with the account, answers 401, or the phone is offline
  - the phone's: reload, and storage full for versions, full for drafts, or not full
- **The explorer** runs breadth first from 36 seed phones: mark {none, "1", account} ├ù signed-out draft {none, +2, 0} ├ù account draft {none, +2} ├ù {no versions, one settings-only version}. Within 6 moves it reaches 7,281 model states and 34,789 transitions. It replays every transition on the real code and compares every observable after the move: the key the sheet plays, Save, Revert, the Save as dialog, Couldn't save, both stored drafts (through `loadDraft`), the stored versions (through `loadScrollVersions`), the stored mark, and whether /api/me is still asked. Any difference prints `FAIL <rule> after <move> (mark ΓÇª)` with the shortest move list that reaches it. About 28 s on this laptop.
- **The real code:** a 20-line probe mounts the real `useAccount`, `useSongVersion` and `SongLine` in fake-dom. The probe is App's song screen cut down to the Save model. Taps go through SongLine's own buttons. Transpose goes through `state.set`, as App's key buttons do. /api/me goes through the real `api()` into a `fetch` the explorer answers. Nothing in src is mocked. The probe copies one line of App glue: before d802ab3, App named the owner as `account?.userId ?? null`; it has taken `useAccount().owner` since. The probe uses `owner` when `useAccount` returns one, so a past commit runs with its own App behavior.
- **Replaying a past commit:**
  1. `git archive <commit>` into a gitignored folder of this worktree. package-lock.json is byte-identical at every replayed commit, so this worktree's node_modules are exact.
  2. Copy `scripts/check-save-model.ts` and `scripts/fake-dom.ts` into its `scripts/`.
  3. Run it with `node --experimental-strip-types`.

## Bug, pre-fix commit, model result

Each pre-fix commit is the tests-first commit right before that bug's fix in PR #60 / #61 (`refs/pull/60/head`, `refs/pull/61/head`), so its src is the buggy tree. R015, R016 and R017 were fixed together in 65abe1e, so they share a pre-fix commit. "Gone at fix" means that exact trace line is missing from the model's output at the fix commit.

| Bug | Pre-fix commit | Model at pre-fix (exit) | The bug's own trace at pre-fix | Fix commit | Trace at fix |
|---|---|---|---|---|---|
| R021 offline open hid the account's draft and wrote to the signed-out entry | 79c19e2 | FAIL (1), 175 FAIL lines (174 traces + summary) | `[mark A, A draft 2] open`: shown should be 2, app has 0. `[mark A] open ΓåÆ up`: signed-out draft should be none, app has 1 | d802ab3 | gone, both |
| R015 one key for every account's drafts, Revert came back on a full phone | f8a46e3 | FAIL (1), 91 FAIL lines (90 + summary) | `[signed-out 2, A 2] open ΓåÆ full drafts ΓåÆ revert`: signed-out draft should be none, app has 2 (also `ΓåÆ pick 0`) | 65abe1e | gone |
| R016 the song line kept its own "refused", Couldn't save after Revert | f8a46e3 | (same run) | `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert`: refusal should be false, app has true | 65abe1e | gone |
| R017 older-build change in a second holder vanished when /api/me named the account | f8a46e3 | (same run) | `[mark 1] open ΓåÆ up ΓåÆ me answers A`: shown should be 1, app has 0 | 65abe1e | gone |
| R018 Couldn't save stayed after a 401 sign-out with no draft | c206676 | FAIL (1), 28 FAIL lines (27 + summary) | `[mark A] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401`: refusal should be false, app has true | 7186e7c | gone |
| R019 Save as outlived its draft after a 401 | 2318ba3 | FAIL (1), 26 FAIL lines (25 + summary) | `[mark A, A 2, 1 version] open ΓåÆ save as ΓåÆ me answers 401`: dialog should be false, app has true | 50ef73b | gone |
| R020 Save as stayed open after a 401 over a different signed-out draft | 417ff13 | FAIL (1), 9 FAIL lines (8 + summary) | `[mark A, signed-out 2, A 2] open ΓåÆ save as ΓåÆ me answers 401`: dialog should be false, app has true | 00e51bc | gone |
| R022 Save as outlived a 401 on a change made before the account was named | 8fb6b10 | FAIL (1), 8 FAIL lines (7 + summary) | `[mark 1] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401`: dialog should be false, app has true | f1599c6 | gone, and the model PASSES (0) |
| mls-int | 02b9c87 (merged into this branch's HEAD) | **PASS (0)** | none | | |

The REGRESSIONS.md rows R015-R022 do not name a bad commit: each reads "installed on merge 4c49c7a". The pre-fix commits above come from the PR #60 / #61 history, one per fix.

R014 (the Has timing chip) is outside the model's scope: it is a Songs-tab filter, not a Save state. Its case in `check:search` stays.

## Which checks were retired

The R0xx `.sh` files the ledger names (`tools/regression-checks/R015ΓÇªR022`) live on the old ux-cycle box, not in this repo. In this repo their guards are cases in `scripts/check-ux-sheet-controls-save.ts`. The model has proven itself against each bug below, so these cases are removed (222 lines, with the helpers only they used: `gatedApi`, `signOutWithSaveAsOpen`, `signedOutDraft`, `FULL_PHONE`).

**Every retired bug was fixed only in code the probe mounts.** `git show --stat <fix> -- src/` per fix:
- 65abe1e (R015, R016, R017): `song-version.ts`, `storage.ts`, `teach.tsx`
- 7186e7c (R018): `song-version.ts`
- 50ef73b (R019): `song-version.ts`, `teach.tsx`
- 00e51bc (R020): `song-version.ts`, `teach.tsx`
- f1599c6 (R022): `song-version.ts`

So no retired case was the only guard on App wiring. The one fix that touched `App.tsx` is d802ab3 (R021), and R021's Chrome case is kept.

Each row names what the case asserted, and the model observable and seed path that assert the same thing. The model checks every observable after every move, not only at the end.

| Bug | Retired case | Its assertions | Model observable and path that covers it |
|---|---|---|---|
| R015 | a Revert on a full phone stays reverted after reload when another account has a draft for the song | signed out shows no Save over the account's draft. On a full phone, Revert leaves the original key. After a reload it is still reverted. Back in the account, its draft shows | `shown`/`save` at open from `[mark none, A 2]`. `draftSignedOut` after `[signed-out 2, A 2] open ΓåÆ full drafts ΓåÆ revert`, and after the following `reload`. `draftAccount` stays 2 throughout. `shown` at open from `[mark A, A 2]` |
| R015 | a pick on a full phone drops the stored draft when another account has one for the song | the chip moves, the key is the version's, and no Save shows. After a reload, the same | `versions`, `shown`, `save` and `draftSignedOut` after `[signed-out 2, A 2, 1 version] open ΓåÆ full drafts ΓåÆ pick 0`, then `reload` |
| R016 | after a refused Save, Revert clears Couldn't save | no Couldn't save and no Save after Revert | `refusal`, `save` after `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert`, and after the dialog's refused Save, `cancel dialog`, `revert` |
| R018 | after a refused Save, a 401 that signs the phone out on the same song takes Couldn't save away with the draft | no Save, no Revert and no Couldn't save once signed out | `refusal`, `save`, `revert`, `mark` after `[mark A] ΓÇª save to version ΓåÆ me answers 401` |
| R019 | a 401 that signs the phone out while Save as is open leaves no Couldn't save without Save or Revert when the phone is full | no Couldn't save without Save or Revert | `dialog`, `refusal`, `save` after `[mark A, A 2, 1 version] open ΓåÆ save as ΓåÆ me answers 401 ΓåÆ full versions` |
| R019 | a 401 that signs the phone out while Save as is open saves no version other than the one the player opened Save as for | no version is written | `dialog` is false after the 401, so `save in dialog` is not a move. `versions` is checked after every move |
| R022 | a 401 sign-out with Save as open and no signed-out draft closes the dialog, writes nothing and shows the song's own key | dialog gone, no version written, the song's own key, no Save, no stored draft | `dialog`, `versions`, `shown`, `save`, `draftSignedOut` after `[mark A] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401` |
| R022 | ΓÇª and a signed-out draft that differs ΓÇª | dialog gone, nothing written, the signed-out draft shows with its Save | same, from `[mark A, signed-out 2]` |
| R022 | ΓÇª and a signed-out draft equal to the defaults ΓÇª | dialog gone, nothing written, that draft shows with no Save | same, from `[mark A, signed-out 0]` |
| R022 | ΓÇª on a change made before the phone could name its account ΓÇª | dialog gone, nothing written, the change is kept as the signed-out draft with its Save | `dialog`, `versions`, `shown`, `save`, `draftSignedOut` after `[mark 1] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401` (R022's own trace) |
| R020 | with a signed-out draft on the same song, a 401 while Save as is open closes the dialog and shows that draft with its own Save | dialog gone, any write holds the account's draft, the signed-out draft shows with its Save | `dialog`, `versions`, `shown`, `save` after `[mark A, signed-out 2, A 2] open ΓåÆ save as ΓåÆ me answers 401` (R020's own trace) |

**Account isolation is still guarded in Chrome.** The R015 case also asserted, through the real App and Worker, that a signed-out phone does not show the account's draft. The kept case "the draft is per account on a shared phone" (`scripts/check-ux-sheet-controls-save.ts:351`) still asserts that through the real App ("a signed-out phone shows another account's draft"), so no privacy guard is removed.

**Kept, on purpose:**
- **R021:** "signed in with /api/* unreachable at launch, the account's draft shows and nothing lands in the signed-out entry".
- **R017:** "a phone signed in by an older build, with /api/* unreachable at launch, keeps its change off the signed-out entry" and "ΓÇª keeps a change made before /api/me answers".

The model fails on both bugs too, so it guards them. These cases still stay, for two reasons. First, they guard that one account's change never lands in the signed-out entry on a shared phone, which is the CLAUDE.md "nothing leaks between accounts" privacy rule the brief says never to weaken. Second, they run the real App with real network blocking and a real Worker, so they cover App's owner wiring, the one line the model's probe copies.

**Suggested for the CoS:** retire the ledger rows' `.sh` checks for R015, R016, R018, R019, R020 and R022, and keep R017 and R021. I did not edit REGRESSIONS.md: it sits outside this repo and outside the brief's files.

## Verification on this branch

Re-run on Nov 28 by the retry session, after merging mls-int 02b9c87:
- `npm run build`: exit 0.
- `npm run lint`: there is no lint script in package.json.
- `npm run check:save-model` on HEAD: exit 0 (output below).
- All 12 replays: the same exit codes and FAIL counts as the first session (output below).
- Merge seam (both sides added a package.json check line): `check:ci-shard`, `check:one-copy`, `check:portable` and `check:storage` each exit 0 on the merged HEAD, with no FAIL lines.
- `check:ux-sheet-controls-save`:
  - First run: 1 FAIL, "a take's Done and a learn review's Save ΓÇª timed out waiting for the Review". That case is kept and this branch does not touch it. The run shared the CPU with the 12 replays.
  - One rerun, alone: exit 0, 38 ok, including the R017/R021 cases, "the draft is per account on a shared phone" and "no page errors". So it was a load timeout (CLAUDE.md rule 5).

From the first session, on e0e0402:
- `check:ux-sheet-controls-save` after the trim: exit 0, every remaining case ok, including the R017/R021 cases and "no page errors". The stock file cannot run on Windows: `new URL(..).pathname` gives `/C:/ΓÇª`, and `node_modules/.bin/tsc` is a shell shim. So I ran a temporary copy with `fileURLToPath` and `tsc -p worker` run first (exit 0), then deleted it. CHROME was Google Chrome.
- `check:teach`: same Windows `.pathname` issue. A patched temp copy passes (62 ok, exit 0) and was deleted.
- `check:storage`, `check:one-copy`, `check:ci-shard`, `check:portable`: exit 0.
- `check:ci-deep`: 1 FAIL, "pages.yml is unchanged". That file is untouched: `git show HEAD:.github/workflows/pages.yml | sha256sum` is the expected `96f37fΓÇª`. Only this Windows checkout's CRLF copy (`core.autocrlf=true`) hashes differently. It is not from this change and should be green on the Linux runner.
- I did not run the full `npm run verify` on this laptop: several checks cannot run on Windows (see memory note windows-pathname-checks). The Deep verify on the Linux runner is the full gate.

## Open

- **A Couldn't save with no Save and no Revert (current behavior, not one of R015-R022, not changed here).** Steps: change the key, fill the phone, then Save as ΓåÆ Save is refused. Cancel the dialog, then transpose back to the version's key. The draft is still held, so Couldn't save stays, but Save and Revert are gone because the draft no longer differs. The model encodes today's behavior, so it passes. Is this the behavior you want? If Couldn't save should go when the draft stops differing, change `settled` in the model and `useSongVersion` together.
- The check is planned at ci-shard's DEFAULT_SECONDS (60 s) until the next timing refresh adds it to SECONDS. `check:ux-sheet-controls-save` should drop well below its recorded 135 s now that 11 Chrome cases are gone.
- The spec prompt's batch-end step 6 (state/trusted-checks.json, PATTERN-BUFFER marks) is CoS state outside this repo. It is left for the CoS.

## PR body (for the push step)

Title: Formal model: Save / draft / sign-out (batch-end hardening step 2)

`check:save-model` explores a state model of drafts, Save, Save as, 401 sign-out, offline open, older-build handoff and the account named after open. Within 6 moves of 36 seed phones that is 7,281 states and 34,789 transitions. It replays every transition on the real `useAccount` ΓåÆ `useSongVersion` ΓåÆ `SongLine` in fake-dom, and every observable must match. It FAILS on each pre-fix commit of R015-R022: 79c19e2, f8a46e3, c206676, 2318ba3, 417ff13, 8fb6b10. Each bug's own trace is gone at its fix commit. It PASSES on mls-int 02b9c87, which is merged into this branch. 11 Chrome cases it covers are retired from check:ux-sheet-controls-save. The R017/R021 privacy cases stay, and so does "the draft is per account on a shared phone". Full outputs are in REPORT.md.

PASS on this branch:
```
ok   the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 54.1s
check:save-model exit 0
```

FAIL at each pre-fix commit. Exit codes: 79c19e2 1, f8a46e3 1, c206676 1, 2318ba3 1, 417ff13 1, 8fb6b10 1. Each bug's own FAIL line, present at pre-fix and gone at fix:
```
R021 79c19e2: FAIL ΓÇª [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ (no moves): shown should be 2, the app has 0
R015 f8a46e3: FAIL ΓÇª [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
R016 f8a46e3: FAIL ΓÇª open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
R017 f8a46e3: FAIL ΓÇª [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
R018 c206676: FAIL ΓÇª open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
R019 2318ba3: FAIL ΓÇª [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
R020 417ff13: FAIL ΓÇª [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
R022 8fb6b10: FAIL ΓÇª [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
```

≡ƒñû Generated with [Claude Code](https://claude.com/claude-code)

## Outputs

All of these were re-run in the Nov 28 retry session.

### PASS on this branch (mls-int 02b9c87 merged in)

```
$ npm run check:save-model     (HEAD 2c8ad1c = 32655ea + merge of mls-int 02b9c87)
ok   the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 54.1s
check:save-model exit 0
```

### Each bug's trace: present at pre-fix, gone at fix

Made by `grep -F` of the exact trace line in each commit's output.

| Bug | Pre-fix | Model at pre-fix | Trace at pre-fix | Fix | Trace at fix | Trace |
|---|---|---|---|---|---|---|
| R021 | 79c19e2 | exit 1 | present | d802ab3 | gone | `[mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ (no moves): shown should be 2, the app has 0` |
| R021 | 79c19e2 | exit 1 | present | d802ab3 | gone | `[mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up: draftSignedOut should be null, the app has 1` |
| R015 | f8a46e3 | exit 1 | present | 65abe1e | gone | `[mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2` |
| R016 | f8a46e3 | exit 1 | present | 65abe1e | gone | `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true` |
| R017 | f8a46e3 | exit 1 | present | 65abe1e | gone | `[mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0` |
| R018 | c206676 | exit 1 | present | 7186e7c | gone | `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true` |
| R019 | 2318ba3 | exit 1 | present | 50ef73b | gone | `[mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true` |
| R020 | 417ff13 | exit 1 | present | 00e51bc | gone | `[mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true` |
| R022 | 8fb6b10 | exit 1 | present | f1599c6 | gone | `[mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true` |

### FAIL on each pre-fix commit, and the run at each fix commit

Run as `node --experimental-strip-types scripts/check-save-model.ts` inside `git archive <commit>`, with this branch's check file and fake-dom.ts copied in. The last line of each block is the exit code.

<details><summary>R021: pre-fix 79c19e2 (175 FAIL lines), fix d802ab3 (91 FAIL lines)</summary>

```
== 79c19e2 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 37.3s
FAIL the sheet plays the owner's draft after open (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ (no moves): shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after open (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ (no moves): shown should be 2, the app has 0
FAIL one draft per owner, kept (signed out) after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up: draftSignedOut should be null, the app has 1
FAIL the mark names the account after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A: mark should be "A", the app has "1"
FAIL the sheet plays the owner's draft after up (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after me offline (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ me offline: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after reload (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ reload: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after full versions (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ full versions: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after full drafts (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ full drafts: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after pick default (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick default: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after up (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up: draftSignedOut should be null, the app has 1
FAIL the mark names the account after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A: mark should be "A", the app has "1"
FAIL the sheet plays the owner's draft after down (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ down: shown should be 1, the app has -1
FAIL the control for the move is on screen after revert (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL the sheet plays the owner's draft after me offline (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me offline: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after reload (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ reload: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after full versions (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ full versions: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after full drafts (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ full drafts: shown should be 2, the app has 0
FAIL one draft per owner, kept (account) after pick 0 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL the sheet plays the owner's draft after up (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up: shown should be 1, the app has 3
FAIL one draft per owner, kept (signed out) after pick 0 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after pick default (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick default: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after down (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ down: draftSignedOut should be 2, the app has 1
FAIL one draft per owner, kept (signed out) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ revert: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after revert (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down: draftSignedOut should be null, the app has 0
FAIL one draft per owner, kept (signed out) after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: draftSignedOut should be null, the app has 1
FAIL the sheet plays the owner's draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL one draft per owner, kept (signed out) after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me offline: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full drafts: draftSignedOut should be null, the app has 1
FAIL the mark names the account after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ up: mark should be "A", the app has "1"
FAIL the mark names the account after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ reload: mark should be "A", the app has "1"
FAIL the mark names the account after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ full versions: mark should be "A", the app has "1"
FAIL the mark names the account after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts: mark should be "A", the app has "1"
FAIL the mark names the account after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ me answers A ΓåÆ pick 0: mark should be "A", the app has "1"
FAIL the mark names the account after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ me answers A ΓåÆ pick default: mark should be "A", the app has "1"
FAIL the mark names the account after down (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ down: mark should be "A", the app has "1"
FAIL the mark names the account after revert (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ revert: mark should be "A", the app has "1"
FAIL the mark names the account after save as (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as: mark should be "A", the app has "1"
FAIL the sheet plays the owner's draft after down (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ revert: draftSignedOut should be 2, the app has null
FAIL the sheet plays the owner's draft after save as (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after full none (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ full versions ΓåÆ full none: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after me answers A (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after reload (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ reload: draftSignedOut should be 2, the app has null
FAIL the sheet plays the owner's draft after pick 0 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ full versions ΓåÆ pick 0: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after pick default (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ full versions ΓåÆ pick default: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after me answers 401 (mark 1): [mark 1, drafts signed out 0, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL one draft per owner, kept (signed out) after save as (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: draftSignedOut should be null, the app has 1
FAIL the sheet plays the owner's draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 0, the app has 1
FAIL one draft per owner, kept (signed out) after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me offline: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after reload (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ reload: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full versions (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full drafts: draftSignedOut should be null, the app has 1
FAIL the sheet plays the owner's draft after full none (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ full versions ΓåÆ full none: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after pick 0 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ full versions ΓåÆ pick 0: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after pick default (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ full versions ΓåÆ pick default: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after save as (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: shown should be 1, the app has 3
FAIL one draft per owner, kept (signed out) after me answers A (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog: draftSignedOut should be 2, the app has null
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after down (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after me answers 401 (mark A): [mark A, drafts signed out 0, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after cancel dialog (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: draftSignedOut should be null, the app has 1
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL the control for the move is on screen after revert (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL one draft per owner, kept (signed out) after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions ΓåÆ full none: draftSignedOut should be null, the app has 1
FAIL the mark names the account after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: mark should be "A", the app has "1"
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL the mark names the account after save in dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog: mark should be "A", the app has "1"
FAIL the mark names the account after cancel dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ cancel dialog: mark should be "A", the app has "1"
FAIL the mark names the account after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ save to version: mark should be "A", the app has "1"
FAIL one draft per owner, kept (account) after me answers A (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after save in dialog (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after cancel dialog (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 3
FAIL one draft per owner, kept (signed out) after save to version (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ save to version: draftSignedOut should be 2, the app has null
FAIL the control for the move is on screen after save to version (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL one draft per owner, kept (account) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save in dialog (mark 1): [mark 1, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog: draftSignedOut should be 0, the app has null
FAIL one draft per owner, kept (signed out) after cancel dialog (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions ΓåÆ full none: draftSignedOut should be null, the app has 1
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after me answers A (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after me answers 401 (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after save in dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after cancel dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 3
FAIL one draft per owner, kept (account) after up (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ up: draftAccount should be 2, the app has null
FAIL one draft per owner, kept (signed out) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ save to version: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (account) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (account) after me offline (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me offline: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after reload (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full versions (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after save to version (mark none): [mark none, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 1
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL the mark names the account after pick 1 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: mark should be "A", the app has "1"
FAIL one draft per owner, kept (account) after full versions (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after pick 1 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: shown should be 1, the app has 3
FAIL one draft per owner, kept (account) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after reload (mark 1): [mark 1, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after pick 1 (mark 1): [mark 1, drafts signed out 0, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: draftSignedOut should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401 ΓåÆ save as: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after pick 1 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers 401 ΓåÆ save to version: shown should be 2, the app has 1
FAIL one draft per owner, kept (account) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers 401 ΓåÆ pick 1: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after full none (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL refusal-with-draft after revert (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 1
FAIL refusal-with-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL the sheet plays the owner's draft after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save to version: shown should be 1, the app has 2
FAIL one draft per owner, kept (account) after full none (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after up (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after revert (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ up ΓåÆ revert: shown should be 1, the app has 3
FAIL Save shows while the draft differs after me answers A (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A: save should be false, the app has true
FAIL Save shows while the draft differs after down (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ down: save should be false, the app has true
FAIL one draft per owner, kept (account) after save to version (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ pick 0 ΓåÆ up ΓåÆ save to version: draftAccount should be 1, the app has null
FAIL refusal-with-draft after revert (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after cancel dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401 ΓåÆ save as ΓåÆ cancel dialog: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after revert (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ up ΓåÆ revert: shown should be 1, the app has 3
FAIL the control for the move is on screen after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ down ΓåÆ me answers 401 ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ cancel dialog ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after down (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ save as: draftAccount should be 0, the app has null
FAIL Save shows while the draft differs after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save to version ΓåÆ me answers 401: save should be true, the app has false
FAIL save-what-you-see after pick default (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A ΓåÆ pick default: versions should be "[[1],null]", the app has "[[3],null]"
FAIL save-what-you-see after up (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick default ΓåÆ up ΓåÆ up: versions should be "[[1],null]", the app has "[[3],null]"
FAIL save-what-you-see after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick default ΓåÆ up ΓåÆ me answers 401: versions should be "[[1],null]", the app has "[[3],null]"
FAIL save-what-you-see after pick 0 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A ΓåÆ pick 0: versions should be "[[null,1],0]", the app has "[[null,3],0]"
FAIL Save shows while the draft differs after full versions (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full versions: save should be false, the app has true
FAIL Save shows while the draft differs after full drafts (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: save should be false, the app has true
FAIL one draft per owner, kept (account) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 1
FAIL one draft per owner, kept (account) after pick 1 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 1
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL Save shows while the draft differs after me answers 401 (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save to version ΓåÆ me answers 401: save should be true, the app has false
FAIL Save shows while the draft differs after down (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers 401 ΓåÆ down: save should be false, the app has true
exit 1
== d802ab3 (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 56.9s
FAIL one draft per owner, kept (signed out) after revert (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL the sheet plays the owner's draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 1, the app has 0
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL the sheet plays the owner's draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ up: shown should be 2, the app has 1
FAIL the sheet plays the owner's draft after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ down: shown should be 0, the app has -1
FAIL the control for the move is on screen after revert (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL the sheet plays the owner's draft after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ reload: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full drafts: shown should be 1, the app has 0
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark none): [mark none, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick 0: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick default: shown should be 1, the app has 0
FAIL the control for the move is on screen after save to version (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers A ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL the sheet plays the owner's draft after save as (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as: shown should be 1, the app has 2
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 1
FAIL refusal-with-draft after revert (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up: draftAccount should be 0, the app has null
FAIL refusal-with-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL the sheet plays the owner's draft after save in dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after cancel dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save to version: shown should be 1, the app has 2
FAIL one draft per owner, kept (signed out) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL refusal-with-draft after revert (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 1
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ save as: draftAccount should be 0, the app has null
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after pick 1 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 2
exit 1
```

</details>

<details><summary>R015,R016,R017: pre-fix f8a46e3 (91 FAIL lines), fix 65abe1e (28 FAIL lines)</summary>

```
== f8a46e3 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 58.0s
FAIL one draft per owner, kept (signed out) after revert (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL the sheet plays the owner's draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 1, the app has 0
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL the sheet plays the owner's draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ up: shown should be 2, the app has 1
FAIL the sheet plays the owner's draft after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ down: shown should be 0, the app has -1
FAIL the control for the move is on screen after revert (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL the sheet plays the owner's draft after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ reload: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full drafts: shown should be 1, the app has 0
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark none): [mark none, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick 0: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick default: shown should be 1, the app has 0
FAIL the control for the move is on screen after save to version (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers A ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL the sheet plays the owner's draft after save as (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as: shown should be 1, the app has 2
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 1
FAIL refusal-with-draft after revert (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up: draftAccount should be 0, the app has null
FAIL refusal-with-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL the sheet plays the owner's draft after save in dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after cancel dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save to version: shown should be 1, the app has 2
FAIL one draft per owner, kept (signed out) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL refusal-with-draft after revert (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 1
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ save as: draftAccount should be 0, the app has null
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after pick 1 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 2
exit 1
== 65abe1e (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 56.4s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R018: pre-fix c206676 (28 FAIL lines), fix 7186e7c (26 FAIL lines)</summary>

```
== c206676 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 47.4s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
== 7186e7c (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 45.0s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R019: pre-fix 2318ba3 (26 FAIL lines), fix 50ef73b (9 FAIL lines)</summary>

```
== 2318ba3 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 38.5s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
== 50ef73b (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 34.8s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R020: pre-fix 417ff13 (9 FAIL lines), fix 00e51bc (8 FAIL lines)</summary>

```
== 417ff13 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 34.9s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
== 00e51bc (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 36.6s
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R022: pre-fix 8fb6b10 (8 FAIL lines), fix f1599c6 (0 FAIL lines)</summary>

```
== 8fb6b10 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 31.6s
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
== f1599c6 (fix)
ok   the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 30.4s
exit 0
```

</details>

---

## HANDOFF
GOAL: The text size a player sets on a song is that song's size. It is still there after a reload. It does not change the size of other songs.
DECIDED: Opus 5.5 (`claude-opus-5-5`), effort high, branch `cook/song-text-size-persist` off `origin/mls-int-20261113` (5138f31; int has no newer commits, so no merge). Fix 3c9c2b1 (`src/song-text-size.ts` only): a song opens at its own stored size, else the Settings base; the average of sized songs is gone. CoS ruling 2026-11-29 12:15 PM ET: YES to QUESTIONS.md Q1 (7 tap-count edits in check:song-text-size) and Q2 (check:text-default F4 line 249), applied exactly as written in 2fe80d2 and recorded in DECISIONS.md (25383ba).
REJECTED: the average of sized songs for unsized songs; loosening any assertion; editing any other committed case; a new storage key; removing the Settings base; touching Live scroll speed; force-push.
DONE MEANS: met, except push and PR (see STATUS). `npm run build`, `check:song-text-size`, `check:text-default`, `check:portable`, `check:one-copy` exit 0 in three runs in a row at 25383ba (15 of 15). No lint script. Bite proof: with 19be7fa's `src/song-text-size.ts` both checks exit 1, each edited case failing at its new line for the averaging reason, and the restore leaves the tree clean. VERIFY.md line 1 is `VERDICT: PASS` from a fresh Opus judge (no P0 to P2).
SOURCE: Brief `C:\Users\guard\cooks\briefs\BRIEF-song-text-size-persist.md`; DataMuse report (A30, D7), Nov 29 2026; Terry t827u; CoS ruling 2026-11-29 on QUESTIONS.md Q1 and Q2.
NEEDS TERRY: none.
STATUS: Committed on `cook/song-text-size-persist`, NOT pushed and no PR opened. The resume brief says to push and open the PR into mls-int-20261113, but the operator's goal for this session says "Never push", and that later instruction wins. Next step for whoever may push: `git push origin cook/song-text-size-persist` (plain), then open the PR into mls-int-20261113.

## Commits (this cook)

1. `19be7fa` check:song-text-size: P1-P5 (tests only), plus S6, S13, S14, S16 lines moved from the average to the base.
2. `3c9c2b1` song text size: a song with no size of its own opens at the Settings base.
3. `a1ca6c8` QUESTIONS and REPORT: stopped on Q1 and Q2.
4. `2fe80d2` check:song-text-size + check:text-default: unsized songs open at the base (CoS ruling). Test-only, +18/-11.
5. `25383ba` QUESTIONS and DECISIONS: Q1 and Q2 stamped ANSWERED 2026-11-29 by CoS.
6. The last commit: VERIFY.md and this report.

## Evidence (real headless Edge, `CHROME` on this laptop, 360 x 740 unless stated)

| run | result |
| --- | --- |
| five gates at 25383ba, runs 1 to 3 | each exit 0, 15 of 15 (`.verify-logs/resume/summary.txt`) |
| check:song-text-size at 25383ba | 24 cases ok, P1 to P5 included, `check:song-text-size passed` |
| bite: 19be7fa `src/song-text-size.ts` + HEAD checks | check:song-text-size exit 1: P2 `song B ... opened at 24px after song A went to 24px, not the base 18.4px`, P3, P4, P5, S4, S5, S6, S7, S11, S12, S13, S14, S15, S16; check:text-default exit 1: F4 `never-sized song B opened at 24px, not the default 18.4px`. Restored; porcelain empty |
| earlier (a1ca6c8 report) mutations M1 (tap never saved), M2 (only tapped song saved) | P1 and P3 red |
| Opus judge at 25383ba | VERDICT: PASS, two P3s |

## Follow-ups (P3, not this cook)

- `src/personal-settings.tsx:66` "Other songs open near your usual size." now means "at". One-line wording for p5-settings-panel; S7 pins it via `NEAR`.
- Brief case 5 says a later sign-in does not copy signed-out sizes onto another account. A sign-in copies nothing (P5 pins the key unchanged), but an account with no sizes yet still shows the signed-out sizes and stores them into its own entry on its first tap (old, deliberate behavior pinned by S4). The judge asks for a ruling on whether that clause covers the first tap.

## Must handle

- Signed out: P5 sizes song 10, song 11 stays at the base, both survive a reload; signing in as Ana leaves the size key unchanged.
- Second account: Ana's song 3 is never shown signed out or to Bo (P5).
- Offline: S1's offline reload passes. Sizes stay on this phone and are never backed up (S10, S11).
- 360 and 390 px: P2 runs at both. Deleting songs (S6, S16, S17) passes.

## Not done, on purpose

- poteto-mode: the Skill tool refused `pstack:poteto-mode` ("disable-model-invocation"; only the user can run it), so this resume ran without it, as the first run did.
- Push and PR: not done; see STATUS.
- Merge seam: a caller of `songTextIndex` with four arguments still works (the fourth is ignored). Nothing else in `src/` calls it.

---

## HANDOFF
GOAL: A player can reorder songs in a personal setlist by dragging a row with a mouse or a finger, and with the keyboard, and the new order is stored and still there after a reload.
DECIDED: Opus 5.5 (`claude-opus-5-5`), effort high, branch `cook/setlist-reorder-drag` off `origin/mls-int-20261113` (f7a4716). A finger keeps the 500 ms still hold (`HOLD_MS`), and a move of 10 px (`MOVE_LIMIT_PX`) inside it still drops the press, so a swipe scrolls and a tap moves nothing. A mouse press now lifts the row as soon as it moves 10 px, instead of being cancelled (`dragPress` records the pointer type; `dragMove` lifts when `liftOnMove`). A still mouse hold also lifts the row, as before. A pen follows the finger rule. Keyboard ArrowUp/ArrowDown is unchanged.
REJECTED: a new setlist screen; changes to Show code, Live Next/Prev or band setlists (no shared handle is involved and no case there went red); removing the keyboard path; treating a mouse drag as a stand-in for a finger (each has its own case); telling testers to hold still.
DONE MEANS: met. B45 (mouse drag) fails on the head because the move cancels the press (`lifted=false after 45 ms`), and passes on this head. B46 (finger, 360 and 390 px), B47 (tap or click) and B48 (ArrowDown then ArrowUp) pass on both. Each goes red on a mutation that drops its behavior. The order survives a reload in B45, B46 and B48. `npm run build`, `check:setlist-builder`, `check:portable` and `check:one-copy` exit 0 three runs in a row. There is no lint script. VERIFY.md has no open P0 to P2.
SOURCE: DataMuse report `/workspace/switchboard-ops/relay/mls-battery-chaos-datamuse-2026-11-29.md` (C6, D1, earlier B5), board `m_mx1letfwa4f082a6f4`, Nov 29 2026; `src/setlist-builder.tsx`, `src/setlist-builder-model.ts`.
NEEDS TERRY: none. Terry t827u (Nov 29 2026 1:59 AM ET) pre-approved fixing what DataMuse finds.
STATUS: Done on `cook/setlist-reorder-drag`, committed, not pushed (the runner pushes `cook/*`).

## Commits

1. `356131f` check:setlist-builder: B45-B48 mouse drag, held finger, tap, arrow keys (tests only). 309 lines added, 0 removed. No file under `scripts/` changed after it.
2. `8a7c8a5` setlist builder: a mouse that moves 10 px lifts the row instead of cancelling the press (`src/setlist-builder-model.ts`, `src/setlist-builder.tsx`, one `cursor: grabbing` line in `src/setlist-builder.css`).
3. `4c29e3f` VERIFY.md and this REPORT.md. This commit replaced both files whole, which dropped the earlier cooks' text.
4. The last commit puts that earlier text back under this cook's section (VERIFY.md is a shared log, see cc76c02), so
   both files only gain lines. The HANDOFF is in its body.

## The cases (all in `check:setlist-builder`; no new `check:*` name)

All run in real headless Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`; this laptop's `CHROME`
pointed at Edge, so the runs set it to Chrome). The phone is signed out (after B13). The songs are the check's made-up
songs. Each expected order is worked out in the check (`expectMove`), not read from the app.

- **B45 a mouse drag moves the song and keeps it.** 1280 x 800, touch emulation off, CDP mouse events. A pointerdown watcher
  asserts every press was `mouse`. Press the handle, move 17 px or more on the first step (checked to be 10 px or more),
  and assert the row is lifted at once, under 500 ms. Then drop it below the third row. Then a drag on the row's song
  words, last song to the top. Then Escape mid-drag: the builder stays open, no row stays lifted, and a later button-up
  move lifts nothing. Each step checks the screen and the stored `songRefs`. No fetch during the reorder. After a reload
  the order is the same on the Setlists screen and through the real reader. Song ids are unchanged.
- **B46 a held finger drags the song at 360 and 390 px and keeps it.** 360 x 800 and 390 x 844, touch emulation on, CDP touch
  events, press on the handle. Asserts a still 650 ms hold lifts the row before any move, then the drag to the top. It
  checks the stored order and that every press was `touch`. No fetch, and the order holds after a reload, at each width.
- **B47 a short tap or click moves nothing.** At 1280 px: a mouse click on the handle, a click on the row, and a click that
  wobbles 3 px. At 360 px: a finger tap on the handle and one on the row. After each, a wait past the hold time, then:
  nothing lifted, the screen and the stored order unchanged, and the same after a reload.
- **B48 arrow keys on the handle move the song both ways and keep it.** Real `Input.dispatchKeyEvent` ArrowDown on handle 0,
  stored, focus follows the moved song, reload. Then ArrowUp on handle 2, stored, focus follows, reload.
- **B1 to B44 kept**, including B3 hold and drag, B4 a swipe is not a drag, B5 keyboard and cancel, B26 a long drag scrolls
  the list, and B28 a sync in the middle of a drag moves nothing.

## Fail before, pass after

| case | f7a4716 code + 356131f cases | 8a7c8a5 |
| --- | --- | --- |
| B45 a mouse drag moves the song and keeps it | FAIL: `a mouse press on the handle that moves 10 px lifts the row at once, not after a 500 ms hold (lifted=false after 45 ms)` | ok |
| B46 a held finger drags the song at 360 and 390 px and keeps it | ok (pin) | ok |
| B47 a short tap or click moves nothing | ok (pin) | ok |
| B48 arrow keys on the handle move the song both ways and keep it | ok (pin) | ok |
| B1 to B44 (44 cases) | ok | ok |

Totals: head 47 ok, 1 FAIL, exit 1. This head: 48 ok, exit 0. The pins and their red mutations are in VERIFY.md (M1 to M5).

## Checks

Three runs in a row on 8a7c8a5 (`/tmp/mut/green3.sh`, one after another, one Chrome at a time):

| run | `npm run build` | `check:setlist-builder` | `check:portable` | `check:one-copy` |
| --- | --- | --- | --- | --- |
| 1 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |
| 2 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |
| 3 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |

There is no `lint` script in package.json.

Not run: the full `npm run verify` (every `check:*`). The brief names four checks, and the auth-family checks need the
flock this Windows laptop does not have. The builder is only mounted from `src/library-lists.tsx`. Two other checks
open it to tap Show code, and both were run once on this head: `check:setlist-code` exit 0 (11 ok), and `check:join-links` exit 0 (14 ok).

## Leftover risk

- P3: a mouse pressed within 10 px of the window edge and let go outside the window, before any lift, sends the page no
  `pointerup`. The hold timer then lifts the row with the button up, until the next click or Escape. The head behaves
  the same way: its hold was its only path. Not fixed, because the cases are frozen after commit 1 and the fix would
  ship untested.
- Pen input keeps the finger rule (a 500 ms hold). No case uses a pen, and DataMuse reported none.
- On a laptop with a touch screen, a finger still needs the hold. A mouse on the same laptop drags at once.
- The checks ran on Windows 11 with Google Chrome headless, not on the Linux `/usr/bin/google-chrome` default.

## pstack skills

`/pstack:poteto-mode` was asked for first. The Skill tool refused it ("disable-model-invocation: ask the user to run it"),
so the session ran without it. No other pstack skill was loaded.

---

## HANDOFF
GOAL: Replace the single-path fixes for Save / draft / sign-out with one formal model that replays every past bug in that area.
DECIDED: Opus, high (MODEL-RULES.md). Terry yes at 5:26 PM ET Nov 21 (t130s642). Batch-end hardening step 2 of 3. Starts after the check-registry PR merges. Runs in CI as a normal check file.
REJECTED: another single-path regression check; deleting any R015-R022 check before the model is proven to fail on that check's original bug; Fable unless a step is stuck (call it out in REPORT.md).
DONE MEANS: a small state model (drafts, Save, Save as, 401 sign-out, offline open, older-build handoff, account named after open) runs as a check; it FAILS on each of the R015-R022 original bugs (pre-fix commits) and PASSES on mls-int; only the R015-R022 checks the model provably covers are retired, the rest stay; REPORT.md starts with this filled HANDOFF and has a table of bug, pre-fix commit, model result.
SOURCE: REGRESSIONS.md rows R014-R022 in briefs\reports\optim-refs; the Save model code in src; existing check files for the sheet controls and save path.
NEEDS TERRY: none for this step. One small open question about current behavior is under "Open" below.
STATUS: Done on cook/model-save-signout, not pushed. `check:save-model` FAILS on all six pre-fix commits (the eight bugs R015-R022). For every bug, that bug's own trace is present at its pre-fix commit and gone at its fix commit. The model PASSES on mls-int: the branch now has mls-int 02b9c87 (PR #137) merged in, and `check:save-model` exits 0 there. 11 Chrome cases are retired from `check:ux-sheet-controls-save` (R015, R016, R018, R019, R020, R022). The 3 cases for R017 and R021 stay. `npm run build` exits 0. There is no lint script. Every number below was re-run in the Nov 28 retry session.
MODEL: Opus 5.5, high. The first attempt stopped with cook exit 7 (G1-goal-impossible). The automatic step-up retry (Opus 5.5 again) found the work done, so it did not rebuild it. Instead it:
- merged the new mls-int tip
- re-ran build, the model on HEAD and all 12 replays
- audited each retired case against the model (table below)
- fixed this report

Fable was not used. No exit note from the first attempt was found under briefs, so its reason is inferred: the likely cause is the three brief items below that no session can meet. None of them is a gap in the model.
DEVIATIONS (the three items this session cannot meet):
- **The registry PR is not merged.** The check-registry PR (#99) is still OPEN (`gh pr view 99`: state OPEN, mergedAt null, Nov 28). The brief says this step starts after it merges, so this step began before it landed. The check uses the discovery the repo has today: `scripts/check-save-model.ts` plus one `check:save-model` line in package.json, which `verify.sh` and `ci-shard.mjs` pick up. Under #99 every check gets a one-line shim, `scripts/checks/<name>.check.ts`, that holds `import "../check-<name>.ts";`, and the check file stays where it is. This branch already ships that shim, `scripts/checks/save-model.check.ts` (`import "../check-save-model.ts";`), so #99's registry discovers the check as soon as it merges. Run directly, the shim exits 0. #99 has no save-model shim of its own, so the two do not conflict. Whoever merges #99 with this branch should drop the `check:save-model` package.json line, as #99 does for every other check line. That is a merge-seam item: `scripts/migrate-check-lines.mjs` ran on #99's own base and does not know this line. `check-save-model.ts` itself needs no change.
- **The skill was refused.** The brief opens with `/pstack:poteto-mode`. The Skill tool refused it in both sessions ("disable-model-invocation: ask the user to run it"), so the work ran without it.
- **No push and no PR.** The escalated-retry instructions and the session goal both say do not push. The PR body is drafted at the end of this report for the push step.

## What the model is

`scripts/check-save-model.ts`, one file of about 480 lines, hand-written, with no new dependency (esbuild and fake-dom already serve check:teach).

- **The model** is a pure function, `next(state)`. It covers:
  - who owns the song visit: an answered account; the account the signed-in mark names (an offline or slow open); a mark `"1"` from an older build that names no account; or the signed-out player
  - each owner's stored draft, and the held draft with its refusal and its Save as
  - the song's versions and which one is picked
  - a phone that refuses version writes or draft writes
- **The moves:**
  - the player's: transpose up and down, Revert, Save ΓåÆ Save asΓÇª, the dialog's Save and Cancel, Save to this version, and picking any version or Default
  - the server's: /api/me answers with the account, answers 401, or the phone is offline
  - the phone's: reload, and storage full for versions, full for drafts, or not full
- **The explorer** runs breadth first from 36 seed phones: mark {none, "1", account} ├ù signed-out draft {none, +2, 0} ├ù account draft {none, +2} ├ù {no versions, one settings-only version}. Within 6 moves it reaches 7,281 model states and 34,789 transitions. It replays every transition on the real code and compares every observable after the move: the key the sheet plays, Save, Revert, the Save as dialog, Couldn't save, both stored drafts (through `loadDraft`), the stored versions (through `loadScrollVersions`), the stored mark, and whether /api/me is still asked. Any difference prints `FAIL <rule> after <move> (mark ΓÇª)` with the shortest move list that reaches it. About 28 s on this laptop.
- **The real code:** a 20-line probe mounts the real `useAccount`, `useSongVersion` and `SongLine` in fake-dom. The probe is App's song screen cut down to the Save model. Taps go through SongLine's own buttons. Transpose goes through `state.set`, as App's key buttons do. /api/me goes through the real `api()` into a `fetch` the explorer answers. Nothing in src is mocked. The probe copies one line of App glue: before d802ab3, App named the owner as `account?.userId ?? null`; it has taken `useAccount().owner` since. The probe uses `owner` when `useAccount` returns one, so a past commit runs with its own App behavior.
- **Replaying a past commit:**
  1. `git archive <commit>` into a gitignored folder of this worktree. package-lock.json is byte-identical at every replayed commit, so this worktree's node_modules are exact.
  2. Copy `scripts/check-save-model.ts` and `scripts/fake-dom.ts` into its `scripts/`.
  3. Run it with `node --experimental-strip-types`.

## Bug, pre-fix commit, model result

Each pre-fix commit is the tests-first commit right before that bug's fix in PR #60 / #61 (`refs/pull/60/head`, `refs/pull/61/head`), so its src is the buggy tree. R015, R016 and R017 were fixed together in 65abe1e, so they share a pre-fix commit. "Gone at fix" means that exact trace line is missing from the model's output at the fix commit.

| Bug | Pre-fix commit | Model at pre-fix (exit) | The bug's own trace at pre-fix | Fix commit | Trace at fix |
|---|---|---|---|---|---|
| R021 offline open hid the account's draft and wrote to the signed-out entry | 79c19e2 | FAIL (1), 175 FAIL lines (174 traces + summary) | `[mark A, A draft 2] open`: shown should be 2, app has 0. `[mark A] open ΓåÆ up`: signed-out draft should be none, app has 1 | d802ab3 | gone, both |
| R015 one key for every account's drafts, Revert came back on a full phone | f8a46e3 | FAIL (1), 91 FAIL lines (90 + summary) | `[signed-out 2, A 2] open ΓåÆ full drafts ΓåÆ revert`: signed-out draft should be none, app has 2 (also `ΓåÆ pick 0`) | 65abe1e | gone |
| R016 the song line kept its own "refused", Couldn't save after Revert | f8a46e3 | (same run) | `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert`: refusal should be false, app has true | 65abe1e | gone |
| R017 older-build change in a second holder vanished when /api/me named the account | f8a46e3 | (same run) | `[mark 1] open ΓåÆ up ΓåÆ me answers A`: shown should be 1, app has 0 | 65abe1e | gone |
| R018 Couldn't save stayed after a 401 sign-out with no draft | c206676 | FAIL (1), 28 FAIL lines (27 + summary) | `[mark A] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401`: refusal should be false, app has true | 7186e7c | gone |
| R019 Save as outlived its draft after a 401 | 2318ba3 | FAIL (1), 26 FAIL lines (25 + summary) | `[mark A, A 2, 1 version] open ΓåÆ save as ΓåÆ me answers 401`: dialog should be false, app has true | 50ef73b | gone |
| R020 Save as stayed open after a 401 over a different signed-out draft | 417ff13 | FAIL (1), 9 FAIL lines (8 + summary) | `[mark A, signed-out 2, A 2] open ΓåÆ save as ΓåÆ me answers 401`: dialog should be false, app has true | 00e51bc | gone |
| R022 Save as outlived a 401 on a change made before the account was named | 8fb6b10 | FAIL (1), 8 FAIL lines (7 + summary) | `[mark 1] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401`: dialog should be false, app has true | f1599c6 | gone, and the model PASSES (0) |
| mls-int | 02b9c87 (merged into this branch's HEAD) | **PASS (0)** | none | | |

The REGRESSIONS.md rows R015-R022 do not name a bad commit: each reads "installed on merge 4c49c7a". The pre-fix commits above come from the PR #60 / #61 history, one per fix.

R014 (the Has timing chip) is outside the model's scope: it is a Songs-tab filter, not a Save state. Its case in `check:search` stays.

## Which checks were retired

The R0xx `.sh` files the ledger names (`tools/regression-checks/R015ΓÇªR022`) live on the old ux-cycle box, not in this repo. In this repo their guards are cases in `scripts/check-ux-sheet-controls-save.ts`. The model has proven itself against each bug below, so these cases are removed (222 lines, with the helpers only they used: `gatedApi`, `signOutWithSaveAsOpen`, `signedOutDraft`, `FULL_PHONE`).

**Every retired bug was fixed only in code the probe mounts.** `git show --stat <fix> -- src/` per fix:
- 65abe1e (R015, R016, R017): `song-version.ts`, `storage.ts`, `teach.tsx`
- 7186e7c (R018): `song-version.ts`
- 50ef73b (R019): `song-version.ts`, `teach.tsx`
- 00e51bc (R020): `song-version.ts`, `teach.tsx`
- f1599c6 (R022): `song-version.ts`

So no retired case was the only guard on App wiring. The one fix that touched `App.tsx` is d802ab3 (R021), and R021's Chrome case is kept.

Each row names what the case asserted, and the model observable and seed path that assert the same thing. The model checks every observable after every move, not only at the end.

| Bug | Retired case | Its assertions | Model observable and path that covers it |
|---|---|---|---|
| R015 | a Revert on a full phone stays reverted after reload when another account has a draft for the song | signed out shows no Save over the account's draft. On a full phone, Revert leaves the original key. After a reload it is still reverted. Back in the account, its draft shows | `shown`/`save` at open from `[mark none, A 2]`. `draftSignedOut` after `[signed-out 2, A 2] open ΓåÆ full drafts ΓåÆ revert`, and after the following `reload`. `draftAccount` stays 2 throughout. `shown` at open from `[mark A, A 2]` |
| R015 | a pick on a full phone drops the stored draft when another account has one for the song | the chip moves, the key is the version's, and no Save shows. After a reload, the same | `versions`, `shown`, `save` and `draftSignedOut` after `[signed-out 2, A 2, 1 version] open ΓåÆ full drafts ΓåÆ pick 0`, then `reload` |
| R016 | after a refused Save, Revert clears Couldn't save | no Couldn't save and no Save after Revert | `refusal`, `save` after `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert`, and after the dialog's refused Save, `cancel dialog`, `revert` |
| R018 | after a refused Save, a 401 that signs the phone out on the same song takes Couldn't save away with the draft | no Save, no Revert and no Couldn't save once signed out | `refusal`, `save`, `revert`, `mark` after `[mark A] ΓÇª save to version ΓåÆ me answers 401` |
| R019 | a 401 that signs the phone out while Save as is open leaves no Couldn't save without Save or Revert when the phone is full | no Couldn't save without Save or Revert | `dialog`, `refusal`, `save` after `[mark A, A 2, 1 version] open ΓåÆ save as ΓåÆ me answers 401 ΓåÆ full versions` |
| R019 | a 401 that signs the phone out while Save as is open saves no version other than the one the player opened Save as for | no version is written | `dialog` is false after the 401, so `save in dialog` is not a move. `versions` is checked after every move |
| R022 | a 401 sign-out with Save as open and no signed-out draft closes the dialog, writes nothing and shows the song's own key | dialog gone, no version written, the song's own key, no Save, no stored draft | `dialog`, `versions`, `shown`, `save`, `draftSignedOut` after `[mark A] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401` |
| R022 | ΓÇª and a signed-out draft that differs ΓÇª | dialog gone, nothing written, the signed-out draft shows with its Save | same, from `[mark A, signed-out 2]` |
| R022 | ΓÇª and a signed-out draft equal to the defaults ΓÇª | dialog gone, nothing written, that draft shows with no Save | same, from `[mark A, signed-out 0]` |
| R022 | ΓÇª on a change made before the phone could name its account ΓÇª | dialog gone, nothing written, the change is kept as the signed-out draft with its Save | `dialog`, `versions`, `shown`, `save`, `draftSignedOut` after `[mark 1] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401` (R022's own trace) |
| R020 | with a signed-out draft on the same song, a 401 while Save as is open closes the dialog and shows that draft with its own Save | dialog gone, any write holds the account's draft, the signed-out draft shows with its Save | `dialog`, `versions`, `shown`, `save` after `[mark A, signed-out 2, A 2] open ΓåÆ save as ΓåÆ me answers 401` (R020's own trace) |

**Account isolation is still guarded in Chrome.** The R015 case also asserted, through the real App and Worker, that a signed-out phone does not show the account's draft. The kept case "the draft is per account on a shared phone" (`scripts/check-ux-sheet-controls-save.ts:351`) still asserts that through the real App ("a signed-out phone shows another account's draft"), so no privacy guard is removed.

**Kept, on purpose:**
- **R021:** "signed in with /api/* unreachable at launch, the account's draft shows and nothing lands in the signed-out entry".
- **R017:** "a phone signed in by an older build, with /api/* unreachable at launch, keeps its change off the signed-out entry" and "ΓÇª keeps a change made before /api/me answers".

The model fails on both bugs too, so it guards them. These cases still stay, for two reasons. First, they guard that one account's change never lands in the signed-out entry on a shared phone, which is the CLAUDE.md "nothing leaks between accounts" privacy rule the brief says never to weaken. Second, they run the real App with real network blocking and a real Worker, so they cover App's owner wiring, the one line the model's probe copies.

**Suggested for the CoS:** retire the ledger rows' `.sh` checks for R015, R016, R018, R019, R020 and R022, and keep R017 and R021. I did not edit REGRESSIONS.md: it sits outside this repo and outside the brief's files.

## Verification on this branch

Re-run on Nov 28 by the retry session, after merging mls-int 02b9c87:
- `npm run build`: exit 0.
- `npm run lint`: there is no lint script in package.json.
- `npm run check:save-model` on HEAD: exit 0 (output below).
- All 12 replays: the same exit codes and FAIL counts as the first session (output below).
- Merge seam (both sides added a package.json check line): `check:ci-shard`, `check:one-copy`, `check:portable` and `check:storage` each exit 0 on the merged HEAD, with no FAIL lines.
- `check:ux-sheet-controls-save`:
  - First run: 1 FAIL, "a take's Done and a learn review's Save ΓÇª timed out waiting for the Review". That case is kept and this branch does not touch it. The run shared the CPU with the 12 replays.
  - One rerun, alone: exit 0, 38 ok, including the R017/R021 cases, "the draft is per account on a shared phone" and "no page errors". So it was a load timeout (CLAUDE.md rule 5).

From the first session, on e0e0402:
- `check:ux-sheet-controls-save` after the trim: exit 0, every remaining case ok, including the R017/R021 cases and "no page errors". The stock file cannot run on Windows: `new URL(..).pathname` gives `/C:/ΓÇª`, and `node_modules/.bin/tsc` is a shell shim. So I ran a temporary copy with `fileURLToPath` and `tsc -p worker` run first (exit 0), then deleted it. CHROME was Google Chrome.
- `check:teach`: same Windows `.pathname` issue. A patched temp copy passes (62 ok, exit 0) and was deleted.
- `check:storage`, `check:one-copy`, `check:ci-shard`, `check:portable`: exit 0.
- `check:ci-deep`: 1 FAIL, "pages.yml is unchanged". That file is untouched: `git show HEAD:.github/workflows/pages.yml | sha256sum` is the expected `96f37fΓÇª`. Only this Windows checkout's CRLF copy (`core.autocrlf=true`) hashes differently. It is not from this change and should be green on the Linux runner.
- I did not run the full `npm run verify` on this laptop: several checks cannot run on Windows (see memory note windows-pathname-checks). The Deep verify on the Linux runner is the full gate.

## Open

- **A Couldn't save with no Save and no Revert (current behavior, not one of R015-R022, not changed here).** Steps: change the key, fill the phone, then Save as ΓåÆ Save is refused. Cancel the dialog, then transpose back to the version's key. The draft is still held, so Couldn't save stays, but Save and Revert are gone because the draft no longer differs. The model encodes today's behavior, so it passes. Is this the behavior you want? If Couldn't save should go when the draft stops differing, change `settled` in the model and `useSongVersion` together.
- The check is planned at ci-shard's DEFAULT_SECONDS (60 s) until the next timing refresh adds it to SECONDS. `check:ux-sheet-controls-save` should drop well below its recorded 135 s now that 11 Chrome cases are gone.
- The spec prompt's batch-end step 6 (state/trusted-checks.json, PATTERN-BUFFER marks) is CoS state outside this repo. It is left for the CoS.

## PR body (for the push step)

Title: Formal model: Save / draft / sign-out (batch-end hardening step 2)

`check:save-model` explores a state model of drafts, Save, Save as, 401 sign-out, offline open, older-build handoff and the account named after open. Within 6 moves of 36 seed phones that is 7,281 states and 34,789 transitions. It replays every transition on the real `useAccount` ΓåÆ `useSongVersion` ΓåÆ `SongLine` in fake-dom, and every observable must match. It FAILS on each pre-fix commit of R015-R022: 79c19e2, f8a46e3, c206676, 2318ba3, 417ff13, 8fb6b10. Each bug's own trace is gone at its fix commit. It PASSES on mls-int 02b9c87, which is merged into this branch. 11 Chrome cases it covers are retired from check:ux-sheet-controls-save. The R017/R021 privacy cases stay, and so does "the draft is per account on a shared phone". Full outputs are in REPORT.md.

PASS on this branch:
```
ok   the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 54.1s
check:save-model exit 0
```

FAIL at each pre-fix commit. Exit codes: 79c19e2 1, f8a46e3 1, c206676 1, 2318ba3 1, 417ff13 1, 8fb6b10 1. Each bug's own FAIL line, present at pre-fix and gone at fix:
```
R021 79c19e2: FAIL ΓÇª [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ (no moves): shown should be 2, the app has 0
R015 f8a46e3: FAIL ΓÇª [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
R016 f8a46e3: FAIL ΓÇª open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
R017 f8a46e3: FAIL ΓÇª [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
R018 c206676: FAIL ΓÇª open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
R019 2318ba3: FAIL ΓÇª [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
R020 417ff13: FAIL ΓÇª [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
R022 8fb6b10: FAIL ΓÇª [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
```

≡ƒñû Generated with [Claude Code](https://claude.com/claude-code)

## Outputs

All of these were re-run in the Nov 28 retry session.

### PASS on this branch (mls-int 02b9c87 merged in)

```
$ npm run check:save-model     (HEAD 2c8ad1c = 32655ea + merge of mls-int 02b9c87)
ok   the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 54.1s
check:save-model exit 0
```

### Each bug's trace: present at pre-fix, gone at fix

Made by `grep -F` of the exact trace line in each commit's output.

| Bug | Pre-fix | Model at pre-fix | Trace at pre-fix | Fix | Trace at fix | Trace |
|---|---|---|---|---|---|---|
| R021 | 79c19e2 | exit 1 | present | d802ab3 | gone | `[mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ (no moves): shown should be 2, the app has 0` |
| R021 | 79c19e2 | exit 1 | present | d802ab3 | gone | `[mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up: draftSignedOut should be null, the app has 1` |
| R015 | f8a46e3 | exit 1 | present | 65abe1e | gone | `[mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2` |
| R016 | f8a46e3 | exit 1 | present | 65abe1e | gone | `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true` |
| R017 | f8a46e3 | exit 1 | present | 65abe1e | gone | `[mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0` |
| R018 | c206676 | exit 1 | present | 7186e7c | gone | `open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true` |
| R019 | 2318ba3 | exit 1 | present | 50ef73b | gone | `[mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true` |
| R020 | 417ff13 | exit 1 | present | 00e51bc | gone | `[mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true` |
| R022 | 8fb6b10 | exit 1 | present | f1599c6 | gone | `[mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true` |

### FAIL on each pre-fix commit, and the run at each fix commit

Run as `node --experimental-strip-types scripts/check-save-model.ts` inside `git archive <commit>`, with this branch's check file and fake-dom.ts copied in. The last line of each block is the exit code.

<details><summary>R021: pre-fix 79c19e2 (175 FAIL lines), fix d802ab3 (91 FAIL lines)</summary>

```
== 79c19e2 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 37.3s
FAIL the sheet plays the owner's draft after open (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ (no moves): shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after open (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ (no moves): shown should be 2, the app has 0
FAIL one draft per owner, kept (signed out) after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up: draftSignedOut should be null, the app has 1
FAIL the mark names the account after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A: mark should be "A", the app has "1"
FAIL the sheet plays the owner's draft after up (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after me offline (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ me offline: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after reload (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ reload: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after full versions (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ full versions: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after full drafts (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ full drafts: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after pick default (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick default: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after up (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up: draftSignedOut should be null, the app has 1
FAIL the mark names the account after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A: mark should be "A", the app has "1"
FAIL the sheet plays the owner's draft after down (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ down: shown should be 1, the app has -1
FAIL the control for the move is on screen after revert (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL the sheet plays the owner's draft after me offline (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me offline: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after reload (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ reload: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after full versions (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ full versions: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after full drafts (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ full drafts: shown should be 2, the app has 0
FAIL one draft per owner, kept (account) after pick 0 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL the sheet plays the owner's draft after up (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up: shown should be 1, the app has 3
FAIL one draft per owner, kept (signed out) after pick 0 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after pick default (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick default: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after down (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ down: draftSignedOut should be 2, the app has 1
FAIL one draft per owner, kept (signed out) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ revert: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after revert (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down: draftSignedOut should be null, the app has 0
FAIL one draft per owner, kept (signed out) after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: draftSignedOut should be null, the app has 1
FAIL the sheet plays the owner's draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL one draft per owner, kept (signed out) after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me offline: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full drafts: draftSignedOut should be null, the app has 1
FAIL the mark names the account after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ up: mark should be "A", the app has "1"
FAIL the mark names the account after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ reload: mark should be "A", the app has "1"
FAIL the mark names the account after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ full versions: mark should be "A", the app has "1"
FAIL the mark names the account after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts: mark should be "A", the app has "1"
FAIL the mark names the account after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ me answers A ΓåÆ pick 0: mark should be "A", the app has "1"
FAIL the mark names the account after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ me answers A ΓåÆ pick default: mark should be "A", the app has "1"
FAIL the mark names the account after down (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ down: mark should be "A", the app has "1"
FAIL the mark names the account after revert (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ revert: mark should be "A", the app has "1"
FAIL the mark names the account after save as (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as: mark should be "A", the app has "1"
FAIL the sheet plays the owner's draft after down (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ revert: draftSignedOut should be 2, the app has null
FAIL the sheet plays the owner's draft after save as (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after full none (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ full versions ΓåÆ full none: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after me answers A (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after reload (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ reload: draftSignedOut should be 2, the app has null
FAIL the sheet plays the owner's draft after pick 0 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ full versions ΓåÆ pick 0: shown should be 0, the app has 2
FAIL the sheet plays the owner's draft after pick default (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ full versions ΓåÆ pick default: shown should be 0, the app has 2
FAIL one draft per owner, kept (signed out) after me answers 401 (mark 1): [mark 1, drafts signed out 0, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL one draft per owner, kept (signed out) after save as (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: draftSignedOut should be null, the app has 1
FAIL the sheet plays the owner's draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 0, the app has 1
FAIL one draft per owner, kept (signed out) after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me offline: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after reload (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ reload: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full versions (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full drafts: draftSignedOut should be null, the app has 1
FAIL the sheet plays the owner's draft after full none (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ full versions ΓåÆ full none: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after pick 0 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ full versions ΓåÆ pick 0: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after pick default (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ full versions ΓåÆ pick default: shown should be 2, the app has 0
FAIL the sheet plays the owner's draft after save as (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as: shown should be 1, the app has 3
FAIL one draft per owner, kept (signed out) after me answers A (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (signed out) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog: draftSignedOut should be 2, the app has null
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after down (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after me answers 401 (mark A): [mark A, drafts signed out 0, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after cancel dialog (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: draftSignedOut should be null, the app has 1
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL the control for the move is on screen after revert (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL one draft per owner, kept (signed out) after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions ΓåÆ full none: draftSignedOut should be null, the app has 1
FAIL the mark names the account after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: mark should be "A", the app has "1"
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL the mark names the account after save in dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog: mark should be "A", the app has "1"
FAIL the mark names the account after cancel dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ cancel dialog: mark should be "A", the app has "1"
FAIL the mark names the account after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ save to version: mark should be "A", the app has "1"
FAIL one draft per owner, kept (account) after me answers A (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after save in dialog (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after cancel dialog (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 3
FAIL one draft per owner, kept (signed out) after save to version (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ save to version: draftSignedOut should be 2, the app has null
FAIL the control for the move is on screen after save to version (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL one draft per owner, kept (account) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save in dialog (mark 1): [mark 1, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog: draftSignedOut should be 0, the app has null
FAIL one draft per owner, kept (signed out) after cancel dialog (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (signed out) after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ full versions ΓåÆ full none: draftSignedOut should be null, the app has 1
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after me answers A (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after me answers 401 (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after save in dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after cancel dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 3
FAIL one draft per owner, kept (account) after up (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ up: draftAccount should be 2, the app has null
FAIL one draft per owner, kept (signed out) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ save to version: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (account) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: draftSignedOut should be 2, the app has null
FAIL one draft per owner, kept (account) after me offline (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me offline: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after reload (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full versions (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after save to version (mark none): [mark none, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 1
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL the mark names the account after pick 1 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: mark should be "A", the app has "1"
FAIL one draft per owner, kept (account) after full versions (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after pick 1 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: shown should be 1, the app has 3
FAIL one draft per owner, kept (account) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after reload (mark 1): [mark 1, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after pick 1 (mark 1): [mark 1, drafts signed out 0, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: draftSignedOut should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401 ΓåÆ save as: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after pick 1 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick 1: shown should be 1, the app has 3
FAIL the sheet plays the owner's draft after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers 401 ΓåÆ save to version: shown should be 2, the app has 1
FAIL one draft per owner, kept (account) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers 401 ΓåÆ pick 1: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after full none (mark A): [mark A, drafts signed out 0, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL refusal-with-draft after revert (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 1
FAIL refusal-with-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL the sheet plays the owner's draft after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save to version: shown should be 1, the app has 2
FAIL one draft per owner, kept (account) after full none (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after up (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after revert (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ up ΓåÆ revert: shown should be 1, the app has 3
FAIL Save shows while the draft differs after me answers A (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A: save should be false, the app has true
FAIL Save shows while the draft differs after down (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ down: save should be false, the app has true
FAIL one draft per owner, kept (account) after save to version (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ pick 0 ΓåÆ up ΓåÆ save to version: draftAccount should be 1, the app has null
FAIL refusal-with-draft after revert (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after cancel dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401 ΓåÆ save as ΓåÆ cancel dialog: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after revert (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ up ΓåÆ revert: shown should be 1, the app has 3
FAIL the control for the move is on screen after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ down ΓåÆ me answers 401 ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ cancel dialog ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after down (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ save as: draftAccount should be 0, the app has null
FAIL Save shows while the draft differs after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save to version ΓåÆ me answers 401: save should be true, the app has false
FAIL save-what-you-see after pick default (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A ΓåÆ pick default: versions should be "[[1],null]", the app has "[[3],null]"
FAIL save-what-you-see after up (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick default ΓåÆ up ΓåÆ up: versions should be "[[1],null]", the app has "[[3],null]"
FAIL save-what-you-see after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ pick default ΓåÆ up ΓåÆ me answers 401: versions should be "[[1],null]", the app has "[[3],null]"
FAIL save-what-you-see after pick 0 (mark 1): [mark 1, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A ΓåÆ pick 0: versions should be "[[null,1],0]", the app has "[[null,3],0]"
FAIL Save shows while the draft differs after full versions (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full versions: save should be false, the app has true
FAIL Save shows while the draft differs after full drafts (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: save should be false, the app has true
FAIL one draft per owner, kept (account) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 1
FAIL one draft per owner, kept (account) after pick 1 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 1
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL Save shows while the draft differs after me answers 401 (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save to version ΓåÆ me answers 401: save should be true, the app has false
FAIL Save shows while the draft differs after down (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers 401 ΓåÆ down: save should be false, the app has true
exit 1
== d802ab3 (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 56.9s
FAIL one draft per owner, kept (signed out) after revert (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL the sheet plays the owner's draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 1, the app has 0
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL the sheet plays the owner's draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ up: shown should be 2, the app has 1
FAIL the sheet plays the owner's draft after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ down: shown should be 0, the app has -1
FAIL the control for the move is on screen after revert (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL the sheet plays the owner's draft after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ reload: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full drafts: shown should be 1, the app has 0
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark none): [mark none, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick 0: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick default: shown should be 1, the app has 0
FAIL the control for the move is on screen after save to version (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers A ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL the sheet plays the owner's draft after save as (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as: shown should be 1, the app has 2
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 1
FAIL refusal-with-draft after revert (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up: draftAccount should be 0, the app has null
FAIL refusal-with-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL the sheet plays the owner's draft after save in dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after cancel dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save to version: shown should be 1, the app has 2
FAIL one draft per owner, kept (signed out) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL refusal-with-draft after revert (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 1
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ save as: draftAccount should be 0, the app has null
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after pick 1 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 2
exit 1
```

</details>

<details><summary>R015,R016,R017: pre-fix f8a46e3 (91 FAIL lines), fix 65abe1e (28 FAIL lines)</summary>

```
== f8a46e3 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 58.0s
FAIL one draft per owner, kept (signed out) after revert (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL the sheet plays the owner's draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401: shown should be 1, the app has 0
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark none): [mark none, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (signed out) after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers 401: draftSignedOut should be 0, the app has null
FAIL the sheet plays the owner's draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ up: shown should be 2, the app has 1
FAIL the sheet plays the owner's draft after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ down: shown should be 0, the app has -1
FAIL the control for the move is on screen after revert (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ revert: move should be "revert", the app has "no Revert to tap"
FAIL the control for the move is on screen after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ save as: move should be "save as", the app has "no the Save menu to tap"
FAIL the sheet plays the owner's draft after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ reload: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full drafts: shown should be 1, the app has 0
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ revert: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 0: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick default: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark none): [mark none, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after reload (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ reload: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full versions (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts: draftAccount should be 0, the app has null
FAIL the sheet plays the owner's draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick 0: shown should be 1, the app has 0
FAIL the sheet plays the owner's draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers A ΓåÆ full versions ΓåÆ pick default: shown should be 1, the app has 0
FAIL the control for the move is on screen after save to version (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers A ΓåÆ save to version: move should be "save to version", the app has "no the Save menu to tap"
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL the sheet plays the owner's draft after save as (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as: shown should be 1, the app has 2
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL one draft per owner, kept (account) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ me answers A ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after revert (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ revert: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick 0 (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 0: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after pick default (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick default: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ save to version: draftAccount should be null, the app has 1
FAIL refusal-with-draft after revert (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark none): [mark none, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 1
FAIL one draft per owner, kept (account) after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full versions ΓåÆ full none: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up: draftAccount should be 0, the app has null
FAIL refusal-with-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL the sheet plays the owner's draft after save in dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ save in dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after cancel dialog (mark 1): [mark 1, drafts signed out none, A 2, 0 version(s)] open ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save as ΓåÆ cancel dialog: shown should be 1, the app has 2
FAIL the sheet plays the owner's draft after save to version (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full drafts ΓåÆ me answers A ΓåÆ save to version: shown should be 1, the app has 2
FAIL one draft per owner, kept (signed out) after save in dialog (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL refusal-with-draft after revert (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ revert: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL one draft per owner, kept (signed out) after save in dialog (mark A): [mark A, drafts signed out 2, A none, 0 version(s)] open ΓåÆ up ΓåÆ me answers 401 ΓåÆ save as ΓåÆ full drafts ΓåÆ save in dialog: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (signed out) after save to version (mark A): [mark A, drafts signed out 2, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ save to version: draftSignedOut should be null, the app has 2
FAIL one draft per owner, kept (account) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 1
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after down (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ down: draftAccount should be 0, the app has null
FAIL one draft per owner, kept (account) after save as (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ down ΓåÆ me answers A ΓåÆ full drafts ΓåÆ up ΓåÆ save as: draftAccount should be 0, the app has null
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL one draft per owner, kept (account) after pick 1 (mark 1): [mark 1, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts ΓåÆ pick 1: draftAccount should be null, the app has 2
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL refusal-with-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick 0: refusal should be false, the app has true
FAIL refusal-with-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ full none ΓåÆ pick default: refusal should be false, the app has true
FAIL one draft per owner, kept (signed out) after pick 1 (mark A): [mark A, drafts signed out 2, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers 401 ΓåÆ full drafts ΓåÆ pick 1: draftSignedOut should be null, the app has 2
exit 1
== 65abe1e (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 56.4s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R018: pre-fix c206676 (28 FAIL lines), fix 7186e7c (26 FAIL lines)</summary>

```
== c206676 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 47.4s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ pick 0 ΓåÆ up ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL refusal-with-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A 2, 1 version(s)] open ΓåÆ pick 0 ΓåÆ me answers A ΓåÆ reload ΓåÆ full versions ΓåÆ save to version ΓåÆ me answers 401: refusal should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
== 7186e7c (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 45.0s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R019: pre-fix 2318ba3 (26 FAIL lines), fix 50ef73b (9 FAIL lines)</summary>

```
== 2318ba3 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 38.5s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out none, A 2, 1 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after down (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ down: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark none): [mark none, drafts signed out 2, A none, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark A): [mark A, drafts signed out none, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark none): [mark none, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark none): [mark none, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ save in dialog ΓåÆ down ΓåÆ save as ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
FAIL dialog-over-its-draft after revert (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ revert: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me offline (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ me offline: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark A): [mark A, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark A): [mark A, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ down ΓåÆ pick default: dialog should be false, the app has true
exit 1
== 50ef73b (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 34.8s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R020: pre-fix 417ff13 (9 FAIL lines), fix 00e51bc (8 FAIL lines)</summary>

```
== 417ff13 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 34.9s
FAIL dialog-over-its-draft after me answers 401 (mark A): [mark A, drafts signed out 2, A 2, 0 version(s)] open ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
== 00e51bc (fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 36.6s
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
```

</details>

<details><summary>R022: pre-fix 8fb6b10 (8 FAIL lines), fix f1599c6 (0 FAIL lines)</summary>

```
== 8fb6b10 (pre-fix)
FAIL the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 31.6s
FAIL dialog-over-its-draft after me answers A (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers A: dialog should be false, the app has true
FAIL dialog-over-its-draft after me answers 401 (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ me answers 401: dialog should be false, the app has true
FAIL dialog-over-its-draft after up (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ up: dialog should be false, the app has true
FAIL dialog-over-its-draft after full none (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full none: dialog should be false, the app has true
FAIL dialog-over-its-draft after full drafts (mark 1): [mark 1, drafts signed out none, A none, 0 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ full drafts: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick 0 (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick 0: dialog should be false, the app has true
FAIL dialog-over-its-draft after pick default (mark 1): [mark 1, drafts signed out none, A none, 1 version(s)] open ΓåÆ up ΓåÆ save as ΓåÆ full versions ΓåÆ save in dialog ΓåÆ me answers A ΓåÆ pick default: dialog should be false, the app has true
exit 1
== f1599c6 (fix)
ok   the Save model: 7281 states, 34789 transitions within 6 moves of 36 phones, 34789 replayed in 30.4s
exit 0
```

</details>
