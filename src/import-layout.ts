import { isMonospace, type Doubt, type Extracted } from "./song-import-model";
import { chordRowOf } from "./song-paste";
import { isSectionWord } from "./song-text";

/**
 * Pure PDF layout: turns placed text runs from one or more pages into chart text for `readPaste`. No DOM and no PDF
 * library, so it runs directly in node tests with a width table passed in as `measure`.
 */

/** Runs whose baselines sit within 2 points belong to the same line. */
export const LINE_TOLERANCE = 2;

/** One run of text placed on a PDF page, in top-down points (x right, y down). */
export type TextRun = {
  text: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  font?: string;
  mono?: boolean;
};

/** One page's placed text runs. */
export type PdfPageRuns = {
  runs: TextRun[];
  width?: number;
  height?: number;
};

/** Measures `text` in `font` (arbitrary units; only ratios within a single run matter). */
export type Measure = (text: string, font: string) => number;

type RawLine = {
  y: number;
  minY: number;
  lastY: number;
  height: number;
  runs: TextRun[];
};

type BuiltLine = {
  y: number;
  height: number;
  text: string;
  edges: number[];
  endX: number;
  runs: TextRun[];
};

const fontFamilyOf = (font: string | undefined): string => {
  if (!font) return "sans-serif";
  const cut = font.indexOf("::");
  return (cut >= 0 ? font.slice(0, cut) : font).trim() || "sans-serif";
};

const fontKeyOf = (run: TextRun): string => `${run.font ?? ""}@${Math.round((run.height ?? 12) * 2)}`;

/**
 * Identifies fonts that are monospace: either marked `mono`, named like a monospace font, or having uniform width per
 * character across runs that a proportional font would give different densities.
 */
function detectMonoFonts(pages: PdfPageRuns[], measure: Measure | null): Set<string> {
  const mono = new Set<string>();
  const groups = new Map<string, TextRun[]>();
  for (const page of pages) {
    for (const run of page.runs) {
      if (!run.text) continue;
      const key = fontKeyOf(run);
      if (run.mono === true || (run.font && isMonospace(fontFamilyOf(run.font)))) {
        mono.add(key);
        continue;
      }
      if (run.mono === false) continue;
      const list = groups.get(key);
      if (list) list.push(run);
      else groups.set(key, [run]);
    }
  }
  if (!measure) return mono;
  for (const [key, runs] of groups) {
    if (mono.has(key)) continue;
    const samples = runs.filter((run) => run.text.length >= 2 && run.width > 0);
    if (samples.length < 2) continue;
    let minActual = Infinity;
    let maxActual = 0;
    let minPred = Infinity;
    let maxPred = 0;
    for (const run of samples) {
      const actual = run.width / run.text.length;
      const pred = measure(run.text, fontFamilyOf(run.font)) / run.text.length;
      if (actual <= 0 || pred <= 0) continue;
      if (actual < minActual) minActual = actual;
      if (actual > maxActual) maxActual = actual;
      if (pred < minPred) minPred = pred;
      if (pred > maxPred) maxPred = pred;
    }
    if (minPred > 0 && maxPred / minPred >= 1.08 && minActual > 0 && maxActual / minActual <= 1.04) {
      mono.add(key);
    }
  }
  return mono;
}

const overlapsX = (a: TextRun, b: TextRun): boolean => {
  const aEnd = a.x + Math.max(0, a.width);
  const bEnd = b.x + Math.max(0, b.width);
  return a.x < bEnd - 1 && b.x < aEnd - 1;
};

