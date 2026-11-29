## HANDOFF
GOAL: A player can reorder songs in a personal setlist by dragging a row with a mouse or a finger, and with the keyboard, and the new order is stored and still there after a reload.
DECIDED: Opus 5.5 (`claude-opus-5-5`), effort high, branch `cook/setlist-reorder-drag` off `origin/mls-int-20261113` (f7a4716). A finger keeps the 500 ms still hold (`HOLD_MS`), and a move of 10 px (`MOVE_LIMIT_PX`) inside it still drops the press, so a swipe scrolls and a tap moves nothing. A mouse press now lifts the row as soon as it moves 10 px, instead of being cancelled (`dragPress` records the pointer type; `dragMove` lifts when `liftOnMove`). A still mouse hold also lifts the row, as before. A pen follows the finger rule. Keyboard ArrowUp/ArrowDown is unchanged.
REJECTED: a new setlist screen; changes to Show code, Live Next/Prev or band setlists (no shared handle is involved and no case there went red); removing the keyboard path; treating a mouse drag as a stand-in for a finger (each has its own case); telling testers to hold still.
DONE MEANS: met. B45 (mouse drag) fails on the head because the move cancels the press (`lifted=false after 45 ms`), and passes on this head. B46 (finger, 360 and 390 px), B47 (tap or click) and B48 (ArrowDown then ArrowUp) pass on both. Each goes red on a mutation that drops its behavior. The order survives a reload in B45, B46 and B48. `npm run build`, `check:setlist-builder`, `check:portable` and `check:one-copy` exit 0 three runs in a row. There is no lint script. VERIFY.md has no open P0 to P2.
SOURCE: DataMuse report `/workspace/switchboard-ops/relay/mls-battery-chaos-datamuse-2026-11-29.md` (C6, D1, earlier B5), board `m_mx1letfwa4f082a6f4`, Nov 29 2026; `src/setlist-builder.tsx`, `src/setlist-builder-model.ts`.
NEEDS TERRY: none. Terry t827u (Nov 29 2026 1:59 AM ET) pre-approved fixing what DataMuse finds.
STATUS: Done on `cook/setlist-reorder-drag`, committed, not pushed (the runner pushes `cook/*`).

## Commits

1. `356131f` check:setlist-builder: B45-B48 mouse drag, held finger, tap, arrow keys (tests only). 309 lines added, 0 removed. No file under `scripts/` changed after it.
2. `8a7c8a5` setlist builder: a mouse that moves 10 px lifts the row instead of cancelling the press (`src/setlist-builder-model.ts`, `src/setlist-builder.tsx`, one `cursor: grabbing` line in `src/setlist-builder.css`).
3. The last commit: VERIFY.md and this REPORT.md, with the HANDOFF in its body.

## The cases (all in `check:setlist-builder`; no new `check:*` name)

All run in real headless Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`; this laptop's `CHROME`
pointed at Edge, so the runs set it to Chrome). The phone is signed out (after B13). The songs are the check's made-up
songs. Each expected order is worked out in the check (`expectMove`), not read from the app.

- **B45 a mouse drag moves the song and keeps it.** 1280 x 800, touch emulation off, CDP mouse events. A pointerdown watcher
  asserts every press was `mouse`. Press the handle, move 17 px or more on the first step (checked to be 10 px or more),
  and assert the row is lifted at once, under 500 ms. Then drop it below the third row. Then a drag on the row's song
  words, last song to the top. Then Escape mid-drag: the builder stays open, no row stays lifted, and a later button-up
  move lifts nothing. Each step checks the screen and the stored `songRefs`. No fetch during the reorder. After a reload
  the order is the same on the Setlists screen and through the real reader. Song ids are unchanged.
- **B46 a held finger drags the song at 360 and 390 px and keeps it.** 360 x 800 and 390 x 844, touch emulation on, CDP touch
  events, press on the handle. Asserts a still 650 ms hold lifts the row before any move, then the drag to the top. It
  checks the stored order and that every press was `touch`. No fetch, and the order holds after a reload, at each width.
- **B47 a short tap or click moves nothing.** At 1280 px: a mouse click on the handle, a click on the row, and a click that
  wobbles 3 px. At 360 px: a finger tap on the handle and one on the row. After each, a wait past the hold time, then:
  nothing lifted, the screen and the stored order unchanged, and the same after a reload.
- **B48 arrow keys on the handle move the song both ways and keep it.** Real `Input.dispatchKeyEvent` ArrowDown on handle 0,
  stored, focus follows the moved song, reload. Then ArrowUp on handle 2, stored, focus follows, reload.
- **B1 to B44 kept**, including B3 hold and drag, B4 a swipe is not a drag, B5 keyboard and cancel, B26 a long drag scrolls
  the list, and B28 a sync in the middle of a drag moves nothing.

## Fail before, pass after

| case | f7a4716 code + 356131f cases | 8a7c8a5 |
| --- | --- | --- |
| B45 a mouse drag moves the song and keeps it | FAIL: `a mouse press on the handle that moves 10 px lifts the row at once, not after a 500 ms hold (lifted=false after 45 ms)` | ok |
| B46 a held finger drags the song at 360 and 390 px and keeps it | ok (pin) | ok |
| B47 a short tap or click moves nothing | ok (pin) | ok |
| B48 arrow keys on the handle move the song both ways and keep it | ok (pin) | ok |
| B1 to B44 (44 cases) | ok | ok |

Totals: head 47 ok, 1 FAIL, exit 1. This head: 48 ok, exit 0. The pins and their red mutations are in VERIFY.md (M1 to M5).

## Checks

Three runs in a row on 8a7c8a5 (`/tmp/mut/green3.sh`, one after another, one Chrome at a time):

| run | `npm run build` | `check:setlist-builder` | `check:portable` | `check:one-copy` |
| --- | --- | --- | --- | --- |
| 1 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |
| 2 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |
| 3 | exit 0 | exit 0, 48 ok, 0 FAIL | exit 0 | exit 0 |

There is no `lint` script in package.json.

Not run: the full `npm run verify` (every `check:*`). The brief names four checks, and the auth-family checks need the
flock this Windows laptop does not have. The builder is only mounted from `src/library-lists.tsx`. Two other checks
open it to tap Show code, and both were run once on this head: `check:setlist-code` exit 0 (11 ok), and `check:join-links` exit 0 (14 ok).

## Leftover risk

- P3: a mouse pressed within 10 px of the window edge and let go outside the window, before any lift, sends the page no
  `pointerup`. The hold timer then lifts the row with the button up, until the next click or Escape. The head behaves
  the same way: its hold was its only path. Not fixed, because the cases are frozen after commit 1 and the fix would
  ship untested.
- Pen input keeps the finger rule (a 500 ms hold). No case uses a pen, and DataMuse reported none.
- On a laptop with a touch screen, a finger still needs the hold. A mouse on the same laptop drags at once.
- The checks ran on Windows 11 with Google Chrome headless, not on the Linux `/usr/bin/google-chrome` default.

## pstack skills

`/pstack:poteto-mode` was asked for first. The Skill tool refused it ("disable-model-invocation: ask the user to run it"),
so the session ran without it. No other pstack skill was loaded.
