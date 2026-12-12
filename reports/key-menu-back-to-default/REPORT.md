# REPORT: key-menu-back-to-default

## HANDOFF

GOAL: The key readout's hold menu, under "Return to original key", also offers "Back to my default" (the Settings Transpose default), only when that default differs from the key shown and from the written key (else it repeats "Return to original key"). The tap is unchanged.
DECIDED: Opus high (off Neon, Terry card t1623s7558). Client-only. Brian Dec 8 (m_mxequt5ued31976aba item 2). After band-setlists-tab-retire.
REJECTED: renaming "Return to original key"; a visible new button; a change to the tap.
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF, ends with the evidence table.
SOURCE (8f233d3, Dec 11; re-read at your start head): src/controls.tsx:129 WRITTEN_KEY_ITEM, :136-188 TransposeStrip (a tap calls onOriginal = the Settings default), :190-221 KeyMenu, :392-418 prop pass-through; src/App.tsx:299; check-original-key-button.ts:195, :240 stay valid.
NEEDS TERRY: none
Ruled out: edits to src/hooks.ts; src/hold-menu.tsx (the key menu is its own).
Decisions locked (planning grill): a player's key is saved only for that player.
Context budget: 200K
Changes: adds one KeyMenu item "Back to my default"; no existing item, label or selector changes.

## What changed

Start head `56e0800` (= origin/mls-int-20261113). The source lines named in the brief were re-read there and still match.

- `ccc68c0` adds the new cases to `scripts/check-original-key-button.ts` (commit 1, red by name).
- `1fd8df1` adds the feature:
  - `src/controls.tsx`: adds `MY_DEFAULT_ITEM = "Back to my default"`. `TransposeStrip` takes `offDefault?: boolean` (default false). With it, `KeyMenu` shows a second `menuitem` under `WRITTEN_KEY_ITEM` that closes the menu to the readout and calls `onOriginal`, the same handler the tap uses. Up and Down (round the ends), Home and End move focus between the items, using the file's `SegmentedPill` step-map pattern. `SongControls` passes `offDefault` through.
  - `src/App.tsx:299`: the same line gains `offDefault={personal.transpose % 12 !== 0 && (personal.transpose - draft.semitones) % 12 !== 0}`. That means the default is not the written key, and the default is not the key shown (compared by pitch class, the way `displayKeyLabel` decides a key). App.tsx is 459 lines before and after.
- Not changed: the tap (`onOriginal`), the readout's aria-label, `WRITTEN_KEY_ITEM` and its selectors, `src/hooks.ts`, `src/hold-menu.tsx`, CSS. The new button has no inline style; the existing `.key-menu button { min-height: 48px }` rule and `.menu button` size it.
- Saving: the pick calls the same `songVersion.set({ semitones: personal.transpose })` as the tap, so the existing per-player saving applies. On a band song, nothing is stored or sent.

## New cases (scripts/check-original-key-button.ts)

1. "Back to my default sets the Settings default": default −2, +3 (Db major), hold. The menu is `[Return to original key, Back to my default]`. The pick shows Bb major, the menu closes, focus goes to the readout, and the stored default is unchanged.
2. "in the written key, off the default, Back to my default shows and goes to the default".
3. "key shown = default hides the item": the menu is only `[Return to original key]`. Escape closes it with focus on the readout. After +1, a tap still returns to the default.
4. "the default is the written key: the item is absent and a tap still returns to it" (default 0, +2).
5. "arrow keys move between the items and Enter picks": Down, Down (wraps), Up (wraps), Home, End, then Enter → the default, focus on the readout.
6. 5 widths × 2 looks (360, 390, 768, 1024, 1280 px, which includes the unfolded-Fold widths 768 and 1024; light uses touch, dark uses a mouse right-click to open and a left click to pick). The item is on screen, at least 48 × 48, not covered, causes no sideways scroll, has no inline style, and reads at ≥ 4.5:1 contrast. The pick sets the default.
7. "a shared band song: Back to my default changes this player's key only". This case uses a real Worker (Miniflare). Terry shares a C chart to a band; Sam (Transpose default −2) joins and opens the band song in Bb major, goes +3, holds and picks. Sam's key reads Bb major, the page sent no non-GET fetch and no socket message naming the song, and Terry's `/api/bands/library` songs are byte-identical before and after.