/** Groups runs within 2 points into lines, ordered top-to-bottom, with runs left-to-right. */
function groupLines(runs: TextRun[]): RawLine[] {
  // Drop pure-whitespace runs: PDF.js emits synthetic space items whose widths can overlap the next word or cross a gutter.
  const clean = runs.filter((run) => run.text.trim().length > 0);
  if (clean.length === 0) return [];
  const sorted = [...clean].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: RawLine[] = [];
  for (const run of sorted) {
    const prev = lines[lines.length - 1];
    const joins =
      prev !== undefined &&
      run.y - prev.lastY <= LINE_TOLERANCE &&
      run.y - prev.minY <= LINE_TOLERANCE * 1.5 &&
      !prev.runs.some((existing) => overlapsX(existing, run));
    if (joins) {
      prev.runs.push(run);
      prev.lastY = run.y;
      prev.y = prev.runs.reduce((sum, each) => sum + each.y, 0) / prev.runs.length;
      prev.height = Math.max(prev.height, run.height ?? 12);
    } else {
      lines.push({ y: run.y, minY: run.y, lastY: run.y, height: run.height ?? 12, runs: [run] });
    }
  }
  for (const line of lines) line.runs.sort((a, b) => a.x - b.x);
  lines.sort((a, b) => a.y - b.y);
  return lines;
}

/** Joins runs of one line with spaces where a gap exceeds a third of a letter, keeping each character's x edge. */
function buildLine(raw: RawLine, monoFonts: Set<string>, measure: Measure | null): BuiltLine {
  const runs = raw.runs;
  let totalWidth = 0;
  let totalChars = 0;
  for (const run of runs) {
    if (run.width > 0 && run.text.length > 0) {
      totalWidth += run.width;
      totalChars += run.text.length;
    }
  }
  const avgChar = totalChars > 0 ? totalWidth / totalChars : raw.height * 0.5;
  const lineMono = runs.every((run) => monoFonts.has(fontKeyOf(run)));
  const spaceStep = lineMono ? avgChar : avgChar * 0.55;

  let text = "";
  const edges: number[] = [];
  let prevEnd: number | null = null;
  let lastCharWidth = avgChar;

  for (const run of runs) {
    const len = run.text.length;
    const width = Math.max(0, run.width);
    if (prevEnd !== null) {
      const gap = run.x - prevEnd;
      if (gap > avgChar / 3) {
        const spaces = gap <= avgChar * 1.35 && !lineMono ? 1 : Math.max(1, Math.round(gap / Math.max(1, spaceStep)));
        for (let s = 0; s < spaces; s += 1) {
          text += " ";
          edges.push(prevEnd + (s / spaces) * gap);
        }
      }
    }
    const isMono = monoFonts.has(fontKeyOf(run));
    const family = fontFamilyOf(run.font);
    const totalMeasured = !isMono && measure ? measure(run.text, family) : 0;
    for (let i = 0; i < len; i += 1) {
      const offset =
        totalMeasured > 0 && measure
          ? (measure(run.text.slice(0, i), family) / totalMeasured) * width
          : (i / len) * width;
      edges.push(run.x + offset);
    }
    text += run.text;
    lastCharWidth = len > 0 && width > 0 ? width / len : avgChar;
    prevEnd = Math.max(prevEnd ?? -Infinity, run.x + width);
  }

  const trimmedStart = text.trimStart();
  const lead = text.length - trimmedStart.length;
  const trimmed = trimmedStart.trimEnd();
  const slicedEdges = edges.slice(lead, lead + trimmed.length);
  const endX =
    trimmed.length > 0
      ? Math.max(
          slicedEdges[slicedEdges.length - 1] + lastCharWidth,
          lead + trimmed.length === text.length ? (prevEnd ?? 0) : slicedEdges[slicedEdges.length - 1] + lastCharWidth,
        )
      : (prevEnd ?? 0);

  return { y: raw.y, height: raw.height, text: trimmed, edges: slicedEdges, endX, runs };
}

const normalizeRepeated = (text: string): string => text.trim().replace(/\d+/g, "#").replace(/\s+/g, " ").toLowerCase();

