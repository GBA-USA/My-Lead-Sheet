# Proposed EDGE-CASES.md row for refactor-styles-split (A2)

The cook cannot add this. EDGE-CASES.md is in the cooks folder, outside the path jail. The CoS should paste it after the last row and give it the next free id.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | A CSS file cut at brace depth 0 but inside a selector list. The selector before the cut (`.song-list,`) becomes an empty rule and loses its declarations. A depth-only seam check passes it. | A2 brief seam 978/979 in src/styles.css: line 978 `.song-list,`, line 979 `.setlists {`. Caught before commit; the cut moved to 977/978. | A seam check that also requires each slice to end on `}` outside a comment, plus the built CSS hash equal to base. FIX-PROOF.txt has the esbuild before/after. | any split or move of CSS by line number, any later re-slicing of tokens.css, base.css, song-controls.css, lists.css, gig-live.css, sheet.css or sheet-extras.css |
