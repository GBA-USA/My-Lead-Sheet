# Proposed EDGE-CASES.md rows for live-scroll-sync

`cooks/EDGE-CASES.md` is outside this cook's files. On Dec 28 2026 EC-271 was the highest id found in this repo's reports and the sibling worktrees, so EC-272 to EC-274 looked free. Check again before pasting.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|---|---|---|---|---|
| EC-272 | Phones share a scroll's start but each plays it at its own speed. A saved timing version, a scroll percent or a metronome tempo on one phone makes it drift from the band. | live-scroll-sync: the band's step carried a rate that no phone used | `check:live-scroll-sync` `own-timing` and `speed-all` | any cook that changes scroll speed, timing versions or the band's scroll |
| EC-273 | A test gives a band song an unsaved draft. Band songs are read only and never read one, so the phone has no version of its own and the test proves nothing. | live-scroll-sync `own-timing`: Mo's pace alone was the song's own | assert the version has an effect alone before asserting it has none in the band. Seed `leadSheetsScrollVersions.<band>/<song>` | any check that sets up a player's own version of a band song |
| EC-274 | A hook reads a value that another hook fills in while it renders. A screen or a check that mounts only the first one calls an undefined function. | live-scroll-sync: `check:mirror` mounts `useBandFollow` without `useAutoScroll`, and three App cases went red | `check:mirror` App cases | any cook that shares state between hooks through a module variable in `src/hooks.ts` |
