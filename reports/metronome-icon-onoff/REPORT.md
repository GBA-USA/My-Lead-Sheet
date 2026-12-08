## HANDOFF
GOAL: COS-112. The metronome icon is on/off only; the top-right pill cycles the 4 states; sheets open with the Settings preference.
DECIDED: Terry t1376u, card t1381s6568 (Dec 7 4:33 PM ET), reading 6: first icon tap from off starts at the Settings pair; icon keeps its four looks; pill unchanged; "Start with each song" stays off. Opus high. B2, lane B (GBA), after A1 and B1 merge. PR 154, 161 merged.
REJECTED: changing the pill, the icon looks or the Start with each song default.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md section 5 (state table); COS-112-metronome-spec.md.
NEEDS TERRY: yes, Preview tap-through before merge (interaction change)
Context budget: 300K, reason: 1,102-line check

Status at hand-off: in progress (commit 1 of the cook: the tap classification below).

# metronome-icon-onoff (B2, COS-112)

## Commit 1: every direct tap on `.metronome-pill`, cycle-dependent or not

Read at base a7f614c (origin/mls-int-20261113). "Cycle-dependent" means the call only works if an icon tap steps
off -> sound -> dot -> both -> off. After this cook an icon tap toggles: off goes to the Settings pair (app default
sound and beat dot; beat dot when both switches are off), anything running goes to off.

| File:line | Tap | Prefs at the tap | Cycle-dependent? | Action |
|---|---|---|---|---|
| scripts/metronome-page.ts:65 `setMetronome` | icon up to 4 taps until a state | any | yes | the lever: icon on, then beat-pill taps; icon for off |
| scripts/metronome-page.ts:74 `openMetronomeSheet` | the speed, or the icon on a song with no tempo | any | no (no-tempo tap opens the Tempo sheet) | none |
| scripts/metronome-page.ts:36 `tapIcon` | one raw icon tap | any | no (a primitive) | none |
| scripts/check-metronome-icon.ts:298 `stepTo` (M2-M5, M9, M11, M12, M13, M15, M23, M24) | one icon tap, expects the next of four | app default, or a seeded pair | yes | steps by the player's route now: icon from off, beat pill while running |
| scripts/check-metronome-icon.ts:420 M6 | 100 ms press on the icon from sound, expects dot | seeded | yes | the press is still a tap; it now reads sound -> off |
| scripts/check-metronome-icon.ts:430 M7 | Enter, Space on the icon | default | yes | card 2: replaced (Enter on, Space off) |
| scripts/check-metronome-icon.ts:523 M10 | icon on a song with no tempo | default | no (opens the Tempo sheet) | none |
| scripts/check-metronome-icon.ts:632 M16 | two finger taps 80 ms apart, expects dot | default | yes | card 2: replaced (off, on, off) |
| scripts/check-metronome-icon.ts:648 M17 | second finger during a hold, expects off | default | no (must step nothing either way) | none |
| scripts/check-metronome-icon.ts:745 M21 | `tapIcon` off -> sound -> dot -> both | default | yes | steps by the player's route (icon from off, pill while running) |
| scripts/check-metronome-icon.ts:774 M22 | scripted `.click()` from off, expects sound | default | depends on the pair: off -> Settings pair | none once the check's songs open with the sound-only pair |
| scripts/check-metronome-icon.ts:812 M23 | taps through a busy page, expects the four | default | yes | card 2: replaced (on, off, on, off) |
| scripts/check-metronome.ts:193 `tapToBoth` | fake-dom icon taps until both | app default (both) | no: one tap gives both under step and toggle | none |
| scripts/check-metronome.ts:357 | icon tap at both, expects off | default | no: both -> off under step and toggle | none |
| scripts/check-metronome.ts:368 | icon tap with a refused resume, expects off | default | no | none |
| scripts/check-metronome-start.ts:875 A4 | `tapIcon` from off, expects sound | Sound only on (pair = sound) | no: the Settings pair is sound | none |
| scripts/check-metronome-start.ts:640, 677, 874 | `setMetronome(off)` | Sound only on | no (one icon tap to off) | none (lever) |
| scripts/check-bar.ts:366 | `setMetronome(both/off)` | default | no | none (lever) |
| scripts/check-beat-red.ts:28 | `setMetronome(both)` | default | no | none (lever) |
| scripts/check-settings-panel.ts:491 | `setMetronome(both)` | default | no | none (lever) |
| scripts/check-ux-layout-fix.ts:370, 386 | `setMetronome(both/off)` | default | no | none (lever) |
| scripts/check-ux-collapse-everywhere.ts:314, 329 | `setMetronome(both/off)` | default | no | none (lever) |
| scripts/check-ux-metronome-sheet.ts:181, 353, 609, 638, 687, 694 | `setMetronome(...)` | Sound off (dot), PREFS[state], Dot off (sound), default | no: each target is the Settings pair or reachable by pill from it | none (lever) |
| scripts/check-ux-metronome-sheet.ts:626 | `setMetronome(sound)` | app default (both) | **yes, and unreachable**: from the both pair the pill goes both -> off | the case must start from a sound-only pair (see below) |
| scripts/check-ux-theme-sweep.ts:497 (not owned) | `setMetronome(both)` | default | no | none (lever) |
| scripts/check-chord-edit.ts:2114 (not owned) | icon taps until both | default | no: one tap gives both | none |
| scripts/compare-builds.ts:608, 614 (not a check, not owned) | `.click()` off -> sound -> dot -> both, then off | default | yes | flagged, not edited: a screenshot tool, not in package.json |
| scripts/compare-builds.ts:623 | `.click()` on a song with no tempo | default | no | none |

Reads only (no tap): check-teach-screen.ts:81, check-ux-gig-view.ts:143, check-ux-layout-fix.ts:364, check-bar.ts:365/367, check-beat-red.ts:29/31.
