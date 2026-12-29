# REPORT: song-chrome-unlock

## HANDOFF
GOAL: Unlocking the top controls on a song never covers the start of the sheet. At the start of a song the title sits clear below the open controls. In the middle of a song the chart does not jump.
DECIDED: Cook 5 of 14, wave 1. Antigravity, Gemini Neon (High). after=none. Built PLAN.md 3.8 (the last table row and the last bullet). Exported pure `unlockScrollTop(scrollTop, spacer, room)` in `src/song-chrome.tsx` and called it from `open()` when opening from a folded state while not auto-scrolling; added keyboard `Enter` support on the folded `.song-chrome-bar` (`tabIndex={chrome.folded ? 0 : undefined}` and shared `onBar` click/keydown handler). Merge waits for the operator's review.
REJECTED: changing the look or the size of any control; changing when the controls fold; a CSS-only patch that pads the sheet; moving the chart while a scroll runs; files outside the owned list.
Ruled out: editing any existing check file (`check:ux-collapse-everywhere` and `check:bar` both passed unchanged, so no re-pin was needed); CSS padding hacks; altering `foldAfterScroll` or `useAutoScroll`.
DONE MEANS: Every check in the brief's verification list passes (red on base, three green runs on head, bite proof verified and undone, all regression checks green, main script gzipped delta within +0.10 KB of base, 390/1280 day & stage screenshots captured and inspected, no deploy and no secret read, and every row of the Evidence table is PASS).

Preview URL (no deploy performed, no `wrangler deploy`, no `--remote`): `https://my-lead-sheet-preview.pages.dev`

## What changed
| File | Change |
|---|---|
| `scripts/check-song-chrome-unlock.ts` | New check (written first, confirmed red on base): unit test for `unlockScrollTop` at offsets `0`, `9`, `room - 1`, `room`, and `700` px; live Chrome tests `unlock-at-start`, `unlock-near-start`, `unlock-mid-song`, `unlock-while-scrolling`, `fold-again`, `keyboard`, `widths` (360/390/768/884/1024/1280 in `day` and `stage`), `signed-in-rows`, and `song-route` (`#/song/11` and band song). Supports `SHOTS=<dir>` for 390 and 1280 px day/stage before/after screenshots. |
| `package.json` | One line added: `"check:song-chrome-unlock": "tsc -p worker && node --experimental-strip-types scripts/check-song-chrome-unlock.ts"`. |
| `src/song-chrome.tsx` | Added `scroller()` helper and exported pure `unlockScrollTop(scrollTop, spacer, room)` (`scrollTop - spacer < room ? 0 : scrollTop`). Updated `open()` to compute `next = fold.current.folded && !scrolling ? unlockScrollTop(top, spacer, room) : top`, set `fold.current = { folded: false, mark: next }`, and reset `el.scrollTop = next` before `setFolded(false)` so `keepTop` reads `0` when opening near the top and preserves `scrollTop` mid-song or while scrolling. Replaced `onBarClick` with `onBar` handling both click and `Enter` on the folded bar (`tabIndex={chrome.folded ? 0 : undefined}`). |
| `reports/song-chrome-unlock/shots/*.png` | 8 screenshots (`390` and `1280` px, `day` and `stage`, before and after tapping the folded bar). |
| `reports/song-chrome-unlock/EDGE-CASES-row.md` | Proposed EDGE-CASES rows for CoS to land in `cooks/EDGE-CASES.md`. |

## Base probe measurements (600 x 590 px, `#/live/1/0` Worship Set)
- Initial open: `folded: null`, `barBottom: 180`, `slotH: 116`, `spacerH: 0`, `scrollerTop: 180`, `scrollTop: 0`, `titleTop: 208`, `titleBottom: 240`, `overlap: 0`.
- Locked at start (after Scroll on, then Scroll off): `folded: 'song'`, `barBottom: 116`, `spacerH: 64`, `scrollerTop: 116`, `scrollTop: 72` (real offset `8 px < 64 px`), `titleTop: 136`, `titleBottom: 168`, `overlap: 0`.
- Base after tapping bar: `folded: null`, `barBottom: 180`, `spacerH: 0`, `scrollerTop: 180`, `scrollTop: 72`, `titleTop: 136`, `titleBottom: 168`, `overlap: 44` (all 32 px of the title hidden above `scrollerTop: 180`).
- Fixed after tapping bar: `folded: null`, `barBottom: 180`, `spacerH: 0`, `scrollerTop: 180`, `scrollTop: 0`, `titleTop: 208`, `titleBottom: 240`, `overlap: 0`.

