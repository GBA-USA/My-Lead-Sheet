## HANDOFF
GOAL: A band invite made from now on never ends (spec #17). Joining with one still adds a regular member, which is already true and gets pinned.
DECIDED: Antigravity Gemini Helium (gemini-helium-high), small (batch bands-redesign-20261222, wave 1). Base origin/mls-int-20261113 (6c7bb13). No table change. `POST /api/codes` with `kind: "band"`: `expiresAt` is now ten years out (`NEVER_MINUTES`, the constant the band setlist code already uses; src/codes.tsx `endLine` already prints "Doesn't expire"). Reuse rule for `band`: reuse a live code only when its whole life (`expires_at - created_at`) is at least the minter's current length; otherwise make a new one. Write the comparison generally against `minter.minutes`, so no other kind changes. Links already shared are not touched: the end time is inside the signed link, so an old link works until its own end and then says "This link ended on <day>. Ask for a fresh one." as today. `POST /api/bands/reset-link` already stops every live band code, old and new; unchanged.
REJECTED: lengthening or killing links already sent; table changes; screen changes; creator-only invite gates (band-creator-gates, wave 2).
Ruled out: changing who may invite in this cook (creator-only invites come in wave 2).
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.

## What changed
- `worker/codes.ts`:
  - `MINTERS.band.minutes`: changed `7 * DAY_MINUTES` → `NEVER_MINUTES`.
  - `POST /api/codes`: computed `const lengthMs = Math.round(minter.minutes * (Number(c.env.CODE_MINUTE_MS) || MINUTE_MS));` so `expires_at` is always an integer millisecond (matching `src/code-link.ts` `PAYLOAD`) and `expires_at - created_at === lengthMs` for newly minted codes.
  - Reuse query: added `AND expires_at - created_at >= ?` (parameterized with `lengthMs`) generally for any `minter.reuse` kind, so a live legacy 7-day band invite is never handed back when a new band invite is requested, while every other kind is unchanged.
- `scripts/check-band-invite-forever.ts` (new): API-level check covering cases 1–6. Uses `startApi` from `scripts/api-session.ts` with `persist` + `node:sqlite` `DatabaseSync` to seed real HMAC-signed legacy 7-day `codes` rows (one live, one ended) directly into the Directory DO's `codes` table for cases 3 and 4.
- `package.json`: added `"check:band-invite-forever": "tsc -p worker && node --experimental-strip-types scripts/check-band-invite-forever.ts"`.
- `scripts/check-ux-invite-links.ts`: re-pinned "The Short Band" server `CODE_MINUTE_MS` from `"1"` to `"0.001"` and added integer assertion on `ending.expiresAt`.

Note: `worker/room-members.ts` was mutated only temporarily for bite proofs M3–M5 and reverted cleanly back to its original lines. No screen files or table schemas were modified. No `git add` or `git commit` was run (per writer overrides; changes left in working tree). Also `git status`/`git log` in the sandbox printed `fatal: not a git repository: (NULL)` because the worktree `.git` pointer is outside the sandbox; `context/INDEX.md` does not exist in this worktree.

## Rule flips
| Check | Lines | Old | New | Reason |
|---|---|---|---|---|
| `scripts/check-ux-invite-links.ts` | 63, 330 | `CODE_MINUTE_MS: "1"` (no integer assert on `ending.expiresAt`) | `CODE_MINUTE_MS: "0.001"` and `assert.ok(Number.isSafeInteger(ending.expiresAt), ...)` | Band invites now use `NEVER_MINUTES` (10 years); at `0.001` ms/min, 10 years is ~5.26 seconds, keeping "The Short Band" on a band link while verifying integer rounding of `expiresAt`. |

## Red on base (tests written first)
`npm run check:band-invite-forever` run before editing `worker/codes.ts` (log: `C:\Users\order\.gemini\antigravity-cli\brain\98f404b4-7bdf-488e-8d62-c1a873ebdf2b\scratch\red-on-base.log`, exit code **1**):
- First sandboxed attempt failed with `EPERM` on `C:\Users\order\AppData\Roaming\xdg.config\.wrangler\logs` and `UND_ERR_HEADERS_TIMEOUT` on Miniflare loopback `fetch` (sandbox network/loopback restriction); rerun with `BypassSandbox: true` completed in <10s.
- `FAIL 1. band invite expiresAt is at least 9 years out and a second ask returns the same code: expiresAt is at least 9 years out (got 7.0 days)`
- `FAIL 2. with CODE_MINUTE_MS small, friend-now ends while the band invite made beside it still previews and joins: band invite still previews ({"error":"code-ended"})`
- `FAIL 3. legacy 7-day invite joins before end, is refused code-ended after end, and new ask returns a different never-ending code: new ask does not reuse the live 7-day legacy invite`
- `FAIL 4. Reset link stops both the legacy and the new code: reset-link stops both the legacy and the new code (stopped=1)` (cascaded from case 3)
- `FAIL 5. joining adds role member, never admin; a second join by the same player changes nothing: Ann joins with never-ending link ({"error":"bad-code"})` (cascaded from case 4)
- `FAIL 6. removed member is refused code-removed on the never-ending link and gets in with a link made after Reset link: Terry removes Ann ({"error":"not-found"})` (cascaded from case 5)

## Bite proof
Each mutation was applied one at a time, `npm run check:band-invite-forever` was run, red case names were recorded, and the mutation was reverted before the next run.

| Mutation | Target | Exit | Red case names | Reverted |
|---|---|---|---|---|
| Base code (`MINTERS.band.minutes = 7 * DAY_MINUTES`, no life check in reuse) | `worker/codes.ts` | 1 | Cases 1, 2, 3 (plus 4, 5, 6 cascaded) | Replaced by fix |
| M2: drop `AND expires_at - created_at >= ?` from reuse query | `worker/codes.ts` | 1 | Case 3: `new ask does not reuse the live 7-day legacy invite` (cases 1, 2 stayed `ok`; 4, 5, 6 cascaded) | Yes |
| M3: `'member'` → `'admin'` in `bandRoom.join` `INSERT`/`ON CONFLICT` | `worker/room-members.ts` | 1 | Cases 2 (`joined as regular member`, `'admin' !== 'member'`), 3 (`Mike joined as member via legacy invite`, `'admin' !== 'member'`), plus 4, 5, 6 cascaded | Yes |
| M4: remove `if (me?.state === "removed" && code.madeAt <= me.changed_at) throw refused("code-removed");` | `worker/room-members.ts` | 1 | Case 6: `removed Ann is refused code-removed on the never-ending link` (`[200, undefined]` vs `[410, 'code-removed']`; cases 1–5 stayed `ok`) | Yes |
| M5: append `AND 0` to `POST /api/bands/reset-link` `UPDATE codes` | `worker/room-members.ts` | 1 | Case 4: `reset-link stops both the legacy and the new code (stopped=0)` (cases 1–3 stayed `ok`; 5, 6 cascaded) | Yes |

Bite logs live under `C:\Users\order\.gemini\antigravity-cli\brain\98f404b4-7bdf-488e-8d62-c1a873ebdf2b\scratch\bite-m*.log`.

## Check exit codes
All checks ran one at a time in the foreground (`build` sandboxed; Miniflare checks with `BypassSandbox: true` due to the sandbox's `UND_ERR_HEADERS_TIMEOUT` on local `workerd`).

| Command | Exit code | Result | Log |
|---|---|---|---|
| `npm run build` | 0 | `✓ built in 2.71s` | `scratch\build.log` |
| `npm run check:band-invite-forever` (run 1 of 3) | 0 | `check:band-invite-forever passed` | `scratch\forever-run1.log` |
| `npm run check:band-invite-forever` (run 2 of 3) | 0 | `check:band-invite-forever passed` | `scratch\forever-run2.log` |
| `npm run check:band-invite-forever` (run 3 of 3) | 0 | `check:band-invite-forever passed` | `scratch\forever-run3.log` |
| `npm run check:band-invite-forever` (post-mutation final) | 0 | `check:band-invite-forever passed` | `scratch\forever-final.log` |
| `npm run check:codes` | 0 | `check:codes passed` | `scratch\check-codes.log` |
| `npm run check:join-links` | 0 | `check:join-links passed` | `scratch\check-join-links.log` |
| `npm run check:removed-member-code` (`RMC_SHOTS=...`) | 0 | `check:removed-member-code: all passed` | `scratch\check-removed-member-code.log` |
| `npm run check:bands` | 0 | `check:bands passed` | `scratch\check-bands.log` |
| `npm run check:ux-invite-links` | 0 | `check:ux-invite-links passed` | `scratch\check-ux-invite-links.log` |

Note on failure reruns: the initial sandboxed run of `check:band-invite-forever` timed out inside Miniflare loopback (`UND_ERR_HEADERS_TIMEOUT`, exit 1); re-running with `BypassSandbox: true` succeeded immediately and gave the clean base-red output above. No other check failed.

## Screenshots (360 px Show as QR reading "Doesn't expire")
Captured via `check:removed-member-code` with `RMC_SHOTS` and visually inspected; both themes show `Join Porch Band` with `"Doesn't expire"` directly above the link:
- `day` (360 px): `reports/band-invite-no-expiry/shots/reset-ask-360-day.png`
- `stage` (360 px): `reports/band-invite-no-expiry/shots/reset-ask-360-stage.png`

## EDGE-CASES rows
| Area | Edge case | Behavior | Covered by |
|---|---|---|---|
| Band invite links | Fractional `CODE_MINUTE_MS` (e.g. `0.001`) | `lengthMs = Math.round(minter.minutes * (Number(c.env.CODE_MINUTE_MS) || MINUTE_MS))` keeps `expires_at` an integer matching `src/code-link.ts` `PAYLOAD` and guarantees `expires_at - created_at === lengthMs` for reuse. | `check:ux-invite-links` ("The Short Band"), `check:band-invite-forever` case 2 |
| Band invite reuse | Live legacy 7-day `band` row exists when maker asks for a new band invite | Reuse query requires `expires_at - created_at >= lengthMs`, so the 7-day code is left live (still joins until its end, then `code-ended`) and a distinct 10-year code is minted. | `check:band-invite-forever` case 3 |
| Band invite reset & removal | Both a live legacy 7-day band code and a new 10-year band code exist | `POST /api/bands/reset-link` stops both (`stopped === 2`). Removed member is refused `code-removed` on the 10-year link until a new link is minted after Reset link. | `check:band-invite-forever` cases 4, 6 |

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| new band invite never ends | check:band-invite-forever cases 1, 2 | PASS | `C:\Users\order\.gemini\antigravity-cli\brain\98f404b4-7bdf-488e-8d62-c1a873ebdf2b\scratch\forever-final.log` |
| old link not handed back, ends on its own | check:band-invite-forever case 3 | PASS | `C:\Users\order\.gemini\antigravity-cli\brain\98f404b4-7bdf-488e-8d62-c1a873ebdf2b\scratch\forever-final.log` |
| Reset link and removal still work | check:band-invite-forever cases 4, 6 | PASS | `C:\Users\order\.gemini\antigravity-cli\brain\98f404b4-7bdf-488e-8d62-c1a873ebdf2b\scratch\forever-final.log` |
| join adds a regular member | check:band-invite-forever case 5 | PASS | `C:\Users\order\.gemini\antigravity-cli\brain\98f404b4-7bdf-488e-8d62-c1a873ebdf2b\scratch\forever-final.log` |
| ended words still covered | check:ux-invite-links green, Rule flips row | PASS | `C:\Users\order\.gemini\antigravity-cli\brain\98f404b4-7bdf-488e-8d62-c1a873ebdf2b\scratch\check-ux-invite-links.log` |


## CoS note (Dec 23, 2026, ~12:05 AM ET)
An automatic corrective later committed out-of-scope edits (src/account.tsx and scripts/check-account-config-race.ts, chasing an unrelated check:a11y-bundle CI flake). CoS stopped it and reverted both commits (afa4cde, 612317e), so this branch holds only the invite-code files above. CoS reran the named checks one at a time at 612317e with Edge as the browser: build, check:band-invite-forever, check:codes, check:join-links, check:removed-member-code, check:bands, check:ux-invite-links all exit 0.

