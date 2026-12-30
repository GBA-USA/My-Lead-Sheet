# sync-cook1-handoff-audio, fix round 1

Goal: the metronome and the scroll never break through a lead change, and each musician's metronome on/off choice lasts
through song changes and lead changes (Terry t2812u).

**Both now hold.** In the two-phone case D5, the phone that gives the lead away used to go quiet for 1.3 to 3.9 s. It now
clicks every beat, and its sheet keeps scrolling. A song change keeps the band's click, at the new song's tempo.

Branch `cook/sync-cook1-handoff-audio`. Nothing was pushed, merged or deployed. No layout, wording or style changed, so
there are no width or theme shots.

## Before the merge

1. **CI Deep verify on Linux has not run**, because this cook may not push.
2. **No real phone, Bluetooth speaker or long gig was tried.** D5 to D7 use two headless browsers on one laptop. A third
   phone that only follows is covered by a fake-clock drill in `check:mirror`, not by a browser.
3. **The edge-case row is now EC-288.** Round 0 used EC-287, which `sync-cook2-interval-clock` also claims. Check the number
   again before pasting.

## What changed

**The hold, in `src/gig-live-model.ts`.** A phone that gives the lead away keeps clicking and scrolling on its own band line.
Once the new leader's clock is measured, it eases onto that at 1 ms a second. A gap over 50 ms steps at once, as
`src/band-time.ts` does. A phone that only follows also keeps its click while it measures the new leader.

The brief asked for this in `src/gig-live.tsx` if possible. It is not possible there, for two reasons:

- The phone that led has no measured line for the new leader, so its band time froze at the last value. The scroll and the song
  position read that time from the model.
- If that phone took the lead back in the gap, `tap()` made the frozen time the whole band's time.

Round 0's report said `bandNow()` was null in the gap. It was frozen, not null.

**The song change, in `src/gig-state.ts` and `src/gig-live.tsx`.** Each song change now carries the new song's tempo. A running
click goes on into the new song at that tempo. If the song has none, the click is silent and waits. When the leader's phone
has a tempo for that song, it sends it, and every phone beats in together. The leader's Stop ends a waiting click too.

**The gig stage, in `src/metronome-view.tsx`.** The solo metronome no longer cuts the audio on the gig stage when its own clock
is off.

## What stays as it was

- A phone whose clock is "Out of sync" goes quiet.
- A phone back from a lock measures the clock before it clicks.
- The band's scroll stops on a song change, so the next chart opens at its top. Terry's rule names the metronome only, and
  `check:live-scroll-sync` "next-song" holds this.
- A song change sent by an older build carries no tempo, so it still stops the click.
- Outside a gig, the next song still opens with the metronome off. The brief asks only for the band's click.

## Rule flips

| Check | Old assert | New assert | Why |
|---|---|---|---|
| `check:gig-mode-sync-fixes` D3 | a song change clears the dot on both phones, and it stays off | the dot stays on, beats at the next song's tempo, and no phone sends a stop. The leader's Stop then clears both dots | Terry t2812u |
| `check:mirror` "App:" cases, start | `app.metronome.toggle()` counts the band in | `app.live.tap({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 })` | The live icon sends this op (`src/live-session-menu.tsx:217`). The effect behind the old line is gone |
| `check:mirror` "App:" cases, stop | `app.metronome.toggle()` stops the band | `app.live.tap({ kind: "stop" })` | As above |

Every other assertion in the "App:" cases is unchanged. One fixture changed: song 3, "Harbor Bell", has no tempo now instead of
104, so D6 has a song to go silent on.

## Tests

| Case | Red on d3abc486's source because |
|---|---|
| D3 | no dot on the next song within 6 s |
| D5, tightened to 1.5 beats (978 ms) with the 10 s wait removed | after the hand-off Lee's phone went from 6 to 7 clicks in 3 s |
| D6, new: silent with no tempo, then beats in | no dot within 6 s of the song getting a tempo |
| D7, new: a phone that turned its click off stays off, and the others click on | on the next song Lee's phone, which was on, stayed at 7 clicks |
| `check:mirror`, new: the phone that gives the lead away, and takes it back | the click stopped |
| `check:mirror`, new: a phone that only follows | the click stopped |
| `check:gig`, two new reducer cases | a song change dropped the click |

Mutants:

- With the hold removed, D5 and the "gives the lead away" drill go red.
- With the gig-stage guard removed from `src/metronome-view.tsx`, D6 goes red.

