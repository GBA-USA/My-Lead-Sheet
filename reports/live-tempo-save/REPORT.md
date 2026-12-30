# live-tempo-save

## HANDOFF

GOAL: When the leader of a live session also owns a song that has no tempo, the band's copy of that song keeps the tempo the leader set.

This works on the real stage. The leader sets a speed and the band plays. When the band leaves the song, the leader's phone saves the last speed once. Nobody is asked anything. The leader sees "Tempo 78 saved to this song" for 2.5 seconds after a move to another song.

Code and checks were proven at `48b60825` on `cook/live-tempo-save`, with `origin/mls-int-20261113` at `db3c1be9` merged in. The commit after it adds only this paperwork. Nothing was pushed or deployed.

### One thing to decide

**The note can read as the wrong song.** It appears after the move, so the next song is already on screen when it says "this song". `note-360-stage.png` shows "Tempo 90 saved to this song" under Closing Time, which has no tempo. The 90 went to Blue Lantern, the song before. I kept the words from the brief. I recommend naming the song, for example "Tempo 90 saved to Blue Lantern". That needs a new width check, because titles can be long.

### First step on the real stage

A working way to set a tempo already existed. The leader taps the metronome icon, types 77 in the Tempo sheet, closes it and taps the icon again. The band counts in at 77. `src/metronome-view.tsx` needed no edit.

### How it behaves

- The server decides who owns the song, through the existing `edit-song` route. The phone reads `canEdit` only to decide whether to try.
- The phone reads the band's row before it saves. If the row already has a tempo, the phone drops its own.
- With no signal, the tempo waits on the phone. The phone tries again when the app opens, when the signal returns, when the app comes back on screen, and every 30 seconds while the app is open. These later saves show no note.
- If the sign-in ends during the gig, the tempo waits for the same account. If the player has signed out or another account is on the phone when the song ends, the tempo is dropped.
- If the stage is gone and there has been no signal for 10 seconds, the phone treats the gig as left and saves.
- The waiting tempos are stored with the account's unsaved song changes, under the key `leadSheetsSongDraft.live/tempo.<account>`. Signing out already clears those. This avoided any edit to `src/storage.ts` and `src/data-kinds.ts`.
- If another player adds a tempo between the phone's read and its save, one request goes out and the server refuses it. The other player's tempo stays.

### Changes to the check since the feature was built

The check failed on and off on this busy laptop, for two reasons. I changed the check for both, not the app.

1. **The count ran before the server had answered.** A case allowed 3 seconds for a save to go out. The save waits for a library read, and that read took 5 to 6 seconds in one logged run. All three missing saves in that run went out 0.3 to 1.1 seconds after the check gave up. The check now waits until the phone has no open request, for at most the app's own 15 second limit. **This is a longer wait than before, so please review it.** It also makes the "no save" cases stricter, because they could pass before the read was answered. With each answer delayed by 4.5 seconds, the old check fails and the new one passes on the same app code.
2. **The note was watched from outside the page.** One round failed with "the note: not within 10 s". I did not reproduce that failure. The likely cause is a stall in the check process, which I measured at up to 5.3 seconds, longer than the note is up. The page now records its own notes. With the note removed from the app, the case still fails.

After both changes, three rounds in a row passed while the build and the other two gates ran beside them.

### Other notes for the reviewer

- Commit 1 is `85ba8715`. It holds only the check and its `package.json` line. Its subject is "wip: context-budget handoff" because the budget hook asked for that. I did not rewrite it, since later commits and a merge sit on top.
- The gates ran in a second checkout of the same commit. The Worker checks leave temp files that turn `check:one-copy` red in a shared folder.
- 14 existing checks passed at `48b60825`: stage, leader-drawer, live-stage-controls, gig-corners, privacy, band-song-edit, stage-selectors, metronome, metronome-choice, metronome-icon, live-bar-slim, live-speed-pill, band-chart-room and p4-pins. No re-pin is needed.
- The full `npm run verify` did not run. CLAUDE.md keeps it off Windows. CI Deep verify is the gate.
- eslint gave 2 errors in an earlier session. One is `any` in the check's `Json` type, which 52 check scripts use. The other is in `useBandSave` and is older than this branch.
- The main script grew from 860.96 kB to 863.63 kB, measured before the merge.
- `context/INDEX.md` was not found. The repo-root `VERIFY.md` is an old verdict for another cook, so the self-check was a read of the diff. It found no P0 to P2.
- The session had no Agent tool, so the playbook's delegate step did not run.
- pstack skills read across the sessions: poteto-mode, its feature playbook, prove-it-works, fix-root-causes, make-operations-idempotent, laziness-protocol, test-behavior-not-implementation, unslop and technical-writing.

### Evidence

Logs are in `cooks/runs/my-lead-sheet_live-tempo-save_20261230-034939/tool-logs/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| Commit 1 fails on base for the missing save | 8 cases, each "0 edit-song requests, expected 1" | PASS | 20261230-040144-311628-base-node.log |
| Leader and owner saves the ending tempo once | check:live-tempo-save cases (a) to (f2), 3 rounds in a row | PASS | live-tempo-save.log |
| Save changes nobody's metronome | cases (g) and stage (g), 3 rounds in a row | PASS | live-tempo-save.log |
| Each rule in the save is tested | 7 of 7 mutants red as expected | PASS | 20261230-060402-317202-mutants-final.log |
| Stage note readable at five widths, both themes | stage (save) measures the fit; 10 pictures in this folder | PASS | live-tempo-save.log |
| Build, portable, one-copy green (3x) | 9 of 9 exit 0 | PASS | gates.log |
| Existing checks near the change | 14 of 14 exit 0 | PASS | 20261230-054725-316296-regress-a.log, 20261230-054727-316315-regress-b.log |
