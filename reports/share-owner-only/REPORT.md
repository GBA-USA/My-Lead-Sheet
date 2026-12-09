## HANDOFF
GOAL: Only the owner edits or removes a band song or band setlist. A downloaded gig pack stays whole until its gig ends.
DECIDED: Opus high (hard gate: permissions, Worker data path). After acct-setlist-refs.
REJECTED: a schema change (stop and ask); admin edit or admin remove; a pack rev bump on unshare.
Ruled out: friend shares (cook 4); hold menus.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: worker/room-library.ts:179-183, :654-719; worker/room-gig.ts:362-365; src/band-library.tsx:444, :465; src/band-page.tsx:185-193, :497-498; src/App.tsx:297-299.
NEEDS TERRY: none
Decisions locked (planning grill): only the owner edits or deletes, admins included; shared is read-only; own key per player; a downloaded offline copy stays usable until the gig ends.
Context budget: 200K

**Status, Dec 9 2026:** done, with self-check fix pass 1. Branch `cook/share-owner-only`. Commits: a49c450 (tests, red), 392acb0 (fix), then this report. Fix pass 1: 9cb2517 (3 new cases, red), e990205 (fix), then this report's "Fix pass 1" section. Fix pass 2 (PR #206 laptop verify FAIL at a1441ba): 317be05 (2 new cases, red), 97ce6a4 (fix), then this report's "Fix pass 2" section. Nothing pushed.

# share-owner-only

## What changed

**Worker** (`worker/room-library.ts`, `worker/room.ts`)
- `editable` now allows only the sharer. Admins no longer edit another member's item. Both checks share one guard, `owned`: it checks membership first, then answers null for a missing row or `403 not-yours` for someone else's.
- `POST /api/bands/library/unshare-song` `{ bandId, songId }` and `POST /api/bands/library/unshare-setlist` `{ bandId, setlistId }`:
  - Only the sharer may call them; anyone else, admins included, gets 403 `not-yours`. A non-member gets 403 `not-a-member`, a signed-out phone 401.
  - The id goes through `idIn`: text of 64 chars or fewer, otherwise 400 `bad-request`.
  - Every SQL value is a `?` binding.
  - An item that's already gone answers `{ ok: true }`, so the same call twice is ok.
- Unshare-setlist also deletes the sharer's own band songs in that setlist that no other band setlist uses. Songs other members shared stay.
- A removed song also leaves every band setlist that held it (its `rev` goes up by 1). This keeps the existing rule that a setlist only points at band songs (`bandSongsOnly`, and the export/import check `songIds.every(...)`).
  - Gigs keep their own `song_order`.
  - The gig pack already leaves out a song that's no longer in the band (`room-gig.ts:362-365`).
  - No pack rev bump: the played-ids fingerprint keeps the removed id, and the case checks the rev doesn't move.
- `shares` rows are kept, so lineage for copies made earlier stays whole. No schema change: no table, column or index was added.

**Phone**
- `src/band-library.tsx:444` and `src/band-page.tsx:498`: Edit shows only when `sharedBy === me`. The `not-yours` message now reads "Only the person who shared it can change it."
- `src/gig-pack.ts` `packToKeep(held, fresh, order)` is the one pure rule:
  - An older rev never replaces a newer one. This was already the rule; it now lives in this function.
  - Until the new pack says the gig ended, a chart in the held pack stays if its song is still in the gig's order, even when the new pack lacks it.
  - After the end, only the new pack's charts stay, so the unshared charts are deleted.
  - With no order passed, the held order counts only when the pack rev didn't move.
- `downloadPack` reads the order from the pack itself (`songIds`, added in fix pass 1). No caller passes it any more.
- `src/App.tsx:297-299` (own key) needed no change. A band song is `locked`, so a key change stays on that phone and is never sent. The new guard case proves it in the real app.

## Rule flips (existing checks, only from "admin may" to "admin refused")

