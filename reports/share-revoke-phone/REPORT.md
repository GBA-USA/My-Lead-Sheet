## HANDOFF
GOAL: A friend's song or setlist is kept as a read-only saved link that leaves the phone when the sender stops sharing.
DECIDED: Opus high (hard gate: storage). After setlists-two-sections and share-revoke-server.
REJECTED: converting or deleting existing received copies; a new stored key; a server change.
Ruled out: the Shared by me screen (cook 6); hold menus.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/send-song.tsx:62-69, :234, :348; src/setlist-code.tsx:135, :204-215, :268; src/library-lists.tsx:317-322; src/storage.ts:681-706; src/song-row.tsx:14-26.
NEEDS TERRY: none
Decisions locked (planning grill): no copying; the friend card becomes a read-only saved link that goes away on revoke; shared is read-only.
Context budget: 200K

# share-revoke-phone: REPORT

Branch `cook/share-revoke-phone`, worktree `C:\Users\order\cooks\wt-mls-share-revoke-phone`, base `origin/mls-int-20261113` (c5ecf84).
Cook head **10b325d**; fix round 1 (self-check FAIL) on top: 474a621 (cases), 100eb76 (fix), then paperwork and proof commits. Nothing pushed, nothing deployed. No wrangler, Live, main, Brian's repo or Cloudflare Access was touched.
Three sessions worked on this (s0 design, s1 code, s2 green + paperwork), handing off at the 200K context budget. Logs live in
`C:\Users\order\cooks\runs\My-Lead-Sheet_share-revoke-phone_20261210-000504\tool-logs`.

