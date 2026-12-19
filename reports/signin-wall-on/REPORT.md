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

Writer this run: Claude Duet. Go: Terry t2068u (Dec 18 2026), relayed by CoS in `m_mxu5of536e2dde2455`; Preview Q5 answered yes (keep the off-switch).

STATUS: STOPPED at REPIN-NEEDED (5 checks outside this cook go red in required mode). The four owned files are done and their own proofs pass. CI Deep verify was not started, since the cook stops here. PR not opened (CoS's call once the repins land).

Base: `origin/mls-int-20261113` at `24a382c3dde3bdbe65dd093aec7fd5e8daad9c7d`. Nothing deployed: no `wrangler deploy`, no `--remote`, no Preview or Live deploy. Checks only start local Workers through `startApi` (`unstable_startWorker`), and `grep -rn "wrangler deploy\|--remote" reports/signin-wall-on/logs` finds nothing.

## REPIN-NEEDED

```
REPIN-NEEDED check:a11y-basics:135 app.library() waits for the app header before signUp at :143; a new phone on a required Worker sits on the sign-in screen, so it times out (red twice; green at base 24a382c)
REPIN-NEEDED check:song-info:255 app.library() waits for the app header on a new phone before any sign-in (also :674 before signUp at :675); walled, times out (red twice; green at base)
REPIN-NEEDED check:ux-layout-fix:205 app.library() before signUp at :206; walled, times out (red twice; green at base)
REPIN-NEEDED check:account:47 waits for .shell-header before signing in, and :70 asserts no GET /api/auth/config before the sheet opens; on the wall the sheet is open at launch and asks for the config (red twice; green at base)
REPIN-NEEDED check:ux-preview-entry:43 the Preview-on Worker (PREVIEW_OPEN_ACCESS "1") does not pass ACCOUNT_REQUIRED "" (the brief expected signin-flip-account to set it); with the new default the wall comes before Preview entry and both Preview-on browser cases time out
```

Laptop control: the four first rows were run on base `24a382c` (this cook's `api-session.ts` and `wrangler.jsonc` put back) and pass: `logs/*-control-base.log`. check:a11y-basics, song-info and ux-layout-fix are 3 of the 5 `signUp` callers the brief named: `signUp` handles an open sheet, but each check calls `app.library()` first.

## What Preview needs (t2068u item 2)

With `ACCOUNT_REQUIRED` "1" in the `test` block, a Preview deploy (`--env test`) shows the wall **even if it still passes `--var PREVIEW_OPEN_ACCESS:1`**. check:ux-preview-entry:43 proves it: a Worker with `PREVIEW_OPEN_ACCESS` "1" and `ACCOUNT_REQUIRED` "1" walls a signed-out phone, so it is never signed in to Preview. So nothing has to be removed from deploy-preview.ps1 for the wall to show; it shows on the next Preview deploy. The off-switch back to open access is `--var ACCOUNT_REQUIRED:0` **plus** `--var PREVIEW_OPEN_ACCESS:1` (worker/README.md says so). Dropping `PREVIEW_OPEN_ACCESS:1` from the deploy is still tidy, but it is not what turns the wall on. `PREVIEW_OPEN_ACCESS` stays declared "" in both blocks, and the "0" branch is untouched.

## What changed

| File | Change |
|---|---|
| worker/wrangler.jsonc | `ACCOUNT_REQUIRED` "" → "1" in `env.test.vars` and `env.production.vars`; top level unchanged (no vars) |
| scripts/api-session.ts | `apiVars(extra)` puts `ACCOUNT_REQUIRED: "1"` before `extra`; the `MLS_ACCOUNT_REQUIRED` knob and the `env` parameter are removed |
| scripts/check-signin-wall.ts | new cases "config" and "defaults" (no browser); the off Worker passes `ACCOUNT_REQUIRED: ""`; the required Worker uses the default (env juggling removed) |
| worker/README.md | `ACCOUNT_REQUIRED` row: on in test and production, the off-switch, and the Preview note above |

No file under src/. No other check edited. Local runs used the uncommitted `scripts/chrome.ts` content-length shim from signin-flip-account ("This sandbox's 502"); it is not in the branch.

## Proofs

- check:signin-wall: 23 of 23 ok (`logs/signin-wall.log`), including "config" and "defaults".
- "config" failure path: in-case, a config with production "1" and test "" gives exactly `the test config does not declare ACCOUNT_REQUIRED "1"`.
- Bite: production set back to "" on disk → "config" FAIL by name (`got ["the production config does not declare ACCOUNT_REQUIRED \"1\""]`), exit 1 (`logs/bite-production-empty.log`); file put back after.
- `startApi` probes ("defaults"): `startApi()` → `accountRequired: true`; `startApi({ ACCOUNT_REQUIRED: "" })` → `false`.
- check:portable passed; check:library-consistency passed (its top-level assert at :125 holds).
- Named ten, one at a time: hold-tip, list-rows, backup, friends, chat, new-song PASS; a11y-basics, song-info, ux-layout-fix, account FAIL twice (REPIN-NEEDED above). ux-preview-entry run too (brief pin): FAIL (REPIN-NEEDED).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| the setting is on for test and production, not top-level | check:signin-wall "config" (+ bite) | PASS | reports/signin-wall-on/logs/signin-wall.log, bite-production-empty.log |
| checks run in required mode by default | check:signin-wall "defaults" (the two `startApi` probes) | PASS | reports/signin-wall-on/logs/signin-wall.log |
| nothing hard-coded leaked into config | check:portable | PASS | reports/signin-wall-on/logs/portable.log |
| the other var's config check still passes | check:library-consistency | PASS | reports/signin-wall-on/logs/library-consistency.log |
| the whole suite is green in required mode | CI Deep verify | UNPROVEN (stopped at 5 REPIN-NEEDED; 4 of the 10 named laptop checks and ux-preview-entry red) | reports/signin-wall-on/logs/{a11y-basics,song-info,ux-layout-fix,account,ux-preview-entry}*.log |
| nothing deployed | REPORT statement; grep of logs finds no `wrangler deploy`/`--remote` | PASS | reports/signin-wall-on/logs/ |
