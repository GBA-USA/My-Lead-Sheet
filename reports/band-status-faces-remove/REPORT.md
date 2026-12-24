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

## What changed (escalated retry 1)
Prior commits already on `cook/band-status-faces-remove` off `6dfd644`:
- `9f51aac` (`band-status-faces-remove: tests first`): re-pinned `scripts/check-band-status.ts`, `scripts/check-ux-band-status.ts`, `scripts/check-gig-check-in.ts` and added F1-F5 + guest check in `scripts/check-ux-band-status.ts`.
- `3d6db42` (`band-status-faces-remove: agy Neon writer`): removed `BandStatusFaces`, `initials`, `faceClass` and `.band-status-face*` / `.band-status-faces` CSS; added `BandStatusDoor` and `.band-status-door` / `.band-status-door-amber` styling; updated `src/gig-view.tsx` and `src/next-gig-card.tsx`. (Note: `3d6db42` also committed `.check-ux-band-status-2.log` and `.check-ux-band-status-3.log`; left untouched.)

Uncommitted fix in this retry (working tree, ready for harness commit):
- `scripts/check-ux-band-status.ts` (new case `F1`): fixed the intermittent race behind `VERIFY_FAIL` (`timed out waiting for admin gig sheet`). Previously `F1` called `await appCalls("/api/bands/gig/pack", ...)` (which fetches from the API without writing to `phone-db`) and immediately navigated to `#/gig/.../0`, racing the gig view's background auto-download. Replaced those calls with an `ensurePack` helper (matching `F2`, `F4`, and `F1/F2 guest`) and waited for `.gig-view .band-status-slot .band-status-door` before asserting `noFace(...)` on each gig view. Passed 3 consecutive runs (`r1`, `r2`, `r3`, all exit 0).
- Added screenshots `reports/band-status-faces-remove/panel-stage.png` and `reports/band-status-faces-remove/panel-day.png`, `reports/band-status-faces-remove/REPORT.md`, and `reports/band-status-faces-remove/EDGE-CASES-row.md`.

## Named check exit codes
Note: Windows sandbox crashes headless Edge/Chrome renderers (`Inspector.targetCrashed`), so `openSite`-based checks were run with `BypassSandbox: true`; `build` and `check:gig` ran inside the sandbox.

| Check | Exit code | Result | Log path |
|---|---|---|---|
| `npm run build` | 0 | PASS (built in 8.34s) | `.cook-build.log` |
| `npm run check:band-status` | 0 | PASS | `.cook-check-band-status.log` |
| `npm run check:ux-band-status` (pre-fix) | 0 | PASS | `.cook-check-ux-band-status.log` |
| `npm run check:ux-band-status` (post-revert, exposed F1 pack race) | 1 | FAIL (`F1`: timed out waiting for admin gig sheet) | `.cook-check-ux-band-status-final.log` |
| `npm run check:ux-band-status` (post-fix run 1 of 3) | 0 | PASS (1m50s) | `.cook-check-ux-band-status-r1.log` |
| `npm run check:ux-band-status` (post-fix run 2 of 3) | 0 | PASS (2m0s) | `.cook-check-ux-band-status-r2.log` |
| `npm run check:ux-band-status` (post-fix run 3 of 3) | 0 | PASS (1m54s) | `.cook-check-ux-band-status-r3.log` |
| `npm run check:gig-check-in` | 0 | PASS (3m56s) | `.cook-check-gig-check-in.log` |
| `npm run check:ux-gig-view` | 0 | PASS (1m44s) | `.cook-check-ux-gig-view.log` |
| `npm run check:gig` | 0 | PASS | `.cook-check-gig.log` |
| `npm run check:gig-corners` | 0 | PASS (4m56s) | `.cook-check-gig-corners.log` |
| `npm run check:guest` (run 1) | 1 | FAIL (unrelated guest-pass chat revoke timing flake: showed `"This pass has ended."` instead of `"This pass was ended by the band"`) | `.cook-check-guest.log` |
| `npm run check:guest` (rerun once) | 0 | PASS (4m20s) | `.cook-check-guest-rerun.log` |
| `npm run check:fanout` | 0 | PASS (1m2s) | `.cook-check-fanout.log` |

## Rule flips
All existing assertions preserved in intent; re-pins committed in `9f51aac`:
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

## Out-of-scope note
REPIN-NEEDED `scripts/check-ux-theme-sweep.ts`:418,596,599 Still references `.band-status-face` and `.band-status-faces` (outside wave 2 owned files; not edited here).

## Bite proof
Temporary mutations in `src/band-status.tsx`, each run once and reverted (`git diff -- src/` verified empty after revert):
1. **Bite 1** (`.cook-bite-1.log`, `npm run check:band-status`, exit 1): removed `|| !opens` guard (`if (players.length === 0) return null;`). Red cases (5):
   - `F3 on a live gig with no feed, a regular member cannot open Band status, and the backup cannot either`
   - `only the admin and the leader see Band status`
   - `a member gets no door and sees no one's sync status`
   - `a lead handed off and back does not reopen Band status untapped`
   - `F3 on a live gig with no feed, a member has no door`
