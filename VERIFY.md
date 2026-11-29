VERDICT: PASS
# scroll-drag-follow Opus judge pass 2 (fresh claude-opus-5-5 session, read-only, on c91c138, Nov 28 2026)

The judge saw only the diff against origin/mls-int-20261113, both briefs, the base CLAUDE.md, and the check and mutation logs (`.verify-logs/r2/judge2/`). Its text, verbatim from line 2 on:

Nits:
P3 | CLASS=other | VERIFY.md:99 | The branch adds a whole p4-gig-corners block (lines 99-121) and seven P3 lines inside the ci-shard-balance block (lines 130-136, about stage-bar.tsx, gig-corners.ts and reading-row.ts). All of them show as `+` lines in the three-dot diff, so the merge base does not have them in that form. The self-check says they are "kept word for word again", but the diff contradicts that, at least against the merge base. Other cooks' nits now sit under the ci-shard-balance `VERDICT: PASS`. On merge into mls-int they will duplicate or conflict. Before merging, compare them with origin/mls-int's VERIFY.md and keep only lines that are in one parent.
P3 | CLASS=state-machine | src/scroll-timing.ts:977 | The run frees `held` only on pointerup, pointercancel (touch-free only), touchend or touchcancel heard on `window`. If a mouse press never delivers a pointerup to the page, `held` stays true. Solo, the clock is then frozen; on the leader's phone, band time runs on but the sheet never moves (tick returns before `place`). That lasts until the next press and lift. On a phone touchend always comes, so the risk is small, and no case drives it.
P3 | CLASS=test-gap | src/scroll-timing.ts:944 | After a solo lift, a momentum fling keeps firing scroll events. Each one resyncs the clock, while `place()` writes `scrollTop` every frame, so the run may fight the fling. CDP touch makes no fling (known from earlier verifies), so D1 cannot see this. It is untested, not shown to be wrong.
P3 | CLASS=other | src/scroll-timing.ts:998 | While a finger is held on a band phone, the clock moves on even when `above < 0`. That skips the "close the gap above the chart at its own pace before the clock moves" rule, which applies in every other case. This only happens for a leader's still touch above the chart's start.
P3 | CLASS=other | src/scroll-timing.ts:734 | The cook's own note: after a leader's still touch, the sheet steps forward on the lift by the band time it was held (about 66 px for 1 s) to rejoin the band.
P3 | CLASS=test-gap | scripts/check-look-ahead.ts:281 | The rewritten solo touch case checks a direction (no step back, more than 2 px on in 2.5 s), not a pace. It is red under M1 (stops ["user"], 200.0 then 200.0), so it meets the brief. It is still looser than D2, its check:scroll twin.
P3 | CLASS=test-gap | scripts/check-fit.ts:174 | `held === moved` reads the fake page's `scrollTop` right after setting it, so it is almost always true. The real test is `near(after, 1900/197, 0.3)`, which goes red under M1 ("moved 0.00 px in 1 s, want 9.64").
P3 | CLASS=other | scripts/check-gig.ts:12 | This file is untouched and still uses a `.pathname` resolveDir, so without the path shim it dies on Windows (checks-round2.txt exit 1, 0 ok). Round 2 allows the fileURLToPath fix only in the three named checks, so leaving it alone is right. With the shim it passes, 36 ok (check-gig-with-path-shim.log:41 "check:gig passed").
Checked:
- **Judge pass 1's P2 fix (c91c138), traced in the code myself.**
  - While held, `tick` adds `dt * kept.rate` to the clock only when `band` is set (scroll-timing.ts:998-1003). It does not call `place`, so the sheet stays under the finger.
  - `lift` returns before `resync()` when `band && !moved` (:967). The band time added under the finger is therefore kept, and no `settle`/`scrollStart` goes out.
  - A step that arrives while held is applied on the first tick after the lift, because `seen` does not change.
  - Solo (`band` undefined) still freezes the clock under the finger and resyncs on the lift, which is what D2 asks for.
  - A real leader drag sets `moved` in `onScroll`, so the lift still resyncs from the new top and settles into one `scrollStart`.
  - New case "D4 at 360/390 px, a leader's touch that does not move the sheet…" (check-look-ahead.ts:475-489): 5 s of band time under a still finger, then 5 s more. It asserts the leader is within 2 px of Sam, the leader moved more than 20 px, the scrollStart count is unchanged and there are no stops.
  - Red at 9798722: leader 4024 against Sam 4354 (new-case-before-after.txt). Ok on the head: 4353 = 4353 and 4259 = 4259 (run-look-ahead-3.log:59, 65).
  - M7 (no clock while held) and M8 (the lift re-reads the clock from the top) each turn it red at both widths (mutations-M7-M8.txt), and the file was restored.
- **No weakened check.** I accounted for every deleted line in numstat for the three check files:
  - check-fit: 4 lines — the import becomes a superset, resolveDir, and the 2-line manual-scroll case.
  - check-look-ahead: 2 lines — the react import becomes a superset, and the solo touch case.
  - check-scroll: 8 lines — the import, `check()` (now also prints `ok` for D/P lines, output only), resolveDir, `scroller` (two additive params plus `cancel`), and D2/D3.
  - package.json, CI and lint are not in numstat.
- **The four allowed rewrites keep their meaning.** Each keeps its input:
  - D2: a pointerdown with no move.
  - D3: an assigned `scrollTop = 200`, plus a new 2600 leg.
  - The look-ahead solo case: a touchStart and touchEnd with no move.
  - The fit case: `scrollTop` 300 px up.
  - Each changes only the expectation, to no stop plus scrolling on from the new top.
  - Each title says it keeps scrolling or keeps Scroll on.
  - All four are red under M1 with stops ["user"] (mutation-M1-round2.txt; round-1 M1 for D2/D3).
- **fileURLToPath fix.** It is limited to `resolveDir` in check-scroll.ts:521 and check-fit.ts:158. check-look-ahead.ts:225 already used fileURLToPath. check:scroll ran 3/3 unshimmed (exit 0, D2, D3, D7, P1 ok), and check:fit ran unshimmed (exit 0).
- **D1-D7 and P1 are present and pass on the head** (run-scroll-3.log, run-look-ahead-3.log), at both 360 and 390 px where required.
  - P1: seed 20261128, 500 inputs (250 offsets, 250 steps), worst 0.0000 px.
  - The mutation table covers the brief's three: M1 resume path, M2 leader scrollStart, M3 no-look-ahead-when-leading. M4-M8 are added on top. Every one turns its matching D case red.
- **Protected files and permissions.**
  - App.tsx, stage-bar.tsx, sheet.tsx, teach.tsx, quick-edit.* and worker/ are absent from numstat.
  - gig-state.ts is untouched, so `scrollStart` is still leader-only in `reduce`.
  - `scrollFrom` (gig-live.ts:700) returns early unless `leading`.
  - `moved` is handed to `runScroll` only when `leads` (hooks.ts:844).
  - Members stay on the `lookAhead` scroller, which hears no touch.
  - D6 asserts band rev, taps and sent are unchanged, and M4 turns it red.
- **Other checks on the head:** build 0, look-ahead 3/3 (61 ok), scroll-sync 13 ok, portable 0, one-copy 33 ok, stage 175 ok ("check:stage passed"), mirror 39 ok ("check:mirror passed").
- **src/:** no new strings on screen. The comments describe current behavior, not history. No new request, route or SQL.
- **QUESTIONS.md:** the entry is RESOLVED with the CoS ruling, 2026-11-28 4:05 PM ET. The stale "left as they were" wording now says round 1 left both cases and round 2 rewrote them.

Cook note after pass 2: the first nit (VERIFY.md:99) is fixed in the commit that writes this block. VERIFY.md is now this cook's blocks prepended to the merge base (e0e0402) copy, byte for byte. The p4-gig-corners lines came from #137 merging into origin after the branch point. That commit changes only VERIFY.md, so the src and scripts trees are the ones judged.

# scroll-drag-follow Opus judge pass 1 (on 9798722): VERDICT: FAIL

P2 | CLASS=state-machine | src/scroll-timing.ts:730 | When the leader touches the sheet without moving it, the leader's phone falls behind the band for good, and no check covers this. Traced in the diff: `tick` sets `last = now` and then returns while `held`, so band time that passes under the finger is dropped. On release, `lift` calls `resync()`, which reads the clock back from the unchanged `scrollTop`, so the leader's clock is the one from before the touch. Because `moved` is false, `settle()` never runs and no `scrollStart` goes out. The members keep adding band `dt` (the step key equals `seen`, so the else branch runs), so after a 300 ms tap the leader is 300 ms behind every other phone until the next step or remount. This is a regression from the base: there the leader was on the look-ahead scroller, and a touch with no move did nothing. It only shows in a gig, because solo has no band to drift from, which is what D2 wants. D4 and D5 only drive a 230 px drag, and the D2 to D4 cases never use a leader touch with no move, so no case would see it. Fix: either the leader's run keeps the band clock while held and resyncs to band time on a lift with no move, or any leader lift sends its place. Add a two-phone case that drives a leader touchStart, waits about 500 ms with no move, then touchEnd, and asserts that Sam and the leader stay within 2 px at band +20 s.
Fixed in c91c138 (see the round 2 self-check below).
# scroll-drag-follow round 2 self-check (branch cook/scroll-drag-follow, Nov 28 2026)

The CoS ruling (2026-11-28 4:05 PM ET) is applied. The two round-1 P1s are closed. Opus judge pass 1, on 9798722, found one P2, which is fixed below.
Logs are in `.verify-logs/r2/` (gitignored). They come from Windows Edge with no path shim, except check:gig (see the nits).

