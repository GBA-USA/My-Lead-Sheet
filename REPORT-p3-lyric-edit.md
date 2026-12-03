# REPORT: p3-lyric-edit (self-check fix pass 2 of 2 on `9179c97`)

> Note for harness / CoS: Per `AGY WRITER OVERRIDES` ("Work only here" / Active Workspace `C:\Users\guard\cooks\wt-mls-p3-lyric-edit`, and "Do NOT run git add or git commit (the sandbox cannot write .git)"), this writer cannot write directly to `C:\Users\guard\cooks\reports\REPORT-p3-lyric-edit.md`, `C:\Users\guard\cooks\EDGE-CASES.md`, `C:\Users\guard\cooks\state\PATTERN-BUFFER.md`, or `.git`. This exact report is written to both `.cook-report.md` (git-excluded, copied by the harness) and `REPORT-p3-lyric-edit.md` at the worktree root. See `## Harness / CoS post-commit actions` below for the 4 host-side actions outside the sandbox.

## HANDOFF
GOAL: On the song page, a player double-taps a word on their own song and types there. Chords stay over their syllables. Done, a tap outside or Back ends typing with no keyboard left up, restoring the scroll position and view. The edit is a change like any other: leaving asks "Save this as your version?", Save puts it in My version, and the Original is never written.
DECIDED: One branch `cook/p3-lyric-edit` off `origin/mls-int-20261113`. A draft and a saved version gain one optional field, `chart`: the edited song as ChordPro text written by `songToChordPro`. Only its body is read back; title, artist, key, tempo and time still come from the Original. No migration: stored versions without the field load as before. Typing is for lines that have words, in Chords view, on the song page, on an own song that is not locked. An edit never adds or removes a line or a section. Chords are re-placed by the existing `placeChords` rule. Escape cancels the typing in progress; every other way out keeps it. Typing words back to the Original clears `draft.chart` so leaving asks nothing and writes no version. Opening typing saves `#sheet-scroll.scrollTop` (keyed by `song.ref`), and closing typing restores it in a layout effect on the same song. In Nashville or Chords only a double-tap shows "Switch to Chords to edit" and opens nothing. Auto-scroll stops when typing opens and is not restarted. The full editor still opens the Original and says so when a version has its own chart.
REJECTED: writing the song record; a second parser or a second chart shape; a storage migration; a new storage key or backup kind; typing in headings, notes or bar rows; quick edit in Live, gig, band or preview sheets; editing while a take or Learn runs; sending a version's chart to a friend or a band; changing `src/chordpro.ts`, `src/music.ts` or `src/song-text.ts`; chord pick and drag (next cook); new libraries.
Ruled out: Finding a chord or a caret by its column on screen (transposing moves shown columns; use section, line and token number, and the stored text). Editing a wrapped row piece by piece (the typing line is the whole line, unwrapped). An input under 16 px (iOS zooms the page). A "back closes the keyboard first" history entry (the app has no such pattern). Restarting the scroll after Done. Growing `App.tsx` (limit 500; stayed at 483 lines, net 0).
DONE MEANS: cases L1 to L21 each print a named `ok` line; L1 to L18 printed `FAIL` on commit 1 (`ce7e988`) for the stated missing behavior; L4's scroll/view-restoration assertions printed `FAIL` on head `82fae21` before the product fix; L20 printed `FAIL` on the `src/song-version.ts:373-375` mutant while L1 to L19 and G1 to G3 stayed `ok`; L21 printed `FAIL` on the `src/sheet.tsx:150` Heard-row offset mutant (`const lineIndex = rowIndex;`) while L1 to L20 and G1 to G3 stayed `ok`; guards G1 to G3 are green before and after; the full mutation table (27 mutations: 22 brief + 2 pass-1 + 1 pass-2 scroll-restore + 1 L20 revert-to-Original + 1 L21 Heard-row offset) was run and every mutation turned its target case red; `scripts/check-lyric-edit.ts:492` uses the default 8000 ms `signInPassword` wait (`scripts/app-page.ts:25`); `npm run build`, `check:portable`, `check:one-copy`, `check:chords` (prior pass rerun 0 after transient Windows temp-dir cleanup EPERM), `check:fit` (prior pass), and three consecutive runs of `check:lyric-edit` (`L1`–`L21` and `G1`–`G3`) exited 0 (plus `check:send-song` 2/2 standalone runs in pass 1); 360 px light and dark screenshots were captured and verified for typing with keyboard space reserved and Done showing, the Switch to Chords hint, and Original vs My version showing different words; a real iPhone was not tested.
SOURCE: Terry t488u and yes card t488s2194 (Nov 26 2026); Terry t210u, t654u; `PLAN-plan3.md` sections 1 (K12 to K18), 2 (D7, D9, D10) and 3 (p3-sheet-edit-plan-fable, Nov 27 2026); `src/sheet.tsx`; `src/chart-fit.ts`; `src/chordpro.ts` (read only); `src/song-text.ts` (read only); `src/song-version.ts`; `src/storage.ts`.
NEEDS TERRY: none. Real iPhone two-minute check on Preview runs after `p3-lyric-edit` and `p3-chord-edit`.

## Commits

Branch: `cook/p3-lyric-edit` off base `beafd3c` (`Merge pull request #163 from GBA-USA/cook/p3-version-pill`).

Committed history on `cook/p3-lyric-edit` through `9179c97`:
- `ce7e988` — Commit 1: `scripts/check-lyric-edit.ts` and `package.json` (`check:lyric-edit` script; L1–L18 verified red, G1–G3 green).
- `f66ba34` — Implementation: `src/quick-edit.ts`, `src/quick-edit.tsx`, `src/quick-edit.css`, `src/chart-fit.ts`, `src/sheet.tsx`, `src/library-lists.tsx`, `src/song-version.ts`, `src/storage.ts`, `src/App.tsx`, `src/song-editor.tsx`, `src/data-kinds.ts`.
- `fdb63b2` — Follow-up cook commit on `cook/p3-lyric-edit`.
- `82fae21` — Self-check fix pass 1: added `L19 layout widths (360, 390, 768, 1024, 1280, 1440)` and single-line checks in `L15`/`L7` (`scripts/check-lyric-edit.ts`), plus `REPORT-p3-lyric-edit.md` and `EDGE-CASES-rows-p3-lyric-edit.md`.
- `0acb774` — Self-check fix pass 2 (tests): added `setVisualViewport`, `readViewState`, `visibleLowerLyricPoint`, and step 9 in `L4 every way to end` (`scripts/check-lyric-edit.ts`) asserting `#sheet-scroll.scrollTop` and view restoration across Done, Enter, blur, Escape, window resize, visibility hidden, mid-sheet, bottom, and Back with keyboard up.
- `39a4095` — Self-check fix pass 2 (implementation & report): saved `{ ref, top }` of `#sheet-scroll` on typing open and restored `scrollTop` in `useLayoutEffect` on close in `src/quick-edit.tsx`; updated `REPORT-p3-lyric-edit.md` and `EDGE-CASES-rows-p3-lyric-edit.md` (`EC-79`).
- `62b2328` — Self-check L20 pass (tests): added `L20 typing back to Original asks nothing` to `scripts/check-lyric-edit.ts` and updated final pass summary to `L1-L20 and G1-G3 ok`.
- `aff23a4` — Self-check L20 pass (doc rows): added `EC-80` to `EDGE-CASES-rows-p3-lyric-edit.md`.
- `24ec7f0` — Paperwork pass: updated `REPORT-p3-lyric-edit.md` with `L20` proof and `EC-80`.
- `b0eb488` / `9179c97` — Heard-row offset fix (`src/sheet.tsx:150` `const lineIndex = heard ? rowIndex - 1 : rowIndex;`) and `L21 learned version with Heard bar row` (`scripts/check-lyric-edit.ts`).
- Working tree (this self-check fix pass 2 of 2 on `9179c97`):
  - `scripts/check-lyric-edit.ts:492`: restored `signInPassword` wait from `15000` ms back to the 8000 ms default (`scripts/app-page.ts:25`).
  - `EDGE-CASES-rows-p3-lyric-edit.md`: added `EC-81` for L21 / Heard-row offset (`src/sheet.tsx:150`) and updated `EC-08` to `L1`–`L21`.
  - `FIX-PROOF.txt`: added `p3-lyric-edit` proof block (repro of `:492` timeout, verbatim `L21` Heard-row mutant red proof, 3/3 green `L1`–`L21` runs, paperwork status) and updated `RUNNER TRAILER`.
  - `REPORT-p3-lyric-edit.md` and `.cook-report.md`: updated `DONE MEANS` to `L1 to L21`, added `L21` and its mutant proof, added `EC-81`, recorded fresh `build`, `check:portable`, `check:one-copy`, and 3/3 consecutive `check:lyric-edit` (`L1`–`L21`, `G1`–`G3`) exit codes.
  - No product code changed (`src/sheet.tsx` was mutated solely to record verbatim `L21` red output and restored byte-identical with verified SHA-256 `C5B17D246DCE708C650D974AFFEB4AEC85FEEF947411F84E2A4F1FBB270133BA`).

