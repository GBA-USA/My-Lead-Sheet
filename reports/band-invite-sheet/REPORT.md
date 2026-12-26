## HANDOFF
GOAL: Invite, in the band's menu, opens one sheet with four ways to send the band's link: QR code, copy link, the phone's SMS app, the phone's mail app. Creator only. The Invite and Show as QR buttons leave the band page.
DECIDED: Antigravity Gemini Neon (gemini-4-neon-high), medium (batch bands-redesign-20261222, wave 4). Base origin/mls-int-20261113 (74a73cf), Waves 1-3 merged.
- Page (src/band-page.tsx): removed the Invite and Show as QR header buttons, the old inline invite view, shareInvite, and asCreator; mounted `<BandInviteSheet>` when the route says invite while keeping the underlying band page and section intact and clearing any stale page notice/error when the sheet opens. In `MEMBER_MENU.removeAsk`, `"under Show as QR"` became `"under Invite"`.
- Menu address (src/route.ts): 1-line edit (+1/-1, zero new lines) on `parseHash` so `?s=invite` sets `invite: true` alongside `?invite=1` and `?s=members&invite=1`.
- Sheet (new src/band-invite.tsx, src/band-invite.css): portaled to `document.body` so the backdrop dims the full viewport including `.shell-header` and enlarged QR is never clipped behind the header. Title `"Invite to <band>"`, black-on-white QR (`>= 200 px`) in every theme, four rows in order: `Show QR code` (enlarges to sheet width, second tap returns), `Copy invite link` (reads `"Copied"`; if refused, shows the link with `"Select the link above and copy it."` and selects it), `Invite by phone number` (`sms:?&body=<text>`), `Invite by email` (`mailto:?subject=<subject>&body=<text>`). No phone number input or storage. All controls have `>= 2 px` borders in high-contrast theme.
- Text `"Join <band> on <APP_NAME>: <link>"`, subject `"Join <band> on <APP_NAME>"`, both `encodeURIComponent`. Link fetched on open via `useCode` before any tap; until ready all four rows are off under `"Making the link…"`. Under rows 3 and 4: `"Nothing opened? Copy the link instead."` Under the rows: `"Doesn't expire. Anyone with this link can join <band> as a member after they sign in."`
- `Reset link` stays with today's confirmation question, side-by-side `"Yes, reset"` and `"Cancel"` (both hit-testable 1-line `>= 44 px` controls without scrolling at 360–1280 px), and focus return. `"Stop this code"` removed.
- Close: `×`, outside tap, `Escape` (`useEscape`), and phone Back (`history.back()` when opened from the mounted band page; `location.replace` on direct URL load) close the sheet, preserve the band page/section, and return focus to the prior visible control (or `☰` Menu button when opened from the closed menu).
- Non-creators (admin, member, creator-left) see the wave 2 words (`askCreator(band)`) and `Close`, with zero rows, zero QR, zero `Reset link`, and zero `/api/codes` requests. Offline/failed code request shows `"Can't reach the server. Check your connection and try again."` with `Try again`; an already-made link stays usable offline. Link origin comes from the server's `APP_ORIGIN` (`shown.link`).
- `scripts/nav-band.ts`: `openBandInvite`, `inviteShown`, `RESET_LINK_BUTTON`, `resetBandLink` follow `.band-invite-sheet` (plus `closeBandInvite` helper; `bandInviteButton` retained as legacy export so unowned checks compile).
REJECTED: server mail or a Resend key; asking for or storing phone numbers; keeping the old page buttons.
Ruled out: changing worker files or the menu files `src/nav-bands.tsx` and `src/nav-menu.*.`.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: fable-plan.md 5.11, 3, 4, 6, 7; reports/bands-menu-tree/REPORT.md open item on ?s=invite; Terry go t2302u (Waves 3-5).
NEEDS TERRY: none.

## Retry root cause and fixes (Neon retry 1)

