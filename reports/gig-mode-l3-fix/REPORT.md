# gig-mode-l3-fix

Goal: stop the recurring L3 failure in check:gig-mode-sync-fixes.

L3 failed because of an app bug, and the app is fixed. The Join gig button disappeared for the length of one server reply just after a late member was let in. A real player could tap in that gap and hit nothing.

## Root cause

When Kit's phone wakes after being let in, two reads go out at once.

1. `gig/live` answers with the gig, and the strip shows Join gig.
2. `gig/open` says Kit is now on the lineup. The gig page downloads the set, then calls `letIn()` (`src/gig-view-screen.tsx:161`).

`letIn()` changes `admitted`, which reruns the effect in `useLiveGig` (`src/gig-live.tsx`). At c929d682 line 205, that effect began with `setGigs(null)`. With no list there is no gig, so the whole strip was removed until the next `gig/live` reply. The check saw the button, the strip was removed, and the click found nothing. The gap lasts one server reply, so I infer that a slow CI machine hits it more often than this laptop.

Evidence:

- The crash is the Join gig click. Running that expression in V8 gives the frames `1:176` and `1:188`, the same as the CI log. The "Let in" click in L3 gives one frame at `1:128`.
- The CI log's text of Kit's screen at the failure has no strip at all. It has no Join gig, no Getting the setlist and no close button. The set was already on the phone.
- The new case J1 makes the replies arrive in that order. On the unfixed app the strip read `["join","","join"]` with nobody tapping.

## Fix

`src/gig-live.tsx`: the list keeps its last answer while the phone asks again. It is cleared only when the account changes. A `pending` flag replaces `unanswered`, so a screen that must wait for a fresh answer still waits and does not draw song 1 early.

The two-step lookup in `joinGig` is unchanged. Making the click atomic would have hidden this bug. L3 is unchanged.

New cases in `scripts/check-gig-mode-sync-fixes.ts`:

- J1: Join gig, once offered, stays while the phone asks again.
- J2: Join gig, never tapped, goes once the gig has ended.

## Results

| Run | Conditions | L3 | J1, J2 | Other failures |
| --- | --- | --- | --- | --- |
| 1 | beside run 2 | ok | ok | S1, S2 |
| 2 | beside run 1 | ok | ok | S1 |
| 3 | beside live-banner and live-session-menu | ok | ok | S1 |
| 4 | alone | ok | ok | none, 26 of 26 |

S1 and S2 are timing cases with a 3 s limit. Runs 1 to 3 failed S1 at 4.7 to 5.0 s because I ran two browser checks at once. Alone, S1 passed twice on the unfixed app (961 and 891 ms), twice on the fixed app (1174 and 960 ms), and in run 4 (904 ms). S2 passed in runs 2, 3 and 4, so the no-Wi-Fi limit did not apply here.

`check:live-banner` and `check:live-session-menu` pass. `npm run build` passes.

## Not done

- The full `npm run verify` was not run, as briefed. CI Deep verify has not seen this fix.
- Nothing was pushed and no PR was opened.

## HANDOFF

GOAL: Stop the recurring check:gig-mode-sync-fixes L3 failure.
DECIDED: App bug. `useLiveGig` keeps the list of live gigs while it asks again after `letIn()`.
REJECTED: Atomic click in the check, because it would hide the bug. Longer timeouts and retries.
DONE: Fix and failing-first test committed on cook/gig-mode-l3-fix.
NEXT: Review, then Deep verify on Linux.
NEEDS TERRY: nothing.

## EVIDENCE

Log paths are under `reports/gig-mode-l3-fix/logs/`.

| Objective | Proof | Result | Log path |
| --- | --- | --- | --- |
| Reproduce the cause | J1 on the unfixed app | FAIL, `["join","","join"]` | red-J1-before-fix.txt |
| L3 ok, run 1 | full check | L3 ok, exit 1 from S1 and S2 | sync-fixes-run1.txt |
| L3 ok, run 2 | full check | L3 ok, exit 1 from S1 | sync-fixes-run2.txt |
| L3 ok, run 3 | full check | L3 ok, exit 1 from S1 | sync-fixes-run3.txt |
| Clean full run | full check, alone | 26 of 26, exit 0 | sync-fixes-run4-alone.txt |
| S1 failures come from load | S1 alone, base and fixed, twice each | 4 of 4 ok | S1-alone-*.txt |
| Join gig stays until tapped or the gig ends | J1 and J2 | ok in 4 of 4 | sync-fixes-run*.txt |
| Late-join banner still works | check:live-banner | exit 0 | live-banner.txt |
| Letting players in from the stage menu still works | check:live-session-menu | exit 0 | live-session-menu.txt |
| Build | npm run build | exit 0 | build.txt |

pstack loaded in this session: yes (poteto-mode 0.15.46, Bug fix playbook).
