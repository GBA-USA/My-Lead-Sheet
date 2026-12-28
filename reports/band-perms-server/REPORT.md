## HANDOFF
GOAL: The Worker tells each caller which band rows they may change, lets the band's creator change every setlist in the band, makes a setlist create safe to repeat, and stores one shared key per song in a band setlist.
DECIDED: Cook 1 of 14, wave 1. Claude Code, claude-opus-5-6. after=none. Build Dec 26 PLAN 3.2, 3.3 and 5.3 as written, plus PLAN.md 3.2 (the `song_keys` column). `localId` is still stored and sent in this cook. No screen changes, so no review gate.
REJECTED: a new table, route prefix or phone store; a key any member may write (T3); rights worked out on the phone; dropping the `local_id` column; an edit that wipes stored keys when it sends none.
DONE: Root causes and the contract are in PLAN.md 2.4, 2.9 and 3.2, read at 204920d6. Nothing is built.
NEXT: Time 50 library reads at the branch point. Write `scripts/check-band-db-truth.ts` and see every case fail by name. Then build the Worker change.
FILES: worker/room-library.ts, worker/room.ts (a signature pass-through only), src/band-library-model.ts (`canEdit`, `keys`), new scripts/check-band-db-truth.ts, package.json (the `check:band-db-truth` line only). Re-pin only if red: scripts/check-band-creator-gates.ts, scripts/check-band-library.ts.


## Result
Goal met on this laptop. The Worker now sends `canEdit` on every song and setlist, the band's creator may edit and remove any setlist, `share-setlist` is safe to repeat, and each band setlist stores one key per song. The phone's screens are unchanged. Not pushed and not deployed. CI Deep verify on Linux has not run on this branch.

Base is `2ecd8d2c`. The code is in `f6460d7d`; the commit after it adds only this folder.

## What changed
- `worker/room-library.ts`
  - `mayChangeSong` and `mayChangeSetlist` are pure functions. The refusals and `canEdit` both use them, so the flag cannot disagree with the rule.
  - `band_setlists.song_keys TEXT` is added through `addColumns`. Null reads as `{}`.
  - `share-setlist` takes `shareId` and `keys`. `edit-setlist` takes `keys`.
- `src/band-library-model.ts`: `canEdit?`, `keys?` and the `SetlistKeys` type.
- `scripts/check-band-db-truth.ts` (new, 20 cases) and its `package.json` line.
- `scripts/check-band-creator-gates.ts`: case 7 re-pinned, see Rule flips.
- `worker/room.ts` needed no edit. Its signatures follow the types.

## Choices the contract left open
- `canEdit` and `keys` are optional in the phone's types, because `src/library-lists.tsx:534` (not owned) builds a `BandSong` literal and rows a phone cached earlier have neither. The Worker's own types require both.
- When the creator removes another member's setlist, only the setlist goes. Every chart stays in the band.
- A repeated `shareId` whose setlist has since been removed answers `404 not-found` and does not bring it back. The later cook `band-mine-link` retries the same `shareId`, so it must handle that 404.
- A `shareId` already used by another caller answers `403 not-yours`.
- When two rows show as one chart, the key follows the row that is shown. An old app that saves the ids it was shown keeps the keys.
- One bad key value refuses the whole request, even when its song is off the list.

## Known gap
Band export and import do not carry keys. `worker/room-export.ts` is not owned by this cook.

## Rule flips
All in `scripts/check-band-creator-gates.ts` case 7. A member's older setlist, seeded at rev 1.

| Assert | Old | New |
|---|---|---|
| creator sends `edit-setlist` | `403 not-yours` | 200, rev 2, still shared by the member |
| creator sends `unshare-setlist` | `403 not-yours` | removed here; `creator-edits-legacy` covers the creator's remove |
| admin sends `edit-setlist` | not tested | `403 not-yours` |
| admin sends `unshare-setlist` | not tested | `403 not-yours` |
| sharer's own edit | base 1, gives rev 2 | base 2, gives rev 3 (the creator's edit came first) |