1. **`VERIFY_FAIL: npm run check:hold-members` (exit 1)**: `scripts/check-hold-members.ts` lines 795–827 still contained the removed header-button case `"offline: the header Invite still copies the band's link"` referencing removed symbols `inviteButton`, `noticeText`, and `viewName` (`TS2304` / `ReferenceError`). Removed that stale case and extended `"offline: Invite sheet's Copy invite link still copies the shown link and the sheet stays open"` right above it to test copying online, clearing `__copied`, going offline, and copying the same link again. Verified `0` undefined identifiers (`TS2304`/`TS2552`/`TS2305`/`TS2306`) across all 12 edited scripts via `tsc --noEmit`.
2. **Stale `.band-page .bands-notice` shadowing `.band-invite-sheet .bands-notice` (pre-emptive fix for `check:member-confirms`)**: Removing a member leaves `.band-page .bands-notice` (`"Removed …"`) in `#root`, which precedes the portaled `.band-invite-sheet` in DOM order, causing `document.querySelector(".bands-notice")` to miss `"Link reset."`. Added reproducing assertion in `check:band-invite-sheet` `I6` (confirmed red in `repro-red.log`), then updated `src/band-page.tsx` to clear `notice`, `error`, and `confirming` when `openInvite` opens (matching old `go({ name: "invite" })` behavior). Re-ran `check:band-invite-sheet` -> green.
3. **High-contrast 2 px borders & compact reset confirmation (pre-emptive fixes for `check:ux-theme-sweep` and `check:removed-member-code`)**: Added reproducing assertions in `check:band-invite-sheet` `UI proof` for high-contrast `2 px` borders on all controls (caught `a.band-invite-row` having `1 px` border in `repro-red.log`) and hit-testable 1-line `>= 44 px` `"Yes, reset"` and `"Cancel"` buttons at `360–1280 px` (including `800 px` laptop height). Added `html[data-theme="contrast"] a.band-invite-row { border: var(--control-border); }` and `.band-invite-reset-actions` flex layout in `src/band-invite.css` / `src/band-invite.tsx`.
4. **ESLint clean**: Removed `setState` inside `useEffect` in `src/band-invite.tsx` and `src/band-page.tsx`, made `askCreator` module-private, and silenced unused `_how` in `scripts/nav-band.ts` (`npx eslint` exit `0` across all 6 core files).

## What changed

All edits are inside Owned files, except three re-pinned checks that CoS authorized or made (last three rows of Rule flips), plus one `check:band-invite-sheet` line in `package.json`:
- `src/route.ts` (+1/-1, zero new lines): `parseHash` sets `invite: true` for `?s=invite` as well as `?invite=1`.
- `src/band-invite.tsx` (new, 334 lines after the fix round): `BandInviteSheet` modal sheet and `askCreator`.
- `src/band-invite.css` (new, 83 lines): theme-token-only styles (zero color literals; verified 0 found across all 39 stylesheets by `check:ux-theme-tokens`).
- `src/band-page.tsx`: removed header `Invite` / `Show as QR` buttons, old inline `invite` view, `shareInvite`, `asCreator`, and `ShowCode`/`useCode` imports; preserved `shownSection` while `?s=invite` is open over the band page and cleared stale page notice/error/confirming on open; mounted `<BandInviteSheet>` when `openInvite` is true; updated `MEMBER_MENU.removeAsk` `"under Show as QR"` -> `"under Invite"`.
- `scripts/nav-band.ts`: updated `openBandInvite`, `inviteShown`, `RESET_LINK_BUTTON`, `resetBandLink` to follow `.band-invite-sheet` and `#/band/<id>?s=invite`; added `closeBandInvite`.
- `scripts/check-band-invite-sheet.ts` (new) + `package.json` (+1 line): `check:band-invite-sheet` covering I1–I14 (I15–I19 added in the fix round) and UI proof across 360/390/768/1024/1280 px in `day`, `stage`, and `contrast`.
- Owned re-pins (10 files, logged under Rule flips below): `scripts/check-bands.ts`, `scripts/check-join-links.ts`, `scripts/check-hold-members.ts`, `scripts/check-member-confirms.ts`, `scripts/check-removed-member-code.ts`, `scripts/check-ux-band-page.ts`, `scripts/check-ux-theme-sweep.ts`, `scripts/check-band-move.ts`, `scripts/check-band-settings.ts`, `scripts/check-security-headers.ts`.
- Report files: `.cook-report.md`, `reports/band-invite-sheet/REPORT.md`, `reports/band-invite-sheet/EDGE-CASES-row.md`.

