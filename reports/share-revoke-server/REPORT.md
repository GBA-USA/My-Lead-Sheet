## HANDOFF
GOAL: A sender can stop sharing a song or setlist sent to a friend. The server can tell a phone which saved links are live and list what the caller shares.
DECIDED: Opus high (hard gate: permissions, Worker data path). After share-owner-only.
REJECTED: a schema change (stop and ask); a share index table; recall of onward Public copies.
Ruled out: the phone's saved-link change (cook 5); the Shared by me screen (cook 6).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: worker/directory-inbox.ts:243-292; worker/room-chat.ts:85-111; worker/room-library.ts:360-403; worker/directory.ts:16; src/send-song.tsx:288-352; src/send-song-model.ts:45-58.
NEEDS TERRY: none
Decisions locked (planning grill): the sharing account can stop sharing at any time; no copying; a saved link goes away when the share stops.
Context budget: 200K

# share-revoke-server report

Branch `cook/share-revoke-server`, worktree `wt-mls-share-revoke-server`. Nothing pushed, deployed, or run against wrangler remote.
Two sessions: s0 built and committed the work; s1 (this session, after the context-budget handoff) ran the proofs, added
one test case, made the lint delta zero, and wrote this report.

## Commits (on top of 99920ad, origin/mls-int-20261113 merge base)

| Commit | What |
|---|---|
| 4cefac1 | Tests first: new `scripts/check-share-revoke-friend.ts` (13 cases) and the one `check:share-revoke-friend` line in package.json. |
| 87034fa | The code (files below). |
| 41e34a2 | Tests: one more case, "a phone that reconnects after a stop gets the stopped card". |
| ca1902c | Lint and Prettier for the two new files only (no behavior change). |
| (this) | reports/share-revoke-server/REPORT.md |

## What changed

- **`worker/shares.ts` (new)** `SHARE_ROUTES`, merged into `ROUTES` in `worker/directory.ts`:
  - `POST /api/chat/unsend-song { userId, shareId }`. `userId` is the friend the song went to. Only the card's author stops it.
    The friend in the DM gets `403 not-yours`. Anyone with no DM to the named user gets `404 not-found`. The message body
    becomes `{ stopped: true, shareId, title }`, which keeps the title and drops the chart. The room broadcasts it so open threads update.
  - `POST /api/chat/unsend-setlist { shareId }` (`sent_…`). Only the owner can call it. It removes the `setlist_sends` row in the owner's room and stops that
    code's Directory `codes` rows (`stopped_at = coalesce(stopped_at, now)`). A scanner gets `403 not-yours`. Anyone with no row gets `404 not-found`.
  - `POST /api/shares/live { ids }`, at most 200 ids of at most 64 chars. The answer is `{ live, gone, unknown }`:
    - The source of a copy is found from the caller's own share rows (lineage).
    - A copy-code copy stays live while the owner holds the setlist send.
    - A song from a friend stays live while the pair's DM holds the sender's card and it is not stopped.
    - `unknown` covers ids the caller does not hold and failed source rooms, so a phone never drops a copy because of an error and a stranger learns nothing.
  - `POST /api/shares/mine` answers `{ band, friends, codes, skipped }`. It covers band shares, live friend sends and live copy codes, from 100 rooms at most. A room that fails is skipped and counted.
  - Every route uses `signedIn` (`401`), checks the id's type, length and pattern (`400 bad-request`), and binds its SQL. A repeat call answers ok.
- `worker/room-chat.ts`:
  - New `unsendSong`, `liveSongCards`, `sentSongCards` and the `StoppedSong` marker.
  - `messages()` also returns stopped song cards at or before `after`, so a phone that reconnects swaps in the stopped card.
- `worker/room-library.ts`: `bandLibrary.sharedBy`, plus `selfCopies.sourcesOf`/`liveSends`/`sends`/`stopSend`.
- `worker/room.ts`: RPC wrappers; `chatUnsendSong` broadcasts.
- `worker/directory-inbox.ts`: `dmRoomOf` and `dmRoomsOf` are now exported.
- `src/send-song-model.ts` (`stoppedSongIn`), `src/send-song.tsx`: a stopped card shows the title and "No longer shared". It has no button and no chart, and looks the same for both people.
- No schema change, no new table, no new library.