| File:line | Before | After |
|---|---|---|
| scripts/check-band-library.ts:144-145 | an admin's edit of Dana's setlist answers 200 "Warmup" | the same call answers 403 `not-yours`, and Dana's setlist keeps its name (only :145 changed; :144 is the same call) |
| scripts/check-band-library.ts:163 | "only the sharer or an admin edits" | "only the sharer edits, not even an admin" |
| scripts/check-band-library.ts:314 | Mike, now an admin, edits Sam's setlist: 200 | Mike gets 403 `not-yours`, and on the same line Sam makes that identical edit from his own session (fetch in the page) |
| scripts/check-ux-band-page.ts:364 | case name "Edit only for admin or sharer" | "Edit only for the sharer, not an admin" |
| scripts/check-ux-band-page.ts:393 | "the admin gets Edit and Plan a gig" on Sam's own Trio set | the same assertion, now named "the admin who shared it". New lines 394-407 replace it: Mike joins Sam's Trio and shares a setlist. Sam, the admin, gets Plan a gig but no Edit in its view or its Setlists row |

The rule-flip lines touch nothing else:
- In check:band-library, the :314 change keeps the stale-edit coverage after it (:315-:320). That part needs someone to change the setlist while Sam's editor is open. The admin can't any more, so Sam's other session makes the edit, and `renamed.body` holds what it saved.
- The message at :318 ("the server kept Mike's edit") still says Mike. Its assertion checks only the name, and I left the line alone because it's outside the named lines.
- The ux-band-page additions land on lines 393-407, past the brief's :364-393. They replace line 393 and add no other edits.

## Tests (commit 1 red by name, then green 3 runs)

At a49c450, without the fix, `check:share-revoke` was red on 4 of 5 cases by name (q log `20261209-162638-449-red3.log`):
```
FAIL admin edit and admin unshare get 403: the admin can't edit Dana's setlist
FAIL unshared setlist is gone for the band: Dana unshares Friday set ({"error":"not-found"})
FAIL a second unshare is ok, and SQL text or a long id changes nothing: unshare-setlist "x' OR '1'='1" answers ok
FAIL 500 seeds: held chart stays until the gig ends: src/gig-pack.ts exports packToKeep(held, fresh, order)
ok   member key changes no other copy
```
- "member key changes no other copy" is a guard of behaviour that already worked: the decision "own key per player" was already true in code. It passes before and after. No source mutation exists that would make a key change write to the band, so this case's proof is that it runs the real app and sees no write.
- check:band-library at a49c450: `exit=1`, "the admin is refused on a member's setlist, and it keeps its name" (actual `[200, undefined, 'Warmup']`).
- check:ux-band-page at a49c450: `exit=1`, "FAIL ... Edit only for the sharer, not an admin: the admin gets Plan a gig but no Edit on a member's setlist (["Live","Edit","Plan a gig","Back"])".
- One fix to my own new case after a49c450 (the 392acb0 commit message says so): "the server's pack now has..." first expected only Terry's chart. Shared Groove stays in the band because Sunday set uses it, so the expected list is now `[Shared Groove, Chain Breaker]`. The unshare rule is unchanged. That case was red before the fix anyway, since packToKeep didn't exist.

At 392acb0 there were three runs in a row, each `exit=0` with 5 ok (`green-run1..3`).

## Mutation proof (`%TEMP%\sor-mutate.mjs`, a scratch worktree at 392acb0, since removed)