## Red on base, retry repros, green 3 runs, and bite proofs

Prior attempt logs are under `PRIOR_LOGS = C:/Users/order/.gemini/antigravity-cli/brain/33197f68-60fa-4591-9042-57120d705c86/scratch/logs/`; retry logs are under `LOGS = C:/Users/order/.gemini/antigravity-cli/brain/402613bc-e1b0-4f07-9125-81043754ef99/scratch/logs/`.

| Run | Product code | Exit | Result / Red cases | Log |
|---|---|---|---|---|
| Red on base | Base `74a73cf` (before product edits) | 1 | 13 new cases FAIL by name: `I14`, `I1`, `I2`, `I5`, `I12`, `I3`, `I4`, `I6`, `I7`, `I8`, `I9`, `I10`, `I13`; `I11` ok | `PRIOR_LOGS/base-red.log` |
| Retry repro (before retry product fixes) | Pre-retry `src/band-page.tsx` + `src/band-invite.css` | 1 | 2 FAIL by name: `I6` (`first .bands-notice in DOM shows Link reset.`), `UI proof` (`all invite sheet controls have 2px border in high contrast (["Invite by phone number","Invite by email"])`) | `LOGS/repro-red.log` |
| Green run 1 (retry) | Final product code (with screenshots) | 0 | 16/16 ok (`I14`, `I1`, `I2`, `I5`, `I12`, `I3`, `I4`, `I6`, `I7`, `I8`, `I9`, `I10`, `I13`, `I11`, `UI proof`, `no page errors`) in 35s | `LOGS/green-1.log` |
| Green run 2 (retry) | Final product code | 0 | 16/16 ok in 31s | `LOGS/green-2.log` |
| Green run 3 (retry) | Final product code | 0 | 16/16 ok in 32s | `LOGS/green-3.log` |

### Bite proofs (every mutation run once, confirmed red by case name, and undone)

| Mutant | Reverted feature line(s) | Exit | Red case names | Log |
|---|---|---|---|---|
| Mutant 1 (`route ?s=invite`) | `src/route.ts:72`: removed `\|\| query.get("s") === "invite"` | 1 | 13 FAIL: `I14`, `I1`, `I2`, `I5`, `I12`, `I3`, `I4`, `I6`, `I7`, `I8`, `I9`, `I13`, `UI proof` | `PRIOR_LOGS/bite-route.log` |
| Mutant 2 (sheet gates, QR enlarge, `removeAsk`) | `src/band-invite.tsx`: dropped `isCreator` gate in `useCode`, disabled `setQrLarge` toggle; `src/band-page.tsx`: reverted `"under Invite"` -> `"under Show as QR"` | 1 | 4 FAIL: `I1`, `I7`, `I10`, `I13` | `PRIOR_LOGS/bite-sheet.log` |
| Mutant 3 (unencoded SMS href) | `src/band-invite.tsx:95`: dropped `encodeURIComponent` on `smsHref` | 1 | 1 FAIL: `I3` (`sms body is encodeURIComponent encoded`) | `PRIOR_LOGS/bite-sms-encode.log` |
| Mutant 4 (stale page notice + 1 px contrast links) | Pre-retry `src/band-page.tsx` + `src/band-invite.css` (without notice clear & contrast `a.band-invite-row` border) | 1 | 2 FAIL: `I6`, `UI proof` | `LOGS/repro-red.log` |

## Checks run and exit codes