Red run (`ccc68c0`, no feature): `q: [red-original-key] exit=1`, "14 failed". The failures are cases 1, 2, 5, all 10 in case 6, and 7, each by name. Cases 3 and 4 already pass before the feature, because today's menu has no second item; they guard the hiding rule from here on. All 26 existing cases stayed ok.

## Notes and disagreements

- The brief asks for the `pstack:poteto-mode` skill. The Skill tool refused it ("disable-model-invocation … reserved for explicit user invocation"), and its own error says not to copy its workflow by other means. So this session ran without it. Only the user can run it (`/pstack:poteto-mode`). It is a process step, not an evidence row, and no pass condition depends on it.
- The worktree had no `node_modules`; I ran `npm ci` (exit 0). npm reported that the install scripts for esbuild and workerd were not run; the build and the Worker started anyway.
- "scripts/check-original-key-button.ts (new cases only)": the file is additions only (`git diff --numstat 56e0800`: 211 added, 0 removed). An earlier commit changed `const site` to `let site` so the band case could swap pages. Commit 5 reverted that line: the band case now opens its own second Chrome page (its `/api` goes on to the Worker) with small local helpers, and closes it in its own `finally`. The new imports (`execFileSync`, `startApi`, `passwordPlayer`) and the band case's own `tsc -p worker` follow CLAUDE.md's "a check that starts the Worker begins with tsc -p worker". It runs inside that one case, so the Chrome-only cases before it are unchanged. The old :195 (focus on Return to original key when the menu key opens it) and :240 (no visible "original key" button with the menu closed) are unchanged and still pass; they are now at :204 and :249, after the 9 added header lines.
- Windows laptop: per CLAUDE.md I ran only the new cases and the briefed checks, not the full `npm run verify`. CI Deep verify on Linux is the gate.
- package.json has no `lint` script, so there is no lint step.

## Brief pass conditions, one by one

- Item only when the default differs from both the key shown and the written key: cases 1–4 (shows off the default, shows in the written key, absent at the default, absent when the default is 0).
- The tap is unchanged: case 3 and case 4 tap back to the default, and check:ux-shell-settings's readout-tap case passes.
- "A pick sets that key and closes the menu. Arrow keys move between the items": cases 1 and 5.
- Rejected items not done: "Return to original key" keeps its label and selectors (the 26 existing cases pass); no new visible button (the existing "no new button" case passes); no change to the tap.
- A shared band song changes only this player's key: case 7.
- Screens 360/390, 768/1024, 1280; light/dark; touch/mouse: case 6.
- Owned files only: `git diff --stat origin/mls-int-20261113...HEAD` lists src/controls.tsx, src/App.tsx, scripts/check-original-key-button.ts and this folder.
- App.tsx has no more lines than at the start (459 = 459; metronome-start G1). controls.tsx has no literal inline style (p5-cleanup C4; case 6 asserts no `style` attribute on the item).
- Commit 1 is the new cases, red by name; then green 3 runs: ccc68c0 red, then 4 green runs at 1fd8df1/e17b5b1.
- Rules: nothing pushed or deployed; no wrangler remote; Live, main and Brian's repo untouched; theme tokens only (no CSS changed).
- CLAUDE.md rule 1 (check:chords green for anything touching the sheet or layout): check:chords exit 0.

## QUESTIONS

None. No existing check went red, so there is no REPIN-NEEDED.

## Fix round: PR #223 laptop check (2026-12-12)

