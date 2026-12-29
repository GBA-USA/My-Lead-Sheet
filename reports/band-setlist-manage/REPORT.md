# band-setlist-manage

Whoever may edit a band setlist now adds, removes, reorders and renames its songs on the setlist screen, and sets each
song's key for the whole band. Each change saves at once. Live stays on screen. The open setlist has its own address,
and its Back button is gone.

Branch `cook/band-setlist-manage`, branch point `710aa8eb`. Not pushed, not deployed. Merge waits for the operator's review.
Preview address: https://my-lead-sheet-preview.pages.dev (this branch is not on it).

## For the operator

1. **Three checks outside this cook's files are red because of this branch.** They need a re-pin before merge. See
   REPIN-NEEDED at the end. None of them was edited.
2. **One behaviour change to accept or refuse.** Opening a band setlist from Shared with me while its session is live now
   takes a player on the lineup into that session. The band page always did this. The setlist is now on a band address,
   and `bandOnScreen` in `src/gig-live.tsx` (a Live file, not ours) acts on any band address.
3. **The 272.2 KB limit is not met, and was not met before this cook.** The main script was 273.83 KB gzipped at the
   branch point and is 274.17 KB now. That is +0.34 KB, inside the +1.0 KB limit.
4. **The Blood check of Dec 26 PLAN 6.3 has not run.** Its toolchain is not on this laptop. The merge waits for it unless
   Terry waives it.
5. `check:live-choice` `solo-no-request` is red on the branch point too, with the same words. I did not look for the cause.
6. CI Deep verify on Linux and the Light gate have not run. This branch has not been combined with `302a01ab`.

## What changed

- `src/band-setlist-saver.ts` (new): the saver as a pure reducer. A 409 whose current row equals what this phone sent
  counts as saved, so a lost reply never reads as a conflict.
- `src/shared-setlists.ts`: sends the saves, outside React, so a save finishes after the screen closes.
- `src/band-setlist-view.tsx`: Edit is a switch. It turns on the name field, handles, key steppers, Remove and + Add songs.
- `src/band-song-picker.tsx` (new): + Add songs, from the band or from My Songs.
- `src/route.ts`, `src/band-page.tsx`, `src/band-setlists.tsx`: the address `#/band/<bandId>?s=setlists&set=<setlistId>`.
- `src/band-assign.tsx`: Create new asks for a name and makes the band's setlist. Nothing goes into Mine.
- `src/library-lists.tsx`: a band row in Shared with me, and Edit on a linked Mine entry, go to that address.
- `src/setlist-code.tsx`: Back on the shown code is now Hide code. `src/band-library.tsx`: `SetlistEditor` is gone.

## Found and fixed on the way

- Another phone's rename could be overwritten by a name typed before it came in. The field now refuses and shows the latest.
- A row that arrived while a save was out was dropped. It is offered again once the save is done.
- A save did not reach a linked Mine entry until the next library read.
- The band's Live banner showed over every open setlist. It now shows only for the open setlist's own session.
- `check:band-assign` A21 used "+ Add setlist" before `/api/bands/open` had answered. With that one read delayed, A21 fails on
  the branch point with the same words, and passes here with a wait for the button. The app code for it did not change.

## Choices to know about

- There is no queue. One save is out at a time, and the changes made meanwhile go in one save after it.
- An unsent change is held in memory. It survives leaving the screen, not a reload.
- Create new keeps its name fixed after a lost reply, because the server answers a repeat with the first name sent.
- `parseTags` in `src/band-library-model.ts` has no caller left (EC-156). That file is not in FILES.
- `SharedOpenNote` in `src/library-lists.tsx` still has a Back. Only a friend's setlist reaches it.
- The comments in `src/live-banner.tsx` about Shared with me having no band page are out of date. That file is not ours.

## Rule flips

All are in the twelve re-pins, except `check:join-links`, which the Light gate list names. The other four of the twelve
(`routes`, `e2e-walks`, `list-rows`, `setlist-song-length`) and `phone-layout` needed no change.

In every row below, "tap Back" became the phone's Back, and "tap Save" became Enter in the name field with "Saved" in the bar.