/** Drops lines whose digit-normalized text repeats at the same height in the top/bottom margin of every non-empty page. */
function dropRepeatedLines(pageLines: RawLine[][], pages: PdfPageRuns[], monoFonts: Set<string>, measure: Measure | null): RawLine[][] {
  const nonEmptyCount = pageLines.filter((lines) => lines.length > 0).length;
  if (nonEmptyCount < 2) return pageLines;

  const keyed = pageLines.map((lines, pageIndex) => {
    const pageHeight = pages[pageIndex]?.height ?? Math.max(0, ...lines.map((line) => line.y));
    return lines.map((line, index) => {
      const built = buildLine(line, monoFonts, measure);
      const inMargin =
        index <= 1 ||
        index >= lines.length - 2 ||
        (pageHeight > 0 && (line.y <= pageHeight * 0.12 || line.y >= pageHeight * 0.82));
      return {
        line,
        norm: normalizeRepeated(built.text),
        isChord: chordRowOf(built.text) !== null,
        isHeading: isHeadingLike(built.text),
        inMargin,
      };
    });
  });

  const isCandidate = (page: (typeof keyed)[number], index: number): boolean => {
    const item = page[index];
    if (!item.norm || !item.inMargin || item.isChord || item.isHeading) return false;
    if (index > 0 && page[index - 1].isChord) return false;
    return true;
  };

  const nonEmptyKeyed = keyed.filter((page) => page.length > 0);
  const first = nonEmptyKeyed[0];
  const repeated: { norm: string; y: number }[] = [];

  for (let i = 0; i < first.length; i += 1) {
    if (!isCandidate(first, i)) continue;
    const item = first[i];
    const onEveryPage = nonEmptyKeyed
      .slice(1)
      .every((page) => page.some((other, j) => isCandidate(page, j) && other.norm === item.norm && Math.abs(other.line.y - item.line.y) <= 5));
    if (onEveryPage) repeated.push({ norm: item.norm, y: item.line.y });
  }
  if (repeated.length === 0) return pageLines;

  return keyed.map((page) =>
    page
      .filter((item, i) => !(isCandidate(page, i) && repeated.some((rep) => rep.norm === item.norm && Math.abs(item.line.y - rep.y) <= 5)))
      .map((item) => item.line),
  );
}

const isHeadingLike = (text: string): boolean => {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^\[[^\]]+\]$/.test(trimmed)) return true;
  if (isSectionWord(trimmed)) return true;
  if (trimmed.endsWith(":")) return true;
  if (/^(?:key|tempo|bpm|time|capo|title|artist|by)\b[:\s]/i.test(trimmed)) return true;
  return false;
};

/** Word index (0-based) a column lands on or leads into, or -1 if past all words. */
function wordIndexAt(lyrics: string, col: number): number {
  let index = 0;
  for (const match of lyrics.matchAll(/\S+/g)) {
    if (match.index + match[0].length > col) return index;
    index += 1;
  }
  return -1;
}

/** Places a chord row directly above a lyric line as inline bracket chords, plus column comparison for two readings. */
function mergePair(chordLine: BuiltLine, lyricLine: BuiltLine): { inline: string; columnLines: string[] | null; differs: boolean } {
  const row = chordRowOf(chordLine.text)!;
  const words = lyricLine.text;
  const marks = row.chords.map(({ name, at }) => {
    const chordX = chordLine.edges[at] ?? chordLine.endX;
    if (words.length === 0 || chordX >= lyricLine.endX - 1) return { name, at: words.length };
    let best = 0;
    let bestDist = Math.abs(lyricLine.edges[0] - chordX);
    for (let i = 1; i < lyricLine.edges.length; i += 1) {
      const dist = Math.abs(lyricLine.edges[i] - chordX);
      if (dist < bestDist) {
        best = i;
        bestDist = dist;
      }
    }
    return { name, at: best };
  });

  let merged = words;
  for (const { name, at } of [...marks].reverse()) {
    const trailing = at === words.length && words.length > 0;
    merged = `${merged.slice(0, at)}${trailing ? " " : ""}[${name}]${merged.slice(at)}`;
  }
  if (row.notes.length > 0) merged += ` (${row.notes.join(", ")})`;

  const singleSpacedRun = chordLine.runs.length === 1 && /\s/.test(chordLine.runs[0].text.trim());
  if (!singleSpacedRun) return { inline: merged, columnLines: null, differs: false };

  const rawChordText = chordLine.runs[0].text.trimEnd();
  const rawRow = chordRowOf(rawChordText);
  let differs = false;
  if (rawRow && rawRow.chords.length === marks.length) {
    for (let k = 0; k < marks.length; k += 1) {
      if (wordIndexAt(words, marks[k].at) !== wordIndexAt(words, rawRow.chords[k].at)) {
        differs = true;
        break;
      }
    }
  }
  return { inline: merged, columnLines: [rawChordText, words], differs };
}

