## HANDOFF
GOAL: Another band can't overwrite or replace a member's offline gig pack by reusing the same gig id.
DECIDED: Opus high. src/gig-pack.ts: packToShow(bandId, gigId) and packsOnPhone(userId, bandId, gigIds) return nothing for a stored pack whose gig.bandId differs from the route's band; downloadPack treats a held pack of another band as absent (replaces it, never merges via packToKeep). Callers pass the band: useGigPack (src/gig-view.tsx:64) gains a bandId parameter used at :80 and in its key (:68); its one caller src/gig-live.tsx:502 passes route?.bandId ?? ""; src/gig-live.tsx:71 passes gig.bandId; src/band-page.tsx:198 passes bandId (one line).
REJECTED: re-keying the gigPacks store or a phone-db migration (M size, later); server-side gig id namespacing.
Ruled out: band-page.tsx beyond line 198; guest pass logic (passGone) unchanged.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-6 (lane 2 B-1): gig ids client-chosen (worker/room-gig.ts:439-442); gigPacks keyed by gig id alone (src/phone-db.ts:23); gig-pack.ts:79-90,117-123,127-135 (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: none visible; pack readers check the band.

# gig-pack-band-check: REPORT

Branch `cook/gig-pack-band-check`, start head f93a0e1 (= origin/mls-int-20261113), final head 659b9a1. Laptop (Windows), Edge as CHROME. Not pushed.

## What changed

Re-read at the start head: `fieldsIn` takes the admin's `gigId` (worker/room-gig.ts:505, `gigIdIn` at :439-442), `gigPacks` is keyed by gig id alone (src/phone-db.ts:23), and `packToShow`/`downloadPack`/`packsOnPhone` read the store by gig id only (src/gig-pack.ts:79-90, 117-123, 127-135). The VET3 finding holds.

- `src/gig-pack.ts`: one private reader, `bandPack(bandId, gigId)`, returns the stored pack only when `stored?.gig?.bandId === bandId`. `packToShow(bandId, gigId)`, `packsOnPhone(userId, bandId, gigIds)` and `downloadPack` read through it. In `downloadPack`, another band's held pack (or a row with no band) counts as none, so `packToKeep(undefined, fresh)` returns the fresh pack and it replaces the row whole; no merge, whatever the other pack's rev. `settleEndedPacks` passes its `bandId` on to `packsOnPhone`, so band A's settle never downloads over band B's pack. `passGone` and `packToKeep` are unchanged.
- `src/gig-view.tsx` (useGigPack only): `useGigPack(me, bandId, gigId)`, key `${me}/${bandId}/${gigId}` (:68), `packToShow(bandId, gigId)` (:80).
- `src/gig-live.tsx`: :71 `packToShow(gig.bandId, gig.gigId)`, :502 `useGigPack(me, route?.bandId ?? "", route?.gigId ?? "")`.
- `src/band-page.tsx`: :198 `packsOnPhone(me, bandId, …)`, one line.
- New `scripts/check-gig-pack-band.ts` and its one `package.json` line.

Nothing on screen changes: no new words, controls or styles, so theme tokens, 44 px hit boxes and the 360 px line rule are untouched. A phone holding the other band's pack under the id now sees what it sees with no pack: "Get ready" on the gig view, and an auto download from the band page.

Commits, oldest first: 87f8493 (check, failing first) · 1288edf (check reads ChordPro titles, test only) · 9e6e4e8 (fix) · 8fe22fb (prettier form for the check, and one doc line back to its old width) · 659b9a1 (ESLint clean check, test only).

## The check: `check:gig-pack-band`

Part 1 bundles the phone's real `src/gig-pack.ts` with IndexedDB swapped for a Map and `api` sent to a real local Worker. It copies the `packPhone` pattern from check:share-revoke. Part 2 runs the real app in headless Edge against a real Worker. Both bands plan a gig under one admin-chosen gig id. Mike (part 1) or Sam (part 2) is on both lineups. Band B's lineup moves twice first, so band B's pack rev is above band A's, which would trip `packToKeep`'s "newer rev wins".

| Case (printed name) | What it proves |
|---|---|
| same gigId two bands: band B's pack under the gig id never shows or stays as band A's pack | A's pack, then B's lands under the id: `packToShow(A)` is null, `packToShow(B)` is B's. Get ready for A brings A's songs only (not B's newer pack, no merge), and the store then holds A's pack whole |
| packsOnPhone for band A ignores a stored band B pack, and band A's settle leaves it alone | `packsOnPhone(A)` lists nothing, `packsOnPhone(B)` lists B's. `settleEndedPacks(A)` makes no call and B's pack stays |
| offline happy: a single-band lineup pack shows from the phone with no signal and no server call | a normal pack shows and lists with every call failing, and zero server calls |
| guest pack: a live pass shows its pack, and a pass the server calls revoked still takes it off the phone | a guest pack shows on gig/open 200; `pass-revoked` → null and the row is gone; an ended pass → null and gone |
| corrupt stored pack with no gig.bandId is treated as absent | a row with no `gig.bandId`, and one with no `gig`, neither shows nor lists. Get ready replaces the corrupt row (rev +50, one song) with the whole pack |
| same gigId two bands, gig page: band A's gig view never shows band B's songs, and Get ready brings band A's | in the app: band B's page downloads B's pack under the id. `#/gig/A/<id>` shows no B title and no song count, and offers Get ready. Tapping it shows "3 songs on this phone", Now = A's first song, the store holds A's pack, and the page has no errors |

### Red on the old code (by name)

Final check (1288edf) against the old `src/` (scratch worktree at 1288edf, `git diff f93a0e1 -- src` empty): exit 1, all six cases FAIL. Log: `tool-logs/20261214-164453-465968-red-final-check-old-src.log` (first-commit run: `…-164240-465805-red-old2.log`, same six).

- The gig-page case is red for the real bug: `band A's gig view shows no band B song (saw The Middle in "Rival Kicks at the Elks… 3 songs on this phone NOW · 1 OF 3 The Middle…`.
- The five node cases are red on the old code too, but partly through the new signatures: old `packToShow(gigId)` reads the band id as the key, and old `packsOnPhone` gets a string for `gigIds` (`gigIds.map is not a function`). The mutations below give each of them a behavioral bite proof.

### Bite proof per case (mutations of the fixed code)

`reports/gig-pack-band-check/mutate.mjs`, run in a scratch worktree at 9e6e4e8. Each mutant takes one guard out, runs the check and puts the file back (`git diff --exit-code` clean after). Logs: `reports/gig-pack-band-check/mutate-M*.log`, summary `mutate-results.txt`, run log `tool-logs/…-mutate.log` exit 0. 7/7 killed:

| Mutant | Red cases |
|---|---|
| M1 packToShow reads the gig id alone | same gigId two bands; corrupt pack; same gigId two bands, gig page |
| M2 packsOnPhone reads the gig id alone | packsOnPhone; corrupt pack |
| M3 downloadPack hands another band's held pack to packToKeep (the old merge path) | same gigId two bands; corrupt pack |
| M4 a row that names no band counts as the band's | corrupt pack |
| M5 a lineup pack asks the server before it shows | offline happy |
| M6 a revoked guest pass no longer takes its pack off the phone | guest pack |
| M7 useGigStage passes no band to useGigPack (caller wiring, gig-live :502) | same gigId two bands, gig page |

Every case has at least one mutant that turns it red, and every mutant turns red a case aimed at it.

## Briefed runs (final head 659b9a1, through `q`)

| Command | Exit | Log |
|---|---|---|
| npm run build | 0 | tool-logs/20261214-164822-466421-final-build.log |
| npm run check:gig-pack-band (run 1/3) | 0 | tool-logs/20261214-164831-466464-final-check-gig-pack-band.log |
| npm run check:gig-pack-band (run 2/3) | 0 | tool-logs/20261214-164849-466502-final-check-gig-pack-band.log |
| npm run check:gig-pack-band (run 3/3) | 0 | tool-logs/20261214-164903-466535-final-check-gig-pack-band.log |
| npm run check:gig | 0 (36 ok, 0 FAIL) | tool-logs/20261214-164918-466568-final-check-gig.log |
| npm run check:ux-gig-view | 0 (18 ok, 0 FAIL) | tool-logs/20261214-164920-466601-final-check-ux-gig-view.log |
| npm run check:gig-end-first-open | 0 (14 ok, 0 FAIL) | tool-logs/20261214-165100-466641-final-check-gig-end-first-open.log |
| npm run check:ux-band-page | 0 (21 ok, 0 FAIL) | tool-logs/20261214-165134-466698-final-check-ux-band-page.log |

`tool-logs/` = `C:\Users\order\cooks\runs\My-Lead-Sheet_gig-pack-band-check_20261214-163823\tool-logs`.

## Lint

package.json has no `lint` script, so goal item 2 has nothing to run. `npm run lint:report` (watch-only, always exits 0) at the head: `lint: 10 errors, 18 warnings; format: 4 files differ`. After 659b9a1 the new check is ESLint-clean and prettier-clean. Running ESLint on the four touched src files gives `25 problems (7 errors, 18 warnings)` at the base f93a0e1 and the same at the head, so the delta is zero. All are pre-existing react-hooks/react-refresh findings. Prettier: gig-view.tsx, gig-live.tsx and band-page.tsx already differ from prettier at the base, with the same counts (4 / 112 lines). band-page goes 78 → 79 because line 198, already a prettier hunk at the base (prettier breaks this call even without the new argument), gains one argument. The brief asks for that change as one line, so I kept it one line.

The only non-zero run of check:gig-pack-band is the failing-first run on the old code (`…-164218-465773-red-old.log`, `…-164240-465805-red-old2.log`, `…-164453-465968-red-final-check-old-src.log`). Red is the point of those runs, and they are not a pass condition.

## Rule flips

None. The check map's MAY-RE-PIN list is empty and no existing check was edited or went red.

## Not done / notes

- The Skill tool refused `pstack:poteto-mode` ("disable-model-invocation", only the user can start it). I worked the brief without it.
- `passGone` still drops by gig id alone, as the brief rules. A revoked band A guest pass would also drop band B's pack under the same id. The next open of B's gig or band page downloads it again. Within scope as briefed, but worth a line in the re-key follow-up (REJECTED: M size, later).
- The store is still keyed by gig id, so a member of both bands holds one of the two packs at a time: whichever band's page or gig they opened last. Each band only ever sees its own songs.
- No WATCH checks were run (laptop rule: run only the new cases and the briefed checks). CI Deep verify is the gate for the rest.
- EDGE-CASES row: `reports/gig-pack-band-check/EDGE-CASES-row.md`, claimed as EC-226 (EC-225 went to signed-out-session-probe, PR 251; grep before pasting).
- The scratch worktree under %TEMP% was removed (junction dropped with `cmd rmdir` first; node_modules intact, 138 entries).

## EVIDENCE

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| no cross-band pack | check:gig-pack-band "same gigId two bands" (node) and "same gigId two bands, gig page" (app): ok on 3/3 runs at 659b9a1; red on the old src; M1, M3 and M7 kill them | PASS | tool-logs/20261214-164831-466464-final-check-gig-pack-band.log, …-164849-466502-…, …-164903-466535-…; red: tool-logs/20261214-164453-465968-red-final-check-old-src.log |
| list filter | check:gig-pack-band "packsOnPhone for band A ignores a stored band B pack…": ok 3/3; M2 kills it | PASS | same three logs; reports/gig-pack-band-check/mutate-M2.log |
| offline pack unchanged | check:gig-pack-band "offline happy…": ok 3/3, zero server calls; M5 kills it | PASS | same three logs; reports/gig-pack-band-check/mutate-M5.log |
