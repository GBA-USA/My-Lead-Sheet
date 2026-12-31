# C8: starter songs swap

decisions: The old Worship Set and Biker church setlists do not reach a new phone, so nothing in the product changed. A new phone's
library is made with no setlists (`src/storage.ts:334`), and `check:starter-library` asserts "no setlist" for it. The three setlist
checks saw them because `appPage` sets up an existing player's phone unless told otherwise. They now run on a new player's phone,
where every one of their original setlist assertions passes unchanged. Existing players keep both setlists as their own, as locked.

The goal: existing accounts keep their 15 songs, edits, ids, setlists and settings, backed up to the server without the player
doing anything. New accounts get Brian's three starter songs once.

**Both hold.** The ten checks that still expected the old behavior are re-pinned to the new rule, and the checks nobody had run are run.
The finish round of Dec 31, 2026 also found and fixed one product bug: an old tab holding the same edit of a shipped song was added
as a second copy. All 42 listed checks have a result in the table at the end. 40 pass. `song-import` and `links` each fail one speed case
on this laptop, and the merged base without C8 fails the same case.

- Branch `cook/starter-songs-swap`, base `86dc49e6`. Nothing was pushed, merged or deployed.
- C8 merges alone and last, after key-control-findable and live-chord-mode-switch.
- The finish round merged `39a531d9`, changed `src/storage.ts` (`takeInOldLibrary`, helper `sameItem`) and re-pinned checks. No screen changed.

## What changes for players

- A new account gets Amazing Grace, House of the Rising Sun and Oh! Susanna as songs of its own, once. A deleted one stays deleted.
- An existing phone keeps its 15 songs and 2 setlists. Its stored library is not rewritten when the app opens.
- On an existing account's first sync on the new build, the 15 songs and 2 setlists become the account's own. The next sync backs
  them up. That is within 60 seconds, or when the page hides or shows.
- The old charts are out of the build, and the main script is 819082 bytes. It is 874553 on the merged base.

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
| scripts/check-signin-wall.ts | with the account setting off, a new phone reads as the base build does on every page | an existing phone does. A new phone lists exactly the three, and its other pages still read as the base does. Fresh phones there are now really empty: `appPage` used to put the 15 and an answer on them |
| scripts/check-band-song-open.ts, `never-in-my-songs` | Mona's room holds no song row and no line of the band's chart | it holds exactly her own 15 song rows, and only her own song 8 has the chart's words. A copy of the band's chart would be a 16th row |
| scripts/check-hold-band-songs.ts | a phone with no setlists lists the two shipped ones in the picker | an existing phone's two are both choices. A phone with none has none in the picker and reads "No setlists you can change yet. Make one under Setlists." |
| scripts/check-view-pill.ts V9 | a shipped song's More menu has Edit and Delete off, with a note | a friend's copy does. A shipped song is the player's own now |
| scripts/check-scroll-sync.ts, runtimes | a library saved before runtimes picks them up from the bundle | it keeps every song once and loads with no runtime. This is the locked rule that an existing library is not rewritten |
| scripts/check-scroll-sync.ts, seed update | the changed song values come from a changed bundle | they come from the phone's stored library. The assertions are the same |
| scripts/check-e2e-walks.ts, walk 1 | an account made through the API lists some songs, the shipped ones | it lists exactly the one song the check put in that account, once. Accounts made in the app get the three starters; `check:starter-library` proves that |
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

## What the last checks found

- No product bug beyond the one above. Every other failure was a check that still counted on the 15, or a mistake in a re-pin.
- `delete-account-wipe` once said Ana's scroll setting was left behind. It was Bea's, on the same song with the same value. Ana now sets
  a different song.
- `song-import` and `links` were each run on this branch and on the merged base, one at a time on an idle laptop. Each fails the same
  single speed case on both sides. `links` had also failed twice before that on this branch, at 5.6 s and 5.3 s.
- `library-consistency` first passed before the product fix, so it was run again on the final code.

Left in the temp folder: scratch worktrees `sls-repin` and `sls-learn-base` from the first run. In both, `node_modules` is a junction to this
worktree's real one. Remove the junction with `cmd /c rmdir` before you remove the worktree.

## HANDOFF of the finish round