2. **Bite 2** (`.cook-bite-2.log`, `npm run check:band-status`, exit 1): removed `band-status-door-amber` class (`className="account-secondary band-status-door"`). Red cases (4):
   - `with sync data the door carries the amber mark class when a player is amber`
   - `the door shows the amber mark when any row is amber and clears when none is`
   - `'Heard 2 s ago' updates from the leader's last ping, and a player not heard for 10 s shows amber`
   - `F5 a feed arriving under the open panel draws route words, bars, ratings and amber for out of sync`
3. **Bite 3** (`.cook-bite-3.log`, `npm run check:ux-band-status`, exit 1): removed `|| !opens`, dropped `band-status-door-amber`, added `<span className="band-status-face" />`, added inline `style={{ height: "24px", minHeight: "24px", maxHeight: "24px" }}`, passed `players={shown.slice(0, 1)}` to `BandStatusPanel`. Red cases (12):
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
   - `F4 the amber mark appears when one player drops, and clears when they return` (timed out on Hold to start in that run; amber mark mutation verified red in Bite 2)
   - `F5 the door box is at least 44 px at 344, 360, 412 and 884 px with no inline styles`

## UI proof
Log: `.cook-ui-proof.log` (exit 0). Checked widths 344, 360, 412, 884 px in both `stage` and `day` themes — zero horizontal overflow and zero `.band-status-face` elements on every view:
- `next-gig-card` (stage/day): `faces=0, doors=0`
- `gig-planned-admin` (stage/day): `faces=0, doors=1`, box `119x64`, contrast `13.93:1` (stage: `rgb(234, 246, 255)` on `rgb(20, 37, 66)`) / `14.02:1` (day: `rgb(12, 45, 77)` on `rgb(255, 255, 255)`)
- `gig-live-admin` (stage/day): `faces=0, doors=1`, box `119x64`, same contrast
- `gig-planned-member` (stage/day): `faces=0, doors=1`, box `119x64`, same contrast
- `gig-live-member` (stage/day): `faces=0, doors=0`
- `gig-planned-leader` (stage/day): `faces=0, doors=1`, box `119x64`, same contrast
- `gig-live-guest` (stage/day): `faces=0, doors=0`
- `gig-live-leader` (door=1, panel opens): covered by `check:ux-band-status` `F2` and `check:gig-check-in` `K18`.
- Open panel screenshots (visually inspected):
  - `reports/band-status-faces-remove/panel-stage.png` (panel name contrast `12.25:1`: `rgb(234, 246, 255)` on `rgb(30, 47, 74)`)
  - `reports/band-status-faces-remove/panel-day.png` (panel name contrast `12.83:1`: `rgb(12, 45, 77)` on `rgb(238, 246, 252)`)

## EDGE-CASES rows
| band-status-faces-remove | Plain member or guest on a live gig opens `#/gig/:band/:gig`; circles are gone and `BandStatusDoor` returns null for anyone `opensBandStatus` denies (guests also have `band === null`). | Covered by `check:ux-band-status` F1/F2 + `check:gig-check-in` 1004-1006 + `check:band-status` F3. |
| band-status-faces-remove | `scripts/check-ux-theme-sweep.ts` lines 418, 596, 599 still reference `.band-status-face` / `.band-status-faces` (outside wave 2 owned files). | Follow-up re-pin needed outside this cook. |
| band-status-faces-remove | Leader's phone drops a player during a live gig; `BandStatusDoor` shows `--band-status-amber-mark` (`"!"`) and `--danger` dashed border, clearing when the player returns. | Covered by `check:ux-band-status` F4 + `check:band-status` amber door cases. |

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| circles gone everywhere | `check:ux-band-status` `F1` (3/3 runs) + UI proof `faces=0` | PASS | `.cook-check-ux-band-status-r1.log`, `.cook-check-ux-band-status-r2.log`, `.cook-check-ux-band-status-r3.log`, `.cook-ui-proof.log` |
| door shown to the right people | `check:ux-band-status` `F2` (3/3 runs) + `F1/F2 guest` + `check:gig-check-in` 1004–1006 + Bite 1 | PASS | `.cook-check-ux-band-status-r3.log`, `.cook-check-gig-check-in.log`, `.cook-bite-1.log` |
| door opens the same panel | `check:ux-band-status` `F3` (3/3 runs) + `check:gig-check-in` 541–542 + Bite 3 | PASS | `.cook-check-ux-band-status-r3.log`, `.cook-check-gig-check-in.log`, `.cook-bite-3.log` |
| trouble still visible | `check:ux-band-status` `F4` (3/3 runs) + `check:band-status` amber cases + Bite 2 | PASS | `.cook-check-ux-band-status-r3.log`, `.cook-check-band-status.log`, `.cook-bite-2.log` |
| door is tappable | `check:ux-band-status` `F5` (3/3 runs, >=44 px, no inline styles) + UI proof (`119x64`) + Bite 3 | PASS | `.cook-check-ux-band-status-r3.log`, `.cook-ui-proof.log`, `.cook-bite-3.log` |
| nothing else broke | All 9 named checks green (`check:guest` rerun once and passed); CI Deep verify pending on push | PASS (Windows named checks) / UNPROVEN (CI Deep verify) | `.cook-build.log`, `.cook-check-band-status.log`, `.cook-check-ux-band-status-r3.log`, `.cook-check-gig-check-in.log`, `.cook-check-ux-gig-view.log`, `.cook-check-gig.log`, `.cook-check-gig-corners.log`, `.cook-check-guest-rerun.log`, `.cook-check-fanout.log` |
