## HANDOFF
GOAL: In the ☰ menu, Bands expands to the player's bands, and each band expands (indented, with a left rule) to Setlists, Chat, Members and, for a band the player created, Invite.
DECIDED: Written by gemini-4-neon-high via Antigravity (batch bands-redesign-20261222, wave 3) on base bacde9a. Fix round by Claude after the laptop check of PR #301 failed at 4bc4ed5.
- Each row has two controls: the name goes to the screen, a separate 44 px toggle opens the branch without navigating.
- Bands is open by default in the Bands section, and the active band on its own screen. State resets when the menu closes.
- Addresses come from `bandMenuHref`. The unread count comes from App's inbox with no new request.
- The list comes from `GET /api/bands` when the menu opens and is cached in memory per user id.
- A refresh that fails keeps the cached list. A failed refresh is no signal, an error status, or a 200 reply with no `bands` array.
REJECTED: new API endpoints; error text that blocks the menu; Invite for a player who did not create the band.
Ruled out: breaking `openSection("bands")` in `scripts/nav-shell.ts`.
DONE MEANS: each row of the EVIDENCE table passes.
SOURCE: `cooks/briefs/BRIEF-bands-menu-tree.md`, `cooks/briefs/BRIEF-fix-pr301.md`.
NEEDS TERRY: none for this fix. The Invite row still does not open Invite, see Open items.

The cook left no report, and I found no local logs from its runs. Everything below was run in the fix round, or comes from CI Deep verify, and says which.

## Exact failing items
- [x] **P2 CLASS=other: a failed refresh with a cached list has no test.** FIXED in 95ac66b (tests), 6f32c09 (product) and 7b22c42 (test isolation). Proof: `check:nav-bands-tree` T12 and T13.
  - T12 opens the menu with a cached list while `GET /api/bands` is offline, 500, 429, or a 200 Wi-Fi sign-in page.
  - T13 leaves the menu open across the `online` event and expects the list to update in place.
  - T12 found a product bug that the finding did not name. `api()` returns `{}` for a 200 reply that is not JSON, and `src/nav-bands.tsx` stored that as an empty list. The player's bands became "No bands yet.". Such a reply now counts as a failed refresh.
  - The finding's own cases (offline, 500, `online`) were already green at 4bc4ed5, because that code was right. The two mutants the finding describes now turn T12 and T13 red.
- [x] **P2 CLASS=paperwork: the cook's report files are missing.** FIXED in the commit that adds this file and `EDGE-CASES-row.md`.
  - Not done: the row in `cooks\EDGE-CASES.md`. That file is outside the folders this run may write to. The row to paste is in `EDGE-CASES-row.md`.

## Making the bug impossible
- Types: the reply is now `{ bands?: BandSummary[] }`, so TypeScript refuses to store `reply.bands` without a check.
- Check: T12 is red at 4bc4ed5 and green at 7b22c42. The type alone would still allow `?? []`, which is why the check is the guard named in FIX-PROOF.txt.

## Red, then green
Logs are under `C:/Users/guard/cooks/runs/My-Lead-Sheet_mlsb-ux-bands-menu-tree-fix_20261225-184602/tool-logs/` (`LOGS` below).

| Product code | Check version | Exit | Red cases | Log |
|---|---|---|---|---|
| bacde9a (base) | 6f32c09 | 1 | Every case that needs the tree: T1 (bands, empty), T2 to T5, T6 (kept), T7 to T13, all UI proof | `LOGS/bite/base.log` |
| 4bc4ed5 (failed head) | 95ac66b | 1 | T12 | `LOGS/20261225-184933-103529-check-red-head.log` |
| 4bc4ed5 (failed head) | 7b22c42 | 1 | T12 | `LOGS/bite/failed-head.log` |
| 7b22c42 | 7b22c42, run 1 | 0 | none | `LOGS/20261225-190050-103913-check-final.log` |
| 7b22c42 | 7b22c42, run 2 | 0 | none | `LOGS/bite/final-head.log` |
| 7b22c42 | 7b22c42, run 3 | 0 | none | `LOGS/20261225-190328-104052-check-shots.log` |

On base, T6 (signed out) and T1 (guest pass) are green. They assert that something is absent, and base has no tree. The T6 mutant below shows T6 can fail.

