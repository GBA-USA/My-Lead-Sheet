## HANDOFF
GOAL: A half-second hold on a Setlists row opens a menu. Mine: Edit, Live, Show code, Stop sharing (when shared), Delete setlist. Shared with me: Live only. This cook builds the one hold menu later cooks reuse.
DECIDED: Opus high (shared component; Delete is a revoke). After shared-by-me and band-setlists-tab-retire. Brian Dec 8 (m_mxequt5ued31976aba, m_mxexhdxu2e4148a6a7).
REJECTED: a visible Delete button; Copy to my Setlists; Edit or Delete on a shared row.
Ruled out: edits to src/hooks.ts; a new delete route; removing the builder's own Delete.
DONE MEANS: each evidence row passes; the report starts with this HANDOFF, ends with the evidence table.
SOURCE (8f233d3, Dec 11; re-read at your start head): src/hooks.ts:439 useHold, :519 onContextMenu; src/library-lists.tsx:439 SetlistList, :314 useSharedSetlists; src/storage.ts:755 removeOwnSetlist (share-sync then unshares, src/share-sync.ts:155, :294); src/shared-by-me.tsx:18-19 unshare routes, :178 confirm words (copy; nothing is exported); src/share-sync.ts:385 useShareView (which bands hold it); src/controls.tsx:190 KeyMenu (menu pattern).
NEEDS TERRY: none
Decisions locked (planning grill): hold menus come last; Delete is owner-only; shared is read-only.
Context budget: 200K
Changes: adds a hold/Menu-key/right-click menu on Setlists rows (Mine and Shared with me); no row tap, route or existing selector changes.

---

# hold-setlists-rows: REPORT

Branch `cook/hold-setlists-rows` (local only, not pushed). Base 56e0800 (= origin/mls-int-20261113).
This is the escalated retry (session 3, Opus 5.5) in the same worktree. Laptop (Windows 11) with headless Edge as `CHROME`.
Every run went through `q`. Logs:
- `L2/` = `C:\Users\order\cooks\runs\My-Lead-Sheet_hold-setlists-rows_20261212-085455\tool-logs` (sessions 1 and 2)
- `L3/` = `C:\Users\order\cooks\runs\My-Lead-Sheet_hold-setlists-rows-s2_20261212-094051\tool-logs` (session 3)

## Why the earlier attempt stopped, and the fix

The runner's salvage verify at cab19ae failed `check:hold-setlists` exactly once (`verify-check_hold-setlists.out`, 19 ok):

    FAIL hold opens the setlist menu: Porch Set is the top element under the press ({"x":65.203125,"y":1244.5,...,"hit":false})

The press point was off screen: y 1244.5 on an 844 px screen. cab19ae's `at()` scrolled the row into view and then
waited until the row held still. If #sheet-scroll went back to the top in between, it accepted the row wherever it
stopped, off screen included. **What reset #sheet-scroll in the runner was not found.** A probe (a scratch copy of
the check that logs every `scrollTo`, `scrollTop=`, `scrollIntoView`, `focus` and big scroll event on #sheet-scroll, with
stacks) ran twice on the laptop: `q: [probe-2] exit=0` (L3/20261212-100850-157829-probe-2.log) and `q: [probe-3] exit=0`
(L3/20261212-101121-157868-probe-3.log, with a dump on every rescroll: none). No reset happened. It saw three writers,
all base code (each is on origin/mls-int-20261113 unchanged):
- `scrollTo(0, 0)` in src/App.tsx:224. The effect's deps are `[under]`, so it runs on mount and on a page change. Seen once, at load.
- The chrome fold's `keepTop` restore, src/song-chrome.tsx:42-49. It writes back a scrollTop read at render when the chrome
  folds or unfolds. Here it wrote 766, the value from before the fold, while scrollTop was already 826 (scrollHeight
  2384 to 2444), so it undid the fold's 60 px shift.
- The builder's frame-late focus return to the New button, `closeBuilder` in src/library-lists.tsx:705-711 (int line 509).
  It has no `preventScroll`. The last one came 34 ms before the check's `scrollIntoView` of Porch Set. Session 3 forced
  this one late, after `at()`, and Porch Set stayed on screen (red-jump-old-at, exit=0, below).

The only focus call this branch adds is the menu Delete's `onDeleted` focus to New (library-lists.tsx:763), and the
timed case does not delete. Any of these could reset the list in the runner's timing, but none is proven to.
src/hooks.ts:36 also calls `scrollTo(0, 0)`, only when the open song changes. The scratch file was deleted.

- **Red on purpose (session 3).** A scratch copy of the check ran `#sheet-scroll.scrollTo(0, 0)` 60 ms after `at()`
  scrolled. It gave the runner's box byte for byte, plus scrollTop 0, `innerHeight` 844 and scrollHeight 2384:
  `q: [red-jump-scrolltop] exit=1`, L3/20261212-094644-157232-red-jump-scrolltop.log.
- **First guess, ruled out.** The builder's frame-late focus return to the New button (library-lists.tsx `closeBuilder`)
  does not move Porch Set off screen: `q: [red-jump-old-at] exit=0`, L3/20261212-094427-157203-red-jump-old-at.log.
- **Fix, check only (0b1791e).** When a row holds still off screen, `at()` scrolls to it again, for up to 5 s. With
  scrolling on, it asserts the spot is inside the viewport, and names the y values it scrolled away from. The timed
  case also asserts the pointerdown landed on "Porch Set". The earlier attempt recorded that target but never checked it.