| Mutation | Result |
|---|---|
| M1 admin may edit again (`owned` lets an admin through) | RED: admin edit and admin unshare get 403 |
| M2 a non-sharer's unshare silently ok | RED: "the admin can't unshare Dana's song" |
| M3 setlist unshare keeps the only-here songs | RED: unshared setlist is gone for the band |
| M4 setlist unshare ignores other setlists | RED: unshared setlist is gone for the band |
| M5 the fresh pack always wins (old behaviour) | RED: `seed 4: held chart song_4 of the gig's order was removed (...)` |
| M6 kept charts survive the end | RED: `seed 10: after the end, a chart the server no longer has was kept (...)` |
| M7 ids over 64 chars accepted | RED: "an id over 64 characters is refused" |
| M8 a held chart outside the gig's order kept | RED: `seed 4: song_0 is not in the gig's order (...)` |

The first run of M3 and M4 only broke `tsc` (unused `used`), which is a crash, not a catch. They were rewritten to keep `used` read, and both then went red on the named case. The seeded loop prints the failing seed, as M5, M6 and M8 show.

## Briefed checks (laptop, through q)

All of these ran at 392acb0 except the build, which ran on the same tree before that commit:
- `npm run build`: exit=0 (`build1`)
- `npm run check:share-revoke`: exit=0, 3 runs
- `npm run check:band-library`: the first run, `exit=1`, failed at :296 "the setlist is on the band's Setlists". That step comes before any flipped line, and the run overlapped my mutation runs. The one rerun with nothing else running gave `exit=0`, with every case ok including the flipped :145 and :314 paths (`band-library-rerun`). CLAUDE.md rule 5: one rerun tells flake from regression. The step reads the rows right after the notice, so under load it's a timing race. My change doesn't touch it.
- `npm run check:ux-band-page`: exit=0
- `npm run check:sql-audit`: exit=0 ("all sql-audit checks passed")
- `npm run check:gig-plan`: exit=0
- Lesson checks: `npm run check:mirror` exit=0, `npm run check:setlist-builder` exit=0
- `npm run lint`: package.json has no `lint` script, so there's nothing to run.

The final re-proof after this report's commit is in the transcript.

### lint:report (the only lint-like script; it always exits 0 and prints counts)

At 17fe905 it read `lint: 12 errors, 12 warnings; format: 8 files differ`. I compared ESLint's error set and Prettier's result per changed file, base (merge base 9ca9316) against head. The only errors the branch added were 2 unused variables in the new `scripts/check-share-revoke.ts` (`_id` :35, `sunday` :119), and that file was also the only Prettier diff the branch added. The session-2 fix commit renames `_id` to `seedId` (plus `void seedId`), drops the unused `sunday` binding (its setlist is still shared, which the case needs), and Prettier-formats only that file. A whitespace- and trailing-comma-normalized compare with HEAD reads identical apart from those two edits: 44 asserts before and 44 after, and no case changed. After the fix, `check:share-revoke` passed 3 of 3 runs (exit=0, logs `lintfix-share-revoke-1..3`), and lint:report reads `lint: 10 errors, 12 warnings; format: 7 files differ`.

| File | ESLint errors base / head | Prettier base / head |
|---|---|---|
| scripts/check-share-revoke.ts (new) | - / 0 (was 2) | - / clean (was differs) |
| scripts/check-band-library.ts | 1 / 1, same set | differs / differs |
| scripts/check-ux-band-page.ts | 3 / 3, same set | differs / differs |
| src/band-library.tsx | 4 / 4, same set | differs / differs |
| src/band-page.tsx | 2 / 2, same set | differs / differs |
| src/gig-pack.ts | 0 / 0 | clean / clean |
| worker/room-library.ts | 0 / 0 | differs / differs |
| worker/room.ts | 0 / 0 | differs / differs |
| package.json | n/a | differs / differs |

Every remaining error and format diff was already there at base. Clearing them would mean reformatting whole files or editing lines that aren't the brief's named lines, and the brief forbids both. The branch's lint delta is zero.

How big a clean report would be (`prettier <file> | diff`, changed lines): package.json 350 for a 175-line file (every line), check-band-library.ts 268 of 358, check-ux-band-page.ts 1336 of 560, band-library.tsx 1033 of 467, band-page.tsx 1133 of 538, room-library.ts 1635 of 771, room.ts 1308 of 633. That rewrites whole files the brief allows one line in (package.json) or named lines only (the two checks). package.json alone changed in 20 int commits, and every sibling cook adds a line to it. So the rewrite would conflict with every open cook. It belongs in a separate lint-cleanup branch off mls-int-20261113, not in this one. There's no `lint` script (`npm run lint`: `Missing script: "lint"`).

## Cook lessons

- check:mirror and check:setlist-builder: both exit=0 before the report commit (see above).
- paperwork: the report lives at `reports/share-owner-only/` with FIX-PROOF.txt, and starts with the HANDOFF and ends with the evidence table. A ready EDGE-CASES row is below, since cooks/EDGE-CASES.md is outside this brief's owned files.
- weakened-check: no check was removed, skipped or loosened. Each flip is stricter (200 became 403), and the stale-edit coverage at :315-:320 still runs.
- cap-after-build: code was committed (392acb0) before any proof runs, and the tree was clean.
- stale-ui: no new screen state. Edit visibility comes from the `sharedBy` each library load already carries. There's no phone Unshare button (see Not done), so no second screen to update.
- hit-target: no new tappable control was added. `check:ux-band-page` "every row and button is 48 px" still passes.

## Not done, and why

- **No phone Remove button.** The brief's "What the player sees" names only Edit visibility. The unshare routes are server-side and proven by API. A Remove control, with its 44 px hit box and two-screen update, is a follow-up.
- **Fix pass 1 nits (P3), left as they are.** `fuzzKeep` still never passes `order = null` and never puts a fresh song outside the order (`scripts/check-share-revoke.ts`). The new "no order" case covers a null order end to end on a real pack instead. `scripts/check-band-library.ts:314` still does a second fetch inside one assert line through `renamed.body =`. Splitting it would edit a flipped line again, for readability only.
- The earlier "when the kept charts get deleted" and "gig-view.tsx and gig-live.tsx get no order" bullets are fixed in fix pass 1 (see below).

## Process notes

- The Skill tool refused `pstack:poteto-mode` (disable-model-invocation, user-invoke only). I worked the brief directly.
- No writes were blocked by the path jail. The scratch worktree was under `%TEMP%\sor-red` and has been removed.
- CLAUDE.md and the Nov 13 plan: no disagreement found for this change.

## Fix pass 1 (self-check)

The self-check found 3 P2s (VERIFY.md). Each one got a check:share-revoke case first. Test commit 9cb2517 is red on all 3 at 8125b8f, and each fails at its last assert with its setup steps green (q log `tool-logs/20261209-170328-1281-red-share-revoke.log`, exit=1):
```
FAIL an unshare takes the chart's hidden duplicates too: Night Bus is gone, with no hidden duplicate in its place
FAIL a pack downloaded with no order keeps a held chart of the gig's order: Count Off stays on Mike's phone until the gig ends
FAIL once the gig ends the band page drops the unshared chart from the phone: timed out waiting for the phone's pack to say ended and hold only Pocket Groove
```
At fix commit e990205 all 8 cases pass (`tool-logs/20261209-170524-1224-green1-share-revoke.log`, exit=0). `tsc -p worker` and `tsc -p .` both exit=0.

| Finding | Case | Fix |
|---|---|---|
| P2-1 `removeSong` deleted one `song_id`, so an unshare left the chart's hidden duplicate showing | "an unshare takes the chart's hidden duplicates too": Night Bus (unshare-song), Slow Burn (unshare-setlist takes both rows), Late Shift (another setlist plays the chart by its hidden id, so the chart stays) | `worker/room-library.ts`: `removeSong` loops over `chartSongIds`, the row plus every stored row that collapses onto the chart. `unshareSetlist` judges "used by another setlist" by chart (`chartSongIds(...).some(used.has)`) |
| P2-2 the gig view's Get ready and `gig-live.tsx` called `downloadPack` with no order, so a lineup change after an unshare dropped a held chart of the order | "a pack downloaded with no order keeps a held chart of the gig's order": the real `downloadPack`, bundled with esbuild over a Map, as gig-view and gig-live call it. Unshare Count Off, add Dana to the lineup (rev rises), re-download with no order | The pack carries its own order. `worker/room-gig.ts` `Pack` and `pack()` gain `songIds` (the gig's played order, songs no longer in the band included). `src/gig-pack.ts` `downloadPack` drops its `order` parameter and uses `fresh.songIds` |
| P2-3 nothing fetched a pack after its gig ended, so the kept chart stayed for good | "once the gig ends the band page drops the unshared chart from the phone": the real app in Edge, reading IndexedDB. Count Off stays before the end, Terry ends the gig, and a visibilitychange makes the band page look again | `src/gig-pack.ts` new `settleEndedPacks`: for each ended gig whose held pack still says on, it re-downloads, and `packToKeep` returns the ended pack. A refusal (other than 401, offline or 5xx) drops that gig's pack. `src/band-page.tsx` `loadGigs` calls it for `past` |

Why `worker/room-gig.ts` was touched: with the order on the pack, every caller of `downloadPack` is safe, whatever it knows. The other route was editing gig-view.tsx and gig-live.tsx, which this brief doesn't own, and gig-view's `opened` can still be null when Get ready is tapped, so it had no order to pass. The band-page callers lost their `item.songIds` argument in the same commit, and the parameter is gone (no second way to pass an order).

How far P2-2 reached in today's app: the gig view shows Get ready only when the phone holds no pack (`gig-view.tsx:254`, `pack === null`), and gig-live downloads only when it holds none (`held ?? downloadPack`, `gig-live.tsx:72`). So P2-2 bit only after a failed `packToShow` read. It's now impossible by data, whatever the caller.

`packToKeep` keeps its 3-argument signature, so the existing 500-seed fuzz and its asserts run unchanged. No existing assert was changed. The browser part of the check makes one `appPage(site)` before both browser cases. It was hoisted out of "member key changes no other copy", and that case's asserts didn't change.

Files touched: `scripts/check-share-revoke.ts` (9cb2517), `worker/room-library.ts`, `worker/room-gig.ts`, `src/gig-pack.ts`, `src/band-page.tsx` (e990205). The EDGE-CASES row for this round is in `reports/share-owner-only/EDGE-CASES-row.md`.

Proof runs for this round come after this paperwork commit (runner rule), in "Fix pass 1 proof" below.

### Fix pass 1 proof

A fourth case came out of the mutation pass. `settleEndedPacks` also drops a pack the server refuses, and no case reached that branch. It's reachable: an admin takes Mike off the lineup while his phone holds the pack, then ends the gig. The server answers 403 `not-on-lineup`, so without the drop the unshared chart stays for good. Test commit ecbccef adds "taken off the lineup, the phone's pack leaves once the gig ends". It also asserts the server's 403 and that the phone still holds the chart before the band page looks again. The IndexedDB helpers moved up so both browser cases share them. Prettier re-wrapped only this round's 9cb2517 lines (`git diff -U0` shows no older line), and ESLint on the file exits 0.

With the ecbccef check, `src` and `worker` taken from 8125b8f: exit=1, 4 failed, exactly the 4 fix-pass cases (`red-prefix-ecbccef`).

Mutations (`%TEMP%\sor-fix1-mutate.mjs`, scratch worktree `%TEMP%\sor-fix1`; each restored by `git checkout`, tree clean after each):

| Mutation | Result |
|---|---|
| M1 `removeSong` deletes one `song_id` | RED: "an unshare takes the chart's hidden duplicates too: Night Bus is gone, with no hidden duplicate in its place" |
| M2 setlist unshare judges "used elsewhere" by the one id | RED: same case, "Late Shift stays as it was, since Late set plays it by its hidden id" |
| M3 `downloadPack` ignores the pack's order | RED: "a pack downloaded with no order keeps a held chart of the gig's order: Count Off stays on Mike's phone until the gig ends" |
| M4 the band page never settles ended gigs | RED: "once the gig ends the band page drops..." and "taken off the lineup..." |
| M5 `settleEndedPacks` settles nothing | RED: the same two cases |
| M6 a refused pack stays on the phone | RED: only "taken off the lineup, the phone's pack leaves once the gig ends" |

M1-M5 ran at e85af5b (`mutate-fix1`), and M4-M6 again at ecbccef (`mutate-fix1-m456`).

check:share-revoke: 3 green runs at e990205/e85af5b (`green1`..`green3`, 8 ok), then at ecbccef `newcase-share-revoke` plus two batch runs, 9 ok each (below).

Briefed checks at ecbccef, through q, one at a time (no other check running), every one exit=0 on its first run (logs `brief-*`, 17:16-17:30):
- `npm run build`
- `check:share-revoke` twice (9 ok each)
- `check:band-library`, `check:ux-band-page`, `check:gig-plan`, `check:sql-audit`
- Lesson checks `check:mirror` and `check:setlist-builder`
- `check:guest`, since the pack shape gained `songIds`
- `check:ux-gig-view` and `check:gig-check-in`, since they plan and end gigs with packs held

No rerun was needed, so nothing here is called a flake. The full `npm run verify` wasn't run (runner rule; CI Deep verify on Linux is the gate).

The Stop hook named `red-share-revoke` (exit=1). That's the intended red run of 9cb2517's cases against 8125b8f's code, before the fix. It isn't an open failure: every check:share-revoke run after e990205 is exit=0.

Scratch worktree `%TEMP%\sor-fix1` is removed. Its node_modules junction was unlinked first, so the real node_modules was untouched.

## Fix pass 2 (PR #206 laptop verify, FAIL at a1441ba)

Goal: a held gig pack keeps every chart until its gig ends, even when the gig names a chart by a hidden duplicate's id. Every settle failure that is not the server's refusal also keeps the pack, and a test now proves it.

### Reviewer's failing items

- [x] **P2 state-machine, `removeSong` with `played` and `packToKeep`: FIXED** in 97ce6a4, proven by check:share-revoke "a gig planned by a hidden duplicate's id keeps its chart and pack rev through the unshare". The case runs the reviewer's repro on the real Worker with the real `downloadPack`. Red at a1441ba with `the unshare does not raise the pack rev (2 to 3)` (log `tool-logs/20261209-181057-938-share-revoke-before.log`, exit=1), ok at 97ce6a4 (`20261209-181317-212-share-revoke-after.log`, exit=0). Root cause: `removeSong` deletes the whole chart, so after it nothing collapses a hidden duplicate's id onto the survivor. A gig order naming B then played `[B]` instead of `[A]`, and `played` raised the pack rev. The fix sits in `removeSong`, the one place a chart leaves the band. Before the rows go, `pinGigOrders` rewrites each gig's `song_order` to name the chart by the id the gig's pack last carried (`played_ids`). The played list stays the same, so the pack rev stays put and the phone's held chart still matches the order. A gig whose `played_ids` is stale (B joined the collapse after the last read) carries B, so its order stays `[B]`, and a phone holding B keeps it too. A gig with `played_ids` still null keeps its order as it is. The gig's `rev` does not move, because the order still names the same chart. It sits in worker/room-library.ts rather than worker/room-gig.ts because room-gig already imports room-library, and the other way round would make an import cycle.
- [x] **P2 other, `settleEndedPacks` keep branch untested: FIXED** in 317be05 (test only, since the product code was already right), proven by check:share-revoke "a settle with no signal, a 5xx or a signed-out session keeps the held pack". The case settles an ended gig's held pack with the request failing in each of four ways: no signal (the fetch throws), a 503 with no body, a 500 refusal and a 401. After each, the held pack must be unchanged. Then the signal comes back, and the settle must take the ended pack without the unshared chart. The phone stub's `api` now mirrors `src/sign-in-methods.ts`: a fetch that throws becomes `ApiError("offline")`, and a non-200 with no `error` uses reason `offline`, as the real one does. The case passes at a1441ba. Red on each mutant of src/gig-pack.ts:146: the reviewer's `if (!(error instanceof ApiError)) return;` (`20261209-181146-1989-share-revoke-mutant146.log`, "with no signal the held pack stays as it was"), `|| error.status === 401` removed (`20261209-181644-1134-share-revoke-mutant-401.log`, "with a signed-out session ..."), and `|| error.status >= 500` removed (`20261209-181726-1168-share-revoke-mutant-5xx.log`, "with a 500 refusal ..."). Each mutant was put back with `git checkout -- src/gig-pack.ts`.

### Fix pass 2 checks (laptop, through q; nothing else run, per the brief)

| Command | Exit | Log |
|---|---|---|
| `npm run check:share-revoke` at a1441ba code plus 317be05 cases | 1 (the hidden-id case only) | `20261209-181057-938-share-revoke-before.log` |
| `npm run build` | 0 | `20261209-181259-183-build.log` |
| `npm run check:share-revoke` with the fix, 11 of 11 ok | 0 | `20261209-181317-212-share-revoke-after.log` |
| `npm run check:setlist-builder` (cook lesson) | 0 | `20261209-181353-528-setlist-builder.log` |

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-share-owner-only-fix_20261209-180820\tool-logs`.