| Check | Old assert | New assert |
|---|---|---|
| `band-page-setlists` | Live and Back are shown | Live is shown, and no Back |
| `band-page-setlists`, Shared with me | "Saved Porch Renamed.", then Back returns to Shared with me | "Saved", the hash is the setlist's address, then the phone's Back returns there |
| `band-page-setlists` R7 | the refusal words, the other phone's name as the heading, then Edit and Save work | the refusal words, that name in the field, then the next name saves |
| `band-page-setlists` R8 | after a lost answer, Try again is refused and shows the landed name | Try again reads "Saved", no conflict words, and the server's rev does not move |
| `band-page-setlists` R9 | Save never overwrites the other phone | Enter, or Try again, never overwrites it |
| `band-page-setlists` G3 | the load note has Back | the load note has no Back, and the phone's Back leaves it |
| `shared-setlists` | Live and Back are offered. The hash stays `#/setlists` | Live is offered, no Back. The hash is the setlist's address. Focus still returns to the row |
| `setlist-code`, `ux-band-page` | tap Back | no Back button, then the phone's Back |
| `join-links` | tap Back | the phone's Back |
| `band-library` | Save, "changed it first" as an alert, the latest name as the heading. Move down, Save, "Saved Sunday Worship" | Enter, the same words in the bar, the latest name in the field. ArrowDown on the handle, "Saved" |
| `tab-retire` | the offline words after a hung save. 2 edits sent in all | "No signal. Not saved yet." with Try again. 3 sent: the hung one, the same again, then the later change |
| `tab-retire` | the save's follow-up read fails, and the saved name stays | the screen sends no follow-up read. The read on coming back into view fails, and the saved name stays |
| `tab-retire`, late answer | the newer rev shows in the view at once | the newer rev shows once the late answer is in |
| `band-assign` A4 | one Save for the name, the added song and the order | one save each, all three on the server, and Mine follows |
| `band-assign` A6 | the builder opens, and Save adds "Friday set" to the band and to Mine | a name field opens, and Create opens the band's setlist with Edit on. Nothing new in Mine |
| `band-assign` A17 | the builder's code on its way, or blocked, says so | Create new works with the builder's code blocked |
| `band-assign` A21 | focus "+ Add setlist" at once | wait for "+ Add setlist", then focus it |
| `band-assign` A24 | Mine holds the new row, marked "adding", while the add is out | nothing in Mine, the button is off, one request |
| `band-assign` A25 and the open view | Edit shows as a button after the row menu's Edit | Done shows, because the setlist opens with Edit on |
| `band-assign` UI | stocks 26 setlists in Mine | stocks 27, since Create new no longer adds one |
| `band-assign` A28 | none | new case: an address for a setlist that is not here, with and with no signal |

## Edge-case rows

Three new rows are ready to paste in `EDGE-CASES-row.md`: EC-280, EC-281, EC-282. EC-279 is claimed by `band-play-fix`.

| Row | How this cook meets it |
|---|---|
| EC-04 | `no-signal`, `lost-reply`. An unsent change does not survive a reload, by the "no queue" rule |
| EC-26 | `tags-kept` |
| EC-42 | `key-step`. Each step counts from the newest key asked for, not from the last one saved |
| EC-50, EC-61, EC-254 | `reorder-drag` holds and drags through CDP touch |
| EC-77, EC-153 | the new check waits on the app's own words, and A21 now does |
| EC-132 | `add-my-song` after a lost reply adds the song once |
| EC-137, EC-140 to EC-142, EC-169 | `no-answer` |
| EC-154 | `mine-edit-lands-here`, `create-new` |
| EC-156 | met in `src/band-library.tsx`. `parseTags` is left, see above |
| EC-161 | `address` and `address-unit`, `check:band-assign` A28 |
| EC-205, EC-210 to EC-213 | the plan gives these to cook 3. `check:band-song-open` is green |
| EC-250 | `signed-out` names `ACCOUNT_REQUIRED`, on and off |
| EC-255 | the Remove question is cook 2's and did not change |
| EC-256 | four `words` cases |

## Reruns

- Green at the final source (`335f6f88`, the last commit that touches `src/`): a11y-basics, band-db-truth, band-library,
  band-page-setlists, band-song-open, chordpro-phone, chords, e2e-walks, gig-past-dates, gig-songs, hold-setlists,
  import-setlist, join-links, legal-audit, list-rows, live-scroll-sync, live-session-menu, nav-bands-tree, nav-hamburger,
  offline, one-copy, phone-layout, portable, routes, saved-links, screens, setlist-builder, setlist-code,
  setlist-song-length, settle, shared-setlists, song-import, song-import-pdf, tab-retire, theme-river-chip, ux-band-page,
  ux-collapse-everywhere, ux-gig-view, ux-layout-fix, ux-plan-gig-route, ux-theme-sweep.
- Red in the pool, green on the one rerun: band-library, phone-layout, import-setlist ("a Plan a gig button to tap", a
  wording the branch point fails with too), and live-choice `slow-end`. I did not find a cause for these. Load is a guess.
- one-copy was red only in the scratch tree, on `worker/.wrangler/tmp` files other checks were writing there. It is green here.
- band-assign: A21 was red in 3 of 4 earlier runs here. With the fix at `d659e8a7`, all 33 cases pass
  (`new/20261229-090517-2950-f-band-assign.log`), and they pass with the read delayed.

## Evidence

