# live-key-lock

Goal: in a Band Live session every phone shows each song in the leader's key.

Branch `cook/live-key-lock`, branch point `710aa8eb`, app code last changed in `425b083c`, check last changed in `5e14db7f`. Nothing was pushed or deployed.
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
9. **A band song page can take seconds to load on a busy machine, and stays blank until the phone's database answers.** Not
   from this cook. See "The three intermittent reds".
10. **A section with an empty heading gives the leader's drawer a blank button.** The test song shows it in the pictures.
    Older than this cook.
11. Merge waits for the operator's review, and for the Blood model unless Terry waives it (T14).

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

## Check runs

`npm run check:live-key-lock`, full runs on the final app code:

| Run | Result | Log |
|---|---|---|
| run7, run8 | 24 ok each | `091054-251248`, `091811-251677` |
| run9 | red: `take-over` | `092254-251875` |
| runA, runB | 24 ok each | `101414-254713`, `101710-254789` |
| runC | red: `after-leave`, then `take-over` because Mo was not in the session | `101942-254828` |
| runD, runE | 24 ok each | `105455-256112`, `105455-256113` |
| runF | red: `leader-changes`, with a production build running beside it | `105819-256319` |
| runG, runH | 24 ok each | `110219-256615`, `110219-256616` |

Runs 7 to 9 and A to C are from before `5e14db7f`, which changed the wait in `after-leave`. Runs D to H are on it: four green, one red.

### The three intermittent reds

**runC, `after-leave`.** Mo's band song page had no song after 10 s. It happened once more in nine focused runs
(`103005-255130-al-a2`). There the page had no words at all and none of its band library reads had come back. By the code, no
words means the phone's own database had not answered. I then traced every database call and server read over 67 opens of that
page, 20 of them on new browser profiles. All 67 showed the song, the slowest after 6.7 s, and the slow ones were waiting on
server reads and database opens. So the delay is measured, but the two misses themselves were never caught with the trace on,
and a slow machine is my inference for them. This cook does not change `src/phone-db.ts`, `src/band-play.tsx` or `src/App.tsx`.
The case now waits 25 s, since the app itself gives a read 15 s, prints how long the page took, and says what the page shows if
it misses.

**runF, `leader-changes`.** I started a production build beside this run. The check measured Lee's page going 1766 ms without a
frame, and the key reached all three phones 3399 ms after the hold. The hold is timed by frames, so a stalled leader's page
moves the key late. In the green runs the change took 91 to 395 ms.

**run9, `take-over`.** One second after Mo's step all three phones, Mo's too, still showed the old key. It did not repeat in
seven instrumented runs of that case. Freezing the leader's page for 2.5 s makes `leader-changes` miss
its limit the same way (`101305-254571-frozen-page`).
A starved page, as in runF, is my inference, and run9's log cannot prove it. The 1 s limit is unchanged, so this can go red again on a
loaded machine. A miss now says whether the change came late or never.

### Named and affected checks

All exit 0 on the final app code, with no existing check edited.

| Check | Log |
|---|---|
| gig | `091105-251274` |
| stage-selectors | `091114-251310` |
| live-session-server | `091128-251364` |
| band-song-open | `091216-251470` |
| stage | `092027-251795` |
| gig-pack-band | `092302-251906` |
| gig-corners | `092524-251962` |
| live-stage-controls | `092712-252013` |
| live-scroll-sync | `093920-252419` |
| sql-audit | `094255-252565` |
| band-db-truth | `094537-252675` |
| leader-drawer | `094903-252825` |
| privacy | `094916-252865` |
| chords | `095301-253042` |
| metronome-icon | `101404-254684` |
| live-session-menu | `102010-254861` |
| gig-mode-sync-fixes | `102411-254951`, green on the rerun. Red at `093435-252342` (S2 and D4, both time limits) |

`npm run check:song-import` exits 1 on both the base and the head, on the same line. `perf 2`, 100 picked text files within 5 s, took
23946 ms on the base and 25040 ms on the head. This cook does not touch the import code. The size line passes:

- Base: `main script 273.83 KB gzipped` (`063825-240821-base-song-import`).
- Head: `main script 274.23 KB gzipped, 2.03 KB over the branch point (848311 bytes raw)` (`110034-256463-head-song-import`). The "branch
  point" in that line is the one the check has pinned, not this cook's.

`npm run build` exits 0 on the final code (`final-build`).


The light gate's always-on guards were not run here, except song-import. CoS runs them on the merged tip.

## EDGE-CASES rows

| Row | How it is met |
|---|---|
| EC-42 | A step counts from the session's current key, which is the key on screen, since a key shows as it arrives. |
| EC-50 | The steps use the drawer's own hold. `hold-traps`: a tap moves nothing and shows the hint. The row's advice on stalls is not built into that hold, and this cook did not change it. |
| EC-61 | `leader-changes` times the change with the finger still down. `hold-traps` shows that one long hold is one step. |
| EC-254 | No such row in `cooks/EDGE-CASES.md`. The brief groups it with the hold traps, which `hold-traps` covers: a tap moves nothing, one long hold is one step. |
| EC-59 | The ended rules are untouched. `session-only` ends for all, and `check:live-session-server` covers the rest. |
| EC-108 | `take-over`: Lee's phone follows Mo again and has no key steps. |
| EC-170 | A gig that is not live takes no key from its pack. `gig-as-planned` holds it. |
| EC-193 | A refusal is the drawer's timed note, so it goes by itself. |
| EC-77, EC-153 | The cases wait on what the app shows, not on a fixed pause. The fixed pauses are the hold itself and the waits that prove nothing moved. |

## Evidence

| Objective | Proof | Result | Log path |
|---|---|---|---|
| a session starts in the setlist's keys | `starts-in-setlist-key`, `planned-gig` | PASS | `105455-256112-runD`, `105455-256113-runE`, `110219-256615-runG`, `110219-256616-runH` |
| the leader's change reaches everyone | `leader-changes`, `late-joiner`, `next-song` | PASS, with runF's one red from a stalled leader's page | same, and `105819-256319-runF` |
| no member can override it | `follower-locked`, the walks (K2) | PASS | same |
| each account keeps its display mode | `notation-own` | PASS | same |
| hand-off, take-over and old sessions are safe | `take-over`, `old-state`, the walks (K3) | PASS, with run9's one red unexplained | same, and `092254-251875-run9` |
| nothing leaks out of the session | `session-only`, `after-leave` | PASS, with runC's one red a slow page by inference | same, and `101942-254828-runC` |
| widths hold | `widths` at six sizes in both themes, and I looked at the eight pictures in `shots/` | PASS | same, and `102312-254918-shots` |
| main script holds | +397 bytes against +400 | PASS | `110034-256463-head-song-import` |
| no deploy, no secret read | scan of the command logs | PASS | `stream.jsonl` and `stream-s3.jsonl` in the run folder: the only hits were `process.env` and the scans themselves |

Logs are in `cooks/runs/My-Lead-Sheet_live-key-lock_20261229-063356/tool-logs/`, each name starting `20261229-`.