- State: done. Everything is committed and nothing was pushed.
- Next: CI Deep verify on Linux, then the preview play-through. C8 merges alone and last.
- NEEDS TERRY: none.
- pstack: poteto-mode and the Claude Code adapter in every session. Session 1 also loaded the leaves prove-it-works and
  test-behavior-not-implementation.

Logs are in `C:\Users\guard\cooks\runs\my-lead-sheet_starter-songs-swap-repin-fix_20261231-085305\tool-logs`. The first run's are in
`C:\Users\guard\cooks\runs\my-lead-sheet_starter-songs-swap_20261230-130453\tool-logs`.

### EVIDENCE of the finish round

| Objective | Proof | Result | Log |
|---|---|---|---|
| Integration merged | `git merge-base --is-ancestor 39a531d9 HEAD`, exit 0 | PASS | 20261231-111640-356956-ancestor-final.log |
| No pending marker left | `git grep` for it over the files this branch changed finds none | PASS | 20261231-111641-356976-marker-final.log |
| Product fix: an old tab's same edit is not doubled | check:storage fails by name without the fix and passes with it | PASS | FIX-PROOF.txt section 2 |
| Migration test detects a missing migration | one mutation run, 10 of 21 phone cases fail | PASS | FIX-PROOF.txt section 1 |
| check:storage detects wrong, lost and doubled songs | mutants in FIX-PROOF.txt section 3 | PASS | FIX-PROOF.txt section 3 |
| Ten checks: storage | exit 0 | PASS | 20261231-092027-340223-storage-final.log |
| Ten checks: backup | exit 0 | PASS | 20261231-103720-352008-backup.log |
| Ten checks: account-library | exit 0 | PASS | 20261231-090902-338658-account-library.log |
| Ten checks: library-consistency | exit 0, 32 ok | PASS | 20261231-111510-356871-library-consistency-final.log |
| Ten checks: my-songs-per-account | exit 0 | PASS | 20261231-091219-339289-my-songs-per-account.log |
| Ten checks: seed-and-labels | exit 0 | PASS | 20261231-094727-343679-seed-and-labels.log |
| Ten checks: move-songs | exit 0, 19 ok | PASS | 20261231-104147-352675-move-songs.log |
| Ten checks: bar | exit 0 | PASS | 20261231-091341-339432-bar.log |
| Ten checks: learned | exit 0 | PASS | 20261231-091406-339502-learned.log |
| Ten checks: hold-my-songs | exit 0 | PASS | 20261231-091449-339578-hold-my-songs.log |
| Never run: delete-account-wipe | exit 0, 7 ok | PASS | 20261231-105246-354197-delete-account-wipe.log |
| Never run: new-song | exit 0, 35 ok | PASS | 20261231-094850-343967-new-song.log |
| Never run: guest-no-account | exit 0, 7 ok | PASS | 20261231-100937-347461-guest-no-account.log |
| Never run: session-end | exit 0 | PASS | 20261231-091940-340138-session-end.log |
| Never run: tabs-session-end | exit 0, 4 ok | PASS | 20261231-101218-348008-tabs-session-end.log |
| Never run: backup-periodic-pull | exit 0, 8 ok | PASS | 20261231-093644-341973-backup-periodic-pull.log |
| Never run: signin-wall | exit 0, 23 ok | PASS | 20261231-111057-356748-signin-wall-final.log |
| Never run: metronome-icon | exit 0, 32 ok | PASS | 20261231-092842-340936-metronome-icon.log |
| Never run: look-ahead | exit 0, 61 ok | PASS | 20261231-093547-341801-look-ahead.log |
| Never run: band-chart-room | exit 0, 93 ok | PASS | 20261231-093852-342350-band-chart-room.log |
| Never run: stage | exit 0, 189 ok | PASS | 20261231-103423-351531-stage.log |
| Never run: p4-pins | exit 0, 7 ok | PASS | 20261231-094136-342849-p4-pins.log |
| Never run: my-songs-az | exit 0, 13 ok | PASS | 20261231-101637-348637-my-songs-az.log |
| Never run: import-setlist | exit 0, 38 ok | PASS | 20261231-095747-345325-import-setlist.log |
| Never run: shared-setlists | exit 0, 14 ok | PASS | 20261231-101654-348701-shared-setlists.log |
| Never run: search | exit 0, 14 ok | PASS | 20261231-101815-348928-search.log |
| Never run: song-search | exit 0, 63 ok | PASS | 20261231-101852-349047-song-search.log |
| Never run: send-song | exit 0, 11 ok | PASS | 20261231-101953-349226-send-song.log |
| Never run: ux-passkey-msg-fix | exit 0, 32 ok | PASS | 20261231-102030-349343-ux-passkey-msg-fix.log |
| Never run: backup-on-hide | exit 0, 8 ok | PASS | 20261231-102059-349440-backup-on-hide.log |
| Never run: edit-cleanup | exit 0, 9 ok | PASS | 20261231-102129-349542-edit-cleanup.log |
| Never run: live-bar-slim | exit 0, 10 ok | PASS | 20261231-102149-349624-live-bar-slim.log |
| Never run: setlist-song-length | exit 0, 10 ok | PASS | 20261231-102218-349726-setlist-song-length.log |
| Never run: leader-drawer | exit 0, 242 ok | PASS | 20261231-102228-349788-leader-drawer.log |
| Never run: gig-corners | exit 0, 24 ok | PASS | 20261231-102338-349986-gig-corners.log |
| Never run: band-dead-ends | exit 0, 6 ok | PASS | 20261231-103134-351086-band-dead-ends.log |
| Never run: song-import | 60 ok, 1 FAIL: perf 2, 100 files took 15.8 s against 5 s. The merged base takes 20.0 s | FAIL | 20261231-110049-355786-idle-song-import.log, base 20261231-105906-355609-base-song-import.log |
| Never run: links | 23 ok, 1 FAIL: case 1, the Wi-Fi link opened in 7.7 s against 5 s. The merged base takes 5.3 s | FAIL | 20261231-110604-356283-idle-links.log, base 20261231-110207-355937-base-links.log |
| Cut off: hold-setlists | exit 0, 21 ok | PASS | 20261231-100242-345976-hold-setlists.log |
| Cut off: chordpro-phone | exit 0, 18 ok | PASS | 20261231-103639-351880-chordpro-phone.log |
| Cut off: setlist-builder | exit 0, 50 ok | PASS | 20261231-100512-346353-setlist-builder.log |
| Cut off: file-urls | exit 0 | PASS | 20261231-100627-346879-file-urls.log |
| New accounts get exactly three, existing ones keep 15 | check:starter-library, 31 ok | PASS | 20261231-103842-352222-starter-library.log |
| Seed fixture | exit 0, 15 ok | PASS | 20261231-110957-356611-seed-fixture-final.log |
| Starter songs, portable, check:data | each exit 0 | PASS | 20261231-092028-340228-starter-songs-final.log, 340231-portable-final.log, 340496-data-final.log |
| One copy | exit 0, 46 ok | PASS | 20261231-111052-356698-one-copy-final.log |
| Types | `tsc --noEmit -p .` exit 0 | PASS | 20261231-111140-356813-tsc-last.log |
| Privacy | exit 0 | PASS | 20261231-111556-356912-privacy-final.log |
| Old charts leave the bundle | main script 819082 bytes, 874553 on the merged base, no old title in the build | PASS | 20261231-105325-354314-bundle-size.log |
| learn L5.1 and L1.2 | fail on old base `86dc49e6` too, both say "pending" | FAIL | 131931-324879-learn-head.log, 131931-324880-learn-base.log in the first run's tool-logs |
| Screens | 40 images from the first run. No visual code changed since, so they were not taken again | PASS | Saved proof images kept outside the repo: /workspace/mls-cooks/sync-build-20261229/repin-c8-20261231/screens/ on the CoS box |
| Preview play-through | Chief of Staff, later | UNPROVEN | none |
| Full `npm run verify` | not allowed on this laptop. CI Deep verify on Linux is the gate | UNPROVEN | none |