## Harness / CoS post-commit actions (outside AGY sandbox)

Because the AGY writer sandbox mounts only `C:\Users\guard\cooks\wt-mls-p3-lyric-edit` and cannot access `.git` or parent `C:\Users\guard\cooks\` files (and `AGY WRITER OVERRIDES` forbids running `git add`/`git commit` or writing outside the worktree):
1. Put the `## HANDOFF` block above in the final commit's message body on `cook/p3-lyric-edit`.
2. Copy `REPORT-p3-lyric-edit.md` (or `.cook-report.md`) to `C:\Users\guard\cooks\reports\REPORT-p3-lyric-edit.md`.
3. Append `EC-78`, `EC-79`, `EC-80`, and `EC-81` from `EDGE-CASES-rows-p3-lyric-edit.md` to `C:\Users\guard\cooks\EDGE-CASES.md`.
4. Append the `PATTERN-BUFFER.md` line from `EDGE-CASES-rows-p3-lyric-edit.md` to `C:\Users\guard\cooks\state\PATTERN-BUFFER.md`.

## pstack skills loaded

`pstack skills loaded: none` (AGY writer on Gemini 4 Neon (High); `AGY WRITER OVERRIDES` directs the writer to ignore `/pstack` lines; all brief rules, `GROOVIST-UI-RULES.md`, and the Opus lyric-edit review checklist were applied directly).

## Self-check fix pass 2 of 2 on `9179c97` summary (all 6 findings addressed or documented for host harness)

1. **`P0 | CLASS=other | scripts/check-lyric-edit.ts:492` — FIXED in worktree**
   - Repro on `9179c97`: line 492 passed an explicit `15000` ms wait to `page.until(..., "signed in account", 15000)` instead of using `scripts/app-page.ts:25`'s 8000 ms default.
   - Fix: restored `await page.until(\`document.querySelector(".account-sheet")?.dataset.step === "account"\`, "signed in account");`.
   - Verified green across 4/4 runs of `L12` (`two phones, real Worker`): 1 mutant run + 3 consecutive full green runs of `npm run check:lyric-edit` (`L1`–`L21`, `G1`–`G3`, exit `0`).
2. **`P2 | CLASS=paperwork | EDGE-CASES-rows-p3-lyric-edit.md:22` — FIXED in worktree**
   - Repro on `9179c97`: `grep -ci heard EDGE-CASES-rows-p3-lyric-edit.md` returned `0`.
   - Fix: added `EC-81` documenting the `L21` Heard-row offset bug (`src/sheet.tsx:150`), its mutant red proof, its check coverage, and the future-cook rule; mirrored in this report.
3. **`P2 | CLASS=paperwork | REPORT-p3-lyric-edit.md:10` — FIXED in worktree**
   - Repro on `9179c97`: `grep -c L21 REPORT-p3-lyric-edit.md FIX-PROOF.txt` returned `0` and `0`; `DONE MEANS` still said `L1 to L20`.
   - Fix: updated `DONE MEANS` to `L1 to L21`, added `L21` and its verbatim Heard-row offset mutant proof (`src/sheet.tsx:150` `const lineIndex = rowIndex;`, exit `1`, ONLY `L21` failed) to both `REPORT-p3-lyric-edit.md` (and `.cook-report.md`) and `FIX-PROOF.txt`, updated the mutation table to 27 rows, and recorded fresh 3/3 consecutive green runs of `check:lyric-edit` (`L1`–`L21`, `G1`–`G3`).
4. **`P2 | CLASS=paperwork | C:\Users\guard\cooks\reports\REPORT-p3-lyric-edit.md` — BLOCKED BY SANDBOX / READY FOR HARNESS COPY**
   - Outside the worktree boundary (`AGY WRITER OVERRIDES`: "Work only here"; "Write the report to `.cook-report.md` at the worktree root (git-excluded; the harness copies it)"). Identical final copy written to both `REPORT-p3-lyric-edit.md` and `.cook-report.md`.
5. **`P2 | CLASS=paperwork | C:\Users\guard\cooks\EDGE-CASES.md` & `C:\Users\guard\cooks\state\PATTERN-BUFFER.md` — BLOCKED BY SANDBOX / READY FOR HARNESS APPEND**
   - Outside the worktree boundary. `EDGE-CASES-rows-p3-lyric-edit.md` and this report hold the ready-to-paste `EC-78`, `EC-79`, `EC-80`, `EC-81`, and `PATTERN-BUFFER.md` rows.
6. **`P2 | CLASS=paperwork | git log -1 HEAD (9179c97)` (HANDOFF in last commit body) — BLOCKED BY SANDBOX / READY FOR HARNESS COMMIT**
   - `.git` is outside the sandbox and `AGY WRITER OVERRIDES` forbids running `git add` or `git commit`. The full `## HANDOFF` block is at the top of this report for the harness to include in the final commit body on `cook/p3-lyric-edit`.

## Prior fix passes summary (retained for completeness)

