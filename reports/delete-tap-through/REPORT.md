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
- `src/song-editor.tsx` DeleteSong only (d6b244c): Cancel and Delete get `style={TOUCH_SIZE}` (`{ minHeight: 44, height: "auto" }`, a
  constant just above DeleteSong). The Delete question is outside `.song-editor`, so `src/song-data-editor.css` `.song-data-actions button
  { height: 40px }` gave them 75x40 and 71x40 px, under the 44 px rule. This was so at the start head, and the CSS is not an owned file. The style
  sets size only, no color, so the buttons keep `var(--surface)`, `var(--text)` and `var(--danger)`.
- New `scripts/check-delete-tap-through.ts` and its `package.json` line.
- Rule flips (setup waits only, see below): `scripts/check-new-song.ts`, `scripts/check-song-text-size.ts`.

**Visible change, not in the brief's "Changes: none visible":** the Delete question's Cancel and Delete are 4 px taller (40 -> 44 px).
Nothing else a player sees changes; taps within 500 ms after a Delete that went through do nothing.

Why: the brief's two lines disagree for the one screen this fix touches. Its Rules say "44 px hit boxes", and the Delete question's buttons were
40 px tall at the start head. Its HANDOFF says "Changes: none visible". The turn-2 goal judge failed the 40 px buttons. The run's HANDOFF
(`runs\My-Lead-Sheet_delete-tap-through_20261214-173308\HANDOFF-s0.md`, step a) chose the fix: "give DeleteSong's two buttons
`style={{ minHeight: 44, height: "auto" }}` … Note that 'Changes: none visible' then becomes 'Delete sheet buttons 4 px taller', and say so in
REPORT … the fix is preferred." The design rules agree (context `topics\design-rules.md`: "Every tap target is at least 44px").

**Decided, not an open question:** the 44 px fix stays. It follows the repo's own pattern for this exact CSS rule: `src/learn-sheet.tsx:38-39`
("`.song-data-actions button` is 40 px high; min-height wins over it, so Close keeps the 44 px hit box", `style={{ minHeight: 44 }}`).
I checked for a way to meet 44 px with nothing visible changing, and there is none inside DeleteSong. A hit area larger than the drawn pill needs a
CSS pseudo-element, and the CSS file is not owned. A transparent top/bottom border would replace the high-contrast theme's visible
`--control-border: 2px solid #fff` (`src/tokens.css:270`), which is also a visible change. So the brief's "Changes" line now reads:
**Delete question buttons 4 px taller (44 px hit boxes); taps within 500 ms after Delete do nothing.** The brief's pass conditions
(DONE MEANS: each evidence row passes; REPORT.md starts with the HANDOFF and ends with the EVIDENCE table; Rules: 44 px, one line at 360 px,
theme tokens, light and dark) all hold.

