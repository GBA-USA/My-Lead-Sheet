## HANDOFF
GOAL: A half-second hold on a My Songs row opens a menu: Add to setlist, Share to band, Send to a friend, Edit, Stop sharing (when shared), Delete. A friend's saved link shows Add to setlist and Remove link only.
DECIDED: Opus high (off Neon, Terry card t1623s7558). Client-only. Brian Dec 8 (m_mxeo4wzz66f9ff8db4 idea 4). After hold-band-songs-rows and key-menu-back-to-default. Reuse src/setlist-picker.tsx and the band share question from hold-band-songs-rows. A band song row in My Songs (library-lists.tsx:181-184) gets the Band Songs menu.
REJECTED: a change to the row tap; Edit or Delete on a saved link; a second picker.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE (8f233d3, Dec 11; re-read at your start head): src/library-lists.tsx:122 SongList, rows :182 (band), :186 (own); src/send-song.tsx:268 useSendSong; src/storage.ts:782 removeOwnSong, :853 removeSavedLinks; src/band-library.tsx:103 ShareQuestion.
NEEDS TERRY: none
Ruled out: edits to src/hooks.ts, src/hold-menu.tsx, src/setlist-picker.tsx or src/storage.ts; a server change.
Decisions locked (planning grill): only the owner edits or deletes; shared is read-only; no copying.
Context budget: 200K
Changes: adds the shared hold menu on My Songs rows; band-library.tsx exports ShareQuestion, the Band Songs hold menu and shareSongWithBand; the song editor's delete hint (song-editor.tsx:775) gets the Delete words; row tap, routes and selectors unchanged.

# REPORT: hold-my-songs-rows

Branch cook/hold-my-songs-rows, start head d992d80 (= origin/mls-int-20261113). Not pushed. Two sessions: s0 wrote the red
cases and most of the menu (stopped at the 200K context budget, HANDOFF-s0.md in the run folder); s1 finished, proved and
wrote this report. Laptop (Windows) cook: CHROME = Edge, every check run through `q`, no full `npm run verify`.

Logs: L/ = C:\Users\order\cooks\runs\My-Lead-Sheet_hold-my-songs-rows_20261212-224014\tool-logs

