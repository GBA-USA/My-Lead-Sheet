## HANDOFF
GOAL: Plan a gig has a Setlist step. The admin picks a setlist already shared with the band, picks one of their own (it is shared first), or creates a new setlist that is saved under Setlists.
DECIDED: Opus high (gig plan path; the builder area failed a free gate twice on Dec 8). After share-follow. Holds the old S1 gig-setlist-pick.
REJECTED: a band-only setlist; a second share function (call share-sync); a change to /api/bands/gig/plan; gradients, glows, neon, glass.
Ruled out: removal of the Bands > Setlists tab (cook 9); edits to src/storage.ts.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/plan-gig.tsx:48-160; src/band-page.tsx:207-214, :379; src/gig-plan.tsx:66-69; src/setlist-builder.tsx:364; worker/room-gig.ts:257-258.
NEEDS TERRY: none
Decisions locked (planning grill): one kind of setlist; a gig points at a setlist, never copies it; a new setlist is stored under Setlists.
Context budget: 200K

# import-setlist: Plan a gig opens a Setlist step

Branch `cook/import-setlist`, base `origin/mls-int-20261113` = 5bf0092. Two sessions: s0 wrote the new cases (commit
c08be21, red by name), s1 (this one) wrote the feature and made them green. Never pushed.

## What changed

