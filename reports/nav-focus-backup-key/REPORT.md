## HANDOFF
- GOAL: Fix the two failures in Deep verify 52721603367 on db3c1be9: check:nav-hamburger N6 ("Tab 2 stays in the menu") and check:settings-panel P5 ("new stored keys: leadSheetsBackupV2").
- DECIDED: Keep keyboard focus on the Bands item when the /api/bands reply lands, changing only src/nav-bands.tsx in the app. Allow exactly leadSheetsBackupV2 in P5, only when it names the signed-in test account.
- REJECTED: src/nav-menu.tsx and src/nav-menu.css were not touched. No other check was weakened. No retries, skips or longer timeouts were added. P8 was not changed.
- DONE MEANS: The new regression fails without the fix and passes with it. Both checks pass three local runs on the final code. The backup write path is recorded below. Changes are committed, not pushed.
- SOURCE: GBA-USA/My-Lead-Sheet, cook/nav-focus-backup-key from mls-int-20261113 at db3c1be9.
- NEEDS TERRY: none.

A keyboard player who tabs to Bands in the menu now stays there when the band list arrives. The menu looks the same.

## Cause of the N6 failure

`src/nav-bands.tsx` returned a bare Bands button while it had no band list. When `/api/bands` replied, it returned a row that held a new button. React removed the old button, and focus fell to `body`.

The fix always draws the row. The Bands button stays the same element, and only the toggle and the list wait for the reply. No code moves focus, so focus elsewhere cannot be taken.

The reply is dropped when the menu shuts first. My reading is that a slow CI machine therefore reached N6 with no list in memory. I did not measure that on CI.

## Backup write path: reproduced

The writer is `App.onAccount` in `src/App.tsx:117`, called by the sign-in sheet's opening `/api/me` in `src/account.tsx:642`. This is normal app behavior, and the key names the right account.

1. `fresh()` moves the open page to `#/songs`, and the page asks for `/api/chat`.
2. `fresh()` signs out. On a slow machine the chat call reaches the server after that and gets a 401.
3. The app then holds the session as ended, so the next load opens the sign-in sheet.
4. The test has signed in again by then. The sheet's `/api/me` answers 200, and `onAccount` calls `backupOn(userId)`.

Evidence from a throwaway copy of the check that logs every write of the key with its stack (`proof/make-p5-probe.mjs`):

- Six unmodified rounds wrote no key and passed.
- Three rounds with `/api/chat` sent just after the sign-out all failed with CI's exact line, `new stored keys: leadSheetsBackupV2`.
- In each, the page sent `/api/me` twice after the reload. The first write came from the sheet's reply handler, through `onAccount` and `backupOn`, with `pulled: 0`.
- The same three rounds pass with the new P5 rule, and the key names the test account.

The CI log shows only the key name, so I infer that CI took this same path. `src/account.tsx:235` and `:330` and the old-key copy in `src/storage.ts` did not run in the reproduction.

## P5 rule

P5 allows the exact name `leadSheetsBackupV2` when its value names `freshAccount.userId`. The case also asserts that these still fail: another account's value, `null`, text that is not JSON, `leadSheetsBackup`, `leadSheetsBackupV3`, `leadSheetsBackupV2.x` and `leadSheetsOther`.

## Run notes

- Model: claude-opus-5-6. No subagents.
- pstack files read: poteto-mode, the Claude Code adapter, the bug-fix playbook, unslop, and the principles fix-root-causes, test-behavior-not-implementation and prove-it-works. The Skill tool was not used. The other skills poteto-mode names (deslop, no-comments, control-ui, technical-writing) were not loaded.
- Fix-root-causes shaped the choice to keep one button instead of restoring focus after the loss. Test-behavior shaped N13, which presses real Tab keys and reads the focused element. Prove-it-works shaped the slow-call reproduction for P5.
- The linked `node_modules` pointed at an empty folder. I removed that link inside this worktree and ran `npm ci`. `package-lock.json` is unchanged.
- Runs used Edge on Windows. CI uses Chrome on Linux.
- The full `npm run verify` was not run, as the brief says.

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\my-lead-sheet_nav-focus-backup-key_20261230-050926\tool-logs`.

RESULTS PENDING