Fixed in round 2:
P1 (fixed) | CLASS=blocked | scripts/check-look-ahead.ts:745 | The case is rewritten to the resume rule as `outside a gig a touch keeps scrolling from where the sheet was`. It is ok on the head, and red under M1 with stops ["user"].
P1 (fixed) | CLASS=blocked | scripts/check-fit.ts:278 | The case is rewritten to the resume rule as `a manual scroll with no layout change keeps scrolling from the new top`. It is ok on the head, and red under M1 with stops ["user"], moved 0.00 px against 9.64.
P2 (fixed) | CLASS=state-machine | src/scroll-timing.ts:734 | Found by judge pass 1. A leader's touch that did not move the sheet dropped the band time under the finger, and the lift re-read the clock from the unchanged top, so the leader ran 5 s behind Sam for good. On a band phone the clock now keeps band time while held (`:734`), and a lift with no move keeps that clock instead of re-reading the top (`:697`). A real drag still re-reads the top and settles into one scrollStart, and solo D2 still holds under the finger. The new case `D4 at 360/390 px, a leader's touch that does not move the sheet keeps the leader with the band and sends no new place` (scripts/check-look-ahead.ts:951) is red at 9798722 (leader 4024 against Sam 4354) and ok on the head (4353 against 4353, scrollStart 2 then 2). M7 drops `:734` and M8 drops `:697`, and each turns that case red at both widths.
P3 (fixed) | CLASS=other | QUESTIONS.md:19 | The stale "left as they were" wording now says that round 1 left the cases and round 2 rewrote them.
P3 (fixed) | CLASS=other | VERIFY.md | Round 1 had replaced the earlier VERIFY.md blocks. They are kept word for word again, below this cook's blocks.

Nits:
P3 | CLASS=other | scripts/check-gig.ts:12 | This file is untouched and has the same `.pathname` resolveDir, so with no shim it dies in esbuild on Windows before it runs a case. The ruling allows the fileURLToPath fix only in check-scroll.ts, check-look-ahead.ts and check-fit.ts, so it is left alone. With the laptop's usual path shim it exits 0 (36 ok). It runs unshimmed on Linux.
P3 | CLASS=test-gap | scripts/check-look-ahead.ts:743 | The rewritten solo touch case asserts a direction (no step back, more than 2 px on in 2.5 s), not a pace. Its check:scroll twin, D2, pins the pace.
P3 | CLASS=other | src/scroll-timing.ts:734 | After a leader's still touch, the sheet steps forward on the lift by the band time it held, to rejoin the band. That is about 66 px for 1 s on this chart.

Round 2 proof (Windows Edge, `.verify-logs/r2/all2.log`):
- build exits 0.
- check:scroll exits 0 three times (D2, D3, D7 and P1 ok).
- check:look-ahead exits 0 three times (61 ok, 0 FAIL).
- check:fit, check:scroll-sync (13 ok), check:portable, check:one-copy (33 ok), check:stage (175 ok) and check:mirror (39 ok) exit 0.
- check:gig exits 0 under the shim (36 ok).
- `m1b.log` shows M1 red in check:fit, check:scroll (D2 and D3) and check:look-ahead (the rewritten touch case).
- `m78.log` shows M7 and M8 red, and `before-after.log` shows the new D4 case red at 9798722.
- 2026-11-28: check:gig Windows resolve fix 3d99913 (CoS); all checks re-run ok.

# scroll-drag-follow round 1 self-check (branch cook/scroll-drag-follow, Nov 28 2026)

Cook verdict: STOPPED on QUESTIONS.md, by the brief's rule "If an existing check other than the two rewritten cases is red after your change, do not edit it: write the case name and the reason in QUESTIONS.md, commit, and stop."
There is 1 P1 open (the ruling). No P0 or P2 is open. Pass 1 found one P2, which is fixed in 4497d3b and 545acd7 (see below).
Logs are in `.verify-logs/sdf/` (gitignored). Mutations are in `.verify-logs/sdf/mutate.mjs`, output `.verify-logs/sdf/mutate-final.log`.
The run was on a Windows laptop with Edge and the path shim. Linux was not run.

P1 | CLASS=blocked | scripts/check-look-ahead.ts:738 | `outside a gig a touch still stops the scroll` expects stops ["user"] on a solo touch with no move. Rule 1 and D2 make it stops []. It is red at 545acd7 in 3 of 3 runs, and green only under mutation M1 (the old stop). It was not edited, by the brief's rule. Needs Terry's ruling (QUESTIONS.md).
P1 | CLASS=blocked | scripts/check-fit.ts:278 | `a manual scroll with no layout change still pauses` expects a "user" stop after a hand scroll through scrollChart. Rule 1 and D3 make it resume. The file is not owned by the cook and was not edited. Needs the same ruling (QUESTIONS.md).

Fixed in pass 1:
P2 (fixed) | CLASS=edge-case | src/scroll-timing.ts:652 | A member phone that opened the gig again after a leader drag started its sheet at the top: Sam was at 168 px while the leader was at 3788. A fresh run took the band's last step as already seen. The new case `D5 ... a phone that opens the gig again` failed on 9147655 at 360 and 390 px. It is fixed by starting `seen` at null, and M6 proves it. bandStep is null after a song change, a stop, or a tempo carry, so a fresh run never takes an old step into a new song.
P2 (fixed) | CLASS=rules | scripts/check-look-ahead.ts:740 | The new drag cases first used the check's built-in library chart, which has real lyrics. D1 and D4 to D6 now run on a made-up chart with the same sections and chords.

Nits:
P3 | CLASS=other | src/scroll-timing.ts:740 | After release, the leader's sheet holds still until the new step's startAt, which is the 150 ms lead (more with a click running). Then it runs on with the band. D4 asserts that the leader stays where they let go, and D4/D5 asserts the run-on.
P3 | CLASS=other | src/scroll-timing.ts:742 | A resume above the chart's start closes that gap at the chart's own pace before the clock moves. D3 pins the pace at 11.17 px in 1 s.
P3 | CLASS=other | src/hooks.ts:198 | The leader's phone no longer sits on the look-ahead scroller. So any scroll written to the leader's sheet, by hand or by code such as a section jump that moves it, settles into one scrollStart from that place and no longer stops the scroll. check:stage is still green (175 ok, which includes the C22 section holds).
P3 | CLASS=test-gap | src/gig-live.ts:51 | With Scroll with the leader off, scrollFrom sends nothing and the leader's phone resumes locally with no look-ahead. No browser case drives scrollAlong=false. The guard is one condition, and the server's reduce refuses scrollStart with "scroll-off" anyway.
P3 | PRE-EXISTING | CLASS=rules | scripts/check-look-ahead.ts:351 | The base check reads `song.title` off a raw library record and runs its older cases on a built-in chart with real lyrics. This is untouched.
P3 | PRE-EXISTING | CLASS=other | check:ux-metronome-sheet, check:ux-sheet-controls-save | The first-chord font baseline (x 112.00 against 109.59) fails only on Windows Edge, on an untouched base as well.

Proof, case by case (Windows Edge, 360 and 390 px, real CDP touch events on #sheet-scroll):
- D1: red on 0436931 (stops ["user"]), ok on 545acd7 at 390 and 360. Red under M1.
- D2 and D3 (the rewritten check:scroll cases): red on 0436931 with stops ["user"], meaning scroll still stops. ok on 545acd7. Red under M1.
- D4: red on 0436931 ("Looking ahead", glide back from 2437 to 2208). ok on 545acd7. Red under M1 and M3.
- D5: red on 0436931 (0 scrollStart sent). ok on 545acd7 (1 sent, Sam within 2 px). Red under M1, M2 and M3. The reopen variant is red on 9147655 and under M6.
- D6: ok on the base and on 545acd7 (looks ahead, back in about 332 ms, band rev, taps and sent unchanged). Red under M4. The 46 existing member cases are still green.
- D7: ok on the base and on 545acd7 (grab ["user"], scroll ["user"]). Red under M5.
- P1: seed 20261128, 500 inputs (250 offsets, 250 fromSec steps), worst 0.0000 px. Red on 0436931 and under M1.
- No App.tsx diff. scrollStart is still leader-only (gig-state.ts MAY, untouched). Only a phone with `leading` gets `moved`. A member's run gets no `moved`, so a member drag never moves the band (D6 sent and taps unchanged, M2 and M4).
Nits:
P3 | CLASS=other | scripts/ci-check-seconds.json | Carried from pass 9, unchanged. No check:setlist-builder entry (grep count 0), so the shard plan uses the 60 s default for a multi-minute check. The brief leaves the weight to CoS.
P3 | CLASS=other | src/setlist-builder-model.ts:67 | Carried from pass 8, unchanged. dragHoldReady is exported and never called; the component's own setTimeout starts the drag. No behavior differs.
P3 | CLASS=other | src/library-lists.tsx (the Suspense around SetlistBuilder) | The fallback is null, so a builder script that hangs (it neither loads nor fails) shows nothing after the tap until the browser gives up. Only a first open with the script missing from the cache and a stalled network can hit this; offline, the cache serves the script (B34).
P3 | CLASS=other | src/library-lists.tsx (MESSAGES.notLoaded) | "The setlist builder couldn't load" uses the words "setlist builder", which the player sees nowhere else. B33 pins the sentence.

# p6-setlist-builder deep fix (answers the verify FAIL at 999b286, Opus 5.5, Nov 28 2026)
Laptop Edge. Logs are in `.verify-logs/deep136/`, which is gitignored.
- P2 state-machine, src/lazy-sheet.tsx:22, fixed.
  - Cause: lazySheet kept one AbortController per sheet kind, and only the Close wrapper it handed to `Waiting` and `Unloaded` aborted it. Any other way out (Back, another tab, a tap before the 400 ms note, an account change) left the reload armed.
  - Fix: each try is one `Attempt` (lazy component, AbortController, `loaded`). The open `LazySheet` owns it. Its unmount, whatever the cause, aborts a try that has not loaded and starts a fresh one. That replaces the Close wrapper, because Close unmounts the sheet too. The abort waits one microtask, so StrictMode's dev remount does not end a try.
  - `Waiting` is now required. Import files has "Opening Import files…" with a Close, and it shares `ImportNote` with its couldn't-load words.
- Test first, committed before the fix (42d5a42, 68ed8ba).
  - check:setlist-builder B41 shares B36's two builds. It reloads the page, publishes the first deploy again under it, and slows build.json to 3 s. Then it taps a setlist name and leaves for My Songs, once with the note showing and once before it shows. Each time it waits 6 s, and then it needs a next tap that still reloads onto the published deploy.
  - At 999b286's src, B41 is red: "with the note showing: My Songs stays as the player left it, with no reload under them", 40 other cases ok (`red2-setlist-builder.log`). The first draft went red for a wrong reason (B36 had already loaded the builder script into the page), so 68ed8ba reloads first (`red-setlist-builder.log`).
  - check:song-import adds "when the sheet's code is slow to arrive". It holds song-import-*.js with Fetch, then needs "Opening Import files…", a Close back to My Songs, and the sheet on the next tap. At 999b286 it is red: "timed out waiting for a note that Import files is on its way" (`red-song-import.log`).
- After the fix (29ddd76):
  - check:setlist-builder exits 0 with 41 ok (`green-setlist-builder.log`, `green2-setlist-builder.log`).
  - check:song-import: both Import note cases pass, 57 ok. Its one FAIL is perf 2 (11170 ms at 4x CPU), which is red at 999b286 too (11640 ms) and is a known laptop-only slowness. CI passed it at 999b286.
  - Mutant: deleting `attempt.stop.abort()` turns B41 red with the same words (`mutant-no-abort.log`). Run again with B41's two variants swapped, it is red on "before the note shows" too (`mutant-swapped.log`, 40 ok). Restored.
  - check:setlist-code exits 0 with 11 ok, through a temp copy that swaps `.pathname` for `fileURLToPath`, since the stock check cannot run on Windows. The copy is deleted. check:chordpro-phone (18 ok), check:join-links (14 ok), check:one-copy, check:portable and check:ci-shard each exit 0.
  - Not measured: no browser case for Import files leaving while a reload waits. It shares the `LazySheet` unmount path B41 covers, so that is inferred. The microtask wait for StrictMode is inferred too, since the checks run production builds.
  - check:setlist-builder took 2 m 44 s here, against 2 m 26 s at 999b286. The CI weight stays at 91 s.
- P2 ledger: EC-38 in C:\Users\guard\cooks\EDGE-CASES.md, "a lazily loaded chunk deleted by a deploy under an open page". It names B36, B41 and this P2. The copy from before the row is `EDGE-CASES.md.bak-p6-setlist-builder-deepfix-20261128`.
- P3 test-gap, check-setlist-code.ts:400, fixed. The private-copy assertion waits for `.setlist-builder[role=dialog]`, so it cannot pass on the couldn't-load sheet.
- P3 left as they are:
  - After the reload the tapped sheet does not reopen. That would need the target carried across a reload, and nothing is lost.
  - `publishedBuild()` has no timeout. That is pre-existing, in src/app-build.ts, which p6-update-now owns. It now makes only the wait longer, never a stray reload, since leaving aborts.
  - The QUESTIONS.md duplicate-tick mutation and the real-touch gap are carried, still open.

Corrective retry at f97ffd4 (Deep verify run 46170184729 red on check:song-import; Opus 5.5 on the laptop, Edge; logs in .verify-logs/ci-retry/, gitignored).
- The red line, both CI attempts: "FAIL perf 1. the main script stays within 15 KB gzipped of the branch point: 242.38 KB is within 242.3 KB". The laptop build at f97ffd4 gives the same 242.38 KB; check:song-import exit 1 here with that one FAIL and 56 ok. The builder sat in the main script, and the merge with mls-int-20261113 took the shared budget 0.08 KB over.
- Test first: check:setlist-builder B33 (added, no existing case edited) reads the served main script, blocks the builder script with the service worker bypassed, and taps + New setlist twice. At f97ffd4 it is red for the right reason: "the main script index-DD8g3Rfw.js holds the builder's words", with the other 32 cases ok.
- Fix: src/library-lists.tsx loads SetlistBuilder with lazy() under Suspense, the shape song-editor.tsx uses for Import files. setlist-builder.css stays a static import, since it also styles + New setlist and the name buttons. A script that cannot load shows "The setlist builder couldn't load. Check your connection and try again." (MESSAGES), with Escape and the close button, and the next tap loads again. Main script 238.78 KB gzipped (3.52 KB under the budget), builder script 4.55 KB.
- After: npm run build exit 0; check:setlist-builder exit 0 three runs in a row (33 ok each, 103 to 104 s); check:song-import exit 0 (57 ok, perf 1 at 238.78 KB); check:setlist-code, check:chordpro-phone, check:join-links, check:storage, check:library-consistency, check:phone-layout, check:search, check:screens, check:backup, check:portable and check:one-copy each exit 0.
- Mutant: the fallback's close without a fresh lazy() turns B33 red ("timed out waiting for the builder on the next tap"); restored. The static import (f97ffd4 itself) is the other mutant.
- Two cases added after the fix (test only). B34: with the service worker in control, the network emulated offline and an /api/ probe answering "no network", a reload and + New setlist open the real builder, and its script's resource entry has workerStart > 0. The probe has to be /api/, because the worker's own fetch is not emulated. B35: the couldn't-load sheet at 360 px, day and stage themes: Close at least 44 px, no sideways scroll, on screen, titled, and Escape closes it. Mutant: vite.config.ts leaves the builder script out of the precache, and B34 goes red ("timed out waiting for the builder script in the phone's cache"); restored.
- Other checks that read built assets or open the Setlists screen, run on the fix: check:legal-audit, offline, guest, list-rows, new-song, ux-chat-rooms, ux-collapse-everywhere, ux-invite-links, ux-layout-fix, ux-scroll-sync, ux-shell-settings, ux-theme-sweep and view-pill each exit 0. check:update-now exits 1 on the laptop. U12 ("the prompt slides in when motion is allowed") is red with the f97ffd4 library-lists.tsx too: laptop Edge reports reduced motion, and CI passed check:update-now at f97ffd4. U1 read "(no join yet)" once and passed on the one rerun; the rerun's only FAIL is U12.
- EDGE-CASES row for this round: EC-28.

# Judge pass 10 at f97ffd4 (its PASS was overtaken by the Deep verify above)
Judge pass 10 evidence (Opus, deep, f97ffd4, laptop Edge; logs in .verify-logs/judge10/, gitignored).
- Pass 9 P2 fixed. Mojibake byte count (â€, âœ, Â·) is 0 in QUESTIONS.md at ef161db, origin e0e0402 and HEAD, and 6 at a7530a2. QUESTIONS.md lines at HEAD found in neither parent: 0. `git diff --numstat origin/mls-int-20261113...HEAD` shows 0 deletions in QUESTIONS.md and VERIFY.md.
- Pass 9 P3 (VERIFY.md history) fixed by the same numstat. The 4 mojibake hits left in VERIFY.md at HEAD all sit in quoted finding text the cook wrote (lines 2, 4, 19, 20 of the pre-pass-10 file), not in upstream lines.
- The fix commit f97ffd4 touches only QUESTIONS.md and VERIFY.md. Against 71b65bc (judge pass 7 PASS), the branch's own non-md files differ only in package.json, and those are the two merged-in lines (check:ci-shard, check:update-now). The scripts at HEAD are the exact union of 71b65bc and origin, with no key changed.
- Merge seam. Upstream changed 17 files since the old base. They overlap this branch only in QUESTIONS.md, VERIFY.md and package.json. No merged-in src file imports the storage helpers this branch adds (saveOwnSetlist, removeOwnSetlist, isBuiltInSetlist); gig-live.tsx imports only savePersonal.
- Weakened checks: none. check-chordpro-phone, check-join-links and check-setlist-code only move the path to Show code into the builder (brief line 122). The Secret set "no Show code" assert now reads the builder, where the button lives.
- EDGE-CASES row for this fix round: EC-27 in cooks/EDGE-CASES.md. fix-mojibake/case.mjs exits 1 at a7530a2 ("2 deleted") and 0 at HEAD.
- Hands-on run of the riskiest path (brief "Live run"). After `npm run build` at HEAD (exit 0), .verify-logs/fix/live-run.ts ran on the merged build at 360 px, signed out, with real touch events, and exit 0. Results: after add ["Neon Moon","The Middle"], after drag ["The Middle","Neon Moon"], after reload the same; both songs still in My Songs; signed in, the Setlists screen has no Show code; page errors []. The 360 px light and dark shots in .verify-logs/judge10/shots show rows with title, artist, key and tempo, and the picker shows "Already in this setlist".
- Not rerun: the cook's named checks (proven at this commit; src and scripts are byte-equal to a7530a2) and the earlier mutation runs (src unchanged since pass 7).

# Judge pass 9 at a7530a2 (superseded by pass 10 above; its verdict was FAIL)
P2 | CLASS=other | QUESTIONS.md:146 | Merge a7530a2 mojibakes upstream text: lines 146, 147, 151 and 277 read `â€¦` where both parents (ef161db and origin/mls-int-20261113 e0e0402) have `…`. Repro: `git show <ref>:QUESTIONS.md | grep -c $'\xc3\xa2\xe2\x82\xac'` gives 0 at both parents and 4 at a7530a2. So `git diff origin/mls-int-20261113...HEAD -- QUESTIONS.md` has 4 `-` lines that rewrite the p6-update-now and p2-song-info entries, and merging this PR would corrupt the shared log on mls-int. Fix: take origin's bytes for those 4 lines, and line 217 of the history below (see Nits).
Nits:
P3 | CLASS=other | VERIFY.md (history, ci-shard-balance section) | Same merge mojibake in one line: "planned at 60 s; â€¦" where origin has "…". It is the only `-` line in the VERIFY.md diff against origin. Kept verbatim below, so the fix round restores it with QUESTIONS.md.
P3 | CLASS=other | scripts/ci-check-seconds.json | New with the merge seam. check:ci-shard (merged in) gives exit 0, but it warns `unrecorded check:setlist-builder (default 60 s)`, and the real check takes minutes. The brief leaves the weight to CoS, so this is a heads-up for the shard plan, not a defect here.

Judge pass 9 evidence (Opus, deep, a7530a2, laptop Edge; logs in .verify-logs/judge9/, gitignored).
- a7530a2 merges e0e0402 into ef161db. The only files where the merge result differs from both parents are QUESTIONS.md, VERIFY.md and package.json. package.json differs from origin by the one `check:setlist-builder` line, and check:ci-shard sees all 108 check scripts once. The 9 other branch files are byte-equal to ef161db, which judge pass 7 and pass 8 found PASS at the same src tree.
- The merged-in upstream src (app-build, gig-check-in, gig-live, server-link, vite publishBuildId, worker/room.ts) has no line that names a setlist, storage or the library. `tsc --noEmit -p .` and `tsc -p worker --noEmit` both give exit 0.
- Rerun because it covers both sides of the merge: check:ci-shard, exit 0 (ci-shard.log).
- Hands-on run at the merge head. dist was 18 minutes older than the merge commit, so I ran `npm run build` again (exit 0, dist now carries build.json from the Update now code). Then I ran the judge 8 touch probe at 360 px, signed out, with real touch (probe-rename-then-act.ts). A rename plus Remove, and a rename plus hold-drag, both hold after a reload. Both songs stay in My Songs and the page has no errors: exit 0, 11 ok (probe.log).
- Weakened checks: none. The diff against the base removes 5 script lines, and each one only moves the path to Show code into the builder, keeping the same assert as the brief allows. No change in worker/, .github, src/App.tsx, src/styles.css or src/backup.ts. No SQL, no role route and no new fetch, so the sql-injection and auth-check classes do not apply.
- Not rerun: the cook's named checks (given as proven at this commit) and the earlier judges' mutation runs (src unchanged since 858e9ad).

# p6-setlist-builder self-check fix pass (answers judge pass 9, Opus, Nov 28 2026)

The P2 is in the merge, not the code. Merge a7530a2 wrote 9 upstream lines back as mojibake, and this round puts the parents' bytes back. No file under `src/`, `scripts/`, `worker/` or `package.json` changed. Logs in `.verify-logs/fix-mojibake/` (gitignored).

- P2, QUESTIONS.md:146. The judge's grep matches only the `â€` prefix, so it found the 4 `…` lines. The merge mojibaked 7 QUESTIONS.md lines: 146, 147, 151 and 277 (`…`), 290 (`✓`), 635 (`▸`) and 740 (`·`, inside a quoted assert). `git diff --numstat origin/mls-int-20261113 HEAD -- QUESTIONS.md` read 38 added and 7 deleted. The case is `.verify-logs/fix-mojibake/case.mjs <ref>`. For each of QUESTIONS.md and VERIFY.md it takes the lines of a7530a2 that appear in neither parent. The candidate must hold none of them, its diff against origin must delete no line, it must have no BOM, and its line endings must be what git writes (LF in a blob, CRLF in the worktree). At a7530a2 it gives exit 1: QUESTIONS.md holds 7 of 7 and deletes 7, VERIFY.md holds 2 of 2 and deletes 2 (`red-head.log`). At origin e0e0402 it gives exit 0. The fix is `fix.mjs`. It decodes each bad line run by run (the cp1252 reading of UTF-8 bytes) and stops unless the result is a line one parent holds word for word. It wrote Node buffers with CRLF, not a PowerShell pipe. It restored 7 lines and 2 lines. After the fix the case gives exit 0 on the worktree and on the commit (`green-worktree.log`, `green-head.log`).
- P3, VERIFY.md ci-shard-balance section. Fixed with the P2. The merge mojibaked 2 VERIFY.md lines, not 1: "planned at 60 s; …" and "hashes to the expected 96f37f60…". The second one is a bullet-free table line, and the first is a `- ` bullet, which a `^-[^-]` grep skips. Both now match origin. The judge pass 9 block above quotes `â€¦` on purpose, and those 2 quotes stay.
- P3, scripts/ci-check-seconds.json. Not changed. The brief leaves the check's weight to CoS. check:ci-shard plans check:setlist-builder at the 60 s default, and the real check takes 65 to 91 s on this laptop (fix rounds above).
- After the fix, the files where the branch differs from origin are the same 12 as at a7530a2. QUESTIONS.md and VERIFY.md now only add lines, with no deletions. package.json differs by the one `check:setlist-builder` line. `git diff --stat a7530a2 HEAD` names only QUESTIONS.md and VERIFY.md.
- EDGE-CASES row EC-27. A merge rewrites upstream lines it should only carry. `.verify-logs/fix-ec/edge-rows.sh` gained a tenth line for it. Its own matcher needs a7530a2, the case path and the word mojibake, because no check:setlist-builder case catches this class. It was red before the row (`red-edge-rows.log`, exit 1, last row EC-26) and green after (`green-edge-rows.log`, exit 0, last row EC-27). The file is in no repo. Its copy from before the row is `EDGE-CASES.before.md`.
- Not rerun: the browser checks. src and scripts are byte-equal to a7530a2, so judge pass 9's run at that tree still holds.

# Judge pass 8 at 71b65bc (superseded by pass 9 above; its verdict was PASS)
VERDICT: PASS
Nits:
P3 | CLASS=other | src/setlist-builder-model.ts:67 | New. `dragHoldReady` is exported and never called. The component starts a drag from its own setTimeout (setlist-builder.tsx:384), so the brief's three-state machine is only partly in the model. No behavior differs.
P3 | CLASS=state-machine | src/setlist-builder.tsx:383 | New, read only, not run. A second finger landing on another row mid-drag replaces the drag with a press (no guard on activePointerRef at :376), and the first row keeps its pointer capture. The first finger's lift then saves nothing. No data is lost.
P3 | CLASS=other | C:\Users\order\cooks\reports\REPORT-ab-gemini-p6-setlist-builder.md | New. The report stops at 875b157. B30, B31 and B32 and their rounds are only in VERIFY.md and EDGE-CASES EC-24 to EC-26.
P3 | CLASS=test-gap | scripts/check-setlist-builder.ts:1530 | Carried from pass 7 (S6, sendable friend copy). Equivalent today.
P3 | CLASS=stale-ui | src/setlist-builder.tsx:156 | Carried. Phone B's rename while Phone A types, last edit wins. Owner question in QUESTIONS.md.
P3 | CLASS=test-gap | src/setlist-builder.tsx:162 | Carried (C2/C3 guard clauses).
P3 | CLASS=test-gap | src/setlist-builder.tsx:548 | Carried (Close mousedown preventDefault, Safari only, EC-21).
P3 | CLASS=test-gap | src/setlist-builder.tsx:601 | Carried ("My Songs has no songs yet." unreachable).
P3 | CLASS=stale-ui | src/setlist-builder.tsx:726 | Carried (+ Add songs clears the name error).
P3 | CLASS=other | src/storage.ts:661 | Carried (missing setlist or non-local ref shows the full-phone words, unreachable).
P3 | CLASS=test-gap | scripts/check-setlist-builder.ts:1316 | Carried (B31 Add step list assert, equivalent).
P3 | CLASS=other | src/setlist-builder.tsx:469 | Carried (confirmed delete calls onClose twice).
P3 | PRE-EXISTING | src/storage.ts | Carried (per-account built-in setlist stored as an own item).
P3 | PRE-EXISTING | scripts/check-setlist-code.ts:41 | Carried (`.pathname` root is base code).
P3 | CLASS=other | ac4fa2e | Carried (commit 1 message says B1-B14, holds B1-B19).
P3 | CLASS=ui-rule | QUESTIONS.md | Carried owner decisions: UI rules 1 and 3, and B25 for the B6 ticked-duplicate mutation.

Judge pass 8 evidence (Opus, deep, 71b65bc, laptop Edge; logs in .verify-logs/judge8/, gitignored).
- Brief walked case by case. GOAL, the four model functions, the three drag states, the two storage helpers plus `isBuiltInSetlist`, "already in" as `songRefs.includes(ref)`, moves and removes by place, and every empty and error line in MESSAGES all match the brief. B1-B19 fail-before is in the report (harness log, 19 FAIL for the stated reasons).
- Weakened checks: none. `git diff ac4fa2e HEAD -U0 -- scripts/check-setlist-builder.ts` has 796 added lines and no removed line. The edits to check-setlist-code, check-chordpro-phone and check-join-links only open the builder before Show code. Every assert is kept, and check-setlist-code adds one closeSheets().
- Hands-on run of a path no earlier pass drove, real touch at 360 x 780, signed out (.verify-logs/judge8/probe-rename-then-act.ts). R1 types a new name and taps Remove on row 2, so the blur save and the remove land in one tap. R2 types a new name, hold-drags row 2 above row 1 with no blur, then taps + Add songs. Both hold after a reload, both songs stay in My Songs, no page errors: exit 0, 11 ok. Probe proof: mutant M1 (leaving the box saves nothing) turns R1 red, "Probe Set" stays (probe-M1-blur-saves-nothing.log). src was restored with git checkout and dist rebuilt. `git status` shows only VERIFY.md.
- CSS uses theme tokens only, every control has a 44 px floor, and reduced motion turns off the row transition (setlist-builder.css:383).
- No worker/ change, no SQL, no role route, and no new fetch. sql-injection and auth-check do not apply.
- Not rerun: the cook's named checks (given as proven at this head) and the earlier judges' mutation runs. src/ has not changed since 858e9ad, and the check only grew.

# Judge pass 7 at 71b65bc (same head; its verdict was PASS)
VERDICT: PASS
Nits:
P3 | CLASS=test-gap | scripts/check-setlist-builder.ts:1530 | New. B32 seeds only a private copy (canSendOn false), and no case saves a sendable friend copy. Mutant S6 keeps the mark only when canSendOn is false (storage.ts:662), so a reorder of a sendable copy drops its setlistCopyId lineage, and check:setlist-builder still gives exit 0, 32 ok (.verify-logs/judge7/). The real line is one unconditional spread, so S6 adds a branch the code does not have. Equivalent today.
P3 | CLASS=stale-ui | src/setlist-builder.tsx:156 | Carried. While Phone A types, a Phone B rename changes the heading but not the box, and leaving the box saves A's name over B's (last edit wins). Owner question at the top of QUESTIONS.md.
P3 | CLASS=test-gap | src/setlist-builder.tsx:162 | Carried. The guard's same-id and focus clauses survive deletion (C2/C3). Equivalent today.
P3 | CLASS=test-gap | src/setlist-builder.tsx:548 | Carried. The Close button's mousedown preventDefault matters only on Safari. No Edge or Chrome case can fail for it (EC-21).
P3 | CLASS=test-gap | src/setlist-builder.tsx:601 | Carried. The picker's "My Songs has no songs yet." is unreachable with 15 built-in songs.
P3 | CLASS=stale-ui | src/setlist-builder.tsx:726 | Carried. "+ Add songs" clears the name error. The rejected name is already reset, so nothing is lost.
P3 | CLASS=other | src/storage.ts:661 | Carried. A missing setlist or a non-local ref also returns false and shows the full-phone words. Unreachable today.
P3 | CLASS=test-gap | scripts/check-setlist-builder.ts:1316 | Carried. B31's Add step does not assert the list after the refused Add. Equivalent: the picker replaces the rows while it is open.
P3 | CLASS=other | src/setlist-builder.tsx:469 | Carried. A confirmed delete calls onClose twice. Harmless today.
P3 | PRE-EXISTING | src/storage.ts | Carried. Per-account mode: a built-in setlist one account edited is stored as an own item under the built-in id.
P3 | PRE-EXISTING | scripts/check-setlist-code.ts:41 | Carried. The `.pathname` root is base code. Linux Deep verify is its gate.
P3 | CLASS=other | ac4fa2e | Carried. Commit 1's message says B1-B14 but holds B1-B19.
P3 | CLASS=ui-rule | QUESTIONS.md | Carried owner decisions: UI rules 1 and 3 against the brief's words, and B25 standing in for the B6 "ticked duplicate" mutation.

Judge pass 7 evidence (Opus, deep, 71b65bc, laptop Edge; logs in .verify-logs/judge7/, gitignored).
- The pass 6 P2 is fixed. ba28daf adds B32. It seeds setlist 909 with a private copy mark, ArrowDowns a handle and renames it. It deep-equals the stored mark after each save and after a reload, and it needs no Show code while signed in. Read through the real reader (`readLibraryFromRaw`, check:363).
- Hands-on run of the riskiest path, the judge's own mutant on a fresh git-archive tree of 71b65bc (.verify-logs/judge7/mutate.mjs). S3 (the save drops the copy spread) gives exit 1, 31 ok, and B32 "a reorder keeps the copy mark" is the only FAIL. At 0278bc3 the same mutant gave exit 0, 31 ok (judge6). S6 survives (see the nit). The junction was removed first, then the tree. node_modules (70 entries) and `git status` are unchanged.
- The fix round changed only scripts/check-setlist-builder.ts (+66/-0) and VERIFY.md. `git diff 0278bc3 71b65bc -U0 -- scripts` has no removed line. Nothing changed in src/, worker/, package.json or .github. B32 deletes 909 at the end, so later cases start where they did.
- EDGE-CASES row EC-26 is in C:\Users\order\cooks\EDGE-CASES.md and names this round, ba28daf and B32.
- No worker/ change, no SQL and no role route, so the sql-injection and auth-check classes do not apply.
- Not rerun: the cook's named checks at this commit (given as proven), and the brief's three storage mutations (src/storage.ts unchanged since 439a1e6, the check only grew, so the earlier kills by judges 2, 4 and 5 still hold).

# Judge pass 6 at 0278bc3 (superseded by pass 7 above; its verdict was FAIL)
VERDICT: FAIL
P2 | CLASS=data-shape | src/storage.ts:662 | No case covers the brief's "save an own setlist's name and song ids keeping its `copy` mark". Change the line to `{ id, name, songIds }` (drop the copy spread): check:setlist-builder 31/31 ok and check:setlist-code 11/11 ok. Under that mutant, open "Private Copy Set" (copy canSendOn false, seeded at check:498), ArrowDown its first handle, close and reload. Its builder then offers Show code (setlist-builder.tsx:737), and the setlistCopyId lineage is gone (setlist-code.tsx:127, :206). At 0278bc3 the same steps keep the mark and show no Show code. Logs: .verify-logs/judge6/.
Nits:
P3 | CLASS=stale-ui | src/setlist-builder.tsx:156 | Carried. While Phone A types, a Phone B rename changes the heading but not the box, and leaving the box saves A's name over B's (last edit wins). Owner question at the top of QUESTIONS.md.
P3 | CLASS=test-gap | src/setlist-builder.tsx:162 | Carried. The guard's same-id and focus clauses survive deletion (C2/C3). Equivalent today.
P3 | CLASS=test-gap | src/setlist-builder.tsx:548 | Carried. The Close button's mousedown preventDefault matters only on Safari. No Edge or Chrome case can fail for it (EC-21).
P3 | CLASS=test-gap | src/setlist-builder.tsx:601 | Carried. The picker's "My Songs has no songs yet." is unreachable with 15 built-in songs.
P3 | CLASS=stale-ui | src/setlist-builder.tsx:726 | Carried. "+ Add songs" clears the name error. The rejected name is already reset, so nothing is lost.
P3 | CLASS=other | src/storage.ts:661 | New. saveOwnSetlist also returns false for a missing setlist or a non-local ref, and every caller shows the full-phone words for it. Unreachable today: every library song gets a local/ ref (storage.ts:169, :172), and a vanished setlist closes the builder (setlist-builder.tsx:171).
P3 | CLASS=test-gap | scripts/check-setlist-builder.ts:1316 | New. B31's Add step does not assert the builder list after the refused Add. Equivalent today: the list is drawn from the stored setlists prop, with no local copy to go stale.
P3 | PRE-EXISTING | src/storage.ts | Carried. Per-account mode: a built-in setlist one account edited is stored as an own item under the built-in id.
P3 | PRE-EXISTING | scripts/check-setlist-code.ts:41 | Carried. The `.pathname` root is base code. Linux Deep verify is its gate.
P3 | CLASS=other | ac4fa2e | Carried. Commit 1's message says B1-B14 but holds B1-B19.
P3 | CLASS=ui-rule | QUESTIONS.md | Carried owner decisions: UI rules 1 and 3 against the brief's words, and B25 standing in for the B6 "ticked duplicate" mutation.
P3 | CLASS=other | src/setlist-builder.tsx:469 | New. A confirmed delete calls onClose, then the vanished-setlist effect (:170) calls it again. Harmless today: closeBuilder only clears state and refocuses.

Judge pass 6 evidence (Opus, deep, 0278bc3, laptop Edge; logs in .verify-logs/judge6/, gitignored).
- The code is right. The gap is in the tests. saveOwnSetlist keeps `copy` (storage.ts:662), but the only private-copy case (B9, check:1491) opens the builder and never saves it. Every direct saveOwnSetlist call (B25, B28, B29, B30) uses a setlist with no copy mark.
- Mutant S3 ran in a git-archive tree of 0278bc3 via .verify-logs/judge6/mutate.mjs. S0 baseline: check:setlist-builder exit 0, 31 ok. S3: exit 0, 31 ok. S0 and S3 for check:setlist-code: exit 0, 11 ok each (mutate.log).
- Hands-on run of the riskiest path: a friend's private copy that the player reorders. probe-copy.mjs adds one case to the scratch check only, after B9's private-copy lines. It ArrowDowns the first handle, reloads, reads leadSheetsLibraryV2 and reopens the builder. At S0 the copy id is stored and Show code is absent. At S3 the copy id is gone and Show code is offered, and only that probe case turns red (probe.log, probe/). The scratch tree was removed junction first. The worktree's src, scripts and node_modules are untouched.
- Rerun not needed for the brief's three storage mutations (songs lost on remove, songs lost on delete, a refused write ignored). src/storage.ts has not changed since 439a1e6. scripts/check-setlist-builder.ts has only gained lines since 85b7625 (`git diff 85b7625 0278bc3 -U0` has no `-` hunks). So the judge2 and judge4 kills of M6 (B8), M7 (B11) and M11 (B14), and the judge5 kills of S1 and S2, still hold.
- Step 1 to 6 walk: B1-B31 exist, no existing assertion is removed or loosened (the three other check edits only change the path to Show code), package.json adds only check:setlist-builder, and there is no worker/ change, SQL or role route.

# p6-setlist-builder self-check fix pass (answers judge pass 6, Opus, Nov 28 2026)

The P2 is a test gap. The judge read `saveOwnSetlist` and found it right, and so did this round, so the fix is a case and no product change. The case passes at head by design, and mutation is its proof. No file under `src/`, `worker/` or `package.json` changed. Logs in `.verify-logs/fix-copy/` (gitignored), laptop Edge with the path shim (`.verify-logs/fix-p3/run.mjs`).

- P2, CLASS=data-shape, src/storage.ts:662. New case B32 "a friend's private copy keeps its copy mark when reordered and renamed", committed alone in ba28daf. Signed in, so Show code would appear if the mark went. It seeds its own setlist 909 with `copy: { id: "copy-priv-909", canSendOn: false, from: { name: "Dana" } }`. It presses ArrowDown on the first handle and needs the new order stored and the stored mark deep-equal to the seed. It then types " Live" and leaves the box, and needs the new name stored with the mark still deep-equal. After a reload the order, the name and the mark all hold, and the builder still offers no Show code. The case then deletes 909, so later cases start where they did. At head: exit 0, 32 ok, three runs in a row (`head-b32-1..3.log`). Mutations (`mutate.mjs`, `mutate.log`, `mutate-S5.log`) edit one src file in place and restore it byte for byte (`restored: true`, no src change in `git status` after). S3, the judge's mutant (drop the copy spread): exit 1, 31 ok, B32 the only FAIL, "a reorder keeps the copy mark". S4 (keep the copy id but set `canSendOn: true`): exit 1, 31 ok, B32 the only FAIL, the same line. Both stop before B32's Show code lines, so S5 proves those lines alone. It makes `src/setlist-builder.tsx:737` offer Show code whatever the mark says, and gives exit 1, 30 ok, with B9 "private copy has no Show code button" and B32 "a private copy offers no Show code before any save". At the committed head 777b28a, all exit 0: check:setlist-builder (32 ok, `head-b32-4-at-777b28a.log`), check:portable, check:one-copy, check:setlist-code (`summary.tsv`). B32 is the first case that writes while signed in before the Phone B setup. That setup calls `syncPhoneA()` (scripts/check-setlist-builder.ts:1639), which forces a backup and waits for a new stamp before Phone B syncs, so B32's writes are flushed first, and 909 is gone either way.
- EDGE-CASES row EC-26. It covers a save that rebuilds a stored item from its arguments and drops a field no case reads. `.verify-logs/fix-ec/edge-rows.sh` gained a ninth line for it. It was red before the row (`red-edge-rows.log`, exit 1, last row EC-25) and green after (`green-edge-rows.log`, exit 0, last row EC-26). The file is in no repo. Its copy from before the row is `EDGE-CASES.before.md`.
- P3 new, scripts/check-setlist-builder.ts:1316, B31's Add step does not assert the builder list. Tried and reverted. An assert that the list on screen is the stored list failed at head (`wrong-b31-add-assert.log`), because the picker view replaces the list while it is open (the `view === "picker"` branch at src/setlist-builder.tsx:582 renders `.setlist-picker` instead of the rows, read in the code; the assert's message did not print the value it read). After a refused Add, no list is on screen to go stale. The judge called it equivalent, and that holds. The stored list is pinned by the byte-equal raw read, by the room-again Add and by the after-reload list.
- P3 new, src/storage.ts:661. Not changed. A missing setlist or a non-local ref also returns false and shows the full-phone words. Neither is reachable today, for the judge's reasons, and giving each its own words would be a product change with no case that can reach it.
- P3 new, src/setlist-builder.tsx:469. Not changed. The second onClose from the vanished-setlist effect only clears state that is already clear and refocuses, so nothing changes on screen.
- Carried P3s, none changed, each for the reason given in the pass 4 fix section below: :156 (owner question in QUESTIONS.md), :162 (equivalent clauses), :548 (Safari only, EC-21), :601 (unreachable with 15 built-in songs), :726 (the rejected name is already reset), storage.ts per-account built-in ids and check-setlist-code `.pathname` (pre-existing), ac4fa2e's message (history not rewritten), and UI rules 1 and 3 plus B25 (owner decisions in QUESTIONS.md).

# Judge pass 5 at 0278bc3 (superseded by pass 6 above; its verdict was PASS)

Judge pass 5 evidence (Opus, deep, 0278bc3, laptop Edge; logs in .verify-logs/judge5/, gitignored).
- Both pass 4 P2s are fixed. B31 (413e9e4) refuses rename, ArrowUp, ArrowDown, Remove, Add, Yes, delete and New setlist Save in turn. Before each write the builder is reopened and must show no words, so words left by one step cannot pass the next. The cook's ten mutants (R1, R2, R2a-R2f, R3, R4) each exit 1 with B31 the only FAIL (.verify-logs/fix-refusal/mutate.log, restored: true). EDGE-CASES EC-25 records the fix round.
- Diff since a6e8602: scripts/check-setlist-builder.ts +165/-0 (B31 and its name in BROWSER_CASES) and VERIFY.md +42. No line is removed from any check. The other check edits (check-setlist-code, check-chordpro-phone, check-join-links) are unchanged since pass 2 and only change the path to Show code, as the brief allows. package.json adds only the check:setlist-builder line.
- No worker/ change, no SQL, no role route. The sql-injection and auth-check classes do not apply.
- Hands-on run of the riskiest path: refused writes at the storage layer. The cook's mutants all edit setlist-builder.tsx, so two new ones in a git-archive tree of 0278bc3 (.verify-logs/judge5/mutate.mjs). S0 baseline: exit 0, 31 ok, 91 s. S1 (removeOwnSetlist ignores a refused writeRaw, so a refused delete reads as done): exit 1, B31 "delete: a refused delete keeps the builder open". S2 (saveOwnSetlist ignores a refused writeRaw): exit 1, B14 and B31 "rename: a refused write shows the words". The scratch tree was removed junction first. The worktree's node_modules and src are untouched.
- Each brief pass condition was walked against the diff: B1-B19 plus B20-B31 exist, the mutation table and the three storage mutations were rerun by judges 2 and 4 and by this pass, the builder draws every list from stored props (no local copy that a refusal or reload could leave stale), and B14 audits 360 and 390 x 844.
- Not rerun: the cook's named checks at this commit (given as proven).

# Judge pass 4 at a6e8602 (superseded by pass 5 above; its verdict was FAIL)
P2 | CLASS=stale-ui | src/setlist-builder.tsx:354 | Brief "A refused write ... the screen shows what is stored" has a case only for a drop (B14). Make setItem throw for leadSheetsLibraryV2, type a new name, leave the box. Judge4 R1 swaps the refusal branch for a bare saveOwnSetlist call, so the box keeps the unsaved name with no words, and check:setlist-builder still passes 30 of 30 (.verify-logs/judge4/R1-rename-ignores-refusal.log).
P2 | CLASS=stale-ui | src/setlist-builder.tsx:333 | Same gap on the other five writes: create :333, ArrowUp :414, remove :435, add :457, delete :471. Judge4 R2 ignores all five refusals at once, so a refused delete closes the builder as if deleted and a refused add closes the picker, and still 30 of 30 pass (.verify-logs/judge4/R2-other-writes-ignore-refusal.log).
Nits:
P3 | CLASS=stale-ui | src/setlist-builder.tsx:156 | While Phone A types, a Phone B rename changes the sheet heading but not the box, and leaving the box saves A's name over B's with no word on screen (last edit wins). Owner question at the top of QUESTIONS.md.
P3 | CLASS=test-gap | src/setlist-builder.tsx:162 | The guard's `shown.id === setlist.id` and focus clauses survive deletion (C2/C3, .verify-logs/fix-p3/mutate-guard.sh). Equivalent today: the sheet takes focus on a new id, and a blur always saves or resets the draft.
P3 | CLASS=test-gap | src/setlist-builder.tsx:548 | Carried. The Close button's mousedown preventDefault matters only on Safari (no relatedTarget on blur). No Edge or Chrome case can fail for it. EC-21 names it.
P3 | CLASS=test-gap | src/setlist-builder.tsx:601 | Carried. "My Songs has no songs yet." in the picker is unreachable in the full app (15 built-in songs), so no case covers it.
P3 | CLASS=stale-ui | src/setlist-builder.tsx:726 | Carried, not changed, with a reason: "+ Add songs" clears the empty or too-long name error. The rejected name is already reset, so nothing is lost.
P3 | PRE-EXISTING | src/storage.ts | Carried. Per-account mode: a built-in setlist one account edited is stored as an own item under the built-in id, so another account's save of that id writes the same key.
P3 | PRE-EXISTING | scripts/check-setlist-code.ts:41 | Carried. The `.pathname` root is base code. It needs the Windows path shim here, and Linux Deep verify is its gate.
P3 | CLASS=other | ac4fa2e | Carried. Commit 1's message says B1-B14 but holds B1-B19. History is not rewritten.
P3 | CLASS=ui-rule | QUESTIONS.md | Carried owner decisions: UI rules 1 and 3 against the brief's words, and B25 standing in for the B6 "ticked duplicate" mutation.

Judge pass 4 evidence (Opus, deep, a6e8602, laptop Edge; logs in .verify-logs/judge4/, gitignored).
- Every check this diff touched was read. The edits to check-setlist-code, check-chordpro-phone and check-join-links only change paths. scripts/check-setlist-builder.ts is new. No assertion is dropped or loosened, and no case is skipped or retried. No worker/ change, SQL or role route. The CSS holds no literal colors and turns the 160 ms transition off under reduced motion.
- The three storage mutations the brief asks for were rerun at a6e8602 by .verify-logs/judge2/mutate.mjs in a git-archive tree. M6 (remove drops the song) fails 8 cases, B8 among them. M7 (delete drops the songs) fails 8, B11 among them. M11 (a drop ignores a refused write) fails B14 (.verify-logs/judge4/storage/).
- Riskiest path run by hand: a refused write on every builder write other than the drop. .verify-logs/judge4/mutate.mjs R1 (rename) and R2 (create, ArrowUp, remove, add, delete). Both exit 0 with 30 ok, which gives the two P2 lines above. The code itself handles each refusal correctly when read. What is missing is a case that fails when that handling is removed.
- The pass 3 P3s below were checked again and still hold. Scratch tree and its junction removed. The worktree node_modules is untouched.

# p6-setlist-builder self-check fix pass (answers judge pass 4, Opus, Nov 28 2026)

Both P2s are test gaps. The judge read the code and found every refusal branch right, and so did this round. So the fix is a case, not a product change, and that case passes at head by design. Its proof is mutation: each refusal branch, removed, turns it red. No file under `src/`, `worker/` or `package.json` changed. Logs in `.verify-logs/fix-refusal/` (gitignored), laptop Edge with the path shim (`.verify-logs/fix-p3/run.mjs`).

- Both P2s, one case. B31 "every refused write shows the words and what is stored", committed alone in 413e9e4. It seeds its own setlist (id 908, three songs), makes `setItem` throw for `leadSheetsLibraryV2`, and refuses each builder write in turn: rename (type " Live", leave the box), ArrowUp, ArrowDown, Remove, Add (picker, tick one song), Yes, delete and New setlist Save. The builder is reopened before each write and must open with no words, because every write shares one `error` state and words left by one step would pass the next. Each write must show "This phone couldn't save the setlist. Free some space and try again.", leave the raw `leadSheetsLibraryV2` string byte-equal, and keep the screen on what is stored. Per write, that means the name box and heading read the stored name, the order stays the stored order, the row stays, the picker stays open with the tick held, the builder stays open after Yes, delete with the setlist still listed, and the sheet stays on New setlist with no setlist made. With room again the same Add goes through and closes the picker. After a reload the setlist count is unchanged, no refused name is stored and the list is the one stored with room. The case then deletes 908 for real, so the cases after it start where they did. The B18 counts line is unchanged (openClose=0 dropMove=1 dropSame=0 renameTyping=0 renameBlur=1).
- At head (413e9e4, src as at a6e8602): exit 0, 31 ok, three runs in a row (`head-b31.log`, `green-b31-2.log`, `green-b31-3.log`). check:portable and check:one-copy also exit 0 (`check-portable.log`, `check-one-copy.log`). The first try failed on the case itself ("the ticked song stays ticked (4)", since already-in rows render checked and disabled), and the count now reads only tickable boxes.
- Mutations (`mutate.mjs`, `mutate.log`): each edits `src/setlist-builder.tsx` in place, runs the check and restores the file byte for byte (`restored: true`, `git status` shows no src change). All ten exit 1 with 30 ok, and B31 is the only FAIL each time. R1 (the judge's rename) fails "rename: a refused write shows the words". R2 (the judge's five at once) fails at ArrowUp. Split one per write: R2a create fails "create: a refused Save shows the words", R2b ArrowUp and R2f ArrowDown fail "a refused write shows the words", R2c remove fails the same at remove, R2d add fails "a refused Add keeps the picker open", R2e delete fails "a refused delete keeps the builder open". Two that keep the words but drop the rest: R3 (no `setNameDraft(setlist.name)` on refusal) fails "the name box reads the stored name, not the unsaved one ("Full Phone Set Live")", and R4 (no `addingRef.current = false` on refusal) times out on "picker closes once Add is saved".
- EDGE-CASES row EC-25: a refusal branch tested on one write while its sibling writes go untested, plus the shared-error trap. `.verify-logs/fix-ec/edge-rows.sh` gained an eighth line for it. It was red before the row (`red-edge-rows.log`, exit 1, last row EC-24) and is green after (`green-edge-rows.log`, exit 0, last row EC-25). The file sits in no repo, and its copy from before the row is `EDGE-CASES.before.md`.
- Each P3, carried with its reason, none changed. The last edit winning over a Phone B rename (:156) is an owner question in QUESTIONS.md. The guard's same-id and focus clauses (:162) are equivalent today, as the judge found. The Close mousedown (:548) matters only on Safari, where no Edge or Chrome case can fail for it. The picker's empty My Songs words (:601) are unreachable with 15 built-in songs. "+ Add songs" clearing the name error (:726) is harmless, since the rejected name is already reset. storage.ts per-account built-in ids and the check-setlist-code `.pathname` root came before this diff. ac4fa2e's message stays, since history is not rewritten. UI rules 1 and 3 and B25 are owner decisions in QUESTIONS.md.

# Judge pass 3 at a6e8602 (superseded by pass 4 above; its verdict was PASS with the same nits)

Judge pass 3 evidence (Opus, deep, a6e8602, laptop Edge; logs in .verify-logs/judge3/, gitignored).
- Pass 2's P2 (no EDGE-CASES row) is fixed. C:\Users\order\cooks\EDGE-CASES.md now holds EC-18 to EC-24, each with five columns. They cover B28 (a sync mid-drag), B27 (a press let go on the backdrop), B29 (a listener on a list not yet rendered), B20/EC-21 (a backdrop mousedown blurs the rename), B26 (no edge scroll during a drag), B9/EC-23 (a borrowed account-sheet class) and B30/EC-24 (a sync writing into a box being typed in). This round's src fix (858e9ad) has its own row, EC-24.
- Pass 2's P3s. The name sync over typing is fixed in 858e9ad by a guard plus `nameInputRef` on the edit box. B30 was red first at f336b9e, and mutations Q1, Q2 and C1 each turn it red. The B14 delete-confirm gap and the missing 390 case are fixed: the songs view, picker and confirm are audited at 360 and 390 x 844 for 44 x 44 with no sideways scroll, and a drag runs at 390. The other P3s are carried above, with reasons.
- Diff since 85b7625: src/setlist-builder.tsx +13/-4 (the guard and the ref), scripts/check-setlist-builder.ts +126/-0 (B14 390 and confirm audit, B30), plus QUESTIONS.md and VERIFY.md. Not one line is removed from scripts/, so no check is weakened. The other check edits (check-setlist-code, check-chordpro-phone, check-join-links) are unchanged since pass 2 and are path-only. No worker/, SQL or role route, so the sql-injection and auth-check classes do not apply.
- Guard read by hand: `commitRename` sets the draft to the trimmed saved name on every path. So after an Enter save, draft equals shown, and the next sync is taken. A sync that changes only the songs does not run the effect. Switching to a new id or a new setlist resets the guard.
- Hands-on run of the riskiest path: two flows B30 does not drive, added to B30 in a git-archive copy of a6e8602 (.verify-logs/judge3/probe-check-setlist-builder.ts) and run with the real Worker and real CDP keys. J4: type " X", press a real Enter (saved, focus stays), then Phone B renames. The focused box shows B's name, and leaving it keeps B's name stored. J5: type " Y", Phone B renames (the box keeps A's typing), then a real Escape. The builder closes, B's name is stored and shows after a reload, and a reopened box reads B's name. Result: exit 0, 86 s, all cases ok, B30 included with J4 and J5 (.verify-logs/judge3/judge-J4-J5.log). The scratch tree and its node_modules junction were removed, and the worktree is clean.
- Not rerun: the cook's named checks at this commit (given as proven). B30 and B14 were rerun only inside the probe above.

# Judge pass 2 at 85b7625 (superseded by pass 3 above)

VERDICT: FAIL
P2 | CLASS=other | C:\Users\order\cooks\EDGE-CASES.md:23 | Three fix rounds (547d270, c2e83d2, 875b157, 03:19 to 04:42 Nov 28) added no EDGE-CASES row; the file was last written 01:56 and ends at EC-17 with nothing on setlists, drags or backdrops. The classes left out: a sync mid-drag drops old indices on a new list (B28), a press let go on the backdrop closes the sheet (B27), a touch listener never attached to a list a sync fills (B29), a backdrop mousedown blurs a rename (B20). REVIEW.md lists "a fix round that added no EDGE-CASES.md row" as a P2.
Nits:
P3 | CLASS=stale-ui | src/setlist-builder.tsx:155 | The name-sync effect runs on every setlist?.name change. If Phone B renames the set while Phone A types a new name, Phone A's typed draft is replaced with B's name and nothing says so. No case.
P3 | CLASS=stale-ui | src/setlist-builder.tsx:717 | "+ Add songs" clears the empty-name or too-long error from commitRename. The rejected name is already reset, so nothing is lost, but the message lasts only until the next tap.
P3 | CLASS=test-gap | scripts/check-setlist-builder.ts | B14's 44 px audit covers the songs view and the picker, not the delete-confirm view. By hand at 390 x 844: Yes, delete 112x44, Keep 69x44, Back and Close 44x44 (.verify-logs/judge2/probe390.log). The CSS holds min-height 44px (setlist-builder.css:242, account.css:76).
P3 | CLASS=layout-width | scripts/check-setlist-builder.ts | No case runs at 390. The hands-on run at 390 x 844 held: picker and songs view with no control under 44 px, no page-level sideways scroll, drag moved the row, Yes, delete closed, the set stayed gone after a reload, both songs stayed in My Songs, no page errors. The one overflow is a long name scrolling inside its own text box.
P3 | CLASS=test-gap | src/setlist-builder.tsx:540 | The Close button's mousedown preventDefault keeps a rename from saving on Safari, where a pressed button gives the blur no relatedTarget. Edge sets relatedTarget, so B20 passes with or without it; no case here can fail for it.
P3 | CLASS=test-gap | src/setlist-builder.tsx:593 | "My Songs has no songs yet." shows in the picker only when My Songs is empty, which the full app never is (15 built-in songs that come back when removed). Words only; no case.
P3 | PRE-EXISTING | src/storage.ts | Carried from the judge: per-account mode, a built-in setlist one account edited is an own item under the built-in id, and another account's save of that id writes the same key (setOwn and withoutOthers came before this diff).
P3 | PRE-EXISTING | scripts/check-setlist-code.ts:41 | `new URL("..", import.meta.url).pathname` is base code, not in this diff; on Windows it gives the doubled C:\C:\ path unless the path shim is loaded. Linux Deep verify is its gate.
P3 | CLASS=other | ac4fa2e | Commit 1's message says B1-B14; it holds B1-B19. History is not rewritten.
P3 | CLASS=ui-rule | QUESTIONS.md:1 | Rules 1 and 3 against the brief's dictated words and its non-tickable box: kept to rule 3 as far as the commit-1 cases allow (no grey, Add only once a song is ticked); the owner question is in QUESTIONS.md.

Judge evidence (Opus, deep, 85b7625, laptop Edge; logs in .verify-logs/judge2/, gitignored).
- Mutations rerun by the judge in a git-archive tree of 85b7625, each file checked byte-equal to the commit after the run. Baseline: exit 0, 29 ok. M7 (delete also removes the set's songs): exit 1, B11 "Lantern Road stays in My Songs". M6 (Remove also removes the song): exit 1, B8 "removed song is still in My Songs". M11 (commitReorder ignores a refused write): exit 1, B14 only.
- Brief pass conditions: the cook's logs cover B1-B19 red before and green after, the mutation table (.verify-logs/fix/mutations.txt), the three green runs, the live run, B18 counts (openClose=0 dropMove=1 dropSame=0 renameTyping=0 renameBlur=1, the same in the judge's baseline) and the 360 px light and dark shots. The judge did not rerun the cook's other checks, since the diff changes them only in paths.
- No weakened check: the edits to check-setlist-code, check-chordpro-phone and check-join-links are path-only; no assertion was removed, skipped or loosened. No Worker, SQL or role-route change, so the sql-injection and auth-check classes do not apply.
- Owner questions open in QUESTIONS.md: B25 stands in for the unkillable B6 mutation, and UI rules 1 and 3 against the brief's words. Neither one is scored as a finding.

# p6-setlist-builder self-check fix pass 1 (Opus, Nov 28 2026)

Answers the judge's FAIL on 85b7625. Its one P2 is a missing EDGE-CASES.md row. Logs in `.verify-logs/fix-ec/` (gitignored).

- P2, no EDGE-CASES row. The case is `.verify-logs/fix-ec/edge-rows.sh`. It needs one `EC-nn` row with all five columns filled for each bug class the three fix rounds fixed, and each row must name `check:setlist-builder`, the case that catches the class, and the class in words: B28 (a sync in the middle of a drag), B27 (a press let go on the backdrop), B29 (a touch listener never attached), B20 (a backdrop mousedown blurs a rename), B26 (a drag list that does not scroll) and B9 (`account-sheet` borrowed by the builder, the P1 of 547d270). Before: exit 1 with 6 FAIL, last row EC-17, the file last written 01:56 (`red-edge-cases.log`). The fix appends EC-18 to EC-23 (EC-24 came later, below) to `C:\Users\order\cooks\EDGE-CASES.md`, each with where it bit (547d270 or 875b157, case first in 6d4ee7c), the case and its mutation (N9, N8, N10, N1, N7, N6), and a Trigger. After: exit 0 with 6 ok, last row EC-23 (`green-edge-cases.log`). Mutation: a copy with any one of the rows EC-18 to EC-24 dropped exits 1 on that row's line alone, and a copy with EC-22's Trigger emptied exits 1 (`mutate.log`). That folder is in no git repo, so no commit holds the rows.
- Row facts were checked against the code and history before the commit: the drag model is `src/setlist-builder-model.ts` (EC-18's trigger), `startScrollTop` came in 439a1e6, not the fix (EC-22), the Close button's mousedown came in 875b157 and the backdrop's in 547d270 (EC-21), and an empty set renders "No songs yet." with no `<ol>` (src/setlist-builder.tsx:668-673, EC-20).

Each P3, one by one. Logs in `.verify-logs/fix-p3/` (laptop Edge, path shim, `run.mjs`).
- Fixed, CLASS=stale-ui, src/setlist-builder.tsx:154. A rename from Phone B replaced the name Phone A was typing. Case B30, committed alone in f336b9e: with the box left alone a Phone B rename shows on Phone A; with Phone A typing " Live", a Phone B rename through the real Worker must leave the box value and focus alone, and leaving the box saves "Filled Again Live", which holds after a reload. Red at f336b9e on "a rename from Phone B does not replace the name Phone A is typing" (`red-b30.log`, 29 ok). The first fix try stayed red: the edit-mode name box had no `nameInputRef` (only the new-setlist box had it), so the effect's focus test never matched (`debug-b30.log` reads value "Filled Third" with focus on the box). Fix in 858e9ad: the name-sync effect skips while the box has focus and holds a typed change, and the edit box carries the ref. Last edit wins: leaving the box saves what Phone A typed over B's name, and Escape or Close still throws the typed name away (B20). After: check:setlist-builder exit 0, 30 ok, three runs in a row (`green-b30-1..3.log`). Mutations Q1 (always copy the stored name) and Q2 (no ref on the edit box) each turn only B30 red (`mutant-Q1-no-typing-guard.log`, `mutant-Q2-no-edit-ref.log`). Between f336b9e and 858e9ad the B30 assert gained only a detail string (box value and focus); its condition is the same. Then step 1b was added (289f99e): with the box focused but untouched, a Phone B rename shows and leaving the box keeps B's name. It passes on 858e9ad, and it exists to pin the guard's typed-change clause: mutation C1 (drop `nameDraft !== shown.name`) turns B30 red on that step, where it stayed green before 1b (`mutate-guard.sh`, `mutant-C1-no-typed-change.log`). Mutations C2 (drop `shown.id === setlist.id`) and C3 (drop the focus test) stay green and are equivalent today: the sheet takes focus itself when it opens a setlist (src/setlist-builder.tsx:150), so a new id never meets a focused name box, and a blur from the box always saves or resets the draft, so an unfocused box never holds a typed change. Both stay as guards. With 1b: exit 0, 30 ok, three runs in a row (`green-b30b-1..3.log`). The last edit winning is an owner question, prepended to QUESTIONS.md. New EDGE-CASES row EC-24, required by the row case's seventh line, red before the row (`.verify-logs/fix-ec/red-edge-cases-b30.log`) and green after.
- Fixed, CLASS=test-gap and layout-width, scripts/check-setlist-builder.ts. B14 now audits the songs view, the picker and the delete confirm at 360 x 780 and again at 390 x 844, needs 44 px of width as well as height, checks the confirm offers Yes, delete and Keep, and drags a row there and back at 390 (1dc6d3b). It passes at head, since the layout was right and only the case was missing (`green-1..3.log`, 29 ok). Mutations: `.setlist-builder-danger` at 36 px turns B14 red at 360 with "Yes, delete:112x36" (`mutant-P1-danger36.log`), and at 30 px only from 380 px up it turns B14 red at 390 only (`mutant-P2-danger30-at390.log`). The CSS was restored and the tree checked clean after each.
- Not changed, src/setlist-builder.tsx:717. "+ Add songs" clears the empty-name or too-long error. The rejected name is already put back in the box, so the message names a state that is no longer on screen, and Back, Keep, Delete setlist, typing in the box and each save path clear it the same way (18 `setError("")` calls in src/setlist-builder.tsx). Keeping it past the next tap would show it over a fixed name.
- Not changed, src/setlist-builder.tsx:540. The Close button's mousedown preventDefault matters only on Safari, where a pressed button gives the blur no relatedTarget. Edge sets relatedTarget, so no case on this laptop or on Linux Chrome can fail for it. EC-21 names it as untestable here.
- Not changed, src/setlist-builder.tsx:593. "My Songs has no songs yet." shows only when My Songs is empty, and the full app always holds the 15 built-in songs. Words only; no screen reaches it.
- Not changed, PRE-EXISTING src/storage.ts (a built-in setlist one account edited shares its key with another account) and scripts/check-setlist-code.ts:41 (`.pathname` root). Both came before this diff. The first is storage-layer work outside this brief, and the second is a Windows-only path, so Linux Deep verify is its gate.
- Not changed, ac4fa2e's commit message (B1-B14 where it holds B1-B19). History is not rewritten.
- Not changed, QUESTIONS.md rules 1 and 3. That is an owner decision, still open there.

Also run on 858e9ad, all exit 0: `npm run build`, check:portable, check:one-copy, check:screens, check:phone-layout, check:setlist-code, check:library-consistency, check:join-links (`.verify-logs/fix-p3/summary.tsv`), and check:storage, check:chordpro-phone, check:search, check:backup (`.verify-logs/fix-p3b/summary.tsv`; check:backup ran alone, with nothing else of mine running). No file under `worker/` or `package.json` changed. The rows are in `C:\Users\order\cooks\EDGE-CASES.md`, which is in no repo. The row case is `.verify-logs/fix-ec/edge-rows.sh`, which is gitignored.

# p6-setlist-builder fix round (Opus, Nov 28 2026)

Answers the judge's FAIL on 439a1e6. Laptop Edge with the path shim; logs in `.verify-logs/fix/` and `.verify-logs/merged/` (gitignored).

Self-review after c2e83d2 (assume it is wrong, look for it). Four more bugs found and fixed, each with a case that its mutation turns red:
- Fixed (was P2), CLASS=state-machine | src/setlist-builder.tsx:210 | A drag in the air when a sync changed the same setlist dropped the old indices onto the new list and moved a song the player never lifted. A change to the list now puts the lifted row down. B28 (Phone B reorders while Phone A holds a row; letting go moves nothing). Red under N9.
- Fixed (was P2), CLASS=ui | src/setlist-builder.tsx:219 | The list did not scroll during a drag, so a song could not be dragged past the rows in view. It scrolls when the lifted song is held near the list's top or bottom edge. B26 drags the first of nine songs to the end. Red under N7.
- Fixed (was P2), CLASS=ui | src/setlist-builder.tsx:504 | A press that began inside the sheet and was let go over the backdrop closed the builder. The backdrop closes only when the press also began on it. B27. Red under N8.
- Fixed (was P2), CLASS=state-machine | src/setlist-builder.tsx:213 | An empty setlist filled by a sync while open could not be dragged by touch (its touch listener was never attached). B29. Red under N10.
- Also: the Delete setlist button is danger text on the surface instead of white on danger red, for contrast in the day theme (src/setlist-builder.css:241).
- Then: check:setlist-builder 29 ok, three runs in a row; M2, M3a, M13, N1, N6, N7, N9 rerun on this code and red as before.
- All four are fixed in 875b157, with B26-B29 committed first in 6d4ee7c: on 6d4ee7c's source exactly B26, B27, B28 and B29 FAIL (25 ok). On 875b157: build, check:portable, check:one-copy exit 0; check:setlist-builder exit 0 three runs in a row (29 ok, 75 s each); check:setlist-code, check:storage, check:library-consistency, check:chordpro-phone, check:search, check:phone-layout, check:screens, check:join-links, check:backup exit 0 on the first run; the live run (signed out, 360 px, real touch) held the drag after a reload with both songs in My Songs and no page errors. Logs in `.verify-logs/final/`.

- Fixed (was P1): check:setlist-builder red. The builder section dropped `account-sheet` (src/setlist-builder.tsx:510) and setlist-builder.css carries the same look, so `.account-sheet` again means only the sign-in sheet. No assert changed. B9's signed-in half (Show code in the builder, none on the Setlists screen, "Add a song first", none for a Private copy), B13's second-account isolation and the final page-errors assert now run and pass. Mutation N6 (class put back) turns B9, B13 and B23 red.
- Fixed (was P2): backdrop mid-rename. A mousedown on the backdrop is prevented (src/setlist-builder.tsx:499), so the name box never blurs and nothing saves. New case B20 types " Draft" and closes four ways: a real touch tap on the backdrop, a mouse click on the backdrop, a real Escape key, a tap on Close. Each keeps "Twin Check" stored and on screen, and after a reload. B20 was red at 439a1e6 ("a tap on the backdrop in the middle of a rename keeps the stored name"); mutation N1 turns it red again.
- Fixed (was P2): missing cases. B21: tick Lantern Road, leave the picker by Back, by Escape and by Close; nothing is added on screen, stored or after a reload, and a reopened picker starts unticked (N2 red). B22: a seeded setlist names song 899, which the library lacks; the row reads "Missing from this library", is dragged to the top (saved as local/899 first) and removed, and My Songs is unchanged (N3 red). B24: the real SetlistList rendered in the built page with no setlists shows "No setlists yet." and + New setlist (N5 red). The shipped library always has built-in setlists that cannot be deleted, so the full app never reaches that screen.
- Fixed (was P3): focus after Show code. The sheet takes focus when it opens on a setlist (src/setlist-builder.tsx:151) and the close refocus skips while another dialog is open (src/library-lists.tsx:236). B23 checks that focus is not on the Setlists screen behind the code sheet; red at 439a1e6 and under N4a and N4b.
- Mutation table gap. "Let a ticked duplicate through" left B6 green in both shapes, because the picker never ticks a song already listed. B25 makes it happen for real: Phone B adds a ticked song through the real Worker while Phone A's picker is open; Add then puts it in once. Red under both shapes (M5a, M5b).
- Rule 3. The picker's greyed Add and greyed in-setlist ticks are gone (Add shows once a song is ticked). QUESTIONS.md asks the owner about the rest.

Results on the merged tree (959051b plus this round): build, check:portable, check:one-copy, check:privacy, check:legal-audit exit 0; check:setlist-builder exits 0 three runs in a row (65 s, 66 s, 67 s). Before the merge, also exit 0: check:storage, check:setlist-code, check:library-consistency, check:chordpro-phone, check:join-links, check:phone-layout, check:search, check:screens, check:backup. All 16 brief mutations plus N1-N6 turn their cases red (`.verify-logs/fix/mutations.txt`). Live run signed out at 360 px: drag held after a reload, both songs still in My Songs, no page errors.

---
# p4-gig-corners self-check fix pass 1 (Nov 28 2026)

Goal: answer the judge block below. Its two P2s are merge mojibake from b2edfbc. Logs are in `.verify-logs/fix1/` (gitignored). No product code changed.

- The case is `.verify-logs/fix1/merge-lines.mjs <ref>`, in the gitignored log folder as with the earlier doc-only fixes, so no commit holds it. For QUESTIONS.md and VERIFY.md it takes the garbled set from the merge itself (the lines of b2edfbc in neither parent). At `<ref>` it asserts that none of those exact lines survives, that none of the survivors is mojibake, and that numstat deletes no line against either parent. It exits 1 on any FAIL. Lines a later commit prepends are printed as a note and not counted, so the judge block that quotes the garbled text does not turn it red.
- Red at b2edfbc, exit 1 with 8 FAIL (`case-b2edfbc.log`). QUESTIONS.md keeps all 11 of the merge's lines (14, 32, 40, 41, 159, 160, 164, 290, 303, 648, 753), all 11 garbled, with 11 and 7 deletions. VERIFY.md keeps all 3 (10, 16, 110), all 3 garbled, with 1 and 2 deletions. The first, stricter form of the case (0 lines in neither parent at all) read the same at b2edfbc (`red-b2edfbc.log`).
- The fix is 7ecf18e. `merge-lines.mjs --repair` undoes the UTF-8-read-as-cp1252 round trip on each line in neither parent and keeps the result only when it is an exact parent line. All 14 were (`repair.log`). The commit changes only those 14 lines (numstat 11/11 and 3/3).
- Green at 7ecf18e and at the head, exit 0 with 8 ok (`case-7ecf18e.log`, `case-HEAD.log`). At 7ecf18e both files have 0 lines in neither parent at all (`green-repair.log`). At the head VERIFY.md has 15, every one of them prepended after the merge.
- Merge seam, with no character filter: all 30 files the merge changed have 0 lines in neither parent at 7ecf18e (`seam-scan.log`). The merge is now a pure union.
- Root cause, inferred. Only the two files listed as conflicts in the b2edfbc message are garbled, so the conflict resolution read UTF-8 as cp1252, the way a PowerShell pipe or Set-Content does.
- EDGE-CASES.md EC-27 already held this class from merge a7530a2. It now names b2edfbc and 7ecf18e and this case (`edge-before.log` 0 rows name b2edfbc, `edge-after.log` 1). That file is in no git repo.
- For the owner: this is the second time a verify caught this class, so CLAUDE.md "Rules added after repeat mistakes" calls for a rule 7 (mls-int has 6). Not added here, because CLAUDE.md is not this brief's file.
- P3s carried with no new case. Member-side `setSpeed(1)` on an InGig mount: it matches the intent (an on-stage member has no speed control), and a case would pin a behavior the owner has not ruled on. `data-stage-corners` while locked: the brief asks for it and H2 pins it. The `join-gig` fixture swap: no assertion changed, so there is nothing to reproduce. C6 and rule 11: owner questions, still open in QUESTIONS.md.

VERDICT: FAIL
P2 | CLASS=data-shape | QUESTIONS.md:14 | Merge b2edfbc mojibakes 11 QUESTIONS.md lines found in neither parent (14, 32, 40, 41, 159, 160, 164, 290, 303, 648, 753), for example `4 → 12` becomes `4 â†’ 12` and `A−` becomes `Aâˆ’` in this cook's own owner question. Repro: `git show b2edfbc:QUESTIONS.md | grep -vxFf <(git show b2edfbc^1:QUESTIONS.md) | grep -vxFf <(git show b2edfbc^2:QUESTIONS.md)` prints 11 lines. The cook parent has 0 `â`/`Â` lines and the merge has 9 (grep -c). Fix: take each line from its parent, then confirm 0 lines in neither parent and 0 numstat deletions against both parents.
P2 | CLASS=data-shape | VERIFY.md:10 | The same merge mojibakes 3 VERIFY.md lines found in neither parent (10, 16, 110). `96f37f60…` becomes `96f37f60â€¦`, and `−` in the gig-corners nit becomes `âˆ’`. Same repro as above with VERIFY.md.
Nits:
P3 | CLASS=state-machine | src/stage-bar.tsx:190 | `if (!leading) setSpeed(1)` also runs on a member's InGig mount, so a solo speed set before joining resets to 100%. Matches the intent, but no case covers the member side (H8 covers only a leader who stops leading).
P3 | CLASS=stale-ui | src/stage-bar.tsx:453 | `data-stage-corners` keys on `text && song`, not on `!locked && !panel`, so the leader has no A− A+ anywhere while locked. This matches the brief ("leader's top bar drops A− A+"), and H2 pins it.
P3 | CLASS=other | scripts/check-gig-corners.ts | Since commit 1, the only removed check line is the fake room's `join-gig` reply (b32f4eb), replaced by the `leadingNow` tell that worker/room.ts sends. That is a fixture change with no weaker assertion: C1-C13 and T1-T5 are unchanged in assertion text.
P3 | CLASS=other | QUESTIONS.md:1 | The C6 owner question (gig-only counter, state read instead of a drawn follower) and rule 11 `~96 bpm` (tempoText in do-not-touch storage.ts) are still open. H6 covers every room kind. No ruling was given to this judge.
Checked and sound: every brief case C1-C13, T1-T5 and G1 has a named `it`, plus guards and test-gap cases H1-H8. The corners render only past InGig's `if (!leading)` return, gated on `song && !locked && !panel`. The speed pair uses useScrollSpeed/stepSpeed/SPEED_MIN/SPEED_MAX and never touches scrollPercent. No new fetch, storage key, Worker or SQL. App.tsx changes one line, with the prop on the same line. CSS uses theme tokens only and respects reduced motion. Buttons are 56 px.

# ci-shard-balance self-check (branch cook/ci-shard-balance, Nov 28 2026)

Cook verdict: PASS
Pass 2 of 2. No P0, P1 or P2 open. Logs are in `.verify-logs/ci-shard/` (gitignored), mutations in `.verify-logs/ci-shard/mutate.sh` (exit 0 = every mutant red, splitter restored). Laptop, no browser checks involved.
Pass 1 changed case 4b, and pass 2 reverted that change because the brief says not to edit the cases after commit 1. scripts/check-ci-shard.ts is byte-equal to 29f9f9f.
Nits:
P3 | CLASS=other | scripts/check-ci-shard.ts:98 | Future false red, green today. Case 4b asserts the brief's mutation (check:guest and check:learn-songs planned at 20 s) turns case 2 red. Today it reads 1.108 x. With check:update-now plus 8 more 60 s checks in package.json it reads 1.093 x, and check:ci-shard would fail for a cook that only adds a check. Proposed fix for the owner: 4b asserts a scale-free mutation (shard 4's checks moved onto shard 1, 2.000 x) and prints the brief's mutant as a note. Not applied, because the brief forbids editing the cases.
P3 | CLASS=other | scripts/check-ci-shard.ts:74 | Case 1 checks that every recorded time is in SECONDS. It does not check the other way: a SECONDS entry with no row in ci-check-seconds.json goes unflagged. Today both hold the same 106 names.
P3 | CLASS=other | scripts/ci-shard.mjs:7 | check:ci-shard has no recorded time, so it is planned at 60 s and runs in about 1 s. The merge step summary lists it, so the next refresh can add it.
P3 | PRE-EXISTING | CLASS=other | scripts/check-ci-deep.ts:328 | On this Windows checkout check:ci-deep case 5 fails because autocrlf gives pages.yml CRLF line endings. The committed blob hashes to the expected 96f37f60…, and .github is untouched. Cases 1-4, which drive this splitter's plan and merge, pass.

- Before (bare base c4221c1 plus the check): `plan 4` stderr says about 519 s per shard, but recorded seconds are 964 / 627 / 662 / 1577 (1.647 x). Case 2 FAIL, case 3 ok, then the import runs the old command line (no exports, usage, exit 2).
- Base plus exports only: case 1 FAIL (44 recorded checks with no entry, 44 more with different values), case 2 FAIL (1.647 x), 4a-4c ok.
- After: `plan 4` stderr says about 958 / 958 / 957 / 957 s, and recorded seconds are 958 / 958 / 957 / 957 (1.001 x). All cases ok, one `warn unrecorded check:ci-shard (default 60 s)`.
- File mutations, each restored: M1 SECONDS guest and learn-songs at 20 s turns cases 1 and 2 red (1.108 x). M2 the planner drops check:links turns case 3 red. M3 the planner runs check:links twice turns cases 2 and 3 red. M4 BOUND = Infinity in the check turns 4b red. M5 coverage never counting turns 4c red.
- Merge with GITHUB_STEP_SUMMARY set, 4 green fake shards: exit 0. The summary adds "**Checks with no recorded time** (planned at 60 s; …): check:ci-shard 2s".
- No check, timeout, retry, shard count, workflow or BOX_ONLY entry changed. 4 shards, 106 checks, each once. SQL, login wall, fonts, COPPA, CAN-SPAM, auto-renewal and DMCA do not apply (a CI planner only).
- Exit codes: `npm run build` 0, `npm run check:ci-shard` 0, `npm run check:portable` 0. There is no lint script.

VERDICT: FAIL
P2 | CLASS=other | C:\Users\order\cooks\EDGE-CASES.md:21 | Fix round 1 (8154404, 83652f8) added no EDGE-CASES row. EC-15 is the last row, and the file was last written at 22:24, the edfa0cf minute. Nothing records the bug class this round fixed: a privacy line names one send to an outside host (the typed search) while a second path sends more to the same host (paste lookup, src/song-search.ts:306, up to 2 sung lines). REVIEW.md lists "a fix round that added no EDGE-CASES.md row" as a P2.
Nits:
P3 | CLASS=other | scripts/build-privacy.ts:46 | The dictated line says "the title you typed", but the search box asks for "title or artist" (src/song-search.tsx:75) and sends what was typed. QUESTIONS.md item 1 holds this for Terry. Owner decision.
P3 | CLASS=other | scripts/build-privacy.ts:47 | The brief's DONE MEANS asks for "one plain MusicBrainz line", and the page now has two. The first judge asked for the second. QUESTIONS.md item 1 asks Terry to keep it.
P3 | CLASS=other | scripts/build-privacy.ts:47 | "with no title or artist" can read as both missing. The lookup also runs when only the artist is missing (src/song-editor.tsx:296 `missing`) and then sends the title. The next sentence covers this.
P3 | CLASS=other | legal/TERMS-DRAFT.md:7 | Carried. The literal swap reads "[COMPANY NAME], Brian Pruitt (contact details to be added), and [STATE] will be filled in". The brief allows only that swap.
P3 | CLASS=other | scripts/build-privacy.ts:55 | Carried. "Write to the contact below" names Brian Pruitt with no way to reach him yet. This waits on LEGAL-TODO rows 2 and 4.
P3 | PRE-EXISTING | CLASS=other | scripts/build-privacy.ts:16 | Carried. `CONTACT_PLACEHOLDER` goes into the page without `escape`. It is a fixed string with no `&<>"'`.

