## HANDOFF
GOAL: A half-second hold on a Band Songs row opens a menu: Open, Share in chat, Add to a setlist, and Stop sharing for the owner only.
DECIDED: Opus high (off Neon, Terry card t1623s7558). Client-only. Brian Dec 8 (m_mxeo4wzz66f9ff8db4 idea 2; no copy m_mxexdajde6d5a3aa10). After hold-setlists-rows. Build the setlist picker as a reusable component in new src/setlist-picker.tsx; hold-my-songs-rows reuses it.
REJECTED: Copy to My Songs; an admin remove; a visible remove button.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE (8f233d3, Dec 11; re-read at your start head): src/band-library.tsx:387 band song row, :103 ShareQuestion; src/shared-by-me.tsx:18-19 unshare routes, :178 confirm words (copy; nothing is exported); worker/room-library.ts:843 unshare-song; src/storage.ts:739 saveOwnSetlist; src/hold-menu.tsx (from hold-setlists-rows).
NEEDS TERRY: none
Ruled out: edits to src/hooks.ts or src/hold-menu.tsx (a needed change is a QUESTIONS stop); a server change.
Decisions locked (planning grill): only the owner removes a band song; no copying; shared is read-only.
Context budget: 200K
Changes: adds the shared hold menu on Band Songs rows and a new setlist picker; row tap and existing selectors unchanged.

---

# Deep fix round for PR #234 (5971b8b)

Goal: give Stop sharing's signed-out (401) branch a case that fails when that branch breaks. Worktree `wt-fix-deep-pr234`,
detached at 5971b8b. Not pushed. Laptop (Windows 11). Every run went through `q`. `L2/` means
`C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-hold-band-songs-rows-fix-deep_20261212-204745\tool-logs`.

The root cause is a test gap, not a product bug. `stopWords` in `src/band-library.tsx:226` already returns the sign-in
words for a 401. The check's fetch stub had no 401 mode, so no case could reach that line. The fix is in the check
only: a `"401"` mode in the `__unshareMode` stub (a `{ error: "signed-out" }` reply, the reason the Worker's `signedIn`
sends), `WORDS.stopSignedOut`, and one new case. No product code changed.

| Item | Answer |
|---|---|
| P2 CLASS=other, Stop sharing signed-out branch has no case | FIXED in 5e875dc, proved by `check:hold-band-songs` "Stop sharing signed out (401): sign-in words, Try again, one request per tap, still shared, Cancel closes". It taps Yes twice in one task and expects one request, the words "You're signed out. Sign in and try again.", a Try again choice, one more request on Try again, Sam Tune still shared (on Terry's phone and on Sam's band Songs), and Cancel closing the menu, so the player is not trapped. Repro first: with line 226 changed to `return HOLD.stopOther;`, the old check's Stop sharing cases stay green (L2 mutant-401-old-check, exit 0) and the new case goes red (L2 mutant-401-new-check, exit 1). |
| P2-1 CLASS=other, picker empty state and built-in setlists untested | FIXED in 3e578c0 (quick fix round, below). Those cases still pass in this round's full runs. |
| P2-2 CLASS=paperwork, no REPORT / FIX-PROOF | FIXED. REPORT.md was committed in 1a95566 and FIX-PROOF.txt in 5971b8b (quick fix round). This round added its section and Evidence rows to both in 5e875dc and the hash in d97b75a and the paperwork commit after it. This REPORT opens with the HANDOFF and ends with the Evidence table. |
| P2-3 CLASS=paperwork, no EDGE-CASES row | FIXED in 1a95566. `reports/hold-band-songs-rows/EDGE-CASES-row.md` holds EC-152, and the `check:hold-band-songs` case "a setlist that took the song after the picker opened says already in it and adds nothing" proves it (green in L2 full-green-1 and full-green-2). This round did not change the row. |

FIX-PROOF.txt now carries the runner's `CHECK=`, `CLASS=` and `WHY=` lines. The runner's proof re-runs the check at the
failed head and expects exit 1. Here that run is exit 0, because the product was already right, so the runner will log
`holds=False`. The mutant run is the real red-before proof. I did not commit a mutant to force a red.

Red before, green after. The new case is green at the unmodified head (L2 new-case-head, exit 0) by design, because the
product was already right. `src/band-library.tsx:226` already returned the sign-in words for a 401. The finding was a
test gap, and the reviewer and the CoS defined its repro as a mutant: line 226 returning `HOLD.stopOther`. On that
mutant the old check stays green (L2 mutant-401-old-check, exit 0) and the new case is red (L2 mutant-401-new-check,
exit 1). That mutant run is this round's red-before proof.

