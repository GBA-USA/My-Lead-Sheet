# band-song-open

A tap on a song in a band setlist now opens it in the set, with Prev, Next and the song tools. The song shows in the
setlist's key on every phone. A member's notation, tempo, text size and scroll speed stay that member's alone.

Branch `cook/band-song-open`, branch point `c929d682`. Not pushed, not deployed. Merge waits for the operator's review.
Preview address: https://my-lead-sheet-preview.pages.dev (this branch is not on it).

## For the operator

1. **The 272.2 KB limit is not met, and was not met before this cook.** The main script was 273.22 KB gzipped at the
   branch point and is 273.80 KB now. That is +0.58 KB, inside the brief's other limit of +1.0 KB. `check:song-import`
   passes on both.
2. **`check:tab-retire` is red on this laptop, on the branch point too.** The same 7 cases fail with the same words on
   both. This branch did not cause it. I did not look for the cause.
3. **`check:setlist-builder` B4 comes and goes.** It allows a swiped list 250 ms to stop. Head: red, red, green. Branch
   point: green, red. In the pair run side by side, the head passed and the branch point failed. This branch does not
   touch the builder.
4. CI Deep verify on Linux and the Light gate have not run. Both happen outside this cook.

## What changed

- `src/shared-key.ts`: the seam. `shareKey` publishes, `useSharedKey` reads. It takes `from: "live"` already, so
  `live-key-lock` need not edit it.
- `src/band-play.tsx`: finds the song for an address. It reads the phone, then the server, and publishes the setlist's
  key before the first paint.
- `src/song-version.ts`: `songRights` splits "keeps settings" from "may edit the chart". A band song keeps settings and
  stays read-only.
- `src/phone-db.ts`: the server's row is kept whole. Another account's band settings are set aside when a phone changes
  hands.
- `src/band-setlist-view.tsx`: each row is one tap target. The row shows the setlist's key.

## Choices to know about

- **Gigs stay as planned.** On the gig stage only a member's own timing is read, as before. A leader's own tempo does
  not become the count-in.
- **Repeated markup.** `src/controls.tsx` is not in FILES, so `SharedKeyControls` repeats its scroll pill and caret. An
  optional readout in `TransposeStrip` would be cleaner.
- **Saved version on a band song.** It shows the lock and Original | My version. It has no Rename, Edit tempo or Delete,
  because `src/version-line.tsx` hides them on a locked song. That file is not owned.
- **After a failed read**, moving to another missing song in the same set does not ask again by itself. Try again does.
- **A full phone at account switch.** If the set-aside copy cannot be written, settings not yet synced are lost. They
  are never shown to the next account.

## Rule flips

All four files are among the six the brief allows. `check:gig-end-first-open` and `check:hold-band-songs` needed none.

| Check | Old assert | New assert |
|---|---|---|
| `check:save-on-exit` X10 | a band song never asks and keeps nothing | leaving it asks, Save keeps the key, and it reopens in that key with no question. The friend's copy keeps every old assert |
| `check:setlist-band-refs` "Live band song has no Edit or Delete" | no Song timing | Song timing is offered. Still no Edit, Delete or Send |
| `check:song-notes` "the strip is absent for a song the library no longer has" | "That song isn't on this phone." | "That song isn't in <band> any more." |
| `check:ux-gig-view` band Live with a missing song | the missing words show with a signal | the library read is blocked on a fresh load. Every old assert holds, then Try again brings the song |

## Edge-case rows

Three new rows are ready to paste in `EDGE-CASES-row.md`: EC-276, EC-277, EC-278. No other `.md` file under `cooks/`
claims those ids. The highest pasted id is EC-256.

| Row | How this cook meets it |
|---|---|
| EC-05 | `account-switch` |
| EC-26 | `server-read` asserts the cached row keeps `sharedBy`, `rev`, `canEdit` and the band name |
| EC-42 | Prev and Next here only set the address, and nothing waits on a later change. Reasoned from the code, not tested |
| EC-52 to EC-58, EC-205, EC-210 to EC-213 | `member-keeps` leaves with a change and answers the question. `check:save-on-exit` is green |
| EC-77, EC-153 | Two `states` cases raced a reply. Both are fixed, the second in this session, see below |
| EC-78 | `second-phone` uses one sync |
| EC-193 | A server answer belongs to one visit and the next read replaces it. The first `states` case covers the signal coming back |
| EC-250 | The signed-out cases name the `ACCOUNT_REQUIRED` setting |

