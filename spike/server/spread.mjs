export const KEEP_SAMPLES = 32;
export const FASTEST = 8;

/** t0 and t1 are the follower's clock, band is the leader's band clock when it answered. */
export const sample = (t0, t1, band) => ({ rtt: t1 - t0, off: band - (t0 + t1) / 2 });

export const keep = (window, s) => [...window, s].slice(-KEEP_SAMPLES);

/** src/band-time.ts addPing: no reading under 8 samples, then the median and range of the 8 fastest of the last 32. */
export function reading(window) {
  if (window.length < FASTEST) return null;
  const best = window
    .toSorted((a, b) => a.rtt - b.rtt)
    .slice(0, FASTEST)
    .map((s) => s.off)
    .sort((a, b) => a - b);
  return { spread: best[FASTEST - 1] - best[0], offset: (best[FASTEST / 2 - 1] + best[FASTEST / 2]) / 2 };
}
