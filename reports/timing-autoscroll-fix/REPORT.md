# timing-autoscroll-fix

Both of Brian's Groovist Preview fixes are built on `cook/timing-autoscroll-fix`, from `cd0c2e27`.

**Ready for CI. Every briefed check passes on the laptop.** Nothing was pushed: the CoS note says both "push" and "Do
not push", and the goal says never push. Whoever owns the push does it.

1. **Song timing.** Length is now two number fields, Min : Sec. No colon is needed, so an Android number pad can enter 3:53.
2. **Auto-scroll.** The sheet goes from top to bottom in the length entered, at any text size, with or without a BPM.
   No Half Steppin' (3:53, no BPM) used to reach the bottom at 37.57 s. It now gets there at 231.33 s, and Scroll turns
   off at 233.05 s.

**Note for Brian: please confirm on an Android phone that Next moves Min to Sec.** The check sends Enter from an
Android-style headless browser and the focus moves, but no real phone keyboard has been tried.

## Fix round: the size cap

CI Deep verify at `b43ff3b3` failed two checks.

**check:song-import, "perf 1". Real, caused by this cook, now fixed.** The main script was 272.92 KB gzipped against a
272.2 KB cap. It is now 271.82 KB. `size-split.patch` was applied as approved, and the patch file is removed. The cap,
`MAIN_BASELINE_KB`, is unchanged.

- The Song timing form and the BPM field moved to `src/song-timing-form.tsx`. Only the song editor opens them, and it
  already loads as its own script. The moved block is the same as before, line for line (`diff` prints nothing).
- `src/song-editor.tsx` and `scripts/check-bpm.ts` each import from the new file. No assert changed in this round.
- 0.38 KB is left under the cap, so a later feature will probably hit it again.

**check:a11y-bundle. Passed on its one local rerun, all 9 cases.** That includes the two CI failed, the Account sheet
focus trap and the New setlist counter. No file of that check was edited. One local pass does not explain the CI
failure, so watch it in the next run.

An earlier CI run also failed one check:guest case. It passed on the laptop and in the other CI run of that commit, and
failed the same way on two branches without this code (runs 51539021714 and 51913677282). It needs its own cook.

## What changed for the player

- Seconds over 59 and a length of 0:00 are refused, with Save off. Both fields blank brings back the library's length.
- Enter or Next on Min goes to Sec. Typing or pasting `3:53` into either field fills both.
- A song with a length lasts exactly that long. Every line gets its share of the length by its bars.
- A song with no length lasts its bars at its BPM, or at 90 BPM when the BPM is blank too.
- Near the end, the line being sung eases from the middle of the screen to the bottom, so the sheet arrives on time.
- Chords only no longer says "This song has no tempo and length yet". Every chart with a line is now timed.

## Rule flips

The 11 rows of PLAN section 5, each done as written there:

| Check | Old rule | New rule | Status |
|---|---|---|---|
| check-scroll-sync.ts | A song with no BPM keeps the 22.5 px a second page speed (Take Me Out, No Half Steppin') | Both have a length, so both are timed over it | done |
| check-scroll-sync.ts | A BPM with no length keeps the page speed | Timed over the bar estimate | done |
| check-scroll-sync.ts | Fire Away's lines reach the middle at their BPM times, with its 244 s length on | Same assert with the length blank, plus a new assert on the scaled times with the length on | done |
| check-scroll-sync.ts | A shorter recorded length does not change when a line is centered | The length scales every line. The no-length assert and the asserts that there is no album or radio choice stay. | done |
| check-scroll-sync.ts | A song with no BPM is `pace`, and the live speed scales `pxPerSec` | It is `timed`, and the live speed scales `rate` | done |
| check-scroll-sync.ts | "sung on page speed (no runtime)" is `pace` | It is `timed` | done |
| check-scroll-sync.ts | No song's pace runs more than 5% past its recording | Every timed built-in song ends on its length within 1e-9 | done |
| check-scroll-sync.ts | Counted bars keep their length when guessed lines shrink (Brown Eyed Girl) | Counted bars scale with the rest | done |
| check-scroll-sync.ts | Written bars are compared with one unscaled bar | Compared with the length blank | done |
| check-ux-chords-only.ts | No Half Steppin' in Chords only says its chords don't fill as it plays | No such note for any song | done |
| check-new-song.ts | The field is found by the label `Length (m:ss)` | Two fields, Min and Sec | done |

**Three more flips that PLAN did not list**, all in check-scroll-sync.ts. The asserts are unchanged. The cases now run
on Fire Away with its length blank, because they place lines by BPM alone:

- "the current lyric+chord line is at the vertical midpoint"
- "chart above middle: sung line reaches and holds the middle"
- "chart moved mid-scroll: sung line stays where an untouched scroll has it". This one failed only because the run
  stopped at 147.76 s (the old guess plus 5 s), before the 244 s song had ended.

The fake sheet in check-scroll-sync.ts (`ROWS`, `layOut`, `Sheet`) moved to module scope and is exported, so the new check
imports it and does not copy it. The file skips its own run only when the script being run is
check-timing-autoscroll.ts.

**Fix round, a changed import and no changed rule:** check-bpm.ts loads `SongDataEditor` from `src/song-timing-form.tsx`
(was `src/song-data-editor.tsx`). check-timing-autoscroll.ts loads the new file as well. Every assert is as it was.

## Choices PLAN did not make

- **A note's count is skipped when a line in the same section has its own count.** Read literally, PLAN plays Take Me
  Out's last section 4 times on top of its lyric's "(x4)", which takes 137.7 s of the 237 s song. As built it takes
  61.0 s. T7 covers it.
- A count written inside a note's bars, as in `| A | E | (x3) then |`, counts once. T7 covers it.
- A stored length of 100 minutes or more shows a third hint, "Minutes go from 0 to 99." PLAN gave words for the other
  two cases only.
- Moving to Sec selects what is there, as Tab does, so typing replaces it.
- The `sung` part of a `pace` motion is gone. A chart with sung lines is always timed now, so nothing could reach it.
- B3 to B6 count the bottom as reached within 0.5 px of the limit. At 1 px, B3 read 227.90 s, because that chart moves
  only about 0.25 px a second at its end.

## Edge cases

PLAN section 4 is covered by T1 to T14 and B3 to B7. EDGE-CASES.md is outside this cook's write area, so the row is
below, ready to paste (the same row is in `EDGE-CASES-row.md`). **It is not in EDGE-CASES.md yet**, and it needs the next
free id.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | Auto-scroll ignored a song's length unless it had a BPM too, stopped half a screen early because the sheet cannot scroll the chart's end up to the reading line, and gave a solo, a note-only section or an `x0` heading 0 s or `NaN`. PLAN section 4 cases: blank length, blank BPM, both blank, a length of 0, an empty chart, a chart with no rows to measure, repeats of repeats, a count said twice, text size and rotation mid-scroll. | timing-autoscroll-fix, Brian's Groovist Preview report: No Half Steppin' (3:53, no BPM) reached the bottom at 38 s. | check:timing-autoscroll T1 to T14 and B3 to B7: the sheet reaches its bottom at the length, every section has a finite time above 0, and evenPlan, takes, taught and learned versions stay as they were. | any cook that touches src/scroll-timing.ts, section or repeat parsing, song length or BPM entry, or what sits under the chart |

## Not done or not proven

- The Android phone test above.
- CI Deep verify has not run on this commit. The full `npm run verify` was not run here, as the runner rule says.
- The 12 one-edit mutations ran before the split and were not rerun, because the split only moves code.
- package.json has no `lint` script, so there was no lint to pass. ESLint on the five touched src/ TypeScript files gives
  the same 6 errors as the base, and 4 warnings against the base's 8 (20261226-172925-447-r3-eslint-head.log).
- poteto-mode did not load: the Skill tool refused it because only a user can start it. The brief was worked directly.

## For someone else

- The tempo sheet's "Start of change" field in Teach has the same Android bug (PLAN flag 8). It needs its own cook.
- Two comments are out of date in files this cook may not edit: src/types.ts:33 (length "with tempo") and `scrollChart`
  in src/hooks.ts ("page speed").
- At 360 px the BPM field's "bpm" placeholder is cut off (see `shots/song-timing-360-stage.png`). This cook changed no
  style on that row.

## Evidence

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_timing-autoscroll-fix_20261226-170524\tool-logs\`. The runs were
at `4c6bcf9f`. Only this folder changed after it.

| Check | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261226-170601-255-r3-build.log |
| check:song-import, main script 271.82 KB | 0 | 20261226-170610-284-r3-song-import.log |
| check:bpm | 0 | 20261226-170705-1088-r3-bpm.log |
| check:timing-autoscroll, 28 ok | 0 | 20261226-170707-1122-r3-timing-autoscroll.log |
| check:new-song | 0 | 20261226-171414-1176-r3-new-song.log |
| check:song-info | 0 | 20261226-171525-1206-r3-song-info.log |
| check:a11y-bundle | 0 | 20261226-171635-1236-r3-a11y-bundle.log |
| check:scroll-sync | 0 | 20261226-171844-1271-r3-scroll-sync.log |
| check:ux-chords-only | 0 | 20261226-171851-1301-r3-ux-chords-only.log |
| check:setlist-song-length | 0 | 20261226-171947-1332-r3-setlist-song-length.log |
| check:fit | 0 | 20261226-171951-1362-r3-fit.log |
| check:learn (prints 8 "pending" FAIL lines that it does not count) | 0 | 20261226-171954-1392-r3-learn.log |
| check:song-chart-polish | 0 | 20261226-172416-1427-r3-song-chart-polish.log |
| check:music | 0 | 20261226-172419-1457-r3-music.log |
| check:chords | 0 | 20261226-172420-1488-r3-chords.log |
| check:one-copy | 0 | 20261226-172436-1543-r3-one-copy.log |
| check:timing-autoscroll at the base, 27 FAIL | **1** | 20261226-172447-152-r3-red-base.log |

The base run used `src/` at `cd0c2e27` with this branch's check files. The base has no `src/song-timing-form.tsx`, so a
one-line file that re-exports the base's own form stood in for it. Without that file the check
cannot load at the base, so it would fail there without reaching its cases.

Also measured at the head:

- B4, a 0:20 song: bottom at 20.02 to 20.03 s at all five widths.
- B5, a 0:30 song through two text size taps and a rotation: bottom at 30.02 s.
- B6, length blank, a 20 s estimate: bottom at 19.98 s and 20.00 s at two text sizes.
- B1's screenshots: nine match the committed ones byte for byte. The tenth, 1024 px stage, looks the same.

Earlier round, in `My-Lead-Sheet_timing-autoscroll-fix_20261226-132530\tool-logs\`: commit 1 passes on its own (logs
`*-c1-*`), and all 12 one-edit mutations were caught (20261226-140047-1968-mutations.log).

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| New check bites | Base: exit 1, 27 FAIL, with P7, T1, T2, T9, T11, B2, B3 and B7 all red. Head: exit 0, 28 ok. | PASS | 20261226-172447-152-r3-red-base.log, 20261226-170707-1122-r3-timing-autoscroll.log |
| 3:53 song, blank BPM | B3: bottom at 231.33 s, Scroll off at 233.05 s. Base: 37.57 s. | PASS | 20261226-170707-1122-r3-timing-autoscroll.log |
| All screens | B1 green, ten screenshots: 360, 390, 768, 1024 and 1280 px, day and stage | PASS | reports/timing-autoscroll-fix/shots/ |
| Rule flips | The 11 PLAN rows are done. 3 more are listed. | PASS | 20261226-171844-1271-r3-scroll-sync.log, 20261226-171851-1301-r3-ux-chords-only.log, 20261226-171414-1176-r3-new-song.log |
| Scope | `git diff --stat origin/mls-int-20261113...HEAD` lists owned files and the three the CoS approved | PASS | run the command on this branch |
| Main script under its cap | 271.82 KB against 272.2 KB | PASS | 20261226-170610-284-r3-song-import.log |
| check:a11y-bundle, one local rerun | exit 0, 9 ok | PASS | 20261226-171635-1236-r3-a11y-bundle.log |
| CI Deep verify on this commit | Not run yet | UNPROVEN | none |
| Android Next key, for Brian to confirm on a phone | Enter moves Min to Sec in headless Chrome (B2). No real phone was tried. | UNPROVEN | 20261226-170707-1122-r3-timing-autoscroll.log |