Goal: give the pitch-class (`% 12`) part of `offDefault` a case that fails without it. Detached at `0f618d8`. Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-key-menu-back-to-default-fix_20261212-112417\tool-logs\`.

- [x] **P2-1 (CLASS=state-machine): the pitch-class (`% 12`) branches of `offDefault` have no test.** FIXED in `c8c6527`, proved by check:original-key-button.
  - The new case is "an octave from the default is the default: 12 ups from it hide the item". It seeds default −2, taps Transpose up 12 times, checks the key reads Bb major again, holds, and expects only `[Return to original key]`. It is additions only (8 lines).
  - Red: with the reviewer's mutant on App.tsx:299 (`personal.transpose !== 0 && personal.transpose !== draft.semitones`) the case fails by name, `q: [red-mutant-final-original-key] exit=1`, "1 failed". Every other case stays ok, which confirms the gap the reviewer found.
  - Green: on the real App.tsx, `q: [green-original-key] exit=0`, "all ok". Build: `q: [build] exit=0`.
  - No product code changed. App.tsx:299 was already correct, so the case passes at `0f618d8` too. The red proof runs against the mutant, the only way an untested-but-correct branch can show red.

Disagreement with the finding: the optional second assert (a seeded default of 12 or −12) cannot be reached. `src/personal-settings-model.ts:16-23` clamps the stored default to ±11 (`TRANSPOSE_LIMIT = 11`), so a seeded 12 opens in B major. Measured: `q: [red-mutant2-original-key]`, "the default +12 opens in B major". For every default the app can hold, `personal.transpose % 12 !== 0` equals `personal.transpose !== 0`. The first `% 12` is harmless and has no observable effect, so no test can catch its removal. I left it alone because the brief says to touch nothing else. The `% 12` that matters is on the key shown (`draft.semitones` is not clamped), and the new case covers it.

Make it impossible: level 4 (check). Level 1 (structure) already holds, because the rule is one expression in one place (App.tsx:299) fed by one owner per value. The bug class was the missing case, not a second copy of the rule. FIX-PROOF.txt has CHECK, CLASS and WHY.

This round ran under `/pstack:poteto-mode` (user-invoked). Per the brief, only `npm run build` and check:original-key-button ran, not `npm run verify`.

## Evidence

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_key-menu-back-to-default_20261212-101108\tool-logs\`. The code under test is `1fd8df1`.

| Objective | One proof | Result |
|---|---|---|
| new cases red first | `q: [red-original-key] exit=1` at ccc68c0, "14 failed" by name (20261212-101501-5990) | red as required |
| sets the default | check:original-key-button "Back to my default sets the Settings default": `q: [green1-original-key] exit=0`, `[green2-original-key] exit=0`, `[green3-original-key] exit=0` (…101810-6064, …102016-6094, …102214-6123), "all ok" | pass ×3 |
| hidden when equal | check:original-key-button "key shown = default hides the item" ok in the same 3 runs (with "the default is the written key: the item is absent…") | pass ×3 |
| band song: this player only | "a shared band song: Back to my default changes this player's key only" ok in the same 3 runs | pass ×3 |
| screens 360/390/768/1024/1280, light/dark, touch/mouse | the 10 "at N px in light by touch / dark by mouse" cases ok in the same 3 runs | pass ×3 |
| tap unchanged | check:ux-shell-settings `q: [ux-shell-settings] exit=0` (…102720-6213), "Transpose default −1 … the readout tap returns to the default" ok | pass |
| repo guards (EC-107) | check:p5-cleanup `q: [p5-cleanup] exit=0` (C4 no constant inline style ok); check:metronome-start `q: [metronome-start] exit=0` (G1 App.tsx no more lines than base ok) | pass |
| build | `q: [build] exit=0` (…101747-6034; `tsc --noEmit && vite build`) | pass |
| check at the paperwork head e17b5b1 | `q: [original-key-button] exit=0` (…102929-6272), "all ok" (4th green run; the only exit=1 is the intended red run at ccc68c0) | pass |
| chords stay over their syllables (CLAUDE.md rule 1) | `q: [chords] exit=0` (…103119-6301), "15584 chords over their notated syllables" | pass |
| check after the band case moved to its own page (additions only) | red without the feature (start-head src checked out for one run): `q: [red2-original-key] exit=1`, "14 failed" incl. the band case (…103840-6437); green: `q: [okb-r1] exit=0`, `[okb-r2] exit=0`, `[okb-r3] exit=0` (…103302-6345, …103449-6375, …103642-6405) | pass ×3 |
| final pass on the final code | `q: [final-build] exit=0`, `[final-ux-shell-settings] exit=0`, `[final-p5-cleanup] exit=0`, `[final-metronome-start] exit=0`, `[final-chords] exit=0`, `[final-original-key-button] exit=0` (…104033-6472 to …104518-6612) | pass |
| P2-1 red: octave case fails without `% 12` | reviewer's mutant on App.tsx:299: `q: [red-mutant-final-original-key] exit=1`, "1 failed", only the new case (fix-round logs, 20261212-113241-6912) | red as required |
| P2-1 green: octave case passes at c8c6527 | `q: [green-original-key] exit=0`, "all ok" (20261212-112959-6851) | pass |
| P2-1 build | `q: [build] exit=0` (20261212-113216-6880) | pass |
