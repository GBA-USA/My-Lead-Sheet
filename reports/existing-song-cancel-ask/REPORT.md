## HANDOFF
GOAL: Cancel or Escape on an existing song with unsaved edits asks first instead of throwing the edits away.
DECIDED: Opus high. In cancel() (src/song-editor.tsx:395-398) an existing song with unsaved changes opens the same ask block new songs use (:771-786) with "Keep editing" (closes the ask, editor stays, nothing lost) and "Discard changes" (discard(): drops the kept copy, closes). No changes: closes at once as today. Escape while the ask is up = Keep editing (existing useEscape at :405).
REJECTED: changing the new-song Keep draft/Discard flow; changing pagehide/hide draft keeping (works, lane 1 R10); any Save change.
Ruled out: a new kept-draft chip (V3-16, F15); the Delete sheet (cook delete-tap-through).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-1 (Claude B FAIL 10): cancel() asks only when !song; discard() :399-402 (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: existing-song Cancel/Escape with edits shows the ask (buttons "Keep editing", "Discard changes"); new-song ask unchanged.

# existing-song-cancel-ask: REPORT

Branch `cook/existing-song-cancel-ask` off `origin/mls-int-20261113` (bb5c5f5). Laptop cook (Windows, Edge as `CHROME`). Not pushed.

| Commit | What |
|---|---|
| d452e0b | `check:existing-song-cancel` (new) and its package.json line, failing first: cases 1-4 and 6 red on the old code |
| 21c5da3 | The fix (src/song-editor.tsx), headless `edit.cancel()` (src/test-driver.ts), and the rule flips |
| d5bb0a9 | Prettier form of the new lines only (no behavior change) |
| (last) | This report, the EDGE-CASES row and the mutation script (reports/ only) |

## What changed

- `src/song-editor.tsx` `cancel()`: asks whenever there is a change to lose (`keptRef !== null && unsaved`), not only for a new song (`!song && ...`). With no change it still closes at once. `discard()` is unchanged: it drops the kept copy and closes.
- The ask block: on a saved song it says "Your changes to this song aren't saved yet. Discard them?" and offers **Keep editing** (accent colours, first, so it gets focus; it takes the question back) and **Discard changes** (`discard()`). A new song keeps Keep draft / Discard (or Keep editing / Discard when the phone is not keeping a copy), word for word as before. Escape with the question up was already `setAsking(false)`, which is Keep editing. A new `ASK_WORDS.edit` holds the sentence. Its wording deliberately avoids "haven't saved", the pattern that checks and the driver use to find the song page's kept-change note.
- `src/test-driver.ts` `edit.cancel()`: after Cancel, if the ask shows Discard changes, it taps it. So a headless `edit.cancel()` still means "throw the change away".
- Untouched: Save, pagehide/hide draft keeping, the new-song flow, the kept-change note on the song page, the Delete sheet.

## Required test cases (all in `check:existing-song-cancel`)

| Brief case | Case |
|---|---|
| Happy: title edit + Escape asks; Keep editing keeps the text | 1. escape asks |
| Cancel button: same ask; Discard changes closes; reload shows the saved song unchanged | 2. discard (stored row byte-equal before/after, no kept copy, no song-page note after reload, Edit reopens on the saved title) |
| No edits: Escape and Cancel close at once | 4. no edits (also: a change typed back to the saved title closes at once) |
| Escape with the ask up returns to the editor with the edit intact | 1. escape asks (second half: the change is intact and still kept on this phone) |
| New song: Keep draft/Discard as today | 5. new song unchanged here, and the full `check:new-song-draft` (green) |
| Paste from the start panel, then Cancel: ask; Discard changes leaves the song as it was | 3. discard after a paste |
| UI 360/390/768/1024/1280, light and dark, reduced motion | 6. screens: on screen, no sideways scroll, both buttons on one line and each on one text line, each ≥ 44 px and the top element at its center, Keep editing in the accent colours, no animation under reduced motion (360 px), no page errors |

Screenshots (outside the repo, from `EXISTING_SONG_CANCEL_SHOTS`): `C:\Users\order\cooks\reports\existing-song-cancel-ask\shots\ask-<width>-<day|stage>[-reduced].png` (12 files). I looked at 360 day and 360 stage: one line of buttons, theme colours, Keep editing focused.

## Red first, then green

- Old code (d452e0b, check only): exit 1, cases 1, 2, 3, 4 and 6 FAIL by name. Case 5 is green there on purpose: it guards behavior that must not change. Log `20261214-140826-453100-red-old-code.log`.
- Fixed code: green 3 runs in a row at d5bb0a9 (`final-existing-song-cancel` ×3, each exit 0).

## Bite proof (mutations), `reports/existing-song-cancel-ask/mutate.mjs`

Each mutation changes one spot of src/song-editor.tsx, runs the check, then restores the file byte for byte (the script ends "song-editor.tsx restored byte for byte"). Log `20261214-143122-454344-mutations.log`.

| Mutation | Red cases |
|---|---|
| M0 the old cancel() (`!song && keptRef !== null && unsaved`) | 1, 2, 3, 4, 6 |
| M1 a saved song asks even with no change | 4 |
| M2 the new-song ask shows the saved-song buttons | 5 |
| M3 Escape with the question up cancels again (no Keep editing) | 1, 5 |
| M4 Discard changes closes but keeps the kept copy | 2, 3, 4, 5 |
| M5 Keep editing not in the accent colours | 6 |

Every case goes red under at least one mutation. Under M0 (the old cancel()), every case but 5 goes red. Case 5 is red under M2, M3 and M4.

## Rule flips (MAY-RE-PIN only, setup only, no assert changed)

| Check | Site | Forced by | Proof it was forced |
|---|---|---|---|
| check:unsaved-edit-guard | `cancel` helper :174-177: after Cancel, tap Discard changes when the ask is up | Cancel on a changed saved song now asks | Before the flip: `FAIL 3b ... timed out waiting for the editor to close` (`20261214-141041-453206-pre-unsaved-edit-guard.log`; I stopped that run early once the cause was clear) |
| check:song-start | :355, :407, :421, :564 (the four pasted-song Cancels): wait for Discard changes in the ask, tap it, then the existing wait for the editor to close | same | Base check file on the fixed app: exit 1, S4/S5/S6/S10 "timed out waiting for editor closes", and S9 as a knock-on (it reads the chart S4 saves). `20261214-143510-454400-unpinned-song-start.log` |
| check:headless-edit, check:headless-driver | no script edit; `src/test-driver.ts` `edit.cancel()` answers Discard changes | same | Base test-driver on the fixed app: headless-edit exit 1 (HE2, HE5, HE6), headless-driver exit 1 ("no draft expected" after cancel). `20261214-143605-454442-base-driver-headless-edit.log`, `20261214-143623-454476-base-driver-headless-driver.log` |

The asserts at unsaved-edit-guard :327/:431/:471/:583/:605 and song-start :357-358 are unchanged. No REPIN-NEEDED.

## Briefed checks at d5bb0a9 (each through `q`, exit code as printed)

build 0, check:existing-song-cancel 0 / 0 / 0, check:unsaved-edit-guard 0, check:new-song-draft 0, check:new-song 0, check:song-paste 0, check:headless-edit 0, check:headless-driver 0, check:song-start 0. Logs: `20261214-1437..` to `20261214-1447..` `final-*.log`.

## Lint

package.json has no `lint` script, only `lint:report` (watch-only, always exits 0). It reports `5 errors, 3 warnings; format: 7 files differ` on the changed files. The delta against base is zero for ESLint: src/song-editor.tsx has the same 8 problems (5 errors, 3 warnings, at lines this change does not touch) at base and head, and every other changed file has 0. For Prettier, every touched file except the new ones already differs at base. My lines in them now add no Prettier difference, except the one package.json line: it follows the file's existing non-Prettier style, and only the brief's one line is allowed there. The two new files (the check and mutate.mjs) pass `prettier --check`. Log `20261214-142240-453579-lint-report-head.log`.

## Notes and questions

- `/pstack:poteto-mode`: the Skill tool refuses it (disable-model-invocation, user-invoke only). I worked the brief without it.
- The VET3 source path `/workspace/groovist-qa-2026-12-14/VET3.md` is a box path, not on this laptop. I re-read cancel()/discard() at the start head (bb5c5f5): `cancel()` was at :395-398, asking only when `!song`, as VET3 V3-1 says.
- Edge: for a saved song, `unsaved` is false when the whole chart is cleared, because an all-space chart is nothing to keep (the existing rule; check:unsaved-edit-guard 6 / HE6). So Cancel with an emptied chart still closes at once and does not ask. I left this alone: changing `unsaved` would also change pagehide keeping, which the brief rejects.
- Besides cancel() and the ask block, src/song-editor.tsx gained one `ASK_WORDS.edit` entry (the ask's sentence) and comment updates on `asking` and `cancel`. Nothing else in the file changed.
- EDGE-CASES row: `reports/existing-song-cancel-ask/EDGE-CASES-row.md`, claimed id EC-223 (EC-222 is taken by guest-pass-cap's pending row).

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_existing-song-cancel-ask_20261214-140507\tool-logs\`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| existing song asks | check:existing-song-cancel "1. escape asks" ok ×3 at d5bb0a9; FAIL on old code and under M0/M3 | PASS | tool-logs\20261214-143755-454553-final-existing-song-cancel.log (+ -143833-454589, -143910-454623); red: 20261214-140826-453100-red-old-code.log |
| discard drops | check:existing-song-cancel "2. discard" and "3. discard after a paste" ok ×3; FAIL on old code and under M0/M4 | PASS | same three final logs; 20261214-143122-454344-mutations.log |
| no-edit close | check:existing-song-cancel "4. no edits" ok ×3; FAIL on old code and under M1 | PASS | same three final logs; 20261214-143122-454344-mutations.log |
| new-song flow unchanged | check:new-song-draft exit 0 at d5bb0a9; check:existing-song-cancel "5. new song unchanged" ok ×3 (red under M2) | PASS | tool-logs\20261214-144025-454693-final-new-song-draft.log |
| all screens | check:existing-song-cancel "6. screens" 360/390/768/1024/1280 day+stage, reduced motion at 360: ok ×3; FAIL on old code and under M5 | PASS | same three final logs; shots in C:\Users\order\cooks\reports\existing-song-cancel-ask\shots\ |
