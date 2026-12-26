## HANDOFF
GOAL: Invite, in the band's menu, opens one sheet with four ways to send the band's link: QR code, copy link, the phone's SMS app, the phone's mail app. Creator only. The Invite and Show as QR buttons leave the band page.
DECIDED: Antigravity Gemini Neon (gemini-4-neon-high), medium (batch bands-redesign-20261222, wave 4). Base origin/mls-int-20261113 (74a73cf), Waves 1-3 merged.
- Page (src/band-page.tsx): removed the Invite and Show as QR header buttons, the old inline invite view, shareInvite, and asCreator; mounted `<BandInviteSheet>` when the route says invite while keeping the underlying band page and section intact. In `MEMBER_MENU.removeAsk`, `"under Show as QR"` became `"under Invite"`.
- Menu address (src/route.ts): 1-line edit (+1/-1, zero new lines) on `parseHash` so `?s=invite` sets `invite: true` alongside `?invite=1` and `?s=members&invite=1`.
- Sheet (new src/band-invite.tsx, src/band-invite.css): portaled to `document.body` so the backdrop dims the full viewport including `.shell-header` and enlarged QR is never clipped behind the header. Title `"Invite to <band>"`, black-on-white QR (`>= 200 px`) in every theme, four rows in order: `Show QR code` (enlarges to sheet width, second tap returns), `Copy invite link` (reads `"Copied"`; if refused, shows the link with `"Select the link above and copy it."` and selects it), `Invite by phone number` (`sms:?&body=<text>`), `Invite by email` (`mailto:?subject=<subject>&body=<text>`). No phone number input or storage.
- Text `"Join <band> on <APP_NAME>: <link>"`, subject `"Join <band> on <APP_NAME>"`, both `encodeURIComponent`. Link fetched on open via `useCode` before any tap; until ready all four rows are off under `"Making the link…"`. Under rows 3 and 4: `"Nothing opened? Copy the link instead."` Under the rows: `"Doesn't expire. Anyone with this link can join <band> as a member after they sign in."`
- `Reset link` stays with today's confirmation question, `"Yes, reset"`, `"Cancel"`, and focus return. `"Stop this code"` removed.
- Close: `×`, outside backdrop tap, `Escape` (`useEscape`), and phone Back (`history.back()` when opened from the mounted band page; `location.replace` on direct URL load) close the sheet, preserve the band page/section, and return focus to the prior visible control (or `☰` Menu button when opened from the closed menu).
- Non-creators (admin, member, creator-left) see the wave 2 words (`askCreator(band)`) and `Close`, with zero rows, zero QR, zero `Reset link`, and zero `/api/codes` requests. Offline/failed code request shows `"Can't reach the server. Check your connection and try again."` with `Try again`; an already-made link stays usable offline. Link origin comes from the server's `APP_ORIGIN` (`shown.link`).
- `scripts/nav-band.ts`: `openBandInvite`, `inviteShown`, `RESET_LINK_BUTTON`, `resetBandLink` follow `.band-invite-sheet` (plus `closeBandInvite` helper; `bandInviteButton` retained as legacy export so unowned checks compile).
REJECTED: server mail or a Resend key; asking for or storing phone numbers; keeping the old page buttons.
Ruled out: changing worker files or the menu files `src/nav-bands.tsx` and `src/nav-menu.*`.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: fable-plan.md 5.11, 3, 4, 6, 7; reports/bands-menu-tree/REPORT.md open item on ?s=invite; Terry go t2302u (Waves 3-5).
NEEDS TERRY: none.

## What changed

