## HANDOFF
GOAL: The metronome icon is a plain on/off button. The top-right pill cycles sound only, sound and beat dot, beat dot only. Back on, the icon returns to the last mode.
DECIDED: Opus high (audio and timing). Brian via Carl, Dec 10 (board m_mxho0ii519d6f57c3c). The last mode is the stored Sound and Beat dot pair; each pill tap saves it. No new stored field. Gig stage unchanged.
REJECTED: Off in the pill cycle; a new storage key; edits to src/controls.tsx or src/App.tsx; editing check cases the brief did not name to make them pass.
Ruled out: changing nextMode or METRONOME_MODES (stage and check P use them).
DONE MEANS: evidence rows pass; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE: 0037064: src/metronome-view.tsx (step, toggle, startMode), src/metronome.ts.
NEEDS TERRY: yes. QUESTIONS 1 and 2: M11 and the ux Band-mode case are left red, as on base, because "each pill tap saves it" contradicts them. The owner picks one.
Decisions locked (planning grill): none needed
Context budget: 200K

# metronome-toggle (cook/metronome-toggle, base 0037064)

## Fix pass 1 (self-check, Dec 10)

The self-check gave FAIL: P0 M11 loosened, P2 three Band-mode asserts re-pinned, plus nits. The brief's rule is
"Turns red; re-pin only that assert: M5, M13, M25, M26, two ux cases. Other red: leave, list under QUESTIONS." The
first round re-pinned unnamed cases. This round puts them back.

- **P0 M11.** Back to the base text, byte for byte: title, walk and `assert.deepEqual(await snapshot(), before)`. It
  is red at head, and no code change can make it green without undoing the owner's decision. Seeded at sound only,
  the walk sound, dot, both, off has to show both, and showing both saves both. Listed under QUESTIONS 1.
  New case **M11b**, added rather than edited, holds what the decision allows, and holds it byte-exact. The same four
  taps show no Save or Revert and leave every other key byte for byte. The prefs' bytes change only in the pair, with
  an unknown field kept and no default added, and a reload loads them. Head masked `startWithSong`; M11b masks
  nothing.
- **P2 ux Band-mode case.** Back to the base text, byte for byte (`git diff 0037064` has no hunk there). It goes red
  at its first assert, "the member's pill cycles in Band mode as it does alone" (`both`, got `sound`). Listed under
  QUESTIONS 2. New case **"in Band mode with the three-mode pill ..."** proves the same isolation under the new pill.
  The member's own Sound off survives on the member's phone until the member's own pill tap. Each phone's pill tap
  saves only on that phone. The leader's click and dot keep going, and no request from either phone carries Sound or
  Dot.
- **M9.** Back to the base `stepTo("both", ...)`, so the first round's `iconTo` swap is gone.
- **P3 helper (`metronome-page.ts:76`).** The check-local `stepTo` is one icon tap from off again, then
  `stepMetronome` while it runs. So "tap 1" in M6, M9, M10 and M15 again proves that one icon tap gives the last mode.
  M24 (`check-metronome-icon.ts:864`) calls `stepMetronome` directly, on a second song where the last mode is no
  longer the one it wants. M24 is not on the brief's list, so it keeps the multi-tap helper and the nit stands there.
- **P3 unknown fields (`metronome-view.tsx:153`).** A pill tap now writes only its pair into the stored object
  (`{ ...stored, sound, indicator }`, or the parsed prefs when nothing or junk is stored). An unknown field and a
  default never stored keep their bytes. Settings' own writes are unchanged and still write every pref. My own case
  "icon on gives last mode", added on this branch, had pinned the old whole-prefs write for `{"sound":false}`. It now
  pins the exact bytes `{"sound":true,"indicator":false}` and adds a reload that turns on at sound only.
- **P3 1440 px.** "pill cycles three modes" now runs `WIDTHS`, which is 360 to 1440, in day and stage.
- **P3 gig stage (`metronome-view.tsx:166`).** No code change. Listed under QUESTIONS 3 for the owner.
- **P3 `sheetStep` guard at off.** Still no case. The pill unmounts at off and React flushes a tap before the next
  one, so no real tap reaches it (QUESTIONS 4).
- **P3 pre-existing, `controls.tsx:445` doc.** The brief forbids editing controls.tsx. Left as it is.

Repro first, then head. "Head" in the table at the end means the fix commit. "acc37df src" means the fix commit's
checks run with acc37df's `src/metronome-view.tsx`.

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
- `scripts/check-metronome-icon.ts`, `scripts/check-ux-metronome-sheet.ts`: new cases and the named re-pins (below).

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
- **M11b the pill saves only its pair** (fix pass 1). Described above.

New case in `check:ux-metronome-sheet` (fix pass 1): **in Band mode with the three-mode pill**. Described above.

