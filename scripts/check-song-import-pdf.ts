import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { build as viteBuild } from "vite";
import { appPage } from "./app-page.ts";
import { chordAnchors, type Row } from "./chord-anchors.ts";
import { openSite, type Site } from "./chrome.ts";
import { settle, SETTLE_CAP_MS } from "./settle.ts";

/**
 * PDF text reader: PDFs with real text import through the same review list as text files, with each chord over its
 * word, nothing uploaded, and the PDF library lazy-loaded and cached on first use.
 *
 * Pure layout cases (1 to 5) run in node on `src/import-layout.ts` with made-up placed runs and a width table.
 * Live, refusal, load-failure, service-worker/offline and timing cases print real PDFs with headless Chrome and drive
 * the built app at 390 px. Every chart here is written for this check, with made-up words.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Types matching src/import-layout.ts and src/song-paste.ts / src/song-text.ts.

type TextRun = {
  text: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  font?: string;
  mono?: boolean;
};
type PdfPageRuns = { runs: TextRun[]; width?: number; height?: number };
type Measure = (text: string, font: string) => number;
type Extracted = { text: string; other?: string; doubts: string[]; title?: string };
type LayoutModule = { layoutPdf: (pages: PdfPageRuns[], measure?: Measure | null) => Extracted };
type PasteModule = { readPaste: (text: string) => { facts: Record<string, unknown>; chart: string } };
type TextModule = { parseSheet: (text: string) => { sections: { heading: string; lines: { chords?: string; lyrics?: string; bars?: string }[] }[]; warnings: unknown[] } };

async function load<T>(contents: string): Promise<T | null> {
  try {
    const bundle = await build({
      stdin: { contents, resolveDir: root, loader: "ts" },
      bundle: true,
      write: false,
      format: "esm",
      platform: "node",
      loader: { ".css": "empty", ".woff2": "empty", ".woff": "empty" },
      define: { "process.env.NODE_ENV": '"production"' },
      logLevel: "silent",
    });
    return await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);
  } catch {
    return null;
  }
}

const layoutMod = await load<LayoutModule>(`export * from "./src/import-layout.ts";`);
const pasteMod = await load<PasteModule>(`export { readPaste } from "./src/song-paste.ts";`);
const textMod = await load<TextModule>(`export { parseSheet } from "./src/song-text.ts";`);

const L = (): LayoutModule => {
  assert.ok(layoutMod, "src/import-layout.ts loads");
  return layoutMod;
};
const parseChart = (text: string) => {
  assert.ok(pasteMod && textMod, "paste and text modules load");
  const pasted = pasteMod.readPaste(text);
  const parsed = textMod.parseSheet(pasted.chart);
  return { pasted, parsed };
};
const rowsOfChart = (text: string): Row[] =>
  parseChart(text).parsed.sections.flatMap((section) =>
    section.lines.filter((line) => line.chords !== undefined).map((line) => ({ chords: line.chords!, lyrics: line.lyrics })),
  );
const wordsOfAnchors = (rows: Row[]) => chordAnchors(rows).map((anchor) => anchor.replace(/ at -?\d+$/, ""));

/** Deterministic proportional width table (em-like units, Arial proportions) for node layout cases. */
const PROP_WIDTHS: Record<string, number> = {
  " ": 3.3,
  i: 2.7,
  l: 2.7,
  I: 3.3,
  j: 2.7,
  t: 3.5,
  f: 3.5,
  r: 4.0,
  "1": 6.5,
  m: 10.0,
  w: 8.8,
  M: 10.0,
  W: 11.2,
  G: 9.2,
  D: 8.6,
  A: 8.0,
  C: 8.6,
  E: 7.8,
  B: 8.0,
  F: 7.3,
  "#": 6.6,
};
const propMeasure: Measure = (text) => {
  let w = 0;
  for (const ch of text) w += PROP_WIDTHS[ch] ?? (ch >= "A" && ch <= "Z" ? 7.8 : 6.1);
  return w;
};
const monoRun = (text: string, x: number, y: number, step = 7.2, font = "Courier New"): TextRun => ({
  text,
  x,
  y,
  width: text.length * step,
  height: 12,
  font,
});
const propRun = (text: string, x: number, y: number, font = "Arial"): TextRun => ({
  text,
  x,
  y,
  width: propMeasure(text, font),
  height: 12,
  font,
});

// ---------------------------------------------------------------------------------------------------------------
// Part A: Pure layout cases in Node (Cases 1 to 5).

await check("P1. runs within 2 points are one line, in reading order", () => {
  const { layoutPdf } = L();
  const page: PdfPageRuns = {
    width: 612,
    height: 792,
    runs: [
      // Shuffled order across lines and within a line; baselines at 100, 101.6, 98.8 are within 2 pt of 100.
      monoRun("pier", 260, 101.6),
      monoRun("Lanterns on the", 60, 120),
      monoRun("Bells", 60, 100),
      monoRun("by the", 150, 98.8),
      monoRun("water", 190, 120.9),
      // 3.5 pt below line 1 -> must be a separate line, not merged into line 1.
      monoRun("Separate low line", 60, 103.5),
    ],
  };
  const out = layoutPdf([page], propMeasure);
  const lines = out.text.split("\n").map((line) => line.trim().replace(/\s+/g, " ")).filter(Boolean);
  assert.deepEqual(lines, ["Bells by the pier", "Separate low line", "Lanterns on the water"], `reading order (${js(lines)})`);
});