Screenshots of the changed screen (5 widths x day/stage, taken by the layout case with a screenshot line added in a throwaway copy, removed
afterwards; log `…20261214-185542-474341-shots.log`, exit=0): `C:\Users\order\cooks\reports\delete-tap-through\shots\delete-question-<width>-<theme>.png`.
At 360 px, light and dark, both labels sit on one line and the buttons are inside the sheet, in theme colors (Delete in `--danger`).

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
- **poteto-mode:** the Skill tool turned down `pstack:poteto-mode` in both sessions: "cannot be used with Skill tool due to disable-model-invocation.
  Ask the user to run /pstack:poteto-mode themselves … Do not replicate this skill's workflow by other means". Only the user can start it, so I worked
  the brief directly. This is a limit of the tool, not a pass condition: the brief's DONE MEANS and evidence rows do not depend on it, and the
  tool forbids copying the skill's workflow by other means.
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
| c720434 | logs and mutants at 3b4ec9a |
| 63346c1 | check first: "Delete question" layout cases (10). The can't-write case now records its retry Delete in `lastDeleteAt`, so the next case waits out that shield |
| d6b244c | fix: DeleteSong buttons 44 px |
| (this commit) | report: logs at d6b244c; mutate.mjs, its results and the EC row moved out of the branch to `C:\Users\order\cooks\reports\delete-tap-through\` |

## The check (40 cases, real CDP touch, timing from page event times)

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
- **Delete question** (5 widths x day/stage = 10): the sheet is inside the screen. Cancel and Delete are each >= 44x44 px, their label is on
  one line (the text's client rects share one top), not cut off (scroll size <= client size), inside the sheet. The background equals a
  probe's `var(--surface)` in the same sheet; Cancel's text equals `var(--text)` and Delete's equals `var(--danger)`. Then it taps Cancel.
  This proves the 44 px, one-line-at-360 and theme-token rules for the only UI this brief touches.

## Red on the old code, by name

Delete question cases (63346c1 check against c720434 src, i.e. before d6b244c): exit=1, 10 of 10 FAIL "Cancel is 75x40 px, at least 44x44", the
other 35 ok. Log: `…\20261214-183331-473739-red-44-before-fix-2.log`. (The first run, `…183249-473707-red-44-before-fix.log`, had 360 day fail
"the More menu did not come within 5000 ms": the can't-write case did not record its retry Delete, so the next More tap fell inside that shield.
Fixed in the check at 63346c1 before commit.)

Shield cases:

The final check against the start-head `src/hooks.ts` + `src/song-editor.tsx` (scratch tree, 0a985a9 with base src): exit=1, 30 of 30 FAIL.
Each triple-tap case fails "My Songs is still on screen; no song opened". Each 600 ms case fails "My Songs is on screen before the tap".
The listener cases fail "the shield adds 3 capture listeners (0)" and "still there at 471 ms". The held cases fail "the held press is on a My Songs row"
(the 2nd tap had already opened a song). Cancel and can't-write fail at their last step, "the Delete that goes through shields":
their guard steps (no shield on Cancel or a failed write, the next tap works at once) pass on the old code, as they should.
Log: `C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-175638-472339-final-red-old-src.log`.
The first commit's run: `...\20261214-173833-471631-red-old-code.log` (28/28 FAIL).

## Green, 3 runs at d6b244c (src as shipped)

`dtt-green-1/2/3`: exit=0, `all ok`, 40 ok and 0 FAIL each (`…\20261214-183421-473805-dtt-green-1.log`, `…183459-473838-dtt-green-2.log`,
`…183528-473868-dtt-green-3.log`). Before the layout cases, 3 runs were green at 3b4ec9a (`…181645-473163-head-green-run1.log`, run2, run3).

## Bite proof per case (mutate.mjs and results in C:\Users\order\cooks\reports\delete-tap-through\)

Run in a scratch worktree at d6b244c (`C:\Users\order\AppData\Local\Temp\dtt-mut3`, junction removed with `rmdir`, then `git worktree remove`).
Results: `mutate-results-d6b244c-run1.txt` (M0 to M12) and `mutate-results-m12.txt` (M12 rerun). M0 control: exit=0, 0 FAIL. 12 of 12 mutants killed.
The q wrapper for the full run was stopped at the 10-minute background limit after the last mutant (M9) had written its result. The scratch tree
was clean afterwards (`git status --porcelain` empty).

| Mutant | Cases that go red |
|---|---|
| M1 no `shieldTaps()` call | triple tap 11, 600 ms 11, listener 3, held 2, Cancel 2, can't write 1 (30) |
| M2 shield before the write (so also on a failed write) | can't write: "a failed Delete adds no listener"; 1 Delete question (its More tap lands in that shield) |
| M3 timer never removes it | triple tap 12, 600 ms 11, listener 3, Cancel 2, can't write 1, Delete question 10 (39) |
| M4 1000 ms | 600 ms 11, listener 2, Cancel 1, can't write 1 |
| M5 100 ms | triple tap 13 (11 + held 2), 600 ms 11, listener 3 |
| M6 no pointerdown | held 2 (hold menu opens), listener 3, Cancel 2, can't write 1 |
| M7 click only | held 2, listener 3, Cancel 2, can't write 1 |
| M8 Cancel shields too | Cancel 2; Delete question 5 (the shield eats the next case's taps) |
| M9 bubble phase | 600 ms 11 (the capture-flag remove misses it), listener 3, held 2, Cancel 2, can't write 1 |
| M10 `TOUCH_SIZE = {}` (buttons back to 40 px) | Delete question 10: "Cancel is 75x40 px, at least 44x44" |
| M11 hard-coded `color: "#d00000"` | Delete question 10: "Cancel text is var(--text)" |
| M12 labels wrap (`width: 44, padding: 0, word-break: break-all`) | Delete question 10: "Cancel is on one line". The first M12 used `width: 48`, where "Cancel" still fits on one line, so it survived. I tightened the mutant, not the check. |

Per required case: triple tap (M1, M5), 600 ms (M3, M4), Cancel (M8), listener removed (M3, M4, M5), can't write (M2), held (M6, M7),
Delete question 44 px (M10), theme colors (M11), one line (M12).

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

All at d6b244c (the src and checks as shipped; the commit after it changes only this report and FIX-PROOF.txt):

| Command | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261214-183412-473776-build.log |
| npm run check:delete-tap-through (x3) | 0, 0, 0 | 20261214-183421-473805-dtt-green-1.log, 183459-473838-dtt-green-2.log, 183528-473868-dtt-green-3.log |
| npm run check:sheet-double-tap | 0 | 20261214-183557-473898-sheet-double-tap.log |
| npm run check:hold-my-songs | 0 | 20261214-183607-473928-hold-my-songs.log |
| npm run check:unsaved-edit-guard | 0 | 20261214-183807-473958-unsaved-edit-guard.log |
| npm run check:new-song | 0 | 20261214-183843-473988-new-song.log |
| npm run check:song-text-size | 0 | 20261214-183953-474018-song-text-size.log |
| npm run check:one-copy | 0 | 20261214-184139-474048-one-copy.log |
| npm run check:chords (CLAUDE.md top rule 1: d6b244c touches layout) | 0 | 20261214-185421-474228-chords-head.log (at e0be28f, same src as d6b244c) |

The same set was green at 3b4ec9a too (`…181637-473131-head-build.log` through `…182159-473428-head-song-text-size.log`).

The early `red1` / `red-old-code` runs (exit 1) at 9664e5a, and the `red-44-before-fix*` runs (exit 1) on c720434 src, are the planned
red-on-old-code runs the brief asks for. They are not pass conditions.

`npm run lint`: package.json has no lint script.

## Notes and questions

- The Delete question's buttons measured 75x40 and 71x40 px (`.song-data-actions button { height: 40px }` in `src/song-data-editor.css`). Fixed
  inside DeleteSong (d6b244c). Other sheets that use `.song-data-actions` outside `.song-editor` may have the same 40 px buttons. I did not
  check them: they are not this brief's files. Fixing it once in that CSS rule would be the general fix, for a brief that owns it.
- A stacked press that starts inside the window but lifts after it is not eaten at the lift. With pointerdown eaten, nothing on the row has started,
  so the lift acts like a fresh tap. The held case pins only that no hold menu opens.
- Path jail: my first scratch worktree landed at `C:\Users\order\AppData\Local\Tempdtt-mut` (a missing path separator), outside the temp folder.
  The hook did not block it. I removed it at once (junction first with `rmdir`, then `git worktree remove`) and recreated it at `%TEMP%\dtt-mut`.
- The two re-pins each carry the same small in-page wait (`shieldOver`, 1 line) inline, because the brief owns no shared scripts helper.
  `check:one-copy` stays green (exit=0, `…20261214-181559-473066-one-copy.log`). If a third check needs it, it should move to a shared scripts file.
- Diff scope: the branch's `reports/delete-tap-through/` holds only REPORT.md and FIX-PROOF.txt. mutate.mjs, the mutant results and the EC row file
  are in `C:\Users\order\cooks\reports\delete-tap-through\` (outside the repo, inside the writable area).

## Proposed EDGE-CASES.md row

The CoS should paste it after the last row in EDGE-CASES.md with the next free id. It was EC-230 when written. On Dec 14 EDGE-CASES.md ended at EC-220,
and pending report rows claimed up to EC-229, so grep the id before pasting. There is a copy at `C:\Users\order\cooks\reports\delete-tap-through\EDGE-CASES-row.md`.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-230 | A button whose tap swaps the screen at once (Delete sends the page to My Songs) lets the same finger's fast second or third tap land on whatever is now under it: a My Songs row opened the next song. A stacked press that stays down would start the row's 500 ms hold menu. The shield must start only after the action went through (never on a failed write or Cancel, so a retry works at once), must eat pointerdown as well as pointerup and click, and must remove itself. | VET3 V3-14; src/song-editor.tsx DeleteSong.remove, src/hooks.ts shieldTaps | check:delete-tap-through "triple tap", "600 ms", "listener removed" (DevTools listener count), "triple tap held", "Cancel", "can't write" | Any tap that changes route or swaps a sheet for a list under the finger (Delete, Save, Add, Yes delete), shieldTaps, useHold/useHoldMenu rows, or a check that taps within 500 ms after a Delete confirm |

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| no tap-through | check:delete-tap-through "triple tap" (11 cases, plus "triple tap held" 2), 3 green runs at d6b244c; red on old code | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-183421-473805-dtt-green-1.log (red: 20261214-175638-472339-final-red-old-src.log) |
| normal taps after | check:delete-tap-through "600 ms" (11 cases), plus Cancel 2 and can't write 1 for "next tap works at once" | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-183459-473838-dtt-green-2.log |
| no leak | check:delete-tap-through "listener removed" (3 cases, DevTools listener count, gone >= 500 ms and seen last < 550 ms) | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-183528-473868-dtt-green-3.log |
| rules: 44 px, one line at 360 px, theme tokens, light and dark | check:delete-tap-through "Delete question" (10 cases: 5 widths x day/stage); red 10/10 before d6b244c; mutants M10/M11/M12 killed | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-183421-473805-dtt-green-1.log (red: 20261214-183331-473739-red-44-before-fix-2.log) |
| other briefed checks + build | build, sheet-double-tap, hold-my-songs, unsaved-edit-guard, new-song, song-text-size, one-copy: exit=0 at d6b244c | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\ (20261214-183412 through 20261214-184139, see Briefed runs) |
| chords stay over their syllable (CLAUDE.md rule 1) | check:chords exit=0, 15584 chords over their syllables, 240 views | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_delete-tap-through_20261214-173308\tool-logs\20261214-185421-474228-chords-head.log |