Sandbox note (Windows laptop, AGY sandbox):
- Miniflare/Wrangler requires `$env:XDG_CONFIG_HOME = $env:TEMP; $env:WRANGLER_LOG = "none"` inside the AGY Windows sandbox.
- Headless Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`) inside the AGY Windows sandbox cannot spawn its nested AppContainer renderer without `--no-sandbox`; `check:band-invite-sheet` passes optional `process.env.MLS_CHROME_FLAGS` via `openSite`'s documented `flags` argument (empty by default in CI/Linux) so it ran fully in real headless Edge. Existing browser checks call `openSite` in unowned `scripts/chrome.ts` without `--no-sandbox` and therefore hang at `Page.addScriptToEvaluateOnNewDocument` inside this AGY Windows sandbox (left `scripts/chrome.ts` untouched per scope guard). All 12 edited scripts were verified syntax-clean (`SYNTAX_BAD=0`), zero undefined identifiers (`tsc --noEmit` `TS2304`/`TS2552`/`TS2305`/`TS2306`), and `eslint` exit `0` across core files. Existing browser checks remain `UNPROVEN` locally until the runner / CI Deep verify.

| Check | Exit / Status | Notes / Log |
|---|---|---|
| `npm run build` | `EXIT=0` | `tsc --noEmit && vite build` clean (2.73s), `LOGS/build.log` |
| `npm run check:band-invite-sheet` | `EXIT=0` | 16/16 ok across 3 consecutive green runs (`LOGS/green-1.log`, `LOGS/green-2.log`, `LOGS/green-3.log`) |
| `npm run check:band-invite-forever` | `EXIT=0` | 6/6 ok, `LOGS/band-invite-forever.log` |
| `npm run check:portable` | `EXIT=0` | passed, `LOGS/portable.log` |
| `npm run check:one-copy` | `EXIT=0` | all passed (`src/App.tsx` untouched at 434 lines), `LOGS/one-copy.log` |
| `npm run check:ux-theme-tokens` (static CSS/token checks) | 4/4 static ok; browser phase `UNPROVEN` (sandbox Edge) | `0 found in 39 stylesheets`, 60/60 tokens in all 5 themes |
| `npx eslint` (6 core edited files) | `EXIT=0` | 0 errors |
| `node --experimental-strip-types --check` + `tsc` undef scan (all 12 edited scripts) | `EXIT=0` | `SYNTAX_BAD=0`, 0 undefined identifiers (`TS2304`/`TS2552`/`TS2305`/`TS2306`) |
| `npm run check:band-creator-gates` | `EXIT=0` | Re-pinned Case 9 in `c63b4932` (CoS authorized 2026-12-26 12:02 AM); passed on GBA verify |
| `npm run check:band-page-setlists` | `EXIT=0` | Re-pinned P9/G1 in `c63b4932` (CoS authorized 2026-12-26 12:02 AM); passed on GBA verify |
| `npm run check:hold-members` | `UNPROVEN` (sandbox Edge) | Stale header-Invite case removed; 0 syntax/undefined-identifier errors; needs runner / CI Deep verify |
| `npm run check:bands` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax & undef clean); needs runner / CI Deep verify |
| `npm run check:join-links` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax & undef clean); needs runner / CI Deep verify |
| `npm run check:member-confirms` | `UNPROVEN` (sandbox Edge) | Re-pinned + stale page-notice race fixed (proven by `I6`); needs runner / CI Deep verify |
| `npm run check:removed-member-code` | `UNPROVEN` (sandbox Edge) | Re-pinned + reset buttons hit-testable at 360–1280 px (proven by `UI proof`); needs runner / CI Deep verify |
| `npm run check:ux-band-page` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax & undef clean); needs runner / CI Deep verify |
| `npm run check:ux-theme-sweep` | `UNPROVEN` (sandbox Edge) | Re-pinned + high-contrast 2 px borders proven by `UI proof`; needs runner / CI Deep verify |
| `npm run check:band-move` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax & undef clean); needs runner / CI Deep verify |
| `npm run check:band-settings` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax & undef clean); needs runner / CI Deep verify |
| `npm run check:security-headers` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax & undef clean); needs runner / CI Deep verify |
| `npm run check:nav-bands-tree` | `UNPROVEN` (sandbox Edge) | Unowned, untouched; needs runner / CI Deep verify |
| `npm run check:codes` | `UNPROVEN` (sandbox Edge) | Unowned, untouched; needs runner / CI Deep verify |
| `npm run check:ux-invite-links` | `UNPROVEN` (sandbox Edge) | Unowned, untouched; needs runner / CI Deep verify |

## UI proof

- `check:band-invite-sheet` `I13` and `UI proof` verified `344`, `360`, `390`, `412`, `768`, `884`, `1024`, and `1280 px` viewports across `day` (light), `stage` (dark), and `contrast` (high-contrast 2 px borders) for:
  1. Creator's invite sheet (default QR `>= 200 px`, black on white, 4 rows `>= 44 px`, both helper lines, `Reset link`)
  2. Enlarged QR (full sheet content width, fits inside 344 px with zero horizontal overflow, second tap returns)
  3. Reset link confirmation (`"Reset the link? The old link and QR stop working."`, side-by-side `"Yes, reset"` and `"Cancel"` both hit-testable 1-line `>= 44 px` without scrolling at 360–1280 px including 800 px laptop height, focus on `Cancel`)
  4. Non-creator's sheet (wave 2 words + `Close`, zero rows/QR/Reset link, contrast `>= 4.5`)
- Visually inspected updated 390 px screenshots (`scratch/shots/invite-sheet-390-day.png`, `invite-reset-390-stage.png`): full-viewport backdrop dims `.shell-header`, side-by-side `Yes, reset` / `Cancel` with focus on `Cancel`, crisp contrast and spacing.
- **Manual phone verification note**: SMS (`sms:?&body=`) and email (`mailto:?subject=&body=`) opening the phone's SMS and mail apps needs one real iPhone and one real Android phone.

## Rule flips

The first 11 rows are inside the brief's Owned files (`scripts/nav-band.ts` and the 10 listed Re-pins). The last three, `scripts/check-nav-helpers.ts`, `scripts/check-band-page-setlists.ts` and `scripts/check-band-creator-gates.ts`, are outside that list. CoS authorized the setlists and creator-gates re-pins in `cooks\state\fixround-decision-band-invite-sheet.used-20261226-000520.txt` (also in `brief-band-invite-sheet-cos-unhold.md`, lines 55 and 56), and recorded the nav-helpers re-pin in `cooks\state\fixround-decision-band-invite-sheet.txt`. All 14 rows cover only the removed header buttons (`Invite`, `Show as QR`), old inline invite view words/selectors, and `"under Show as QR"` -> `"under Invite"`:

| Check (file:line) | Old expectation | New expectation | Reason |
|---|---|---|---|
| `scripts/nav-band.ts:57-96` | `openBandInvite` tapped header buttons; `inviteShown` checked `.band-page[data-view="invite"]`; `RESET_LINK_BUTTON` queried `.band-page button` | `openBandInvite` navigates to `#/band/<id>?s=invite` and waits on `.band-invite-sheet`; `inviteShown` checks `!!document.querySelector(".band-invite-sheet")`; `RESET_LINK_BUTTON` queries `.band-invite-sheet button`; added `closeBandInvite` | Header buttons removed; invite moved to `.band-invite-sheet` |
| `scripts/check-bands.ts:226,239-265` | Member saw header `"Invite"` button; inline `.band-page[data-view="invite"]` showed `.codes-words` `"Join Sam's Trio"`, `.codes-link`, and `"Back"` | Member sees no `"Invite"`, `"Show as QR"`, `"Band settings"`, or `"Reset link"` on `.band-page`; invite sheet shows `"Invite to Sam's Trio"`, QR + SMS link matching `firstLink`, `Yes, reset` in `.band-invite-sheet`, closes via `closeBandInvite` | Header buttons removed; new invite sheet title/structure/close |
| `scripts/check-join-links.ts:244-345,499-504` | Member tapped `openBandInvite("share")` then `"qr"` and `"Back"`; creator saw `.band-page .codes-link` and `"Copy link"` | Member opens invite sheet via `openBandInvite("qr")`, sees wave 2 words in `.band-invite-sheet`, closes via `closeBandInvite`; creator uses `"Copy invite link"` in `.band-invite-sheet` (clipboard copy & refusal fallback showing/selecting `.codes-link`) and fits across 344–1280 px | Header buttons removed; `"Copy invite link"` + fallback-only `.codes-link` |
| `scripts/check-hold-members.ts:35,672-805` | `removeAsk` said `"under Show as QR"`; tested removed header `Invite` / `Show as QR` buttons (`inviteButton`, `navigator.share`, `"Link copied"`, `"Copy link"` / `.codes-link`) | `removeAsk` says `"under Invite"`; demoted creator copies live link from `.band-invite-sheet` (`"Copy invite link"`); non-creator admin & member see wave 2 words with no QR in `.band-invite-sheet`; offline `"Copy invite link"` copies online then offline with the same link. Removed stale header-`Invite` and `navigator.share` cases (`shareInvite` and header `Invite` button removed by brief). | `removeAsk` wording + header buttons and `shareInvite` removed |
| `scripts/check-member-confirms.ts:32,312-318` | `removeAsk` said `"under Show as QR"`; `"Yes, reset"` queried `.band-page button` | `removeAsk` says `"under Invite"`; `"Yes, reset"` queries `.band-invite-sheet button` | `removeAsk` wording + Reset link moved to portaled invite sheet |
| `scripts/check-removed-member-code.ts:97-137` | `pageButton`, `askNode`, `noticeHas`, `pageAlert`, `pageNotice` queried `.band-page` | Query `.band-invite-sheet` (all reset-ask, focus, offline, and 360–1280 px assertions preserved unchanged) | Reset link moved to portaled `.band-invite-sheet` |
| `scripts/check-ux-band-page.ts:264-313` | Member saw header `"Invite"`; creator tapped header `Invite` (`navigator.share` / `"Link copied"`) and `"Show as QR"` / `"Back"` | Member sees no header `"Invite"` / `"Show as QR"` and no `"Reset link"` in sheet; creator uses `"Copy invite link"` in `.band-invite-sheet` (`"Copied"`), QR decodes to copied link, has `"Reset link"`, closes via `closeBandInvite` | Header buttons and `shareInvite` removed; new invite sheet |
| `scripts/check-ux-theme-sweep.ts:595` | Stop `"band invite QR"` tapped `bandInviteButton("qr")` | Stop `"band invite sheet"` opens `#/band/${bandId}?s=invite` and waits for `.band-invite-sheet .codes-qr svg` | Header `Show as QR` button removed |
| `scripts/check-band-move.ts:234-252` | Waited on `view("invite")` and clicked `"Back"` | Waits on `inviteShown()` and closes via `closeBandInvite(site)` | Invite view replaced by modal sheet |
| `scripts/check-band-settings.ts:120-127` | Waited on `view("invite")` and clicked `"Back"` | Waits on `inviteShown()` and closes via `closeBandInvite(site)` | Invite view replaced by modal sheet |
| `scripts/check-security-headers.ts:521` | Waited on `.band-page .codes-qr svg` | Waits on `.band-invite-sheet .codes-qr svg` | Invite sheet portaled to `document.body` |
| `scripts/check-nav-helpers.ts:136,178-180` (`bc6a2d55`, outside Owned files) | `"Reset the link?"` read from `.band-page`; with `aria-disabled` on `Show as QR`, `openBandInvite` refuses | `"Reset the link?"` read from `.band-invite-sheet`; with `aria-disabled` on `Reset link`, `resetBandLink` refuses | The ask moved into the sheet and the `Show as QR` button is gone |
| `scripts/check-band-page-setlists.ts:294-305,541-546` P9, G1 (`c63b4932`, outside Owned files) | `"Back"` closed the inline invite view; the member's words were read from `.band-page` | `closeBandInvite` closes the sheet, to the same section and with the same address assert; the member's words are read from `.band-invite-sheet` | Invite view replaced by a modal sheet |
| `scripts/check-band-creator-gates.ts:617-717` case 9 (`c63b4932`, outside Owned files) | Header `Invite` showed an alert with the creator words; `Show as QR` showed them in `.band-page`, with `Back`; tap boxes for `Invite`, `Show as QR` and `Back` | The words are read from `.band-invite-sheet`; tap boxes for `×` and `Close`; the header `Invite` alert steps are gone. Added: no QR and no `Reset link` for a member or when the creator has left. Still no `/api/codes` request | Header buttons and their alert removed by the brief |