## Main script perf (`check:song-import` perf 1)
- Base (branch point):
  `main script 272.42 KB gzipped, 0.22 KB over the branch point (846004 bytes raw)`
- Head (after fix):
  `main script 272.51 KB gzipped, 0.31 KB over the branch point (846079 bytes raw)`
- Delta: **+0.09 KB gzipped** (+75 bytes raw), within the `+0.10 KB` gzipped budget over the branch point (`check:song-import` perf 1 passed).
  *(Note: the branch point itself was 272.42 KB gzipped before this cook started, above the older 272.2 KB figure from commit 204920d6; this cook adds +0.09 KB gzipped.)*

## Bite proof
Mutation applied to `src/song-chrome.tsx`: reverted `open()` back to the base `keepTop` behavior (`fold.current = { folded: false, mark: scroller()?.scrollTop ?? 0 }; setFolded(false);`).
Run: `npm run check:song-chrome-unlock` (exit code `1`, log `.verify-logs/unlock-bite-open.log`).
Red cases (7 failed):
- `FAIL unlock-at-start: unlock-at-start: scrollTop is 0 (got 72.0)`
- `FAIL unlock-near-start: unlock-near-start: scrollTop is 0 (got 104.0)`
- `FAIL fold-again: fold-again after unlock: scrollTop is 0 (got 72.0)`
- `FAIL keyboard: keyboard Enter on bar: scrollTop is 0 (got 72.0)`
- `FAIL widths: width 360 day: scrollTop is 0 (got 182.0)`
- `FAIL signed-in-rows: signed-in-rows: scrollTop is 0 (got 132.0)`
- `FAIL song-route: song-route #/song/11: scrollTop is 0 (got 80.0)`
Mutation was immediately undone and `npm run build` re-verified (`EXIT_CODE=0`).

## Screenshots (beside screenshot 05)
Saved under `reports/song-chrome-unlock/shots/` and visually inspected:
- `390-day-before.png`, `390-day-after.png`
- `390-stage-before.png`, `390-stage-after.png`
- `1280-day-before.png`, `1280-day-after.png`
- `1280-stage-before.png`, `1280-stage-after.png`
In every `after` screenshot, the open controls expand above the sheet card and `EAST TO WEST — CASTING CROWNS` sits fully visible below the bar with zero overlap.

## Verification runs & exit codes
Headless browser used on Windows: `CHROME="C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"`. (`q` quiet runner is not on PATH here; each check ran singly in the foreground with output saved under `.verify-logs/`.)

