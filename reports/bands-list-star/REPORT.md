## HANDOFF
GOAL: On the Bands list (tab and Bands sheet), mark bands the player created with a gold ★, show member + setlist counts without the "Admin · " prefix, and show the legend when at least one band is created.
DECIDED: Antigravity Gemini Helium (gemini-helium-high), small (batch bands-redesign-20261222, wave 3). Base origin/mls-int-20261113 (bacde9aa), with Waves 1-2 merged.
- Row (src/bands.tsx BandsTab and src/bands-sheet.tsx lines 218-232): band name then ★ when created is true. Second line: members, then setlists when server sent a count ("1 member · 1 setlist", "7 members · 5 setlists"). Drop "Admin · " prefix.
- Token (src/tokens.css): add --creator-star in all five themes with >= 3:1 contrast against the row (including color-blind and high-contrast themes). Star has screen-reader spoken text "a band you created".
- Legend (src/friends.css + src/bands.tsx): shown only when >= 1 listed band has created: true. No bands: keep "No bands yet. Make one, or scan a bandmate's code." and no legend. Missing created/setlists fields (older cache): render cleanly with no star, no legend, no "undefined". Loading/error/session-ended/signed-out unchanged.
- Keep "+ New band" button and sheet unchanged (Q-D).
REJECTED: renaming "+ New band" to "+ Create band"; marking non-creator admins with a star.
Ruled out: editing any API or worker file.
DONE MEANS: each evidence row passes; REPORT.md starts with this HANDOFF and ends with the EVIDENCE table.
SOURCE: fable-plan.md 5.9, 3, 4, 6, 7; Terry go t2206s9784, t2302u Dec 24 2026.
NEEDS TERRY: none.
Decisions locked (planning grill): gold ★ for creator only; keep "+ New band" wording (Q-D).
Context budget: 200K.
Changes: Bands list rows drop "Admin · ", add ★ + legend for created bands, and show setlist count; --creator-star token added across 5 themes.

## What changed in the fix round

The laptop check failed PR #302 at cffb8b0. Commit 263c8a4 adds the failing cases. Commit 15c8323 is the fix.

- Finding 1, legend words and place. The legend now reads "★ = a band you created" and sits below the last row, in the
  Bands tab and in the Bands sheet. `BandList` in `src/bands-sheet.tsx` renders the rows and then the legend, and both
  screens use it. `CreatorLegend` and `hasCreatedBand` are deleted, so a screen has no legend of its own to place.
- Finding 2, widths. S8 now measures 344, 360, 390, 768, 1024, 1280 and 1440 px in stage and day, tab and sheet. S9 is
  new and measures lists of 0, 1 and 8 bands the same way.
- Finding 3, paperwork. This file and `EDGE-CASES-row.md`.
- P3 nit, star alone on a line. The star now wraps with the last word of the name. S10 is new and covers it at 390 px.
  One case remains, see Known limit.

## Rule flips

Every flipped line below is still an exact comparison in the same case.

| Line | Before (bacde9a) | Now | Why |
|---|---|---|---|
| scripts/check-bands.ts:233 | `The Blue Notes2 members` | `The Blue Notes2 members · 0 setlists` | The brief's new second line forces it. The brief did not list this line. |
| scripts/check-bands.ts:289 | `Sam's TrioAdmin · 2 members`, `The Blue Notes2 members` | `Sam's Trio ★2 members · 0 setlists`, `The Blue Notes2 members · 0 setlists` | Star replaces the "Admin · " prefix, and counts are added |
| scripts/check-bands.ts:299 | `Sam's TrioAdmin · 2 members` | `Sam's Trio ★2 members · 0 setlists` | Same |
| scripts/check-e2e-walks.ts:466 | `${bandName}Admin · 2 members` | `${bandName} ★2 members · 1 setlist` | Same |
| scripts/check-theme-river.ts:59 | `NEW_TOKENS` without the star token | adds `--creator-star` | New token |
| scripts/check-theme-river.ts:123 | no star colour | pins `--creator-star` in the three accessibility themes | New token |
| scripts/check-theme-river.ts:631 | sample row `Admin · 3 members` | sample row `3 members · 2 setlists` | The sample matches the new row. No assert changed. |

Changed in this round, in the PR's own check:

- `LEGEND_TEXT` went from the shipped words "★ A band you created" to the plan's words "★ = a band you created".
- S8 widened from one width to seven. S6 keeps its asserts, and its mock moved into the helper `withBands`.

