# band-back-sweep finish

**Goal:** finish band-back-sweep from 3b48c5ad: prove it with the build and the live checks, and re-pin `check:shared-setlists` if it still expects the friend setlist's Back button.

**Result:** every command in the brief exits 0. One Back button is left in the app, in a file this cook may not edit.

## Still open

**Closed Dec 29 2026.** The button below is gone and its screen is in the sweep. See [GIG-SONG.md](GIG-SONG.md). The text below is as written before that.

`REPIN-NEEDED src/gig-plan.tsx:443`: `GigSong`, a band song opened from a My Songs search result, still shows a Back button outside a dialog. `check:back-sweep` does not open that screen, so its green result does not cover it. Until that button goes, "no page shows a Back button" is not true. When it goes, add that screen to the sweep's page list.

## What this pass changed

1. **Size.** 3b48c5ad built to 274.91 KB gzipped, 0.46 KB over the base and past the 0.3 KB cap. It is now 274.73 KB (274,731 bytes against 274,450, so +0.28 KB). The saving comes from folding repeated code, in the owned files only:
   - `src/route.ts`: `openMarked` and `closeMarked` hold what three open/close pairs repeated. `overlayOpen` holds the selector that was written out four times. The `aria-haspopup="menu"` part of it is gone, because the only such menu on these pages is a `.hold-menu`, which it already matches.
   - `src/library-lists.tsx`: one Escape handler covers a friend's address in every state (opening, open, gone, signed out). `FriendOpen` and `SharedOpenNote` no longer have their own.
   - `src/band-page.tsx`: one Escape handler instead of two, and `view` is a plain string.
2. **`check:back-sweep` had never run live, and had four mistakes of its own.** It read `/api/me` with POST (the route is GET), made gig ids too short for the server, did not reload after seeding the friend's setlist, and did not wait for Plan a gig. It also looked for the builder's step back on a new setlist, where there is none; it now opens a setlist, taps "+ Add songs" and uses the step back.
3. **New case, `escape-owner`.** A tapped friend row gets focus back after phone Back and after Escape. Escape over the open menu, or over a member's menu, closes only that menu.
4. **Re-pin, `scripts/check-shared-setlists.ts` S8.** Old: `["Live", "Back"]`. New: `["Live"]`. It was the only red case there. `check:band-settings`, `check:ux-plan-gig-route` and `check:routes` were green and are untouched.

## Does the check bite

Each mutant ran the whole check in a scratch worktree, since removed.

| Mutant | Case that went red | Log |
|---|---|---|
| `overlayOpen` always false | escape-owner | 20261229-115652-1164-mut-escape-ignores-overlay.log |
| no Escape on a friend's address | ways-out, escape-owner, signed-out | 20261229-115652-1166-mut-no-friend-escape.log |
| Back to the band always shown on Plan a gig | plan-gig | 20261229-115741-1222-mut-plan-back.log |
| no mark on the pushed history entry | escape-owner | 20261229-115804-1266-mut-no-mark.log |

## Notes

- Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_band-back-sweep-finish_20261229-114343/tool-logs`.
- The three counted sweep runs are on the final source, 11 of 11 cases each. The six sweep logs before them are red from the check's own mistakes in item 2.
- Up to three checks ran at once, each with its own port and browser profile. Nothing failed and then passed on a rerun.
- Screenshots: `shots/`, three screens at 390 and 1280 px, day and stage. I looked at all 12 on one contact sheet: no Back button, nothing cut off.
- The full `npm run verify` was not run. CI Deep verify on Linux is that gate.
- pstack: `/pstack:poteto-mode` 0.15.46 was loaded and its Claude Code adapter read. No subagents were used.
- No npm install, push, merge or deploy. Preview address: https://my-lead-sheet-preview.pages.dev (this branch is not deployed there).

## Evidence

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Build | `npm run build` exit=0 | PASS | 20261229-115118-2568-build-trim8.log |
| Main script within base plus 0.3 KB | 274.73 KB against 274.45 KB measured the same way | PASS | 20261229-115118-2568-build-trim8.log, 20261229-114505-1934-build-base.log |
| `check:song-import` | exit=0 | PASS | 20261229-120047-1460-final-song-import.log |
| `check:back-sweep`, run 1 | exit=0, 11 ok | PASS | 20261229-115514-2960-sweep-fix3.log |
| `check:back-sweep`, run 2 | exit=0, 11 ok | PASS | 20261229-115921-1317-final-sweep2.log |
| `check:back-sweep`, run 3 | exit=0, 11 ok | PASS | 20261229-120003-1362-final-sweep3.log |
| `check:band-setlist-manage` | exit=0 | PASS | 20261229-120132-1585-final-band-setlist-manage.log |
| `check:shared-setlists`, re-pinned | exit=1 before, exit=0 after | PASS | 20261229-115213-2713-shared-setlists.log, 20261229-115559-3049-shared-setlists-repin.log |
| `check:band-settings` | exit=0 | PASS | 20261229-120213-1632-final-band-settings.log |
| `check:ux-plan-gig-route` | exit=0 | PASS | 20261229-115344-2888-ux-plan-gig-route.log |
| `check:routes` | exit=0 | PASS | 20261229-115302-2795-routes.log |
| `check:screens` | exit=0 | PASS | 20261229-115341-2857-screens.log |
| Extra, for the Escape and helper edits: `band-members-menu`, `band-header-menu`, `nav-hamburger`, `one-copy` | exit=0 each | PASS | 20261229-120225-1663, 20261229-120412-1838, 20261229-120256-1794, 20261229-120045-1430 |
| Import and sign-in sheets keep their step back | source text only; the setlist builder's was tapped live | UNPROVEN live | 20261229-120003-1362-final-sweep3.log |
| No page anywhere shows Back | `src/gig-plan.tsx:443` still does | FAIL here, fixed in [GIG-SONG.md](GIG-SONG.md) | source read, not in the sweep |