type ColumnResult = { lines: string[]; otherLines: string[]; differs: boolean };

/** Lays out one vertical column (or full-width band) of raw lines into chart text lines. */
function layoutColumn(rawLines: RawLine[], monoFonts: Set<string>, measure: Measure | null): ColumnResult {
  const built = rawLines.map((line) => buildLine(line, monoFonts, measure)).filter((line) => line.text.length > 0);
  if (built.length === 0) return { lines: [], otherLines: [], differs: false };

  const isChord = built.map((line) => chordRowOf(line.text) !== null);
  const steps: number[] = [];
  for (let i = 1; i < built.length; i += 1) {
    const dy = built[i].y - built[i - 1].y;
    // Exclude tight chord-to-lyric steps so paired chord-site layouts don't treat normal inter-pair spacing as blank lines.
    if (dy > 0 && !(isChord[i - 1] && !isChord[i])) steps.push(dy);
  }
  steps.sort((a, b) => a - b);
  const avgHeight = built.reduce((sum, line) => sum + line.height, 0) / built.length;
  const baseStep = steps.length > 0 ? Math.max(avgHeight * 0.9, steps[Math.floor((steps.length - 1) * 0.4)]) : avgHeight * 1.3;
  const blankGap = baseStep * 1.6;
  const pairGap = Math.max(avgHeight * 2.1, baseStep * 1.2);

  const lines: string[] = [];
  const otherLines: string[] = [];
  let differs = false;

  for (let i = 0; i < built.length; i += 1) {
    if (i > 0 && built[i].y - built[i - 1].y > blankGap && !isHeadingLike(built[i - 1].text)) {
      lines.push("");
      otherLines.push("");
    }
    const current = built[i];
    const next = built[i + 1];
    const hasPair =
      isChord[i] &&
      next !== undefined &&
      next.y - current.y <= pairGap &&
      !isChord[i + 1] &&
      !isHeadingLike(next.text);

    if (hasPair) {
      const merged = mergePair(current, next);
      lines.push(merged.inline);
      if (merged.columnLines) otherLines.push(...merged.columnLines);
      else otherLines.push(merged.inline);
      if (merged.differs) differs = true;
      i += 1;
    } else {
      lines.push(current.text);
      otherLines.push(current.text);
    }
  }
  return { lines, otherLines, differs };
}

type GutterSplit = {
  splitX: number;
  bands: { kind: "full" | "columns"; lines: RawLine[] }[];
};

