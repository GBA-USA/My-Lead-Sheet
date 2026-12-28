## HANDOFF
GOAL: While a band session is live, a ticked member sees a Join Live banner on the band page and on that setlist. A member who was not ticked sees Ask to join tonight's lineup.
DECIDED: One self-contained banner. On the band page it reads the gig list the page already holds. Join Live calls `requestLive` from `src/gig-live.tsx`. The ask calls `POST /api/bands/gig/ask` and draws the existing `LateAsk`.
REJECTED: Gigs in the band menu. A banner for guests. Joining the lineup without the leader's tap.
Ruled out: worker files, `src/gig-live.tsx`, `src/stage-bar.tsx`, `src/App.tsx`. None of them changed.
Changes: one lazy component, its mounts, one new check, and unused code removed from `BandSetlistView`.
STATE: done and committed on `cook/live-join-banner`, base `a6b5bde6`. Not pushed, not deployed. CI Deep verify has not run.
NEXT: push and let CI Deep verify run.

## Result

A player on the lineup sees "Friday is live" with Join Live, on the band page and on that setlist, within 20 s of Go Live.
A member who is not on the lineup sees Ask to join tonight's lineup, and then that the ask is waiting. Once let in, the
same banner offers Join Live with no reload. A player who has joined sees no banner, and none comes back after End.

| File | What changed |
|---|---|
| `src/live-banner.tsx`, `src/live-banner.css` | New. The banner. `liveSessions` is the pure function of the gig list and the caller. |
| `src/band-page.tsx` | One mount, given the page's own gig list and `loadGigs`. |
| `src/band-setlist-view.tsx` | One mount, the `me` prop, the loader for the banner's script, and unused code removed. |
| `src/shared-setlists.ts` | Passes `me`. Stops passing four props that are gone. |
| `scripts/check-live-banner.ts` | New, 14 cases, about 2 min 15 s. |
| `package.json` | One line. |

## Read this before merging

1. **`band-setlist-view.tsx` lost code the brief did not mention.** The base main script is 272.088 KB gzipped, and
   `check:song-import` caps it at 272.2. Bundling the banner took it to 273.88, so the banner loads as its own script. Its
   loader and mounts still went 0.06 KB over. I made room by removing Download, Download all, Downloaded ✓ and Plan a gig
   from `BandSetlistView`. Its only caller always passed empty values for them, so no player could see them. The main
   script is now 272.090 KB.
2. **Whether this phone has joined is read from the strip's `data-strip` on the page.** That state lives inside `useLiveGig`,
   and `gig-live.tsx` and `App.tsx` were off limits. A one-line export from `gig-live.tsx` would replace it.
3. **With a setlist open inside the band page there is one banner, the page's own, above the setlist.** The setlist draws
   its own only under Shared with me, where no screen holds the gig list. There it reads the list every 15 s.
4. **A player in one session sees no banner for another.** Joining a second session would leave the first.
5. **The strip's Join gig still shows beside the banner.** It is part of `gig-live.tsx`.

## EVIDENCE

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_live-join-banner_20261228-043712\tool-logs\`, named by label.

| Item | Proof | Result |
|---|---|---|
| Join Live, case 1 | `ticked-sees-join` | green in `final-r1`, `final-r2`, `final-r3` |
| Ask and admit, cases 2 and 3 | `unticked-sees-ask`, `ask-then-admitted`, `ask-too-late` | green in the same three runs |
| Clears, and non-members blocked, cases 4 and 5 | `ended-clears`, `guest-sees-nothing`, `setlist-refused` | green in the same three runs |
| No signal, case 6 | `offline` | green in the same three runs |
| Navigation unchanged, case 7 | `no-gigs-in-menu`, `check:nav-bands-tree` | green |
| Account switch, case 8 | `account-switch` | green in the same three runs |
| 4 gig list reads a minute | `four-reads` | 2 reads in the 31 s after a read, with a setlist open. The first four whole runs counted 4 in 61 s |
| All screens | `shots/banner-*.png`, ten shots | 360, 390, 768, 1024 and 1280 px, day and stage. `screens` measures all ten. I looked at 360 and 1024 day, 390 and 768 stage |
| Fails on the base | `bites-final` | 12 of 14 cases red |
| 15 one-edit mutants | `bites-final` | each turns its own case red |

| Command | Exit | Label |
|---|---|---|
| `check:live-banner` at `1f028b62`, three whole runs started together | 0, 0, 0 | `final-r1` to `final-r3` |
| `check:band-page-setlists`, `check:nav-bands-tree`, `check:live-choice`, `check:a11y-basics` | 0 each | `final-*` |
| `check:song-import` | 0 | `final-song-import` |
| `check:one-copy`, `check:portable`, `check:styles-text`, `check:setlist-song-length` | 0 each | `one-copy`, `portable`, `styles-text`, `song-length` |
| Extra: `check:shared-setlists`, `check:ux-band-page`, `check:setlist-code`, `check:phone-layout`, `check:tab-retire` | 0 each | same names |
| Extra: `check:list-rows` | 1, then 0. Base 0 | `list-rows`, `list-rows-again`, `list-rows-base` |
| `tsc --noEmit -p .` | 0 | `tsc-final` |

- The three final runs ran side by side, not one after another. Before them the check passed four more whole runs, on
  source that differs only in button alignment.
- `check:list-rows` first died with no FAIL line. The test server at `scripts/chrome.ts:65` wrote headers twice
  (`ERR_HTTP_HEADERS_SENT`). It passed on the one rerun. This cook did not touch that file.
- ESLint has the base's one error in `band-setlist-view.tsx` and none in the new files (`lint-final`). Warnings went from 11
  to 13.
- The checks ran on Windows with Edge. The full `npm run verify` was not run, as CLAUDE.md says for laptops.

To rerun the bites: `node reports/live-join-banner/bites.mjs a6b5bde6`.

## pstack skills

- Followed: `poteto-mode`. Its Feature playbook wants a subagent to write the code. This session has no Agent tool, so the
  lead wrote it, and only the writer has reviewed the change.