## Deviations and notes

- **worker/index.ts (not an owned file):** I added the one word `shares` to `DIRECTORY_PATH`. Without it every `/api/shares/*`
  call 404s before reaching the Directory. This is a one-line change and the only file outside the owned list.
  Proof (M7, d0a57f8): with `shares` taken back out, `q: [mut-M7-index] exit=1`. 5 cases fail with `{"error":"not-found"}` on
  `/api/shares/live` and `/api/shares/mine`: signed-out, 5,000-char id, live names the stopped id, mine lists…, and the setlist-code case. With it restored, `q: [head-green] exit=0`.
- **poteto-mode:** the Skill tool refused `pstack:poteto-mode` (`disable-model-invocation`, user-invoke only) in both
  sessions, so I worked the brief directly.
- **Tests first:** commit 4cefac1 ran red before any code: 12 FAIL by name, only "no page errors" ok, exit=1
  (`tool-logs/20261209-185121-484-red.log`). The 14th case (reconnect) came after the code; mutation M6 proves it is red without the code.
- **lint:** package.json has no `lint` script. I ran `lint:report`, which ends `lint: 5 errors, 2 warnings; format: 9 files differ`.
  The branch delta is zero. ESLint on each changed file at base and at HEAD gives the same counts:
  `src/send-song.tsx` 3e/2w both, `worker/directory-inbox.ts` 2e/0w both, every other file 0/0. Those lines all
  come from 15e41c4c (Nov 16). The 9 files that differ from Prettier also differ at base. The two new files are lint- and Prettier-clean.
- **Onward sends:** since fix pass 2, a send of a stopped copy is refused, by its id or by its chart (`410 share-stopped`).
  Onward Public copies made before the stop are not recalled (brief REJECTED). The friend's self-room share rows and `song_copies` stay for lineage, and a Private chart still fails closed.
- No EDGE-CASES.md row was briefed. If one is wanted, it would read: "Sender stops a song card while the friend's phone is
  offline. On reconnect `chat/open` with `after` returns the stopped marker under the same seq, so the card the phone held turns into No longer shared."
- Hit-target lesson: the stopped card has no tappable control (the case asserts 0 buttons/links), so there is no 44 px target to measure.
- Stale-UI lesson: two-screen cases cover it. "the friend's open thread shows No longer shared without a reload" uses a
  `__sameScreen` marker, and "the sender's own card reads No longer shared too" covers the author's side.

## Proofs (q exit lines; logs in runs/My-Lead-Sheet_share-revoke-server_20261209-184508/tool-logs)

Final head ca1902c (code + tests):
- `q: [build-final] exit=0` and `q: [tsc-final] exit=0`.
- `check:share-revoke-friend`, 3 runs, 14 ok each: `q: [final-green1] exit=0`, `q: [final-green2] exit=0`, `q: [final-green3] exit=0`.
  Earlier runs at 87034fa: green1/green2/green3 all exit=0 (13 cases).
- Briefed checks: `q: [final-send-song] exit=0`, `q: [final-chat-songs] exit=0`, `q: [final-sql-audit] exit=0`.
- Lesson checks: `q: [final-mirror] exit=0`, `q: [final-setlist-builder] exit=0`.
- Also: `q: [final-one-copy] exit=0`, `q: [final-portable] exit=0`, `q: [final-setlist-code] exit=0`, `q: [final-chat] exit=0`.
- Screens: `cooks/reports/share-revoke-server/shots/stopped-card-{360,390,768,1024,1280}-{light,dark}.png`.

Mutations at ca1902c (`cooks/reports/share-revoke-server/mutate.mjs`, output `mutate-out.txt`). Each one edits one line,
runs the check through q, then restores the file with `git checkout`. The tree was clean afterwards. 6 of 6 went red:

| Id | Mutation | Red cases |
|---|---|---|
| M1 | room-chat `unsendSong` drops `AND author = ?` | friend and stranger cannot unsend; a raw request with a 5,000-char id gets 400; the sender's own card reads No longer shared too |
| M2 | marker keeps the whole card body (chart) | stopped card holds no chart; reconnect case; old build case; both screen cases; the screens case |
| M3 | shares/live marks every asked id live | live names the stopped id; only the code's owner stops a setlist code… |
| M4 | shares/mine returns no band items | mine lists band, friend and code shares |
| M5 | room-library `stopSend` skips the owner check | friend and stranger cannot unsend; only the code's owner stops a setlist code… |
| M6 | room-chat `messages()` drops the stopped-card query | a phone that reconnects after a stop gets the stopped card |

`git diff --stat origin/mls-int-20261113...HEAD`: the 10 brief-owned files, worker/index.ts (the deviation above), and this report.

## Fix pass 1 (self-check VERDICT FAIL: P1, P2, P2)

Two sessions: s0 wrote the red cases and the fix and handed off at its context budget, and s1 ran the proofs and wrote
this section. Logs are in `runs/My-Lead-Sheet_mlsb-ux-share-revoke-server-self-fix1_20261209-193314/tool-logs`.

| Commit | What |
|---|---|
| 39986bd | `export` on `cardTitle` only, so the check can call it (no behavior change). |
| 64af843 | Tests first: 3 new cases in `scripts/check-share-revoke-friend.ts`. `sendSong` takes `updateOf` and `headers`, and a `listen` socket helper was added. |
| 154988e | The fix (worker/room-chat.ts, worker/room.ts). |
| d3539c6 | Prettier on the check script only (no behavior change). |

Findings and what changed:
- **P1, card title (data-shape).** `cardTitle` reads the card's song through `storedSong` (room-library.ts), ChordPro
  text first, then the old object, the same order as the phone's `songFromSent`. The old code read `song.title` first.
- **P2, update chain (state-machine).** `unsendSong` loads this author's song cards in the DM, and `updateChain` follows
  each card's `updateOf` both ways from the named share id. Every card in the chain that is not already stopped becomes
  a `StoppedSong` marker. It returns `{ message, stopped }`, and `Room.chatUnsendSong` sends each stopped card to every
  reader's socket through a new `toReaders`, which `broadcast` now uses too. A second call stops nothing and answers
  the same.
- **P2, ChordPro coverage (data-shape).** New case: a card sent with `X-Song-Shape: chordpro` is stored as ChordPro,
  listed in `mine` under its title, and stopped under that title. Proven by mutation M8.
- **P3 reconnect LIMIT, taken.** The stopped-card query on reconnect returns only the newest `MAX_THREAD_PAGE` stopped
  cards, oldest first.
- **P3 `StoppedSong` declared twice, rejected and measured.** `import type { StoppedSong } from "../src/send-song-model"`
  gave `q: [tsc-worker] exit=2` (log 20261209-193855-565-tsc-worker.log), because it pulls DOM-typed phone files
  (src/scroll-timing.ts, src/learn-result.ts) into `tsc -p worker`. The worker type stays, with a comment saying why.
- **P3 setlist Add 404 wording and P3 worker/index.ts `shares`:** not taken. The first is cook 5/6 scope and the second
  is for CoS, as the findings say.
- Prettier: the check script was clean at ca1902c and at the merge base, so it was formatted again. worker/room-chat.ts
  and worker/room.ts already failed `prettier --check` at the merge base and were left as they are, so the fix diff
  stays readable and the lint:report count does not change.
- Not weakened: no existing case was removed, skipped, loosened or re-timed. The case at the old :417 (Sam's send with
  no X-Song-Shape) stays as it was.

Proofs:
- Red at 64af843 (tests only): `q: [red-head] exit=1`, 15 ok and 2 FAIL, log 20261209-193742-1620-red-head.log:
  `FAIL the stopped title reads either card shape the way the phone does: the Worker's card title for ChordPro text
  beside an old title is the one the phone shows` and `FAIL stopping any card of an update chain stops every card in it:
  stopping the original stops card 2, title only`. The ChordPro case passes there, as a coverage case should.
