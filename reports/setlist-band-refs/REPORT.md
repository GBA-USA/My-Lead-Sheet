## HANDOFF
GOAL: A band song kept in a player's own setlist shows by title in the Setlists list, the setlist builder and Live, from the band songs this phone holds.
DECIDED: Opus high. Client-only, no server call. Needed by hold-band-songs-rows ("Add to a setlist"); Brian Dec 8 (m_mxeo4wzz66f9ff8db4 idea 2). After hold-setlists-rows and key-menu-back-to-default.
REJECTED: new "Not on this phone" wording; copying band songs into My Songs; writing band refs (hold-band-songs-rows does).
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE (ad69bcd; re-read at your start head): refs are `<bandId>/<songId>` (src/band-library-model.ts:55; src/storage.ts:992 songByRef finds own songs only); read held songs as src/band-setlist-view.tsx:66-80 and src/library-lists.tsx:131-139 do (phone-db `bandSongs`); misses: src/library-lists.tsx:538 and :532, src/setlist-builder.tsx:824, src/stage-bar.tsx:28 (stageSetOf, src/App.tsx:171).
NEEDS TERRY: none
Ruled out: a server change; edits to src/storage.ts, src/phone-db.ts or existing checks; band songs in the Add songs picker; sharing or following a setlist with band refs.
Decisions locked (planning grill): shared is read-only; a ref not on the phone keeps today's "Missing from this library".
Context budget: 200K
Changes: new hook for held band songs; the three lookups above use it; a band row links to bandSongHref; on #/live a band song hides the owner items; no selector or wording changes.

---

# setlist-band-refs: report

Worktree C:\Users\order\cooks\wt-mls-setlist-band-refs, branch cook/setlist-band-refs. The start head is cee630f, which is
also origin/mls-int-20261113 and the merge-base. Nothing pushed, deployed or run against Live.
Two sessions: session 0 built and proved the feature, then handed off at its context budget. Session 1 ran the mutations
and wrote this paperwork.

