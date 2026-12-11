## HANDOFF
GOAL: Add one watch-only row to scripts/check-one-copy.ts: no file under src/ imports from worker/, so the phone bundle never pulls server code. Worker imports of shared src/ model files stay allowed.
DECIDED: Terry t1389u (Dec 7 5:49 PM ET), AIE-talk pick 3. Neon (gemini-4-neon-high, agy): small tooling row with a planted-case proof; Opus reviews. Log-only for one batch. After aie-repeat-miss-rows (same file).
REJECTED: blocking from day one; a new package; a row that forbids worker/ -> src/.
Ruled out: editing src/ or worker/ product code; editing existing rows.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: fe8bf116: src/ -> worker/ imports 0 and worker/ -> src/ in 13 files at 8e863c3; count both again and report.
NEEDS TERRY: none
Decisions locked (planning grill): no product line applies; order only: step 3, with import-setlist, before the hold menus.
Context budget: 140K

# aie-import-wall: watch-only src/ -> worker/ import wall

Branch `cook/aie-import-wall`. Laptop cook (Windows).
No product code under `src/` or `worker/` changed. The only repo code change is one new watch-only entry (`src-imports-worker`) appended to the existing `WATCH` table in `scripts/check-one-copy.ts` (+41 lines added, 0 removed). The proof script is `reports/aie-import-wall/proof/wall-proof.mjs`, with captured logs in `reports/aie-import-wall/tool-logs/`.

## What changed

`scripts/check-one-copy.ts` reuses pick 1's `WATCH` table (`watch: true`, printed via `WATCH ${what}: ${at}. Fix: ${fix}` without calling `check()` or modifying `failures`, so exit code never changes). No existing row, case, loop, or assertion was edited.

- **Row:** `src-imports-worker` (`watch: true`)
- **Scanned files:** every `.ts` / `.tsx` file under `src/` (146 files in current tree). `worker/` files are not scanned, so `worker/` -> `src/` imports remain allowed.
- **Scanned specifiers:** strips line (`//`) and block (`/* ... */`) comments while preserving string literals and line numbers, then scans:
  - static and type `import` / `export ... from "..."` (single-line and multi-line)
  - side-effect static `import "..."`
  - dynamic `import("...")` and TypeScript `import("...").T` type queries
- **Resolution:** strips `?query` / `#hash`, resolves relative specifiers (`.` / `..`) against `posix.dirname(file)` (and root-relative `/worker/...` paths against repo root), and matches `resolved === "worker" || resolved.startsWith("worker/")`. Non-worker siblings (`../worker-other/...`), local `src/worker/...`, and bare packages (`worker-*`) do not match.
- **Output format:** `WATCH src-imports-worker: <file:line>. Fix: move the shared code to a src/ model file`
- **Off switches:** `IMPORT_WALL_WATCH=0` skips this row (returning `[]` while keeping other `WATCH` rows active); `ONE_COPY_WATCH=0` skips the entire `WATCH` block.

## Recount of cross-boundary imports

Recounted across the current tree (146 `.ts`/`.tsx` files under `src/`, 27 `.ts`/`.tsx` files under `worker/`):

- **`src/` -> `worker/`:** **0** imports in **0** files.
- **`worker/` -> `src/`:** **29** import statements in **13** files (matching the 13 files recorded at `8e863c3`):
  1. `worker/codes.ts`: `../src/code-link` (:1), `../src/data-kinds` (:2)
  2. `worker/directory-account.ts`: `../src/handle` (:1)
  3. `worker/directory-friends.ts`: `../src/handle` (:1)
  4. `worker/directory-inbox.ts`: `../src/chat-model` (:1), `../src/band-library-model` (:2), `../src/setlist-code-model` (:3), `../src/share-rule` (:4), `../src/types` (:5)
  5. `worker/room-backup.ts`: `../src/backup-keys` (:1)
  6. `worker/room-chat.ts`: `../src/chat-model` (:1)
  7. `worker/room-export.ts`: `../src/chordpro` (:1), `../src/song-notes-model` (:2)
  8. `worker/room-gig.ts`: `../src/band-library-model` (:1), `../src/gig-plan-model` (:2), `../src/routes` (:3)
  9. `worker/room-library.ts`: `../src/band-library-model` (:2), `../src/chart-key` (:3), `../src/chordpro` (:4), `../src/types` (:5)
  10. `worker/room-members.ts`: `../src/bands-model` (:1)
  11. `worker/room-notes.ts`: `../src/song-notes-model` (:1)
  12. `worker/room-relay.ts`: `../src/gig-state` (:1), `../src/leader-fanout` (:2)
  13. `worker/room.ts`: `../src/chat-model` (:2), `../src/gig-check-in-model` (:3), `../src/leader-fanout` (:4), `../src/links/link` (:5), `../src/routes` (:18)

## Before/after (WATCH count at base vs PR head)

