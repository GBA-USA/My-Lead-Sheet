/pstack:poteto-mode

## HANDOFF
GOAL: When a player signs out or switches account in one tab, every other open tab of the app shows the new state at once, without a reload and without deleting data.
DECIDED: UI writer (Neon). Other tabs listen for the `storage` event on the signed-in mark key (today src/storage.ts:504-510 listens only to library keys) and, when the mark changes, reload the account state the way a fresh launch reads it: avatar, My Songs and setlists follow the new account, or the session-ended path from PR 264 runs when the mark is gone. No "signed out" notice (Terry dropped it, V3-5). Tabs half only: the old Save part is dropped. Song Save sends no request; src/song-editor.tsx:552 compares local copies (`printOf(storedNow(song.ref)) !== initial.over`) and shows "This song changed since you opened it here: it was saved in another tab or window." A Save-after-session-end change, if still wanted, is a separate later brief.
REJECTED: a "you were signed out" banner (Terry, V3-5); polling the server from idle tabs; BroadcastChannel as the only path (storage event works in every target browser); changing the song editor's Save conflict words in this cook.
Ruled out: server-side session revocation (cook session-security, merged before this); the sign-in wall (signin-wall); song move (signin-move-songs); src/song-editor.tsx.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-6 at 5107f3c; PR 264 session-end-keep-data; prebatch review 2026-12-16 1:48 PM ET (J2 FAIL: the Save half rested on a false premise); Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.
Context budget: 200K.
Changes: none to buttons or routes; a second tab updates without reload when the signed-in mark changes in another tab.

## Owned files
src/storage.ts (the listener), src/account.tsx or src/App.tsx (only the handler that reloads account state; App.tsx stays net-zero lines or smaller), new scripts/check-tabs-session-end.ts, package.json (one line).

## Required test cases
- Two tabs signed in as A; sign out in tab 1: tab 2 shows the signed-out state within 2 s, no reload, no data deleted.
- Switch from A to B in tab 1: tab 2 shows B's avatar and songs, never A's.
- A storage event for an unrelated key changes nothing.
- Both tabs at 360/390/768/1024/1280 px, light and dark.
### Tests the reviewer will expect
- Real headless Chrome with two pages on one profile; settled-screen waits, no fixed sleeps.
- Also run: build, check:session-end, check:session-recover, check:account, check:account-signout-handles, check:save-model, check:unsaved-edit-guard, check:my-songs-per-account.
- Bite proof: remove the mark listener and show the two-tab case red.

## Evidence checklist
| Objective | One proof |
|---|---|
| other tabs follow sign-out | check:tabs-session-end "sign out in another tab" |
| other tabs follow an account switch | check:tabs-session-end "switch in another tab" |
| unrelated storage events ignored | check:tabs-session-end "unrelated key" |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/tabs-session-end worktree off origin/mls-int-20261113, after session-security and signin-move-songs have merged. Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Parameterized SQL only; a new column or table is added only when missing, no row rewritten, down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Never remove, skip or loosen an existing check; re-pin only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/tabs-session-end/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/tabs-session-end/EDGE-CASES-row.md.