- Green at d3539c6: `q: [green] exit=0`, 17 ok and 0 FAIL, log 20261209-194113-802-green.log.
- `q: [tsc-worker] exit=0`, `q: [tsc-app] exit=0`, `q: [eslint] exit=0` (the 3 changed files).
- Lesson checks at 31fd9b4: `q: [check-mirror] exit=0`, `q: [check-setlist-builder] exit=0`.
- Briefed checks at 31fd9b4: `q: [check-send-song] exit=0`, `q: [check-chat-songs] exit=0`, `q: [check-sql-audit] exit=0`,
  `q: [check-one-copy] exit=0`.
- Mutations at 31fd9b4 (`cooks/reports/share-revoke-server/mutate.mjs M8 M9 M10`, output `mutate-fix1-out.txt` and
  `mutate-fix1-M8-out.txt`). The first M8 (`false ? song.chordpro :`) failed `tsc -p worker` (exit=2, TS2345) before any
  case ran, so it proved nothing. It was replaced with a type-safe one that has the same meaning. The worker tree was
  clean after each run. 3 of 3 went red:

| Id | Mutation | Red cases |
|---|---|---|
| M8 | `cardTitle` reads the old object even when the card has ChordPro text | the stopped title reads either card shape…; a ChordPro card from the current app is listed and stopped under its title |
| M9 | `updateChain` does not follow `updateOf` (`chain.add(next)` becomes `void next`) | stopping any card of an update chain stops every card in it ("stopping the original stops card 2") |
| M10 | `chatUnsendSong` sends only the named card to the sockets | stopping any card of an update chain… ("Mike's open thread is sent every card stopping the original stopped") |

## Fix pass 2 (laptop verify VERDICT FAIL at de72b46: five P2)

Three sessions (two context-budget handoffs). Logs are in
`runs/My-Lead-Sheet_mlsb-ux-share-revoke-server-fix_20261209-202142/tool-logs`.

| Commit | What |
|---|---|
| eba2646, 4ab8e01 | Tests first: 5 new or changed cases in `scripts/check-share-revoke-friend.ts`, plus 1440 px in the width case. No product change. |
| f51a1c7 | The fix (worker/shares.ts, room-library.ts, directory-inbox.ts, room-chat.ts, room.ts; src/send-song-model.ts, send-song.tsx, setlist-code.tsx). |

Red at 4ab8e01 (de72b46 plus tests only): `q: [red-head] exit=1`, 16 ok and 5 FAIL, log 20261209-202921-1045-red-head.log.
Green at f51a1c7: `q: [green] exit=0`, 21 ok and 0 FAIL, log 20261209-203434-165-green.log.

The five items:
- **P2 stale-ui, setlist card after a stopped copy code: FIXED in f51a1c7.** Add on a stopped code now answers
  `410 code-stopped`, which the phone shows as CODE_REFUSED ("This code was stopped..."), not `404 not-found`.
  `unsend-setlist` also marks the owner's DM setlist cards stopped (`chatStopSetlist`, the same marker `unsendSong`
  writes) and sends them to open phones, and `SetlistCard` reads "No longer shared" with no chart and no button for both
  people. Proof: "only the code's owner stops a setlist code, and a stopped code gives nothing more" (red line 13:
  `Mike's card no longer opens the charts, and says the code was stopped`) and the phone case "a stopped copy code's
  setlist card reads No longer shared in the open thread" (red line 69: timed out). Both ok in green. That case's old
  `[404,"not-found"]` became `[410,"code-stopped"]`. This is the contract change the finding asked for, not a loosening:
  the case asserts more than before (the marker text on both cards, and the marker on reconnect).
  The fan-out covers the owner's 100 newest DMs (`MAX_ROOMS`, `allSettled`). A card past that cap keeps its text, but Add
  still gets 410 and the kind message.
