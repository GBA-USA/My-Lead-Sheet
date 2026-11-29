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
