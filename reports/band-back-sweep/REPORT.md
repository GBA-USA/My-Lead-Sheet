> **Superseded in part, Dec 29 2026.** The finish pass ran everything marked UNPROVEN below, edited the source to meet the size cap and re-pinned `check:shared-setlists`. Current results are in [FINISH.md](FINISH.md). `REPIN-NEEDED src/gig-plan.tsx:443` is closed in [GIG-SONG.md](GIG-SONG.md).

# HANDOFF
GOAL: No page shows a Back button. A friend's setlist and Band settings get their own addresses, so the phone's Back, the menu button and Escape each leave them. Plan a gig loses its Back on a healthy screen. Step-back buttons inside popup sheets stay.
DECIDED: Cook 14 of 14, wave 5. Antigravity, gemini-helium-high. after=band-setlist-manage, band-song-owner-edit. Build Dec 26 PLAN 4.3 and 5.8 as written. "Everywhere" means every page. Brian and Terry locked this on Dec 28, so the cook is no longer optional. Merge waits for the operator's review.
REJECTED: removing a step back inside a modal sheet (the setlist builder, Import, sign-in); removing a "Back to …" link from a failed or empty screen; bringing any Back button back; editing src/App.tsx or src/account.tsx.
Ruled out: editing `src/gig-plan.tsx` (outside owned list — flagged `REPIN-NEEDED` below); editing existing checks under Neon writer rule 3 (`scripts/check-shared-setlists.ts:795` flagged `REPIN-NEEDED` below); running `npm install` (forbidden); deploying or touching `.git`.
DONE MEANS: All owned Back removals and both new route addresses (`#/setlists?friend=<id>` and `#/band/<bandId>/settings`) implemented; `scripts/check-back-sweep.ts` written, red on base, green on unit head, bite proof red on mutation and green after revert. Live Chrome/Miniflare checks, `npm run build`, `npm run check:song-import` bundle delta, and screenshots are **UNPROVEN** on this laptop because `node_modules` junction target `C:\Users\order\cooks\My-Lead-Sheet\node_modules` contains only `.vite-temp` (no `tsc`, `vite`, `esbuild`, `wrangler`, or `react` installed). CI Deep verify on Linux must run them.

---

## Turn-1 Back button grep beside brief's list

Buttons named exactly `Back` (or `Back to the band`) outside `[role="dialog"]`:

| File & line | Component | In brief? | Action |
|---|---|---|---|
| `src/shared-setlists.ts:328` | `FriendOpen` | Yes | Removed `Back` button; Escape guarded against open overlays |
| `src/library-lists.tsx:764` | `SharedOpenNote` | Yes | Removed `Back` button; failed state keeps `<a href="#/setlists">Back to Setlists</a>` |
| `src/band-page.tsx:350,596` | `backToBand` in `settings` view | Yes | Removed `backToBand` and gave Band settings `#/band/<bandId>/settings` |
| `src/plan-gig.tsx:167,213` | `back` ("Back to the band") on healthy Setlist step | Yes | Hidden on healthy Setlist-pick screen; kept on failed/stale/non-admin/empty-non-creator/gone-setlist screens |
| `src/gig-plan.tsx:443` | `GigSong` (band song opened from My Songs search) | **No** | **REPIN-NEEDED** (left untouched — outside owned FILES list) |

Kept intentionally (modal sheet step-backs inside `[role="dialog"]`):
- `src/account-email.tsx:295,317,336,358,457` (sign-in flow)
- `src/live-choice.tsx:24,129` (Live choice sheet)
- `src/setlist-builder.tsx:55,654` (setlist builder)
- `src/song-import.tsx:404` (`Back to the list` inside import dialog)

Kept intentionally ("Back to …" links on failed or empty screens):
- `src/shared-setlists.ts:76,194` (`Back to Bands`)
- `src/App.tsx:406` (`Back to Setlists`)
- `src/band-page.tsx:355,626,637` (`Back to bands`)
- `src/band-play.tsx:261` (`Back to Bands` / `Back to Setlists` / `Back to the band`)
- `src/gig-view-screen.tsx:247` (`Back to the band`)
- `src/gig-view.tsx:215` (`Back to the gig`)
- `src/library-lists.tsx:72` (`Back to My Songs`)
- `src/main.tsx:33` (`Back to My Songs`)
- `src/missing-page.tsx:19` (`Back to {TAB_WORDS[tab]}`)
- `src/plan-gig.tsx:176` (`Back to the band` inside `stop()`)