Judge pass 2 evidence (Opus, deep, 83652f8). Logs are in .verify-logs/judge2/. Laptop Edge, no path shim.
- First-pass P2 (paste lookup) is fixed. build-privacy.ts:47 names the paste lookup and the sung lines it sends. check-privacy.ts bundles the real src/song-search.ts and requires that line exactly when pasteLookup sends something. At head, check:privacy exits 0 with "59 stored keys described" (head-privacy.log). With the paste line deleted it exits 1 with one FAIL, sent ["hold me close tonight","walking down the lonely road"] (mutant-no-paste-line.log). The file was restored and the tree is clean. Only paste starts the lookup: takePaste calls at song-editor.tsx:393 and 566, and the Try again button at 603 shows only after a failed paste lookup.
- First-pass P3 (T3 detail) is fixed. T3 now reads "the file is missing" and still fails then. Only the detail text changed, and the assertion is the same. check:legal-audit exits 0 with T1-T4 ok (legal-audit.log).
- The Terms draft still matches TERMS-DRAFT-SOURCE.md once the 6 placeholders are swapped (empty diff).
- No check was weakened. The fix round only adds cases and one detail string. No src/, worker/ or package.json change. SQL and auth do not apply. The page is static paragraphs, so 360 and 390 widths carry no new layout risk.

