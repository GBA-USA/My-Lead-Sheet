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

RESULT: GREEN
