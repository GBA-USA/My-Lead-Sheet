## HANDOFF
STATUS: STOPPED at the brief's save-on-exit gate. No check file was edited.
GOAL: The account, settings, session and route checks prove the walled app: after Sign out, on a new phone, and on a phone whose launch probe is refused, the player is on the sign-in screen and their data is still on the phone; no case depends on a signed-out app. Tests only.
WHY STOPPED: The brief (Rule flips, check-save-on-exit.ts) says: run check:save-on-exit once in required mode at the start head, and if any case outside X12 is red, write `REPIN-NEEDED check:save-on-exit:<line> <case names>` for the whole list and stop; CoS writes the fates. 30 cases outside X12 are red in required mode (26 of them only in required mode).
START HEAD: `ee84b712212a8d8dc636767dd07a92997327e30d` (origin/mls-int-20261113, PR 280 merged).
CHANGES: none under `scripts/`, `src/`, `worker/`, `functions/` or `package.json`. This commit adds only `reports/signin-flip-account/`.
NEXT: CoS writes the save-on-exit fates (re-pin or a brief change), then the cook can restart from the same base.

REPIN-NEEDED check:save-on-exit:351,371,392,409,430,451,474,490,513,578,635,654,673,732,755,926,936,959,978,999,1016,1034,1059,1078,1109,1132 X1 no bar, no shift; X2 Back asks once; X3 every way out; X4 first Save; X5 Live moves; X6 decide later; X7 Don't save; X8 where Save goes; X9 a switch asks first; X11 no room; X14 reload with no network; X15 deleted song; X16 fits and reads; X17 a taught take; X18 old data; G1 text size (guard); G2 at once (guard); X16 focus kept; X16-fill the theme's colors; X17-marks the take itself; X6b a later move; X6c two changed songs; X6d history.back() with the question open; X11b a refused Save on a pick, then a second pick; X21 drafts key full; X21b drafts key full, then deleted. All 26 are green with the Worker's `ACCOUNT_REQUIRED` empty and red with it "1"; each times out waiting for `.shell-header` ("#/songs to load" or "#/song/801") because `freshPhone()` (:185) starts a phone with a library and no mark, which the wall covers once the launch probe's 401 says accounts are required.

Also red outside X12, but red in the control run too (this box, required mode off), so not proven to be the wall:
- check:save-on-exit:545 X10 locked songs: "joining the band answered 502" (both runs).
- check:save-on-exit:1150 X21c signed-out drafts key full, then a sign-in: required run times out at "#/songs to load"; control run times out at "the signed-in account screen" (expected to retire, per the brief).
- check:save-on-exit:1195-1196 X22 and X22-gig, a song that loads late: both runs time out waiting for the band song address. These two and X10 need a band join; this box's Worker answers that join 502 in both modes.
- X12 (:594, in scope) is red in both runs: "timed out waiting for the phone to sign out".

## What ran

| Run | Mode | Command | Result | Log |
|---|---|---|---|---|
| gate | required (`MLS_ACCOUNT_REQUIRED=1`, which `apiVars` turns into `ACCOUNT_REQUIRED: "1"` for the one `startApi` at :125; no file edit) | `npm run check:save-on-exit` | EXIT=1, 31 FAIL, 17 ok | `reports/signin-flip-account/gate-save-on-exit-required.log` |
| control | not required (`ACCOUNT_REQUIRED` empty, as in worker/wrangler.jsonc) | `npm run check:save-on-exit` | EXIT=1, 5 FAIL (X10, X12, X21c, X22, X22-gig), 43 ok | `reports/signin-flip-account/gate-save-on-exit-control.log` |

Green in required mode (kept for the fates): X13, X19, X19b, X19b-drop, X19b-401, X20, X20b, X22b, the six X23 cases, G3, G4, no page errors.

## Fate table
Not written: the cook stopped before converting any case. Case counts are unchanged in all eleven files.

## Open issues
- The REPIN-NEEDED line above.
- The control run's 5 reds at the start head on this box (X10, X12, X21c, X22, X22-gig). Not investigated further: the brief stops here.
- Nothing deployed. No PR opened for a stopped cook.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| eleven checks green in required mode | not run: stopped at the save-on-exit gate | UNPROVEN | — |
| save-on-exit gate at the start head | 26 cases outside X12 red only in required mode | FAIL (REPIN-NEEDED) | `reports/signin-flip-account/gate-save-on-exit-required.log`, `reports/signin-flip-account/gate-save-on-exit-control.log` |
| every signed-out case has a written fate | not written | UNPROVEN | — |
| the launch probe still sends exactly one request | check:session-probe not run | UNPROVEN | — |
| shared-phone privacy still proven | not run | UNPROVEN | — |
| Preview-on cases unchanged | `git diff ee84b71 -- scripts/` is empty | PASS | — |
| product untouched | name-only diff lists only `reports/signin-flip-account/` | PASS | — |
