# unsaved-edit-guard DECISIONS

## 2026-11-29  -  CoS ruling on check:unsaved-edit-guard cases 5 and 6

| # | Question | Choice | Reason |
|---|---|---|---|
| 5/6 | May cases 5 and 6 (`scripts/check-unsaved-edit-guard.ts`) change the lyric line they edit? | YES, test-only. The three `.replace("Hold the line, hold the line", ...)` targets become `"Paper boats are drifting down the river"`, and each chart fill in cases 5 and 6 is followed by an assert that the Chart box holds the new words. | Case 3a rightly ends with tab B's chart stored (the chorus reads `Tab B holds the line`), so those `.replace` calls were no-ops and the cases never made a chart change. |

Rejected: reordering or isolating cases to dodge 3a's state, loosening any assertion, retries, longer timeouts, dropping a case, changing app code to make 5 and 6 pass. This is the only authorized change to the committed test. Applied in de946a3.

# song-paste-regression DECISIONS

## 2026-11-29 5:30 AM ET  -  CoS ruling on R3s

| # | Question | Choice | Reason |
|---|---|---|---|
| R3s | May R3s (`scripts/check-song-paste.ts` SCREEN_CASES[25], DataMuse B1 row) compare whole section text instead of one drawn `.pair` row per sung line? | YES, test-only. For each drawn section compare the heading exactly and `lines.join(" ")` against `said.join(" ")` (single spaces). Keep `chorded === lines.length`, the no-L.A.-heading check, the section count and the `sameMeaning(storedSong)` deepEqual. | The sheet wraps lines past its column count by design (`src/sheet.tsx` `wrapAligned`, `check:fit`), so at 360 px the 32-character B1 line draws as two rows. The stored-song deepEqual still pins it as one line. |

Rejected: shortening the B1 line or fixture (it would hide the wrap), changing sheet.tsx wrapping, weakening any other case, a second parser, touching chordpro.ts. This is the only authorized change to a committed case in this cook. The Opus judge must not treat it as a P0. Applied in b61f16c.

# p4-song-text-size DECISIONS

## 2026-11-28 5:30 PM ET  -  CoS ruling