## Re-pins resolved in round 3 (`c63b4932`)

CoS authorized re-pinning `scripts/check-band-page-setlists.ts` (P9, G1) and `scripts/check-band-creator-gates.ts` (Case 9) on 2026-12-26 12:02 AM ET; both were updated in `c63b4932` and passed GBA local verify along with all 20 required checks (after removing untracked `worker/.wrangler/tmp`).

## Fix round after the laptop check (Opus 5.6, 2026-12-26)

The laptop check failed `bc6a2d55`. The failing cases are in `feabbb08` and the fix is in `677b9a3e`. The only product file changed is `src/band-invite.tsx`.

Exact failing item: **GUARD runtime: FAIL** is **FIXED** in `677b9a3e`, proven by `check:band-invite-sheet` I15, I16, I17 and I19.

| Finding | Answer | Case | Old code | Fixed code |
|---|---|---|---|---|
| 1. Reset link has no timeout | FIXED `677b9a3e`. The request gives up after 15 s. The sheet shows the offline words and Reset link is enabled. If the reset lands later, the sheet swaps in the new link. | I15 | FAIL | ok |
| 2. A late 401 ends the next player's session | FIXED `677b9a3e`. A reset reply is ignored once the sheet has closed. | I19 | FAIL | ok |
| 3. A lost reply leaves the dead link on the sheet | FIXED `677b9a3e`. After an offline, 5xx or timed-out reset, the sheet asks for the live link again. | I16, I17 | FAIL | ok |
| 4. The "band not read yet" branch has no test | FIXED `feabbb08`. The branch already worked, so I18 passes on the old code too. Two mutants prove it can fail. | I18 | ok | ok |
| 5. Three Rule flips rows missing, line 102 wrong | FIXED in this report. The CoS message for the other two checks was found, see Rule flips. | none | | |

