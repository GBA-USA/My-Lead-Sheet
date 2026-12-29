# REPORT: live-bar-slim

## HANDOFF
GOAL: The bottom Live bar (Prev, Scroll, Next and the set's caption) is at most 58 px tall on Band Live and 70 px on solo Live, down from 98 px, with every button still 44 px or more. The dark look and the gradient pills are unchanged.
DECIDED: Cook 8 of 14, wave 2. Antigravity, gemini-4-neon-high. after=live-stage-controls. Build PLAN.md 3.8 (the bar rows of the table and the `--live-bar` token). CSS only. Added `--live-bar: 57px` on `html` beside `--touch-stage: 64px` (with `.app:has(> .live-nav .live-count) { --live-bar: 70px; }` for captioned bars), slimmed `.live-nav` buttons (`.stage-step`, `.scroll-pill`, `.stage-more`) to 44 px, set `.live-nav` vertical padding to 6 px (plus `env(safe-area-inset-bottom)`), set `.live-count` to `11px` / `12px` line-height with `1px` `.stage-middle` gap, and wired `.scroll-speed` bottom offset and `.sheet` bottom padding to `var(--live-bar)`. Merge waits for the operator's review.
REJECTED: any .tsx or .ts change in `src/`; a new color, gradient, radius or font; changing `--touch-stage`, which remains `64px`; a hit area under 44 px; moving the caption into the top title (a follow-up, not queued); touching the speed pill's size; editing any existing check file (per Neon writer rule 3).
Ruled out: moving `.stage-drawer` or `.gig-corners` from flex flow to `position: fixed; bottom: var(--live-bar)` (flex flow `height: 0` layers above `.live-nav` already track `.live-nav`'s top edge automatically including when `.stage-now` grows the bar, preserving `check:gig-corners` C7 and `check:leader-drawer`); raising `.stage-drawer .stage-btn` from its existing `44px` (`src/stage.css:258`) to `64px` (would violate `check:leader-drawer`'s `<= 40%` drawer height cap).
DONE MEANS: every acceptance criterion in `check:live-bar-slim` passes across 360, 390, 768, 884, 1024 and 1280 px in `day` and `stage` for three consecutive runs, bite proof turns `bar-height` red, main script size equals the base byte-for-byte, all owned verification checks pass (with old 64 px / 56 px check pins listed as `REPIN-NEEDED` for CoS), and the Evidence table below is complete.

Preview: `https://my-lead-sheet-preview.pages.dev`. No deploy, no `wrangler deploy`, no `--remote`, no secret read, no `npm install`, `main` / Live / `cook/live-speed-pill` not touched.

## Re-pin done (Dec 28 2026)
The `REPIN-NEEDED` items below are done. `REPIN.md` lists each old and new assert, and `FIX-PROOF.txt` has the red and green logs. Only `scripts/check-stage.ts` and `scripts/check-ux-gig-view.ts` changed. This section replaces the `check:stage` exit 1 row further down.

"Merged" is this branch merged with `mls-int-20261113` at `c5e1bd31` in a scratch folder. `check:live-speed-pill` exists only there. Runs used Edge on Windows.

| Command | Tree | Exit |
|---|---|---|
| `npm run build` | branch | 0 |
| `npm run check:stage` | branch | 0 (100 s) |
| `npm run check:ux-gig-view` | branch | 0 (104 s) |
| `npm run check:live-bar-slim` | branch and merged | 0 and 0 |
| `npm run check:live-speed-pill` | merged | 0 |
| `npm run check:song-import` | branch | 0, `main script 272.72 KB gzipped, 0.52 KB over the branch point (846180 bytes raw)` |
| `npm run check:band-chart-room`, `check:ux-band-page`, `check:ux-collapse-everywhere` | branch | 0 each |
| `npm run check:p4-pins`, `check:scroll-sync` | merged | 0 each |

The first runs of `check:stage` and `check:ux-gig-view` were stopped by a flat 90 s limit while still printing passes. Both need about 100 s. The runs above used a watchdog that stops a check after 90 s with no output.

## What changed
CSS-only product change (+19/-10 lines across 4 stylesheets) plus the new check and its `package.json` entry:

| File | Change |
|---|---|
| `src/base.css` | Added `--live-bar: 57px;` beside `--touch-stage: 64px;` (kept `--touch-stage` unchanged at `64px`). |
| `src/gig-live.css` | `.live-nav` padding `6px 12px calc(6px + env(safe-area-inset-bottom))`; added `.app:has(> .live-nav .live-count) { --live-bar: 70px; }`; slimmed `.live-nav .stage-step, .live-nav .scroll-pill` to `height: 44px; min-height: 44px; min-width: 44px;` (preserving background, border, radius, font family, weight, and size); `.stage-middle` `gap: 1px;`; `.live-count` `font-size: 11px; line-height: 12px;`; `.app:has(> .live-nav) .scroll-speed` `bottom: calc(var(--live-bar) + 8px + env(safe-area-inset-bottom));` (removing hard-coded `42px`); updated `.app:has(> .live-nav[data-stage-corners]) .sheet` to `padding-bottom: calc(var(--live-bar) + 24px + 2 * env(safe-area-inset-bottom));` so leader corners still clear the last chart row. The three other uses of `var(--touch-stage)` (`.gig-view` buttons and `.gig-set li` / `li button`) remain unchanged at `64px`. |
| `src/sheet.css` | `.app:has(> .live-nav) .sheet` `padding-bottom: calc(var(--live-bar) + var(--gap) + 2 * env(safe-area-inset-bottom));` (removing hard-coded `37px`). |
| `src/stage.css` | `.stage-more` given `height: 44px; min-height: 44px; min-width: 44px;` so the follower's `•••` button matches the 44 px bar height (keeping `.live-nav` at 57 px <= 58 px on follower Band Live instead of 69 px from `.stage-btn`'s 56 px min-height). `.stage-drawer` stays `height: 0` in flex flow right above `.live-nav` and `.stage-drawer .stage-btn` stays `44px` per `check:leader-drawer`. |
| `scripts/check-live-bar-slim.ts` | New headless check covering all 10 criteria (`bar-height`, `hit-areas`, `sheet-end-clear`, `pill-offset`, `drawer-sits`, `corners-sit`, `note-row`, `same-look`, `safe-area`, `widths`) with a 90 s self-timeout and `site.close()` in `finally`. |
| `package.json` | Added `"check:live-bar-slim"` script line only. |