Recorded in this file 2026-11-28 5:35 PM ET. CoS decides cook plan questions and correctives himself (standing rule). Check-integrity is preserved: no assertion is weakened, and each change matches an already-decided product rule (a size change on a song never writes the phone's base).

| # | Question | Choice | Reason |
|---|---|---|---|
| Q1 | May line 482 of `scripts/check-gig-corners.ts` be amended as proposed? | YES. Keep `sheetFont() === "20.8px"`. Replace the stored half with: the gig song's entry in `leadSheetsSongTextSize` is 3 AND `leadSheetsTextScale` is still `"1"`. | The decided rule says a song size change never writes the phone base. The old half (`leadSheetsTextScale === "3"`) asserts the retired one-value rule. |
| Q2 | May S6's `tap(editor, "Save")` become `tap(editor, "Save", true)`? | YES. | A real finger scrolls the Save control into view first. No assertion changes. |
| Q3 | May S10's message add the child's last stderr line when there is no FAIL line? | YES. Diagnostic only. | Nothing the case asserts changes. |

These three check edits are authorized for this cook. The Opus judge must not treat them as P0.

### p4-gig-corners questions in this worktree's QUESTIONS.md

PR #137 (`p4-gig-corners`) merged into `mls-int-20261113` on 2026-11-28 at 3:09 PM ET (https://github.com/GBA-USA/My-Lead-Sheet/pull/137). The p4-gig-corners questions in QUESTIONS.md are stale / answered-by-merge and are not for this cook.

The `tempoText` / UI rule 11 ownership question (exact `96 bpm` everywhere; `src/storage.ts` `tempoText` still writes `~`) is a follow-up item, not this cook. Noted on the GBA queue notes.

---

# song-text-size-persist DECISIONS

## 2026-11-29 12:15 PM ET  -  CoS ruling on QUESTIONS.md Q1 and Q2

| # | Question | Choice | Reason |
|---|---|---|---|
| Q1 | May the 7 tap-count edits in `scripts/check-song-text-size.ts` (S4, S5, S7, S11, S12, S15, S16) be made as in the Q1 diff? | YES, exactly as in the Q1 diff. Assert the unsized song opened at the base (exact px), then tap from the base to the same end size. Every later assertion unchanged. | Brief case 2 (DataMuse A30): a song with no size of its own opens at the Settings base, never at another song's size. The old tap counts started from the average of the sized songs, which is the A30 bug. |
| Q2 | May line 249 of `scripts/check-text-default.ts` F4 change as in the Q2 diff? | YES, that line only: never-sized song B opens at `DEFAULT_PX` after song A went to 24px. The other F4 lines stay. | The old line asserts the average that causes A30, so no fix can pass it and case 2 at once. |

Rejected: bringing back the average for unsized songs, loosening any assertion (every new line asserts an exact px), editing any other committed case, a new storage key. These are the only authorized changes to committed cases in this cook; the Opus judge must not treat them as P0. Applied in 2fe80d2.

# song-paste-regression DECISIONS

## 2026-11-29 5:30 AM ET  -  CoS ruling on R3s

| # | Question | Choice | Reason |
|---|---|---|---|
| R3s | May R3s (`scripts/check-song-paste.ts` SCREEN_CASES[25], DataMuse B1 row) compare whole section text instead of one drawn `.pair` row per sung line? | YES, test-only. For each drawn section compare the heading exactly and `lines.join(" ")` against `said.join(" ")` (single spaces). Keep `chorded === lines.length`, the no-L.A.-heading check, the section count and the `sameMeaning(storedSong)` deepEqual. | The sheet wraps lines past its column count by design (`src/sheet.tsx` `wrapAligned`, `check:fit`), so at 360 px the 32-character B1 line draws as two rows. The stored-song deepEqual still pins it as one line. |

Rejected: shortening the B1 line or fixture (it would hide the wrap), changing sheet.tsx wrapping, weakening any other case, a second parser, touching chordpro.ts. This is the only authorized change to a committed case in this cook. The Opus judge must not treat it as a P0. Applied in b61f16c.

# p4-song-text-size DECISIONS

## 2026-11-28 5:30 PM ET  -  CoS ruling

Recorded in this file 2026-11-28 5:35 PM ET. CoS decides cook plan questions and correctives himself (standing rule). Check-integrity is preserved: no assertion is weakened, and each change matches an already-decided product rule (a size change on a song never writes the phone's base).

| # | Question | Choice | Reason |
|---|---|---|---|
| Q1 | May line 482 of `scripts/check-gig-corners.ts` be amended as proposed? | YES. Keep `sheetFont() === "20.8px"`. Replace the stored half with: the gig song's entry in `leadSheetsSongTextSize` is 3 AND `leadSheetsTextScale` is still `"1"`. | The decided rule says a song size change never writes the phone base. The old half (`leadSheetsTextScale === "3"`) asserts the retired one-value rule. |
| Q2 | May S6's `tap(editor, "Save")` become `tap(editor, "Save", true)`? | YES. | A real finger scrolls the Save control into view first. No assertion changes. |
| Q3 | May S10's message add the child's last stderr line when there is no FAIL line? | YES. Diagnostic only. | Nothing the case asserts changes. |

These three check edits are authorized for this cook. The Opus judge must not treat them as P0.

### p4-gig-corners questions in this worktree's QUESTIONS.md

PR #137 (`p4-gig-corners`) merged into `mls-int-20261113` on 2026-11-28 at 3:09 PM ET (https://github.com/GBA-USA/My-Lead-Sheet/pull/137). The p4-gig-corners questions in QUESTIONS.md are stale / answered-by-merge and are not for this cook.

The `tempoText` / UI rule 11 ownership question (exact `96 bpm` everywhere; `src/storage.ts` `tempoText` still writes `~`) is a follow-up item, not this cook. Noted on the GBA queue notes.
