# Stale checks after band-back-sweep

**Goal:** a test-only fix of every check left stale by band-back-sweep.

**Result:** three stale Back taps are fixed. Nine of the ten named checks exit 0. `check:hold-members` still exits 1, because the sweep added a bug to the app and the test is right to fail. This brief rules out app edits, so it needs a separate source fix before the branch merges.

Nothing in `src/` changed. No check was loosened. Nothing was pushed, merged or deployed.

## The app bug behind hold-members

One Escape over an open member menu can close the menu and also move the band page from Members to Setlists. The seven failing cases then find no member rows.

- **Where.** `src/band-page.tsx:58`, the page-level `useEscape` that the sweep added. At b505953a that file has no `useEscape`.
- **Why.** When the band page renders again while a menu is open, its Escape listener is added again, after the menu's own. The menu closes first. The page's listener then calls `overlayOpen()`, finds nothing open, and goes to `?s=setlists`.
- **Before the sweep.** The same check at b505953a exits 0.
- **Trace.** In "offline Remove admin" the page's listener ran last. A menu was open at the start of the key press and gone when the listener looked, and the address changed from `?s=members` to `?s=setlists`.
- **Trial fix, in a scratch copy only.** `overlayOpen` also counted an overlay that was open when the key went down. The unedited check then exits 0. The change is saved as `counterfactual-overlay.patch` in the log folder. It is a proof of cause, not a reviewed fix.
- **Why `check:back-sweep` misses it.** Its `escape-owner` case opens and closes the menu with no render in between.

## Candidates

Every command is `npm run check:<name>`, run at 4dd15c03 plus the edits listed. Only the three edited scripts differ from 4dd15c03. Each log is the last run.

| Check | What changed, or why it stays | Exit | Log |
|---|---|---|---|
| band-page-setlists | **Changed.** P10 opens Band settings, requires `#/band/<id>/settings`, uses the phone's Back, and requires the band page with Members selected. Before the edit it exited 1, on P10 only. | 0 | 20261229-140726-264689-cand-band-page-setlists.log |
| hold-my-songs | **Changed.** The tidy-up leaves a searched band song by the phone's Back, and requires `#/songs` with the search box. The old tap was optional, so it did nothing and the check still passed. | 0 | 20261229-143203-267495-repin2-hold-my-songs.log |
| phone-layout | **Changed.** Case 1 leaves the open setlist by the phone's Back and requires the setlists row again. This is a band's setlist, which had no Back button at b505953a either, so the tap was stale before the sweep. | 0 | 20261229-141033-265037-cand-phone-layout.log |
| hold-members | Stays. Not stale: it catches the app bug above. 7 cases fail. | **1** | 20261229-140044-264196-tip-hold-members.log |
| back-sweep | Stays. It already covers the new addresses. | 0 | 20261229-141451-265592-cand-back-sweep.log |
| search | Stays. Re-pinned by the sweep. | 0 | 20261229-140946-264949-cand-search.log |
| song-info | Stays. Re-pinned by the sweep. | 0 | 20261229-141131-265164-cand-song-info.log |
| import-setlist | Stays. It already expects no "Back to the band" on a healthy Plan a gig, and expects it on failed screens. | 0 | 20261229-141034-265060-cand-import-setlist.log |
| shared-setlists | Stays. Re-pinned by the sweep. | 0 | 20261229-141311-265331-cand-shared-setlists.log |
| band-settings | Stays. No tap on the removed button. | 0 | 20261229-141720-265899-cand-band-settings.log |

Extra checks that use a screen or an address the sweep touched:

| Check | Why it stays | Exit | Log |
|---|---|---|---|
| routes | "Back to My Songs" is on a not-found screen. | 0 | 20261229-141821-266036-cand-routes.log |
| saved-links | It leaves a friend's setlist by Escape. | 0 | 20261229-142056-266467-cand-saved-links.log |
| song-text-size | It opens a searched band song and taps no Back. | 0 | 20261229-141841-266117-cand-song-text-size.log |
| band-move | It opens Band settings and taps no Back. | 0 | 20261229-142321-266701-cand-band-move.log |
| band-invite-sheet | It taps no removed button. | 0 | 20261229-142408-266768-cand-band-invite-sheet.log |
| band-members-menu | No stale Back. It passes on some runs and fails on others. See the next section. | **1**, 1, 0, 0, 1 | see below |

## band-members-menu passes on some runs

Five runs at the tip reached the cases: three exited 1 and two exited 0. The one plain run at b505953a exited 0. The runs marked "traced" print the requests and change no assertion. There are two causes, and neither is a stale Back tap.

