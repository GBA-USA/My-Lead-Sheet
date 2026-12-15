## HANDOFF
GOAL: Keyboard users stay inside the song editor while it is open and land back where they were when it closes.
DECIDED: Opus high, after a11y-tabs-main-maxlen (same file). The editor dialog (src/song-editor.tsx:583) uses the existing trapTab from src/hooks.ts:365 as version-exit.tsx:32 does; on open focus goes to the dialog itself (tabIndex -1, preventScroll) for new and existing songs, so no phone keyboard opens by itself; on close focus returns to the element focused when the editor opened if still in the page, else to the More button (.shell-header [aria-label="More"]); open focus never overrides the chart-box focus of a waiting paste (song-editor.tsx:412-417).
REJECTED: a new focus library; changing trapTab itself.
Ruled out: the ask block focus (already focuses its first button, :406-410); the Delete sheet.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: VET3 V3-19 (lane 1 R22, D30): song editor has no trapTab (/workspace/groovist-qa-2026-12-14/VET3.md), re-read at your start head.
NEEDS TERRY: none. Terry go Dec 14 2026 6:32 AM ET (pt1867u, "fix the twelve that you verified").
Context budget: 200K. One slice; if it needs more, split it.
Changes: none visible; Tab cycles inside the editor.

# song-editor-focus-trap: report

Branch `cook/song-editor-focus-trap`, start head 96f18e6 (= `origin/mls-int-20261113`). Laptop cook, Windows 11. Browser
checks ran in headless Edge (`CHROME` = msedge.exe). The box and CI use Chrome on Linux. No path shim was needed, because
every check run here builds its root with `fileURLToPath`.

## Notes
- `/pstack:poteto-mode`: the Skill tool refuses it (user-invoke-only, `disable-model-invocation`), so I worked the brief directly.
- SOURCE re-read: `/workspace/groovist-qa-2026-12-14/VET3.md` is on the Linux box, not this laptop. I confirmed the finding
  at the start head instead: `trapTab` was used in quick-edit, settings, shared-by-me and version-exit only, never in
  song-editor.tsx. The editor form had no tabIndex, no open focus and no close focus.
- The brief's line numbers have moved since it was written. Dialog: `<form ... role="dialog">`, now at src/song-editor.tsx:601-610.
  trapTab is at src/hooks.ts:384. The waiting-paste effect is now at :431-436.

## Change (src/song-editor.tsx only: the dialog element and open/close focus)
- The `<form role="dialog">` gets `ref`, `tabIndex={-1}`, `onKeyDown={trapTab}` (the hooks.ts helper, unchanged), and
  `style={{ outline: "none" }}` so no ring is drawn round the whole editor. This is the Settings panel and
  shared-by-me pattern, and it keeps "Changes: none visible".
- Opener: `useState(() => document.activeElement)`, captured once, as the editor first renders.
- One effect. On open it calls `dialogRef.focus({ preventScroll: true })`, unless `initial.waiting` (a paste the app
  could not read put the cursor in the chart box). Its cleanup on close focuses the opener if it is an element other than
  `<body>` and still connected. Otherwise it focuses `.shell-header [aria-label="More"]`.
- Why `<body>` does not count as an opener: a phone tap focuses nothing, and Edit picked from the More menu leaves no
  item behind. More is the place to land. Mutant M4 proves this guard is needed.
- Limit, as briefed: More exists only while a song is open. On My Songs with no live opener there is no More, so focus stays
  where the browser puts it. This matches the brief's DECIDED line. I did not add any other fallback.

## New check: `check:song-editor-focus` (scripts/check-song-editor-focus.ts)
Real headless browser, built app, stub `/api/me`, real CDP Tab, Shift+Tab and Escape keys.
1. **open focus**: + Add a song and Edit (More menu) open with the dialog itself focused, no input, select or textarea focused, page
   and editor scroll unchanged, and one Tab lands on the first control. A paste with an unreadable clipboard keeps the chart
   box focused, both from Paste a sheet and from the song page's Paste what you copied (the editor opens waiting).
2. **40 tabs**: new and saved song: 40 Tabs never leave the dialog and wrap from Save to the first control. Shift+Tab from the
   dialog and from the first control goes to Save, and 40 Shift+Tabs stay inside.
3. **return focus**: Cancel and Escape give focus back to + Add a song. Cancel and Save after Edit from the More menu go to More. A new
   song's Save goes to More on its page. A tap that focused nothing (`<body>` opener) leads to Cancel, then More.
4. **screens**: 360, 390, 768, 1024 and 1280 px, light (`day`) and dark (`stage`), plus reduced motion at 360. At each: opens focused, outline
   `none`, no scroll, no sideways scroll, 40 Tabs inside, Cancel goes to More, and no page errors in the whole run.

Commit order: 29450db added the check (red on old code), then 6938dea added the fix. 40d4972 updated case 3: it replaced a
reload-draft path with the phone-tap path, because My Songs has no More, and ran Prettier. The final commit holds the
lint-only source edit plus these papers.

