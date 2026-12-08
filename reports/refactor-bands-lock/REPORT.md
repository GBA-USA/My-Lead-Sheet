## HANDOFF
GOAL: Tests-only lock for the bands split: one browser band walk in check:e2e-walks covering every bands.tsx section.
DECIDED: Terry card t1381s6568 (Dec 7 4:33 PM ET). Opus high. B1, lane B (GBA); starts after eff-codes-flake and eff-ci-shards-retry finish. Base origin/mls-int-20261113. No product code changes.
REJECTED: product code changes; asserting source text instead of behaviour.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 3 row B1.
NEEDS TERRY: none
Context budget: 200K

Status at hand-off: done. Branch `cook/refactor-bands-lock`, walk commit 60095c0 on base 17eb39c (origin/mls-int-20261113), report commit after it. Not pushed. A proposed EDGE-CASES row (below) is ready to paste; this cook's write jail does not cover `cooks/EDGE-CASES.md`.

# refactor-bands-lock (B1): band walk in check:e2e-walks

## What changed

One file: `scripts/check-e2e-walks.ts` (+202 / -1; the one removed line is the final pass message, "four walks" -> "five walks"). No product code changed, and neither did `src/test-driver.ts`: the driver's `ui.press` / `fill` / `until` reach every band control by its accessible name, as PLAN.md decision 9 expected.

Walk 5 runs at both Fold 7 sizes (344x882 folded, 884x1104 unfolded), signed in as walk 1's player, using walk 2's songs and walk 3's "Walk Set":

1. **Bands tab** (`BandsTab`): with no bands it shows "No bands yet. Make one, or scan a bandmate's code."
2. **New band** (`BandsSheet` list view): + New band, type the name, Create band. The sheet closes and the band opens on Members (`#/band/<id>?s=members`), with the name in the header and the tabs Songs, Setlists, Chat, Gigs, Members. A bandmate then joins through the invite code on their own phone.
3. **Each section** (`BandScreen` `sections`): every tab press checks the address `?s=<section>`, the one selected tab, and `bandSectionsShown()`, which must list that section and no other. Each section is known by something only it shows: Songs by "Band songs stay here.", Setlists by "+ Share a setlist", Chat by the inline band room, Gigs by its gig cards or "No gigs planned yet.", Members by the member list.
   - Members: the maker alone, as admin.
   - Songs: "No songs yet. Share one from My Songs."
   - Setlists: + Share a setlist, pick Walk Set, Public, Share. The notice reads "Shared Walk Set as Public." and the row lists the songs in their saved order.
   - Songs again: the set's three songs came in with it.
   - Chat: a typed line is sent, shows with no "Waiting for signal", and the bandmate's phone reads it from the server.
   - Gigs: no cards, "No gigs planned yet."
4. **Plan a gig** (`PlanGig`): Plan a gig on Gigs sends the player to Setlists with "Pick a setlist below, then tap Plan a gig."; the row's Plan a gig opens `#/band/<id>/plan/<gig>?setlist=<set>`; the form says "From Walk Set"; Gig name and Date are filled; Send to band lands on Gigs with "Sent Walk Night at the Mill to the band." and exactly that one card.
5. **Back out**: a second plan opens blank, gets a name, and Cancel returns to the band page with still only one gig. Then the header's Back goes to `#/bands`, whose row reads "Walk Band <tag>Admin · 2 members".
6. **Read what was saved**: reopening the band returns it to Gigs. After a reload Gigs still shows the one gig, and the server's `gig/list` holds `[name, date, set, lineup of both members]`. Members lists the maker as admin plus the bandmate; Setlists still has Walk Set, Chat still has the line, Songs still has the three songs. There is no error text and there are no page errors.

The twin, "walk 5 band twin: a signed-out visitor opens the band link, closes the sheet and continues", runs both sizes on a fresh phone with no cookies or storage:
- It opens the invite link `<origin>/c/<code>`; the sign-in sheet shows; Close closes it, with no sheet or dialog left. The visitor is still signed out, and My Songs lists songs.
- `#/band/<id>?s=gigs` opened signed out shows only "Sign in to see your bands." There is no band page, and the band name, gig name and chat line appear nowhere on the page.
- Sign in opens the sheet; Close closes it again on the same address. The Bands tab also asks to sign in.
- The server still lists 2 members: the link joined no one.

## Mutation (shown here, not committed)

The brief's mutation turns BandScreen's section switch so Gigs renders Members (`src/bands.tsx:715`):

```diff
-        {sections[section]()}
+        {sections[section === "gigs" ? "members" : section]()}
```

Result: `exit=1`, `FAIL walk 5 band @ Fold 7 folded 344x882: Gigs shows its own section and no other`, the same at 884x1104, `check:e2e-walks: 2 failed` (tool-logs/band-walk-mutation.log lines 27, 39, 66). Every other walk stayed ok. `git checkout -- src/bands.tsx` restored the file and `git status --porcelain` was empty.

An extra mutation, beyond the brief, so the signed-out twin is proven to bite as well. The signed-out band page's Sign in button does nothing (`src/bands.tsx:314`):

```diff
-      <button type="button" className="live-launch bands-tab-button" onClick={onSignIn}>
+      <button type="button" className="live-launch bands-tab-button" onClick={() => void onSignIn}>
```

