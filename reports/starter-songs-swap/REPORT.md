# C8: starter songs swap

The goal: existing accounts keep their 15 songs, edits, ids, setlists and settings, backed up to the server without the player
doing anything. New accounts get Brian's three starter songs once.

**Both hold. The whole `check:starter-library` passes, 31 of 31 cases, and 10 of its 21 phone cases fail when the migration is
taken out.** Ten existing checks still expect the old behavior and need a re-pin before Deep verify can be green. They are listed
under REPIN-NEEDED. I did not edit them.

- Branch `cook/starter-songs-swap`, base `86dc49e6`. Nothing was pushed, merged or deployed.
- C8 merges alone and last, after key-control-findable and live-chord-mode-switch.
- This session changed no app code. It added one case to `scripts/check-starter-library.ts` and wrote these three files.

## What changes for players

- A new account gets Amazing Grace, House of the Rising Sun and Oh! Susanna as songs of its own, once. A deleted one stays deleted.
- An existing phone keeps its 15 songs and 2 setlists. Its stored library is not rewritten when the app opens.
- On an existing account's first sync on the new build, the 15 songs and 2 setlists become the account's own. The next sync backs
  them up. That is within 60 seconds, or when the page hides or shows.
- The old charts are out of the build, and the main script went from 869135 to 813560 bytes.

## How signing in merges songs

- Each old song and setlist an account takes gets the print `"taken!"`. The print travels in the backup row, so the account's other
  phones know it happened. An old song is dropped from a phone only when the backup names its id and the account took the songs before.
- A signed-out phone with untouched starters that signs in to an existing account shows that account's songs only. Edited starters, and
  starters in a setlist the player made, wait for Move them.
- A new account that signs in on an existing signed-out phone still has three songs. The phone's 15 wait for Move them.
- A new account made on an existing signed-out phone keeps the 15 and gets no starters.

## Cut off before the backup

Between the first sync and the next one, the 15 are marked as the account's but are only on the phone. No case covered that gap, so I
added one: "existing account, cut off before the 15 are backed up". It drops the connection and reloads, signs out and in, and loses the
reply to the first and to the second sync. Every song, setlist and setting is still there afterwards, and the backup holds each once. It
passed without a code fix, and it fails without the migration.

## Saved failures, read one by one

No failure showed a lost song, a doubled song or a missing backup. Where an old expectation stopped a check early, I ran the rest
in a scratch copy whose phones already hold the 15.

| Check | What I found | How I know |
|---|---|---|
| move-songs, seed 20261337 | The check reads `songs[0]` of an empty list and crashes. The app is right: an existing account on a new phone has no built-in songs. | Scratch copy: 500 new phones and 500 phones holding the 15, all pass. It also asserts that each old song is backed up or waiting on the phone, and that none is listed twice. `131356-324642-scratch-move-loop-2.log` |
| storage | Ten cases expect the app to refill songs from its bundle. The rest pass. | Scratch copy, past the crash. `130951-324244-scratch-storage.log` |
| backup | Its phones start empty, so an old song it edits is not there. | Scratch copy, browser part included: the whole check passes. `134559-327280-scratch-backup.log` |
| account-library | `:205` and `:534` expect a new phone to have no starters. The 500 seeds compare stored text with an older build. `lastSongId` starts at 16, not 4, an old setlist can now be deleted, and an edited old song keeps its print until an account takes it. All three are intended. | Scratch copy: only the 500 seeds case stays red. With the first two differences allowed for, seed 1 stops at its first edit of an old song, where the songs and setlists are the same and only the print differs. The later steps and seeds have not run. `134607-327314-scratch-account-library-3.log` |
| library-consistency, my-songs-per-account | The lists differ only by the 15 and the three starters. No own song is missing. | Saved diffs, read |
| seed-and-labels | It expects the bundle to refresh old text, and opens song 9 on an empty phone. | Saved log, read |
| bar, learned | They clear storage, then open an old song. | Saved log and the check's `openSong`, read |
| hold-my-songs | It expects no Edit or Delete on an old song. Those songs are now the player's. | Saved log, read |
| learn | Not C8. L5.1 and L1.2 fail the same way on base `86dc49e6`. Both say "pending". | Base and branch run side by side: the same 163 lines. Both were stopped at a 20-minute limit before the end. `131931-324879-learn-head.log`, `131931-324880-learn-base.log` |

## REPIN-NEEDED

- REPIN-NEEDED check:storage:114, 115 a first visit now holds three starters, not the 15.
- REPIN-NEEDED check:storage:122, 123, 159, 160, 163, 169 the app no longer refills missing or damaged songs from its bundle. Damaged text is set aside and the backup brings the songs back.
- REPIN-NEEDED check:storage:134 crashes on song 10, which an empty phone no longer has.
- REPIN-NEEDED check:backup:142 crashes on an old song. Its phones need to start with the 15, and so does the page before `:545`.
- REPIN-NEEDED check:account-library:205 the first own id on a new phone is past 100003, because the starters are 100001 to 100003.
- REPIN-NEEDED check:account-library:232 compares stored text with a build that kept `lastSongId` at the seed's highest id, refused to delete a built-in setlist, and kept no print on an edited old song.
- REPIN-NEEDED check:account-library:534 phone A was read signed out, with three starters its account was never given.
- REPIN-NEEDED check:library-consistency:108 pinned 35 songs being lost from a library with no prints. They now show.
- REPIN-NEEDED check:library-consistency:116, 123, 219, 251, 264, 279, 443 expect the 15 on a new phone.
- REPIN-NEEDED check:my-songs-per-account:235, 253, 295, 365, 389, 595 expect the 15 on a new phone.
- REPIN-NEEDED check:seed-and-labels:238 expects the bundle to rewrite `exportedFor` in an old stored library.
- REPIN-NEEDED check:seed-and-labels:328 opens song 9 on an empty phone.
- REPIN-NEEDED check:move-songs:325, 332, 417, 440, 477, 884, 891, 900, 901, 930 expect the 15 on a new phone. `:337` fails only because `:325` stopped the case before it.
- REPIN-NEEDED check:move-songs:671 reads `songs[0]` of an empty list.
- REPIN-NEEDED check:bar:329, 343, 356, 366 open songs 5 and 10 after `localStorage.clear()`.
- REPIN-NEEDED check:learned:247 opens an old song after `localStorage.clear()`.
- REPIN-NEEDED check:hold-my-songs:355 expects no Edit or Delete on an old song.

