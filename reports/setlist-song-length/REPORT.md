## HANDOFF
GOAL: Each song row on a setlist shows that song's length, and a song with no length is easy to spot.
DECIDED: Opus high. Brian via Carl, Dec 9 10:59 PM ET (board m_mxh11ltj34b0b0c4fb): "setlists show each song's length, and make missing lengths easy to spot". Length is `officialRuntimeSec` as m:ss, like the running total, which stays. Missing reads "-:--" (Terry Dec 10; aria-label "No length") in the warning token colour, heavier weight. Screens: builder, band setlist, shared setlist.
REJECTED: length inside `.setlist-builder-song`, `.song-meta`, `.song-artist` or `.band-library-name`; editing a length from a row; a fake 0:00.
Ruled out: edits to the `<SongRowText ... facts>` lines (check:theme-river-chip pins them).
DONE MEANS: evidence rows pass; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE: 0037064: src/setlist-builder.tsx:708-760, src/band-setlist-view.tsx:102, src/setlist-builder-model.ts.
NEEDS TERRY: none
Decisions locked (planning grill): none needed
Context budget: 200K

# Setlist song length: report

Branch `cook/setlist-song-length`, base `origin/mls-int-20261113` at 5bf0092 (the merge base is the same commit).
Commits: 195fe49 (the check, red on the base), 693a565 (the feature), then this paperwork.
Laptop cook: Windows, headless Edge through `scripts/chrome.ts` (`CHROME` = msedge.exe), no path shim needed (the new
check uses `fileURLToPath`). The box verify runs Chrome on Linux.

Skill note: the brief asks for `/pstack:poteto-mode` first. The Skill tool refuses it ("disable-model-invocation", only
the user can run it), so I followed the brief and repo rules directly.

## What the player sees

- Builder (editable): grip, song text, then the length (`3:15`), then Remove. Read-only builder (a saved link): song
  text, then the length.
