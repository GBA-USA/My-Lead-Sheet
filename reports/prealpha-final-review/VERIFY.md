# Pre-alpha final review: mls-int-20261113 at 421f7162

VERDICT: FAIL

Two P1 findings, both in Live. No P0. The importer, the PDF reader, My Songs, the server's Live rules and every refusal
hold up. What fails is a Live session that is left behind: the leader can walk out of one by starting another, and one
that nobody ends is offered to the band for good.

Commit reviewed: `421f71626aa7a0290b252bc38830d9289d00660b`, still the head of `origin/mls-int-20261113` at 13:45Z and again
just before this report was pushed, Dec 28 2026. The batch is everything after `e98f3135`: 13 cooks and 3 CI fixes,
219 files, of which 29 are under `src/` and `worker/`. This review changed no app code, check or fixture.

How it was run: inside Claude Duet, on a 4-core Linux cloud machine, Node 24, headless Chromium 158, a local Worker with
throwaway accounts. Nothing touched Preview, Live or `--remote`. Exit codes below come from runs in this cook unless a line
says CI. `live-*.ts` and `import-ui.ts` are this review's own scripts. They are not in the repo, so each repro below is written as taps.

**On independence.** `import-safety-net` (#322) was built earlier today by another Claude Duet thread. This thread took no part
in it, but both are Claude Duet. It got the same reading and the same broken-parser tests as the others, and three of the
P2 findings below are against it. The `pstack` skills (`/pstack:poteto-mode`) are not available in Claude Duet and were not used.

## Findings

| # | Rank | Where | Finding | Owner |
|---|---|---|---|---|
| 1 | **P1** | `src/gig-live.tsx:327-331` | A leader who goes live on a second setlist leaves the first session live with nobody leading | `live-choice-sheet` (#320) |
| 2 | **P1** | `src/live-banner.tsx:29`, `worker/room-gig.ts:387-394` | A session nobody ended is offered to the band for good, and Join Live opens a dead one | `live-join-banner` (#321), with `live-session-server` (#316) |
| 3 | P2 | `src/song-editor.tsx:388`, `:133` | Edit then Save on an import row, and a paste by hand, both lose the song length the file gives | `import-safety-net` (#322) |
| 4 | P2 | `src/song-import-model.ts:212-213` | Each imported file is parsed twice | `import-safety-net` (#322) |
| 5 | P2 | `scripts/check-song-import.ts:1824` | The import speed case `perf 2` now fails half the time, 3 of 6 runs here. Finding 4 is the cause | `import-safety-net` (#322) |
| 6 | P2 | `scripts/check-import-torture.ts:93-101` | The torture pack stays 38/40 with some parser rules broken | `import-torture-pack` (#315) |
| 7 | P2 | `worker/room-gig.ts:405-408` | A player an admin adds to the lineup mid-session cannot be handed the lead | `live-session-server` (#316) |
| 8 | P2 | `worker/room-gig.ts:146-150` | If the leader leaves the band, only an admin can end the session for the next 8 hours | `live-session-server` (#316) |

### 1. P1: starting a second session abandons the first

`takeIn` calls `leave()` on whatever this phone is in, then joins the new session. It does not ask whether this phone leads
the old one. The session menu enforces the rule (Leave is off: "To leave, hand off or end the gig first."), and the brief
for `live-session-menu` rejects "A leader who leaves with nobody leading". This path goes round it. A band with a setlist
per set meets it on the first night.

Repro, two setlists, three accounts, 390 px:

1. Bob goes live on Friday with Cat ticked. Cat joins.
2. Bob opens Sunday on the band page, taps Live, Go Live with Band, ticks Cat, Go Live. Nothing warns him.
3. `gig/list` now has both sessions `live`. Bob leads Sunday. Nobody leads Friday.
4. Cat's phone goes from "Bob is leading" to "Bob's phone isn't answering", then "Bob's phone dropped, still on 1. Waiting for
   the admin". Cat gets no banner for Sunday, because the banner hides while the strip says a phone is in a session.

Run: `live-switch.ts` **exit 1**. The cook's report says of this path "`requestLive` leaves it first. No case covers that path"
(`reports/live-choice-sheet/REPORT.md`, limit 5), but not that the leader is the one leaving.

Wanted: stop the leader and offer to end or hand off the first session, or end it as part of the new start. Add a case.

### 2. P1: a session nobody ended is offered for good

The phones treat a session idle for 8 hours as over (`src/gig-state.ts:90`, `:380`). The banner does not: `liveSessions` keeps
every gig whose row says `live`, and the row changes only when someone ends it or starts a new session on the same setlist
(`goLive`). A leader who just closes the app after the show is enough.

Repro: Bob goes live with Cat ticked, never ends it, and 9 hours pass (here the stored last change was set back 9 hours).

1. The band page still says "is live, You're on tonight's lineup, Join Live" to Cat, and "Ask to join tonight's lineup" to Dan.
2. Cat taps Join Live and gets "Syncing", then "Bob's phone isn't answering". A reload puts Cat's phone back in it.
3. Dan's ask is taken (HTTP 200) and waits on a leader who is gone. `gig/list` and `gig/live` both still say `live`.

Run: `live-idle.ts` **exit 1**. `live-session-server` (limit 3) and `live-choice-sheet` (limit 3)
both report that the server keeps an idle session listed until a new start. Neither the banner's report nor its check says
what the band page then shows.

Wanted: end an idle session when the room reads it, or have the banner and the ask treat 8 idle hours as over. Add a case
that opens the band page, not only a new start.

### 3. P2: the song length is lost by Edit and by a hand paste

`stored()` uses the old song's length or the online guess, and never the draft's `lengthSec`. `formWithPaste` drops it as
well. Repro: import chart 01, tap its name, Edit, Save. The song is stored with no length; the want file says 245 seconds.
Pasting chart 01 by hand gives the same. Saving from the list keeps it (chart 06, 222). Run: `import-ui.ts` part `edit`
**exit 1**. Its builder reported the Edit half. The hand paste half is new.

### 4 and 5. P2: the double parse, and the import speed limit

`draftOf` calls `readPaste(extracted.text)` for `facts, chart`, then again for `leftOut`. The builder reported this too. On the
40 pack charts, `readPaste` takes 22.1 ms (12.8 before the batch) and `draftOf` 50.0 ms (13.7 before). One call would do.

`perf 2` wants 100 files read in 5 s at 4 times CPU slowdown. `check:song-import` run again and again on this machine:

| Code | Runs, ms | Middle | Exit codes |
|---|---|---|---|
| before the batch, `e98f3135` | 3976, 4067, 4157, 4367, 4531 | 4157 | 0 five times |
| the batch, `421f7162` | 4058, 4706, 4942, 5103, 5128, 5405 | 5023 | 0 three times, **1 three times** |
| the batch with one parse, scratch copy only | 3873, 4434 | 4154 | 0 twice |

Some runs had other checks going beside them. 5103 and 4706 did not. The batch made the import about 0.9 s slower here and put the
check on its line. Parsing once takes that back. CI passes it. Two cooks reported it red on a laptop at 12 to 17 s before and after
their change, so on that machine the limit means nothing either way.

### 6. P2: breaks the torture pack does not see

Of 11 parser rules broken one at a time in a scratch copy, 7 turn the pack red and 4 do not (exit 0, 38/40):

| Rule broken | Pack | Row | Which check does go red |
|---|---|---|---|
| bar-count note on a line of its own | exit 0 | with every use of the rule broken, chart 01 says Check this | `check:paste-sections` exit 1 |
| double-spaced paste | exit 0 | chart 24 changes and still says **Looks good** | `check:paste-sections` exit 1, `check:paste-junk` exit 1 |
| header line cut at bars | exit 0 | 04, 32, 40 change and still say Looks good | `check:paste-header` exit 1 |
| page number line | exit 0 | 23 changes, already Check this | `check:paste-junk` exit 1 |

Each is caught by its own cook's check, so CI is covered. The pack itself lets `[8 M]` brackets through (`BAR_COUNT`), and its note
says the sections and junk aspects judge them, which they do not.

### 7 and 8. P2: two gaps in who can lead and who can end

- Mid-session, `gig/lineup` with a new player answers 200 and changes the row, but not the live state. A hand off to them is
  refused `not-on-lineup`. A let in does it right. `live-session-server` wrote this down as its limit 4.
- A leader who leaves the band leaves the session running. A ticked bandmate gets 403 on End and `already-live` on a new start.
  An admin's End answers 200.

Both seen in `live-api.ts` (exit 0; printed as information, not as failures).

## The ten cases

| # | Result | Proof from this cook |
|---|---|---|
| 1 | **PARTIAL**, 38/40 as decided, one field missing by hand | `check:import-torture` exit 0, 38/40 clean, red only on 23 (sections, junk) and 30 (chords, brackets), the decided end state. Chart 01 pasted by hand and saved: title, artist, key, tempo, time, all 10 headings and 160 chords match its want, 0 junk lines, 0 stray brackets. Length is missing (finding 3), `import-ui.ts` part `edit` exit 1 |
| 2 | **PASS**, with finding 6 | Scratch copy only. "A bar-marked bracket is a chord" broken: pack exit 1, 36/40, rows 01 and 05 say Check this. Six more rules do the same. In the app with a broken parser, row 01 says Check this, exit 0 |
| 3 | **PASS** | `live-walk.ts` exit 0, three phones, three accounts, taps only: Bob goes live with Cat ticked, Cat joins from the banner, Dan asks, Bob lets him in, Dan joins with no reload, takes the hand off and ends it on all three phones in 756 ms. `live-api.ts` exit 0 for the same on the server |
| 4 | **PASS** | `live-api.ts` exit 0. A guest of another gig, a removed member, a stranger and a signed-out visitor are each refused start, open, pack, ask, admit, end, lineup, list and socket join, with 401 or 403 and only an error word. A guest with a pass to that very gig is refused ask, admit and end. A removed player's open socket is closed |
| 5 | **PASS** | Band menu sections are Setlists, Chat, Members. `live-walk.ts` exit 0, `check:nav-bands-tree` exit 0 |
| 6 | **PASS** | `import-ui.ts` part `songs` exit 0: A to Z, no sort control. `check:my-songs-az` exit 0. Setlist order: `check:move-songs`, `check:shared-setlists` and `check:hold-setlists` exit 0, and the batch touches no setlist order code |
| 7 | **PASS** | `import-ui.ts` part `pdf` exit 0: a PDF with text says Looks good, a scan and a damaged file each give their own message, and no PDF script loads until a PDF is picked. `check:song-import-pdf` exit 0. The PDFs were made for the test, none from a real Word or browser print |
| 8 | **PASS** | `visual/smoke-band-entry.mjs` exit 0 at phone and desktop, account wall on and off, local build. `tab-bands` appears 0 times in it |
| 9 | **PASS** | `check:one-copy`, `check:chords`, `check:portable`, `check:metronome-start` exit 0. Main script measured at 272.01 KB gzipped, cap 272.2, so 0.19 KB is left. `src/App.tsx` is 424 lines, unchanged |
| 10 | **Done** | List below |

### Case 10: files this batch and PLAN-bands-db-truth.md both touch

By file name, from `git diff --name-only e98f3135 421f7162` against the plan's file lists and its table 5.10.

| File | Bands cooks that will edit it |
|---|---|
| `package.json` | all six |
| `src/band-page.tsx` | `band-follow-retire`, `band-song-open`, `band-setlist-manage`, `band-back-sweep` |
| `src/library-lists.tsx` | the same four |
| `src/shared-setlists.ts` | `band-follow-retire`, `band-setlist-manage`, `band-back-sweep` |
| `src/band-setlist-view.tsx` | `band-song-open`, `band-setlist-manage` |
| `src/stage-bar.tsx` | `band-song-open` |
| `src/song-editor.tsx` | `band-song-owner-edit` |
| `worker/room.ts` | `band-perms-server` |
| `scripts/check-band-page-setlists.ts` | `band-follow-retire`, and `band-setlist-manage` if red |
| `scripts/check-hold-setlists.ts` | `band-follow-retire` |
| `scripts/check-shared-setlists.ts` | `band-setlist-manage`, `band-back-sweep`, if red |
| `scripts/check-ux-band-page.ts` | `band-setlist-manage`, if red |

Named by the plan but not on any cook's edit list: `worker/room-gig.ts` and `src/song-import.tsx`. The plan was read at `15806d72`, so
its line numbers in these files are out of date. `band-setlist-view.tsx` and `stage-bar.tsx` moved the most.

## Each cook's own check, rerun

| Cook | PR | Exit codes from this cook |
|---|---|---|
| `smoke-band-entry` | #313 | `visual/smoke-band-entry.mjs` exit 0, `node --check` exit 0; `check:nav-bands-tree` exit 0 |
| `my-songs-az` | #314 | `check:my-songs-az` exit 0, `check:my-songs-per-account` exit 0, `check:library-consistency` exit 0, `check:move-songs` exit 0 |
| `import-torture-pack` | #315 | `check:import-torture` exit 0, 38/40, the decided baseline |
| `live-session-server` | #316 | `check:live-session-server` exit 0, `check:gig-check-in` exit 0, `check:legal-audit` exit 0 |
| `pdf-text-reader` | #317 | `check:song-import-pdf` exit 0, `check:offline` exit 0 |
| `import-header-facts` | #319 | `check:paste-header` exit 0, `check:song-paste` exit 0 |
| `live-choice-sheet` | #320 | `check:live-choice` exit 0, `check:shared-setlists` exit 0, `check:band-page-setlists` exit 0, `check:hold-setlists` exit 0, `check:ux-band-page` exit 0 |
| `live-join-banner` | #321 | `check:live-banner` exit 0 |
| `import-safety-net` | #322 | `check:import-safety` exit 0, `check:song-import` **exit 1** in 3 of 6 runs, only on `perf 2` (finding 5), exit 0 in the other 3 |
| `import-chord-tokens` | #323 | `check:paste-chords` exit 0, `check:chords` exit 0 |
| `live-session-menu` | #325 | `check:live-session-menu` exit 0, `check:stage` exit 0, `check:leader-drawer` exit 0, `check:ux-layout-fix` exit 0 |
| `import-sections` | #326 | `check:paste-sections` exit 0 |
| `import-junk-rejoin` | #328 | `check:paste-junk` exit 0 |
| CI fixes | #318, #324, #327 | covered by the checks above and by the green CI run below |

Other checks for screens and rooms the batch touches:

`check:one-copy` exit 0, `check:portable` exit 0, `check:screens` exit 0, `check:check-names` exit 0, `check:styles-text` exit 0, `check:p4-pins` exit 0, `check:stage-selectors` exit 0, `check:metronome-start` exit 0, `check:gig` exit 0, `check:gig-plan` exit 0, `check:guest` exit 0, `check:gig-mode-sync-fixes` exit 0, `check:gig-end-first-open` exit 0, `check:mirror` exit 0, `check:a11y-basics` exit 0.

Every check file the batch added or edited was run. Old behavior: 16 of 16 paste fixtures and 60 of 60 library charts parse the
same as at `e98f3135`.

## Screens

70 screens looked at in this cook, at 360, 390, 768, 1024 and 1280 px, light and dark: the Live choice sheet, the Who's playing
picker, the join banner, the leader's and player's session menus, the import list and My Songs. No sideways scroll, cut text or
hidden button. `check:live-choice`, `check:live-banner` and `check:live-session-menu` screen cases exit 0, `import-ui.ts` parts `rows` and `songs` exit 0.
The unfolded Fold is stood in for by the 768 px tablet size; no real Fold or Fold-shaped window was used.

## CI Deep verify, quoted

| Run | Commit | Result |
|---|---|---|
| [52303657591](https://github.com/GBA-USA/My-Lead-Sheet/actions/runs/52303657591) | `421f7162`, the commit reviewed | **success**, build and all 7 shards, finished 13:53Z |
| 52296199443 | `c326cee3` | success |
| 52289283137 | `85b4136a` | failure in shard 1, fixed by #327 |
| 52255724110 | `a6a10f71` | failure, fixed by #318 |
| 52212919361 | `e98f3135`, before the batch | success |

Green CI and a FAIL here do not clash: no check covers either P1 path.

## Not run, and why

- Preview, Live and anything with `--remote`: ruled out by the brief.
- The full `npm run verify` here: ruled out by the brief. CI's Deep verify is quoted instead.
- Real phones, Safari and a real Fold: none here. All screens are headless Chromium.
- PDFs printed by Word or a real browser: none here.