## Commits
- f2d09fa check:hold-my-songs: new cases (commit 1, red by name)
- d14ba1d wip: context-budget handoff (s0's band-library.tsx and library-lists.tsx; built and proven in s1)
- 5f58ab3 My Songs hold menu: wire App, note style, Delete words; check fixes
- 924e5e8 My Songs hold menu: no new lint findings; Prettier on the new check
- (this paperwork commit)

## What changed
- src/library-lists.tsx: SongList takes `{ songs, userId, onEdit?, onSend?, onImport? }` ("+ Add a song" is `onEdit("new")`
  while signed in). Own rows are `SongRow`: the same `<a class="song-row">` and href, so a tap opens the song as before; a
  hold, the menu key or a right-click opens `SongMenu` (src/hold-menu.tsx `useHoldMenu`/`HoldMenu`, unchanged). The menu:
  Add to setlist (src/setlist-picker.tsx, unchanged), Share to band (a band picker from share-sync.ts `loadBands`, then
  band-library's `ShareQuestion`, then `shareSongWithBand` through `read()`, one shareId per open), Send to a friend
  (send-song.tsx `useSendSong().onSend`), Edit and Delete (own songs only, `madeHere`), Stop sharing (only while a band
  holds it). A friend's saved link: Add to setlist and Remove link only (`removeSavedLinks`). Band song rows found by search
  are `HeldBandRow` with the exported Band Songs menu. Band rows are read only when a menu opens, so My Songs stays
  offline-first. A `role="status"` note under the chips says what a menu did.
- src/band-library.tsx: exports `ShareQuestion`, `BandSongMenu` and `shareSongWithBand`, which BandLibraryTab's share now
  calls too.
- src/App.tsx: line 398 only: `onAdd={...}` becomes `onEdit={setEditing} onSend={sendSong.onSend}`. Line 398 is 336
  characters (limit 372), and the file is 459 lines, the same as at the start head.
- src/song-row.css: `.song-list-note` (theme token `--text-dim`) and `.song-list-note:empty`.
- src/song-editor.tsx:775: the delete hint is now "It leaves My Songs and your setlists.", the menu's Delete words. The old
  second sentence ("Bands and friends you shared it with keep their copies.") was wrong for bands, because share-sync
  unshares a deleted song's band rows. No check read those words (grep of scripts/ and src/ found only that line).
- scripts/check-hold-my-songs.ts (new) and its package.json line.

## Changes to the new check after commit 1 (my own file; no existing check edited)
- "song-row.css uses theme tokens only" failed at base on `white-space` (the regex read "white" as a colour). The word
  match now skips hyphenated names: `(?<![-\w])(?:white|black)(?![-\w])`. It still catches a real `white`/`black` colour.
- The outside tap in "a tap still opens the song..." now lands on the page title (`.shell-title`), as check:hold-setlists
  does. `spot.top - 120` could land on another song row, and the press outside a hold menu reaches what is under it.
- `tidy()` taps Back on an open band song and clears the search before it waits for rows. The search stays across pages,
  and a search that matches nothing lists no rows.
- `openSongs()` and the search-box wait name what the page showed when they time out.
- Prettier on the whole file (new file).
Case names and count are unchanged (17 cases, plus the static one at the start of the run).

## Rule flips (existing checks)
None. Every existing check ran as it is (check, line, before, after: no rows).
The checks map's one MAY-RE-PIN site, the song-editor.tsx:775 hint words: `grep -rn "keep their copies\|It leaves My Songs"`
over scripts/check-song-paste.ts, check-lyric-edit.ts and check-new-song.ts finds nothing. check:new-song reads only the
dialog title ("Delete Kitchen Floor (live)?", check-new-song.ts:821, :1076), which is unchanged, and it exits 0 at 924e5e8.

## Tests the reviewer will expect, and the case that proves each (check:hold-my-songs, ok in final1-3 at 924e5e8)
| Brief test | Case |
|---|---|
| Happy: hold, Add to setlist: the song is in the picked setlist | "hold, Add to setlist: the song is in the picked setlist" |
| Happy: hold, Delete, confirm: gone from the list and an open setlist, no reload | "hold, Delete, confirm: gone from the list and an open setlist, no reload" |
| A saved link shows two items only | "saved link has Add to setlist and Remove link" (MENU.link, deepEqual) |
| Cancel keeps the song | "Delete asks first; Cancel keeps the song"; the link's Remove also asserts "Cancel keeps the link in My Songs" (:293) |
| A 20 px drag opens nothing | "swipe opens nothing" (sideways and downward 20 px touch swipes :407, a 20 px mouse drag :415-419) |
| Lifting after a hold does not open the song | "lifting after a hold does not open the song" |
| Signed out shows no Send | "signed out shows no Send, Share or Stop sharing; built-in songs show no Edit or Delete" |
| Offline, no answer (within() at READ_TIMEOUT_MS) or refused Share: plain words, Try again, no double send | "Share offline, with no answer or refused: plain words, Try again, no double send" (waits READ_TIMEOUT_MS + 1.5 s, :505; the check's 15_000 = src/within.ts:4) |
| Same for Stop sharing | "Stop sharing offline, with no answer or refused: plain words, Try again, still shared; then it lands" (:539) |
| Same for Send | "Send to a friend opens the send sheet; offline it says so with Try again" |
| Screens: 360/390, 768/1024, 1280 px; light/dark; touch/mouse; 44 px hit boxes | "screens: 360-1280 px, light and dark, touch and mouse: 44 px rows, 48 px choices, menu on screen" |
| A band song row in My Songs gets the Band Songs menu (HANDOFF DECIDED) | "a band song found by search gets the Band Songs menu" |
| A tap still opens the song (row tap unchanged) | "a tap still opens the song; the menu key and a right-click open the menu; Escape closes it, focus back on the row" |

## Lint (goal condition 2)
package.json has no `lint` script, only `lint:report` (scripts/lint-report.mjs:1-3: "watch-only ... always exits 0").
`lint:report` at 5f58ab3: "lint: 20 errors, 19 warnings; format: 7 files differ"; nearly all of it is in the base copies
of the files. Per file, ESLint (errors/warnings) and Prettier, from git blobs (LF), base d992d80 against head 924e5e8:

| File | ESLint base | ESLint head | Prettier base | Prettier head |
|---|---|---|---|---|
| src/App.tsx | 8/5 | 8/5 | differ | differ |
| src/band-library.tsx | 4/7 | 4/7 | differ | differ |
| src/library-lists.tsx | 2/1 | 2/1 | differ | differ |
| src/song-editor.tsx | 5/3 | 5/3 | differ | differ |
| scripts/check-hold-my-songs.ts | (new) | 0/0 | (new) | ok |
| src/song-row.css | - | - | ok | ok |
| package.json | - | - | differ | differ |

The branch adds no findings. Reformatting the base files to clear the rest would break the brief (App.tsx: handler props
on line 398 only; song-editor.tsx: one line; package.json: one line).

## Notes
- The Skill tool refused pstack:poteto-mode (disable-model-invocation: user-invoke-only). I worked the brief directly.
- EDGE-CASES: a ready-to-paste row is in reports/hold-my-songs-rows/EDGE-CASES-row.md (EC-154; the highest id claimed on
  Dec 12 was EC-153). I cannot write cooks/EDGE-CASES.md from inside the path jail.
- Menus by song, as the check pins them (scripts/check-hold-my-songs.ts `MENU`): signed out, an own song gets Add to
  setlist, Edit and Delete, and a built-in song gets Add to setlist only. Signed in, a built-in song gets Add to setlist,
  Share to band and Send to a friend (never Edit or Delete). An own song adds Edit and Delete, plus Stop sharing while a
  band holds it. A saved link gets Add to setlist and Remove link. A band song from search gets the Band Songs menu (Open,
  Share in chat, Add to a setlist).
- Windows only: the working copies carry CRLF, so `prettier --check` on a working file always says "differ". The table
  above reads git blobs.

## QUESTIONS
None. No REPIN-NEEDED.

## Proof runs (q exit lines; L/ is the run folder's tool-logs)
- Red, commit 1 tree: `q: [red-hold-my-songs] exit=1`, 15 FAIL (L/20261212-225050-226663-red-hold-my-songs.log), incl.
  "FAIL hold opens the song menu" and "FAIL saved link has Add to setlist and Remove link". "swipe opens nothing" was ok
  at base, as expected: nothing opened at all.
- Green at 5f58ab3: `q: [green1|green2|green3-hold-my-songs] exit=0`, 17 ok, 0 FAIL each (L/20261212-230200-227036-green1-hold-my-songs.log, L/20261212-230400-227105-green2-hold-my-songs.log, L/20261212-230602-227159-green3-hold-my-songs.log).
- Green at 924e5e8 (final code): `q: [final-build] exit=0` (L/20261212-233253-228170-final-build.log); `q: [final1|final2|final3-hold-my-songs] exit=0`, 17 ok, 0 FAIL each (L/20261212-233302-228202-final1-hold-my-songs.log, L/20261212-233502-228255-final2-hold-my-songs.log, L/20261212-233704-228299-final3-hold-my-songs.log).
- Regressions, one at a time: all 17 RUN-LOCAL checks exit 0 (list-rows, shared-setlists, metronome-start, band-library,
  saved-links, send-song, new-song, account-library, shared-by-me, edit-cleanup, chord-edit, lyric-edit, gig-corners,
  save-on-exit, settings-panel, song-start, song-text-size; L/20261212-2308*..2331*-reg-*.log). The three that started
  before 924e5e8 were rerun on it. The other 14 (band-library onward, first log 23:12:33) ran on 924e5e8's content: the
  last edit came before the tsc run at 23:12:13, the commit landed at 23:12:26, and the tree has been clean since. Reruns: `q: [final-list-rows] exit=0`, `q: [final-shared-setlists] exit=0`,
  `q: [final-metronome-start] exit=0` (L/20261212-233906-228343-final-list-rows.log, L/20261212-233921-228373-final-shared-setlists.log, L/20261212-234002-228406-final-metronome-start.log).
  check:edit-cleanup R3 is CI-only. By hand: App.tsx line 398 = 336 characters (<= 372), App.tsx = 459 lines (start 459).
- WATCH list and check:chords at 75fea68 (code = 924e5e8), one at a time, all exit 0: `q: [watch-song-search] exit=0`,
  `[watch-song-import] exit=0`, `[watch-song-start] exit=0`, `[watch-setlist-builder] exit=0`, `[watch-theme-river-chip] exit=0`,
  `[watch-unsaved-edit-guard] exit=0`, `[watch-ux-chat-rooms] exit=0`, `[watch-chordpro-phone] exit=0`, `[watch-band-library] exit=0`,
  `[watch-chords] exit=0` (L/20261212-2345*..2350*-watch-*.log). CLAUDE.md top rule 1 requires check:chords for layout changes.
- Owned files: `git diff --name-only origin/mls-int-20261113...HEAD` lists only the brief's owned files and reports/hold-my-songs-rows/.
  numstat: package.json 1+/0-, src/App.tsx 1+/1-, src/song-editor.tsx 1+/1-.
- Not run: the full `npm run verify` (laptop rule in CLAUDE.md: CI Deep verify on Linux is the gate).

## Evidence
| Objective | One proof | Result |
|---|---|---|
| hold opens menu | check:hold-my-songs "hold opens the song menu" | ok in final1-3 at 924e5e8 (FAIL in the red run) |
| scroll safe | "swipe opens nothing" | ok in final1-3 at 924e5e8 |
| link limited | "saved link has Add to setlist and Remove link" | ok in final1-3 at 924e5e8 (FAIL in the red run) |
| no regressions | check:list-rows, check:shared-setlists, check:metronome-start exit 0 | exit 0 at 924e5e8 (final-list-rows, final-shared-setlists, final-metronome-start); the other 14 RUN-LOCAL checks exit 0 too |
