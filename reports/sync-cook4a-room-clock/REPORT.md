# Band Live: the Room's clock, song following and Take it

The goal was to put every phone of a Band Live gig on one clock, keep members on the leader's song, and make **Take it** tappable while the sheet scrolls.
The base is merged, S2 and B1 are retired, and two faults found on the merged code are fixed. The Chief of Staff approved three re-pins on Dec 31, 2026, and all three pass. Thirteen of the fifteen named checks pass outright. `check:mirror` and `check:live-chord-mode-switch` each pass on their one rerun. No named check is red on its last run. The 30-minute run with a real band is not done.
Linux Deep verify 52952751503 failed at 759f0fc0 on two checks. Both failed on the laptop too, and both pass after the fix in 6c847b57. Linux has not run on the fix.

The branch is `cook/sync-cook4a-room-clock`. It holds `mls-int-20261113` at ee22e66f, with #370 and #371. This cook pushed and deployed nothing.
Log names in the HANDOFF table are in `cooks/runs/my-lead-sheet_sync-cook4a-room-clock-last_20261231-005858/tool-logs`, unless the row says **run 130112**. Those are in `cooks/runs/my-lead-sheet_sync-cook4a-room-clock_20261230-130112/tool-logs`, from before the merge. **Run 031632** is the re-pin round, in `cooks/runs/my-lead-sheet_sync-cook4a-room-clock-repin-fix_20261231-031632/tool-logs`.

## The leader's phone stuck on Syncing, and fixed

Deep verify failed `check:live-session-menu` (`player-leaves` and `keys`) and `check:live-speed-pill` (`corner-pair-same`). All three cases were red on the laptop at 759f0fc0.

The roster change and Escape did not cause it. Both cases read the strip soon after the leader's phone joined. That phone had the gig but no band time, because band time waited for the Room clock to settle. In that gap the strip said "Syncing" and every tap was refused.

| Leader's phone in `corner-pair-same`, one traced run | Time on the page |
|---|---|
| first answer from the Room's clock | by 450 ms |
| the gig arrives | 460 ms |
| the check taps Scroll, and the tap is refused | 621 ms |
| band time, after 8 answers | by 743 ms |

The leader's phone now takes band time from the Room's first answer, which came ahead of the gig in every traced join. That time is off by at most half the trip. The settled clock takes over when it is ready. A gig started from the leader's phone starts on the same first answer. I found that second wait by reading the code, and no check was red on it.

- The strip's rule in `keyOf` is unchanged. It says Leading only when the phone has the gig and band time.
- Followers still wait for the clock to settle, and still show their own state.
- The leader's click still stays quiet until the clock settles.
- A words-only change is caught. With the old clock and a strip that says Leading anyway, `check:sync-cook4a-room-clock` goes red in `reload`, because the first tap is refused.
- In that check's `reload` case, the strip says Leading at most 130 ms after a reload.

No check was edited. The fix is in `src/links/room-clock.ts` and `src/gig-live-model.ts`.

## Found on the merged code, and fixed

Two taps missed because the top bar moved under the finger. Both faults were this branch's. The strip stands above the bar, so anything that makes the strip or its rows taller pushes the bar down. I logged the bar's place in every frame around the tap.

| Case | What moved the bar | Before | After |
|---|---|---|---|
| `check:key-control-findable` `handed-over` | 208 ms after Take it, the "1 not ready" row came in above the bar. The tap on Change key landed on that row. | bar 36 to 94 px | bar stays at 36 px |
| `check:live-chord-mode-switch` `guest` | As the guest's phone came in sync, "The leader is leading · Through the server" and the sync bars took two lines at 390 px. | bar 36 to 61 px | bar 36 to 38 px |

The rows are below the bar again, as on the base. The strip's words now give way to the sync bars, so that line ends in "…" on a narrow phone. Both fixes are in `src/gig-live.css` (7cacd51e and ea1bc6c3).

Two limits remain.

- The open bar covers the first part of those rows while the sheet scrolls, as it does on the base.
- The strip still grows by about 22 px when it gains a button, such as Take it, and the bar moves with it.

## Re-pinned checks and open failures

The re-pin round changed three checks and no app code. The approval is `fixround-decision-sync-cook4a-room-clock`.

RE-PINNED check:key-control-findable `asItWas`, used by `member`, `guest` and `locked`. The strip now stands above the bar, so the chord views and the key line are lower by exactly the strip's height. The case adds the measured height of `.gig-strip` to the old places, 72 and 56 px on a phone and 56 px on wider screens. The bar's height, its rows and the overlap test are unchanged. It passes at 360, 390, 768, 1024 and 1280 px.

