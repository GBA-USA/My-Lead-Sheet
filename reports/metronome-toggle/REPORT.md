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

## What changed

- `src/metronome.ts`: new `SHEET_MODES = ["sound", "both", "dot"]` and `nextSheetMode(mode)`. It steps sound only, then
  sound and beat dot, then beat dot only, then round again. It never returns off; from off it gives sound only.
  `nextMode` and `METRONOME_MODES` are unchanged, so the gig stage and check P still use the four.
- `src/metronome-view.tsx`: a beat pill tap on a sheet (`sheetStep`) calls
  `setPrefs(clickOf(nextSheetMode(current)))`. That saves the new mode as Settings' Metronome sound and Beat dot
  pair, and the existing `setPrefs` path moves the running sheet to it with no clock restart. A pill tap that lands
  once the metronome is off does nothing. The icon's `toggle` and `startMode` are unchanged. Because each pill tap
  saves the pair, "Settings' pair" is now the last mode, and both off still starts at beat dot only. On the gig
  stage `step` still calls `stageStep` (the four, off included). There is no new storage key or field, and
  `src/controls.tsx` and `src/App.tsx` are untouched. Only doc comments changed beyond that.
- `scripts/metronome-page.ts`: `stepMetronome` now walks the cases' order (off, sound, dot, both) by real taps
  through `setMetronome`: the icon to turn on or off, pill taps in between. `setMetronome` itself is unchanged in
  code; its doc now gives the new pill order (at most three taps to any state).
- `scripts/check-metronome-icon.ts`, `scripts/check-ux-metronome-sheet.ts`: new cases and re-pins (below).

What the player sees: one icon tap turns it on or off. On starts in the last mode; the very first time, that is
Settings' pair. The pill steps sound only, sound and beat dot, beat dot only, round again, and never off.

## Tests first (each red on the base, green at head)

New cases in `check:metronome-icon`:
- **P2 pill cycles three modes, for 500 seeded inputs.** For each input, `nextSheetMode` never returns off, steps in
  the three-mode order, and comes back after three steps; `nextMode` still steps the four.
- **pill cycles three modes.** At 360, 390, 768, 1024 and 1280 px, in day (light) and stage (dark), six pill taps
  go both, dot, sound, both, dot, sound and never reach off. After each tap the icon follows, and the pill is still
  there with its `aria-label` name. It is at least 44 px, on screen, and hit at its own centre. The page does not
  scroll sideways, and the pair is saved. The click still runs after the taps. Two finger taps 80 ms apart step
  exactly twice, and the saved pair matches what is shown.
- **icon on gives last mode.** Happy path: on, pill to both, pill to dot, icon off, icon on gives dot. Settings
  over the song (a second screen) shows that pair with no reload. After a reload, icon on gives dot. On the next
  song (803, with a tempo), icon on gives dot. A pill tap there to sound carries back to song 801. Failure paths: a
  song with no tempo opens the Tempo sheet, stays off, makes no sound and keeps the saved pair. With both off
  stored, the icon starts at beat dot only and saves nothing; a pill tap then saves sound only. Old saved data
  `{"sound":false}` loads (beat dot falls back to on), and a pill tap saves the whole prefs back.

Red on base:
- `[base-red-cycle] exit=1`: P2 "src/metronome.ts exports nextSheetMode". The browser case fails with "timed out
  waiting for 360 px day pill tap 1: the icon at both".
- `[base-red-last] exit=1`: "timed out waiting for pill tap 1: the icon at both".
- Full run with the base `src/` and the head checks: `[base-icon-full] exit=1`, 8 failed. Those are P2, M5, M11,
  M13, M25, M26 and the two new cases; every other case, M14 included, passes. `[base-ux-full] exit=1`, 3 failed:
  the three re-pinned ux cases.

Bite proof (off put back: `SHEET_MODES = ["sound", "both", "dot", "off"]`, then reverted):
- `[bite-cycle] exit=1`: P2 'from sound, steps ["both","dot","off","sound"] never reach off', and the browser case
  "360 px day pill tap 3: the icon at sound" times out.