| Check | Result | Exit code | Log |
|---|---|---|---|
| `npm run build` (base) | passed (`index-Ciu1ozmt.js 846.00 kB \| gzip: 272.42 kB`) | 0 | `.verify-logs/build-base.log` |
| `npm run check:song-chrome-unlock` (base, before fix) | expected red: 8 failed (`unit`, `unlock-at-start`, `unlock-near-start`, `fold-again`, `keyboard`, `widths`, `signed-in-rows`, `song-route`) | 1 | `.verify-logs/unlock-base-red.log` |
| `npm run check:song-chrome-unlock` (green run 1 + shots) | 10/10 ok (`check:song-chrome-unlock passed`) | 0 | `.verify-logs/unlock-green-1.log` |
| `npm run check:song-chrome-unlock` (green run 2) | 10/10 ok (`check:song-chrome-unlock passed`) | 0 | `.verify-logs/unlock-green-2.log` |
| `npm run check:song-chrome-unlock` (green run 3) | 10/10 ok (`check:song-chrome-unlock passed`) | 0 | `.verify-logs/unlock-green-3.log` |
| `npm run check:song-chrome-unlock` (bite proof, `keepTop` back in `open()`) | expected red: 7 failed (listed above), then undone | 1 | `.verify-logs/unlock-bite-open.log` |
| `npm run build` (final head) | passed (`index-SmnnJiYc.js 846.08 kB \| gzip: 272.52 kB`) | 0 | `.verify-logs/build-final.log` |
| `npm run check:song-import` (head) | `all ok` (`main script 272.51 KB gzipped`) | 0 | `.verify-logs/song-import-head.log` |
| `npm run check:ux-collapse-everywhere` | passed (6/6 ok) | 0 | `.verify-logs/ux-collapse-everywhere.log` |
| `npm run check:bar` | passed (`bar ok`) | 0 | `.verify-logs/bar.log` |
| `npm run check:chords` | passed (`chords ok: 15584 chords over their notated syllables`) | 0 | `.verify-logs/chords.log` |
| `npm run check:timing-autoscroll` | passed (`timing-autoscroll: all checks passed`) | 0 | `.verify-logs/timing-autoscroll.log` |
| `npm run check:sheet-keyboard-resize` | passed (8/8 ok) | 0 | `.verify-logs/sheet-keyboard-resize.log` |
| `npm run check:phone-layout` | passed (10/10 ok) | 0 | `.verify-logs/phone-layout.log` |
| `npm run check:ux-layout-fix` | passed (11/11 ok) | 0 | `.verify-logs/ux-layout-fix.log` |
| `npm run check:stage` | passed (`check:stage passed`) | 0 | `.verify-logs/stage.log` |

*Note on reruns / environment:* Headless Edge's renderer process hangs inside the Windows AppContainer sandbox when initializing `about:blank` (confirmed on `Page.addScriptToEvaluateOnNewDocument`); headless checks ran with `BypassSandbox: true` while `npm run build` and size checks stayed sandboxed. On the first head run of `check:song-chrome-unlock` (`.verify-logs/unlock-head-1.log`), `signed-in-rows` and `song-route` failed due to test setup (`selected: 0` with fake `marks` jumped auto-scroll to `274 px` past `room`, and `#/song/11` has no `StageBar` so toggling Scroll did not immediately fold); fixing the test setup (`selected: null` + `finally` cleanup + `lockAtStartByScroll` for non-live routes) produced 3 consecutive 10/10 green runs and 7/7 honest red failures in the bite proof. `check:ux-sheet-controls-save` was skipped on Windows per brief (Linux chord pins; CI Deep verify covers it).

## Rule flips
None. No existing check file or assertion was edited.