- **Green with the same forced reset:** `q: [green-jump-new-at] exit=0`, L3/20261212-094910-157262-green-jump-new-at.log.
  The scratch file was deleted afterward.
- The earlier one-off failure at 19bb4b1 (pointerdown seen, no menu; L2/20261212-092857-156964-hold1.log) fits the same
  cause: a press that lands where the row no longer is.
- No product code changed in session 3. src is the same as at 19bb4b1.

## Self-check fix pass 1 (Dec 12, session 5)

The verify said FAIL on two P2 test gaps. Fix-pass logs: `L5/` =
`C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-hold-setlists-rows-self-fix1-s2_20261212-102833\tool-logs`.

| Finding | New or changed case | Fail-before |
|---|---|---|
| P2 library-lists.tsx:562: no case picks "Show code" | "signed in, Show code in the menu opens the setlist's code sheet": hold Porch Set (2 songs), pick Show code, the `.setlist-code-sheet` titled Porch Set opens with 2 song ticks, the menu is closed, no builder, Escape closes the sheet | M1 (no `onShowCode`), M2 (no `dismiss()`) |
| P2 shared-setlists.ts:124 and :200: no case holds a friend row under Shared with me | "signed in, a friend's saved link under Shared with me: Live opens it, and with no songs Live is off": two saved links from Dana (2 songs, 0 songs) seeded signed in. Dana Picks's row reads "From Dana", its menu is ["Live"], and Live goes to exactly `#/live/<id>/0`. Dana Empty's menu is ["Live"] with Live disabled, and a tap on it stays on `#/setlists` | M3 (`/0` → `/1`), M4 (`disabled: false`) |
| P3 nit: screens measured only the Mine menu | "screens" also opens Terry Set's Shared with me menu at 360 and 1280 px (day, stage, touch, mouse): one 48 px Live, on screen, Escape closes it | none (same CSS) |
| P3 nit: Mine Live on at 0 songs, Shared Live off | not changed: the base Mine Live link was already on at 0 songs; the brief did not ask to change it | n/a |

The product was already right, so this pass changes only the check. The new cases pass at the old head too. A
FIX-PROOF harness run will read `holds=False` by construction. Their fail-before is by mutation:
`node reports/hold-setlists-rows/mutate.mjs` breaks one rule at a time, runs only the matching cases (`HOLD_ONLY`), and
restores the file from memory.

Deviation 4 no longer holds for the new case. The server answers `unknown` for a copy id it never shared
(worker/shares.ts:17), and `goneIn` (src/saved-links.ts) removes only `gone` ids, so a seeded link survives sign-in.
The Mine saved-link case still runs signed out, unchanged.

Fix-pass runs (Edge on Windows, `CHROME` = msedge.exe; the box verify uses Chrome on Linux):

