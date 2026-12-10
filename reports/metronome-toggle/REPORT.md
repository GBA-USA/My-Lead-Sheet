## HANDOFF
GOAL: The metronome icon is a plain on/off button. The top-right pill cycles sound only, sound and beat dot, beat dot only. Back on, the icon returns to the last mode.
DECIDED: Opus high (audio and timing). Brian via Carl, Dec 10 (board m_mxho0ii519d6f57c3c). The last mode is the stored Sound and Beat dot pair; each pill tap saves it. No new stored field. Gig stage unchanged.
REJECTED: Off in the pill cycle; a new storage key; edits to src/controls.tsx or src/App.tsx.
Ruled out: changing nextMode or METRONOME_MODES (stage and check P use them).
DONE MEANS: evidence rows pass; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE: 0037064: src/metronome-view.tsx (step, toggle, startMode), src/metronome.ts.
NEEDS TERRY: none
Decisions locked (planning grill): none needed
Context budget: 200K

# metronome-toggle (cook/metronome-toggle, base 0037064)

## Fix pass 2 (corrective retry 2 of 2, Terry t730u, Dec 10)

CI Deep verify at 5725da2 (run 48597625015) was red on three checks. The shard logs (artifacts `logs-shard-1`,
`-5`, `-7`) show these causes:

| Check | Red at 5725da2 (CI shard log) | Cause |
|---|---|---|
| check:metronome-icon | M11 `no stored byte changed, the song's draft included` | each pill tap saves the pair (DECIDED) |
| check:ux-metronome-sheet | base Band case `'sound' !== 'both'` (:707), then :712 and :728 | the pill steps dot to sound and never off, and saves (DECIDED) |
| check:chord-edit | C19 `@360px tap on the pill's left edge ... left the metronome at "dot", want "off"` | the pill steps both to dot, never off (DECIDED) |

No product code changed in this pass. Each red is an assert that pins the old pill (four states, or no save), and
the GOAL and DECIDED lines forbid exactly that. No code change can turn them green without putting off back in the
cycle (REJECTED) or dropping the save (DECIDED). The CoS note says both metronome checks must exit 0 and gives M11's
re-pin word for word. So this pass re-pins just the forced asserts and leaves every other line alone:

- **icon M11** (CoS wording). The title clause "leave the song's stored draft and every stored byte alone" becomes
  "the song's draft and every other stored key stay byte for byte, metronome prefs change just in Sound and Beat dot
  (as M11b pins)". The rest of the title is the base's, word for word. The base assert `deepEqual(snapshot, before)`
  becomes two byte-exact asserts. Every key but `leadSheetsMetronome` must match. The prefs' bytes must equal the
  seeded bytes with only `"indicator":false` turned to `true`, the walk's last pill mode (sound and beat dot). A new
  guard checks that the walk starts from the seeded bytes. The base's later `notDeepEqual(snapshot, before)` (a speed
  change is held in the draft) would pass for free once the prefs change. It now compares the non-prefs keys, so it
  still proves the draft changed, as on base.
- **ux Band case** ("in Band mode, a member turning Sound off ..."). This is the same clause as M11 (a pill tap
  saves its pair) plus the cycle order, so it is re-pinned the same way. Three asserts change, message text word for
  word:
  - :711 now wants `sound`: the member's pill steps beat dot only to sound only.
  - :716 now wants `PREFS.both`: the member's own pill tap and Dot switch made the member's pair.
  - :732 now wants `dot`: the leader's pill steps sound and beat dot to beat dot only.
  The case's claim is unchanged: the leader's stored pair, pill state, click and dot, and no request carries Sound or
  Dot. The pass 1 case "in Band mode with the three-mode pill" still proves that the member's own Sound off survives
  until the member's own pill tap.