## REPIN-NEEDED

- `REPIN-NEEDED src/gig-plan.tsx:443` `GigSong` renders `<button type="button" className="account-link" onClick={onBack}>Back</button>` outside `[role="dialog"]` when opening a band song from My Songs search results (`src/library-lists.tsx:148`). Outside owned FILES list so left untouched per Run notes.
- `REPIN-NEEDED scripts/check-shared-setlists.ts:795` pins old `["Live", "Back"]` buttons on `FriendOpen`; cook `band-back-sweep` removes the `Back` button so only `["Live"]` remains. Left untouched per Neon writer rule 3.

## Rule flips (for CoS re-pin)

- `scripts/check-shared-setlists.ts:795`:
  - Old: `assert.deepEqual(view.buttons.map((b) => b.name), ["Live", "Back"], "read-only: Live and Back, no Edit, Delete or rename");`
  - New: `assert.deepEqual(view.buttons.map((b) => b.name), ["Live"], "read-only: Live only, no Back, Edit, Delete or rename");`

## What changed

1. `package.json` — added `"check:back-sweep": "tsc -p worker && node --experimental-strip-types scripts/check-back-sweep.ts"` at the end of `check:*` scripts (preserves relative order of all existing `check:*` keys for `check:shared-setlists` S11).
2. `scripts/check-back-sweep.ts` — new check covering unit `parseHash`/helper round-trips + unknown/malformed ids (EC-161), EC-181 button-label check, and full live Chrome/Miniflare suites (`sweep`, `ways-out`, `kind-links`, `sheets-keep-steps`, `plan-gig`, `wrong-link`, `signed-out` under both `ACCOUNT_REQUIRED="1"` and `ACCOUNT_REQUIRED=""` for EC-250, and `widths` across 360/390/768/884/1024/1280 px in `day` and `stage` with `SHOTS` support at 390 and 1280 px).
3. `src/route.ts`:
   - Added `friendId?: string` on `{ name: "setlists" }` and `settings?: true` on `{ name: "band" }`.
   - `parseHash` parses `#/band/:bandId/settings` -> `{ name: "band", bandId, section: "members", settings: true }` and `#/setlists?friend=<digits>` -> `{ name: "setlists", friendId }`; malformed `friend` id -> `{ name: "missing", from: "setlists", link: false }`.
   - Exported `friendSetlistHref`, `openFriendSetlist`, `closeFriendSetlist`, `bandSettingsHref`, `openBandSettings`, `closeBandSettings`.
4. `src/shared-setlists.ts`:
   - `SharedRow.open` saves `sharedRow: key` on the list's history entry for friend rows too (matching band rows), so phone Back / Escape restores focus to the row.
   - `FriendOpen` removes the `Back` button and ignores Escape while a menu, dialog, alertdialog, or hold menu is open.
5. `src/library-lists.tsx`:
   - `SharedOpenNote` removes the `Back` button, guards Escape against open overlays, and keeps `<a href="#/setlists">Back to Setlists</a>` when `failed` is true.
   - `SetlistList` drops local `opened` state and reads `friendId` from `parseHash(window.location.hash)`, uses `openFriendSetlist` / `closeFriendSetlist`, handles Escape when viewing gone friend words or signed-out `#/setlists?friend=<id>`, shows gone words + `Back to Setlists` for unknown numeric `friendId`, and offers `Sign in` when signed out on a friend address.
6. `src/band-page.tsx`:
   - Derived `view` (`"band" | "settings"`) from `parseHash(window.location.hash)` instead of local `useState`.
   - Removed `backToBand` and rendered `BandSettings` without a `Back` button.
   - Clicking `Band settings` calls `openBandSettings(bandId)`.
   - Added overlay-guarded `useEscape` in `BandScreen` (leaves `settings` via `closeBandSettings(bandId)` and leaves `members` to `bandMenuHref(bandId, "setlists")`) and in `BandPage` when signed out.
   - Preserved `backToBands` on `dead` and load-error screens.
