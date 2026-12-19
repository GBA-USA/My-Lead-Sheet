# tabs-session-end REPORT

## HANDOFF
GOAL: When a player signs out or switches account in one tab, every other open tab of the app shows the new state at once, without a reload and without deleting data.
DECIDED: Other tabs listen for the `storage` event on the signed-in mark key (src/storage.ts) and, when the mark changes, read the account state as a fresh launch reads it. No mark is the signed-out state. A new mark asks `/api/me` for that account's name and avatar. Nothing is written or deleted in the following tab: no `clearPhone()`, no backup on or off, because the tab that signed out already did that. No "signed out" notice (V3-5). Tabs half only.
REJECTED: a "you were signed out" banner (V3-5); polling the server from idle tabs; BroadcastChannel as the only path; changing the song editor's Save conflict words.
Ruled out and not touched: server-side session revocation, the sign-in wall, song move, src/song-editor.tsx, src/App.tsx (0 lines changed).
DONE MEANS: each evidence row passes; this file starts with this HANDOFF and ends with the EVIDENCE table.
NEEDS TERRY: none.
Writer: Claude Duet (cloud session). Base: origin/mls-int-20261113 at ee84b712212a8d8dc636767dd07a92997327e30d. Branch: claude/sharp-carson-7peush (CoS to push it on as cook/tabs-session-end).

## What changed
- `src/storage.ts` (+17): `SIGNED_IN_KEY` is exported from here (moved from src/account.tsx, same value `leadSheetsSignedIn`), so the storage listener can name it. The one storage listener (the one that hears library keys) now also calls `storageChanged()` when another tab moves:
  - the signed-in mark,
  - `LEFT_BY_KEY`,
  - `BACKUP_KEY`, but only when the account it names changes. A sync that only moves the backup clock re-renders nothing.

  The two extra keys are needed. The other tab writes the mark first and then, in the same task, the left-by and backup keys. The following tab gets one storage event per key, in order. So when the mark event arrives, its reading of whose songs to hide can still be the old one. A first draft that heard only the mark showed the door change but kept Ada's song listed after the sign-out, and never showed Ben's song after the switch (dev logs, not committed). With the two extra keys the list matches the door every time.
- `src/account.tsx` (+26/-3): `useAccount` subscribes to `onStorageChange`. When the mark it finds differs from the one this tab last wrote or followed (`followed` ref, also set in `remember`), it follows:
  - It sets `decided`, clears `account`, sets `mark` and re-reads `ended`, as a launch reads it.
  - With a mark, it sends one `GET /api/me`. The reply is used only if the mark has not moved since. A matching account fills in the avatar; a 401 runs the PR 264 `endSession` path, which keeps the data.
  - Its own writes never trip it, because `remember` updates `followed` before it writes the mark.
- `scripts/check-tabs-session-end.ts` (new) and one `check:tabs-session-end` line in package.json, after `check:tab-retire`, away from the `check:songs-signed-out-prompt` line that signin-flip-songs removes.
- `reports/tabs-session-end/bite-mark-listener.mjs`: the bite lever, committed as code, not prose (EC-251/252).

### How the check runs
- It uses a real Worker (Miniflare) and real headless Chrome with two windows on one profile. Tab 2 is a second page target that the check opens through the browser's own DevTools endpoint, with `newWindow`. The two windows share localStorage and the sign-in cookie.
- Every wait polls the screen until it shows what it waits for. There are no fixed sleeps.
- Tab 2 gets a marker after its load, so a reload would show.
- Players sign in with a password, sent from the page to the API, then the tab reloads. The launch probe then signs the app in, as after a sign-in cookie with no mark.
- Sign out is tapped through Settings → Account → Sign out.

### Environment note (this cloud box only)
This box sets proxy variables. When wrangler loads, it swaps Node's fetch dispatcher for one that rejects the `content-length` header on POSTs that `scripts/chrome.ts` forwards to the local Worker. The error, seen once with a debug print that was not committed, is `InvalidArgumentError: invalid content-length header`, and the page then sees a 502.
The new check keeps Node's own dispatcher from before wrangler loads and puts it back after the Worker starts. Its traffic all stays on this machine.
This box issue is also why three also-run checks are red here. They are red the same way on clean ee84b71 (see below). On a box without proxy variables, such as the Linux verify box or CI, that path is not taken.

## Red first (check committed before the fix, run on ee84b71's src)
Commit 8e610f2 holds the check and its package.json line only. Log: reports/tabs-session-end/logs/red-on-base.log, exit 1, 4 of 4 cases red by name:
- FAIL sign out in another tab … timed out waiting for the signed-out door in tab 2 (door "A")
- FAIL switch in another tab … timed out waiting for Ben's avatar in tab 2 (door "A")
- FAIL unrelated key … timed out waiting for tab 2 to follow the mark after the unrelated key (door "A")
- FAIL both tabs at 360/390/768/1024/1280 px, light and dark … timed out waiting for tab 2 signed out at 360 px day

