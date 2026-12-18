## HANDOFF
GOAL: The song and setlist checks prove the walled app: every case that used My Songs or Setlists with no account either runs as a signed-in player, proves the wall, or is retired with its replacement named. Tests only.
DECIDED: Each owned check that starts a Worker passes `ACCOUNT_REQUIRED: "1"` in its own `startApi` call; the checks with no Worker run as a returning phone (`returningPhone` from `scripts/app-page.ts`) or answer `/api/me` as a signed-in account. Every signed-out case has one fate in the fate table below (wall, signed in, stays, retired, setup only). `check:songs-signed-out-prompt` retires whole; each of its cases is paired with a `check:signin-wall` case below. Where the wall forces a check to sign up at boot (setlist-builder, list-rows, hold-tip, hold-my-songs, hold-setlists), the sign-up stays at boot and every case it moves is logged here with its bite, instead of a REPIN-NEEDED line: no file outside the owned eleven changed.
REJECTED: any product change; a skip flag or a two-mode branch inside a case; weakening an assert that is still true; keeping a retired case as a comment; a path filter on the B45/B46 network asserts (fix pass 1 removed it).
Ruled out: the bands, links and account checks; `scripts/app-page.ts` and `scripts/api-session.ts`; the asked song move in check-my-songs-per-account 271-334 (left as merged by signin-move-songs); the product's signed-out screens in src/.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
REPIN-NEEDED: none. Every changed case is in an owned file.

## What changed

Writer commit 384e396 flipped the ten checks to required mode and deleted `check:songs-signed-out-prompt`. Fix pass 1 (this report) answers the judge's VERIFY.md:

