# timing-autoscroll-fix

Both of Brian's Groovist Preview fixes are built on `cook/timing-autoscroll-fix`, from `cd0c2e27`.

**Not ready to merge: CI Deep verify is red at `16e5a00f`, and the fix needs a decision.** See "CI retry" next.

## CI retry (attempt 2): one real failure, one flake

**No product code changed in this retry.** The real failure cannot be fixed inside the files this cook owns.

### check:song-import is real, and this cook caused it

Its case "perf 1" caps the main script at 272.2 KB gzipped. This branch makes it 272.92 KB, in both CI runs and on the
laptop. The base was already at 272.06 KB, which left 0.14 KB for any new work.

| Build | Main script, gzipped | Under 272.2 KB? |
|---|---|---|
| Base `cd0c2e27` | 272.063 KB | yes |
| This branch, `16e5a00f` | 272.917 KB | no, 0.72 KB over |
| Fix 2 alone, with the old Length field | 272.264 KB | no |
| Both fixes, Length field cut to bare inputs (no `3:53` paste, no hints, no padding) | 272.544 KB | no |
| Tempo finder no longer imported by the timing form (measured on the base) | 272.070 KB, no saving | does not help |
| Song timing form moved to its own file in the lazy editor script | 271.82 KB | **yes** |

**Decision needed. Pick one:**

1. **Apply `size-split.patch` (recommended).** It moves the Song timing form and the BPM field, unchanged, into a new
   `src/song-timing-form.tsx`. That form is only ever opened from the song editor, which already loads as its own
   script. The patch needs three files this cook does not own: the new file, one import in `src/song-editor.tsx` and one
   import in `scripts/check-bpm.ts`. It is not applied. In a scratch copy at `16e5a00f` it passes the checks listed under
   "Evidence for the retry". To apply: `git apply reports/timing-autoscroll-fix/size-split.patch`.
2. **Raise the cap** (`MAIN_BASELINE_KB` in `scripts/check-song-import.ts:922`). CoS has done this twice. The patch
   leaves about 0.4 KB, so the next feature will probably hit the cap either way.

### check:guest is a flake outside this cook

- It passed in the other CI run of the same commit (51998012008), and it passed on the laptop.
- The same case failed with the same words on two branches that do not have this code: `cook/band-creator-gates` (run
  51539021714) and `cook/band-invite-sheet` (run 51913677282).
- This cook changes nothing in `worker/`, the chat or the guest pass.
- Likely cause, read from the code and not reproduced: the case revokes the pass once the chat's posts show, which can be
  before the chat's socket is open. The phone then hears the refusal `guest` ("This pass has ended.") and not
  `pass-revoked` ("This pass was ended by the band."). It needs its own cook, in `src/chat.tsx` or
  `scripts/check-guest.ts`.