7. `src/plan-gig.tsx`:
   - In the `!setlist` branch, renders `Back to the band` only when `setlistId !== null` (gone setlist link) or `library.setlists.length === 0 && band.created !== true` (empty screen with no `Go to Setlists` button). Healthy Setlist-pick and form screens have no `Back to the band`. Failed/stale/non-admin screens inside `stop()` keep `Back to the band`.

## Environment blocker & command exit codes

`node_modules` in this worktree is a junction pointing to `C:\Users\order\cooks\My-Lead-Sheet\node_modules`, which contains only `.vite-temp` (no `esbuild`, `vite`, `tsc`, `wrangler`, or `react`). Per rules, `npm install` was not run. `CHROME` is set to `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`.

| Command | Exit | Result |
|---|---|---|
| `npm run build` | `1` | `'tsc' is not recognized as an internal or external command` (`node_modules` empty) |
| `npm run check:song-import` | `1` | `ERR_MODULE_NOT_FOUND: Cannot find package 'esbuild'` (`node_modules` empty) |
| `BACK_SWEEP_UNIT_ONLY=1 node --experimental-strip-types scripts/check-back-sweep.ts` (base) | `1` | Expected red: failed both unit cases (`src/route.ts exports friendSetlistHref`; `FriendOpen renders no Back button`) |
| `BACK_SWEEP_UNIT_ONLY=1 node --experimental-strip-types scripts/check-back-sweep.ts` (head) | `0` | Both unit cases passed (run twice: once before bite proof, once after revert) |
| `BACK_SWEEP_UNIT_ONLY=1 node --experimental-strip-types scripts/check-back-sweep.ts` (bite: `Back` restored in `FriendOpen`) | `1` | Expected red: `FAIL unit: EC-181 ... FriendOpen renders no Back button` |
| `node --experimental-strip-types` route.ts regression table (check-routes section 9) | `0` | 29 good, 7 bad, 14 helper routes passed |
| `node -e JSON.parse(package.json)` | `0` | `ok   package.json valid JSON` |
| `npm run check:back-sweep` (full live Chrome + Miniflare, 3 runs) | UNPROVEN | Blocked by empty `node_modules` (`wrangler` / `esbuild` missing) |
| `check:band-setlist-manage`, `band-members-menu`, `band-header-menu`, `nav-hamburger`, `band-settings`, `routes`, `shared-setlists`, `ux-plan-gig-route`, `a11y-basics`, `screens` | UNPROVEN | Blocked by empty `node_modules` |

## Bite proof

Temporarily re-added `h("button", { type: "button", className: "account-link", onClick: onBack }, "Back"),` to `FriendOpen` in `src/shared-setlists.ts`:
- Red output (`EXIT=1`): `FAIL unit: EC-181 no bare Back button label in owned source files (excluding modal dialogs): FriendOpen renders no Back button`
- Reverted immediately and re-ran (`EXIT=0`): both unit cases passed.

## Post-edit source grep check

`Select-String` across `src\shared-setlists.ts`, `src\library-lists.tsx`, `src\route.ts`, `src\band-page.tsx`, `src\plan-gig.tsx` for `backToBand|>\s*Back\s*<|,\s*"Back"\s*\)` returned only:
- `src\shared-setlists.ts:76` / `:194` (`backToBands: "Back to Bands"`)
- `src\band-page.tsx:356` / `:633` / `:644` (`backToBands`)

## EDGE-CASES rows

