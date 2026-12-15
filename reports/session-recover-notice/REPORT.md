## HANDOFF
GOAL: A phone that opened offline gets its signed-in state back when the signal returns.
DECIDED: Opus high, after signed-out-session-probe (same hook). useAccount (src/account.tsx): when the launch /api/me with a mark got no answer (offline, timeout, cut body; not 401), retry on the window online event and on visibilitychange to visible, at most 3 retries per launch, 5 s timeout each, in the background; never sets checking, never blocks a screen; 401 does what it does today; a success sets the account so + Add a song, Import files and the account button work without reload.
REJECTED: changing the no-mark startup probe (signed-out-session-probe owns it, Terry t1737u); retries without a cap; any spinner or wait; clearing data on a failed retry.
Ruled out: D1 Preview auto-accounts (left alone); sign-out confirm; Delete account (cook delete-account-wipe); the backup-401 "signed out" notice (V3-5: its render site is a separate cook).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-3 (board P1a) account.tsx:74-84 never retries; App.tsx:398,402 gate Add/Import on account. (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: useAccount retries /api/me after an offline launch; nothing else visible.

# session-recover-notice: REPORT

Branch `cook/session-recover-notice`, started at `eed592a` (origin/mls-int-20261113 head). Commits:

- `debab80` check:session-recover, committed alone on the old `useAccount` (red, see below)
- `61c47b1` the `useAccount` change
- `f6664dc` and the next commit: REPORT and FIX-PROOF (the mutate proof lives in the appendix below)

Files: `src/account.tsx` (useAccount and its comment; since the PR #262 fix round also the AccountSheet shown step, see that section), `scripts/check-session-recover.ts` (new), `package.json` (one line), `reports/session-recover-notice/*`.

## What changed

`useAccount`, launch with a signed-in mark:

- The launch's GET /api/me is today's, byte for byte: untimed, in the foreground (`checking`), with the same outcomes. A reply with `account` sets it. A 401 signs out (mark gone, `clearPhone`).
- New: any other outcome counts as "no answer" and arms the retries. That covers no signal, airplane mode, a cut-off body (read as `{}`) and a 5xx. The retries listen on the window `online` event and on `visibilitychange` to `visible`.
- Each retry is GET /api/me with an abort signal, cut at 5 s. When the cut fires it also frees the slot, so a request that never settles can't hold back the next retry.
- At most 3 retries per launch, one at a time: events that arrive while a retry is out send nothing. A cut retry counts toward the 3.
- After the 3rd retry, an account, a 401, or unmount, the listeners leave and any retry still out is cut.
- A retry never touches `checking` and shows nothing.
- An account sets as the launch's would (`remember`), so + Add a song, Import files and the account button appear with no reload.
- A 401 does exactly what the launch's 401 does.
- Any other outcome changes nothing: no wipe, no error, the mark and `owner` stay.
- A retry reply is dropped if it lands after its 5 s cut, after anything decided the account meanwhile (a sign-in, sign-out or Preview account through `setAccount`), or after another tab changed the mark.
- The no-mark probe (signed-out-session-probe) is untouched. A no-mark launch arms no listeners.

Not changed: App.tsx and the backup. (The sheet changed in the PR #262 fix round, below.) With a mark the backup flag was already on from the earlier sign-in, so a recovered account goes through `remember` exactly as today's launch success does.

## Test cases (required) and bite proof

All in `check:session-recover`. Part 1 is the built app in headless Chrome (Edge via `CHROME` on this laptop). Part 2 is the real `useAccount` in fake-dom with a mock fetch, counted requests, a fake clock for the 5 s cap, and counted `clearPhone`/backup stand-ins.

| Case | What it proves | Red on old code (by name) | Mutant it kills |
|---|---|---|---|
| online restores | Offline, airplane mode, cut body or 503 at launch, then `online` or back to visible: Sam comes back; + Add a song and Import files appear and open (Import files sheet, new song sheet); Settings shows Account / Friends / Messages and Account opens; same page (no reload); no wipe; `checking` never on; listeners leave. A hidden screen sends nothing. App at 360/390/768/1024/1280, day and stage: 44 px hit boxes, Add and Import on one line, no sideways scroll | FAIL (app: timed out waiting for + Add a song; node: no retry listeners) | M5 no online listener, M6 hidden screen retries, M7 retry turns checking on |
| still offline | 10 online + 10 visible events: exactly 3 retries, then the listeners leave. Storage, mark and owner unchanged, no clearPhone/backup, no timers left. One at a time (5 events while one is out = 1 retry). A cut retry counts. Unmount cuts a retry and removes listeners. A launch that answered, or one with no mark, arms nothing. App: 12 events = 4 GET /api/me; words and screenshots before and after match at every width and theme; no error words | FAIL ("got 1, want 4") | M1 no cap, M2 no one-at-a-time |
| retry 401 | A retry 401 leaves state, `clearPhone` log and storage identical to a launch 401. App: mark gone, Settings and screen words identical to a launch 401 | FAIL (no retry sent) | M3 retry 401 ignored |
| late reply | 4 s reply used. 6 s reply cut at 5 s and dropped, even when the request ignores the cut. The next event sends the next retry. Sam's reply or a 401 arriving after a manual sign-in, a manual sign-out, another tab's sign-out or another tab's sign-in is dropped, with no retry after. App: screen unchanged while a retry is out (no spinner); the stalled retry is cut at 4.9 to 5.6 s; the next retry recovers | FAIL (no retry; Sam never back) | M4 late replies kept |
| offline switches (fix pass 1) | Returns to the app with `navigator.onLine` false send nothing and spend no try; the `online` event after any number of switches still brings Sam back. Node: 3 and 10 switches, and 2 lie-fi tries then 5 switches. App: CDP network offline, 5 visibilitychange events = only the launch's GET /api/me, then signal on: Chrome's own `online` brings Add and Import back | FAIL on the c504e9d useAccount (app "got 4, want 1"; node "no request while the phone has no signal") | M8 fix reverted (`if (out) return;`) |
| open sheet (PR #262 fix round, app) | Offline launch with Sam's mark, Settings offers Sign in, the sheet opens on `start`. Signal back and `online`: + Add a song and Import files appear, and the open sheet moves to `account` within 3 s with no "Create an account" or "Sign in with"; after ✕ Settings shows Account / Friends / Messages | FAIL on ca7ae0c (sheet stays on "start" showing "Sign in with Face ID or fingerprint … Create an account") | M9 `start` dropped from SIGNED_OUT_STEPS |
| invite sheet (PR #262 fix round, app) | Offline launch with Sam's mark and a waiting band invite: the sheet opens by itself on `start`. Signal back and `online`: the account sheet closes within 3 s, the invite lands on the bands sheet, the invite is no longer waiting, the mark stays | FAIL on ca7ae0c (sheet stays on "start") | M9, M10 invite close reads the stored step |

- Red run on the old code, check commit `debab80` with the old `src/account.tsx`: exit=1, 0 of 8 cases ok, 8 FAIL, each by name. Log: `tool-logs/20261215-150509-1170-red-old.log`.
- Green, 3 runs on `61c47b1`, all exit=0, 8 of 8: `20261215-150641-1939-green-1.log`, `20261215-150735-706-green-2.log`, `20261215-150822-795-green-3.log`.
- Mutants: 7 of 7 killed, each by its named case; script and results in the appendix below (log `20261215-151513-1056-mutate.log`). The file was restored byte for byte and the tree was clean after.
- prefers-reduced-motion: no motion changes (no new animation or transition), so nothing to prove there.
- Screens were looked at, 360 px day offline and 360 px stage restored. Offline: no Add/Import row and the plain account icon. Restored: "+ Add a song" and "Import files" on one line, account button "S". Theme tokens unchanged; no CSS touched.

## Other checks run (briefed and RUN-LOCAL)

Exit codes as q printed them. Log dir: `C:/Users/guard/cooks/runs/My-Lead-Sheet_session-recover-notice_20261215-145630/tool-logs/`.

- build: exit=0 (`20261215-150614-1910-build.log`)
- check:session-probe: exit=0 (`20261215-150910-850-session-probe.log`). It pins "with a mark, no signal: requests after a minute = 1" and "no cap on today's check". Both still hold: retries are event-driven only, and the launch check stays untimed.
- check:save-on-exit: exit=0 (`20261215-151021-903-save-on-exit.log`)
- check:account: exit=0 (`20261215-151429-982-account.log`)
- check:backup: exit=0 (`20261215-151440-1013-backup.log`)
- check:metronome-start (RUN-LOCAL in the check map): exit=0 (`20261215-151533-1080-metronome-start.log`)
- Lint: package.json has no `lint` script. `npm run lint` gives exit=1 "Missing script" (`20261215-150750-725-npm-run-lint.log`).
- `npx eslint` on the two changed files (`20261215-150754-755-eslint.log`): 1 error and 7 warnings, all on lines that were already there. Line 90 is the `catch {}` in `remember`, line 100 is the launch effect's `[]` deps; the rest are fast-refresh and older deps warnings. None are in the new retry effect or the new check.
- Prettier: the new check file is clean. In `src/account.tsx` the hunk is clean; prettier only rewraps older long lines elsewhere in the file, which I left alone.
- Auth-family checks ran one at a time. Windows has no `flock`, so they ran serially with no other cook's checks alongside. Full `npm run verify` was not run (laptop rule).

## Rule flips

None. The MAY-RE-PIN list is empty and no existing check went red.

## Decisions and questions

- **5xx counts as "no answer".** The brief lists offline, timeout and cut body, "not 401". A 500/503 decides nothing about the session, so it arms the retries too, inside the same cap. Pinned in "online restores" (503 row).
- **"Timeout" on the launch check.** The launch check stays untimed: check:session-probe pins "no cap on today's check", and the brief keeps that path as it is. A launch fetch that hangs arms the retries only when the browser gives up on it. Retries themselves are cut at 5 s.
- **Mark match.** A retry reply applies only while the mark is the one this launch had. Another tab's sign-out or sign-in drops it, and `owner` stays what today's code shows.
- **Tooling.** The pstack poteto-mode skill could not be loaded. The Skill tool refused it (`disable-model-invocation`: only the user can start it), so this cook ran without it.
- `npm ci` was run in the worktree, since node_modules was missing. That changed nothing tracked.
- context/INDEX.md and the code at the start head agree on this path. INDEX says signed-out-session-probe rejected "a retry or online listener" for the no-mark probe; this change keeps that and adds retries only on the mark path, as the HANDOFF decides.


## Fix pass 1 (self-check P2, state-machine, src/account.tsx:117)

The finding: launch with Sam's mark and no signal, then switch apps 3 times while still offline. Each return sent a GET /api/me that could not succeed and used up a retry. After 3/3, `stop()` removed the listeners, so the `online` event that came with the signal did nothing. The account stayed null, and + Add a song and Import files stayed hidden until a reload, which is the V3-3 bug again.

- `e0825a2` adds the case "offline switches" to check:session-recover and commits it alone, on top of the `c504e9d` useAccount.
  - Node part, 3 and 10 switches (hidden, then visible) with `navigator.onLine` false: no request, the listeners stay, and the state is unchanged. Then the signal returns and `online` fires: one retry, Sam is back, no wipe, `checking` never on.
  - Node part, two retries spent with signal bars but no answer, then 5 switches with no signal: nothing is sent. The 3rd retry goes out on `online` and brings Sam back.
  - App part: Chrome with the CDP network offline (`navigator.onLine` false) and 5 visibilitychange events, so only the launch's GET /api/me. Then the network comes back on: Chrome fires `online` itself, + Add a song and Import files appear, GET /api/me is `["offline", "ok"]`, and the mark stays.
  - The fake-dom harness had no `navigator.onLine`, so the check now sets one (true on every launch).
- `3bb93a0` changes `retry()`: `if (out || !navigator.onLine) return;`. A return to the screen with no signal sends nothing and spends no try, and the listeners stay. Plus one sentence in the useAccount comment.
- The old cases still pass as written. The finding said the old cases "pin the burn" (app :229-233, node :586-590). Both run with `navigator.onLine` true, since the app part fakes "offline" inside `fetch` only. That is lie-fi (signal bars, no answer), and there the 3 tries are still spent per the brief's cap, so they keep pinning the cap and needed no change. The new case covers the true-offline path.
- Mutant M8 (the fix reverted: `if (out) return;`) has to turn "offline switches" red. It is in the appendix script.
- Proof: red on `e0825a2` with the `c504e9d` useAccount gave exit=1, 8 of 10, and only "offline switches" failed (app: "got 4, want 1"). Green ×3 on `3bb93a0`: exit=0, 10 of 10. Mutants: 8 of 8 killed. build, check:session-probe and check:account: exit=0. Logs are in FIX-PROOF.txt.

Nits:
- P3 pre-existing, `src/account.tsx:94`: the launch check with a mark has no 5 s cap, so on lie-fi a fetch that never settles keeps `checking` on and the retries never arm. Left alone: the brief keeps the launch check as it is today, and check:session-probe pins "no cap on today's check". For CoS.
- P3, a phone left open for days on flaky signal: true offline no longer spends tries (this fix). Lie-fi, where `navigator.onLine` is true but nothing answers, still spends up to 3 tries per launch, as the brief asks ("at most 3 per launch"). Making the cap per signal return instead of per launch would go past the brief. Question for CoS.

## Fix round PR #262 (laptop verify at ca7ae0c, P2 stale-ui, src/account.tsx:300)

Goal: when the retry brings the account back while the account sheet is open, the sheet follows.

Failing item, answered:

- [x] P2 | CLASS=stale-ui | src/account.tsx:300 (AccountSheet step) with src/account.tsx:130-140 (new retry): **FIXED** in `9d344f4`. Proved by check:session-recover cases "open sheet, in the app" and "invite sheet, in the app", added alone in `632cece`. Both are red on the ca7ae0c AccountSheet and green ×3 on `9d344f4` (12 of 12).

What changed:

- `632cece` check only. "open sheet": an offline launch with Sam's mark, tap Sign in, the sheet is on `start`, then signal and `online`. The sheet must reach `account` within 3 s, with no sign-in offered. "invite sheet": an offline launch with a waiting band invite (a well-formed band payload in `leadSheetsPendingInvite`). The sheet opens by itself on `start`, then signal and `online`. The account sheet must close within 3 s, and the invite must land on the bands sheet. Both cases find the account sheet by `.account-sheet[data-step]`, because the bands sheet shares the `.account-sheet` class.
- `9d344f4` AccountSheet. The stored step is now `chosen`, and the step the sheet shows is derived: with an account set, a signed-out step (`start`, `create`, `forgot`, `password`, `make-password`) shows as `account`. The invite close effect already reads `step`, so it now closes the invite's sheet. `loading` is left out on purpose. A Google "new" return holds `loading` with the account set while it waits for config to pick the nudge, and showing `account` there would flash it first. If the retry lands during `loading`, the sheet's own error path moves it to `start` within CONFIG_WAIT_MS, and the rule then shows `account`.
- Make it impossible (level 1, structure): one owner for the account (App's `account` prop). The sheet can no longer hold a signed-out screen beside it, whoever set it. There is no setter for the shown step, so no future path can write the stale state. CHECK=check:session-recover, CLASS=stale-ui (FIX-PROOF.txt).
- Signed-in screens only link to signed-in steps (`set-password`, `sign-out`, `delete`; the password method's `add` is `set-password`), so no signed-in flow passes through the five signed-out steps.

Proof (logs in `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-session-recover-notice-fix_20261215-164357/tool-logs/`, all lines in FIX-PROOF.txt):

- Red on the ca7ae0c `src/account.tsx`: `q: [session-recover-red] exit=1` (10 of 11, "open sheet" FAIL), `q: [session-recover-red2] exit=1` (app part, both new cases FAIL), `q: [session-recover-red-final] exit=1` (the final check text, HEAD account.tsx rebuilt, both FAIL). The header comment of the check was added after these runs, with no code change.
- Green on `9d344f4`: `q: [session-recover-green1] exit=0`, `-green2 exit=0`, `-green3 exit=0`, each 12 of 12.
- Mutants 2 of 2 killed. M9 drops `start` from SIGNED_OUT_STEPS: both new cases FAIL. M10 has the invite close read `chosen.name`: "invite sheet" FAILs with the sheet stuck on `account`.
- `q: [build-final] exit=0` (`tsc --noEmit && vite build`).
- Only `npm run build` and `npm run check:session-recover` ran, as briefed. The auth-family checks that drive this sheet (`check:account`, `check:auth`, `check:google`, `check:password`) were not run here. The full suite at the merge gate covers them. Inferred, not run: their flows set the account and the step in the same handler (`signedIn`, `signedOutHere`), so the derived step matches what they saw before.

Nits from the verify: the P3 paperwork nit (no "offline switches" row in the test-case table) is fixed above. The other three P3s are left for CoS, as the brief says "Do not touch anything else": the launch check with no cap is pre-existing and pinned by check:session-probe; an `online` event that arrives while a retry is out is dropped, by the brief's design; and 1440 px is not among the widths, which the brief did not list.

Tooling: `/deslop` (cursor-team-kit) is not installed in this session, so I reviewed the diff by hand before committing.

## Appendix: bite-proof mutants (kept in this REPORT, per "Bite proof in REPORT.md per case")

Fix pass 1 results, 8 mutants with M2 re-aimed at the new line (q: [mutate-fix1] exit=0, log C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-session-recover-notice-self-fix1_20261215-153040/tool-logs/20261215-153716-1407-mutate-fix1.log):

```
KILLED M1 no cap (RETRIES 3 -> 99): exit=1; red cases: still offline; wanted red: still offline
KILLED M2 no one-at-a-time (drop `out ||`): exit=1; red cases: still offline; wanted red: still offline
KILLED M3 a retry 401 ignored: exit=1; red cases: retry 401; wanted red: retry 401
KILLED M4 late replies kept (live always true): exit=1; red cases: late reply; wanted red: late reply
KILLED M5 no online listener: exit=1; red cases: online restores | still offline | retry 401 | late reply | offline switches; wanted red: online restores
KILLED M6 a hidden screen retries too: exit=1; red cases: online restores | still offline; wanted red: online restores
KILLED M7 a retry turns checking on: exit=1; red cases: online restores | still offline | retry 401 | late reply | offline switches; wanted red: online restores
KILLED M8 no-signal returns spend tries (fix pass 1 reverted): exit=1; red cases: offline switches; wanted red: offline switches
restored src/account.tsx
```

First pass results (q: [mutate] exit=0, log 20261215-151513-1056-mutate.log):

```
KILLED M1 no cap (RETRIES 3 -> 99): exit=1; red cases: still offline; wanted red: still offline
KILLED M2 no one-at-a-time (drop `if (out) return`): exit=1; red cases: still offline; wanted red: still offline
KILLED M3 a retry 401 ignored: exit=1; red cases: retry 401; wanted red: retry 401
KILLED M4 late replies kept (live always true): exit=1; red cases: late reply; wanted red: late reply
KILLED M5 no online listener: exit=1; red cases: online restores | still offline | retry 401 | late reply; wanted red: online restores
KILLED M6 a hidden screen retries too: exit=1; red cases: online restores | still offline; wanted red: online restores
KILLED M7 a retry turns checking on: exit=1; red cases: online restores | still offline | retry 401 | late reply; wanted red: online restores
restored src/account.tsx
```

The script, run from the repo root as `node mutate.mjs` after copying it out of this block:

```js
// Bite proof: each mutant breaks one rule of the useAccount retry; the named case of check:session-recover (fake-dom
// part) must go red on it. src/account.tsx is restored byte for byte after every mutant and at the end.
// Run from the repo root: node mutate.mjs
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "src/account.tsx";
const original = readFileSync(FILE, "utf8");
const MUTANTS = [
  ["M1 no cap (RETRIES 3 -> 99)", "const RETRIES = 3;", "const RETRIES = 99;", "still offline"],
  ["M2 no one-at-a-time (drop `out ||`)", "if (out || !navigator.onLine) return;", "if (!navigator.onLine) return;", "still offline"],
  ["M3 a retry 401 ignored", "if (!live() || !(error instanceof ApiError && error.status === 401)) return;", "return;", "retry 401"],
  ["M4 late replies kept (live always true)", "const live = () => !cut.signal.aborted && stillOpen();", "const live = () => true;", "late reply"],
  ["M5 no online listener", 'addEventListener("online", retry);\n', "", "online restores"],
  ["M6 a hidden screen retries too", 'if (event.type === "visibilitychange" && document.visibilityState !== "visible") return;', "", "online restores"],
  ["M7 a retry turns checking on", "      tries += 1;\n", "      tries += 1;\n      setChecking(true);\n", "online restores"],
  ["M8 no-signal returns spend tries (fix pass 1 reverted)", "if (out || !navigator.onLine) return;", "if (out) return;", "offline switches"],
];

let bad = 0;
try {
  for (const [name, from, to, want] of MUTANTS) {
    const text = original.replace(/\r\n/g, "\n");
    if (!text.includes(from)) {
      console.log(`SKIP ${name}: pattern not found`);
      bad += 1;
      continue;
    }
    writeFileSync(FILE, text.replace(from, to));
    const run = spawnSync(process.execPath, ["--experimental-strip-types", "scripts/check-session-recover.ts"], {
      env: { ...process.env, SESSION_RECOVER_PART: "node" },
      encoding: "utf8",
    });
    const fails = run.stdout.split("\n").filter((line) => line.startsWith("FAIL ")).map((line) => line.slice(5).split(":")[0]);
    const killed = fails.includes(want);
    if (!killed) bad += 1;
    console.log(`${killed ? "KILLED" : "SURVIVED"} ${name}: exit=${run.status}; red cases: ${fails.join(" | ") || "none"}; wanted red: ${want}`);
  }
} finally {
  writeFileSync(FILE, original);
}
console.log(readFileSync(FILE, "utf8") === original ? "restored src/account.tsx" : "RESTORE FAILED");
process.exit(bad ? 1 : 0);
```

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| offline launch recovers | check:session-recover "online restores" (app + node), exit=0 ×3; red on old code | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_session-recover-notice_20261215-145630/tool-logs/20261215-150641-1939-green-1.log (also -green-2, -green-3; red: 20261215-150509-1170-red-old.log) |
| offline unchanged, capped | check:session-recover "still offline" (app + node), exit=0 ×3; red on old code; M1, M2 killed | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_session-recover-notice_20261215-145630/tool-logs/20261215-150735-706-green-2.log |
| late reply dropped | check:session-recover "late reply" (app + node), exit=0 ×3; red on old code; M4 killed | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_session-recover-notice_20261215-145630/tool-logs/20261215-150822-795-green-3.log |
| retry 401 signs out as today | check:session-recover "retry 401" (app + node), exit=0 ×3; red on old code; M3 killed | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_session-recover-notice_20261215-145630/tool-logs/20261215-150641-1939-green-1.log |
| fix pass 1: no-signal app switches spend no retry | check:session-recover "offline switches" (app + node): red on e0825a2 with the c504e9d useAccount, green ×3 on 3bb93a0 (10 of 10); M8 killed (8 of 8); build, check:session-probe, check:account exit=0 | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-session-recover-notice-self-fix1_20261215-153040/tool-logs/20261215-153349-1308-red-old-fix1.log (red), 20261215-153441-1335-green-fix1-1.log (also -153533-1357-green-fix1-2, -153620-1379-green-fix1-3), 20261215-153716-1407-mutate-fix1.log |
| PR #262 fix round: an open account sheet follows the account a retry brings back | check:session-recover "open sheet" and "invite sheet" (app): red on ca7ae0c AccountSheet, green ×3 on 9d344f4 (12 of 12); M9, M10 killed; build exit=0 | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-session-recover-notice-fix_20261215-164357/tool-logs/20261215-165300-2080-session-recover-red-final.log (red), 20261215-165134-2017-session-recover-green1.log (also -165717-2274-session-recover-green2, -165810-2304-session-recover-green3), -165425-2148-session-recover-m1.log, -165546-2211-session-recover-m2.log |
| nothing else broke | build, check:session-probe, check:save-on-exit, check:account, check:backup, check:metronome-start all exit=0 | PASS | C:/Users/guard/cooks/runs/My-Lead-Sheet_session-recover-notice_20261215-145630/tool-logs/ (build 150614, session-probe 150910, save-on-exit 151021, account 151429, backup 151440, metronome-start 151533) |
