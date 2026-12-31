# C8: starter songs swap

The goal: existing accounts keep their 15 songs, edits, ids, setlists and settings, backed up to the server without the player
doing anything. New accounts get Brian's three starter songs once.

**Both hold.** The ten checks that still expected the old behavior are re-pinned to the new rule, and the checks nobody had run are run.
The finish round of Dec 31, 2026 also found and fixed one product bug: an old tab holding the same edit of a shipped song was added
as a second copy. The results are in the table at the end.

- Branch `cook/starter-songs-swap`, base `86dc49e6`. Nothing was pushed, merged or deployed.
- C8 merges alone and last, after key-control-findable and live-chord-mode-switch.
- The finish round merged `39a531d9`, changed `src/storage.ts` (`takeInOldLibrary`, helper `sameItem`) and re-pinned checks. No screen changed.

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

## Bug fixed in the finish round

An open tab on an older build can save a song under the old library key, and this build takes it in. This build keeps a print on an
edited shipped song and the older build drops it. The two stored values were compared whole, print included, so the same edit looked
different and was added as a second copy. Now only the song or setlist itself is compared, and a different edit is still kept as its own.

The failing case went in first (`60df8d00`), then the fix (`2503ebae`). The song half of that first case also had a mistake in the test
itself, corrected together with the fix. So I proved the case again: with the fix taken out in a scratch copy it fails by name, and with
the fix it passes. FIX-PROOF.txt has both runs.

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

## The 17 old expectations, all RE-PINNED

Line numbers are the ones in the first report. "Existing phone" means a phone that holds the 15 songs and 2 setlists.

- RE-PINNED check:storage:114, 115. A first visit holds exactly the three starters, and an existing phone exactly its 15 with ids and setlists.
- RE-PINNED check:storage:122, 123, 159, 160, 163, 169. The app no longer refills songs from its bundle. Damaged text is set aside.
- RE-PINNED check:storage:134. It starts from an existing phone.
- RE-PINNED check:backup:142. Its phones and its page start with the 15. A new case checks that a new account backs up exactly the three.
- RE-PINNED check:account-library:205. The first own id on a new phone is past the starters, and the starters stay as they are.
- RE-PINNED check:account-library:232. All 500 seeds still run, from an existing phone. A print that no longer matches is not compared.
  The older build refuses to delete a shipped song or setlist, so those steps are skipped there and have a case of their own.
- RE-PINNED check:account-library:534. The 15 songs and 2 setlists reach a second phone, with no starter songs.
- RE-PINNED check:library-consistency:108. The 35 songs that a library with no prints used to lose now all show.
- RE-PINNED check:library-consistency:116, 123, 219, 251, 264, 279, 443. Existing phones hold the 15, new ones the three.
- RE-PINNED check:my-songs-per-account:235, 253, 295, 365, 389, 595. The same, and the second account on the phone gets only the three.
- RE-PINNED check:seed-and-labels:238. An update leaves an existing phone's stored text alone.
- RE-PINNED check:seed-and-labels:328. It opens song 9 on an existing phone. A new case opens the three starters in Chrome as a new account.
- RE-PINNED check:move-songs:325, 332, 417, 440, 477, 884, 891, 900, 901, 930. Existing phones list the 15. New cases cover a new phone.
- RE-PINNED check:move-songs:671. The loop runs 500 new phones and 500 existing ones, and checks that no old song is lost or listed twice.
- RE-PINNED check:bar:329, 343, 356, 366. The 15 go back on the phone after the check clears its storage.
- RE-PINNED check:learned:247. The same.
- RE-PINNED check:hold-my-songs:355. An existing player can edit and delete a song the app shipped.

The proposed change for check:backup was reviewed against the rule and applied. The browser page needed the 15 before its reload too.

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
| finish round: the ten checks above | a new account gets the 15 | a new account gets exactly the three, an existing one keeps exactly its 15 |
| scripts/check-new-song.ts | a shipped song can't be edited, deleted or counted as the player's own | it can. A friend's copy still can't, on a song page and on a live setlist |
| scripts/check-song-import.ts, B6 | no Replace for a shipped song | Replace is offered. A friend's copy still gets none |
| scripts/check-hold-setlists.ts, scripts/check-setlist-builder.ts B11 | a shipped setlist has no Delete | it has Delete, like any own setlist |
| scripts/check-import-setlist.ts | shipped setlists are not listed as Mine | exactly the 2 are, and once deleted only Create shows. The 600-run loop counts them like any own setlist, band links included |
| scripts/check-chordpro-phone.ts P3, P12 | removing an edit brings the shipped song back | the song goes and the other 14 stay |
| scripts/check-chordpro-phone.ts P6 | a phone with no stored library opens with the shipped songs | the check starts from an existing phone |
| scripts/check-backup-periodic-pull.ts | every phone holds the shipped songs, and the mock server always answers empty counts | the phone starts with the 15, and the mock counts rows as the Worker does |
| scripts/check-delete-account-wipe.ts | every new account lists the shipped songs | the first one on an existing phone lists those nobody edited, each later one exactly the three. The 500 seeds run on an existing and on a new phone |
| scripts/check-stage.ts, scripts/check-live-bar-slim.ts | the shipped setlist is there after storage is cleared | the check puts the 15 songs and 2 setlists back first |
| scripts/check-tabs-session-end.ts | an account made through the API lists the shipped songs | it lists none until the check adds one |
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
- A phone that pulls a song row it can't read drops it, then sends a delete for it. `src/backup.ts` is the same as on base `86dc49e6`,
  so this was there before. I read it in the code and did not run it on base.
- `builtInNote` in `src/setlist-builder.tsx` can no longer show, because no setlist counts as built in now. That file is outside the owned files.
- The old marker word is still in about 100 files from other cooks that came with integration. They are outside the owned files.
- `README.md:5` still says a first visit copies data/library.json. It is outside the owned files.