- **chord-edit C19** (not on the brief's owned list; the retry names it as a failure to fix). Only the state the edge
  tap lands at changes, `"off"` to `"dot"`, with the comment. The 60-position hit sweep, the tap and the "lost 0/60"
  assert are unchanged. The CI log already shows the tap landing on the pill at every width (`edge tap -> dot`).

None of these asserts is loosened: each still pins one exact state or exact bytes. Nothing was removed, skipped or
re-timed. Paperwork: the closing evidence table now carries all four of the brief's rows ("M2 one tap on, one tap off",
"pill cycles three modes", "icon on gives last mode", "M12 fits"). The judge's VERIFY.md text was copied to
`cooks/reports/VERIFY-metronome-toggle-fixpass1-judge.md`, and the tracked repo-root VERIFY.md was restored to HEAD,
not committed.

The pstack poteto-mode skill could not be loaded: the Skill tool refuses it (disable-model-invocation). This pass
ran without it.

## Fix pass 1 (self-check, Dec 10)

The self-check gave FAIL: P0 M11 loosened, P2 three Band-mode asserts re-pinned, plus nits. Pass 1 put M11, M9 and the
Band case back to base and added new cases for the new behaviour:

- **M11b the pill saves only its pair.** Seeded with a field this build does not know, the same four taps leave every
  other key byte for byte. The prefs' bytes change only in the pair, the unknown field stays, no default is added,
  and a reload loads them.
- **ux "in Band mode with the three-mode pill ..."** Each phone's pill tap saves only on that phone. The member's own
  Sound off survives until the member's own pill tap. No request from either phone carries Sound or Dot.
- **M9** back to the base `stepTo("both", ...)`.
- **Pill save writes only its pair** (`{ ...stored, sound, indicator }`), so unknown fields keep their bytes.
- "pill cycles three modes" runs 360 to 1440 px in day and stage.

Pass 2 above settles M11 and the Band case, which pass 1 left red.

## What changed (whole branch)

- `src/metronome.ts`: new `SHEET_MODES = ["sound", "both", "dot"]` and `nextSheetMode(mode)`. It steps sound only,
  then sound and beat dot, then beat dot only, then round again. It never returns off; from off it gives sound only.
  `nextMode` and `METRONOME_MODES` are unchanged, so the gig stage and check P still use the four.
- `src/metronome-view.tsx`: a beat pill tap on a sheet (`sheetStep`) applies `nextSheetMode(current)` through
  `setPrefs`, which moves the running sheet with no clock restart. It saves only that pair into the stored object. A
  pill tap that lands at off does nothing. The icon's `toggle` and `startMode` are unchanged. Because each pill tap
  saves the pair, "Settings' pair" is now the last mode, and both off still starts at beat dot only. On the gig
  stage `step` still calls `stageStep` (the four, off included). There is no new storage key or field, and
  `src/controls.tsx` and `src/App.tsx` are untouched.
- `scripts/metronome-page.ts`: `stepMetronome` reaches the next of off, sound, dot, both by real taps through
  `setMetronome`. `setMetronome` is unchanged in code; its doc gives the new pill order.
- `scripts/check-metronome-icon.ts`, `scripts/check-ux-metronome-sheet.ts`: new cases and the re-pins (below).
- `scripts/check-chord-edit.ts`: the one C19 re-pin (fix pass 2).

What the player sees: one icon tap turns it on or off. On starts in the last mode; the very first time, that is
Settings' pair. The pill steps sound only, sound and beat dot, beat dot only, round again, and never off.

## Tests first (each red on the base, green at head)

New cases in `check:metronome-icon`:
- **P2 pill cycles three modes, for 500 seeded inputs.** `nextSheetMode` never returns off, steps in the three-mode
  order and comes back after three steps; `nextMode` still steps the four.
- **pill cycles three modes.** At 360, 390, 768, 1024, 1280 and 1440 px, in day and stage, six pill taps go both,
  dot, sound, both, dot, sound and never reach off. After each tap the icon follows. The pill is still a named,
  on-screen target of at least 44 px, hit at its centre, with no sideways scroll, and the pair is saved. Two finger
  taps 80 ms apart step exactly twice.
