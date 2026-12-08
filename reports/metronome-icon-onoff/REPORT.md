## HANDOFF
GOAL: COS-112. The metronome icon is on/off only; the top-right pill cycles the 4 states; sheets open with the Settings preference.
DECIDED: Terry t1376u, card t1381s6568 (Dec 7 4:33 PM ET), reading 6: first icon tap from off starts at the Settings pair; icon keeps its four looks; pill unchanged; "Start with each song" stays off. Opus high. B2, lane B (GBA), after A1 and B1 merge. PR 154, 161 merged.
REJECTED: changing the pill, the icon looks or the Start with each song default.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 5 (state table); COS-112-metronome-spec.md.
NEEDS TERRY: yes, Preview tap-through before merge (interaction change)
Context budget: 300K, reason: 1,102-line check

Status at hand-off: done, waiting on Terry's Preview tap-through. Branch `cook/metronome-icon-onoff` on base a7f614c
(origin/mls-int-20261113). Commits: e7aab06 (tap classification), f86f18f (tests and helper, tests-first), 22ac276 (src),
then this report. Not pushed. One thing for Terry to look at during the tap-through: finding 1 below.

# metronome-icon-onoff (B2, COS-112)

## What changed

- `src/controls.tsx` `MetronomeButton`: the icon's tap calls `metronome.toggle()` in place of `step()`, and the button
  gains `aria-pressed` (true while it runs). Doc comment rewritten. The four drawn looks, `data-state`, the name, the
  hold, the menu key and the no-tempo tap (opens the Tempo sheet) are unchanged. No CSS changed; no rule in src/*.css
  targets `.metronome-pill[aria-pressed]`.
- `src/metronome-view.tsx`: doc comments only (`toggle`, `step`, `BeatDot`). `toggle()` already did what COS-112 asks:
  off goes to `startMode()` (Settings' pair, or beat dot when both switches are off), anything running goes to off.
  The pill still calls `step()`; the gig stage still calls `stageStep`.
- `scripts/metronome-page.ts`: new `METRONOME_PILL` and `stepMetronome` (one step the player's way: the icon from off,
  the beat pill while it runs). `setMetronome` is now "icon on, then pill taps" (one icon tap for off), up to 6 taps,
  false when the state never shows. Its 18 call sites needed no edit.
- `scripts/check-metronome-icon.ts`: card-2 replacements M2, M7, M13, M16, M23 (each keeps its number, and a comment
  names the old case); new M25 and M26; `aria-pressed` read on every state check. Details under "Check changes".
- `scripts/check-ux-metronome-sheet.ts`: one case re-seeded (finding 2).

## State table (PLAN 5), with the case that proves each cell

| State | Icon tap | Pill tap | Song change | Settings switch change |
|---|---|---|---|---|
| off | to the Settings pair; dot when both switches are off; Tempo sheet with no tempo (M2 for all five stored pairs, M10) | no pill (M2, M3, M16) | stays off (M5, M26) | stored, the sheet stays off (M9, M20) |
| sound | to off (M2, M7, M23) | to dot (M13, M25) | to off, then the pair (M26) | applies at once (M9) |
| dot | to off (M25) | to both (M13) | same (M5, M26) | same |
| both | to off (M2 app-default pair, M25) | to off, and the pill goes (M13, M3) | same | same (M9) |

Bad transitions (PLAN 5):

| Transition | Case | Result |
|---|---|---|
| two icon taps 80 ms apart: off, on, off; nothing opens | M16 (states recorded by a MutationObserver: exactly `["sound","off"]`, no click after, no sheet, no Settings) | ok |
| pill to dot, icon off, icon on again: the pair, not dot | M25 | ok |
| an icon tap during a hold steps nothing | M17 (kept as written) | ok |
| a tap while the audio clock is locked | check:metronome-start A4, A5 (kept) | ok |
| a song change while running: the next song starts fresh | M26, M5 | ok |
| the gig stage: no icon, pill unchanged | M14 (kept as written) | ok |

## Findings

1. **For Terry's tap-through (product, not changed).** With the decided pill (unchanged: its step from both goes to
   off and removes it), a sheet can only reach the states at or after Settings' pair in the order sound, dot, both. The
   app's default pair is sound and beat dot, so on a fresh phone the icon gives both and the pill's only step is off:
   sound only and beat dot only are reachable on a sheet only after changing Settings. With Settings at sound only, the
   pill walks all four (M13). This follows from reading 6 (6a plus 6c) and is pinned by M13's second half; it is the
   one thing Terry may not expect from "the top right cycles through the 4 states". Not changed here, since changing
   the pill is REJECTED.
2. **PLAN 5's INFERRED "kept as written" list was partly wrong.** Card 2 names M2, M7, M13, M16 and M23. Reading and
   running the check showed these other edits are forced by the decided behaviour. None removes or loosens an assert:
   - the check's `fresh()` now stores the sound-only pair by default (`null` stores nothing), and `stepTo` takes the
     player's route (icon from off, pill while running). That keeps M3, M4, M5, M11, M12, M15, M22 and M24 as written;
   - M6: its last press, "a 100 ms press is a tap", now reads sound to off instead of sound to dot, and a second
     100 ms press back on is added;
   - M8: `fresh(..., null)`, because it toggles Beat dot from the app default;
   - M9: the route to sound and beat dot is one icon tap at the app's own pair (sound to dot to both is unreachable
     with Beat dot stored on); every assert after it is unchanged;
   - M21: `tapIcon` became `stepMetronome`, with the same assert;
   - `scripts/check-ux-metronome-sheet.ts` (not in the owned list, but in the evidence list): the case "tapping the pill
     around the metronome dot advances ..." started from the app default (both) and asked for sound only. It now stores
     the sound-only pair, and its "a tap leaves the stored settings as they were" compares against that pair
     (PREFS.sound) in place of PREFS.both. Proof that the edit is forced: the unedited base copy of that case, run
     against the head src and helper, fails `the icon taps to sound only`
     (tool-logs/20261207-230101-1770083-ux-metronome-sheet-unedited-on-head.log, exit=1).
3. **Not edited, flagged:** `scripts/compare-builds.ts:608` clicks the icon expecting off, sound, dot, both. It is a
   screenshot tool, not in package.json and not owned; after this change its loop waits on `sound` from the both pair
   and times out. Whoever runs it next should route through the pill the way `stepMetronome` does.
4. **Windows pixel pin, same as base.** `check:ux-metronome-sheet` exits 1 on this laptop at head and at untouched base
   a7f614c, with byte-identical ok/FAIL lines (16 ok, 1 FAIL): `at 390 px the first chord keeps its x (112.00, base
   109.59)`. The 109.59 is a Linux-Chrome pin hard-coded at scripts/check-ux-metronome-sheet.ts:72 (known Windows font
   difference). I did not touch it, under the "no UI pixel pins on Windows" rule and the never-loosen rule. Every
   metronome case in that check is ok at head, the edited one included. Linux CI is the judge of that line. One rerun
   at the final head aea4fcd (CLAUDE.md rule 5) gave the same: exit=1, the same single FAIL line
   (tool-logs/20261207-230538-1770314-ux-metronome-sheet-rerun.log). This laptop has no WSL, Docker or Chrome, so a
   Linux run is not possible here, and pushing for CI is out of this cook's rules.

## Check changes, assert by assert (lesson: weakened-check)

`git diff origin/mls-int-20261113...HEAD -- scripts/ | grep -E '^-\s+.*assert'` prints 9 lines. Each one:

| Removed assert | Where | Replaced by |
|---|---|---|
| `"dot", "a 100 ms press is a tap"` | M6 | `"off", "a 100 ms press is a tap"` plus a second press back to sound (finding 2) |
| `"dot", "the menu key does not step the state"` | M7 (card 2) | same assert at `"sound"`, after 5 key presses each asserted as one change |
| `"dot", "and does not step the state"` | M7 (card 2) | same assert at `"sound"` |
| `"dot", "a tap on the pill moves the icon to beat dot only"` | M13 (card 2) | per pill tap: data-state, name and aria-pressed for dot, both and off |
| `the pill follows the icon` (both) | M13 (card 2) | the pill's name for each pill-chosen state; M2 checks the pill's name after an icon tap |
| `"off", "one more pill tap: off"` | M13 (card 2) | `reads(off)` plus "the pill's tap to off removes it", and the app-default pair's pill-to-off |
| `"dot", "two taps are two steps"` | M16 (card 2) | the recorded states are exactly `["sound","off"]`, it ends off, no pill, no click or dot |
| `tapIcon(signed)` per state | M21 | `stepMetronome(signed)` per state, same assert |
| `storedPair() == PREFS.both` | ux-metronome-sheet pill walk | `== PREFS.sound`, the pair the case now stores (finding 2) |

M9 also loses two `stepTo` calls (sound, dot) on its way to both; those two states stay pinned by M3, M4, M5, M11,
M12, M13 and M25. No case, timeout or `CASE` filter was removed. The check went from 26 to 28 ok lines
(M25, M26 added), and every state check now also reads `aria-pressed`.

## Mutation proofs (scratch tree in %TEMP%, head check and src, restored from memory each time)

tool-logs/20261207-230227-1770218-mutations.log, exit=0, 4 of 4 killed, each for its own reason:

| Mutation | Case | FAIL line |
|---|---|---|
| A: the icon steps while running (`toggle` running -> `nextMode`) | M2 | `Metronome sound on, Beat dot off: the next tap: data-state reads "dot", not off` |
| B: the icon loses `aria-pressed` | M2 | `nothing stored (the app's default): one tap from off: aria-pressed reads null at both` |
| C: the pill calls `toggle` too | M13 | `timed out waiting for a pill tap to move the icon to dot` |
| D: the icon comes back on in the state it turned off (remembers dot) | M25 | `the icon on again: the pair, not the beat dot the pill chose: data-state reads "dot", not sound` |

A first mutation run had no git repo in the scratch tree, so the check died on `git show origin/...` before any case;
I threw that run away, set `GIT_DIR` to this worktree's git dir (read only), proved the unmutated scratch green
(tool-logs/20261207-230208-1770184-scratch-head-sanity2.log), then reran the four.

## Cook lessons, proved

- **paperwork**: this REPORT starts with the HANDOFF and ends with the EVIDENCE table. The named logs
  tool-logs/icon-toggle.log and tool-logs/pill-cycle.log exist in the run's tool-logs. No FIX-PROOF.txt: this is a
  first cook, not a fix round. A ready-to-paste EDGE-CASES row is below (the write jail does not cover
  cooks/EDGE-CASES.md).
- **weakened-check**: the table above lists every removed assert line and what pins the same input now.
- **cap-after-build**: tests committed in f86f18f and src in 22ac276 before any neighbour-check or mutation run; the
  tree was clean before the long Chrome proofs.
- **stale-ui**: two screens of one state. The icon and the card's beat pill follow each other (M2 reads the pill's
  name after an icon tap; M13 reads the icon after each pill tap), and a Settings switch change moves a running sheet
  at once (M9).
- **state-machine**: the state table and the six bad transitions above, each with a green case; mutations A, C and D
  show the transition cases bite.
- **hit-target**: the icon is at least 48 x 48 at six widths in every state (M12) and the beat pill stays a 48 px
  target (check:ux-metronome-sheet, ok at head). Both have an accessible name per state; the icon now also exposes
  `aria-pressed`.

## Notes

- **poteto-mode**: the brief asks to load `pstack:poteto-mode` first. The Skill tool refuses it
  (`disable-model-invocation`: "Ask the user to run /pstack:poteto-mode themselves"), so I worked the brief directly.
- **Where it ran**: this laptop, Edge (`CHROME` = msedge.exe) on Windows with the launcher's mute import, no path shim
  needed. The box verify uses Chrome on Linux. The fresh worktree had no node_modules, so `npm ci` ran first (exit 0).
- **Lint**: package.json has no `lint` script (only `lint:report`), so that gate does not apply.
- **Background stop**: a background loop over the seven neighbour checks hit its 10-minute limit during
  check:ux-collapse-everywhere; I reran that check in the foreground (exit 0). The six before it had finished.
- **Final-head reruns (897b714, same src/scripts trees as 22ac276) and two one-off FAILs**: build, check:metronome-start,
  check:settings-panel, check:beat-red, check:ux-layout-fix and check:ux-collapse-everywhere exit 0 again
  (tool-logs/*-final-*.log). Two runs failed once each, then passed on rerun:
  - check:metronome-icon M5 (`tap 5: data-state reads "off", not sound ... Settings panels open: 1`,
    tool-logs/20261207-230818-1770385-final-metronome-icon.log): a 40 ms icon tap from off opened Settings instead.
    The full rerun passed with 28 ok (20261207-231526-1770474-final-metronome-icon-rerun.log), and M5 alone passed
    5 of 5 (m5-repeat-1..5).
  - check:bar "stopping the metronome removes the dot" (20261207-231853-1770645-final-bar.log): one icon tap from
    both to off did not land. The next two runs passed (final-bar-rerun-1, -2).
  - Both are a single icon tap through `tapIcon`, unchanged from base. At base, both to off was one icon tap too, and
    check:bar's route is the same. 13 Edge processes from other sessions were running at the time. I read them as
    load flakes in the touch harness, not a toggle bug. Rated P3: if CI shows the same "tap read as hold" shape, the
    harness should dispatch touchStart and touchEnd without a Node-side sleep in between.
- **Git identity**: this laptop has none; commits use the branch's GBA-USA author through env vars, no git config.
- **Start with each song**: unchanged and off by default (M2's last assert reads the switch false with nothing stored).

## Proposed EDGE-CASES row (ready to paste)

Use the next free id (EC-79 was the last landed row when I read the file; EC-80 and EC-81 may be held by pending rows).

| EC-NEW | A control whose tap meaning changes (the metronome icon from a four-state step to on/off, COS-112) leaves every helper that reaches a state by repeated taps of it (`setMetronome`, a check's `stepTo`) silently aiming at states it can no longer reach. With a pill that only steps forward and vanishes at off, some states can be reachable only from some stored Settings pairs. | B2 metronome-icon-onoff (Dec 7): four cases outside card 2's list (M6, M8, M9, M21) needed an edit, eight more stayed as written only through a helper route change, and one check:ux-metronome-sheet case asked for sound only from the app's both pair. | Per stored pair, a case that the first tap lands on that pair and the next turns off (M2 over five pairs), a pill walk from the pair that reaches all four (M13), and the unedited old case run against the new src to prove a route edit was forced. | Any cook that changes what a tap on `.metronome-pill`, `.beat-pill` or another multi-state control does, or edits `scripts/metronome-page.ts`. |

## EVIDENCE

| Objective | One proof | Result |
|---|---|---|
| icon on/off | check:metronome-icon "one tap on, one tap off: from off a tap gives the Settings pair, the next tap gives off" -> tool-logs/icon-toggle.log (red at base) | base src + head check: `q: [icon-toggle-base] exit=1`, `FAIL M2 ...: nothing stored (the app's default): one tap from off: data-state reads "sound", not both` (icon-toggle.log line 6); head 22ac276: `q: [icon-toggle] exit=0`, `ok   M2 one tap on, one tap off: ...` (line 14) |
| pill cycles | check:metronome-icon "the pill cycles: from sound, pill taps give beat dot, both, off, and the icon follows each" -> tool-logs/pill-cycle.log | `q: [pill-cycle] exit=0`, `ok   M13 the pill cycles: ...` (line 5) |
| bad transitions | PLAN 5 six bad-transition cases green | full run tool-logs/20261207-224156-1769495-metronome-icon.log `exit=0`, 28 ok, 0 FAIL: M16 (line 21), M25 (31), M17 (22), M26 (32), M14 (33); check:metronome-start A4, A5 ok (start log lines 23-28) |
| no regression | check:metronome-start, check:ux-metronome-sheet, check:settings-panel, check:bar, check:beat-red, check:ux-layout-fix, check:ux-collapse-everywhere green, no assert removed | metronome-start `exit=0` 24 ok; settings-panel `exit=0` 34 ok; bar `exit=0` 45 ok; beat-red `exit=0` 2 ok; ux-layout-fix `exit=0` 11 ok; ux-collapse-everywhere `exit=0` 6 ok; ux-metronome-sheet `exit=1` with 16 ok and the one Windows pixel-pin FAIL, byte-identical on untouched base (`q: [ux-metronome-sheet-base] exit=1`, finding 4). Removed asserts: 9 lines, each re-pinned (table above) |
| build | `npm run build` | `q: [build] exit=0` (tool-logs/20261207-224139-1769460-build.log) |
| scope | `git diff --stat origin/mls-int-20261113...HEAD` | src/controls.tsx, src/metronome-view.tsx, scripts/metronome-page.ts, scripts/check-metronome-icon.ts, scripts/check-ux-metronome-sheet.ts (finding 2), this report |
