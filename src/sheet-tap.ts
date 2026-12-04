/** How long a stationary tap holds the song chrome still, so the second tap of a double-tap cannot fold it twice. */
const QUIET_MS = 400;

let until = 0;
let dropHeldFold: (() => void) | null = null;

function sheetText(sel: Selection): boolean {
  const node = sel.anchorNode;
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  if (!el?.closest(".sheet")) return false;
  return !el.closest("input, textarea");
}

/**
 * Arms read-mode sheet text so a tap cannot start a native selection, and (when `quiet`) holds chrome
 * fold changes until the double-tap window passes. A second tap calls this again and cancels the first
 * tap's selection. A drag calls `sheetTapDragged` and the fold follows the finger as before.
 */
export function debounceSheetTap(quiet = true) {
  const root = document.documentElement;
  if (root) root.dataset.sheetSelect = "off";
  if (quiet) until = performance.now() + QUIET_MS;
  const sel = document.getSelection?.();
  if (sel && sel.rangeCount > 0 && sheetText(sel)) sel.removeAllRanges();
}

export function sheetTapDragged() {
  until = 0;
  dropHeldFold?.();
}

export function sheetTapIsQuiet() {
  return performance.now() < until;
}

export function sheetTapQuietLeft() {
  return Math.max(0, until - performance.now());
}

/** The chrome registers the way to drop a fold it is holding for a quiet tap. A drag uses it at once. */
export function watchQuietFold(drop: () => void) {
  dropHeldFold = drop;
  return () => {
    if (dropHeldFold === drop) dropHeldFold = null;
  };
}
