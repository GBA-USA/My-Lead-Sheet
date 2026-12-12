# EDGE-CASES rows: hold-members-rows (self-check fix pass 1)

Copied from REPORT.md §Fix pass 1, so the verify carry-over can pick them up.

| Edge case | Where | Covered by |
|---|---|---|
| An admin is demoted on another phone (POST /api/bands/remove-admin) while their own band page is open on Members. Their next admin tap, a row's Make admin or Remove link or a hold-menu choice, is refused `not-admin`. The page says "Only a band admin can do that.", reads /api/bands/open again, and drops the Admin word from their row, the admin links, Band settings and the admin menu choices, with no reload. | src/band-page.tsx `failed` (OUT_OF_DATE re-read), `MemberMenu.send` (closes the menu on an OUT_OF_DATE refusal) | check:hold-members "demoted on another phone: a refused Make admin link brings the page up to date", "demoted on another phone: a refused hold-menu choice closes the menu and brings the page up to date" (two players: Terry demotes Sam through the API while Sam's page is open) |
| A member already left or was removed on another phone (or a Remove from band timed out in `read()` but landed), and Remove from band is tapped again. It is refused 404 `not-found`. The menu closes, the page says "That isn't in the band any more." and the row goes, with no reload. | src/band-page.tsx `failed`, `MemberMenu.send` | check:hold-members "a member who already left: Remove from band says so and the row goes" |