RE-PINNED check:live-chord-mode-switch `planned`, the step "on the way back to a session that ended meanwhile". Back has two approved results.

- Chrome loads the page afresh. The planned sheet opens, and every earlier assertion on it still runs.
- Chrome brings back the old page, which sees that the session ended. It goes to this band's page with "That's the gig. Nice playing."

I repeated that step five times on each build before the re-pin.

| Tree | Route Mo's phone was on | What Back did |
|---|---|---|
| Base ee22e66f | Room, 4 times | old page came back, then the band page |
| Base ee22e66f | Wi-Fi, once | fresh load, the planned sheet |
| This branch at 171bf502 | Room, 5 times | old page came back, then the band page |

An auto gig on this branch stays on the Room. Every run in the re-pin round took the band page, so the fresh-load result did not come up and is not proven there.

RE-PINNED check:gig-corners `H6`. A phone asks the Room for the time with a message of kind `time`. H6 counts it as a clock ping when it holds only `kind`, `n` and `t0`, which is what the phone sends to the Room. A `time` message that names a receiver still fails.

I broke the app in seven ways, one at a time, to see that the re-pinned cases still fail. Every one went red, and each change was taken back.

| Case | What I broke | What the check said |
|---|---|---|
| `member` | 6 px gap under the strip | chord views at 116 px, 110 expected |
| `member` | strip overlaps the bar by 6 px | chord views at 104 px, 110 expected |
| `planned` | the ended session goes to My Songs | neither approved result within 20 s |
| `planned` | it goes to another band's page | the same |
| `planned` | it stays on the old sheet with no fresh load | the same |
| `planned` | the band page shows other words | the same |
| `H6` | the clock message names another phone | `time` listed as an extra message |

Two cases in `check:live-chord-mode-switch` pass on some runs and fail on others.

- `accounts` failed in the re-pin round's named run and passed on the one rerun. It also passed in both full runs of the earlier round, on the same app code. Ada's tap on "Chords only" had no effect. The case runs before the re-pinned step. I did not find the cause.
- `absent` passed in both runs of the re-pin round, and I did not touch it. It is not fixed. The case takes a song out of the band during a session and expects Mo's phone to show no chart. The phone sometimes shows the removed song's chart. The case ran alone three times on each build earlier: red 3 of 3 on the base, and 2 of 3 on this branch. My guess is a saved copy of the gig's songs. It deserves its own fix.

## Rule flips

| Check | Old case | New case | Why | Approved in |
|---|---|---|---|---|
| `check:gig-mode-sync-fixes` | S2, line 393 at 79c3fb9e, waits for the word "Wi-Fi" on an auto gig | S2r | An auto gig stays on the Room and opens no direct link. | `cooks/briefs/sync-cook4a-room-clock-last.checks.md` |
| `check:gig-mode-sync-fixes` | B1, line 813 at 79c3fb9e, drops only the leader's ping answers | B1r | The Room now says that the leader is still there. B1r drops the leader's heartbeats too. | the same file |
| `check:key-control-findable` | `asItWas`, line 440 at 92cc0581, pins the chord views and the key line to fixed places from the top of the screen | `asItWas`, the same places plus the strip's measured height | The strip stands above the bar, as approved earlier. | `fixround-decision-sync-cook4a-room-clock`, in `cooks/briefs/sync-cook4a-room-clock-repin-fix.checks.md` |
| `check:live-chord-mode-switch` | `planned`, lines 554 to 556 at 92cc0581, accepts only the planned sheet after Back | `planned`, the planned sheet after a fresh load, or this band's page with "That's the gig. Nice playing." | Which one opens depends on whether Chrome kept the old page. Base and branch do the same on the same route. | the same decision and file |
| `check:gig-corners` | `H6`, line 952 at 92cc0581, counts only a `link` ping as a clock ping | `H6`, also counts a `time` message to the Room | Phones now take the time from the Room. | the same decision and file |

S2 also timed the first Synced after a reload, at under 3 s. S2r does not time it. S1 still holds 3 s from the tap on Join, and R2 holds 5 s after a load.

## What changed for players