All edits are strictly inside Owned files plus one `check:band-invite-sheet` line in `package.json`:
- `src/route.ts` (+1/-1, zero new lines): `parseHash` sets `invite: true` for `?s=invite` as well as `?invite=1`.
- `src/band-invite.tsx` (new, 267 lines): `BandInviteSheet` modal sheet and `askCreator`.
- `src/band-invite.css` (new, 69 lines): theme-token-only styles (zero color literals; verified 0 hits against `check:ux-theme-tokens` rules).
- `src/band-page.tsx` (+61/-167): removed header `Invite` / `Show as QR` buttons, old inline `invite` view, `shareInvite`, `asCreator`, and `ShowCode`/`useCode` imports; preserved `shownSection` while `?s=invite` is open over the band page; mounted `<BandInviteSheet>` when `openInvite` is true; updated `MEMBER_MENU.removeAsk` `"under Show as QR"` -> `"under Invite"`.
- `scripts/nav-band.ts` (+42/-13): updated `openBandInvite`, `inviteShown`, `RESET_LINK_BUTTON`, `resetBandLink` to follow `.band-invite-sheet` and `#/band/<id>?s=invite`; added `closeBandInvite`.
- `scripts/check-band-invite-sheet.ts` (new) + `package.json` (+1 line): `check:band-invite-sheet` covering I1–I14 and UI proof across 360/390/768/1024/1280 px in `day` and `stage`.
- Owned re-pins (10 files, logged under Rule flips below): `scripts/check-bands.ts`, `scripts/check-join-links.ts`, `scripts/check-hold-members.ts`, `scripts/check-member-confirms.ts`, `scripts/check-removed-member-code.ts`, `scripts/check-ux-band-page.ts`, `scripts/check-ux-theme-sweep.ts`, `scripts/check-band-move.ts`, `scripts/check-band-settings.ts`, `scripts/check-security-headers.ts`.
- Report files: `.cook-report.md`, `reports/band-invite-sheet/REPORT.md`, `reports/band-invite-sheet/EDGE-CASES-row.md`.

## Red on base, green 3 runs, and bite proofs

Scratch logs are under `C:/Users/order/.gemini/antigravity-cli/brain/33197f68-60fa-4591-9042-57120d705c86/scratch/logs/` (`LOGS` below).

| Run | Product code | Exit | Result / Red cases | Log |
|---|---|---|---|---|
| Red on base | Base `74a73cf` (before product edits) | 1 (timed out at 300s during final UI proof) | 13 new cases FAIL by name: `I14`, `I1`, `I2`, `I5`, `I12`, `I3`, `I4`, `I6`, `I7`, `I8`, `I9`, `I10`, `I13`; `I11` ok (existing signed-out invite behavior) | `LOGS/base-red.log` |
| Initial portal bug caught | Pre-portal `src/band-invite.tsx` | 1 | `FAIL I9` (`outside tap` hit `.shell-header` above `.scroll` stacking context; screenshots also showed enlarged QR clipped under header). Fixed by `createPortal(..., document.body)`. | `LOGS/green-1.log` (first attempt) |
| Green run 1 | Final `src/band-invite.tsx` (with screenshots) | 0 | 16/16 ok (`I14`, `I1`, `I2`, `I5`, `I12`, `I3`, `I4`, `I6`, `I7`, `I8`, `I9`, `I10`, `I13`, `I11`, `UI proof`, `no page errors`) in 36s | `LOGS/green-1.log` |
| Green run 2 | Final `src/band-invite.tsx` | 0 | 16/16 ok in 31s | `LOGS/green-2.log` |
| Green run 3 | Final `src/band-invite.tsx` | 0 | 16/16 ok in 30s | `LOGS/green-3.log` |
| Final green confirmation | After tightening I3 raw encoding assert & all 10 owned re-pins | 0 | 16/16 ok in 30s | `LOGS/final-band-invite-sheet.log` |

### Bite proofs (every mutation run once, confirmed red by case name, and undone)

| Mutant | Reverted feature line(s) | Exit | Red case names | Log |
|---|---|---|---|---|
| Mutant 1 (`route ?s=invite`) | `src/route.ts:72`: removed `\|\| query.get("s") === "invite"` | 1 | 13 FAIL: `I14`, `I1`, `I2`, `I5`, `I12`, `I3`, `I4`, `I6`, `I7`, `I8`, `I9`, `I13`, `UI proof` | `LOGS/bite-route.log` |
| Mutant 2 (sheet gates, QR enlarge, `removeAsk`) | `src/band-invite.tsx`: dropped `isCreator` gate in `useCode`, disabled `setQrLarge` toggle; `src/band-page.tsx`: reverted `"under Invite"` -> `"under Show as QR"` | 1 | 4 FAIL: `I1`, `I7`, `I10`, `I13` (also revealed `I3` passed with unencoded `smsHref` because `decodeURIComponent` is a no-op without `%XX`, so `I3` was tightened to assert raw `encodeURIComponent`) | `LOGS/bite-sheet.log` |
| Mutant 3 (unencoded SMS href) | `src/band-invite.tsx:95`: dropped `encodeURIComponent` on `smsHref` | 1 | 1 FAIL: `I3` (`sms body is encodeURIComponent encoded`) | `LOGS/bite-sms-encode.log` |

