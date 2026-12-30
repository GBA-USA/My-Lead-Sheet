# live-return

Goal: from any screen, a musician gets back to the live session in one tap, by a row in the ☰ menu or a button beside
their initial. Every entry point reads "Live".

Both ways work for a player, a leader and a guest. The branch is not fully green by the brief's own list, for two reasons
that this cook may not fix:

1. **REPIN-NEEDED.** The brief asks for the new label and also asks for `check:live-banner` and `check:settings-panel` to
   stay green, but both find the buttons by the old words. With only those words changed (`repin.patch`) both pass 3 of 3.
2. **`check:live-return` has one red case, `follower-off`, until PR #363 merges.** A follower who turned the click off gets it
   back after leaving the stage. That is how the base works (`src/metronome-view.tsx:57`), and that file was off limits.
   With #363 merged in a scratch tree the case passes.

## What changed for the player

- The ☰ menu starts with "Live" and the gig's name, one row per live session.
- A pill with a dot and "Live" sits left of the initial. With one session, a tap enters it. With several, it opens the menu.
- In a session, only that session is offered. On its stage neither control shows. The strip's ✕ does not hide them.
- A leader who steps away still leads. Nothing is sent when they leave or come back.
- The strip's "Join gig" and the band page's "Join Live" now read "Live". The strip's words are "<gig> is live".

## Things to know

- **A player's first gig takes one more tap.** The app asks its click question once per account, as before.
- **A− and A+ leave the song header below 480 px while Live shows.** Without that the title cannot keep 80 px. Text size is
  still in Settings.
- **Below 390 px on a song page the pill is the dot alone**, as the brief allows. When the song's bar folds, the initial is
  hidden there, so Live is at the right end.
- **Known gap for guests.** A guest who opens the app fresh on the Guest pass page sees no Live until they open the gig.
  That page asks the server nothing today, and the brief allows no new requests.
- **A double tap can no longer enter twice.** A second tap or another pick while the setlist downloads drops the first one.
- **Two texts still say "Join gig":** the privacy text at `src/data-kinds.ts:269` (PR #363 is open on it), and
  `docs/FEATURE-MAP.md` and `docs/gig-drills.md`. None were in this brief's files.

## REPIN-NEEDED

`git apply reports/live-return/repin.patch` changes "Join Live" to "Live" in `check-live-banner.ts` and "Join gig" to "Live"
in `check-settings-panel.ts`. No assert, wait or case changes. I did not apply it here.

These checks also hold the old words. I did not run them after the rename, so expect some to go red:
band-chart-room, gig-check-in, gig-corners, gig-mode-sync-fixes, guest, leader-drawer, live-bar-slim, live-choice,
live-key-lock, live-scroll-sync, live-session-menu, live-speed-pill, live-stage-controls, metronome-icon, metronome-start,
mirror, p4-pins, stage, update-now. `check-mirror.ts` also pins the strip's words.

I ran all 19, plus `check:song-import`, on the feature without the rename. 16 passed the first time. The other four:

| Check | First run | What it was |
|---|---|---|
| metronome-start | G1: App.tsx had 426 lines, the base 423 | My regression. Fixed in 167bea77, and the check is green. |
| gig-mode-sync-fixes | S2: synced after 14.0 s | Fails on the base too (5.3 s). Green here on the rerun (1.0 s). |
| mirror | case 1, a 1 ms bound, with five checks running at once | Green on the rerun, here and on the base. |
| guest | the pass ended while Zoe Finch was in the band chat | Red in 2 of 3 runs here and 0 of 1 on the base. I read it as an old flake: three CI runs on other branches failed the same way (51539021714, 51913677282, 52001463472), and that player has an account, so the guest change here does not reach them. |

## Mutations

| Taken out | Result |
|---|---|
| The pill | `joined` and `one-live` red: "has no Live button" |
| The menu rows | `joined` and `one-live` red |
| Remembering which gigs ended | `ended` red: the controls stay past 2 s |

## Runs that failed on the way

- The `screens` case failed once in five runs. The band page takes a player into the first live gig the server lists, the
  ids that order them are random, and the case assumed which one. It now opens the gig first (9700cf5b). No assert changed.
- `check:ux-theme-sweep` exited 1 once after all 10 cases passed: the shared test server crashed at `scripts/chrome.ts:65`
  (`ERR_HTTP_HEADERS_SENT`). That code is the same on the base. The six runs after it passed.

## Not proven

- CI Deep verify on Linux has not run, because this cook may not push.
- No real phones were used. All runs are headless Edge on the laptop.

## HANDOFF

Commits: ac4b45da (the check, red on base), 5f8d1b7f and e8f4d8d5 (the feature), b7a91d58 (the rename), 9700cf5b (the
`screens` case), 167bea77 (App.tsx line cap). Merge #363 first, then apply `repin.patch` and re-pin the listed checks.

Logs are in `C:/Users/order/cooks/runs/my-lead-sheet_live-return_20261230-034908/tool-logs/`.

| Objective | Proof | Result (PASS/FAIL/UNPROVEN) | Log path |
|---|---|---|---|
| Menu row and header pill return to the live session | `check:live-return` on 167bea77, 3 runs | FAIL: 15 of 16 cases pass 3 of 3. `follower-off` is red until PR #363. All follower cases pass 3 of 3 with #363 merged in | live-return.log |
| Fail before | The same check on ac4b45da | PASS: 13 cases red for "has no Live button" | 20261230-0357\*-base2-0..4.log |
| Header fits at five widths, both themes, including Guest | `screens`, 3 runs, and reports/live-return/\*.png | PASS | live-return.log |
| Leader leaving and returning sends no stop | `leader-away`, 3 runs: 0 messages sent, no gap in the click or scroll | PASS | live-return.log |
| No added server requests | Live-list calls in 300 s: base 10, after 10 | PASS | live-return-cost.log |
| Build, portable, one-copy green (3x) | exit 0 each, 3 runs | PASS | gates.log |
| nav-hamburger, a11y-basics, ux-theme-sweep (3x) | exit 0 each, 3 runs | PASS | gates.log |
| live-banner, settings-panel (3x) | As they stand they fail on the old label. With `repin.patch`, exit 0 each, 3 runs | FAIL, REPIN-NEEDED | gates.log; unpatched: 20261230-042953-2112-renamed-banner.log, 20261230-042955-2157-renamed-settings.log |

pstack skills loaded: poteto-mode, the Claude Code adapter, playbooks/feature.md, and the principles
test-behavior-not-implementation, laziness-protocol, model-the-domain and prove-it-works.
