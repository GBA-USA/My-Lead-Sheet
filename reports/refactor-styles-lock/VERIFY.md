VERDICT: FAIL
P2 | CLASS=data-shape | scripts/styles-text.ts:33 (wrong rule pinned by scripts/check-styles-text.ts:80 S3) | hub `:root { --probe: 1; }` + `@import "./styles-slice.css";` over today's styles: stylesText() still finds the 12px `.beat-dot` and html touch-action, but esbuild drops the late import ("This rule cannot come before an @import rule", bundle 75 bytes, 0 `.beat-dot`), so the check:metronome and check:fit presence asserts stay green while no slice styles ship; a base plain read would have failed them. Fix: throw on a plain @import that follows any rule other than @charset/@layer, and make S3 expect that throw (tool-logs 171129 helper-late-import, esbuild-real-late-import)
Nits:
P3 | CLASS=other | scripts/check-metronome.ts:184 | static fail( count 76 -> 75 (pass condition says counts unchanged) because eaeda73 removed `buttonIn`, which was defined at base :184 and never called; executed output matches base line for line (readers.log:69), so not a weakened check, but the brief never asked for the change
P3 | CLASS=other | scripts/check-p5-cleanup.ts:20 | brief listed this reader; left unchanged on purpose: "src/styles.css" only feeds PLAN5_TS (`.tsx?` filter, :24) and is never read; checked and justified, but the dead list entry is still there
P3 | CLASS=other | scripts/check-edit-cleanup.ts:545 | R5 Windows spawn via npm_execpath is beyond the brief's scope (owned file); Linux call unchanged, assert unchanged, and R5 now really runs on win32
P3 | CLASS=other | scripts/check-styles-text.ts:126 | S7 direct-read regex misses a read through a variable (`const p = join(root, "src/styles.css"); readFileSync(p)`) and does not cover check-p5-cleanup.ts
P3 | CLASS=data-shape | scripts/styles-text.ts:16 | a line-start `@import "./x.css";` inside a multi-line comment is inlined (throws if missing), and a slice imported twice (diamond) is inlined twice where esbuild keeps one; both over-include, which is safe for absence asserts
P3 PRE-EXISTING | CLASS=other | scripts/check-edit-cleanup.ts:516 | `existsSync(src/styles.css) ? ... : ""` makes R2 read "" and pass vacuously if the hub is renamed or removed; kept as-is per the brief's no-strength-change rule

STATUS after fixes (this file is the self-check verdict at aaa01e2; it is kept as written above):
- P2 data-shape late @import: FIXED in 16dbd99 (fix round 1), check:styles-text S8 late.
- The laptop verify of c5db040 found an @layer statement between two imports still read; FIXED in 4b70d36, check:styles-text S8 layer between and S10 P2.
- P3 metronome 76 -> 75 and P3 check-p5-cleanup.ts:20: open on purpose, see REPORT.md "Laptop-verify fix round".
- The laptop verify of bc3e4e2 found that the string pattern excluded the letter n and read `\.` as a dot; FIXED in c75a498, check:styles-text S8 quote-n, apostrophe, charset-n, late-n, late-escape and S10 P3.