- All phones in a gig, the leader's too, take the time from the Room. A hand-off no longer changes the clock.
- An auto gig stays on the Room and opens no direct link. A Wi-Fi gig still opens one, and it carries the gig if the Room is out of reach.
- A phone on a build that can't read the Room's clock gets the existing update prompt, once, when it joins or when the gig starts.
- The live strip stands above the title bar, so nothing covers **Take it** while the sheet scrolls. Its rows, such as "1 not ready", stay below the bar.
- The strip's words and sync bars stay on one line. Long words end in "…" on a narrow phone.
- The strip says "You're leading" only once the leader's taps can move the band. Before that it says "Syncing".

## The lost Scroll tap

A leader's first tap on Scroll sometimes reached no other phone. It looked like a rare failure on a loaded laptop. The gap behind it was there on every join I looked at.

The strip said "You're leading" before the leader's phone was ready. There were two gaps.

1. **No band time yet.** This is the cause of the lost tap, and this branch brought it in. The gig's state can reach the leader's phone before that phone's Room clock settles. Every tap was then refused, with the note "You're not leading now". In one traced join the gap was 868 ms. Before this branch the leader ran on its own clock, so it always had band time (from reading the code).
2. **No gig yet.** The screen still shows the phone's own bar, whose Scroll pill moves that phone alone. On 10 joins of the old build this gap was 48 to 141 ms. It is partly older than this branch.

The strip now says "Syncing" until the phone has both. The fix is in `keyOf` in `src/gig-live-model.ts`. That left the first gap open, and Deep verify caught it. The section "The leader's phone stuck on Syncing" closes it.
In the browser, a tap on the first frame that says "You're leading" sent nothing before the fix. After it the tap sends the start, and all three sheets move.
In the simulation of that round the strip said Leading at most 420 ms after a reload, over 400 seeds.

One part remains, and it is in `src/stage-bar.tsx`, which this cook may not touch. The leader's controls can be tapped while the strip says "Syncing". Such a tap does nothing for the band, and the note still says "You're not leading now". Better words, or controls that wait, belong there.

## Decisions

- **Pings go every 40 ms until the clock settles.** The click is muted until then. The slowest simulated phone settled in 700 ms, against a limit of 1 s.
- **P8's setup waits until Sam's phone has joined.** The old wait could end with the click question still up, so the phone had never joined. Slowed 6 times, the old wait is red and the new one passes.
- **The update prompt depends on what a build reports.** A join says whether its build reads the Room's clock. A build that no phone in the gig reports as reading it gets the prompt.
- **The strip moved above the title bar.** The open bar hangs over what follows it while the sheet scrolls, and it covered **Take it**.
- **The strip's row gap is 2 px, down from 6.** At 360 px wide a two-row strip had pushed the account door to 73 px, past the 72 px limit in `check:settings-panel`. The limit is unchanged. The Take it screenshots were taken again.
- **P8c waits for a settled screen** in place of a fixed sleep. P8's own older `sleep(800)` predates this branch and stays.
- **B1r steps to song 2 itself.** The cases before it leave the band on song 3.
- The warn and mute limits, the metronome choice, the live tempo save and the leader-only key changes are as they were.

## The red mirror run

`check:mirror` failed once on the merged code, in case 2. Sam's page sleeps for 30 s and must be in time again within 30 s of waking. It was still at "Syncing". The one rerun that CLAUDE.md allows passed, exit 0. No code changed in between.

I ran that case alone, on this branch and on the base ee22e66f, with a log of frames, timers and messages.

| Tree | Seconds from waking to Synced, one run each |
|---|---|
| This branch | 6.3, 7.4, 11.4, 12.1, 13.8, 15.1, 15.5, 18.9 |
| Base | 5.2, 5.9, 7.3, 7.5, 8.1, 13.8, 26.3 |

- The slowest run is on the base. The stall does not need this branch.
- The case gives the gig its own clock, so the Room clock is never made in it.
- After waking, Sam's page stands still for seconds at a time. In the profiled runs it was idle for 34 of 42 s on both trees, so the app's code was not what held it.
- The branch's median is 13 s and the base's is 7.5 s. The runs are few and the laptop was busy in some of them. I found no code that explains the difference, and I have not shown that there is none. Linux Deep verify is the next evidence.

## Limits of the proof

- The clock numbers come from simulated phones with fixed seeds. Three runs in a row show that the check is stable. They are not three different samples.
- The `softResync` line in `src/links/room-clock.ts`, which runs when a phone reconnects, has no case that needs it. Every case passes without it.
- `check:interval-clock`, `check:time`, `check:sync-rating`, `check:stale-takeover`, `check:settle`, `check:portable` and `check:scroll-sync` did not run on the merged code. They were not in this pass's list. They passed before the merge, in run 130112.
- `check:sync-rating` ran beside another browser check for a few minutes, against the brief's rule of one browser at a time. It passed.
- One of the three-in-a-row runs at be81a562 was red, in the new reload case. The simulation used the real `Date.now()`, so two pages could make the same op id. Each simulated phone now has its own `Date`, and the three runs were taken again from the start.
- The full `npm run verify` was not run. CLAUDE.md leaves that to CI on Linux.

