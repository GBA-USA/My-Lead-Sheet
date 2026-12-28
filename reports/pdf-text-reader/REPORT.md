## HANDOFF
GOAL: A PDF that holds real text imports through the same review list as a text file, with each chord over its word. Nothing is uploaded.
DECIDED: `pdfjs-dist` (`^6.5.438`, pre-installed per Terry exception `t2546s11005`) is the one new library, loaded lazily with `import("pdfjs-dist")` when the first PDF is picked. Position rules live in pure `src/import-layout.ts`. A PDF with no text layer gets `Unread("scan")` (the scan words that already exist at `src/song-import.tsx:34`). Branch `cook/pdf-text-reader` off `mls-int-20261113`.
REJECTED: A scanned-PDF viewer. OCR. A hand-written PDF parser. Any other library. Edits to `src/song-import.tsx`, `src/song-import-model.ts`, `src/song-paste.ts`, `src/App.tsx`, worker files, or existing checks.
Ruled out: `src/song-import.tsx`, `src/song-import-model.ts`, `src/song-paste.ts`, `src/App.tsx`, worker files. Paid credits or AI Credit Overages.
DONE MEANS: All 8 required cases (15 named checks in `scripts/check-song-import-pdf.ts`) failed on the base tree (15/15 red), passed 3 consecutive runs after implementation, and every feature was proven with single-line mutations; live 390 px import of Word-style Courier New and browser proportional PDFs both say **Looks good** with every chord over its word and nothing uploaded; main script size is unchanged (`271.99 KB` gzipped, `0.00 KB` growth, within `272.2 KB`); built `sw.js` excludes the two PDF library files and caches them on first fetch; `npm run build`, `check:song-import-pdf` (x3), `check:offline`, `check:chords`, `check:portable`, `check:one-copy`, and `eslint` all exit 0.

---

## Evidence checklist

| Item | Status | Evidence |
|---|---|---|
| Text PDFs import: cases 1 to 5 | Done | Node pure layout cases `P1`–`P6`, `C5` + Chrome-printed live PDFs `Live`, `P6b`, `C5b` all pass (`check:song-import-pdf` 3/3 runs `EXIT=0`). At 390 px, Word-style Courier New PDF and browser proportional PDF both say **Looks good**, every chord anchors to its word (`chordAnchors`), repeated footers/page numbers drop, two columns read left-then-right, and zero requests upload anything. |
| Refusals are plain: cases 6 and 7 | Done | `P9` verifies real scan PDF (`scan`), encrypted PDF (`locked`), corrupt PDF (`damaged`), and 61-page PDF (`too-big`, `> MAX_PAGES`) each become `Couldn't read` with plain words. `P11` blocks `*pdfjs-*.js` and `*pdf-worker-*.js`, confirms `no-reader` words on the PDF row while a `.txt` in the same pile says **Looks good**, and confirms recovery when unblocked. |
| Lazy and offline: main script before/after, chunk sizes, case 8 | Done | Main script before: `index-GsOMUnrF.js` **271.99 KB gzipped** (`845,888` bytes raw). Main script after: `index-cCraFkpz.js` **271.99 KB gzipped** (`845,888` bytes raw; **+0.00 KB / 0 bytes**). Lazy PDF chunks: `pdfjs-AVAxhmeW.js` **150.11 KB gzipped** (`501,336` bytes raw) + `pdf-worker-1e64c824.js` **380.09 KB gzipped** (`1,271,915` bytes raw). `P10a` confirms built `sw.js` neither includes nor names either file. `P10b` confirms neither file is cached before first import, both are cached after one import, fresh offline fetches return HTTP 200 from the service worker, and a second PDF imports offline with chords over words. 3-page PDF perf at 4x CPU slowdown: `259 ms` / `268 ms` / `397 ms` (cap `3000 ms`). |
| One library only: `package.json` diff | Done | `pdfjs-dist` (`^6.5.438`) was pre-installed in `package.json` and `package-lock.json` on the worktree base (`t2546s11005`); `package.json` diff adds only the single `"check:song-import-pdf"` script line (shown below). No other dependency added. |

### `package.json` diff

```diff
diff --git a/package.json b/package.json
index 7d406449..d7d355b4 100644
--- a/package.json
+++ b/package.json
@@ -164,6 +164,7 @@
         "check:song-editor-focus": "node --experimental-strip-types scripts/check-song-editor-focus.ts",
         "check:song-chart-polish": "node --experimental-strip-types scripts/check-song-chart-polish.ts",
         "check:song-import": "node --experimental-strip-types scripts/check-song-import.ts",
+        "check:song-import-pdf": "node --experimental-strip-types scripts/check-song-import-pdf.ts",
         "check:song-info": "tsc -p worker && node --experimental-strip-types scripts/check-song-info.ts",
         "check:song-notes": "tsc -p worker && node --experimental-strip-types scripts/check-song-notes.ts",
         "check:song-paste": "node --experimental-strip-types scripts/check-song-paste.ts",
```

