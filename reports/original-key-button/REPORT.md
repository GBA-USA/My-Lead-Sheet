# original-key-button: REPORT

Branch `cook/original-key-button`, base `e6b2b93`. Commit 1 `07f94c1` adds the new check (red), and commit 2 `5216679`
adds the feature (green). This report is the third commit. Nothing was pushed or deployed. Live, main and Brian's repo
were not touched.

## HANDOFF
GOAL: Holding the key readout opens one choice, "Return to original key", which puts the song in its written key
(0 semitones). A normal tap still returns to Settings' Transpose default.
DONE: Everything in the brief. Every evidence row passes on this laptop except check:ux-sheet-controls-save, which CoS
made CI-only. CI Deep verify decides that row. Fix round 42e1eb9 cleared the two CI reds this diff caused
(check:p5-cleanup C4, check:metronome-start G1). See "Fix round" below.
FILES: src/controls.tsx (TransposeStrip hold + KeyMenu), src/App.tsx (one prop, no added line), src/song-controls.css
(one 48 px rule, outside the owned list, see Fix round), src/personal-settings.tsx (note
text only), scripts/check-original-key-button.ts (new), package.json (one line), reports/original-key-button/.
NEEDS TERRY: none.
FOR COS: paste `reports/original-key-button/EDGE-CASES-row.md` into `cooks/EDGE-CASES.md` as EC-106, and its fix-round row as EC-107. The path jail
blocks this cook from writing that file. EC-106 and EC-107 are pasted. Fix round 2 (CI check:mirror) adds EC-108 at
the end of that file. Paste it too.
FIX ROUND 2: CI check:mirror at 3ec28f9 was a real stale-timer bug in src/gig-live-model.ts (outside the owned list,
see "Fix round 2"). Case 4 there is CI load, not fixed, not re-timed.
OPEN (for CoS, yes or no): `src/song-controls.css`, +4 lines, outside the owned list. It adds `position: relative` to
`.transpose` and `.key-menu button { min-height: 48px }`. Cause: the owned list and check:p5-cleanup C4 cannot both
hold with the brief's 48 px item. What "no" costs: with the inline styles, `q: [p5-cleanup] exit=1`; with no rule,
`q: [mutant-no-48] exit=1` ("the item is 173 x 44"). No owner has decided this yet.
GOAL HOOK: ended unmet on two points this session cannot close. (1) The CSS file above needs a CoS yes. (2) The "no new
button" row needs a Deep verify run at the new head, which needs a push. Conditions 1 to 3 held at the final head.
OPEN: The pstack:poteto-mode skill refuses the Skill tool (disable-model-invocation), so this session followed the brief
without it.
DEEP FIX (CI check:lyric-edit at 4fe1724): head 4fe1724 -> 671cf4a (L22, test only, red) -> a605052 (src/quick-edit.tsx
onTouchMove guard) -> dbbc509 (L23, test only) -> paperwork. The cause was the app's chord-press hold timer, not Chrome's
long-press. Proven: L22 red at 671cf4a, and L22 and L23 red at 4fe1724's quick-edit.tsx. L23 is also red with the
guard's cancel deleted. check:lyric-edit is green 4 of 4 at the fix (lyric-final at dbbc509), and the build exits 0. These are also green: check:chord-edit (C19 flake, rerun
green), check:chords (rerun past teardown EPERM), check:sheet-double-tap and check:setlist-builder. EC-109 in
`EDGE-CASES-row.md` is unpasted because the path jail blocks cooks/EDGE-CASES.md, so CoS should paste it. Nothing pushed.
See "Deep fix" below. The poteto-mode skill loaded from the slash command in the deep-fix sessions.