## Checks run and exit codes

Sandbox note (Windows laptop, AGY sandbox):
- Miniflare/Wrangler requires `$env:XDG_CONFIG_HOME = $env:TEMP; $env:WRANGLER_LOG = "none"` in the AGY Windows sandbox (otherwise Wrangler fails with `EPERM` trying to `mkdir C:\Users\order\AppData\Roaming\xdg.config\.wrangler\logs`).
- Headless Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`) inside the AGY Windows sandbox cannot spawn its nested AppContainer renderer without `--no-sandbox`; `check:band-invite-sheet` passes optional `process.env.MLS_CHROME_FLAGS` via `openSite`'s documented `flags` argument (empty by default in CI/Linux) so it ran fully in real headless Edge. Existing browser checks call `openSite` in unowned `scripts/chrome.ts` without `--no-sandbox` and therefore hang at `Page.addScriptToEvaluateOnNewDocument` inside this AGY Windows sandbox (left `scripts/chrome.ts` untouched per scope guard). All 12 edited scripts were verified syntax-clean via `node --experimental-strip-types --check` (`SYNTAX_BAD=0`), and `check:band-creator-gates` cases 1–8 (Miniflare API half) ran and passed `EXIT=0`. Existing browser checks remain `UNPROVEN` locally until CI Deep verify / non-sandboxed runner.

| Check | Exit / Status | Notes / Log |
|---|---|---|
| `npm run build` | `EXIT=0` | `tsc --noEmit && vite build` clean (2.71s), `LOGS/final-build.log` |
| `npm run check:band-invite-sheet` | `EXIT=0` | 16/16 ok across 4 green runs (runs 1–3 + final post-repin run), `LOGS/final-band-invite-sheet.log` |
| `npm run check:band-invite-forever` | `EXIT=0` | 6/6 ok, `LOGS/final-band-invite-forever.log` |
| `npm run check:portable` | `EXIT=0` | passed, `LOGS/final-portable.log` |
| `npm run check:one-copy` | `EXIT=0` | all passed (`src/App.tsx` untouched at 434 lines), `LOGS/final-one-copy-2.log` |
| `src/band-invite.css` literal check | `EXIT=0` | 0 color literals outside token blocks |
| `node --experimental-strip-types --check` (all 12 edited scripts) | `EXIT=0` | `SYNTAX_BAD=0` across `nav-band.ts`, `check-band-invite-sheet.ts`, and all 10 re-pinned checks |
| `npm run check:band-creator-gates` | Cases 1–8: `EXIT=0`; Case 9: `REPIN-NEEDED` (unowned) | API cases 1–8 passed (`LOGS/bcg-api.log`); Case 9 (browser) blocked by sandbox Edge renderer AND pins removed header Invite/Show as QR buttons (see `REPIN-NEEDED` below) |
| `npm run check:band-page-setlists` | `UNPROVEN` (sandbox Edge) + `REPIN-NEEDED` (unowned) | Browser blocked by sandbox Edge renderer; P9 (:298, :304) and G1 (:545) pin old inline `"Back"` button in `.band-page` (see `REPIN-NEEDED` below) |
| `npm run check:bands` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:join-links` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:hold-members` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:member-confirms` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:removed-member-code` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:ux-band-page` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:ux-theme-sweep` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:band-move` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:band-settings` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:security-headers` | `UNPROVEN` (sandbox Edge) | Re-pinned (syntax ok); browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:nav-bands-tree` | `UNPROVEN` (sandbox Edge) | Unowned, untouched; browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:codes` | `UNPROVEN` (sandbox Edge) | Unowned, untouched; browser blocked by sandbox Edge renderer (needs CI Deep verify) |
| `npm run check:ux-invite-links` | `UNPROVEN` (sandbox Edge) | Unowned, untouched; browser blocked by sandbox Edge renderer (needs CI Deep verify) |

## UI proof

