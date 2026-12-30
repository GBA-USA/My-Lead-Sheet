# Metronome choice persists

The goal was to keep each musician's last metronome on or off choice through leaving and returning to the gig stage, and through
song changes in solo practice and in the band.

**The behavior works and all six briefed commands pass. `check:metronome-icon` is REPIN-NEEDED before merge**, because four of its
cases pin the old rule. It is not an owned file, so it was not edited.

- Branch `cook/metronome-choice-persist`, base `177c5be0`. The check is in `071cf78a`, the fix in `937ad453`. The last commit adds
  case B7 to the check and these reports.
- Nothing was pushed or deployed.
- pstack: this cook ran `/pstack:poteto-mode` from pstack 0.15.46 on `claude-opus-5-6`, in two sessions. The session had no tool for
  starting subagents, so the no-comments pass was a self-review and not Comment Sicko. The deslop pass was not run.

## What changed for the player

- A follower who turns the band's click off, leaves the stage and returns still hears no click. This also holds after a reload.
- A follower who leaves the click on still hears it.
- In solo practice, a click that is on carries into the next song at that song's tempo. A click that is off stays off.
- A song with no tempo is silent. Once it has a tempo, the click starts on beat one, if the last choice was on.
- The choice belongs to the musician. Another account on the same phone does not get it.
- With Start with each song on, every song still opens on, as `check:metronome-start` requires.

There is no new UI and no Settings default changed.

## How

- `src/storage.ts`: the band's off is stored as `bandOff` inside the existing `leadSheetsMetronome` value, one entry per account. A
  phone with no such choice stores the same bytes as before. A Settings change keeps the entry, and deleting an account removes it.
- `src/metronome-view.tsx`: the hook reads that entry when a musician comes on the stage. For solo practice it remembers which
  musician last tapped the icon on, and starts the next song that has a tempo.

## REPIN-NEEDED: check:metronome-icon

These four cases pass on `177c5be0` and fail at `937ad453`. Each one expects a song change to turn the click off, which the Dec 30
rule reverses.

| Case | The assert that fails | What it should expect now |
|---|---|---|
| M5 | "this song, opened again, is at off" | On, in the pill's last mode. The stored bytes are still unchanged by the icon. |
| M21 | "360 px song 803 tap 1" expects sound only | The second song opens already running, so the case must turn it off before it steps through the states. |
| M26 | "the song opened again is at off", then no clicks | On at the last mode, with clicks. |
| icon on gives last mode | "the next song opens at off" | On at beat dot only. |

An assert after the first failure in a case has not run, so more lines in these four cases may need the same change. The comment at
the top of that file ("the next song opens at off") also describes the old rule.

## What to know before merging

- **One required case was not red on the base.** "Follower leaves the click on, returns: still on" (B2) already worked on
  `177c5be0`. The failure case (S4) also passed there. The other three of the four main cases were red, and so was the band's off
  choice after a return (B6).
- **The solo choice lasts until a reload, and is not stored.** `check:metronome-start` A9 and A10 require that a tap on the icon
  leaves the stored settings unchanged. The band's off choice is stored.
- **The privacy page needs one more clause.** `src/data-kinds.ts` says the metronome settings "belong to this phone, not to an
  account". The band's off choice is now kept per account. `check:privacy` passes, but the sentence is no longer fully true. That
  file is not owned by this brief.
- **Older app versions.** A leader's phone from before PR #357 sends a song change with no tempo, and `clickInto` in
  `src/gig-state.ts` then stops the band's click. That file is not owned and the fix is not trivial, so it was left alone. This was
  read from the code, not run.
- **If the browser refuses to store data** (some private modes), the band's off choice is still lost on leaving the stage, as before.

## Real app

A two-phone probe ran in headless Edge against the local Worker, with Lee leading. It counted Mo's clicks for 3 s after Mo left the
stage and returned.

| Mo's choice | Base | Head |
|---|---|---|
| Off | 4 clicks, icon on | 0 clicks, icon off |
| On | 5 clicks | 5 clicks |

## Mutations

Each one ran in a temp copy. The unchanged copy is green.

