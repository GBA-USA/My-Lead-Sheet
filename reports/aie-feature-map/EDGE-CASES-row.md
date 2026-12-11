# aie-feature-map: EDGE-CASES row, ready to paste

The PATH JAIL lets this cook write only the worktree, temp and `cooks\reports`, so it cannot append to `cooks/EDGE-CASES.md`.
The pending row files claim up to EC-134 (import-setlist, Dec 10 2026, 10:30 PM ET grep). Paste this as EC-135 or the next free id. Grep the pending row files before pasting.

| EC-135 | A TypeScript AST walker wrote `return walkComponent(...)` inside a `ts.forEachChild` callback. `forEachChild` stops at the first truthy return, so the walk ended early and quietly dropped about 60 controls from docs/FEATURE-MAP.md. The doc still generated, was deterministic and passed the route count, so no case saw it. | aie-feature-map self-check fix pass 1 (Dec 10, 2026), found while fixing the field-name nit | per-name diff of the doc before and after; `probes/cases.mjs field-names` and `count` at the fix | A `ts.forEachChild` callback returns void (a block body, no `return expr`). A generator proof compares names, not only route counts and hashes. |
