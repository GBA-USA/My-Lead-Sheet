## HANDOFF
GOAL: Leaving the app within a second of saving still sends the backup.
DECIDED: Opus high. The backup effect (src/App.tsx:115-124) also calls runBackup(true) on visibilitychange to hidden and on pagehide; src/backup.ts sends that request with fetch keepalive (body under 64 KB; above it, today's path). Nothing waits on it; one flush per hide.
REJECTED: sendBeacon without auth; blocking unload; changing the backup interval.
Ruled out: the backup-401 notice (V3-5, no cook yet; held for Terry); backup data shape.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-15 (board P2a): App.tsx:118-120 syncs on visible/interval only (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: none visible; backup also sends on hide.

# backup-flush-on-hide: report

Branch `cook/backup-flush-on-hide`, off `origin/mls-int-20261113` at 4d5afac. Commits:

- 319e046: the new check `check:backup-on-hide` and its one `package.json` line, committed first.
- 34d671c: the fix (`src/App.tsx` backup effect, `src/backup.ts` keepalive option).
- The paperwork commit holding this report, FIX-PROOF.txt, EDGE-CASES-row.md and mutate.mjs.

Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_backup-flush-on-hide_20261214-225648/tool-logs/` (shortened to `tool-logs/` below). All runs used Edge headless on Windows (`CHROME` = msedge.exe), not Chrome on Linux.

## Notes before the work

- The brief asks to load `/pstack:poteto-mode` with the Skill tool. The tool refused: "cannot be used with Skill tool due to disable-model-invocation … reserved for explicit user invocation". It is a tool limit, so I worked the brief without it.
- SOURCE: `/workspace/groovist-qa-2026-12-14/VET3.md` is on the box, not this laptop. I re-read the finding at the start head 4d5afac instead. `src/App.tsx:115-124` called `runBackup()` on mount, `runBackup(true)` every `BACKUP_EVERY_MS` (60 s), and `runBackup()` only when `visibilitychange` left the page visible. A hide did nothing, so the finding holds.
- context/INDEX.md was read (read only). Nothing in it bears on this job beyond the paperwork shape of recent PRs (#253, #254).

## What changed

`src/backup.ts`:

- `syncBackup({ onlyIfChanged, keepalive })` gained a `keepalive` option. It is passed through `syncOnce` to each `/api/backup` request, and the `running` wait-then-retry for another account passes it on too.
- With `keepalive`, the request goes through `sendKeepalive`, which uses api()'s existing `send` parameter, so `sign-in-methods.ts` is untouched. `sendKeepalive` calls `fetch` with `keepalive: true` only when the UTF-8 body is under `KEEPALIVE_BYTES` (64 × 1024). A bigger body goes as today's plain request. Browsers reject a keepalive body over 64 KB with a TypeError, which api() would report as "offline".
- Everything else is the same request: cookie auth (`credentials: "same-origin"`), JSON body and reply handling. The brief rejects sendBeacon, which has no auth.

`src/App.tsx` (backup effect only, 459 lines before and after):

- `runBackup(onlyIfChanged = false, keepalive = false)`: the new parameter goes on the existing `useCallback` line.
- The effect listens to `visibilitychange` and `pagehide` with one handler, `onTurn`. Visible calls `runBackup()` exactly as before. A hidden page or any pagehide calls `runBackup(true, true)`. One `AbortController` removes both listeners and clears the interval, which keeps the effect at 10 lines.
- Nothing waits on the flush. Two hides in a row send at most one request: the second either joins the sync still running (`running`) or finds nothing changed (`onlyIfChanged`).

Nothing visible changed. The theme-token, 44 px and 360 px rules have nothing to apply to.

## The check: scripts/check-backup-on-hide.ts

It runs the built app in headless Edge through `openSite`, with `/api/*` forwarded to a mock API inside the script. The mock answers `/api/me` as a signed-in account and `/api/backup` by echoing each change with a new rev. It counts every backup request that reaches it, with its keys, byte size and keepalive flag. An init script wraps `window.fetch` to tag each request with `x-check-keepalive` and to note each backup send the page tried (`__sent`), including ones that never reached the network.

- "Save" means writing a song's timing-versions key (`leadSheetsScrollVersions.<id>`) into localStorage, the way `check:backup` seeds its sheets. It is not a tap through the editor.
- Hiding sets `document.visibilityState` to "hidden" on the document and dispatches `visibilitychange`, because headless Edge cannot hide a tab.
- The "leave" case uses a real navigation away instead, so the browser's own unload fires the events.

| Case | What it proves |
|---|---|
| save then hide | A change saved 200 ms before hiding reaches the server within 1 s of the hide, as one keepalive request holding that key |
| pagehide | pagehide alone, with the page still visible, sends the change with keepalive |
| two hides | hidden then pagehide after a change sends exactly 1 request; pagehide then hidden with nothing changed sends 0; the page tried as many sends as reached the mock |
| offline | Network offline: the hide tries one keepalive send, nothing reaches the server, no uncaught error or `[role=alert]` appears; back online and visible, a plain request carries the change |
| over 64 KB | A 70 KB change on hide arrives as one plain (not keepalive) request over 64 KB, with no error |
| visible (guard) | Coming back to the page still syncs as today, without keepalive |
| leave | A change saved just before a real navigation away reaches the server as a keepalive request after the page is gone |

### Red on the old code, by name

The check was committed first (319e046) and run on the old `src`. Exit 1, 6 of 7 failed. Only the guard held (`tool-logs/20261214-230349-496731-red-old-final.log`):

```
FAIL save then hide: … 0 backup requests within 1 s of hiding, want 1
FAIL pagehide: … got [], want one keepalive request with leadSheetsScrollVersions.102
FAIL two hides: … a change then two hides sent [], want one keepalive request with leadSheetsScrollVersions.103
FAIL offline: … offline hide tried [], want one keepalive send
FAIL over 64 KB: … got [], want one plain request over 64 KB with leadSheetsScrollVersions.105
ok   visible: coming back to the page still syncs as today, without keepalive
FAIL leave: … got [], want one keepalive request with leadSheetsScrollVersions.107
check:backup-on-hide: 6 of 7 failed
```

Earlier red runs (`red-old-1` to `red-old-3`, `debug-1`, `debug-2`) were while the check was being written. They found two test bugs, both fixed before the commit:

- The second page open was a same-URL hash change, so the page never reloaded.
- The startup wait missed the app's third launch sync, which arrived about 1 s after load.

### Green after the fix, 3 runs at 34d671c

- `tool-logs/20261214-231024-497397-green-34d671c-1.log`: `q: [green-34d671c-1] exit=0`, "check:backup-on-hide passed: 7 cases"
- `tool-logs/20261214-231043-497427-green-34d671c-2.log`: exit=0, 7 cases
- `tool-logs/20261214-231101-497457-green-34d671c-3.log`: exit=0, 7 cases

### Bite proof per case (mutation)

`reports/backup-flush-on-hide/mutate.mjs` undoes one part of the fix at a time, runs the check and restores the file from memory. Result: `q: [mutate] exit=0`, all 5 KILLED (`tool-logs/20261214-230734-497171-mutate.log`).

| Mutant | Undoes | Expected red | Red cases |
|---|---|---|---|
| M1 | 64 KB fallback (`keepalive: true` always) | over 64 KB | over 64 KB |
| M2 | the pagehide listener | pagehide | pagehide |
| M3 | onlyIfChanged on hide (`runBackup(false, true)`) | two hides | two hides |
| M4 | keepalive on the send (`undefined` send) | save then hide | save then hide, pagehide, two hides, offline, leave |
| M5 | the flush on hidden visibilitychange (pagehide only) | offline | save then hide, offline, over 64 KB |

The offline case also bites on the old code (`offline hide tried []`). The "visible" guard is not a mutation target. It holds before and after by design.

## Briefed checks (laptop, Edge, run one at a time)

| Command | Exit | Log |
|---|---|---|
| `npm run build` | `q: [build] exit=0` | `tool-logs/20261214-231011-497367-build.log` |
| `npm run check:backup-on-hide` (×3) | exit=0, exit=0, exit=0 | see Green above |
| `npm run check:backup` | `q: [check-backup] exit=0` ("check:backup passed: first upload, byte-equal restore, …") | `tool-logs/20261214-231124-497488-check-backup.log` |
| `npm run check:save-on-exit` | `q: [check-save-on-exit] exit=0` (48 ok, 0 FAIL) | `tool-logs/20261214-231144-497520-check-save-on-exit.log` |
| `npm run check:metronome-start` | `q: [check-metronome-start] exit=0`, "ok   G1 guard: src/App.tsx has no more lines than on the base commit" | `tool-logs/20261214-231533-497552-check-metronome-start.log` |

`check:backup` is in the auth family. There is no `flock` on Windows, so it ran alone with nothing else running.

## Lint and format

- `package.json` has no `lint` script. The nearest is the watch-only `lint:report`, which always exits 0: `q: [lint-report] exit=0`, "lint: 7 errors, 5 warnings; format: 3 files differ" (`tool-logs/20261214-231905-497636-lint-report.log`).
- All of those findings are on the base too. ESLint on `src/App.tsx` gives errors 7, warnings 5 at both `origin/mls-int-20261113` and HEAD, with the same rule and message set.
- `src/backup.ts` and `scripts/check-backup-on-hide.ts` have 0 ESLint findings.
- The 3 prettier "differ" files (`package.json`, `src/App.tsx`, `src/backup.ts`) already differ at base. The new check is prettier-formatted.
- Net change from this branch: zero.

## App.tsx limits

- 459 lines at the merge-base and 459 at HEAD (LF text, `tr -d '\r' | wc -l`). `check:metronome-start` G1 is ok.
- The longest line is 368 characters (limit 372). It is not one of mine; my longest is the `onTurn` line, at about 160.
- `check:edit-cleanup` was not run, as the brief says.

## Must-handle cases (CLAUDE.md)

- **Signed out:** `syncBackup` returns at once with no state, so a hide sends nothing.
- **Second phone or account switch:** the per-account `running` rule is unchanged. A hide during another account's sync waits for it and then syncs this account, with keepalive passed on.
- **Offline:** the keepalive send fails the way an offline interval sync does today (`problem: "offline"`). No uncaught error and no alert. The next visible sync retries (the "offline" case).
- **No duplicates:** hide plus pagehide send one request; hides with nothing changed send none (the "two hides" case).

## Limits (left as they are, not in this slice)

- A sync already in flight when the page hides is a plain request, and the hide joins it rather than sending again ("one flush per hide", nothing waits). If the page then unloads, that request can be cut off. The change stays in localStorage and goes out on the next launch, as before this fix.
- Only the requests a hide starts carry keepalive. A sync that needs more than one request (over 500 changes or 1 MB, or a conflict round) sends its later requests only if the page is still running. The same holds for a body of 64 KB or more, which goes as a plain request.

## Rule flips

None. No check was re-pinned. The checks map's MAY-RE-PIN list is empty, and no other check went red.

## REPIN-NEEDED

None.

## Files changed vs origin/mls-int-20261113

`package.json` (1 line), `scripts/check-backup-on-hide.ts` (new), `src/App.tsx` (backup effect only), `src/backup.ts` (keepalive option), and `reports/backup-flush-on-hide/` (REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, mutate.mjs).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| hide flushes | check:backup-on-hide "save then hide": red on old code, ok ×3 at 34d671c, M4 killed | PASS | tool-logs/20261214-230349-496731-red-old-final.log; tool-logs/20261214-231024-497397-green-34d671c-1.log (-2, -3); tool-logs/20261214-230734-497171-mutate.log |
| no duplicates | check:backup-on-hide "two hides": red on old code, ok ×3, M3 killed | PASS | same logs as above |
| offline safe | check:backup-on-hide "offline": red on old code, ok ×3, M5 killed | PASS | same logs as above |
| App.tsx net-zero | check:metronome-start G1 ok, exit 0 (459 = 459 lines) | PASS | tool-logs/20261214-231533-497552-check-metronome-start.log |
