# EDGE-CASES rows, refactor-styles-lock (for the CoS to copy into cooks\EDGE-CASES.md; the PATH JAIL blocks writing there)

| Case | Where | Expected | Held by |
|---|---|---|---|
| A styles hub has a rule before an `@import` | scripts/styles-text.ts | throws and names the slice; esbuild drops that slice, so it must not read as shipped | check:styles-text S8 late x2, S8 bundler |
| `@charset`, a comment and an `@layer a, b;` statement come before an `@import` | scripts/styles-text.ts | the slice is inlined; esbuild keeps it | check:styles-text S8 head, S8 bundler |
| An `@import` line sits inside a multi-line comment | scripts/styles-text.ts | left as text; no read of the named file | check:styles-text S8 comment |