# legal-quickfix fix pass 2 (Nov 27 2026)

Goal: answer judge pass 2 at `83652f8`. Its one P2 is a missing EDGE-CASES.md row. Logs are in `.verify-logs/fix2/` (gitignored). Laptop Edge, no path shim.

- P2, no EDGE-CASES row. The case is a count of rows in `C:\Users\order\cooks\EDGE-CASES.md` that match `paste lookup|second (send )?path|sung lines`. Before, it counted 0, the last row was EC-15 and the file was last written at 22:24 (`red-edge-cases.log`). The fix appends EC-16. A privacy line names one send to an outside host while a second path sends more to the same host. Here that is `pasteLookup` (`src/song-search.ts:306`) sending up to two sung lines to musicbrainz.org. The row names the case that now catches it (check:privacy runs the real `pasteLookup`) and a trigger for any cook that adds an outside fetch or edits the privacy page. After, the same count reads 1 and the last row is EC-16 (`green-edge-cases.log`). That folder is in no git repo, so no commit holds the row.
- P3, "the title you typed" while the box takes title or artist. Not changed. It is the dictated line, an owner decision. QUESTIONS.md item 1 now names it.
- P3, two MusicBrainz lines where the brief asks for one. Not changed. QUESTIONS.md item 1 already asks Terry to keep, reword or remove the second.
- P3, "with no title or artist" can read as both missing. Not changed. Any rewording is part of the same owner decision, and `check:privacy` pins the exact string. QUESTIONS.md item 1 now names it and offers "with no title, or no artist".
- P3s carried (Terms line 7, "write to the contact below", `CONTACT_PLACEHOLDER` unescaped). Not changed, for the reasons in fix pass 1.