- `[bite-last] exit=1`: "a pill tap on the next song: the icon at sound" times out.
- `[bite-ux] exit=1`: "tapping the pill ... tap 3: 'none' !== 'sound'".

## Re-pins (owned check files only; each assert re-pinned because the decided design forces it)

Named in the brief:
- **icon M5.** The stored-bytes asserts became: the icon's on stores nothing (the bytes stay the seeded ones), and
  after each step the stored pair is the pill's last mode. At the end, Settings shows that pair. Another song, and
  this one again, still open at off.
- **icon M13.** From sound only, the pill gives both, dot, sound, never off, and each is saved. From the app's own
  pair, the pill goes to beat dot only and stays; before, it went to off and disappeared.
- **icon M25.** Back on gives the last mode (both), not the first pair. The icon still turns off every state the
  pill reaches (both, dot, sound), and the last pill mode is what is stored.
- **icon M26.** Only the last tap changed: the next song's first icon tap gives the last mode (dot), not sound.
- **ux "Settings Sound and Dot... pill".** The pill moves from beat dot only to sound only (was both), and that is
  saved as Sound and Dot (was "stores nothing"). I added asserts that Settings reads the pill's pair and that
  Settings writes the same pair, so the rest of the case still flips real switches.
- **ux "tapping the pill ... then off".** Renamed to "... then sound and beat dot, then beat dot only, then sound
  only again, never off, and saves each as Sound and Dot". The order is sound, both, dot, sound, and each tap is
  saved. With Settings' Dot off, the pill steps sound only to both (was dot).

Not on the brief's list but forced by the same decision, in owned files. Listed again under QUESTIONS:
- **icon M11.** "every stored byte alone" became: every localStorage key except `leadSheetsMetronome` is
  byte-identical, the song's draft included. The metronome prefs differ only in sound, indicator and the
  startWithSong default, and the saved pair is the pill's last mode. Save and Revert never show, and leaving asks
  nothing.
- **icon M9.** One call changed from `stepTo("both")` to `iconTo("both")`. `stepTo` now walks four states by
  taps, and M9's own comment says one icon tap gives the app's pair, so `iconTo` asserts exactly that. This is
  stricter, not looser.
- **ux "in Band mode ..."**: three asserts. The member's pill goes from dot to sound (was both). The member's own
  stored pair is both (their own pill tap plus their Dot switch; was dot). The leader's own pill goes from both to
  dot (was off). The case's point still holds: nothing either phone does reaches the other phone or any request
  body.

Nothing was removed, skipped or re-timed. Every other case runs as before through the helpers. M3, M4, M10, M12 and
M21 walk the four states through the new `stepMetronome` and are green.

## QUESTIONS

