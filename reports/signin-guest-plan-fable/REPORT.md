# REPORT: signin-guest-plan-fable

## HANDOFF
GOAL: Write one build-ready plan, docs/PLAN-signin-guest.md, plus copy-ready build briefs under docs/cooks/, for Terry's new sign-in model: required accounts for owners and members, asked move of existing no-account phone songs, and no-account guests on a flat 7-day pass with reminders. Planning only.
DECIDED (Terry, Dec 15 2026 7:14-7:26 PM ET; fixed lines, anything touching them goes back to Terry):
1. Owners and band members must have an account and be signed in. The no-account Guest mode for ordinary users goes away. First open needs a signal to sign up or sign in; after that the app opens offline from the phone.
2. A session that ends keeps all data on the phone and routes to sign-in once online (cook session-end-keep-data owns this; build on it, don't redo it). No "signed out" notice.
3. Guests do NOT create an account or sign in: get the app, accept the invite, see only what was shared with them, for a flat 7 days from accepting (replaces today's admin-picked last day, gig day + up to 14). After that they create an account to get back in.
4. Guests get a "1 day left" and a "1 hour left" reminder, each with a nudge and a button to create an account. There is no push today (public/sw.js caches only; no PushManager, Notification or VAPID anywhere): plan in-app reminders, and write a separate costed section on real phone push (VAPID keys, subscription storage, Worker cron, permission prompt, iPhone home-screen-only limits). Do not put push in a build brief.
5. Existing no-account users with songs on the phone are ASKED before those songs move into the new account at sign-up.
6. Terry decides; no Brian check. This overrides the SHARED-LESSONS line "No login wall up front".
7. A guest pass always runs the full 7 days from accepting, even if its gig ends sooner (Terry card t1923s8733, 8:10 PM ET).
8. A guest who creates an account after their 7 days does NOT get that gig back; they need a new invite (Terry card t1923s8733, 8:10 PM ET).
REJECTED: guest sign-in; guest accounts; push in this batch.
Ruled out: changing session-end handling (session-end-keep-data); V3-7 founder rule.
DONE MEANS: plan plus briefs committed; `git diff --name-only origin/mls-int-20261113...HEAD` lists only docs/PLAN-signin-guest.md, docs/cooks/signin-*.md and reports/signin-guest-plan-fable/*; build and check:plan-docs green; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: origin/mls-int-20261113 at 106e0cd or later; worker/room-guest.ts (claimed_by = account, PAST_GIG_MS, FLOOR_MS), App.tsx:383 (guest pass needs an account today), account.tsx useAccount and usePreviewEntry, storage.ts per-account mode, guest-pass.tsx, gig-view.tsx, chat.tsx.
NEEDS TERRY: list any other open product questions; never settle one by guessing.
Context budget: 400K, reason: Fable planning.
Changes: none (docs only).

## What was written

| File | What it is |
|---|---|
| `docs/PLAN-signin-guest.md` | The plan: summary and Decision map (0), Map with the CLAUDE.md wording for Terry (1), check fallout measured (2), no-account guest identity (3), the wall, the rollout switch, the asked move and the guest phone (4), split table (5), briefs and Brief audit (6), push costed (7), cost and risk (8), NEEDS TERRY (9), latitude used (10), Appendix A |
| `docs/cooks/signin-*.md` | 17 build briefs, one per cook, none with "fable" in its id |
| `reports/signin-guest-plan-fable/measure-checks.mjs` | Read-only script that measures every `scripts/check-*.ts` (how it opens the app, whether it signs in, which lines pin today's rules). Build cooks re-run it at their own head |
| `reports/signin-guest-plan-fable/check-fallout.md` | Its `fallout` output at 106e0cd: 146 rows |
| `reports/signin-guest-plan-fable/check-pins.txt` | Its `pins` output at 106e0cd: every pin line by check and kind |
| `reports/signin-guest-plan-fable/audit-briefs.mjs` | Read-only script that audits the 17 briefs against the brief shape; exits 1 on any gap |
| `reports/signin-guest-plan-fable/brief-audit.md` | Its output: 17 briefs, 0 gaps |
| `reports/signin-guest-plan-fable/wall-launch.mjs` | Fix pass 1. A model of the no-account launch (three candidate rules, eight invariants), the launch table of plan section 4.2 (`table` mode), and checks that hold the plan and briefs to the model; exits 1 on any FAIL; `--root <tree>` runs it on another tree's docs |
| `reports/signin-guest-plan-fable/probe-first-launch-keys.mjs` | Fix pass 1. Read-only browser probe: which localStorage keys today's app writes on a first launch with no tap, on an empty profile and on a check page |
| `reports/signin-guest-plan-fable/FIX-PROOF.txt` | Fix pass 1: `CHECK=none`, the red and green runs |
| `reports/signin-guest-plan-fable/EDGE-CASES-row.md` | Fix pass 1: the ready-to-paste row, EC-241 |

Base and head: branch `cook/signin-guest-plan-fable` off `origin/mls-int-20261113` at `106e0cd`. Every file:line in the plan and briefs was read at that commit.

## The plan in ten lines

1. 146 of 179 checks open the app; 35 never sign in (the brief's 28 plus 7 that start Chrome, use the fake DOM or server-render); 76 start signed out and sign in on the app's own screen. Three tests-only cooks move the 35 to a returning-phone start first, with no product change.
2. A guest is a second kind of caller, not an account: a signed `mls_guest` cookie minted only when a live, unclaimed pass is accepted. 8 routes and the room socket open to it; a sweep check proves the other 77 stay closed.
3. A pass runs a flat 7 days from accepting and outlives its gig; the admin's length picker goes.
4. The guest's phone accepts with no sign-in, shows only its gig, works offline, reminds at 1 day and 1 hour in the app, and ends at 7 days.
5. The wall ships dark behind one Worker setting, `ACCOUNT_REQUIRED`, because 43 check files hold a signed-out case; four flip cooks convert them in groups; one config cook turns it on; two cleanup cooks remove the switch and the dead screens. While the setting is off a phone already in use never sees the hold or the wall, signal or not (fix pass 1; the launch table in plan 4.2).
6. A first sign-in on a phone with no-account songs asks before they become the account's.
7. Real push is costed in section 7 and is in no brief.
8. 17 cooks, all Opus. The first four need no answer from Terry.
9. Eleven questions for Terry in section 9; five hold a cook (Q1, Q2, Q7, Q9, Q10).
10. Section 10 lists each place the plan used its latitude and why.

## NEEDS TERRY (full table in plan section 9)

- Q1 how long an invite stays open before it is accepted (holds `signin-guest-week`).
- Q2 whether a guest who creates an account inside the 7 days keeps the gig to its end (holds `signin-guest-keep`).
- Q3 a guest who changes phone or adds the app to the Home Screen after accepting.
- Q4 the name on a guest's chat messages.
- Q5 whether Preview keeps its automatic accounts.
- Q6 a cap on guest passes per gig.
- Q7 what "Not now" offers in the asked move, and a second account on the same phone (holds `signin-move-songs`).
- Q8 a signed-in person opening a guest invite.
- Q9 the go for shipping the wall dark behind a server setting (holds `signin-wall` and everything after it). It now names the one thing that changes while the setting is off: a brand-new phone that cannot reach the server at its first launch sees the sign-in screen with Try again, not the app.
- Q10 guest passes that already exist when the 7-day rule ships: does decision 7 reach a pass accepted before that day? (holds `signin-guest-week`; put it to Terry together with Q1).
- Q11 whether no-account players on Live are told before the wall turns on.

## QUESTIONS (facts that differ from the brief or the context pack)

- The brief says "about 28 browser checks never sign in". Measured: 28 through the shared openers, 35 in all (plan 2.1). Three of the 35 (`check:bpm`, `check:learn`, `check:metronome`) mount no `App` and should need no change.
- The brief calls `PAST_GIG_MS` and `FLOOR_MS` the pass cap. There is no cap on the number of passes per gig in `worker/room-guest.ts`; PR 250 "guest-pass-cap" capped the length only. Plan Q6 asks about a count cap.
- One check pins today's silent song move by name: `scripts/check-my-songs-per-account.ts:271-329`. It is in the `signin-move-songs` brief's Rule flips.
- `check:usage-limits` is not registered in package.json at 106e0cd, so no brief names it as a queue check.
- The context pack line "No login wall up front" (locked-decisions, Dec 2 2026) and the REVIEW.md "Always a P1" line about a login wall both conflict with Decision 1; plan 1.5 gives replacement wording for Terry and CoS. This cook edited neither.

## Notes for the runner

- The brief's first line asks for the pstack poteto-mode skill. The Skill tool refused it ("cannot be used with Skill tool due to disable-model-invocation"), so it was not loaded and not imitated. The brief was worked directly.
- The worktree had no `node_modules`. `npm ci` was run inside the worktree (log below); it changed no tracked file. npm did not run three install scripts (esbuild twice, workerd); build, check:plan-docs and check:portable still ran and exited 0.
- No app code, no check, no package.json and no queue row was changed. Nothing was pushed or deployed; no wrangler command was run.
- Line ranges in the briefs: case starts were taken from grep output and case spans from a script that finds each enclosing `check(` block at 106e0cd. `session-end-keep-data` will move lines in 12 check scripts; each brief gives the grep that finds its pins again.

## Name-only diff (docs only)

`git diff --name-only origin/mls-int-20261113...HEAD`:

```
docs/PLAN-signin-guest.md
docs/cooks/signin-checks-helpers.md
docs/cooks/signin-checks-start-a.md
docs/cooks/signin-checks-start-b.md
docs/cooks/signin-flip-account.md
docs/cooks/signin-flip-bands.md
docs/cooks/signin-flip-links.md
docs/cooks/signin-flip-songs.md
docs/cooks/signin-guest-identity.md
docs/cooks/signin-guest-keep.md
docs/cooks/signin-guest-phone.md
docs/cooks/signin-guest-reminders.md
docs/cooks/signin-guest-week.md
docs/cooks/signin-move-songs.md
docs/cooks/signin-screens-cleanup.md
docs/cooks/signin-wall-cleanup.md
docs/cooks/signin-wall-on.md
docs/cooks/signin-wall.md
reports/signin-guest-plan-fable/EDGE-CASES-row.md
reports/signin-guest-plan-fable/FIX-PROOF.txt
reports/signin-guest-plan-fable/REPORT.md
reports/signin-guest-plan-fable/audit-briefs.mjs
reports/signin-guest-plan-fable/brief-audit.md
reports/signin-guest-plan-fable/check-fallout.md
reports/signin-guest-plan-fable/check-pins.txt
reports/signin-guest-plan-fable/measure-checks.mjs
reports/signin-guest-plan-fable/probe-first-launch-keys.mjs
reports/signin-guest-plan-fable/wall-launch.mjs
```

28 files: 1 plan, 17 briefs, 10 under `reports/signin-guest-plan-fable/` (the list after fix pass 1). `reports/signin-guest-plan-fable/VERIFY.md` is the runner's own file; it is left untracked.

## Commands run (logs under C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261215-212017\tool-logs)

| Command | Result | Log |
|---|---|---|
| `q -l npm-ci -- npm ci --no-audit --no-fund` | added 202 packages; no tracked file changed | `*-npm-ci.log` |
| `q -l build -- npm run build` | `q: [build] exit=0` | `20261215-215653-700-build.log` |
| `q -l plan-docs -- npm run check:plan-docs` | `q: [plan-docs] exit=0` | `20261215-215704-1898-plan-docs.log` |
| `q -l portable -- npm run check:portable` | `q: [portable] exit=0` | `20261215-215712-439-portable.log` |
| `q -l lint-report -- npm run lint:report` | `q: [lint-report] exit=0`, `lint: 0 errors, 0 warnings; format: 0 files differ` | `20261215-215722-1977-lint-report.log` |
| `npm run lint` | package.json has no `lint` script (`has "lint" script: false`); `lint:report` is the repo's lint and is clean | |
| `node reports/signin-guest-plan-fable/measure-checks.mjs summary` | `checks: 179; open the app: 146; never sign in: 35; sign in on the sign-in screen: 76; sign in by API, cookie or mark only: 35; never open the app: 33` | stdout |
| `node reports/signin-guest-plan-fable/audit-briefs.mjs` | `17 briefs, 0 gaps`, exit 0 | `reports/signin-guest-plan-fable/brief-audit.md` |

## Resume session (Dec 15 2026, after the context-budget handoff)

The first session stopped at its context budget with the work committed as `8a29903`. The resume session re-ran the
named checks and skimmed the plan and briefs for consistency. It found and fixed two things, both in docs:

- **The Brief audit's "Owned files" count was one too high in 9 briefs.** `audit-briefs.mjs` also counted a file a
  brief names only to say the cook does not own it ("No package.json line", "`worker/index.ts` is not needed"). The
  script now leaves those out, `brief-audit.md` and the plan's Brief audit table were regenerated, and the counts
  now equal the split table's lists (for example `signin-guest-keep` 6, `signin-wall-on` 4). The same regeneration
  corrected one stale cell in the plan: `signin-guest-week` has 8 evidence rows, not 7. No brief changed.
- **The split table row for `signin-move-songs` left out `src/account.css`,** which that brief owns "only if the
  step needs a rule the sheet does not have". The row now lists it, as the brief does.

Checked and found in step: the 146 rows of plan section 2.2 and Appendix A are each word for word in a fresh
`measure-checks.mjs fallout` run; `check-fallout.md` and `check-pins.txt` equal a fresh run; each brief's NEEDS TERRY
line names the question the plan says holds it (Q1, Q2, Q7, Q9, and Terry's go for `signin-wall-on` and
`signin-wall-cleanup`).

| Command | Result | Log |
|---|---|---|
| `q -l build -- npm run build` at `8a29903` | `q: [build] exit=0` | `20261215-215912-1308-build.log` |
| `q -l plan-docs -- npm run check:plan-docs` at `8a29903` | `q: [plan-docs] exit=0` | `20261215-215921-1337-plan-docs.log` |
| `q -l portable -- npm run check:portable` at `8a29903` | `q: [portable] exit=0` | `20261215-215926-1369-portable.log` |
| `q -l lint-report -- npm run lint:report` at `8a29903` | `q: [lint-report] exit=0`, 0 errors, 0 warnings, 0 files differ | `20261215-215929-1398-lint-report.log` |
| `q -l build2 -- npm run build`, with the two fixes | `q: [build2] exit=0` | `20261215-220141-1873-build2.log` |
| `q -l plan-docs2 -- npm run check:plan-docs`, with the two fixes | `q: [plan-docs2] exit=0` | `20261215-220149-1901-plan-docs2.log` |
| `q -l portable2 -- npm run check:portable`, with the two fixes | `q: [portable2] exit=0` | `20261215-220156-1930-portable2.log` |
| `q -l lint-report2 -- npm run lint:report`, with the two fixes | `q: [lint-report2] exit=0`, 0 errors, 0 warnings, 0 files differ | `20261215-220201-1958-lint-report2.log` |
| `node reports/signin-guest-plan-fable/audit-briefs.mjs`, with the two fixes | `17 briefs, 0 gaps`, exit 0 | `reports/signin-guest-plan-fable/brief-audit.md` |

The Skill tool refused `pstack:poteto-mode` again in the resume session; it was not loaded and not imitated.
The name-only diff was unchanged at that point: the same 24 files. Nothing was pushed.

## Fix pass 1 (self-check FAIL at 7f866ce; Dec 15 to Dec 16 2026)

The self-check found one P2 and two P3 nits, all in the docs. Each got a failing case first, then the fix.

| Finding | The failing case | The fix |
|---|---|---|
| **P2, state machine.** `docs/cooks/signin-wall.md` said "No stored answer means required". `leadSheetsAccountRequired` is a new key, so every no-account phone on Live would start with no stored answer and hit the cannot-close sign-in screen on a launch with no signal, a slow probe or an older Worker, while `ACCOUNT_REQUIRED` was still off | `wall-launch.mjs` invariant I1 ("in use, nothing stored, setting off: the app at once, at the first launch and the next") and 21 doc lines that depend on it | The first launch that finds no key writes one, once, before the launch's first `loadLibrary` call: "0" on a phone that already holds a library, "1" on a brand-new one. After that only a reply that carries the field changes it. Plan 4.1, 4.2 (rule, the generated 16-row launch table, deploy order), 8.2 (three risk rows), Q9, section 10; `signin-wall.md` (GOAL, DECIDED, REJECTED, Changes, Rule flips, seven new Required test cases, timing, bite proof, three new Evidence rows, a deploy-order note for Terry); `signin-wall-cleanup.md` (what the removed cases become); one sentence in each `signin-flip-*.md` (a check that seeds a library starts at "0", so wait for the wall) |
| **P3.** Split table rows 2 and 3 said "Parallel with #3, #4, #5", but #5 waits on #4 and is held | "no Parallel with list names a held cook that waits on another cook in the list" | Rows 2 and 3 now say "#3 and #4" and "#2 and #4" |
| **P3.** The rule for passes that exist on ship day narrows decision 7 and was a question that held nothing | "Q10 holds `signin-guest-week`, to be put to Terry together with Q1", and two more | Q10 now holds `signin-guest-week` beside Q1 (no added wait: the cook was already held on Q1). Plan 3.5 cites it, the brief's NEEDS TERRY names both, and the plan counts five holding questions |

Why not the verifier's literal fix ("a missing key on a phone that already holds songs reads as 0"): measured with
`probe-first-launch-keys.mjs`, today's app writes the built-in library on every phone at its first launch, so after
one launch a brand-new phone also "holds songs". A rule worked out at every launch would open the app on a walled
new phone at its second launch once the wall is on. The model shows it: that rule ("derived") breaks invariant I5
and the adopted rule ("written") breaks none.

What is left, and named for Terry instead of guessed: while the setting is off, a brand-new phone that cannot reach
the server at its first launch sees the sign-in screen with Try again, not the app. It holds nothing and the next
answer opens the app. This is in Q9's text and plan 8.2, with the deploy order that keeps it rare (the Worker goes
live before the phone build or with it).

| Command | Result | Log (under `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261216-005514\tool-logs`) |
|---|---|---|
| `node reports/signin-guest-plan-fable/wall-launch.mjs` at `102b82d` (the case alone, docs untouched) | exit 1, 26 FAIL lines | `20261216-005750-783-wall-launch-red.log` |
| `q -l wall-launch-red-7f866ce -- node reports/signin-guest-plan-fable/wall-launch.mjs --root <git archive 7f866ce docs>` | `q: [wall-launch-red-7f866ce] exit=1`, the same 26 FAIL lines | `20261216-010117-1278-wall-launch-red-7f866ce.log` |
| `q -l wall-launch-green -- node reports/signin-guest-plan-fable/wall-launch.mjs` at `579ff4a` | `q: [wall-launch-green] exit=0`, 42 ok, 0 FAIL | `20261216-010111-1777-wall-launch-green.log` |
| `q -l probe-keys -- node --experimental-strip-types reports/signin-guest-plan-fable/probe-first-launch-keys.mjs` (headless Edge) | `q: [probe-keys] exit=0`; empty phone stores `["leadSheetsLibraryV2"]` only | `20261216-010210-1910-probe-keys.log` |
| `q -l build -- npm run build` at `579ff4a` | `q: [build] exit=0` | `20261216-010122-1889-build.log` |
| `q -l plan-docs -- npm run check:plan-docs` at `579ff4a` | `q: [plan-docs] exit=0`, "all passed" | `20261216-010135-510-plan-docs.log` |
| `q -l portable -- npm run check:portable` at `579ff4a` | `q: [portable] exit=0` | `20261216-010141-542-portable.log` |
| `q -l lint-report -- npm run lint:report` at `579ff4a` | exit 0, but "format: 2 files differ": the two new `.mjs` files under `reports/` | `20261216-010145-571-lint-report.log` |
| `q -l lint-report2 -- npm run lint:report`, after `prettier --write` on those two files | `q: [lint-report2] exit=0`, "lint: 0 errors, 0 warnings; format: 0 files differ" | `20261216-010256-1336-lint-report2.log` |
| `node reports/signin-guest-plan-fable/audit-briefs.mjs` | `17 briefs, 0 gaps`, exit 0; `signin-wall` now has 15 evidence rows | `reports/signin-guest-plan-fable/brief-audit.md` |

Final head. `1817af1` holds the docs fix, the paperwork and the formatted scripts. Every named check was run again
there; the commit after it changes only this REPORT (these rows), so its tree outside `reports/` is the tree the
logs ran on.

| Command at `1817af1` | Result | Log |
|---|---|---|
| `q -l final-build -- npm run build` | `q: [final-build] exit=0` | `20261216-010440-779-final-build.log` |
| `q -l final-plan-docs -- npm run check:plan-docs` | `q: [final-plan-docs] exit=0`, "all passed" | `20261216-010455-626-final-plan-docs.log` |
| `q -l final-portable -- npm run check:portable` | `q: [final-portable] exit=0` | `20261216-010501-660-final-portable.log` |
| `q -l final-lint-report -- npm run lint:report` | `q: [final-lint-report] exit=0`, "lint: 0 errors, 0 warnings; format: 0 files differ" | `20261216-010504-689-final-lint-report.log` |
| `q -l final-wall-launch -- node reports/signin-guest-plan-fable/wall-launch.mjs` | `q: [final-wall-launch] exit=0`, 42 lines, all ok | `20261216-010508-718-final-wall-launch.log` |
| `q -l final-audit -- node reports/signin-guest-plan-fable/audit-briefs.mjs` | `q: [final-audit] exit=0`, "17 briefs, 0 gaps" | `20261216-010508-740-final-audit.log` |

Paperwork: `FIX-PROOF.txt` (`CHECK=none`: a docs-only cook may not register a check) and `EDGE-CASES-row.md`
(EC-241, ready to paste; `cooks/EDGE-CASES.md` is outside this cook's write jail, so the row was not appended).
The fix pass ran in two sessions: the first stopped at its context budget after committing the probe (`1a2a1a0`)
and the failing case (`102b82d`); the second fixed the docs (`579ff4a`) and wrote this section. The Skill tool
refused `pstack:poteto-mode` in the second session; it was not loaded and not imitated.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| docs only | The name-only diff above: 28 files, all `docs/PLAN-signin-guest.md`, `docs/cooks/signin-*.md` or `reports/signin-guest-plan-fable/*` | PASS | `git diff --name-only origin/mls-int-20261113...HEAD` |
| each Terry decision 1-8 mapped | Plan section 0 "Decision map": 8 rows, each with its plan section and the cook that builds it | PASS | `docs/PLAN-signin-guest.md` section 0 |
| check fallout measured | Plan section 2.2 (35 rows) and Appendix A (111 rows): check, signs in yes or no, the grep line; made by `measure-checks.mjs fallout` | PASS | `reports/signin-guest-plan-fable/check-fallout.md` |
| briefs build-ready | Plan section 6 "Brief audit": one row per `docs/cooks/signin-*.md` with HANDOFF, Changes, Owned files, Rule flips with file:line, Evidence; `audit-briefs.mjs` exit 0, 17 briefs, 0 gaps | PASS | `reports/signin-guest-plan-fable/brief-audit.md` |
| build green (final head `1817af1`) | `q: [final-build] exit=0` | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261216-005514\tool-logs\20261216-010440-779-final-build.log` |
| check:plan-docs green (final head `1817af1`) | `q: [final-plan-docs] exit=0` | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261216-005514\tool-logs\20261216-010455-626-final-plan-docs.log` |
| check:portable green (final head `1817af1`) | `q: [final-portable] exit=0` | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261216-005514\tool-logs\20261216-010501-660-final-portable.log` |
| lint clean | No `lint` script in package.json; `lint:report` at `1817af1`: 0 errors, 0 warnings, 0 files differ | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261216-005514\tool-logs\20261216-010504-689-final-lint-report.log` |
| self-check P2 fixed: a phone already in use is never walled while the setting is off | `wall-launch.mjs`: exit 1 with 26 FAIL lines on the docs of `7f866ce`, exit 0 with 42 ok lines at `579ff4a`; the model's rejected rules each break exactly the invariant they are rejected for | PASS | `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261216-005514\tool-logs\20261216-010117-1278-wall-launch-red-7f866ce.log`, `C:\Users\order\cooks\runs\My-Lead-Sheet_signin-guest-plan-fable_20261216-005514\tool-logs\20261216-010111-1777-wall-launch-green.log` |
| self-check P3 nits fixed (parallel lists; Q10 held with Q1) | the same two runs: 4 of the 26 FAIL lines, all ok after | PASS | the same two logs |
| fix-round paperwork | `FIX-PROOF.txt` (`CHECK=none`, `CLASS=state-machine`, `WHY=`) and `EDGE-CASES-row.md` (EC-241, five columns) are committed | PASS | `reports/signin-guest-plan-fable/` |
| push not in any brief | `grep -l "PushManager" docs/cooks/signin-*.md` names only `signin-guest-reminders.md`, in its REJECTED line and its "no push code added" proof row | PASS | `docs/cooks/signin-guest-reminders.md` |
| no cook id has "fable" | `audit-briefs.mjs` checks every id | PASS | `reports/signin-guest-plan-fable/brief-audit.md` |
| full check suite at this head | Not run: docs only, and the brief names only build and check:plan-docs. CI Deep verify is the gate | UNPROVEN | none |