### Make it impossible

Structure. The pin is inside `removeSong`, which unshare-song and unshare-setlist both reach, so no path deletes a chart without pinning the gigs first. check:share-revoke keeps the hidden-id gig case and the settle case, so a regression goes red. FIX-PROOF.txt: CHECK=check:share-revoke, CLASS=state-machine.

### Cook lessons, fix pass 2

- check:setlist-builder: exit=0 before the fix commit's paperwork (log above).
- Weakened check: none. Two cases added. "an unshare takes the chart's hidden duplicates too" only lost its local `chorded` helper, which moved to module scope unchanged so the new case can use it. The stub's error reason for a non-200 with no body went from `error` to `offline` to match the real `api`, and no earlier case reads that reason.
- Paperwork: EDGE-CASES row EC-113 in EDGE-CASES-row.md, FIX-PROOF.txt rewritten, evidence rows added below.
- State machine: the new cases walk planned, collapse, unshare and ended for the pack, and four failing transports for the settle.
- Cap-after-build: the fix was committed (97ce6a4) before this paperwork.

### Where this file and CLAUDE.md disagree

None found. The Nov 13 social plan is not in this repo, and this pass did not read it.

## EDGE-CASES row (ready to paste; `cooks/EDGE-CASES.md` is outside this brief's files)

