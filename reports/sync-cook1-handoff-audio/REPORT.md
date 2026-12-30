# sync-cook1-handoff-audio

Goal: lead changes and tempo, speaker delay or song updates in Band Live never stop the metronome or scroll, and never
double a click.

Handing over the lead no longer stops the band. The phone that takes the lead sends no stop, and no beat clicks twice.
**One gap remains: the phone that gives the lead away goes quiet for a few seconds.** See item 2.

Branch `cook/sync-cook1-handoff-audio`, from 1ce91328. Nothing was pushed, merged or deployed. No screen changed.

## Before the merge

1. **`check:mirror` is red and needs a re-pin by its owner.** Three "App:" cases fail. Two of them start and stop the band
   by calling App's solo `metronome.toggle()`, which worked only through the effect this brief deletes. The third fails
   because no count-in ran. In the app, the live icon (`src/live-session-menu.tsx:217`) and the leader's drawer send those
   changes themselves. The file is not one this cook owns, so it is unchanged. With the two lines below, `check:mirror`
   passes in a scratch copy (`*-mirror-repinned.log`):

   ```diff
   -      app.metronome.toggle();   // "Start counts the band in"
   +      app.live.tap({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
   -      app.metronome.toggle();   // "Stop stops the band"
   +      app.live.tap({ kind: "stop" });
   ```

2. **The phone that gives the lead away goes quiet, then comes back by itself.** In the three D5 runs, the longest gap
   between two clicks on a phone was 1.3 to 3.9 s, at 92 bpm. Each phone gives the lead away once in D5. From reading
   the code, `click()` in `src/gig-live-model.ts` is null until 8 pings to the new leader agree, and the phone then comes
   in on a bar line. Its band clock has no reading in that time, so its sheet waits too. That file is not in Cook 1's or
   Cook 2's owned files. The approved finish line of 0 s muted needs someone to own it.
3. **CI Deep verify on Linux has not run**, because this cook may not push.

## What changed

- **`src/gig-live.tsx`.** The solo-to-band effect is gone. `followBand` now runs on each update with no cleanup. A second
  effect stops the click only when the phone leaves the click or the gig.
- **`src/metronome-audio.ts`.** `stopMetronome` disconnects each click still to sound. `anchor` takes the median of the
  last 8 output stamps, ignores a stamp of 0, and starts over on a jump of more than 30 ms. A stop clears the stamps. The
  AudioContext asks for `latencyHint: "interactive"`. The band's lookahead is 0.15 s, and solo stays at 0.12 s.

Three choices the brief left open:

- The median leaves out `performance.timeOrigin`. It is a constant for the page, so it cancels out.
- A click already queued when the speaker delay changes keeps its time. That one beat may be off by the change.
- A stamp of 0 queues nothing on that 25 ms tick, as before.

## Tests

Commit 1 (6da9125f, on top of the draft in 20121497) holds tests only. With the two source files as at 1ce91328, each new
case is red:

| Case | Red on base because |
|---|---|
| `lead hand-off` | the phone sent 1 stop when Lee handed Mo the lead |
| `tempo and speaker delay` | the update stopped the click, so the last beat heard was forgotten |
| `stop and restart` | 23 queued clicks outlived a stop |
| `audio route` | clicks were 19.99 ms off, because one late stamp moved the beat |
| `lookahead` | 6 of 67 beats missed when the page stood still for 120 ms |
| `500 seeded gigs` | worst beat 23.97 ms off, 380 clicks left behind |
| `D5` (two real browsers) | Mo's phone sent `stop` on taking the lead |

After the fix the seeded case's worst beat is 2.00 ms off, with 0 doubled and 0 left behind, over 1,203 clicks.

Ten mutants each take one part out, and all ten turn `check:metronome` red. Two of them, "a stamp of 0 is used" and "stop
keeps old stamps", are caught by assertions that were already in the check, which exits before the new cases run.

- D5 waits up to 10 s for the phone that gave the lead away to click again, because of item 2. It would not fail on that
  gap.
- The hand-off case in `check:metronome` uses a fake session with one clock, so it cannot see that gap either.
- No phone, Bluetooth speaker or 30 minute gig was tried. The 2, 5 and 10 ms targets between devices were not measured.

## Also run

- `check:metronome-icon` passes, once. It covers the icon in the song bar (`*-extra-metronome-icon.log`).
- `check:song-import` passes, once. It holds the main script size cap (`*-extra-song-import.log`).
- ESLint on the four touched files exits 1, as it does on 1ce91328. The branch adds no problem and removes one warning, 24 to
  23.

`context/INDEX.md` does not exist in this worktree, so it was not read.

pstack: poteto-mode loaded. Session 0 also read the bug-fix playbook, tdd, unslop, technical-writing, no-comments, and
the principles fix-root-causes, test-behavior-not-implementation, prove-it-works and laziness-protocol. There was no
Agent tool, so no subagent reviewed this.

## HANDOFF

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_sync-cook1-handoff-audio_20261229-234504/tool-logs/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| Lead hand-off sends 0 stop ops, and the band's scroll and metronome keep running | check:gig-mode-sync-fixes, 27 cases, 3 runs | PASS, with the gap in item 2 | `*-round{1,2,3}-gig-sync.log` |
| stopMetronome disconnects future GainNodes, and the Median-8 anchor holds | check:metronome, 3 runs, and 10 mutants | PASS | `*-final{1,2,3}-metronome.log`, `*-bites-unit.log` |
| In-place followBand update, and a clean metronome start | check:metronome "tempo and speaker delay"; check:metronome-start, 3 runs | PASS | `*-round{1,2,3}-metronome-start.log` |
| Build, portable and one-copy green 3 times | build, check:portable, check:one-copy | PASS | `*-final{1,2,3}-build.log`, `-portable.log`, `-one-copy.log` |
| New tests red on base | the final tests on 1ce91328's source | PASS | `*-bites-unit.log`, `*-red-base-gig-sync.log` |
| The giving phone never goes quiet | none | FAIL, outside the owned files | `*-round{1,2,3}-gig-sync.log`, D5 line |
| check:mirror | 3 "App:" cases | FAIL until its owner re-pins it | `*-mirror-deleted.log` |
