# REPORT: unsaved-edit-guard, third fix (PR #147)

## HANDOFF

GOAL: Make PR #147 (unsaved-edit-guard; branch cook/unsaved-edit-guard, head d408d21) green again after it took in origin/mls-int-20261113, so its deep verify can pass and it can merge into mls-int-20261113.

DECIDED: CoS third fix (2026-11-29 6:35 PM ET, fix_ladder_exhausted). Model claude-opus-5-5, effort high, 60-minute cap. Worked in the detached worktree at d408d21 and committed here. The launcher pushes the branch and re-queues the deep verify.

REJECTED (none of these were used): skips, retries, wider timeouts, looser comparisons, deleting or weakening cases, undoing the song-editor loader split, CI config changes, re-measuring perf 2 on Windows, force-push, gh, Preview/Live, main, Brian's repo.

DONE MEANS, filled in:

| # | Item | Result |
|---|------|--------|
| 1 | `npm run build` exit 0 | `q: [build-final] exit=0` |
| 2 | check:unsaved-edit-guard, all cases ok, three runs in a row | `q: [ueg-green-1] exit=0`, `[ueg-green-2] exit=0`, `[ueg-green-3] exit=0`. Each run printed 11 `ok` lines and `all passed` |
| 3 | settings-panel, song-import, portable, one-copy, privacy, new-song, song-start | settings-panel exit=0 (34 ok, 0 FAIL). song-import 60 ok, 1 FAIL, and the FAIL is perf 2 (Windows only, allowed). perf 1 ok. portable, one-copy, privacy, new-song and song-start each exit=0 |
| 4 | red before, green after | below |
| 5 | this report | this file |
| 6 | EDGE-CASES row | EC-41 in `C:\Users\guard\cooks\reports\pr147-third-fix\EDGE-CASES-rows.md` |

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-unsaved-edit-guard-fix-third_20261129-180342\tool-logs\`.

## First cause

The app was not broken. The check's stub `/api/me` sent an account shape the Worker never sends.

- The check stubbed `/api/me` as `{ userId, name, handle }`. The Worker's `accountView` (`worker/directory-account.ts:163`) sends `{ userId, handle, displayName, ways }`, and `Account.displayName` is a required string (`src/sign-in-methods.ts:18`).
- PR #145 replaced the header gear with `SettingsDoor` (`src/settings.tsx:72`). On every screen it renders `account.displayName.trim()`. With the stub account that read `undefined.trim()` and threw during render. The app's error boundary replaced the page with "Something went wrong showing this page. / Back to My Songs". So "+ Add a song" never appeared and the check timed out.
- Neither PR fails alone. Before the merge no header code read `displayName`, so PR #147's stub passed. PR #145's checks use the full account shape.

Runtime evidence came from a throwaway probe (deleted, not committed). It used the check's own setup at 360 px against the built app at d408d21 and changed only the stubbed account:

| Stubbed account | "+ Add a song" | Page text |
|---|---|---|
| `{ userId, name, handle }` (the old stub) | false | `Something went wrong showing this page.\n\nBack to My Songs` |
| the old stub plus `displayName` | true | `Groovist\nR\nMy Songs\nSetlists\nBands\n+ Add a song\n...` (R is the door's initial) |
| `{ userId, handle, displayName, ways: [] }` (the Worker's shape) | true | the library |

The probe's `error` and `unhandledrejection` listeners caught nothing, because the error boundary catches the throw. That is also why case 8 ("no page errors") could not have pointed at it.

I did not add a guard in `SettingsDoor`. The state it would handle (a signed-in account with no `displayName`) cannot come from the Worker, so a guard there would only hide a bad stub.

## Fix

`scripts/check-unsaved-edit-guard.ts`: `ACCOUNT` now has the Worker's shape, `{ userId: "u-unsaved-edit", handle: "robinkeys", displayName: "Robin Keys", ways: [] }`. Nothing else in the check read `ACCOUNT.name`. Every case and assertion is unchanged. No app code changed.

I searched `scripts/` for other `/api/me` stubs with the same `name` field. The other `{ userId, name }` hits are band-member records, not accounts.

## Red before (d408d21, unchanged check)

```
q: [ueg-red] exit=1 lines=6 bytes=243 full log: ...\tool-logs\20261129-180427-957-1628-89141-ueg-red.log
FAIL the screen cases could not run: timed out waiting for + Add a song, signed in at http://127.0.0.1:60239/#/songs
1 failed
```

## Green after (d408d21 plus this fix)

```
q: [ueg-green-1] exit=0 lines=16 bytes=1808 full log: ...\tool-logs\20261129-180816-888-23132-2918-ueg-green-1.log
ok   1. B4: Edit, change a lyric (a long line) and the title, reload with no Save: ...
ok   2. leave and return: ...
ok   3a. B5: tabs A and B open Edit on one song; A saves, then B saves another change: ...
ok   3b. B5: tabs A and B both change one song: ...
ok   4. no false warn: ...
ok   5. signed out: ...
ok   6. an empty or whitespace-only chart keeps no change and invents no song; ...
ok   7. the note fits at 360 px and 390 px: ...
ok   8. no page errors in tab A (tab B's own are checked at the end of 3a and 3b)
ok   9. the Edit sheet loads apart from the main script, ...
ok   10. when the Edit sheet's script cannot load, Edit says so and Close leaves, ...
all passed
q: [ueg-green-2] exit=0 ...   (same 11 ok lines, all passed)
q: [ueg-green-3] exit=0 ...   (same 11 ok lines, all passed)
```

The other checks:

```
q: [chk-settings-panel] exit=0   (34 ok, 0 FAIL, "check:settings-panel passed")
q: [chk-song-import] exit=1      (60 ok, 1 FAIL)
  ok   perf 1. the main script stays within 15 KB gzipped of the branch point
  FAIL perf 2. 100 picked text files reach their last row within 5 s at 4 times CPU slowdown: 11052 ms is within 5 s   (Windows only, red at the base too, per the brief)
q: [chk-portable] exit=0
q: [chk-one-copy] exit=0
q: [chk-privacy] exit=0
q: [chk-new-song] exit=0
q: [chk-song-start] exit=0
```

## Notes for CoS

- A cheap signal would have shown this at once. `app.library()` / `until` could fail with the page text when an error-boundary page is on screen, instead of timing out on a missing button. That change is in shared `scripts/app-page.ts`, which this brief does not own, so I left it as a suggestion.