| EC-next | An admin could edit any member's band setlist or song, and nothing could unshare. Unsharing a song a gig plays must not empty a pack a phone already holds. | cook share-owner-only (a49c450 tests, 392acb0 fix), Dec 9 2026. | check:share-revoke (5 cases; M1-M8 red), check:band-library :145/:314, check:ux-band-page :393. | Any cook that edits `owned`/`editable` or the unshare routes in worker/room-library.ts, `packToKeep`/`downloadPack` in src/gig-pack.ts, or the band page's pack download effect. |

## Evidence table (proofs: check:share-revoke)

| Objective | One proof | Result at 392acb0 |
|---|---|---|
| owner only | "admin edit and admin unshare get 403" | ok, 3 of 3 runs; red at a49c450; M1, M2 red |
| revoke works | "unshared setlist is gone for the band" | ok, 3 of 3 runs; red at a49c450; M3, M4 red |
| pack kept | "500 seeds: held chart stays until the gig ends" | ok, 3 of 3 runs (600 seeded pairs plus a real pack after an unshare and after the end); red at a49c450; M5, M6, M8 red with the seed printed |
| own key | "member key changes no other copy" | ok, 3 of 3 runs (a guard: also ok at a49c450) |
| unshare takes the whole chart (fix pass 1) | "an unshare takes the chart's hidden duplicates too" | ok at e990205 and ecbccef; red at 8125b8f; M1, M2 red |
| pack carries its order (fix pass 1) | "a pack downloaded with no order keeps a held chart of the gig's order" | ok at e990205 and ecbccef; red at 8125b8f; M3 red |
| ended gig settles (fix pass 1) | "once the gig ends the band page drops the unshared chart from the phone" | ok at e990205 and ecbccef; red at 8125b8f; M4, M5 red |
| a refused pack leaves after the end (fix pass 1) | "taken off the lineup, the phone's pack leaves once the gig ends" | ok at ecbccef; red with 8125b8f code; M4, M5, M6 red |
| a gig naming a hidden duplicate keeps its chart and pack rev (fix pass 2) | "a gig planned by a hidden duplicate's id keeps its chart and pack rev through the unshare" | ok at 97ce6a4; red at a1441ba (pack rev 2 to 3) |
| a settle that can't reach the server keeps the pack (fix pass 2) | "a settle with no signal, a 5xx or a signed-out session keeps the held pack" | ok at a1441ba and 97ce6a4; red on 3 of 3 mutants of src/gig-pack.ts:146 |