## Deep verify fix (Dec 31, 2026)

Deep verify run 53000142331 on `1f2853c8` failed 24 checks, and 29 more in shard 2 never reported. The cause was test setup: the checks
opened one of the old 15 songs on what is now a new player's phone. Each now sets up an existing player's phone or its own songs.
No product file changed.

**Full suite on this laptop: 247 checks, 247 run, 245 passed, 2 failed, 0 not run.** It was run in parts, not as one `verify.sh` pass:
one browser and one Worker at a time, each check through `scripts/verify.sh` or `npm run`. Some checks ran before the last small edits.
Those edits touch only `check-screens.ts`, `check-chords.ts`, `check-headers.ts` and one new helper in `app-page.ts` that only the last two use.
Those three, `starter-library` and `seed-fixture` were run again on the final code.

- **The two failures are Windows fonts, not this branch.** `ux-metronome-sheet` and `ux-sheet-controls-save` fail only their first-chord x pins,
  112.00 against 109.59 and 124.00 against 121.59. `39a531d9`, the integration head before C8, fails the same cases with the same numbers here.
  Whether they pass on Linux is for CI to show.
- `ci-deep` failed once because Windows checks out `pages.yml` with CRLF. The committed file has the pinned hash, and the check passes on an LF copy.
- `offline` failed once before its first case with a browser connection error, then passed its one rerun. This branch does not touch it.
- `song-import` and `links`, the finish round's two speed failures, both pass now.