- **EC-154**: Opening a friend's setlist or Band settings by direct hash address leaves no `history.state.friendSetlist` / `history.state.bandSettings` marker; closing via Escape falls back to `window.location.replace("#/setlists")` or `window.location.replace("#/band/<id>?s=members")` instead of exiting the app.
- **EC-161**: Malformed ids on the two new addresses (`#/setlists?friend=`, `#/setlists?friend=abc`, `#/setlists?friend=-1`, `#/setlists?friend=909x`, `#/setlists?friend=../1`, `#/band//settings`, `#/band/a!b/settings`, `#/band/a%20b/settings`, `#/band/x/y/settings`) parse to `missing` instead of crashing or opening a blank screen; unknown well-formed ids parse to `setlists`+`friendId` or `band`+`settings` so gone words display.
- **EC-181**: Regexes over markup or source text match attribute values and identifier prefixes (`const backToBands` matched `includes("const backToBand")` during this cook!). Live `sweep` checks accessible button name (`aria-label` or trimmed text) strictly equal to `"Back"`, and source checks use `\b` word boundaries.
- **EC-250**: Signed-out behavior depends on `ACCOUNT_REQUIRED`. `scripts/check-back-sweep.ts` explicitly runs two Workers: `ACCOUNT_REQUIRED="1"` (verifies locked sign-in wall with no close button preserving the link) and `ACCOUNT_REQUIRED=""` (verifies sign-in prompt or Close works, ways-out work signed out, and the screen opens after signing in).
- **EC-77**: `useEscape` on `FriendOpen`, `SharedOpenNote`, `SetlistList` (gone/signed-out), `BandScreen` (`settings`/`members`), and `BandPage` (signed out) checks `.nav-menu-btn[aria-expanded="true"], [aria-expanded="true"][aria-haspopup="menu"], [role="dialog"], [role="alertdialog"], .hold-menu` so Escape never steals focus/close from an open menu, modal sheet, invite sheet, or member hold menu.
- **EC-153**: Returning from a friend's setlist via phone Back or Escape restores focus to the tapped row because `SharedRow.open` saves `sharedRow: key` on the Setlists history entry before `openFriendSetlist` pushes `#/setlists?friend=<id>`.

## Note on bundle size

Branch point `b505953a` base main script reported by launch note: `274.44 KB gzipped` (delta cap `+0.3 KB`). Cannot measure head gzipped size on this laptop without `esbuild`/`vite`. `src/shared-setlists.ts` is lazy-loaded; net changes in the main chunk (`src/route.ts`, `src/library-lists.tsx`, `src/band-page.tsx`, `src/plan-gig.tsx`) are small and remove `backToBand`, `opened` state, and `SharedOpenNote`'s `Back` button.

## Note on no-deploy / no-secret

No `git add`, `git commit`, push, PR, `gh`, `deploy`, `wrangler`, or `npm install` commands were run. No `.git` file was passed to `read_file`. No secrets were read or printed.

## Evidence checklist

| Objective | Proof | Status | Log path |
|---|---|---|---|
| no page shows Back | unit EC-181 + bite proof (`EXIT=1`->`0`); live `sweep` & `plan-gig` written in `scripts/check-back-sweep.ts`; `src/gig-plan.tsx:443` flagged `REPIN-NEEDED` | UNPROVEN (live blocked by empty `node_modules`) | `.cook-report.md` (unit logs cleaned) |
| three ways leave each screen, signed out too | code & `ways-out` + `signed-out` (`ACCOUNT_REQUIRED="1"` & `""`) written in `scripts/check-back-sweep.ts` | UNPROVEN (live blocked by empty `node_modules`) | `.cook-report.md` |
| failed screens keep a named way out | `kind-links` & `wrong-link` written; `backToBands`, `Back to Setlists`, `stop()` `Back to the band` preserved | UNPROVEN (live blocked by empty `node_modules`) | `.cook-report.md` |
| popup sheets keep their step-back | source verified + `sheets-keep-steps` written | UNPROVEN (live blocked by empty `node_modules`) | `.cook-report.md` |
| new addresses parse, wrong ids fail kindly | `check-back-sweep.ts` unit (`EXIT=0`) + `check-routes` section 9 table (`EXIT=0`) | PASS | `.cook-report.md` |
| widths and main script hold | `widths` (360..1280, `day`/`stage`, 390/1280 screenshots) written; bundle size delta unmeasured | UNPROVEN (blocked by empty `node_modules`) | `.cook-report.md` |
| no deploy, no secret read | tool calls in session: no deploy, no secret read, no git commit/push, no `npm install` | PASS | session tool log |
