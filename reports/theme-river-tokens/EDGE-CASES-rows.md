# Proposed EDGE-CASES.md row for theme-river-tokens (A3)

The cook cannot add this. EDGE-CASES.md is in the cooks folder, outside the path jail. The CoS should paste it after the last row and give it the next free id.

| id | Edge case | Where it bit | Test that must exist | Trigger (when a cook must pull this row) |
|----|-----------|--------------|----------------------|----------------------------------------|
| EC-next | A check that compares a computed custom property's text with the CSS source text. Chrome keeps the token text but drops a leading zero (`rgba(225, 160, 30, 0.1)` reads `rgba(225, 160, 30, .1)`), so an exact compare goes red on an unchanged token. A "fix" that compares only hex tokens would silently skip every rgba token. | A3 check:theme-river R2 at base: 3 themes falsely FAIL on `--accent-wash`, `--border`, `--row-rule`, `--divider`, `--hover`, `--scrim`, `--shadow*` (log river-tokens-base, first run). | Normalize both sides the same way (drop the leading zero, collapse spaces, lower-case) and still compare every token. Pin the token count (51 per kept theme) so a shrunk list cannot pass. A one-time proof that the pinned list equals `git show <base>:src/tokens.css` (log base-equals-git). | any check that reads `getPropertyValue("--…")` and compares it with tokens.css text: A4 theme-river-shapes extending check:theme-river, A5, B4 |