The brief asks for pstack:poteto-mode first. The Skill tool refuses it in both sessions ("cannot be used with Skill tool due
to disable-model-invocation"; it is user-invoke-only), so I followed the brief directly.

## Commits

| Commit | What |
|---|---|
| 0184cc7 | Commit 1: scripts/check-setlist-band-refs.ts (12 cases) and the package.json line `check:setlist-band-refs`. Red on cee630f's src: 8 of 12 fail by name. |
| 20defe0 | The implementation (src/setlist-band-songs.ts new; App.tsx, library-lists.tsx, setlist-builder.tsx, stage-bar.tsx) plus reports/setlist-band-refs/mutate.mjs. The message reads "wip: context-budget handoff" because session 0 committed at its budget. The content is the finished feature. History was not rewritten. |
| (this commit) | reports/setlist-band-refs: REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md, mutations.txt. |

## What was built

- **src/setlist-band-songs.ts** (new):
  - `useHeldBandSongs(userId)` reads phone-db `bandSongs` the way band-setlist-view and search do (`bandSong(bandId, songId, songFromSent(song))`). It returns none when signed out or when `heldFor(userId)` is false, so another account's band songs never show. It reads again on every `phoneGeneration` change (a sync, a band cleared, a sign-out), so an open list drops a cleared song with no reload. A module cache keyed by userId and generation lets Live opened from Setlists paint the song at once. No server call, no writes.
  - `setlistSong(songs, held, ref)` returns the own song first, then the held band song.
  - `heldSongHref(ref)` returns `bandSongHref(bandId, songId)`. A held band song's id is 0, so a band row never links to `#/song/0`.
  - `notOwnSong(route, songs, song)` is true on band routes, on gigs, and for any song up that is not an own song.
- **src/library-lists.tsx** (SetlistList only):
  - The hook call.
  - The row lookup uses `setlistSong`, and a band row links by `heldSongHref`.
  - The Setlists total counts `[...songs, ...held]`.
  - The builder gets `held`.
  - Still one `<SongRowText song={song} facts />` per row site.
- **src/setlist-builder.tsx**: a `held` prop, used only for the row lookup (the old :824) and the total (the old :874). The Add songs picker still gets `songs`, so it lists own songs only. The now-unused `songByRef` import was dropped.
- **src/stage-bar.tsx**: `stageSetOf(..., held = [])` uses `setlistSong` for `#/live`. Next and Prev are unchanged and move by index.
- **src/App.tsx**:
  - The `setlist-band-songs` import shares the stage-bar import line.
  - `held` shares the `useBandPlay` line. `notOwn` shares the `useSongTextSize` line.
  - Line 284 (the More menu) and the Send line now read `notOwn` instead of `bandRoute || gigRoute`. On #/live a band song gets the band header's menu: Edit and Delete show disabled with "Only songs you made can be edited." (as on `#/band/.../song`), and there is no Song timing and no Send to a friend.
  - Still 459 lines at both the start head and HEAD. The longest line was 372 characters at the start and is 368 now (line 284), measured on LF text.
- No change to the server, src/storage.ts, src/phone-db.ts, any existing check, any selector or any wording.

## Required test cases → check cases (scripts/check-setlist-band-refs.ts)

| Brief case | Check case(s) |
|---|---|
| Happy: list, builder and Live show the held band song by title | "list shows the band song", "builder shows the band song", "Live opens the band song" |
| Happy: Live Next reaches the next own song | "Live opens the band song" (Next to Harbor Fog, then Next to Silver Lantern) |
| Happy: Setlists list and builder totals include its length | "list shows the band song" (the Setlists total), "builder shows the band song" ("the builder total counts it", 9:35) |
| Failure: tapping a band row opens the band song | "tapping a band row opens the band song" (bandSongHref, never `#/song/0`) |
| Failure: Live on a band song shows no Edit, Delete, Song data or Send | "Live band song has no Edit or Delete" (Edit and Delete disabled or absent, no Song timing, no Send; an own song in the same Live keeps them enabled) |
| Failure: a ref not held reads "Missing from this library" | "not held reads Missing" |
| Failure: signed out reads "Missing from this library" | "signed out reads Missing" |
| Failure: clearing the band updates the open list without a reload | "clearing the band updates the list". Terry removes Sam through /api/bands/remove. An `online` event makes Setlists sync again, keepBandsOnPhone drops the band, and the open list reads Missing with no reload (a window marker proves no reload). The other band's song stays. |
| Failure: the Add songs picker lists own songs only | "the Add songs picker lists own songs only" |
| Failure: an own-only setlist is unchanged | "an own-only setlist is unchanged" |
| Screens: 360/390, 768/1024, 1280 px; light and dark | "screens: 360 to 1280 px, light and dark" (html data-theme day and stage; `SHOTS_DIR` saves a shot per width and look) |
| (guard) | "no page errors" |

The 4 cases that pass on cee630f's src are guards: the picker lists own songs only, a ref not held reads Missing, an own-only
setlist is unchanged, and no page errors. The other 8 are red there by name.

## Runs (all through q; exit codes as q printed; logs in C:\Users\order\cooks\runs\My-Lead-Sheet_setlist-band-refs_20261212-153039\tool-logs)

| Run | Exit | Log |
|---|---|---|
| check:setlist-band-refs on cee630f's src (red first) | 1 (8 failed) | 20261212-153914-177407-band-refs-red2.log |
| check:setlist-band-refs at the fix, run 1 | 0 | 20261212-154035-177449-band-refs-green1.log |
| check:setlist-band-refs at the fix, run 2 | 0 | 20261212-154049-177479-band-refs-green2.log |
| check:setlist-band-refs at the fix, run 3 | 0 | 20261212-154103-177509-band-refs-green3.log |
| npm run build | 0 | 20261212-154139-177560-reg-build.log |
| check:one-copy | 0 | 20261212-154148-177593-reg-one-copy.log |
| check:theme-river-chip | 0 | 20261212-154150-177626-reg-theme-river-chip.log |
| check:metronome-start | 0 | 20261212-154203-177659-reg-metronome-start.log |
| check:setlist-band-refs after tidy-up | 0 | 20261212-154449-177692-reg-setlist-band-refs.log |
| check:list-rows | 0 | 20261212-154506-177723-reg-list-rows.log |
| check:setlist-builder | 0 | 20261212-154524-177767-reg-setlist-builder.log |
| check:shared-setlists | 0 | 20261212-154735-177825-reg-shared-setlists.log |
| check:stage | 0 | 20261212-154816-177863-reg-stage.log |
| check:mirror (not briefed; run as a Live neighbour) | 1: only "FAIL 1. Next lands at one at within 1 ms in the log on three tabs" | 20261212-155011-177915-reg-mirror.log |
| check:mirror, the one rerun | 0 | 20261212-155230-177979-reg-mirror-rerun.log |
| mutations M1 to M8 (session 1) | 0 (8 of 8 killed) | 20261212-155556-178056-mutate.log |

All src changes are in 20defe0, and these runs were made on that src. Session 1 changed only reports/, so no rerun was needed
at the final head (`git diff --stat 20defe0 HEAD -- src scripts package.json` is empty).

check:mirror is not in the brief's list. Its first run failed only case 1's 1 ms timing bound, a known fail on this laptop
under load (Mirror Next timing). The one rerun passed, so this is a flake, not a regression (rule 5).

There is no `lint` script in package.json (only `lint:report`), so the goal's lint condition does not apply.

### Final-head runs (session 1, at 49d4580; src unchanged since 20defe0)

The exit lines below are q's own `q: [label] exit=N` lines. The build log for this head is `…-final-build.log`: built,
0 FAIL lines.

| Check | q line |
|---|---|
| check:setlist-band-refs | `q: [final3-setlist-band-refs] exit=0` |
| check:list-rows | `q: [final3-list-rows] exit=0` |
| check:setlist-builder | `q: [final3-setlist-builder] exit=0` |
| check:shared-setlists | `q: [final3-shared-setlists] exit=0` |
| check:stage | `q: [final3-stage] exit=0` |
| check:metronome-start | `q: [final3-metronome-start] exit=0` |
| check:theme-river-chip | `q: [final2-theme-river-chip] exit=0` |
| check:one-copy | `q: [final2-one-copy] exit=0` |
| check:mirror (not briefed) | `q: [final3-mirror] exit=0`, so it is green at the final head too, consistent with the one red run being a flake |

## Mutations (reports/setlist-band-refs/mutate.mjs; output in mutations.txt)

Each mutation undoes one line of the fix in place, runs the check once, then restores the file.

Result: **8 of 8 killed** (q: `[mutate] exit=0`, log 20261212-155556-178056-mutate.log).

| Id | File: the fix line undone | Wanted red | Cases that went red |
|---|---|---|---|
| M1 | src/stage-bar.tsx: stageSetOf gets `[]` for held | Live opens the band song | Live opens the band song; Live band song has no Edit or Delete |
| M2 | src/library-lists.tsx: a band row links by `songHref(song.id)` | tapping a band row opens the band song | tapping a band row opens the band song |
| M3 | src/App.tsx: `notOwn = bandRoute \|\| !!gigRoute` (the old rule) | Live band song has no Edit or Delete | Live band song has no Edit or Delete |
| M4 | src/setlist-builder.tsx: the total counts own songs only | builder shows the band song | builder shows the band song |
| M5 | src/setlist-builder.tsx: the row lookup gets `[]` for held | builder shows the band song | builder shows the band song; screens: 360 to 1280 px, light and dark |
| M6 | src/library-lists.tsx: the Setlists total counts own songs only | list shows the band song | list shows the band song; builder shows the band song |
| M7 | src/library-lists.tsx: the row lookup gets `[]` for held | list shows the band song | list shows the band song; tapping a band row opens the band song; screens: 360 to 1280 px, light and dark; clearing the band updates the list; signed out reads Missing |
| M8 | src/setlist-band-songs.ts: the read is keyed by user only, not by phoneGeneration | clearing the band updates the list | list shows the band song; tapping a band row opens the band song; builder shows the band song; Live opens the band song; Live band song has no Edit or Delete; screens: 360 to 1280 px, light and dark; clearing the band updates the list |

M8 turns more cases red than "clearing the band". My guess, not traced: keyed by user only, the hook keeps a read it made
before the seeded band sync landed, so no band song ever shows.

The heldFor gate in useHeldBandSongs has no mutation of its own. Sign-out runs clearPhone, so with the gate removed "signed
out reads Missing" still passes because the store is empty. The gate is defence in depth for a phone whose band data belongs
to another account.

## DEVIATIONS

- The implementation commit's message is "wip: context-budget handoff" (session 0's budget). The content is final. History
  was not rewritten, and the commit table above names what it holds.