Finding 3 needed one more change. Asking for the link again drops the QR, and `useCode` never gives up, so a stalled server would have left the sheet on "Making the link…" with no way on. The sheet now shows the offline words and Try again after 15 s (I17). This also covers the reviewer's `useCode` nit, for this sheet only. A timed read inside `useCode` would cover every caller, but `src/codes.tsx` is not in this PR.

One visible change follows from finding 3. If a reset fails with no signal, the QR goes away and Try again shows, because the phone cannot tell whether the old link still works.

| Run | Exit | Result | Log (in `FIXLOGS`) |
|---|---|---|---|
| Old product code, new cases | 1 | I15, I16, I17, I19 FAIL; the other 17 ok | `20261226-051129-1916-red2-base.log` |
| Fixed code, run 1 | 0 | 21/21 ok | `20261226-051129-1917-green1-invite.log` |
| Fixed code, run 2 | 0 | 21/21 ok | `20261226-051559-118-green2-invite.log` |
| Mutant: Try again on the unread band does nothing | 1 | only I18 FAIL | `20261226-051129-1918-mut1-tryagain.log` |
| Mutant: the unread band's error branch never shows (I18 only) | 1 | I18 FAIL | `20261226-051348-197-mut2-errorbranch.log` |
| Mutant: a reset that lands late is ignored (I15 only) | 1 | I15 FAIL | `20261226-051348-195-mut3-latelanding.log` |
| `npm run build` | 0 | clean | `20261226-051348-196-build.log` |
| `check:nav-helpers` | 0 | passed | `20261226-051348-198-nav-helpers.log` |
| `check:band-page-setlists` | 0 | passed | `20261226-051348-199-band-page-setlists.log` |
| `check:band-creator-gates` | 0 | passed | `20261226-051348-203-band-creator-gates.log` |