- **icon on gives last mode.** Reload, next song, Settings over the song with no reload (second screen), no tempo,
  both off stored, and old saved data `{"sound":false}`.
- **M11b the pill saves only its pair** (fix pass 1).

New case in `check:ux-metronome-sheet` (fix pass 1): **in Band mode with the three-mode pill**.

Base-red and bite proofs from round 1 (logs in runs/My-Lead-Sheet_metronome-toggle_20261210-100605/tool-logs):
`[base-red-cycle] exit=1`, `[base-red-last] exit=1`, `[bite-cycle] exit=1`, `[bite-last] exit=1`,
`[bite-ux] exit=1` (bite: off put back into `SHEET_MODES`).

## Re-pins (each assert re-pinned only because the decided design forces it)

Named in the brief:
- **icon M5.** The icon's on stores nothing (the bytes stay the seeded ones). After each step the stored pair is
  the pill's last mode, and at the end Settings shows that pair.
- **icon M13.** From sound only, the pill gives both, dot, sound, never off, and each is saved.
- **icon M25.** Back on gives the last mode (both), not the first pair. The icon still turns off every state the
  pill reaches.
- **icon M26.** Only the last tap changed: the next song's first icon tap gives the last mode (dot).
- **ux "Settings Sound and Dot... pill".** The pill moves from beat dot only to sound only, and that is saved as
  Sound and Dot.
- **ux "tapping the pill ... then off".** Now "... never off, and saves each as Sound and Dot".
- **Helpers** `stepMetronome` and `setMetronome`, and the check-local `stepTo` built on them.

By the fix pass 2 retry (CoS note), not named in the brief: icon **M11** (one clause), ux **Band case** (three
asserts), chord-edit **C19** (one assert). The reasons are in fix pass 2 above and in QUESTIONS 1 and 2.

## QUESTIONS

Items 1 and 2 are records the CoS note asked for, not open decisions: both re-pins are done and green at head.

1. **M11 re-pinned (fix pass 2, done), by the CoS note's own wording.** "Every stored byte alone" contradicts the DECIDED
   line, because the walk has to show sound and beat dot and each pill tap saves it. The clause now reads "the song's
   draft and every other stored key stay byte for byte, metronome prefs change just in Sound and Beat dot (as M11b
   pins)", with byte-exact asserts. The rest of M11 is the base's text.
2. **ux Band case and chord-edit C19 re-pinned (fix pass 2, done).** These were not on the brief's re-pin list, so
   the brief's default was "leave, list under QUESTIONS". The corrective retry (2 of 2) supersedes that default for
   these three named reds: it says "Fix ONLY these failures" (check:chord-edit, check:ux-metronome-sheet,
   check:metronome-icon) and that both metronome checks must exit 0. No code change can: dot to both and both to off are the old pill, which
   the GOAL replaces and REJECTED forbids. Each re-pinned assert keeps its message and pins one exact state or pair.
   If the owner prefers these two left red, revert the hunks marked "metronome-toggle fix pass 2" in
   `scripts/check-ux-metronome-sheet.ts` and `scripts/check-chord-edit.ts`.
3. **Gig stage reads the saved pair (resolved by the DECIDED line, no open decision).** A pill tap to beat dot only on
   a practice sheet saves Sound off, and the gig stage reads `prefs.sound` for the band click. That read is base
   code: `git show 0037064:src/metronome-view.tsx` line 81 is `onStage ? { sound: prefs.sound, ... }`, and base
   `stageStep` (line 194) already saved stage taps into the same pair. The branch's only change near the stage is the
   sheet side of the `step` dispatch; the stage side still calls `stageStep`. The DECIDED line makes the last mode
   "the stored Sound and Beat dot pair", the very pair Settings' Sound switch writes and the stage has always read.
   So "Gig stage unchanged" holds in code, and M14 is green at head (`[head2b-metronome-icon] exit=0`, log :37).
