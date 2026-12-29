# band-members-menu (cook 3 of 14, wave 1)

**CI Deep verify will be red until six checks outside this cook's files are re-pinned.** Each one taps an inline button that no longer exists. Merge waits for the operator's review.

## Goal

On Members, each row has a three-dot button at the right with Message, Make admin and Remove. The inline links are gone. The creator sees Invite, which opens the one Invite sheet.

## What the player gets

- A three-dot button on every row that has an action. A tap opens the same menu a hold opens.
- A member sees it only where Message applies. Nobody sees it on their own row.
- The creator sees Invite at the top of the list.
- A long name on Members now ends in an ellipsis. Before, it wrapped.

The change is in `src/band-page.tsx`, `src/friends.css`, the new `scripts/check-band-members-menu.ts` and one `package.json` line. `check-hold-members.ts` and `check-member-confirms.ts` are re-pinned. No Worker change.

Preview address `https://my-lead-sheet-preview.pages.dev`. This cook deployed nothing, so the preview does not show this branch because of it.

## REPIN-NEEDED

- REPIN-NEEDED check-bands.ts:274 taps inline Remove. Lines 280 and 284 also expect inline buttons.
- REPIN-NEEDED check-band-library.ts:350 taps inline Make admin.
- REPIN-NEEDED check-chat.ts:375 taps inline Message.
- REPIN-NEEDED check-band-invite-sheet.ts:531 and :728 tap inline Remove (cases I6 and I10).
- REPIN-NEEDED check-band-creator-gates.ts:625 clicks an inline Make admin (case 9).
- REPIN-NEEDED check-band-page-setlists.ts:322 taps inline Make admin (case P10). Lines 328 and 339 tap Remove and Message.

`check-bands`, `check-band-library` and `check-chat` stop at that first tap. Nothing after it has run on this branch.

## Where this differs from the brief

- The brief's `?` is a mangled `⋮` (PLAN.md 3.4). The button uses the app's `DotsIcon`, which draws the dots sideways, like the band header menu.
- Edits in `src/band-page.tsx` go past the three named functions. There is a `DotsIcon` import, a `memberActions` function that the button and the menu share, the removed `MEMBER_MENU.keep`, and the removed `done` argument of `change()`.
- `useHoldMenu` cannot be opened by a button and `hold-menu.tsx` is not owned, so `MemberRow` keeps a small `tapped` state.
- Screenshot 02 was not found beside PLAN.md, so the side-by-side comparison is not done. Screenshots are in `shots/`.
- Not changed, from reading the code and not tested. Opening the menu by the button does not put away the "Hold for more" tip.

## Size

Quoted from `npm run check:song-import` on this laptop.

- Base `main script 272.42 KB gzipped, 0.22 KB over the branch point (846004 bytes raw)`
- Head `main script 272.20 KB gzipped, -0.00 KB over the branch point (844978 bytes raw)`

Head is not above 272.2 KB and is 0.22 KB under the measured base. No room is left under the cap. The base here is already over it, although PLAN.md expected 0.09 KB of room.

`check:song-import` exits 1 on this laptop at base and head. The failing case is `perf 2`, a timed import of 100 files (18373 ms at base, 29214 ms at head, limit 5 s). The two times come from different runs on a shared laptop and do not compare the code.

## Test results at the final source

Commit `2b3b0b74`.

| Result | Checks |
|---|---|
| pass | band-members-menu (three runs), hold-members, member-confirms, ux-band-page, band-settings, removed-member-code, a11y-basics, screens, one-copy, band-assign |
| fail, expected | band-invite-sheet (I6, I10) |
| fail, timing | song-import (`perf 2` only) |

Run earlier at the feature commit `76f7805f` and not repeated after the CSS fix. Passing were display-name-clean, hold-tip, setlist-code, e2e-walks and band-header-menu. Failing were bands, band-library, chat, band-creator-gates and band-page-setlists (listed above).

`member-confirms` failed once during the work with `timed out waiting for the sign-in wall on a new phone`, before it reached Members. The next run and the final run passed.

The full `npm run verify` was not run, as the brief says for a laptop.

## Fixed in this session

- The word "Invite" sat at the top of its button, 12.5 px off the middle. `invite-button` now measures it. It failed before the CSS fix and passes after.

## Bite proofs

