/pstack:poteto-mode

## HANDOFF
GOAL: Keyboard focus stays inside the Account and New setlist pop-ups and comes back when they close, length limits are visible, every tap target is at least 44 px, and five layout faults found in QA are fixed.
DECIDED: UI writer (Neon). (1) Focus: the Account sheet (src/account.tsx:822) and the New setlist dialog (src/setlist-builder.tsx:622) use `trapTab` from src/hooks.ts like the song editor (song-editor.tsx:609) and return focus to the control that opened them. (2) Length: each text field with a max length shows a counter from 80% of the limit ("190/200") and says so when full; no silent cut. Find each field's real limit in the code first and list them in REPORT; counters only on fields in your owned files; fields in other files (bands-sheet.tsx:223, guest-pass.tsx:223, song-notes.tsx:165) go in REPORT as follow-ups (QA saw title cut at 100 in one place and ~260 accepted in another). (3) Tap targets: every button, link and toggle on the main screens is at least 44 by 44 px; fix only targets whose rule lives in your owned files; list any other short target with its file and size in REPORT as a follow-up (the case asserts only owned screens: Account, New setlist, Settings, gig plan, gig view, chat, friends). (4) Layout: the settings drawer has no horizontal scroll or clipping at 1280 and 1920 px; the gig-plan form is not pinned to the left at wide widths; a non-member opening a gig link sees only the denial, not "Get ready"; chat and DM inputs have accessible names and the DM header says who it is with.
REJECTED: changing field limits; new colors or fonts; a redesign of the drawer.
Ruled out: tabs and session messages (tabs-session-end, merged before this); the move-songs step (signin-move-songs, merged before this).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET4 V4-15, V4-16, V4-17, V4-22, V4-24, V4-26 at 5107f3c; Terry go Dec 16 2026 (t1971u).
NEEDS TERRY: none.
Context budget: 250K, reason: many small screens.
Changes: counters on long fields; focus trap on two dialogs; the non-member gig page loses "Get ready".

## Owned files
src/account.tsx, src/setlist-builder.tsx, src/song-editor.tsx (counter only), src/settings.tsx, src/gig-plan.tsx, src/gig-view.tsx, src/room.tsx (message box label and the DM header only), src/friends.tsx, src/band-library.css (the .plan-gig rules only), src/settings.css, src/account.css, src/setlist-builder.css, src/chat.css, src/friends.css (hit-box rules only), new scripts/check-a11y-bundle.ts, package.json (one line).

## Required test cases
- Tab and Shift+Tab inside Account and New setlist never leave the dialog; Escape returns focus to the opener.
- Type to 80% of a field's limit: counter shows; at the limit the message shows and nothing is cut silently.
- Every tap target on the main screens is >= 44 px at 360/390/768/1024/1280 px.
- Settings drawer at 1280 and 1920 px: no horizontal scroll.
- Non-member gig link: denial only.
- Chat and DM inputs have names; DM header names the other person.
### Tests the reviewer will expect
- Real headless Chrome, settled-screen waits; light and dark at five widths for each changed screen.
- Also run: build, check:a11y-basics, check:song-editor-focus, check:settings-panel, check:setlist-builder, check:account, check:chat, check:ux-gig-view, check:ux-chat-rooms, check:phone-layout.
- Bite proof: remove `trapTab` from one dialog and show its case red.

## Evidence checklist
| Objective | One proof |
|---|---|
| focus stays in the two dialogs | check:a11y-bundle "focus trap" |
| visible length limits | check:a11y-bundle "counter" |
| 44 px targets | check:a11y-bundle "tap size" at five widths |
| drawer and form layout | check:a11y-bundle "wide layout" |
| non-member gig page | check:a11y-bundle "non-member" |
| named chat inputs | check:a11y-bundle "input names" |
End REPORT.md with: Objective | Proof | PASS/FAIL/UNPROVEN | Log path.

## Rules
Own cook/a11y-layout-bundle worktree off origin/mls-int-20261113, after signin-move-songs and tabs-session-end have merged. Before starting, read context/INDEX.md (read only) and open only what this job needs. Never push to mls-int or main, never deploy, run wrangler, or touch Live, Brian's repo or Cloudflare Access. No secrets. Parameterized SQL only; a new column or table is added only when missing, no row rewritten, down path in REPORT. Theme tokens only, 44 px hit boxes, one line at 360 px, light and dark; no gradients, glows, glassy panels or card stacks; screen words through the messages map, no internal labels. Commit the new check first; each case red on the old code by name, then green 3 runs. Never remove, skip or loosen an existing check; re-pin only the assert your change forces, each logged under Rule flips in REPORT; any other red check: `REPIN-NEEDED <check>:<line> <reason>` and stop. If the code raises a product question, write it in QUESTIONS.md, commit, and stop. Named checks only. Report: reports/a11y-layout-bundle/REPORT.md (HANDOFF first, EVIDENCE table last) plus reports/a11y-layout-bundle/EDGE-CASES-row.md.