1. Three re-pins (M11, M9's one call, and three asserts in the ux band-mode case) were not on the brief's "turns
   red" list. All three are forced by "each pill tap saves it" or by the new order, and all are in owned files, so I
   re-pinned them narrowly and did not leave them red. Please confirm that reading of "Other red: leave".
2. Unowned checks that call `setMetronome` (check:bar, check:beat-red, check:metronome-start,
   check:ux-collapse-everywhere, check:ux-layout-fix, check:ux-theme-sweep, check:settings-panel) only target "both"
   or "off". Under the default prefs the icon alone gives both, and the icon gives off, so no pill tap and no save
   happens there. check:settings-panel is green, and so are check:metronome-start (`[metronome-start] exit=0`) and
   check:beat-red (`[beat-red] exit=0`), run as extra evidence. The rest were not run, per the laptop rule, so CI
   Deep verify is the gate for them.
3. The `sheetStep` guard (a pill tap that lands at off does nothing) has no browser case: the pill unmounts at off,
   so no real tap can reach it. The guard covers a click queued in the same frame as the icon's off.

## Cook lessons, proved here

- **stale-ui:** one owner (`useMetronome`'s prefs, which Settings reads as `metronome.prefs`). "icon on gives last
  mode" opens Settings over the running song with no reload and reads the pill's pair. The ux "Settings Sound and
  Dot..." case reads it too.
- **hit-target:** "pill cycles three modes" asserts the pill is at least 44 px, named by `aria-label`, on screen and
  hit at its centre after every tap, at 5 widths in 2 themes. M12 keeps the icon at least 48 px at 6 widths.
- **data-shape:** no new field. Old shapes load: `{"sound":false}` (case "icon on gives last mode") and the seeded
  prefs with no `startWithSong` (every case). P still parses 500 seeded junk objects as the base parser does.
- **weakened-check:** see Re-pins. Each one is said and why; nothing was loosened outside the forced asserts.
- **state-machine:** the states are off, sound, both and dot. Transitions tested: icon on and off from each running
  state (M25); the pill from each running state (P2, M13, "pill cycles"); two fast pill taps (two steps); two fast
  icon taps (M16); a song change while running (M26 and "icon on gives last mode"); a reload; a song with no tempo;
  both off stored; a Settings change while running (M9); the gig stage's four (M14, unchanged and green).

## Notes

- The brief asked me to load the `pstack:poteto-mode` skill. The Skill tool refused it ("disable-model-invocation:
  reserved for explicit user invocation"), so this cook ran without it.
- `node_modules` was missing in the worktree; `npm ci` inside the worktree fixed that (`[npm-ci] exit=0`).
- package.json has no `lint` script, only `lint:report`, which is watch-only and always exits 0. `[lint-report] exit=0`:
  "lint: 14 errors, 5 warnings; format: 5 files differ" on the changed files. `git blame` shows none of the flagged
  lines come from this cook's commit 3318f1d. They are `useMetronome`'s ref and hook-order lines 59 to 111 and the
  unchanged lines 10 and 1259 of check-metronome-icon and 118, 679 and 683 of check-ux-metronome-sheet. Prettier
  differences are the repo's long-line style.
- The stop hook flagged `[base-red-cycle] exit=1`. That run is the intended tests-first proof against the unchanged
  base code, not a pass condition. The same cases pass at head (`[icon-2] exit=0`).
- No push, deploy, Live, main, Brian's repo or Cloudflare Access was touched.

## Evidence (head; full logs in runs/My-Lead-Sheet_metronome-toggle_20261210-100605/tool-logs)

| Objective | One proof | Base / bite | Head |
|---|---|---|---|
| on/off | icon "M2 one tap on, one tap off" | ok on base (unchanged behaviour) | ok, `[icon-2] exit=0` |
| three-mode cycle | icon "pill cycles three modes" and "P2 pill cycles three modes" (500 seeded) | FAIL `[base-red-cycle] exit=1`; FAIL bite `[bite-cycle] exit=1` | ok, `[icon-2] exit=0` |
| three-mode cycle (ux) | ux "tapping the pill ... never off, and saves each as Sound and Dot" | FAIL `[base-ux-full] exit=1`; FAIL bite `[bite-ux] exit=1` | ok, `[ux-1] exit=0` |
| last mode | icon "icon on gives last mode" | FAIL `[base-red-last] exit=1`; FAIL bite `[bite-last] exit=1` | ok, `[icon-2] exit=0` |
| all screens | icon "M12 fits" (360 to 1440 px) and "pill cycles three modes" (360/390/768/1024/1280, day and stage) | — | ok, `[icon-2] exit=0` |
| stage unchanged | icon "M14 the gig stage" | ok on base, `[base-icon-full]` | ok, `[icon-2] exit=0` |
| build | `npm run build` | — | `[build] exit=0` |
| owned checks | `npm run check:metronome-icon`, `npm run check:ux-metronome-sheet` | — | `[icon-2] exit=0`, `[ux-1] exit=0` |
| settings panel | `npm run check:settings-panel` | — | `[settings-panel] exit=0` |
| coupled, unowned | `npm run check:metronome-start`, `npm run check:beat-red` | — | `[metronome-start] exit=0`, `[beat-red] exit=0` |