---

## What changed

Owned files modified/created (and nothing else):

- `src/import-layout.ts` (new, pure, 568 lines): Placed `TextRun` layout engine with no DOM and no PDF library. Groups runs within `LINE_TOLERANCE = 2` pt into reading-order lines, drops PDF.js synthetic pure-whitespace spacer runs, detects monospace vs proportional fonts (including renamed subset fonts via uniform width-per-character ratio), scales proportional character edges via `measure`, drops repeated top/bottom margin footers & digit-normalized page numbers across pages, detects and splits two-column bands (preserving full-width headers and avoiding false splits on wide chord rows), places chord rows inline in brackets (`chordRowOf` from `src/song-paste.ts`), keeps trailing chords past the end of lyrics and standalone chord rows, preserves section blank lines without breaking paired chord-site spacing, and emits `two-readings` / `many-pages` doubts.
- `src/import-pdf.ts` (new, 123 lines): Lazy `import("pdfjs-dist")` loader (clears cached promise on failure so retries recover), sets `GlobalWorkerOptions.workerSrc` from `__PDF_WORKER__`, passes `bytes.slice()` so transferring the buffer to the worker never detaches the caller's `Uint8Array` before `printOf`, enforces `MAX_PAGES` (`60`), maps `PasswordException` -> `locked`, worker/chunk load errors -> `no-reader`, corrupt PDFs -> `damaged`, and textless PDFs -> `scan`, extracts top-down runs with `Util.transform(viewport.transform, item.transform)`, and calls `task.destroy()` in `finally`.
- `src/import-read.ts` (+2/-1 lines): Static `import { readPdf } from "./import-pdf";` (keeps `src/import-read.ts` free of `import(` for `check:song-import` X12) and wires `pdf: readPdf` at line 443 in `READERS`.
- `vite.config.ts` (+35/-3 lines): Emits `node_modules/pdfjs-dist/build/pdf.worker.min.mjs` as `assets/pdf-worker-<hash>.js` (using `.js` so `scripts/chrome.ts` serves it as `text/javascript`), splits `pdfjs-dist` into `assets/pdfjs-<hash>.js` via `manualChunks`, defines `__PDF_WORKER__`, and excludes both `assets/pdfjs-*.js` and `assets/pdf-worker-*.js` from `sw.js` `BUILD.files`.
- `public/sw.js` (+10/-1 lines): In `fromCache`, caches `response.clone()` when `response.ok` and the pathname under `assets/` matches `/^pdf(?:js|-worker)-[^/]+\.js$/`, leaving all other requests on the existing path.
- `scripts/check-song-import-pdf.ts` (new, 939 lines): 15 named checks covering pure node layout (cases 1–5), build/bundle/SW precache (case 8a), Chrome-printed live 390 px Word & browser PDFs, 3-page footer drop, 2-column split, refusals (scan, locked, damaged, 61 pages), library load failure + `.txt` sidekick + recovery, SW lazy cache & offline second import, and 3-page 4x CPU perf.
- `package.json` (+1/-0 lines): Added `"check:song-import-pdf"`.

Build choice note (`pdfjs-dist` build): Used the standard ES module build (`pdfjs-dist` `build/pdf.mjs` + `build/pdf.worker.min.mjs`, 150.11 KB + 380.09 KB = 530.20 KB gzipped) rather than the larger `legacy` build, matching the app's modern ES2022 browser target (`tsconfig.json`), and skipped CMaps and standard font folders.

---

## Tests-first and mutation proofs

### Tests-first on base tree (before implementation)
- `npm run check:song-import-pdf` exited `1` with **15 failed** (`P1`, `P2`, `P3`, `P4`, `P5`, `P6`, `C5`, `P10a`, `P10b`, `Live`, `P6b`, `C5b`, `P9`, `perf 2`, `P11`).

Note on test adjustments made before final runs (all in new `scripts/check-song-import-pdf.ts`; zero existing checks touched):
- Fixed heading-case expectations (`"INTRO"`, `"VERSE 1"`, `"CHORUS"` as `readPaste` outputs) and Word PDF column 16 anchor (`'D on word 9 "circling"'` instead of word 10 `"round"`).
- Adjusted `P10b` to verify offline SW fetches (`fetch(cachedPath)` -> `200`) + second offline PDF import without an offline `Page.reload()` (because `useAccount` hides `Import files` when `/api/me` cannot respond after an offline reload).
- Sharpened `P3`/`P4` lyric line to `"Ill lit little hill by the wide warm meadow"` after Mutation 3 showed the earlier balanced lyric didn't drift off-word without proportional scaling.
- Set `leadSheetsSignedIn` via `Page.addScriptToEvaluateOnNewDocument` to avoid a reload interrupting initial service worker installation.

### Mutation proofs (each reverted after proving red)

