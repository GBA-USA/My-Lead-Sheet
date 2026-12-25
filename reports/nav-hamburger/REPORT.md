## HANDOFF
GOAL: A ☰ button sits top-left on every screen in place of the Back arrow. It opens a menu with My Songs, Setlists and Bands. The top tab row is gone. The header reads "Groovist – My Songs", "Groovist – Setlists", "Groovist – Bands", and inside a band "Groovist – <band name>". The Guest door top-right loses its ☰ and keeps the word Guest. In this cook Bands is one plain row; bands-menu-tree adds the tree.
DECIDED: Claude Duet, deep (Opus, claude-opus-5-5) (batch bands-redesign-20261222, wave 2). Base origin/mls-int-20261113 (6dfd644b), which has Wave 1 merged, including the nav helpers in scripts/nav-shell.ts and scripts/nav-band.ts.
- New src/nav-menu.tsx (the ☰ button, the header title, the menu panel), src/nav-menu.css, src/nav-title.ts (`publishBandName(bandId, name)`, `useBandName(bandId)`).
- src/App.tsx: the header's left button and title (278-291 at 6c7bb13) become one `<NavMenu … />`; the `<Tabs>` mount, `showTabs`, `SCREEN_TITLES` and the `tab` expression (159) move out. Net-zero or shorter. Give `NavMenu` `route`, `me`, `kept`, `inbox` and the guest state now, so bands-menu-tree needs no App.tsx edit in wave 3.
- src/route.ts: add `navSection(route)` (the expression moved from App.tsx:159) and `bandMenuHref(bandId, "setlists" | "chat" | "members" | "invite")`. Do not change `parseHash`; band-page-setlists owns that.
- Menu rows: My Songs, Setlists, Bands, in that order. The row for the section the screen belongs to carries `aria-current="page"` and goes where Back went (`backHref(route)`), so from a song it returns to the list the song was opened from. The other rows go to their section's first screen.
- Context row, first in the menu, only where Back led somewhere that is not one of the three sections: in a chat room "Messages"; on a band song, band Live or Plan gig screen the band's name; on a gig sheet "Tonight's gig"; on the gig screen the band's name. No row is called Back.
- A phone holding a guest pass gets the ☰ with only "Guest pass" (its home) and, on a gig sheet, "Tonight's gig". Never My Songs, Setlists or Bands.
- The wall (no account, account required) shows no header and no menu, as today.
- Open and close: ☰ becomes ✕ while open. Close by ✕, a tap outside, Escape (`useEscape`), or picking a row. Focus is trapped (`trapTab`) and returns to ☰.
- Phone Back button: opening the menu adds one history entry at the same address; Back closes the menu and stays on the screen. Picking a row uses `location.replace`, so Back afterwards returns to the screen the menu was opened on. Trap: src/quick-edit.tsx:1156 ends an inline edit on `popstate` (that file is not yours). N7 must pass; if it cannot, drop the history entry (Back then leaves the screen and the menu closes with it) and say so in REPORT.
- Leaving a changed song: no new code; the Save question is asked after any route change.
- Title: band name from `inbox.chats` (`roomId === bandId`), else `useBandName`, else "Bands". Song screens keep today's title. One line, cut with an ellipsis; full text in `title`. Separator is an en dash with a space each side, built from `APP_NAME`; the word "Groovist" is written nowhere new.
- `#sheet-scroll` loses `role="tabpanel"` and gets `aria-label` of the section name. The folding header is one row shorter; the fold itself (`SongChromeSlot`, `data-folded`) is not changed.
- Q-F default: Back controls inside a sheet (the full-screen setlist builder's back arrow, the "Back" text button on an opened shared setlist, "Back" links in the Bands sheet) stay as they are.
REJECTED: keeping the Back arrow; a Bands tree in this cook (wave 3); changing parseHash; replacing Back controls inside sheets.
Ruled out: a menu row called Back; My Songs, Setlists or Bands on a guest-pass phone.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: fable-plan.md 5.4, 3, 4, 6, 7, 9.1, 9.4, 12 Q-F (Fable planning cook, Dec 22 2026); Terry go t2206s9784, Dec 22 2026 8:35 PM ET; confirmed Q1.
NEEDS TERRY: none.
Decisions locked (planning grill): ☰ replaces the header Back arrow on every screen; top tabs removed; Q-F default leaves Back controls inside sheets (Fable plan Dec 22 2026; Terry t2206s9784).
Context budget: 200K.
Changes: the header Back arrow becomes ☰ on every screen; the top tab row goes away; header titles change; the Guest door shows only the word Guest.


## What changed

- `src/nav-menu.tsx` (new): `NavMenu` is the ☰ button, the header title and the menu panel. `MenuIcon` moved here from
  `src/settings.tsx` (moved, not copied; `CloseIcon` is exported from settings.tsx and imported). Rows: an optional context row
  first, then My Songs, Setlists, Bands; the screen's own section carries `aria-current="page"` and goes to `backHref(route)`.
  A guest-pass phone gets only Guest pass, plus Tonight's gig on a gig sheet. ☰ turns into ✕ while open; ✕, the dim behind the
  panel, Escape (`useEscape`) and a pick close it; `trapTab` keeps focus inside and focus returns to ☰.
- History: opening pushes one entry at the same address; ✕/dim/Escape call `history.back()`; `popstate` shuts the menu; a pick
  uses `location.replace` (same address: `history.back()`); a route change shuts it. **N7 passes, so the history entry stays.**
- `src/nav-title.ts` (new): `publishBandName` / `useBandName`, kept in memory per `backupAccount()` + band id (N11).
- Title: `${APP_NAME} – <section>`; inside a band the name from `inbox.chats`, else `useBandName`, else Bands; Messages and
  chat rooms read "Groovist – Messages"; a guest-pass phone "Groovist – Guest pass". Song screens keep today's text. One line,
  ellipsis, full text in `title`.
- `src/route.ts`: `navSection(route)` and `bandMenuHref(bandId, tab)`. `parseHash` unchanged.
- `src/App.tsx`: the Back arrow and title became one `<NavMenu route me kept inbox guest song />`; `<Tabs>`, `showTabs`,
  `SCREEN_TITLES` and the `tab` expression are gone; `#sheet-scroll` lost `role="tabpanel"` and got `aria-label`.
- `src/library-lists.tsx`: `Tabs`, `Tab`, `TABS` deleted. `src/settings.tsx`: the Guest door shows the word Guest, no ☰.
- `src/base.css`: `.tabs` / `.tab` rules removed; the non-song header is `auto minmax(0,1fr) auto`. `src/nav-menu.css` (new).
- Commits: 231814e (feature), 8ad4de6 and c514b89 (re-pins), 5199d21 (N11 watches every title shown while the address is
  Pat's band, so the case holds however fast the band page sends Sam on to #/bands), plus the report commit.

## App.tsx line count

455 lines at the base (`git show 6dfd644:src/App.tsx | wc -l`), 433 at HEAD (`git show HEAD:src/App.tsx | wc -l`):
22 lines shorter. check:edit-cleanup (R3), check:metronome-start (G1) and check:one-copy are green in the named run below.

## Scope notes

- The poteto-mode skill could not be loaded: the Skill tool refuses `pstack:poteto-mode` (disable-model-invocation) in every
  session of this cook, including this one. Work followed the brief directly.
- Edited outside the Owned list, minimally, because named checks drove the old Back arrow or tab row and no Wave 2 cook owns
  them: `scripts/app-page.ts:73` (`closeMenu` taps the Settings panel Close), `scripts/check-routes.ts` (SCREEN reads the
  menu's current row), `scripts/check-guest-no-account.ts` (277 tightened, 340 wait). Each is under Rule flips.
  `scripts/check-lyric-edit.ts` was probed and then left as it is on the base (see REPIN-NEEDED). Fix round 3 adds case L7b to it.
- Not touched: `scripts/nav-band.ts`, `src/band-page.tsx`, `src/setlist-builder.tsx`, `worker/*`, `src/band-status.*`,
  `src/gig-view.tsx`, `src/next-gig-card.tsx`, `src/quick-edit.tsx`. Fix round 3 changed two of these: `src/quick-edit.tsx` and
  `worker/bytes.ts`.
- Windows only: a check that starts the local Worker leaves `worker/.wrangler/tmp/bundle-*` behind (gitignored), and
  check:one-copy's reachability case then reads it as dead product code. In this session's named run, one-copy ran right after
  nav-hamburger and failed on `worker/.wrangler/tmp/bundle-8eUS5K/middleware-loader.entry.ts` (edit-cleanup R5 failed with it,
  because R5 runs one-copy). Clearing the gitignored tmp folder and rerunning gave one-copy exit 0 and edit-cleanup exit 0
  (logs below). It doesn't happen on Linux CI, where wrangler cleans up after itself. Nothing in the branch changed for it.
- lint: package.json has no `lint` script. `npm run lint:report` (watch-only, always exits 0) reports 34 errors / 8 warnings
  over the 22 changed files. Nearly all of them are patterns already in those files (`_id` destructures, `any` in copied
  helpers, App.tsx react-hooks rules). The new ones: `src/nav-menu.tsx:104` (`setOpen(false)` in the route-change effect, the
  same pattern App.tsx:116 and library-lists.tsx:110 use) and check-nav-hamburger 111/114/158 (the `any`/`_id` pattern copied
  from the other checks). Left as they are: no gate reads them. Log: `…/20261224-034945-45902-lint-report.log`.

## Diff against the base, file by file

`git diff --name-only origin/mls-int-20261113...HEAD`: 92 files. 70 are under `reports/nav-hamburger/` (this report, edge
cases, bite proof, 64 UI screenshots with measures, log and script). 19 are on the Owned list (src/nav-menu.tsx,
src/nav-menu.css, src/nav-title.ts, src/App.tsx, src/route.ts (+11 lines, the two helpers only), src/library-lists.tsx,
src/settings.tsx, src/base.css, scripts/nav-shell.ts, check-ux-layout-fix, check-ux-collapse-everywhere, check-phone-layout,
check-learned, check-sheet-double-tap, check-settings-panel, check-signin-wall, check-screens, check-nav-hamburger), plus
package.json with the one `check:nav-hamburger` line. 3 are outside it, each a one-for-one selector swap off the removed tab
row or Back arrow, which named checks needed to stay green: scripts/app-page.ts (1 line), scripts/check-routes.ts
(11 lines), scripts/check-guest-no-account.ts (2 lines, one tightened). All three are under Rule flips.

Why they cannot stay as on the base (run 2026-12-24, the three files checked out from origin/mls-int-20261113 on top of HEAD,
then restored; logs in this session's tool-logs):

| Named check with the base copies of the three files | Exit | First failure |
|---|---|---|
| check:routes | 1 | "the real app could not run: TypeError: Cannot read properties of null (reading 'click')" (the base `closeMenu` taps `.shell-header [aria-label=Back]`, which the brief removes) — 20261224-040312-46052-base-file-check_routes.log |
| check:guest-no-account | 1 | "shared phone: timed out waiting for the account's own app, no guest home" (waits for `[role=tablist]`, which the brief removes) — 20261224-040326-46086-base-file-check_guest-no-account.log |
| check:nav-hamburger | 1 | "the run stopped: TypeError: Cannot read properties of null (reading 'click')" (the same `closeMenu`) — 20261224-040540-46120-base-file-check_nav-hamburger.log |

So the brief's named run (check:routes, check:guest-no-account exit 0) and its removal of the tab row and Back arrow need these
three edits. CoS accepted them as authorized (Q1, fix-round note, Dec 24 2026).

## Rule flips

| Check : line | Old expectation | New expectation | Where the behaviour is now checked |
|---|---|---|---|
| check-phone-layout case 4 (~323) | `.tabs .tab` at least 44 px tall; "Back on band page" 44x44; "Back on Settings" 44x44 | ☰ 44x44 and every menu row at least 44 px tall; ☰ on the band page 44x44; the Settings panel Close 44x44 | same case |
| check-learned:209 | under-panel probe list `.shell-header, .tabs, .controls` | `.shell-header, .controls` (the tab row is gone) | same case |
| check-sheet-double-tap:169 | header snapshot: `.tabs` shown | `.text-size` shown (the same open/folded signal) | same case |
| check-settings-panel P15 790/795 | `[role=tab][aria-selected]` text | `.nav-menu-panel [aria-current=page]` text | P15 |
| check-settings-panel P15 798-800 | header Back from Messages returns to Settings | the door on Messages opens Settings (`#/settings…`); phone Back from Messages still returns to Settings | P15; nav-hamburger N8 (Messages) |
| check-signin-wall:383 | wall count: nothing of the app | also `.nav-menu, .nav-menu-btn, .nav-menu-panel, [data-nav]` (tightened) | wall cases; nav-hamburger N9 (wall) |
| check-signin-wall "off" (~540) | page text of #/songs, #/bands, #/messages equals the base build's | the same, with the base's tab row (My Songs / Setlists / Bands lines) left out and a title line "Groovist – X" accepted where the base read "Groovist" or "X" | same case; nav-hamburger N1/N2 pin the new title text |
| check-screens 77-90 | three `role=tab` links and a tabpanel | no tab row; one shut ☰ named Menu; `#sheet-scroll` with no role and an `aria-label`; three section rows with one `aria-current` (none on Messages) | same case; nav-hamburger N2 |
| check-ux-layout-fix fold signal | `!shown(.tabs)` | `.song-chrome-bar[data-folded]` | same cases |
| check-ux-layout-fix one-row measure | the tab row is one row | the header row (☰, title, door): centres level, span < 2x the tallest, nothing under | same case |
| check-ux-layout-fix broken-style meta case | breaks the tab row's style | breaks `.app .shell-header:not(.song-header)` to one column | same case |
| check-ux-layout-fix:348 | folded chrome ends 80 px or more above the open chrome | 40 px or more (the open chrome lost the tab row, about 60 px); tightness still pinned by `shut.bottom <= INSET.top + 8 + 2*48 + 24` | same case |
| check-ux-layout-fix / check-ux-collapse-everywhere KEEP lists | Back kept in the folded bar; `.tabs .tab` in the chrome lists | ☰ kept; `.tabs .tab` dropped | same cases |
| check-ux-collapse-everywhere fold signal | `unfolded()` = `.tabs` shown | `unfolded()` = no `data-folded` on `.song-chrome-bar` | same cases |
| check-ux-collapse-everywhere folded (181, 186, 320, 347, 363, 389-390) | reach drops `FOLD_BY` (40 px) | a song: unchanged; a list screen (whose top lost the tab row that used to fold away): `data-folded="list"` and the reach no lower than the list chrome's bottom | same cases |
| check-ux-collapse-everywhere heading lift (~395) | lift the first heading below the edge | the same; if none is below after folding (a page with one heading just under the open top), the nearest heading less than 24 px above the edge is brought down to it (less than the 24 px unfold travel) and judged the same way | same case |
| check-routes | selected tab = `[role=tab][aria-selected]`; a missing page marks no tab; back = header Back | selected = the `aria-current` row's `data-nav`; a missing page marks the section it came from; back = the leave row (read-only `LEAVE_ROW`) | check-routes 9a-9f; nav-hamburger N3 |
| check-guest-no-account:277 / 340 | no tablist; wait for the tablist | no tablist and no section rows; wait for `[data-nav=songs]` | same cases; nav-hamburger N8 (guest) |
| scripts/nav-shell.ts (Wave 1 helpers) | `openSection` taps a tab; `sectionSelected` reads `aria-selected`; `leaveScreen` taps Back | `openSection` opens ☰ and taps the row; `sectionSelected` reads `aria-current`; `leaveScreen` opens ☰ and taps the context or current row | every check built on nav-shell |
| scripts/nav-shell.ts `OPEN_MENU` (fix round) | clicks ☰ whatever its state | clicks ☰ only when the player can tap it (the `TAPPABLE` rule), so a hidden ☰ leaves the rows shut and the tap throws | check-nav-helpers (hidden ☰ case) |
| check-nav-helpers 165-167 (fix round) | a hidden header Back arrow (`display: none`) makes `leaveScreen` throw `no header Back arrow` | a hidden ☰ (`display: none`) makes `leaveScreen` throw `no menu row that leaves the screen`; the address does not move | same case |
| check-nav-helpers 169-171 (fix round) | `#tab-setlists` with `visibility: hidden` makes `openSection` throw `no #tab-setlists` | the Setlists menu row with `visibility: hidden` makes `openSection` throw `no menu row setlists`; the menu is shut after each refusal | same case |
| check-saved-links 671, 1070 (fix round) | `[role=tab]` Setlists click (falling back to setting the hash), `[role=tab]` My Songs click | `openSection(site, "setlists")`, `openSection(site, "songs")` (671 tightened: no hash fallback) | same cases; check-nav-helpers |
| check-setlist-code 186-198 `topTab` (fix round) | scroll to top, wait for `#tab-<name>` to have a box, then `openSection` | scroll to top, then `openSection` (it retries until the ☰ and row can be tapped) | same cases |
| check-version-pill 446, 462, 744 (fix round) | tap the header "Back" button | `leaveScreen(s)` (the current section row: My Songs) | G1, P1, P8 |
| check-ux-shell-settings 132 (fix round) | list header text `Groovist` | `Groovist – My Songs` (document.title still `Groovist`) | same case; nav-hamburger N1 |
| check-ux-shell-settings 359-360 (fix round) | header Back from Messages returns to Settings | the gear on Messages opens Settings (Messages is in no menu section and has no context row) | same case; check-settings-panel P15 |
| check-ux-shell-settings 368, 379 (fix round) | header Back from Settings returns to the tab / #/bands | `leaveScreen(site)` returns to the same address | same case; check-routes |
| check-ux-gig-view 278, 453 (fix round) | header Back from the gig sheet returns to the gig view | `leaveScreen(site)` (the Tonight's gig context row) returns to the gig view at the same index | same cases; nav-hamburger N8 |
| check-ux-chat-rooms 150 `back` (fix round) | header Back from a room returns to Messages | `leaveScreen(site)` (the Messages context row) | same cases; nav-hamburger N8 |
| check-theme-river R9, R11, R13 (fix round) | four active fills, the probe carries `.tabs .tab.is-selected`; R13 moves the selected tab | three active fills (radio, step, scroll pill); the probe has no tab; R13 drops the tab-move step (the tab row and its rule are gone from base.css) | same cases |
| check-song-info I10 461 (fix round) | the Song info row brought to 0.3 of the sheet height before the closing tap | brought to 0.1 of it, and the case first asks that more is scrolled above the chart than the panel gives back (new premise assert; red at 0.2 with `{"scrolled":20,"panel":37.875}`) | same case |

## REPIN-NEEDED

**Closed in fix round 3 (4301850): the fault was in src/quick-edit.tsx, and it is fixed there.** The text below is the earlier record.

- `REPIN-NEEDED check:lyric-edit:2093 L7 "typing opened on song while take is running" is decided by where lyric 0 sits.`
  On the base, the tap at lyric 0's centre (180, 192) lands on the top's **Nashville** view switch (probe on the base build:
  `hit "|Nashville"`, sheet scrolled 328 px), so it never touches the sheet. The take keeps running and the case passes
  without testing the sheet. With the tab row gone, the same point can land on the take bar's **Done** or on a lyric. Tap 1
  then ends the take (`scroll-timing.ts` `press` → `stop`; App.tsx then turns `edit` on, since it is `!teaching`), and the
  browser's `dblclick` from the two taps opens typing, because `onDoubleClick` (src/quick-edit.tsx:725-733) checks only that
  editing is on when the dblclick fires. With the tap pinned to an uncovered lyric it failed every time (previous session, log
  `…-lyric-edit-2.log`). On the branch the case went red 3 times in 5 in the previous session and green 5 times in 5 in this
  one (logs below; runs 4 and 5: 20261224-035250-45986-lyric-edit-4.log, 20261224-035735-46014-lyric-edit-5.log). The bug was already on the base; the fix belongs in src/quick-edit.tsx ("Do not touch") or in the case's
  tap point (check-lyric-edit.ts, not owned). Left as it is on the base. CI Deep verify may still show it red.
- The earlier grep list (check-tabs-session-end, check-mirror, check-tab-retire, check-e2e-walks, check-account, check-view-pill,
  check-ux-band-page, check-setlist-tap-guard, check-setlist-builder) passed in CI Deep verify run 51582095521; only the
  11 checks in the fix round below failed there.

## Fix round (CoS unhold, Dec 24 2026)

CI Deep verify run 51582095521 failed 11 of 201 checks. What this round did, in the note's order:

1. Merged `origin/mls-int-20261113` (dc4a39e, band-creator-gates, with the check:gig-plan-record 2027 year-rollover fix).
   No conflicts; check-ux-layout-fix and check-setlist-code changed on both sides and merged cleanly.
2. Re-pinned the eight nav/header/tab checks the note authorizes, plus the one helper they share (scripts/nav-shell.ts,
   Owned). Every changed assert is under Rule flips, marked "fix round". Commit 26ee616.
3. check:song-info I10 and check:links, run locally:
   - **song-info I10: caused by this cook, not a flake.** Red locally with CI's exact numbers (446.7 → 443.3). A probe showed
     the closing tap at `scrollTop` 0 with the sheet 39 px shorter: the hold needed `scrollTop` −3.4, and the browser clamps
     at 0. The case puts the Song info row at 0.3 of the sheet height first; the sheet is 60 px taller now (no tab row), so
     that left less scroll above the chart than the panel gives back. The app holds correctly whenever it can (nothing can
     scroll above 0), so the fix is in the case's setup: 0.1 of the height, plus a premise assert that the room is there
     (it went red by name at 0.2: `{"scrolled":20,"panel":37.875}`). Commit 83b981a. Under Rule flips.
   - **links 11b: not caused by this cook.** Green locally on the first run (24 ok, 0 FAIL); the case is about WebRTC
     follower links ("Fran stays on the Wi-Fi link") and touches no header or menu. Left as it is.
   - check:gig-plan-record: fixed by the merge (dc4a39e); rerun below.
4. Q1 (reports/nav-hamburger/QUESTIONS.md): CoS accepted the three edits outside the Owned list (scripts/app-page.ts,
   scripts/check-routes.ts, scripts/check-guest-no-account.ts) as authorized.

## Fix round 2 (laptop check of PR #299 at fff28ec, Dec 24 2026)

Goal: closing the ☰ menu never moves the player off their screen, however fast they close it.

| Reviewer's failing item | Answer |
|---|---|
| P2 CLASS=state-machine: closing the ☰ menu twice quickly leaves the song, or leaves the app | **FIXED** in 3e0cc5f, proved by `check:nav-hamburger` N12 (added first, in c772284) |

- **Cause.** `pushed` stayed true from the close's `history.back()` until `popstate`. A second close in that gap called Back again.
- **Fix, in the shape of the state.** `src/nav-menu.tsx` holds the menu's history entry as one value, `none`, `pushed` or `leaving`.
  `shut()` is the only place that calls `history.back()`. It does so only from `pushed`, and moves to `leaving` in the same step.
  ✕, the dim, Escape and a pick of the current row all go through it. `popstate` and a route change return it to `none`.
- **Two more ways into the same fault, found while writing the case and fixed by the same change.** ✕ then the current row in one
  task left My Songs. Two taps on a shut ☰ in one task pushed two entries.
- **Behaviour that changed besides the bug.** A row tapped after a close has started is ignored, so the close wins. A pick of the
  current row now shuts the menu on `popstate`, a moment later than before.

Logs are under `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-nav-hamburger-fix_20261224-130150/tool-logs/`.

| Run | Result | Log |
|---|---|---|
| check:nav-hamburger, N12 added, `src/` as at fff28ec | exit 1; the 6 N12 cases FAIL, every other case ok | `20261224-130320-56620-n12-red-on-head.log` |
| npm run build, with the fix | exit 0 | `20261224-130446-56657-build.log` |
| check:nav-hamburger, with the fix, 3 runs | exit 0, 0, 0 | `20261224-130523-56686-n12-green-1.log`, `20261224-131008-56766-n12-green-2.log`, `20261224-131127-56798-n12-green-3.log` |
| real touch and key input, component from fff28ec | left the song 21 of 36 | `20261224-130833-56743-probe-old-component.log` |
| the same probe, with the fix | left the song 0 of 36, no page errors | `20261224-130715-56721-probe-fixed.log` |

The probe (`probes/probe-real-input.ts` in that run's folder) closes the menu twice by ☰, by the dim and by Escape at 390 px, six
times each: 120 ms apart with the page blocked for 300 ms, and with no gap and no block. With the block, the old component left 18 of
18. In the no-gap runs two taps on ☰ often end with the menu open again (4 of 6 before, 5 of 6 now). Inferred, not traced: the second
tap lands after the first close has finished and opens it.

Not run: the full suite, `npm run verify` and the other named checks, as the brief says. iOS Safari was not tested. The P3 nits and
`REPIN-NEEDED check:lyric-edit:2093` are untouched, since the brief limits this round to the P2.

## Fix round 3 (deep fix after CI Deep verify run 51642792588 at defa9be, Dec 24 2026)

Goal: check:lyric-edit and check:guest-identity pass because their causes are fixed.

| Reviewer's failing item | Answer |
|---|---|
| check:lyric-edit, L7 "typing opened on song while take is running" | **FIXED** in 4301850, proved by `check:lyric-edit` L7 and the new L7b (added first, in 116f214) |
| check:guest-identity, "500 seeded random and edited cookies" | **FIXED** in eb3aab9, proved by `check:guest-identity`, new case "a signature respelled in its last character's 2 unused bits" (added first, in aff9c31) |

**check:lyric-edit (CLASS=state-machine).**

- **Cause.** A tap on the sheet ends a running take on `pointerdown`, and ending the take turns quick edit on. This happens before the
  same finger's `touchstart`, so that tap counted as the first of a double-tap and the second opened typing. A page-side recorder
  showed the order: first press with the take bar up, then its click with the bar gone. `onDoubleClick` had the same fault, since it
  checked only that editing was on when the `dblclick` fired.
- **Fix.** `src/quick-edit.tsx` listens for `pointerdown` on the window in the capture phase and remembers, for the last two presses,
  whether editing was off. A press that came while it was off starts no double-tap and no chord hold, and a `dblclick` that includes
  one opens nothing.
- **Two more ways into the same fault, fixed by the same change.** A mouse double-click during a take opened typing, and a chord held
  during a take opened the chord picker. L7b covers both, and both were red before the fix.
- **What still works.** L7b also asks that a double-tap after the take opens typing, including one half a second after the tap that
  ended the take.
- **Why it was intermittent.** L7 taps the centre of lyric 0, and other controls can cover that point. L7b picks a lyric nothing
  covers and asserts that the first press came during the take.
- **File scope.** The first brief marked `src/quick-edit.tsx` "Do not touch". The CoS note for this round names it as a place for the
  fix. This closes the REPIN-NEEDED item above and QUESTIONS.md Q2.

**check:guest-identity (CLASS=data-shape).**

- **Cause.** A 32-byte signature is 43 base64url characters, and the last one has 2 unused bits. `atob` ignores them, so four
  spellings read as one signature. The check edits cookies at random and goes red when an edit lands on those bits.
- **How serious.** It forges nothing, because the edit needs a valid cookie to start from. It came with the base; this PR had not
  touched `worker/`. It is a real defect that the random edits hit now and then, so a rerun would only have hidden it.
- **Fix.** `fromBase64Url` in `worker/bytes.ts` returns null unless the text is the spelling `toBase64Url` writes. Session cookies,
  code signatures, password fields and the Google sign-in cookie use the same reader, so their checks were run too.

Logs are under `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-nav-hamburger-fix-deep_20261224-143605/tool-logs/`.

| Run | Result | Log |
|---|---|---|
| check:guest-identity, new case added, `worker/` as at defa9be | exit 1; only the new case FAILs | `20261224-144323-60646-guest-identity-red.log` |
| check:guest-identity, with the fix, 2 runs | exit 0, 0 | `20261224-144514-60719-bytes-guest-identity.log`, `20261224-150448-61789-fix-guest-identity.log` |
| check:codes, session-security, auth, password, google, account, one at a time | exit 0 each | `20261224-144548-60753-bytes-codes.log`, `20261224-144630-60817-bytes-session-security.log`, `20261224-144737-60882-bytes-auth.log`, `20261224-144808-60914-bytes-password.log`, `20261224-144949-61002-bytes-google.log`, `20261224-145017-61056-bytes-account.log` |
| check:lyric-edit at 116f214, L7b added, `src/` as at defa9be | exit 1; only L7b FAILs | `20261224-145106-61108-lyric-edit-red-full.log` |
| the L7 cases alone on the same code, every problem printed | exit 1; L7 itself, and L7b for touch, mouse and hold | `20261224-145106-61109-l7-red-all.log` |
| check:lyric-edit, with the fix, 3 runs in a row | exit 0, 0, 0 | `20261224-145853-61462-fix-lyric-edit-1.log`, `20261224-150440-61755-fix-lyric-edit-2.log`, `20261224-150951-62096-fix-lyric-edit-3.log` |
| check:chord-edit, sheet-double-tap, edit-cleanup, one-copy, teach-screen, save-on-exit, sheet-keyboard-resize, bar, with the fix | exit 0 each | `20261224-145719-61262-fix-chord-edit.log`, `20261224-145719-61266-fix-sheet-double-tap.log`, `20261224-145719-61260-fix-edit-cleanup.log`, `20261224-145719-61273-fix-one-copy.log`, `20261224-145853-61464-fix-teach-screen.log`, `20261224-145909-61521-fix-save-on-exit.log`, `20261224-150352-61669-fix-sheet-keyboard-resize.log`, `20261224-150415-61712-fix-bar.log` |
| type check of the app (`tsc --noEmit`), with the fix | exit 0 | `20261224-145615-61176-tsc.log` |

Not run: the full suite and `npm run verify`, as the brief says. CI Deep verify has not run on this head. Touch was tested in headless
Chrome only, not on iOS Safari.

## Fix round 4 (third fix, after the independent verify at 8e7c6b0, Dec 24 2026)

Goal: check:delete-tap-through passes again and check:lyric-edit stays green, with neither check edited.

- **Cause.** Fix round 3 put the quick-edit `pointerdown` listener on `window`. check:delete-tap-through counts the `window` capture
  listeners to prove that the Delete tap shield comes and goes, so one permanent extra failed 5 cases.
- **Fix.** `src/quick-edit.tsx:395-396` adds and removes that listener on `document`. This replaces "on the window" in round 3's text.
- **Why the order still holds.** A take ends in `press` (`src/scroll-timing.ts`), a bubble-phase listener on `#sheet-scroll`. The capture
  phase on `document` always runs before it, so the press is still recorded while editing is off. L7b covers this.
- **Proof.** Build, check:delete-tap-through (40 ok), check:lyric-edit (28 ok), check:nav-hamburger (20 ok) and check:guest-identity
  (16 ok) each exit 0. Logs and the red run are in `reports/mlsb-ux-nav-hamburger-fix-third/FIX-PROOF.txt`.

## Bite proof

`C:/Users/guard/AppData/Local/Temp/nh-mutants.py` applies one mutant to the live tree, builds, runs check:nav-hamburger and
restores the file with `git checkout` (tree clean after every pass). Every mutant built and turned its case red. Results
(one line per mutant, including the first attempts that did not compile and were reshaped) are in
`reports/nav-hamburger/bite-proof.txt`. Logs: `C:/Users/guard/cooks/runs/My-Lead-Sheet_nav-hamburger_20261224-003402/tool-logs/`.

| Mutant | Change | Red cases | Log |
|---|---|---|---|
| M1 title-dash | title separator `–` becomes `-` | N1, N2, N9, N10, N11 | 20261224-011045-40460-mut-M1-title-dash.log |
| M2 no-aria-current | no row carries `aria-current` | N2, N4, N8 (guest), N11 | 20261224-011235-40564-mut-M2-no-aria-current.log |
| M3 label-back | ☰ labelled "Back" | N1, N3 | 20261224-012414-40893-mut-M3-label-back.log |
| M4 song-from-ignored | `backHref` ignores a song opened from Setlists | N4 | 20261224-012504-40971-mut-M4-song-from-ignored.log |
| M5 no-history-entry | opening pushes no history entry | N5, N6, N7, N11 | 20261224-012606-41047-mut-M5-no-history-entry.log |
| M6 no-trap | Tab is not trapped in the open menu | N6 | 20261224-013533-41812-mut-M6-no-trap-no-escape.log |
| M7 menu-as-address | opening changes the address (`?menu=1`) | N5, N11 (N7 stays green: its bite is M5) | 20261224-012751-41167-mut-M7-menu-as-address.log |
| M8 no-context-row | the context row is never shown | N8 (context rows) | 20261224-013748-41901-mut-M8-no-context-row.log |
| M9 guest-sees-sections | a guest-pass phone gets the three sections | N8 (guest) | 20261224-014336-42126-mut-M9-guest-sees-sections.log |
| M10 wall-shows-app | the wall renders the app | N9 (wall), N11 | 20261224-012944-41382-mut-M10-wall-shows-app.log |
| M11 title-not-cut | the title's ellipsis and nowrap removed | N10 | 20261224-013131-41521-mut-M11-title-not-cut.log |
| M12 names-not-per-account | band names keyed by band id only | N11 | 20261224-014049-42014-mut-M12-names-not-per-account.log |

Red on the base by name (session 1, `C:/Users/guard/cooks/runs/My-Lead-Sheet_nav-hamburger_20261223-204019/tool-logs/20261223-205523-35273-nav-hamburger-base.log`):
N1, N2, N3, N4, N5, N6, N7, N8 (context), N8 (guest), N9 (signed out), N10, N11 FAIL. "N9 on the wall" and "no page errors"
pass on the base by design (the base wall already shows nothing of the app); M10 is their bite.

## Named run, fix round (Windows, HEAD 8dc18c4, after the merge of origin/mls-int-20261113; logs under `C:/Users/guard/cooks/runs/My-Lead-Sheet_nav-hamburger_20261224-083318/tool-logs/`)

One script ran every check in turn (`worker/.wrangler/tmp` cleared at the start and before the last one-copy); each line
is q's own `exit=` line. Summary file: `reports/nav-hamburger/named-run-fixround.txt`. Every check exits 0, including the
11 CI Deep verify run 51582095521 flagged. check:lyric-edit (L7 included) was green this time too.

| Check | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261224-085827-48856-build.log |
| check:one-copy | 0 | 20261224-085854-48902-one-copy.log |
| check:edit-cleanup | 0 | 20261224-085857-48933-edit-cleanup.log |
| check:nav-hamburger | 0 | 20261224-085913-48967-nav-hamburger.log |
| check:nav-hamburger | 0 | 20261224-085950-49001-nav-hamburger.log |
| check:nav-hamburger | 0 | 20261224-090030-49032-nav-hamburger.log |
| check:metronome-start | 0 | 20261224-090110-49063-metronome-start.log |
| check:save-on-exit | 0 | 20261224-090424-49094-save-on-exit.log |
| check:lyric-edit | 0 | 20261224-090852-49125-lyric-edit.log |
| check:chord-edit | 0 | 20261224-091332-49164-chord-edit.log |
| check:unsaved-edit-guard | 0 | 20261224-091456-49195-unsaved-edit-guard.log |
| check:ux-layout-fix | 0 | 20261224-091539-49226-ux-layout-fix.log |
| check:ux-collapse-everywhere | 0 | 20261224-091726-49257-ux-collapse-everywhere.log |
| check:routes | 0 | 20261224-092014-49291-routes.log |
| check:settings-panel | 0 | 20261224-092058-49324-settings-panel.log |
| check:signin-wall | 0 | 20261224-092316-49355-signin-wall.log |
| check:guest-no-account | 0 | 20261224-092706-49389-guest-no-account.log |
| check:screens | 0 | 20261224-092922-49420-screens.log |
| check:chords | 0 | 20261224-092925-49451-chords.log |
| check:fit | 0 | 20261224-092956-49485-fit.log |
| check:saved-links | 0 | 20261224-093000-49516-saved-links.log |
| check:theme-river | 0 | 20261224-093110-49549-theme-river.log |
| check:version-pill | 0 | 20261224-093212-49580-version-pill.log |
| check:gig-plan-record | 0 | 20261224-093307-49611-gig-plan-record.log |
| check:setlist-code | 0 | 20261224-093439-49642-setlist-code.log |
| check:ux-gig-view | 0 | 20261224-093532-49673-ux-gig-view.log |
| check:nav-helpers | 0 | 20261224-093722-49704-nav-helpers.log |
| check:ux-shell-settings | 0 | 20261224-093747-49735-ux-shell-settings.log |
| check:song-info | 0 | 20261224-093843-49766-song-info.log |
| check:ux-chat-rooms | 0 | 20261224-093959-49800-ux-chat-rooms.log |
| check:links | 0 | 20261224-094037-49831-links.log |
| check:one-copy (again, at the end) | 0 | 20261224-094432-49863-one-copy-end.log |

## Named run (earlier session, Windows, HEAD 5199d21 code; logs under `C:/Users/guard/cooks/runs/My-Lead-Sheet_nav-hamburger_20261224-025721/tool-logs/`)

| Check | Exit | Log |
|---|---|---|
| build | 0 | 20261224-025849-43641-build.log |
| check:nav-hamburger (run 1) | 0 | 20261224-030611-43877-check_nav-hamburger.log |
| check:nav-hamburger (run 2) | 0 | 20261224-033624-45363-check_nav-hamburger.log |
| check:nav-hamburger (run 3) | 0 | 20261224-033707-45408-check_nav-hamburger.log |
| check:one-copy | 1, then 0 after clearing gitignored `worker/.wrangler/tmp` (Windows note above) | 20261224-030705-43967-check_one-copy.log → 20261224-034249-45634-one-copy.log |
| check:edit-cleanup | 1 (R5 = one-copy), then 0 | 20261224-030708-43996-check_edit-cleanup.log → 20261224-034252-45663-edit-cleanup.log |
| check:metronome-start | 0 | 20261224-030729-44033-check_metronome-start.log |
| check:save-on-exit | 0 | 20261224-031103-44120-check_save-on-exit.log |
| check:lyric-edit (5 runs) | 0, 0, 0, 0, 0 (runs 4-5: 20261224-035250-45986-lyric-edit-4.log, 20261224-035735-46014-lyric-edit-5.log) | 20261224-025922-43687-lyric-edit.log, 20261224-031527-44305-check_lyric-edit.log, 20261224-033746-45453-check_lyric-edit.log |
| check:chord-edit | 0 | 20261224-032010-44498-check_chord-edit.log |
| check:unsaved-edit-guard | 0 | 20261224-032137-44597-check_unsaved-edit-guard.log |
| check:ux-layout-fix | 0 | 20261224-032223-44670-check_ux-layout-fix.log |
| check:ux-collapse-everywhere | 0 | 20261224-032410-44766-check_ux-collapse-everywhere.log |
| check:routes | 0 | 20261224-032702-44897-check_routes.log |
| check:settings-panel | 0 | 20261224-032744-44950-check_settings-panel.log |
| check:signin-wall | 0 | 20261224-032958-45057-check_signin-wall.log |
| check:guest-no-account | 0 | 20261224-033332-45179-check_guest-no-account.log |
| check:screens | 0 | 20261224-033543-45260-check_screens.log |
| check:chords | 0 | 20261224-033548-45291-check_chords.log |
| check:fit | 0 | 20261224-033620-45332-check_fit.log |

Auth-family checks were not in the named list and were not run here (no `flock` on Windows). CI Deep verify is the full-set gate.

Rerun, 2026-12-24 06:10-06:39 ET, HEAD 31c48a5 (same code), one after another, `worker/.wrangler/tmp` cleared before
one-copy: build, nav-hamburger, metronome-start, save-on-exit, lyric-edit, chord-edit, unsaved-edit-guard, ux-layout-fix,
ux-collapse-everywhere, routes, settings-panel, signin-wall, guest-no-account, screens, one-copy and edit-cleanup each printed
`exit=0`, none on a second try. An earlier pass the same morning (05:39-06:09, logs `…-0539*` to `…-0609*`) ended on every
check's pass line with no FAIL; its exit lines were dropped by a filter, so it was rerun. lyric-edit: green in both passes,
7 of 7 since the last red. Logs:
`C:/Users/guard/cooks/runs/My-Lead-Sheet_nav-hamburger_20261224-053856/tool-logs/20261224-0610*` through `…-063850-47718-check_edit-cleanup.log`.

## UI proof

`reports/nav-hamburger/ui/` holds 64 screenshots (`<theme>-<width>-<screen>.jpg`), `measures.json` and the run log
(`ui-proof.log`, exit 0, "ui-proof: all screens ok"). The script is `ui/ui-proof.ts.txt`, run with the local Worker, signed in
as a player with one band, one shared song and setlist, and tonight's gig. Themes stage and day × 344, 360, 412, 884 px ×
My Songs, Setlists, Bands, a song, a band page, a gig sheet, the open menu on My Songs and the open menu on a gig sheet.
On every one of the 64:

- ☰ 44x44 (lists) or 48x48 (song and gig headers); the door 48x48; every menu row at least 44 px tall (3 rows on My Songs,
  4 on a gig sheet: Tonight's gig, My Songs, Setlists, Bands).
- no horizontal scroll (page and `#sheet-scroll`); no text in the sheet covered by the header (each text line's top edge
  hit-tested with `elementFromPoint`); the title overlaps neither ☰ nor the door.
- contrast spot check of the header title against its background: 15.74 (stage), 13.24 (day). On a song at 344 and 360 px
  the song header's title is `color: transparent` by the base rule `src/settings.css:454-462` (the title box stays as the tap
  that unfolds the bar), so it is reported as hidden and not measured.
- the song chart starts higher by the tab row's height. First chord/lyric pair's top, base build (6dfd644, same Worker, signed
  in) → branch: 344 px 658 → 598, 360 px 658 → 598, 412 px 636 → 576, 884 px 548 → 488 (60 px at every width, the same in
  both themes). No chord moves off its syllable: check:chords and check:fit exit 0 above.

Looked at by eye: `stage-344-menu-on-gig-sheet.jpg` (✕ in place of ☰, Tonight's gig first, Bands current) and
`day-344-band-page.jpg` ("Groovist – Porch Lights", ☰ left, door right, no tab row).

## Edge cases

See `reports/nav-hamburger/EDGE-CASES-row.md`.

## Every file in the diff, and what allows it (final head)

| File(s) | Allowed by |
|---|---|
| src/nav-menu.tsx, src/nav-menu.css, src/nav-title.ts, src/App.tsx, src/route.ts, src/library-lists.tsx, src/settings.tsx, src/base.css | brief, Owned files |
| scripts/nav-shell.ts, check-ux-layout-fix, check-ux-collapse-everywhere, check-phone-layout (:323), check-learned (:209), check-sheet-double-tap (:169), check-settings-panel, check-signin-wall, check-screens, check-nav-hamburger (new) | brief, Owned files, "Checks (under scripts/)" |
| package.json (one line, `check:nav-hamburger`) | brief, "its `check:nav-hamburger` line in package.json" |
| scripts/app-page.ts, check-routes, check-guest-no-account | CoS fix-round note, Q1 answered |
| check-saved-links, check-setlist-code, check-version-pill, check-ux-shell-settings, check-ux-gig-view, check-ux-chat-rooms, check-nav-helpers, check-theme-river | CoS fix-round note (2) |
| check-song-info | CoS fix-round note (3), "fix if caused by cook" |
| src/quick-edit.tsx, scripts/check-lyric-edit.ts | CoS note for fix round 3 |
| worker/bytes.ts, scripts/check-guest-identity.ts | fix round 3 findings (check:guest-identity) |
| reports/nav-hamburger/** | brief, paperwork path |

Up to fix round 2, nothing in src/ outside the Owned list differed from the base. Fix round 3 changes src/quick-edit.tsx. UI proof re-run on the final head (8dc18c4 code, after the merge):
64 ok, 0 FAIL, screenshots byte-identical to the committed ones; log `reports/nav-hamburger/ui/ui-proof-final-head.log`.

CI Deep verify is the full-set gate, and it runs on a pushed head. This cook does not push, so it was not run from here. The
runner or CoS starts it.

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| ☰ replaces Back, tabs gone, titles right | N1, N2, N3 green 3 runs; red on the base by name; bites M1, M3 | PASS | `…_20261224-025721/tool-logs/20261224-030611-43877-check_nav-hamburger.log`, `…033624-45363…`, `…033707-45408…`; fix round, 3 more runs exit 0: `…083318/tool-logs/20261224-085913-48967-nav-hamburger.log`, `…085950-49001-nav-hamburger.log`, `…090030-49032-nav-hamburger.log` |
| leaving a song lands right, Save asked once | N4; bites M2, M4 | PASS | same three nav-hamburger logs |
| Back button and close behaviour | N5, N6, N7 (history entry kept); bites M5, M6, M7 | PASS | same three nav-hamburger logs |
| context rows, guests, wall | N8, N9; check:signin-wall, check:guest-no-account exit 0; bites M8, M9, M10 | PASS | nav-hamburger logs; `…20261224-032958-45057-check_signin-wall.log`; `…20261224-033332-45179-check_guest-no-account.log`; fix round: `…083318/tool-logs/20261224-092316-49355-signin-wall.log`, `…092706-49389-guest-no-account.log` (both exit 0) |
| long names and account switch | N10, N11; bites M11, M12 | PASS | same three nav-hamburger logs |
| App.tsx not grown | 455 → 433 lines (base and HEAD after the merge); check:edit-cleanup exit 0, check:metronome-start exit 0, check:one-copy exit 0 (fix-round run) | PASS | `…083318/tool-logs/20261224-085857-48933-edit-cleanup.log`; `…20261224-090110-49063-metronome-start.log`; `…20261224-085854-48902-one-copy.log` |
| chart intact | check:chords exit 0, check:fit exit 0 (fix-round run); chart 60 px higher at all four widths | PASS | `…083318/tool-logs/20261224-092925-49451-chords.log`; `…20261224-092956-49485-fit.log`; `reports/nav-hamburger/ui/ui-proof.log` |
| UI proof (themes, widths, tap boxes, header, scroll) | 64 screens, all ok; re-run on the final head: 64 ok, 0 FAIL, screenshots unchanged | PASS | `reports/nav-hamburger/ui/ui-proof.log`, `ui/ui-proof-final-head.log`, `ui/measures.json` |
| nothing else broke | every named check exits 0 on HEAD 8dc18c4 after the merge, and so do the 11 checks CI Deep verify run 51582095521 flagged (8 re-pinned, song-info I10 re-pinned, gig-plan-record fixed by the merge, links green as it stands); the new CI Deep verify on this head is the gate and was not run from here | PASS (named and fix-round checks, Windows); CI Deep verify pending | `reports/nav-hamburger/named-run-fixround.txt`; `…083318/tool-logs/` |
| the two checks CI run 51642792588 flagged (fix round 3) | check:lyric-edit exit 0 three runs in a row, check:guest-identity exit 0 twice; both red first on the old code | PASS | table in fix round 3 |
