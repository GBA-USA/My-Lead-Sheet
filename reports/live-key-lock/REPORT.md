# live-key-lock

Goal: in a Band Live session every phone shows each song in the leader's key.

Branch `cook/live-key-lock`, branch point `710aa8eb`, code under test `5c080354`. Nothing was pushed or deployed.
Preview address for reference: `https://my-lead-sheet-preview.pages.dev`.

## What changes for players

- A session starts each song in the key the band setlist has for it.
- The leader's drawer has `− key +` beside the tempo. One hold moves the key one semitone on every phone.
- A follower has no key control on the stage. A follower's own key for the song waits outside the session, unchanged.
- Each account keeps Chords, Nashville or Chords only. Nothing about notation is sent.
- End leaves the band setlist's keys as they were.

## How it is built

- `src/gig-state.ts`: `GigState.keys`, optional because older stored states have none, read through `semitonesOf` (a
  missing song is 0). The `key` move is leader only, whole numbers from -11 to 11. Undo restores it. `out-of-range` is a
  new refusal word, shown as "The key stops there".
- `src/gig-live.tsx`: every phone publishes the band's key through `shareKey` in a layout effect, and null on leaving.
  Before the session's state arrives it uses the key kept for a reload, then the pack's.
- `worker/room-gig.ts`: go-live and the pack read the setlist's keys through `bandLibrary.view`, which already maps them to
  the song ids a session uses. A live gig's pack carries the session's keys.
- `src/App.tsx`, `src/song-version.ts`, `src/shared-key.ts` and `worker/room-library.ts` are not touched.

## For the operator to decide or know

1. **The main script is almost at its cap.** It grew 397 bytes gzipped, and the cap is 400.
2. **A planned gig that hasn't started shows its songs as written**, not in the setlist's key. It changes to the
   setlist's key when the gig starts. `check:band-song-open` pins this (`gig-as-planned`), and the contract covers only
   phones in a session. If players should see the setlist's key while they get ready, that check has to change with it.
3. **The gig's song list shows each song's key as written**, during a session too (`src/gig-view-screen.tsx:275`, not in
   this brief). Only the stage shows the band's key.
4. **A key changed in the setlist after Get ready can be missed.** The phone holds the pack it downloaded, and a new
   setlist key does not raise `packRev`. The planned gig then starts in the older key.
5. **The ended strip holds back the next planned gig's Start** until the leader closes it. This is older than this cook.
6. **Undo works only until the key lands**, 150 ms on, like a reorder. Stepping back is the practical undo.
7. **No live case covers a guest's pack.** By the code, a guest gets the keys of that gig's songs only.
8. **K3 is held on today's take-over rules**, as the launch notes ask. A take-over from a stale copy can still overwrite the
   Room's newer state, keys included. That protocol is the separate follow-up.
9. Merge waits for the operator's review, and for the Blood model unless Terry waives it (T14).

## Problems found and fixed in this session

- **`planned-gig` had never passed.** The session 1 handoff said every live case passed, but its own log
  (`20261229-065612-241952-live-b2.log`) has this one red. The case did not close the ended gig's strip (item 5). Fixed in
  the check, `c015e9f8`.
- **A planned gig nobody had started showed the setlist's key.** `check:band-song-open` `gig-as-planned` went red on it.
  Fixed in the app, `65f2f57a`. That check is unchanged and green.
- **The main script was 58 bytes over the cap.** Trimmed in `425b083c`. An older pack or kept entry with no keys now reads as
  written until the session's state arrives, where before the player's own key could show.

## Rule flips

None. No existing check was edited.

## Main script

| | Raw | Gzipped |
|---|---|---|
| Base `710aa8eb` | 847132 | 273830 bytes, 273.83 KB |
| Head | 848311 | 274227 bytes, 274.23 KB |

The brief's older 272.2 KB ceiling was passed before this cook, as the launch notes say.

## Bite proofs

| Mutant | Red | Log |
|---|---|---|
| `MAY.key` accepts anyone | `follower-locked`, K2 in the walks | `075404-245654-bite1-live`, `final-bite1-pure` |
| Go-live passes no keys | `starts-in-setlist-key` | `080156-246154-bite2-live` |
| `lead()` drops the keys | `take-over`, K3 in the walks | `080812-246675-bite3-live`, `final-bite3-pure` |
| Base code, final cases | all nine no-browser cases, and the three live cases run | `072056-243901-base-final-pure`, `081708-247426-base-final-live` |

The live mutants ran on `c015e9f8`, before the size trim. The no-browser ones ran again on `425b083c`.

@@RUNS@@

## EDGE-CASES rows

| Row | How it is met |
|---|---|
| EC-42 | A step counts from the session's current key, which is the key on screen, since a key shows as it arrives. |
| EC-50 | The steps use the drawer's own hold. `hold-traps`: a tap moves nothing and shows the hint. The row's advice on stalls is not built into that hold, and this cook did not change it. |
| EC-61 | `hold-traps` reads the change while the finger is still down, and one long hold is one step. |
| EC-254 | @@EC254@@ |
| EC-59 | The ended rules are untouched. `session-only` ends for all, and `check:live-session-server` covers the rest. |
| EC-108 | `take-over`: Lee's phone follows Mo again and has no key steps. |
| EC-170 | A gig that is not live takes no key from its pack. `gig-as-planned` holds it. |
| EC-193 | A refusal is the drawer's timed note, so it goes by itself. |
| EC-77, EC-153 | The cases wait on what the app shows, not on a fixed pause. The fixed pauses are the hold itself and the waits that prove nothing moved. |

## Evidence

@@EVIDENCE@@
