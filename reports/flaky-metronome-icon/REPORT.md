## HANDOFF
GOAL: check:metronome-icon M4 stops failing (:430-460, "off in day: the icon reaches 1.09:1 ... under 3").
DECIDED: Test fix. After each theme switch the case sleeps 60 ms (:457) and reads computed colours once; a running colour transition gives the old background. Opus high.
REJECTED: Lowering 3:1; skipping a theme; sleep(200).
DONE MEANS: every evidence row passes; REPORT.md opens with this HANDOFF and ends with the evidence table.
SOURCE (aa362cf, Dec 12): C:\Users\guard\cooks\briefs\plans\2026-12-12-flaky-checks-plan.md; red on 2d7900f (Dec 1), d5effc3, 0b60062, 5725da2 (Dec 10); run 48535241768 logs-shard-7, metronome-icon.log.
NEEDS TERRY: none
Ruled out: any contrast pin change; Windows pixel re-measures.
Decisions locked (planning grill): none needed
Context budget: 200K
Changes: none (test code only).

# flaky-metronome-icon: M4 waits for the theme's colours to settle

Branch `cook/flaky-metronome-icon`, base `origin/mls-int-20261113` (a289035). One file changed: `scripts/check-metronome-icon.ts`.
Paperwork: this folder.

## Cause

`.metronome-pill` has `transition: background-color 150ms ease, border-color 150ms ease` (`src/song-controls.css:331-333`).
M4 switches `data-theme`, sleeps 60 ms and reads the computed colours once, so on a slow frame it measures the
button's background part way between the old theme and the new one. No animation runs on the icon's colours
(`src/metronome.css:68-74`, `src/song-controls.css:307-348`), so the colours always come to rest.

Red-before on this laptop: M4 never went red as written here (green on the baseline run). A scratch copy with the
60 ms sleep cut to 0, so the read lands inside the transition, gives the exact CI message:
`FAIL M4 ... off in day: the icon reaches 1.09:1 against its button, under 3` (exit 1,
`tool-logs/20261212-133741-9364-red-before-sleep0.log`). The red CI runs in SOURCE are the real red-before; the PR's
CI Deep verify is the outside proof. That scratch exit 1 is a planned demonstration, not a pass condition; the file
was deleted afterwards.

## Fix (test code only)

- `colours()` reads the computed `backgroundColor` of the button and every element above it, plus the mark's
  `stroke` and `fill`: everything `contrast()` reads.
- `settled(what)` replaces `await sleep(60)`. It reads `colours()`, and every 50 ms reads again until two reads in a
  row are identical, at most 2 s. If they still differ after 2 s it fails with
  `<state> in <theme>: the button's colours still change after 2 s, read "<first>" then "<second>"`.
- `contrast()` and the 3:1 assert are unchanged, byte for byte. No assert text, expected value, cap or timeout
  ceiling changed (`ASSERT-DIFF.txt`: the only removed line is `await sleep(60);`).

## Tests

- Happy: full `npm run check:metronome-icon`, 8 runs one after another, all exit 0. M4 passes off, sound, dot and
  both in stage, day and contrast every time.
- Failure: a scratch copy set the dot icon's button background and mark stroke/fill to `rgb(40, 40, 40)` in the
  contrast theme. After the settle wait it still fails on the original assert:
  `FAIL M4 ... dot in contrast: the icon reaches 1.00:1 against its button, under 3`, exit 1
  (`tool-logs/20261212-133839-9398-failure-low-contrast.log`, not committed). Scratch file deleted.

## Notes

- The brief asked to load `pstack:poteto-mode` first. The Skill tool refused it (`disable-model-invocation`: user
  invocation only), so this session ran without it.
- package.json has no `lint` script, so there was no lint step.
- `npm ci` warned that the esbuild/workerd install scripts are not in allowScripts. Every check ran anyway.

## QUESTIONS

None. No REAL-RACE (the transition is styled on purpose, not an app race) and no REPIN-NEEDED.

## Evidence

Log paths are under `C:\Users\guard\cooks\runs\My-Lead-Sheet_flaky-metronome-icon_20261212-133609\tool-logs\`.

| Objective | Proof | Result |
|---|---|---|
| flake gone | `npm run check:metronome-icon` 8 of 8, one after another: `icon-run1` .. `icon-run8` logs (20261212-133854 .. 20261212-140737) | 8 of 8 `exit=0` |
| nothing weakened | `ASSERT-DIFF.txt`: git diff vs origin/mls-int-20261113, only removed line `await sleep(60);`, no assert, expected value, cap or ceiling changed | pass |
| neighbours | `check:ux-metronome-sheet` (20261212-141206-9860), `check:metronome-start` (20261212-141355-9890) | both `exit=0` |
| build | `npm run build` (20261212-141144-9830-build.log) | `exit=0` |
| real failure still fails | planted 1.00:1 icon (20261212-133839-9398-failure-low-contrast.log) | `exit=1`, original assert text |
| red-before | CI runs in SOURCE; local mid-transition read (20261212-133741-9364-red-before-sleep0.log) | `exit=1`, "off in day ... 1.09:1" |