Also run after the fix, both exit 0: `check:privacy` ("59 stored keys described") and `check:legal-audit` (T1-T4 ok). This round changes only VERIFY.md and QUESTIONS.md in the repo. No file under `src/`, `worker/`, `scripts/` or `package.json` changed.

VERDICT: FAIL
P2 | CLASS=data-shape | scripts/build-privacy.ts:46 | Paste a chart with no title into the song editor (src/song-editor.tsx:309-312 runs look() on paste, src/song-search.ts:306 pasteLookup). The app sends up to 2 sung lyric lines to musicbrainz.org with no search typed. Probe .verify-logs/judge/paste-probe.ts sent ["hold me close tonight","walking down the lonely road"]. The new privacy line says only "the title you typed" goes. The brief dictated that wording, so widening it to cover paste lookups needs Terry's OK, and check-privacy.ts:89 asserts the exact line.
Nits:
P3 | CLASS=other | legal/TERMS-DRAFT.md:7 | The literal swap reads "Placeholders such as [COMPANY NAME], Brian Pruitt (contact details to be added), and [STATE] will be filled in". The brief allows only that swap, and LEGAL-TODO row 3 records it.
P3 | CLASS=other | scripts/check-legal-audit.ts:361 | With the file missing, T3's detail reads "0 @ found". T1 names the cause and T3 still fails.
P3 | CLASS=other | scripts/build-privacy.ts:54 | "Write to the contact below" points at Brian Pruitt with no way to reach him yet. This waits on rows 2 and 4. No address was made up, as the brief requires.