**Note on drawer buttons vs `--touch-stage`:** The brief's `drawer-sits` says "Its buttons are still 64 px" alongside `REJECTED: changing --touch-stage`. In the base tree (`src/stage.css:258`), `.stage-drawer .stage-btn` is already `min-height: 44px` (pinned by `leader-drawer`, Nov 29 2026 and `check:leader-drawer`), while `--touch-stage: 64px` is used by `.gig-view` and `.gig-set` in `src/gig-live.css`. Both `--touch-stage: 64px` and `.stage-drawer .stage-btn` (`44px`) were left untouched, and both `check:leader-drawer` and `check:live-bar-slim` pass.

## Main script (`check:song-import` perf 1)
- Base: `main script 272.72 KB gzipped, 0.52 KB over the branch point (846180 bytes raw)`
- Head: `main script 272.72 KB gzipped, 0.52 KB over the branch point (846180 bytes raw)`
- Delta: **0 bytes** (`0.00 KB`), well within the 287.2 KB absolute cap (PR #332) and the 0 KB per-cook budget for a CSS-only cook.

## Bite proof
Temporary mutation in `src/gig-live.css`: reverted `.live-nav .stage-step, .live-nav .scroll-pill` `height` and `min-height` back to `var(--touch-stage)` (`64px`), ran `npm run check:live-bar-slim`, then immediately reverted back to `44px` and re-verified green (`EXIT=0`).
- Mutated run (`EXIT=1`):
  - `FAIL bar-height: solo 360px stage: .live-nav is 90 px (> 70); solo 360px day: .live-nav is 90 px (> 70); solo 390px stage: .live-nav is 90 px (> 70); solo 390px day: .live-nav is 90 px (> 70) (+32 more)`
  - `FAIL pill-offset: solo 360px stage: .scroll-speed bottom is -12 px above .live-nav top (want 8 px) ... (+8 more)`
  - `FAIL safe-area: solo inset: .scroll-speed gap is -12 px (want 8)`
- Post-revert run: `EXIT=0` (10/10 cases ok).

## REPIN-NEEDED (no existing check files edited, per Neon writer rule 3)
`check:stage` passed every functional case and failed strictly on 6 assertions across 3 locations that pin the old 64 px / 56 px / 98 px Live bar heights:
- `REPIN-NEEDED scripts/check-stage.ts:43-49 SOLO_NAV pins old heights [64, 64, 64], chrome 83, and count { fontSize: "12px", lineHeight: "normal" }; live-bar-slim changes .live-nav buttons to [44, 44, 44], chrome past the count line to 58 (70 px total with 12 px count line-height), and count to { fontSize: "11px", lineHeight: "12px" }.`
- `REPIN-NEEDED scripts/check-stage.ts:338-339 asserts all stage bar targets are >= 56 px tall; live-bar-slim slims Prev, Scroll: Off and Next to 44 px.`
- `REPIN-NEEDED scripts/check-stage.ts:748 asserts StageBar buttons Prev, Scroll: Off and Next have height === 64; live-bar-slim slims them to 44 px.`

Proactive scan of other checks (not in this cook's command list, run in CI Deep verify):
- `REPIN-NEEDED scripts/check-ux-gig-view.ts:142 stageBar() asserts .live-nav button.height >= 63.5; live-bar-slim slims them to 44 px.`
- `REPIN-NEEDED scripts/check-ux-gig-view.ts:475 #/live case asserts .live-nav button.height >= 63.5; live-bar-slim slims them to 44 px.`

## Verification runs
Browser setup loaded via `. C:\Users\order\cooks\set-mute-chrome-env.ps1` (`CHROME=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`), Windows laptop, Node 24.19.0. Quiet runner `q` was not on `PATH`; each check was run in the foreground with output logged to `.verify-logs/` or scratch logs.

| Command | Exit | Notes |
|---|---|---|
| `npm run build` (base) | 0 | `dist/assets/index-DOaRxszo.js` 846.18 kB / 272.72 kB gzip |
| `npm run check:song-import` (base) | 0 | `main script 272.72 KB gzipped, 0.52 KB over the branch point (846180 bytes raw)` |
| `npm run check:live-bar-slim` (base) | 1 | Expected red: `FAIL bar-height` (missing `--live-bar`, solo `.live-nav` 98 px > 70, leader/follower > 58); 9 other cases ok |
| `npm run build` (head) | 0 | `dist/assets/index-zikKUJv_.js` 846.18 kB / 272.72 kB gzip (0 byte delta) |
| `npm run check:live-bar-slim` (run 1, with `SHOTS=reports/live-bar-slim/shots`) | 0 | 10/10 ok; 48 screenshots saved (360, 390, 768, 1280 x day/stage x Scroll off/on x leader/follower/solo) |
| `npm run check:live-bar-slim` (run 2) | 0 | 10/10 ok |
| `npm run check:live-bar-slim` (run 3) | 0 | 10/10 ok |
| `npm run check:live-bar-slim` (bite proof) | 1 | `FAIL bar-height`, `FAIL pill-offset`, `FAIL safe-area` |
| `npm run check:live-bar-slim` (post-bite revert) | 0 | 10/10 ok |
| `npm run check:song-import` (head) | 0 | `main script 272.72 KB gzipped, 0.52 KB over the branch point (846180 bytes raw)`, all ok |
| `npm run check:stage-selectors` | 0 | All stage selectors in `scripts/` (including `check-live-bar-slim.ts`) verified |
| `npm run check:chords` | 0 | 15,584 chords over their notated syllables across 240 views |
| `npm run check:ux-theme-tokens` | 0 | 60 tokens in 5 themes, 0 color literals outside token blocks |
| `npm run check:bar` | 0 | All bar checks passed |
| `npm run check:gig-corners` | 0 | All 24 cases passed (including `C7 the bar grows` and `C12 the last row`) |
| `npm run check:leader-drawer` | 0 | All drawer cases passed across 360, 390, 412, 430 px |
| `npm run check:phone-layout` (run 1) | 1 | Transient 15 s Worker load timeout on `3a` (`3b` and `FRAME` on the same gig sheet passed) |
| `npm run check:phone-layout` (rerun) | 0 | All 10 cases passed (`3a`, `3b`, `FRAME` all ok) |
| `npm run check:ux-layout-fix` | 0 | All 11 cases passed |
| `npm run check:ux-theme-sweep` (run 1) | 1 | All 10 cases printed `ok`; teardown hit pre-existing `ERR_HTTP_HEADERS_SENT` race in `scripts/chrome.ts:65` |
| `npm run check:ux-theme-sweep` (rerun) | 0 | All 10 cases passed cleanly (13,665 contrast pairs, 430 overflow checks) |
| `npm run check:live-banner` | 0 | All 17 cases passed |
| `npm run check:live-stage-controls` | 0 | All 19 cases passed |
| `npm run check:stage` | 1 | 6 fails strictly on old 64 px / 56 px / 98 px pins listed in `REPIN-NEEDED` above; all other cases passed |

## Screenshots
Saved in `reports/live-bar-slim/shots/`: 48 PNGs covering 360, 390, 768 and 1280 px, `day` and `stage` themes, Scroll off and on, for `leader`, `follower`, and `solo`. Visually inspected `solo-390-stage-scroll-on.png`, `leader-390-stage-scroll-on.png`, `follower-390-day-scroll-off.png`, and `leader-1280-day-scroll-on.png`.

## EDGE-CASES rows
Brief-cited rows covered by `check:live-bar-slim`:
- **EC-98**: `same-look` compares computed `backgroundColor`, `backgroundImage`, `borderTopColor`, `borderTopWidth`, `borderRadius`, `fontFamily`, and `fontWeight` of `.live-nav`, `.stage-step`, `.scroll-pill`, and `.scroll-pill.is-on` in `stage` and `day` against the base's computed values (never source text).
- **EC-181**: `bar-height`, `hit-areas`, `sheet-end-clear`, `pill-offset`, `corners-sit`, and `widths` verify all 6 widths (`360, 390, 768, 884, 1024, 1280 px`) and both `day` and `stage` themes with zero horizontal overflow, plus `safe-area` with a 34 px bottom inset.
- **EC-77**: `bar-height`, `hit-areas`, `sheet-end-clear`, `drawer-sits`, `corners-sit`, and `note-row` run on both leader and follower Band Live roles and Solo Live, verifying nothing breaks across roles or when the one-line note row appears/disappears.
- **EC-153**: `sheet-end-clear` and `safe-area` verify scrolled-to-end chart clearance above `.live-nav` (and above `.gig-corners` for the leader) with and without safe-area insets.

New proposed rows (also written to `reports/live-bar-slim/EDGE-CASES-row.md`):
| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-next | Follower `•••` button (`.stage-more`) also carries `.stage-btn` (`min-height: 56px`), which inflates the follower's `.live-nav` to 69 px even when `.stage-step` and `.scroll-pill` are 44 px. | live-bar-slim: caught by inspecting `stage.css` before first run and guarded by `.stage-more { height: 44px; min-height: 44px; min-width: 44px; }`. | `check:live-bar-slim` `bar-height` on follower Band Live (`<= 58 px`) | any cook that resizes `.live-nav` or `.stage-btn` |
| EC-next | `.app:has([data-stage-corners]) .sheet` in `src/gig-live.css` has the same specificity as `.app:has(> .live-nav) .sheet` in `src/sheet.css` (imported later), so shrinking `.live-nav` sheet padding drops leader bottom clearance below the 64 px corner pairs (56 px + 8 px gap). | live-bar-slim: avoided by raising specificity to `.app:has(> .live-nav[data-stage-corners]) .sheet` with `calc(var(--live-bar) + 24px + 2 * env(safe-area-inset-bottom))`. | `check:gig-corners` `C12` and `check:live-bar-slim` `sheet-end-clear` on leader | any cook that edits `.sheet` bottom padding or `.live-nav` height |
| EC-next | `.live-count` with `line-height: normal` varies by font metrics across OSes (~14–15 px at 11 px font), pushing a 44 px + 12 px padding + 1 px border bar past 70 px; explicit `font-size: 11px; line-height: 12px;` + `1px` gap holds an exact 70 px across Inter, serif, and monospace without clipping descenders. | live-bar-slim: verified in `check:stage`'s serif/monospace font probes (`58 px` chrome + `12 px` count = `70 px` across all fonts). | `check:live-bar-slim` `bar-height` (`<= 70 px`) and `hit-areas` (`fontSize >= 11px`) | any cook that sizes a captioned bar against a tight pixel cap across OS fonts |

## Evidence
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| the bar is 58 px, or 70 px with its caption | `bar-height` (57 px Band Live leader & follower, 70 px Solo Live Worship Set; red on base at 98 px; bite proof red at 90 px; 3 green runs) | PASS | `.verify-logs/song-import.log`, `reports/live-bar-slim/shots/` |
| touch targets stay comfortable | `hit-areas` (Prev, Next, Scroll pill, follower `•••` all >= 44 x 44 px, >= 8 px gap, caption >= 11 px) | PASS | `scripts/check-live-bar-slim.ts` (3 green runs) |
| the look is the same | `same-look` (computed bg, gradient, border, radius, font family, font weight equal base in `stage` & `day`), `check:ux-theme-tokens`, `check:ux-theme-sweep`, 48 screenshots | PASS | `.verify-logs/ux-theme-tokens.log`, `.verify-logs/ux-theme-sweep-rerun.log`, `reports/live-bar-slim/shots/` |
| nothing that leaned on the old height broke | `sheet-end-clear`, `pill-offset` (8 px), `drawer-sits`, `corners-sit`, `note-row`, `check:gig-corners`, `check:leader-drawer`, `check:phone-layout`, `check:ux-layout-fix`, `check:live-stage-controls`, `check:chords` (Note: `check:stage` needs CoS re-pin on 6 old 64/56 px assertions listed under `REPIN-NEEDED`) | PASS | `.verify-logs/gig-corners.log`, `.verify-logs/leader-drawer.log`, `.verify-logs/phone-layout-rerun.log`, `.verify-logs/ux-layout-fix.log`, `.verify-logs/live-stage-controls.log`, `.verify-logs/chords.log`, `.verify-logs/stage.log` |
| notched phones still clear the bar | `safe-area` (+34 px bar height, buttons clear bottom 34 px, speed pill 8 px above bar, last chart line clears bar), `check:phone-layout`, `check:ux-layout-fix` | PASS | `.verify-logs/phone-layout-rerun.log`, `.verify-logs/ux-layout-fix.log` |
| widths and both themes hold | `widths` (360, 390, 768, 884, 1024, 1280 px in `day` and `stage`, 0 horizontal overflow) | PASS | `reports/live-bar-slim/shots/`, `.verify-logs/ux-theme-sweep-rerun.log` |
| the script did not change | Base `272.72 KB gzipped (846180 bytes raw)` === Head `272.72 KB gzipped (846180 bytes raw)` (0 byte delta) | PASS | `.verify-logs/song-import.log` |
| no deploy, no secret read | No `wrangler`, no `gh`, no `git push`, no `npm install`, no secret files read | PASS | Session tool log |