- `notOwnSong` also covers band-song, band-live and gig routes, which replaces `bandRoute || gigRoute` on App.tsx:284 and the
  Send line. Behaviour on those routes is unchanged. This was the brief's own way to keep line 284 at or under 372 characters.
- Known P3 (inferred, not measured): a cold load straight onto `#/live/<id>/<band row>` shows "That setlist isn't in this
  library." for one IndexedDB read before the song appears. Arriving from Setlists uses the shared cache and paints at once.
  Fixing it would need App wording or line-count changes the brief forbids.

## QUESTIONS

None. No REPIN-NEEDED: every existing check the brief names exited 0 unedited.

## Evidence table

| Objective | One proof | Result |
|---|---|---|
| list shows it | check:setlist-band-refs "list shows the band song" | ok in band-refs-green1/2/3 and reg-setlist-band-refs (exit 0); FAIL on cee630f (band-refs-red2); M6, M7 KILLED |
| builder shows it | "builder shows the band song" | ok, exit 0 (same logs); FAIL on cee630f; M4, M5 KILLED |
| Live plays it | "Live opens the band song" | ok, exit 0; FAIL on cee630f; M1 KILLED |
| read-only in Live | "Live band song has no Edit or Delete" | ok, exit 0; FAIL on cee630f; M3 KILLED |
| missing stays | "not held reads Missing" (and "signed out reads Missing") | ok, exit 0 at both heads (guard) |
| no stale row | "clearing the band updates the list" | ok, exit 0; FAIL on cee630f; M8 KILLED |
| no regressions | check:list-rows, check:setlist-builder, check:shared-setlists, check:theme-river-chip, check:stage, check:metronome-start, check:one-copy exit 0 | all exit 0 (reg-list-rows, reg-setlist-builder, reg-shared-setlists, reg-theme-river-chip, reg-stage, reg-metronome-start, reg-one-copy logs) |
