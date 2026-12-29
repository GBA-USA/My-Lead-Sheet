# Escape over a menu on the band's Members page

**Goal:** fix the Escape bug that the back sweep added on Members, without bringing back a Back button.

**Result:** Escape over an open member menu closes only the menu, and Members stays. With no menu or sheet open, Escape on Members still goes to Setlists. `check:hold-members` exits 0 unedited. It failed 7 cases before the fix.

No check changed. Nothing was pushed, merged or deployed.

## Cause

`BandPage` in `src/band-page.tsx` gave `useEscape` a new function on every render. Each render removed the page's Escape listener and added it again at the end of the line. After a render with a menu open, the menu's listener ran first and closed the menu. The page's listener then found nothing open and went to `?s=setlists`.

A scratch probe found a second fault with the same symptom. `overlayOpen` did not count the band header's ⋮ menu, so one Escape closed that menu and left Members every time, with or without a render.

## Fix

- `src/band-page.tsx`: the page adds one listener when it mounts and keeps it. A menu opened later always listens after it, so the page still sees the menu open and does nothing.
- `src/route.ts`: `overlayOpen` also counts `[role="menu"]`. The friend's setlist and the band song opened from search use the same function, so Escape there now leaves an open menu's page alone too.

## Probe, before and after

One real Escape key press on Members, in headless Chrome against a local Worker. Each case ran twice, the second time with a page render while the menu or sheet was open.

| Open over the page | Before | After |
|---|---|---|
| Member menu | stays, but **goes to Setlists after a render** | stays |
| "Remove from band" question in the member menu | stays, but **goes to Setlists after a render** | stays |
| Band header ⋮ menu | **goes to Setlists** | stays |
| ☰ menu, Settings panel, Invite sheet | stays | stays |
| Nothing | goes to Setlists | goes to Setlists |
| Nothing, on Band settings | goes to Members | goes to Members |

The probe is saved as `scratch-escape-probe.ts` in the log folder. To rerun it, copy it into `scripts/`. No check in the repo covers the header ⋮ case, because this brief rules out check edits.

## Runs that exited 1 after the fix

- **hold-members, run 2 of 4.** It timed out at the sign-in wall before any case ran, while another browser check was running. It gives no result about Escape. Runs 1, 3 and 4 exited 0.
- **band-members-menu, run 1 of 2.** Only "the list was read again" failed, one of the two older timing cases. The test read the member's menu at that point, so the page was still on Members and not at `?s=setlists`. Run 2 exited 0. I did not change the assertion.

## Open points

- `src/library-lists.tsx` lines 153 and 1026 still give `useEscape` a new function on every render. A render while a menu is open there could cause the same bug. This is inferred from the code, not tested, and the file is outside this brief.
- "Leave band" asks its question in the page itself, not in a menu or sheet. Escape while "Yes, leave" shows still goes to Setlists, as it did before this fix. This is from reading the code.
- ESLint reports one new "Cannot access refs during render" error in `src/band-page.tsx`. `src/hooks.ts` has three for the same pattern. Lint is a report in this repo, not a gate.

## Notes

- Not run: the full `npm run verify`. CI Deep verify on Linux covers it.
- pstack: `/pstack:poteto-mode` 0.15.46 loaded and the Claude Code adapter read. The session had no `Agent` tool, so there were no subagents and the no-comments review was skipped.
- Preview address: https://my-lead-sheet-preview.pages.dev. This fix is not deployed there.

## Evidence

Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_band-back-sweep-escape-fix_20261229-145945/tool-logs/`. Each check ran as `npm run check:<name>`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Bug reproduced before the fix | hold-members exit=1, 7 cases | PASS | 20261229-150129-269128-before-hold-members.log |
| Both causes shown before the fix | probe exit=1, 4 cases | PASS | 20261229-150457-269206-probe-before.log |
| Escape closes only the menu, and still leaves Members with nothing open | probe exit=0, 16 cases | PASS | 20261229-150730-269275-probe-after.log |
| Build | `npm run build` exit=0 | PASS | 20261229-150625-269242-build.log |
| hold-members exits 0, first | exit=0 | PASS | 20261229-150915-269314-after-hold-members-1.log |
| hold-members, sign-in wall timeout | exit=1, no case ran | UNPROVEN | 20261229-151238-269487-after-hold-members-2.log |
| hold-members exits 0, second | exit=0 | PASS | 20261229-151344-269527-after-hold-members-3.log |
| hold-members exits 0, third | exit=0 | PASS | 20261229-152106-269877-after-hold-members-4.log |
| band-members-menu, run 1 | exit=1, "the list was read again" only | FAIL, older timing case | 20261229-150919-269334-after-band-members-menu.log |
| band-members-menu, run 2 | exit=0 | PASS | 20261229-152340-269978-after-band-members-menu-2.log |
| band-page-setlists | exit=0 | PASS | 20261229-151105-269433-after-band-page-setlists.log |
| hold-my-songs | exit=0 | PASS | 20261229-151500-269612-after-hold-my-songs.log |
| phone-layout | exit=0 | PASS | 20261229-151723-269691-after-phone-layout.log |
| back-sweep | exit=0 | PASS | 20261229-151809-269753-after-back-sweep.log |
| band-header-menu | exit=0 | PASS | 20261229-152001-269844-after-band-header-menu.log |
| routes | exit=0 | PASS | 20261229-151652-269647-near-routes.log |
| nav-bands-tree | exit=0 | PASS | 20261229-151802-269723-near-nav-bands-tree.log |
| member-confirms | exit=0 | PASS | 20261229-151923-269789-near-member-confirms.log |
| band-invite-sheet | exit=0 | PASS | 20261229-152144-269909-near-band-invite-sheet.log |
| settings-panel | exit=0 | PASS | 20261229-152336-269948-near-settings-panel.log |
| shared-setlists | exit=0 | PASS | 20261229-152612-270063-near-shared-setlists.log |
| search | exit=0 | PASS | 20261229-152724-270095-near-search.log |