## What changed
- `src/controls.tsx`: `TransposeStrip` reuses `useHold` from `src/hooks.ts`, which is unchanged, on the readout.
  - A hold opens `KeyMenu`. So do the menu key, Shift+F10 and a right-click, through `useHold`'s context-menu path.
  - `KeyMenu` has one `role="menuitem"` item, "Return to original key", 48 px tall through `.key-menu button` in `src/song-controls.css`. It takes focus when it
    opens.
  - Escape closes the menu through `useEscape`, which is imported from its home. A press outside the menu also closes
    it, using a capture-phase `pointerdown` because the chart sends no click.
  - A tap on the readout while the menu is open only closes the menu. Otherwise a tap calls `onOriginal` as before.
  - Choosing the item calls `onWritten`.
- `src/App.tsx`: one prop, `onWrittenKey={() => songVersion.set({ semitones: 0 })}`, on the same line as `onOriginalKey`.
- `src/personal-settings.tsx`: the Transpose note now reads "A song starts here when you open it and comes back here
  when you tap the key. Tap and hold the key to return to the song's written key."
- No new button. The menu exists only while it is open.

## Evidence (all run through `q`; exit codes are q's own lines)
| Objective | Proof | Result |
|---|---|---|
| hold sets written key | check:original-key-button "hold then choose shows the written key". Log copied to `runs/My-Lead-Sheet_original-key-button-s2_20261208-164418/tool-logs/original-key.log` (from 19b8105) | `q: [original-key-button] exit=0`, ok |
| tap unchanged | check:ux-shell-settings "Transpose default −1 opens a song one semitone down, and the readout tap returns to the default" | `q: [ux-shell-settings] exit=0`, ok |
| reachable without hold | check:original-key-button "menu key opens the choice", plus "Shift+F10 and a right-click open it too" | ok |
| no new button | check:ux-sheet-controls-save "two control rows": CI-only by CoS ruling (Windows ENOENT on `.bin/tsc`, Linux pixel values, red on untouched base e6b2b93). Not run here. On the laptop, check:original-key-button proves the same thing with its new case "two control rows: the hold adds no row at any width, closed or after the choice closes". It counts rows with that check's selector at 360/390/430/768/1024/1280 px (3 rows under 430, 2 from 430), plus "no new button" | `q: [original-key-button-rows] exit=0`, both ok. CI's own verdict at f884cd8 (run 48165491868, logs-shard-7 `summary.tsv`): `check:ux-sheet-controls-save 0`, 34 ok, 0 FAIL, with "the song screen has two control rows" ok at 390 and 1280 px. Since then src only moves two style values from inline to CSS and joins one prop onto an existing line (`git diff f884cd8 19b8105 -- src`). Not judged at the current head until a push. |
| Settings note accurate | check:original-key-button "Settings note names open, tap and tap-and-hold" | ok |

Other runs at HEAD 5216679:
- `npm run build`: `q: [build] exit=0`.
- `check:one-copy`: `q: [one-copy] exit=0`.
- `check:setlist-builder` (cook lesson): `q: [setlist-builder] exit=0`.
- Lint: `npm run lint` exits 1 with `npm error Missing script: "lint"`. There is no lint script to run.

Red re-run in the resume session: a scratch `git worktree` at 07f94c1, under temp and now removed. Result:
`q: [red-07f94c1] exit=1`, 20 FAIL lines (log `runs/..._20261208-161123/tool-logs/20261208-161718-376-red-07f94c1.log`).
- "hold then choose shows the written key", "menu key opens the choice" and "Settings note names open, tap and
  tap-and-hold" are among the FAILs.
- "no new button" is also red there, only because the readout's name did not yet mention hold.

Red then green. Run at 07f94c1 (tests only), the check printed 20 FAIL lines. Examples: "FAIL hold then choose shows
the written key: a 700 ms hold opened no ...", "FAIL menu key opens the choice", "FAIL Shift+F10 and a right-click open
it too" (log `runs/..._20261208-153552/tool-logs/20261208-154206-1724-red-original-key-2.log`). At 5216679 all 23 cases
pass.