Base-red and bite proofs from round 1 (logs in runs/My-Lead-Sheet_metronome-toggle_20261210-100605/tool-logs):
`[base-red-cycle] exit=1`, `[base-red-last] exit=1`, `[bite-cycle] exit=1`, `[bite-last] exit=1`,
`[bite-ux] exit=1` (bite: off put back into `SHEET_MODES`).

## Re-pins (named in the brief only; each assert re-pinned because the decided design forces it)

- **icon M5.** The icon's on stores nothing (the bytes stay the seeded ones). After each step the stored pair is
  the pill's last mode, and at the end Settings shows that pair.
- **icon M13.** From sound only, the pill gives both, dot, sound, never off, and each is saved.
- **icon M25.** Back on gives the last mode (both), not the first pair. The icon still turns off every state the
  pill reaches.
- **icon M26.** Only the last tap changed: the next song's first icon tap gives the last mode (dot).
- **ux "Settings Sound and Dot... pill".** The pill moves from beat dot only to sound only, and that is saved as
  Sound and Dot.
- **ux "tapping the pill ... then off".** Now "... never off, and saves each as Sound and Dot".
- **Helpers** `stepMetronome` and `setMetronome` (named in the brief), and the check-local `stepTo` built on them.

Not re-pinned, left as on base: M9, M11, ux Band mode. Nothing was removed, skipped or re-timed.

## QUESTIONS

1. **M11 is red at head and cannot be green under "each pill tap saves it".** Its walk has to show both, and
   showing both saves both over the seeded sound only. Keep the decision, and the owner re-pins M11 (M11b already
   holds the byte-exact version)? Or drop the save, and the last mode needs somewhere else to live, which the
   brief rejected.
2. **The ux Band-mode case is red at head for the same reason.** The member's pill goes dot to sound (base wants
   both), and the member's own pill tap overwrites the member's Sound off (base wants it kept). The new Band case
   proves the isolation and that Sound off survives until the member's own pill tap. The owner picks: re-pin the
   base case to the new order, or keep a tap from saving.
3. **Gig stage side effect.** A pill tap to beat dot only on a practice sheet saves Sound off, and the gig stage
   reads `prefs.sound` for the band click (`metronome-view.tsx:86`). So it also silences this phone's click on the
   gig stage until Sound is turned back on. This follows from "each pill tap saves it". Is that wanted?
4. The `sheetStep` guard (a pill tap at off does nothing) has no case. No real tap can reach it.
5. Unowned checks that call `setMetronome` (check:bar, check:beat-red, check:metronome-start,
   check:ux-collapse-everywhere, check:ux-layout-fix, check:ux-theme-sweep, check:settings-panel) only target both
   or off, so no pill tap happens there under the default prefs. The self-check ran check:bar and
   check:ux-layout-fix green at acc37df; this round runs check:settings-panel and check:metronome-start (pill save
   path changed).

## Cook lessons, proved here

- **weakened-check:** M9, M11 and the ux Band-mode case are back to base byte for byte. The new behaviour lives in
  the new cases M11b and "in Band mode with the three-mode pill". The base cases stay red, and QUESTIONS 1 and 2
  carry them to the owner.
- **stale-ui:** one owner (`useMetronome`'s prefs, which Settings reads). "icon on gives last mode" opens Settings
  over the running song with no reload and reads the pill's pair.
- **hit-target:** "pill cycles three modes" checks the pill is at least 44 px, named, on screen and hit at its
  centre after every tap, at 6 widths in 2 themes.
- **data-shape:** no new field. M11b proves an unknown field survives pill taps byte for byte. "icon on gives last
  mode" proves old `{"sound":false}` loads, gets only the pair written and reloads.
- **state-machine:** off, sound, both, dot. Icon on and off from each running state (M25). The pill from each running
  state (P2, M13, "pill cycles"). Two fast pill taps, two fast icon taps (M16), a song change while running, a reload,
  no tempo, both off stored, a Settings change while running (M9), and the gig stage's four (M14).

## Notes

- The repo-root VERIFY.md holds the self-check's output from the runner. I did not commit it.
- No push, deploy, Live, main, Brian's repo or Cloudflare Access was touched.

## Evidence (fix pass 1; logs in runs/My-Lead-Sheet_mlsb-ux-metronome-toggle-self-fix1_20261210-104848/tool-logs)

| Objective | One proof | Repro (acc37df src) | Head |
|---|---|---|---|
| P0 M11 back to base | icon "M11" (base text) | pending | pending |
| P3 unknown field kept | icon "M11b" | pending | pending |
| P2 Band case back to base | ux "in Band mode, a member turning Sound off ..." (base text) | pending | pending |
| Band isolation, new pill | ux "in Band mode with the three-mode pill ..." | pending | pending |
| three-mode cycle, 360 to 1440 | icon "pill cycles three modes" | — | pending |
| last mode, old data bytes | icon "icon on gives last mode" | pending | pending |
| stage unchanged | icon "M14 the gig stage" | — | pending |
| build | `npm run build` | — | pending |
| coupled | `check:settings-panel`, `check:metronome-start` | — | pending |
