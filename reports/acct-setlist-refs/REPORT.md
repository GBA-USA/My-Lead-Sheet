## HANDOFF
GOAL: A stored setlist can hold a song shared with the player. One check proves the account holds each own song and setlist, and a second phone gets them.
DECIDED: Opus high (hard gate: stored data shape, backup). Base origin/mls-int-20261113.
REJECTED: a new table, backup kind or library key; a change to how an own-songs-only setlist is stored.
Ruled out: a new store (the account room exists, worker/room-backup.ts:6); UI work; a server change.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF, ends with the evidence table.
SOURCE: fe8bf116: src/storage.ts:147, :461, :644-658, :688-706, :728-732; src/backup.ts:359-367; PLAN.md 1b.
NEEDS TERRY: none
Decisions locked (planning grill): setlists and all My Songs live in the account with a phone copy; one kind of setlist; no copying.
Context budget: 200K

**State at hand-off (self-check fix pass 1):** branch `cook/acct-setlist-refs`. Fix pass 1 adds a red test commit, a fix commit and paperwork commits on top of `4a000d7`. See "Self-check fix pass 1" below. The only uncommitted file is `VERIFY.md`, the judge's verdict, which this pass did not write and does not commit. Not pushed. Nothing is left to do for this brief.

# acct-setlist-refs report (Dec 9, 2026, laptop cook, Opus 5.5)

## What changed

Only `src/storage.ts` changed in the app. `src/backup.ts` needed no edit. There is no new key, backup kind, table or server change.

- A stored setlist keeps `songIds` (its own songs, in order). It gains an optional ordered `refs` list of every entry, with own songs as `local/<id>` and shared songs as `<room_id>/<song_id>`. `refs` is written only when at least one entry is not an own song. An own-songs-only setlist is stored byte for byte as before (`withRefs`, src/storage.ts).
- There is one reader, `setlistRefs`. Without a good `refs` it returns `songIds.map(localRef)`, as the brief asks. With `refs`, `songIds` still wins for own songs, because an older build edits `songIds` (deletes a song, or moves one to a new id in place) and carries `refs` along unchanged. Since fix pass 1:
  - The longest run of own entries of `refs` that `songIds` still holds in order (an LCS) stays put, and each shared entry keeps its place among them.
  - Between two of those, the other ids of `songIds` take the own slots in order (a moved song). Slots left over were deleted songs. Ids `refs` never named still show, at the end of their gap.
- A malformed `refs` is dropped when the library is read (`withGoodRefs` in `parseStored`) and when a backup row is written in (`withOwnLibraryItems`). Malformed means not a list, a non-string, no slash, two slashes, or `local/` followed by anything but a canonical integer (fix pass 1 added `local/`, `local/1.0`, `local/ 5` and `local/05`). The setlist still loads from `songIds`.
- `saveOwnSetlist` now takes shared refs; before, any non-local ref made it return false. It still refuses a value that is not a ref. The `copy` mark stays (EC-26).
- Song delete (`removeOwnSong`), song move (`setlistWithSongMoved`, which backup keep-both uses at src/backup.ts:366) and old-library take-in (`takeInOldLibrary`) now work on `refs` and write back through `withRefs`, so `songIds` and `refs` stay in step.
- Keep-both on a setlist (`copiedOwnItem`, src/backup.ts:363) already spread the whole item, so `refs` came along with no change. The real-Worker case proves it.

## What an older build does with `refs`