await check("P2. monospace chart: every chord is over the letter and word it was set over (named and renamed font)", () => {
  const { layoutPdf } = L();
  const step = 7.2;
  for (const font of ["Courier New", "g_d0_f1"]) {
    const page: PdfPageRuns = {
      width: 612,
      height: 792,
      runs: [
        monoRun("Harbor Bells Chords", 50, 40, step, font),
        monoRun("[Verse 1]", 50, 70, step, font),
        monoRun("D            G", 50, 86, step, font),
        monoRun("Bells are ringing on the water", 50, 100, step, font),
        monoRun("A               D", 50, 118, step, font),
        monoRun("Gulls are circling round the pier", 50, 132, step, font),
        monoRun("[Chorus]", 50, 162, step, font),
        monoRun("G        A", 50, 178, step, font),
        monoRun("Ring out over", 50, 192, step, font),
        monoRun("D          G", 50, 210, step, font),
        monoRun("Ring along home", 50, 224, step, font),
      ],
    };
    const out = layoutPdf([page], propMeasure);
    assert.deepEqual(out.doubts, [], `${font}: no doubts (${js(out.doubts)})`);
    assert.equal(out.other, undefined, `${font}: single reading`);
    const expected: Row[] = [
      { chords: "D            G", lyrics: "Bells are ringing on the water" },
      { chords: "A               D", lyrics: "Gulls are circling round the pier" },
      { chords: "G        A", lyrics: "Ring out over" },
      { chords: "D          G", lyrics: "Ring along home" },
    ];
    assert.deepEqual(chordAnchors(rowsOfChart(out.text)), chordAnchors(expected), `${font}: exact letter anchors (${js(out.text)})`);
  }
});

await check("P3. proportional chord-site layout: every chord box sits over the word it was set over", () => {
  const { layoutPdf } = L();
  const lyric1 = "Ill lit little hill by the wide warm meadow";
  const lyric2 = "Little lily hills glimmer in the wide river";
  const x0 = 50;
  const xOf = (line: string, word: string) => x0 + propMeasure(line.slice(0, line.indexOf(word)), "Arial");
  const page: PdfPageRuns = {
    width: 612,
    height: 792,
    runs: [
      propRun("Willow Mill Chords", x0, 40),
      propRun("[Verse 1]", x0, 70),
      propRun("G", xOf(lyric1, "Ill"), 86),
      propRun("C", xOf(lyric1, "hill"), 86),
      propRun("D", xOf(lyric1, "wide"), 86),
      propRun(lyric1, x0, 100),
      propRun("Em", xOf(lyric2, "Little"), 120),
      propRun("C", xOf(lyric2, "glimmer"), 120),
      propRun("G", xOf(lyric2, "wide"), 120),
      propRun(lyric2, x0, 134),
    ],
  };
  const out = layoutPdf([page], propMeasure);
  assert.deepEqual(out.doubts, [], `no doubts for boxed chords (${js(out.doubts)})`);
  assert.deepEqual(
    wordsOfAnchors(rowsOfChart(out.text)),
    [
      'G on word 1 "Ill"',
      'C on word 4 "hill"',
      'D on word 7 "wide"',
      'Em on word 10 "Little"',
      'C on word 13 "glimmer"',
      'G on word 16 "wide"',
    ],
    `proportional chord boxes over their words (${js(out.text)})`,
  );
});

await check("P4. proportional chart padded with spaces: every chord sits over the word it was set over, and differing columns give two readings", () => {
  const { layoutPdf } = L();
  const lyric = "Ill lit little hill by the wide warm meadow";
  // Pad spaces in Arial so C visually lands over "hill" and D over "wide" (spaces are 3.3, much narrower than letters).
  const targetC = propMeasure(lyric.slice(0, lyric.indexOf("hill")), "Arial");
  const targetD = propMeasure(lyric.slice(0, lyric.indexOf("wide")), "Arial");
  const spacesToC = Math.round((targetC - propMeasure("G", "Arial")) / PROP_WIDTHS[" "]);
  const head = "G" + " ".repeat(spacesToC) + "C";
  const spacesToD = Math.round((targetD - propMeasure(head, "Arial")) / PROP_WIDTHS[" "]);
  const chordLine = head + " ".repeat(spacesToD) + "D";
  const page: PdfPageRuns = {
    width: 612,
    height: 792,
    runs: [
      propRun("Willow Mill Chords", 50, 40),
      propRun("[Verse 1]", 50, 70),
      propRun(chordLine, 50, 86),
      propRun(lyric, 50, 100),
    ],
  };
  const out = layoutPdf([page], propMeasure);
  assert.deepEqual(
    wordsOfAnchors(rowsOfChart(out.text)),
    ['G on word 1 "Ill"', 'C on word 4 "hill"', 'D on word 7 "wide"'],
    `primary reading puts every chord over its word (${js(out.text)})`,
  );
  assert.ok(out.doubts.includes("two-readings"), `two-readings doubt raised (${js(out.doubts)})`);
  assert.ok(out.other && out.other.includes(chordLine), "other reading keeps the typed columns");
});