| Run | `q` exit line | Result | Log |
|---|---|---|---|
| New cases only at 1c35612 (`HOLD_ONLY`) | `q: [new-cases-head] exit=0` | 3 ok, "all passed" | L5/20261212-103054-159726-new-cases-head.log |
| M1 to M4 (`mutate.mjs`) | `q: [mutate-m1-m4] exit=0` (the script's own exit) | M1 exit=1 "timed out waiting for Show code opens Porch Set's code sheet"; M2 exit=1 "the menu closed"; M3 exit=1 "timed out waiting for Live from Dana's row under Shared with me … #/live/901/1"; M4 exit=1 "with no songs, Live is off". Afterwards `git status` shows src clean | L5/20261212-103329-159779-mutate-m1-m4.log |
| Full check at head, run 1 | `q: [hold-head-fix1] exit=0` | 22 ok, "check:hold-setlists: all passed" | L5/20261212-103533-159807-hold-head-fix1.log |
| Full check at head, run 2 | `q: [hold-head-fix1-run2] exit=0` | "all passed" | L5/20261212-103800-159837-hold-head-fix1-run2.log |
| lint:report after the prettier commit 021b6d4 (deviation 11) | `q: [lint-report-fix1-after] exit=0` | "lint: 2 errors, 1 warnings; format: 3 files differ", the base-only count from session 3 | L5/20261212-104418-159987-lint-report-fix1-after.log |
| Full check at 021b6d4 | `q: [hold-head-021b6d4] exit=0` | both new cases ok, "check:hold-setlists: all passed" | L5/20261212-104433-160026-hold-head-021b6d4.log |
| M1 to M4 at 021b6d4 | `q: [mutate-m1-m4-021b6d4] exit=0` (the script's own exit) | M1, M2, M3, M4 each exit=1 with the same FAIL lines as above. Afterwards `git status` shows src clean | L5/20261212-104658-160056-mutate-m1-m4-021b6d4.log |

No src file changed in this pass (`git diff 444f0cb HEAD -- src worker package.json` is empty), so the regression
checks from session 4 still stand.

## Fix pass 2: Deep verify at 0728408 (Dec 12, session 6, corrective retry 2 of 2)

GitHub Actions Deep verify run 48993821796 at 0728408 failed two checks. Fix-pass-2 logs: `L6/` =
`C:\Users\order\cooks\runs\My-Lead-Sheet_hold-setlists-rows-s2_20261212-111122\tool-logs`.

**check:import-setlist (shard 7): real, caused by this branch, fixed.** CI's FAIL line:
`no screen puts READ_TIMEOUT_MS on a whole api() call, body included: reads go through read() in src/within.ts`,
naming `src/library-lists.tsx: within(api("/api/bands/library/unshare-setlist", { bandId: i`. The Mine menu's Stop
sharing wrapped a bare `api()` in `within(…, READ_TIMEOUT_MS)`. That rule came in with 26cd1d2 ("import-setlist fix
round 4: a read's 15 s limit counts silence, not the download"). It also left the stalled request open after the
menu said "Couldn't stop sharing", so a stop the player was told had failed could still land later.

- Red first: d48be85 adds the case "Stop sharing that gets no answer lets go of its request when it gives up". It
  wraps `fetch` at run time, never answers the unshare, and records whether the request's `signal` aborts. Existing
  cases are unchanged. At 0728408's src it fails on "the stalled request is let go when the menu gives up". The
  menu's words and the 15 s wait already pass there; only the abort is missing (`q: [red-letgo-0728408-b] exit=1`).
  `check:import-setlist` at 0728408 fails with CI's line (`q: [red-import-setlist-0728408] exit=1`).
- Fix: d15542c. Stop sharing calls `read("/api/bands/library/unshare-setlist", …)` from src/within.ts. `read()`
  gives a `timed-out` ApiError (status 0, so the same "Couldn't stop sharing right now. Check your connection…"
  words) after READ_TIMEOUT_MS of silence, and aborts the request. The import of `within`/`READ_TIMEOUT_MS` is gone.
  This is the only src line that changed.

**check:sync-rating (shard 2): not caused by this branch, not fixed here: REPIN-NEEDED (see QUESTIONS).** CI's
FAIL line is case 4a, `B: Over the internet is rated (Not tried yet)` at scripts/check-sync-rating.ts:818. That is
the open flake from PR #220 (`cook/flaky-sync-rating`, merged into mls-int-20261113 as b187311 with the script
unchanged, "STOPPED after the baseline … REPIN-NEEDED"). Its HANDOFF lists red-then-green runs at 63df1b4, 5e142f3,
d16f0b3, 26cd1d2, ad21dc4 and 79d6ffa. Deep verify run 48969984908 at cook/band-setlists-tab-retire dfca462, a branch
without this work, failed check:sync-rating the same way. This branch changes no file on the Settings › Connection
path (`git diff 56e0800 HEAD --stat -- src` lists only hold-menu.css, hold-menu.tsx, library-lists.tsx and
shared-setlists.ts). scripts/check-sync-rating.ts and src/connection-setting.tsx are not owned files. PR #220 saw
4a red 0 of 17 times on this laptop, so I could not write a case here that reproduces it. The rerun at this head is
in the runs table below.

Fix-pass-2 runs:

| Run | `q` exit line | Result | Log |
|---|---|---|---|
| New case alone at 0728408 src (`HOLD_ONLY`) | `q: [red-letgo-0728408-b] exit=1` | FAIL "…: the stalled request is let go when the menu gives up" | L6/20261212-111459-163393-red-letgo-0728408-b.log |
| check:import-setlist at 0728408 | `q: [red-import-setlist-0728408] exit=1` | FAIL "no screen puts READ_TIMEOUT_MS on a whole api() call…", the CI line; every other case ok | L6/20261212-111540-163425-red-import-setlist-0728408.log |
| build at d635702 | `q: [build-fix2] exit=0` | main script 250.74 KB gz (unchanged) | L6/20261212-112344-163522-build-fix2.log |
| New case alone at d635702 (`HOLD_ONLY`) | `q: [green-letgo-fix2] exit=0` | ok, "all passed" | L6/20261212-112353-163551-green-letgo-fix2.log |
| check:import-setlist at d635702 | `q: [green-import-setlist-fix2] exit=0` | "ok no screen puts READ_TIMEOUT_MS on a whole api() call…", "check:import-setlist passed" | L6/20261212-112436-163581-green-import-setlist-fix2.log |
| **check:hold-setlists at d635702, run 1** | `q: [hold-fix2-run1] exit=0` | 23 ok, 0 FAIL, "all passed" | L6/20261212-112926-163614-hold-fix2-run1.log |
| **check:hold-setlists at d635702, run 2** | `q: [hold-fix2-run2] exit=0` | 23 ok, 0 FAIL, "all passed" | L6/20261212-113205-163676-hold-fix2-run2.log |
| **check:hold-setlists at d635702, run 3** | `q: [hold-fix2-run3] exit=0` | 23 ok, 0 FAIL, "all passed" | L6/20261212-113443-163735-hold-fix2-run3.log |
| check:setlist-builder at d635702 | `q: [reg-fix2-setlist-builder] exit=0` | "all passed" | L6/20261212-113734-163809-reg-fix2-setlist-builder.log |
| check:list-rows at d635702 | `q: [reg-fix2-list-rows] exit=0` | passed | L6/20261212-113941-163839-reg-fix2-list-rows.log |
| check:shared-setlists at d635702 | `q: [reg-fix2-shared-setlists] exit=0` | passed | L6/20261212-113957-163869-reg-fix2-shared-setlists.log |
| check:shared-by-me at d635702 | `q: [reg-fix2-shared-by-me] exit=0` | passed | L6/20261212-114034-163899-reg-fix2-shared-by-me.log |
| check:sync-rating at d635702 (the one rerun, CLAUDE.md rule 5) | `q: [sync-rating-fix2] exit=0` | "sync-rating: all checks passed", 4a ok: consistent with the PR #220 flake | L6/20261212-114109-163930-sync-rating-fix2.log |
| npm run lint | `q: [lint-fix2] exit=1` | `Missing script: "lint"`: package.json has no lint script | L6/20261212-114217-163962-lint-fix2.log |
| npm run lint:report at d635702 | `q: [lint-report-fix2] exit=0` | "2 errors, 1 warnings; format: 4 files differ": the new case had one line prettier would wrap | L6/20261212-114220-163992-lint-report-fix2.log |
| npm run lint:report at 96b025b (prettier on the new case's restore line) | `q: [lint-report-fix2-after] exit=0` | "2 errors, 1 warnings; format: 3 files differ", the base-only count | L6/20261212-114253-164108-lint-report-fix2-after.log |
| New case alone at 96b025b | `q: [green-letgo-fix2-prettier] exit=0` | ok | L6/20261212-114257-164138-green-letgo-fix2-prettier.log |
| **check:hold-setlists full at 03938ff** (after the 96b025b rewrap; session 7) | `q: [hold-03938ff] exit=0` | 23 ok, 0 FAIL, "all passed" | L6/20261212-114551-164215-hold-03938ff.log |
| check:check-names at 03938ff | `q: [check-names-fix2] exit=0` | K1-K6 ok, "0 stale names" | L6/20261212-114832-164246-check-names-fix2.log |
| check:song-search at 03938ff (its OWNED list reads src/library-lists.tsx) | `q: [song-search-fix2] exit=0` | "check:song-search: all ok" | L6/20261212-114837-164276-song-search-fix2.log |
| check:theme-river-chip at 03938ff (C4 scans src/library-lists.tsx) | `q: [theme-river-chip-fix2] exit=0` | "theme-river-chip: all ok" | L6/20261212-114924-164308-theme-river-chip-fix2.log |

check:chordpro-phone and check:theme-river name src/library-lists.tsx only in comments (no source scan or line cap), so
the 3-line growth cannot move them; they were not run. The only src change since CI's red head is d15542c (`within(api…)`
to `read()`). The checks that name `within`/`READ_TIMEOUT_MS` are check:import-setlist and check:hold-setlists (both green
above), plus check:share-follow and check:teach, whose `within` is their own local helper with no source scan.

check:sync-rating is not fixed here (deviation 15): the script, src/sync-bandmate.tsx and src/connection-setting.tsx
are not owned. Its repro is `reports/hold-setlists-rows/repro-sync-rating.mjs` (below). To tell a flake from a cure,
session 7 ran it at both code states:

| Run | q line | Result | Log |
|---|---|---|---|
| check:sync-rating at 3daa0b5, run 1 | `q: [sync-rating-3daa0b5-run1] exit=0` | 53 ok, 4a ok, "all checks passed" | L6/20261212-115206-164374-sync-rating-3daa0b5-run1.log |
| check:sync-rating at 3daa0b5, run 2 | `q: [sync-rating-3daa0b5-run2] exit=0` | "all checks passed" | L6/20261212-120222-164415-sync-rating-3daa0b5-run2.log |
| check:sync-rating at 3daa0b5, run 3 | `q: [sync-rating-3daa0b5-run3] exit=0` | "all checks passed" | L6/20261212-120331-164446-sync-rating-3daa0b5-run3.log |
| **check:sync-rating with 0728408's src** (CI's red head: `git checkout 0728408 -- src/library-lists.tsx`, the only src/worker/scripts-under-test difference, restored after; status clean) | `q: [sync-rating-0728408-src] exit=0` | "all checks passed" | L6/20261212-120446-164483-sync-rating-0728408-src.log |

The red head's code passes here too, so d15542c did not cure anything, and CI's red at dfca462 (run 48969984908) came
from a branch without this work.

**Repro (8ded139, session 7).** CI's line cannot come from reading too early: both phones save all three routes before
they show Done (src/sync-bandmate.tsx:106-108 and :239-240) and every refresh() runs after that, so a stale read would
fail first on `A: Wi-Fi link`. It comes from the bandmate test's internet route ending with too few pings (the
STUN/UDP link not up in time on a loaded box), saved as a failed try with no numbers. Phone A already has today's
internet numbers from its Test now cases; `saveRun` (src/sync-history.ts:69-70) keeps them and stamps the source
"bandmate", so A's rows pass. Phone B has no internet history, so `rateRoute` reads Not tried yet.
`repro-sync-rating.mjs` makes exactly that happen: R1 edits src/sync-bandmate.tsx in memory
(`pings.length >= ENOUGH_PINGS && route !== "internet"`), runs the unchanged check, restores the file.