## Bite proof
Each mutant ran in its own temp copy of 6f32c09. T13 was run again at 7b22c42. One line per mutant is in `LOGS/bite/summary.txt`.

| Mutant | Target case | Also red |
|---|---|---|
| A failed read clears the cache and re-renders | T12 red | none |
| No `online` listener (7b22c42) | T13 red | none |
| Invite shown when `created` is missing | T1 red | T2, T3 |
| Every sub-row links to Setlists | T2 red | T3, T5 |
| No reset when the menu closes | T3 red | T1, T4, T5, T9, T11 to T13, T10, UI proof |
| No `aria-current` on sub-rows | T4 red | none |
| Unread count always 0 | T5 red | none |
| Asks for bands while signed out | T6 red (both) | T9, T11 to T13 |
| Offline first open shows an empty tree | T7 red | none |
| Cache not tied to the account | T8 red | none |
| No refresh when a list is cached | T9 red | T1, T2, T4 to T6, T10 to T13 |
| 40 px toggle | T10 red | UI proof |
| Toggle not reachable by Tab | T11 red | none |

## Checks run
| Check | Where | Result |
|---|---|---|
| `npm run build` | fix round, 7b22c42 | exit 0, `LOGS/20261225-190050-103912-build-final.log` |
| `check:nav-bands-tree` | fix round, 7b22c42 | exit 0, three runs above |
| `check:nav-hamburger`, `check:a11y-basics`, `check:one-copy`, `check:ux-theme-tokens`, `check:tabs-session-end`, `check:account-signout-handles` | CI Deep verify run 51817346315 at 4bc4ed5 | each exit 0 on attempt 1, `LOGS/ci-deep-51817346315.log` |

The six CI checks were not run again after the fix, as the fix brief asks. The full suite runs at the merge gate.

## UI proof
`check:nav-bands-tree` "UI proof" walks 360, 390, 768, 1024 and 1280 px, light and dark, with Bands closed, open, and one band open, for 1, 3 and 20 bands. Each state has tap boxes of at least 44 px, no sideways scroll, the panel inside the screen, and sub-rows indented with a left rule. All pass at 7b22c42.
Screenshots at 390 px are in `LOGS/ui/`. I looked at 3 bands light and 20 bands dark, and both match the brief.

## Rule flips
None. The PR changes no existing check. It adds one `check:` line to package.json and one new check file. After its first commit the cook changed that new file once: the UI proof opens the menu once per theme instead of once per state, with the same asserts. The fix round only adds T12 and T13.

## REPIN-NEEDED
None.

## Open items (not touched, the fix brief limits this round to the two failing items)
- The Invite row does not open Invite. `bandMenuHref(id, "invite")` in `src/route.ts` gives `?s=invite`, which no route reads. The plan says `?s=members&invite=1`. The verifier asks for a named owner.
- When that address changes, `activePartOf` in `src/nav-bands.tsx` will mark Members, not Invite.
- The band Setlists address redirects to `#/setlists?band=<id>`, so the menu shows Bands closed there. band-page-setlists changes that route.
- `api()` has no timeout. A stalled read blocks nothing in the menu.

## Edge cases
See `EDGE-CASES-row.md`.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| tree structure, creator-only Invite, bandMenuHref | check:nav-bands-tree T1, T2, T3 | PASS (Invite's own address is an open item) | `LOGS/20261225-190050-103913-check-final.log` |
| default open, aria-current, unread count | check:nav-bands-tree T4, T5 | PASS | `LOGS/20261225-190050-103913-check-final.log` |
| signed out, offline, account switch, removed | check:nav-bands-tree T6, T7, T8, T9 | PASS | `LOGS/20261225-190050-103913-check-final.log` |
| failed refresh keeps the cached list; back online updates the open menu | check:nav-bands-tree T12, T13 | PASS | `LOGS/20261225-190050-103913-check-final.log`, `LOGS/bite/failed-head.log` |
| 20-band scroll, 44 px targets, keyboard | check:nav-bands-tree T10, T11 | PASS | `LOGS/20261225-190050-103913-check-final.log` |
| nothing else broke, before the fix | CI Deep verify run 51817346315 at 4bc4ed5 | PASS | `LOGS/ci-deep-51817346315.log` |
| nothing else broke, after the fix | build at 7b22c42; full suite at the merge gate | UNPROVEN until the merge gate | `LOGS/20261225-190050-103912-build-final.log` |
