# Live header key fit

## HANDOFF

GOAL: Members and leaders can always read the full musical key in the band Live header.
DECIDED: claude-opus-5-6 high; branch cook/live-header-key-fit from origin/mls-int-20261113 at 35ffa4ee. Short form (Bbm, F#m) or shrink and reflow other header items before ever truncating the key. 60-minute cap, one fix round.
REJECTED: ellipsizing, clipping or hiding the key; dropping sharps, flats or the minor indicator; decorative effects; changing scroll speed or sync.
Ruled out: full local verify, new packages, fixed sleeps, retries, skipped or weakened checks, Windows pixel pins, larger chord-letter tap areas, deploys.
DONE MEANS: The full key is readable in member and leader Live headers at 360, 390/393, 768, 1024 and 1280 px, light and dark, longest keys included, never ellipsized. Named checks pass and everything is committed.
STATE: fix and cases committed on the branch, not pushed. No fix round used.
NEXT: Deep verify on Linux CI before merge. Watch check:key-control-findable, which failed 2 of its first 3 full runs here (see Runs that failed).
NEEDS TERRY: none.

## What was wrong

From 390 to 599 px the gig title held the place, the key and the BPM in one line about 100 px wide, and CSS cut whatever did not fit. `Bb minor` became `Bb…` beside A− and A+. The key line under it was whole, but the top line read as a wrong key.

The same fault was in three more places, found by the new cases and by reading the code.

- At 600 px a member's title was cut too, and there is no second line at that width.
- A key with a caveat, `F# minor (capo 2, played as Em)`, was cut by the code to `F# minor (capo 2,…`.
- That shortened name still did not fit the folded bar at 360 px, where it ran into the metronome button.

## What changed

| Width | Title | Line below |
|---|---|---|
| under 390 px | `12/12`, as before | `Bb minor · ~120 bpm`, as before |
| 390 to 599 px | `12 of 12 · Bbm` at 14 px | `Bb minor · ~120 bpm`, as before |
| 600 to 699 px | `12 of 12 · Bbm · ~120 bpm` | none, as before |
| 700 px and up | `12 of 12 · Bb minor · ~120 bpm`, as before | none, as before |

- The folded bar has the full name at every width.
- If the short key has no room beside the place, for example in a set of 100 songs or with a wider font, it wraps out of sight whole. The line below still has the full key.
- The top bar and the leader's drawer name the key without its caveat. The sheet's own Key line still has the caveat, and so does the key button's spoken name.
- A label that is only a root, such as `A (capo 2)`, reads `A major` in the bar.
- A song with no key reads `3 of 12` on a phone. Before, it read `3 of 12 ·  · …`.
- Screen readers now read the key line on phones from 390 to 599 px. It was hidden from them because the title said the same words, and now the title is shorter.
- No route, button or tap area changed. The bar is still 116 px tall on phones.

Files: `src/stage-bar.tsx`, `src/gig-live.css`, and one prop type in `src/nav-menu.tsx`. `src/live-key-control.tsx` needed no change.

## Checks

The cases are in `scripts/check-key-control-findable.ts`, named `key-whole-*`. They read the words laid out on both phones and fail on a cut, an overlap, or dots. All 24 key names are read at 393, 600 and 1280 px, which are the three forms of the name. The other widths read a smaller set that includes F# minor, G# minor and Bb minor. `key-whole-caught` squeezes the key line at 360 and 393 px and asserts that the reader reports the cut.

The shared setlist in that check grew from 4 songs to 12, so the older cases now run on `1 of 12`.

No existing assertion needed changing, so there is no REPIN-NEEDED line. Other checks that read this title were not run here, as the brief asks: `check:gig-mode-sync-fixes`, `check:live-stage-controls`, `check:live-key-lock`. I read their title assertions and expect them to hold. Deep verify will show it.

Not proven here: a real iPhone, and WebKit. All runs used Chrome on Windows.

## Runs that failed

`check:gig-corners` could not start on its first run. Its test page took 1862 ms to load against a 1500 ms cap. It passed on the rerun.

`check:key-control-findable` is not settled. With the new cases early in the shared session, one of three full runs passed.

| Run | Result |
|---|---|
| Full, new cases early, run 1 | 10 failed. After `steady`, the member's Scroll button stayed on once the leader had stopped. |
| Full, new cases early, run 2 | passed |
| Full, new cases early, run 3 | 3 failed: `steady`, `no-blank-line`, `handed-over`. The member's phone missed a key change each time. |
| Old code and old check, 5 cases around `steady`, 3 runs | 2 passed. 1 failed in `steady`, because the leader's Down and Up panel did not open within 5 s. |
| This branch, the same 5 cases, 3 runs | 3 passed |
| Full, new cases moved after the older ones, 2 runs | 2 passed |

The `key-whole` cases passed in every one of these runs. In runs 1 and 3 the member's phone did not show a change the leader had made. I did not find the cause. The laptop was at 85% CPU when I looked, and this branch does not touch scroll or sync code. The new cases send many key changes, so they may make the miss more likely. I moved them after the older cases for that reason. If Deep verify fails here with "not within", look at how a member catches up after a missed change before blaming the header.

## pstack

Loaded: poteto-mode with its bug-fix playbook, unslop, no-comments, and the principles fix-root-causes, test-behavior-not-implementation, laziness-protocol, prove-it-works and sequence-verifiable-units. No subagents were used, because this session has no tool to start one.

- Fix root causes: the fix covers 600 px and the caveat as well as the reported 393 px.
- Sequence verifiable units: the failing cases are the first commit and the fix is the second.

## EVIDENCE

Logs are in `C:\Users\guard\cooks\runs\my-lead-sheet_live-header-key-fit_20261231-201453\tool-logs\`.

| Objective | Proof | Result | Log path |
|---|---|---|---|
| Full key on member and leader views, all widths and themes | 12 `key-whole` cases, 3 runs in a row, failing before the fix | PASS | `live-header-key.log` |
| Screens match the requested layout | `key-{leader,member}-{393,768,1280}-{day,stage}.png`, plus `key-member-360-stage.png`, `key-member-600-stage.png`, `key-member-393-stage-folded.png` | PASS | `reports/live-header-key-fit/` |
| Leader header at most 116 px and existing controls still work | `check:key-control-findable`, `check:gig-corners`, `check:live-chord-mode-switch` | PASS at the end, with the failed runs above | `live-header-gates.log` |
| Build, portable and one-copy | exit 0 each | PASS | `20261231-203031-993-build.log`, `20261231-203116-1041-portable.log`, `20261231-203125-1109-one-copy.log` |
| Real iPhone or WebKit | not run | UNPROVEN | none |