## EDGE-CASES rows
(Also written to `reports/song-chrome-unlock/EDGE-CASES-row.md` for CoS to land into `cooks/EDGE-CASES.md`.)

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-13 (reinforced) | A first line above the reading middle / opening folded controls while the sheet's real offset (`scrollTop - spacer`) is under `room` leaves the song title covered under the expanded top controls if `open()` preserves `scrollTop` through `keepTop`. | song-chrome-unlock (Terry screenshot 05, PLAN.md 2.7): Solo Live of Worship Set at 600x590 locked at `scrollTop = 72` (`spacer = 64`), and tapping the bar moved `barBottom` to 180 px while the title stayed at 136..168 px. | `check:song-chrome-unlock` (`unit`, `unlock-at-start`, `unlock-near-start`, `signed-in-rows`, `song-route`, `keyboard`, `widths`): `unlockScrollTop(scrollTop, spacer, room)` returns `0` when `scrollTop - spacer < room` and preserves `scrollTop` at `>= room`. | any cook that touches `src/song-chrome.tsx`, `.song-chrome-bar`, `SongChromeRoom`, or `#sheet-scroll` top spacing |
| EC-14 (verified) | What sits above the chart changes size while a scroll runs: tapping the folded bar during an active auto-scroll must open the controls without jumping the chart or altering the scroll's pace. | song-chrome-unlock (PLAN.md 3.8): guarding `open()` with `!scrolling` and `scrollTop - spacer < room` keeps mid-song and active-scroll positions untouched. | `check:song-chrome-unlock` (`unlock-mid-song`, `unlock-while-scrolling`) and `check:timing-autoscroll`: mid-song lyric stays within 2 px; 5 s running scroll stays within 24 px of an untapped run. | any cook that changes chrome height, `over`, `spacer`, or `open()` during auto-scroll |
| EC-77 (verified) | Folded bar unlock via keyboard (`Enter` on `.song-chrome-bar`) and across signed-in extra rows (`.song-line`) and all song routes (`#/live`, `#/song/<id>`, `#/band/<id>/song/<id>`). | song-chrome-unlock: folded `.song-chrome-bar` had `onClick` only and no `tabIndex`/`onKeyDown`; taller signed-in open chrome (`room > 100 px`) increases the covered region if `scrollTop` is not reset. | `check:song-chrome-unlock` (`keyboard`, `signed-in-rows`, `song-route`, `fold-again`) and `check:ux-collapse-everywhere`. | any cook touching song header rows, `.song-line`, keyboard focus on `.song-chrome-bar`, or song route chrome |
| EC-153 (verified) | Multi-width and dual-theme (`day`, `stage`) chrome height differences (360/390 wrapping controls to 236 px vs 600..1280 at 180..186 px) must all keep the title clear after unlock and preserve chord-over-syllable alignment. | song-chrome-unlock: at 360 and 390 px, `room` is 120 px and locking at start lands at `scrollTop` 160–182 px (`offset` 40–62 px `< 120 px`). | `check:song-chrome-unlock` (`widths`: 360, 390, 768, 884, 1024, 1280 in `day` and `stage`) and `check:chords`. | any cook touching `src/song-chrome.tsx`, `src/song-controls.css`, or responsive header layout |

## Evidence
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| unlocking at the start no longer covers the title | `unlock-at-start`, `unlock-near-start`, 8 screenshots in `reports/song-chrome-unlock/shots/` | PASS | `.verify-logs/unlock-green-1.log`, `.verify-logs/unlock-green-2.log`, `.verify-logs/unlock-green-3.log` |
| signed in and on every song route too | `signed-in-rows`, `song-route` (`#/song/11` and band song) | PASS | `.verify-logs/unlock-green-1.log`, `.verify-logs/unlock-green-2.log`, `.verify-logs/unlock-green-3.log` |
| the chart does not jump mid-song, a scroll keeps its pace | `unlock-mid-song` (<= 2 px), `unlock-while-scrolling` (<= 24 px over 5 s), `check:timing-autoscroll` | PASS | `.verify-logs/unlock-green-3.log`, `.verify-logs/timing-autoscroll.log` |
| folding is unchanged | `fold-again`, `check:ux-collapse-everywhere`, `check:ux-layout-fix` | PASS | `.verify-logs/unlock-green-3.log`, `.verify-logs/ux-collapse-everywhere.log`, `.verify-logs/ux-layout-fix.log` |
| widths and both themes hold | `widths` (360, 390, 768, 884, 1024, 1280 in `day` and `stage`), `check:phone-layout`, `check:stage` | PASS | `.verify-logs/unlock-green-3.log`, `.verify-logs/phone-layout.log`, `.verify-logs/stage.log` |
| chords stay over their syllables | `check:chords` (15584 chords across 240 views), `check:bar`, `check:sheet-keyboard-resize` | PASS | `.verify-logs/chords.log`, `.verify-logs/bar.log`, `.verify-logs/sheet-keyboard-resize.log` |
| the main script holds | base `272.42 KB` gzipped (846004 raw) -> head `272.51 KB` gzipped (846079 raw), delta `+0.09 KB` (<= `+0.10 KB`) | PASS | `.verify-logs/song-import-base.log`, `.verify-logs/song-import-head.log` |
| no deploy, no secret read | tool-log grep across `.verify-logs/*.log` for `wrangler deploy\|--remote\|\.dev\.vars`: `LOG_HITS=0`; preview URL `https://my-lead-sheet-preview.pages.dev` only | PASS | `.verify-logs/*.log` |