| Tree | `src-imports-worker` WATCH | Other WATCH (W1 / W2) | `ok` / `FAIL` lines | Exit |
|---|---|---|---|---|
| Base (`scripts/check-one-copy.ts` before edit) | 0 | 0 / 2 | 41 / 0 | 0 |
| PR head (`scripts/check-one-copy.ts` with row) | 0 | 0 / 2 | 41 / 0 | 0 |
| Planted temp copy (6 `src/` -> `worker/` imports + 3 ignored controls) | 6 | 0 / 2 | 41 / 0 | 0 |
| Planted temp copy with `IMPORT_WALL_WATCH=0` | 0 | 0 / 2 | 41 / 0 | 0 |

Base and PR head `npm run check:one-copy` outputs are byte-for-byte identical (41 `ok`, 0 `FAIL`, 2 pre-existing W2 `WATCH` lines, exit 0).

## Tests-first and mutation proofs

Every proof case was written first in `reports/aie-import-wall/proof/wall-proof.mjs` (runs in isolated temp copies; never edits the worktree) and verified red before/under single-feature mutations, then undone:

1. **Tests-first red baseline (before adding the row to `scripts/check-one-copy.ts`):**
   - `wall` mode (exit 1): `FAIL planted copy prints exact 6 WATCH src-imports-worker lines (got 0: none)`
   - `off` mode (exit 1): `FAIL IMPORT_WALL_WATCH=1 prints all 6 WATCH src-imports-worker lines (got 0)`
2. **Mutation — disable `IMPORT_WALL_WATCH === "0"` off switch (reverted immediately after):**
   - `off` mode (exit 1): `FAIL IMPORT_WALL_WATCH=0 prints 0 WATCH src-imports-worker lines (got 6)`
3. **Mutation — remove `src/`-only / `worker/`-target direction guard so `worker/` -> `src/` is flagged (reverted immediately after):**
   - `reverse` mode (exit 1): `FAIL 13 worker/ -> src/ files print 0 WATCH src-imports-worker lines` and `FAIL extra worker/ -> src/ imports print 0 WATCH src-imports-worker lines (got 941)` (`2 failed`)

## Checks run (foreground, one at a time)

- `npm run check:one-copy` -> exit `0` (`41 ok`, `0 FAIL`, `0 WATCH src-imports-worker`, `2` pre-existing W2 WATCH lines, `all passed`)
- `npm run build` -> exit `0` (`tsc --noEmit && vite build`, built in 2.60s)
- `npm run check:portable` -> exit `0` (`check:portable passed: planted fixtures caught, 404 page finds its root, deploy config complete, tree clean`)
- `node node_modules/eslint/bin/eslint.js scripts/check-one-copy.ts reports/aie-import-wall/proof/wall-proof.mjs` -> exit `0` (0 errors, 0 warnings)
- `node node_modules/prettier/bin/prettier.cjs --check reports/aie-import-wall/proof/wall-proof.mjs` -> exit `0` (and the new lines 310-350 of `scripts/check-one-copy.ts` are Prettier-clean; existing lines were left untouched per brief)

## EDGE-CASES rows

None (no new edge-case failures encountered; watch-only tooling row).

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| wall reports | planted copy (static, type, side-effect, re-export, dynamic, nested `src/links/` + 3 ignored controls) shows exact 6 `WATCH src-imports-worker` lines, exit 0; removed shows 0, exit 0 -> `reports/aie-import-wall/tool-logs/wall.log` | exit 0, `all passed` (6 WATCH planted, 0 removed, 0 FAIL) |
| reverse allowed | 13 `worker/` -> `src/` files (29 imports) + extra planted `worker/` -> `src/` type & dynamic imports give 0 `WATCH src-imports-worker` lines, exit 0 -> `reports/aie-import-wall/tool-logs/reverse.log` | exit 0, `all passed` (13 files verified, 0 WATCH src-imports-worker, 0 FAIL) |
| off switch | `IMPORT_WALL_WATCH=0` gives 0 `WATCH src-imports-worker` lines (`=1` keeps 6; `ONE_COPY_WATCH=0` gives 0 total), exit 0 -> `reports/aie-import-wall/tool-logs/wall-off.log` | exit 0, `all passed` |
| before/after | WATCH count at base and PR head + cross-boundary recount in REPORT above | Base: 0 `src-imports-worker` WATCH (2 W2), exit 0; Head: 0 `src-imports-worker` WATCH (2 W2), exit 0; `src/` -> `worker/` = 0, `worker/` -> `src/` = 29 imports in 13 files |
| check:one-copy | `npm run check:one-copy` | exit 0 (`41 ok`, `0 FAIL`, identical to base) |
| build | `npm run build` | exit 0 (`tsc --noEmit && vite build`) |
| check:portable | `npm run check:portable` | exit 0 (`check:portable passed`) |