- `check:band-invite-sheet` `I13` and `UI proof` verified `344`, `360`, `390`, `412`, `768`, `884`, `1024`, and `1280 px` viewports across both `day` (light) and `stage` (dark) themes for:
  1. Creator's invite sheet (default QR `>= 200 px`, black on white, 4 rows `>= 44 px`, both helper lines, `Reset link`)
  2. Enlarged QR (full sheet content width, fits inside 344 px with zero horizontal overflow, second tap returns)
  3. Reset link confirmation (`"Reset the link? The old link and QR stop working."`, `"Yes, reset"`, `"Cancel"` with focus on `Cancel`)
  4. Non-creator's sheet (wave 2 words + `Close`, zero rows/QR/Reset link, contrast `>= 4.5`)
- Visually inspected 390 px screenshots in `day` and `stage` (`scratch/shots/invite-sheet-390-day.png`, `invite-qr-large-390-day.png`, `invite-reset-390-stage.png`, `invite-noncreator-390-stage.png`): full-viewport backdrop dims `.shell-header`, enlarged QR never clips under header, text contrast and spacing are crisp.
- **Manual phone verification note**: SMS (`sms:?&body=`) and email (`mailto:?subject=&body=`) opening the phone's SMS and mail apps needs one real iPhone and one real Android phone.

## Rule flips

All flips are inside the brief's Owned files (`scripts/nav-band.ts` and the 10 listed Re-pins) and cover only the removed header buttons (`Invite`, `Show as QR`), old inline invite view words/selectors, and `"under Show as QR"` -> `"under Invite"`:

| Check (file:line) | Old expectation | New expectation | Reason |
|---|---|---|---|
| `scripts/nav-band.ts:57-96` | `openBandInvite` tapped header buttons; `inviteShown` checked `.band-page[data-view="invite"]`; `RESET_LINK_BUTTON` queried `.band-page button` | `openBandInvite` navigates to `#/band/<id>?s=invite` and waits on `.band-invite-sheet`; `inviteShown` checks `!!document.querySelector(".band-invite-sheet")`; `RESET_LINK_BUTTON` queries `.band-invite-sheet button`; added `closeBandInvite` | Header buttons removed; invite moved to `.band-invite-sheet` |
| `scripts/check-bands.ts:226,239-265` | Member saw header `"Invite"` button; inline `.band-page[data-view="invite"]` showed `.codes-words` `"Join Sam's Trio"`, `.codes-link`, and `"Back"` | Member sees no `"Invite"`, `"Show as QR"`, `"Band settings"`, or `"Reset link"` on `.band-page`; invite sheet shows `"Invite to Sam's Trio"`, QR + SMS link matching `firstLink`, `Yes, reset` in `.band-invite-sheet`, closes via `closeBandInvite` | Header buttons removed; new invite sheet title/structure/close |
| `scripts/check-join-links.ts:244-345,499-504` | Member tapped `openBandInvite("share")` then `"qr"` and `"Back"`; creator saw `.band-page .codes-link` and `"Copy link"` | Member opens invite sheet via `openBandInvite("qr")`, sees wave 2 words in `.band-invite-sheet`, closes via `closeBandInvite`; creator uses `"Copy invite link"` in `.band-invite-sheet` (clipboard copy & refusal fallback showing/selecting `.codes-link`) and fits across 344–1280 px | Header buttons removed; `"Copy invite link"` + fallback-only `.codes-link` |
| `scripts/check-hold-members.ts:35,672-860` | `removeAsk` said `"under Show as QR"`; tested removed header `Invite` / `Show as QR` buttons with `navigator.share` and `"Copy link"` / `.codes-link` | `removeAsk` says `"under Invite"`; demoted creator copies live link from `.band-invite-sheet` (`"Copy invite link"`); non-creator admin & member see wave 2 words with no QR in `.band-invite-sheet`; offline `"Copy invite link"` keeps working. Dropped removed `navigator.share` header-button assertions (`shareInvite` and `Share link` removed by brief). | `removeAsk` wording + header buttons and `shareInvite` removed |
| `scripts/check-member-confirms.ts:32,312-318` | `removeAsk` said `"under Show as QR"`; `"Yes, reset"` queried `.band-page button` | `removeAsk` says `"under Invite"`; `"Yes, reset"` queries `.band-invite-sheet button` | `removeAsk` wording + Reset link moved to portaled invite sheet |
| `scripts/check-removed-member-code.ts:97-137` | `pageButton`, `askNode`, `noticeHas`, `pageAlert`, `pageNotice` queried `.band-page` | Query `.band-invite-sheet` (all reset-ask, focus, offline, and 360–1280 px assertions preserved unchanged) | Reset link moved to portaled `.band-invite-sheet` |
| `scripts/check-ux-band-page.ts:264-313` | Member saw header `"Invite"`; creator tapped header `Invite` (`navigator.share` / `"Link copied"`) and `"Show as QR"` / `"Back"` | Member sees no header `"Invite"` / `"Show as QR"` and no `"Reset link"` in sheet; creator uses `"Copy invite link"` in `.band-invite-sheet` (`"Copied"`), QR decodes to copied link, has `"Reset link"`, closes via `closeBandInvite` | Header buttons and `shareInvite` removed; new invite sheet |
| `scripts/check-ux-theme-sweep.ts:595` | Stop `"band invite QR"` tapped `bandInviteButton("qr")` | Stop `"band invite sheet"` opens `#/band/${bandId}?s=invite` and waits for `.band-invite-sheet .codes-qr svg` | Header `Show as QR` button removed |
| `scripts/check-band-move.ts:234-252` | Waited on `view("invite")` and clicked `"Back"` | Waits on `inviteShown()` and closes via `closeBandInvite(site)` | Invite view replaced by modal sheet |
| `scripts/check-band-settings.ts:120-127` | Waited on `view("invite")` and clicked `"Back"` | Waits on `inviteShown()` and closes via `closeBandInvite(site)` | Invite view replaced by modal sheet |
| `scripts/check-security-headers.ts:521` | Waited on `.band-page .codes-qr svg` | Waits on `.band-invite-sheet .codes-qr svg` | Invite sheet portaled to `document.body` |

