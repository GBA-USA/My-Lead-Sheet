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

## Evidence (proofs: check:saved-links, 3 green runs at 10b325d plus 3 at 1c64c9f; fix round 1: 3 green runs at 654ca5b/a2d7281)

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