## Bite proof

| Run | Result | Log |
|---|---|---|
| New cases on the cffb8b0 source, before the fix | exit 1, 7 red: S2 words, S2 place in the tab, S2 place in the sheet, S8, S9 with 1 band, S9 with 8 bands, S10 | 20261225-190521-104255-red.log |
| Final check on the cffb8b0 source | exit 1, the same 7 red | 20261225-191743-104568-biteA.log |
| Old check with a mutant that moves the star 3000 px at 768 px and wider | exit 0, so the old check could not see it | 20261225-191835-104604-biteB.log |
| Final check with the same mutant | exit 1, S8 and S9 red at 768 px | 20261225-191933-104638-biteC.log |
| Final check on 15c8323 | exit 0, 16 ok, twice. A third green run came just before the commit, and only a code comment changed after it. | 20261225-192058-104709-final-bands-list-star.log, 20261225-192238-104770-final-bands-list-star.log, 20261225-191521-104525-green3.log |

The laptop check ran seven mutants on cffb8b0, and six turned the check red. Those seven were not run again on 15c8323.

## UI proof

S9 saved 84 screens: 0, 1 and 8 bands, seven widths from 344 to 1440 px, stage and day, tab and sheet. S8 and S9 assert no sideways scroll,
the star inside its row, tap boxes of at least 44 px, and the legend below the last row and clear of the next control.

The screens are in `C:\Users\guard\cooks\reports\bands-list-star\ui`. Three montages (`m-phones.png`, `m-few.png`,
`m-wide.png`) were looked at by eye. The other screens were judged by the asserts only.

Star contrast, tab / sheet: stage 9.64 / 8.48, day 5.93 / 5.43, cb-rg 6.38 / 5.71, cb-by 9.52 / 8.64,
contrast 19.56 / 19.56. The floor is 3.

## Known limit

A name that is one unbroken word and exactly fills the line still leaves its star alone on the next line. The example is
40 W's in the sheet at 390 px. The star stays inside its row. Reserving the star's width in CSS fixed that case but made
short names such as "Sam Solo" wrap (20261225-191425-104488-red-short-names.log), so that CSS was dropped.

In the sheet, a long name moves its Open button below the counts. The `flex-wrap` rule that does this is in
`src/friends.css` at the base commit, so it is not from this PR.

## Not run

- CI Deep verify on this commit. Nothing was pushed.
- check:ux-theme-sweep. The fix brief lists it as known flaky.
- `npm run verify`. The fix brief leaves it to the merge gate.

## EVIDENCE

Logs are in `C:\Users\guard\cooks\runs\My-Lead-Sheet_mlsb-ux-bands-list-star-fix_20261225-190131\tool-logs`.
All ran on 15c8323. The commit after it adds only files in `reports/bands-list-star/`.

| Objective | Proof | PASS/FAIL/UNPROVEN | Log path |
|---|---|---|---|
| creator star + legend in tab and sheet | check:bands-list-star S1, S2, S5, exit 0 | PASS | 20261225-192058-104709-final-bands-list-star.log |
| member + setlist counts & refresh | check:bands-list-star S3, S4, S6, exit 0 | PASS | 20261225-192058-104709-final-bands-list-star.log |
| 5-theme contrast, a11y, 344 px wrap | check:bands-list-star S7, S8, exit 0; check:theme-river, exit 0 | PASS | 20261225-192058-104709-final-bands-list-star.log, 20261225-192615-104962-final-theme-river.log |
| nothing else broke: build | npm run build, exit 0 | PASS | 20261225-192041-104679-build-final.log |
| nothing else broke: named checks | exit 0 for check:bands, check:e2e-walks, check:theme-river-brand, check:ux-theme-tokens, check:phone-layout | PASS | 20261225-192409-104840-final-bands.log, 20261225-192515-104918-final-e2e-walks.log, 20261225-192718-104991-final-theme-river-brand.log, 20261225-192720-105020-final-ux-theme-tokens.log, 20261225-192732-105049-final-phone-layout.log |
| nothing else broke: UI proof | check:bands-list-star S9, 84 screens | PASS | C:\Users\guard\cooks\reports\bands-list-star\ui |
| nothing else broke: check:ux-theme-sweep | not run | UNPROVEN | none |
| nothing else broke: CI Deep verify | not run on this commit | UNPROVEN | none |
