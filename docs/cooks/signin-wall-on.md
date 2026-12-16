/pstack:poteto-mode

## HANDOFF
GOAL: Accounts are required wherever the code is deployed next: the test and production settings say so, and every check runs against a Worker that requires accounts unless it says otherwise.
DECIDED: Opus high (sign-in release step). `ACCOUNT_REQUIRED` becomes "1" in the `test` and `production` blocks of `worker/wrangler.jsonc`; the top-level block stays without it. `startApi` in `scripts/api-session.ts` starts every check's Worker with `ACCOUNT_REQUIRED: "1"` by default; a check may still pass `ACCOUNT_REQUIRED: ""` in its own call (the Preview-on cases of check:ux-preview-entry do). The `MLS_ACCOUNT_REQUIRED` knob is removed from `startApi`, since the default now does its job. `check:signin-wall` gains a case that reads the config, the way scripts/check-library-consistency.ts:123-126 reads `MY_SONGS_PER_ACCOUNT`. `worker/README.md` says what the setting does and that it is on. This cook deploys nothing: the wall reaches Live only when Terry deploys.
REJECTED: deploying, `wrangler deploy`, `--remote`; turning the setting on for a Preview server (plan section 9 Q5); fixing a check that turns red here (that is a flip cook's miss: report it, do not patch it).
Ruled out: every file under src/; removing the "0" branch or the var (cook signin-wall-cleanup); any check file other than the two named.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: docs/PLAN-signin-guest.md section 4.2 (order of life); Terry decision 1, Dec 15 2026.
NEEDS TERRY: Terry's go to turn the wall on (this is the release decision), and the answer to plan section 9 Q5 for Preview. Do not start until CoS writes the go here.
Context budget: 200K, reason: 4 files, but the proof is the whole suite on CI.
Changes: `ACCOUNT_REQUIRED` is "1" in the test and production config; every check's Worker requires accounts by default. No screen changes in the code; the app's behaviour changes on the next deploy.

## Owned files
worker/wrangler.jsonc, worker/README.md, scripts/api-session.ts, scripts/check-signin-wall.ts. No package.json line.

## Rule flips
None are yours: the four signin-flip cooks converted every signed-out case and each of their checks already passes `ACCOUNT_REQUIRED: "1"` itself. What this cook changes for the rest: the 76 checks that sign in on the app's own sign-in screen now meet it already open (the two-start `signUp` in scripts/app-page.ts handles that), and a no-account first paint now waits for the Worker's first answer. Pins to read before the CI run, at 106e0cd: scripts/check-library-consistency.ts 123-126 (asserts what the test and production blocks declare for another var: your new line must not break its top-level assert at :125); scripts/check-portable.ts (reads every var in worker/wrangler.jsonc: "1" is not an origin or an id); scripts/check-ux-preview-entry.ts 148-200 (Preview on: must pass `ACCOUNT_REQUIRED: ""`, set by cook signin-flip-account). Before pushing, run on the laptop with the new default: the 5 `signUp` callers of cook signin-checks-helpers (check:a11y-basics, check:hold-tip, check:list-rows, check:song-info, check:ux-layout-fix) and 5 that sign in by their own taps (check:account, check:backup, check:friends, check:chat, check:new-song). Any check red on the laptop or on CI Deep verify for this reason is written as `REPIN-NEEDED <check>:<line> <reason>`, one line each, and the cook stops: CoS queues one fix cook per area. Do not edit those checks here.

## Required test cases
- `check:signin-wall` "config": the test and production blocks declare "1"; the top-level block does not; with the test block's vars the Worker answers `accountRequired: true` on `GET /api/auth/config`.
- `startApi()` with no argument starts a Worker that answers `accountRequired: true`; `startApi({ ACCOUNT_REQUIRED: "" })` answers false.
- The ten named laptop checks green, auth-family ones one at a time.
- CI Deep verify on the branch: the summary table in REPORT, every check, with each red one either rerun green once or listed as REPIN-NEEDED.
### Tests the reviewer will expect
- Happy path and one failure: a config where production is "1" and test is empty fails "config" by name.
- Bite proof: set the production value back to "" and show "config" red.
- UI widths, light and dark: does not apply, no screen code changes.

## Evidence checklist
| Objective | One proof |
|---|---|
| the setting is on for test and production, not top-level | check:signin-wall "config" |
| checks run in required mode by default | the two `startApi` probes, in REPORT |
| nothing hard-coded leaked into config | check:portable |
| the other var's config check still passes | check:library-consistency |
| the whole suite is green in required mode | CI Deep verify summary (link and table in REPORT) |
| nothing deployed | REPORT states it; no `wrangler` in any tool log (grep) |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/signin-wall-on worktree off origin/mls-int-20261113, after signin-move-songs and the four signin-flip cooks have merged. Before starting, read context/INDEX.md (your laptop's cooks\context\INDEX.md, read only) and open only what this job needs. Never push, deploy, run wrangler, or touch Live, main, Brian's repo or Cloudflare Access. No secrets. No screen is touched in this cook; if one must be, stop and say so (theme tokens only, 44 px hit boxes, no gradients, glows, glassy panels or card stacks would apply). Do not run the full `npm run verify` on the laptop; CI Deep verify on Linux is the gate. A red check gets one rerun before it is called real. Any red check: `REPIN-NEEDED <check>:<line> <reason>` in REPORT and stop; do not edit it. Named checks only, through `q`. Report: reports/signin-wall-on/REPORT.md.