Judge evidence (Opus, deep, edfa0cf): every brief DONE MEANS item holds. The Terms file equals TERMS-DRAFT-SOURCE.md once the 6 placeholders are swapped (diff empty). The privacy root uses fileURLToPath. The STUN line matches the code (FREE_STUN is the only STUN outside the test overrides, src/connection-setting.tsx:59, src/gig-live.tsx:220). No existing assertion was removed or loosened. No SQL or Worker change. Rerun on laptop Edge: check:privacy exit 0 ("59 stored keys described"), check:legal-audit exit 0 (T1-T4 ok). Logs are in .verify-logs/judge/.

# legal-quickfix fix pass 1 (Nov 27 2026)

Goal: each judge finding gets a case that fails on `edfa0cf`, then the smallest fix that turns the same case green. Logs are in `.verify-logs/fix1/` (gitignored). Laptop Edge, no path shim.

- P2, paste lookup. `8154404` adds the case alone. `check:privacy` bundles `src/song-search.ts`, runs the real `pasteLookup` on a chart with no title and records what it sends. The page must hold `PASTE_LOOKUP_LINE` exactly when that list is not empty. On `8154404` it exits 1 with one FAIL, "sent ["hold me close tonight","walking down the lonely road"]" (`red-privacy.log`). The fix adds one line to the page under the dictated one, which stays word for word: "When you paste a chart with no title or artist, the app looks it up on MusicBrainz. It sends the chart's title, or, when the chart has none, up to two of its sung lines." After it `check:privacy` exits 0, "59 stored keys described" (`green-privacy.log`). Mutation: a `pasteLookup` that sends no sung lines turns the same case red with "sent []" (`mutant-no-sung-lines.log`), so the line cannot outlive the behavior. The judge noted the wording needs Terry's OK. This round adds the line rather than leave the page untrue, and QUESTIONS.md item 1 asks Terry to keep, reword or remove it. LEGAL-TODO row 5 records it.
- P3, T3 detail. With `legal/TERMS-DRAFT.md` moved aside, T3 read "0 @ found" on `edfa0cf` (`t3-before.log`) and now reads "the file is missing" (`t3-after.log`). T3 still fails there.
- P3, Terms line 7. Not changed. The brief allows only the placeholder swap, and LEGAL-TODO row 3 holds the rewording for later.
- P3, "write to the contact below". Not changed. It waits on Brian's details (LEGAL-TODO rows 2 and 4). No address was made up.

