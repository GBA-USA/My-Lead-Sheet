/pstack:poteto-mode

## HANDOFF
GOAL: When a player signs out or switches account in one tab, every other open tab of the app shows the new state at once, and Save never says "changed somewhere else" when the real cause is that the session ended.
DECIDED: UI writer (Neon). Other tabs listen for the `storage` event on the signed-in mark key (today src/storage.ts:504-510 listens only to library keys) and, when the mark changes, reload the account state the way a fresh launch reads it: avatar, My Songs and setlists follow the new account, or the session-ended path from PR 264 runs when the mark is gone. The Save path that shows "changed somewhere else" checks first whether the request failed with 401; if so it takes the session-ended path (data kept, sign-in screen once online) and never shows the conflict words. No "signed out" notice (Terry dropped it, V3-5).
REJECTED: a "you were signed out" banner (Terry, V3-5); polling the server from idle tabs; BroadcastChannel as the only path (storage event works in every target browser).
Ruled out: server-side session revocation (cook session-security, merged before this); the sign-in wall (signin-wall); song move (signin-move-songs).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-6, V4-25 at 5107f3c; PR 264 session-end-keep-data; Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.
Context budget: 200K.
Changes: none to buttons or routes; a second tab updates without reload; the Save conflict message no longer shows on a 401.

## Owned files
src/storage.ts (the listener), src/account.tsx or src/App.tsx (only the handler that reloads account state; App.tsx stays net-zero lines or smaller), the Save conflict path where "changed somewhere else" is chosen, new scripts/check-tabs-session-end.ts, package.json (one line).

## Required test cases
- Two tabs signed in as A; sign out in tab 1: tab 2 shows the signed-out state within 2 s, no reload, no data deleted.
- Switch from A to B in tab 1: tab 2 shows B's avatar and songs, never A's.
- A Save that gets 401: the session-ended path runs; the words "changed somewhere else" never appear.
- A Save that gets a real 409 conflict: the conflict words still appear (no regression).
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
| 401 on Save never says changed somewhere else | check:tabs-session-end "save 401" |
| real conflicts still say so | check:tabs-session-end "save 409" |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/tabs-session-end worktree off origin/mls-int-20261113, after session-security and signin-move-songs have merged. Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Parameterized SQL only; a new column or table is added only when missing, no row rewritten, down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Never remove, skip or loosen an existing check; re-pin only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/tabs-session-end/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/tabs-session-end/EDGE-CASES-row.md.