## Perf
50 library reads, 30 setlists and 200 songs, one process at a time. Base and head alternated for four rounds, with the order swapped each round.

| Round | Base median ms | Head median ms |
|---|---|---|
| 1 | 58.84 | 60.14 |
| 2 | 64.70 | 59.08 |
| 3 | 58.16 | 60.33 |
| 4 | 58.49 | 59.83 |
| median of the four | 58.665 | 59.985 |

Head is 1.02 times the base, and the limit is 1.25. The three full runs gated on 58.665 ms gave 1.01x, 1.05x and 1.03x. The reply grew from 306,327 to 329,867 characters (8%) for the new fields; the base ignores the keys the test sends. The time covers the whole request as the phone's test client sees it, not the room's work alone. `callerOf` runs once in `view`, so the creator is read once per reply.

## Bite proof
One change per copy of the Worker. The exact edits are in `mutants.diff`. Every run exits 1.

| Mutant | Cases that go red |
|---|---|
| `creator`: drop the creator branch | creator-edits-legacy, can-edit-flags, left-member-row, unit may-change |
| `shareid`: ignore `shareId` | create-once, create-once-other, create-after-remove, share-with-keys |
| `keyswipe`: store `{}` when `keys` is absent | keys-kept, keys-pruned, stale-base, keys-duplicate-chart |
| `guest`: treat a guest as active | left-member-row |
| `removesongs`: the creator's remove goes on to the song clean-up | creator-edits-legacy |
| `shownkeys`: keys ignore the duplicate collapse | keys-duplicate-chart |
| `dropkey`: a removed chart leaves its key | keys-pruned |
| `resurrect`: a late retry recreates the setlist | create-after-remove |

On the untouched base 16 cases are red by name. `removed-member`, `chart-sharer-only` and `keys-member-refused` pass there, because the base already refuses those callers.

## Checks
Exit 0: `band-db-truth` (three full runs with perf, plus three without), `band-creator-gates`, `band-library`, `band-assign`, `band-page-setlists`, `share-follow`, `guest`, `sql-audit`, `privacy`, `portable`, `live-session-server`, and also `band-song-dupes`, `band-move`, `share-revoke` and `one-copy`.

Two red logs are kept. `band-creator-gates.log` is from before its re-pin and fails case 7 only. `one-copy.log` failed while other checks ran beside it and it read their temporary bundles; run alone it passes (`one-copy-alone.log`).

The full `npm run verify` was not run, as the brief says.

## EDGE-CASES
- EC-26 is covered by `keys-kept`.
- EC-253: no case here asserts a `localId` value as someone other than the sharer.
- EC-77 and EC-153: the check only calls the API and awaits every reply.
- One new row is ready to paste in `EDGE-CASES-row.md` (EC-271). `cooks/EDGE-CASES.md` is outside the write area.

## EVIDENCE
Logs are in `reports/band-perms-server/logs/`, copied from the run's `tool-logs`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| each caller sees the right `canEdit` | `can-edit-flags` | PASS | `logs/perf-base-vs-head.log` |
| the creator may change every setlist, nobody else gains | `creator-edits-legacy`, `chart-sharer-only`, `band-creator-gates` case 7 | PASS | `logs/perf-base-vs-head.log`, `logs/band-creator-gates-repin.log` |
| a create is safe to repeat | `create-once`, `share-with-keys` | PASS | `logs/perf-base-vs-head.log` |
| keys are stored, guarded and never wiped by an old script | `keys-roundtrip`, `keys-member-refused`, `keys-kept`, `keys-pruned`, `keys-bad` | PASS | `logs/perf-base-vs-head.log` |
| old rooms migrate | `keys-old-room` | PASS | `logs/perf-base-vs-head.log` |
| the read is not slower | base 58.665 ms, head 59.985 ms, 1.02x, limit 1.25x | PASS | `logs/perf-base-vs-head.log` |
| no deploy, no secret read | scan of this run's tool calls: 3 hits, each one a search for these words | PASS | `logs/tool-call-scan.log` |