Also run after the fix, all exit 0: `npm run build`, `check:legal-audit`, `check:portable`, `check:one-copy`. No file under `src/` or `worker/` changed.

# legal-quickfix self-check (branch cook/legal-quickfix, Nov 27 2026)

Cook verdict, superseded by the judge block above: PASS
Pass 1 of 2. No P0, P1 or P2. Logs are in `C:\Users\order\cooks\reports\legal-quickfix-proof\` (outside the worktree).
Nits:
P3 | CLASS=other | scripts/check-legal-audit.ts:361 | With the Terms file missing, T3's detail reads "0 @ found". T1 names the real cause, and T3 still fails, so the case can still fail.
P3 | PRE-EXISTING | CLASS=other | scripts/build-privacy.ts:16 | `CONTACT_PLACEHOLDER` goes into the page without `escape`. It is a fixed string with no `&<>"'`, so nothing renders wrong today. Only `VITE_PRIVACY_CONTACT` is dynamic, and it is escaped.
P3 | CLASS=other | scripts/build-privacy.ts:54 | The page says "write to the contact below", and the contact names Brian Pruitt with details still to be added, so a reader cannot write yet. That waits on Terry and Brian (LEGAL-TODO rows 2 and 4). No address was made up.
P3 | CLASS=other | legal/TERMS-DRAFT.md:7 | After the literal swap, the placeholder list reads "[COMPANY NAME], Brian Pruitt (contact details to be added), and [STATE] will be filled in". The brief forbids any other change to the Terms, so it is left for a later edit (LEGAL-TODO row 3).