- `src/gig-setlist-pick.tsx` (new). The step: `<section class="gig-setlist-pick">` headed "Setlist", with groups
  "Shared with this band" (every band setlist), "Mine" (this account's own setlists not yet in the band) and
  "Create a new setlist" ("+ New setlist"). A group with no rows is hidden; Create always shows.
  - `setlistGroups` (pure, exported) builds the two lists by ids only: band rows deduped by `setlistId`; Mine leaves out
    built-in samples (`isBuiltInSetlist`), a friend's saved link (`isSavedLink`), a setlist another account left on the
    phone (`leftByOthers`, the same read share-sync uses) and a setlist this account already shared into this band
    (a band row with `sharedBy === me && localId === id`), deduped by id.
  - Own library through `useStored(loadLibrary)` (src/hooks.ts), so a builder save shows in Mine at once.
  - Mine pick: picked row gets `aria-current`, then one question "Share <name> with <band> as:" with Private / Public
    (`CHOICES` from band-library). A tap shares through share-sync's `requestFollow(me, { setlistId, bandId, choice })`,
    the builder's own share (no second share function). A ref guard set before the first await makes a double tap one
    request. On success the band library is read fresh and the gig points at the band row the share made. On failure
    the step stays open with the builder's plain words in `role=alert`, no plan request, and Public can be tapped again.
    A setlist `shareBlock` refuses shows `BLOCKED_WORDS` instead of the question.
  - Create: "+ New setlist" opens the setlist builder through `lazySheet` (as Setlists does, so the main script keeps
    its size). The builder's Save stores it under Setlists (`addOwnSetlist`); `onCreated` makes it the pick while the
    builder is still open; closing the builder asks Private or Public for it.
- `src/plan-gig.tsx`. For an admin, no `?setlist=` or a setlist the band no longer has renders the step (with "That
  setlist isn't in the band any more. Pick another." for a gone one). With no band setlist the old line "Share a
  setlist first." and "Go to Setlists" stay under the step. A pick updates the loaded library, rewrites this gig's kept
  draft to name the pick (typed fields kept) and replaces the route with `?setlist=<pick>`. The non-admin stop is
  unchanged and comes first, so a member never sees the step.
- `src/band-page.tsx`. `planFromTop` always opens the plan route (`planFrom(setlistId ?? null)`); the jump to Setlists
  with "Pick a setlist below, then tap Plan a gig." is gone, since the step does the picking.
- `src/gig-plan.tsx`: no change needed.
- `scripts/check-import-setlist.ts` (new, 13 cases), `scripts/check-ux-plan-gig-route.ts` (one new case, no existing
  case touched), `package.json` (one line, `check:import-setlist`).

## Order of work

1. s0, c08be21: the new cases only. Red on the old source: exit 1, 11 FAIL of 13 (the non-admin case and "no page
   errors" pass on the old source; they are guards). Log: `tool-logs/20261210-143656-310-red-import-setlist.log`.
2. s1: the feature. First run (`20261210-144341-376-import1.log`): 2 FAIL and a hang, all three in the check itself,
   fixed in the check, no assert loosened:
   - "own setlist is shared, then planned: with Sam's songs in Sam's order" read `['', '', '']`. The test players'
     `call()` sends no `X-Song-Shape: chordpro` header (only the phone's `api()` does, src/sign-in-methods.ts:43), so
     the Worker answers with the old song object and `song.chordpro` is undefined. The check's `songTitle` now reads
     either reply shape; the assert still wants the exact three titles in Sam's order, in the band row and in the pack.
   - "Plan again with a gone setlist": the page hung on a "Leave site?" prompt. The typed plan warns on unload
     (src/gig-plan.tsx:130-137) and the check's `location.reload()` waited on it for ever (probed live: the page's
     main thread answered neither `Runtime.evaluate` nor `Debugger.pause`). The check now takes the `beforeunload`
     listeners off first, the same way check:unsaved-edit-guard's `stopAsking` does (scripts/check-unsaved-edit-guard.ts:399-403).
   - Seeded loop, run 272: Mine missed id 903. That one was the app: `setlistGroups` deduped before filtering, so a
     friend's link copy of an id hid an eligible own copy of the same id. Fixed in src (filter, then dedupe).
3. Second run (`20261210-145640-241-import2.log`): 12 of 13; the seeded loop's own coverage guard said the
   "shared by me" shape came up 13 times in 600 runs (it wants over 20). The LCG returned `state % n`, whose low bits
   repeat with a short period, so `next(2)` and `next(4)` moved together. It now takes the high bits
   (`(state >>> 16) % n`); the threshold (> 20 of each shape) and the 600 runs are unchanged.
4. Lint fixes in the new files (a row helper became the `PickRow` component for `react-hooks/refs`; `any`, an unused
   `_id`, `prefer-const` in the check), Prettier on the two new files, then three green runs.

## Checks (exit codes as printed by q)

| Check | Result | Log (tool-logs/) |
|---|---|---|
| tsc --noEmit | exit=0 | 20261210-145754-914-tsc3.log |
| npm run build | exit=0; main script 248.70 kB gzipped (check:song-import perf 1 cap: 242.3 + 15 = 257.3 KB) | 20261210-145812-846-build3.log |
| check:import-setlist (before the words fix below) | exit=0 x3, 13 ok each | 20261210-145823-974-green1.log, 20261210-145902-1106-green2.log, 20261210-145937-1210-green3.log |
| check:ux-plan-gig-route (first) | exit=1: old case "with no band setlist the screen says Share a setlist first." The empty-band line read "Share a setlist first, or make one above."; the words were fixed in src to "No setlist in this band yet. Share a setlist first." The check was not touched. | 20261210-150016-653-ux-plan-gig-route.log |
| npm run build (final) | exit=0 | 20261210-150542-770-build4.log |
| check:ux-plan-gig-route (final) | exit=0, 13 ok (12 old cases + the new one) | 20261210-150550-798-ux-plan-gig-route2.log |
| check:import-setlist final run 1 | exit=0, 13 ok | 20261210-150625-1159-final-import1.log |
| check:import-setlist final run 2 | exit=0, 13 ok | 20261210-150658-1200-final-import2.log |
| check:import-setlist final run 3 | exit=0, 13 ok | 20261210-150731-1242-final-import3.log |
| check:gig-plan (final) | exit=0 | 20261210-150805-1282-final-gig-plan.log |
| check:setlist-builder (final) | exit=0 | 20261210-150827-1320-final-setlist-builder.log |
| check:mirror (final) | exit=0 | 20261210-151042-1400-final-mirror.log |

All logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_import-setlist_20261210-143009/tool-logs`. The full
`npm run verify` was not run (laptop cook; CLAUDE.md: CI Deep verify on Linux is the gate). check:e2e-walks was not
run; see QUESTIONS 1.

## Lint

package.json has no `lint` script. `lint:report` is watch-only and always exits 0 (scripts/lint-report.mjs:1-7).
New files: `npx eslint src/gig-setlist-pick.tsx scripts/check-import-setlist.ts` prints nothing, Prettier says both
match. One `react-refresh/only-export-components` warning is disabled on `setlistGroups` with its reason: the check
bundles that export from this file by name. Edited files, base 5bf0092 against head (`eslint`, same config):

| File | base | head |
|---|---|---|
| src/plan-gig.tsx | 1 error | 1 error (same `set-state-in-effect` at the load effect) |
| src/band-page.tsx | 2 errors, 5 warnings | 2 errors, 5 warnings |
| scripts/check-ux-plan-gig-route.ts | 2 errors | 2 errors (file header `any`, `_id`) |

Prettier already differs on those three files and package.json at base; they were not reformatted, so the diff stays
small.

## Cook lessons, proved

- weakened-check: no existing case changed. check-ux-plan-gig-route.ts got one new case only (`git diff 5bf0092 --
  scripts/check-ux-plan-gig-route.ts` is 18 added lines, 0 removed). The s1 edits to check-import-setlist.ts (an owned
  file, cases first written in c08be21) are listed in Order of work; none loosens an assert.
- stale-ui: "own setlist is shared, then planned" opens the band's Setlists tab after the share and finds Porch set
  with no reload, then reopens the step and finds it once, in the band group, not in Mine. Mine itself reads the one
  store (`useStored`), and "new setlist shows on the Setlists tab" asserts Harbor set is in Mine and picked while the
  builder is still open.
- hit-target: the sweep at 360/390/768/1024/1280, light and dark, asserts every step button is a named 44 px box that
  fits and reads at 4.5:1 (rows carry `min-height: var(--touch)`, 48 px).
- state-machine: double tap on Public sends one share; a failed share then Public again goes on; Cancel plans
  nothing; the empty-name builder closes with nothing picked; a kept plan whose setlist went opens the step with its
  typed name kept and the same gig id.
- data-shape: the check stores Sam's own setlists in the older `songIds`-only shape and asserts they load and share in
  order; the seeded loop feeds band rows with `localId` null and missing (rows from before share-follow).

## Decisions

- Mine leaves out the built-in sample setlists (Worship Set, Biker church). They cannot be deleted, so with them
  "no setlists shows only Create" could never happen.
- The ask uses the band-library's Private / Public words (`CHOICES`), one tap shares; no extra Share button, since the
  step's only job is the pick.
- `leftSetlistIds` in gig-setlist-pick.tsx reads the same three storage calls as share-sync's private `foreignNow`
  (src/share-sync.ts:387-391); share-sync is not an owned file, so it could not be exported from its home. Worth
  moving to one home in a later cook.
- The builder's waiting/failed stand-in is a small local component: library-lists.tsx's `BuilderNote` is not exported
  and library-lists.tsx is not owned.
- pstack:poteto-mode: the Skill tool refuses it (`disable-model-invocation`, user-invoke only), in s0 and again in s1.
  The brief was worked without it.

## QUESTIONS

1. `check:e2e-walks` (unnamed, not owned) at scripts/check-e2e-walks.ts:419-421 asserts Gigs > Plan a gig jumps to
   Setlists with "Pick a setlist below, then tap Plan a gig." The brief's step replaces that jump, so this assert goes
   red by design. Not edited (lesson: weakened-check). It needs re-pinning to the step by its owner.
   Measured on 675cb36: `q -l e2e-walks -- npm run check:e2e-walks` exit=1, and the only FAIL lines are
   "walk 5 band @ Fold 7 folded 344x882: the band page is on setlists" and the same at "Fold 7 unfolded 884x1104"
   (the `onBandAt("setlists")` wait at :420). Log: tool-logs/20261210-151443-1419-e2e-walks.log. It is not one of the
   brief's named checks (check:import-setlist, check:gig-plan, check:setlist-builder, check:mirror; plus the owned
   check:ux-plan-gig-route), so it is not a pass condition here.
   Fix 2 (CI at 17ffcb6): check:ux-band-page:195-196 is the same kind. It wants the next-gig card's Plan gig to land
   on Setlists; the step case (check-import-setlist.ts:419-423) wants the card to open the step. Both need re-pinning
   by their owner to "Plan a gig opens the Setlist step". Until then CI Deep verify stays red on these two only.
   Measured both ways (base 5bf0092's src/band-page.tsx, i.e. the old Setlists jump, swapped in, then restored with
   `git checkout`): check:ux-band-page exit=0 (20261210-164306-396-both-ux-band-page.log) while check:import-setlist
   exit=1, with "Plan a gig opens the Setlist step" and 12 more cases FAIL, landing on `#/band/<id>?s=setlists`
   (20261210-164402-427-both-import-setlist.log). At head: check:import-setlist exit=0 and check:ux-band-page exit=1
   at :196 (p2 runs). So no src change satisfies both; only the owner's re-pin of e2e-walks:419-421 and
   ux-band-page:195-196 clears CI. These two checks are not in the brief's named checks or evidence rows.
2. worker/room-gig.ts:257-263 copies the setlist's song order into the gig (`song_ids` on the gig row). The planning
   grill says "a gig points at a setlist, never copies it", but the brief rules out changing /api/bands/gig/plan. The
   phone side points at the band setlist by id; the server copy is unchanged. The HANDOFF's REJECTED line names "a
   change to /api/bands/gig/plan", so this is a question for the planner, not a pass condition of this cook.
3. CLAUDE.md lists no conflict with the Nov 13 plan for this feature; none seen.
4. (s2) check:mirror case 1, scripts/check-mirror.ts:299, wants each tab's band clock within 8 ms of the leader's.
   On this laptop it fails now and then with the cook's diff in or out: base src failed 3 of 4 runs, head src 4 of 6
   (readings of 9.20 to 42.09 ms against the 8 ms bound). Every pass, on either side, read under 2 ms. Load is a guess, not a measured cause: CPU
   was only sampled between runs (80% before the first interleave round, 9% after the third, 9-14% around the q2
   pair), and base failed at 16.81 ms in that 9-14% pair. The runner's T5 was this assert (16.53 ms), not a Chrome
   launch failure. The check is not owned and was not edited. Its owner may want to look at the 8 ms bound on Windows
   Edge; see "Retry s2".

## Self-check fix pass 1 (P2 state-machine, src/gig-setlist-pick.tsx:207)

Goal: every error branch of the Setlist step has a case, and a share that landed is never sent again when only the
read after it failed.

Finding: check:import-setlist covered only a 503 share. Untested: (a) `shareBlock`, (b) the offline / signed-out /
switched share words, (c) the `catch` after the share. In (c) the share has landed, then the step's fresh
`/api/bands/library` read fails. The step said "Can't reach the server" though the band had the setlist, a 401
read gave the offline words, Mine still offered the row (the `library` prop predates the share), and Public ran
`requestFollow` again.

Fix (src/gig-setlist-pick.tsx only):
- Data shape first: `landed`, the own setlist ids this step has shared into the band. A landed setlist's question shows
  "<name> is shared with <band>." and one "Try again" (same 44 px `band-library-choice` box), not Private / Public, so
  a retry, or the stale Mine row tapped again, only reads the band library. It never runs a second share.
- `openShared` is the one read: a 401 shows "Sign in again to plan from it.", any other failure "The band's setlists
  didn't load. Check your connection and tap Try again." `run` holds the one-at-a-time guard for both share and read.
- Escape leaves the question, as Cancel does (P3 nit at :259). The handler does nothing outside the question, so the
  builder's own Escape is unchanged.

New cases in scripts/check-import-setlist.ts (an owned file, no existing assert changed; the stub gained
`__shareFails`, `__armRead` and a follow-run count, and the two lines it replaced are the stub's own setup):
1. "a setlist the band can't take says why and asks nothing": Mixed set (a Low Tides song) shows the exact BLOCKED words,
   only Cancel, sends nothing, and Escape closes the question.
2. "an offline or signed-out share says so and plans nothing": exact offline words, then exact "Sign in again to share.",
   no plan request, no band row; once the server answers, Public plans with one band row.
3. and 4. "a share that lands, then its read fails (offline | signed-out) ...": the stub refuses only the step's own read
   (a follow reads `/api/bands` and then one library per band, and those pass). Asserts the share landed (one band row),
   the right words for each failure, "<name> is shared with The Blue Notes.", Try again with no Private / Public (also after
   Cancel and a second tap on the stale Mine row), a named 44 px Try again, then Try again plans the gig with one
   share-setlist request in all, no second follow run, one band row, and the route names that row.

`switched` is not driven in Chrome: an account switch passes through signed out, which unmounts the step. requestFollow's
switched outcome is pinned in check:share-follow (:570). The step maps it with the same table as offline and signed-out,
which M1 below proves is tested.

Proof: `node reports/import-setlist/proof/mutate.mjs RED M1 M2 M3 M4 M5` swaps in the pre-fix file (RED, a7f586b) or
one mutant, rebuilds, runs the check, and puts the file back. Results are in the evidence rows below.

Not done, with reasons:
- P3 plan-gig.tsx:163 (`opening` is computed before the pick): the old flow did the same, and the finding calls it no
  regression. Left alone so this pass stays inside the one finding.
- P3 check:e2e-walks: still QUESTIONS 1. Not edited, per the weakened-check lesson.

Cook lessons in this pass: weakened-check (no case removed or loosened; `git diff a7f586b -- scripts/check-import-setlist.ts`
removes only the two stub setup lines it widens). State-machine (the bad transitions are now cases: share fails, share lands
then the read fails, retry, Cancel and tap the stale row again, double tap still one request). Stale-ui (the stale Mine row
leads to Try again, never a second share). Hit-target (Try again is a named 44 px box, asserted). Data-shape (Mixed set is
stored with `refs`, the shape the phone writes for a band song, and loads).

## Fix 2 (CI Deep verify failed at 17ffcb6: check:gig-plan-record, check:e2e-walks, check:ux-band-page)

pstack:poteto-mode: refused again by the Skill tool (`disable-model-invocation`); worked without it.

CI FAIL lines (run 48643164467, artifacts logs-shard-1/2/6):
- gig-plan-record: "Send to band with a session for another account ...: back as Sam, the draft is still there
  '' !== 'Stale night'", then "at 344, 390, 820, 884 and 1280 ...: timed out waiting for the Plan gig form".
- e2e-walks: "walk 5 band @ Fold 7 folded 344x882: the band page is on setlists" (and unfolded 884x1104).
- ux-band-page: "no planned gig shows No gig planned and Plan gig for the admin only: timed out waiting for Plan gig
  leading to the band's setlists".

### check:gig-plan-record: fixed (src/plan-gig.tsx)

Cause: after a reload, `useAccount` names the account this phone last saw (src/account.tsx:82) until /api/me answers,
and `usePreviewEntry` holds the screen only when there is no such mark. So PlanGigScreen mounts for the cached account,
reads /api/bands/open with the browser's real session, and builds its form from the cached account's drafts. In the
CI case the cached account was Dana, so Sam saw a blank form ('' !== 'Stale night'); Sam's draft was still stored, so
the next case's new gig opened the "Keep editing your draft?" offer instead of the form (the second FAIL). The other
direction leaks: with Terry's session, the form showed Sam's typed plan, and Send would send it as Terry. Base
5bf0092 has the same order; CI hit it on this branch. Here it passed 4 of 4 untouched runs (gpr-head, gpr-rerun1-3),
so a case that holds /api/me is the repro.

Test first (owned scripts/check-import-setlist.ts, one new case, no existing line changed):
"a reload after another account signed in on this browser plans as that account, never with the cached account's
draft". Sam types "Cached night", the browser gets Terry's session, and every /api/me after the reload answers 3 s
late. The case samples Gig name every 100 ms: under Terry it must never read "Cached night" and must end blank; back
under Sam it must only ever read "Cached night"; no gig is sent. Reloads take the beforeunload listeners off first,
as the existing "Plan again with a gone setlist" case does (two first tries hung on the "Leave site?" prompt; their
processes were stopped by PID tree).

RED at the unfixed src: exit=1, the only FAIL is the new case, "with Terry signed in, Sam's draft never shows (Gig name
seen: ["Cached night",""])" (tool-logs/20261210-162912-1745-fix2-red3.log).

Fix (src/plan-gig.tsx load effect): the screen also asks /api/me and builds nothing (stays on Loading) when the
signed-in account is not `me`; the app then opens it again for the right account (PlanGigScreen is keyed by owner).
No answer (offline) keeps `me`, so the offline Try again path is unchanged.

GREEN: build exit=0 (20261210-163018-1588-fix2-build.log); check:import-setlist exit=0, 18 ok
(20261210-163027-1618-fix2-green1.log). (s1 wrote "20 ok" here and in the runs table; `grep -c '^ok'` on these logs
reads 18, one per case, so s2 corrected the count.) More runs are in the Evidence table.

### check:e2e-walks and check:ux-band-page: not fixable in product code (QUESTIONS 1)

Both pin the jump this brief removes. e2e-walks:419-421 wants Gigs > Plan a gig to land on Setlists with "Pick a
setlist below, then tap Plan a gig."; ux-band-page:195-196 wants the next-gig card's Plan gig to land on Setlists. The
brief's first evidence row, check:import-setlist "Plan a gig opens the Setlist step" (written first, c08be21, lines
404-423), asserts the opposite for both buttons: the route opens with no setlist and shows the step, and "the card's
Plan gig opens the same step". Any src change that turns either check green turns that evidence row red. Neither
check is owned, and the weakened-check lesson forbids editing them, so they stay red here until their owner re-pins
them to the step. This is the "cannot fix with a small focused change" stop the retry brief allows.

VERIFY.md: the judge's verdict on 17ffcb6 (PASS) was left modified in the worktree. It is not a brief file, so it
was copied to %TEMP%\import-setlist-VERIFY-17ffcb6.md and restored to HEAD, so the commit carries only owned files.

## Retry s2 (runner T5: VERIFY_FAIL check:mirror exit 1 at 86e11d7)

pstack:poteto-mode: refused again by the Skill tool (`disable-model-invocation`); worked without it.

What the runner saw (run folder `My-Lead-Sheet_import-setlist_20261210-160208`, `verify-check_mirror.out`): 42 ok and
1 FAIL, `1. Next lands at one at within 1 ms in the log on three tabs`, AssertionError "each tab's band clock is within
8 ms of the leader's (16.53 ms)" at scripts/check-mirror.ts:299. `verify-check_mirror.err` is empty.

This differs from the CoS note. The note says check:mirror fails here because it spawns `/usr/bin/google-chrome`. It did
not: Edge started (CHROME is set to msedge.exe in the runner's shell, scripts/chrome.ts:10), 42 cases passed, and the
one FAIL is a clock-sync measure. That assert compares three Edge tabs' band clocks at the flip after the leader's Next;
16.53 ms is about one 60 Hz frame. Case 1 drives the live-session clock (count-in, goTo) through the test hook `tap`
on three tabs. It never opens the band page, Plan a gig or the Setlist step (the only band-page hash in the check is a
later case, :1134). The 10-file diff touches none of the live-session or clock code.

Other runner facts: the runner's checks ran one after another (verify-*.out mtimes 16:48:56 build, 16:50:01
import-setlist, 16:50:27 ux-plan-gig-route, 16:50:49 gig-plan, 16:53:03 setlist-builder, 16:55:07 mirror), so they did
not overlap each other; other cooks may have loaded the laptop. The earlier runner round (`..._143009`, head 675cb36)
read check:mirror 43 ok, 0 FAIL, and s1's own runs read exit=0 twice (final-mirror, p2-mirror).

No product or check change this round: the failure is not in this cook's code, and check-mirror.ts is not owned
(weakened-check lesson: not edited, not loosened). CLAUDE.md repeat mistake 5: a plain rerun of head did not tell a
flake from a regression (the s2 rerun failed the same way). The base-vs-head interleave below is what told them apart:
base src fails the same assert about as often as head src.

Corrections to s1's paperwork: check:import-setlist prints 18 ok lines (17 `check(` cases plus "no page errors"),
not 20 (`grep -c '^ok'` on p2-import-setlist and the runner's verify-check_import-setlist.out both read 18).

FIX-PROOF.txt now reads CHECK=none with a WHY (precedent PR #192): this round has no code fix, and fix 2's
check:import-setlist already exits 0 at the failed head 86e11d7, so a before/after on it would read holds=False. Fix 2's
before/after stays in "Fix 2" below. EDGE-CASES-row.md adds EC-134 for this round (a timing assert that fails on base
too; tell flake from regression by interleaving base and head, not by one rerun).

s2 runs (Edge on Windows, the launcher's NODE_OPTIONS mute import, serial, run folder
`My-Lead-Sheet_import-setlist-s2_20261210-165631/tool-logs`; HEAD 86e11d7, src unchanged since):

| Run | Log | Exit |
|---|---|---|
| npm run build | 20261210-165724-52-s2-build.log | exit=0 |
| check:import-setlist | 20261210-165732-81-s2-import-setlist.log | exit=0, 18 ok |
| check:ux-plan-gig-route | 20261210-165833-112-s2-ux-plan-gig-route.log | exit=0 |
| check:gig-plan | 20261210-165900-161-s2-gig-plan.log | exit=0 |
| check:setlist-builder | 20261210-165924-211-s2-setlist-builder.log | exit=0 |
| check:mirror (CPU 80% sampled just before; 13 Edge from other sessions) | 20261210-170138-284-s2-mirror.log | exit=1, 42 ok, the same one FAIL as the runner (:299, 9.20 ms) |
| check:mirror (CPU 9% sampled just before) | 20261210-171702-1889-s2-quiet1-mirror.log | exit=0, 43 ok, 0 FAIL; clock error 0.00, 0.15, -1.87 ms |

The s2 mirror fail repeated the runner's, so base and head were run against each other in this folder
(`reports/import-setlist/proof/interleave.sh` for rounds 1-3 and `proof/interleave-q2.sh` for the q2 pair, copied
from the gitignored `.verify-logs/s2/`: each swaps in origin/mls-int-20261113's src/band-page.tsx and src/plan-gig.tsx,
runs check:mirror, restores both from HEAD; `git status` was clean after each loop). Every FAIL is the same assert,
:299 "each tab's band clock is within 8 ms of the leader's"; every run had all 42 other cases ok. CPU was sampled only
between runs, so the column "CPU sampled" says when, not what each run saw:

| Run (order) | CPU sampled | Base src (no Setlist step) | Head src |
|---|---|---|---|
| 1 | 80% before round 1 | exit=1, 29.64 ms (s2-ab-base1) | exit=1, 31.37 ms (s2-ab-head1) |
| 2 | not sampled | exit=1, 22.71 ms (s2-ab-base2) | exit=1, 37.63 ms (s2-ab-head2) |
| 3 | 9% after round 3 | exit=0, 43 ok; -0.10, 0.18, 1.28 ms (s2-ab-base3) | exit=1, 42.09 ms (s2-ab-head3) |
| q2 | 9-14% around the pair | exit=1, 16.81 ms (s2-ab-baseq2) | exit=0, 43 ok; -0.10, -0.17, 0.82 ms (s2-ab-headq2) |

Base passed 1 of 4 and head 2 of 6 (s2-mirror, head1-3, quiet1, headq2). On a pass both read under 2 ms. So the
assert fails intermittently on this laptop with the cook's diff in or out; a low CPU sample did not make it pass
(baseq2 failed at 9-14%), so load is a guess, not a shown cause. check:mirror at head exited 0 twice (quiet1,
headq2). This is a measurement, not a re-time: check-mirror.ts is untouched (`git diff
origin/mls-int-20261113...HEAD -- scripts/check-mirror.ts` is empty). QUESTIONS 4 asks its owner about the 8 ms bound
on Windows Edge.

## Runs

Fix 2 runs at 6c0017b (Edge on Windows, run folder tool-logs; serial):

| Run | Log | Exit |
|---|---|---|
| npm run build | 20261210-163243-1094-p2-build.log | exit=0 |
| check:import-setlist 1 | 20261210-163251-1129-p2-import-setlist.log | exit=0, 18 ok |
| check:import-setlist 2 | 20261210-163353-1174-p2-import-setlist.log | exit=0, 18 ok |
| check:ux-plan-gig-route | 20261210-163456-1219-p2-ux-plan-gig-route.log | exit=0 |
| check:gig-plan | 20261210-163525-1256-p2-gig-plan.log | exit=0 |
| check:setlist-builder | 20261210-163547-1291-p2-setlist-builder.log | exit=0 |
| check:mirror | 20261210-163802-1350-p2-mirror.log | exit=0 |
| check:gig-plan-record (the CI fail) | 20261210-164010-1405-p2-gig-plan-record.log | exit=0 |
| check:ux-band-page | 20261210-164102-1446-p2-ux-band-page.log | exit=1, only FAIL "... Plan gig leading to the band's setlists" (:196, QUESTIONS 1) |
| check:gig-plan-record at 17ffcb6 (before fix 2) | gpr-head + gpr-rerun1-3 (20261210-160322 .. 160731) | exit=0 x4: the CI race does not show here unforced |

Fix 1 runs (logs in the run folder's tool-logs; build 20261210-153856-1968-build.log exit=0):

| Run | Log | Exit | Result |
|---|---|---|---|
| RED (a7f586b file), M1, M3, M4 | 20261210-153238-64-mutate.log | each exit=1 | RED: 3 FAIL (blocked Escape, read fails offline, read fails signed-out). M1: offline share words. M3: Escape. M4: signed-out read words |
| M2, M5 | 20261210-153657-1033-mutate2.log | each exit=1 | M2: blocked words. M5: both read-fails cases (Private / Public shown again, so a retry would share twice) |
| green 1 | 20261210-153905-2000-import-green1.log | exit=0 | 17 ok, 0 FAIL |
| green 2 | 20261210-153950-2049-import-green2.log | exit=0 | 17 ok, 0 FAIL |

The first mutate run built M2 and M5 as written in the handoff and got build exit=2 each: the build type-checks, and those
mutants left `shareBlock` or `setLanded` unused. They were rewritten to keep each name in use (`shareBlock(...) && null`,
`setLanded((ids) => ids)`) and rerun alone. After both runs `git status` showed src/gig-setlist-pick.tsx unchanged.

## Fix round 3 (laptop verify of PR #214 FAILED at 8203fc8: GUARD runtime, P1, P2)

Goal: the Setlist step and the Plan gig screen always end in words and a control that can be tapped. A hung read must
not freeze the step, and a tab whose account changed must not sit on Loading.

pstack:poteto-mode was loaded through the Skill tool this round. Principles applied: Fix Root Causes (the read had no
limit, and the load had a branch that set no state, so each is fixed where it starts, not with a guard on the buttons),
Model the Domain (plan-gig's load is now one `Load` value), Laziness Protocol (`within` moved, not rewritten, and
plan-gig's untimed open reads stay as they were, P3 pre-existing).

Cases first. I added three cases to scripts/check-import-setlist.ts and ran them against 8203fc8's src before any
product edit:

- P1: "a share that lands, then its read never answers: the step stops waiting, and Try again and Cancel can be tapped".
  The fetch stub gets a third way to fail the step's own read, `hang` (a promise that never settles). A new own setlist,
  Hang set, is shared Public with the read held. The case asks for the didn't-load words, Try again and Cancel, every
  step button enabled, then Try again with the read released opens the form with one share request in all.
- P2: "a tab not reloaded after Terry, an admin / Mike, a member signed in on this browser: Plan a gig says so and
  offers Reload". Sam opens the band's Gigs section. The session cookie is set to Terry's, then Mike's, with no reload,
  and Sam taps Plan a gig. The case asks for STALE_TAB words, no step, no form, and exactly Reload and Back to the band,
  each 44 px. With Sam's cookie put back, Reload reloads and the step opens. The fix-2 case's cookie code moved into a
  shared `session()` helper, unchanged in what it does.

Red at 8203fc8's src: `q: [red-import-setlist] exit=1`, `check:import-setlist: 3 failed`, exactly the three new cases
("timed out waiting for the words once the held read is given up on", "timed out waiting for the other-account words"
x2); every other case ok (tool-logs/20261210-190459-8126-red-import-setlist.log).

The fix:

- src/within.ts (new, one home): `within(work, ms)` moved out of plan-gig.tsx unchanged. It could not live in
  gig-setlist-pick.tsx or plan-gig.tsx, because plan-gig imports the step and the step would import plan-gig back.
- src/gig-setlist-pick.tsx: `openShared` reads through `within(..., READ_TIMEOUT_MS)` (15 s, as Send). A timed-out read
  is an ApiError with status 0, so the existing catch gives "The band's setlists didn't load. Check your connection and
  tap Try again." and `run()` clears `sharing`. A late answer is dropped by the race, so it can't pick after the words.
- src/plan-gig.tsx: `loaded` is now `Load = null | "stale" | ready`. The load's answer always calls `setLoaded` with one
  of them; the old `: undefined` branch is gone. `stale` renders STALE_TAB with Reload (`location.reload()`) and Back to
  the band. The comment that said "the app opens it again for that account" now says only a reload does.

Green after the fix: `q: [build] exit=0`; `q: [green-import-setlist] exit=0`, `check:import-setlist passed`, all three
new cases ok (tool-logs/20261210-190946-8187-green-import-setlist.log); `q: [green2-import-setlist] exit=0`, `check:import-setlist passed` (tool-logs/20261210-191553-8374-green2-import-setlist.log). The checks the findings name for
the plan screen: `q: [gig-plan-record] exit=0` (13 ok, includes "Send to band with a session for another account shows
a message next to the button, not nothing"), `q: [ux-plan-gig-route] exit=0` (13 ok). Nothing else was run (fix-round
rule: the full suite runs at the merge gate).

Lint: `npx eslint` on the four changed files reports one error, react-hooks/set-state-in-effect on `setProblem(null)`
in plan-gig's load effect. It is pre-existing: the same line errors at 8203fc8 (line 75,
tool-logs/20261210-191441-8310-eslint-head.log) and is in base 5bf0092 (line 68). Not changed here.

Make this bug impossible: structure. `within` has one home, so the next read guard imports it rather than skipping it.
The load is one value set on every answer, so "build nothing" can't be written. The check: CHECK=check:import-setlist
(FIX-PROOF.txt), red at 8203fc8, green now.

Paperwork: EC-136 (a read behind a busy flag needs its own limit) and EC-137 (an account guard must show words and
Reload, not Loading) are added to reports/import-setlist/EDGE-CASES-row.md. EC-135 was already claimed.

### Exact failing items

- GUARD runtime: FAIL. FIXED in the fix-round-3 commit (parent 8203fc8). [Corrected in "Deep fix" below: this claim was
  wrong. Fix 2 had also added the untimed /api/me read in plan-gig's open load.] The only untimed call this diff added,
  `openShared`'s read, now has a 15 s limit and an error path (the didn't-load words and Try again). No retry loop or
  effect loop was added: Try again is one tap, one read. Proof: check:import-setlist "a share that lands, then its read
  never answers ..." FAIL at 8203fc8, ok after.
- P1 | CLASS=state-machine | src/gig-setlist-pick.tsx:219. FIXED in the fix-round-3 commit. `within` moved to
  src/within.ts and wraps the read. Proof: the same case. It asserts that no step button is disabled once the words show.
- P2 | CLASS=stale-ui | src/plan-gig.tsx:85. FIXED in the fix-round-3 commit. `signedIn !== me` sets `"stale"`, which
  shows STALE_TAB with Reload. Proof: check:import-setlist "a tab not reloaded after Terry, an admin ..." and "... Mike,
  a member ...", FAIL at 8203fc8, ok after.

### Cook lessons, this round

- runtime: the new read has a timeout and an error path (above). The plan screen's two open reads and /api/me stay
  untimed, as the reviewer's P3 PRE-EXISTING note says; that is not this round's finding.
- stale-ui: the P2 case is the two-screen case: one session (the second tab's sign-in, as a cookie switch) and the first
  tab's Plan a gig, with no reload.
- hit-target: Reload and Back to the band are asserted as 44 px boxes with names; the P1 case keeps the existing
  Try again box check in the offline/signed-out cases.
- weakened-check: no assert was removed or loosened. The fix-2 case's cookie code moved into `session()` and
  `sessionOf()`; its asserts are word for word the same.
- state-machine: P1 is the transition "share landed, read never answers"; P2 is "account changed between launch and
  open".

## Deep fix (laptop verify of PR #214 FAILED at a32b080: GUARD runtime, P1 src/plan-gig.tsx:79)

Goal: no screen on the routes this PR touches stays on "Loading…" for good when a read never answers. Each read gives
up after 15 s and the screen shows the offline words with a way on. Class fix, not the instance (CoS note).

Commits (parent a32b080, not pushed):
- bf8b320 check:import-setlist: six new cases, additive only. Red at a32b080's src.
- 0ba152a the fix (src/within.ts, src/bands-sheet.tsx, src/plan-gig.tsx, src/band-page.tsx, src/gig-setlist-pick.tsx).
- 4d81390 paperwork (this section, FIX-PROOF.txt, EC-138, EC-139).
- 8812c2e check:import-setlist: two more cases, additive only (band page /api/bands/library held; Get ready's
  /api/bands/gig/pack held). Red at 4d81390.
- 46786d6 the second fix (src/band-page.tsx, src/bands-sheet.tsx): Songs and Setlists show the offline view and Try
  again when the library read failed; Get ready's pack read runs inside `within`; `message()` maps `timed-out` to
  the offline words.
- the paperwork commit after it (table corrections, EC-140, FIX-PROOF.txt).

### Root cause

`api()` (src/sign-in-methods.ts) has no time limit, and every screen on these routes renders "Loading…" until its read
settles. Three fix rounds each wrapped the one read a reviewer found. The class is "any untimed read that gates a
screen", so this round puts every read on the touched routes behind `within(..., READ_TIMEOUT_MS)`. It also makes the
one error that `within` throws (`timed-out`) count as `unreachable`, so it lands on the existing offline path, which
already has words and Try again (plan screen) or the cached offline view (band page). A second review of the
band page found the limit was not enough there: BandLibraryTab renders "Loading…" while `library` is null, and
Get ready's pack read held `run()`'s busy flag. 46786d6 gives both a failed state with words and a control (EC-140).

### Exact failing items

- GUARD runtime: FAIL. FIXED in 0ba152a. Every read on band-page, plan-gig and gig-setlist-pick now has a 15 s limit and
  an error path (table below). No retry loop and no effect loop were added. Try again is one tap and one load. The
  band page's gig list was already refreshed by useGigRefresh; each refresh is now limited too. Proof: check:import-setlist,
  six new cases FAIL at a32b080 (red log), ok at 0ba152a (green log). Two more (band library, gig pack) FAIL at
  4d81390 (red2 log), ok at 46786d6 (green2 log), so all eight held-read cases pass at 46786d6.
- P1 | CLASS=state-machine | src/plan-gig.tsx:79. FIXED in 0ba152a. The whole open load (`Promise.all` of
  /api/bands/open, /api/bands/library, /api/me) runs inside `within(..., READ_TIMEOUT_MS)`. A timeout sets `problem`,
  and `unreachable` now matches `timed-out`, so the screen shows OFFLINE with Try again and Back to the band. A timed-out
  /api/me is not treated as `me`. That would guess "same account" and reopen the stale-tab leak, so it ends in the
  offline words instead. Proof: check:import-setlist "Plan a gig whose open read /api/me never answers ..." and the same
  case for /api/bands/open and /api/bands/library. Each asserts the held counter moved, no step, no form, buttons
  exactly [Try again, Back to the band] at 44 px or more and named, then Try again lands on the Setlist step. Red: all
  three showed "Plan gigLoading…" after 40 s. Green: ok.
- Fix round 3 P1 src/gig-setlist-pick.tsx:219: still FIXED. The read now uses the shared READ_TIMEOUT_MS (same 15 s).
  "a share that lands, then its read never answers ..." is ok in the green log.
- Fix round 3 P2 src/plan-gig.tsx:85: still FIXED. Both "a tab not reloaded after ..." cases are ok in the green log.
  The 15 s limit is well above the 3 s /api/me delay of "a reload after another account signed in ...", which is also ok.
- Correction: fix round 3's REPORT said `openShared`'s read was "the only untimed call this diff added". That was wrong.
  Fix 2 added the /api/me read in plan-gig's open load (`git diff 5bf0092 a32b080 -- src/plan-gig.tsx`). The sentence is
  kept above with a marker.

### Every api() call in band-page.tsx, plan-gig.tsx and gig-setlist-pick.tsx (from `grep -n "api(\|api<\|downloadPack(\|requestFollow(" src/{band-page,plan-gig,gig-setlist-pick}.tsx`)

| Call | Kind | Limit | On timeout |
| --- | --- | --- | --- |
| plan-gig.tsx open load: /api/bands/open + /api/bands/library + /api/me | read | `within` around the whole `Promise.all`, 15 s (0ba152a) | OFFLINE, Try again, Back to the band |
| plan-gig.tsx `failureOf` /api/me after a 4xx Send (PRE-EXISTING) | read | `within`, 15 s (0ba152a) | falls to `me`: the refusal's own words, Send enabled. Here the refusal already happened, so the plain words are right. |
| plan-gig.tsx /api/bands/gig/plan (Send) | write | `within`, SEND_TIMEOUT_MS 15 s (earlier round) | "Taking too long. Try again." |
| band-page.tsx `reloadLibrary` /api/bands/library | read | `within`, 15 s (0ba152a) | Songs and Setlists: the offline view (cached songs, OFFLINE) and Try again, which reads the library again (46786d6). Before 46786d6 this row said "cached offline view", which was wrong: BandLibraryTab rendered "Loading…" for good while `library` was null, and its own mount reload showed "Something went wrong" (red at 4d81390). Under Room's reload: run()'s failed(), now the OFFLINE words via `message()`, busy cleared. |
| band-page.tsx `loadGigs` /api/bands/gig/list (PRE-EXISTING) | read | `within`, 15 s (0ba152a) | Gigs shows OFFLINE instead of Loading |
| band-page.tsx /api/bands/open on view "band" (PRE-EXISTING) | read | `within`, 15 s (0ba152a) | header, tabs, OFFLINE (the offline view) |
| gig-setlist-pick.tsx `openShared` /api/bands/library | read | `within`, READ_TIMEOUT_MS (fix round 3, constant moved home in 0ba152a) | didn't-load words, Try again |
| gig-setlist-pick.tsx `requestFollow` (share-setlist) | write | share-sync's own run limit (src/share-sync.ts:403) | share words, Try again |
| band-page.tsx `downloadPack` under Get ready (PRE-EXISTING) | read: one api() JSON read of /api/bands/gig/pack plus IndexedDB writes (src/gig-pack.ts:117-124) | `within`, 15 s around the whole downloadPack (46786d6). Before it, a hung read held run()'s busy for good, so Get ready and Plan a gig stayed disabled (red at 4d81390). The earlier "large download, no fixed bound" WHY NOT was a guess and was wrong. | PACK_OFFLINE "Can't download now · try on Wi-Fi", busy cleared |
| band-page.tsx `downloadPack` auto fetch (planRevs effect) | read | WHY NOT: no busy flag and no screen waits on it (`() => {}`); a stalled one leaves the card as it was and Get ready still works. | n/a |
| band-page.tsx `change` (:219), leave (:307), reset-link (:457) | writes | WHY NOT: writes, PRE-EXISTING, outside the brief's read scope. A write timeout needs a lost-reply story (Send has one through its gig id), which these routes do not have yet. | n/a |

`unreachable` change is neutral for every other caller: `grep -rn '"timed-out"' src` finds src/within.ts:10 (the only
producer), plan-gig SEND_WORDS and the new `unreachable` test itself (bands-sheet.tsx:31). `within` is imported only by plan-gig, gig-setlist-pick and band-page, so no other screen can
see a `timed-out`. Callers of `unreachable` elsewhere (gig-view, guest-pass, guest-rooms, library-lists) never receive one.

Not swept: the band page's child components make their own api() calls (`grep -c 'api(\|api<'`: band-library 4,
band-settings 2, room 1, codes 2; band-setlist-view 0, gig-plan 0). WHY NOT: none is in this PR's diff
(`git diff 5bf0092 -- src` touches only band-page, plan-gig, gig-setlist-pick, within and bands-sheet), and
BandLibraryTab's 4 are writes under `run()` plus its mount `reload()`, which is band-page's own `reloadLibrary`
(limited above). The rest are PRE-EXISTING. A follow-up should apply EC-138 to them.

`message()` (bands-sheet.tsx) now maps every `unreachable` error, `timed-out` included, to the OFFLINE words instead
of "Something went wrong. Try again." (46786d6). Neutral elsewhere for the same reason as `unreachable`: only `within()`
throws `timed-out`, and plan-gig's `sendWords` matches `timed-out` in SEND_WORDS before it falls to `message()`.

After a timeout, an answer that lands later is dropped. `within()` has already rejected, so its result reaches no
`then`. The screen stays on its offline view until something reads again. Plan gig: Try again. Band page Songs and
Setlists: Try again (46786d6). Switching tabs does not re-read there, because BandLibraryTab is not mounted while
the library read has failed. Band page /api/bands/open: re-read only when the view changes back to "band" (leave the band and come
back). Gigs: re-read on their own through useGigRefresh.

The band page's open read and Gigs after a timeout show the header, tabs and the offline words, with no new Try again.
WHY NOT a new button there: this is today's offline behaviour for the page, the page is not trapped (tabs, Invite and
the app's own navigation work), and gigs re-read on their own.

### P3 nits

- P3 PRE-EXISTING plan-gig.tsx:74-77 bands/open and library untimed: FIXED by the same `within` around the `Promise.all`.
  Proof: the /api/bands/open and /api/bands/library held cases.
- P3 PRE-EXISTING plan-gig.tsx:73 eslint react-hooks/set-state-in-effect: WHY NOT. It is present at base. eslint on each
  changed file gives the same counts at a32b080 and at 0ba152a (plan-gig 1 error, band-page 7, bands-sheet 7,
  gig-setlist-pick 0, within 0).
- P3 plan-gig.tsx:84 the bands/open refusal wins over "stale" when the other account is not in the band: WHY NOT. The
  screen shows that refusal with Back, so it is words only and not trapped, and the brief says to touch nothing else.

### Checks (exit codes as printed by q)

- red, check cases at bf8b320 on a32b080's src: `q: [red-import-setlist] exit=1`, 21 ok, 6 FAIL, all six new cases and
  nothing else. runs/.../tool-logs/20261210-195701-8813-red-import-setlist.log
- green at 0ba152a: `q: [green-import-setlist] exit=0`, 27 ok, 0 FAIL, "check:import-setlist passed".
  runs/.../tool-logs/20261210-200843-9275-green-import-setlist.log
- `q: [tsc] exit=0` (tool-logs/20261210-200444-8999-tsc.log). `q: [one-copy] exit=0` (tool-logs/20261210-200849-9294-one-copy.log).
- prettier: gig-setlist-pick.tsx and within.ts clean (as at base). bands-sheet, plan-gig and band-page were already
  unclean at a32b080 and were not reformatted.
- red2, cases at 8812c2e on 4d81390's src (the Try again asserts were added after this run, below the first failing
  assert, so the case fails at that src either way): `q: [red2-import-setlist] exit=1`, 27 ok, 2 FAIL, exactly the two
  new cases. Library: Songs showed "Something went wrong. Try again." and "Loading…" after 40 s. Pack: no download
  words after 40 s (busy held). runs/.../tool-logs/20261210-202102-9735-red2-import-setlist.log
- green2 at 46786d6: `q: [green2-import-setlist] exit=0`, 29 ok, 0 FAIL, "check:import-setlist passed".
  runs/.../tool-logs/20261210-202744-10026-green2-import-setlist.log
- `q: [tsc2] exit=0` at 46786d6 (tool-logs/20261210-202704-9950-tsc2.log). eslint on band-page and bands-sheet:
  14 problems, the same 7 + 7 as at base, none on a changed line (tool-logs/20261210-202716-9980-eslint2.log).

### Covering checks

At 0ba152a, all exit=0: ux-plan-gig-route (tool-logs/20261210-201240-9426), ux-band-page (20261210-201327-9469),
e2e-walks (20261210-201441-9520), gig-plan-record (20261210-201600-9566), gig-plan (20261210-201720-9612),
gig-songs (20261210-201803-9650).

At 46786d6:
all exit=0: `q: [cover-one-copy] exit=0` (tool-logs/20261210-203155-10210), `q: [cover-gig-plan] exit=0`
(20261210-203157-10240, drives Get ready), `q: [cover-ux-band-page] exit=0` (20261210-203229-10281),
`q: [cover-e2e-walks] exit=0` (20261210-203329-10324), `q: [cover-ux-plan-gig-route] exit=0` (20261210-203415-10363),
`q: [cover-shared-by-me] exit=0` (20261210-203449-10402, band library rows).

### Weakened-check scan

`git diff a32b080 -- scripts package.json | grep '^-' | grep -v '^---' | wc -l` = 0 at 46786d6. One file changed:
scripts/check-import-setlist.ts, +178 lines, 0 removed (`git diff --numstat`). The stub gains `__hold`, `__calls.held` and `__refusePlan` as new lines.
The `__calls` literal and every earlier assert are unchanged.

### Cook lessons, this round

- runtime: every read on the touched routes has a timeout and an error path (table). No retry loops, no effect loops.
- state-machine: the bad transitions are cases: a held read per load part, a refusal followed by a held follow-up read,
  a held library read then Try again after the hold lifts, a held pack read under the busy flag.
- hit-target: the held-load cases assert each button is 44 px or more and named.
- weakened-check: additive only (scan above).

## Fix round 4 (laptop verify of PR #214 FAILED at ee89c2e: P2 state-machine, two P3 paperwork)

Goal: Plan a gig's Setlist step and the band page library open on a slow link with a big library, and still stop
waiting when the server goes silent.

### Root cause

`within(api(...), READ_TIMEOUT_MS)` raced the whole call, `response.json()` included, against 15 s. A 766 KB library on
Slow 3G takes 17.5 s to download, so the read was called offline while bytes were still arriving, and Try again did
the same. The limit has to measure silence, not total time.

### Fix

- `src/within.ts` `read<T>(path, body)`: `api()` with a `quietFetch` that gives up with `ApiError("timed-out")` when no
  headers come within `READ_TIMEOUT_MS`, and after that only when no body bytes come for `READ_TIMEOUT_MS`. It aborts the
  request when it gives up. The limit keeps one home (`READ_TIMEOUT_MS`, `within`), and `quietFetch` reuses `within`
  for each wait.
- `src/sign-in-methods.ts` `api()`: an optional third argument `send` (default `fetch`, so other callers are unchanged).
  A `send` that throws an `ApiError` keeps it, so the timeout stays `timed-out` and reaches the existing offline words
  and Try again (`unreachable` counts it).
- Every `within(api(...), READ_TIMEOUT_MS)` read in src/plan-gig.tsx (open load: /api/bands/open, /api/bands/library,
  /api/me; failureOf's /api/me), src/gig-setlist-pick.tsx (library after a share) and src/band-page.tsx (library,
  gig/list, open) now calls `read()`. The plan-gig open load drops its outer `within` around `Promise.all`. Its /api/me
  fallback to `me` now rethrows `timed-out`, so a silent /api/me still ends in the offline words, never a guessed
  account (the "/api/me never answers" case stays green). Not touched, as the brief says: Get ready's pack read,
  the gig/plan send limit and every other `api()` caller.
- REJECTED, as in the handoff: a longer limit, and Try again backoff. Counting from the headers works, so neither was needed.

### Tests first (scripts/check-import-setlist.ts, additive)

The fetch hook gains `__slow[path]`. "trickle" sends headers at once, then the real body padded to 40 KB in 20 chunks
1 s apart. "stall" sends headers, then no bytes until the path is cleared. Three new cases, plus one static case:
1. "Plan a gig whose /api/bands/library body trickles in over 20 s: the Setlist step opens, never the offline words"
2. "the band page whose /api/bands/library body trickles in over 20 s: Songs and Setlists show the library, never the offline words"
3. "Plan a gig whose /api/bands/library sends headers, then no bytes: the offline words and Try again by 32 s, then Try again opens the step" (asserts 44 px buttons)
4. "no screen puts READ_TIMEOUT_MS on a whole api() call, body included: reads go through read() in src/within.ts"

### Exact failing items

- P2 CLASS=state-machine src/within.ts:7 + plan-gig.tsx:75, gig-setlist-pick.tsx:220, band-page.tsx:149: FIXED in the
  fix-round-4 commit after ee89c2e. Proof: cases 1 and 2 FAIL at ee89c2e (red-ee89c2e-import-setlist, exit=1, exactly
  those 2 FAIL, 30 ok) and pass after (green-import-setlist, exit=0, 33 ok, 0 FAIL). Case 3 is ok at both, as it should be.
- P3 CLASS=paperwork EDGE-CASES-row.md EC-138/EC-139 lack the test and "applies to" columns: FIXED (both columns filled;
  EC-138's advice now names `read()`; new row EC-141 for this round, the highest id claimed was EC-140).
- P3 CLASS=paperwork REPORT.md EVIDENCE not last and no rows for the last round: FIXED. The Evidence table moved to
  the end of this file, with rows for the deep fix and for this round.

### Make it impossible

Structure: one function, `read()` in src/within.ts, owns the rule "headers, then a quiet body". Check: case 4 fails any
`within(` that wraps an `api` call with `READ_TIMEOUT_MS`. Proof that it fails at the failed head: the case's own regex,
pulled from the check file, finds 6 such reads at ee89c2e and 0 in the fixed tree (`q: [guard-proof] exit=0`,
runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs/20261210-231918-803-guard-proof.log). It passes in green-import-setlist. FIX-PROOF.txt has CHECK, CLASS and WHY.

### Checks (exit codes as printed by q)

- red at ee89c2e's src with the new cases: `q: [red-ee89c2e-import-setlist] exit=1`, 30 ok, 2 FAIL (cases 1 and 2; the
  plan screen and the band page showed "Can't reach the server..."). runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs/20261210-231416-1233-red-ee89c2e-import-setlist.log
- green with the fix: `q: [green-import-setlist] exit=0`, 33 ok, 0 FAIL, "check:import-setlist passed".
  runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs/20261210-231909-781-green-import-setlist.log
- `q: [build] exit=0` (runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs/20261210-231656-1342-build.log). `q: [tsc] exit=0` (runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs/20261210-231632-1310-tsc.log).
- `q: [ux-band-page] exit=0`, 21 ok, 0 FAIL (runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs/20261210-232409-1583-ux-band-page.log). `q: [ux-plan-gig-route] exit=0`,
  13 ok, 0 FAIL (runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs/20261210-232510-1698-ux-plan-gig-route.log).
- eslint on the five changed src files: 8 problems (3 errors, 5 warnings), the same 8 as at ee89c2e, none on a changed
  line (eslint-fix and eslint-base logs in runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261210-231127/tool-logs).
- Layout: no markup or CSS changed, only how the reads wait, so no layout change at 360/390/768/1024/1280 px, light or dark.
  The 360-1280 sweep case in check:import-setlist is ok in green-import-setlist.

### Weakened-check scan

`git diff ee89c2e -- scripts package.json`: scripts/check-import-setlist.ts +123 -1. The one removed line is the
`node:fs` import, now also importing `readdirSync`. No case, assert or wait was changed. package.json is unchanged.
REPIN-NEEDED: none.

### Cook lessons, this round

- runtime: each changed read has a time limit (headers, then a quiet body), an error path (the offline words) and a
  user-driven Try again. No retry loop and no effect loop were added.
- stale-ui: the same trickle is tested on two screens (Plan a gig and the band page).
- hit-target: case 3 asserts Try again and Back to the band are 44 px or more.
- data-shape: the body is still parsed by `api()`'s `response.json()`. The padded (whitespace) body in the trickle proves
  a reassembled body parses the same.
- weakened-check: additive only (scan above).

## Evidence

| Objective | One proof | Result |
|---|---|---|
| step shows | "Plan a gig opens the Setlist step" | ok in final-import1, 2, 3, p2-import-setlist x2, runner 160208, s2-import-setlist (each exit=0) |
| mine is shared | "own setlist is shared, then planned" | ok in final-import1, 2, 3, p2-import-setlist x2, runner 160208, s2-import-setlist (each exit=0) |
| new under Setlists | "new setlist shows on the Setlists tab" | ok in final-import1, 2, 3, p2-import-setlist x2, runner 160208, s2-import-setlist (each exit=0) |
| failure kind | "failed share makes no gig" | ok in final-import1, 2, 3, p2-import-setlist x2, runner 160208, s2-import-setlist (each exit=0) |
| fix1 blocked (a) | "a setlist the band can't take says why and asks nothing" | ok in import-green1, 2 (each exit=0, 17 ok, 0 FAIL); FAIL at RED (Escape), M2, M3 |
| fix1 share words (b) | "an offline or signed-out share says so and plans nothing" | ok in import-green1, 2; FAIL at M1 |
| fix1 landed then read fails (c) | "a share that lands, then its read fails (offline / signed-out) ..." | ok in import-green1, 2 (both cases); both FAIL at RED and M5, signed-out FAILs at M4 |
| fix2 plan as the signed-in account (CI check:gig-plan-record) | "a reload after another account signed in on this browser plans as that account, never with the cached account's draft" | FAIL at the unfixed src (fix2-red3, exit=1); ok in fix2-green1, p2-import-setlist x2, s2-import-setlist (each exit=0, 18 ok) |
| fix3 P1 hung read after a share | "a share that lands, then its read never answers: the step stops waiting, and Try again and Cancel can be tapped" | FAIL at 8203fc8's src (red-import-setlist, exit=1); ok in green-import-setlist, green2-import-setlist (each exit=0, 0 FAIL) |
| fix3 P2 tab not reloaded | "a tab not reloaded after Terry, an admin / Mike, a member signed in on this browser: Plan a gig says so and offers Reload" | both FAIL at 8203fc8's src (red-import-setlist, exit=1); both ok in green-import-setlist, green2-import-setlist (each exit=0, 0 FAIL) |
| deep P1 a read that never answers | "Plan a gig whose open read /api/me / /api/bands/open / /api/bands/library never answers ...", "Send refused, then the who-is-signed-in read never answers ...", "the band page whose /api/bands/open never answers ...", "the band page's Gigs whose /api/bands/gig/list never answers ..." | all 6 FAIL at a32b080's src (red-import-setlist, exit=1); ok in green-import-setlist, green2-import-setlist (deep fix run, each exit=0) and green-import-setlist of fix round 4 (exit=0, 33 ok) |
| deep EC-140 band library and pack holds | "the band page whose /api/bands/library never answers ..." and "Get ready whose /api/bands/gig/pack never answers ..." | both FAIL at 4d81390's src (red2-import-setlist, exit=1, 2 FAIL); ok in green2-import-setlist (exit=0, 29 ok) and fix round 4 green-import-setlist (exit=0) |
| fix4 P2 big library, slow link, Plan a gig | "Plan a gig whose /api/bands/library body trickles in over 20 s: the Setlist step opens, never the offline words" | FAIL at ee89c2e (red-ee89c2e-import-setlist, exit=1); ok in green-import-setlist (exit=0, 33 ok) |
| fix4 P2 big library, slow link, band page | "the band page whose /api/bands/library body trickles in over 20 s: Songs and Setlists show the library, never the offline words" | FAIL at ee89c2e (red-ee89c2e-import-setlist, exit=1); ok in green-import-setlist (exit=0) |
| fix4 silent body still ends | "Plan a gig whose /api/bands/library sends headers, then no bytes: the offline words and Try again by 32 s, then Try again opens the step" | ok at ee89c2e and in green-import-setlist (each case ok) |
| fix4 class guard | "no screen puts READ_TIMEOUT_MS on a whole api() call ..." | its regex finds 6 at ee89c2e, 0 after (guard-proof, exit=0); ok in green-import-setlist |
| fix4 build | `npm run build` | `q: [build] exit=0` |
| fix4 covering checks | `npm run check:ux-band-page`, `npm run check:ux-plan-gig-route` | `q: [ux-band-page] exit=0` (21 ok), `q: [ux-plan-gig-route] exit=0` (13 ok) |

## Fix round 5 (Deep verify 48714350026 at 26cd1d2, Dec 11 2026)

Goal: a reply read through `read()` keeps the server's url, so code that reads `response.url` (the theme sweep's
bait) works and the band page leaves Loading.

Fix: src/within.ts quietFetch now returns the rebuilt reply with `url` defined from `response.url`
(`Object.defineProperty`). Status, statusText, headers, the 15 s header limit and the 15 s no-bytes limit are as
they were. No other change to `read()`, `api()`, the screens or scripts/check-ux-theme-sweep.ts.

### Exact failing items

- P1 CLASS=data-shape src/within.ts quietFetch, rebuilt reply has url "": FIXED in the commit on top of 26cd1d2
  titled "import-setlist fix round 5: a reply read() rebuilds keeps the server's url". Proof: check:import-setlist
  case "with json() reading new URL(this.url) as the theme bait does: ..." FAIL at 26cd1d2, ok after; check:ux-theme-sweep
  exit=0.

### Make it impossible

Check level. The new case wraps `Response.prototype.json` as THEME_BAIT does and asserts every json() reply has a
non-empty url, and that /api/bands/open, /api/bands/library and /api/me went through it. Any later rebuild that drops
the url fails it. It fails at 26cd1d2 (red log below) and passes at the fix. FIX-PROOF.txt: CHECK=check:import-setlist,
CLASS=data-shape.

### Layout and scan

No markup or CSS changed, so no layout change at 360/390/768/1024/1280 px, light or dark. `git diff 26cd1d2 --
scripts package.json`: scripts/check-import-setlist.ts +38 -0, one new case, no existing case edited. package.json
unchanged. REPIN-NEEDED: none.

### Evidence

| Objective | One proof | Result |
|---|---|---|
| fix5 new case red at head | check:import-setlist at 26cd1d2's src with the new case | `q: [import-setlist-red] exit=1`, 33 ok, 1 FAIL (the new case; band page showed "Something went wrong"), runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261211-080711/tool-logs/20261211-080827-103-import-setlist-red.log |
| fix5 new case green | check:import-setlist with the fix | `q: [import-setlist-green] exit=0`, 34 ok, 0 FAIL, runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261211-080711/tool-logs/20261211-081403-447-import-setlist-green.log |
| fix5 theme sweep | `npm run check:ux-theme-sweep` | `q: [ux-theme-sweep] exit=0`, 10 ok, 0 FAIL, runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261211-080711/tool-logs/20261211-081850-82-ux-theme-sweep.log |
| fix5 band page | `npm run check:ux-band-page` | `q: [ux-band-page] exit=0`, 21 ok, 0 FAIL, runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261211-080711/tool-logs/20261211-082147-111-ux-band-page.log |
| fix5 build | `npm run build` | `q: [build-fix] exit=0`, runs/My-Lead-Sheet_mlsb-ux-import-setlist-fix_20261211-080711/tool-logs/20261211-081344-418-build-fix.log (head build: `q: [build-head] exit=0`) |
| fix5 edge case | reports/import-setlist/EDGE-CASES-row.md | EC-142 added |