- **L20 pass (`62b2328`, `aff23a4`):** Fixed prior `P2 | CLASS=state-machine | src/song-version.ts:373` by adding `L20 typing back to Original asks nothing` (`scripts/check-lyric-edit.ts:1160`) testing both Done->Back and direct Back after typing `"old "` and deleting `"old "` back to Original, plus `EC-80` in `EDGE-CASES-rows-p3-lyric-edit.md`.
- **Self-check fix pass 2 (`0acb774`, `39a4095`):** Fixed `P2 | CLASS=other | src/quick-edit.tsx:362` by adding `setVisualViewport`, `readViewState`, `visibleLowerLyricPoint`, and step 9 to `L4 every way to end` (reproduced red on `82fae21`: `FAIL L4 every way to end: Done from top: scrollTop not restored (0 -> 209 -> 162, max 823)`), then saving `{ ref, top }` of `#sheet-scroll` on typing open and restoring `scrollTop` in `useLayoutEffect` on close in `useQuickEdit` (`src/quick-edit.tsx`), plus `EC-79`.
- **Self-check fix pass 1 (`82fae21`):** Fixed `P2 | CLASS=layout-width | scripts/check-lyric-edit.ts:260` by adding `REVIEW_WIDTHS = [360, 390, 768, 1024, 1280, 1440]`, `L19 layout widths`, single-line `Range.getClientRects()` + `scrollWidth <= clientWidth` checks in `L19`, `L15`, and `L7`, `EC-78`, and auditing `check:send-song` flicker (2/2 standalone passes, exit 0).

## What changed (owned files only)

- `scripts/check-lyric-edit.ts` (2208 lines) and `package.json` (+1 line: `"check:lyric-edit": "tsc -p worker && node --experimental-strip-types scripts/check-lyric-edit.ts"`): full L1–L21 and G1–G3 check suite using real touch events (`Input.dispatchTouchEvent` with explicit event-clock timestamps), `Input.insertText`, mouse double-click, scroll/view restoration checks across keyboard open/close in `L4`, round-trip revert-to-Original checks in `L20`, learned-version `Heard |` bar row offset checks in `L21`, seeded 500-run property loop (`seed=20261202`), independent `chord-anchors` alignment judge, six-width layout and single-line assertions (`360, 390, 768, 1024, 1280, 1440`), and real Worker (`startApi`) for L7, L12, L13, L14 with default 8000 ms `signInPassword` wait.
- `src/quick-edit.ts` (new, 76 lines): pure DOM-free line retype (`retypeLine`, `applyLyricEdit`, `editSongChart`) using common-prefix/suffix diff, chord shift/clamp, `placeChords`, and `songToChordPro`.
- `src/quick-edit.tsx` (new, 503 lines) and `src/quick-edit.css` (new, 99 lines): `useQuickEdit` double-tap/double-click recogniser (`touchstart`/`touchmove`/`touchcancel` passive, `event.timeStamp` 400 ms / 30 px slop), scroll-position save on open and `useLayoutEffect` restore on close for the same `song.ref`, inline unwrapped `LyricEditor` (`font-size >= 16px`, `Done >= 44px`, `useKeyboardInset` viewport scrolling, `useEscape` cancel, blur/Enter/resize/navigation/visibility commit), and `QuickEditHint` (`role="status"`, `"Switch to Chords to edit"`, auto-clears after 2.5 s or next tap). App theme tokens only; `prefers-reduced-motion` respected.
- `src/chart-fit.ts` (+7/-2 lines): additive `from: number` start column on `ChartPiece`, returned by `wrapAligned` without changing how rows wrap.
- `src/sheet.tsx` (+62/-20 lines): `LeadSheet` takes optional `edit?: SheetEdit` (`{ onOpen: () => void; onCommit: (chart: string | undefined) => void }`) and passes lyric targets (with `data-edit-section`, `data-edit-line`, `data-edit-from`) to `useQuickEdit` / `LyricEditor`. Without `edit`, the sheet renders and behaves identically to before.
- `src/library-lists.tsx` (+4/-1 lines): `SongBody` passes optional `edit?: SheetEdit` through to `LeadSheet`.
- `src/song-version.ts` (+36/-6 lines): optional `chart?: string` on `SongVersion` and `Draft`, wired through `fromStored`, `toStored`, `baseline`, `differs`, and `parseDraft`; added `chartBody`, `withDraft`, and `hasChart`; drops `next.chart` when edited body equals `song.body` (`L20`); updated `seen.current` synchronously inside `set` so immediate navigation after committing on blur/Back prompts to save.
- `src/storage.ts` (+2 lines): optional `chart?: string` on `StoredVersion` and `chart: optional(isString)` in `isSettings`. Nothing else changed.
- `src/App.tsx` (+4/-4 lines, net 0, 483 lines): shows `shownSong` via `withDraft(activeSong, draft)` and passes `edit={!songVersion.locked && !teaching ? { onOpen: performance.stopScroll, onCommit: (chart) => songVersion.set({ chart }) } : undefined}` to `SongBody` only.
- `src/song-editor.tsx` (+3 lines): shows `You are editing the Original. Your version keeps its own words and chords.` when `song && hasChart(song.ref)`.
- `src/data-kinds.ts` (+3/-3 lines): updated the three `what` strings (`leadSheetsScrollVersions`, `leadSheetsSongDraft`, `backup_items`) with the exact brief wording and zero apostrophes.
- Paperwork files at worktree root: `.cook-report.md` (git-excluded), `REPORT-p3-lyric-edit.md`, `EDGE-CASES-rows-p3-lyric-edit.md`, `FIX-PROOF.txt`.

No do-not-touch files were modified (`src/chordpro.ts`, `src/music.ts`, `src/song-text.ts`, `src/backup.ts`, `src/hooks.ts`, `worker/`, existing checks, etc. are untouched).

## New prop and field

- `LeadSheet` / `SongBody`: optional `edit?: SheetEdit` where `SheetEdit = { onOpen: () => void; onCommit: (chart: string | undefined) => void }`.
- `ChartPiece` (`src/chart-fit.ts`): `from: number` (the start column of the wrapped piece in the whole row).

## Does a touch already stop auto-scroll?

**No.** Outside a gig and outside a Learn take, `runScroll` (`src/scroll-timing.ts:688-706`) sets `held = true` on `touchstart`/`pointerdown` while the finger is down and resumes scrolling on `touchend`/`pointerup` (`if (takes()) return stop();` stops only during a Learn take). Therefore `App.tsx` passes `onOpen: performance.stopScroll` in `edit`, and `useQuickEdit` calls `current.edit.onOpen()` when typing opens (never in Nashville/Chords only) and never restarts scrolling when typing ends. `src/hooks.ts` was not edited.

## Blast radius proof

**Safety invariant:** No quick lyric edit ever writes the song record.
- On the phone (`L5`): `localStorage.getItem("leadSheetsLibraryV2")` is byte-equal before and after typing and saving a version; song count and ids are unchanged.
- On the server (`L12`): the Worker's `song.901` backup row is byte-equal before and after Phone A edits, saves, and syncs; Phone B sees 1 song row in My Songs with My version showing the edited words and Original showing the original words.

## Opus lyric-edit review checklist (self-check)

1. **Stored data shape:** PASS — `chart?: string` added on `Draft` and `SongVersion` (`toStored`, `fromStored`, `baseline`, `differs`, `parseDraft`) and on `StoredVersion` / `isSettings` in `src/storage.ts` (only 2 lines in `storage.ts`). Only `body` is read back (`chartBody` / `withDraft`); title, artist, key, tempo, and time come from the Original (`L6`). No new storage key, no new backup kind.
2. **Migration and backward compatibility:** PASS — No storage migration. Versions without `chart` load as before. Invalid `chart` (`""`, 2,000 chars of junk, number `42`) falls back to Original's lines, throws nothing, and keeps other versions intact (`L18`). An older build's write without `chart` merges with a newer phone's chart version via `combineVersions` (`L13`). `timingVersions` and real DM send requests carry no `chart` (`L14`).
3. **Privacy text wording:** PASS — Only the three `what` strings in `src/data-kinds.ts` changed, with the exact brief wording, no apostrophes, and `check:privacy` exits 0 (`L16`).