All 23 cases at 5216679 (24 with the rows case, all ok at b19bd8d: `q: [original-key-button-final] exit=0`): happy path (default −2, +3, hold, choose = written key; the chart's chords follow), Settings default left
alone, 100 ms tap (back to −2, no menu), 20 px drag (nothing), already in the written key, menu key, Shift+F10,
right-click, Escape / tap outside, no new button. Phone, tablet and laptop sizes: 360, 390, 768, 1024 (Fold unfolded)
and 1280 px, each in light and dark, with the item on screen, 48 px tall, readable and working. Also: folded bar
mid-song, and the Settings note.

The "two control rows" case was added in the resume session. The old "no new button" case's name said "the rows
are as before" but it never measured them. Before that commit, I ran a mutation that adds the rejected visible
"Return to original key" button beside Transpose up. Result: `q: [mutant-visible-button] exit=1`. "FAIL no new
button: ... 1 visible buttons read "original key"" and "FAIL two control rows: ... at 430 px the controls sit on 3
rows (want 2)". Then I restored `src/controls.tsx` with `git checkout`.

Runs at 3c384a7 (same src as f884cd8), on Dec 8 at 4:46 PM ET, in the s2 session. The logs are in `runs/My-Lead-Sheet_original-key-button-s2_20261208-164418/tool-logs`:
- `npm run build`: `q: [build] exit=0`.
- `check:original-key-button`: `q: [check:original-key-button] exit=0`, 24 ok, 0 FAIL. (`original-key.log` there now holds the 19b8105 run.)
- `check:ux-shell-settings`: `q: [check:ux-shell-settings] exit=0`. "Transpose default −1 ... returns to the default" is ok.
- `check:one-copy`: `q: [one-copy2] exit=0`.
- A judge wrote a PASS verdict into the tracked repo-root `VERIFY.md`. I copied it to `VERIFY-judge.md` in the s2 run's `tool-logs` folder and restored `VERIFY.md` to base, so the tree is clean and the diff has no unrelated file.

## Fix round (s2, 42e1eb9)
CI Deep verify at f884cd8 (run 48165491868) failed three checks: check:metronome-start, check:p5-cleanup and
check:sync-rating. This contradicts the RESUME note, which named only check:ux-sheet-controls-save. That check is
not red in this run. I re-ran all three on the laptop at 3c384a7, which has the same src as f884cd8. Two were caused by this diff:
- check:p5-cleanup `q: [p5-cleanup] exit=1`: "FAIL C4 no constant inline style: src/controls.tsx:158 literal inline
  style { position: "relative" }; src/controls.tsx:216 literal inline style { minHeight: 48 }".
- check:metronome-start `q: [check:metronome-start] exit=1`: "FAIL G1 guard: src/App.tsx has no more lines than on the
  base commit: src/App.tsx has 461 lines, the base e6b2b93 has 460".
- check:sync-rating `q: [check:sync-rating] exit=0` on the laptop. Its script names none of the files in this diff.
  CI's own log (artifact logs-shard-7, sync-rating.log:50) shows one FAIL: "4a. Test with a bandmate measures every
  route between two phones through one scanned code: B: Over the internet is rated (Not tried yet)". That case rates
  the WebRTC internet route between two headless phones. This diff changes only the key readout, its menu, one
  App prop, the Settings note and two CSS rules. It touches nothing in that case's path. The same case fails on CI
  without this feature. Run 48021220095 (cook/theme-river-brand 63df1b4) fails with the identical assertion, "B: Over
  the internet is rated (Not tried yet)". Run 47775189217 (mls-int-20261113 ff5ecf1) fails 4a with "A: Wi-Fi link is
  rated (Not tried yet)". Neither tree has KeyMenu or onWrittenKey (`git show <sha>:src/controls.tsx | grep -c KeyMenu`
  prints 0). The rerun that rule 5 asks for passed on the laptop twice: at 3c384a7
  (`q: [check:sync-rating] exit=0`) and at 19b8105 (`q: [h-sync-rating] exit=0`). Verdict: not this diff, so CI's
  next run should clear it.