The "unrelated key" case is also red on the old code. It first shows that an unrelated key changes nothing in tab 2: no `/api/me`, the same door, the same list, and the door never moves. It then moves the mark, to prove tab 2 was listening. Without that second step, "nothing changed" would pass on a deaf tab.

## Green, 3 runs in a row (commit eeb8763 onward)
| Run | Exit | Cases | Tab 2 followed the sign-out in | Log |
|---|---|---|---|---|
| 1 | 0 | 4/4 ok | 141 ms | reports/tabs-session-end/logs/green-run-1.log |
| 2 | 0 | 4/4 ok | 127 ms | reports/tabs-session-end/logs/green-run-2.log |
| 3 | 0 | 4/4 ok | 170 ms | reports/tabs-session-end/logs/green-run-3.log |

The time is measured from tab 1's Sign out tap to tab 2's door reading Guest. The limit is 2 s (`FOLLOW_MS`).

## Bite proof
`node reports/tabs-session-end/bite-mark-listener.mjs <mode>` runs on a throwaway git worktree of HEAD. Its edit is anchored and must match exactly once.
| Mode | Edit | Result | Log |
|---|---|---|---|
| listener | cut the new branch of the storage listener in src/storage.ts (4 lines) | 4/4 FAIL by name, including "sign out in another tab" (the signed-out door never comes) | reports/tabs-session-end/logs/bite-listener.log |
| follow | cut the useAccount follow effect in src/account.tsx (21 lines) | 4/4 FAIL by name | reports/tabs-session-end/logs/bite-follow.log |
| none | same copy, no edit (control) | 4/4 ok, exit 0 | reports/tabs-session-end/logs/bite-none.log |

## Also-run checks (one at a time, auth family under `flock /tmp/mls-auth-checks.lock`)
| Check | Exit on this branch | Exit on clean ee84b71 | Note |
|---|---|---|---|
| build | 0 | n/a | reports/tabs-session-end/logs/build.log |
| check:session-end | 0 | n/a | |
| check:session-recover | 0 | n/a | |
| check:account | 1 (12 ok, 2 FAIL) | 1 (12 ok, 2 FAIL), same FAIL lines | this box: forwarded POSTs fail (environment note) |
| check:account-signout-handles | 1 (4 ok, 10 FAIL) | 1 (4 ok, 10 FAIL), same FAIL lines | same; FAILs read "timed out waiting for the account screen" and "Can't reach the server" |
| check:save-model | 0 | n/a | |
| check:unsaved-edit-guard | 0 | n/a | |
| check:my-songs-per-account | 1 (6 ok, 1 FAIL) | 1 (6 ok, 1 FAIL), same FAIL line | same; run as it is at ee84b71 (note 4) |
| check:portable | 0 | n/a | no owner names in comments, no colon in file names |

Base logs: reports/tabs-session-end/logs/base-ee84b71-<check>.log. The three reds are not caused by this change: the FAIL sets match line for line on clean ee84b71, with ports masked. They are not a re-pin, so there is no REPIN-NEEDED line. Please rerun those three on the Linux verify box or CI to get a green reading.

## Rule flips
None. No existing check was changed, skipped or re-pinned.

## Edge left as it was (not a product question)
A 401 in one tab, where the session ended on the server and the mark is kept, still shows in other tabs only when they next talk to the server, as before this change. That tab writes `SESSION_ENDED_KEY`, not the mark. The brief's follow is for a moved mark only.

## No SQL, no Worker change
No table or column was added, and no row was rewritten. worker/ and worker/wrangler.jsonc are untouched. Down path: revert the two src commits. The check commit can stay; its cases then go red, as the bite shows.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| other tabs follow sign-out | check:tabs-session-end "sign out in another tab" | PASS (3/3 runs, red on base, red under both bites) | reports/tabs-session-end/logs/green-run-1.log, green-run-2.log, green-run-3.log; red-on-base.log; bite-listener.log |
| other tabs follow an account switch | check:tabs-session-end "switch in another tab" | PASS (3/3 runs, red on base) | reports/tabs-session-end/logs/green-run-1.log, green-run-2.log, green-run-3.log; red-on-base.log |
| unrelated storage events ignored | check:tabs-session-end "unrelated key" | PASS (3/3 runs; red on base by its follow-after step) | reports/tabs-session-end/logs/green-run-1.log, green-run-2.log, green-run-3.log |
| both tabs at every width, light and dark | check:tabs-session-end "both tabs at 360/390/768/1024/1280 px, light and dark" | PASS (3/3 runs) | reports/tabs-session-end/logs/green-run-1.log, green-run-2.log, green-run-3.log |