## Bite proof per case
Red on the old editor: the final check (40d4972) against src/song-editor.tsx from 96f18e6, log `20261215-101048-566070-red-old-final.log`, `exit=1`:

| Case | Old-code FAIL reason |
|---|---|
| 1 open focus | + Add a song opens with the editor dialog focused, not button "+ Add a song" (outside the editor) |
| 2 40 tabs | a new song, forward: Tab 1 took focus to button "Import files" (outside the editor) |
| 3 return focus | Cancel gives focus back to + Add a song, not the page body |
| 4 screens | 360 px day: the editor opens with the page body focused; Tab 1 took focus to button "Settings" (outside the editor); Cancel gave focus to the page body, not More; (same at each width and theme) |

The first version of the check (29450db) was also red on the old code, 4 of 4: `20261215-092916-564686-red-old.log`.

Mutants: `reports/song-editor-focus-trap/mutate.mjs`, results in `mutate-results.txt`, log `20261215-100013-565742-final-mutate.log`.
Each mutant undoes one part of the fix, and the file is restored from memory afterwards.

| Mutant | Red cases | Result |
|---|---|---|
| M1 no `onKeyDown={trapTab}` | 2, 4 | KILLED |
| M2 no open focus | 1, 2, 4 | KILLED |
| M3 no More fallback | 3, 4 | KILLED |
| M4 `<body>` counts as an opener | 3 | KILLED |
| M5 open focus runs after a waiting paste (overrides the chart box) | 1 | KILLED |
| M6 no `outline: none` (ring round the editor) | 4 | KILLED |

## Runs (all through `q`; logs in `C:\Users\order\cooks\runs\My-Lead-Sheet_song-editor-focus-trap_20261215-092535\tool-logs\`)
Final code (the src/song-editor.tsx committed in the last commit):

| Command | Exit | Log |
|---|---|---|
| npm run build | 0 | 20261215-095642-565576-final-build.log |
| npm run check:song-editor-focus (run 1) | 0 | 20261215-095652-565614-final-focus-1.log |
| npm run check:song-editor-focus (run 2) | 0 | 20261215-095801-565656-final-focus-2.log |
| npm run check:song-editor-focus (run 3) | 0 | 20261215-095906-565700-final-focus-3.log |
| npm run check:unsaved-edit-guard | 0 | 20261215-100553-565834-final-unsaved-edit-guard.log |
| npm run check:new-song-draft | 0 | 20261215-100629-565872-final-new-song-draft.log |
| npm run check:new-song | 0 | 20261215-100713-565915-final-new-song.log |
| npm run check:song-paste | 0 | 20261215-100824-565973-final-song-paste.log |

All four RUN-LOCAL checks from briefs\song-editor-focus-trap.checks.md, plus check:song-paste (WATCH, named in the goal),
are green. I re-pinned nothing; there are no rule flips. No REPIN-NEEDED.

## Lint
package.json has no `lint` script, only `lint:report`, which always exits 0. Delta against the base:
- `src/song-editor.tsx`: ESLint at the base gives 5 errors and 3 warnings; at head it gives the same 5 errors and 3 warnings (all pre-existing).
  Prettier drift is 168 lines at the base and 168 at head (my block is written as Prettier prints it).
- `scripts/check-song-editor-focus.ts` and `reports/song-editor-focus-trap/mutate.mjs`: ESLint exit 0, `prettier --check` clean.
- `package.json`: Prettier drift goes from 422 to 428 lines. That comes from the one briefed check line, which follows the file's existing
  (non-Prettier) layout. Formatting the file is outside the brief.

## Must-handle
- Signed out: the editor needs an own song or + Add a song, and the change only adds focus. Nothing is trapped: Cancel and Escape
  still close the editor.
- A phone keyboard never opens by itself: open focus goes to the form, not a field (case 1 asserts no input, select or textarea).
- Offline, slow network, accounts: no network or storage change.

## EVIDENCE
| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| focus trapped | check:song-editor-focus "40 tabs" (case 2, plus case 4 at 5 widths, light and dark, reduced motion); red on old code; M1 killed | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_song-editor-focus-trap_20261215-092535\tool-logs\20261215-095652-565614-final-focus-1.log (and -2, -3) |
| focus returns | check:song-editor-focus "return focus" (case 3); red on old code; M3, M4 killed | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_song-editor-focus-trap_20261215-092535\tool-logs\20261215-095652-565614-final-focus-1.log (and -2, -3) |
| first focus | check:song-editor-focus "open focus" (case 1, with the waiting-paste chart box); red on old code; M2, M5 killed | PASS | C:\Users\order\cooks\runs\My-Lead-Sheet_song-editor-focus-trap_20261215-092535\tool-logs\20261215-095652-565614-final-focus-1.log (and -2, -3) |