| Run | q line | Result | Log |
|---|---|---|---|
| **R1 repro at 8ded139** | `q: [repro-sync-rating-r1] exit=0` (the script's own exit: 0 = the check went red with CI's line) | check exit=1, 1 FAIL, only 4a: `AssertionError [ERR_ASSERTION]: B: Over the internet is rated (Not tried yet)`, CI's line; `git status` clean after | L6/20261212-120929-164598-repro-sync-rating-r1.log |
| unmutated check, same code | see the 3daa0b5 runs above | `exit=0` x3 | as above |

So the flake is the internet measurement, not the row read: PR #220's planned poll would not fix it. That fix
belongs to a cook that owns src/sync-bandmate.tsx or the check. It may go red in CI again;
`REPIN-NEEDED check:sync-rating:818` is in QUESTIONS.

FIX-PROOF.txt CHECK is now `check:import-setlist` (was check:hold-setlists). The script is the same at 0728408 and HEAD
(`git diff --stat 0728408 HEAD -- scripts/check-import-setlist.ts` is empty), it resolves its root with fileURLToPath,
and it goes red to green only through the src fix. check:hold-setlists' new case did not exist at 0728408.

The first red attempt, `q: [red-letgo-0728408] exit=1` (L6/20261212-111431-163358-red-letgo-0728408.log), failed on
"Sunday Set offers Stop sharing": run alone, the case had not shared Sunday Set first. The case now begins with
`sharedArrives("Sunday Set")`, and the `-b` run above is the real red-before.