- **P2 state-machine, a stopped copy sent on: FIXED in f51a1c7.** `guardContent` is the one gate every send passes
  (DM send-song, my-setlist copy code, band share and edit). It now asks `copyStates`, the same rule `/api/shares/live`
  answers with, and refuses a gone copy with `410 share-stopped`, by its copy id or by its chart. Proof: "a stopped copy
  cannot be sent on, by its copy id or by its chart" (red line 23: `Mike sends Ann the stopped Lantern Hill by its chart`).
  It checks all four paths, and also that Ann holds no live copy and that a live copy still sends (control). A source
  room that can't be asked (`unknown`) does not block a send, so a slow room never refuses an honest share.
- **P2 data-shape, an update chain listed N times on mine: FIXED in f51a1c7.** `sentSongCards` gives one entry per
  `updateChain`: the latest card's `shareId`, title, sentAt and sharedAs, plus `shareIds` (every card, oldest first).
  Proof: "an update chain is one entry on mine, named by its latest card" (red line 33).
- **P2 layout-width, no 1440 px: FIXED in 4ab8e01 (coverage).** The width case is now "the stopped card fits at 360,
  390, 768, 1024, 1280 and 1440 px in light and dark". It passed at the red head too, since no product bug was behind it.
  ok in green.
- **P2 other, ask() and skipped untested: FIXED in f51a1c7.** `ask` and a new `mineReply` are exported pure functions,
  and the check bundles worker/shares.ts and calls them. A rejected source room leaves its ids `unknown` (never `gone`),
  and a rejected room or codes lookup is counted in `skipped`. Proof: "a source room that fails leaves its ids unknown,
  and mine counts it skipped" (red line 62: `shares.ask is not a function`). No API path makes a Room RPC fail in a
  real Worker, so this is tested at the unit.

Other checks at f51a1c7: `q: [build] exit=0`, `q: [tsc-worker] exit=0`, `q: [setlist-code] exit=0`,
`q: [send-song] exit=0`, `q: [share-revoke] exit=0` (guardContent changed).
Lesson checks: `q: [metronome-icon] exit=0`, `q: [setlist-builder] exit=0`.
Not weakened: no case was removed, skipped or re-timed. The one changed expectation is the 404→410 above.

Not fixed (nits, not in the failing list):
- P3: an update whose `updateOf` names a stopped card is accepted. This is the stop UI's job (cook 6), which must clear `rememberSent`.
- P3: reconnect resends up to `MAX_THREAD_PAGE` stopped cards. Kept from fix pass 1.
- P3: the `SHARE_ID` regex is copied from worker/directory-inbox.ts. Left as it is, since moving it is a refactor outside the five items.
- P3: `mine` items per room are not capped, the same as the band library listing.
- P3 PRE-EXISTING: CLAUDE.md calls a my-setlist minter obsolete, but worker/codes.ts mints it. This is for CoS (CLAUDE.md disagrees with the code).
- P3 PRE-EXISTING: the stale VERIFY.md verdict.
- `src/band-library.tsx` `LIBRARY_MESSAGES` has no `share-stopped` words, so a band share of a stopped copy shows the
  generic message there. band-library.tsx is outside this PR's files. Follow-up: one line.
  FIXED in the deep fix (f0f4e37), in `src/bands-sheet.tsx` `MESSAGES`, not in LIBRARY_MESSAGES. See below.

## Deep fix (laptop verify FAIL at 312806e: three P2)

Commits: 62244bf (cases only, red at 312806e), f0f4e37 (the fix), fe050a8 (EC-120 row and an added `textRight`
width assertion), 82d1ba6 (dropped `textRight`; a mistake), 4410cfb (reverts 82d1ba6, so `textRight` stays as a
check-only strengthening), cf6e2e8 and the paperwork commit after 4410cfb. Logs are in
runs/My-Lead-Sheet_mlsb-ux-share-revoke-server-fix-deep_20261209-210835/tool-logs.