The fix, 42e1eb9:
- `.transpose` gets `position: relative` in its own rule in `src/song-controls.css`. 42e1eb9 first borrowed
  `.menu-anchor`, but other screens style that class, so 19b8105 replaced it.
- The 48 px item height moved to a 3-line `.key-menu button` rule in `src/song-controls.css`. That file is outside
  the owned list. The brief's 48 px item and p5-cleanup's ban on inline styles leave no other honest home, since
  `.menu button` gives 44 px.
- `onWrittenKey` shares a line with `onOriginalKey`.

After the fix, at 42e1eb9:
- `q: [f-build] exit=0`
- `q: [f-check:p5-cleanup] exit=0`
- `q: [f-metronome-start] exit=0`
- `q: [f-check:original-key-button] exit=0`, 24 ok
- `q: [f-check:one-copy] exit=0`
- `q: [f-check:ux-shell-settings] exit=0`

At the final head 19b8105, after the anchor rule moved off `.menu-anchor`:
- `q: [h-build] exit=0`
- `q: [h-check:p5-cleanup] exit=0`
- `q: [h-check:original-key-button] exit=0`, 24 ok (copied to `original-key.log`)
- `q: [h-check:one-copy] exit=0`
- `q: [h-check:ux-shell-settings] exit=0`
- `q: [h-check:metronome-start] exit=0`
- `q: [h-check:setlist-builder] exit=0`