EDGE-CASES: EC-147 (a friend's saved-link row under Shared with me: Live opens `#/live/<id>/0`, and Live is off at 0
songs) is in EDGE-CASES-row.md, ready to paste.

## Commits

| Commit | What |
|---|---|
| d267e41 | Commit 1: `scripts/check-hold-setlists.ts` plus the one `package.json` line (`check:hold-setlists`). Cases only, red by name. |
| 3fe487d | The hold menu: new `src/hold-menu.tsx`, `src/hold-menu.css`; `src/library-lists.tsx` (Mine rows); `src/shared-setlists.ts` (Shared with me rows). |
| 19bb4b1 | Lint refactor and prettier. The hook returns a callback ref and getter instead of a ref object (React Compiler `react-hooks/refs`). The menu steps moved into a child that mounts only while the menu is open. |
| cab19ae | Check only: `at()` waits for a steady box; the timed case records the press target and cancel events. |
| 0b1791e | Check only (session 3): `at()` scrolls to a row again when it settles off screen and asserts the spot is on screen; the timed case asserts the press target. |
| 0abc155, c41dcbe, 73cdaeb + next | This paperwork (73cdaeb and the next commit: the reset trigger was not found, two probe runs): reports/hold-setlists-rows/REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md. |
| 1c35612 | Check only (self-check fix pass 1): the Show code case, the friend saved-link case under Shared with me, and the Shared with me menu in "screens"; tidy() closes a code sheet. |
| dad54a1 | Fix-pass paperwork and `reports/hold-setlists-rows/mutate.mjs` (M1 to M4). |
| 7ae9522 | Fix-pass proof runs recorded in this REPORT and FIX-PROOF.txt. |
| e8fa02e, 239f898 | EC-147 named here, deviations 9 and 10, this table. |
| 021b6d4 | Prettier on the check and mutate.mjs (three long lines rewrapped), `ok {2}` for no-regex-spaces, deviation 11. |
| 0728408 | The 021b6d4 reruns recorded in the fix-pass runs table. |
| d48be85 | Fix pass 2, check only: "Stop sharing that gets no answer lets go of its request when it gives up" (red at 0728408). |
| d15542c | Fix pass 2: Stop sharing goes through `read()` from src/within.ts (check:import-setlist). |
| d635702 | Fix pass 2 paperwork (this REPORT, FIX-PROOF.txt, EC-148). |
| 96b025b | Prettier rewraps the new case's restore line (lint:report back to the base count). |
| next | Fix pass 2 proof-run results in this REPORT. |

## What was built

- **`useHoldMenu()` (src/hold-menu.tsx).** Wraps `useHold` from src/hooks.ts, which is untouched.
  - A half-second hold, the Menu key or a right-click opens the menu.
  - The row's own tap is unchanged. A tap while the menu is open only closes it.
  - A lift after a hold opens nothing, and neither does a 20 px move (touch or mouse).
- **`HoldMenu`.** A plain menu (`role=menu`) on a solid theme surface with 48 px items.
  - Focus goes to the first item. Arrow keys, Home and End move between items.
  - `useEscape` or an outside pointerdown closes it. Focus then returns to the row once that press is over (EC-145).
- **`HoldConfirm`.** The question, an error line (`role=alert`), a danger Yes and Cancel. Cancel closes the whole menu.
- **Mine rows** (src/library-lists.tsx):
  - **Your own setlist:** Edit, Live, Show code (signed in, when the code offer is "show"), Stop sharing (when a band on
    this phone holds it, shared by you) and Delete setlist (not built in).
  - **A saved-link setlist (`isSavedLink`):** Live only.
  - **Delete:** asks in the builder's words, "Delete this setlist? Your songs stay in My Songs." When the setlist is
    shared it adds "It also stops sharing with {bands}." It calls `removeOwnSetlist`, the builder's path, so the row
    leaves this phone at once, offline too. share-sync's follow unshares it on its next run. If the local write is
    refused, the row stays and the menu shows the builder's saveFailed words.
- **Stop sharing:** asks in Shared by me's words, then sends `POST /api/bands/library/unshare-setlist` for each band,
  inside `within(..., READ_TIMEOUT_MS)`.
  - A ref guard stops a double tap from sending twice.
  - Try again resends only to bands that did not land, so each retry is one request per band.
  - The failure words are copied from shared-by-me's `MESSAGES.stop`.
  - On success the list refreshes, the follow is asked to run, and the menu closes.
- **Shared with me rows** (src/shared-setlists.ts): each row has the same hold, and its menu is Live only. Live is
  disabled when the setlist has 0 songs.

## Runs

Session 3 runs are on head src 19bb4b1 (unchanged) with the check at 0b1791e.

