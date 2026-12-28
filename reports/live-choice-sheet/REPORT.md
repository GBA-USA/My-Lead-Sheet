## HANDOFF
GOAL: Live on a band setlist opens one sheet with Play Solo and Go Live with Band. Go Live shows a Who's playing tonight picker and starts a synced session led by the starter.
DECIDED: Play Solo is the old solo route and sends nothing. Go Live calls `POST /api/bands/gig/go-live`, then goes in through `begin`. Only the starter is ticked, and locked. The sheet loads lazily. `requestLive` in `src/gig-live.tsx` is the one function for start and join.
REJECTED: Gigs in the band menu. Ticking every member by default. A sheet on a friend's setlist.
Ruled out: worker files, `src/App.tsx`, `src/band-page.tsx`, `src/stage-bar.tsx`. None of them changed.
Changes: one lazy sheet, two call sites, five re-pinned checks, one new check.
STATE: done and committed on `cook/live-choice-sheet`, base `a6a10f71`. Not pushed, not deployed. CI Deep verify has not run.
NEXT: push and let CI Deep verify run. `live-join-banner` builds on `requestLive`.

## Result

A player who taps Live on a band setlist now chooses. Play Solo opens song 1 as before, with no request. Go Live with Band
lists the band with only the player ticked, and Go Live starts one session they lead. If the setlist is already live, the
sheet offers Join Live to a player on the lineup, and Ask to join to anyone else. A friend's setlist still goes to song 1.

| File | What changed |
|---|---|
| `src/live-choice.tsx`, `src/live-choice.css` | New. The sheet. |
| `src/live-choice-model.ts` | New. The sheet's steps as one reducer. |
| `src/shared-setlists.ts` | Live on a band row and in the view opens the sheet. `LiveNote` stands in while its code loads or if it cannot. |
| `src/band-setlist-view.tsx` | Live calls `onLive`. |
| `src/gig-live.tsx` | `requestLive`. Its own copy of today's date gave way to `todayOf`. |
| `scripts/check-live-choice.ts` | New, 15 cases. |
| Five checks | One more tap, Play Solo. Log below. |
| `package.json` | One line. |

## Read this before merging

1. **`band-setlist-view.tsx` changed beyond line 207.** The brief gave this cook line 207 only. Line 207 cannot open the
   sheet without the `onLive` prop, its type and one import, so those changed too.
2. **The main script has 0.11 KB left.** It is 272.089 KB gzipped, against 272.076 on the base and a cap of 272.2. The next
   cook that adds to the main script will likely hit the cap.
3. **The already-live step has a third button, Start a new session.** The brief did not ask for it. A session left idle for
   8 hours still lists as live until a new start ends it, so without the button the setlist would be stuck. The server
   refuses it while the session is going, and the sheet says so.
4. **After Ask to join, the sheet does not watch for the answer.** Join gig shows on the strip at the next 30 s poll.
5. **If the phone is in another session, `requestLive` leaves it first.** No case covers that path.

## Decisions

- `requestLive` calls `begin(gig, null, false)`. `starting` is false because `gig/go-live` already wrote the live state. With
  true, a failed download would leave a Hold to start button that does nothing.
- Opening the sheet sends nothing. The members and the band's gigs are read after Go Live with Band is tapped.
- A retry of the same lineup keeps its `gigId`. A changed lineup gets a new one, and the server still allows one session per
  setlist.
- From a row's hold menu, focus returns to the row, because the menu's Live button is gone by then.

## Re-pin log

Each check gained one step after its Live tap: wait for Play Solo in the dialog, then tap it. No assert was removed or changed.

| Check | Where |
|---|---|
| `scripts/check-band-page-setlists.ts` | the band Live case |
| `scripts/check-shared-setlists.ts` | S2 and S3 |
| `scripts/check-ux-band-page.ts` | the Live tap |
| `scripts/check-hold-setlists.ts` | the Live tap |
| `scripts/check-ux-layout-fix.ts` | the Live tap |

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_live-choice-sheet_20261228-033239\tool-logs\`, named by label.

| Item | Proof | Result |
|---|---|---|
| Solo and friend setlists untouched, cases 1 and 8 | `solo-no-request`, `friend-setlist-unchanged` | green in `head-row1`, `head-row2`, `head-row3` |
| Leader picks the lineup, cases 2 and 3 | `go-live-starts and only-ticked`, `picker-model` | green in the same three runs |
| One session, never trapped, cases 4 to 7 | `retry-one-session`, `retry-changed-lineup`, `already-live` (two), `idle-session`, `offline`, `escape`, `sheet-not-loaded` | green in the same three runs |
| Account switch, case 9 | `account-switch` | green in the same three runs |
| Caps held | `size-final`, `last-song-import` | 272.089 KB of 272.2. `src/App.tsx` has 424 lines, the same as the base |
| All screens | `shots/picking-*.png`, ten shots. `shots/all-20.png` also has the choice step | 360, 390, 768, 1024 and 1280 px, day and stage. Looked at, and `screens` measures them |
| Fails on the base | `bites-final` | 13 of 15 cases red |
| 14 one-edit mutants | `bites-final` and the last `bites` log before it | each turns its own case red |

| Command | Exit | Label |
|---|---|---|
| `npm run check:live-choice` at `584a5f53`, 3 in a row | 0, 0, 0 | `head-row1` to `head-row3` |
| `check:band-page-setlists`, `check:shared-setlists`, `check:ux-band-page`, `check:hold-setlists`, `check:ux-layout-fix` | 0 each | `pin-*` |
| `check:stage`, `check:metronome-start`, `check:a11y-basics` | 0 each | `req-*` |
| `check:song-import`, `check:styles-text`, `check:p4-pins`, `check:one-copy` at `584a5f53` | 0 each | `last-*` |
| Extra: `check:gig-corners`, `check:band-chart-room`, `check:metronome-icon` | 0 each | `near-*` |
| Extra: `check:mirror`, `check:gig-end-first-open`, `check:live-session-server`, `check:phone-layout`, `check:privacy`, `check:setlist-song-length` | 0 each | `near-*`, `req-setlist-song-length` |
| `check:leader-drawer` | 1, then 0 | `near-leader-drawer`, `alone-leader-drawer` |
| `tsc --noEmit -p .` | 0 | `tsc-final` |

- The `pin-*` and `req-*` runs used the source committed as `430e49c4`. Since then `src` changed by one line of padding in `live-choice.css`.
- `check:leader-drawer` first failed beside `check:mirror`, with `no frame came for 1377 ms`. It passed on the one rerun,
  alone. I read the first failure as load.
- The checks ran on Windows with Edge and a path shim. The full `npm run verify` was not run, as CLAUDE.md says for laptops.
- ESLint is clean on the new files, the new check and `shared-setlists.ts` (`lint-final`). `gig-live.tsx` with
  `band-setlist-view.tsx` has the base's 7 errors, and 16 warnings against the base's 15.

To rerun the bites: `node reports/live-choice-sheet/bites.mjs a6a10f71`.

## pstack skills

- Followed: `poteto-mode`, the Claude Code adapter and the Session pickup playbook.
- `principle-prove-it-works` led to opening the 360 px shot at full size. That found a two-line name pressed against the row
  rules, now fixed.
- `principle-test-behavior-not-implementation` led to `sheet-not-loaded`, because no case covered Play Solo in `LiveNote`, and
  breaking it would have gone unseen.
- `unslop` and `technical-writing` shaped this report.
- Skipped: delegated writing and a separate reviewer. This session has no Agent tool, so only the writer has reviewed the
  change.
