# VERIFY: setlist-reorder-drag, self-check pass 1 (head 8a7c8a5 fix, 356131f tests), base origin/mls-int-20261113 f7a4716

Self-check by the cook, not a fresh judge. P0 to P2 are searched for; P3 is noted as leftover risk. Pass 1 found no
P0 to P2, so no pass 2 was needed. Chrome is real headless Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`),
not Edge, which is what `CHROME` pointed to on this laptop.

## Result: no open P0, P1 or P2

| claim | evidence |
| --- | --- |
| The mouse drag case fails on the head for the cancel-during-hold reason | `check:setlist-builder` on f7a4716 code with the 356131f cases: `FAIL B45 a mouse drag moves the song and keeps it: a mouse press on the handle that moves 10 px lifts the row at once, not after a 500 ms hold (lifted=false after 45 ms)`. 47 ok, 1 FAIL, exit 1. The first 10 px+ mouse move hit `dragMove` while pressing and went back to idle. |
| It passes after the fix | 8a7c8a5: `ok B45`, 48 ok, `all passed`, exit 0 |
| The finger, tap and keyboard cases pass | B46, B47 and B48 pass on the head (pins) and on 8a7c8a5 |
| The pins can go red | Mutation table below: each pin goes red on a mutation that drops its behavior |
| The old setlist-builder cases still pass | All 44 cases from before (B1 to B44, including B3 hold and drag, B4 a swipe is not a drag, B5, B26, B28 a sync in the middle of a drag moves nothing, B29) pass on 8a7c8a5 |
| No check was weakened | `git diff f7a4716 356131f -- scripts/check-setlist-builder.ts` only adds lines: 4 names in `BROWSER_CASES` and the B45 to B48 block before the page errors check. No old line changed. No file under `scripts/` changed after 356131f. |
| The order survives a reload | B45 (mouse), B46 (finger at 360 and 390 px) and B48 (ArrowDown, then ArrowUp) each run `Page.reload` and read the order from the Setlists screen and from the real `loadLibrary` reader |
| Signed out, offline | B45 to B48 run after B13 signs out (B45 asserts there is no `leadSheetsBackupV2`). B45 and B46 assert that the page fetched nothing during the reorder (resource timing, cleared first). |
| No song is lost | B45 compares the stored song ids before and after |
| No trap | B45 presses Escape mid mouse drag: the builder stays open, no row stays lifted, a later button-up mouse move lifts nothing. B47 waits past the 500 ms hold after a tap and a click: nothing lifts. |

## Checks on 8a7c8a5, three runs in a row

`npm run build`, `check:setlist-builder` (48 ok, 0 FAIL), `check:portable` and `check:one-copy` all exit 0 in runs 1, 2
and 3. `check:setlist-code` (11 ok) and `check:join-links` (14 ok) also open the builder; both exit 0. No lint script.

## Mutations (`/tmp/mut/run.sh`; src restored with `git checkout` after each; `git status --porcelain` empty after)

| id | mutation | red |
| --- | --- | --- |
| head | f7a4716 app code (the bug itself) | B45 only (`lifted=false after 45 ms`) |
| M1 | `liftOnMove: true` (a finger lifts on a move too, like a mouse) | B4 a swipe is not a drag, B26 |
| M2 | hold timer 60 s (a still hold never lifts) | B46 (`360 px: a still 500 ms hold on the handle lifts the row`), and B3, B42, B5, B6, B22, B26, B15, B14, B18, B28, B29, B13 |
| M3 | hold timer 0 ms (a press lifts at once) | B4, B5. B47 stays green: a lift and drop in the same place moves nothing, which is what B47 asserts. The M5 row covers B47. |
| M4 | ArrowUp branch off | B48 (`ArrowUp moved the last song up one place`), B31 |
| M5 | let go ends only a lifted drag, so a tap leaves its press pending | B47 only (`a click on the handle: no row is lifted`): the hold timer lifts the row with the button up |

M2 and M3 first printed `MUTATION NOT APPLIED`: the pattern had LF and the worktree has CRLF (`core.autocrlf=true`).
They were rerun with one-line patterns. M5 joins its lines with the file's own line ending.

## What was looked at for P0 to P2

- `liftRow` now reads the pointer id and row from `activePointerRef`, not from the press closure. A new press resets
  that ref and calls `clearHold` first, so a hold timer never lifts with another press's pointer.
- A mouse lift runs `liftRow` (slots measured, pointer captured) before `computeOver`, so the first `over` uses fresh slots.
- The move guard ignores a `pointermove` from another pointer id while pressing. This only narrows what can drop or lift
  a press; B4 (swipe) still passes.
- Pointer type `pen` keeps the hold rule, like a finger.
- `check:one-copy`: no helper was copied. `liftRow` replaces two copies of the lift code, the old inline timer body.
- B40: every model export is still used.

## P3 (not fixed, noted)

- A mouse pressed within 10 px of the window edge and let go outside the window, before any lift, sends no
  `pointerup` to the page. The 500 ms hold timer then lifts the row with the button up, until the next click or Escape.
  This is the same on the head (its only path was the hold). Escape puts it down. Not changed here because the cases
  are frozen after commit 1 and the fix would ship untested.