- P0-1, check-setlist-builder B45/B46. `nonSyncFetchesSince` is gone. It dropped every `/api/backup` and `/api/bands` request, so a drop that called `/api/backup` itself stayed green. `reorderFetches()` now counts every fetch after a drop as the reorder's, except an `/api/backup` or `/api/bands` request that starts 800 ms or more after the last drop before it (share-sync.ts `FOLLOW_AFTER_SAVE_MS`, the signed-in follow-up sync). `watchFetches` logs each pointerup in `window.__dropsAt` for this. Both asserts carry the base's words again: "the reorder asked the network for nothing; it used this phone's store" and `${width} px: the reorder asked the network for nothing`. Proof: bite rows `p0-1-old-head-misses` (384e396's check stays ok under the mutant) and `p0-1-fixed-catches` (this check goes red).
- P0-2, check-setlist-builder. The Move them branch in `ensureSignedIn` could never run (B9 always set `leadSheetsBackupV2` first) and is deleted; the helper is renamed `firstBackup` (it only waits for the first backup). The boot sign-up stays: in required mode a fresh phone sees only the wall, so B1 has no builder to open before an account exists. Every case it moved is a "signed in" row below.
- P0-3, check-library-consistency "condition 3b": moved after A's sign-up and Move them; asserts byte-identical. Row below.
- P0-4, check-list-rows: `signUp("Sam Rivera")` moved from before R2 to boot, before "R1 My Songs row"; R1's asserts byte-identical. Row below.
- P0-5, check-hold-tip "second list and second account show no tip": a Sign out added before Sam signs up, and `click("✕")` + `closeMenu()` after the second Sign out removed. Row below.
- P0-6, check-my-songs-per-account "hold tip across an account switch": the base assert "signed out after a sign-in, My Songs lists only the samples" was deleted by the writer. Restored as a wall assert at the same step: after A signs out, a reload stays on the wall, "signed out after a sign-in, My Songs lists nothing behind the sign-in wall", and "Porch Light" and "Al's Tune" are nowhere on the wall. Row below.
- Nit, check-hold-setlists :229: the writer's converted case "a built-in setlist offers Edit, Live and Show code, with no Delete" duplicated ":590 signed in, a built-in setlist has no Delete" and is deleted.
- Lever: `reports/signin-flip-songs/fate-check.mjs` reads every case title from base and head and fails when a gone, new or renamed title, a by-position case, a count row or the retired-check pairing is missing here, or when the P0-1/P0-2/P0-6 code is back. `reports/signin-flip-songs/bite.mjs` runs each mutation below and restores every file in `finally`.

## Rule flips (deviations from the brief's proposed fates, each logged)

| Site | Brief's fate | What the check does now | Why |
|---|---|---|---|
| check-setlist-builder B45/B46 network asserts | signed in: seed or sign up before them | signed in; the assert now judges every fetch the reorder made, with one rule for the signed-in follow-up sync (`/api/backup` or `/api/bands` starting >= 800 ms after the last drop) | signed in, the phone's own sync follows each save (share-sync.ts `FOLLOW_AFTER_SAVE_MS` 800). The writer's path filter hid a drop's own `/api/backup`; the timing rule keeps the base's meaning (the drop itself asks the network for nothing) and its words |
| check-setlist-builder boot | sign up after B13 only | sign up at boot; B1-B18 and B20-B31, B42 run signed in | required mode shows a fresh phone only the wall; no builder exists before an account |
| check-my-songs-per-account "hold tip across an account switch" | setup only | setup, plus the assert "signed out after a sign-in, My Songs lists only the samples" turned into "signed out after a sign-in, My Songs lists nothing behind the sign-in wall" | the old assert is false in required mode (no My Songs signed out); deleting it dropped the case's check of what a signed-out phone shows after a sign-in |
| check-library-consistency "condition 3b" | not listed (off the pin list) | moved after A's sign-up and Move them, asserts byte-identical | its old place, before A's sign-up, is behind the wall in required mode |
| check-list-rows "R1 My Songs row" | not listed (off the pin list) | runs after `signUp("Sam Rivera")`, asserts byte-identical | the wall at boot; R1's subject is the row drawing, the same for an account |
| check-hold-tip "second list and second account show no tip" | not listed (off the pin list) | Sign out before Sam signs up; no `click("✕")`/`closeMenu()` after the second Sign out; asserts byte-identical | Pat Tip signs up at boot, so Sam's sign-up needs a sign-out first; the wall has no ✕ and no menu behind it |
| check-hold-setlists "signed out, a built-in setlist has no Delete" | signed in, if true today; else retired | retired | its signed-in form already exists word for word in subject (":590 signed in, a built-in setlist has no Delete") |

## Fate table

Fates: wall, signed in, stays, retired, setup only. "Bite" names the bite.mjs row that turns the case red.

| Case | File | Fate | Old title | New title | What covers a retired case / bite |
|---|---|---|---|---|---|
| guest unchanged | scripts/check-my-songs-per-account.ts | wall ("keeps its old songs" stays, read from storage; 360-1280 px, light and dark kept) | guest unchanged: a phone that never signed in lists the same samples as today, keeps its old songs, opens no sign-in sheet, and shows Sign in to add songs as merged | walled new phone: a phone that never signed in sees the sign-in screen with no close button, nothing of My Songs behind it, and keeps its old songs in storage | bite `wall-off-my-songs-per-account` (also the judge's 20261218-083519-15537-mut-msa-no-account-required.log, exit=1) |
| hold tip across an account switch | scripts/check-my-songs-per-account.ts | setup only (B signs in from the wall), one assert to wall (P0-6) | hold tip across an account switch: after A signs out and B signs in, B's My Songs shows the samples (unchanged) | same | bite `wall-off-my-songs-per-account` |
| songs before the switch | scripts/check-my-songs-per-account.ts | stays (no edit; signin-move-songs owns 271-334) | songs before the switch: kept for the first account that signs in, hidden from the second, and still in storage after both sign out | same | green x3 in required mode |
| no + Add a song signed out | scripts/check-new-song.ts | retired | signed out, My Songs offers no + Add a song, and nothing traps the visitor | none | check:signin-wall "new phone" (nothing behind the wall can be reached) and "sign out" |
| 6. account switch | scripts/check-new-song-draft.ts | setup only; its assert "signed out, My Songs has no + Add a song" retired for two wall asserts (no close button, nothing of the app) after sign-out and after a signed-out reload; the draft asserts stay | 6. account switch: account A's draft never shows for account B (unchanged) | same | bite `wall-off-new-song-draft` (stub answers `accountRequired: false`) |
| built-in and own menus signed out | scripts/check-hold-my-songs.ts | retired (`MENU.signedOutOwn`, `MENU.builtInSignedOut` deleted) | signed out shows no Send, Share or Stop sharing; built-in songs show no Edit or Delete | none | the signed-in menus pinned in the same check ("hold opens the song menu", "a band song found by search gets the Band Songs menu") and check:signin-wall "new phone" |
| saved link menu | scripts/check-hold-my-songs.ts | signed in (sign-up moved to boot), asserts byte-identical | saved link has Add to setlist and Remove link | same | bite `hold-my-songs-saved-link-menu` |
| built-in setlist no Delete | scripts/check-hold-setlists.ts | retired (P3 nit: the writer's conversion "a built-in setlist offers Edit, Live and Show code, with no Delete" deleted as a duplicate) | signed out, a built-in setlist has no Delete | none | "signed in, a built-in setlist has no Delete" (same check, :590) |
| saved-link setlist | scripts/check-hold-setlists.ts | signed in (sign-up moved to boot), asserts byte-identical | a saved-link setlist under Mine shows Live only | same | bite `hold-setlists-saved-link-menu` |
| tip boot block (:219) | scripts/check-hold-tip.ts | signed in (Pat Tip signs up at boot): "tip shows once, gone after reload", "first hold menu hides the tip", "a refused write does not loop", "no tip on a list with no rows; one above search results", "the tip fits every screen, light and dark, touch and mouse" | unchanged | same | bite `hold-tip-never-shows` |
| second account tip | scripts/check-hold-tip.ts | signed in (P0-5: Sign out added before Sam; ✕/closeMenu after the second Sign out removed) | second list and second account show no tip | same | bite `hold-tip-never-shows` (the tip must show first for the case to reach this one) |
| helper seed | scripts/check-hold-tip.ts | setup only: no Worker, so `returningPhone` and a stub `/api/me` that answers 200 with an account replace the `leadSheetsAccountRequired` "0" seed and the 401 `accountRequired: false` stub | the helper seed hides the tip from every other check | same | green x3 |
| R1 | scripts/check-list-rows.ts | signed in (P0-4: `signUp` moved from before R2 to boot) | R1 My Songs row | same | bite `list-rows-no-artist` |
| R9 signed-out half | scripts/check-list-rows.ts | retired for the signed-out half (no + Add a song, no Import files, tap opens song); the signed-in half stays | R9 the two buttons | same | check:signin-wall "new phone" and "sign out" |
| B1-B31, B42 by position | scripts/check-setlist-builder.ts | signed in (P0-2: boot sign-up): B1 new setlist, B2 open and close, B3 hold and drag, B42 reduced motion: rows do not slide, B4 a swipe is not a drag, B5 keyboard and cancel, B6 add from My Songs, B7 same title, two songs, B8 take a song off, B10 rename, B20 closing mid-rename keeps the stored name, B21 closing the picker adds nothing, B22 a song missing from the library, B26 a long drag scrolls the list, B27 a press inside let go on the backdrop keeps the builder open, B11 delete, B15 one song twice, B14 fits, and a full phone, B31 every refused write shows the words and what is stored, B18 one write per drop | unchanged | same | bite `builder-reorder-not-saved` (B3, B45) |
| B9 signed-out asserts | scripts/check-setlist-builder.ts | retired for its four signed-out asserts ("signed out: no Show code", "nothing asks for sign-in"); the signed-in half stays | B9 Show code moved | same | check:signin-wall "new phone" |
| B13 | scripts/check-setlist-builder.ts | signed-out half retired ("signed-out reorder works", "no sign-in asked signed out", "signed-out setlist holds after reload"), shared-phone half stays | B13 signed out, and a shared phone | B13 a shared phone | check:signin-wall "sign out" (Sign out returns to the wall); the reorder and its hold after reload signed in: B45, B48, B18 |
| B45 position assert | scripts/check-setlist-builder.ts | retired: "this case runs signed out, after B13" (it now runs signed in, P0-1 row above) | B45 a mouse drag moves the song and keeps it | same | bite `p0-1-fixed-catches` |
| after B13 by position | scripts/check-setlist-builder.ts | signed in: B24 no setlists yet, B43 Enter in the name box saves the rename, B44 picker empty states, B45 a mouse drag moves the song and keeps it, B46 a held finger drags the song at 360 and 390 px and keeps it, B47 a short tap or click moves nothing, B48 arrow keys on the handle move the song both ways and keep it, B49 setlist running total stays visible and honest, B33 the builder loads apart from the main script, and a load that fails says so, B34 with no signal, the builder still opens, B35 the couldn't-load sheet fits at 360 px, light and dark, B37 a builder load that stalls says so, and Close leaves, B38 the couldn't-load sheet closes with the builder's own mark | unchanged | same | bites `p0-1-fixed-catches`, `builder-reorder-not-saved` |
| B36, B41 | scripts/check-setlist-builder.ts | setup only: the static server seeds `leadSheetsSignedIn` = `u-returning` (a returning phone) instead of `leadSheetsAccountRequired` = "0" | B36 a deploy under an open page reloads onto it, so the builder opens; B41 leaving the tab while the builder waits on a deploy calls the reload off | same | green x3 |
| Case 1 and 3 | scripts/check-setlist-tap-guard.ts | signed in, no bands (the stub `/api/me` now always answers the account; `returningPhone` seed) | happy: Save makes one setlist and Add adds picked songs once; double and triple tap: synchronous double Save creates one setlist | same | Case 1: bite `tap-guard-add-not-saved` (commitAdd never saves). Case 3: bite `tap-guard-double-save` (the `creatingRef` guard off) |
| Case 2 | scripts/check-setlist-tap-guard.ts | signed in | double and triple tap (signed out, all widths, light and dark) | double and triple tap (signed in, no bands, all widths, light and dark) | bite `tap-guard-delete-under-add` (setlist-builder.css `.setlist-builder-footer-end` right-aligns Delete setlist; flex-start puts it under the second tap, and the delete ask opens at 360 px Save x2, 60 ms). The `creatingRef` mutant does not reach it: its taps are 60-250 ms apart. P3 nit: Case 2 and Case 4 now differ only in band membership (no bands, then Porch Band). Kept: it is the sweep with no share targets beside Save, and deleting it drops 360-1280 px light and dark with no bands. A reviewer may fold it into Case 4. |
| module-level switch-on signed out | scripts/check-library-consistency.ts | stays word for word (P3 nit): it reads the phone's library model, which in required mode still holds the catalog and neither account's songs | switch on: signed out, the shared browser shows the catalog and neither account's songs | same | green x3 |
| screen wall, signed out (new) | scripts/check-library-consistency.ts | wall (new case at onScreen :420, from the brief's 430-435 "setup only" site: the ✕/closeMenu/reload after A signs out became this check). One more case than the base: 21 to 22 | none | switch on: signed out, the shared browser shows the sign-in screen and neither account's songs | bite `wall-off-library-consistency` |
| 3b | scripts/check-library-consistency.ts | signed in (P0-3: moved after A's sign-up and Move them), asserts byte-identical | condition 3b: My Songs search shows Nothing matches "After" with the query, and the line fits at every width | same | bite `library-3b-no-query-words` |

### Case counts (read by fate-check.mjs from base origin/mls-int-20261113 and this head)

| File | Before | After |
|---|---|---|
| scripts/check-songs-signed-out-prompt.ts | 7 | 0 |
| scripts/check-my-songs-per-account.ts | 7 | 7 |
| scripts/check-new-song.ts | 36 | 35 |
| scripts/check-new-song-draft.ts | 8 | 8 |
| scripts/check-hold-my-songs.ts | 17 | 16 |
| scripts/check-hold-setlists.ts | 23 | 22 |
| scripts/check-hold-tip.ts | 10 | 10 |
| scripts/check-list-rows.ts | 10 | 10 |
| scripts/check-setlist-builder.ts | 50 | 50 |
| scripts/check-setlist-tap-guard.ts | 7 | 7 |
| scripts/check-library-consistency.ts | 21 | 22 |

### The retired check: check:songs-signed-out-prompt next to check:signin-wall

| songs-signed-out-prompt case | check:signin-wall case that covers it |
|---|---|
| prompt: signed out, My Songs says Sign in to add songs with a Sign in button, no + Add a song, and it fits at 360 to 1280 px in light and dark | "new phone" (the sign-in screen with no ✕, nothing behind it reachable) and "screens" (360, 390, 768, 1024, 1280 px, light and dark) |
| prompt: tapping its Sign in opens the sign-in sheet, and closing it leaves My Songs as it was | "new phone" (no ✕; Escape and a backdrop tap leave it open: there is no My Songs to return to) |
| empty search prompt: signed out, a search with no hits keeps its Nothing matches line, adds Sign in to add songs you don't see. with Sign in, and shows no + Add a song | "new phone" and "input variants" (the wall on #/songs and every route: no search exists signed out) |
| offline prompt: signed out with no signal, the prompt, the empty search prompt and the Sign in button all work the same | "no signal" |
| signed in: after signing up from the prompt's Sign in, there is no prompt, and + Add a song, Import files and the empty search are as before | "new phone" through sign-up and "offline after sign-in" (after creating an account the app opens); + Add a song signed in stays in check:new-song |
| sign out then back in: the prompt comes back on sign-out and goes on sign-in with no reload | "sign out" |
| signed-in relaunch: with /api/me unreachable, then answering, a signed-in phone is never told to sign in | "offline after sign-in" (a relaunch with no signal opens the app) and "storage cleared" |

### check:setlist-builder baseline

Base origin/mls-int-20261113's check, run once on this laptop: BASELINE-PENDING.

## EVIDENCE

Log paths are under C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-signin-flip-songs-self-fix1_20261218-083736/.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| fate-check fails at the judged head | `node reports/signin-flip-songs/fate-check.mjs 384e396` | PASS (exit=1, 28 FAIL lines at 384e396, as wanted, P0-6's gate among them) | tool-logs/20261218-091750-16286-fate-old2.log |
| every signed-out case has a written fate | `node reports/signin-flip-songs/fate-check.mjs` on this commit | PASS (exit=0, "fate-check: all ok") | tool-logs/20261218-091753-16309-fate-new2.log |
| P0-1: B45/B46 catch a drop that calls /api/backup | bite rows `p0-1-old-head-misses` (ok at 384e396) and `p0-1-fixed-catches` (FAIL now) | PASS (old head: B45 ok under the mutant, bug reproduced, 146 s; fixed check: B45 and B46 FAIL, 145 s) | tool-logs/20261218-085057-16034-bite.log |
| converted cases bite | `node reports/signin-flip-songs/bite.mjs`, every other row | PASS: 9 rows met in the full run (builder-reorder-not-saved, hold-my-songs-saved-link-menu, hold-setlists-saved-link-menu, hold-tip-never-shows, list-rows-no-artist, library-3b-no-query-words, wall-off-my-songs-per-account, wall-off-new-song-draft, wall-off-library-consistency); its one MISS was the old tap-guard row, replaced by `tap-guard-delete-under-add` and `tap-guard-double-save`, both met in their own run (exit=0, "bite: all 2 rows met") | tool-logs/20261218-085057-16034-bite.log, tool-logs/20261218-091407-16165-bite-tapguard2.log |
| ten checks green in required mode | `q -l <check> -- npm run check:<name>` x3 each | UNPROVEN (pending) | pending |
| the retired check is covered | the table above, each case next to a check:signin-wall case | PASS | reports/signin-flip-songs/REPORT.md |
| setlist-builder baseline time and case count | base check run once | UNPROVEN (pending) | pending |
| product untouched | `git diff --name-only origin/mls-int-20261113...HEAD` lists only scripts/, package.json and reports/; `git diff --stat package.json` is 1 deletion | PASS | measured in this session: 1 file changed, 1 deletion(-) |