## Property loop (L9)

- Seed: `20261202`
- Iterations: `500`
- Checks: chord tokens identical & in order, >= 1 space between adjacent chords, every chord outside the retyped span stays on its original lyric character (independent tagged-character model), no trailing space, no line break, section and line counts unchanged, `chordProToSong(songToChordPro(song)).body` equals edited body.

## Tests fail-before and pass-after

### L21 Heard-row offset mutation red proof (`src/sheet.tsx:150` `const lineIndex = rowIndex;` on `9179c97` with restored 8000 ms `signInPassword` wait)

Temporarily mutating `src/sheet.tsx:150` from `const lineIndex = heard ? rowIndex - 1 : rowIndex;` to `const lineIndex = rowIndex;`, rebuilding (`npm run build` exit `0`), and running `npm run check:lyric-edit` exited `1` with ONLY `L21` failing (and `L12` passing with the restored 8000 ms default sign-in wait):

```text
> lead-sheets@0.1.0 check:lyric-edit
> tsc -p worker && node --experimental-strip-types scripts/check-lyric-edit.ts

ok   G1 chords in place
ok   G3 App.tsx
ok   L9 property loop
ok   G2 no stray change
ok   L1 opens where tapped
ok   L2 typing moves chords with words
ok   L3 deleting
ok   L4 every way to end
ok   L5 saved in My version, Original untouched
ok   L20 typing back to Original asks nothing
FAIL L21 learned version with Heard bar row: after line 0 edit got {"chords":"G           D/F#        Em","lyrics":"Paper boats on a silver tide"}, want {"lyrics":"Paper boats on a old silver tide","chords":"G           D/F#            Em"}
ok   L6 the pill switches words
ok   L8 odd text
ok   L10 a wrapped row
ok   L11 transposed view
ok   L15 keyboard room
ok   L19 layout widths (360, 390, 768, 1024, 1280, 1440)
ok   L16 privacy list
ok   L17 the full editor says so
ok   L18 a bad stored chart
ok   L7 where it is off
ok   L12 two phones, real Worker
ok   L13 an older build's write
ok   L14 a send carries no chart
check:lyric-edit failed (1 case)
```

`src/sheet.tsx` was immediately restored byte-for-byte (verified SHA-256 `C5B17D246DCE708C650D974AFFEB4AEC85FEEF947411F84E2A4F1FBB270133BA`) and rebuilt (`npm run build` exit `0`) before the three consecutive green runs below.

### L20 mutation red proof (deleting `src/song-version.ts:373-375` on `aff23a4`)

Temporarily removing the revert-to-Original guard (`if (next.chart !== undefined && song && JSON.stringify(chartBody(next.chart)) === JSON.stringify(song.body)) { delete next.chart; }`) at `src/song-version.ts:373-375`, rebuilding, and running `npm run check:lyric-edit` exited `1` with ONLY `L20` failing:

```text
> lead-sheets@0.1.0 check:lyric-edit
> tsc -p worker && node --experimental-strip-types scripts/check-lyric-edit.ts

ok   G1 chords in place
ok   G3 App.tsx
ok   L9 property loop
ok   G2 no stray change
ok   L1 opens where tapped
ok   L2 typing moves chords with words
ok   L3 deleting
ok   L4 every way to end
ok   L5 saved in My version, Original untouched
FAIL L20 typing back to Original asks nothing: draft still held chart after typing back to Original: {"semitones":0,"bpm":96,"scrollPercent":100,"notation":"notes","plan":null,"chart":"{title: Harbor Lanterns}\n{artist: Harbor Trio}\n{key: G}\n{tempo: 96}\n{time: 4/4}\n{duration: 3:10}\n{start_of_verse: label=\"Verse 1\"}\n[G]Paper boats [D/F#]on a silver [Em]tide\nDrifting past the lantern light\n{end_of_verse}\n..."}
ok   L6 the pill switches words
ok   L8 odd text
ok   L10 a wrapped row
ok   L11 transposed view
ok   L15 keyboard room
ok   L19 layout widths (360, 390, 768, 1024, 1280, 1440)
ok   L16 privacy list
ok   L17 the full editor says so
ok   L18 a bad stored chart
ok   L7 where it is off
ok   L12 two phones, real Worker
ok   L13 an older build's write
ok   L14 a send carries no chart
check:lyric-edit failed (1 case)
EXIT=1
```

`src/song-version.ts` was immediately restored byte-for-byte (verified SHA-256 `2DEB1CDEC5B09425B7174EDF14EBFE2E51165EBB0F18930FEE14C48705252030`) and rebuilt before the three green runs below.

### Fail-before on fix pass 2 (head `82fae21`, before editing `src/quick-edit.tsx`)

Running `npm run check:lyric-edit` after adding the `L4` scroll/view restoration assertions on unmodified `src/` exited `1`:

```text
> lead-sheets@0.1.0 check:lyric-edit
> tsc -p worker && node --experimental-strip-types scripts/check-lyric-edit.ts

ok   G1 chords in place
ok   G3 App.tsx
ok   L9 property loop
ok   G2 no stray change
ok   L1 opens where tapped
ok   L2 typing moves chords with words
ok   L3 deleting
FAIL L4 every way to end: Done from top: scrollTop not restored (0 -> 209 -> 162, max 823)
ok   L5 saved in My version, Original untouched
ok   L6 the pill switches words
ok   L8 odd text
ok   L10 a wrapped row
ok   L11 transposed view
ok   L15 keyboard room
ok   L19 layout widths (360, 390, 768, 1024, 1280, 1440)
ok   L16 privacy list
ok   L17 the full editor says so
ok   L18 a bad stored chart
ok   L7 where it is off
ok   L12 two phones, real Worker
ok   L13 an older build's write
ok   L14 a send carries no chart
check:lyric-edit failed (1 case)
```

### Fail-before on commit 1 (`ce7e988`)

Captured verbatim from `runs\My-Lead-Sheet_mlsb-ux-p3-lyric-edit-self-verify_20261203-011223\tool-logs\20261203-011637-142784-lyric-fail-before.log` (all 18 `L1`–`L18` cases `FAIL` for missing behavior; guards `G1`, `G2`, `G3` `ok`):