1. **Timing in the test, older than the sweep.** "Remove asks before it sends" counts every band request, and the band page asks for gigs on a timer. "The list was read again" opens the menu without waiting for the list to be read. In a scratch copy of b505953a I made the case last past the timer and slowed that read by 1.5 s. Both cases then failed with the same words. The extra requests were `/api/bands/gig/live` and `/api/bands/gig/list`, not a remove. The failing runs at the tip were not traced, so this cause is inferred for them.
2. **Probably the app bug above.** One traced run at the tip stopped with no member rows and the address at `?s=setlists`, after an Escape over an open menu. This is inferred from the matching address, not traced.

I left the test alone, because the timing fault does not come from the sweep and the other failure points at the app. A follow-up could count only the remove request, and wait for the list to be read.

| Run | Exit | Log |
|---|---|---|
| tip | 1, both timing cases | 20261229-141935-266328-cand-band-members-menu.log |
| tip | 1, "Remove asks" | 20261229-143413-267633-rerun-tip-band-members-menu.log |
| tip, traced | 0 | 20261229-143623-267852-trace-tip-band-members-menu.log |
| tip, traced | 0 | 20261229-144837-268820-traced1-tip-band-members-menu.log |
| tip, traced | 1, `?s=setlists`, and "the list was read again" | 20261229-144944-268884-traced2-tip-band-members-menu.log |
| b505953a | 0 | 20261229-143459-267684-presweep-band-members-menu.log |
| b505953a, traced | 0 | 20261229-143643-267871-trace-presweep-band-members-menu.log |
| b505953a, delays forced | 1, both timing cases | 20261229-144714-268752-forced1-presweep-band-members-menu.log |

## The new steps can fail

In a scratch copy, opening these screens replaced the history entry, so the phone's Back went to the wrong page. Each edited check failed at its new step.

| Check | Failed at | Log |
|---|---|---|
| band-page-setlists | "the phone's Back returns to the band's Members", and 13 other cases that also depend on Back or follow from it | 20261229-142314-266670-mutant-band-page-setlists.log |
| hold-my-songs | "the phone's Back returns to My Songs". The first version of this edit passed here, so it now also requires `#/songs`. | 20261229-143232-267535-mutant2-hold-my-songs.log, first version 20261229-142733-266986-mutant-hold-my-songs.log |
| phone-layout | "the phone's Back returns to the setlists" | 20261229-142931-267183-mutant-phone-layout.log |

## Search

I searched every file in `scripts/` for Back taps and expectations, `.search-open`, `.shared-setlist-open`, Band settings and the new addresses. Only the three taps above were stale. The other matches are step-backs inside sheets, "Back to ..." links on failed, empty, ended or missing screens, checks that no Back is shown, and the browser's own Back.

## Notes

- Not run: the full `npm run verify`. CI Deep verify on Linux covers it. `hold-my-songs` and `phone-layout` were not run before their edits.
- Five runs stopped at the sign-in wall before any case and are not counted: 20261229-135724-263872, 20261229-140440-264448, 20261229-140440-264450, 20261229-143828-268268 and 20261229-143846-268286. The laptop was at 100% CPU from other work when I checked after the last two.
- pstack: `/pstack:poteto-mode` 0.15.46 loaded, Claude Code adapter read, no subagents.
- Preview address: https://my-lead-sheet-preview.pages.dev. This branch is not deployed there.

## Evidence

Logs are in `C:/Users/guard/cooks/runs/My-Lead-Sheet_band-back-sweep-stale-checks_20261229-135537/tool-logs/`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| Build | `npm run build` exit=0 | PASS | 20261229-135632-263782-build.log |
| P10 closes Band settings by the phone's Back and returns to the band | exit=1 before, exit=0 after | PASS | 20261229-135724-263873-base-band-page-setlists.log, 20261229-140726-264689-cand-band-page-setlists.log |
| hold-my-songs tidy-up re-pinned | exit=0 | PASS | 20261229-143203-267495-repin2-hold-my-songs.log |
| phone-layout case 1 re-pinned | exit=0 | PASS | 20261229-141033-265037-cand-phone-layout.log |
| The three new steps fail when Back goes to the wrong page | each fails at its new step | PASS | the three mutant logs above |
| back-sweep, search, song-info, import-setlist, shared-setlists, band-settings | exit=0 each | PASS | the candidates table |
| hold-members exits 0 | exit=1, 7 cases | FAIL, app bug from the sweep | 20261229-140044-264196-tip-hold-members.log |
| hold-members cause | b505953a exit=0, a trace, and exit=0 with the trial fix | PASS | 20261229-140045-264197-presweep-hold-members.log, 20261229-140610-264599-trace-escape-order.log, 20261229-140546-264547-counterfactual-hold-members.log |
| band-members-menu timing fault is older than the sweep | b505953a with forced delays exit=1, same two cases | PASS | 20261229-144714-268752-forced1-presweep-band-members-menu.log |
| band-members-menu `?s=setlists` failure is the app bug | matching address only | UNPROVEN | 20261229-144944-268884-traced2-tip-band-members-menu.log |