This is proven by `old-build-probe.mjs`, which runs the base build's `src/storage.ts` (fe8bf11) against a library written by HEAD's. Output is in `old-build-probe.out.txt`. Both are laptop-only, in `C:\Users\order\cooks\reports\acct-setlist-refs\`, with `mutate.mjs` and `mutate.out.txt`; reports/README.md keeps other artifacts out of this folder.

| Older build action | What it stores | What this build then shows |
|---|---|---|
| Loads the library | keeps the setlist, `refs` untouched | (the older build itself shows only the own songs; shared entries are hidden) |
| Backs it up | the row carries `refs` byte-equal | a second phone gets `refs` |
| Song delete | `songIds` without the song, `refs` stale | `[shared, 18, 19]`: deleted song gone, shared entry in place |
| Keep-both song move 18 to 77 | `songIds` moved, `refs` stale | `[17, shared, 77, 19]` |
| Keep-both setlist copy | the copy keeps `refs` | the copy with its shared entry |
| **Rename or reorder in the builder** | **rebuilds from id, name, songIds and copy, so `refs` is gone** | **own songs only: the shared entries leave that setlist, and the change syncs to every phone** |
| Two or more deletes, or two or more moves, in a row | `songIds` edited each time, `refs` stale | exactly the setlist (600-seed case) |
| Delete then move: delete 17, move 19 to 88 in `[17, shared, 18, 19]` | `songIds` `[18, 88]` | `[shared, 18, 88]` (18 is an anchor) |
| **Move then delete around a shared entry (judge seed 58): save `[8, shared, 7]`, move 7 to 500, delete 8** | **`songIds` `[500]`, `refs` `[8, shared, 7]`** | **`[500, shared]`, where the setlist was `[shared, 500]`. Nothing stored says whether 500 took 8's slot or 7's, so the shared entry can slide. Own songs keep `songIds` order and no shared entry is lost (600-seed case)** |

The last row is a real limit. An older build can't keep a field it doesn't know when it rebuilds the item, and the brief rules out a new key or kind that would hide `refs` from it. The window is short, because an open app takes the new version through the update prompt. Today the builder offers only own songs, so no player can put a shared song in a setlist from a screen yet (UI work is out of scope). Until a UI cook adds that, the only setlists with `refs` are ones written through `saveOwnSetlist` with a shared ref.

## Tests (commit 1 is red by name)

`scripts/check-account-library.ts`, registered as `check:account-library` (`tsc -p worker` first, since it starts the Worker). It has 14 cases:

- Storage on a fake phone: shared ref across reload (with the copy mark); own-only stores no `refs`; malformed `refs` dropped; an older build's `songIds` edit wins; an older build's delete keeps the shared entry's place; song delete, song move and take-in in step; refused write changes nothing (EC-29).
- `500 seeds: own-only text is the same`: 500 seeded runs of 24 own-only edits each, on the base build's `src/storage.ts` (git-archived at fe8bf11) and this build. The edits are add songs, add setlist (with and without a copy mark), save (rename, reorder, built-in and missing ids), song delete, setlist delete, song move and keep-both copy, song replace, and an older tab's take-in. After every step it compares each build's return value and every stored key. A failure prints `seed N: step S:K differs: before … / now …`.
  - The runs use the first four built-in songs, the same in both builds. With the full 105 kB built-in library a run took about 5 minutes (commit 449802f); now it takes 72 s.
- Real Worker (Miniflare via `startApi`):
  - A signed-out phone with 3 own songs and 2 setlists (one holding a shared ref) signs up and syncs. The account's backup rows are exactly the 3 song rows and 2 setlist rows, and the setlist row carries `refs`. A second phone signs in and loads a library equal to the first phone's.
  - Keep-both on one setlist two phones changed keeps `refs` on both copies (EC-04).
  - A song both phones changed moves inside an unsent setlist's `refs` (EC-04).
  - Another account on the same phone backs up none of the shared-ref setlists, and account A gets its setlist back on sign-in (EC-05).

Red runs:
- Commit 6738a71 on the untouched base: 12 of 13 cases FAIL by name (log `20261209-111119-1995-red-account-library.log`).
- The 13th, the 500-seed case, can't be red at base, because base is both builds there. Mutation M1 below proves it isn't vacuous.
- Commit a335c0d: the new "an older build's song delete keeps the shared entry's place" case FAILs alone, got `[18, shared, 19]`, want `[shared, 18, 19]` (log `…-114638-338-red2-account-library.log`). Commit 376f56a fixes it. My own old-build probe found this before any review.

Mutation proof: `mutate.mjs` (laptop folder above) makes one-line mutations in `src/storage.ts` and restores from memory. On final code all 10 of 10 are killed (`mutate.out.txt`):
- M1, writer always writes `refs`: kills "own-only stores no refs" and "500 seeds".
- M2 to M4: reader ignores `refs`, trusts stale `refs`, keeps malformed `refs`.
- M5 to M7: move, delete or take-in skip `refs`.
- M8: save drops the copy mark.
- M9: save takes a non-ref.
- M10: reader slot-fills after a delete.

## Notes

- **poteto-mode:** the Skill tool refused `pstack:poteto-mode` (disable-model-invocation: user-invoke only). I worked the brief directly.
- **PLAN.md 1b** is not in this repo (`PLAN.md` doesn't exist; CLAUDE.md says the Nov 13 plan is box-only). I worked from the brief and the cited source lines. I found nothing where CLAUDE.md and the brief disagree.
- **Laptop:** this is Windows with Edge as `CHROME` (check:backup, check:setlist-builder and check:mirror open a browser). I needed `npm ci` in the fresh worktree. I ran no full `npm run verify` (the CLAUDE.md laptop rule); CI Deep verify on Linux is the gate.
- **check:mirror flake:** on final HEAD, check:mirror failed once on case 1, "each tab's band clock is within 8 ms of the leader's (11.96 ms)". That's gig clock sync, which this cook doesn't touch; it ran right after the 13-minute mutation loop. The one rerun passed with exit 0 (CLAUDE.md rule 5). It also passed at ed239ee.
- **Cook lessons:** check:mirror and check:setlist-builder both passed before every commit after ed239ee, and again on final. No existing check was edited (the diff touches only the new check). Code was committed before the proof work. stale-ui and hit-target don't apply (no screen). The paperwork lesson is covered by the EDGE-CASES row below.
- **FIX-PROOF:** `reports/acct-setlist-refs/FIX-PROOF.txt` covers the one fix round (376f56a, the delete-place bug my own probe found).
- **EDGE-CASES row:** `reports/acct-setlist-refs/EDGE-CASES-row.md` holds a ready-to-paste EC-110 for the stale-new-field class. The path jail keeps me out of `cooks/EDGE-CASES.md`.
- **lint:report (watch-only, always exits 0):** on 2b612c3 it reads `lint: 13 errors, 0 warnings; format: 3 files differ` (log `20261209-121116-1249-lint-report`). Of the 13, 7 are older lines in `src/storage.ts` that use the file's `{ key: _key, ...rest }` omit pattern (`_bassNotes`, `_bpm`, `_chordsOnly`…). This branch adds 4 more of that same pattern (`storage.ts:161`, `:183`, `:507` ×2) and 2 in the new check (`_seedId` at `:26`, a `Function` type at `:69`). Prettier already differs on the base `package.json` and `src/storage.ts`. Nothing gates on this report.
- **The `package.json` line** uses the file's `\u0026\u0026` escape and CRLF, like its neighbours.

## Commits (origin/mls-int-20261113..HEAD)

```
376f56a fix(storage): after an older build's song delete, a shared setlist entry keeps its place
a335c0d test: check:account-library, an older build's song delete keeps the shared entry's place (red)
449802f test: check:account-library seeds run on a trimmed built-in library (5 min to 77 s)
ed239ee feat(storage): a stored setlist can hold a song shared with the player
6738a71 test: check:account-library, setlist refs and the account library (red)
```

Then one paperwork commit adds this folder (REPORT.md, FIX-PROOF.txt, EDGE-CASES-row.md).

`git diff --stat origin/mls-int-20261113...HEAD` lists `package.json` (1 line), `scripts/check-account-library.ts` (new), `src/storage.ts`, and the three files in `reports/acct-setlist-refs/`. The code files are all owned. The reports folder is the brief's paperwork path.

## Evidence

All runs are on HEAD 376f56a through `q`. Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_acct-setlist-refs_20261209-110451\tool-logs\`.

| Objective | One proof | Result |
|---|---|---|
| shared ref survives | check:account-library "setlist keeps a shared ref across reload" | `ok` in final1, final2 and final3 (`20261209-115650-288`, `-115806-319`, `-115923-350`), each `exit=0` |
| old shape unchanged | check:account-library "500 seeds: own-only text is the same" | `ok` 3 of 3 (71.4 s, 71.6 s, 72.6 s); M1 mutation kills it |
| account holds it | check:account-library "second phone gets every song and setlist" | `ok` 3 of 3: rows are exactly 3 songs and 2 setlists; phone B's library equals phone A's |
| old checks hold | check:storage, check:backup exit 0 | `final-storage exit=0` (storage ok), `final-backup exit=0` (check:backup passed) |
| build | npm run build | `final-build exit=0` |
| lesson checks | check:setlist-builder, check:mirror | `final-setlist-builder exit=0` (all passed); `final-mirror exit=1` once (timing, 11.96 ms vs 8 ms), `final-mirror-rerun exit=0` |
| tests bite | mutate.mjs, 10 mutations | 10 of 10 killed (`mutate.out.txt`) |
| lint | npm run lint | no lint script in package.json (n/a); watch-only `lint:report` exit=0, findings in Notes |