## Edge cases

EC-297, EC-303, EC-304 and EC-305 are in `EDGE-CASES-row.md`. EC-303 and EC-304 were EC-295 and EC-296. #370 and #371 took those numbers. Branches not merged yet may still clash.

## HANDOFF

Leader fix round, Dec 31, 2026. Logs are in `cooks/runs/my-lead-sheet_sync-cook4a-room-clock-leader-fix_20261231-064812/tool-logs`. pstack skills read: poteto-mode, its Claude Code adapter, the Bug fix playbook, principle-fix-root-causes and principle-prove-it-works.

| Objective | Proof | Result | Log |
|---|---|---|---|
| `player-leaves` and `keys` red on 759f0fc0 | `check:live-session-menu`, exit 1 on those two cases | PASS | `20261231-064827-229-red-live-session-menu.log` |
| `corner-pair-same` red on 759f0fc0 | `check:live-speed-pill`, exit 1 on that case | PASS | `20261231-065012-1748-red-live-speed-pill.log` |
| Cause | temporary trace of the gig, band time and taps, taken out again | PASS | `20261231-065146-1874-trace-menu.log`, `20261231-065217-1899-trace-pill.log` |
| `check:live-session-menu` on 6c847b57 | exit 0 on the first run, 11 ok | PASS | `20261231-065638-1345-after-live-session-menu.log` |
| `check:live-speed-pill` on 6c847b57 | exit 0 on the first run, 14 ok | PASS | `20261231-065803-1463-after-live-speed-pill.log` |
| `check:sync-cook4a-room-clock` on 6c847b57 | exit 0 on the first run, 21 ok | PASS | `20261231-065639-1364-after-sync-cook4a-room-clock.log` |
| `check:gig-mode-sync-fixes` on 6c847b57 | exit 0 on the first run, 29 ok | PASS | `20261231-071040-1936-after-gig-mode-sync-fixes.log` |
| `check:key-control-findable` on 6c847b57 | exit 0 on the first run, 30 ok | PASS | `20261231-065859-1514-after-key-control-findable.log` |
| `check:live-chord-mode-switch` on 6c847b57 | exit 0 on the first run, 14 ok | PASS | `20261231-070013-1573-after-live-chord-mode-switch.log` |
| `check:gig-corners` on 6c847b57 | exit 0 on the first run, 24 ok | PASS | `20261231-070126-1630-after-gig-corners.log` |
| `check:live-scroll-sync` on 6c847b57 | exit 0 on the first run, 26 ok | PASS | `20261231-070516-1749-after-live-scroll-sync.log` |
| `check:settings-panel` on 6c847b57 | exit 0 on the first run, 31 ok | PASS | `20261231-070851-1865-after-settings-panel.log` |
| A words-only change is caught | mutant of `check:sync-cook4a-room-clock`, exit 1 in `reload`, first tap refused | PASS | `20261231-065647-1393-mutant-words-only.log` |
| Scope | `git diff --stat 759f0fc0..HEAD` lists `src/gig-live-model.ts`, `src/links/room-clock.ts` and this report | PASS | none, rerun from git |
| Linux Deep verify on the fix | not run, the branch is not pushed | UNPROVEN | none |

The rows below are from the earlier rounds.

pstack skills loaded: the re-pin round read poteto-mode, its Claude Code adapter, principle-test-behavior-not-implementation, principle-prove-it-works and unslop. Earlier sessions of this cook also read principle-fix-root-causes, principle-prove-it-works, unslop, technical-writing, session-pickup and principle-test-behavior-not-implementation.

Clock error is median / P95 / max in ms.

