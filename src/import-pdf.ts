import { layoutPdf, type Measure, type PdfPageRuns, type TextRun } from "./import-layout";
import { isMonospace, MAX_PAGES, Unread, type Reader } from "./song-import-model";

/**
 * PDF reader: loads `pdfjs-dist` lazily on the first PDF picked, reads each page's placed text runs on the phone, and
 * passes them to `layoutPdf`. Nothing is uploaded.
 */

declare const __PDF_WORKER__: string | undefined;

type PdfJs = typeof import("pdfjs-dist");

let loading: Promise<PdfJs> | null = null;

/** Loads `pdfjs-dist` once on demand; a failed attempt clears the cache so a retry can load once back online. */
async function loadPdfJs(): Promise<PdfJs> {
  if (!loading) {
    loading = import("pdfjs-dist").then(
      (pdfjs) => {
        if (typeof __PDF_WORKER__ === "string" && typeof location !== "undefined") {
          const base = typeof document !== "undefined" && document.baseURI ? document.baseURI : location.href;
          pdfjs.GlobalWorkerOptions.workerSrc = new URL(__PDF_WORKER__, base).href;
        }
        return pdfjs;
      },
      (error: unknown) => {
        loading = null;
        throw error;
      },
    );
  }
  try {
    return await loading;
  } catch {
    throw new Unread("no-reader");
  }
}

/** Widths in a stand-in font on this phone, used only as ratios within proportional runs. */
function pdfCanvasMeasure(): Measure | null {
  const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1) : typeof document !== "undefined" ? document.createElement("canvas") : null;
  const context = canvas?.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null | undefined;
  if (!context) return null;
  return (text, font) => {
    context.font = `16px "${font.replace(/["\\]/g, "")}", sans-serif`;
    return context.measureText(text).width;
  };
}

const isWorkerLoadFailure = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /fake worker|worker.*fail|Failed to fetch|dynamically imported module|Load failed|error loading/i.test(message);
};

export const readPdf: Reader = async (bytes) => {
  const pdfjs = await loadPdfJs();
  // Copy `bytes` so pdf.js transferring ownership to its worker never detaches the buffer `printOf` hashes next.
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    useSystemFonts: false,
  });

  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "PasswordException") throw new Unread("locked");
    if (isWorkerLoadFailure(error)) throw new Unread("no-reader");
    throw new Unread("damaged");
  }

  try {
    if (doc.numPages <= 0) throw new Unread("damaged");
    if (doc.numPages > MAX_PAGES) throw new Unread("too-big");

    const pages: PdfPageRuns[] = [];
    let hasText = false;

    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const runs: TextRun[] = [];
        for (const item of content.items) {
          if (!("str" in item)) continue;
          if (item.str.trim() === "") continue;
          const tx = pdfjs.Util.transform(viewport.transform, item.transform);
          const height = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 12;
          const style = content.styles[item.fontName];
          const family = style?.fontFamily?.trim() ?? "";
          const mono = family && isMonospace(family) ? true : undefined;
          const font = family ? `${family}::${item.fontName}` : item.fontName;
          runs.push({
            text: item.str,
            x: tx[4],
            y: tx[5],
            width: Math.max(0, item.width),
            height,
            font,
            ...(mono ? { mono } : {}),
          });
          if (item.str.trim() !== "") hasText = true;
        }
        pages.push({ runs, width: viewport.width, height: viewport.height });
      } finally {
        page.cleanup();
      }
    }

    if (!hasText) throw new Unread("scan");
    const extracted = layoutPdf(pages, pdfCanvasMeasure());
    if (!extracted.text.trim()) throw new Unread("scan");
    return [extracted];
  } catch (error) {
    if (error instanceof Unread) throw error;
    throw new Unread("damaged");
  } finally {
    await task.destroy().catch(() => {});
  }
};