/** Finds a clear vertical gutter splitting a contiguous body band into two columns, leaving full-width headers/footers intact. */
function findTwoColumnSplit(rawLines: RawLine[], monoFonts: Set<string>, measure: Measure | null): GutterSplit | null {
  const allRuns = rawLines.flatMap((line) => line.runs);
  if (allRuns.length < 4) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const run of allRuns) {
    if (run.x < minX) minX = run.x;
    if (run.x + run.width > maxX) maxX = run.x + run.width;
  }
  const span = maxX - minX;
  if (span < 150) return null;

  const low = minX + span * 0.25;
  const high = minX + span * 0.75;
  const minGutter = 18;

  // Candidate split x values: left edge, midpoint, and right edge of every gap >= minGutter between runs on a line.
  const candidates = new Set<number>();
  for (const line of rawLines) {
    for (let i = 0; i + 1 < line.runs.length; i += 1) {
      const leftEnd = line.runs[i].x + line.runs[i].width;
      const rightStart = line.runs[i + 1].x;
      if (rightStart - leftEnd >= minGutter) {
        for (const x of [(leftEnd + rightStart) / 2, leftEnd + 4, rightStart - 4]) {
          if (x >= low && x <= high) candidates.add(Math.round(x));
        }
      }
    }
  }
  if (candidates.size === 0) return null;

  const nonChord = (runs: TextRun[], y: number, height: number): boolean => {
    if (runs.length === 0) return false;
    const text = buildLine({ y, minY: y, lastY: y, height, runs }, monoFonts, measure).text;
    return text.length > 0 && chordRowOf(text) === null;
  };

  let best: { split: GutterSplit; score: number; gutter: number } | null = null;

  for (const splitX of candidates) {
    const crosses = (line: RawLine) => line.runs.some((run) => run.x < splitX - 2 && run.x + run.width > splitX + 2);
    const bands: { kind: "full" | "columns"; lines: RawLine[] }[] = [];
    for (const line of rawLines) {
      const kind = crosses(line) ? "full" : "columns";
      const prev = bands[bands.length - 1];
      if (prev && prev.kind === kind) prev.lines.push(line);
      else bands.push({ kind, lines: [line] });
    }

    let validLines = 0;
    let minBandGutter = Infinity;
    const finalized: { kind: "full" | "columns"; lines: RawLine[] }[] = [];

    for (const band of bands) {
      if (band.kind === "full") {
        finalized.push(band);
        continue;
      }
      // Peel leading/trailing single-side lines that sit outside the overlapping column region (e.g. centered headers).
      const hasLeft = (line: RawLine) => line.runs.some((run) => run.x + run.width <= splitX + 2);
      const hasRight = (line: RawLine) => line.runs.some((run) => run.x >= splitX - 2);
      const firstBoth = band.lines.findIndex((line) => hasLeft(line) && hasRight(line));
      if (firstBoth < 0) {
        finalized.push({ kind: "full", lines: band.lines });
        continue;
      }
      let start = firstBoth;
      const bodyLines = band.lines.slice(firstBoth);
      const bodyLeftMax = Math.max(...bodyLines.flatMap((line) => line.runs.filter((r) => r.x + r.width <= splitX + 2).map((r) => r.x + r.width)));
      const bodyRightMin = Math.min(...bodyLines.flatMap((line) => line.runs.filter((r) => r.x >= splitX - 2).map((r) => r.x)));
      // Keep leading lines in the column band only if they align cleanly outside the body gutter.
      while (start > 0) {
        const prev = band.lines[start - 1];
        const intrudes = prev.runs.some((run) => run.x < bodyRightMin - 4 && run.x + run.width > bodyLeftMax + 4);
        if (intrudes) break;
        start -= 1;
      }
      if (start > 0) finalized.push({ kind: "full", lines: band.lines.slice(0, start) });
      const colLines = band.lines.slice(start);

      let leftNonChord = 0;
      let rightNonChord = 0;
      let leftMinY = Infinity;
      let leftMaxY = -Infinity;
      let rightMinY = Infinity;
      let rightMaxY = -Infinity;
      let leftMaxX = -Infinity;
      let rightMinX = Infinity;
      let bothSides = 0;

      for (const line of colLines) {
        const left = line.runs.filter((run) => run.x + run.width <= splitX + 2);
        const right = line.runs.filter((run) => run.x >= splitX - 2);
        if (left.length > 0) {
          if (line.y < leftMinY) leftMinY = line.y;
          if (line.y > leftMaxY) leftMaxY = line.y;
          for (const run of left) if (run.x + run.width > leftMaxX) leftMaxX = run.x + run.width;
          if (nonChord(left, line.y, line.height)) leftNonChord += 1;
        }
        if (right.length > 0) {
          if (line.y < rightMinY) rightMinY = line.y;
          if (line.y > rightMaxY) rightMaxY = line.y;
          for (const run of right) if (run.x < rightMinX) rightMinX = run.x;
          if (nonChord(right, line.y, line.height)) rightNonChord += 1;
        }
        if (left.length > 0 && right.length > 0) bothSides += 1;
      }

      const gutter = rightMinX - leftMaxX;
      const overlapsY = Math.min(leftMaxY, rightMaxY) > Math.max(leftMinY, rightMinY);
      if (leftNonChord >= 2 && rightNonChord >= 2 && overlapsY && bothSides >= 2 && gutter >= minGutter) {
        validLines += colLines.length;
        if (gutter < minBandGutter) minBandGutter = gutter;
        finalized.push({ kind: "columns", lines: colLines });
      } else {
        finalized.push({ kind: "full", lines: colLines });
      }
    }

    if (validLines > 0 && (!best || validLines > best.score || (validLines === best.score && minBandGutter > best.gutter))) {
      best = { split: { splitX, bands: finalized }, score: validLines, gutter: minBandGutter };
    }
  }

  return best?.split ?? null;
}