## Hand-off message

Read off two phones while Lee handed the lead to Mo (`*-probe-words.log`, from a scratch copy of D5):

| When | Lee, who gives it | Mo, who takes it |
|---|---|---|
| Offer open | Strip: "You're leading". Note on the stage: "Asked Mo to lead" | Strip: "Lee wants you to lead the gig", with the button "Take it" |
| After Mo taps "Take it" | Strip: "Mo is leading", with the button "Ask to lead". The note goes a moment later | Strip: "You're leading" |

- No phone shows "Handing the lead to <name>?". The nearest words are Lee's "Asked Mo to lead".
- Neither phone showed an internal label or "Syncing".
- From the code, not seen: a third phone shows nothing about the offer. It goes on reading "● Lee is leading", then shows
  "Syncing" until Mo's clock is measured, then "● Mo is leading". "Syncing" there is the closest thing to an internal label.

No UI was added this round.

## Also run

These are outside the brief's list, because the reducer change reaches them. `check:gig`, `check:stale-takeover`, `check:fanout`
and `check:stage` pass, once each.

**Four of these checks failed at least once before they passed.** The failing cases differed from run to run, except `take-over`.

| Check | Failed | Passed |
|---|---|---|
| `check:live-scroll-sync` | `stop-all`, `speed-all`, with 3 or 4 other checks running | the next run, alone |
| `check:live-key-lock` | `take-over` and `old-state`, then `take-over` and `reload` | a full run beside a full base run, which also passed. `take-over` alone passed 3 of 3 on both |
| `check:metronome-icon` | M15, M17 and M21, then M7 | the third run, alone |
| `check:song-import` | `perf 2`, 5105 ms against 5 s, with other checks running | the next run, alone |

`take-over` failed twice on this branch and never on the base, which had fewer runs. Load is the likely cause, not a proven one.

pstack skills loaded: poteto-mode, its Claude Code adapter and bug-fix playbook, unslop, principle-fix-root-causes and
principle-prove-it-works. There was no Agent tool, so no subagent reviewed this.

## EVIDENCE

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_sync-cook1-handoff-audio_20261230-002737/tool-logs/`.

The final runs are on commit 4d8facf3. Only these report files changed after it.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| 1. The phone that gives the lead away never goes quiet or stops scrolling | D5: both phones 18 clicks, 652 to 653 ms apart, sheet still for 250 ms at most. The limit is 978 ms | PASS | `20261230-011452-3369-final-gmsf.log` |
| 1. A phone that only follows keeps its click | `check:mirror` drill, fake clock | PASS | `20261230-011740-3722-final-mirror.log` |
| 1. Mutation: the hold removed | D5 red, mirror drill red | PASS | `20261230-004608-2487-mut-hold-D5.log`, `20261230-004735-2751-mut-hold-mirror.log` |
| 2. Terry's rule, song and lead changes | D3, D6, D7, and two `check:gig` cases | PASS | `20261230-011452-3369-final-gmsf.log`, `20261230-011451-3365-final-gig.log` |
| New cases red on d3abc486's source | D3, D5, D6 and D7 each alone; `check:mirror`; `check:gig` | PASS | `*-red2-D3.log`, `*-red2-D5.log`, `*-red2-D6.log`, `*-red2-D7.log`, `*-follower-drill-red.log`, `*-red-gig.log` |
| 3. check:mirror | exit 0 | PASS | `20261230-011740-3722-final-mirror.log` |
| 4. Hand-off words on the two phones that swap the lead | read off both phones in D5 | PASS | `20261230-011315-3048-probe-words.log` |
| 4. Hand-off words on a third phone | read from the code | UNPROVEN | none |
| Build | exit 0 | PASS | `20261230-011440-3211-final-build.log` |
| check:portable | exit 0 | PASS | `20261230-011452-3361-final-portable.log` |
| check:one-copy | exit 0 | PASS | `20261230-011451-3360-final-one-copy.log` |
| check:metronome | exit 0 | PASS | `20261230-011740-3719-final-metronome.log` |
| check:metronome-start | exit 0 | PASS | `20261230-011942-3798-final-metronome-start.log` |
| check:gig-mode-sync-fixes | exit 0 | PASS | `20261230-011452-3369-final-gmsf.log` |
| CI Deep verify on Linux, and real phones | not run | UNPROVEN | none |