- Band setlist and a friend's shared setlist: the length sits in a second column at the row's end, level with the title.
- No length: `-:--` in `var(--danger)` (the token the app's warnings use: `.check-in-count`, `.song-editor-warnings`,
  `.band-status-amber`) at weight 800 against the length's 600 in `var(--text-dim)`. Screen readers hear "No length"
  (`role="img"`, `aria-label="No length"`; Chrome's accessibility tree reads that name, case L2).
- A song not on this phone ("Missing from this library" / the band's missing line) shows no length and no `-:--`.
- Tapping a length does nothing (it is a plain `span`, not a control). The picker and Setlists cards show no per-song
  length. The running total line is unchanged.

## What changed (owned files only)

| File | Change |
|---|---|
| `src/setlist-builder-model.ts` | `NO_LENGTH` ("-:--"), `NO_LENGTH_LABEL` ("No length"), `songLengthText(sec: unknown)`: m:ss through the existing `formatMmSs`, or null for a missing, non-number, non-finite or under-one-second value (no fake 0:00). |
| `src/band-setlist-view.tsx` | `SongLength` (the one element, used by all three screens); `SetlistSongLine` adds it inside `.song-row-lines` after the unchanged `<SongRowText ... facts titleClass="band-library-name" />`. |
| `src/setlist-builder.tsx` | Rows render `{length}` after the song text (left of Remove; read-only rows too); a song not on this phone gets none. Imports `SongLength` (band-setlist-view is already in the main chunk through App.tsx). |
| `src/setlist-builder.css` | `.setlist-song-length` (13 px, 600, dim, tabular numbers, no wrap), `.is-missing` (danger, 800), and a two-column grid on `.song-row-lines` only when it holds a length. Theme tokens only. |
| `scripts/check-setlist-song-length.ts` | New check, 9 cases. |
| `package.json` | One line: `check:setlist-song-length`. |

Not touched: `song-row.tsx`, `song-row.css`, `library-lists.tsx`, `shared-setlists.ts`, `check-setlist-builder.ts`, any
`<SongRowText ... facts>` line.

## Tests first

The check was committed alone first (195fe49) and run on the untouched source:
`q: [before5] exit=1`, 9 FAIL lines, one per case, each for the missing feature (log
`tool-logs/20261210-180345-1666-before5.log`), for example
`FAIL L1 ...: builder: lengths [null,null,null,null,null], want ["3:15","4:02","0:59","62:05","1:01"]` and
`FAIL L4 ...: 280 problems, first: builder 360px day row 1: 0 length elements`.
Two harness fixes came before that run, both in the check: the page is `/sw.js` opened as a document (a 404 page is an
error document with no localStorage, so `SetlistBuilder` threw), and the app's viewport meta (without it, mobile
emulation laid out at 980 px). L4 and L5 were also made to demand a length on every on-phone row, so neither can pass
with no feature.

After 693a565: `q: [after2] exit=0`, `ok   setlist song length: 9 cases` (log `20261210-180501-1926-after2.log`).
The only check edit between the red run and the green run is L9's button words (`"+ Add songs"`, the real label).

### The cases

The screens are the real components (`SetlistBuilder`, `BandSetlistView`, `SharedSetlistsArea` opened on a friend's
setlist), bundled by esbuild with the app CSS (`styles.css` first, then each component's own CSS) and run in headless
Chrome at the site's origin.

- L1 every row shows its length (builder, read-only builder, band setlist, shared setlist): m:ss per row, right of the
  song text, left of Remove.
- L2 no length reads -:-- in the warning colour, heavier, named No length: a mix of null, 0, NaN, negative, a song
  not on the phone and timed songs, in day and stage themes; colour equals the computed `--danger`, weight heavier
  than a timed length, accessible name "No length".
- L3 500 seeded lengths (seed 20261210: 0, null, absent, negative, NaN, ±Infinity, 59.9, 0.4, 1, over 3600, whole and
  fractional, text, `true`): the model and the band screen's 500 rows each equal an oracle written apart from the app.
- L4 rows fit at every width: 360, 390, 768, 1024, 1280 px, light and dark, all four screens: no sideways scroll, no
  row overflow, the length not clipped, not overlapping the song text or Remove, grip and Remove at least 44 x 44.
  280 rows measured.
- L5 a song not on this phone shows neither a length nor -:--.
- L6 none missing shows no -:--, all missing shows -:-- on every row, and the running total stays (`71:22`,
  `3 songs untimed`, and the mix's `+ N songs untimed`).
- L7 old saved data: a song with no `officialRuntimeSec` field, or a text one, loads and reads `-:--`.
- L8 a length added elsewhere shows with no remount (the list node keeps a marker), removing it twice in a row brings
  `-:--` back once, and a reorder from another phone keeps each length with its song.
- L9 the length is its own `span`, not inside `.setlist-builder-song`, `.song-meta`, `.song-artist`,
  `.band-library-name` or a control; a click on `-:--` changes nothing; the picker shows no length.

## Bite proof (mutations)

`C:\Users\order\cooks\reports\setlist-song-length\mutate.mjs` (outside the repo, per reports/README.md) swaps one
exact string, runs only `check:setlist-song-length` through `q`, restores the file from memory. All six went red;
`git status` was clean afterwards.

| Mutation | Exit | Red cases |
|---|---|---|
| M1 drop the missing label (no length shows nothing) | 1 | L2 L3 L4 L5 L6 L7 L8 L9 |
| M2 `-:--` loses its accessible name | 1 | L2 |
| M3 `-:--` in `--text-dim`, not the warning token | 1 | L2 |
| M4 a fake 0:00 for 0 or a sub-second length | 1 | L2 L3 L6 |
| M5 the builder's editable rows drop the length | 1 | L1 L2 L4 L5 L6 L7 L8 L9 |
| M6 the length wraps under the title on band and shared setlists | 1 | L1 L4 |

## Checks run (head 693a565 source)

| Command | Exit | Counts |
|---|---|---|
| `npm run build` | 0 | |
| `npm run check:setlist-song-length` | 0 | 9 ok |
| `npm run check:theme-river-chip` | 0 | 137 ok, 0 FAIL |
| `npm run check:setlist-builder` | 0 | 50 ok, 0 FAIL |
| `npm run check:list-rows` | 0 | 10 ok, 0 FAIL |
| `npm run check:shared-setlists` | 0 | 14 ok, 0 FAIL |
| `npm run check:ux-band-page` | 0 | 21 ok, 0 FAIL |
| `npm run lint` | none | package.json has no lint script |

Logs: `C:\Users\order\cooks\runs\My-Lead-Sheet_setlist-song-length_20261210-175611\tool-logs\` (20261210-1805xx to
-1808xx). Full `npm run verify` was not run (laptop rule in CLAUDE.md); CI Deep verify on Linux is the gate.

## Cook lessons, proved here

- weakened-check: no existing check was edited, skipped or re-timed. The only check file in the diff is the new one.
- stale-ui: the length has no state of its own; it is read from the song list on every render. L8 changes the songs
  under a mounted list (added, removed twice, reordered) and asserts the same list node shows the new lengths.
- hit-target: L4 asserts grip and Remove stay at least 44 x 44 at every width with the length in the row. The length
  is not tappable, so it needs no hit box; `-:--` has the accessible name "No length" (L2).
- state-machine: the length is derived, not a machine. The transitions that exist (length added, removed, repeated
  update, reorder, song leaving the phone) are L5 and L8.
- data-shape: `songLengthText` takes `unknown` and treats anything but a finite number of at least one second as no
  length. L7 is the old-shape fixture (no field, a text field); L3 covers NaN, Infinity, `true` and text.

## QUESTIONS (defaults taken, for Brian)

1. Tapping `-:--` does nothing (default from the brief). Adding a length stays in the song's own editor.
2. Setlists cards and the picker show no per-song length (default from the brief; L9 pins the picker).
3. A length under one second (for example 0.4) reads `-:--` on its row, since the brief rejects a fake 0:00. The
   running total, which I left as it was, still counts such a song as timed (it adds 0 s). Real data has whole seconds,
   so this only shows with broken data. Say if the total should call it untimed too.
4. Lengths of an hour or more read as minutes, like the running total: 3725 s is `62:05`.

## Evidence

| Objective | One proof | Result |
|---|---|---|
| length per row | "every row shows its length" (L1, plus L3 on 500 band rows) | ok, `q: [after2] exit=0` |
| missing easy to spot | "no length reads -:--" (L2: `--danger`, weight 800, named No length) | ok, `q: [after2] exit=0` |
| fits all screens | "rows fit at every width" (L4: 360 to 1280 px, day and stage, 280 rows, 44 px boxes) | ok, `q: [after2] exit=0` |
