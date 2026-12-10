## HANDOFF
GOAL: A "Shared by me" sheet lists each thing the player shares, with whom, and a Stop sharing button.
DECIDED: Neon (gemini-4-neon-high, agy): client-only screen, no hard gate. Opus reviews. After share-revoke-phone.
REJECTED: a server change; a new stored key; gradients, glows, neon, glass.
Ruled out: hold menu items (cooks 13, 15, 16); edits to src/App.tsx (mount from library-lists.tsx with lazySheet).
DONE MEANS: each evidence row passes; the report starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/library-lists.tsx:230-234, :297-306; src/friends.tsx (sheet pattern); worker/shares.ts routes from cook 4.
NEEDS TERRY: none (paste EC-126 and EC-127 from EDGE-CASES-row.md into cooks/EDGE-CASES.md; the jail blocks it here)
Decisions locked (planning grill): Stop sharing is in a "Shared by me" list and in the hold menu; only the owner stops sharing.
Status (self-check fix pass 1, Opus 5.5, Dec 10 2026): DONE. Escalated retry at b2614b2, then this pass, on cook/shared-by-me. Not pushed.

# shared-by-me: REPORT

## Self-check fix pass 1 (Dec 10, 2026)

The self-check said FAIL with one P2 and four P3s. Every finding now has a case in `scripts/check-shared-by-me.ts`.
None of the 10 existing cases was edited. The only change in the check is a block of four new cases after the old-shape case.

| Finding | Case | Before (check edited, src untouched) | Fix | After |
|---|---|---|---|---|
| P2 `skipped>0` untested (:121/:127) | "rooms the server could not check say so, offer Try again, and hide the empty state". The stub answers `{band:[],friends:[],codes:[],skipped:1}`, then `skipped:0` | ok, because the code was right and only the case was missing. Proved by mutations M4 to M6 below | none needed | ok |
| P3 Escape with the confirm open closes the sheet (:57) | "Escape with the confirm open cancels the confirm and keeps the sheet" | **FAIL** `the sheet stays open after Escape on the confirm` | `useEscape(confirmKey && !busy ? cancelConfirm : onClose)`. Escape now does what Cancel does. Cancel uses the same `cancelConfirm` | ok |
| P3 slow stop shows no words (:86) | "a slow Stop sharing says Stopping… until the reply". The stop is held, then answered 500, so Road Set stays | **FAIL** `the confirm says Stopping… while the reply is out` | "Yes, stop" reads "Stopping…" while `busy` | ok |
| P3 failed-chunk fallback untested (library-lists.tsx:366) | "Shared by me's code blocked: the sheet says it couldn't load, and the next open loads it". It reloads, bypasses the service worker and blocks `*/assets/shared-by-me-*` | ok, because only the case was missing. Proved by mutation M7 | none needed | ok |
| P3 paperwork, 844 lines against "under 800" | none | n/a | not fixable after the fact. This pass adds about 150 more check lines. It stays disclosed under DEVIATIONS | n/a |

Before run: `q: [before-fix] exit=1`, with 2 FAIL lines exactly as the table says and 12 ok (log `20261210-061832-1712-before-fix.log`).
After run at 836b013: `q: [after-fix] exit=0`, 14 ok. Each of mutations M4 to M7 turns exactly one new case red and leaves 13 ok (evidence table).
Every run used headless Edge on Windows. The full `npm run verify` was not run, per the runner rule.

## Why the earlier attempt stopped

The agy Neon writer exited 1 twice after commit 1 (`6ced902 shared-by-me: tests first`). It had left the sheet staged but
uncommitted (`src/shared-by-me.tsx`, `src/shared-by-me.css`, `src/library-lists.tsx`). That code built and passed all 8
first-written cases on the first run here (log `20261210-060334-919-check1.log`, exit 0), so the stop was the writer's
own run, not the product. This retry reviewed the code against the cook lessons, added three cases, found one real bug
(double tap), fixed it, and committed.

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

## Changes in this retry

1. Three new cases in `scripts/check-shared-by-me.ts` (my owned, new check; no existing check edited):
   - "double tap on Yes, stop sends one request" (lesson state-machine). **Red** first:
     `q: [check2] exit=1`, `FAIL double tap on Yes, stop sends one request: one unshare request for a double tap`.
   - "an older server reply without codes or skipped still lists" (lesson data-shape): a `{ band, friends }` reply.
   - In "Stop sharing removes it on both phones": Sam's own Shared with me lists Friday Set, then drops it after the stop
     with `window.__noReload` still set (lesson stale-ui, two screens).
2. Fix: `stoppingRef` in `stopItem` (`src/shared-by-me.tsx`), set before the first await. `busy` disables the buttons only
   after React paints, so a second tap in the same task sent a second stop. **Green** after:
   `q: [check3] exit=0`, 10 ok, `check:shared-by-me passed`.

## Cook lessons

| Lesson | Proof |
|---|---|
| weakened-check | `git diff --stat origin/mls-int-20261113...HEAD` lists only package.json (one line), the new check, and the three sheet files. No existing check touched. |
| stale-ui | "Stop sharing removes it on both phones": Sam's Shared with me updates without a reload; Mike's Shared with me loses it. |
| hit-target | "screens: ..." asserts every sheet button (Close, Stop sharing, Yes, stop, Cancel, Try again, the trigger) is >= 44 x 44 with a name, at 360/390/768/1024/1280, day and stage, touch and mouse. |
| state-machine | "double tap on Yes, stop sends one request" (red then green, above). Account switch: the sheet is keyed by `userId` and opens only for `sharedByMeFor === userId`. Load replies after close are dropped (`live` / `aliveRef`). |
| data-shape | "an older server reply without codes or skipped still lists". |

## Must handle in every feature

- Signed out: no button ("signed out shows no button"). No link enters this sheet, so nobody is trapped.
- Second phone / account switch: covered above; the sheet never shows another account's rows.
- Offline or slow: a failed load or stop shows plain words and Try again, the row stays ("server error keeps the row").
  A double tap sends one stop (no duplicate on retry either: Try again reuses the same guarded `stopItem`).
- Empty and error states: "empty state shows You share nothing yet.", "server error keeps the row".

## DEVIATIONS

- The brief says to load `pstack:poteto-mode` first. The Skill tool refused it (`disable-model-invocation`: only the user
  can start it). I worked the brief directly.
- Size: 844 inserted lines against the Neon "under 800" rule; 605 of them are the check. The product code is 241 lines.
  Self-check fix pass 1 adds four cases (about 150 lines) and 4 product lines, so the total is now about 1,000.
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
| Tests the reviewer will expect (happy, failure, Escape/outside tap, 44 px, screens) | yes | the 14 cases in the evidence table, all ok at 836b013 |
| Each evidence row passes | yes | lists shares / stop works / cancel safe / errors kind: ok in `check-final` and in the rerun under the `check2` label (exit=0) |
| Report starts with HANDOFF, ends with the evidence table | yes | first line `## HANDOFF`; last section is the evidence table |
| EDGE-CASES row | ready, not pasted | the PATH JAIL forbids writing `cooks/EDGE-CASES.md`; the row is in `reports/shared-by-me/EDGE-CASES-row.md` and `cooks/reports/shared-by-me/EDGE-CASES-row.md` |

## QUESTIONS

- None blocking. Not covered by a case: an out-of-order `/api/shares/mine` reply racing a stop (guarded by `seqRef`,
  untested).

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