Rule flips: none. Only this cook's own check gained the stub mode, one word and one case. No other check or fixture was
edited. P3 nits left as they are, because the brief says to touch nothing else: the `HOLD` and `stopWords` copy (it
belongs in a one-home follow-up at the merge seam), and the `stopNotYours` branch, which production cannot reach.

Not run (by the deep-fix brief): the full suite and `npm run verify`. No product file changed, so `check:hold-band-songs`
is the only check that covers this diff.

---

# hold-band-songs-rows: REPORT (fix round for PR #234)

Worktree `wt-fix-pr234`, detached at the PR head 4d3a3d6 (`cook/hold-band-songs-rows`). Not pushed. Laptop (Windows 11),
headless Edge as `CHROME`. Every run went through `q`. `L/` means
`C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-hold-band-songs-rows-fix_20261212-192237\tool-logs`.

The original cook wrote no REPORT. This file is that report, written in the fix round. It covers the cook's commits
(8c6a414 cases, 4d3a3d6 menu) and this round's fix commit 3e578c0.

## Commits

| Commit | What |
|---|---|
| 8c6a414 | (cook) `scripts/check-hold-band-songs.ts` plus the one `package.json` line. Cases only, red by name. |
| 4d3a3d6 | (cook) The hold menu on Band Songs rows (`src/band-library.tsx`) and the new reusable `src/setlist-picker.tsx`. |
| 3e578c0 | (fix round) `SetlistPicker` owns its outcome words: `onDone(said)` gets "Added X to Y." or "X is already in Y." (the caller in `src/band-library.tsx` just shows them). Three new cases in `check:hold-band-songs`. |
| 1a95566 | (fix round) This REPORT and `EDGE-CASES-row.md`. `FIX-PROOF.txt` was committed later, in 5971b8b. |

## Failing items from the light verify

| Item | Answer |
|---|---|
| P2-1 CLASS=other (test gap, empty state and built-in setlists) | FIXED in 3e578c0, proved by `check:hold-band-songs`. "a phone with no setlists of its own lists the built-in setlists, and a built-in one takes the band song" names both built-in setlists (read from `data/library.json`) as the picker's choices and adds Porch Light to the last one by reference. "only saved links on the phone: the picker says none can change; Cancel adds nothing" asserts the `.setlist-picker-none` words. With that line deleted from `src/setlist-picker.tsx`, the case is red: `FAIL only saved links on the phone: ...: the empty words` (L/20261212-193214-17862-mutant-none.log). The old check has no reference to that line (`git show 4d3a3d6:scripts/check-hold-band-songs.ts \| grep -c setlist-picker-none` prints 0). |
| P2-2 CLASS=paperwork (REPORT missing) | FIXED. This file opens with the HANDOFF, has the Rule flips table ("no re-pins") and ends with the evidence table. The red-then-green proof is now on record. The 8c6a414 check at base `src` gives 18 FAIL and 1 ok (L/20261212-200147-18856-redbefore-8c6a414.log). The check at 3e578c0 is green 3 runs out of 3. |
| P2-3 CLASS=paperwork (no EDGE-CASES row) | FIXED. `reports/hold-band-songs-rows/EDGE-CASES-row.md` holds EC-152, ready to paste: a setlist that gains the song after the picker opens. The verify's candidate branch also had a real bug (its P3 nit 1): the tap said "Added Sam Tune to Worship Set." and wrote nothing. The new case is red at 4d3a3d6 with exactly those words (L/20261212-194944-18341-final-red-head.log), and 3e578c0 fixes it. EC-151 was the highest id claimed (reports/check-edit-cleanup-cr). The jail does not let this session write `cooks/EDGE-CASES.md`, so the row waits to be pasted. |

## What the fix round found

- **The reviewer's first repro cannot reach the empty state.** If a phone's stored setlists are cleared, the built-in
  setlists come back (`src/storage.ts` `mergeSeed`), and `removeOwnSetlist` refuses to remove them. So the picker always
  has at least Worship Set and Biker church. The empty words show only when stored saved links take the built-in ids. The
  new case builds that stored shape. I kept the empty branch: it costs one line and covers a seed with no setlists.
- **"Already in it" at tap time.** The picker re-reads storage on each tap (that part was right) and wrote nothing. But it
  called `onAdded`, and the caller always said "Added". Now the picker composes the words, so the reuse in My Songs gets
  the same words and cannot get this wrong. That is the structural step for "make this bug impossible". The second P3 nit
  (`stopNotYours` is unreachable in production) is unchanged: it is defensive, and the brief says to touch nothing else.