1. P2 state-machine, `worker/room-library.ts` guardContent: FIXED in f0f4e37.
   `lineageAllows` now returns every held chain that allows the chart, in row order. That is the named chain alone
   for a send by copy id, and `[]` for an original or built-in chart. `guardContent` makes one `copyStates` call for
   the candidates the caller owns that have a source. It returns the first chain that is not `gone` and refuses
   `410 share-stopped` only when every candidate is gone. Band-held chains answer `unknown` and never block.
   Case: "a chart held through a stopped and a live Public share goes on, in either order, until both stop". Lake
   (Terry's copy first) and Pier (Ann's first) are both sent on by chart with 200 after Terry stops. After Ann stops
   too, both refuse with 410 share-stopped. That covers both orders and the transition to refused.
   Red at 312806e: `q: [red-at-head] exit=1` (20261209-211021-1629-red-at-head.log line 15, Terry first, `[410,"share-stopped"]`).
   Green at f0f4e37: `q: [green2] exit=0` (20261209-211721-781-green2.log line 15 ok, 23 ok and 0 FAIL).
2. P2 other, the band screen's words for `share-stopped`: FIXED in f0f4e37, in `src/bands-sheet.tsx` `MESSAGES`
   (`"share-stopped": SETLIST_CODE_MESSAGES["share-stopped"]`, the same borrow as `not-in-band`). The words still
   live once, in `SEND_MESSAGES`.
   WHY NOT LIBRARY_MESSAGES, as the finding suggested: band-library -> setlist-code -> send-song -> band-library is
   an import cycle. With SEND_MESSAGES reading LIBRARY_MESSAGES, the phone crashed at module init:
   `Cannot read properties of undefined (reading 'share-stopped')` (20261209-211439-121-green.log line 16). That edit
   was reverted before f0f4e37.
   Band Share song and Share setlist (which calls share-song for each song) both report errors through bands-sheet
   `run` -> `failed` -> `message(caught)`, so both get the words.
   Case: "the band screen says why a stopped share can't go into the band". It asserts that
   `message(ApiError("share-stopped", 410))` equals `SEND_MESSAGES["share-stopped"]` and is not the generic retry.
   Red at 312806e (red-at-head line 19). Green at f0f4e37 (green2 line 16).
