## HANDOFF
GOAL: Fix the timing races in scripts/check-codes.ts so check:codes passes every time on a slow machine. Prove it with 20 local runs in a row.
DECIDED: Terry t1359u item 4 (fix flakes before the verify.sh retry goes), CoS 3:40 PM ET Dec 7. claude-opus-5-5, effort high. Base origin/mls-int-20261113.
Evidence: Deep verify 47905032643 (cook/eff-ci-shards-retry, shard 7) failed check-codes.ts:124 "so the code still works" 410 !== 302. The friend-now code from the top lives 10 x CODE_MINUTE_MS = 1000 ms, and about 46 requests run before the Stop block, so the code can expire first. On GBA the unpatched check also failed once at "an in-person code ends after 10 minutes (10.07)". A candidate patch (mint a fresh live code for the Stop block) is in C:\Users\order\cooks\wt-mls-eff-ci-shards-retry\reports\eff-ci-shards-retry\proof\proposed-check-codes.patch; check it, do not copy it blindly.
REJECTED: retries, sleeps, skipping or weakening an assertion, making CODE_MINUTE_MS larger for the whole check, editing verify.sh, ci-shard files or workflows.
DONE MEANS: 20 consecutive local passes of npm run check:codes, and every assertion still proves what its message says. REPORT starts with this HANDOFF.
SOURCE: eff-ci-shards-retry run My-Lead-Sheet_eff-ci-shards-retry_20261207-151033.
NEEDS TERRY: none
Context budget: 200K
EDGE-CASES: EC-77 was pasted by CoS (line 83 of cooks/EDGE-CASES.md). EC-78 (PR #186 fix round, CI Deep verify 47940723840 at 72e8e74) and EC-79 (deep fix round at a7d19d9, the capsFor fallback test gap) are ready to paste after EC-77 from reports/eff-codes-flake/EDGE-CASES-row.md. The PATH JAIL blocks fix rounds from writing cooks/EDGE-CASES.md.

## Deep fix round: PR #186 verify FAIL at a7d19d9 (capsFor fallback test gap)

Goal: make a check that CI and `npm run verify` already run fail when the `capsFor` fallback in worker/usage-limits.ts:35 stops keeping the default cap. That fallback is the production spend cap when `ACCOUNT_BACKUPS_PER_MINUTE` is unset.

Commits: `4e5c255` (two new cases in scripts/check-api.ts) and `027987e` (the same cases moved ahead of the room steps). No product code changed. Nothing was pushed or merged.

### Exact failing items

- [x] GUARD tests: FAIL. FIXED in `4e5c255` + `027987e`, proved by `check:api` (registered in package.json line 9 as `tsc -p worker && node --experimental-strip-types scripts/check-api.ts`, not auth-family) and the mutation table below.
- [x] P1 G1 test gap, the capsFor fallback: STILL OPEN (finding 1). FIXED in the same commits. check:api now has the reviewer's fix (a) "add a case to a registered check that posts ACCOUNT_BACKUPS + 1 syncs with no variable set and expects 429", plus a pure case on capsFor itself.
- P2 EC-78 paste (finding 2, CLASS=paperwork): WHY NOT. cooks/EDGE-CASES.md is outside the PATH JAIL, so this round cannot write it. EC-78 and the new EC-79 are ready to paste in reports/eff-codes-flake/EDGE-CASES-row.md.

### What the new cases assert (scripts/check-api.ts:55-87)

1. Pure: `capsFor({})` and capsFor with `""`, `" "`, `"abc"`, `"0"`, `"-3"` and `"1.5"` each deep-equal the default caps built from ACCOUNT_CONNECTS, GLOBAL_CONNECTS, ACCOUNT_BACKUPS and GLOBAL_BACKUPS. `"1000"` replaces only `backup.account`.
2. Worker: check:api's own Worker starts with no `ACCOUNT_BACKUPS_PER_MINUTE`, as production does (worker/wrangler.jsonc does not set it either). A fresh account posts ACCOUNT_BACKUPS backup syncs and gets 200 for each, then one more that must be 429 with `error: "busy"`. The constant is imported, never hard-coded. Minute edge: the burst waits for the next minute when under 10 s are left, and if the last sync was admitted because the minute rolled over, it runs once more on a fresh account.

### Proof: mutation table (the real fail-before)

The product at a7d19d9 is correct, so the new cases pass there. This is a test-only fix, and holds=False is by design. The proof is that each way of breaking the fallback turns check:api red on a new line. Script: `reports/eff-codes-flake/proof/mutate-capsfor.mjs`, run through `npm run check:api`, restoring with `git checkout` after each run. Log: tool-logs/20261207-194545-1749070-mutate-2.log, `q: [mutate-2] exit=0`, ending `git status: clean`.

| Mutation of worker/usage-limits.ts | check:api | First red line |
|---|---|---|
| M1 (the reviewer's m1): unset or bad returns account backup cap 1000 | exit=1 | capsFor with ACCOUNT_BACKUPS_PER_MINUTE unset keeps the default caps |
| M2: drop `!Number.isInteger(accountBackups) \|\|` (unset gives a NaN cap that never refuses) | exit=1 | capsFor with ACCOUNT_BACKUPS_PER_MINUTE unset keeps the default caps |
| M3: drop `\|\| accountBackups <= 0` (`""` gives cap 0) | exit=1 | capsFor with ACCOUNT_BACKUPS_PER_MINUTE "" keeps the default caps |
| M4: M1 with the pure asserts deleted from check-api.ts (the Worker line alone) | exit=1 | backup sync 31 past the default account cap is 429 with ACCOUNT_BACKUPS_PER_MINUTE unset |

M4 shows the real-Worker line catches the reviewer's mutation by itself, as finding 1 asked.

### Why the cases run first (027987e): a laptop-only red in an untouched check:api line

On this laptop, check:api's existing ping-stamp assert (`room stamps rx <= tx inside the round trip`, the stamp loop after the ping relay) fails most runs. The cause is the workerd and Node clocks. A sample of 5 runs each (tool-logs/20261207-194612-1749096-stamp-sample.log):
- the untouched a7d19d9 copy fails 5 of 5 on that line in the sample. Counting the separate bare-node run (tool-logs/20261207-194442-1748967-base-api.log, `exit=0`), base is 5 red of 6.
- the head (final ordering, 027987e) fails 4 of 5 on that line in the sample and passes once (run 2)
- 8 more head runs this session, `npm run check:api` (tool-logs/20261207-195003-* through -195035-*, after-final-1..8), all `exit=1` on that same line 139 assert, `room stamps rx N <= tx N inside the round trip`. In those runs rx equals tx, so the bound that fails is Node's `before`/`after` against workerd's clock.
- head total on the final ordering: 1 green of 13. Lines 55-87 (the cap cases) run before line 139 and throw on failure, so all 13 runs passed the cap cases.
CI ran check:api green at a7d19d9 (Deep verify 47951553378, 131 of 131). In the first mutation run the cap cases sat after the ping block, and all four mutations went red on the stamp line instead (tool-logs/20261207-194502-1749000-mutate.log). That run proved nothing, so `027987e` moves the cap cases ahead of the room steps. They need no room. No existing assert changed: `git diff a7d19d9 -- scripts/check-api.ts` is +36 -1, and the -1 is the summary `console.log` line. In every red head run the cap cases had already passed, because they run first. The final ordering's one green head run is run 2 of the sample. tool-logs/20261207-194437-*-after-api-rerun.log (`exit=0`) ran on the tree before the reorder, so it does not count as a final-head green.

The stamp red predates this PR and does not appear on CI. I did not chase or retime it (lesson: weakened-check).

### WHY NOT register check:usage-limits (the other half of fix (a))

- scripts/check-usage-limits.ts predates this PR (2d97ee3) and is unregistered on int too.
- Its `busyScreen` case requires `playwright-core` from /tmp/pw/node_modules and writes /opt/cursor/artifacts. Nothing in package.json, .github or scripts/*.sh installs either. At a7d19d9 it exits 1 with `Cannot find module 'playwright-core'` (tool-logs/20261207-194133-1748843-base-busy.log), so registering the file would turn verify and CI red. Skipping that case would weaken a check.
- Its `limits`, `pause` and `counter` cases exit 0 at a7d19d9 (tool-logs/20261207-194043-*, -194125-*, -194129-*).

### WHY NOT fix (b) (delete capsFor and the variable) in this round

a7d19d9 still has ACCOUNT_BACKUPS = 30. Deleting the knob re-reds check:setlist-builder unless int's b13ad85 (cap 60/600) is merged, and the brief forbids a merge-only fix. Post-merge follow-up, the reviewer's P3 at scripts/check-setlist-builder.ts:385: once int at cf290bd or later is merged, the knob and `ACCOUNT_BACKUPS_PER_MINUTE: "1000"` may be redundant. The new check:api cases import ACCOUNT_BACKUPS, so they follow a cap of 60 with no edit. Measured: with ACCOUNT_BACKUPS = 60 and GLOBAL_BACKUPS = 600 set by hand (int b13ad85's values, restored with `git checkout` afterwards), the 61-sync burst passed in 3 of 3 runs. Each whole run, tsc and Worker start included, took 4-5 s, and each stopped only at the old line-139 stamp assert (tool-logs/20261207-195111-*-seam60-1.log, -195116-*-seam60-2, -195121-*-seam60-3). If the knob is deleted later, delete the capsFor asserts with it and keep the Worker 429 case.

### Checks rerun this round

Only check:api, the one check covering the file I changed, plus check:one-copy once (`q: [one-copy] exit=0`, tool-logs/20261207-195131-1749647-one-copy.log). No product file changed. Per the brief, no full suite and no `npm run verify`.

## Fix round: PR #186 CI Deep verify 47940723840 at 72e8e74 (check:privacy, check:setlist-builder, check:song-text-size)

Goal: turn the three red checks green on cook/eff-codes-flake. Make the smallest change that removes the cause, and add a check case that names that cause.

Code commit `7893e23` ("worker: let a check raise one account's backup cap; describe the spend-cap tables"). Paperwork is in the commit after it. Nothing was pushed or merged.

### Exact failing items

- [x] Failing checks: check:privacy, check:setlist-builder, check:song-text-size. FIXED in `7893e23`.
  - check:privacy. Before: exit 1 with the 3 CI FAIL lines (`stored key "usage_minute" / "usage_day" / "relay_switch" is described in src/data-kinds.ts`), log `20261207-183836-1743705-before-privacy.log`. After: `check:privacy passed: 62 stored keys described`, log `20261207-184645-1743871-after-privacy.log`.
  - check:setlist-builder. Before: exit 1 on B29 "falsy value" and on B30 "timed out waiting for Phone A backup finishes", the same as CI, log `20261207-183854-1743737-before-setlist-builder.log`. The new case B50 also fails on the 72e8e74 product: "the relay cap refused 2 requests (admitted 31 backup syncs, 0 sockets)", log `20261207-184305-1743810-before-b50-setlist-builder.log`. After: B29, B30 and B50 are ok and the run ends `all passed`, log `20261207-184657-1743901-after-setlist-builder.log`.
  - check:song-text-size. It fails only through S10, which runs check:privacy, so the privacy "before" log above reproduces it. CI shard 1 shows it red twice. After: `ok S10 privacy line` and `check:song-text-size passed`, log `20261207-184917-1743930-after-song-text-size.log`. I did not run it locally against the untouched product.
  - `npm run build` passes (`built in 2.35s`), log `20261207-184637-1743842-after-build.log`.
  - All logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-eff-codes-flake-fix_20261207-183659\tool-logs\`. These are the only checks this round ran, as the brief asks. Browser checks ran in Edge on Windows (CHROME=msedge). CI runs Chrome on Linux.
  - I made the code commit after the runs. Its tree equals the tested WIP commit 0814863 (`^{tree}` compared equal).

### Root cause (measured)

PR #186's own code did not cause any of the three failures. All three came in with the merge of origin/mls-int-20261113 at 507ea67, which carries PR #189 (2d97ee3, relay spend cap).
- check:privacy: #189 creates usage_minute, usage_day and relay_switch in `worker/directory.ts` createUsageTables, and it added no row for them in `src/data-kinds.ts`. Int fixed this later in d1d0ab9 (#190).
- check:setlist-builder: #189 caps backup POSTs at 30 per account per minute (`worker/usage-limits.ts` ACCOUNT_BACKUPS). Cases B12 to B30 run Phone A and Phone B on one account and make about 33 backup POSTs within one minute. Phone B's sync gets 429 busy (B29), and Phone A's backup never finishes (B30).

### Fix

- `src/data-kinds.ts`: three rows for the spend-cap tables. They are byte-identical to the first three rows of d1d0ab9. I left out held_handles on purpose. That table comes from #187, which is not in this tree, and `check-privacy.ts:149` fails a key that is described but never stored.
- `worker/usage-limits.ts`: a `Caps` type and `capsFor(env)`. `ACCOUNT_BACKUPS_PER_MINUTE`, if it is a whole number above 0, replaces the backup cap for one account. Otherwise the defaults stay. `decide(kind, counts, now, caps = CAPS)` keeps its 3-argument form. `worker/directory.ts` gate() and probe() pass `capsFor(this.env)`. `worker/index.ts` Env gains the optional variable. Production sets no such variable, so production caps do not change.
- `scripts/check-setlist-builder.ts`: startApi now passes `ADMIN_TOKEN` and `ACCOUNT_BACKUPS_PER_MINUTE: "1000"`. New case B50 reads `GET /api/admin/usage` and asserts `busy === 0`. Its failure message names the variable to raise. Assertions B1 to B49 are unchanged. No case is removed, skipped, loosened or re-timed (lesson:weakened-check). The check's Worker gets a higher cap because these cases compress many minutes of two-phone use into seconds. The real cap is unchanged.

### Make this bug impossible

FIX-PROOF: `CHECK=check:setlist-builder`, `CLASS=other`. B50 turns a busy refusal into a named failure. Before the fix it showed up as a falsy value in B29 and a timeout in B30. B50 fails at the 72e8e74 product and passes at `7893e23`. A missing data-kinds row is already caught by check:privacy, which is how CI found it.

### Merge seam

`git merge-tree` of this fix against origin/mls-int-20261113 (3692459) conflicts only in `src/data-kinds.ts`, because both sides append to the end of DATA_KINDS. Int's file equals ours plus the held_handles row (checked with diff), so the fix is to take int's side of `src/data-kinds.ts`. Every other file merges clean. I did not merge int. The brief says not to merge, and int would also bring in #187 (account delete) and more checks.

### Notes

- check:usage-limits (#189's own check) is not registered in package.json, so CI never runs it. Fixing that belongs to another PR. decide() keeps its default argument, so existing callers compile unchanged. Per the brief, I did not run that check.
- No EDGE-CASES.md row could be written directly. EC-78 is ready to paste in `reports/eff-codes-flake/EDGE-CASES-row.md` (lesson:paperwork).
- Principles. Fix Root Causes: I traced the failures to #189's cap and missing rows, not to this PR's code, and fixed them at the cap and in data-kinds instead of adding retries. Laziness Protocol: three rows and one variable, with no merge of int and no new route. Model the Domain: one `capsFor` rule feeds both gate() and probe(), instead of a separate test branch in each. Prove It Works: every claim above cites a log from the real check run.

## Self-check fix pass 1: the EDGE-CASES row for the corrective retry

Finding: P2 CLASS=paperwork from the in-cook self-check at 2aa2f39. The corrective retry (c315979 + 2aa2f39) was a fix round for
Deep verify 47919876474 and added no EDGE-CASES row. This report also said no row was needed. That was wrong, because every fix round adds one.

Test first. `cooks/reports/eff-codes-flake/proof/edge-row.mjs <tree>` checks that the branch holds the row file with one 5-column
EC row at the next free id, naming the deep verify, both commits, both replies and check:new-song's slow stance. It also checks that this
report starts with HANDOFF, names the row in the HANDOFF, carries the row byte for byte and no longer says no row is needed. At 2aa2f39 it
exits 1 with 15 FAIL (`20261207-165832-1730752-edge-row-before.log`). Against the laptop copy of this report it also fails
the line that bans the old "no row" sentence (`20261207-165837-1730776-edge-row-before-laptop.log`).

After. The same command exits 0, all ok (`20261207-165938-1730844-edge-row-after2.log`).

Why the row check is not a repo check. cooks/EDGE-CASES.md lives on the laptop, outside the repo, so a `check:*` script could
not read it on CI. edge-row.mjs is the lever a reviewer reruns: `node cooks/reports/eff-codes-flake/proof/edge-row.mjs <worktree>`.

Fix. Paperwork only. No file under scripts/, src/ or worker/ changed in this pass. The row:

| EC-77 | A check taps a control that the app shows only after an async reply (Send and Send to a friend… after /api/me, Public after /api/chat/dm) after a fixed pause (`settle()`, a fixed 250 ms). On a slow runner the reply lands after the pause and the tap finds nothing. Wait on the app's own signal for that control, never a fixed pause. | eff-codes-flake corrective retry for Deep verify 47919876474 at ec3da67 (Dec 7): check:new-song went red twice on different cases (case 6 "a Send to a friend… button to tap", case 5 "a Public button to tap"). Test first c315979, fix 2aa2f39, self-check fix pass 1 (P2 CLASS=paperwork). | check:new-song cases 5 and 6 run with the slow-reply stance (`SLOW_API` answers /api/me 1.5 s and /api/chat/dm 1 s late) and `page.until` the Send button and the enabled Public choice. Both fail at ec3da67's waits; putting either old pause back fails cases 5 and 6 (proof/mutate-new-song.mjs, 2 of 2). | Any cook that edits scripts/check-new-song.ts (`openSignedInSong`, `SLOW_API`, cases 5 and 6) or `settle` in scripts/app-page.ts, or adds a check that taps a control gated on /api/me, /api/chat/dm or another server reply. |

Housekeeping. The judge left an uncommitted VERIFY.md at the repo root (its self-check verdict). This pass leaves it alone and does not commit it.
The paperwork now sits in the branch at reports/eff-codes-flake/, following reports/README.md, and the laptop copy in cooks/reports/eff-codes-flake/ matches it.

## Corrective retry (attempt 2 of 2): check:new-song red in Deep verify 47919876474 at ec3da67

Commits on top of `ec3da67`: `c315979` (test first: slow-network stance) and `2aa2f39` (fix). Only
`scripts/check-new-song.ts` changed in this round. `scripts/check-codes.ts`, src/ and worker/ are untouched.
The retry brief names check:new-song, which is outside the first brief's owned-file list.

**What CI saw.** Shard 5 failed check:new-song twice, on two different cases (artifact `logs-shard-5`):
first try, case 6 "a Send to a friend… button to tap"; retry, case 5 "a Public button to tap". ec3da67 changed only
check-codes.ts, so neither failure came from this branch's product or check changes. Both were timing races in
check-new-song.ts that the loaded runner exposed.

**Root cause, one note per race.**
- Race A, the account (case 6, the same shape as case 5's "the song page has Send"). After `reload()`, the song page
  renders from the phone's cache before `/api/me` answers. `useSendSong` (`src/send-song.tsx:249`) shows "Send to a
  friend…" in More, and the song's Send button, only once `account` is set. The check opened More right after
  the reload, with nothing to tell it the sign-in check was done.
- Race B, the DM room (case 5, and the same lines in case 6). Tapping Mike calls `/api/chat/dm`
  (`src/send-song.tsx:101`). Private and Public render only after it answers (`setStep("what")`). The check tapped
  Public after a fixed `settle()` of 250 ms.

**Reproduction first (`c315979`).** `SLOW_API` (page-side fetch wrapper, switched on through sessionStorage) answers
`/api/me` 1.5 s late and `/api/chat/dm` 1 s late, only inside cases 5 and 6. On the unfixed check:
exit 1, case 5 "the song page has Send", case 6 "a Send to a friend… button to tap" (the CI message)
(`tool-logs/20261207-163159-1728507-newsong-repro-before-fix.log`).

**Fix (`2aa2f39`).** `openSignedInSong(id)` waits for the song's Send button (`.controls .send-btn`), which renders only
with an account. `pickMike()` waits for an enabled Public button. Both use `page.until` with its default 8 s limit,
like every other wait in this check. The two fixed `settle()` pauses after tapping Mike are removed. No assertion
or message changed: "the song page has Send", "and Send to a friend… in More" and both `tapIn` asserts read as before.
After the fix: exit 0 (`tool-logs/20261207-163329-1728543-newsong-after-fix.log`).

**Mutation (`proof/mutate-new-song.mjs`, `tool-logs/20261207-163501-1728582-newsong-mutate.log`): 2 of 2 killed.**
M1 puts the 250 ms pause back in `pickMike`: cases 5 and 6 fail "a Public button to tap" (CI's case-5 message).
M2 drops the account wait: case 5 fails "the song page has Send" and case 6 fails "a Send to a friend… button to tap".

**No hiding.** In `git diff ec3da67 HEAD`, no assert line is changed or removed, and there is no new sleep, retry, skip
or longer timeout in the check. The one `setTimeout` is inside `SLOW_API` in the page: it slows the app, which makes the
check harder. The slow stance stays in the check, so a future fixed pause before either reply fails every run.

**Gates at `2aa2f39`** (logs in `C:\Users\order\cooks\runs\My-Lead-Sheet_eff-codes-flake_20261207-162829\tool-logs\`):
`npm run build` exit 0 (`163711-...-gate-build.log`), `npm run check:codes` exit 0 (`163719-...-gate-codes.log`),
`npm run check:portable` exit 0, `npm run check:one-copy` exit 0. package.json has no lint script.
check:new-song 5 runs in a row at 2aa2f39, slow stance on: 5 of 5 exit 0, `=== SUMMARY runs=5 fails=0`
(`20261207-163744-1728737-newsong-x5.log`). check:codes 20 runs in a row at 2aa2f39: 20 of 20 exit 0, 13 to 15 s each,
`=== SUMMARY runs=20 fails=0` (`20261207-164428-1729102-codes-prove.log`). `proof/mutate.mjs` rerun at 2aa2f39: 6 of 6
killed by the expected assert (`20261207-164912-1729440-codes-mutate.log`); worker/codes.ts restored, tree clean. (`20261207-163744-1728737-newsong-x5.log`).

**Housekeeping.** At the start of this round the tree held an uncommitted VERIFY.md (the in-cook self-check verdict for
ec3da67). An identical copy is already in `cooks/reports/eff-codes-flake/VERIFY.md`, so I restored the repo file to
HEAD rather than commit it. While doing that I deleted the tracked `reports/` folder by mistake and restored it right
away with `git checkout -- reports`. Nothing was lost, and the tree was clean before the first commit.
EDGE-CASES: this round is a fix round, so it owes a row. Self-check fix pass 1 added it as EC-77 (see "Self-check fix
pass 1" below and `reports/eff-codes-flake/EDGE-CASES-row.md`).

## Result (first round)

Branch `cook/eff-codes-flake`, fix commit `ec3da67` on base `88b819c` (= origin/mls-int-20261113). One file changed:
`scripts/check-codes.ts` (+59 -13). No worker file changed: neither race is in the server.

- 20 runs in a row of `npm run check:codes` at `ec3da67`: 20 of 20 exit 0 (`=== SUMMARY runs=20 fails=0`, 13 to 27 s each).
- 5 more runs with all 12 cores held by busy-loop node processes (`proof/load-runs.sh`): 5 of 5 exit 0, 71 to 113 s
  each, so 5 to 8 times slower than unloaded (`tool-logs/20261207-155904-1726175-codes-loaded.log`). Run 5 printed the
  known `WARN leftover temp folder ... EPERM` from Edge's profile teardown after every case passed. All busy loops were stopped.
- The fail-before command `q -l codes-base-1 -- npm run check:codes` was rerun at `ec3da67`: exit 0
  (`tool-logs/20261207-155846-1726145-codes-base-1.log`). Its first run (exit 1) was the untouched base, on purpose.
- Untouched base `88b819c` on this laptop: exit 1 at `check-codes.ts:124` "so the code still works", 410 !== 302 (the CI failure, reproduced on the first run).
- Gates at `ec3da67`: `npm run build` exit 0, `npm run check:portable` exit 0, `npm run check:one-copy` exit 0. package.json has no lint script.

## Root cause, one note per race

Line numbers `:NN` are base `88b819c` line numbers of `scripts/check-codes.ts`.

**Race 1, the Stop block (`:124` "so the code still works", and `:129` "and says it was stopped").** The block reused
the in-person code minted at the top. At `CODE_MINUTE_MS=100` that code lives 1000 ms, and about 46 requests ran
before the block (961 to 969 ms on this laptop, `codes-window-runs.txt` from eff-ci-shards-retry). `liveCode`
(`worker/codes.ts:109` before `:112`) refuses an ended code as `code-ended` before it reads `stopped_at`, so the
whole block, from the first 302 to the last `code-stopped`, needs a code that is still live. The block is not a test
of time; it only inherited the 1 s life from the expiry test's speed-up.
Fix: the same nine lines, byte for byte, now run in `stopChecks()` against a second Worker started with no
`CODE_MINUTE_MS`, so its in-person code lives the real 10 minutes and cannot end before the last line. Terry and Mike
are friends there too (added by link, as in `apiChecks`), the code is asserted to be a `friend-now` code, and one new
assert ("the stopped code left Terry no request") keeps the cover that `:146` gave the stopped code before.
The timed cases (10-minute end time, 7-day link, expiry) still run on the 100 ms minute; nothing there got longer.

Why not the candidate patch: minting a fresh `friend-now` for the block (no `reuse`, so it is a new code) shrinks the
window from 46 requests to 7, but it is still a 1000 ms race on a slow machine, because `code-ended` wins over
`code-stopped`. It removes the symptom on this laptop, not the cause.

**Race 2, the end-time bracket (`:54` "an in-person code ends after 10 minutes (10.07)").** The Worker sets
`expires_at = c.now + 10 x minute` from workerd's `Date.now()` (`worker/directory-http.ts:67`, `worker/codes.ts:134`);
the check bracketed that with Node's `Date.now()` before and after the fetch. These are two clocks a few ms apart, so
an exact bracket can't hold. `proof/skew-probe.ts`: of 60 mints, the old Node bracket was wrong 42 times and the
server bracket 0 times; workerd's mint time sat up to 3 ms after Node's "after". The server is right on its own clock,
so the Worker was not touched.
Fix: `serverClock(phone)` reads the Worker's own clock from a passkey sign-in, whose session cookie is
`userId.version.issuedAt.mac` with `issuedAt` = the same per-request `now` (`worker/session.ts`). The sign-in options
are asked for ahead, so the stamp is the finish request directly before and directly after the mint. `lasts()` and
every message are unchanged. The 7-day `friend-link` bracket (`:72`) had the same two-clock shape and got the same fix.

## Every assertion still proves what its message says

- Removed lines that come back word for word: all nine Stop-block lines (checked line by line against the diff).
  Changed lines: only the four clock reads `before`, `after`, `sharedBefore`, `sharedAfter`.
- `proof/mutate.mjs` breaks `worker/codes.ts` in one place per run and restores it from memory. 6 of 6 were killed by
  the expected assert:
  M1 in-person code 11 minutes -> "ends after 10 minutes (10.68)"; M2 shared link 7 days + 1 minute -> "a shared link
  lasts 7 days"; M3 end time 50 ms early -> "(9.17)"; M4 50 ms late -> "(10.33)"; M5 stopped code still works ->
  "a stopped code is refused at the link"; M6 anyone can stop a code -> "Mike can't stop Terry's code".
- No new sleep, retry, skip or wider timeout: the diff's only `MINUTE_MS` hit is a comment, and there is no `sleep`,
  `retry`, `skip` or `setTimeout` in it.

## Windows that remain, and why they are not races of the same kind

Two asserts still need a 1000 ms code to be live, because they test a code that ends in 1 s: `:57-64` (landing, 3
requests after the mint) and `:139` "a fresh in-person code works" (1 request after the mint). On this laptop a request
takes about 15 to 20 ms, so the margins are about 15x and 60x, where the Stop block had about 1x (46 requests in 1000 ms).
Making them deterministic would mean a longer life for the expiry test, which the CoS rejected. I left them as they are
and name them here so a reviewer can rule on them.

## Evidence

| Objective | Proof |
|---|---|
| Stop-block race fixed | Race 1 above; base run `tool-logs/20261207-154927-1725490-codes-base-1.log` (exit 1 at :124); 20-run log |
| End-time race fixed | Race 2 above; `proof/skew-probe.ts` (`tool-logs/20261207-155225-1725593-skew-probe.log`: node 42/60 wrong, server 0/60); same 20-run log |
| No hiding | diff scan above; `proof/mutate.mjs` (`tool-logs/20261207-155238-1725615-mutate.log`, 6 of 6 killed) |
| 20 in a row | `tool-logs/20261207-155320-1725638-codes-prove.log` (the brief's `tool-logs/codes-prove.log`; q adds the time prefix) |

Logs are under `C:\Users\order\cooks\runs\My-Lead-Sheet_eff-codes-flake_20261207-154452\tool-logs\`. Proof scripts are
under `C:\Users\order\cooks\reports\eff-codes-flake\proof\`.

## Notes

- The brief's first step, the `pstack:poteto-mode` skill, cannot be loaded by the model: the Skill tool refused it
  (disable-model-invocation, user-invoke only). I worked the brief directly.
- Run on Windows with Edge (`CHROME` = msedge.exe) and no path shim; check:codes builds its root with `fileURLToPath`.
  The box and CI use Chrome on Linux.
- No push, no deploy. The branch changes exactly two repo files: `scripts/check-codes.ts` (first round) and
  `scripts/check-new-song.ts` (corrective retry).
- The `memory` note `check-codes-one-second-race` (the patch awaiting Terry) is superseded by this branch.