`old/` is `C:/Users/order/cooks/runs/My-Lead-Sheet_band-setlist-manage_20261229-063409/tool-logs/`. `new/` is the same path
with `20261229-085806`. "Three greens" means `old/20261229-080304-1473-h3-band-setlist-manage.log`,
`old/20261229-081518-2943-green2.log` and `new/20261229-085819-2041-s4-band-setlist-manage.log`, each with 33 `ok` lines and
no FAIL, all at the final source.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| every change saves in place | `reorder-drag`, `reorder-keys`, `remove`, `rename`, `add-band-song`, `add-my-song`, `create-new` | PASS | three greens |
| a song's key is the whole band's | `key-step`, `key-all-members`, `key-member-readonly` | PASS | three greens |
| no Tags field, stored tags kept | `no-tags`, `tags-kept` | PASS | three greens |
| Live never leaves, members read only | `live-stays`, `member-read-only` | PASS | three greens |
| saves survive loss and a second editor | saver units, 500 walks (seed 20261229), `two-editors`, `lost-reply`, `key-lost-reply`, `no-signal`, `no-answer` | PASS | three greens |
| Mine's Edit is this editor | `mine-edit-lands-here` | PASS | three greens |
| no Back, never trapped | `no-back`, `not-trapped`, `address`, `signed-out` | PASS | three greens |
| the check is red on the base | 31 cases fail by name. This was the check's first version, before the case `two-editors, a name` | PASS | `old/20261229-070103-2426-new-base.log` |
| bite: every 409 a conflict | `lost-reply`, `key-lost-reply`, `saver-table`, `saver-walks` red | PASS, at `7d0222c0` | `old/20261229-074302-1217-bite-conflict.log` |
| bite: Back put back | `no-back` red | PASS, at `7d0222c0` | `old/20261229-074619-1431-bite-back.log` |
| bite: `tags: []` on a save | `tags-kept` red | PASS, at `7d0222c0` | `old/20261229-074736-1543-bite-tags.log` |
| widths 360 to 1280 px, `day` and `stage`, Edit off and on | `widths`, and 8 screenshots in `shots/` | PASS | three greens |
| main script within +1.0 KB | 273.83 KB to 274.17 KB, +0.34 KB | PASS | `old/20261229-063505-1050-size-base.log`, `old/20261229-080304-1470-h3-song-import.log` |
| main script at or under 272.2 KB | 274.17 KB, and 273.83 KB before this cook | FAIL, over before this cook | same two logs |
| A21 was a race in the check | red on the branch point with the read delayed, green here with it delayed | PASS | `new/20261229-090210-2379-a21-base-slow.log`, `new/20261229-090239-2449-a21-fixed-slow.log` |
| types | `npx tsc --noEmit` exit 0 | PASS | `new/20261229-090317-2610-tsc.log` |
| `check:share-cleanup` | red on `SetlistEditor` alone | FAIL, REPIN-NEEDED | `new/20261229-090452-2815-f-share-cleanup.log` |
| `check:band-mine-link` | red at two lines. Green with only those two changed in a scratch tree | FAIL, REPIN-NEEDED | `old/20261229-082337-4080-h3-band-mine-link.log`, `old/20261229-074855-1714-p1-band-mine-link.log` |
| `check:live-banner` | three idle-session cases red | FAIL, REPIN-NEEDED | `old/20261229-080308-1558-h3-live-banner.log` |
| `check:live-choice` | `solo-no-request` red here and on the branch point | FAIL, not from this branch | `new/20261229-085819-2046-s4-live-choice.log`, `old/20261229-072529-453-b1-live-choice.log` |
| no deploy, no push, no secret read | 399 recorded tool calls. One matches the pattern, my own search script | PASS | `stream*.jsonl` in both run folders |
| Blood check, CI Deep verify on Linux, Light gate | not run here | UNPROVEN | none |

## REPIN-NEEDED

- `REPIN-NEEDED check:share-cleanup:76` It asserts that `SetlistEditor` still exists. The brief removes it. Drop the assert.
- `REPIN-NEEDED check:band-mine-link:308 and :431` The row menu's Edit now opens with Edit on, so the button reads Done. Edit
  on a linked Mine entry now lands on the setlist's address, not on the band's list. The patch is
  `proposed-band-mine-link.patch`, not applied.
- `REPIN-NEEDED check:live-banner:377, :394 and :411` `nearly-idle` and `idle-while-shown` open the setlist from
  Shared with me and rely on no band page around it. That is the behaviour change in item 2. `idle-not-offered` opens the
  band page and fails between them. It passed in the re-ordered probe, so I read it as a knock-on. A scratch
  probe ran five session cases re-ordered, and all but `idle-while-shown` passed
  (`old/20261229-080312-1578-prop-live-banner.log`). A second probe ran that case alone, answering the click question
  first, and it passed (`old/20261229-080610-1890-prop2-live-banner.log`). No full green run of a re-pinned check
  exists. `live-banner-probe.patch` is that probe, not a finished re-pin.