New assertions, on top of the originals:

- `screens` lists the player's 15 songs in My Songs, each once. Before this it passed with all 15 gone.
- `chords` and `headers` do the same first. A lost or wrong song used to hang them until the time limit. They now fail in about 18 s and
  name the songs. This adds up to 3 s to each.

### Results and durations

"Before C8" is `39a531d9` on this laptop. The 24 failed checks took 1,200 s in total before C8 and take 1,145 s now. The few that are slower
are so by 1 to 3 s, except `band-assign`, 83 s before and 81 s and 94 s in two runs now. In CI, `chords`, `headers` and
`original-key-button` had each used the whole 20-minute limit. The shard 2 checks listed as not timed never failed, so nothing was changed in them.

| Check | Before C8 (39a531d9) | Now | Result | Log folder |
|---|---|---|---|---|
| check:ux-sheet-controls-save | 109 s (exit 1) | 108 s | FAIL | fix1 |
| check:ux-metronome-sheet | 102 s (exit 1) | 98 s | FAIL | fix1 |
| check:ux-chords-only | 53 s (exit 0) | 51 s | PASS | fix1 |
| check:chords | 16 s (exit 0) | 19 s | PASS | final3 |
| check:hold-band-songs | 129 s (exit 0) | 130 s | PASS | fix2 |
| check:text-default | 62 s (exit 0) | 62 s | PASS | fix2 |
| check:view-pill | 21 s (exit 0) | 21 s | PASS | fix2 |
| check:headers | 16 s (exit 0) | 19 s | PASS | final3 |
| check:band-song-open | 72 s (exit 0) | 71 s | PASS | fix1 |
| check:ux-plan-gig-route | 22 s (exit 0) | 25 s | PASS | final-web |
| check:gig-date-display | 18 s (exit 0) | 20 s | PASS | final-web |
| check:learn-file | 8 s (exit 0) | 8 s | PASS | fix1 |
| check:scroll-sync | 5 s (exit 0) | 5 s | PASS | fix2 |
| check:screens | 2 s (exit 0) | 3 s | PASS | final2 |
| check:original-key-button | 105 s (exit 0) | 102 s | PASS | fix1 |
| check:e2e-walks | 35 s (exit 0) | 28 s | PASS | fix3 |
| check:headless-text-size | 14 s (exit 0) | 14 s | PASS | fix2 |
| check:save-model | 93 s (exit 0) | 43 s | PASS | final4 |
| check:song-text-size | 115 s (exit 0) | 113 s | PASS | fix1 |
| check:band-assign | 83 s (exit 0) | 94 s | PASS | final-web |
| check:ux-shell-settings | 41 s (exit 0) | 40 s | PASS | fix1 |
| check:ux-datamuse-fix | 5 s (exit 0) | 4 s | PASS | fix1 |
| check:teach | 1 s (exit 0) | 3 s | PASS | final2 |
| check:heard | 73 s (exit 0) | 64 s | PASS | fix1 |
| check:chordpro-worker | not timed | 22 s | PASS | run-worker |
| check:band-move | not timed | 13 s | PASS | run-both1 |
| check:time | not timed | 79 s | PASS | final |
| check:settle | not timed | 9 s | PASS | run-browser |
| check:band-invite-forever | not timed | 10 s | PASS | run-worker |
| check:api | not timed | 22 s | PASS | run-both1 |
| check:fit | not timed | 5 s | PASS | final |
| check:import-torture | not timed | 6 s | PASS | final |
| check:ci-deep | not timed | 2 s | PASS | run-worker2 |
| check:ci-shard | not timed | 2 s | PASS | r1 |
| check:data | not timed | 3 s | PASS | final4 |
| check:deep-verify-reuse | not timed | 3 s | PASS | r1 |
| check:gig | not timed | 5 s | PASS | final |
| check:learn-local | not timed | 3 s | PASS | final |
| check:legal-audit | not timed | 4 s | PASS | run-worker |
| check:metronome | not timed | 4 s | PASS | final |
| check:music | not timed | 2 s | PASS | final |
| check:one-copy | not timed | 5 s | PASS | final4 |
| check:paste-chords | not timed | 3 s | PASS | final |
| check:paste-header | not timed | 3 s | PASS | final |
| check:paste-junk | not timed | 3 s | PASS | final |
| check:paste-sections | not timed | 4 s | PASS | final |
| check:personal-settings | not timed | 4 s | PASS | final |
| check:share | not timed | 3 s | PASS | final |
| check:share-cleanup | not timed | 6 s | PASS | final |
| check:stage-selectors | not timed | 4 s | PASS | final |
| check:storage | not timed | 8 s | PASS | final4 |
| check:theme-river-brand | not timed | 3 s | PASS | final |
| check:update-now-model | not timed | 10 s | PASS | final |
| check:starter-library | not timed | 117 s | PASS | final5 |
| check:seed-fixture | not timed | 24 s | PASS | final5 |