await check("P5. a chord past the end of the words stays after them, and a chord row with no words stays a row", () => {
  const { layoutPdf } = L();
  const page: PdfPageRuns = {
    width: 612,
    height: 792,
    runs: [
      monoRun("Pier Walk Chords", 50, 40),
      monoRun("[Intro]", 50, 70),
      monoRun("G   D   Em   C", 50, 86),
      monoRun("[Verse 1]", 50, 116),
      monoRun("G", 50, 132),
      monoRun("D", 230, 132),
      monoRun("A", 270, 132),
      monoRun("Walk along the pier", 50, 146),
      monoRun("Em   C   G", 50, 178),
    ],
  };
  const out = layoutPdf([page], propMeasure);
  const { parsed } = parseChart(out.text);
  assert.equal(parsed.sections[0]?.heading, "INTRO", "Intro stays a heading");
  assert.ok(parsed.sections[0]?.lines[0]?.bars?.includes("Em"), `Intro chord row stays a row (${js(parsed.sections[0])})`);
  const verseRows = parsed.sections[1]?.lines.filter((line) => line.chords !== undefined).map((line) => ({ chords: line.chords!, lyrics: line.lyrics })) ?? [];
  assert.deepEqual(
    wordsOfAnchors(verseRows),
    ['G on word 1 "Walk"', "D after word 4", "A after word 4"],
    `trailing chords stay after the words (${js(out.text)})`,
  );
  const tailBars = parsed.sections.flatMap((section) => section.lines.flatMap((line) => (line.bars ? [line.bars] : [])));
  assert.ok(tailBars.some((bars) => bars.includes("Em") && bars.includes("G")), `trailing chord-only row stays a row (${js(tailBars)})`);
});

await check("P6. a footer or page number repeated on each page is dropped, and pages join with a blank line", () => {
  const { layoutPdf } = L();
  const pages: PdfPageRuns[] = [1, 2, 3].map((n) => ({
    width: 612,
    height: 792,
    runs: [
      monoRun(n === 1 ? "Three Pages Chords" : `[Verse ${n}]`, 50, 50),
      monoRun("G        C", 50, 80),
      monoRun(`Rowing past lantern number ${n}`, 50, 94),
      monoRun("Printed from Example Charts", 50, 740),
      monoRun(`Page ${n} of 3`, 260, 760),
    ],
  }));
  const out = layoutPdf(pages, propMeasure);
  assert.ok(!out.text.includes("Printed from Example Charts"), `footer dropped (${js(out.text)})`);
  assert.ok(!/Page \d of 3/.test(out.text), `page numbers dropped (${js(out.text)})`);
  assert.ok(out.text.includes("lantern number 1") && out.text.includes("lantern number 2") && out.text.includes("lantern number 3"), "all three pages kept");
  assert.ok(out.text.includes("\n\n"), "pages separated by a blank line");
});

await check("C5. two columns are read one after the other, and a single column with wide chord gaps is not split", () => {
  const { layoutPdf } = L();
  const twoCol: PdfPageRuns = {
    width: 612,
    height: 792,
    runs: [
      // Full-width centered title spanning across the gutter (260..340)
      propRun("Two Column Harbor Chords", 210, 40),
      // Left column (x = 40..250)
      propRun("[Verse 1]", 40, 80),
      propRun("G", 40, 96),
      propRun("C", 145, 96),
      propRun("Left shore bells ring out", 40, 110),
      propRun("D", 40, 130),
      propRun("G", 145, 130),
      propRun("Left tide rises by dawn", 40, 144),
      // Right column (x = 340..550)
      propRun("[Chorus]", 340, 80),
      propRun("Em", 340, 96),
      propRun("C", 440, 96),
      propRun("Right wind carries us home", 340, 110),
      propRun("G", 340, 130),
      propRun("D", 440, 130),
      propRun("Right light shines on the bay", 340, 144),
    ],
  };
  const out = layoutPdf([twoCol], propMeasure);
  const { parsed } = parseChart(out.text);
  assert.deepEqual(
    parsed.sections.map((section) => section.heading),
    ["VERSE 1", "CHORUS"],
    `left column then right column (${js(parsed.sections)})`,
  );
  const verseLyrics = parsed.sections[0].lines.map((line) => line.lyrics ?? "").join(" ");
  const chorusLyrics = parsed.sections[1].lines.map((line) => line.lyrics ?? "").join(" ");
  assert.ok(verseLyrics.includes("Left shore") && verseLyrics.includes("Left tide") && !verseLyrics.includes("Right"), `Verse 1 has only left column (${js(verseLyrics)})`);
  assert.ok(chorusLyrics.includes("Right wind") && chorusLyrics.includes("Right light") && !chorusLyrics.includes("Left"), `Chorus has only right column (${js(chorusLyrics)})`);

  // Single-column chart with wide chord gaps must NOT be split into columns.
  const singleCol: PdfPageRuns = {
    width: 612,
    height: 792,
    runs: [
      propRun("Wide Line Chords", 50, 40),
      propRun("[Verse 1]", 50, 70),
      propRun("G", 50, 86),
      propRun("D", 390, 86),
      propRun("Sailing all the way across the wide bay to the bright distant lighthouse", 50, 100),
      propRun("C", 50, 120),
      propRun("G", 390, 120),
      propRun("Holding steady through the long cold night until morning reaches shore", 50, 134),
    ],
  };
  const singleOut = layoutPdf([singleCol], propMeasure);
  const singleParsed = parseChart(singleOut.text).parsed;
  assert.equal(singleParsed.sections.length, 1, `single column stays one section (${js(singleOut.text)})`);
  const singleLyrics = singleParsed.sections[0].lines.map((line) => line.lyrics ?? "").join(" ");
  assert.ok(singleLyrics.includes("distant lighthouse") && singleLyrics.includes("reaches shore"), `single column lines intact (${js(singleLyrics)})`);
});

// ---------------------------------------------------------------------------------------------------------------
// Part B: Build sizes + sw.js precache list (Case 8a / Perf 1).

// Matches the baseline re-pinned in PR #332 to mls-int-20261113 at 204920d6: 272.2 KB gzipped plus the 15 KB budget = 287.2 KB cap.
const MAIN_CAP_KB = 287.2;
let pdfChunkName = "";
let pdfWorkerName = "";