### Evidence for the retry

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_timing-autoscroll-fix_20261226-153416\tool-logs\`.

| This branch, source at `16e5a00f` | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261226-154910-1428-r2-build.log |
| check:timing-autoscroll | 0 | 20261226-154919-1458-r2-timing-autoscroll.log |
| check:scroll-sync | 0 | 20261226-155625-1657-r2-scroll-sync.log |
| check:ux-chords-only | 0 | 20261226-155632-1688-r2-ux-chords-only.log |
| check:new-song | 0 | 20261226-155727-1740-r2-new-song.log |
| check:song-info | 0 | 20261226-155836-1795-r2-song-info.log |
| check:setlist-song-length | 0 | 20261226-155944-1856-r2-setlist-song-length.log |
| check:fit | 0 | 20261226-160814-1444-r2-fit.log |
| check:learn | 0 | 20261226-160816-1474-r2-learn.log |
| check:bpm | 0 | 20261226-161244-1506-r2-bpm.log |
| check:song-chart-polish | 0 | 20261226-161247-1536-r2-song-chart-polish.log |
| check:music | 0 | 20261226-161249-1566-r2-music.log |
| check:chords | 0 | 20261226-161251-1596-r2-chords.log |
| check:one-copy | 0 | 20261226-161307-1626-r2-one-copy.log |
| check:song-import | **1** | 20261226-154117-803-r2-song-import-head.log |
| check:guest | 0 | 20261226-154210-1073-r2-guest-head.log |

| Scratch copy with `size-split.patch` | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261226-154653-626-split-build.log |
| check:song-import | 0 | 20261226-154701-655-split-song-import.log |
| check:bpm | 0 | 20261226-154748-686-split-bpm.log |
| check:one-copy | 0 | 20261226-154751-715-split-one-copy.log |
| check:new-song | 0 | 20261226-154752-744-split-new-song.log |
| check:timing-autoscroll | 0 | 20261226-155947-1885-split-timing-autoscroll.log |
| check:scroll-sync | 0 | 20261226-160653-2082-split-scroll-sync.log |
| check:song-chart-polish | 0 | 20261226-160659-2113-split-song-chart-polish.log |
| check:song-info | 0 | 20261226-160701-2144-split-song-info.log |

1. **Song timing.** Length is now two number fields, Min : Sec. No colon is needed, so an Android number pad can enter 3:53.
2. **Auto-scroll.** The sheet goes from top to bottom in the length entered, at any text size, with or without a BPM.
   No Half Steppin' (3:53, no BPM) used to reach the bottom at 37.58 s. It now gets there at 231.32 s, and Scroll turns
   off at 233.03 s.

**Note for Brian: please confirm on an Android phone that Next moves Min to Sec.** The check sends Enter from an
Android-style headless browser and the focus moves, but no real phone keyboard has been tried.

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

The fake sheet in that file (`ROWS`, `layOut`, `Sheet`) moved to module scope and is exported, so the new check imports
it and does not copy it. The file skips its own run only when the script being run is check-timing-autoscroll.ts.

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
- The full `npm run verify` was not run, because CLAUDE.md says not to on the laptop. CI Deep verify ran twice at
  `16e5a00f` and failed. See "CI retry".
- The main script is over its size cap until one of the two choices in "CI retry" is made.
- package.json has no `lint` script, so there was no lint to pass. ESLint on the owned files gives the same 3 errors as
  the base, and 6 warnings against the base's 4. The 2 new warnings are fast-refresh notes on the exports
  `splitRuntime` and `joinRuntime`, which PLAN asks for.
- poteto-mode did not load: the Skill tool refused it because only a user can start it. The brief was worked directly.

## For someone else

- The tempo sheet's "Start of change" field in Teach has the same Android bug (PLAN flag 8). It needs its own cook.
- Two comments are out of date in files this cook may not edit: src/types.ts:33 (length "with tempo") and `scrollChart`
  in src/hooks.ts ("page speed").
- At 360 px the BPM field's "bpm" placeholder is cut off (see `shots/song-timing-360-stage.png`). This cook changed no
  style on that row.

## Evidence

Logs are in `C:\Users\order\cooks\runs\My-Lead-Sheet_timing-autoscroll-fix_20261226-132530\tool-logs\`. The final runs
were at `f9ab4806`. The fix 2 commit was then amended to add this folder, with src/, scripts/ and package.json unchanged.

| Named check | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261226-140159-2098-final-build.log |
| check:timing-autoscroll, 28 ok | 0 | 20261226-140208-2133-final-timing.log |
| check:scroll-sync | 0 | 20261226-140919-2647-final-scroll-sync.log |
| check:ux-chords-only | 0 | 20261226-140926-2680-final-ux-chords-only.log |
| check:new-song | 0 | 20261226-141027-2777-final-new-song.log |
| check:song-info (I10 is green, the risk PLAN named) | 0 | 20261226-141139-2852-final-song-info.log |
| check:setlist-song-length | 0 | 20261226-141248-2925-final-setlist-song-length.log |
| check:fit | 0 | 20261226-141259-2986-final-fit.log |
| check:learn (prints 8 "pending" FAIL lines that it does not count) | 0 | 20261226-141302-3015-final-learn.log |
| check:bpm | 0 | 20261226-141736-3254-final-bpm.log |
| check:song-chart-polish | 0 | 20261226-141738-3283-final-song-chart-polish.log |
| check:music | 0 | 20261226-141740-3312-final-music.log |
| check:chords | 0 | 20261226-141741-3341-final-chords.log |
| check:one-copy | 0 | 20261226-141756-3370-final-one-copy.log |

Also measured in the final timing run:

- B4, a 0:20 song: bottom at 20.02 to 20.03 s at all five widths.
- B5, a 0:30 song through two text size taps and a rotation: bottom at 30.03 s.
- B6, length blank, a 20 s estimate: bottom at 19.98 s and 20.00 s at two text sizes.

Commit 1 on its own builds and passes check:timing-autoscroll, check:scroll-sync, check:new-song and
check:ux-chords-only (logs `*-c1-*`). Ignore the two logs named `commit1-*`: that checkout was refused, so they ran on
the wrong source. All 12 one-edit mutations were caught (20261226-140047-1968-mutations.log). Seventeen other checks
that touch auto-scroll also passed (logs `*-x-*`).

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| New check bites | `q: [red-base] exit=1`, 27 FAIL, with P7, T1, T2, T9, T11, B2, B3 and B7 all red. `q: [final-timing] exit=0`, 28 ok. | PASS | 20261226-135633-1900-red-base.log, 20261226-140208-2133-final-timing.log |
| 3:53 song, blank BPM | B3: bottom at 231.32 s, Scroll off at 233.03 s. Base: 37.58 s. | PASS | 20261226-140208-2133-final-timing.log |
| All screens | B1 green, ten screenshots: 360, 390, 768, 1024 and 1280 px, day and stage | PASS | reports/timing-autoscroll-fix/shots/ |
| Rule flips | The 11 rows above are done. 3 more are listed. | PASS | 20261226-140919-2647-final-scroll-sync.log, 20261226-140926-2680-final-ux-chords-only.log, 20261226-141027-2777-final-new-song.log |
| Scope | `git diff --stat origin/mls-int-20261113...HEAD` lists owned files only | PASS | run the command on this branch |
| CI Deep verify: check:song-import | Main script 272.92 KB against a 272.2 KB cap. Needs a decision. | FAIL | 20261226-154117-803-r2-song-import-head.log |
| CI Deep verify: check:guest | Flake outside this cook. Green on the laptop and in run 51998012008. | PASS | 20261226-154210-1073-r2-guest-head.log |
| Android Next key, for Brian to confirm on a phone | Enter moves Min to Sec in headless Chrome (B2). No real phone was tried. | UNPROVEN | 20261226-140208-2133-final-timing.log |