Result: `exit=1`, `FAIL walk 5 band twin: ... @ Fold 7 folded 344x882: not idle: no .account-sheet[data-step=start] within 10000 ms`, the same unfolded (tool-logs/band-walk-signed-out-mutation.log lines 28, 40). The file was restored the same way.

## Cook lessons, proved

- **paperwork**: this REPORT starts with the HANDOFF and ends with the EVIDENCE table. Each log has the exact name the brief gives, in the run's tool-logs. There is no FIX-PROOF.txt, because this is a first cook, not a fix round. A ready-to-paste EDGE-CASES row is below.
- **weakened-check**: `git diff origin/mls-int-20261113...HEAD | grep '^-[^-]'` prints one line, the final pass message (four -> five walks). No assert, case or timeout was removed or loosened, and 55 added lines carry asserts.
- **cap-after-build**: the walk was committed (60095c0) right after its first green run, before any mutation or proof work.
- **stale-ui**: the walk reads saved state on a second screen and a second phone. The Bands list row shows "2 members" after the bandmate joined on their phone. The bandmate's phone reads the chat line from the server. After a reopen and a reload, Members shows the bandmate and Gigs the gig.
- **state-machine**: covered transitions are a Cancel partway through a plan (no gig made, and the next plan opens blank with no leftover draft), a reload on Gigs, Back then reopen (the band returns to the last section), and the signed-out sheet opened and closed twice.
- **hit-target**: every control the walk taps is found by its accessible name (Close, Sign in, Plan a gig, Send to band, Cancel, Back, the five tabs), so a control that loses its name turns the walk red. The 44 px box is not measured here, under the brief's "no UI pixel pins on Windows" rule.

## Notes

- **poteto-mode**: the brief asks to load `pstack:poteto-mode` first. The Skill tool refuses it (`disable-model-invocation`: "Ask the user to run /pstack:poteto-mode themselves"), so I worked the brief directly.
- **Where it ran**: on this laptop, using Edge (`CHROME` = msedge.exe) on Windows with the launcher's mute import and no path shim; the check builds its root with `fileURLToPath`. The box verify uses Chrome on Linux. The fresh worktree had no `node_modules`, so `npm ci` ran first.
- **Lint**: package.json has no `lint` script, so that gate does not apply.
- **Timing**: walk 5 takes about 4-5 s plus about 1 s for the twin per size. The whole check took about 25 s of walk time in each of 3 green runs, plus 2 mutation runs. All 3 green runs passed with no rerun.
- **Observed, not changed**: an open band page does not refetch Members when someone joins while it stays on screen; the band is re-read only when the page view changes or the page remounts (`src/bands.tsx:464`). The walk therefore reads Members after the reopen and does not pin the stale list. That is product behaviour and out of this tests-only scope.
- **For B5 (bands split)**: walk 5 pins behaviour through class names and visible words (`.band-page`, `.band-tabs`, `.bands-members`, `.band-library-*`, `.gig-card`, `.room[data-inline]`, `.plan-gig`, `.bands-tab`, `.bands-sheet`). An extract that keeps markup the same keeps it green.

## Proposed EDGE-CASES row (ready to paste)

Use the next free id. Grep showed EC-79 as the last landed row, and EC-80 may be held by #192's pending row.

| EC-81 | A refactor that moves band screens (bands.tsx split) can wire a section tab to the wrong body, or lose the signed-out way out of a band link, with every unit check still green. | B1 refactor-bands-lock (Dec 7), lock before B5 refactor-bands-split | check:e2e-walks walk 5: each tab shows its own section and no other; plan, cancel, back out, reopen, reload and read the gig from the server; twin: a signed-out band link closes and continues. Mutation "Gigs renders Members" turns it red. | Any cook that edits src/bands.tsx, band-library.tsx, gig-plan.tsx, next-gig-card.tsx, src/route.ts band routes, or splits band screens into new files. |

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| walk covers band screens | check:e2e-walks band walk green at base -> tool-logs/band-walk.log | `q: [band-walk] exit=0`; 22 ok, 0 FAIL; `ok   walk 5 band @ Fold 7 folded 344x882` (line 14), `@ Fold 7 unfolded 884x1104` (line 25); `check:e2e-walks passed: five walks and their failure twins` |
| walk bites | BandScreen section switch mutated (Gigs renders Members) turns it red; shown in REPORT, not committed -> tool-logs/band-walk-mutation.log | `q: [band-walk-mutation] exit=1`; `FAIL walk 5 band @ ...: Gigs shows its own section and no other` at both sizes; file restored, tree clean |
| signed-out path | signed-out visitor opens the band link, closes the sheet and continues -> tool-logs/band-walk-signed-out.log | `q: [band-walk-signed-out] exit=0`; `ok   walk 5 band twin: a signed-out visitor opens the band link, closes the sheet and continues` at both sizes (lines 15, 26); the extra mutation turns it red (tool-logs/band-walk-signed-out-mutation.log, exit=1) |
| build | `npm run build` | `q: [build] exit=0` (tool-logs/20261207-215016-1764320-build.log) |
| scope | `git diff --stat origin/mls-int-20261113...HEAD` | `scripts/check-e2e-walks.ts` plus this report only |
