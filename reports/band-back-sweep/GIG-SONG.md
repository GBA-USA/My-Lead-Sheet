# band-back-sweep: the song opened from a search

**Goal:** remove the last page-level Back button, on a band song opened from a My Songs search. Cover that screen in `check:back-sweep`. Re-pin `check:import-setlist` where it tapped "Back to the band" to leave a healthy Plan a gig step.

**Result:** the button is gone. The phone's Back, Escape and the menu's My Songs each return to the same search words, chip and results. Every command in the brief exits 0. `check:import-setlist` failed one unrelated case on its first run and passed two reruns (see "One flake").

## What changed

- `src/gig-plan.tsx`: `GigSong` has no Back button.
- `src/library-lists.tsx`: a tapped band result opens at `#/songs?open=<bandId>/<songId>`, which adds a history entry. Escape goes back, unless a menu or sheet is open over the song. A reload drops the search and shows My Songs.
- `scripts/check-back-sweep.ts`: the sweep's page list opens a band song from a My Songs search. A new case, `search-song`, covers the three ways out, reopening, Forward, Escape under a menu and Settings, and a reload.
- `scripts/check-import-setlist.ts`: five tap sites now leave a healthy Setlist step with the phone's Back, and first assert that the step has no "Back to the band". The stale and offline screens' button lists are unchanged. The refused screen now also asserts that "Back to the band" is its only button.

"Back to ..." links and the step-backs inside sheets are unchanged.

## Two files outside the brief's list

`check:search` and `check:song-info` tapped the removed button. Both were green on 3fbbf86a and red with this change. Each now uses the phone's Back, and nothing else in them changed.

The brief allows another file "only if a named check is red because of this change". These two checks are not in its command list. I read "named" as a check I can name with a before and after run. If you meant only the listed checks, drop the commit "band-back-sweep: re-pin search and song-info". Both checks are then red.

## Does the check bite

With the Back button put back in `GigSong`, in a scratch worktree since removed, `check:back-sweep` exits 1. Only the `sweep` case is red. It names "Band song from a My Songs search" and the button's text, "Back". The branch itself never held that edit.

On the old source, the `search-song` case is red too, because the phone's Back left My Songs for Setlists.

## One flake

The first `check:import-setlist` run had 36 ok and 1 FAIL: "a finger tap at 390 and a mouse click at 1280 on a band row open the form: a Plan a gig button to tap". Two reruns of the same tree passed 37 of 37. The case was green on 3fbbf86a and does not use the new helper. Its tap on Plan a gig does not wait for the button. My inference is that it lost a race while four checks ran at once. I did not change it.

## Notes

- Main script: 274,824 bytes gzipped against 274,731 on 3fbbf86a, so +0.09 KB (cap 0.3 KB).
- The checks ran on this branch, not on the tree combined with f234bf6b.
- `check:one-copy` was red once because it read a temp file of another running check under `worker/.wrangler/tmp`. It passed once that file was gone.
- Not caused by this change: `check:band-page-setlists` P10 is red on 3fbbf86a. It taps the Band settings Back button that this branch removed earlier. It needs a re-pin before merge.
- Not tested: the browser's Forward to the song after a sign-out. The song shows only while the phone still holds it.
- The full `npm run verify` was not run. CI Deep verify on Linux is that gate.
- pstack: `/pstack:poteto-mode` 0.15.46 was loaded and its Claude Code adapter read. No subagents were used.
- No push, merge or deploy. Preview address: https://my-lead-sheet-preview.pages.dev (this branch is not deployed there).

## Evidence

Logs are in `C:/Users/order/cooks/runs/My-Lead-Sheet_band-back-sweep-gig-song_20261229-122907/tool-logs`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Build | exit=0 | PASS | 20261229-124152-554-build-final.log |
| Main script grows by 0.3 KB at most | +0.09 KB | PASS | 20261229-123102-402-build-base.log, 20261229-124152-554-build-final.log |
| `check:back-sweep`, run 1 | exit=0, 12 ok | PASS | 20261229-123608-1850-sweep-green1.log |
| `check:back-sweep`, run 2 | exit=0, 12 ok | PASS | 20261229-123727-27-fix-back-sweep.log |
| `check:back-sweep`, run 3 | exit=0, 12 ok | PASS | 20261229-123946-380-fix-back-sweep.log |
| Bite: button put back | exit=1, only `sweep` red, names this screen | PASS | 20261229-123833-176-bite-red.log |
| Old source, new sweep | exit=1, `sweep` and `search-song` red | PASS | 20261229-123150-1712-sweep-red-before.log |
| `check:import-setlist`, the 8 cases from the brief | 8 red before, 0 of them red after | PASS | 20261229-123117-1606-base-import-setlist.log, 20261229-124219-712-fix-import-setlist.log |
| `check:import-setlist`, whole check | exit=1 on run 1 (1 flake), exit=0 on runs 2 and 3, 37 ok | PASS | 20261229-123727-29, 20261229-124219-712, 20261229-124219-713 (all -fix-import-setlist.log) |
| `check:shared-setlists` | exit=0 | PASS | 20261229-123727-30-fix-shared-setlists.log |
| `check:band-settings` | exit=0 | PASS | 20261229-124152-552-fix-band-settings.log |
| `check:ux-plan-gig-route` | exit=0 | PASS | 20261229-123835-210-fix-ux-plan-gig-route.log |
| `check:routes` | exit=0 | PASS | 20261229-123913-296-fix-routes.log |
| `check:screens` | exit=0 | PASS | 20261229-124152-550-fix-screens.log |
| `check:song-import` | exit=0 | PASS | 20261229-123727-32-fix-song-import.log |
| Extra: `check:search`, re-pinned | exit=1 before, exit=0 after | PASS | 20261229-123823-140-fix-search.log, 20261229-124035-441-fix-search.log |
| Extra: `check:song-info`, re-pinned | exit=1 before, exit=0 after | PASS | 20261229-123900-254-fix-song-info.log, 20261229-124035-442-fix-song-info.log |
| Extra: `check:hold-my-songs`, untouched | exit=0 | PASS | 20261229-123940-342-fix-hold-my-songs.log |
| Extra: `check:one-copy` | exit=0 | PASS | 20261229-124221-758-fix-one-copy.log |