| Run | `q` exit line | Log |
|---|---|---|
| Red at commit 1 d267e41 (session 2, scratch worktree under %TEMP%) | exit=1, "check:hold-setlists: 19 failed" | L2/20261212-091226-156153-red-commit1.log |
| Forced #sheet-scroll reset, old `at()` (session 3) | exit=1, the runner's FAIL byte for byte | L3/20261212-094644-157232-red-jump-scrolltop.log |
| Forced #sheet-scroll reset, new `at()` (session 3) | exit=0, "all passed" | L3/20261212-094910-157262-green-jump-new-at.log |
| Scroll-writer probe, run 1 (session 4, scratch copy) | `q: [probe-2] exit=0`, no reset logged | L3/20261212-100850-157829-probe-2.log |
| Scroll-writer probe, run 2 (session 4, dumps on every rescroll) | `q: [probe-3] exit=0`, 0 rescrolls | L3/20261212-101121-157868-probe-3.log |
| check:hold-setlists at 7b924e6 (session 4, paperwork-only head) | `q: [hold-head-s4] exit=0` "all passed" | L3/20261212-101558-157950-hold-head-s4.log |
| check:setlist-builder, list-rows, shared-setlists, shared-by-me at 7b924e6 (session 4) | `exit=0` each | L3/…reg-s4-setlist-builder, reg-s4-list-rows, reg-s4-shared-setlists, reg-s4-shared-by-me .log |
| build (session 3, head) | `q: [build] exit=0`, main script 250.74 KB gz | L3/20261212-095343-157466-build.log |
| **check:hold-setlists at head, run 1** | `q: [hold-head-1] exit=0` "check:hold-setlists: all passed" (20 ok) | L3/20261212-095355-157496-hold-head-1.log |
| **check:hold-setlists at head, run 2** | `q: [hold-head-2] exit=0` "all passed" | L3/20261212-095556-157526-hold-head-2.log |
| **check:hold-setlists at head, run 3** | `q: [hold-head-3] exit=0` "all passed" | L3/20261212-095758-157556-hold-head-3.log |
| check:setlist-builder | `q: [reg-setlist-builder] exit=0` "all passed" | L3/20261212-100003-157587-reg-setlist-builder.log |
| check:list-rows | `q: [reg-list-rows] exit=0` "check:list-rows passed" | L3/20261212-100209-157617-reg-list-rows.log |
| check:shared-setlists | `q: [reg-shared-setlists] exit=0` "check:shared-setlists passed" | L3/20261212-100224-157647-reg-shared-setlists.log |
| check:shared-by-me | `q: [reg-shared-by-me] exit=0` "check:shared-by-me passed" | L3/20261212-100300-157677-reg-shared-by-me.log |
| npm run lint | `q: [lint] exit=1` `Missing script: "lint"`; `has "lint": false` | L3/20261212-100335-157710-lint.log |
| npm run lint:report | `q: [lint-report] exit=0` "lint: 2 errors, 1 warnings; format: 3 files differ" (all base, below) | L3/20261212-095126-157303-lint-report.log |

**Lint.** package.json has no `lint` script, so `npm run lint` exits 1 with `Missing script: "lint"`. `lint:report` is
watch-only and always exits 0 (scripts/lint-report.mjs:1-3). It reports "2 errors, 1 warnings; format: 3 files differ",
all from base:
- The 2 errors and 1 warning are in src/library-lists.tsx at 137, 659 and 661 (two `react-hooks/set-state-in-effect`,
  one `exhaustive-deps` on `mark`).
- `git show 56e0800:src/library-lists.tsx | npx eslint --stdin` gives the same three at base lines 133, 482 and 484.
- `prettier --check` on the base blobs of package.json, src/library-lists.tsx and src/shared-setlists.ts reports a
  difference for all three ("base … prettier DIFFERS", session 3).
- The new files hold-menu.tsx, hold-menu.css and check-hold-setlists.ts have 0 findings and pass prettier.

The branch adds no new findings. I did not reformat whole files the brief owns only in part (package.json is one line).

**Screens.** The "screens" case asserts 360, 390, 768, 1024 and 1280 px, light and dark, touch and mouse, 48 px choices,
44 px named rows and the menu inside the viewport. Session 2 took eight shots (390 and 1024 px × day and stage ×
touch and mouse) to `cooks/reports/hold-setlists-rows/shots/`, outside the repo. They are not committed.

## Required test cases → check case

