# check-edit-cleanup-cr: EDGE-CASES row, ready to paste

On Dec 12 2026 the highest id in cooks/EDGE-CASES.md was EC-142, and pending row files under cooks/reports and
reports/*/ claimed ids up to EC-150. Paste this row as EC-151, or as the next free id. Grep cooks/EDGE-CASES.md,
cooks/reports/*/ and every reports/*/EDGE-CASES-row.md again first.

| ID | Edge case | Where found | Test | Who must check |
|----|-----------|-------------|------|----------------|
| EC-151 | A check that measures source lines with `text.split("\n")` keeps the `\r` of a CRLF checkout (Windows, core.autocrlf=true) on every line, so a line-length cap reads one character long. src/App.tsx:284 is exactly 372 characters, the R3 cap, and read as 373 on the laptop. Strip one trailing `\r` before taking a length. Line counts need no change, because the split points are the same. | check-edit-cleanup-cr cook, Dec 12 2026 (scripts/check-edit-cleanup.ts R3 "R3 App.tsx room" and the captured block; Dec 11 VETTING.md PF-4/PF-5) | check:edit-cleanup R3. With a CRLF App.tsx, a 372-character line passes and a 373- or 400-character line fails (reports/check-edit-cleanup-cr/mutate.mjs 400 373 372, MUTATION.txt) | Any cook that adds a line-length or column cap to a check: measure without the `\r`, then run it once on the Windows laptop. |
