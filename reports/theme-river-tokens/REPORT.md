## HANDOFF
GOAL: Midnight River (Stage) and Daylight River (Day) colours as a token swap, with a dark Stage chart panel.
DECIDED: Terry card t1381s6568 (Dec 7 4:33 PM ET), Fable defaults. Opus high. A3, lane A (CaptainAwesome), after A2 merges. Card 1: navy #06142C `--on-accent` in stage and day. Card 3: Day faint #55718E for artist lines on tiles and the wash. Card 4: cb-rg, cb-by, contrast keep every colour. Card 2, replace only these, each at least as tight: check-ux-theme-tokens.ts:166-169 (per-theme `.sheet` pin), check-p4-pins.ts look rows 755-766, check-ux-gig-view.ts:70, check-song-paste.ts:2464.
REJECTED: white gradient labels; a gradient in `--bg` or `--accent`; one global dark color-scheme; recolouring accessibility themes.
DONE MEANS: every evidence row passes; REPORT starts with this HANDOFF, ends with the EVIDENCE table.
SOURCE: river-inputs\PLAN.md sections 3 (A3) and 4.1 token table; theme spec and mockups.
NEEDS TERRY: none in the brief (Brian's look at navy labels is a later CoS relay). Since the corrective retry, two: the check:ux-metronome-sheet backdrop change and the check:edit-cleanup N2 re-pin, both outside this brief, each proven ready to apply (Self-fix pass 2).
Context budget: 300K, reason: four large checks and five theme blocks

# REPORT theme-river-tokens (A3), 2026-12-07

Branch `cook/theme-river-tokens`, base `origin/mls-int-20261113` = db6d553. Not pushed. Model claude-opus-5-5.

## Bottom line

- Stage and Day now use the River colours from PLAN 4.1. `--bg` and `--accent` stay solid. The navy label #06142C is on the accent (card 1). Day `--text-dim` is #55718E (card 3).
- All five themes define 59 tokens: the 51 they had plus 8 new ones. Seven come from PLAN 4.1 (`--bg-wash`, `--accent-fill`, `--chord`, `--panel-border`, `--panel-scheme`, `--chip`, `--chip-text`). The eighth, `--chord-mark`, comes from self-fix pass 1. In cb-rg, cb-by and contrast all 51 old tokens keep their base values (card 4). The new ones are `none`, `light`, `transparent`, or today's colour for that role.
- Self-fix pass 1: a playing chord now shows played and unplayed at 3:1 or more in Stage and Day (check:theme-river R7, red at 9dec77d, green at b9c7126). Day's played colour is the River navy #06142C. In Stage a 2 px line grows under the played part. It was cyan in self-fix 1, and since the corrective retry it is the played colour #EAF6FF. See "Self-fix pass 1" below.
- `.chart` takes `color-scheme: var(--panel-scheme)`, which is dark on the Stage panel and light everywhere else. `.chords`, `.bars` and the unplayed part of `.chord-fill` take `--chord`.
- index.html line 6 and the line 16 map equal `--bg` in all five themes.
- New `check:theme-river` was red at base (9 FAIL) and is green at HEAD.
- The four named pins moved, each at least as tight (FIX-PROOF.txt item 5).
- build, ux-theme-tokens, ux-theme-sweep, p4-pins, ux-gig-view and song-paste all exit 0 at HEAD f0da142.
- After self-fix pass 1, at b9c7126 code, these were rerun one at a time and all passed: build, theme-river, ux-theme-tokens, chords, p4-pins, ux-gig-view, portable, one-copy, ux-theme-sweep, song-paste and scroll-sync (EVIDENCE, "Self-fix pass 1" rows).
- Corrective retry (attempt 2, Deep verify red at 0544927 on three checks): **check:ux-chords-only is fixed**. My self-fix 1 line was drawn in the unplayed colour. New case R8 was red first, and the line now uses the played colour. **check:ux-metronome-sheet and check:edit-cleanup N2 are not fixed. They need Terry.** Both fixes sit in check files this brief does not own, and Terry's card 2 limits which pins may move. The reasons and the exact changes are under "Corrective retry" below. check:edit-cleanup R3 fails on Windows only (CRLF), and App.tsx is not touched on this branch.
- Self-fix pass 2 (judge self-check: two P1s, one P2): **the P2 is fixed.** CI already ran the sweep green (Deep verify run 47985567479, exit 0), and the rows now cite that run. **The two P1s are still red at HEAD and still need Terry.** Both reproduce at head (exit=1). This pass made and proved the exact change for each, but did not commit either into `scripts/`. `patch-ux-metronome-sheet-backdrop.patch` makes check:ux-metronome-sheet green (exit=0), and a 90%-white panel mutant turns it red (contrast 1.12). `repin-edit-cleanup-n2.mjs` re-pins only the Stage and Day colours in N2 and makes N2 green. It refuses to run if any contrast colour, structure, step or digest differs. No product code changed in this pass.
- Escalated retry s2 (2026-12-08): the build and the five named checks exit 0 at HEAD, and so does check:theme-river. **check:ux-metronome-sheet and check:edit-cleanup N2 are still red and still need Terry.** No new authority and no base fix exist, and no product-only change can turn N2 green. See "Escalated retry, session s2" below. No src or scripts change.

## Commits

| Commit | What |
|---|---|
| 5d343f5 | `scripts/check-theme-river.ts` and its package.json line. Tests only, red at base. |
| 5573b57 | `src/tokens.css`, `src/sheet.css`, `index.html` lines 6 and 16. |
| f0da142 | The four named pin replacements (card 2). |
| ec3824f, e235ebf, 9dec77d | reports/theme-river-tokens/ REPORT.md, FIX-PROOF.txt, EDGE-CASES-rows.md |
| 97a1a9a | Self-fix 1: check:theme-river R7 (played vs unplayed), tests only, red at 9dec77d. |
| b9c7126 | Self-fix 1: Day `--chord-played` #06142C, new `--chord-mark` token, `.chord-fill::after` line in sheet.css. |
| 9dec77d..0544927 | Self-fix 1 paperwork: this REPORT, FIX-PROOF items 6 and 7, EDGE-CASES row, VERIFY.md. |
| e1365c2 | Corrective retry: check:theme-river R8 (the mark is the played colour), tests only, red at head. |
| 4b1c6cc | Corrective retry: Stage `--chord-mark` #6FD3E7 → #EAF6FF. |
| 27407f2 and before | Corrective retry paperwork: this REPORT, FIX-PROOF items 8 and 9, two EDGE-CASES rows, VERIFY.md (the runner's self-check, committed as written). |
| (last) | Self-fix pass 2: VERIFY.md (the judge's self-check, as written), this REPORT, FIX-PROOF items 10 and 11, EDGE-CASES row EC-next+4, `patch-ux-metronome-sheet-backdrop.patch`, `repin-edit-cleanup-n2.mjs`. No src or scripts change. |
| 7987fd6..(s2 last) | Escalated retry s2: VERIFY.md (judge self-check as written), this REPORT (s2 section and rows, two garbled log paths repaired). No src or scripts change. |

## Token choices not fixed by PLAN 4.1 (the cook's derivations, judged by the sweep)

- Stage `--surface`, `--surface-tabs` and `--surface-2` are opaque: #142542, #192A46 and #1E2F4A. They equal 5%, 7% and 9% white over #081A38. They are opaque because sheets and menus paint `--surface` over content (PLAN risk 6). Stage `--paper` stays `rgba(255, 255, 255, 0.05)` as the table says, because only `.sheet` uses it.
- Stage `--ink` is #EAF6FF and `--ink-soft` and `--heading` are #9FC6E8, the spec's text and soft colours. `--chord-played` is #EAF6FF, so a played chord turns the lyric colour, as it did on paper. That is only 1.57:1 from the cyan chord, so self-fix pass 1 added the `--chord-mark` line (below). The other paper tokens are opaque navy shades. The chord-band colours are unchanged, since they already sat on dark grounds.
- Day `--surface` is #fff (card and tile) and `--surface-tabs` is #DCECF8 (track). `--heading` is #55718E, which is the sheet's artist line (5.07:1 on white). `--on-paper-dim` is #7D97B0 and is used only by `.metro-input::placeholder`, which is not a text node (card 3).
- The sweep's worst Stage pair is the navy label on #2F7BFF at 4.72:1. The worst Day pair is #55718E "bpm" on #EEF6FC at 4.64:1. The artist line "Chris Stapleton" is #55718E on #F4F9FE at 4.79:1.

## Self-fix pass 1 (2026-12-07, findings from C:\Users\guard\cooks\reports\theme-river-tokens\VERIFY.md)

The fix brief's "Findings" section holds other cooks' verify text (p5-cleanup, p5-metronome-start, p3-lyric-edit), and none of it touches this branch. This pass worked from this worktree's own self-check, `C:\Users\guard\cooks\reports\theme-river-tokens\VERIFY.md` (VERDICT: FAIL, two P2s). That file is now committed.

### P2-1: a playing chord's played part was too close to its unplayed part (fixed)

- Reproduced first. New case R7 in check:theme-river renders a half-played chord (`--playhead: 0.5`) on the real sheet. It requires played vs unplayed at 3:1 or more, with both parts at 4.5:1 on the panel. Where the glyph colours can't meet both, it accepts a mark under the played part instead: 3:1 on the panel, as wide as the played part to 1 px, at least 2 px tall, and 0 px before the chord starts. At 9dec77d plus the new check, R7 was red: Stage 1.57, Day 2.62. These are the judge's numbers (log 225103-188277-r7-red2, exit=1).
- Day: `--chord-played` #0C2D4D became #06142C, the River navy from card 1. Played vs unplayed is 3.43:1, played on white 18.35:1 and unplayed 5.36:1.
- Stage: no played colour can work (arithmetic from the logged ratios). The unplayed #6FD3E7 has luminance 0.557. A colour 3:1 away must be darker, at luminance 0.152 or below. On the panel (luminance 0.019) a colour at 4.5:1 needs 0.26 or above, and the sweep enforces 4.5:1 on every colour in the fill gradient. The two ranges don't overlap. So the played colour stays #EAF6FF (13.87:1), and the new token `--chord-mark` (#6FD3E7 in Stage at self-fix 1, #EAF6FF since the corrective retry; `transparent` in the other four) colours a 2 px `.chord-fill::after` line. The line is `calc(var(--stop) * 100%)` wide, so it follows the same stop as the colour fill. It is 8.81:1 on the panel and has no effect on layout (absolute inside an inline `position: relative`). check:chords is green.
- After the fix, R7 is green (log 225223-188358-r7-green, exit=0). Stage shows the line at 27.6 of 55.2 px and 0 px before play. Day passes on colour alone.
- Mutants, each restored and rebuilt afterwards: Stage mark `transparent` plus Day back to #0C2D4D turned R7 red in both themes (log 225247…r7-mut-tokens, exit=1). A full-width line (`width: 100%`) turned R7 Stage red, with 55.2 of 55.2 px and 33.1 px before play (log 225330-188487-r7-mut-width, exit=1).
- Pixels: a 360 px, 4x screenshot of "G Dsus4 Am7" with G played, Dsus4 half played and Am7 not started (`C:\Users\guard\cooks\reports\theme-river-tokens-fix1-stage.png` and `-day.png`). In Stage the line runs under all of "G", under "Dsu" only, and not under "Am7". In Day, "G Dsu" is navy and "s4 Am7" is teal.
- Not changed: the contrast theme's played #0000b0 on unplayed #000 is 1.63:1, and it was that at base too. Card 4 keeps the accessibility themes' colours, so R7 covers only Stage and Day. It is listed under follow-ups.
- New look, for Brian's relay: past chords in Stage now carry a thin underline (#EAF6FF since the corrective retry; it was cyan in self-fix 1). That is a shape, beyond PLAN's token swap, so it needs Brian's look along with the navy labels.

### P2-2: the CI contrast row was shown as if proven (paperwork, corrected)

The EVIDENCE row "Contrast 4.5:1" had Result "exit=0", and only the local Windows run backed it. This cook may not push, and this laptop has no WSL, Docker or `act`, so CI cannot run here. The row now reads UNPROVEN ON CI. The local run of the same check at the new HEAD is its own row. DONE MEANS ("every evidence row passes") is therefore not met until the CoS pushes and CI's sweep is green. That is the one open item. (Self-fix pass 2: CI ran it green in run 47985567479, so this item is closed.)

## Corrective retry, attempt 2 (babysitter t730u: Deep verify red at 0544927)

GitHub Actions Deep verify failed on check:ux-chords-only, check:ux-metronome-sheet and check:edit-cleanup. All three reproduced locally at 0544927 code before any change (EVIDENCE, "Corrective retry" rows).

### check:ux-chords-only (fixed, my bug)

- Cause: self-fix 1 drew the Stage `.chord-fill::after` line in `--chord-mark` #6FD3E7, the same colour as the *unplayed* chord. The check reads each chord's fill from a screenshot, column by column. Under a played glyph, the 2 px (4 device px) cyan line outweighed thin glyph strokes, so played columns read as unplayed. The fill then looked out of order ("A fills from its left edge" FAIL) and behind the scroll ("the fill follows ..." FAIL).
- Test first: check:theme-river R8. In all five themes, wherever the mark shows it must equal the played colour of the same half-played chord and differ from the unplayed one. R8 was red at head (stage mark rgb(111, 211, 231) = unplayed) and was committed alone (e1365c2).
- Fix (4b1c6cc): Stage `--chord-mark` is #EAF6FF, the played colour. It is 13.87:1 on the panel, so R7's 3:1 mark floor still holds. One token changed, and sheet.css is untouched.
- After the fix, R8, R7 and the rest of check:theme-river are green, and check:ux-chords-only is green.

### check:ux-metronome-sheet (not fixed: needs Terry)

- Failing assert: "stage: the speaker icon reads against what is behind it (contrast 1.10)", which needs at least 3. Its backdrop helper walks up from the icon to the first element whose `background-color` is not fully transparent. It then reads only that colour's RGB (`check-ux-metronome-sheet.ts:461`, `:473`).
- In Stage that element is `.sheet`, whose background is `--paper` rgba(255, 255, 255, 0.05). PLAN 4.1 gives that value. Card 2's per-theme `.sheet` pin and R3 both require it. The helper reads it as solid white, so the icon (#EAF6FF, luminance 0.91) scores 1.10. On screen, the backdrop is 5% white over #081A38, about #142542, so the icon is about 14:1.
- No change inside this brief's files passes the check honestly. An opaque Stage panel would pass it, but that breaks PLAN 4.1, card 2 and its pin. Giving the icon or rail a hidden solid background would only game the helper.
- The change that would fix it is outside my files, in `scripts/check-ux-metronome-sheet.ts:461`. `backdrop()` would composite each translucent layer over the next layer down until it reaches an opaque one, and the 3:1 floor would stay. For opaque grounds, which covers every theme at base, the result is identical. It changes a measurement in a check I don't own, so I did not make it (the weakened-check lesson). Terry's call.

### check:edit-cleanup N2 (not fixed: needs Terry)

- N2 compares literal `getComputedStyle` colours of the song header and the "Save this as your version?" sheet in stage, day and contrast against a pinned JSON literal (`check-edit-cleanup.ts:466`). The first diff: "Original" in stage was rgb(243, 236, 223) and is now rgb(234, 246, 255), the River `--text`. The feature exists to move these colours.
- Card 2 says "replace only these" and lists four pins. This pin is not one of them, and the file is not owned. The usual fix is to recapture the stage and day entries the way p4's look rows were, keep exact equality, and leave contrast unchanged (R2 proves contrast's tokens equal base). That needs Terry to add the pin to card 2.
- R3 in the same check ("App.tsx longest line 373 > 372") fails on Windows only. The committed blob's longest line is 372, and the on-disk 373 is the CRLF `\r` (a known laptop effect). App.tsx is not changed on this branch, so this branch does not cause R3 on CI.

## Self-fix pass 2 (2026-12-08, findings from C:\Users\guard\cooks\reports\theme-river-tokens\VERIFY.md)

The fix brief's "Findings" section again holds other cooks' verify text (p5-cleanup, p5-metronome-start, p3-lyric-edit). None of it touches this branch. This pass worked from this worktree's judge self-check, `C:\Users\guard\cooks\reports\theme-river-tokens\VERIFY.md` (VERDICT: FAIL; two P1s, one P2). That file is committed as the judge wrote it.

### P2: the CI contrast row read UNPROVEN after CI had run (fixed)

- Reproduced: `gh run view 47985567479 --log | grep check:ux-theme-sweep` prints the shard 4 summary line `check:ux-theme-sweep 0 148s 1`. The run's headSha is 0544927 on this branch, and its conclusion is failure only because of the three other checks. At the same time the judge found REPORT:66, :139, :172 and :180 (the judge's line numbers) still saying UNPROVEN.
- Fix: the CI row and the "Sweep on Linux CI" row cite run 47985567479. The two local-proxy rows point to it. The two prose paragraphs say the item is closed.
- The CI run is at 0544927, not HEAD. `git diff 0544927 HEAD -- src index.html worker` is one line, Stage `--chord-mark` #6FD3E7 → #EAF6FF. `check-ux-theme-sweep.ts` never names `--chord-mark`, and the mark is a `content: ""` pseudo-element with no text for the sweep to pair. The local sweep at HEAD code is exit 0 (EVIDENCE, 0e19b30 row).

### P1-1: check:ux-metronome-sheet red in Stage (still red; the change is proven and waits on Terry)

- Reproduced at head: exit=1, `stage: the speaker icon reads against what is behind it (contrast 1.10)` (log fix2-red-metronome-sheet).
- Root cause, in the check: `backdrop()` (check-ux-metronome-sheet.ts:461) returns the RGB of the first ancestor whose background is not fully transparent and drops its alpha. Stage `.sheet` is `--paper` rgba(255, 255, 255, 0.05), which PLAN 4.1, card 2's ux-theme-tokens pin and theme-river R3 all require. So 5% white is scored as solid white. The product is right. The icon is `--ink` #EAF6FF over about #142542, roughly 14:1.
- Is there a product fix inside the owned files? No. The only one is an opaque Stage panel. That breaks PLAN 4.1, the card-2 pin, and the look over the `--bg-wash` gradient. A hidden solid behind the icon would only game the helper.
- The change, `C:\Users\guard\cooks\reports\theme-river-tokens\patch-ux-metronome-sheet-backdrop.patch` (10 lines, one function): walk up to the first opaque ancestor and blend each translucent layer over the one below it, starting from white as today. The 3:1 floor and every other assert stay as they are. On a chain whose first filled ancestor is opaque, the result equals today's byte for byte (`c * 1 + under * 0`). That covers every theme at base and cb-rg in this test.
- Proof, with the patch applied in place and reverted afterwards: patched at HEAD gives exit=0 (log fix2-patched-metronome-sheet). Mutant Stage `--paper` rgba(255, 255, 255, 0.9), rebuilt: exit=1 with contrast 1.12 (log fix2-mut-paper90-metronome-sheet). So the patched check still fails a light icon on a light backdrop, and it reads the alpha. tokens.css was restored and rebuilt. The rebuilt asset hashes (index-voAZ_4tT.css, index-C_dVDKtz.js) equal the head build. `git apply --check` is clean at HEAD.
- Why it is not committed: the check is not in this brief's files, and the fix changes how the check measures. The weakened-check lesson makes that the owner's call. Terry: `git apply C:\Users\guard\cooks\reports\theme-river-tokens\patch-ux-metronome-sheet-backdrop.patch`.

### P1-2: check:edit-cleanup N2 red (still red; the re-pin is proven and waits on Terry)

- Reproduced at head: exit=1, `FAIL N2 colors pinned: one-version ... "Original" rgb(234, 246, 255) want rgb(243, 236, 223)` (log fix2-red-edit-cleanup).
- Root cause: N2 pins the computed colours of the song header and the "Save this as your version?" sheet in stage, day and contrast as one literal (check-edit-cleanup.ts:466). The River swap has to move the Stage and Day ones. Card 2 lists four pins this cook may move, and this pin is not one of them.
- The lever, `C:\Users\guard\cooks\reports\theme-river-tokens\repin-edit-cleanup-n2.mjs`, writes the new pin from the check's own capture mode. It replaces only `colors.<screen>.stage` and `.day`, and it exits 1 if the capture differs anywhere N1, N3 or N4 compares (structure, steps, pure digests) or in any contrast entry. It also refuses a PINS literal that does not round-trip through JSON. N2 stays exact equality. On its first run here it refused (`appLines differs`, because App.tsx is 460 lines against the 484 recorded and R3 holds its own ceiling), so the guard was narrowed to the fields the N-cases compare.
- Proof: capture at HEAD (EDIT_CLEANUP_CAPTURE=1 on a scratch copy that wrote to %TEMP%, deleted after, log fix2-capture-edit-cleanup, exit=0). Re-pin: "re-pinned 8 stage/day colour entries across 5 screens; contrast, structure, steps and digests unchanged". Re-pinned check: N1 to N4 and R1, R2, R4, R5 ok. The only FAIL left is R3 (log fix2-repinned-edit-cleanup). The check file was then reverted. Run from the committed blob, the re-pinned file's sha256 is f48cd626422b16cef4494fbd06bccd8d7d3dd7cfd757b7b642169c728c94a601. The base blob's is 9cec9bc4…552c.
- The log labelled fix2-patched-edit-cleanup (exit=1, N2 red) ran unpatched, because the re-pin had refused first. It is a second red repro, not a patched run.
- R3 (App.tsx longest line 373 > 372) is Windows only. The HEAD blob's longest line is 372, and App.tsx equals origin/mls-int-20261113.
- Terry, on the Linux box: `npm run build && EDIT_CLEANUP_CAPTURE=1 node --experimental-strip-types scripts/check-edit-cleanup.ts && node C:\Users\guard\cooks\reports\theme-river-tokens\repin-edit-cleanup-n2.mjs scripts/check-edit-cleanup.ts /tmp/edit-cleanup-pins.json && npm run check:edit-cleanup`. Then add this pin to card 2.

## Escalated retry, session s2 (2026-12-08, runner step-up after T5 CI_FAIL)

The runner stopped attempt 1 with "Deep verify failed: check:ux-metronome-sheet, check:edit-cleanup". This pass looked for a new way out and found none inside the brief:

- **No new authority.** `river-inputs\PLAN.md`, `river-decisions.md` and `trim-audit.md` still list exactly four card-2 pins. Nothing names check:edit-cleanup or a backdrop change in check:ux-metronome-sheet.
- **The base has no fix.** `git fetch origin mls-int-20261113` moved it db6d553 → 44e7720. The only base commit touching either check is f86f18f (metronome-icon-onoff, #195). It changes the pill's starting pair in check-ux-metronome-sheet.ts and leaves `backdrop()` (line 461) as it was. `git merge-tree --write-tree HEAD origin/mls-int-20261113` exits 0 with no conflicts. I did not merge the base: the brief doesn't ask for it, and the three-dot diff below already measures against the merge base.
- **check:edit-cleanup N2 has no product-side fix.** N2 pins the literal computed colours of the song header and the "Save this as your version?" sheet in Stage, Day and contrast. The River swap exists to change the Stage and Day ones, so only a re-pin of check-edit-cleanup.ts:466 turns it green. That file is not owned and the pin is not on card 2.
- **check:ux-metronome-sheet: product-side workarounds rejected.** Two were considered and not made.
  - An opaque Stage `--paper` departs from PLAN 4.1, breaks card 2's `.sheet` pin and breaks theme-river R3.
  - A solid background on `.beat-rail`, `.beat-pill` or the icon, added from sheet.css, would satisfy only the alpha-blind `backdrop()` helper. The icon already reads at about 14:1 on screen.
  - Neither would make the merge green while N2 is red.
- **Result.** The product code is unchanged since 4b1c6cc. At HEAD the build, the five named checks and check:theme-river exit 0 (EVIDENCE, "Escalated retry s2" rows). Both blockers reproduce, with the same lines as attempt 1. Deep verify stays red on these two until Terry decides. That blocks the merge, not this brief's pass conditions.
- **Terry, two asks.**
  - (1) Add check-ux-metronome-sheet.ts:461 to card 2 and apply `C:\Users\guard\cooks\reports\theme-river-tokens\patch-ux-metronome-sheet-backdrop.patch`. Recommended over an opaque panel: byte-identical on opaque grounds, and proven against a 90%-white mutant.
  - (2) Add check-edit-cleanup.ts:466 N2 (Stage and Day entries only) to card 2 and run `repin-edit-cleanup-n2.mjs` on the Linux box.

- **Proof files moved off the branch (s2).** The branch now carries only the brief's own files: the owned files plus REPORT.md and FIX-PROOF.txt (PAPERWORK PATH). The judge's VERIFY.md, the backdrop patch and the N2 re-pin script were copied byte for byte (sha256 equal) to `C:\Users\guard\cooks\reports\theme-river-tokens\` and removed from the branch. The EDGE-CASES row was already at `C:\Users\guard\cooks\reports\EDGE-CASES-rows-theme-river-tokens.md` (sha256 equal to the branch copy) and was removed from the branch too. Paths above point to the new home. The file names mentioned without a path in earlier sections are the same files.

## Findings and follow-ups (not in this cook's files)

- The contrast theme's played chord (#0000b0) is 1.63:1 from its unplayed chord (#000). That is pre-existing at base, and card 4 forbids recolouring it here. A later cook could set the theme's `--chord-mark` (now `transparent`) to give it the same line, with Terry's yes.
- PLAN 4.1 lists 7 new tokens, and this branch now has 8. `--chord-mark` exists because P2-1 can't be met with colour alone in Stage. This is a disagreement with PLAN, noted for the CoS.

- `src/quick-edit.css` `.quick-edit-chords` still uses `--heading`, so quick-edit chords show #9FC6E8 in Stage, not the chord cyan. The fix is to repoint it at `--chord`. A4 or a later cook can do it.
- `scripts/check-song-paste.ts:2450`: the doc comment above the ring count still says `#e1a01e`. Card 2 lets this cook change only the assert at 2464, so the comment was left alone. It is a one-word fix for a later cook.
- `scripts/check-ux-theme-tokens.ts:252`: the summary line still says "shell changes while paper stays". That is outside 166-169, so it was left alone. The assert itself is the per-theme pin.
- The gig leader strip (`src/gig-live.tsx:562-565`, gold on #13120d) and the manifest, favicon and privacy-page colours still use the old brand, as PLAN planned (B4 and Brian).
- Not done: Brian's look at the navy labels and the dark panel (CoS relay).

## check:song-paste perf case (flaky here at base too)

The case "P. perf: at 4x CPU slowdown ... within 100 ms" is a wall-clock race. On this laptop it fails at base as well. All runs are in tool-logs; each value is paste minus typed, in ms, against the 100 ms allowed:

| Tree | Run | Typed / Paste (ms) | Gap | Perf case | Whole check |
|---|---|---|---|---|---|
| HEAD | song-paste (ran beside the sweep) | 423 / 582 | 159 | FAIL | exit 1 |
| HEAD | song-paste-rerun | 265 / 457 | 192 | FAIL | exit 1 |
| base db6d553 | base-song-paste | 179 / 229 | 50 | ok | exit 0 |
| HEAD | mine-song-paste-1 | 271 / 351 | 80 | ok | all passed |
| base db6d553 | base-song-paste-1 | 366 / 478 | 112 | FAIL | 1 failed |
| HEAD | mine-song-paste-2 | 123 / 209 | 86 | ok | 1 failed: case 21 timed out waiting for the service worker |
| base db6d553 | base-song-paste-2 | 230 / 364 | 134 | FAIL | 1 failed |
| HEAD | song-paste-final | 270 / 444 | 174 | FAIL | exit 1 |
| HEAD | song-paste-final2 | 298 / 355 | 57 | ok | **exit 0** |
| b9c7126 code (self-fix 1) | fix1-song-paste | 316 / 431 | 115 | FAIL | exit 1, only case P |
| b9c7126 code (self-fix 1) | fix1-song-paste-rerun | not printed on ok | under 100 | ok | **exit 0** |

- Base fails the perf case in 2 of 3 runs, and HEAD in 4 of 8 (counting the two self-fix 1 runs). Typed times alone range from 123 to 423 ms.
- The accent-ring case R21s, the one this cook re-pinned, passed in every run.

### Why it fails (CLAUDE.md rule 5: the second failure explained)

A scratch benchmark (`%TEMP%\river-a3\perf-bench.ts`) runs the perf case's exact timing code: the same 300-line chart, the same 4x CPU throttle, typed then Paste a sheet. It ran against HEAD (A) and a scratch worktree at base db6d553 (B), with each tree using its own `scripts/chrome.ts`. There were 4 rounds of 10 samples per tree, alternating A B, B A, A B, B A so that drift cancels. Log: 20261207-220924-187341-perf-bench.log, exit 0.

| Tree | n | Typed median / mean | Paste median / mean | Gap median / mean | Gap over 100 ms |
|---|---|---|---|---|---|
| HEAD ec3824f code (A) | 40 | 169 / 212 ms | 244 / 276 ms | 67 / 64 ms | 12 of 40 |
| base db6d553 (B) | 40 | 171 / 214 ms | 248 / 280 ms | 73 / 66 ms | 9 of 40 |

- The River tokens add no measurable cost to either path; the medians differ by 2 to 6 ms.
- On this laptop the 100 ms gate is crossed in about a quarter of samples at base as well. So the case is a pre-existing timing flake here, not a regression.
- The check itself was not changed. The scratch worktree was removed after the run.

### Pass conditions this laptop cannot prove

- Self-fix pass 2: this item is closed. CI ran the sweep in Deep verify run 47985567479 at 0544927 with exit 0 (EVIDENCE). The text below is the earlier state, kept as written.
- "check:ux-theme-sweep contrast case green on CI" is UNPROVEN. This cook may not push, so CI never ran on this branch. The same check ran locally at HEAD with exit 0, and its contrast case measured 20155 pairs with none failing (log 213222-186229). After self-fix pass 1 it was rerun locally (EVIDENCE). A local run is a proxy, not the CI pass condition. The CI run happens when the CoS pushes the branch.
- Brian's look at the navy labels and the dark panel is a later CoS relay (brief: NEEDS TERRY none). It is not a pass condition of this cook.

## Rules and lessons

- weakened-check: no check was removed, skipped, loosened or re-timed. Only the four card-2 asserts changed, and each is now at least as tight (FIX-PROOF item 5). The p4 rows were written by a script that refused to run unless the keys, properties and non-colour fields were identical.
- paperwork: FIX-PROOF.txt and EDGE-CASES-rows.md are in this folder. A copy of the row is at `C:\Users\guard\cooks\reports\EDGE-CASES-rows-theme-river-tokens.md`, because EDGE-CASES.md itself is outside the path jail.
- cap-after-build: the code was committed (5573b57, f0da142) before the long Chrome proofs.
- state-machine: case R5 walks stage → day → cb-rg → cb-by → contrast → stage → day and requires the same values when a theme comes back. ux-theme-tokens covers first paint with a saved theme, nothing stored, and an unknown stored name.
- The pstack poteto-mode skill could not be loaded: the Skill tool refused it (`disable-model-invocation`). Its workflow was not copied by hand. Self-fix pass 1 ran under it, because the fix brief invoked it as a slash command (session s0 and resume session 1).
- weakened-check, self-fix pass 1: no existing assert was loosened. R2's token list grew by one (stricter). R5 compares more fields than before. The font wait is a precondition, not a timeout on a red assert. No other check file changed (`git diff 9dec77d HEAD --stat -- scripts/` lists only check-theme-river.ts).
- state-machine, self-fix pass 1: R7 covers the three fill states (not started, part played, fully played). "Not started" is pinned by the 0 px mark, and "part played" by the half-width mark and the gradient. The screenshot shows "fully played" (the G under a full line).
- Path jail: no write was blocked. The scratch base worktree was in %TEMP% and has been removed. `npm run lint` does not exist (package.json has only `lint:report`), so the lint condition does not apply.
- weakened-check, corrective retry: the only check file changed is my own check-theme-river.ts, where R8 was added and nothing was removed (`git diff 0544927 HEAD --stat -- scripts/`). The two failures I could not fix in product code were left red and reported. I did not touch their checks.
- paperwork, corrective retry: FIX-PROOF items 8 and 9 and EDGE-CASES rows EC-next+2 and EC-next+3 were added.
- state-machine, corrective retry: R8 runs in all five themes after the R5 walk, and with the half-played probe it covers "part played" against "not started" (R7's 0 px idle mark).
- poteto-mode, corrective retry: the Skill tool again refused `pstack:poteto-mode` (`disable-model-invocation`), and its workflow was not copied by hand.
- CLAUDE.md and the Nov 13 social plan: the plan was not read (box-only), so no disagreement is reported.
- weakened-check, self-fix pass 2: no check file is changed in any commit of this pass (`git diff 27407f2 HEAD --stat -- scripts/` is empty). The two check changes were applied only to prove them, then reverted. They ship as a patch and a script under reports/ for Terry.
- paperwork, self-fix pass 2: FIX-PROOF items 10 and 11, EDGE-CASES row EC-next+4, the same row in the cooks/reports copy, and the HANDOFF NEEDS TERRY line, which had said none while two checks need Terry.
- state-machine, self-fix pass 2: no product state changed. The patched backdrop covers both states of a layer, opaque (equal to today) and translucent (blended), and the 90% mutant shows the translucent state is read.
- cap-after-build: pass 2 has no product code. The paperwork commit is the last step, after the proofs.
- Path jail, pass 2: no write was blocked. The capture copy (scripts/zz-capture-edit-cleanup.ts) was made inside the worktree and deleted. Its output and the repin scratch files are in %TEMP%\river-fix2.
- poteto-mode, pass 2: the fix brief invoked it as a slash command, so its rules applied.
- poteto-mode, escalated retry s2: the Skill tool refused `pstack:poteto-mode` (`disable-model-invocation`, "reserved for explicit user invocation"). Its workflow was not copied by hand.
- weakened-check, s2: `git diff 7987fd6 HEAD --stat -- scripts/ src/` is empty. No check was edited, not even to prove a change.
- paperwork, s2: this pass changes no product code, so it adds no FIX-PROOF item or EDGE-CASES row. The two blockers already have FIX-PROOF items 10 and 11 and row EC-next+4.
- state-machine, s2: no feature state changed. R5 (the theme walk and return) and R7/R8 (fill not started, part played, fully played) are green at HEAD.
- cap-after-build, s2: the code was finished and committed before this pass. This pass ran the checks, then committed the paperwork.
- Path jail, s2: no write was blocked. The REPORT repair scripts ran from %TEMP%.
- Lint: package.json has no `lint` script (only `lint:report`), so the lint condition does not apply.

## EVIDENCE

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_theme-river-tokens_20261207-211204\tool-logs\`.

| Objective | Proof | Result | Log |
|---|---|---|---|
| River colours, red at base | `npm run check:theme-river` at db6d553 + the check | exit=1, 9 FAIL (R1 stage, R1 day, R2 new tokens ×3, R3 ×3, R6) | 20261207-211852-185960-river-tokens-base.log |
| River colours, rerun at HEAD ec3824f under the base run's label (the Stop hook asked for it) | `q -l river-tokens-base -- npm run check:theme-river` | exit=0, all cases ok. The red base proof is the 211852 log above. | 20261207-221225-187407-river-tokens-base.log |
| song-paste perf flake explained | perf-bench.ts, HEAD vs base, 40 samples each | exit=0; gap median 67 ms vs 73 ms; over 100 ms in 12/40 vs 9/40 | 20261207-220924-187341-perf-bench.log |
| River colours | `npm run check:theme-river` at HEAD | exit=0. R1 computed stage `--bg #081A38`, `--text #EAF6FF`, `--chord #6FD3E7`, `--accent #2F7BFF`; day `#F4F9FE`, `#0C2D4D`, `#0E7490`, `#2F7BFF` | 20261207-212110-186049-river-tokens.log |
| Accessibility themes unchanged | Same run, R2 | exit=0. cb-rg, cb-by and contrast: all 51 base tokens keep their db6d553 value; the 7 new tokens are none, light or the role colour | 20261207-212110-186049-river-tokens.log |
| The R2 pin is the real base | `node base-eq.mjs` (git show db6d553 vs the check's BASE vs HEAD) | exit=0. 51 = 51 identical in each theme; 0 base lines missing; 7 added | 20261207-214722-186558-base-equals-git.log |
| R2 catches a recolour | cb-rg `--accent` mutated to #2F7BFF, check run, file restored | exit=1, `FAIL R2 cb-rg ... --accent "#2F7BFF" was #e1a01e`; tree clean after | 20261207-220556-187178-river-mutant-cbrg.log |
| Per-theme sheet pin | `npm run check:ux-theme-tokens` | exit=0. 58 tokens in five themes; stage sheet rgba(255, 255, 255, 0.05), day rgb(255, 255, 255), the other three rgb(248, 244, 233) | 20261207-212427-186169-ux-theme-tokens.log |
| Contrast 4.5:1 on CI (PLAN pass condition 4) | check:ux-theme-sweep on the CI runner, Deep verify run 47985567479 at 0544927 (`gh run view 47985567479 --log`, line `check:ux-theme-sweep`) | PASS ON CI: shard 4 summary line "check:ux-theme-sweep 0 148s 1" (exit 0, 148 s, first attempt). From 0544927 to HEAD the only product change is Stage `--chord-mark`, which the sweep does not read; the local run at HEAD code is exit 0 (row 0e19b30 below). Self-fix pass 2 corrected this row; it had read UNPROVEN after CI ran. | CI run 47985567479 |
| Contrast 4.5:1, local proxy at f0da142 | `npm run check:ux-theme-sweep` (local Windows) | exit=0. 20155 pairs measured, all 10 cases ok | 20261207-213222-186229-ux-theme-sweep.log |
| Pins moved: p4 | `npm run check:p4-pins` | exit=0, P1-P7 ok | 20261207-212500-186199-p4-pins.log |
| Pins moved: gig view | `npm run check:ux-gig-view` | exit=0, "the gig screens follow day mode" ok | 20261207-213225-186248-ux-gig-view.log |
| Pins moved: song paste | `npm run check:song-paste` | exit=0, all passed, R21s accent ring ok (see the perf table for the flaky timing case) | 20261207-220245-187120-song-paste-final2.log |
| Build | `npm run build` | exit=0 | 20261207-212153-186081-build.log |
| p4 rows came from computed values | `P4_ONLY=P4 P4_PRINT_LOOK=1 npm run check:p4-pins` before the replacement | exit=1 against the old rows; printed the 12 new rows | 20261207-212259-186120-p4-look-print.log |
| Final run of every named check at e235ebf, one at a time, nothing else running | build, check:theme-river, check:ux-theme-tokens, check:p4-pins, check:ux-gig-view, check:song-paste, check:ux-theme-sweep | all seven exit=0. song-paste perf 358/368 ms; sweep contrast 20155 pairs measured, none failed | 20261207-221332-187466-final-build.log, 221347-187500-final-theme-river, 221356-187533-final-ux-theme-tokens, 221410-187566-final-p4-pins, 221857-187696-final-ux-gig-view, 222050-187759-final-song-paste, 222334-187839-final-ux-theme-sweep |
| Sweep on Linux CI | Deep verify run 47985567479 at 0544927 (pushed by the CoS) | exit 0, see the CI contrast row above | CI run 47985567479 |
| Self-fix pass 1 rows below: logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-theme-river-tokens-self-fix1_20261207-224612\tool-logs\` | | | |
| P2-1 reproduced: R7 red before the fix | `npm run check:theme-river` at 9dec77d plus R7 (97a1a9a) | exit=1, 2 FAIL: R7 stage played vs unplayed 1.57, R7 day 2.62, no mark | 20261207-225103-188277-r7-red2.log |
| P2-1 fixed: R7 green | `npm run check:theme-river` at b9c7126 | exit=0, "check:theme-river passed"; Stage mark 27.6 of 55.2 px at 8.81:1, Day 3.43:1 | 20261207-225223-188358-r7-green.log, 225407-188564-fix1-theme-river.log |
| R7 catches the bug: tokens mutant | Stage `--chord-mark` transparent and Day `--chord-played` back to #0C2D4D, rebuilt, check run, restored | exit=1, R7 stage and R7 day FAIL | 20261207-225302-188422-r7-mut-tokens.log |
| R7 catches the bug: width mutant | `.chord-fill::after` width 100%, rebuilt, check run, restored | exit=1, R7 stage FAIL (55.2 of 55.2 px) | 20261207-225330-188487-r7-mut-width.log |
| The line sits under the played part only | 360 px, 4x screenshots of G (played), Dsus4 (half), Am7 (not started) | looked at: Stage line under "G" and "Dsu" only; Day "G Dsu" navy, rest teal | `C:\Users\guard\cooks\reports\theme-river-tokens-fix1-stage.png`, `-day.png` |
| Build after restore | `npm run build` at b9c7126 | exit=0, built | 20261207-225350-188523-fix1-build.log |
| Neighbour: tokens | `npm run check:ux-theme-tokens` | exit=0, 59 tokens in five themes | 20261207-225414-188592-fix1-ux-theme-tokens.log |
| Neighbour: chords over syllables (top rule 1) | `npm run check:chords` | exit=0, 15584 chords over their syllables in 240 views | 20261207-225428-188627-fix1-chords.log |
| Neighbour: p4 pins | `npm run check:p4-pins` | exit=0, P1-P7 ok | 20261207-225511-188682-fix1-p4-pins.log |
| Neighbour: gig view | `npm run check:ux-gig-view` | exit=0, passed | 20261207-225943-188837-fix1-ux-gig-view.log |
| Neighbour: portable, one-copy | `npm run check:portable`, `npm run check:one-copy` | both exit=0 | 20261207-230137-188900-fix1-portable.log, 230142-188928-fix1-one-copy.log |
| Contrast 4.5:1, local proxy at b9c7126 (every .chord-fill gradient colour) | `npm run check:ux-theme-sweep` | exit=0, 20155 pairs measured, all cases ok. CI passed later in run 47985567479 (row above) | 20261207-230144-188956-fix1-ux-theme-sweep.log |
| Neighbour: song paste | `npm run check:song-paste`, then one rerun (CLAUDE.md rule 5) | run 1 exit=1, only perf case P (431 vs 316 ms, gap 115, the base flake in the perf table); rerun exit=0, all passed | 20261207-230554-189079-fix1-song-paste.log, 230907-189222-fix1-song-paste-rerun.log |
| Neighbour: scroll sync | `npm run check:scroll-sync` | exit=0, all checks passed | 20261207-230841-189181-fix1-scroll-sync.log |
| Corrective retry rows below: logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_theme-river-tokens_20261207-233708\tool-logs\` | | | |
| Deep verify reproduced at 0544927: chords-only | `npm run check:ux-chords-only` | exit=1, 2 FAIL: "A fills from its left edge" (A:0.64, not left to right), "the fill follows ..." (scroll 126 px, outside 28 to 119) | 20261207-233737-189543-chords-only-head.log |
| Deep verify reproduced at 0544927: metronome-sheet | `npm run check:ux-metronome-sheet` | exit=1, 1 FAIL: stage speaker icon contrast 1.10 | 20261207-233805-189575-metronome-sheet-head.log |
| Deep verify reproduced at 0544927: edit-cleanup | `npm run check:edit-cleanup` | exit=1, N2 (stage "Original" rgb(234, 246, 255), was rgb(243, 236, 223)) and R3 (Windows CRLF: 373 on disk, 372 in the blob) | 20261207-233941-189606-edit-cleanup-head.log |
| R8 red before the fix | `npm run check:theme-river` at e1365c2 (R8 added, product unchanged) | exit=1, 1 FAIL: R8 stage mark rgb(111, 211, 231) = unplayed | 20261207-234240-189665-theme-river-R8-red.log |
| R8 green after the fix | `npm run check:theme-river` at 4b1c6cc | exit=0, all R1-R8 ok | 20261207-234312-189733-theme-river-green.log |
| chords-only fixed | `npm run check:ux-chords-only` at 4b1c6cc, and again at 0e19b30 | exit=0 both, all 5 cases ok | 20261207-234326-189763-chords-only-fix.log, 20261208-000026-190287-head-chords-only.log |
| Build | `npm run build` at 4b1c6cc, and again at 0e19b30 | exit=0 both | 20261207-234259-189703-build-fix.log, 20261208-000005-190259-head-build.log |
| Per-theme sheet pin | `npm run check:ux-theme-tokens` at 0e19b30 code | exit=0 | 20261207-234628-189802-named-ux-theme-tokens.log |
| Contrast 4.5:1, local proxy | `npm run check:ux-theme-sweep` at 0e19b30 code | exit=0, 20155 measured, all cases ok. CI passed in run 47985567479 (row above) | 20261207-234642-189834-named-ux-theme-sweep.log |
| Pins moved: p4, gig view, song paste | `npm run check:p4-pins`, `check:ux-gig-view`, `check:song-paste` at 0e19b30 code | exit=0 each, first run | 20261207-235013-189912-named-p4-pins.log, 235441-190046-named-ux-gig-view.log, 235634-190117-named-song-paste.log |
| Chords over syllables (top rule 1) | `npm run check:chords` at 0e19b30 code | exit=0 | 20261207-235915-190208-named-chords.log |
| Not fixed, needs Terry: metronome-sheet | `npm run check:ux-metronome-sheet` at 0e19b30 | exit=1, same 1 FAIL (stage icon 1.10, from the alpha-blind backdrop helper; about 14:1 on screen) | 20261208-000323-190316-head-metronome-sheet.log |
| Not fixed, needs Terry: edit-cleanup N2 | `npm run check:edit-cleanup` at 0e19b30 | exit=1, N2 (stage and day colour literals, not in card 2) and R3 (Windows CRLF only) | 20261208-000506-190346-head-edit-cleanup.log |
| Self-fix pass 2 rows below: logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-theme-river-tokens-self-fix1_20261208-002553\tool-logs\` | | | |
| Build at HEAD 27407f2 | `npm run build` | exit=0 | 20261208-002656-190665-fix2-build.log |
| P1-1 reproduced at HEAD | `npm run check:ux-metronome-sheet` | exit=1, stage speaker icon contrast 1.10 | 20261208-002710-190705-fix2-red-metronome-sheet.log |
| P1-2 reproduced at HEAD | `npm run check:edit-cleanup` | exit=1, N2 ("Original" rgb(234, 246, 255) want rgb(243, 236, 223)) and R3 (Windows CRLF) | 20261208-002849-190771-fix2-red-edit-cleanup.log |
| P1-1 change proven (not committed into scripts/) | patch-ux-metronome-sheet-backdrop.patch applied in place, check run, reverted | exit=0, all cases ok | 20261208-002925-190813-fix2-patched-metronome-sheet.log |
| P1-1 patched check still catches a light backdrop | Stage `--paper` rgba(255, 255, 255, 0.9), rebuilt, patched check, restored and rebuilt | exit=1, stage icon contrast 1.12. Restore build exit=0, asset hashes equal the HEAD build | 20261208-003132-190875-fix2-mut-paper90-metronome-sheet.log, 003316-190908-fix2-restore-build.log |
| P1-2 capture at HEAD | EDIT_CLEANUP_CAPTURE=1 on a scratch copy writing to %TEMP% | exit=0 | 20261208-003340-190941-fix2-capture-edit-cleanup.log |
| P1-2 re-pin proven (not committed into scripts/) | repin-edit-cleanup-n2.mjs, check run, reverted | N2 ok, N1, N3, N4, R1, R2, R4, R5 ok; exit=1 only from R3 (Windows CRLF: blob 372, App.tsx equals base) | 20261208-003428-191002-fix2-repinned-edit-cleanup.log |
| P2 fixed: CI contrast row | `gh run view 47985567479 --log`, line `check:ux-theme-sweep` | `check:ux-theme-sweep 0 148s 1` in shard 4 at 0544927 | CI run 47985567479 |
| Escalated retry s2 rows below: logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_theme-river-tokens-s2_20261208-010422\tool-logs\`, all at HEAD 7987fd6 code (product unchanged since 4b1c6cc) | | | |
| Build | `npm run build` | exit=0, built | 20261208-010841-416-1276-72289-build.log |
| Per-theme sheet pin | `npm run check:ux-theme-tokens` | exit=0, 59 tokens in five themes; stage sheet rgba(255, 255, 255, 0.05), day rgb(255, 255, 255), others rgb(248, 244, 233) | 20261208-010857-034-22088-43482-ux-theme-tokens.log |
| Pins moved: p4 | `npm run check:p4-pins` | exit=0, P1-P7 ok | 20261208-010914-054-19256-24402-p4-pins.log |
| Pins moved: gig view | `npm run check:ux-gig-view` | exit=0, "the gig screens follow day mode when this phone picked it" ok | 20261208-011313-637-17224-45520-ux-gig-view.log |
| Pins moved: song paste | `npm run check:song-paste` | exit=0, "check:song-paste: all passed", first run | 20261208-011501-015-25176-62972-song-paste.log |
| Contrast 4.5:1, local proxy (CI pass in run 47985567479 above) | `npm run check:ux-theme-sweep` | exit=0, 20155 measured, all 10 cases ok | 20261208-011740-908-4088-31807-ux-theme-sweep.log |
| River colours and accessibility themes unchanged | `npm run check:theme-river` | exit=0, R1-R8 ok ("check:theme-river passed") | 20261208-012107-832-30140-48513-theme-river.log |
| Blocker 1 still red, needs Terry | `npm run check:ux-metronome-sheet` | exit=1, 1 FAIL: "stage: the speaker icon reads against what is behind it (contrast 1.10)" (alpha-blind `backdrop()`, check-ux-metronome-sheet.ts:461) | 20261208-012133-541-26432-25813-s2-red-metronome-sheet.log |
| Blocker 2 still red, needs Terry | `npm run check:edit-cleanup` | exit=1, N2 ("Original" rgb(234, 246, 255) want rgb(243, 236, 223)) and R3 (Windows CRLF only, App.tsx untouched) | 20261208-012309-363-7552-11042-s2-red-edit-cleanup.log |
| No new authority, no base fix | grep river-inputs for edit-cleanup/metronome-sheet/N2/card 2; `git log HEAD..origin/mls-int-20261113 -- <both checks>` | card 2 still lists four pins; only f86f18f (pill start pair, `backdrop()` unchanged); `git merge-tree` with the base exit 0, no conflicts | this transcript |
| Lint | `npm run lint` | not applicable: package.json has no `lint` script | package.json |
| River colours (the brief's named log) | `q -l river-tokens -- npm run check:theme-river` | exit=0. R1 computed stage `--bg #081A38`, `--text #EAF6FF`, `--chord #6FD3E7`, `--accent #2F7BFF`; day `--bg #F4F9FE`, `--text #0C2D4D`, `--chord #0E7490`, `--accent #2F7BFF`. The red-at-base proof is row 1 (211852 log, 9 FAIL at db6d553) | 20261208-012554-532-26504-69310-river-tokens.log |
| Accessibility themes unchanged | Same run, R2 | exit=0. cb-rg, cb-by and contrast: "all 51 base tokens keep their db6d553 value"; the 8 new tokens are solid, none or transparent | 20261208-012554-532-26504-69310-river-tokens.log |