| Brief case | check:hold-setlists case |
|---|---|
| Happy: hold, Delete, confirm: gone here and on the bandmate's phone | "hold Delete leaves the bandmate's phone" |
| Built-in has no Delete | "signed out, a built-in setlist has no Delete"; "signed in, a built-in setlist has no Delete" |
| Saved-link setlist under Mine shows Live only | "a saved-link setlist under Mine shows Live only" |
| Shared row has Live only | "shared row has Live only" |
| Cancel keeps it | "Cancel keeps it" |
| A 20 px drag opens nothing | "swipe opens nothing" (touch down and across, and a mouse drag, each held past 0.5 s) |
| Lifting after a hold does not open the setlist (EC-47, EC-50, EC-61) | "lifting after a hold does not open the setlist (EC-47, EC-50, EC-61)" |
| Delete works like the builder's: the row leaves at once, offline too; share-sync unshares on its next follow | "Delete offline leaves this phone at once; the follow unshares it on reconnect" |
| A refused local write keeps the row with the saveFailed words | "a refused local write keeps the row with the saveFailed words" |
| Stop sharing offline: plain words, Try again, still shared, one request per retry | "Stop sharing offline: plain words, Try again, still shared, one request per retry" |
| Stop sharing with no answer (within() at READ_TIMEOUT_MS) | "Stop sharing with no answer: plain words after the read timeout, still shared" |
| Stop sharing refused | "Stop sharing refused: plain words, Try again, still shared" |
| Menu opens while the finger is down, from real event times, with a lower bound | "hold opens the setlist menu": pointerdown `timeStamp` to the `.hold-menu` MutationObserver `performance.now()`, no lift before the menu, 450 ≤ gap < 1000 ms, the press on Porch Set |
| Screens 360/390, 768/1024, 1280; light/dark; touch/mouse; 44 px named hit boxes | "screens: 360-1280 px, light and dark, touch and mouse: 48 px choices, 44 px named rows, menu on screen" |
| Escape or an outside tap closes it; focus returns to the row | "menu key and right-click open the menu; Escape and an outside tap close it, focus back on the row" |
| Theme tokens only | "hold-menu.css uses theme tokens only" |
| (extra) Row tap and the menu's Edit and Live still open the setlist | "a tap still opens the builder; Edit and Live in the menu open the setlist" |
| (extra) Stop sharing success | "Stop sharing lands: the band loses it, the menu closes, Mine keeps it" |
| (fix pass 1) Show code from the menu, signed in | "signed in, Show code in the menu opens the setlist's code sheet" |
| (fix pass 1) A friend's row under Shared with me: Live, and Live off at 0 songs | "signed in, a friend's saved link under Shared with me: Live opens it, and with no songs Live is off" |
| (fix pass 2) Stop sharing with no answer lets go of its request (read() in src/within.ts) | "Stop sharing that gets no answer lets go of its request when it gives up" |

## DEVIATIONS

1. **`/pstack:poteto-mode` could not be loaded.** The Skill tool refused it in every session, session 3 included
   (`disable-model-invocation`: it is reserved for user invocation). I worked the brief directly. In fix pass 1 the
   brief arrived as the slash command itself, so the mode was loaded.
2. **History was split after the fact.** Session 0 committed the src work before any check. The branch was never
   pushed, so session 1 ran `git reset --soft 56e0800` and recommitted: commit 1 holds the check and the package.json
   line only, and commit 2 holds the src. Red was proven at commit 1 in a scratch worktree under %TEMP%.
3. **Network stalls and refusals come from a fetch wrapper in the page, not the CDP Fetch domain.** These are the
   no-answer stall and the 403 `not-yours` refusal. `scripts/chrome.ts` exposes no CDP event stream. The wrapper also
   counts unshare requests for the "one request per retry" assertion.
4. **The saved-link case runs signed out.** Signed in, the server's saved-link sweep could drop the link seeded into
   localStorage before the menu is checked.
5. **Lint:** see Runs. The delta is zero; `npm run lint` is a missing script.
6. **Paperwork location.** Session 2 wrote its paperwork to `cooks/reports/hold-setlists-rows/`, outside the repo.
   Session 3 writes and commits it at `reports/hold-setlists-rows/` in the worktree, as sibling cooks do (for example
   reports/band-setlists-tab-retire on int).
7. **EDGE-CASES ids.** reports/flaky-headers-backup on int claims EC-143 and EC-144. The outside-tap focus row (session
   2's "EC-143") is now EC-145, and the scroll-reset row is EC-146. Fix pass 1 adds EC-147 (a friend's row under
   Shared with me). All three are in EDGE-CASES-row.md, ready to paste.
8. **The Nov 13 social plan is box-only and was not read here.** I saw no conflict between CLAUDE.md and the brief.
9. **Fix pass 1: the fail-before is by mutation, not on the head.** The brief asked to show each new case failing on
   the current head. Neither does, because both findings were test gaps and the product was already right. Mutations
   M1 to M4 (`reports/hold-setlists-rows/mutate.mjs`) break each rule once and each turns the matching case red.
10. **Fix pass 1: commit order.** The `new-cases-head` run happened after the check commit 1c35612 and before the
    paperwork commit dad54a1. The brief asks for paperwork to be committed before any proof run. The run is at
    1c35612, whose src is the same as at the head. The check differs only by the prettier rewrap in deviation 11.
11. **Fix pass 1: lint delta.** `q: [lint-report-fix1] exit=0` (L5/20261212-104334-159935-lint-report-fix1.log)
    read "3 errors, 1 warnings; format: 5 files differ" against session 3's "2 errors, 1 warnings; 3 files differ".
    The new error was `no-regex-spaces` in mutate.mjs, and prettier flagged mutate.mjs and check-hold-setlists.ts.
    The next commit writes prettier to both, which only rewraps three long lines, and spells the regex `ok {2}`. The
    reruns after that commit are in the fix-pass runs table.
12. **Fix pass 2: the brief's "within() at READ_TIMEOUT_MS" is now `read()`.** The brief names the no-answer limit
    as `within()` at READ_TIMEOUT_MS. The base's check:import-setlist (26cd1d2) forbids exactly that call shape on a
    whole `api()` call. `read()` still times out through `within()` at READ_TIMEOUT_MS (src/within.ts `quietFetch`),
    and it also aborts the request. check:import-setlist was not one of this brief's named checks; CI Deep verify
    caught it.
13. **Fix pass 2: VERIFY.md.** The worktree started this session with an uncommitted VERIFY.md (a verifier's
    "VERDICT: PASS" over the old FAIL text). It is not an owned file and not part of this branch's diff, so it was
    copied to `%TEMP%\hsr-VERIFY.md.uncommitted` and restored with `git restore VERIFY.md` to leave a clean tree.