A mutation deletes the new CSS rule. `q: [mutant-no-48] exit=1` ("FAIL at 360 px in light, ... 48 px tall ...: the
item is 173 x 44"), so the 48 px cases read the rule. Restored with `git checkout`.

## Fix round 2 (CI check:mirror at 3ec28f9)
Goal: turn check:mirror green at a new head, with a case that is red at 3ec28f9 and green after the fix.

CI Deep verify run 48183918289, shard 6, `check:mirror 1 120s`. The shard log artifact (`logs-shard-6/mirror.log`)
has two FAIL lines:
1. `FAIL 4. an off-lineup member gets 'This gig is for tonight's lineup' and no state (socket 4404)`:
   `timed out waiting for Ben's hello: 0` (a Node socket heard nothing in 5 s).
2. `FAIL 3. an old leader's op is refused and its phone shows 'Mike is leading' with Ask to lead`:
   `+ "Mike's phone isn't answering"  - 'Mike is leading'`.

Neither case touches this PR's files. The real-tab cases run their own harness page, not App or the transpose strip.
The same shard passed check:mirror at f884cd8, and the untouched 3ec28f9 passes here: `q: [mirror-head-1] exit=0`
(42 ok).

FAIL 2 still has a real product cause (src/gig-live-model.ts). `liveGig` sets `heardAt` when the gig opens and then
only on a clock answer from a leader. A leader gets no such answers. So when a leader is taken over, its "no answer
from the leader" timer counts from the gig's start. After 10 s of leading, the stepped-down strip reads
"Mike's phone isn't answering". After 30 s it reads "Mike's phone dropped · still on N". It reads "Mike is leading"
only once Mike's first clock answer arrives. In a real gig the leader always leads longer than 30 s. The CI runner
was slow enough that Terry's phone passed 10 s before case 3 read it, so CI caught the bug. The laptop is usually
faster than that.

Fix: `refresh()` restarts `heardAt` when the phone goes from leading to following (`wasLeading && !leadingNow`).
That is the one place the timer is written, next to the clock-answer write.

Test first: a new fake-clock case in scripts/check-mirror.ts, "3. (fake clock) a leader taken over after 15 s or
40 s of leading shows 'Mike is leading' at once, and 'isn't answering' only 10 s after it starts following". It
also asserts that the 10 s detector still fires 10 s after the step-down, so a fix that silences the detector
fails it.
- Red at 3ec28f9 src with the case added: `q: [mirror-newcase-before] exit=1`. The case reads
  `+ "Mike's phone isn't answering"  - 'Mike is leading'`, the same words as CI. That run also had a laptop
  real-tab miss in case 1 (a clock error of 40.96 ms against the 8 ms limit). That case passed in every other run
  here and on CI.
- Green at the fix: `q: [mirror-after-1] exit=0` (43 ok, the new case included).
- Second run at the fix: `q: [mirror-after-2] exit=0` (43 ok, case 1 included).
- `q: [build] exit=0`, `q: [setlist-builder] exit=0`.

FAIL 1 (case 4, Ben's hello in 5 s): WHY NOT fixed. No product path delays a room's hello. It passes in every
laptop run here and in every other CI run of this shard. Raising the 5 s wait would re-time an existing check, which
the weakened-check rule forbids. If it comes back on CI, it is load, and rule 5 asks for a rerun.

Not run, per the brief (only build and the named check): other checks that load src/gig-live-model.ts
(check:stage, check:fanout, check:guest, check:band-status, check:links). The merge gate runs them.

The fix touches src/gig-live-model.ts, a file outside this PR's owned list, and adds one case to
scripts/check-mirror.ts. Neither can be avoided, since the bug lives there. EC row: `EDGE-CASES-row.md`, EC-108.

### Exact failing items
- [x] Failing checks: check:mirror. FIXED for case 3 in the fix commit (see `git log`), proven by check:mirror's new
  "3. (fake clock)" case, red at 3ec28f9 and green after. Case 4 is WHY NOT, above (CI load, no product cause; the
  check is not re-timed).

## Deep fix (CI check:lyric-edit at 4fe1724)
Goal: turn check:lyric-edit green, with a case that is red at 4fe1724 and green after the fix.

CI Deep verify run 48190445677, shard 4. The one FAIL line (`logs-shard-4/lyric-edit.log` line 5) is
`FAIL L1 opens where tapped: a 30 px vertical swipe did not scroll the sheet (0 -> 0)`. Every other case was ok.
The same line failed on cook/theme-river-shapes 6a1d09b (run 48045286087). Over the last 60 Deep verify runs,
lyric-edit was 45 pass, 2 fail and 13 with no artifact. 3ec28f9 passed it, and 3ec28f9 to 4fe1724 changes only
src/gig-live-model.ts and paperwork. So this PR did not cause it. The bug is older than the PR.

Root cause (measured with Edge on Windows; logs in this run's tool-logs):
- L1's point (180,500) is a `.chords.is-chord-editable` row. chordHitNear (CHORD_TOUCH_PX 44) reaches it, so the
  touch starts a chord press. Its hold timer (`HOLD_MS` 500, `startChordPress`) runs in real time.
- When the page hears the moves late, the timer lifts the chord first. onTouchMove then called `preventDefault()`
  on every move while the phase was not "pressed". It never read the move's own `timeStamp`, which says the finger
  moved 16 ms after the start. So the sheet did not scroll. onTouchEnd already guarded this stall
  (`event.timeStamp - startTime < HOLD_MS` cancels). onTouchMove did not.
- Sweep from (180,500) (`*app-late.log`): a 384 ms late first move scrolls 5 px and 527 ms scrolls 0. The cliff
  sits at HOLD_MS. From the lyric row (180,520) or a heading (300,640), late moves scroll even at 1040 ms.
- Causal test (`*app-late-notimer.log`): with the timer stretched to 5000 ms in a temp edit (restored), every late
  swipe from (180,500) scrolls, 900 ms included.
- A bare `data:` page with no app JS (`*probe-swipe.log`) scrolls about 30 px for every delivery, a 700 ms stall
  included.

Two corrections to earlier notes:
- The first session's HANDOFF, finding 3, blamed Chrome's own long-press timer and said (180,500) was in no
  chord's box. Both were wrong. The bare-page, lyric-row and timer-stretch results above disprove them.
- 671cf4a's commit message and its first L22/armSwipeGap comments repeat that wrong cause. The commit was not
  rewritten. a605052 fixes the comments and its message says so.
- Pipelining the swipe's CDP sends was tried and dropped. Sent all at once, the swipe scrolls 0 even with no
  stall (L1 red in 2 of 3 runs). It was never committed.

Test first (671cf4a, test only): new case `L22 a swipe survives a driver stall`. It is L1's swipe with a 700 ms Node
busy-wait (`stallDriver`) queued just before it, the way a starved runner stalls the driver. It asserts a scroll,
as L1 does. A passive page-side stamp (`armSwipeGap`/`swipeGap`) prints the real gap from touchstart to the first
touchmove in L1's and L22's FAIL lines, so a future red names its cause. L1's assertion, its 30 px, its
timestamps and its settle are unchanged.
- Red at 671cf4a (4fe1724's product code): `q: [l22-red] exit=1`, `FAIL L22 a swipe survives a driver stall: ...
  did not scroll the sheet (0 -> 0; page heard the first move 825 ms after the start)`. L1 and every other case
  were ok (tool-logs `20261208-193628-916-l22-red.log`).

Fix (a605052, src/quick-edit.tsx onTouchMove): when the chord is already lifted but the move's own timestamp is
before HOLD_MS, the move is not a hold. Under the slop it returns with no preventDefault. Past the slop it calls
`cancelChordGesture(false)` and falls through to the lyric tracking, so the scroll runs. A move at or after HOLD_MS
keeps the old path (preventDefault, moveLifted). On a real phone the timer and the event clock agree, so this guard
fires only on a stalled page.
- Green: `q: [lyric-green-1] exit=0`, plus lyric-green-2 and lyric-green-3, whose logs
  (`20261208-200321-609-...-lyric-green-2.log`, `20261208-200505-638-...-lyric-green-3.log`) end
  `check:lyric-edit passed: L1-L22 and G1-G3 ok`. L1 and L22 are ok in all 3 runs.
- Build: `q: [build2] exit=0` (`npm run build` at a605052's tree).
- Other touch checks: only check-sheet-double-tap.ts, besides chord-edit and lyric-edit, sets CDP touch timestamps.
  Its 600 ms hold sends no move and ends at +0.65 s, so the new guard cannot fire. Its 30 px move is L1's shape, which
  the fix only helps. `q: [sheet-double-tap] exit=0`. The checks look-ahead, leader-drawer, metronome-icon,
  original-key-button and setlist-builder send no timestamps. So their moves carry the page's real arrival time, and
  the guard leaves them on the old path.
- check:chord-edit covers the same gesture code. Its hold helpers move the touch clock 0.6 s before a move, so they
  keep the lifted path. First run with the fix: `q: [chord-edit] exit=1`, C19 only (`@768px tap on the pill's
  left edge ... left the metronome at "both"`). C19 is a touchStart and touchEnd tap with no touchmove, so it never
  runs the changed code. The base, with the fix removed, gave `q: [chord-edit-base] exit=0`. One rerun with the fix
  gave `q: [chord-edit-rerun] exit=0` (C19 ok). Per rule 5, that is a flake, not a regression.
- check:chord-edit C1 step 2 (scripts/check-chord-edit.ts:789-801) swipes over the chart too and had the same
  exposure. The product fix covers it, and the check is unchanged.
- `q: [chords]` died in teardown with EPERM removing Edge's temp profile (check-chords.ts:225) before its
  summary. The rerun gave `q: [chords-rerun] exit=0` (15584 chords over their syllables). `q: [setlist-builder] exit=0`.

Open, not proven: the first session saw a renderer kept busy 700 ms after touchstart scroll 0 off a chord too.
That is a different path (the renderer, not the driver), was never reproduced on a bare page, and no CI line points
at it. If it ever turns L1 red, the gap stamp in the FAIL line will name it.

Mutation and L23 (dbbc509, test only). L22 asserts only the scroll. With a605052's `cancelChordGesture(false)` call
deleted, onTouchEnd still cleans up before L22 reads the page, so that mutant passed the check:
`q: [mutant-nocancel] exit=0`. A user would still see the problem in a slower swipe: the chord stays lifted under
the scrolling finger, and once the finger time passes HOLD_MS the later moves drag it. L23 sends L22's stalled swipe
with 120 ms between moves, reads the page before the lift, and asserts that no chord is lifted, no dialog is open, the
chord rows are unchanged and no typing opened.
- `q: [l23-mutant] exit=1` (cancel deleted): `FAIL L23 ... a chord stayed lifted under a slow stalled swipe`.
- `q: [l23-base] exit=1` (4fe1724's quick-edit.tsx with the new check): L22 and L23 FAIL. This is the
  harness's own run. Test-FixProof (laptop-cycle.ps1:1183-1186) lays the new head's scripts/ over the failed head, so
  FIX-PROOF should read holds=True.
- `q: [l23-fix] exit=0` and `q: [lyric-final] exit=0` at the fix.
- M2: the under-slop branch made to preventDefault survives, `q: [m2-slop-pd] exit=0`. That branch is equivalent
  in this browser (inferred). A 5 px first move sits under Chrome's own scroll slop, so blocking it changes nothing
  the page shows. Not returning there would lift-then-drag nothing either, since moveLifted ignores moves under the
  slop.

src/quick-edit.tsx is outside this PR's owned files. The bug lives there and predates the PR, so the fix cannot
avoid it. EC row: `EDGE-CASES-row.md`, EC-109.

Poteto-mode principles applied:
- Attack the Premise: the first session and 671cf4a assumed Chrome's long-press. The bare-page and timer-stretch
  probes tested that and ruled it out, so the fix moved from the check's delivery to the app.
- Fix Root Causes: the fix is a guard in onTouchMove that mirrors onTouchEnd's. It is not a retry or a longer wait
  in the check.
- Prove It Works: the same L22 case is red at 4fe1724's code and green at a605052.

### Exact failing items
- [x] Failing checks: check:lyric-edit. FIXED in a605052 (src/quick-edit.tsx onTouchMove), proven by check:lyric-edit
  L22, red at 671cf4a (4fe1724's product code) and green after a605052 in 3 runs. L23 (dbbc509) is red at 4fe1724's
  quick-edit.tsx and with the guard's cancel deleted. It is green at the fix, including `q: [lyric-final] exit=0`.

## Cook lessons
- check:setlist-builder (deep fix): `q: [setlist-builder] exit=0` at the fix, before a605052 was committed.
- weakened-check (deep fix): check-lyric-edit.ts gains L22, L23, two helpers, a gap stamp in L1's FAIL text and comment
  fixes. L1's assertion, distance, timestamps and settle are unchanged. No other check changed.
- check:setlist-builder: run at 5216679 before the report commit, `q: [setlist-builder] exit=0`, and again at 19b8105
  after the fix round (see Fix round).
- weakened-check (fix round 2): check-mirror.ts gains one case. No existing line in it changed.
- weakened-check: no existing check was edited. The diff touches the 5 owned files, this folder and `src/song-controls.css` (fix round, flagged in HANDOFF OPEN).
- hit-target: the item is at least 48 px in every size and theme case, and it has an accessible name (its text, role
  menuitem). The readout keeps its aria-label and adds aria-haspopup/aria-expanded.
- stale-ui: the choice writes through `songVersion.set`, the same owner the − / + / tap use. The chart and readout
  re-render with it ("the chart moves with the readout" case). Settings' default stays unchanged ("leaves Settings'
  Transpose default alone").
- paperwork: the EC row is in `EDGE-CASES-row.md` in this folder, not only here.
- cap-after-build: code was committed before proof work.

## Notes
- Windows laptop: CHROME is Edge. The full `npm run verify` was not run, per CLAUDE.md laptop rules.
- I did not run or change check:ux-sheet-controls-save, per the CoS resume note.