await check(`P10a. built sw.js does not list the PDF library files, main script stays within ${MAIN_CAP_KB} KB, and PDF chunks are separate`, async () => {
  const out = mkdtempSync(join(tmpdir(), "check-pdf-build-"));
  try {
    await viteBuild({ root, logLevel: "silent", build: { outDir: out, emptyOutDir: true } });
    const assetsDir = join(out, "assets");
    const assets = readdirSync(assetsDir);
    const main = assets.filter((name) => /^index-.*\.js$/.test(name));
    assert.equal(main.length, 1, "one main script");
    const mainBytes = readFileSync(join(assetsDir, main[0]));
    const mainGz = gzipSync(mainBytes).length / 1000;
    console.log(`     main script ${main[0]}: ${mainGz.toFixed(2)} KB gzipped (${mainBytes.length} bytes raw)`);
    assert.ok(mainGz <= MAIN_CAP_KB, `main script ${mainGz.toFixed(2)} KB <= ${MAIN_CAP_KB} KB`);

    const pdfChunks = assets.filter((name) => /^pdfjs-.*\.js$/.test(name));
    const pdfWorkers = assets.filter((name) => /^pdf-worker-.*\.js$/.test(name));
    assert.equal(pdfChunks.length, 1, `one pdfjs chunk (found: ${pdfChunks.join(", ") || "none"})`);
    assert.equal(pdfWorkers.length, 1, `one pdf worker file (found: ${pdfWorkers.join(", ") || "none"})`);
    pdfChunkName = pdfChunks[0];
    pdfWorkerName = pdfWorkers[0];

    const chunkBytes = readFileSync(join(assetsDir, pdfChunkName));
    const workerBytes = readFileSync(join(assetsDir, pdfWorkerName));
    console.log(
      `     PDF chunks: ${pdfChunkName} ${(gzipSync(chunkBytes).length / 1000).toFixed(2)} KB gz (${chunkBytes.length} raw), ${pdfWorkerName} ${(gzipSync(workerBytes).length / 1000).toFixed(2)} KB gz (${workerBytes.length} raw)`,
    );

    const sw = readFileSync(join(out, "sw.js"), "utf8");
    const match = /const BUILD = (\{.*?\});/.exec(sw);
    assert.ok(match, "sw.js has stamped BUILD");
    const buildFiles = ((JSON.parse(match[1]) as { files?: string[] }).files ?? []).map((f) => f.replaceAll("\\", "/"));
    assert.ok(!buildFiles.some((f) => f.includes(pdfChunkName) || f.includes(pdfWorkerName)), `sw.js BUILD.files excludes PDF files`);
    assert.ok(!sw.includes(pdfChunkName) && !sw.includes(pdfWorkerName), "sw.js does not list the library's filenames");
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Part C: Headless Chrome — print real PDFs, test live 390 px import, refusals, load failure, offline SW, 4x perf.

const ACCOUNT = { userId: "u_pdf_import", handle: "pat", displayName: "Pat Bass", ways: [] };
let apiUploads = 0;
const api = createServer(async (request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  request.resume();
  if (request.method !== "GET" && path.includes("import")) apiUploads += 1;
  const reply = (status: number, body: unknown) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(js(body));
  };
  if (path === "/api/me") return reply(200, { account: ACCOUNT });
  if (path === "/api/backup") return reply(404, { error: "not-found" });
  if (path === "/api/auth/config") return reply(200, { google: false, password: true, accountRequired: false });
  reply(404, { error: "not-found" });
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddress = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddress === "object" && apiAddress ? apiAddress.port : 0}`;

const files = mkdtempSync(join(tmpdir(), "check-song-import-pdf-files-"));
const writeFile = (name: string, data: Uint8Array | string) => {
  const path = join(files, name);
  writeFileSync(path, typeof data === "string" ? data : Buffer.from(data));
  return path;
};

/** Minimal valid PDF with a Standard /Encrypt dictionary (triggers PasswordException in pdfjs-dist). */
function buildLockedPdf(): Uint8Array {
  const o = "00".repeat(32);
  const u = "11".repeat(32);
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n",
    `4 0 obj\n<< /Filter /Standard /V 1 /R 2 /O <${o}> /U <${u}> /P -4 >>\nendobj\n`,
  ];
  return assemblePdf(objects, "/Root 1 0 R /Encrypt 4 0 R /ID [<0123456789abcdef> <0123456789abcdef>]");
}

/** Minimal valid PDF with `pageCount` empty pages (instant, tiny, triggers >60 page refusal). */
function buildManyPagesPdf(pageCount: number): Uint8Array {
  const kids = Array.from({ length: pageCount }, (_, i) => `${i + 3} 0 R`).join(" ");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>\nendobj\n`,
    ...Array.from({ length: pageCount }, (_, i) => `${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n`),
  ];
  return assemblePdf(objects, "/Root 1 0 R");
}

function assemblePdf(objects: string[], trailerEntries: string): Uint8Array {
  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += obj;
  }
  const xrefAt = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) body += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} ${trailerEntries} >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, "latin1"));
}

const LIVE_CASES = {
  liveWordBrowser: "Live. at 390 px, a Word-style Courier New PDF and a browser proportional PDF each say Looks good with every chord over its word and nothing uploaded",
  liveFooter: "P6b. a Chrome-printed 3-page PDF drops its repeated footer and page numbers and keeps every page's sections",
  liveColumns: "C5b. a Chrome-printed two-column PDF reads the left column completely before the right column",
  refusals: "P9. scan, locked, damaged and >60-page PDFs are each refused with their own plain reason",
  loadFail: "P11. when the PDF library fails to load, the PDF row says so, a .txt in the same pile still reads, and a later pick works once back online",
  offlineSw: "P10b. before the first PDF import the library is not cached; after one import, a second PDF imports with the network off",
  perf3Page: "perf 2. a 3-page PDF reaches its ready row within 3 s at 4x CPU slowdown with the library loaded",
} as const;