| Objective | Proof | Result | Log |
|---|---|---|---|
| Room clock, 3 green runs in a row | `check:sync-cook4a-room-clock`, exit 0 three times, 21 cases each, 0 Out of sync, 0 s muted. lee 0.18/0.75/1.25, mo 0.20/0.81/2.62, sam 0.83/2.11/3.13, ana 0.26/0.67/1.69 | PASS | run 130112, `sync-cook4a.log` |
| Song following with Settings open and closed (P8, P8b, P8c) | `check:settings-panel`, exit 0, 31 ok | PASS | run 031632, `20261231-034047-337563-settings-panel.log` |
| Take it tappable while scrolling, five widths | `check:live-scroll-sync` take-it, and 20 screenshots in this folder | PASS | run 031632, `20261231-033601-337530-live-scroll-sync.log` |
| Leader's first Scroll tap reaches the band | new start and reload cases, red before and green after, and a tap in the browser on the first Leading frame | PASS | run 130112, `*-strip-case-red.log`, `*-reload-case-red.log`, `*-start-reload-400.log`, `*-trace-new2.log`, `*-gap-final.log` |
| Live scroll, whole check in one run | `check:live-scroll-sync`, exit 0, 26 ok | PASS | run 031632, `20261231-033601-337530-live-scroll-sync.log` |
| Base merged and re-pinned, S2r and B1r | merge 9d103c62, `check:gig-mode-sync-fixes`, exit 0, 29 of 29 | PASS | run 031632, `20261231-034308-337596-gig-mode-sync-fixes.log` |
| Leader's bar, stage controls at five widths | `check:live-stage-controls`, exit 0 | PASS | `20261231-023915-335309-live-stage-controls.log` |
| Change key and the key line on the merged bar | RE-PINNED `asItWas`. `check:key-control-findable`, exit 0, 30 ok | PASS | run 031632, `20261231-032725-337429-key-control-findable.log`. Red before: `20261231-023026-334895-key-control-findable.log` |
| Back to an ended session | RE-PINNED `planned`, ok in both full runs through the band page | PASS | run 031632, `20261231-032933-337462-live-chord-mode-switch.log`. Red before: `20261231-023248-334996-live-chord-mode-switch.log` |
| Back to an ended session after a fresh load | the re-pin accepts it, but no run in this round took that path | UNPROVEN | none |
| Chord views on the merged bar, whole check | `check:live-chord-mode-switch`, exit 1 on `accounts` alone, then exit 0 on the one rerun. `absent` passes in both | FAIL, then PASS on the rerun | run 031632, `20261231-032933-337462-live-chord-mode-switch.log`, `20261231-034644-337692-live-chord-mode-switch-diagnostic-rerun.log` |
| Corner controls | RE-PINNED `H6`. `check:gig-corners`, exit 0, 24 ok | PASS | run 031632, `20261231-033201-337497-gig-corners.log`. Red before: `20261231-023510-335042-gig-corners.log` |
| Re-pinned cases still fail when the app is wrong | seven broken builds, seven red | PASS | run 031632, `*-mut-*.log` |
| Scope of the re-pin round | `git diff --stat 92cc0581..HEAD` lists the three checks and this report, and `git grep` finds no old marker in this report | PASS | none, both rerun from git |
| Mirror | `check:mirror`, red once, then exit 0 on the one rerun | PASS on the rerun | `20261231-011428-330797-mirror.log`, `20261231-015537-333030-mirror-rerun.log` |
| Copied helpers | `check:one-copy` with no Worker running, exit 0. The run before it was red only on Worker temp folders left by this cook's own runs, `20261231-*-one-copy.log`. I cleared them | PASS | `20261231-030237-336963-one-copy.log` |
| auto-dials-browser mutation | control: B1r and S2r pass. Mutant: B1r passes, S2r fails because the strip no longer says "Through the server" | PASS | `20261231-025347-336271-control-B1r-S2r.log`, `20261231-025532-336394-mutant-auto-dials-browser.log` |
| Merged Live view, five widths, day and stage | 30 `live-*.png` (leader, member, guest) and 20 `take-it-*.png` in this folder | PASS | `shots/` in the run folder |
| Build, fanout (old clock prompt), band-status, live-tempo-save, metronome-choice, update-now, sync-cook4a-room-clock (Wi-Fi fallback) | exit 0 each at 171bf502. Only `src/gig-live.css` changed after that | PASS | `gates.log` |
| Red proofs | see `FIX-PROOF.txt` | PASS, except `softResync` | run 130112, `*mutants-*.log` |
| 30-minute run with a real bot band | not run here. The Chief of Staff runs it later | UNPROVEN | none |
| CI Deep verify on Linux | run 52952751503 at 759f0fc0 failed on two checks, fixed in the leader fix round. Not run since | UNPROVEN | `20261231-064939-299-ci-job-163946719379.log`, `20261231-064940-320-ci-job-163946719448.log`, leader fix round |

Merge order stays with the Chief of Staff: key-control-findable and live-chord-mode-switch first, then this branch. starter-songs-swap merges alone and last.