**poteto-mode:** the brief asks to load `pstack:poteto-mode`. The Skill tool refused it in every session ("cannot be used with Skill tool due to
disable-model-invocation ... reserved for explicit user invocation"). I worked the brief without it.

## What changed

| Commit | What |
|---|---|
| b84db73 | Commit 1, tests first: new `scripts/check-saved-links.ts` plus the one `check:saved-links` line in package.json. Red by name: `q: [red] exit=1`, 17 FAIL (log `20261210-001903-918-red.log`, quoted below). |
| 1b633b0 | The code (see below). |
| 1c64c9f | Two fixes to my own new check (see "Test faults found in my own new check"). |
| 3e4b3f1 | Rule flips: button label lines in check-send-song and check-setlist-code. |
| 10b325d | Prettier shape for this branch's own lines in storage.ts and setlist-builder.tsx, plus a dead `++` in the seed loop (ESLint `no-useless-assignment`). |

- **Saved link = the existing copy mark plus `link: true`** (`{ id, canSendOn, from: { name }, link: true }`), kept in `leadSheetsLibraryV2` as before.
  I read REJECTED's "a new stored key" as a new localStorage key, so none was added. There is also no server change.
  Copies kept before this change (no `link`) stay editable and are never asked about or removed ("converting or deleting existing received copies" is REJECTED).
  Band copies and own songs are never asked about either: the server reads a copy whose source has no DM with you as gone, so only friend links may be asked.
- `src/storage.ts`: `LinkMark`, `isSavedLink`, and pure `withoutSavedLinks(raw, gone)`. It removes gone link songs and setlists (own rows only, never seed ids)
  and strips the removed songs' `local/<id>` refs from every own setlist. It returns null when nothing is gone, so there is no write and the text stays byte-identical.
  `removeSavedLinks(gone)` writes once, clears per-song keys through `removeSongKeys` (factored out of `removeOwnSong`, same behavior), then calls `storageChanged()` once.
- New `src/saved-links.ts`: `LIVE_BATCH = 200` (the server cap), `linkMark`, `savedLinkIds`, `goneIn` (shape-validated, asked ids only, never an id also live),
  and `pruneSavedLinks`, which is all-or-nothing. A throw, a 500 or a bad shape in any batch removes nothing; so do no signal, signed out, and an account change before the write (`switched`).
  `requestPrune` is single-flight: a request while a prune runs joins it and asks for one rerun. `useSavedLinks(owner, route)` prunes on opening My Songs or Setlists
  ("at the next open"), on visibilitychange to visible, and on `online`. It is mounted in App.tsx with one line plus the import.
- `src/send-song.tsx` and `src/setlist-code.tsx`: the card button reads **Save link**, then **Saved**. Saving marks the song or setlist and its songs with `linkMark`.
  The send sheet reads "{name} gets a read-only link. You can stop sharing it any time." The code sheet reads "A friend who scans this gets a read-only link to the songs you tick. You can stop sharing it any time."
- `src/setlist-builder.tsx`: for a saved link (`readOnly = isSavedLink(setlist)`) the sheet has no name input, a "From X" line and a read-only note.
  Rows have no handle, no Remove and no drag, and there is no "+ Add songs". Show code (canSendOn-gated) and Delete setlist stay. Every edit path is guarded as well
  (rename, reorder, keyboard move, remove, add). If the link vanishes while the sheet is open, the sheet closes.
- `src/song-row.tsx` is unchanged: `CopyNote` already shows "From {name}". `src/library-lists.tsx` has a comment change only.
- A saved song's More menu keeps Edit and Delete disabled under "Only songs you made can be edited." That comes from the existing `madeHere` gate in App.tsx:286.

## Test faults found in my own new check (1c64c9f)

Both were in `scripts/check-saved-links.ts`, which commit 1 wrote. Neither was in an existing check.
1. "card saves a read-only link" asserted the song menu has no Edit or Delete. The app always lists them (src/controls.tsx:347-352), disabled with a note for songs you
   did not make. Re-pinned: no *enabled* Edit/Delete, and the note "Only songs you made can be edited." shows.
2. "a stopped copy code takes the setlist and its songs at the next open" failed 1 of 2 runs in s1 and 2 of 3 in s2. Per CLAUDE rule 5 I did not call it a flake; I found the cause.
   Page instrumentation (a `Storage.prototype.setItem` wrapper logging link ids and setlist copy marks, plus a log of every `/api/shares/live` request and reply) showed
   the Porch Set's own copy id was never in any `ids` request. The first library write after the reload already had no Porch Set row. The check pushed `Gig` with a
   hard-coded id 901, and `addOwnSetlist` had given Porch Set the next id after Dana Set (900), also 901. So one of the two same-id rows was dropped at the next
   `withOwnLibraryItems` write. Porch Set then left Mine in the *earlier* case, the final case's UI wait passed at once, and it read storage before the async
   song prune landed. Fix: Gig takes the next free id, with a new precondition that the Porch Set link is still stored before Terry stops it.
   The final assertion stays strict (setlist and songs gone in the same write). The instrumentation was removed. Two same-id rows cannot come from the app
   (`addOwnSetlist` picks a free id), only from the check's raw localStorage write.

## Proof runs (all through `q`; logs in the run folder's tool-logs)

| Command | Head | Result | Log |
|---|---|---|---|
| `npm run check:saved-links` (red, commit 1) | b84db73 | `q: [red] exit=1`, 17 FAIL by name | 20261210-001903-918-red.log |
| `npm run check:saved-links` green 1/2/3 | 1c64c9f | exit=0, exit=0, exit=0 | ...003518-1517-green1, ...003551-1550-green2, ...003624-1583-green3 |
| `npm run build` | 10b325d | `q: [final-build] exit=0` | 20261210-004444-617-final-build.log |
| `npm run check:saved-links` 1/2/3 | 10b325d | exit=0 ×3 (18 ok, 0 FAIL) | ...004452-648, ...004528-681, ...004601-714 final-saved-links |
| `npm run check:saved-links` with SHOTS | 10b325d | exit=0 (20 PNGs in `shots/`) | 20261210-005307-501-shots.log |
| `npm run check:send-song` | 10b325d | `q: [final-send-song] exit=0` | 20261210-004633-747-final-send-song.log |
| `npm run check:setlist-code` | 10b325d | `q: [final-setlist-code] exit=0` | 20261210-004649-778-final-setlist-code.log |
| `npm run check:setlist-builder` | 10b325d | `q: [final-setlist-builder] exit=0` (includes B32, the old Dana copy rename/reorder) | 20261210-004726-809-final-setlist-builder.log |

Red FAIL lines at b84db73 (by name): `500 seeds: only gone ids removed`, `old and new code agree when no id is gone`, `old saved shapes load and are never removed`,
`no signal removes nothing`, `a failed live call removes nothing`, `an own song is never removed`, `a double request runs one call, then one rerun`,
`an account switch mid-call removes nothing`, `signed out asks nothing`, `450 links ask in 3 calls of 200 at most` (all: "src/saved-links.ts and storage.removeSavedLinks do not load"),
`card saves a read-only link` (timed out waiting for "Save link"), `the send sheet and the code sheet say read-only link`, `received setlist has no edit control`,
`the card and the read-only setlist fit at 360 to 1280 px in light and dark`, `no signal and a failed live call keep the link`, `stopped share leaves both screens`,
`a stopped copy code takes the setlist and its songs at the next open`. `no page errors` was ok.

Green case list (each of the six green runs above): the same 17 names plus `no page errors`, all `ok`.

## Rule flips (existing checks; label lines only, owned by the brief)

| File:line | Before | After |
|---|---|---|
| scripts/check-send-song.ts:29 (comment) | A song card in the DM has "Add to My Songs" | ... has "Save link" |
| scripts/check-send-song.ts:269 | waits for a `.room` button "Add to My Songs" | ... "Save link" |
| scripts/check-send-song.ts:271 | `tap("Add to My Songs", ...)` | `tap("Save link", ...)` |
| scripts/check-send-song.ts:289 (case name) | "Add to My Songs makes a copy marked From Terry ..." | "Save link makes a copy marked From Terry ..." |
| scripts/check-send-song.ts:293 | waits for "Add to My Songs" buttons | "Save link" |
| scripts/check-send-song.ts:294 | finds the "Add to My Songs" button on Open Road's card | "Save link" |
| scripts/check-send-song.ts:295 | assert message "Add to My Songs on Open Road's card" | "Save link on Open Road's card" |
| scripts/check-setlist-code.ts:34 (comment) | with Add to My Songs, then "In your Setlists" | with Save link, then "Saved" |
| scripts/check-setlist-code.ts:361 | `app.click("Add to My Songs", ...)` | `app.click("Save link", ...)` |
| scripts/check-setlist-code.ts:364 | card text includes "In your Setlists" | card text includes "Saved" |

Why: the brief renames the card button ("Save link", then "Saved"). No assertion was loosened. check-send-song:289 still asserts `[copy.from.name, lyric, canSendOn]`, and `link: true` does not change those.

## Lint

package.json has no `lint` script, only `lint:report` (ESLint + `prettier --check` on whole changed files, always exit 0).
`q -l lintreport2 -- npm run lint:report` prints `lint: 40 errors, 12 warnings; format: 9 files differ`. All of it is base:

| File | ESLint base | ESLint head | Prettier drift lines base → head |
|---|---|---|---|
| scripts/check-saved-links.ts | new | 0e/0w | new, `prettier --check` clean |
| src/saved-links.ts | new | 0e/0w | new, `prettier --check` clean |
| scripts/check-send-song.ts | 2e/0w | 2e/0w | 276 → 276 |
| scripts/check-setlist-code.ts | 8e/0w | 8e/0w | 285 → 280 |
| src/App.tsx | 8e/5w | 8e/5w | 239 → 239 |
| src/library-lists.tsx | 1e/0w | 1e/0w | 181 → 181 |
| src/send-song.tsx | 3e/2w | 3e/2w | 75 → 75 |
| src/setlist-builder.tsx | 7e/2w | 7e/2w | 28 → 28 |
| src/setlist-code.tsx | 0e/3w | 0e/3w | 61 → 61 |
| src/storage.ts | 11e/0w | 11e/0w | 110 → 105 |
| package.json | n/a | n/a | 350 → 352 (the one brief-allowed `check:saved-links` line, written in the file's own style) |

The base column comes from linting each file's `origin/mls-int-20261113` copy through `eslint --stdin --stdin-filename` (log `...lintdelta2.log`).
The branch adds zero ESLint findings. Clearing the rest would mean whole-file reformats of files and check lines the brief limits to label flips and one package.json line.

## QUESTIONS

Fix round 1 status: Q1 is resolved (the fix brief's P1 names those four checks, so their label lines are flipped, see "Fix round 1"). Q2 is resolved (new
wording for a saved link). Q4 stays open (see the update there). Q6 is moved: the report is now in the repo at `reports/share-revoke-phone/`, with a copy
in `C:\Users\order\cooks\reports\share-revoke-phone\`.

1. **(Resolved in fix round 1.) Unowned checks red from the label flip alone (not edited in the cook).** Each was run once at 10b325d:
   - `check:search` exit=1 (log ...004946-389): 2 FAIL, both "a Add to My Songs button to tap" (check-search.ts:336, :344).
   - `check:share-revoke-friend` exit=1 (log ...005012-423): 3 FAIL. :671 and :742 time out waiting for "Lantern Hill with Add to My Songs" / "Sam Set with Add to My Songs".
     The third ("the stopped card fits ... No longer shared shows on the song card at 360 px") depends on the first: Terry's unsend of Lantern Hill (line ~676) runs only after the :671 wait.
   - `check:ux-band-page` exit=1 (log ...005056-457): 1 FAIL, :448 waits for a card button "Add to My Songs".
   - `check:chordpro-phone` exit=1 (log ...005201-491): 2 FAIL, "clicked Add to My Songs for Old Card Tune" (:1162/:1166/:1168 "In My Songs") and "clicked Add to My Songs on P16 Text Set" (:1623-1662 "In your Setlists").
   Each needs the same label flip as the Rule flips table ("Add to My Songs" → "Save link", "In My Songs"/"In your Setlists" → "Saved"). Who should own those lines?
   **Proved label-only:** untracked copies `scripts/probe-<name>.ts` got only those label strings flipped (3, 5, 4 and 11 lines, counted with `diff --strip-trailing-cr`). Run against
   head 10b325d with `node --experimental-strip-types`, all four exit 0: `q: [probe-search] exit=0`, `q: [probe-share-revoke-friend] exit=0`, `q: [probe-ux-band-page] exit=0`,
   `q: [probe-chordpro-phone] exit=0` (logs `...005616-464`, `...005640-488`, `...005657-512`, `...005748-536`). The copies were then deleted. The unowned check files were never edited.
   The brief (brief-system.md:54) says an unnamed check that goes red must not be edited and is listed here. The brief names `check:saved-links` (evidence) and `check:setlist-builder` (exit 0),
   with label flips allowed only in check-send-song and check-setlist-code.
2. `src/shared-setlists.ts:50` (unowned) still says "Your copy is under Mine, where you can change it". That is now false for a saved link, which is read-only. It needs new wording from its owner.
3. check:ux-band-page:448 adds a DM'd song to a setlist and shares it into the band. A saved link still allows that (canSendOn comes from the server, as before).
   If revoking should also stop a band re-share of a saved link, that is a server rule (out of scope: REJECTED "a server change").
4. Not covered: pruning another open tab (storage event). The prune runs per tab on open, return to the front and `online`, and `storageChanged()` tells the screens in this tab.
   **Fix round 1:** still open and not fixed. It is not specific to saved links. The `storage` listener at `src/storage.ts:504` reacts only to the old library key,
   so no `leadSheetsLibraryV2` write from another tab (a new song, a rename, a prune) re-renders this tab. The other tab's own prune runs at its next open of My Songs or Setlists.
   A fix belongs to the storage owner for every V2 write, not to this cook.
5. Visual nit: in the read-only sheet the "From Terry Bass" line sits a few px further in than the read-only note under it (`shots/read-only-setlist-360-dark.png`). The padding comes from a CSS class I did not own, so I left it.
7. **(Fix round 2.) check:guest "a guest who opened the band chat by its own link ..."** failed on CI at 826e854 and in 2 of 4 laptop runs of this
   branch, against 0 of 2 on the base here. I found no path from this branch to it (see "Fix round 2"). If CI Deep verify on the new head fails it
   again, the next step is a page-side log of socket greet versus revoke time in a scratch copy of the check, not an edit to the check. Should the
   check wait for the socket's hello before revoking? That is the check owner's call.
8. **(Fix round 2.) check:metronome-start A3/A10/A11** timed out on this laptop late in long chains at 45cf140, and also with the cross-tab listener removed
   (control run). Run alone at bf93a34 (same code) it is green: exit=0, 24 ok, 0 FAIL. G1, the CI failure, is ok in every run.
6. The HANDOFF names the paperwork folder `reports/share-revoke-phone/`, and the runner jail allows `cooks\reports`, so this report is at `C:\Users\order\cooks\reports\share-revoke-phone\` (not in the repo).

## Cook lessons, proved

- **weakened-check:** no existing check was loosened, skipped or re-timed. Only the label lines in the two owned checks changed (Rule flips table). The four unowned reds are listed in QUESTIONS, unedited.
  The two re-pins after commit 1 are in my own new check and are explained above.
  Fix round 1: the four once-unowned checks plus check-band-library are now edited because the fix brief's P1 names them. Every edit is a label string or
  an exact-text match that replaces a looser `includes`. No case was removed, skipped or re-timed (P1 rule flips table).
- **state-machine (fix round 1):** the bad transition "stop while the song page or Live is on screen, then unlock" has its own case; the prune is gated by route.
- **stale-ui (fix round 1):** Shared with me now reads the same saved-link state as Mine ("Shared with me says a saved link is read-only").
- **stale-ui:** "stopped share leaves both screens" opens the Gig builder over Setlists, sets `window.__sameScreen`, has Terry stop sharing, and requires the builder row and
  the Mine row to lose Lantern Hill, then My Songs too, with `__sameScreen` still true (no reload). One owner: `removeSavedLinks` writes once and calls `storageChanged()`.
- **hit-target:** `hitBox` asserts a 44 px box and the accessible name "Save link" on the song card (CDP touch tap) and the setlist card (mouse click), and at every width in the screens case.
- **state-machine:** "a double request runs one call, then one rerun", "an account switch mid-call removes nothing", "signed out asks nothing", "no signal removes nothing",
  "a failed live call removes nothing" (throw, 500, bad shape, second batch of 250 fails), and in the browser "no signal and a failed live call keep the link"
  (CDP offline proved by a rejecting `/api/me`, then a 500 from `/api/shares/live`).
- **data-shape:** `goneIn` validates the reply shape. "old saved shapes load and are never removed" loads a legacy JSON song with a copy, a ChordPro copy with no `link`,
  and `link: "yes"`, and none is ever removed. In the browser an old Dana copy stays editable and is never removed.

## Fix round 1 (self-check verdict FAIL: 1 P1, 2 P2, P3 nits)

Run folder: `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-share-revoke-phone-self-fix1_20261210-010720\tool-logs`. Two sessions (handoff at the context budget).
poteto-mode loaded this round from the user's slash command.

Order: cases first (474a621, red by name), then the fix (100eb76), then this paperwork, then proofs.

| Finding | Case (scripts/check-saved-links.ts unless named) | Red at 474a621 | Fix (100eb76) |
|---|---|---|---|
| P1 label flip turns 4 checks red | the four checks' own cases | red at 10b325d (cook's logs `...004946-389`, `...005012-423`, `...005056-457`, `...005201-491`, all exit=1) | label lines only in check-search, check-share-revoke-friend, check-ux-band-page, check-chordpro-phone, plus the matching negative asserts in check-band-library (see the table below) |
| P2 state-machine: a stop removes the open song page or Live on unlock | "a stop leaves the open song page and Live alone until the next open" | FAIL (the song page read "That song isn't in this library.") | `src/saved-links.ts` `useSavedLinks`: the visibilitychange/online prune runs only while My Songs or Setlists is on screen (a route ref). The stop lands at the next open of either. |
| P2 stale-ui: Shared with me says "change it" for a saved link | "Shared with me says a saved link is read-only" | FAIL | `src/shared-setlists.ts`: a saved link reads "A read-only link. It stays under Mine until {name} stops sharing it."; an older copy keeps "Your copy is under Mine, where you can change it." |
| P3 keepReceived replaceId turned an older copy into a link | "taking an update keeps an older copy editable" | FAIL | `src/send-song.tsx` `keepReceived`: an update keeps the replaced song's kind; only a new keep is a link (REJECTED "converting existing received copies") |
| P3 PRE-EXISTING sender bubble "Shared a copy of" | "the sender's line says a link went" | FAIL | `src/setlist-code.tsx:236` reads "Shared a link to {name}" |
| P3 second-phone restore untested | unit "a saved link restores on a second phone as a saved link" | ok (coverage: passes by construction, as the finding says) | none needed |
| P3 duplicate close-on-vanish effect | existing "stopped share leaves both screens" (builder open over Setlists) | n/a | `src/setlist-builder.tsx`: deleted the duplicate; the existing "vanished externally" effect closes the sheet |
| P3 check-setlist-code:364 `includes("Saved")` loose | existing case | n/a | now `lastElementChild?.textContent === "Saved"` (stricter) |
| P3 cross-tab prune | none | n/a | not fixed, QUESTIONS 4 |
| P3 PRE-EXISTING VERIFY.md dirty | none | n/a | left as the runner wrote it; never committed |

Red run at 474a621: `q: [red-fix1] exit=1`, 4 FAIL by name: "Shared with me says a saved link is read-only", "the sender's line says a link went",
"taking an update keeps an older copy editable", "a stop leaves the open song page and Live alone until the next open". Every other case ok. Log `20261210-011244-1433-red-fix1.log`.

The open-page case: Sam saves Night Train and opens `#/song/<id>`, Terry stops sharing, the case fires visibilitychange and requires the song page to stay.
Then the same for Live `#/live/<porch>/0` on Porch Set. The final case then opens My Songs and Setlists and requires both gone.
Known limit, not fixed: a back-button return to a song the prune already removed still shows the generic "That song isn't in this library."
Naming the friend there needs the phone to remember removed ids, which is a new stored key (REJECTED).

**P1 rule flips (fix round 1).** The fix brief names these checks in its P1, so this round flips their label lines. No assertion was loosened.

| File:line | Before | After |
|---|---|---|
| check-search.ts:325 | no band row button "Add to My Songs" | no band row button "Save link" (negative assert kept non-vacuous) |
| check-search.ts:336, :344 | `app.click("Add to My Songs", ...)` | `app.click("Save link", ...)` |
| check-share-revoke-friend.ts:671-672, :742-743 | waits for a card button "Add to My Songs" | ... "Save link" |
| check-share-revoke-friend.ts:689 | stopped card text lacks "Add to My Songs" | lacks "Save link" |
| check-ux-band-page.ts:210, :214 | case name, no "Add to My Songs" on the band page | "Save link" |
| check-ux-band-page.ts:448-449 | waits for, clicks "Add to My Songs" | "Save link" |
| check-chordpro-phone.ts:1158-1169 | clicks "Add to My Songs", card text `includes("In My Songs")` | clicks "Save link", card's last element reads exactly "Saved" |
| check-chordpro-phone.ts:1523-1662 | "Add to My Songs", `includes("In your Setlists")` | "Save link", last element exactly "Saved" |
| check-band-library.ts:272, :283 | no band song row has "Add to My Songs" | no band song row has "Save link" (would pass vacuously after the rename otherwise) |
| check-setlist-code.ts:364 | card text `includes("Saved")` | last element exactly "Saved" |

## Diff vs base

`git diff --stat origin/mls-int-20261113...HEAD`: package.json (1 line), scripts/check-saved-links.ts (new), scripts/check-send-song.ts, scripts/check-setlist-code.ts,
src/App.tsx, src/library-lists.tsx, src/saved-links.ts (new), src/send-song.tsx, src/setlist-builder.tsx, src/setlist-code.tsx, src/storage.ts.
Every file is in the brief's Owned files list. No other file is touched, and song-row.tsx (owned) was not needed.
Fix round 1 adds the files its findings name: src/shared-setlists.ts, scripts/check-search.ts, check-share-revoke-friend.ts, check-ux-band-page.ts,
check-chordpro-phone.ts, check-band-library.ts, and this `reports/share-revoke-phone/` folder.
Fix round 2: src/App.tsx leaves the diff (byte-identical to the base again). VERIFY.md joins it because the retry brief said to commit the runner's
judge verdict; it is the runner's file, not product code. No other file is added.

## Fix round 1 proofs (all through `q`, logs in the fix-round run folder's tool-logs)

| Command | Head | Result | Log |
|---|---|---|---|
| `npm run check:saved-links` (red) | 474a621 | `q: [red-fix1] exit=1`, 4 FAIL by name | 20261210-011244-1433-red-fix1.log |
| `npx tsc --noEmit -p .` | 654ca5b | `q: [tsc-fix1] exit=0` | 20261210-011613-214-tsc-fix1.log |
| `npm run build` | 654ca5b | `q: [build-fix1] exit=0` | 20261210-011618-243-build-fix1.log |
| `npm run check:saved-links` green 1 | 654ca5b | `q: [green-fix1-a] exit=0`, 23 ok, 0 FAIL | 20261210-011628-1699-green-fix1-a.log |
| `npm run check:saved-links` green 2 | 654ca5b | `q: [green-fix1-saved-links-b] exit=0`, 23 ok, 0 FAIL | 20261210-011715-1856-green-fix1-saved-links-b.log |
| `npm run check:search` (P1) | 654ca5b | `q: [green-fix1-search] exit=0`, 14 ok, 0 FAIL | 20261210-011753-2009-green-fix1-search.log |
| `npm run check:share-revoke-friend` (P1) | 654ca5b* | `q: [green-fix1-share-revoke-friend] exit=0`, 23 ok, 0 FAIL (the 360 px stopped-card case ok) | 20261210-011820-2129-...log |
| `npm run check:ux-band-page` (P1) | 654ca5b* | `q: [green-fix1-ux-band-page] exit=0`, 21 ok, 0 FAIL | 20261210-011842-2187-...log |
| `npm run check:chordpro-phone` (P1) | 654ca5b* | `q: [green-fix1-chordpro-phone] exit=0`, 18 ok, 0 FAIL | 20261210-011935-2224-...log |
| `npm run check:band-library` | 654ca5b* | `q: [green-fix1-band-library] exit=0`, 14 ok, 0 FAIL | 20261210-011958-2255-...log |
| `npm run check:setlist-code` | 654ca5b* | `q: [green-fix1-setlist-code] exit=0`, 11 ok, 0 FAIL | 20261210-012018-2285-...log |
| `npm run check:send-song` | 654ca5b* | `q: [green-fix1-send-song] exit=0`, 11 ok, 0 FAIL | 20261210-012055-2319-...log |
| `npm run check:setlist-builder` | 654ca5b* | `q: [green-fix1-setlist-builder] exit=0`, 50 ok, 0 FAIL | 20261210-012110-2349-...log |
| `npx tsc --noEmit -p .` after the import wrap | a2d7281 tree | `q: [tsc-fix1b] exit=0` | 20261210-011819-2104-tsc-fix1b.log |
| `npm run check:saved-links` green 3 | a2d7281 | `q: [green-fix1-c] exit=0`, 23 ok, 0 FAIL | 20261210-012341-1626-green-fix1-c.log |

\* These ran in one serial chain. From check:share-revoke-friend onward the tree also held a2d7281's format-only edits (prettier on check-saved-links.ts,
the storage import in send-song.tsx wrapped onto lines). a2d7281 changes no tokens, and tsc and green 3 ran on it.

Prettier: `npx prettier --check src/saved-links.ts src/shared-setlists.ts scripts/check-saved-links.ts` is clean at a2d7281 (`q: [prettier-fix1-after] exit=0`, log 20261210-012523-1279-prettier-fix1-after.log; it flagged check-saved-links.ts
at 654ca5b, log 20261210-011717-1879-prettier-fix1.log). Drift lines in files with base drift, 10b325d → head: send-song.tsx 75 → 63, setlist-builder.tsx 28 → 28,
setlist-code.tsx 61 → 61.

Edge on Windows: every browser run here used Edge (`CHROME` = msedge.exe) with the mute import, no path shim needed. The box gate uses Chrome on Linux.

## Fix round 2 (babysitter retry 2 of 2: Deep verify red at 826e854, CoS P2 + P3 nits)

Run folder: `C:\Users\order\cooks\runs\My-Lead-Sheet_share-revoke-phone_20261210-014700\tool-logs`. One session. poteto-mode: the Skill tool refused it again
("disable-model-invocation"); worked the brief without it. Every browser run used Edge on Windows with the mute import; CI uses Chrome on Linux.
Order: VERIFY.md committed first (8d82eca, the judge verdict the runner left uncommitted), then cases (47b003b, red by name), then the fix (a8bee85),
then the cross-tab case (4d44842, red), then its fix, then this paperwork, then proofs.

CI Deep verify run 48487787032 (logs fetched read-only with `gh run download`, nothing rerun or pushed):

| CI red | Cause (from the shard log) | Ours? | Fix |
|---|---|---|---|
| check:metronome-start G1 | "src/App.tsx has 462 lines, the base c5ecf84 has 460": the hook import and call | yes | `useSavedLinks` is called by `SongList` and `SetlistList` (library-lists.tsx), the two screens it guards. `git diff origin/mls-int-20261113 -- src/App.tsx` is empty. |
| check:theme-river-chip C4 | "the 5 facts callers are the base's lines: 6": the read-only builder row repeated `<SongRowText song={song} facts />` | yes | setlist-builder.tsx: the read-only row and the edit row share one `text` span, so setlist-builder has the base's two facts callers |
| check:guest | "a guest who opened the band chat by its own link ..." timed out: the alert read the generic "This pass has ended." before the band's reason | no | none. Our code never runs there (no saved links, not My Songs or Setlists). One rerun at 8d82eca: `q: [rerun-guest-8d82eca] exit=0`, that case ok (log 20261210-014854-188-...). int is green on CI. |
| check:lyric-edit L1 | "a 30 px vertical swipe did not scroll the sheet ... page heard the first move 119 ms after the start": a driver timing case | no | none. One rerun at 8d82eca: `q: [rerun-lyric-edit-8d82eca] exit=0`, 26 ok, L1 ok (log 20261210-015241-311-...). Its later second site may have built with a8bee85's saved-links.ts, which lyric-edit never reaches. |

Per CLAUDE.md rule 5, guest and lyric-edit are called flakes only after the one rerun that tells them apart; CI on the new head is the real gate.

| Finding | Case (scripts/check-saved-links.ts) | Red | Fix |
|---|---|---|---|
| P2 state-machine: route checked only at prune start; a slow reply removes the open song | unit "a reply after leaving My Songs and Setlists removes nothing" (route moves inside `ask`, 250 links so 2 calls: stops after call 1); screen "a slow live reply after leaving My Songs removes nothing" (holds the `/api/shares/live` reply in the page, opens Night Train's page, releases) | both FAIL by name at 47b003b: `q: [red-saved-links-47b003b] exit=1`, every other case ok (log 20261210-015222-266-...) | a8bee85 `src/saved-links.ts`: `PruneDeps.route` (default `shownRoute`, the address read as App reads it: `parseHash(screenHash(location.hash)).name`, null with no page). Account and route are re-checked after every await and right before `removeSavedLinks`; off My Songs and Setlists the outcome is `away`, nothing is written, the stop is asked again at the next open. `requestPrune` reruns with the newest request's deps. The hook's account getter reads null once its list closes, so a call a closed list started writes nothing either. |
| P3 :105 doc comment overclaimed | n/a | n/a | rewritten for what the code now does (a8bee85) |
| P3 PRE-EXISTING storage.ts:504 cross-tab | screen "a library write in another tab shows here with no reload" (writes the V2 key, fires `storage`, adds then removes a song) | FAIL at 4d44842 (see proofs) | `src/storage.ts` listener: another tab's `leadSheetsLibraryV2` write calls `storageChanged()`. A re-read writes back only a normalized change, so tabs cannot echo forever. |
| P3 back-button to a removed song shows the generic text | none | n/a | not fixed: naming the friend there needs the phone to remember removed ids, a new stored key, which the brief REJECTED |
| P3 PRE-EXISTING VERIFY.md dirty | none | n/a | committed as the retry brief asked (8d82eca) |

### Fix round 2 proofs (all through `q`, logs in this round's tool-logs)

| Command | Head | Result | Log |
|---|---|---|---|
| `npm run check:guest` (CI rerun) | 8d82eca | `q: [rerun-guest-8d82eca] exit=0`, 0 FAIL | 20261210-014854-188-rerun-guest-8d82eca.log |
| `npm run check:lyric-edit` (CI rerun) | 8d82eca | `q: [rerun-lyric-edit-8d82eca] exit=0`, 26 ok, 0 FAIL | 20261210-015241-311-rerun-lyric-edit-8d82eca.log |
| `npm run check:saved-links` (red) | 47b003b | `q: [red-saved-links-47b003b] exit=1`, 23 ok, 2 FAIL: the two P2 cases | 20261210-015222-266-red-saved-links-47b003b.log |
| `npx tsc --noEmit -p .` | a8bee85 tree | `q: [tsc-fix2] exit=0` | 20261210-015530-375-tsc-fix2.log |
| `npm run check:saved-links` | 4d44842 | `q: [saved-links-4d44842] exit=1`, 25 ok (both P2 cases ok), 1 FAIL: the cross-tab case, red as its step needs | 20261210-015551-1601-saved-links-4d44842.log |
| `npm run check:theme-river-chip` | 4d44842 | `q: [theme-river-chip-4d44842] exit=0`, "ok C4 the 5 facts callers are the base's lines: 5" | 20261210-015639-1659-theme-river-chip-4d44842.log |
| `npm run check:metronome-start` | 4d44842 | "ok G1 guard: src/App.tsx has no more lines than on the base commit" (exit in the final table) | ...metronome-start-4d44842.log |
| `npx tsc --noEmit -p .` | 4c55622 | `q: [tsc-fix2b] exit=0` | 20261210-015716-1725-tsc-fix2b.log |
| `npx eslint` saved-links.ts, check-saved-links.ts, library-lists.tsx, setlist-builder.tsx, storage.ts | 4c55622 | 0 findings in the two new files; library-lists 1e, setlist-builder 7e/2w, storage 11e, the same as the base (Lint table) | 20261210-015730-1758-eslint-fix2.log |
| `npx prettier --check src/saved-links.ts scripts/check-saved-links.ts` | 4c55622 | `q: [prettier-fix2] exit=0` | 20261210-015735-1789-prettier-fix2.log |

Final proofs at the paperwork commit 45cf140 (one serial chain, `q` exit lines quoted; logs `20261210-0159..`-`0219..-final-*-45cf140.log`):

| Command | Result |
|---|---|
| `npm run build` | `q: [final-build-45cf140] exit=0` |
| `npm run check:saved-links` run 1 | `q: [final-saved-links-a-45cf140] exit=0`, 26 ok, 0 FAIL |
| `npm run check:saved-links` run 2 | `q: [final-saved-links-b-45cf140] exit=0`, 26 ok, 0 FAIL |
| `npm run check:saved-links` run 3 | `q: [final-saved-links-c-45cf140] exit=0`, 26 ok, 0 FAIL |
| `npm run check:send-song` | `q: [final-send-song-45cf140] exit=0`, 11 ok, 0 FAIL |
| `npm run check:setlist-code` | `q: [final-setlist-code-45cf140] exit=0`, 11 ok, 0 FAIL |
| `npm run check:setlist-builder` | `q: [final-setlist-builder-45cf140] exit=0`, 50 ok, 0 FAIL |
| `npm run check:theme-river-chip` | `q: [final-theme-river-chip-45cf140] exit=0`, 137 ok, 0 FAIL (C4 reads 5) |
| `npm run check:lyric-edit` | `q: [final-lyric-edit-45cf140] exit=0`, 26 ok, 0 FAIL |
| `npm run check:metronome-start` | `q: [final-metronome-start-45cf140] exit=1`: G1 ok; A3, A10, A11 FAIL (timeouts waiting for a reload or a count-in) |
| same, rerun | `q: [rerun-metronome-start-45cf140] exit=1`: G1, A10, A11 ok; A3 FAIL ("timed out waiting for the count-in sent") |
| same, control: storage.ts set back to 4d44842 (no cross-tab listener), rest of the tree 45cf140 | `q: [control-metronome-start-storage-at-4d44842] exit=1`: A3 and A11 FAIL the same way (log 20261210-022628-152-...). The tree was restored with `git checkout -- src/storage.ts`. |
| same, alone at bf93a34 (same src and scripts as 45cf140, reports only after it) | `q: [solo-metronome-start-bf93a34] exit=0`, 24 ok, 0 FAIL: G1, A3, A10, A11 ok (log 20261210-025039-1681-...) |
| `npm run check:guest` | `q: [final-guest-45cf140] exit=1`, 32 ok, 2 FAIL: the CI case ("taken to Messages with the band's words") and "posts in Band chat after the pass ... was revoked" |
| same, rerun | `q: [rerun-guest-45cf140] exit=1`, 33 ok, 1 FAIL: the CI case only (log 20261210-023124-1700-...) |
| control: base c5ecf84 in a temp scratch worktree | `q: [control-guest-base-c5ecf84] exit=0`, 34 ok (log 20261210-023728-241-...) |
| control: base again, then 45cf140 again, back to back | `q: [control-guest-base-c5ecf84-b] exit=0`, 34 ok; `q: [rerun-guest-45cf140-b] exit=0`, 34 ok, the CI case ok (logs 20261210-024213-410-..., 20261210-024601-450-...) |

**check:guest "taken to Messages with the band's words".** Tally on this branch: ok at 8d82eca and at 45cf140 (run b); FAIL on CI at 826e854 and twice at
45cf140 (both late in long serial chains). Base: ok 2 of 2 here, green on CI. The case navigates straight to `#/messages`, where no saved-links code runs
(no list mounted), and this branch changes no Worker, chat or socket code. When it fails the phone shows the generic "This pass has ended.", which
`src/chat.tsx:199-203` gives when the chat socket was not yet greeted at revoke time: a refused reconnect falls back to `read()` and the generic `guest`
reason. The check revokes as soon as Mike's post shows, and that post comes over HTTP (`fetchNew`), not the socket, so revoke can beat the socket's
hello. That is my reading, not proven; see QUESTIONS 7. The check file is unowned and unedited.

**metronome-start and guest on this laptop.** G1, the guard CI failed on, is ok in every run. A3, A10 and A11 time out waiting for a page reload or a
websocket count-in after a 900 ms hold, in gig code this branch does not touch. The control run proves the cross-tab listener (the only product change
after the green 4d44842 run) is not the cause: without it, A3 and A11 fail the same way. Each `openSite` phone is its own Edge with its own profile and
port, so a `storage` event cannot reach it anyway. The laptop ran these under load (two Edge phones plus a Worker); at 4d44842 the same check was green
(`q: [metronome-start-4d44842] exit=0`, 24 ok). CI Deep verify on Linux is the gate for both; neither check file was edited.

**Rule flips this round:** none. No existing check file was edited; check-saved-links.ts (mine) gained three cases and two type lines, and no
case written before was changed.

## Fix round 3 (self-check fix pass 1 of 1 after fix round 2: judge FAIL, one P2 data-shape, P3 nits at 74652ad)

Goal: a song kept as a saved link stays a saved link when the player takes the sender's update, so the sender's stop still removes it, and a
check proves it.

**P2, src/send-song.tsx:80 (data-shape).** The product was already right. `keepReceived` makes the taken update a link when the replaced song
is one (`replaced ? isSavedLink(replaced) : true`). No case reached that branch: "taking an update keeps an older copy editable" covers only an
older plain copy, so the judge's mutation `isSavedLink(replaced) && false` passed all 26 cases. The fix is test-only. New case in
check-saved-links.ts, right after the older-copy case: **"taking an update to a saved link keeps it a link, so a stop still removes it"**.
Sam saves Mill Road with Save link, Terry sends an update (`updateOf` the first share), Sam taps "Take Terry Bass's" (44 px box and accessible
name asserted). The case requires the stored mark `{ id: update, canSendOn: true, from: { name: "Terry Bass" }, link: true }`. Then Terry stops
the update, and the case requires Mill Road gone from storage and from the My Songs rows at the next My Songs open. The last step tests what
the mark is for (the stop removes it), not only the stored shape. It does not fail at 74652ad, because the head behaves. Fail-before is by the
judge's mutation on this tree (proof table below).

**P3 nits.**
- check-setlist-code.ts:364 until() label: now "the card to read Saved", matching the assert it waits for. Label only; the condition is unchanged.
- requestPrune has no timeout (src/saved-links.ts:105-121): not changed. A fetch with no reply ends when the browser gives up on it, and then
  `running` clears and the next open prunes. Adding an app timeout would race the held-reply case ("a slow live reply after leaving My Songs
  removes nothing") and add a knob that no other fetch in `api()` has. Inferred, not run. The same QUESTIONS stance as fix round 2: CI is the gate.
- Width loop stops at 1280 px: the brief names 360 to 1280. Unchanged.
- check-band-library.ts:272/:283 label flip: the judge rules it a kept negative assert, not a loosening. Unchanged.
- Back to an already-removed song shows the generic text: the known limit from fix round 1 (EC-121). Unchanged.
- VERIFY.md tracked and dirty: pre-existing. Left uncommitted, as in every earlier round.

**Rule flips this round:** one label string in check-setlist-code.ts (above). No assert, timing or case changed in any existing check.
check-saved-links.ts (mine) gained one case. No product file changed.

**Paperwork:** FIX-PROOF.txt now names this pass (CLASS=data-shape). EDGE-CASES-row.md has EC-123 (EC-121 and EC-122 are the earlier rounds;
the pending row files hold no id past EC-122).

### Fix round 3 proofs (all through `q`, logs in `C:\Users\order\cooks\runs\My-Lead-Sheet_mlsb-ux-share-revoke-phone-self-fix1_20261210-031757\tool-logs`)

Edge on this laptop (`CHROME` = msedge.exe, `NODE_OPTIONS` the mute import only), run one at a time at 752261a.

| Run | q line | Result |
|---|---|---|
| check:saved-links at 752261a | `q: [green-saved-links-752261a] exit=0` (20261210-032008-1320-...) | 27 ok, 0 FAIL; the new case ok |
| same, judge's mutation `isSavedLink(replaced) && false` in src/send-song.tsx:80 | `q: [mut-take-link-752261a] exit=1` (20261210-032055-357-...) | 1 failed: "taking an update to a saved link keeps it a link, so a stop still removes it: the taken update stays a saved link", diff `- link: true`; every other case ok. File restored from a temp copy, `git status --short src/` empty after |
| check:setlist-code at 752261a (label edit) | `q: [setlist-code-752261a] exit=0` (20261210-032144-1517-...) | passed, 0 FAIL |

The judge's mutation ran green at 74652ad (`q: [judge-mut-take-link] exit=0`, 26 ok), so the new case is the one that turns it red.
Not run: the full `npm run verify` (runner rule; CI Deep verify on Linux is the gate) and check:send-song (no file it covers changed).

## Fix round 4 (laptop check FAIL at 570505f: one P1 state-machine, two GUARD lines)

Goal: two open tabs on different builds settle after one write each. They no longer trade full-library writes forever.

**Root cause.** Fix round 2 made the `storage` listener call `storageChanged()` on every `leadSheetsLibraryV2` write from another tab. Every
`useStored(loadLibrary)` screen re-reads, and `loadLibrary` wrote back its own build's normalization (seed merge, seed prints, ChordPro
normalize) whenever it differed from the stored text. Two builds that normalize differently each saw the other's write as "not normalized" and
rewrote it. Fix round 2's claim that "a re-read writes back only a normalized change, so tabs cannot echo forever" holds only for one build. It was
wrong for two.

**Fix (fc8ba66, src/storage.ts).** The listener is the one owner of `otherTabWrote`, the library text another tab wrote last. `loadLibrary` shows
that text through this build's normalization but never writes it back. The write condition is now
`(v2 !== null && v2 !== otherTabWrote) || raw === null`. An empty phone still gets the seed (`raw === null`). This tab's own saves write new text,
so the next load acts as before. For the stored text this is the base behavior, since at c5ecf84 a library write from another tab caused no rewrite
here either. The difference is that the screen now shows the other tab's write.

**Case first (scripts/check-saved-links.ts).** "a tab on another build that rewrites the library gets no write back, so the two tabs settle".
On My Songs, a simulated tab on another build writes the library in a form this build would rewrite (the same JSON, indented) and fires a
`storage` event. Each time this tab writes `leadSheetsLibraryV2` with anything else, the other tab answers with its form again, up to 20 times. After
1.5 s the case requires `{ echoes: 0, kept: true }`, meaning no write back and the other tab's text still stored, and My Songs still lists songs.

| Exact failing item | Answer |
|---|---|
| GUARD tests: the cross-tab listener has one happy-path case and no failure case; the echo is untested | FIXED in fc8ba66. The case above is the failure case. Red at 570505f (`echoes: 20, kept: false`), green ×3 at fc8ba66. The happy-path case "a library write in another tab shows here with no reload" stays ok in all three runs. |
| GUARD runtime: two tabs on different builds rewrite leadSheetsLibraryV2 to each other with no end | FIXED in fc8ba66. The verifier's probe `probe-two-tabs.mjs <repo> diff` gives `LOOP: writes=201 rounds=100` at 570505f and `settled: writes=2 rounds=1` at fc8ba66, the same count as base c5ecf84. `same` gives `settled: writes=1`. |
| P1 state-machine, src/storage.ts:507 | FIXED in fc8ba66 (the listener and `loadLibrary`). Proven by check:saved-links (the case above) and the probe. |

**Make it impossible.** Structure, level 1: one owner. Only the `storage` listener sets `otherTabWrote`, and the one write-back in `loadLibrary`
reads it, so a re-read caused by another tab has no path that writes. The check case encodes the rule and fails at the failed head
(FIX-PROOF.txt, CLASS=state-machine). Not done: a lint or type for "a read never writes". `loadLibrary` must still write the seed on an empty phone,
and that would take a wider refactor outside this round.

**Not changed.** No existing case or assert was edited. The P3 nits from this verify (requestPrune has no timeout, the width loop stops at 1280,
the generic text on a back-button return, a band copy of a saved link, VERIFY.md tracked) are unchanged, with the same stance as fix round 3.
Prettier: the new case is clean. `npx prettier --check` flags only check-saved-links.ts:1007, from fix round 3. src/storage.ts is already flagged at
570505f, so it was not reformatted here.

### Fix round 4 proofs (all through `q`, logs in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-share-revoke-phone-fix_20261210-040110\tool-logs`)

| Run | Tree | q line | Result |
|---|---|---|---|
| check:saved-links (red) | 570505f + new case only | `q: [red-echo-570505f] exit=1` (20261210-040231-873-...) | 1 failed: the new case, `+ echoes: 20, kept: false`; every other case ok |
| probe-two-tabs diff (red) | 570505f | `q: [probe-diff-570505f] exit=1` (20261210-040340-1321-...) | `LOOP: writes=201 rounds=100` |
| probe-two-tabs diff | fix | `q: [probe-diff-fix] exit=0` (20261210-040405-964-...) | `settled: writes=2 rounds=1` |
| probe-two-tabs same | fix | `q: [probe-same-fix] exit=0` (20261210-040406-985-...) | `settled: writes=1 rounds=1` |
| npm run build | fix | `q: [build-fix] exit=0` (20261210-040407-1006-...) | built |
| check:saved-links green 1/2/3 | fix (= fc8ba66) | `q: [green-echo-1] exit=0`, `q: [green-echo-2] exit=0`, `q: [green-echo-3] exit=0` (20261210-040429-1958, -041446-1998, -041538-2030) | 28 ok, 0 FAIL each; the new case ok |

Run 1's `q` summary was piped into `head`, which closed early, so `q` printed `echo: write error` after its exit line and the shell loop stalled
before run 2. I stopped that loop (my own task) and ran runs 2 and 3 separately. Run 1's log is complete (28 ok, 0 FAIL).
Not run, per the runner rule: the full `npm run verify`. No other check covers a changed line. The probe is the verifier's file in
`wt-verify-pr209`, which I ran read-only against this worktree.

## Evidence (proofs: check:saved-links, 3 green runs at 10b325d plus 3 at 1c64c9f; fix round 1: 3 at 654ca5b/a2d7281; fix round 2: 3 at 45cf140; fix round 3: 1 at 752261a plus a mutation run; fix round 4: 3 at fc8ba66)

| Objective | One proof | Result |
|---|---|---|
| link, not copy | "card saves a read-only link" | ok ×6 (red at b84db73) |
| revoke removes | "stopped share leaves both screens" | ok ×6 (red at b84db73) |
| safe prune | "500 seeds: only gone ids removed" | ok ×6 (600 seeds; red at b84db73) |
| read-only setlist | "received setlist has no edit control" | ok ×6 (red at b84db73) |
| fix1: open page kept | "a stop leaves the open song page and Live alone until the next open" | ok ×3 (green-fix1-a, -b, -c; red at 474a621) |
| fix1: Shared with me wording | "Shared with me says a saved link is read-only" | ok ×3 (red at 474a621) |
| fix1: update keeps a copy | "taking an update keeps an older copy editable" | ok ×3 (red at 474a621) |
| fix1: sender line | "the sender's line says a link went" | ok ×3 (red at 474a621) |
| fix1: P1 checks green | check:search, check:share-revoke-friend, check:ux-band-page, check:chordpro-phone, check:band-library | exit=0 each, 0 FAIL (red at 10b325d) |
| fix2: slow reply keeps the open song | "a slow live reply after leaving My Songs removes nothing" + unit "a reply after leaving My Songs and Setlists removes nothing" | ok ×3 at 45cf140, plus ok at 4d44842 (red at 47b003b) |
| fix2: another tab's write shows | "a library write in another tab shows here with no reload" | ok ×3 at 45cf140 (red at 4d44842) |
| fix2: CI guards | check:metronome-start G1, check:theme-river-chip C4 | G1 ok in all 4 laptop runs; C4 "5" ok, check:theme-river-chip exit=0 at 4d44842 and 45cf140 (red on CI at 826e854) |
| link, not copy / revoke removes / safe prune / read-only setlist (fix2 head) | the four brief proofs above | ok ×3 at 45cf140 (final-saved-links-a/-b/-c) |
| fix3: Take keeps a saved link | "taking an update to a saved link keeps it a link, so a stop still removes it" | ok at 752261a (green-saved-links-752261a, 27 ok); red under the judge's mutation (mut-take-link-752261a exit=1) |
| fix4: tabs on two builds settle | "a tab on another build that rewrites the library gets no write back, so the two tabs settle" + probe-two-tabs diff | ok ×3 at fc8ba66 (green-echo-1/-2/-3, 28 ok); red at 570505f (`echoes: 20`); probe `settled: writes=2` (LOOP at 570505f) |