**The race fixed in this session.** The "cannot name its account yet" case failed in two runs side by side. It cleared
the phone's account mark while an `/api/me` reply was still on its way, and that reply wrote the account back. A dump of
the page at the failure showed the real user id in the mark, so the app was right to show the song. The case now holds
`/api/me` before Songs loads. No app code changed.

## Reruns

- Green on the final source, or on `30819cd7`, two commits before it: ux-gig-view, song-notes, gig-end-first-open,
  setlist-band-refs, metronome-start, save-on-exit, guest, shared-setlists, band-mine-link, chords, band-db-truth,
  chordpro-phone, song-import, abuse-hardening, search, theme-river-chip, settle, ux-band-page, song-text-size,
  original-key-button, song-import-pdf, offline, screens, gig-songs, gig-past-dates, band-library, import-setlist,
  song-info, live-banner, band-page-setlists, join-links, session-recover, version-pill, privacy, metronome,
  ux-layout-fix, one-copy, edit-cleanup, portable, legal-audit. The app change after `30819cd7` is what a band address
  shows while the account has no name.
- Green on an earlier commit of this cook: setlist-song-length.
- Red once, then green on its one rerun: hold-band-songs, "only saved links on the phone".
- The bite proofs ran on earlier commits of this cook, before the tap target moved out of the row's text.

## Evidence

Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_band-song-open_20261229-021830/tool-logs/`. "Final runs" means
`20261229-034115-5581-final-green1.log`, `-5582-final-green2.log` and `-5583-final-green3.log`, each exit 0 with 31 `ok`
lines.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| a tap opens the song in the set | `tap-opens` | PASS | final runs |
| the setlist's key is everyone's, with no flash | `setlist-key-shown`, `key-readout`, `no-flash`, `transpose-default` | PASS | final runs |
| a member's other settings hold and stay theirs | `member-keeps`, `second-phone`, `account-switch` | PASS | final runs |
| a linked Mine entry plays the band's chart | `mine-linked-plays` | PASS | final runs |
| an own song shows its own key after the set | `leaves-clean` | PASS | final runs |
| nothing lands in My Songs, members cannot edit | `never-in-my-songs`, `member-read-only` | PASS | final runs |
| empty cache, signed out, no signal, wrong links | `server-read`, `offline-cached`, nine `states` cases | PASS | final runs |
| the two pure functions | `rights-unit`, `semitones-unit`, `seam-unit` | PASS | final runs |
| the check is red on the base | 28 cases fail by name | PASS | `20261229-022955-1772-new-base-red.log` |
| the locked return in `keepDraft` put back | `member-keeps` red | PASS | `20261229-030437-2165-bite-m1.log` |
| the server read skipped | `server-read` red | PASS | `20261229-030437-2167-bite-m2.log` |
| the member's own key read in a setlist | `setlist-key-shown` red | PASS | `20261229-031025-2334-bite-m3.log` |
| widths 360 to 1280 px, `day` and `stage` | `widths`, and 8 screenshots in `shots/` | PASS | final runs, `20261229-031618-2706-green1.log` |
| main script within +1.0 KB | 273.22 KB to 273.80 KB, +0.58 KB | PASS | `20261229-021920-1042-base-size.log`, `20261229-032333-3324-f-song-import.log` |
| main script at or under 272.2 KB | 273.80 KB, and 273.22 KB before this cook | FAIL | same two logs |
| `src/App.tsx` no longer, no line over 372 characters | 422 lines before and after, longest 351 | PASS | `20261229-031759-2782-f-metronome-start.log` |
| `check:tab-retire` | 7 cases red on head and on the branch point | FAIL, not from this branch | `20261229-033255-4955-h-tab-retire.log`, `20261229-033255-4958-base-tab-retire.log` |
| `check:setlist-builder` | B4 red and green on both, all else green | UNPROVEN on this laptop | `20261229-033838-5376-h-sb-pair1.log`, `20261229-033838-5378-base-sb-pair1.log` |
| no deploy, no push, no secret read | 261 recorded tool calls. 10 match the pattern, all my own search commands | PASS | `stream*.jsonl` in the run folder |
| CI Deep verify on Linux, Light gate | not run here | UNPROVEN | none |