### HANDOFF

- State: done and committed on `cook/starter-songs-swap`. Nothing was pushed or deployed. CI Deep verify on Linux is the gate.
- NEEDS TERRY: none.
- `teach` and `save-model` still pass if a song is doubled, because each opens one song by its id. `screens`, `chords`, `headers`,
  `band-song-open` and `storage` catch it. The other changed checks were not tried with a doubled song.
- `My-Lead-Sheet/node_modules` is empty, so nothing runs from this worktree. Checks ran in scratch worktrees `dvfix-head`, `dvfix-base` and
  `dvfix-pre` in the temp folder, each with its own install.
- pstack: poteto-mode, the Claude Code adapter, the bug-fix playbook, and the leaves prove-it-works and test-behavior-not-implementation.

Logs are in `C:\Users\order\cooks\runs\my-lead-sheet_starter-songs-swap-dv-fix_20261231-121712\tool-logs`.

### EVIDENCE

| Objective | Proof | Result | Log |
|---|---|---|---|
| Setlist decision | the decisions line at the top. A new account handed the old setlists fails all three setlist checks | PASS | mut-web2/summary.txt |
| The 24 failed checks | 22 exit 0, 2 fail their font pins as before C8 does | 22 PASS, 2 FAIL | table above, pre/summary.tsv |
| The 29 shard 2 checks with no report | each exit 0 | PASS | table above |
| Starter rule unchanged: new gets exactly 3, existing keeps exactly 15 | check:starter-library, exit 0 | PASS | final5/starter-library.log |
| Seed fixture | exit 0 | PASS | final5/seed-fixture.log |
| Changed checks catch wrong, lost and doubled songs | mutants, with the gaps named | PASS | FIX-PROOF.txt section 4 |
| Full local suite | 247 run, 245 passed, 2 failed, 0 not run | FAIL on the 2 font pins | the summary.tsv files in the log folder |
| Checks no slower | 1,200 s before, 1,145 s now, a few up by 1 to 3 s | PASS | pre/summary.tsv |
| No new lint error | the same 24 errors at `1f2853c8` and now, in the touched files | PASS | eslint-base.txt, eslint-head.txt |
| Linux Deep verify | not run here | UNPROVEN | CI |