| Change put back | Red cases |
|---|---|
| M1 a song change turns the solo choice off | S1 S3 |
| M2 leaving the stage clears the band's off | B1 B4 B6 B7 |
| M3 a tempo set later does not start the click | S3 |
| M4 one off choice for the whole phone | B4 B7 S5 |
| M5 a Settings change drops the stored off | B7 |
| M6 deleting the account leaves its off | B7 |

## Other checks that drive the metronome

- Green at the head: mirror, privacy, song-import, settings-panel, ux-layout-fix, ux-collapse-everywhere, beat-red, bar,
  band-song-open, chord-edit, live-scroll-sync, live-stage-controls, teach-screen, ux-gig-view, ux-theme-sweep, save-on-exit,
  delete-account-wipe, move-songs.
- `check:ux-metronome-sheet` has one red case on this laptop, a pinned chord position at 390 px (112.00 against 109.59). The base
  fails with the same numbers, so this change did not cause it.
- `check:song-start` S11 and `check:one-copy` were red once at the head. A Worker run I had stopped left generated files in
  `worker/.wrangler/tmp`, and `check:one-copy` reads that folder. I removed those files and both passed.
- `check:portable` was red once, on a person's name in my source comment. I removed the name and it passed.

## Evidence

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_metronome-choice-persist_20261230-020959/tool-logs`. The mutation and probe
scripts are in `proof/` beside that folder.

| Objective | Proof | Result | Log |
|---|---|---|---|
| Red on the base | `check:metronome-choice` on `177c5be0`, exit 1, red B1 B4 B6 B7 S1 S3 | PASS | `20261230-023936-931-choice-base-final.log` |
| Every required case red on the base | B2 and S4 were already green there | FAIL | `20261230-023936-931-choice-base-final.log` |
| Follower off, leaves, returns: still off | B1 at the head, exit 0 | PASS | `20261230-023935-897-choice-final2.log` |
| Follower on, leaves, returns: still on | B2 at the head | PASS | `20261230-023935-897-choice-final2.log` |
| Solo on, next song has a tempo | S1 at the head | PASS | `20261230-023935-897-choice-final2.log` |
| Solo on, no tempo, then a tempo | S3 at the head | PASS | `20261230-023935-897-choice-final2.log` |
| No tempo never starts the click, no error | S4 at the head | PASS | `20261230-023935-897-choice-final2.log` |
| Band song change keeps off and on | B5 and B6 at the head | PASS | `20261230-023935-897-choice-final2.log` |
| Mutations go red | 6 of 6 red, unchanged copy green | PASS | `20261230-023937-930-mutation-final.log` |
| Real app, leave and return | probe exit 1 on the base, exit 0 at the head | PASS | `20261230-022149-973-probe-return-base.log`, `20261230-022149-974-probe-return-head.log` |
| build | exit 0 | PASS | `20261230-024228-261-build-final.log` |
| check:portable | exit 0 | PASS | `20261230-023859-1290-portable-final.log` |
| check:one-copy | exit 0 | PASS | `20261230-023857-1228-one-copy-final.log` |
| check:metronome | exit 0 | PASS | `20261230-023903-1319-metronome-final.log` |
| check:metronome-start | exit 0 | PASS | `20261230-022044-805-metronome-start-head.log` |
| check:gig-mode-sync-fixes | exit 0 | PASS | `20261230-022353-1234-gig-sync-head.log` |
| check:metronome-icon | exit 1, four cases, REPIN-NEEDED | FAIL | `20261230-022044-807-metronome-icon-head.log` |
| The same four cases on the base | exit 0 each | PASS | `20261230-022651-558` to `-560` and `20261230-022702-660`, `icon-base-*.log` |
| Full `npm run verify` and CI on Linux | not run, the brief rules out the full run and the branch is not pushed | UNPROVEN | none |

## Review re-pin, Dec 30, 2026

Chief of Staff re-pinned the four `check:metronome-icon` cases above to Terry's Dec 30 rule. Evidence: `/workspace/mls-cooks/sync-build-20261229/metro-icon.log`, M26: "the song opened again is at off". M5 and M26 now expect the same song to reopen at beat dot only; M26 also checks that the dot flashes silently. M21 turns the carried-on metronome off before walking every state, and still checks every width. The "icon on gives last mode" case expects the next song to stay on in the last mode. The privacy description in `src/data-kinds.ts` now mentions the per-account band click choice kept on this phone. The REPIN-NEEDED item above is resolved by this change.