function layoutPage(rawLines: RawLine[], monoFonts: Set<string>, measure: Measure | null): ColumnResult {
  if (rawLines.length === 0) return { lines: [], otherLines: [], differs: false };
  const split = findTwoColumnSplit(rawLines, monoFonts, measure);
  if (!split) return layoutColumn(rawLines, monoFonts, measure);

  const lines: string[] = [];
  const otherLines: string[] = [];
  let differs = false;
  const push = (part: ColumnResult) => {
    if (part.lines.length === 0) return;
    if (lines.length > 0 && lines[lines.length - 1] !== "") {
      lines.push("");
      otherLines.push("");
    }
    lines.push(...part.lines);
    otherLines.push(...part.otherLines);
    if (part.differs) differs = true;
  };

  for (const band of split.bands) {
    if (band.kind === "full") {
      push(layoutColumn(band.lines, monoFonts, measure));
    } else {
      const leftRuns = band.lines.flatMap((line) => line.runs.filter((run) => run.x + run.width <= split.splitX + 2));
      const rightRuns = band.lines.flatMap((line) => line.runs.filter((run) => run.x >= split.splitX - 2));
      push(layoutColumn(groupLines(leftRuns), monoFonts, measure));
      push(layoutColumn(groupLines(rightRuns), monoFonts, measure));
    }
  }
  return { lines, otherLines, differs };
}

/**
 * Turns placed runs across one or more PDF pages into chart text for `readPaste`. Drops repeated footers/page numbers,
 * reads two-column pages one column after the other, and merges each chord row inline over the words below it.
 */
export function layoutPdf(pages: PdfPageRuns[], measure: Measure | null = null): Extracted {
  const monoFonts = detectMonoFonts(pages, measure);
  const grouped = pages.map((page) => groupLines(page.runs));
  const cleaned = dropRepeatedLines(grouped, pages, monoFonts, measure);

  const pageTexts: string[] = [];
  const otherPageTexts: string[] = [];
  let differs = false;

  for (const rawLines of cleaned) {
    const result = layoutPage(rawLines, monoFonts, measure);
    const text = result.lines.join("\n").trim();
    if (!text) continue;
    pageTexts.push(text);
    otherPageTexts.push(result.otherLines.join("\n").trim());
    if (result.differs) differs = true;
  }

  const doubts: Doubt[] = [];
  if (differs) doubts.push("two-readings");
  if (pages.length > 4) doubts.push("many-pages");

  const text = pageTexts.join("\n\n");
  return {
    text,
    doubts,
    ...(differs ? { other: otherPageTexts.join("\n\n") } : {}),
  };
}