- **One full run went red mid-way, then was green 6 times in a row.** In the first full run at the fix
  (L/20261212-193621-18038-check-fix.log), the third new case and the 6 cases after it all timed out on "Sam Tune on
  the band's Songs". It did not happen again in 6 full runs (debug3, debug4, debug5, final-green-1 to 3). The likely
  cause was my first reload helper. It reloaded on the band's own hash, and `openBand` only navigates when the hash
  differs. So a band load that failed at boot stayed failed for every later case. The helper now reloads on `#/songs`.
  I captured no page text in the failing run, so this cause is inferred, not measured.

## Rule flips

| Check | Line | Change |
|---|---|---|
| none | none | No re-pins. No existing check file or fixture was edited. Only `scripts/check-hold-band-songs.ts` (this cook's own check) grew three cases and a reload helper. |

## Not run (by the fix brief)

The fix brief allows only `npm run build` and the named check, with no full suite or `npm run verify`. So I did not
rerun `check:band-library` or `check:list-rows`. Deep verify passed all 149 checks at 4d3a3d6. The 3e578c0 change to
`src/band-library.tsx` is the picker's callback only (`onAdded` became `onDone`, 2 lines). `check:hold-band-songs`
exercises that callback through the Added and already-in-it notices. The merge gate's full suite is the regression proof.

## Evidence

| Objective | Proof | Run (`q` exit line) | Result | Log |
|---|---|---|---|---|
| red before (cook's cases at base `src`) | check:hold-band-songs at 8c6a414 | `q: [redbefore-8c6a414] exit=1` | 18 FAIL, 1 ok ("no page errors") | L/20261212-200147-18856-redbefore-8c6a414.log |
| new cases red at the failed head | check:hold-band-songs, `HOLD_ONLY` the 3 new cases, 4d3a3d6 `src` | `q: [final-red-head] exit=1` | built-in ok, empty ok, already-in FAIL: said "Added Sam Tune to Worship Set." | L/20261212-194944-18341-final-red-head.log |
| empty-state case can fail | the same cases with the `.setlist-picker-none` line deleted | `q: [mutant-none] exit=1` | FAIL "the empty words" | L/20261212-193214-17862-mutant-none.log |
| build | `npm run build` at 3e578c0 | `q: [build-commit] exit=0` | built | L/20261212-200000-18780-build-commit.log |
| hold opens menu | check:hold-band-songs "hold opens the band song menu" | `q: [final-green-1] exit=0` | ok | L/20261212-195123-18429-final-green-1.log |
| owner only | "admin sees no Stop sharing" | same run | ok | same |
| add by reference | "setlist holds the band song" plus "a phone with no setlists of its own lists the built-in setlists, and a built-in one takes the band song" | same run | ok | same |
| picker empty state (P2-1) | "only saved links on the phone: the picker says none can change; Cancel adds nothing" | same run | ok | same |
| already in it (P2-3, EC-152) | "a setlist that took the song after the picker opened says already in it and adds nothing" | same run | ok | same |
| green 3 runs | full check:hold-band-songs, 3 runs | `q: [final-green-1] exit=0`, `q: [final-green-2] exit=0`, `q: [final-green-3] exit=0` | 22 ok, 0 FAIL, "all passed", each run | L/20261212-195123-18429-final-green-1.log, L/20261212-195356-18508-final-green-2.log, L/20261212-195649-18634-final-green-3.log |
| no regressions | check:band-library, check:list-rows exit 0 | not rerun (fix brief) | Deep verify passed all 149 at 4d3a3d6 | see "Not run" |
| deep: 401 case green at the PR head | `HOLD_ONLY="signed out"` check:hold-band-songs, 5971b8b `src` | `q: [new-case-head] exit=0` | ok | L2/20261212-204949-20048-new-case-head.log |
| deep: old check misses the 401 mutant | 5971b8b check, `HOLD_ONLY="Stop sharing"`, line 226 returns `HOLD.stopOther` | `q: [mutant-401-old-check] exit=0` | 6 ok, all passed (the gap) | L2/20261212-205215-20140-mutant-401-old-check.log |
| deep: new case catches the 401 mutant | the new case, same mutant | `q: [mutant-401-new-check] exit=1` | FAIL: timed out waiting for "You're signed out. Sign in and try again." | L2/20261212-205056-20081-mutant-401-new-check.log |
| deep: full check green, 2 runs | full check:hold-band-songs, mutant reverted | `q: [full-green-1] exit=0`, `q: [full-green-2] exit=0` | 23 ok, 0 FAIL, "all passed" | L2/20261212-205314-20207-full-green-1.log, L2/20261212-205611-20337-full-green-2.log |
