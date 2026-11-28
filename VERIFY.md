VERDICT: none. The Opus judge was not run: the cook stopped on QUESTIONS.md, because two cases outside the brief's two rewrites still assert the old pause-on-grab rule and are red.
# scroll-drag-follow self-check (branch cook/scroll-drag-follow, Nov 28 2026)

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
