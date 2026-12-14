## HANDOFF
GOAL: Extra fast taps after Delete never open the next song.
DECIDED: Opus high, after existing-song-cancel-ask (same file). After removeOwnSong succeeds in DeleteSong.remove (src/song-editor.tsx:849-852; never on the failed path at :850, so a retry tap works at once) start a short tap shield: one new hooks.ts export that swallows click and pointerup in the capture phase for 500 ms, then removes itself; the list underneath ignores the stacked taps. Same idea as setlist-tap-guard (PR 238).
REJECTED: delaying the delete or the route change; a global always-on guard.
Ruled out: setlist delete (already guarded); D6 Save/Add (fixed).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-14 (board P2d, Quality): DeleteSong song-editor.tsx:845-869 sets #/songs at once; the stacked tap lands on the next row (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: none visible; taps within 500 ms after Delete do nothing.

# delete-tap-through: REPORT

Branch `cook/delete-tap-through` off `origin/mls-int-20261113` at 1e79447, laptop (Windows, Edge headless). Not pushed.

## What changed

- `src/hooks.ts`: one new export, `shieldTaps()` (plus its `TAP_SHIELD_MS = 500` constant). It adds window capture listeners for
  `pointerdown`, `pointerup` and `click` that `preventDefault` and `stopImmediatePropagation`. After 500 ms a timer removes them.
- `src/song-editor.tsx` DeleteSong only: `remove()` calls `shieldTaps()` after `removeOwnSong` returns true and before
  `location.hash = "#/songs"`. The failed path (`return setFailed(true)`) and Cancel start no shield.
- New `scripts/check-delete-tap-through.ts` and its `package.json` line.
- Rule flips (setup waits only, see below): `scripts/check-new-song.ts`, `scripts/check-song-text-size.ts`.

Nothing a player sees changes. There is no new UI, so the 44 px, one-line-at-360 and theme-token rules have nothing new to apply to.

## Decisions and deviations

- **pointerdown is shielded too (the brief said click and pointerup).** My Songs rows use `useHold` (`src/library-lists.tsx` SongRow,
  `useHoldMenu`). A stacked tap whose finger stays down would start the row's 500 ms hold, and the row's hold menu would open on the next song.
  The case "triple tap held" pins this: mutant M6 (pointerup and click only) turns both held cases red. Swallowing only pointerup
  does not leave a stuck half press, because touch pointerleave still ends it. I checked that first, and it is not the reason.
- **No per-event time test.** A first version let an event through when its `timeStamp` was past the window, in case the page was busy.
  No case could prove that line (mutant M10 survived), so I removed it (0a985a9). The shield is a plain 500 ms timer, as briefed.
- **Line numbers moved.** At the start head DeleteSong is at `src/song-editor.tsx:857` and `remove()` at :861-864. The brief cited :849-852
  and VET3 cited :845-869. The bug was as VET3 describes: at the start head `remove()` sets `#/songs` at once. Commit 9664e5a reproduces it
  (every triple-tap case red with "no song opened").
- **poteto-mode:** the Skill tool turned down `pstack:poteto-mode` (disable-model-invocation; only the user can start it). I worked the brief directly.
- **VET3 source** (`/workspace/groovist-qa-2026-12-14/VET3.md`) is a box path, not on this laptop. I re-read the code it names at the start head instead.

## Commits (oldest first)

| Commit | What |
|---|---|
| 9664e5a | new check first, red on the old code (28/28 cases at that point) |
| 8492426 | check: each case starts once the last Delete's 500 ms are over (test order only) |
| a7e4bd1 | fix: `shieldTaps` + DeleteSong call |
| 2ccff85 | rule flip: check:new-song setup waits |
| 44a96e8 | check: new case "triple tap held" (red on old code, kills M6) |
| 0a985a9 | fix: drop the per-event time test (M10 survived) |
| 6715b77 | rule flip: check:song-text-size setup waits |
| 2a9877c | this report and its proof files |
| 3b4ec9a | `TAP_SHIELD_MS` made module-private, so hooks.ts adds one export (`shieldTaps`) as briefed; mutant patterns follow |

## The check (30 cases, real CDP touch, timing from page event times)