4. The `sheetStep` guard (a pill tap at off does nothing) has no case. No real tap can reach it: the pill unmounts at
   off.
5. Other unowned checks that call `setMetronome` or tap the pill (check:bar, check:beat-red, check:metronome-start,
   check:ux-collapse-everywhere, check:ux-layout-fix, check:ux-theme-sweep, check:settings-panel) only target both or
   off with the icon. CI Deep verify at 5725da2 found only the three reds above.
6. **Pre-existing:** the `controls.tsx:445` doc still says the pill "steps the four states". The brief forbids editing
   controls.tsx.

## Cook lessons, proved here

- **weakened-check:** every re-pin keeps an exact expected value (state or bytes). M11's speed-change assert is
  scoped to the non-prefs keys so it cannot pass for free. Nothing was removed, skipped or re-timed. Every unnamed
  re-pin is listed under QUESTIONS with why.
- **stale-ui:** one owner (`useMetronome`'s prefs, which Settings reads). "icon on gives last mode" opens Settings
  over the running song with no reload and reads the pill's pair.
- **hit-target:** "pill cycles three modes" checks the pill is at least 44 px, named, on screen and hit at its
  centre after every tap, at 6 widths in 2 themes. chord-edit C19 still hit-tests the pill's edge over 60 scroll
  positions.
- **data-shape:** no new field. M11b proves an unknown field survives pill taps byte for byte. "icon on gives last
  mode" proves old `{"sound":false}` loads, gets only the pair written and reloads.
- **state-machine:** off, sound, both, dot. Icon on and off from each running state (M25). The pill from each running
  state (P2, M13, "pill cycles"). Two fast pill taps, two fast icon taps (M16), a song change while running, a reload,
  no tempo, both off stored, a Settings change while running (M9), and the gig stage's four (M14).

## Notes

- No push, deploy, Live, main, Brian's repo or Cloudflare Access was touched.
- Laptop cook (Windows): only the briefed checks plus check:chord-edit were run, not the full `npm run verify`.

## Evidence (fix pass 2; q logs in runs/My-Lead-Sheet_metronome-toggle_20261210-121343/tool-logs)

| Objective | One proof | Red at 5725da2 | Head (fix pass 2) |
|---|---|---|---|
| on/off | icon "M2 one tap on, one tap off" | ok (not a red) | ok (head2b-metronome-icon.log:9), `[head2b-metronome-icon] exit=0` |
| three-mode cycle | icon "pill cycles three modes" (and "P2 ... 500 seeded inputs") | ok (not a red) | ok (:35, P2 :6), `[head2b-metronome-icon] exit=0` |
| last mode | icon "icon on gives last mode" | ok (not a red) | ok (:36), `[head2b-metronome-icon] exit=0` |
| all screens | icon "M12 fits" | ok (not a red) | ok (:20), `[head2b-metronome-icon] exit=0` |
| stage unchanged | icon "M14 the gig stage" | ok (not a red) | ok (:37), `[head2b-metronome-icon] exit=0` |
| M11 re-pin (CoS) | icon "M11 never an edit ..." | FAIL, CI shard 7 | ok (:18), `[head2b-metronome-icon] exit=0` |
| Band case re-pin | ux "in Band mode, a member turning Sound off ..." | FAIL `'sound' !== 'both'`, CI shard 1 | ok (head2b-ux-metronome-sheet.log:25), `[head2b-ux-metronome-sheet] exit=0` |
| C19 re-pin | chord-edit "C19 beat pill over editable rows" | FAIL `want "off"`, CI shard 5 | ok, `edge tap -> dot` at 360/768/1280 (head2-chord-edit.log:27-28), "check:chord-edit passed: C1-C23 and G3-G4 ok" (:32), `[head2b-chord-edit] exit=0` |
| lint | `npm run lint` | — | not applicable: package.json has no `lint` script (only `lint:report`) |
| build | `npm run build` | — | `[build] exit=0` |
| coupled | `check:settings-panel` | — | `[head2b-settings-panel] exit=0` |