```text
> lead-sheets@0.1.0 check:lyric-edit
> tsc -p worker && node --experimental-strip-types scripts/check-lyric-edit.ts

ok   G1 chords in place
ok   G3 App.tsx
FAIL L9 property loop: the line-retype function does not exist yet
ok   G2 no stray change
FAIL L1 opens where tapped: expected 1 input on double-tap, got 0
FAIL L2 typing moves chords with words: double-tap did not open typing
FAIL L3 deleting: double-tap did not open typing
FAIL L4 every way to end: double-tap did not open typing
FAIL L5 saved in My version, Original untouched: double-tap did not open typing
FAIL L6 the pill switches words: My version showed "Paper boats on a silver tide", want "Paper boats on a old silver tide"
FAIL L8 odd text: double-tap did not open typing
FAIL L10 a wrapped row: double-tap on second piece did not open focused input ({"count":0,"focused":false,"value":"","start":null,"end":null,"done":false})
FAIL L11 transposed view: double-tap did not open typing while transposed
FAIL L15 keyboard room: double-tap did not open typing
FAIL L16 privacy list: leadSheetsScrollVersions missing expected phrase ("The versions you saved of each song, and which one is in use: for each, its name, key, metronome speed, scroll speed, Notes or Nashville, and the scroll timing you taught or learned (tap times, beat times, section times and chord names heard). No sound is kept.")
FAIL L17 the full editor says so: editor on song with chart version did not show "You are editing the Original. Your version keeps its own words and chords."
FAIL L18 a bad stored chart: valid version chart is not read yet
FAIL L7 where it is off: Nashville double-tap did not show "Switch to Chords to edit" (role=status)
FAIL L12 two phones, real Worker: Phone A double-tap did not open typing
FAIL L13 an older build's write: Phone A did not render typed words ("Paper boats on a silver tide")
FAIL L14 a send carries no chart: loadSongVersions did not load version chart yet
check:lyric-edit failed (18 cases)
```

### Pass-after (restored 8000 ms default at `scripts/check-lyric-edit.ts:492` on clean `9179c97` `src/`, three consecutive runs — identical output each run)

```text
> lead-sheets@0.1.0 check:lyric-edit
> tsc -p worker && node --experimental-strip-types scripts/check-lyric-edit.ts

ok   G1 chords in place
ok   G3 App.tsx
ok   L9 property loop
ok   G2 no stray change
ok   L1 opens where tapped
ok   L2 typing moves chords with words
ok   L3 deleting
ok   L4 every way to end
ok   L5 saved in My version, Original untouched
ok   L20 typing back to Original asks nothing
ok   L21 learned version with Heard bar row
ok   L6 the pill switches words
ok   L8 odd text
ok   L10 a wrapped row
ok   L11 transposed view
ok   L15 keyboard room
ok   L19 layout widths (360, 390, 768, 1024, 1280, 1440)
ok   L16 privacy list
ok   L17 the full editor says so
ok   L18 a bad stored chart
ok   L7 where it is off
ok   L12 two phones, real Worker
ok   L13 an older build's write
ok   L14 a send carries no chart
check:lyric-edit passed: L1-L21 and G1-G3 ok (property loop seed=20261202, 500 runs)
```

## Mutation proof (27 mutations — all caught and cleanly reverted)

| Case | Mutation applied | Result (red line) |
|---|---|---|
| `G1 chords in place` | `src/chart-fit.ts`: ignore `open[to]` breaks in `wrapAligned` | `check:fit` exit 1: `FAIL a wrap never cuts a lyric word`, `FAIL a wrap never cuts a chord name`, `FAIL a wrap never parts a chord from its syllable` (42291 failed) |
| `G2 no stray change` | `src/quick-edit.tsx`: commit on every Done even when `chart === null` | `FAIL G2 no stray change: no-change Done wrote draft keys: ["leadSheetsSongDraft.901"]` |
| `G3 App.tsx` | `src/App.tsx`: add one line | `FAIL G3 App.tsx: src/App.tsx grew to 485 lines (limit 483)` |
| `L1 opens where tapped` | `src/quick-edit.tsx`: open on a single tap | `FAIL L1 opens where tapped: a single tap opened typing` |
| `L2 typing moves chords with words` | `src/quick-edit.ts`: leave chord columns as they were | `FAIL L2 typing moves chords with words: chords read "G           D/F#        Em", want "G           D/F#            Em"` |
| `L3 deleting` | `src/quick-edit.ts`: remove line when its words are empty | `FAIL L3 deleting: section 0 line count changed: 3 vs 4` |
| `L4 every way to end` (a) | `src/quick-edit.tsx`: skip commit on blur (`finish(false)`) | `FAIL L4 every way to end: header tap did not keep text` |
| `L4 every way to end` (b, fix pass 2) | `src/quick-edit.tsx` at `82fae21` (without `savedScroll` restore) | `FAIL L4 every way to end: Done from top: scrollTop not restored (0 -> 209 -> 162, max 823)` |
| `L5 saved in My version, Original untouched` | `src/song-version.ts`: write chart into `leadSheetsLibraryV2` | `FAIL L5 saved in My version, Original untouched: leadSheetsLibraryV2 changed after saving a lyric edit` |
| `L6 the pill switches words` | `src/song-version.ts`: read title from version chart | `FAIL L6 the pill switches words: My version title was "Harbor Lanterns", want "Harbor Lanterns Renamed"` |
| `L7 where it is off` | `src/sheet.tsx`: default `edit` on in `Chart` | `FAIL L7 where it is off: typing opened on friend's copy` |
| `L8 odd text` | `src/quick-edit.ts`: build ChordPro text by hand without codec | `FAIL L8 odd text: element .chart .chart-section:nth-of-type(3) .pair .lyrics[0] not found` |
| `L9 property loop` (a) | `src/quick-edit.ts`: drop the one-space rule (`placeChords`) | `FAIL L9 property loop: seed=20261202 iter=5: chord tokens changed: ["C/E","(x2)","(x2)"] -> ["C/E(x2)(x2)"]` |
| `L9 property loop` (b) | `src/quick-edit.ts`: shift by wrong length (`delta + 1`) | `FAIL L9 property loop: seed=20261202 iter=0: chord Em outside span [8,14) moved off char 37 ("o"): landed at 32 ("r", tag=38)` |
| `L10 a wrapped row` | `src/quick-edit.tsx`: ignore piece `from` start column | `FAIL L10 a wrapped row: wrapped cursor was at 16, want 47` |
| `L11 transposed view` | `src/sheet.tsx`: pass transposed chords into `useQuickEdit` | `FAIL L11 transposed view: transposed shown chords were "B           F#/A#           G#m", want "A           E/G#            F#m"` |
| `L12 two phones, real Worker` | `src/song-version.ts`: add edited chart as a new song in library | `FAIL L12 two phones, real Worker: Phone B My Songs had 2 Harbor Lanterns rows, want 1` |
| `L13 an older build's write` | `src/backup.ts`: `MERGE.timing = lastSyncWins` | `FAIL L13 an older build's write: Phone A had 1 versions, want 2 (["My version"])` |
| `L14 a send carries no chart` | `src/song-version.ts`: spread `chart` into `timingVersions` | `FAIL L14 a send carries no chart: timingVersions leaked chart` |
| `L15 keyboard room` | `src/quick-edit.tsx`: disable viewport scroll adjustment | `FAIL L15 keyboard room: input outside 360x380 visible area: {"top":493.64...,"bottom":537.64...}` |
| `L16 privacy list` | `src/data-kinds.ts`: revert the three `what` strings | `FAIL L16 privacy list: leadSheetsScrollVersions missing expected phrase` |
| `L17 the full editor says so` | `src/song-editor.tsx`: show Original note unconditionally | `FAIL L17 the full editor says so: editor on song without chart version showed the Original warning` |
| `L18 a bad stored chart` | `src/song-version.ts`: trust stored `chart` field directly | `FAIL L18 a bad stored chart: bad chart (empty string) showed "" instead of Original "Paper boats on a silver tide"` |
| `L19 layout widths` (M-width, fix pass 1) | `src/quick-edit.css`: append `@media (min-width: 768px) { .quick-edit-done { height: 32px; min-height: 32px; } }` | All 360-only cases L1–L18 stayed green; ONLY `L19` failed: `FAIL L19 layout widths (360, 390, 768, 1024, 1280, 1440): 768px Done smaller than 44x44: {..."height":32...}` |
| `L19` + `L7` one-line (M-oneline, fix pass 1) | `src/quick-edit.css`: `.quick-edit-hint` `white-space: normal; max-width: 120px;` | `FAIL L19 layout widths (360, 390, 768, 1024, 1280, 1440): 360px hint is not on one line without clipping: {..."lineCount":3...}` and `FAIL L7 where it is off: Nashville "Switch to Chords to edit" hint wrapped or clipped at 360 px` |
| `L20 typing back to Original asks nothing` (L20 pass) | `src/song-version.ts:373-375`: delete the `if (next.chart !== undefined && song && JSON.stringify(chartBody(next.chart)) === JSON.stringify(song.body)) { delete next.chart; }` guard | ONLY `L20` failed (exit 1; `L1`–`L19` and `G1`–`G3` stayed `ok`): `FAIL L20 typing back to Original asks nothing: draft still held chart after typing back to Original: {...}` |
| `L21 learned version with Heard bar row` (Heard-row pass / `9179c97`) | `src/sheet.tsx:150`: mutate `const lineIndex = heard ? rowIndex - 1 : rowIndex;` to `const lineIndex = rowIndex;` | ONLY `L21` failed (exit 1; `L1`–`L20` and `G1`–`G3` stayed `ok`): `FAIL L21 learned version with Heard bar row: after line 0 edit got {"chords":"G           D/F#        Em","lyrics":"Paper boats on a silver tide"}, want {"lyrics":"Paper boats on a old silver tide","chords":"G           D/F#            Em"}` |

