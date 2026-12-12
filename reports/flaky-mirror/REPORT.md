## HANDOFF
GOAL: check:mirror stops failing at case 4 (:280, "timed out waiting for Ben's hello: 0") and case 3 (:315-326, strip reads "Mike's phone isn't answering").
DECIDED: Test fix. Case 4 waits 5 s for a hello on a refused socket. Case 3 reads the strip as soon as Terry steps down, when the 10 s no-answer detector may already have run. Opus high.
REJECTED: Widening the 8 ms band-clock bound (:299); editing expected strip words.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (aa362cf, Dec 12): /workspace/process-decisions/2026-12-12-flaky-checks-plan.md; green on rerun after red at 2e0195f, 50cc8c3 (twice), ee89c2e, 3ec28f9; run 48183918289 logs-shard-6; commit 4fe1724 touched the no-answer timer.
NEEDS TERRY: none
Ruled out: any change to the 8 ms bound or the fake-clock cases.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (test code only).

# flaky-mirror: stopped at REPIN-NEEDED, no fix applied

Cook branch `cook/flaky-mirror`, base `origin/mls-int-20261113` = aa362cf. Laptop run: Windows 11, Edge as `CHROME`,
the mute import on `NODE_OPTIONS`, no path shim (check-mirror.ts builds its root with `fileURLToPath`). CI runs Chrome on Linux.

## Outcome

The brief's step 1 (log the timings on the unchanged waits, 4 at once, twice) did not reproduce either CI signature. It also
showed that check:mirror cannot reach "8 of 8 at 4 at once" on this laptop for reasons the brief rules out of scope. I
stopped there under the brief's rule ("Any other red check: REPIN-NEEDED, stop"). `scripts/check-mirror.ts` is
unchanged on the branch. The timing lines I added for step 1 are saved as `timing-logs.diff` next to this report.

- Case 4 is not a refused socket here. In all 9 instrumented runs Ben's Node socket opened, got the hello 0-33 ms later
  (46-221 ms after `new WebSocket`), and the room closed it with 4404 63-401 ms in. The room sends hello on every
  accepted upgrade (`worker/room.ts:122`) and closes 4404 only after Ben's `gig-state` ask (`worker/room.ts:510`). So
  in this code a 4404 close cannot come before the hello. A 5 s wait with 0 messages means the upgrade itself was slow or
  failed. That is not reproduced here, and "wait for hello or the 4404 close" would not change it, because no close can come
  first.
- Case 3's Terry read (:322-325) passed in all 14 runs. The silence age at the read was 5-79 ms, because 4fe1724
  (`src/gig-live-model.ts:395`) restarts `heardAt` when the phone stops leading. CI's words ("Mike's phone isn't
  answering" at :324) were seen only at 3ec28f9, which is before 4fe1724. I could not read the plan file
  (`/workspace/process-decisions/...` is on the Linux box, not this laptop). So I could not confirm which case went red at
  2e0195f, 50cc8c3 and ee89c2e.
- At 4 at once, the untouched script fails on other lines in every run (round clean-a, 4 of 4 exit 1):
  - case 1 :299 (8 ms bound; 11-381 ms seen) or :295 (flip wait timed out)
  - case 2 :372 (click back on a bar line)
  - case 10 (isn't answering at 11.2-12.5 s, against a 10 s window; or "the beat is still going on Sam's tab")
  - case 9 :309 (Sam "Out of sync · fixing")
  - case 3 :328 (Sam's strip never turns blue: Sam `out-of-sync` on the server route)
  - t739u :339 (Sam's strip "quiet")

  Case 3 :328 is a new case 3 signature, and it is Sam's sync, not Terry's strip. Run alone, the same script passes:
  base-solo-1 exit 0 (43 ok, clock error 0.00, 0.00, -0.08 ms) and mirror-solo-clean exit 0.

## QUESTIONS

- `REPIN-NEEDED check:mirror:299 case 1's 8 ms band-clock bound fails at 4 copies at once on this laptop (11.44-380.79 ms in 9 of 12 runs, :295 flip timeout in 1 more), and the brief rules out touching it. With it, :372 (case 2), case 10's 10 s/30 s windows, :309 (case 9), :328 (case 3, Sam out of sync) and :339 (t739u) also fail under the same load. "8 of 8 exit 0 (4 at once, twice)" cannot hold on Windows+Edge without changing cases the brief rules out. Re-pin the evidence row (for example 4 at once on the Linux box, or one at a time) or widen the scope.`
- `REPIN-NEEDED check:mirror:280 / :324 the GOAL's two CI signatures did not reproduce in 12 runs at 4 at once (8 with timing lines) or 2 runs alone. Case 4's hello came in 46-221 ms, and case 3's silence age at the strip read was 5-79 ms. The DECIDED mechanisms ("hello on a refused socket"; "the 10 s detector may already have run") do not match the timings or the code (hello always comes before any 4404; heardAt restarts at step-down since 4fe1724). A fix to those waits could not be shown red before and green after. Needs the CI log for the post-4fe1724 reds (2e0195f, 50cc8c3, ee89c2e) to pin the real signature.`
- No REAL-RACE: in every run, Terry's strip read "Mike is leading" at the step-down with a silence age under 80 ms.
- `pstack:poteto-mode` was not loaded: the Skill tool refuses it (disable-model-invocation, so only the user can start it). I worked the brief without it.

## Runs (full logs in `C:\Users\order\cooks\runs\My-Lead-Sheet_flaky-mirror_20261212-014456\tool-logs`)

| Run | Script | q exit | Case 4 hello / close | Case 3 silence age at read | Failing cases |
|---|---|---|---|---|---|
| base-a-1..4 (4 at once) | timing lines | 1,1,1,1 | hello +124/+169/+200/+221, close 4404 all | 5, 34, 35, 51 ms; "Mike is leading" | 1 (:299) in 4; 2 in 2; 10 in 4 |
| base-b-1..4 (4 at once) | timing lines | 1,1,1,0 | hello +93/+159/+46/+170, close 4404 all | 66, 11, 23, 79 ms; "Mike is leading" | 1 (:299) in 3; 10 in 3 |
| clean-a-1..4 (4 at once) | untouched | 1,1,1,1 | (no timing lines; case 4 ok in 4) | (case 3 :324 ok in 4) | 1 in 3; 2 in 3; 9, 3 :328, t739u in 2; 10 in 4 |
| base-solo-1 | timing lines | 0 | hello +36, close 4404 +144 | 13 ms | none (43 ok) |
| mirror-solo-clean | untouched | 0 | ok | ok | none |

## Evidence

| Objective | One proof | Result |
|---|---|---|
| flake gone | npm run check:mirror: 8 of 8 exit 0 (4 at once, twice) | NOT MET. Untouched, 4 at once: clean-a exit 1,1,1,1; with timing lines: base-a 1,1,1,1 and base-b 1,1,1,0. Alone: base-solo-1 exit=0, mirror-solo-clean exit=0. REPIN-NEEDED above. |
| nothing weakened | git diff vs origin/mls-int-20261113 on scripts/check-mirror.ts (ASSERT-DIFF.txt) | MET. The diff is empty: no assert text, expected value, cap or timeout ceiling changed. |
| neighbours | check:gig-plan-record, check:setlist-builder exit 0 | MET. `q: [gig-plan-record] exit=0`, `q: [setlist-builder] exit=0`; `q: [build] exit=0`; no lint script in package.json. |
