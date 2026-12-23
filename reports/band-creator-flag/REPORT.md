## HANDOFF
GOAL: The server tells the phone which bands the player created, who the creator is, and how many setlists each band holds. Nothing a player sees changes yet.
DECIDED: Antigravity Gemini Neon (gemini-4-neon-high), small, additive only (batch bands-redesign-20261222, wave 1). Base origin/mls-int-20261113 (6c7bb13). No table or column change: `meta.created_by` exists and is never null. `GET /api/bands`: each band gains `created: boolean` (true when `meta.created_by` is the caller and the caller is an active member) and `setlists: number` (rows in `band_setlists`). Every reply that is a `BandView` (`POST /api/bands/open`, `create`, `join`, `make-admin`, `remove-admin`, `remove`, `settings`) gains `createdBy: string` (the creator's user id), `created: boolean`, and `creator: true` on the creator's row in `members`. `members` order does not change. `createdBy` is sent even when the creator is no longer an active member; then no row carries `creator: true`. Types in src/bands-model.ts: `BandSummary` adds `created?`, `setlists?`; `BandView` adds `createdBy?`, `created?`; `Member` adds `creator?`. All new fields optional on the phone; missing reads as not created (older cached replies and the mocks in check-guest-pass-revoke.ts:156 and check-session-end.ts:271 send none).
REJECTED: schema changes; changing member order; any screen change; server permission gates (that is band-creator-gates, wave 2).
Ruled out: treating an admin as the creator (Brian, Dec 22: creator means strictly the person who created the band).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.

## Changes
- `src/bands-model.ts`: added optional fields `creator?: true` on `Member`, `created?: boolean; setlists?: number` on `BandSummary`, and `createdBy?: string; created?: boolean` on `BandView`.
- `worker/room-members.ts`:
  - `view`: refuses non-band rooms (`if (meta.kind !== "band") throw refused("no-band")`), preserves the exact `ORDER BY role = 'admin' DESC, display_name COLLATE NOCASE, user_id` query, marks only the active creator row with `creator: true`, and adds `createdBy: meta.created_by` and `created: meta.created_by === userId` (covers all 7 `BandView` routes: `POST /api/bands/open`, `create`, `join`, `make-admin`, `remove-admin`, `remove`, `settings`).
  - `bandRoom.summary`: returns `null` for non-band rooms (`meta.kind !== "band"`), counts rows in `band_setlists` via fixed SQL `SELECT count(*) AS n FROM band_setlists`, and adds `created: meta.created_by === userId` and `setlists`.
- `scripts/check-band-creator.ts` (new): API-level two-player check (`Terry Bass`, `Mike Keys`) covering all 6 required cases and all 7 `BandView` routes.
- `package.json`: added `"check:band-creator": "tsc -p worker && node --experimental-strip-types scripts/check-band-creator.ts"`.

## Tests-first red on base
Ran `npm run check:band-creator` before editing `worker/room-members.ts` or `src/bands-model.ts` (exit code `1`):
- `FAIL 1. maker's /api/bands row has created: true; joined member's has created: false: create reply: createdBy is 01MAG9XRFWPV17F6NVFDF7S4JK`
- `FAIL 2. setlists counts 0, then 1 after a share, then 0 after the unshare: maker sees 0 setlists before sharing`
- `FAIL 3. open names createdBy, marks exactly one member row creator: true, and keeps member order: maker open: createdBy is 01MAG9XRFWPV17F6NVFDF7S4JK`
- `FAIL 4. an admin who did not create the band has created: false after make-admin: make-admin reply: createdBy is 01MAG9XRFWPV17F6NVFDF7S4JK`
- `FAIL 5. after the creator leaves, createdBy stays their id, no row has creator: true, and nobody has created: true: remaining admin open after creator left: createdBy is 01MAG9XRFWPV17F6NVFDF7S4JK`
- `FAIL 6. a DM room and a removed member get no band view, as today: bandRoom.summary returns null for a DM room`
- Log: `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-base-red.log`

## Bite proofs (each mutation run once, then undone)
| Mutation | Feature line reverted/mutated | Red case(s) | Exit | Log |
|---|---|---|---|---|
| A | `worker/room-members.ts` `bandRoom.summary`: omit `created: meta.created_by === userId` | Cases 1, 4, 5 | 1 | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\bite-a-summary-created.log` |
| B | `worker/room-members.ts` `bandRoom.summary`: hardcode `setlists: 0` instead of `SELECT count(*) AS n FROM band_setlists` | Case 2 | 1 | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\bite-b-summary-setlists.log` |
| C | `worker/room-members.ts` `view`: omit `creator: true` on the creator's member row | Cases 1, 3, 4, 6 | 1 | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\bite-c-view-creator-flag.log` |
| D | `worker/room-members.ts` `view`: set `created: me.role === "admin"` (ruled-out admin-as-creator bug) | Cases 4, 5 | 1 | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\bite-d-admin-as-creator.log` |
| E | `worker/room-members.ts` `view` and `bandRoom.summary`: remove `meta.kind !== "band"` guard | Case 6 | 1 | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\bite-e-dm-kind-guard.log` |

All mutations were undone before the final green runs.

## Check exit codes
| Check | Exit code | Notes | Log path |
|---|---|---|---|
| `tsc -p worker` | 0 | Clean | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\tsc-worker.log` |
| `npm run build` | 0 | `tsc --noEmit && vite build` clean | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\build.log` |
| `npm run check:band-creator` (run 1/3) | 0 | All 6 cases passed | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-green-1.log` |
| `npm run check:band-creator` (run 2/3) | 0 | All 6 cases passed | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-green-2.log` |
| `npm run check:band-creator` (run 3/3) | 0 | All 6 cases passed | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-green-3.log` |
| `npm run check:api` | 0 | Passed | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-api.log` |
| `npm run check:sql-audit` | 0 | All static + 600 seeded + Miniflare SQL audit checks passed | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-sql-audit.log` |
| `npm run check:bands` | 0 | All 12 API + browser checks passed (initial sandboxed run stalled launching headless Edge renderer; passed outside sandbox) | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-bands.log` |
| `npm run check:hold-members` | 0 | All 29 server + browser checks passed (initial sandboxed run stalled launching headless Edge renderer; passed outside sandbox) | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-hold-members.log` |

## EDGE-CASES rows
- `band-creator-flag`: A band admin who did not create the band (`meta.created_by !== userId`) receives `created: false` in both `GET /api/bands` and every `BandView` reply, and their member row carries no `creator` field.
- `band-creator-flag`: When the band's creator leaves (after another admin exists), `BandView.createdBy` remains the creator's `userId`, no row in `members` carries `creator: true`, and no active member receives `created: true`.
- `band-creator-flag`: `bandRoom.summary` returns `null` and `bandRoom.view` refuses `no-band` when `meta.kind !== "band"`, matching the HTTP `bandIdIn` guard so DM rooms never yield a band view or summary.

CI note (CoS, Dec 23, 2026): Deep verify rerun 51244412825 on cfa0bc6a finished success (all shards).

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| list says who created | check:band-creator cases 1, 4 (red on base, bite-proven A/C/D, green 3/3) | PASS | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-green-3.log` |
| setlist count | check:band-creator case 2 (red on base, bite-proven B, green 3/3) | PASS | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-green-3.log` |
| view names creator | check:band-creator cases 3, 5 (red on base, bite-proven C/D, green 3/3) | PASS | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-green-3.log` |
| no view where none today | check:band-creator case 6 (red on base, bite-proven C/E, green 3/3) | PASS | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-band-creator-green-3.log` |
| nothing else broke | `tsc -p worker`, `build`, `check:api`, `check:sql-audit`, `check:bands`, `check:hold-members` all exit 0 | PASS | `C:\Users\guard\.gemini\antigravity-cli\brain\91b0c5c6-9044-4b78-8512-10080df883f6\scratch\check-hold-members.log` |