## REPIN-NEEDED

Unowned checks (not edited per scope guard) that pin the removed Wave 2/3 inline `"Back"` or header `"Invite"` / `"Show as QR"` buttons:

```
REPIN-NEEDED check:band-page-setlists:298 P9 clicks inline "Back" inside .band-page instead of closing .band-invite-sheet via closeBandInvite
REPIN-NEEDED check:band-page-setlists:304 P9 clicks inline "Back" inside .band-page instead of closing .band-invite-sheet via closeBandInvite
REPIN-NEEDED check:band-page-setlists:545 G1 clicks inline "Back" inside .band-page instead of closing .band-invite-sheet via closeBandInvite
REPIN-NEEDED check:band-creator-gates:623 Case 9 taps removed header Invite/Show as QR buttons and inline Back in .band-page (lines 623-723) instead of opening/closing .band-invite-sheet
```

## EDGE-CASES rows

See `reports/band-invite-sheet/EDGE-CASES-row.md`.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| sheet contents, QR, SMS and mail links | `check:band-invite-sheet` I1, I2, I3, I13 (+ bite proofs `bite-sheet.log`, `bite-sms-encode.log`) | PASS (SMS/mail opening external apps needs 1 real iPhone + 1 real Android phone) | `LOGS/final-band-invite-sheet.log`, `LOGS/bite-sheet.log`, `LOGS/bite-sms-encode.log` |
| menu Invite and &invite=1 open the sheet | `check:band-invite-sheet` I14 (+ bite proof `bite-route.log`); `check:band-page-setlists` P9 (`REPIN-NEEDED` on inline `"Back"` close) | PASS for `check:band-invite-sheet` I14; UNPROVEN / `REPIN-NEEDED` for unowned `check:band-page-setlists` P9 | `LOGS/final-band-invite-sheet.log`, `LOGS/bite-route.log` |
| join, expiry, reset, non-creator, close | `check:band-invite-sheet` I4–I9, I11, I12; `check:band-invite-forever`; `check:band-creator-gates` cases 1–8 | PASS | `LOGS/final-band-invite-sheet.log`, `LOGS/final-band-invite-forever.log`, `LOGS/bcg-api.log` |
| old buttons gone, nothing else broke | `check:band-invite-sheet` I10 + UI proof (360–1280 px day & stage), `npm run build`, `check:portable`, `check:one-copy`, 12/12 edited scripts syntax ok; existing browser checks & CI Deep verify pending | PASS for `build`, I10, UI proof, `check:band-invite-sheet`, `check:band-invite-forever`, `check:portable`, `check:one-copy`; UNPROVEN for existing browser checks (sandbox Edge renderer) & CI Deep verify | `LOGS/final-build.log`, `LOGS/final-band-invite-sheet.log`, `LOGS/final-portable.log`, `LOGS/final-one-copy-2.log` |
