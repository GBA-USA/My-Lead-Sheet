# A revoked guest in the band chat hears the band's words

## HANDOFF
- GOAL: a guest whose pass the band revokes while the band chat is open sees "This pass was ended by the band", lands on Messages and stops reconnecting.
- DECIDED: PR #377's one fix round, on cook/setlist-guest-leader from c7682f39 (base mls-int-20261113 at 0fdf84f3). Model: claude-opus-5-6. One cause, one server fix in `worker/room-guest.ts` `guestIn`.
- REJECTED: another CI rerun, a wider wait, a retry, any change to an existing assertion, a change in the phone's code.
- DONE MEANS: cause and fix committed, 20 full check:guest runs with 0 failures, the four related checks green.
- SOURCE: Deep verify 53204950839 attempts 1 and 3, and 53142763309.
- NEEDS TERRY: none.
- Ruled out: pushes, merges, deploys, package.json, workflows, new libraries, the full npm run verify.
- Changes: none to buttons, routes, selectors or screens. A chat call from a guest with no live pass now gets `410 pass-revoked` or `410 pass-ended`, where it got `403 guest`.
- Commits: 619ea8df (failing cases), f0b3f2e6 (guest names in those cases), e13e8530 (fix).

### EVIDENCE
| Objective | Proof | Result | Log path |
|---|---|---|---|
| Reproduce | 20 full runs on c7682f39: 2 failed (runs 6 and 11), both on this subtest | PASS | tool-logs/guest-before/summary.json |
| Root cause and fix | new cases red at 619ea8df, green at e13e8530, 3 broken fixes red | PASS | reports/setlist-guest-revoke-fix/FIX-PROOF.txt |
| Fix holds | 20 full runs on a7599c35: 0 failed, 0 subtest failures | PASS | tool-logs/guest-after/summary.json |
| Related checks and set end | setlist-guest-phone (with P8 to P8i), live-guests, setlist-guest, band-setlist-manage: exit 0 | PASS | tool-logs/related-summary.json |
| Neighbouring refusals | check:guest-identity exit 0 | PASS | tool-logs/*-guest-identity.log |
| CI Deep verify on Linux | runs after the finisher pushes | UNPROVEN | none |

## What was wrong
The room named a revoke only when the phone asked about a gig. When it asked about the band chat, `guestIn` fell through to the generic `guest`, which the phone shows as "This pass has ended."

The phone reads the chat once when it opens and again when the room's socket says hello. If a read reaches the room after the revoke, two messages race to the phone: the read's answer (`guest`) and the socket's close (`pass-revoked`). The phone acts on the first one and stops. When the answer won, the guest landed on Messages with the wrong reason. The phone had stopped reconnecting either way: the `roomSockets: 1` in the CI log counts every socket the page ever opened.

The gig view hid this fault. After its chat shuts, it asks `gig/open`, which does name the revoke. The chat's own link has no such second question.

PR #377 did not cause it. Its diff (`src/live-guests.tsx`, `src/setlist-code.tsx`, `src/live-session-menu.tsx` and two checks) is not on this path, and neither are the set-over words from #378 and #380.

## The fix
With no live pass left, the band chat refuses with the end of the newest pass that opened it. A guest who still holds another live pass hears `guest` as before. So does a guest whose passes never opened the chat, which includes everyone who scanned a setlist code, so "The set is over" is untouched.

## Tests added to check:guest
- The API says `pass-revoked` for a read and a post once no pass is live, and `guest` while another pass stands or when no pass ever opened the chat.
- A first pass revoked and a second one run out gives `pass-ended`.
- In the browser, the room's hello and close are held, so the chat's answer always arrives first. The guest must be on Messages with the band's words and 0 open sockets.

Three broken versions of the fix each turn the API cases red. FIX-PROOF.txt lists them.

## Rule flips
None. No existing assertion or wait changed.

## Notes
- Short server-only runs in a scratch worktree overlapped baseline runs 1 and 2. They used no browser. Both runs passed, and the two failures were in runs 6 and 11.
- The band's setlists have the same gap: `/api/bands/library` still answers `403 guest` after a revoke. I left it, because `src/band-play.tsx` `NOT_YOURS` branches on `guest` and does not know `pass-revoked`, and that file is outside this brief.
- This worktree's node_modules was a link to an empty folder. I removed the link and ran `npm ci` here.
- The brief names reports/setlist-guest-revoke-fix/ and the runner's paperwork rule names reports/setlist-guest-leader/. The report and proof are in both. The leader-side report is kept whole below the copy in the second folder.
- CI Deep verify on Linux has not run on these commits.

## pstack skills loaded
poteto-mode with its bug-fix playbook. Read in part: principle-fix-root-causes, principle-laziness-protocol, principle-test-behavior-not-implementation, principle-prove-it-works, tdd and unslop. `/deslop` is a Cursor plugin and is not available here.

- principle-fix-root-causes: the word is fixed where the room chooses it, not where the phone shows it.
- principle-laziness-protocol: one expression in one function, and no phone change.
- principle-test-behavior-not-implementation: the cases read API answers and the guest's screen, never `guestIn` itself.

---

# Earlier report, kept as it was: Setlist code guests, the leader's side

## HANDOFF
- GOAL: In Live, whoever may end the set sees its guests, removes one and resets the setlist code, and the code sheet says guests can follow along.
- DECIDED: branch cook/setlist-guest-leader off origin/mls-int-20261113 at 9b41010d, after PR #375. The brief asked for a Sonnet writer. This run was on claude-opus-5-6. Calls POST /api/bands/gig/guests, /api/bands/gig/guests/remove and /api/bands/setlist-code/reset. The server decides who may.
- REJECTED: band invite or Invite sheet changes; guest joins over the Live socket; toasts over the lead sheet.
- DONE MEANS: check:live-guests L1 to L6 green 3 runs in a row, named checks green, this report opens with the HANDOFF and ends with the evidence table.
- SOURCE: guest-pass-20261231-PLAN.md sections 2, 4 and 7, with its ADDENDUM, which wins.
- NEEDS TERRY: none.
- Ruled out: worker/ edits, src/links/, src/gig-live.tsx, src/gig-live-model.ts, src/App.tsx, new packages, deploys, fixed sleeps, weakened checks, any guest cap or set-full screen, approval, per-setlist guest switches.
- Context budget: 200K
- Decisions locked: a scan is enough; 6 hours at most; no guest cap; guests follow the leader's key; the leader can remove guests; old printed codes admit guests; Reset stops new joins only.
- Changes: the ••• menu gains a Guests row; the code sheet's note changes and it gains Reset code; package.json adds check:live-guests.

## What changes for people
- The leader, the backup and band admins see "Guests · 12" in the ••• menu. It opens a list with each guest's name, whether they are connected, and Remove.
- The open list finds new guests by itself every 10 seconds.
- Remove asks nothing, then says "Removed. To keep them out, reset the code."
- Reset code asks once. It is in the Guests sheet and under the setlist's code. Guests already in stay.
- The code sheet now says "Bandmates open this setlist. Anyone else can follow along while you play it Live."
- With no signal the sheet says the list may be old and offers Retry.

## How it is built
- `src/live-guests.tsx` (new) has the row, the sheet and the list.
- `ResetCode` is in `src/setlist-code.tsx`. Both sheets use it.
- The leader and the admin the gig names get the row at once. Anyone else gets it only after the server answers their list request. A plain follower's menu sends one request, is refused, and shows nothing.
- The code sheet shows Reset code to an admin, or to someone the live set's guest list answers.
- A list asked for before a Remove is dropped, so it cannot bring the guest back.
- `src/band-setlist-view.tsx` was on the owned list and needed no change.

## Worth knowing
- A backup who opens ••• with no signal gets no Guests row until the server has answered once. `check:stage` pins the backup's menu with no server to Close alone.
- An admin who is not on the lineup and is not the gig's named admin has no ••• in Live. That was so before. They can reset from the code sheet.
- Escape and ✕ close the Guests sheet and the ••• menu together.

## Rule flips
- `scripts/check-join-links.ts:456`, the one string the brief names. Old: "Only members of The Low Tides can open this code." New: "Bandmates open this setlist. Anyone else can follow along while you play it Live." The assertion is as exact as before.

## Results
All on commit 4a1c349f, which has origin/mls-int-20261113 at 87f9bcf7 (PR #376) merged in. Later commits change only this folder.

- `check:live-guests` L1 to L6: green 3 rounds in a row, all six cases in each. Seeds 628527, 22157, 229113.
- Red before the code: L1 to L6 all failed first. Logs `20261231-214728-1365-live-guests-red-a.log` and `20261231-214729-1387-live-guests-red-b.log`.
- L1 uses 34 guests, then 520 made-up names, and prints its seed. Every one is listed and can be scrolled to.
- Named checks: build, `check:portable`, `check:live-session-menu`, `check:setlist-code`, `check:band-invite-sheet`, `check:sync-cook4a-room-clock` and `check:join-links` each ran once and exited 0.
- `check:one-copy` was red in this worktree and green in a clean tree at the same commit. The one FAIL was `worker/.wrangler/tmp/bundle-*/middleware-loader.entry.ts`, a generated, gitignored file that a local Worker run leaves behind. No code was changed for it.
- Live header: `check:key-control-findable` holds it to 116 px on phones after the merge. Those cases (`fit-360`, `fit-390`) passed, but the check as a whole is red. See REPIN-NEEDED below.
- Main script: 271.98 KB gzipped with this work, 271.33 KB without it. The `check:song-import` limit is 287.20 KB. I measured the size the way that check does, and did not run the rest of `check:song-import`.
- Screenshots: 30, retaken on 4a1c349f: the menu, the Guests sheet and the code sheet at 5 widths, dark (stage) and light (day). I looked at all 30 on contact sheets, and at a few full size. The code sheet pictures are scrolled to its buttons, so some do not show the note. L5 checks the note.

### REPIN-NEEDED: `check:key-control-findable` is red
This check is not on the brief's list. I ran it to measure the header after the merge. I changed nothing in it, and no sync code. What it needs is a look at the sync, not a looser check.

| Run | Code | Result |
|---|---|---|
| 1 | this branch, 4a1c349f | 3 failed: `steady`, `no-blank-line`, `drawer` |
| 2, the one rerun | this branch, 4a1c349f | 3 failed: `runs-on`, `steady`, `no-blank-line` |
| 3 | the base alone, 87f9bcf7 | 2 failed: `steady`, `no-blank-line` |

Every failure is the same: the member's phone does not show the leader's key change within 1 second. The base does it without this work, and the report for PR #376 records it too, with no cause found. So it was there before this branch. One run on the base is too few to say whether this branch makes it more or less frequent. `drawer` and `runs-on` each failed once here and passed on the base. I did not look for the cause. Linux CI will show whether it happens off this laptop.

### Bite proof
Each row breaks one thing in the code. The case must then fail. The last two rows were missed at first and were run again at 4a1c349f. The others ran at 085f5da3, and neither the product code they break nor their cases have changed since, except the new line in L2.

| Case | What was broken | Result |
|---|---|---|
| L1 | no count on the row | red |
| L1 | list cut at 30 guests | red |
| L2 | an older list applied after a Remove | red |
| L2 | no Retry | red |
| L2 | the words for a lost answer never go | red |
| L3 | reset with no question | red |
| L3 | the old code stays on screen | red |
| L4 | the row for everyone | red |
| L4 | Reset code for every member | red |
| L4 | names stay after a refusal | red |
| L5 | the old note | red |
| L6 | a small Remove button | red |
| L6 | long names cannot shrink | red |
| L1 | no refresh while the sheet is open | red on the rerun. The first run crashed in sign-in setup and showed nothing. |
| L2 | a refused Remove drops the row | red after a fix to the check. The next list put the row back before the check looked, so L2 now records whether the row was ever missing. |

### Not proved
- Scans with a real iPhone or Android phone: UNPROVEN.
- The removed guest's own phone showing that they were removed: UNPROVEN here. L2 checks the leader's list and the server's list. The guest's screen belongs to setlist-guest-phone.
- CI Deep verify on Linux has not run on this branch at the time of writing. The full `npm run verify` was not run on this laptop, as CLAUDE.md says.

## pstack skills loaded
poteto-mode with the feature and opening-a-pr playbooks, principle-prove-it-works, principle-test-behavior-not-implementation, principle-laziness-protocol, and part of unslop. `/deslop` and `control-ui` from cursor-team-kit are not installed here. The screens were checked through `check:live-guests` in headless Chrome.

## Evidence
Logs are in `cooks/runs/my-lead-sheet_setlist-guest-leader_20261231-214104/tool-logs/`.

| Objective | Proof | Result | Log path |
|---|---|---|---|
| Guests list, Remove, Reset | check:live-guests L1 to L6, 3 rounds in a row | PASS | tool-logs/live-guests.log |
| Readable at 360/390/768/1024/1280, light and dark | L6 and 30 screenshots | PASS | reports/setlist-guest-leader/*.png |
| Invite and Live sync untouched | named checks | PASS | tool-logs/gates.log |
| Live header still 2 rows and 116 px at 360 and 390 px | `fit-360` and `fit-390` in check:key-control-findable | PASS | tool-logs/gates.log |
| The leader's key change reaches the member within 1 s (not in the brief) | the rest of check:key-control-findable | FAIL, and FAIL on the base too | tool-logs/gates.log |
| Every case can fail | 15 broken versions, 15 red | PASS | tool-logs/*bite-a.log, *bite-b.log, *bite-two.log |
| Real iPhone and Android scans | none | UNPROVEN | none |

RESULT: GREEN
