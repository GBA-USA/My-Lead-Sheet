# aie-feature-map: EDGE-CASES row, ready to paste

The PATH JAIL lets this cook write only the worktree, temp and `cooks\reports`, so it cannot append to `cooks/EDGE-CASES.md`.
The pending row files claim up to EC-134 (import-setlist, Dec 10 2026, 10:30 PM ET grep). Paste this as EC-135 or the next free id. Grep the pending row files before pasting.

| EC-135 | A TypeScript AST walker wrote `return walkComponent(...)` inside a `ts.forEachChild` callback. `forEachChild` stops at the first truthy return, so the walk ended early and quietly dropped about 60 controls from docs/FEATURE-MAP.md. The doc still generated, was deterministic and passed the route count, so no case saw it. | aie-feature-map self-check fix pass 1 (Dec 10, 2026), found while fixing the field-name nit | per-name diff of the doc before and after; `probes/cases.mjs field-names` and `count` at the fix | A `ts.forEachChild` callback returns void (a block body, no `return expr`). A generator proof compares names, not only route counts and hashes. |

EC-135 is pasted in `cooks/EDGE-CASES.md`. Paste the row below as EC-136 or the next free id. Grep the pending row files before pasting.

| EC-136 | A probe read a committed text file raw and compared it with an LF literal (`doc.startsWith("...hand.\n")`). On a Windows checkout with core.autocrlf the doc is CRLF, so `routes` failed until another case (`twice`) rewrote the doc as LF. The result depended on case order and on earlier runs, and CI on Linux never saw it. | PR #216 laptop check FAIL at 9f00a6b (Dec 10, 2026) | `probes/cases.mjs routes` first on a clean CRLF checkout; the `crlf` case runs the doc-reading cases on CRLF and LF copies | Every text read in a probe or check goes through one reader that normalises `\r\n`. Byte comparisons read Buffers on purpose. A check that reads committed text runs once on a CRLF copy. |