- An inline Remove button put back in `MemberRow` gives `FAIL no-inline: closed`.
- `memberActions` returning Message for your own row gives `FAIL row-menu: no control on your own row` and `FAIL member-view: a ⋮ on your own row`.

`src` was restored from HEAD after each.

## Edge cases

| Row | Status |
|---|---|
| EC-50 hold or tap | `hold-members`, "lifting after a hold on the ⋮ does not close the menu" passes |
| EC-61 hold opens in time | UNPROVEN. The hold timer is unchanged, and no case here times it while the finger is down |
| EC-254 | Not exercised. In `cooks\EDGE-CASES.md` this row is about a second tab's sign-out, not a hold |
| EC-169 no reply | `confirm-steps (a reply that never comes)` passes for Make admin. Remove and Remove admin were not run against a silent server |
| EC-256 refusal lines | The brief reads this as a case per refusal line. Not-admin and already-left are covered. Other refusal reasons were not listed or run. The row in `cooks\EDGE-CASES.md` itself is about gig dates |
| EC-181 regex over markup | The new assert for wording reads text, not markup |
| EC-77 fixed pauses | Waits for the button use app signals. The helpers still have short fixed pauses after taps |
| EC-153 stale list | The new check polls after changes |

## Rule flips

### check-member-confirms.ts

| Old | New |
|---|---|
| Tap inline Make admin, the row asks with Yes, make admin and Keep, and Make admin turns into the question | Tap the row's ⋮ then Make admin, the menu asks `makeAdminAsk` and its yes reads Yes, make admin |
| "the row sent no make-admin request" | "the ⋮ menu sent no make-admin request" |
| Keep takes the question away and Make admin is back | Cancel closes the menu and focus is on the ⋮ |
| Yes, make admin in the row removes the question | Yes in the menu closes the menu |
| Inline Remove asks in Lee's row, with Yes, remove in the same row | ⋮ then Remove from band shows `removeAsk` |
| At each width, row ask on screen, Yes and Keep at least 44 px, no sideways scroll | At each width, ⋮ at least 44 px on screen, menu ask on screen, no sideways scroll |

### check-hold-members.ts

| Old | New |
|---|---|
| "lifting after a hold does not fire Message (EC-50)" | "lifting after a hold on the ⋮ does not close the menu (EC-50)" |
| A hold on inline Message opens the menu | A hold on the ⋮ opens the menu |
| A hold on inline Remove opens the menu and does not arm Yes, remove | Removed. There is no inline Remove |
| Drag, menu key and tap-while-open cases start from inline Message | They start from the ⋮ |
| Refused inline Make admin link brings the page up to date | Refused Make admin from the ⋮ brings the page up to date |
| "44 px rows and links", each of three links at least 44 px | "44 px rows and ⋮", the ⋮ at least 44 px |

## Evidence

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_band-members-menu_20261228-180835\tool-logs`.

The deploy and secret search read the 209 tool calls in the session logs at the time of writing. Its only matches were the two search commands themselves. It looked at commands and file paths.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Each row has a ⋮ with the three actions | `row-menu`, `shots/` | PASS | `20261228-193638-221870-final-new3.log` |
| The inline links are gone | `no-inline` and its bite | PASS | `20261228-195643-222747-bite-inline.log` |
| Invite opens the one Invite sheet | `invite-button`, `invite-same-sheet` | PASS | `20261228-193638-221870-final-new3.log` |
| The server decides and refusals read kindly | `refused-kind`, `member-view` and its bite | PASS | `20261228-195846-222807-bite-own.log` |
| Hold and keyboard still work | `hold-still-works`, `keyboard`, `hold-members` | PASS | `20261228-193726-221941-final-hold-members.log` |
| Widths and both themes hold | `widths` | PASS | `20261228-193638-221870-final-new3.log` |
| The main script holds | both size lines | PASS | `20261228-181331-218189-size-base.log`, `20261228-195309-222642-final-song-import.log` |
| Matches screenshot 02 | screenshot not found | UNPROVEN | none |
| CI Deep verify green | six checks need re-pins | FAIL | logs from 18:41 to 18:50 and `20261228-194320-222332-final-band-invite-sheet.log` |
| No deploy, no secret read | tool-call search | PASS | `stream-s*.jsonl` in the run folder |
