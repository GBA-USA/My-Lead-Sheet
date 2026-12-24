## HANDOFF
GOAL: The initials circles (the "BM" badge) are gone from the band page and from the live gig screen. The Band status panel they opened stays reachable for the people who could open it, through one text button "Band status".
DECIDED: Antigravity Gemini Helium (gemini-helium-high), small-medium (batch bands-redesign-20261222, wave 2). Base origin/mls-int-20261113 (6dfd644b), which has Wave 1 merged.
- src/band-status.tsx: delete `BandStatusFaces`, `initials`, `faceClass`. Add `BandStatusDoor`: one text button "Band status" that opens the existing `BandStatusPanel` with the same players, live feed, once-a-second refresh and stale note. Keep `BandStatusPanel` and `LiveFeed` as they are.
- The door shows only to someone `opensBandStatus` allows: before a gig is live, anyone in the band; while it is live, the band's admin and the leader. Everyone else sees nothing where the circles were.
- When any player's row is amber, the door carries the existing amber mark (`--band-status-amber-mark`). No initials, no rings, no count.
- Losing the lead while the panel is open closes it; getting it back does not reopen it (today's rule, kept).
- The panel still mounts on `.app`, since `.scroll` is its own stacking context under the header.
- The `.band-status-slot` element stays on the gig screen as the door's container. The empty slot on the band page (src/band-page.tsx:516 at 6c7bb13) is left for band-page-setlists.
- A guest on a gig sees no door, as a guest saw no tappable circle.
- The leader's "N not ready · See who" strip (src/gig-check-in.tsx) opens the same panel and is not touched.
REJECTED: deleting the circles with no replacement door; adding a door on the band page; touching the leader's strip.
Ruled out: a door for plain members or guests on a live gig.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.

## What changed (CoS Fix Round 2)
Prior commits already on `cook/band-status-faces-remove` off `6dfd644`:
- `9f51aac` (`band-status-faces-remove: tests first`): re-pinned `scripts/check-band-status.ts`, `scripts/check-ux-band-status.ts`, `scripts/check-gig-check-in.ts` and added F1-F5 + guest check in `scripts/check-ux-band-status.ts`.
- `3d6db42` (`band-status-faces-remove: agy Neon writer`): removed `BandStatusFaces`, `initials`, `faceClass` and `.band-status-face*` / `.band-status-faces` CSS; added `BandStatusDoor` and `.band-status-door` / `.band-status-door-amber` styling; updated `src/gig-view.tsx` and `src/next-gig-card.tsx`.
- `a49f812` (Escalated retry 1): fixed `F1` pack race in `scripts/check-ux-band-status.ts`, added screenshots `panel-stage.png` / `panel-day.png`, `REPORT.md`, and `EDGE-CASES-row.md`.

Changes in this working tree (CoS Fix Round 2, ready for harness commit):
1. `scripts/check-ux-theme-sweep.ts` (lines 418, 596, 599): re-pinned from the deleted `.band-status-faces` / `.band-status-face` / `.band-status-face-amber` probe and band-page stop to `.band-status-door` / `.band-status-door-amber` on `#/gig/${bandId}/${gigId}`.
2. `scripts/gig-dates.ts` (line 17, `gigDay`): base calendar-rollover fix so `gigDay(date, now = new Date())` appends `, ${day.getUTCFullYear()}` when `day.getUTCFullYear() !== now.getFullYear()`, matching `src/gig-plan-model.ts:71` (`gigLine`). Fixes `check:gig-plan-record` failing once `todayPlus(8)` crossed into 2027 (`2027-01-01`).
3. Removed all 20 stray `.cook-*.log` and `.check-*.log` files from the worktree root using `Remove-Item` (note: sandboxed `git` cannot write `.git`, so the harness should stage their removal when committing).
4. Updated `reports/band-status-faces-remove/REPORT.md` and `reports/band-status-faces-remove/EDGE-CASES-row.md`.

Note on Round 2 log storage: logs from all 11 checks in this run were written outside the worktree to `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\` so no new `.log` files pollute the repo.

## Named check exit codes (CoS Fix Round 2)
Note: `build` and `check:gig` ran inside the sandbox. The sandbox stalls headless Edge/Chrome (`check:ux-theme-sweep` stalled 300s in the sandbox and was killed), so `openSite`-based checks ran with `BypassSandbox: true`.

| Check | Exit code | Result | Duration | Log path |
|---|---|---|---|---|
| `npm run build` | 0 | PASS (`built in 9.88s`) | 28s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\build.log` |
| `npm run check:ux-theme-sweep` (attempt 1, sandbox) | killed | Stalled >300s in sandbox (headless browser) | 300s | killed, rerun unsandboxed |
| `npm run check:ux-theme-sweep` (rerun unsandboxed) | 0 | PASS (14572 contrast, 420 overflow, 30 shapes, 1356 hc borders, 50 beatPill) | 3m26s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-ux-theme-sweep.log` |
| `npm run check:gig-plan-record` | 0 | PASS | 1m39s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-gig-plan-record.log` |
| `npm run check:gig` | 0 | PASS | <10s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-gig.log` |
| `npm run check:band-status` | 0 | PASS | 22s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-band-status.log` |
| `npm run check:ux-band-status` | 0 | PASS (incl. F1-F5 + F1/F2 guest) | 1m57s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-ux-band-status.log` |
| `npm run check:gig-check-in` | 0 | PASS | 3m48s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-gig-check-in.log` |
| `npm run check:ux-gig-view` | 0 | PASS | 1m41s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-ux-gig-view.log` |
| `npm run check:gig-corners` | 0 | PASS | 5m0s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-gig-corners.log` |
| `npm run check:guest` | 0 | PASS (first try) | 4m40s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-guest.log` |
| `npm run check:fanout` | 0 | PASS | 1m36s | `C:\Users\guard\.gemini\antigravity-cli\brain\d6fd5d66-ae29-4a27-8627-2c479bb4f806\scratch\check-fanout.log` |

## Rule flips
All existing assertions preserved in intent; re-pins committed in `9f51aac` plus CoS Fix Round 2:
- `scripts/check-band-status.ts`:
  - `BandStatusFaces` / `.band-status-face` assertions (lines 123–171, 206–207, harness 390–660) re-pinned to `BandStatusDoor` / `button.band-status-door` / `band-status-door-amber` (`--band-status-amber-mark`).
  - Old expectation: circles rendered for everyone; plain members/backup got `span.band-status-face` (non-buttons); next-gig card rendered faces.
  - New expectation: door button `"Band status"` rendered only when `opensBandStatus` allows; plain members/backup get empty output; next-gig card renders neither circles nor door; amber row puts `band-status-door-amber` (`"!"`) on the door.
  - Pure model and `BandStatusPanel` cases unchanged.
- `scripts/check-ux-band-status.ts`:
  - Band page strip cases (177–239, 386–426: T1, T2, T3, planned/ended/no-gig band page cases) re-pinned to assert neither `.band-status-face`, `.band-status-faces`, nor `.band-status-door` appears on the band page.
  - Gig view cases (249–378, 461) re-pinned from face taps/48 px circle boxes to `button.band-status-door` ("Band status", >= 44 px, no inline styles, amber `--danger` / `--band-status-amber-mark`).
  - `.band-page .band-tabs` box check retained for `band-page-setlists`.
  - New cases added: `F1`, `F2`, `F3`, `F4`, `F5`, and `F1/F2 guest`.
- `scripts/check-gig-check-in.ts`:
  - `openPanel` (541–542): taps `.gig-view .band-status-slot button.band-status-door` instead of `button.band-status-face`.
  - K18 (1004–1006): replaced `"Mo's faces are pictures, not buttons"` with asserting Mo sees no `.band-status-face`, no `.band-status-door`, and no open sheet.
  - K28 (1397): replaced reading leader from `.band-status-face-leader` aria-label with opening the panel and reading the row tagged `Leader`.
- `scripts/check-ux-theme-sweep.ts` (CoS Fix Round 2, previously flagged `REPIN-NEEDED`):
  - Line 418: replaced `<div class="u8-faces band-status-faces"><button type="button" class="band-status-face">SR</button><button type="button" class="band-status-face band-status-face-amber">SR</button></div>` with `<div class="u8-faces"><button type="button" class="account-secondary band-status-door">Band status</button><button type="button" class="account-secondary band-status-door band-status-door-amber">Band status</button></div>`.
  - Line 596 (`band status panel` stop): moved from `#/band/${bandId}` tapping `.band-status-face` to `#/gig/${bandId}/${gigId}` waiting for `.gig-view[data-gig="${gigId}"] .gig-now` and `.gig-view .band-status-door`, tapping `document.querySelector(".gig-view .band-status-door")`, opened `!!document.querySelector(".band-status-sheet")`.
  - Line 599 (`gig view` stop): changed `.gig-view .band-status-face` to `.gig-view .band-status-door`.
  - Old expectation: circles on the band page and gig view, styled by `.band-status-face*` / `.band-status-faces`.
  - New expectation: `.band-status-door` / `.band-status-door-amber` probe and gig view door opening `.band-status-sheet`.
  - Behaviour verified by `check:ux-theme-sweep` (exit 0) and `check:ux-band-status` F1-F5.

## Base-check bug fix (CoS Fix Round 2)
- `scripts/gig-dates.ts` (line 17, `gigDay`): added optional `now = new Date()` parameter and appended `, ${day.getUTCFullYear()}` when `day.getUTCFullYear() !== now.getFullYear()`, matching `src/gig-plan-model.ts:71` (`gigLine`). Unrelated to band-status-faces-remove; fixed base calendar-rollover failure in `check:gig-plan-record` on Dec 24 UTC when `todayPlus(8)` became `2027-01-01`.

## Bite proof (from Retry 1; `src/` unchanged in Round 2)
Temporary mutations in `src/band-status.tsx`, each run once and reverted (`git diff -- src/` verified empty after revert in Retry 1):
1. **Bite 1** (`check:band-status`, exit 1): removed `|| !opens` guard (`if (players.length === 0) return null;`). Red cases (5):
   - `F3 on a live gig with no feed, a regular member cannot open Band status, and the backup cannot either`
   - `only the admin and the leader see Band status`
   - `a member gets no door and sees no one's sync status`
   - `a lead handed off and back does not reopen Band status untapped`
   - `F3 on a live gig with no feed, a member has no door`
2. **Bite 2** (`check:band-status`, exit 1): removed `band-status-door-amber` class (`className="account-secondary band-status-door"`). Red cases (4):
   - `with sync data the door carries the amber mark class when a player is amber`
   - `the door shows the amber mark when any row is amber and clears when none is`
   - `'Heard 2 s ago' updates from the leader's last ping, and a player not heard for 10 s shows amber`
   - `F5 a feed arriving under the open panel draws route words, bars, ratings and amber for out of sync`
3. **Bite 3** (`check:ux-band-status`, exit 1): removed `|| !opens`, dropped `band-status-door-amber`, added `<span className="band-status-face" />`, added inline `style={{ height: "24px", minHeight: "24px", maxHeight: "24px" }}`, passed `players={shown.slice(0, 1)}` to `BandStatusPanel`. Red cases (12):
   - `no circles and no door on the band page, and the gig view door opens the real lineup panel`
   - `a member whose receipt matches the pack rev shows Downloaded ✓ in the panel and the others Not yet`
   - `with no sync data there are no bars, no In time, no amber, and the live-gig line shows`
   - `no circles or door on the band page, and the gig view shows the Band status door`
   - `the Band status door is at least 44 px and the band tabs fit without overlap`
   - `the old amber inline style is gone`
   - `F3 a member on the gig view when the gig goes live loses Band status without a reload`
   - `T4 a member on the gig view when the leader ends the gig reads That gig is over and a way back`
   - `F2 on a planned gig every lineup member has the door; on a live gig only admin and leader do`
   - `F3 the door opens the same panel rows the circles did on the seeded gig`
   - `F4 the amber mark appears when one player drops, and clears when they return`
   - `F5 the door box is at least 44 px at 344, 360, 412 and 884 px with no inline styles`

## UI proof (from Retry 1 + Round 2 theme sweep)
Checked widths 344, 360, 412, 884 px in both `stage` and `day` themes — zero horizontal overflow and zero `.band-status-face` elements on every view:
- `next-gig-card` (stage/day): `faces=0, doors=0`
- `gig-planned-admin` (stage/day): `faces=0, doors=1`, box `119x64`, contrast `13.93:1` (stage) / `14.02:1` (day)
- `gig-live-admin` (stage/day): `faces=0, doors=1`, box `119x64`, same contrast
- `gig-planned-member` (stage/day): `faces=0, doors=1`, box `119x64`, same contrast
- `gig-live-member` (stage/day): `faces=0, doors=0`
- `gig-planned-leader` (stage/day): `faces=0, doors=1`, box `119x64`, same contrast
- `gig-live-guest` (stage/day): `faces=0, doors=0`
- `gig-live-leader` (door=1, panel opens): covered by `check:ux-band-status` `F2` and `check:gig-check-in` `K18`.
- Open panel screenshots: `reports/band-status-faces-remove/panel-stage.png` (`12.25:1`), `reports/band-status-faces-remove/panel-day.png` (`12.83:1`).
- Round 2 full 5-theme sweep (`check:ux-theme-sweep`, exit 0): 14572 contrast checks, 420 overflow checks at 390 and 768 px, 30 shape/CVD checks (incl. `band-status-door` / `band-status-door-amber`), 1356 high-contrast 2 px border checks, 50 beatPill checks.

## EDGE-CASES rows
| band-status-faces-remove | Plain member or guest on a live gig opens `#/gig/:band/:gig`; circles are gone and `BandStatusDoor` returns null for anyone `opensBandStatus` denies (guests also have `band === null`). | Covered by `check:ux-band-status` F1/F2 + `check:gig-check-in` 1004-1006 + `check:band-status` F3. |
| band-status-faces-remove | `scripts/check-ux-theme-sweep.ts` lines 418, 596, 599 re-pinned from `.band-status-face` / `.band-status-faces` on the band page to `.band-status-door` on the gig screen (CoS Fix Round 2). | Covered by `check:ux-theme-sweep` (exit 0). |
| band-status-faces-remove | Leader's phone drops a player during a live gig; `BandStatusDoor` shows `--band-status-amber-mark` (`"!"`) and `--danger` dashed border, clearing when the player returns. | Covered by `check:ux-band-status` F4 + `check:band-status` amber door cases. |
| band-status-faces-remove | Year-boundary rollover in `scripts/gig-dates.ts` (`gigDay`): dates outside `now`'s year (e.g. `todayPlus(8)` on Dec 24 -> `2027-01-01`) append `, YYYY` to match `src/gig-plan-model.ts` `gigLine`. | Covered by `check:gig-plan-record` (exit 0). |

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| circles gone everywhere | `check:ux-band-status` `F1` + Retry 1 UI proof `faces=0` | PASS | `...\scratch\check-ux-band-status.log` |
| door shown to the right people | `check:ux-band-status` `F2` + `F1/F2 guest` + `check:gig-check-in` 1004–1006 + Bite 1 | PASS | `...\scratch\check-ux-band-status.log`, `...\scratch\check-gig-check-in.log` |
| door opens the same panel | `check:ux-band-status` `F3` + `check:gig-check-in` 541–542 + Bite 3 | PASS | `...\scratch\check-ux-band-status.log`, `...\scratch\check-gig-check-in.log` |
| trouble still visible | `check:ux-band-status` `F4` + `check:band-status` amber cases + Bite 2 | PASS | `...\scratch\check-ux-band-status.log`, `...\scratch\check-band-status.log` |
| door is tappable | `check:ux-band-status` `F5` (>=44 px, no inline styles) + Retry 1 UI proof (`119x64`) + Bite 3 | PASS | `...\scratch\check-ux-band-status.log` |
| nothing else broke | All 11 checks green in Round 2 (incl. `check:ux-theme-sweep`, `check:gig-plan-record`); CI Deep verify pending on push | PASS (Windows named checks) / UNPROVEN (CI Deep verify) | `...\scratch\build.log`, `...\scratch\check-band-status.log`, `...\scratch\check-ux-band-status.log`, `...\scratch\check-gig-check-in.log`, `...\scratch\check-ux-gig-view.log`, `...\scratch\check-gig.log`, `...\scratch\check-gig-corners.log`, `...\scratch\check-guest.log`, `...\scratch\check-fanout.log`, `...\scratch\check-ux-theme-sweep.log`, `...\scratch\check-gig-plan-record.log` |