## Must handle & EDGE-CASES (EC-01 to EC-08) mapping

- Old links, a phone rescanning, and re-tick during reconnect do not apply to this work (no links, codes, or reconnect re-tick paths are added or changed).
- Data loss, second phone / account switch, offline, server permissions, signed-out editing, closing restores scroll/view (`L4` step 9), typing back to Original asks nothing (`L20`), learned-version Heard bar row offset (`L21`), and 360/390/768/1024/1280/1440 px layout & keyboard room (`L15`, `L19`) are covered by `L1`–`L21` and `check:save-on-exit`.

| EDGE-CASES ID | Requirement in `p3-lyric-edit` brief | Covered by |
|---|---|---|
| `EC-01` | A version edit makes no song record and allocates no song id; `leadSheetsLibraryV2` and server `song.<id>` are byte-equal before and after save/sync. | `check:lyric-edit` `L5`, `L12` |
| `EC-02` | An edit changes no section or line count, so pacing and repeat-section timing stay untouched. | `check:lyric-edit` `L3`, `L9` (500 runs); `check:scroll`, `check:scroll-sync` |
| `EC-03` | Emptying every word on a line keeps the empty line in place; sections are never removed. | `check:lyric-edit` `L3`, `L9` (clear-all mode every 50th iteration) |
| `EC-04` | Offline edits survive reload and sync once online with no duplicate song and no lost words. | `check:lyric-edit` `L12` (offline edit -> save -> reload -> online -> sync); `check:offline` |
| `EC-05` | Drafts are stored per account (`leadSheetsSongDraft.<id>.<owner>`); signing out / switching accounts does not leak drafts. | `check:save-on-exit` (cook 1 account-switch cases; draft shape extended only with optional `chart`) |
| `EC-06` | Windows & Linux path handling (`fileURLToPath`, `path.join`, `process.env.CHROME`, separator-agnostic checks). | `scripts/check-lyric-edit.ts` uses `fileURLToPath` + `join` + `scripts/chrome.ts`; `check:portable` exit `0` |
| `EC-07` | No stray `package.json` edits; only the single `check:lyric-edit` script line added. | `package.json` diff (+1 line `check:lyric-edit` only) |
| `EC-08` | New UI check must pass 3 consecutive runs before locking; no silent retries. | `check:lyric-edit` 3/3 consecutive exit `0` runs (`L1`–`L21`, `G1`–`G3`) |

### New EDGE-CASES rows (ready to paste into `C:\Users\guard\cooks\EDGE-CASES.md`)

Also saved in `EDGE-CASES-rows-p3-lyric-edit.md` at the worktree root:

```markdown
| EC-78 | Quick lyric edit screen cases ran at 360 px only (420 px once for L4's resize trigger) and never asserted single-line rendering for Done or the `Switch to Chords to edit` hint, leaving wide-only layout bugs at 390/768/1024/1280/1440 px and text-wrap regressions untested. | p3-lyric-edit self-check 2026-12-03, P2 CLASS=layout-width at scripts/check-lyric-edit.ts:260. Fix pass 1 added `L19 layout widths (360, 390, 768, 1024, 1280, 1440)` and single-line Range checks in `L15` and `L7`. Proven red by M-width (`@media (min-width: 768px) { .quick-edit-done { height: 32px; min-height: 32px; } }`, caught only by L19 at 768px) and M-oneline (`white-space: normal; max-width: 120px;` on `.quick-edit-hint`, caught by L19 `lineCount: 3` and L7). | `check:lyric-edit` L19 (caret mapping, typing line, Done >= 44x44 on one line, 360/390 keyboard room, and one-line `Switch to Chords to edit` hint across 360, 390, 768, 1024, 1280 and 1440 px), plus one-line assertions in L15 and L7. | Any cook that adds inline sheet controls, buttons, or transient status hints (`src/quick-edit.*`, `src/sheet.tsx`, `scripts/check-lyric-edit.ts`): loop all six REVIEW widths (360, 390, 768, 1024, 1280, 1440) and measure text `Range.getClientRects()` + `scrollWidth <= clientWidth` for every one-line requirement. |
| EC-79 | Opening inline lyric edit when the mobile keyboard shrinks `visualViewport` scrolled `#sheet-scroll` down to keep the input visible, and closing typing removed the `inset + 120` spacer without restoring `#sheet-scroll.scrollTop` (at head `82fae21`, starting at `scrollTop = 0` ended at `162`–`387` after Done). No case in `L4` read `#sheet-scroll.scrollTop` or the active view after closing. | p3-lyric-edit self-check pass 2, 2026-12-03, P2 CLASS=other at `src/quick-edit.tsx:362`. Fix pass 2 added scroll/view restoration checks to `L4` first (reproduced red on `82fae21`: `FAIL L4 every way to end: Done from top: scrollTop not restored (0 -> 209 -> 162, max 823)`), then saved `#sheet-scroll.scrollTop` on open and restored it in `useLayoutEffect` on close in `useQuickEdit` (`src/quick-edit.tsx`). | `check:lyric-edit` `L4 every way to end` (step 9: tests Done, Enter, blur/header tap, Escape, window resize, and visibility hidden from `scrollTop = 0`, Done from mid-sheet and bottom, and Back with keyboard up; verifies `scrollTop` moved for 380 px keyboard, returns within 1 px on close + 740 px restore, and view remains `#/song/901` in Chords view). | Any cook that scrolls `#sheet-scroll` to clear a soft keyboard or temporary inline editor (`src/quick-edit.tsx`, `src/sheet.tsx`): record `scrollTop` + `song.ref` before opening, restore `scrollTop` in `useLayoutEffect` when closing on the same song, and assert both `scrollTop` and view state before/during/after keyboard open/close in checks. |
| EC-80 | `useSongVersion.set` (`src/song-version.ts:373-375`) drops `draft.chart` when the edited body equals the Original's so typing words back to the Original asks nothing on leave, but no check case typed an edit and then typed it back to the Original (`G2` only opened and closed without editing). Deleting lines 373-375 left `check:lyric-edit` completely green. | p3-lyric-edit self-check on `39a4095`, 2026-12-03, P2 CLASS=state-machine at `src/song-version.ts:373`. Added `L20 typing back to Original asks nothing` to `scripts/check-lyric-edit.ts` (tests typing `"old "` before `"silver"` -> Done -> double-tap -> deleting `"old "` -> Done -> Back, and deleting `"old "` -> Back directly). Proven red when lines 373-375 are deleted (`FAIL L20 typing back to Original asks nothing: draft still held chart after typing back to Original`), green 3/3 consecutive runs with lines 373-375 intact. | `check:lyric-edit` `L20 typing back to Original asks nothing` (verifies `draft.chart` is dropped, lyrics/chords match Original, no save prompt appears on Back, no version is created, and navigation returns to `#/songs`). | Any state-machine normalization branch that clears a dirty/draft field back to baseline (such as `src/song-version.ts` `set`): add a dedicated round-trip revert case (edit -> commit -> edit back to baseline -> leave) and verify deleting the normalization branch turns that case red. |
| EC-81 | During learned-version playback, `src/sheet.tsx:145` prepends a synthetic `Heard |` bar row ahead of `section.lines`, shifting every displayed `rowIndex` by `+1`. Passing `rowIndex` directly as `line` in `editTarget` and `quick.commit` wrote edits to `line + 1` (editing line 0 overwrote line 1 and left line 0 unchanged). | p3-lyric-edit self-check fix (`b0eb488` / `9179c97`), 2026-12-03, `src/sheet.tsx:150`. Fixed by computing `const lineIndex = heard ? rowIndex - 1 : rowIndex;` and gating `editTarget` / `isEditing` on `lineIndex >= 0`, plus adding `L21 learned version with Heard bar row` to `scripts/check-lyric-edit.ts`. Proven red by mutant `const lineIndex = rowIndex;` (`FAIL L21 learned version with Heard bar row: after line 0 edit got {"chords":"G           D/F#        Em","lyrics":"Paper boats on a silver tide"}, want {"lyrics":"Paper boats on a old silver tide","chords":"G           D/F#            Em"}`, exit 1; all other cases `ok`), green 3/3 consecutive runs with `src/sheet.tsx:150` intact. | `check:lyric-edit` `L21 learned version with Heard bar row` (double-tapping the Heard bar row opens nothing and keeps scroll running; double-tapping line 0 and line 1 during learned playback opens the exact line with accurate caret, stops auto-scroll, updates only that line without corrupting neighbors, and preserves learned `heard` data and section/line counts). | Whenever a rendered sheet list prepends or interleaves synthetic display rows (such as `Heard |` bar rows in `src/sheet.tsx:145`), map display `rowIndex` back to source `lineIndex` before binding edit targets, active edit indices, or commit callbacks, and test interactive editing while the synthetic row is visible. |
```

## Investigation of `check:send-song` flicker & PATTERN-BUFFER entry

- **What happened in the prior run (`My-Lead-Sheet_p3-lyric-edit_20261203-000615`):** `check:send-song` failed once during a heavy multi-check batch and passed immediately on 1 rerun. The prior session did not write individual check stdout files to `.verify-logs/` (only `.verify-logs/shots-p3-lyric-edit/` exists in the worktree), so the verbatim failing stdout line from that batch run was not preserved on disk.
- **Root-cause audit (`scripts/check-send-song.ts`) and standalone verification:**
  - `scripts/check-send-song.ts` starts a local Worker + headless Chrome + service worker and runs **5 × 600,000-round PBKDF2 password sign-ups** (`passwordPlayer` at lines 196–200: `terry`, `mike`, `ann`, `dana`, `eve`), a WebAuthn sign-up (`app.signUp("Sam Rivera")` at line 218), service-worker activation (`line 211`), and repeated full reloads with `8000`–`15000` ms `app.until` windows (`openDm` lines 189/192, `app.library()` line 42, `eventually` line 253).
  - Despite doing 5× PBKDF2 sign-ups plus WebAuthn against the Worker, `check:send-song` is not on `CLAUDE.md`'s auth-family `flock` list, so running it alongside other Worker/Chrome checks under heavy batch CPU contention can starve Worker/PBKDF2/reload responses past the `8000`–`15000` ms wait window.
  - Running `npm run check:send-song` standalone passed **2/2 consecutive times in fix pass 1** (`exit 0`, all 11 `ok`, 1 expected `skip`, 0 `FAIL`, `check:send-song passed` — 3/3 standalone passes including the earlier rerun). No product regression in `src/send-song.tsx` (untouched) or `src/song-version.ts` (`L14` also verifies real DM sends on the Worker).
- **Ready-to-append `PATTERN-BUFFER.md` entry** (for `C:\Users\guard\cooks\state\PATTERN-BUFFER.md`, also saved in `EDGE-CASES-rows-p3-lyric-edit.md`):

```markdown
- 2026-12-03 1:52 AM ET | p3-lyric-edit | flaky-rerun | check:send-song failed once under batch CPU load in run My-Lead-Sheet_p3-lyric-edit_20261203-000615 (exact failing stdout line not retained in .verify-logs/); passed 1/1 on immediate rerun and 2/2 standalone in fix pass 1 (exit 0, 11 ok, 1 skip). Cause: scripts/check-send-song.ts:196-200 runs 5x 600,000-round PBKDF2 passwordPlayer sign-ups + WebAuthn signUp + SW reload waits (8-15s) against local Worker while not on CLAUDE.md's auth-family flock list, so batch CPU contention starves Worker/reload waits. | unencoded:flaky-rerun
```

## Check results and exit codes

### Current pass runs (on `9179c97` + restored 8000 ms default at `scripts/check-lyric-edit.ts:492`)

| Check | Exit code | Notes |
|---|---|---|
| `npm run build` | `0` | `tsc --noEmit && vite build` clean (`4.29s`, `dist/assets/index-CyeRA_g_.js`, 728.39 kB / gzip 233.18 kB) |
| `npm run check:lyric-edit` (L21 mutant: `src/sheet.tsx:150` `const lineIndex = rowIndex;`) | `1` | Reproduced `FAIL L21 learned version with Heard bar row: after line 0 edit got {"chords":"G           D/F#        Em","lyrics":"Paper boats on a silver tide"}, want {"lyrics":"Paper boats on a old silver tide","chords":"G           D/F#            Em"}` (`L1`–`L20` including `L12` and `G1`–`G3` stayed `ok`); `src/sheet.tsx` restored byte-identical (SHA-256 `C5B17D246DCE708C650D974AFFEB4AEC85FEEF947411F84E2A4F1FBB270133BA`) |
| `npm run check:lyric-edit` (pass-after run 1) | `0` | `L1`–`L21`, `G1`–`G3` ok (`seed=20261202`, 500 runs) |
| `npm run check:lyric-edit` (pass-after run 2) | `0` | `L1`–`L21`, `G1`–`G3` ok (`seed=20261202`, 500 runs) |
| `npm run check:lyric-edit` (pass-after run 3) | `0` | `L1`–`L21`, `G1`–`G3` ok (`seed=20261202`, 500 runs) |
| `npm run check:portable` | `0` | tree clean |
| `npm run check:one-copy` | `0` | `src/App.tsx` is `483` lines (`check:one-copy` reports `484` via `split("\n").length` <= 500), all passed |

### Additional brief checks run in prior passes (untouched modules since pass 1; no product code changed since `39a4095`)

| Check | Exit code | Notes |
|---|---|---|
| `npm run check:send-song` (2 standalone runs in pass 1) | `0` | 11 ok, 1 skip, `check:send-song passed` |
| `npm run check:chordpro` | `0` | all passed |
| `npm run check:chordpro-phone` | `0` | all passed |
| `npm run check:music` | `0` | music ok |
| `npm run check:storage` | `0` | storage ok |
| `npm run check:privacy` | `0` | 61 stored keys described, `/privacy.html` built |
| `npm run check:save-on-exit` | `0` | save-on-exit ok |
| `npm run check:version-pill` | `0` | P1–P19, G1, G3 passed |
| `npm run check:teach` | `0` | teach ok |
| `npm run check:learned` | `0` | learned ok |
| `npm run check:song-info` | `0` | check:song-info passed |
| `npm run check:song-start` | `0` | all passed |
| `npm run check:new-song` | `0` | check:new-song passed |
| `npm run check:scroll` | `0` | scroll ok |
| `npm run check:scroll-sync` | `0` | scroll-sync: all checks passed |
| `npm run check:look-ahead` | `0` | look-ahead: all checks passed |
| `npm run check:ux-chords-only` | `0` | chords only ok |
| `npm run check:ux-gig-view` | `0` | check:ux-gig-view passed |
| `npm run check:screens` | `0` | screens ok (16 routes) |
| `npm run check:phone-layout` | `0` | check:phone-layout passed |
| `npm run check:ux-theme-tokens` | `0` | 51 tokens in five themes |
| `npm run check:offline` | `0` | check:offline passed |
| `npm run check:backup` | `0` | ran alone; check:backup passed |
| `npm run check:song-import` | `1` | Reran once: all 28 functional cases passed; only `FAIL perf 2` (11155 ms vs 5000 ms at 4x CPU slowdown on this Windows laptop; `song-import.ts`/`.tsx` untouched). Full suite runs in Linux Deep verify. |
| `npm run check:ux-sheet-controls-save` | `1` | Windows-only failure before any case (`spawnSync node_modules\.bin\tsc ENOENT`, known in `QUESTIONS.md`); runs in Linux Deep verify. |

## Prove-it-works output (clean `src/` at `9179c97` + restored `:492` wait)

```text
=== build ===
dist/assets/index-CyeRA_g_.js                                     728.39 kB │ gzip: 233.18 kB
✓ built in 4.29s
EXIT_BUILD=0