A recorder is the first window capture listener (added before the app runs). It logs each pointerdown, pointerup and click with
`event.timeStamp`, so every bound is a page time. The waits are in-page frame waits (`until`, `untilPageTime`) and `settle()`
before any measured tap, with no fixed sleeps. Listeners are counted by DevTools `DOMDebugger.getEventListeners` on `window`.

- **triple tap** (5 widths x day/stage + 390 reduced motion = 11): tap Delete. As soon as a My Songs row is under the finger, tap again,
  then tap a third time at 300 ms. Asserts: the 2nd tap is in (0, 300) ms, the 3rd in [300, 500) ms, both on a My Songs row; the hash is still `#/songs`; the song is gone;
  no menu or sheet is open.
- **600 ms** (11): at 600 ms after Delete or later, a tap at the same point opens the row under it (hash = that row's href); the gap is in [600, 2600) ms.
- **listener removed** (3): Delete adds exactly 3 capture listeners. They are still there at about 420 ms (read < 500). They are gone at >= 500 ms (lower bound) and
  were last seen before 550 ms (upper bound), at 390 day and 1280 stage. Nothing comes back by 1.5 s.
- **triple tap held** (2): the third press starts in [300, 500) ms on a row and stays down until 1.1 s. No hold menu opens.
- **Cancel** (2, 360 stage and 1280 day): Cancel adds no listener. A tap on More within 500 ms of Cancel opens the menu. The Delete after it shields and deletes.
- **can't write** (1): `setItem` throws for the library, Delete shows the words, adds no listener, keeps the song. After a restore the next Delete
  tap within 500 ms deletes, and that Delete shields.

## Red on the old code, by name

The final check against the start-head `src/hooks.ts` + `src/song-editor.tsx` (scratch tree, 0a985a9 with base src): exit=1, 30 of 30 FAIL.
Each triple-tap case fails "My Songs is still on screen; no song opened". Each 600 ms case fails "My Songs is on screen before the tap".
The listener cases fail "the shield adds 3 capture listeners (0)" and "still there at 471 ms". The held cases fail "the held press is on a My Songs row"
(the 2nd tap had already opened a song). Cancel and can't-write fail at their last step, "the Delete that goes through shields":
their guard steps (no shield on Cancel or a failed write, the next tap works at once) pass on the old code, as they should.
Log: `C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-175638-472339-final-red-old-src.log`.
The first commit's run: `...\20261214-173833-471631-red-old-code.log` (28/28 FAIL).

## Green, 3 runs at the head 3b4ec9a

`head-green-run1/2/3`: exit=0, `all ok`, 0 FAIL each (`…\20261214-181645-473163-head-green-run1.log`, `…181712-473198-head-green-run2.log`,
`…181736-473231-head-green-run3.log`). The same 3 runs were green at 0a985a9 too (`final-green-run1/2/3`).

## Bite proof per case (reports/delete-tap-through/mutate.mjs, results in mutate-results.txt)

Run in a scratch worktree at the head 3b4ec9a (`%TEMP%\dtt-mut2`, removed after), log `…20261214-182344-473477-head-mutate.log`.
M0 control: exit=0. 9 of 9 mutants killed, with the same counts as the run at 0a985a9.

| Mutant | Cases that go red |
|---|---|
| M1 no `shieldTaps()` call | triple tap 11, 600 ms 11, listener 3, held 2, Cancel 2, can't write 1 (30) |
| M2 shield before the write (so also on a failed write) | can't write: "a failed Delete adds no listener" |
| M3 timer never removes it | 600 ms 11, listener 3, triple tap 10, held 2, Cancel 2, can't write 1 |
| M4 1000 ms | 600 ms 11, listener 2, Cancel 1, can't write 1 |
| M5 100 ms | triple tap 11, 600 ms 11, listener 3, held 2 |
| M6 no pointerdown | held 2 (hold menu opens), listener 3, Cancel 2, can't write 1 |
| M7 click only | held 2, listener 3, Cancel 2, can't write 1 |
| M8 Cancel shields too | Cancel 2 |
| M9 bubble phase | 600 ms 11 (the capture-flag remove misses it), listener 3, held 2, Cancel 2, can't write 1 |

Per required case: triple tap (M1, M5), 600 ms (M3, M4), Cancel (M8), listener removed (M3, M4, M5), can't write (M2), held (M6, M7).

## Rule flips (MAY-RE-PIN, setup waits only, asserts unchanged)

- `check:new-song`: red at a7e4bd1 with 2 FAIL ("6. a song written after the newest own song is deleted…" and "3. an untouched Edit…",
  both "timed out waiting for the song editor"). The `+ Add a song` click right after a Delete confirm fell inside the shield. The fix adds
  `shieldOver(deletedAt)` (in-page wait to 600 ms after the Delete tap) after each Delete confirm at the 3 mapped sites (:829-830, :883-884, :1082-1083).
  Green after: `…20261214-174759-472188-new-song-repinned.log` and `…20261214-180753-472761-final-new-song.log`, exit=0.
- `check:song-text-size`: green at a7e4bd1 (`…174550-472115-…`), then red at 0a985a9 with 1 FAIL: "S17 … song 805's A+ was not stored (null)"
  (`…180904-472832-final-song-text-size.log`). S17 opens song 805 and taps A+ right after deleting 803. Whether that lands inside 500 ms depends on
  timing, so it is caused by the shield, not a flake. Same `shieldOver` wait at the 3 mapped sites (:382-383, :415-416, :564-565).
  Green 2 of 2 after: `…181116-472995-song-text-size-repinned-1.log`, `…181259-473024-song-text-size-repinned-2.log`.

No other check went red. No REPIN-NEEDED.

## Briefed runs (all through `q`, logs in C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs)

All at the head 3b4ec9a:

| Command | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261214-181637-473131-head-build.log |
| npm run check:delete-tap-through (x3) | 0, 0, 0 | head-green-run1/2/3 |
| npm run check:sheet-double-tap | 0 | 20261214-181800-473264-head-sheet-double-tap.log |
| npm run check:hold-my-songs | 0 | 20261214-181813-473297-head-hold-my-songs.log |
| npm run check:unsaved-edit-guard | 0 | 20261214-182012-473350-head-unsaved-edit-guard.log |
| npm run check:new-song | 0 | 20261214-182050-473385-head-new-song.log |
| npm run check:song-text-size | 0 | 20261214-182159-473428-head-song-text-size.log |

`npm run lint`: package.json has no lint script.

## Notes and questions

- The Delete question's buttons measure 71 x 40 px (`.song-data-actions`), under the 44 px hit-box rule. This was already so at the start head. It is not in this
  brief's files (CSS) and not changed here.
- A stacked press that starts inside the window but lifts after it is not eaten at the lift. With pointerdown eaten, nothing on the row has started,
  so the lift acts like a fresh tap. The held case pins only that no hold menu opens.
- Path jail: my first scratch worktree landed at `C:\Users\order\AppData\Local\Tempdtt-mut` (a missing path separator), outside the temp folder.
  The hook did not block it. I removed it at once (junction first with `rmdir`, then `git worktree remove`) and recreated it at `%TEMP%\dtt-mut`.
- The two re-pins each carry the same small in-page wait (`shieldOver`, 1 line) inline, because the brief owns no shared scripts helper.
  `check:one-copy` stays green (exit=0, `…20261214-181559-473066-one-copy.log`). If a third check needs it, it should move to a shared scripts file.
- EDGE-CASES row: `reports/delete-tap-through/EDGE-CASES-row.md` (EC-230 when written; grep the id before pasting).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| no tap-through | check:delete-tap-through "triple tap" (11 cases, plus "triple tap held" 2), 3 green runs; red on old code | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-181645-473163-head-green-run1.log (red: 20261214-175638-472339-final-red-old-src.log) |
| normal taps after | check:delete-tap-through "600 ms" (11 cases), plus Cancel 2 and can't write 1 for "next tap works at once" | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-181712-473198-head-green-run2.log |
| no leak | check:delete-tap-through "listener removed" (3 cases, DevTools listener count, gone >= 500 ms and seen last < 550 ms) | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-181736-473231-head-green-run3.log |