3. P2 layout-width, the stopped setlist card had no width pass: FIXED in 62244bf (check only). The width case now also
   measures a stopped copy code's setlist card named "Porchlight" x 6 (60 characters with no break, the server's
   limit) at 360, 390, 768, 1024, 1280 and 1440 px in light and dark. It checks that the card sits inside the screen,
   the name stays inside the card, "No longer shared" shows and the card has no button.
   This case was GREEN at 312806e. The layout already fit, so this was a coverage gap, not a layout bug.
   Proof that the case can fail: with `.chat-bubble` `overflow-wrap: anywhere` set to `normal` (one line of
   src/chat.css), `q: [width-mutant3] exit=1` (20261209-212616-1719-width-mutant3.log line 28: "the stopped
   60-character setlist card sits inside the screen at 360 px day", right 414 > view 360). src/chat.css was reverted.
   The `textRight` assertion (fe050a8, kept by 4410cfb) measures where the name's text ends with a Range. On
   width-mutant3 the measurement logged by the failing assertion (line 809, "sits inside the screen") shows
   titleRight 402 <= card right 414, so the title-box test would pass, while textRight is 501.5, 87 px past the card.
   That run stopped at line 809, so `textRight` (line 811) has not fired by itself in any run. It is the only
   assertion that compares where the name's text ends against the card.

Checks after the fix (each through q, one at a time):
- `q: [green2] exit=0` check:share-revoke-friend at f0f4e37. The final check (4410cfb) equals fe050a8's content
  (f0f4e37 plus `textRight`; `git diff fe050a8 4410cfb -- scripts/` is empty), green in
  `q: [share-revoke-friend] exit=0` (20261209-212229-1485-share-revoke-friend.log).
  The first green run (211439) also timed out once waiting for the phone's service worker. That did not happen in the
  next 3 runs (green2, width-mutant2, share-revoke-friend 212229).
- `q: [band-library] exit=0`, `q: [band-song-dupes] exit=0` (guardContent drives band share-song).
- `q: [chat-songs] exit=0`, `q: [codes] exit=0`.

Lesson proofs:
- metronome-icon: `q: [metronome] exit=0` (20261209-212954-1897-metronome.log).
- setlist-builder: `q: [setlist-builder] exit=0` (20261209-213501-2082-setlist-builder.log).
- weakened-check: no case or assertion was removed, skipped, loosened or re-timed. 82d1ba6 removed `textRight`,
  and 4410cfb reverts it. In `git diff 312806e 4410cfb -- scripts/check-share-revoke-friend.ts` the only `-` lines
  are the old Lantern Hill width block, which moved into a loop over two cards. Its four assertions (inside the
  screen, no sideways scroll, "No longer shared" shows, no button) are all still there with the same tests, at
  check lines 809, 812, 813 and 814. Lines 810 and 811 are new.
- paperwork: EC-120 row in EDGE-CASES-row.md ("Deep fix row"). FIX-PROOF.txt is one deep-fix block (CLASS=state-machine). The
  runner keeps the last CHECK/CLASS/WHY line it reads, so a trailing second block would have set the round's class.
- state-machine: the two-lineage case runs both orders (stopped copy first, live copy first) and the transition
  after the second stop (go on -> refused).
- cap-after-build: the cases (62244bf) and the fix (f0f4e37) were committed before the proof runs and this paperwork.

## Evidence (proofs: check:share-revoke-friend)

| Objective | One proof | Result |
|---|---|---|
| author only | "friend and stranger cannot unsend" | ok in final-green1..3; red under M1 and M5 |
| chart gone | "stopped card holds no chart" | ok in final-green1..3; red under M2 |
| live answer | "live names the stopped id" | ok in final-green1..3; red under M3 |
| my shares | "mine lists band, friend and code shares" | ok in final-green1..3; red under M4 |
| fix 1 P1: title as the phone reads it | "the stopped title reads either card shape the way the phone does" | FAIL at 64af843 (red-head); ok at d3539c6 (green); red under M8 |
| fix 1 P2: whole update chain stops | "stopping any card of an update chain stops every card in it" | FAIL at 64af843 (red-head); ok at d3539c6 (green); red under M9 and M10 |
| fix 1 P2: ChordPro card covered | "a ChordPro card from the current app is listed and stopped under its title" | ok at d3539c6 (green); red under M8 |
| fix 2 P2: stopped copy code, setlist card | "only the code's owner stops a setlist code..." and "a stopped copy code's setlist card reads No longer shared in the open thread" | FAIL at 4ab8e01 (red-head); ok at f51a1c7 (green) |
| fix 2 P2: no send-on after a stop | "a stopped copy cannot be sent on, by its copy id or by its chart" | FAIL at 4ab8e01 (red-head); ok at f51a1c7 (green) |
| fix 2 P2: chain is one entry on mine | "an update chain is one entry on mine, named by its latest card" | FAIL at 4ab8e01 (red-head); ok at f51a1c7 (green) |
| fix 2 P2: 1440 px | "the stopped card fits at 360, 390, 768, 1024, 1280 and 1440 px in light and dark" | ok at 4ab8e01 and f51a1c7 (coverage) |
| fix 2 P2: failed source stays unknown | "a source room that fails leaves its ids unknown, and mine counts it skipped" | FAIL at 4ab8e01 (red-head); ok at f51a1c7 (green) |
| deep P2: a chart held through two lineages | "a chart held through a stopped and a live Public share goes on, in either order, until both stop" | FAIL at 312806e (red-at-head); ok at f0f4e37 (green2) |
| deep P2: band screen words for share-stopped | "the band screen says why a stopped share can't go into the band" | FAIL at 312806e (red-at-head); ok at f0f4e37 (green2) |
| deep P2: stopped 60-character setlist card width | "the stopped card fits at 360, 390, 768, 1024, 1280 and 1440 px in light and dark" | ok at 312806e and f0f4e37 (coverage); ok at fe050a8 content (= 4410cfb); red under width-mutant3 |