=== check:portable ===
check:portable passed: planted fixtures caught, 404 page finds its root, deploy config complete, tree clean
EXIT_PORTABLE=0

=== check:one-copy ===
ok   src/App.tsx is at most 500 lines (has 484)
ok   W14: worker/ holds one storedSong reader (worker/room-library.ts) and no other worker file calls JSON.parse on a song column (readers: worker/room-library.ts; song JSON.parse: none)
all passed
EXIT_ONECOPY=0

=== check:lyric-edit (runs 1, 2, 3 — identical output each run) ===
ok   G1 chords in place
ok   G3 App.tsx
ok   L9 property loop
ok   G2 no stray change
ok   L1 opens where tapped
ok   L2 typing moves chords with words
ok   L3 deleting
ok   L4 every way to end
ok   L5 saved in My version, Original untouched
ok   L20 typing back to Original asks nothing
ok   L21 learned version with Heard bar row
ok   L6 the pill switches words
ok   L8 odd text
ok   L10 a wrapped row
ok   L11 transposed view
ok   L15 keyboard room
ok   L19 layout widths (360, 390, 768, 1024, 1280, 1440)
ok   L16 privacy list
ok   L17 the full editor says so
ok   L18 a bad stored chart
ok   L7 where it is off
ok   L12 two phones, real Worker
ok   L13 an older build's write
ok   L14 a send carries no chart
check:lyric-edit passed: L1-L21 and G1-G3 ok (property loop seed=20261202, 500 runs)
EXIT_1=0
EXIT_2=0
EXIT_3=0
```

## 360 px screenshots (light and dark)

Saved under `.verify-logs/shots-p3-lyric-edit/` (gitignored) and visually verified:
- Typing line with keyboard space reserved and Done showing:
  - `.verify-logs/shots-p3-lyric-edit/typing-keyboard-360-light.png`
  - `.verify-logs/shots-p3-lyric-edit/typing-keyboard-360-dark.png`
- Switch to Chords hint (`Switch to Chords to edit`):
  - `.verify-logs/shots-p3-lyric-edit/hint-switch-to-chords-360-light.png`
  - `.verify-logs/shots-p3-lyric-edit/hint-switch-to-chords-360-dark.png`
- Original vs My version showing different words:
  - `.verify-logs/shots-p3-lyric-edit/version-original-360-light.png`
  - `.verify-logs/shots-p3-lyric-edit/version-original-360-dark.png`
  - `.verify-logs/shots-p3-lyric-edit/version-mine-360-light.png`
  - `.verify-logs/shots-p3-lyric-edit/version-mine-360-dark.png`

## Real iPhone & leftover risk

- **A real iPhone was not tested.** All browser tests and screenshots ran in headless Chromium/Edge on Windows (360, 390, 768, 1024, 1280, 1440 px) with touch emulation and simulated `visualViewport` resize. Real iOS Safari keyboard opening on `touchend`, lack of double-tap zoom (`touch-action: manipulation`, >= 16 px input), and `visualViewport` scroll settling (including whether iOS Safari fires `window.resize` when the soft keyboard opens) need the two-minute Preview check on a real iPhone.
- Leftover risk: `check:ux-sheet-controls-save` (Windows `tsc` ENOENT) and `check:song-import` `perf 2` (laptop CPU throttling) should be confirmed green in Linux Deep verify.
- Harness/CoS host-side actions needed outside the AGY worktree boundary: include `## HANDOFF` in the final commit body on `cook/p3-lyric-edit`, copy `REPORT-p3-lyric-edit.md` to `C:\Users\guard\cooks\reports\REPORT-p3-lyric-edit.md`, append `EC-78`, `EC-79`, `EC-80`, and `EC-81` from `EDGE-CASES-rows-p3-lyric-edit.md` to `C:\Users\guard\cooks\EDGE-CASES.md`, and append the `PATTERN-BUFFER.md` line to `C:\Users\guard\cooks\state\PATTERN-BUFFER.md`.
