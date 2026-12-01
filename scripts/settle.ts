/**
 * The one wait a check uses before it taps or reads something that an open, close, navigation or scroll just moved, in
 * place of a fixed sleep. The wait runs inside the page on animation frames: `selector`'s element must be in the layout
 * with a box that is not zero, have no running or pending animation or transition on itself, under it
 * (`getAnimations({ subtree: true })`) or on an element above it, and read the same box on two frames in a row.
 *
 * `capMs` bounds one call. Past it the call rejects, never resolves: "not found: <selector>" when nothing matched on the
 * last frame, else "not settled: <selector>" with what was still wrong.
 */
export type Evaluate = <T>(expression: string) => Promise<T>;
export type Box = { x: number; y: number; width: number; height: number };
/** `at` is the page's `performance.now()` on the frame that found it settled; `frames` counts frames from the call. */
export type Settled = { box: Box; frames: number; waitedMs: number; at: number };

export const SETTLE_CAP_MS = 1000;

const IN_PAGE = `(selector, cap) => new Promise((done) => {
  const start = performance.now();
  let frames = 0;
  let last = null;
  let why = "not found";
  let over = false;
  const finish = (value) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    done(value);
  };
  const timer = setTimeout(() => finish({ ok: false, why: why + " (no frame came)", ms: performance.now() - start }), cap + 100);
  const moving = (el) => {
    const list = el.getAnimations({ subtree: true });
    for (let up = el.parentElement; up; up = up.parentElement) list.push(...up.getAnimations());
    return list.filter((a) => a.pending || a.playState === "running");
  };
  const tick = () => {
    if (over) return;
    frames += 1;
    const el = document.querySelector(selector);
    if (!el) {
      why = "not found";
      last = null;
    } else if (el.getClientRects().length === 0) {
      why = "hidden: not in the layout (display: none)";
      last = null;
    } else if (getComputedStyle(el).visibility === "hidden") {
      why = "hidden: visibility hidden";
      last = null;
    } else {
      const r = el.getBoundingClientRect();
      const box = { x: r.x, y: r.y, width: r.width, height: r.height };
      const running = box.width > 0 && box.height > 0 ? moving(el) : [];
      if (box.width <= 0 || box.height <= 0) {
        why = "zero-size box " + box.width + "x" + box.height;
        last = null;
      } else if (running.length > 0) {
        why = running.length + " animation(s) still running: " + running.map((a) => a.animationName || a.transitionProperty || a.id || "web animation").join(", ");
        last = null;
      } else if (last && last.x === box.x && last.y === box.y && last.width === box.width && last.height === box.height) {
        const now = performance.now();
        return finish({ ok: true, box, frames, waitedMs: now - start, at: now });
      } else {
        why = last ? "its box moved between frames" : "waiting for a second frame";
        last = box;
      }
    }
    if (performance.now() - start >= cap) return finish({ ok: false, why, ms: performance.now() - start });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})`;

export async function settle(evaluate: Evaluate, selector: string, options: { capMs?: number } = {}): Promise<Settled> {
  const cap = options.capMs ?? SETTLE_CAP_MS;
  const out = await evaluate<({ ok: true } & Settled) | { ok: false; why: string; ms: number }>(`(${IN_PAGE})(${JSON.stringify(selector)}, ${cap})`);
  if (out.ok) return { box: out.box, frames: out.frames, waitedMs: out.waitedMs, at: out.at };
  if (out.why.startsWith("not found")) throw new Error(`not found: ${selector} (no element matched in ${cap} ms)`);
  throw new Error(`not settled: ${selector} (${out.why} after ${Math.round(out.ms)} ms, cap ${cap} ms)`);
}