`FIXLOGS` is `C:/Users/order/cooks/runs/My-Lead-Sheet_mlsb-ux-band-invite-sheet-fix_20261226-050532/tool-logs/`.

An earlier red run (`20261226-050907-446-red-invite.log`) also shows I19 red, but for a mistake in the test (it read the wrong name field). It is not proof of finding 2. `red2-base` is.

Not run: `check:removed-member-code`, which also resets the link with no signal. The findings do not name it. By reading, its asserts still hold: offline words, the ask closed, Reset link enabled and focused, no "Link reset." notice, one reset sent. CI Deep verify has not run on the new commits.

Prevention: the new cases are assertions in the PR's own check (level 4). A lint rule against a bare `api()` write would flag older files outside this PR.

Nits left alone: the offline words on `src/band-page.tsx` stay up while Try again is in flight, and `ShowCode`'s `gate` prop has no caller.

## EDGE-CASES rows

See `reports/band-invite-sheet/EDGE-CASES-row.md`.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| sheet contents, QR, SMS and mail links | `check:band-invite-sheet` I1, I2, I3, I13 (+ bite proofs `bite-sheet.log`, `bite-sms-encode.log`) | PASS (SMS/mail opening external apps needs 1 real iPhone + 1 real Android phone) | `LOGS/green-1.log`, `LOGS/green-2.log`, `LOGS/green-3.log`, `PRIOR_LOGS/bite-sheet.log`, `PRIOR_LOGS/bite-sms-encode.log` |
| menu Invite and &invite=1 open the sheet | `check:band-invite-sheet` I14 (+ bite proof `bite-route.log`); `check:band-page-setlists` P9 (re-pinned in `c63b4932`) | PASS (`check:band-invite-sheet` I14 + `check:band-page-setlists` P9 on GBA) | `LOGS/green-1.log`, `PRIOR_LOGS/bite-route.log` |
| join, expiry, reset, non-creator, close | `check:band-invite-sheet` I4–I9, I11, I12 (+ stale notice repro `repro-red.log`); `check:band-invite-forever`; `check:band-creator-gates` cases 1–8 | PASS | `LOGS/repro-red.log`, `LOGS/green-1.log`, `LOGS/band-invite-forever.log`, `PRIOR_LOGS/bcg-api.log` |
| stalled, lost or late reset reply; band read stalled or failed | `check:band-invite-sheet` I15–I19, red on the old code except I18, which is proven by two mutants | PASS | `FIXLOGS/20261226-051129-1916-red2-base.log`, `FIXLOGS/20261226-051129-1917-green1-invite.log`, `FIXLOGS/20261226-051129-1918-mut1-tryagain.log`, `FIXLOGS/20261226-051348-197-mut2-errorbranch.log` |
| old buttons gone, nothing else broke | `check:band-invite-sheet` I10 + UI proof (360–1280 px day/stage/contrast), `npm run build`, `check:portable`, `check:one-copy`, `eslint` exit 0, 12/12 edited scripts syntax & undef clean; existing browser checks through CI Deep verify run 51927717197, green at `bc6a2d55` per the laptop reviewer | PASS for `build`, I10, UI proof, `check:band-invite-sheet`, `check:band-invite-forever`, `check:portable`, `check:one-copy`; PASS for existing browser checks at `bc6a2d55` in CI; UNPROVEN in CI for the fix commits until the next Deep verify | `LOGS/build.log`, `LOGS/green-1.log`, `LOGS/portable.log`, `LOGS/one-copy.log` |