14. **Fix pass 2: poteto-mode** was refused again by the Skill tool (`disable-model-invocation`); the brief was
    worked directly (again in session 7).
15. **Fix pass 2: check:sync-rating is reproduced, not fixed.** The retry brief asks for a case that reproduces each
    failure before the fix. The repro is a proof script, `reports/hold-setlists-rows/repro-sync-rating.mjs` (like
    `mutate.mjs`), not a new check case. scripts/check-sync-rating.ts and src/sync-bandmate.tsx are not owned, and a
    case in check:hold-setlists would be red at head with no fix this branch may make. It turns the unchanged check red
    with CI's exact line (`q: [repro-sync-rating-r1] exit=0`). Unmutated, the check is green 3x at 3daa0b5 and with
    0728408's src. The fix is not made here. It may go red in CI again; see REPIN-NEEDED in QUESTIONS.

## QUESTIONS

- `REPIN-NEEDED check:sync-rating:818` Case 4a "B: Over the internet is rated (Not tried yet)" failed in Deep verify
  run 48993821796 at 0728408 (shard 2). This is the open flake from PR #220, which stopped REPIN-NEEDED with the
  script unchanged. The same check failed in run 48969984908 at dfca462, a branch without this work, and PR #220's
  HANDOFF lists six more red commits. This branch changes nothing on the Settings › Connection path, and the script
  and src/connection-setting.tsx are not owned here. Proposed owner: a flaky-sync-rating round 3. Session 7's repro
  (repro-sync-rating.mjs R1) shows CI's 4a line comes from the bandmate test's internet route ending with too few
  pings, not from reading the rows early, so PR #220's planned poll at :815-:818 would not fix 4a. It could still fix
  3c :650-:654. Round 3 should decide whether a failed internet run on phone B is a test-environment miss (give the
  STUN link more time in the check) or an app bug (src/sync-bandmate.tsx).

## Evidence

| Objective | One proof | Result |
|---|---|---|
| hold opens menu | check:hold-setlists "hold opens the setlist menu" | ok in 3 runs at head 0b1791e check / 19bb4b1 src (L3/…hold-head-1, -2, -3 .log, `exit=0` each); red at d267e41; forced scroll reset red with the old `at()`, green with the new one |
| owner only | check:hold-setlists "shared row has Live only" | ok in 3 runs at head 0b1791e check / 19bb4b1 src (L3/…hold-head-1, -2, -3 .log, `exit=0` each); red at d267e41 |
| delete revokes | check:hold-setlists "hold Delete leaves the bandmate's phone" | ok in 3 runs at head 0b1791e check / 19bb4b1 src (L3/…hold-head-1, -2, -3 .log, `exit=0` each); red at d267e41 |
| scroll safe | check:hold-setlists "swipe opens nothing" | ok in 3 runs at head 0b1791e check / 19bb4b1 src (L3/…hold-head-1, -2, -3 .log, `exit=0` each); red at d267e41 ("the drag did not open the builder") |
| fix 1: Show code | check:hold-setlists "signed in, Show code in the menu opens the setlist's code sheet" | ok in 2 full runs at head 1c35612 check / 19bb4b1 src (L5/…hold-head-fix1, -fix1-run2 .log, `exit=0` each); red under M1 and M2 (L5/…mutate-m1-m4.log, `exit=1` each) |
| fix 1: friend row Live | check:hold-setlists "signed in, a friend's saved link under Shared with me: Live opens it, and with no songs Live is off" | ok in 2 full runs at head 1c35612 check / 19bb4b1 src (L5/…hold-head-fix1, -fix1-run2 .log, `exit=0` each); red under M3 and M4 (L5/…mutate-m1-m4.log, `exit=1` each) |
| fix 2: Stop sharing lets go | check:hold-setlists "Stop sharing that gets no answer lets go of its request when it gives up" | red at 0728408 src (L6/…red-letgo-0728408-b.log, `exit=1`); ok in 3 full runs at d635702 (L6/…hold-fix2-run1, -run2, -run3 .log, `exit=0` each, 23 ok), alone at 96b025b, and in a 4th full run at 03938ff (L6/…hold-03938ff.log, `exit=0`, 23 ok) |
| fix 2: import-setlist rule | check:import-setlist "no screen puts READ_TIMEOUT_MS on a whole api() call, body included" | red at 0728408 (L6/…red-import-setlist-0728408.log, `exit=1`, CI's line); `exit=0` at d635702 (L6/…green-import-setlist-fix2.log) |
| sync-rating (not this branch) | check:sync-rating 4a | `exit=0` at d635702 (L6/…sync-rating-fix2.log), 3x at 3daa0b5 (L6/…sync-rating-3daa0b5-run1..3.log) and with CI's red-head src 0728408 (L6/…sync-rating-0728408-src.log); red with CI's exact line under repro-sync-rating.mjs R1 (L6/…repro-sync-rating-r1.log): a failed internet measurement, not this branch; REPIN-NEEDED in QUESTIONS |
| no regressions | queue checks exit 0: check:setlist-builder, check:list-rows, check:shared-setlists, check:shared-by-me | `exit=0` each at d635702 (L6/…reg-fix2-setlist-builder, reg-fix2-list-rows, reg-fix2-shared-setlists, reg-fix2-shared-by-me .log); build `exit=0` (L6/…build-fix2.log) |