A tested change for check:backup is in `%TEMP%\sls-s3-out\check-backup-proposal.patch`.

These checks were not run in any session, and some may start from an empty phone too: delete-account-wipe, new-song, guest-no-account,
session-end, tabs-session-end, backup-periodic-pull, signin-wall, metronome-icon, look-ahead, band-chart-room, stage, p4-pins, song-import,
my-songs-az, import-setlist, shared-setlists, search, song-search, send-song, ux-passkey-msg-fix, backup-on-hide, edit-cleanup,
live-bar-slim, setlist-song-length, leader-drawer, gig-corners, links and band-dead-ends. The runs of hold-setlists, chordpro-phone,
setlist-builder and file-urls were cut off or their results were not read.

## Rule flips

Each line read `data/library.json` or expected it in the app.

| File | Was | Now |
|---|---|---|
| scripts/check-library.mjs | reads data/library.json | reads scripts/fixtures/seed-15.json |
| scripts/check-seed-fixture.ts | the fixture equals data/library.json byte for byte | the fixture's blob id and first-launch text hash are pinned, and a phone without the helper gets the starters |
| scripts/check-build-once.ts:429 | data/library.json is a build key | data/starter-songs.json is |
| scripts/check-security-headers.ts:151 | asks for /data/library.json | asks for /privacy.html |
| scripts/check-song-import.ts:1406 | fetches the old file from the app | reads the fixture |
| scripts/check-add-songs-az.ts | empties data/library.json for a phone with no songs | uses an account that has none |
| scripts/check-seed-and-labels.ts, `seed names` | the built JS holds the old songs | no built JS holds them |
| scripts/app-page.ts | swaps the bundled file for the fixture | turns the fixture into an existing phone's stored text |
| docs/STARTER-SONGS.md, scripts/check-starter-songs.ts | the app does not read the starter file | it does |
| build-cache.ts, check-library-consistency.ts, check-my-songs-per-account.ts, check-original-key-button.ts | a comment or message names the old file | names the fixture |

## Known limits

- An existing account that signs in on a new phone before any old phone has synced on the new build does not see the 15 until one does.
  They were never on the server.
- A phone still on the old build that edits an old song offline, then syncs after the change, makes a "· from" copy. That is the old
  build's rule. Nothing is lost.
- After sign-out the 15 are hidden, like any song the account owns.
- An account that used a shared phone and left nothing marked on it gets no copy of the 15 there. A second account does not get back the
  original of an old song that another account edited there.
- An old song whose stored text is damaged on a phone with no account is not refilled. The text is set aside on the phone.
- `README.md:5` still says a first visit copies data/library.json. It is outside the owned files.

## Self-check

One pass over the C8 diff in src/account.tsx, worker/room-library.ts and vite.config.ts, and the takeover code in src/storage.ts, found
nothing to fix. I did not open the screenshots again. No visual code changed, so the 40 images stand, and an earlier session looked at two of them.

Two browsers were open at once for a short time, because check:privacy starts one and I ran it beside the mutation.

Left behind in the temp folder: scratch worktrees `sls-repin` and `sls-learn-base`. In both, `node_modules` is a junction to this
worktree's real one. Remove the junction with `cmd /c rmdir` before you remove either worktree.

## HANDOFF

- State: done, apart from the re-pins above and the preview play-through.
- Next: re-pin the ten checks, run the ones not yet run, then CI Deep verify on Linux.
- NEEDS TERRY: none.
- pstack: poteto-mode, its session-pickup playbook, the Claude Code adapter, and the leaves prove-it-works and
  test-behavior-not-implementation. Read in part: unslop and technical-writing.

Logs are in `C:\Users\guard\cooks\runs\my-lead-sheet_starter-songs-swap_20261230-130453\tool-logs`.

### EVIDENCE

| Objective | Proof | Result | Log |
|---|---|---|---|
| Existing libraries preserved and backed up, new accounts get three songs | whole check:starter-library, 31 of 31 | PASS | starter-songs-swap.log |
| Migration test detects a missing migration | one mutation run, 10 of 21 phone cases fail | PASS | FIX-PROOF.txt, 20261230-132958-325878-mutation.log |
| Old charts leave the bundle, main script does not grow | npm run build exit 0, 813560 bytes, 869135 before, no old title in dist | PASS | build.log |
| Privacy | check:privacy exit 0 | PASS | related.log |
| Seed fixture | check:seed-fixture exit 0 | PASS | related.log |
| Starter songs | check:starter-songs exit 0 | PASS | related.log |
| Storage | check:storage exit 1, old expectations only | FAIL, REPIN-NEEDED | related.log |
| Portable and one-copy | both exit 0 | PASS | gates.log |
| Types | tsc --noEmit exit 0 | PASS | 20261230-133502-326456-tsc.log |
| Screens | 40 images at 360, 390, 768, 1024 and 1280 px, light and dark, plus the layout case in check:starter-library | PASS | reports/starter-songs-swap/*.png, starter-songs-swap.log |
| Preview play-through | Chief of Staff, later | UNPROVEN | none |
