## HANDOFF
GOAL: Fix the timing races in scripts/check-codes.ts so check:codes passes every time on a slow machine. Prove it with 20 local runs in a row.
DECIDED: Terry t1359u item 4 (fix flakes before the verify.sh retry goes), CoS 3:40 PM ET Dec 7. claude-opus-5-5, effort high. Base origin/mls-int-20261113.
Evidence: Deep verify 47905032643 (cook/eff-ci-shards-retry, shard 7) failed check-codes.ts:124 "so the code still works" 410 !== 302. The friend-now code from the top lives 10 x CODE_MINUTE_MS = 1000 ms, and about 46 requests run before the Stop block, so the code can expire first. On GBA the unpatched check also failed once at "an in-person code ends after 10 minutes (10.07)". A candidate patch (mint a fresh live code for the Stop block) is in C:\Users\order\cooks\wt-mls-eff-ci-shards-retry\reports\eff-ci-shards-retry\proof\proposed-check-codes.patch; check it, do not copy it blindly.
REJECTED: retries, sleeps, skipping or weakening an assertion, making CODE_MINUTE_MS larger for the whole check, editing verify.sh, ci-shard files or workflows.
DONE MEANS: 20 consecutive local passes of npm run check:codes, and every assertion still proves what its message says. REPORT starts with this HANDOFF.
SOURCE: eff-ci-shards-retry run My-Lead-Sheet_eff-ci-shards-retry_20261207-151033.
NEEDS TERRY: none
Context budget: 200K
EDGE-CASES: EC-77 is ready to paste after EC-76 in cooks/EDGE-CASES.md, from reports/eff-codes-flake/EDGE-CASES-row.md (the PATH JAIL blocks this round from writing that file). Self-check fix pass 1 added only paperwork.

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