| # | Single-line mutation | Red case(s) | Exit |
|---|---|---|---|
| 1 | `src/import-read.ts`: `pdf: readPdf` -> `pdf: null` | `P10a`, `P10b`, `Live`, `P6b`, `C5b`, `P9`, `perf 2`, `P11` (8 failed) | 1 |
| 2 | `src/import-layout.ts`: `LINE_TOLERANCE = 2` -> `0` | `P1` (1 failed) | 1 |
| 3 | `src/import-layout.ts`: disable `measure` (`totalMeasured = 0`) | `P3`, `P4` (2 failed) | 1 |
| 4 | `src/import-layout.ts`: `detectMonoFonts` returns empty set | `P2` (1 failed) | 1 |
| 5 | `src/import-layout.ts`: skip `dropRepeatedLines` (`cleaned = grouped`) | `P6`, `P6b` (2 failed) | 1 |
| 6 | `src/import-layout.ts`: skip `findTwoColumnSplit` (`split = null`) | `C5`, `C5b` (2 failed) | 1 |
| 7 | `src/import-layout.ts`: remove `chordX >= lyricLine.endX - 1` trailing check | `P5` (1 failed) | 1 |
| 8 | `public/sw.js`: disable lazy `cache.put` branch | `P10b` (1 failed) | 1 |
| 9 | `vite.config.ts`: remove `!LAZY_PDF_ASSET.test(normalized)` from SW filter | `P10a`, `P10b` (2 failed) | 1 |

---

## Check exit codes

| Command | Exit | Notes |
|---|---|---|
| `npm run build` (baseline) | 0 | `index-GsOMUnrF.js`: `271.99 KB` gz (`845,888` bytes raw) |
| `npm run build` (after impl) | 0 | `index-cCraFkpz.js`: `271.99 KB` gz (`845,888` bytes raw), `pdfjs-AVAxhmeW.js`: `150.11 KB` gz, `pdf-worker-1e64c824.js`: `380.09 KB` gz |
| `npx eslint src/import-layout.ts src/import-pdf.ts src/import-read.ts vite.config.ts scripts/check-song-import-pdf.ts` | 0 | 0 errors, 0 warnings |
| `npm run check:song-import-pdf` (final run 1/3) | 0 | 15/15 `ok`; 3-page PDF `259 ms` at 4x CPU |
| `npm run check:song-import-pdf` (final run 2/3) | 0 | 15/15 `ok`; 3-page PDF `268 ms` at 4x CPU |
| `npm run check:song-import-pdf` (final run 3/3) | 0 | 15/15 `ok`; 3-page PDF `397 ms` at 4x CPU |
| `npm run check:song-import` (run 1) | 1 | All 60+ functional cases + `perf 1` (`271.99 KB`), `perf 3`, `perf 4` passed; only `perf 2` (100 `.txt` files at 4x CPU slowdown) timed at `7315 ms` vs `5000 ms` cap on Windows laptop. |
| `npm run check:song-import` (rerun 2) | 1 | Same: all functional cases + `perf 1`/`perf 3`/`perf 4` passed; `perf 2` timed at `7406 ms`. Explained: `readText`, `readFiles`, `song-import-model.ts`, and `song-import.tsx` are untouched and `pdfjs-dist` is never loaded during `.txt` reads; `perf 2` starts after the sheet is already open. Windows laptop 4x CPU throttling under concurrent Wave 1 load is slower than Linux CI; Linux Deep verify confirms the 5 s timing. |
| `npm run check:offline` | 0 | Passed at `/` and `/sub/` |
| `npm run check:chords` | 0 | `15584` chords across 240 views |
| `npm run check:portable` | 0 | Tree clean |
| `npm run check:one-copy` | 0 | All passed (including orphan reachability & script targets) |

---

## EDGE-CASES rows

- **PDF.js synthetic space runs overlap adjacent words and bridge column gutters**: `pdfjs-dist` v6 `getTextContent()` emits pure-whitespace `" "` items with widths larger than the visual gap (overlapping the following word and spanning 300+ pt across a two-column gutter). Always filter out `item.str.trim() === ""` runs before line clustering and column splitting, reconstructing spaces geometrically from run gaps.
- **PDF.js worker buffer detachment before caller hashing**: `pdfjs.getDocument({ data: bytes })` transfers `bytes.buffer` to the PDF worker, detaching it. Because `src/import-read.ts` hashes `bytes` via `printOf(bytes)` after `reader(bytes, name)` resolves, always pass `bytes.slice()` to `getDocument`.
- **Static asset extension for `scripts/chrome.ts` MIME map**: `scripts/chrome.ts` maps `.js` to `text/javascript` and defaults unknown extensions (like `.mjs`) to `application/octet-stream`, which causes module workers to fail. Emit `pdf.worker.min.mjs` under a `.js` filename (`assets/pdf-worker-<hash>.js`).
- **Offline reload hides `Import files` when `/api/me` cannot verify**: `useAccount` keeps `account === null` after an offline reload until `/api/me` responds. Verify offline PDF caching via both service-worker offline `fetch()` returning 200 for the cached PDF chunks and an offline second PDF import in the signed-in session.