- Every new case fails before and passes after, on this Windows laptop with Edge and no path shim. Root case: red at 42b9884 ("root is /C:/.../lq-snap-42b9884/"), green from 15e48a2. MusicBrainz, STUN and Brian Pruitt contact cases: red at 15e48a2, green at fbb1372. T1-T4: red at 42b9884 and 15e48a2, green from e0e1750.
- Nine mutations on a HEAD snapshot each turn their own case red (M1 MusicBrainz line gone, M2 STUN line gone, M3 an https address on the page, M4 the old placeholder, M5 an @ in the placeholder, M6 the `.pathname` root, M7 one `[CONTACT EMAIL]` back, M8 an @ in the Terms, M9 `[COMPANY NAME]` filled in). The restored snapshot is green again.
- No case is weakened. The older "placeholder text, not an address" case still reads the live `CONTACT_PLACEHOLDER` and still forbids `@`.
- Does not apply: parameterized SQL and leader-only routes (no Worker or SQL change), CAN-SPAM (the app sends no email), auto-renewal (no paid plan). No analytics SDK, no new font host, no login wall or age step, and DMCA and copyright are untouched.

VERDICT: PASS
Nits:
P3 | CLASS=resilience | worker/room.ts:466 | "Asked" lives on the leader socket's attachment, as the brief chose. If the leader's socket drops and comes back, the new socket has not asked, so a player who joins after that blink is not prompted on joining until the leader taps Update now again. Prompts already shown are kept. Read from the code; no case covers a blink between the tap and a late join.
P3 | CLASS=resilience | worker/room.ts:479 | askedBefore honours an "asked" socket only when its player leads now. If an earlier leader leads again on the same socket, their old ask comes back into force for late joiners. At worst a phone that really is on another version gets one prompt it can put off. Read from the code.
P3 | CLASS=check-gap | scripts/check-update-now.ts:758 | U12 tests that the document does not scroll sideways. The strip clips its own overflow, so U12 did not see the version panel wrapping its note and rows into a second column off screen. The live run's screenshots showed it, and it was fixed in 5711cb9 (was P2). The case cannot be edited after commit 1; the fix was checked by eye in leader-update-now-{light,dark}.png.
P3 | CLASS=ui-rule | src/gig-check-in.css:159 | Reload was a word button; UI rule 1 asks for its universal icon. It is now icon-only, with the accessible name "Reload", in 361b533 (was P1 under the UI rules). The rule 3 and rule 4 readings are written in QUESTIONS.md.
P3 | CLASS=network | public/sw.js:6 | If the new index.html takes over 4 s, the service worker's navigation fallback can serve the cached old page after Update now. The player stays on the old version, their row still reads Needs the update, and a second tap tries again. Nothing is lost. sw.js is not this cook's to change.
P3 | CLASS=platform | scripts/check-offline.ts:1 | check:offline, check:gig, check:ux-gig-view and check:backup cannot run as-is on this Windows laptop: they build paths with URL.pathname, which gives C:\C:\. Path-patched temporary copies of all four passed; the Linux Deep verify runs the stock ones.

Checked and found sound:
- U1 to U14 green on the final head, three runs in a row; all 12 mutations turn their cases red.
- No reload without a tap: location.reload is called only from reloadOntoPublished (src/app-build.ts:42), which only Update now on the player's prompt and Reload on the leader's strip call. M9 proves U9 catches a reload on receipt.
- No stored data touched: the reload path writes no key. In U5 and the live run, localStorage is byte for byte equal, with a second account's data on the phone.
- No prompt from a non-leader: the Room reads the leader from the gig's own lineup record (worker/room.ts:463). A lineup member, the backup, a removed member and a guest are refused or reach no one (U6, M2).
- build.json is never cached: it is not precached, sw.js does no runtime caching (fromCache only falls through to fetch), and the phone fetches with cache no-store (M1 proves U4 catches a precached copy).
- The app still opens offline: the path-patched check:offline passed.
- 360 px light and dark: screenshots checked by eye after the fix.

# p2-song-info VERIFY.md from origin/mls-int-20261113 (kept verbatim for the merge into cook/p6-update-now)

VERDICT: PASS
Nits:
P3 | CLASS=state-machine | src/stage-bar.tsx:190 | The reset runs on any InGig mount where `leading` is false, so a member who set a solo speed and then joins on stage is put back to 100% too. It matches the intent (an on-stage member has no speed control), but no case covers it. Round-1 P2 is fixed: before eedcd08 H8 gives a ratio of 1.299 / 1.282 (.verify-logs/fix1/h8b-before.log), after it about 1.0 in 3 of 3 runs (h8b-after-1..3.log).
P3 | CLASS=other | scripts/check-gig-corners.ts:1124 | 1fae611 widens H8's tolerance from 0.05 to 0.1. H8 is new on this branch, not on the base, so this is not a P0, and 0.1 still catches the 1.2x leak (it measured 1.28-1.30).
P3 | CLASS=other | scripts/check-gig-corners.ts:544 | C6 counts only `gig*` room kinds and reads Sam's rate from his gig state, not from a drawn sheet. The row's wording is still met (mutation C6a goes red, H6c catches other kinds). The owner question in QUESTIONS.md is still open.
P3 | CLASS=other | src/reading-row.ts:40 | `unheard` listens before the scrollTop write. A clamped write fires no event, so a real scroll event can be swallowed for up to two frames.
P3 | CLASS=layout-width | src/styles.css:1227 | The 80 px bottom room and the title cap's 16 px base are literals. At 360 px each pair is exactly a third of the screen wide, with no margin.
P3 | CLASS=other | src/gig-corners.tsx:27 | The speed pair's − / + sit right above the stage bar's bpm − / + with the same glyphs. Only the accessible names tell them apart.
P3 PRE-EXISTING | CLASS=other | src/App.tsx:295 | The gig top line still writes `~120 bpm` (rule 11). tempoText lives in src/storage.ts, outside this cook, and the owner question is open.
P3 | CLASS=other | src/scroll-timing.ts:587 | The P0 fix (pass 1) and the P2 fix (pass 2) sit in a file outside the brief's owned list, against CLAUDE.md "stay inside the files your brief owns". QUESTIONS.md names both for the owner. Every check that touches scroll-timing is green apart from known Windows causes (.verify-logs/fix-p0, .verify-logs/fix-p2/after).
P3 | CLASS=other | scripts/check-ux-metronome-sheet.ts:570 | The chord x assert moved after the y lines (same value, same 0.5 px). The reorder cannot change the verdict and is named in the report, but not in the brief.
P3 | CLASS=other | src/song-info.css:1 | `.sheet > .meta` changes to 0.84em/600, a visible type change the brief did not ask for.
P3 | CLASS=other | src/sheet.tsx:268 | No case fails without the FONT_SETTLE_FRAMES=60 rAF refit.
P3 | CLASS=other | src/song-info.tsx:84 | onPointerDownCapture stopPropagation hides a row tap from every ancestor pointerdown listener, not only auto-scroll's.
P3 | CLASS=stale-ui | src/sheet.tsx:45 | The same song twice in one setlist or gig shares the key info/<ref>, so Song info stays open when moving between the two entries.
P3 | CLASS=state-machine | src/song-info.tsx:18 | MOVING_MS 1000: an auto-scroll slower than about 1 px/s reads as at rest, so the open is not held.
P3 | CLASS=stale-ui | src/song-notes.tsx:63 | No check drives the strip's unmount report {0,false}. I15 leaves the sheet first.
P3 | CLASS=layout-width | src/song-info.tsx:75 | A band song with no fields: the row appears when the notes reply lands and the chart drops 44 px.
P3 | CLASS=other | src/song-info.tsx:68 | The gig look-ahead band-follow scroll is not traced through a toggle (the report names it).
P3 | PRE-EXISTING | CLASS=layout-width | scripts/check-ux-metronome-sheet.ts:570 | Windows Edge chord x reads 112.00 against the Linux pin 109.59, the same as on the untouched base.

Self-check fix pass 2. The one P2 and its test-gap P3 are closed; none left open at P0 to P2.
CLOSED | CLASS=state-machine | src/scroll-timing.ts:587 | The P2: opening Song info 1 s into a scroll from the top dropped the reading row 20.6 px (1280x800) and 27.7 px (390x844) on the next frame. Root cause: `runScroll` worked the path out from where the chart sits in the scroller, and the path's top-of-chart part changes shape, not only place, when the chart moves down. The hold in song-info.tsx was right. Fix: `runScroll` notes the chart's start as a run begins and moves the whole path by however far the chart has moved since. A run in which the chart never moves gets the same path. check:song-info I17 (song 10 from scrollTop 0, every frame of the 600 ms after a real tap within 2 px of an untouched scroll, 390x844 and 1280x800) failed at 8fb07a3 ("27.7 px from where it was 24 ms after the tap, an untouched scroll -1.0 px") and passes with the fix, three runs in a row (26 ok). The judge's probe now reads within 0.6 px of the untouched run at every sample to 6 s at all three widths (.verify-logs/fix-p2/probe-fixed.txt).
CLOSED | CLASS=other | scripts/check-song-info.ts:478 | The test-gap P3 (the hold was measured part-way down, inside the click task only) is covered by I17, which reads every frame after the tap from the top of the chart.
CLOSED | CLASS=other | scripts/check-ux-sheet-controls-save.ts:508 | The prior P0 is fixed. The Song info tap before the pill is gone, and the case failed at 53e7532 and passes at e4b6cf0. I16 (song 10, 1280x800, closed, top > 0 after the pill) failed at 53e7532 and passes now. Auto-scroll stays on after a toggle at every width (probe-head.txt, `on` true in all samples).

# mls-int-20261113 VERIFY.md at 7b60f1c (PR 127 p2-view-pill and earlier, kept verbatim for the merge into cook/p2-song-info)

VERDICT: PASS
Nits:
P3 | PRE-EXISTING | CLASS=other | spike/server/drill.mjs:190 | check:spike-server failed both CI attempts at f63b714 on "relayed-ping spread p95 <= 8 ms" (87.7, 56.91 ms) and once on "room counted 278 leader messages, leader sent 281". This PR does not touch spike/ or worker/. No reproducing case for the spread failure and no fix here, so it can redden CI again. Details below.
P3 | CLASS=layout-width | src/styles.css:683 | Not changed. Folded under 430 px, the pill parts are unequal (46, 57 and 72 px), and from 430 to 539 px the text is 11 px. A layout change is not a small fix here. Left for the owner.
P3 | CLASS=layout-width | src/styles.css:640 | Not changed. Folded at 360 px a long key reads "A (pra?". Same reason.