let site: Site | null = null;
try {
  site = await openSite(root, "check-song-import-pdf", () => apiBase);
} catch (error) {
  for (const name of Object.values(LIVE_CASES)) {
    failed += 1;
    console.log(`FAIL ${name}: Chrome or build failed (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  }
}

if (site) {
  const s = site;
  try {
    // Print HTML to real PDF bytes via headless Chrome's Page.printToPDF in the current tab before opening the app.
    const printPdf = async (html: string, options: object = {}): Promise<Uint8Array> => {
      const url = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
      await s.send("Page.navigate", { url });
      await s.evaluate(`new Promise((done) => {
        const wait = () => (document.readyState === "complete" ? document.fonts.ready.then(() => requestAnimationFrame(() => requestAnimationFrame(done))) : setTimeout(wait, 20));
        wait();
      })`);
      const { data } = await s.send("Page.printToPDF", {
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter: false,
        marginTop: 0.4,
        marginBottom: 0.4,
        marginLeft: 0.4,
        marginRight: 0.4,
        ...options,
      });
      return new Uint8Array(Buffer.from(data as string, "base64"));
    };

    const WORD_CHART_HTML = `<!doctype html><html><head><style>
      @page { size: letter; margin: 0.6in; }
      body { margin: 0; font-family: "Courier New", Courier, monospace; font-size: 11pt; line-height: 1.4; }
      pre { margin: 0; font-family: "Courier New", Courier, monospace; font-size: 11pt; }
    </style></head><body><pre>Harbor Bells Chords
by The Made Up Band
Key: D
BPM 104

[Verse 1]
D            G
Bells are ringing on the water
A               D
Gulls are circling round the pier

[Chorus]
G        A
Ring out over
D          G
Ring along home</pre></body></html>`;

    const BROWSER_CHART_HTML = `<!doctype html><html><head><style>
      @page { size: letter; margin: 0.6in; }
      body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 12pt; line-height: 1.5; }
      h1 { font-size: 16pt; margin: 0 0 2pt; }
      .meta { margin: 0 0 12pt; font-size: 11pt; }
      .sec { margin-top: 14pt; font-weight: bold; }
      .line { position: relative; padding-top: 15pt; margin-bottom: 4pt; white-space: nowrap; }
      .w { position: relative; display: inline; }
      .c { position: absolute; top: -14pt; left: 0; font-weight: bold; }
    </style></head><body>
      <h1>Lantern Pier Chords</h1>
      <div class="meta">by The Made Up Band<br>Key: G<br>BPM 96</div>
      <div class="sec">[Verse 1]</div>
      <div class="line"><span class="w"><span class="c">G</span>Lanterns</span> drift along the <span class="w"><span class="c">C</span>harbor</span> <span class="w"><span class="c">D</span>wall</span></div>
      <div class="line"><span class="w"><span class="c">Em</span>Little</span> ripples <span class="w"><span class="c">C</span>glimmer</span> in the <span class="w"><span class="c">G</span>bay</span></div>
      <div class="sec">[Chorus]</div>
      <div class="line"><span class="w"><span class="c">C</span>Hold</span> the <span class="w"><span class="c">G</span>rope</span> until the <span class="w"><span class="c">D</span>morning</span></div>
    </body></html>`;

    const THREE_PAGE_HTML = `<!doctype html><html><head><style>
      @page { size: letter; margin: 0.5in; }
      body { margin: 0; font-family: "Courier New", Courier, monospace; font-size: 11pt; }
      .page { position: relative; height: 9.6in; page-break-after: always; }
      .page:last-child { page-break-after: auto; }
      pre { margin: 0; font-family: "Courier New", Courier, monospace; }
      .foot { position: absolute; bottom: 0; left: 0; right: 0; display: flex; justify-content: space-between; font-size: 9pt; }
    </style></head><body>
      <div class="page"><pre>Three Tide Song Chords
by The Made Up Band
Key: C

[Verse 1]
C         F
First tide rolling past the jetty
G            C
Foam along the wooden planks</pre><div class="foot"><span>Printed from Example Charts</span><span>Page 1 of 3</span></div></div>
      <div class="page"><pre>[Verse 2]
C          F
Second tide climbing up the stones
G             C
Rope is tight around the post</pre><div class="foot"><span>Printed from Example Charts</span><span>Page 2 of 3</span></div></div>
      <div class="page"><pre>[Chorus]
F         G
Carry the boat across the bar
C          F
Carry the lantern back to shore</pre><div class="foot"><span>Printed from Example Charts</span><span>Page 3 of 3</span></div></div>
    </body></html>`;

    const TWO_COL_HTML = `<!doctype html><html><head><style>
      @page { size: letter; margin: 0.5in; }
      body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 11pt; line-height: 1.45; }
      .head { text-align: center; margin-bottom: 16pt; }
      .cols { display: flex; gap: 60pt; }
      .col { flex: 1; }
      .sec { font-weight: bold; margin-bottom: 6pt; }
      .line { position: relative; padding-top: 14pt; margin-bottom: 4pt; }
      .w { position: relative; display: inline; }
      .c { position: absolute; top: -13pt; left: 0; font-weight: bold; }
    </style></head><body>
      <div class="head"><strong>Split Harbor Chords</strong><br>by The Made Up Band</div>
      <div class="cols">
        <div class="col">
          <div class="sec">[Verse 1]</div>
          <div class="line"><span class="w"><span class="c">G</span>Left</span> shore bells ring <span class="w"><span class="c">C</span>clear</span></div>
          <div class="line"><span class="w"><span class="c">D</span>Left</span> boats rock by <span class="w"><span class="c">G</span>dawn</span></div>
        </div>
        <div class="col">
          <div class="sec">[Chorus]</div>
          <div class="line"><span class="w"><span class="c">Em</span>Right</span> wind blows us <span class="w"><span class="c">C</span>home</span></div>
          <div class="line"><span class="w"><span class="c">G</span>Right</span> light guides our <span class="w"><span class="c">D</span>way</span></div>
        </div>
      </div>
    </body></html>`;

    const SCAN_HTML = `<!doctype html><html><head><style>@page { size: letter; margin: 0.5in; } body { margin: 0; }</style></head>
      <body><canvas id="c" width="400" height="200"></canvas><script>
        const ctx = document.getElementById("c").getContext("2d");
        ctx.fillStyle = "#222"; ctx.fillRect(10, 10, 380, 180);
        ctx.fillStyle = "#fff"; ctx.fillRect(30, 30, 120, 40);
      </script></body></html>`;

    const SECOND_OFFLINE_HTML = WORD_CHART_HTML.replace("Harbor Bells Chords", "Offline Harbor Chords").replace("Bells are ringing on the water", "Bells are ringing with no signal");

    const wordPdfPath = writeFile("word-harbor.pdf", await printPdf(WORD_CHART_HTML));
    const browserPdfPath = writeFile("browser-lantern.pdf", await printPdf(BROWSER_CHART_HTML));
    const threePagePdfPath = writeFile("three-pages.pdf", await printPdf(THREE_PAGE_HTML));
    const twoColPdfPath = writeFile("two-columns.pdf", await printPdf(TWO_COL_HTML));
    const scanPdfPath = writeFile("scan-only.pdf", await printPdf(SCAN_HTML));
    const offlinePdfPath = writeFile("offline-harbor.pdf", await printPdf(SECOND_OFFLINE_HTML));
    const lockedPdfPath = writeFile("locked.pdf", buildLockedPdf());
    const damagedPdfPath = writeFile("damaged.pdf", "%PDF-1.7\nthis is not a real pdf stream\n%%EOF\n");
    const over60PdfPath = writeFile("too-many-pages.pdf", buildManyPagesPdf(61));
    const txtPath = writeFile("plain-sidekick.txt", "Sidekick Song Chords\nby The Made Up Band\nKey: A\n\n[Verse 1]\nA        D\nPlain text reads right beside it\nE        A\nEven when the reader fails\n");

    const app = await appPage(s);
    await s.send("DOM.enable");
    await s.send("Network.enable");
    await s.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
    await s.send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)}); } catch {}` });
    await s.send("Page.navigate", { url: `${s.origin}/#/songs` });
    await app.library();

    const sheet = `document.querySelector(".song-import[role=dialog]")`;
    const button = (label: string, scope = "document") => `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(label)})`;
    const importButton = button("Import files");
    const rowsOf = () =>
      s.evaluate<{ name: string; mark: string; why: string; text: string }[]>(
        `[...document.querySelectorAll(".song-import-row")].map((row) => ({
          name: row.querySelector(".song-import-open, .song-import-name")?.textContent.trim() ?? "",
          mark: row.querySelector(".song-import-mark")?.textContent.trim() ?? "",
          why: row.querySelector(".song-import-why")?.textContent.trim() ?? "",
          text: row.textContent ?? "",
        }))`,
      );
    const closeImport = async () => {
      if (!(await s.evaluate<boolean>(`!!${sheet}`))) return;
      await s.evaluate(`${button("Close", sheet)}?.click()`);
      await sleep(150);
      await s.evaluate(`${button("Leave", sheet)}?.click()`);
      await app.until(`!${sheet}`, "sheet to close", 8000);
    };
    const openImport = async () => {
      await closeImport();
      await s.evaluate(`location.hash = "#/songs"`);
      await app.until(`!!${importButton}`, "Import files button", 10000);
      await s.evaluate(`${importButton}.click()`);
      await app.until(`!!${sheet} && !!${button("Choose files", sheet)}`, "import sheet open", 8000);
    };
    const pick = async (paths: string[]) => {
      const { result } = await s.send("Runtime.evaluate", { expression: `document.querySelector(".song-import input[type=file]")` });
      assert.ok(result.objectId, "file input exists");
      await s.send("DOM.setFileInputFiles", { files: paths, objectId: result.objectId });
    };
    const allRead = (count: number, ms = 25000) =>
      app.until(
        `document.querySelectorAll(".song-import-row").length === ${count} && ![...document.querySelectorAll(".song-import-row")].some((r) => ["waiting", "reading"].includes(r.dataset.mark))`,
        `${count} rows read`,
        ms,
      );
    const drawn = (scope: string) =>
      s.evaluate<Row[]>(`(() => {
        const chart = document.querySelector(${js(`${scope} .chart`)});
        if (!chart) return [];
        const range = (node, from, to) => { const r = document.createRange(); r.setStart(node, from); r.setEnd(node, to); return r.getBoundingClientRect(); };
        return [...chart.querySelectorAll(".pair")].map((row) => {
          const chords = row.querySelector(".chords");
          const lyrics = row.querySelector(".lyrics");
          const text = chords.textContent;
          const lyric = lyrics?.textContent ?? "";
          const left = (lyrics ?? chords).getBoundingClientRect().left;
          const sample = lyric ? { node: lyrics.firstChild, length: lyric.length } : { node: chords.firstChild, length: text.length };
          const advance = range(sample.node, 0, sample.length).width / sample.length;
          const at = [...text.matchAll(/\\S+/g)].map((chord) => Math.round((range(chords.firstChild, chord.index, chord.index + 1).left - left) / advance));
          return { chords: text, lyrics: lyrics ? lyric : undefined, at };
        });
      })()`);
    const cachedPdfFiles = () =>
      s.evaluate<string[]>(`(async () => {
        const out = [];
        for (const key of await caches.keys()) {
          if (!key.startsWith("lead-sheets ")) continue;
          const cache = await caches.open(key);
          for (const req of await cache.keys()) {
            const p = new URL(req.url).pathname;
            if (p.includes("pdfjs-") || p.includes("pdf-worker-")) out.push(p);
          }
        }
        return out.sort();
      })()`);

    // Wait for service worker control BEFORE any PDF import so we can verify lazy caching & offline import!
    await app.until(`!!navigator.serviceWorker?.controller`, "service worker in control", 15000);

    await check(LIVE_CASES.offlineSw, async () => {
      const beforeCache = await cachedPdfFiles();
      assert.deepEqual(beforeCache, [], `PDF library must not be cached before first import (saw ${js(beforeCache)})`);

      await openImport();
      await pick([wordPdfPath]);
      await allRead(1);
      const firstRows = await rowsOf();
      assert.equal(firstRows[0]?.mark, "Looks good", `first online PDF import looks good (${js(firstRows[0])})`);
      await closeImport();

      const afterCache = await cachedPdfFiles();
      assert.ok(afterCache.some((p) => p.includes("pdfjs-")) && afterCache.some((p) => p.includes("pdf-worker-")), `both PDF files cached after first import (${js(afterCache)})`);

      await s.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      try {
        assert.equal(await s.evaluate<string>(`fetch("/api/me?probe=" + Date.now(), { cache: "no-store" }).then(() => "online", () => "offline")`), "offline", "network is off");
        // Verify the service worker answers fresh fetches for both PDF library files while offline.
        for (const cachedPath of afterCache) {
          const status = await s.evaluate<number>(`fetch(${js(cachedPath)}).then((r) => r.status)`);
          assert.equal(status, 200, `service worker serves ${cachedPath} offline`);
        }
        await openImport();
        await pick([offlinePdfPath]);
        await allRead(1);
        const offlineRows = await rowsOf();
        assert.equal(offlineRows[0]?.mark, "Looks good", `second PDF imports offline (${js(offlineRows[0])})`);
        await s.evaluate(`[...document.querySelectorAll(".song-import-open")].find((b) => b.textContent.trim() === "offline-harbor.pdf").click()`);
        await app.until(`!!document.querySelector(".song-import-preview .chart .pair")`, "offline preview sheet", 8000);
        await settle(s.evaluate, ".song-import-preview .chart", { capMs: SETTLE_CAP_MS });
        const offlineAnchors = wordsOfAnchors(await drawn(".song-import-preview"));
        assert.deepEqual(
          offlineAnchors.slice(0, 2),
          ['D on word 1 "Bells"', 'G on word 3 "ringing"'],
          `offline PDF keeps chords over words (${js(offlineAnchors)})`,
        );
        await closeImport();
      } finally {
        await s.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      }
    });

    await check(LIVE_CASES.liveWordBrowser, async () => {
      apiUploads = 0;
      await openImport();
      await pick([wordPdfPath, browserPdfPath]);
      await allRead(2);
      const rows = await rowsOf();
      assert.deepEqual(
        rows.map((r) => [r.name, r.mark]),
        [
          ["word-harbor.pdf", "Looks good"],
          ["browser-lantern.pdf", "Looks good"],
        ],
        `both PDFs say Looks good (${js(rows)})`,
      );
      // Verify Word PDF chord placement in preview at 390 px.
      await s.evaluate(`[...document.querySelectorAll(".song-import-open")].find((b) => b.textContent.trim() === "word-harbor.pdf").click()`);
      await app.until(`!!document.querySelector(".song-import-preview .chart .pair")`, "word PDF preview", 8000);
      await settle(s.evaluate, ".song-import-preview .chart", { capMs: SETTLE_CAP_MS });
      assert.deepEqual(
        wordsOfAnchors(await drawn(".song-import-preview")),
        [
          'D on word 1 "Bells"',
          'G on word 3 "ringing"',
          'A on word 7 "Gulls"',
          'D on word 9 "circling"',
          'G on word 13 "Ring"',
          'A on word 15 "over"',
          'D on word 16 "Ring"',
          'G on word 18 "home"',
        ],
        "Word PDF chords over their words",
      );
      await s.evaluate(`${button("Back to the list", sheet)}.click()`);
      await app.until(`!document.querySelector(".song-import-preview")`, "back to list");

      // Verify Browser proportional PDF chord placement in preview at 390 px.
      await s.evaluate(`[...document.querySelectorAll(".song-import-open")].find((b) => b.textContent.trim() === "browser-lantern.pdf").click()`);
      await app.until(`!!document.querySelector(".song-import-preview .chart .pair")`, "browser PDF preview", 8000);
      await settle(s.evaluate, ".song-import-preview .chart", { capMs: SETTLE_CAP_MS });
      assert.deepEqual(
        wordsOfAnchors(await drawn(".song-import-preview")),
        [
          'G on word 1 "Lanterns"',
          'C on word 5 "harbor"',
          'D on word 6 "wall"',
          'Em on word 7 "Little"',
          'C on word 9 "glimmer"',
          'G on word 12 "bay"',
          'C on word 13 "Hold"',
          'G on word 15 "rope"',
          'D on word 18 "morning"',
        ],
        "Browser PDF chords over their words",
      );
      await s.evaluate(`${button("Back to the list", sheet)}.click()`);
      await app.until(`!document.querySelector(".song-import-preview")`, "back to list");
      assert.equal(apiUploads, 0, "nothing uploaded");
      await closeImport();
    });

    await check(LIVE_CASES.liveFooter, async () => {
      await openImport();
      await pick([threePagePdfPath]);
      await allRead(1);
      const rows = await rowsOf();
      assert.equal(rows[0]?.mark, "Looks good", `3-page PDF looks good (${js(rows[0])})`);
      await s.evaluate(`[...document.querySelectorAll(".song-import-open")].find((b) => b.textContent.trim() === "three-pages.pdf").click()`);
      await app.until(`document.querySelectorAll(".song-import-preview .chart-heading").length >= 3`, "all three sections shown", 8000);
      const previewText = await s.evaluate<string>(`document.querySelector(".song-import-preview .chart").textContent ?? ""`);
      assert.ok(!previewText.includes("Printed from Example Charts"), `footer dropped (${js(previewText)})`);
      assert.ok(!/Page \d of 3/.test(previewText), `page numbers dropped (${js(previewText)})`);
      assert.deepEqual(await app.texts(".song-import-preview .chart-heading"), ["VERSE 1", "VERSE 2", "CHORUS"], "all three pages' headings kept");
      await closeImport();
    });

    await check(LIVE_CASES.liveColumns, async () => {
      await openImport();
      await pick([twoColPdfPath]);
      await allRead(1);
      const rows = await rowsOf();
      assert.equal(rows[0]?.mark, "Looks good", `two-column PDF looks good (${js(rows[0])})`);
      await s.evaluate(`[...document.querySelectorAll(".song-import-open")].find((b) => b.textContent.trim() === "two-columns.pdf").click()`);
      await app.until(`document.querySelectorAll(".song-import-preview .chart-heading").length >= 2`, "both column sections shown", 8000);
      assert.deepEqual(await app.texts(".song-import-preview .chart-heading"), ["VERSE 1", "CHORUS"], "left column then right column");
      const sections = await s.evaluate<string[]>(`[...document.querySelectorAll(".song-import-preview .chart-section")].map((el) => el.textContent ?? "")`);
      assert.ok(sections[0]?.includes("Left shore") && sections[0]?.includes("Left boats") && !sections[0]?.includes("Right"), `left column intact (${js(sections[0])})`);
      assert.ok(sections[1]?.includes("Right wind") && sections[1]?.includes("Right light") && !sections[1]?.includes("Left"), `right column intact (${js(sections[1])})`);
      await closeImport();
    });

    await check(LIVE_CASES.refusals, async () => {
      await openImport();
      await pick([scanPdfPath, lockedPdfPath, damagedPdfPath, over60PdfPath]);
      await allRead(4);
      const rows = await rowsOf();
      assert.deepEqual(
        rows.map((r) => [r.name, r.mark]),
        [
          ["scan-only.pdf", "Couldn't read"],
          ["locked.pdf", "Couldn't read"],
          ["damaged.pdf", "Couldn't read"],
          ["too-many-pages.pdf", "Couldn't read"],
        ],
        `all four refused (${js(rows)})`,
      );
      assert.equal(rows[0].why, "This PDF is a scan with no text inside. Scans can't be read yet.", "scan words");
      assert.equal(rows[1].why, "This PDF needs a password. Save a copy without one and try again.", "locked words");
      assert.equal(rows[2].why, "This file is damaged, or it is not the kind its name says.", "damaged words");
      assert.ok(rows[3].why.length > 0 && !rows[3].why.includes("undefined"), `>60 pages refused plainly (${js(rows[3].why)})`);
      await closeImport();
    });

    await check(LIVE_CASES.perf3Page, async () => {
      await openImport();
      await s.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      try {
        const started = process.hrtime.bigint();
        await pick([threePagePdfPath]);
        await allRead(1, 15000);
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        const rows = await rowsOf();
        assert.equal(rows[0]?.mark, "Looks good", `3-page PDF reached ready row (${js(rows[0])})`);
        console.log(`     3-page PDF read in ${Math.round(ms)} ms at 4x CPU slowdown (library loaded)`);
        assert.ok(ms <= 3000, `${Math.round(ms)} ms <= 3000 ms`);
      } finally {
        await s.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      }
      await closeImport();
    });

    await check(LIVE_CASES.loadFail, async () => {
      await s.send("Network.setBypassServiceWorker", { bypass: true });
      await s.send("Network.setBlockedURLs", { urls: ["*pdfjs-*.js", "*pdf-worker-*.js"] });
      try {
        await s.evaluate(`location.hash = "#/songs"`);
        await s.send("Page.reload");
        await app.library();
        await openImport();
        await pick([wordPdfPath, txtPath]);
        await allRead(2);
        const rows = await rowsOf();
        assert.equal(rows[0]?.mark, "Couldn't read", `PDF fails when library cannot load (${js(rows[0])})`);
        assert.equal(rows[0]?.why, "The PDF reader could not be loaded. Check your connection and try again.", "no-reader words");
        assert.equal(rows[1]?.mark, "Looks good", `.txt in the same pile still reads (${js(rows[1])})`);
      } finally {
        await s.send("Network.setBlockedURLs", { urls: [] });
        await s.send("Network.setBypassServiceWorker", { bypass: false });
      }
      // Picking a PDF again in the same session recovers once the library can load.
      await pick([browserPdfPath]);
      await allRead(3);
      const after = await rowsOf();
      assert.equal(after[2]?.mark, "Looks good", `retry after library returns succeeds (${js(after[2])})`);
      await closeImport();
    });
  } finally {
    await s.close();
  }
}

api.closeAllConnections();
api.close();
rmSync(files, { recursive: true, force: true });

if (failed > 0) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall ok");
process.exit(0);
