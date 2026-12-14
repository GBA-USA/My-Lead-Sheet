## HANDOFF
GOAL: A phone whose storage was cleared (iOS 7-day purge) but whose sign-in cookie still lives opens signed in, not empty. The check can never hurt online or offline use.
DECIDED: Opus high (sign-in path). Terry, Dec 13 2:08 AM ET (t1737u): build it only if it causes no problem online or offline. One GET /api/me on a launch with no signed-in mark, once per launch, in the background, with a 5 second timeout (use the send parameter of api() in src/sign-in-methods.ts with an AbortController). It never sets `checking`, never delays the first screen, never signs anyone out, never retries. Offline, airplane mode, slow, 401 or any error: the app behaves exactly as today. Apply a reply only if the app is still signed out when it arrives (no account, no mark); otherwise drop it, so it never overrides a Preview auto-account, a sign-in made meanwhile, or a sign-out. Sends no body and no data.
REJECTED: probing more than once per launch; a spinner or any wait; a probe on launches that have a mark (that path stays as it is); a retry or online listener; any UI change.
Ruled out: Existing asserts that a signed-out launch calls no API (check-account.ts:69, check-friends.ts:159, check-ux-preview-entry.ts:132 and :169) are MAY-RE-PIN: change each only to "exactly one GET /api/me, no other /api/ path"; any other red check is REPIN-NEEDED. Preview auto-accounts (D1, left alone); src/account.tsx lines outside useAccount; the sign-out confirm (cook account-signout-handles owns the rest of this file). check-ux-sheet-controls-save.ts:667 and :688 are MAY-RE-PIN as setup only (drop and restore Sam's cookie as well as the mark).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET2 D19 (C P1-3), re-read at your start head: src/account.tsx:56-84 (checking starts only when the localStorage mark exists, so signed-out use calls no API today); signOut at :301-306 awaits the server, so an offline sign-out leaves the phone signed in and no cookie outlives a completed sign-out.
NEEDS TERRY: none. Real-phone check on iOS after merge (listed for Terry, not a gate).
Decisions locked (planning grill): Terry, Dec 13 2026 (t1737u): do it if it causes no problem online or offline; the offline, airplane-mode, slow-network and server-error cases below are the pass bar. Update the useAccount comment that says signed-out use calls no API.
Context budget: 200K, reason: one hook, many network cases.
Changes: useAccount probes once with no mark; a signed-out visitor sends one anonymous request at launch.


# signed-out-session-probe: REPORT

**Status: DONE.** The feature, its check and every MAY-RE-PIN flip, now including the X11 setup line in check:save-on-exit (CoS moved it to MAY-RE-PIN, Dec 14 2026), are committed and proven. Corrective retry 2: the four checks CI Deep verify run 49296318885 found red (chord-edit, song-search, song-import, save-model) are fixed in their setup or model only, CoS-ruled MAY-RE-PIN, with no `src/` change (see Corrective retry 2). The CoS ruling asked for 3 local green runs of each; they are in the Goal run (s2 13:05). The one red named check is check:ux-sheet-controls-save, red on this laptop for two base-only reasons: a Windows `tsc` spawn ENOENT without the win shim, and with the shim the 2 first-chord FAILs that are the known laptop-only baseline. Both are identical on the untouched base (see the escalated retry and Named checks). CI Deep verify on Linux is the gate for that check.

- Worktree `C:\Users\order\cooks\wt-mls-signed-out-session-probe`, branch `cook/signed-out-session-probe`, base `origin/mls-int-20261113` merge-base `c82c5e2`. `src/` head is `8eca40d`. The last code commit is `b287d89`, which changes only the four corrective check files under `scripts/`. Later commits touch only `reports/signed-out-session-probe/`. `origin/mls-int-20261113` has since moved to `bb5c5f5` (PR #250). It is not merged here; the merge-base is still `c82c5e2`, and CI Deep verify is the gate. Nothing pushed, nothing deployed, no wrangler.
- `pstack:poteto-mode`: the Skill tool refused it in all six sessions ("cannot be used with Skill tool due to disable-model-invocation", user-invoke-only), so this cook followed the brief directly.
- Laptop run (Windows, Edge as `CHROME`, `NODE_OPTIONS=--import file:///C:/Users/order/cooks/briefs/reports/u8-v2-win-shim.mjs`). Logs: `L` = `C:/Users/order/cooks/runs/My-Lead-Sheet_signed-out-session-probe_20261214-034524/tool-logs/` (first run), `R` = `C:/Users/order/cooks/runs/My-Lead-Sheet_signed-out-session-probe_20261214-051009/tool-logs/` (resume), `S` = `C:/Users/order/cooks/runs/My-Lead-Sheet_signed-out-session-probe-s2_20261214-053949/tool-logs/` (escalated retry).
- Paperwork now lives on the branch at `reports/signed-out-session-probe/` (REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, proof/mutate.mjs), as other cooks' do. The 40 screens stay laptop-only in `C:\Users\order\cooks\reports\signed-out-session-probe\shots\`.

## Fix round (Dec 14 2026, 15:18): CI Deep verify run 49377336696 at `e52a310`

`F` = `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-signed-out-session-probe-fix_20261214-151806/tool-logs/`. Worktree `C:\Users\guard\cooks\wt-fix-pr251`, detached at `e52a310`. No `src/` change in this round.

| Failing item | Answer | Proof |
|---|---|---|
| check:setlist-builder | FIXED. `4fb2866` adds the reproduction to B13. The fix commit (the one after `4fb2866`) makes `app.pick` in `scripts/app-page.ts` wait for the row before tapping it. | Root cause: Settings shows "Sign in" until a reload's `GET /api/me` answers (`src/settings.tsx:227`, App does not wait on `checking`). B13 opened Settings right after B30's reload and tapped "Account" at once. This is not caused by this PR: runs 49221426120 (my-songs-per-account) and 49059358645 (hold-band-songs-rows) failed with the same 5 FAIL lines. At `e52a310` without the reproduction: exit 0 (`F/20261214-151924-702-setlist-builder-head.log`). With the reproduction (`/api/me` held 3 s on one reload): exit 1, the CI's exact B13, B45, B46, B47, B48 FAILs (`F/20261214-152847-8-setlist-builder-repro-head.log`). With the `pick` fix: exit 0, all passed (`F/20261214-153119-1603-setlist-builder-fixed.log`). |
| check:sync-rating | WHY NOT: known flake, not this PR. Nothing changed. | CI failed 4a "B: Over the internet is rated (Not tried yet)". The same assertion failed on runs 49186013979, 49162392856 and 49050255774 on branches without this PR. One rerun at `e52a310`: exit 0, all checks passed (`F/20261214-153428-106-sync-rating.log`). |
| check:mirror | WHY NOT: known flake, not this PR. Nothing changed. | Its timing cases need a different explanation. The harness tabs import only gig modules and never load `src/account.tsx`, the one `src/` file this PR changes. CI failed cases 1 and 3b. The same check failed at `7e42812` (run 49364259980) and passed on that commit's rerun (49368462299). One local rerun at `e52a310` failed case 1 only (tabs 36 ms apart, limit 8 ms) (`F/20261214-153547-137-mirror.log`). The base `bb5c5f5` without this PR, run in a scratch worktree, also failed, on cases 3 and t739u (`F/20261214-153906-859-mirror-base-bb5c5f5.log`). Each run fails a different timing case, at base and at head. |

Build: `npm run build` exit 0 (`F/20261214-153413-77-build.log`). No other check was run, per the brief.

Not done, for the record: Settings still shows "Sign in" to a signed-in player for the moment a reload's account check takes. That is a product question outside this PR's files, so it is left alone. The `useAccount` comment "the screen waits for that check" holds for the gig plan and invite screens, not for Settings.

## Goal run (Dec 14 2026, session s2 13:05): every named check re-run at `b287d89`

This session made no code change. The corrective session (s2 08:53) committed `b287d89` and ran the four corrective checks 3 times each, 09:14 to 09:27, all with 0 FAIL (`V/*-p-{save-model,song-search,song-import,chord-edit}-run{1,2,3}.log`). The runner then logged it "cook exit 1" at 09:28, and the REPORT did not record those runs. This session reran them. `G` = `C:/Users/order/cooks/runs/My-Lead-Sheet_signed-out-session-probe-s2_20261214-130509/tool-logs/`. Checks ran one at a time, with Edge as `CHROME` and the launcher's `NODE_OPTIONS` (mute helper only).

| Check | Result | Log |
|---|---|---|
| build | exit 0 | `G/20261214-130551-448824-build.log` |
| check:session-probe | exit 0, 11 of 11 (all five evidence names ok) | `G/20261214-130603-448854-session-probe.log` |
| check:account | exit 0 | `G/20261214-130707-448900-account.log` |
| check:friends | exit 0 | `G/20261214-130722-448930-friends.log` |
| check:ux-preview-entry | exit 0 | `G/20261214-130748-448960-ux-preview-entry.log` |
| check:save-on-exit | exit 0, X11 ok | `G/20261214-130810-448990-save-on-exit.log` |
| check:portable | exit 0 | `G/20261214-131203-449025-portable.log` |
| check:one-copy | exit 0 | `G/20261214-131207-449054-one-copy.log` |
| check:save-model (corrective) run 1 | exit 0, 14891 states, 67118 transitions replayed | `G/20261214-131221-449090-save-model.log` |
| check:song-search (corrective) run 1 | exit 0, 0 FAIL | `G/20261214-131412-449120-song-search.log` |
| check:song-import (corrective) run 1 | exit 0, 0 FAIL | `G/20261214-131458-449150-song-import.log` |
| check:chord-edit (corrective) run 1 | exit 0, 0 FAIL | `G/20261214-131543-449180-chord-edit.log` |
| check:save-model (corrective) runs 2, 3 | exit 0 both, 67118 transitions replayed, 0 FAIL | `G/20261214-131845-449323-save-model-run2.log`, `G/20261214-132352-449558-save-model-run3.log` |
| check:song-search (corrective) runs 2, 3 | exit 0 both, 0 FAIL | `G/20261214-132047-449386-song-search-run2.log`, `G/20261214-132547-449625-song-search-run3.log` |
| check:song-import (corrective) runs 2, 3 | exit 0 both, 0 FAIL | `G/20261214-132156-449465-song-import-run2.log`, `G/20261214-132632-449668-song-import-run3.log` |
| check:chord-edit (corrective) runs 2, 3 | exit 0 both, 0 FAIL | `G/20261214-132244-449508-chord-edit-run2.log`, `G/20261214-132716-449718-chord-edit-run3.log` |
| check:ux-sheet-controls-save (win shim added to `NODE_OPTIONS`) | exit 1, 32 ok and the 2 first-chord FAILs (390, 1280 px). The ok/FAIL lines match the base log `S/20261214-055854-395620-base-uxscs-shim.log` once decimals are masked. This is the known laptop-only baseline; CI Deep verify on Linux is its gate. | `G/20261214-132834-449780-uxscs-shim.log` |

**Lint at `b287d89`.** package.json has no `lint` script (`npm pkg get scripts.lint` prints `{}`). `lint:report` exits 0 and reads "14 errors, 7 warnings; format: 11 files differ" (`G/20261214-131756-449230-lint-report.log`). It was 5 errors and 7 files before the corrective round added four files to the changed set. I ran ESLint and `prettier --check` on the base blob (`c82c5e2`) and the head blob of each of those four files. The findings are the same at both, only moved by the inserted lines:

| File | ESLint base | ESLint head | prettier |
|---|---|---|---|
| `scripts/check-chord-edit.ts` | 6 errors, no-unused-vars at :624 and :1283 | 6 errors, the same at :627 and :1286 | differs at base and head |
| `scripts/check-save-model.ts` | 0 | 0 | differs at base and head |
| `scripts/check-song-import.ts` | 2 errors, no-unused-vars at :853, no-useless-assignment at :1714 | 2 errors, the same at :854 and :1717 | differs at base and head |
| `scripts/check-song-search.ts` | 1 error, no-unused-vars at :1413 | 1 error, the same at :1417 | differs at base and head |

6 + 2 + 1 = 9, the whole rise from 5 to 14. The branch adds no lint error and no format change.

**Why the four corrective files are in the diff.** The CoS ruling (`cooks/state/fixround-decision-signed-out-session-probe.txt.used-20261214-085304`) reads: "CoS ruling: all four are MAY-RE-PIN, added to Owned files." So `git diff --stat origin/mls-int-20261113...HEAD` lists only owned files, MAY-RE-PIN sites and `reports/signed-out-session-probe/` paperwork.

## Corrective retry 2 of 2 (Dec 14 2026, session s2 08:53): CI Deep verify run 49296318885 at `f86c5fc`

`V` = `C:/Users/order/cooks/runs/My-Lead-Sheet_signed-out-session-probe-s2_20261214-085305/tool-logs/`. CI was red on check:chord-edit, check:song-search, check:song-import and check:save-model, and base was green on its last 6 runs. CoS ruled all four MAY-RE-PIN (`cooks/state/fixround-decision-signed-out-session-probe.txt.used-20261214-085304`). For chord-edit, song-search and song-import: clear the leftover session in setup, with no assert changes. For save-model: update the model so a launch with no mark asks /api/me once in the background. `src/` is unchanged in this round; no case went red once its session was cleared.

**Reproduced first, at head `f86c5fc`, on this laptop (the same lines as CI):**

| Check | Head result | Log |
|---|---|---|
| check:save-model | exit 1: "/api/me asked once per launch after open (mark none): ... asking should be false, the app has true" (+17 more buckets, all `asking`) | `V/20261214-085513-414047-head-save-model.log` |
| check:song-search | exit 1: "FAIL 0. signed out, My Songs has no catalog search ...: no catalog search signed out" | `V/20261214-085634-414083-head-song-search.log` |
| check:song-import | exit 1: "FAIL U1. Import files shows ... absent for a signed-out one ...: no Import files signed out" | `V/20261214-085721-414147-head-song-import.log` |
| check:chord-edit | exit 1: C3, C6, C7, C21, C22 "no draft written" (5 cases) | `V/20261214-085806-414178-head-chord-edit.log` |

**Cause.** Each of the three browser checks runs a stub API that answers `GET /api/me` with its account for every request, cookie or not. On base, a launch with no mark never asked, so the stub's answer did not matter. Now the launch's background probe asks and gets an account, so the "signed-out" phone rightly signs in (the case this feature exists for). Then Import files and catalog search show, and chord-edit's drafts go under the account's key, not the signed-out key the case reads. check:save-model's model still said a launch with no mark never asks.

**Fix (test setup and model only):**

| Check | Change |
|---|---|
| `scripts/check-song-search.ts` | The stub answers `/api/me` 401 `signed-out` until `session = true`, set on the line before case 0's phone puts the mark and reloads (`:1002`). |
| `scripts/check-song-import.ts` | `server.me` starts `null` (401), and is set to `ACCOUNT` on the line before U1 puts the mark, and before the fallback that puts it when U1 did not. |
| `scripts/check-chord-edit.ts` | The stub answers `/api/me` only while `stubSession`, which `seedAndOpen` sets from `"leadSheetsSignedIn" in extraStorage` after seeding storage and before opening the case's page. So a phone seeded with the mark (band song, editor preview) keeps its session, and every other phone has none, as on base. |
| `scripts/check-save-model.ts` | The model: every launch asks once (`asking = true`), and a new `background` bit marks the ask of a launch with no mark. On a background ask, A applies only while there is no account and no stored mark, and 401 or no signal change nothing. A sign-in made meanwhile leaves the ask out, and its later answer is dropped. The harness: `mount()` records whether the launch is a background ask, and `leaveAsAnswered`'s guard expects a background 401 to leave the mark as it was, not cleared. One modelled race: on a background ask, "leave as me answers A" is now A first, then leave. The probe's accepted answer calls `backupOn`, which fires `storageChanged()`, and `useStored`'s `useSyncExternalStore` makes React render that update at once, in a microtask. So the account is on the song before any leave can land. A depth-1 trace (`V/20261214-090308-414352-race-debug.log`, a temporary log line since removed) showed seed "mark none, A's draft 2" with 2 on screen right after the answer and before the leave. The waited check (a launch with a mark) has no store update, so its race stays as it was. |

No assert line changed in any of the four. The save-model rule names and observables are the same, and only the model's expectations moved, as CoS ruled.

## Goal run (Dec 14 2026, session s2 06:25): named checks re-run at `b39ffb7`

No code change in this session. `T` = `C:/Users/order/cooks/runs/My-Lead-Sheet_signed-out-session-probe-s2_20261214-062506/tool-logs/`. One at a time, win shim set, Edge as `CHROME`. `src/` and `scripts/` at `b39ffb7` are the same as at `8eca40d`.

| Check | Result | Log |
|---|---|---|
| build | exit 0 | `T/20261214-062610-397814-g-build.log` |
| check:session-probe | exit 0, 11 of 11 (all five evidence names ok) | `T/20261214-062622-397844-g-session-probe.log` |
| check:account | exit 0 (re-pin line: "signed-out use calls only the one GET /api/me until the sheet opens") | `T/20261214-062721-397874-g-account.log` |
| check:friends | exit 0 | `T/20261214-062733-397904-g-friends.log` |
| check:ux-preview-entry | exit 0 | `T/20261214-062757-397936-g-ux-preview-entry.log` |
| check:save-on-exit | exit 0, 3 runs this session, X11 ok and 0 FAIL in each (3 earlier under `S` too) | `T/20261214-062818-397966-g-save-on-exit.log`, `T/20261214-063554-398137-g-save-on-exit-run2.log`, `T/20261214-063942-398172-g-save-on-exit-run3.log` |
| check:portable | exit 0 | `T/20261214-063210-398010-g-portable.log` |
| check:one-copy | exit 0 | `T/20261214-063213-398039-g-one-copy.log` |
| check:ux-sheet-controls-save | exit 1, only the 2 first-chord lines (390, 1280 px); its ok/FAIL lines are identical to the base log `S/20261214-055854-395620-base-uxscs-shim.log` (laptop baseline, CoS resume note) | `T/20261214-063220-398069-g-uxscs.log` |
| npm run lint | no `lint` script (package.json:175 has only `lint:report`). `lint:report` exit 0: "5 errors, 7 warnings; format: 7 files differ", the same as the escalated retry; each error is on base too | `T/20261214-064332-398207-g-lint-report.log` |

## Escalated retry (Dec 14 2026): why the runner's T5 verify failed

The runner stopped with `T5 VERIFY_FAIL: npm run check:ux-sheet-controls-save failed (exit 1)`. Its log (`runs/My-Lead-Sheet_signed-out-session-probe_20261214-051009/verify-check_ux-sheet-controls-save.err`) shows the check never reached a case. It died on `Error: spawnSync C:\...\node_modules\.bin\tsc ENOENT` at `scripts/check-ux-sheet-controls-save.ts:16` (`execFileSync(join(root, "node_modules/.bin/tsc"), ...)`). The runner's shell sets `NODE_OPTIONS` to the mute helper only (`cooks/mute-chrome-spawn.mjs`, which passes every non-Chrome spawn through untouched). On Windows, Node cannot spawn the extensionless `.bin/tsc` shell script; only `tsc.cmd` runs. Line 16 is base code that this branch does not touch (the branch diff in that file starts at :665), so base fails the same way in that environment. The win shim routes that call through `node node_modules/typescript/bin/tsc`. With the shim set, the check runs every case and fails only the 2 `FIRST_CHORD_IN_CARD` (:29) lines, which are Linux-font pins (see Named checks). No owned-file change can turn either cause green: line 16 and line 29 are not MAY-RE-PIN. So this retry changes no code. It adds the paperwork to the branch and re-runs the named checks at the final head.

**CoS ask (not a gate for this branch):** the runner's T5 runs check:ux-sheet-controls-save without the win shim, so it fails at `:16` for any cook on this laptop, base included, and with the shim it still fails at `:29` on Edge fonts. Please exempt it on the laptop (or add the win shim to the runner's `NODE_OPTIONS` and name CI Deep verify on Linux as its gate). Otherwise every cook that names this check stops at T5.

## Resume (Dec 14 2026): the X11 setup re-pin

The first run stopped at `REPIN-NEEDED check:save-on-exit:582`. CoS then moved that site to MAY-RE-PIN (setup only), so that line is gone. Cause: X10 (`scripts/check-save-on-exit.ts:539-546`) signs Sam in with `signedInPhone(sam)`. X11's `freshPhone()` (`:185-190`) clears localStorage but not cookies, so X11's "fresh" phone had no mark and a live session, which is exactly the case this feature exists for. The probe rightly signed it in, the change went under Sam's draft key, and `stored(DRAFT(TRAIN))` at `:582` read null. Base X11 passes (`L/20261214-041116-387593-base-save-on-exit.log`, exit 0). Head before the fix: X11 fails, every other case ok (`L/20261214-043220-388855-head-save-on-exit.log`, exit 1).

Fix `8eca40d`: one setup line before X11's `freshPhone()`, `await site.send("Network.clearBrowserCookies");`, the same pair X21c already uses at `:1144-1145`. No assert changes. After the fix it is green 3 runs (exit 0 each, X11 ok, "save-on-exit ok"): `R/20261214-051043-393042-x11-save-on-exit-run1.log`, `R/20261214-051431-393209-x11-save-on-exit-run2.log`, `R/20261214-052216-393683-x11-save-on-exit-run3b.log`. A further run, `R/20261214-051817-393381-x11-save-on-exit-run3.log`, also ended "save-on-exit ok" with 0 FAIL lines, but its q exit line was lost when its wrapper loop hit the 10-minute background cap, so I ran it again as run3b.

## What changed (`git diff --stat origin/mls-int-20261113...HEAD`: only owned files)

| File | Change |
|---|---|
| `src/account.tsx` | `useAccount` only, plus its comment. A launch with no signed-in mark sends one `GET /api/me` in the background: `api()` with the send parameter and an `AbortController` cut at 5 s, no body, never sets `checking`, never retried. A reply applies only if `!signal.aborted && !decided.current && signedInMark() === null && reply.account?.userId`. `decided` is a ref that `remember` sets, so any sign-in, Preview account or sign-out wins. An accepted reply calls `remember(account)` and then `backupOn(userId)` + `syncBackup()` from a dynamic `import("./backup")`, which brings the songs back. Every failure (offline, abort, 401, 5xx, cut-off body) lands in `.catch(() => {})`: no mark, no `clearPhone`, nothing shown. The launch-with-a-mark path (`checking`) is unchanged. The comment that said signed-out use calls no API is updated. |
| `scripts/check-session-probe.ts` | New check, 11 cases: 4 in the built app in headless Chrome, 7 in a fake DOM with fake timers. |
| `package.json` | One line: `check:session-probe`. |
| 5 checks | MAY-RE-PIN flips only, listed under Rule flips. |

Commits: `6df049f` check first (red), `7adf683` feature + flips, `2288a35`/`e72ee75` check:account wait for the probe, `d1a1df8` probe gate `signedInMark() !== null` with deps `[remember]` (removes my exhaustive-deps lint warning; same behavior, since `checking` started as `mark !== null`), `3a0077c` prettier on the new check, `296d6ed` check isolation (see Flake found and fixed), `8eca40d` check:save-on-exit X11 setup re-pin (resume).

## Rule flips (MAY-RE-PIN only, each only the assert the change forces)

| Site | Was | Now |
|---|---|---|
| `scripts/check-account.ts:69` | signed-out use calls no API | exactly one `/api/me` and no other `/api/` path (polls up to 8 s for the launch's probe first, since it can land after the old 500 ms settle) |
| `scripts/check-friends.ts:159` | `early` is `[]` | `early` paths are `["/api/me"]` |
| `scripts/check-ux-preview-entry.ts:133` (brief :132) | flag off: no API | waits for the probe, then `["/api/me"]` only |
| `scripts/check-ux-preview-entry.ts:170` (brief :169) | signed-out launch on My Songs: no API | waits for the probe, then `["/api/me"]` only |
| `scripts/check-ux-sheet-controls-save.ts:667` and `:688` (setup only) | removed only the mark | also `Network.deleteCookies` Sam's cookie, and `Network.setCookie` puts it back before the case signs in again and at its end. Asserts untouched. |
| `scripts/check-save-on-exit.ts:573` X11 (setup only, CoS Dec 14 2026) | before: `await freshPhone();`, which kept X10's session cookie | after: `await site.send("Network.clearBrowserCookies");` then `await freshPhone();`. Asserts untouched. |
| `scripts/check-song-search.ts:898-906, :1002` (setup only, CoS corrective) | the stub answered `/api/me` 200 with Pat for every launch | 401 `signed-out` until `session = true` just before case 0 signs in. Asserts untouched. |
| `scripts/check-song-import.ts:851, :1163, :1171` (setup only, CoS corrective) | `server.me` started as Pat | starts `null` (401), set to Pat just before U1 or its fallback puts the mark. Asserts untouched. |
| `scripts/check-chord-edit.ts:245-253, :301` (setup only, CoS corrective) | the stub answered `/api/me` 200 with the test user for every launch | 200 only while `stubSession`, set in `seedAndOpen` from whether the seed holds the mark; else 401. Asserts untouched. |
| `scripts/check-save-model.ts` model and harness (CoS corrective) | `open()`: `asking = storedMark !== null`. Every 401 signed out. The guard expected a 401 to clear the mark. | `asking = true`, plus `background = storedMark === null`. A background A applies only while signed out, and a background 401 or offline only ends the ask. The guard expects a background 401 to leave the mark. A background "leave as A" plays A, then leave (see Corrective retry). Rule names and observables unchanged. |

The brief's :132/:169 sit one line later at this head (:133/:170). They are the same asserts.

## Named checks

Escalated retry runs (Dec 14 2026), one at a time, shim set, logs under `S`. Build and the four checks above save-on-exit ran at `82295cb`, which was then amended (author email only) to `a2bbd1a`. `git rev-parse 82295cb^{tree} a2bbd1a^{tree}` prints `4571eb1800229736d3433bb441f7895b1910c2c2` twice, so the trees are identical. src/ and scripts/ match `8eca40d`, and later commits touch only `reports/signed-out-session-probe/`.

| Check | Result | Log |
|---|---|---|
| build | exit 0 | `S/20261214-054503-395017-s-build.log` |
| check:session-probe | exit 0 | `S/20261214-054513-395045-s-check_session-probe.log` |
| check:account | exit 0 | `S/20261214-054614-395100-s-check_account.log` |
| check:friends | exit 0 | `S/20261214-054623-395133-s-check_friends.log` |
| check:ux-preview-entry | exit 0 | `S/20261214-054648-395184-s-check_ux-preview-entry.log` |
| check:save-on-exit | exit 0, 3 runs | `S/20261214-054717-395232-s-save-on-exit-run1.log`, `S/20261214-055107-395455-s-save-on-exit-run2.log`, `S/20261214-055456-395527-s-save-on-exit-run3.log` |
| check:portable | exit 0 | `S/20261214-054738-395297-s-check_portable.log` |
| check:one-copy | exit 0 on the rule-5 rerun (`S/20261214-055847-395589-s-check_one-copy-rerun.log`). The first run (`S/20261214-054741-395325-s-check_one-copy.log`) failed only on `worker/.wrangler/tmp/bundle-*/middleware-loader.entry.ts`, a gitignored scratch file the save-on-exit run's `wrangler dev --local` had open at that moment; it was gone when that run ended. | as listed |
| check:ux-sheet-controls-save | runner env (mute helper only): exit 1, `tsc ENOENT` at :16 at head (`S/20261214-054042-394683-uxscs-plain.log`) and at base `c82c5e2` (`S/20261214-054730-395262-base-uxscs-plain.log`). With the shim: exit 1, the 2 first-chord FAILs at head (`S/20261214-060042-395674-s-check_ux-sheet-controls-save.log`) and at base (`S/20261214-055854-395620-base-uxscs-shim.log`). The 34 ok/FAIL lines are identical (`diff` empty). | as listed |
| npm run lint | `Missing script: "lint"`; package.json has only `lint:report` (watch-only, always exits 0, `scripts/lint-report.mjs:1-7`) and `check:lint-watch` | (console) |

Resume runs, all at head `8eca40d`, one at a time:

| Check | Result | Log |
|---|---|---|
| build | exit 0 | `R/20261214-052612-393813-r2-build.log` |
| check:session-probe | exit 0, 11 of 11 | `R/20261214-052621-393845-r2-session-probe.log` (first run, four greens at 296d6ed: `L/...042813-388715-iso-shots.log`, `...042909-388745-iso-run1.log`, `...043005-388775-iso-run2.log`, `...043103-388805-iso-run3.log`) |
| check:account | exit 0 | `R/20261214-052722-393908-r2-account.log` |
| check:friends | exit 0 | `R/20261214-052732-393947-r2-friends.log` |
| check:ux-preview-entry | exit 0 | `R/20261214-052754-393991-r2-ux-preview-entry.log` |
| check:ux-sheet-controls-save | exit 1. The ok/FAIL lines are identical to base (`diff` against the base log is empty). The 2 FAILs are the laptop-Edge chord x offset (390 px 112.00 vs 109.59, 1280 px 124.00 vs 121.59), pinned in `FIRST_CHORD_IN_CARD` at `:29` from Linux CI fonts and the same on the untouched base. The re-pinned cases pass. | head `R/20261214-052814-394038-r2-ux-sheet-controls-save.log`, one rerun (rule 5) `R/20261214-053112-394297-r3-ux-sheet-controls-save-rerun.log` with the same 2 FAILs, also identical to base; base `L/20261214-041506-387667-base-ux-sheet-controls-save.log` |
| check:save-on-exit | exit 0, 3 runs (see Resume) | `R/...051043-393042-x11-save-on-exit-run1.log`, `R/...051431-393209-x11-save-on-exit-run2.log`, `R/...052216-393683-x11-save-on-exit-run3b.log` |
| check:portable | exit 0 | `R/20261214-052958-394191-r2-portable.log` |
| check:one-copy | exit 0 (2 WATCH lines are base: unregistered check-account-delete.ts, check-usage-limits.ts) | `R/20261214-053001-394219-r2-one-copy.log` |

**The chord FAILs are this laptop only.** The base tree `6551e1c` (c82c5e2) passed Deep verify on Linux CI, run 49242750640, success, with check:ux-sheet-controls-save in shard 7. Run 49246515170 for c82c5e2 reused it (`same_tree=yes`). On this laptop (Edge) the same two chord lines fail at base and head, with identical ok/FAIL lines. This laptop has no Chrome and no WSL, so it cannot produce a local green run. The branch changes only the setup of two other cases in that file. CI Deep verify on Linux is the gate (CLAUDE.md).

`src/` is the same at d1a1df8, 296d6ed and 8eca40d (later commits touch only checks).

**Lint.** package.json has no `lint` script, only `lint:report` (and `check:lint-watch`). `lint:report` (`L/20261214-042516-388605-fmt-lint-report.log`): "4 errors, 7 warnings; format: 6 files differ". The branch adds nothing. ESLint run on the base blob and the head blob of every changed file gives the same findings (account.tsx 8, check-account.ts 1, check-ux-preview-entry.ts 2, check-friends.ts 0, check-ux-sheet-controls-save.ts 0). The new check has 0 ESLint findings and passes `prettier --check`. The 6 "differ" files already differed at base (the repo is mostly unformatted: 10 of the first 60 checks pass prettier).

Escalated retry: with check-save-on-exit.ts and the reports files now in the changed set, lint:report read "6 errors, 7 warnings; format: 8 files differ" (`S/20261214-060400-395752-s-lint-report.log`). One error and one format file were mine: `proof/mutate.mjs:40` `no-useless-assignment` (`let out = ""` became `let out;`) and its formatting (prettier `--write`, a whitespace/comma-only change, checked by a normalized compare). After the fix: "5 errors, 7 warnings; format: 7 files differ" (`S/20261214-060438-395845-s-lint-report2.log`). ESLint (json) on the base blob and head of each file with an error gives the same errors: account.tsx `no-empty`; check-save-on-exit.ts `'has'` unused (:139, base code); check-account.ts `'step'` unused; check-ux-preview-entry.ts 2× `no-explicit-any`. check-save-on-exit.ts already failed prettier at base. The branch adds no lint error.

## Test first

Commit `6df049f` ran against base `src/`: all 11 cases red by name (`L/20261214-035309-386804-red-base.log` node part; `L/20261214-035506-386879-red-base-app.log` app part, e.g. "offline ...: /api/me requests (the launch's one): got 0, want 1").

## Bite proof (`reports/signed-out-session-probe/proof/mutate.mjs`, also at `C:\Users\order\cooks\reports\signed-out-session-probe\proof\mutate.mjs`)

Each mutant of `useAccount` must turn its named case red. Run on a `git archive` copy of `3a0077c` (same `src/` as the head). Exit 0: "all 12 mutants killed, head green" (`L/20261214-042551-388651-mutate-3a0077c.log`).

| Mutant | Must go red | Went red |
|---|---|---|
| M0 none | (all green) | GREEN |
| M1 no 5 s cap (no signal) | slow network | all 7 node cases |
| M2 cap at 15 s | slow network | all 7 node cases |
| M3 a reply after the cut still applies | slow network | slow network |
| M4 a reply after a sign-in or sign-out still applies | late reply dropped | late reply dropped |
| M5 a reply after another tab's sign-in still applies | late reply dropped | late reply dropped |
| M6 a reply with no account is applied (signs out, wipes) | server error | server error |
| M7 the restored account's backup is not turned on | valid session no mark | valid session no mark |
| M8 the probe holds the first screen (`setChecking(true)`) | valid session no mark | valid, offline, slow, server, 401 |
| M9 a failed probe retries when back online | offline and airplane mode | offline, slow, server, 401 |
| M10 a 401 probe signs out (wipe) | 401 no mark | 401 no mark |
| M11 the probe also runs on a launch with a mark | one request per launch | one request per launch |
| M12 the probe sends twice | one request per launch | all 7 node cases |

## Flake found and fixed (test-only, my own check)

One of eleven runs failed `offline and airplane mode, in the app: offline: requests past the stand-in: got ["POST /api/backup"], want []` (`L/20261214-042619-388675-shots-session-probe.log`). The offline page's own `/api/` log was clean (the line-209 assert passed). Cause: the valid case signs Sam in, and the app's share follow (`src/share-sync.ts:459` `FOLLOW_AFTER_SAVE_MS = 800`) then runs a backup sync. When that timer fired after the case ended, the POST reached the stub after the next launch reset its count. Fix `296d6ed`: `launch()` goes to `about:blank` and waits 300 ms before it resets the count. After the fix: 4 of 4 runs green (logs above).

## Screens (no visual change)

The slow case shoots the first screen while the probe is still out ("stall") and again after it ended as 401, offline and 500, at 360, 390, 768, 1024 and 1280 px in day and stage (`data-theme`). It asserts each pair is byte-identical and has no sideways scroll. 40 PNGs: `C:\Users\order\cooks\reports\signed-out-session-probe\shots\` (run `L/20261214-042813-388715-iso-shots.log`, exit 0). No UI code changed.

## Decisions

- Songs restored: only App's `onAccount` turns backup on, so `remember` alone would show signed in with an empty phone. `useAccount` owns no import block, so it loads `./backup` by dynamic import on an accepted reply. Vite reports this module as both dynamically and statically imported (the same note already exists for settings.tsx/controls.tsx). App's backup status line updates on its next 60 s `runBackup`.
- No StrictMode double-run guard: production runs the effect once, and the mark path has none either.
- Commits authored `GBA-USA` via `-c` (no local git identity).

## For Terry (not a gate)

- Real-phone check on iOS after merge: sign in, clear the site's storage but keep its cookie (or wait for the 7-day purge), then open. Expect signed in with songs back.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| session restored | check:session-probe "valid session no mark" (node + in the app), M7/M8 killed | PASS | `G/20261214-130603-448854-session-probe.log` (at `b287d89`), `T/20261214-062622-397844-g-session-probe.log`, `R/20261214-052621-393845-r2-session-probe.log`, `L/20261214-042909-388745-iso-run1.log` (also `-iso-run2`, `-iso-run3`, `-iso-shots`) |
| offline and airplane mode unchanged | check:session-probe "offline and airplane mode", M9 killed | PASS | `G/20261214-130603-448854-session-probe.log` (at `b287d89`), `T/20261214-062622-397844-g-session-probe.log`, `R/20261214-052621-393845-r2-session-probe.log`, `L/20261214-042909-388745-iso-run1.log` |
| slow network never blocks | check:session-probe "slow network", M1/M2/M3 killed, 40 screens identical | PASS | `G/20261214-130603-448854-session-probe.log` (at `b287d89`), `T/20261214-062622-397844-g-session-probe.log`, `R/20261214-052621-393845-r2-session-probe.log`, `L/20261214-042909-388745-iso-run1.log`, `L/20261214-042813-388715-iso-shots.log` |
| server error unchanged | check:session-probe "server error" (500, 503, cut-off, empty), M6 killed | PASS | `G/20261214-130603-448854-session-probe.log` (at `b287d89`), `T/20261214-062622-397844-g-session-probe.log`, `R/20261214-052621-393845-r2-session-probe.log`, `L/20261214-042909-388745-iso-run1.log` |
| fix round: check:setlist-builder B13 survives a slow account check | B13 reload with `/api/me` held 3 s: exit 1 at `4fb2866`, exit 0 with the `app.pick` wait | PASS | `F/20261214-152847-8-setlist-builder-repro-head.log`, `F/20261214-153119-1603-setlist-builder-fixed.log` |
| late reply never overrides | check:session-probe "late reply dropped", M4/M5 killed | PASS | `G/20261214-130603-448854-session-probe.log` (at `b287d89`), `T/20261214-062622-397844-g-session-probe.log`, `R/20261214-052621-393845-r2-session-probe.log`, `L/20261214-042909-388745-iso-run1.log`, `L/20261214-042551-388651-mutate-3a0077c.log` |
