export type BandMs = number & { readonly __clock: "band" };
export type LocalMs = number & { readonly __clock: "local" };

export type LinkRoute = "wifi" | "internet" | "server";

export const PING_EVERY_MS: Record<LinkRoute, number> = { wifi: 2000, internet: 3000, server: 5000 };
export const BURST = { pings: 16, everyMs: 100 };

const KEEP_POINTS = 48;
const BUCKET_MS = 10_000;
/** Bounds older than this are gone. The rate is fitted over the newer half. */
const MEMORY_MS = 10 * 60_000;
const KEEP_BUCKETS = MEMORY_MS / BUCKET_MS + 1;
const FIT_MS = 5 * 60_000;
/** Fewer 10 s slots than this can line up by luck, on a rate no phone has. */
const FIT_SLOTS = 7;
/** How wrong the fitted rate may be, in ms per ms. The floor is what a phone's crystal moves as it warms up. */
const RATE_ERROR = { unknown: 100e-6, afterDrift: 30e-6, least: 5e-6 };
/** Two bounds may miss each other by this much and still agree: whole-ms stamps and timer jitter. */
const EPS_MS = 2;
/** Whole-ms stamps at both ends of a fit can tilt it by this much over its span. */
const STAMP_MS = 1.8;
/** A slot this much looser than the best was held up. */
const DELAYED_MS = 10;
const RECENT_MS = 20_000;
/** Two clashing pings in a row are a moved clock. One is a stray stamp, unless another comes before `AGREE_PINGS` good ones. */
const CLASHES = 2;
const SETTLE = { tight: 8, by: 24, agreeMs: 10 };
/** A ping this much slower than the fastest waited somewhere, so it does not count toward settling. */
const TIGHT_MS = 40;
const RESETTLE = { pings: 4, by: 12 };
/** Agreeing pings in a row that end a conflict. Fewer may be luck. At the quick pace these take 1 s, half the warning's hold. */
const AGREE_PINGS = 12;
const MAX_SLEW = 0.001;
const STEP_OVER_MS = 30;
/** Past this error bound the click keeps quiet, and Band status and the route ratings say so. */
export const MUTE_MS = 35;
const WARN = { enterMs: MUTE_MS, leaveMs: 20, holdMs: 2000 };

/** Quick pings in one spell of trouble. Past these a clock that never agrees goes back to the steady pace. */
const QUICK_PINGS = 48;
/** Bounds looser than this get tighter with more quick pings. */
const LOOSE_MS = 6;
const PAIR_MS = 80;
const WARM_UP_EVERY_MS = 2000;
const CRUISE_EVERY_MS = 4000;
const CRUISE_AFTER_FIT_MS = 45_000;

export interface Line {
  at: LocalMs;
  offset: number;
  skew: number;
}

const lineOffset = (line: Line, local: LocalMs) => line.offset + line.skew * (local - line.at);
export const bandAt = (line: Line, local: LocalMs) => (local + lineOffset(line, local)) as BandMs;
export const localAt = (line: Line, band: BandMs) =>
  (line.at + (band - line.at - line.offset) / (1 + line.skew)) as LocalMs;

export interface Ping {
  t0: LocalMs;
  t1: LocalMs;
  band: BandMs;
}

/**
 * What one ping proves. The band stamp was made after this phone sent (`t0`) and before it heard back (`t1`), so the
 * offset is at least `band - t1` and at most `band - t0`. A slow leg loosens one side and leaves the other as good as ever.
 */
interface Bound {
  at: LocalMs;
  lo: number;
  hi: number;
}

/** Pings that contradict the bounds held, or the band time served, until `AGREE_PINGS` in a row agree. */
interface Conflict {
  since: LocalMs;
  /** By how much at worst. */
  missMs: number;
  times: number;
  /** Agreeing pings in a row since the last clash. */
  agreed: number;
}

/** The tightest bound of each side in one 10 s slot. */
interface Bucket {
  slot: number;
  lo: Bound;
  hi: Bound;
}

export interface Clock {
  /** Slack between bounds, in ms. An anchor that stamps every Q ms wants Q + 1. */
  eps: number;
  points: Bound[];
  buckets: Bucket[];
  skew: number;
  rateError: number;
  /** How long a stretch the skew was fitted over. 0 until there is a fit. */
  skewSpan: number;
  hasSettled: boolean;
  /** Taking fresh bounds after a clash or a new anchor. The old line serves until they agree. */
  resyncing: boolean;
  /** Clashing pings in a row, not yet believed. */
  clashes: Bound[];
  conflict: Conflict | null;
  /** Times two clashes in a row dropped the bounds. */
  resets: number;
  quick: number;
  heardAt: LocalMs | null;
  /** How far the best bounds disagree among themselves. */
  loose: number;
  /** `errorBound` at the last ping. Until the clock settles, `loose` once it has 8 pings, so a route test can still be rated. */
  spread: number;
  served: { from: Line; to: Line; since: LocalMs } | null;
  step: { at: LocalMs; to: Line } | null;
  badSince: LocalMs | null;
  goodSince: LocalMs | null;
  warned: boolean;
}

export const newClock = (eps = EPS_MS): Clock => ({
  eps,
  points: [],
  buckets: [],
  skew: 0,
  rateError: RATE_ERROR.unknown,
  skewSpan: 0,
  hasSettled: false,
  resyncing: false,
  clashes: [],
  conflict: null,
  resets: 0,
  quick: 0,
  heardAt: null,
  loose: Infinity,
  spread: Infinity,
  served: null,
  step: null,
  badSince: null,
  goodSince: null,
  warned: false,
});

function servedOffset(served: NonNullable<Clock["served"]>, local: LocalMs) {
  const from = lineOffset(served.from, local);
  const gap = lineOffset(served.to, local) - from;
  const room = MAX_SLEW * Math.max(0, local - served.since);
  return from + Math.max(-room, Math.min(room, gap));
}

function servedLine(clock: Clock, local: LocalMs): Line | null {
  if (clock.step && local >= clock.step.at) return clock.step.to;
  if (!clock.served) return null;
  return { at: local, offset: servedOffset(clock.served, local), skew: clock.served.to.skew };
}

export function bandNow(clock: Clock, local: LocalMs): BandMs | null {
  const line = servedLine(clock, local);
  return line && bandAt(line, local);
}

const median = (values: number[]) => {
  const sorted = Float64Array.from(values).sort();
  const mid = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(mid)] : (sorted[mid - 1] + sorted[mid]) / 2;
};

type Rate = Pick<Clock, "skew" | "rateError" | "skewSpan">;

/** Where every bound puts the offset at `now`, each side widened by how far the rate may have drifted since. */
function envelope(bounds: Bound[], now: LocalMs, { skew, rateError }: Rate) {
  // The three best of each side, best first. The third says how well they agree, so one lucky ping can't look sure of itself.
  const los = [-Infinity, -Infinity, -Infinity];
  const his = [Infinity, Infinity, Infinity];
  for (const { at, lo, hi } of bounds) {
    const moved = skew * (now - at);
    const drift = rateError * Math.abs(now - at);
    const low = lo + moved - drift;
    const high = hi + moved + drift;
    if (low > los[2]) los.splice(low > los[0] ? 0 : low > los[1] ? 1 : 2, 0, low), los.pop();
    if (high < his[2]) his.splice(high < his[0] ? 0 : high < his[1] ? 1 : 2, 0, high), his.pop();
  }
  return { lo: los[0], hi: his[0], loose: (los[0] - los[2] + his[2] - his[0]) / 2 };
}

/** Every bound held, once each: a slot's best that is no older than the points is one of them. */
function kept({ points, buckets }: Clock) {
  const bounds = [...points];
  const since = points[0]?.at ?? Infinity;
  for (const { lo, hi } of buckets) {
    if (lo.at < since) bounds.push(lo);
    if (hi !== lo && hi.at < since) bounds.push(hi);
  }
  return bounds;
}

const misses = (bound: Bound, bounds: Bound[], clock: Clock) => {
  if (!bounds.length) return false;
  const { lo, hi } = envelope(bounds, bound.at, clock);
  return bound.lo > hi + clock.eps || bound.hi < lo - clock.eps;
};

interface Sample {
  at: LocalMs;
  offset: number;
  /** How much looser than the best bound of its side this one is, at least. */
  excess: number;
}

/** Theil-Sen, so one spiked slot can't tilt the rate, with how far off it may be, from how the slots scatter about it. */
function slope(all: Sample[], leastSpan: number) {
  const spanOf = (samples: Sample[]) => (samples.length < FIT_SLOTS ? 0 : samples[samples.length - 1].at - samples[0].at);
  // A slot much looser than the best was delayed throughout. The delay says nothing about the rate.
  const tight = all.filter((s) => s.excess <= DELAYED_MS);
  const samples = spanOf(tight) ? tight : all;
  const span = spanOf(samples);
  if (!span || span < leastSpan) return null;
  const slopes: number[] = [];
  for (let i = 0; i < samples.length; i += 1) {
    for (let j = i + 1; j < samples.length; j += 1) {
      const apart = samples[j].at - samples[i].at;
      if (apart >= BUCKET_MS / 2) slopes.push((samples[j].offset - samples[i].offset) / apart);
    }
  }
  const rate = median(slopes);
  const left = samples.map((s) => s.offset - samples[0].offset - rate * (s.at - samples[0].at));
  const mean = left.reduce((sum, ms) => sum + ms, 0) / left.length;
  const free = left.length - 2;
  const sigma = Math.sqrt(left.reduce((sum, ms) => sum + (ms - mean) ** 2, 0) / free);
  // Three sigma, and more for few slots, whose scatter can be small by luck. Close to Student's t at the same odds.
  const sigmas = 3 * (1 + 3 / free + 6 / free ** 2);
  return { rate, span, error: Math.max(STAMP_MS, sigmas * sigma * Math.sqrt(12 / samples.length)) / span };
}

/**
 * The lower and the upper bounds each give a rate, and the surer one counts for more: a leg that turns slow spoils one
 * side only. Two that rule each other out leave the whole range between them open. A fit over a shorter stretch than the
 * last, or less sure than having none, is no fit, so the old rate stays.
 */
function fitRate(clock: Clock, now: LocalMs): Rate | null {
  const used = clock.buckets.filter((b) => now - Math.min(b.lo.at, b.hi.at) <= FIT_MS);
  if (used.length < FIT_SLOTS) return null;
  const best = envelope(used.flatMap((b) => [b.lo, b.hi]), now, clock);
  const aged = (at: LocalMs) => clock.rateError * (now - at);
  // The first and last bounds can sit anywhere in their slots, so equal stretches differ by up to two.
  const leastSpan = clock.skewSpan - 2 * BUCKET_MS;
  const los = used.map(({ lo: { at, lo } }) => ({ at, offset: lo, excess: best.lo - (lo + clock.skew * (now - at) + aged(at)) }));
  const his = used.map(({ hi: { at, hi } }) => ({ at, offset: hi, excess: hi + clock.skew * (now - at) - aged(at) - best.hi }));
  const [sure, other] = [slope(los, leastSpan), slope(his, leastSpan)].filter((side) => side !== null).sort((x, y) => x.error - y.error);
  if (!sure) return null;
  const apart = other ? Math.abs(other.rate - sure.rate) : 0;
  const agree = !other || apart <= other.error;
  const share = !other ? 0 : agree ? sure.error ** 2 / (sure.error ** 2 + other.error ** 2) : 0.5;
  const error = Math.max(RATE_ERROR.least, agree ? sure.error : apart / 2 + sure.error);
  return error < RATE_ERROR.unknown ? { skew: sure.rate + share * ((other?.rate ?? 0) - sure.rate), rateError: error, skewSpan: sure.span } : null;
}

function keepBucket(buckets: Bucket[], bound: Bound, skew: number): Bucket[] {
  const slot = Math.floor(bound.at / BUCKET_MS);
  const young = buckets.filter((b) => bound.at - Math.min(b.lo.at, b.hi.at) <= MEMORY_MS);
  const last = young[young.length - 1];
  if (last?.slot !== slot) return [...young, { slot, lo: bound, hi: bound }].slice(-KEEP_BUCKETS);
  const lo = last.lo.lo + skew * (bound.at - last.lo.at) >= bound.lo ? last.lo : bound;
  const hi = last.hi.hi + skew * (bound.at - last.hi.at) <= bound.hi ? last.hi : bound;
  return lo === last.lo && hi === last.hi && young.length === buckets.length ? buckets : [...young.slice(0, -1), { slot, lo, hi }];
}

export const settled = (clock: Clock) => clock.hasSettled;

/** Drops every bound and takes fresh ones, while the line this phone serves keeps running. */
export const softResync = (clock: Clock): Clock => ({
  ...clock,
  points: [],
  buckets: [],
  rateError: RATE_ERROR.unknown,
  skewSpan: 0,
  resyncing: clock.hasSettled,
  clashes: [],
});

/** Another phone's clock is the band clock now. Band time carries on, and the old rate says nothing about the new clock. */
export const newAnchor = (clock: Clock): Clock => ({ ...softResync(clock), skew: 0, conflict: null, quick: 0 });

/**
 * No offset heard so far can be trusted, as after a sleep that stopped this phone's clock. It is Syncing until it settles
 * again. The rate stays until one is fitted over as long a stretch, or a short fit would bend band time as it slides.
 */
export const rebase = (clock: Clock): Clock => ({
  ...clock,
  points: [],
  buckets: [],
  hasSettled: false,
  resyncing: false,
  clashes: [],
  conflict: null,
  quick: 0,
  loose: Infinity,
  spread: Infinity,
  badSince: null,
  goodSince: null,
  warned: false,
});

/** Past any clock a phone has, and small enough that sums of these stay exact. */
const FARTHEST_MS = 8.64e15;
const usable = ({ t0, t1, band }: Ping) => [t0, t1, band].every((ms) => Number.isFinite(ms) && Math.abs(ms) <= FARTHEST_MS) && t1 >= t0;

const disputed = ({ conflict }: Clock) => conflict !== null && conflict.times >= CLASHES;

/** Adds a clash: how far outside its bounds the served band time is, or before there is one, the bounds held. */
function doubt(clock: Clock, bound: Bound, known: Bound[]): Conflict {
  const line = servedLine(clock, bound.at);
  const { lo, hi } = line ? { lo: line.offset, hi: line.offset } : envelope(known, bound.at, clock);
  return {
    since: disputed(clock) ? clock.conflict!.since : (clock.clashes[0] ?? bound).at,
    missMs: Math.max(clock.conflict?.missMs ?? 0, bound.lo - hi, lo - bound.hi),
    times: (clock.conflict?.times ?? 0) + 1,
    agreed: 0,
  };
}

function trust({ conflict }: Clock): Conflict | null {
  if (!conflict || conflict.agreed + 1 >= AGREE_PINGS) return null;
  return { ...conflict, agreed: conflict.agreed + 1 };
}

/** Fits one ping in with the bounds so far, or returns it held back in `clashes`. */
function hear(clock: Clock, bound: Bound): Clock {
  const known = kept(clock);
  if (!misses(bound, known, clock)) return { ...clock, points: [...clock.points, bound], clashes: [], conflict: trust(clock) };
  const isRecent = (b: Bound) => bound.at - b.at <= RECENT_MS;
  const recent = clock.points.filter(isRecent);
  // Only the old bounds disagree: the rate drifted, as when a phone warms up. The new ones carry on.
  if (recent.length >= RESETTLE.pings && !misses(bound, recent, clock)) {
    return { ...clock, points: [...recent, bound], buckets: [], skewSpan: 0, rateError: Math.max(clock.rateError, RATE_ERROR.afterDrift), clashes: [], conflict: trust(clock) };
  }
  const clashes = [...clock.clashes, bound];
  const conflict = doubt(clock, bound, known);
  if (clashes.length < CLASHES) return { ...clock, clashes, conflict };
  return { ...softResync(clock), points: clashes, conflict, resets: clock.resets + 1 };
}

/** Old bounds that contradict the new ones go for good, oldest first, or they would clash with every ping to come. */
function prune(clock: Clock, now: LocalMs) {
  let next = clock;
  let env = envelope(kept(next), now, next);
  while (env.lo > env.hi + next.eps) {
    if (next.buckets.length) next = { ...next, buckets: next.buckets.slice(1) };
    else if (next.points.length > 3) next = { ...next, points: next.points.slice(1) };
    else break;
    env = envelope(kept(next), now, next);
  }
  return { next, env };
}

function ready(clock: Clock, loose: number) {
  if (clock.points.length < 3) return false;
  if (clock.resyncing) return (clock.points.length >= RESETTLE.pings && loose <= SETTLE.agreeMs) || clock.points.length >= RESETTLE.by;
  if (clock.hasSettled || clock.quick + 1 >= SETTLE.by) return true;
  if (disputed(clock)) return false;
  const widths = clock.points.map((b) => b.hi - b.lo);
  const fastest = Math.min(...widths);
  return widths.filter((width) => width <= fastest + TIGHT_MS).length >= SETTLE.tight && loose <= SETTLE.agreeMs;
}

/** Slides to a new target at `MAX_SLEW`. One too far away for that is jumped to, on a bar line if the click runs. */
function serve(clock: Clock, target: Line, now: LocalMs, grid: Grid | null): Pick<Clock, "served" | "step"> {
  const current = servedLine(clock, now);
  const jump = { served: { from: target, to: target, since: now }, step: null };
  if (!current) return jump;
  if (Math.abs(target.offset - current.offset) <= STEP_OVER_MS) return { served: { from: current, to: target, since: now }, step: null };
  if (!grid || bandAt(current, now) < grid.startAt) return jump;
  const barLine = nextBarLine(grid, bandAt(current, now));
  return { served: { from: current, to: current, since: now }, step: { at: localAt(current, barLine), to: target } };
}

const inTrouble = (clock: Clock) =>
  !clock.hasSettled || clock.resyncing || clock.clashes.length > 0 || disputed(clock) || clock.loose > LOOSE_MS;

/** Counts the ping, and warns once the bound has been over `enterMs` for `holdMs`, until it is under `leaveMs` for as long. */
function judge(clock: Clock, now: LocalMs): Clock {
  const quick = inTrouble(clock) ? Math.min(QUICK_PINGS, clock.quick + 1) : Math.max(0, clock.quick - 0.25);
  const heard = { ...clock, quick, heardAt: now };
  const spread = clock.hasSettled ? errorBound(heard, now) : clock.points.length >= SETTLE.tight ? clock.loose : Infinity;
  const bad = clock.hasSettled && !clock.step && spread > WARN.enterMs;
  const badSince = bad ? (clock.badSince ?? clock.conflict?.since ?? now) : null;
  const goodSince = spread < WARN.leaveMs ? (clock.goodSince ?? now) : null;
  const enters = badSince !== null && now - badSince >= WARN.holdMs;
  const leaves = goodSince !== null && now - goodSince >= WARN.holdMs;
  return { ...heard, spread, badSince, goodSince, warned: enters || (clock.warned && !leaves) };
}

/**
 * Keeps the tightest lower and upper bound on the band clock's offset, aged by how far the rate may have drifted, and
 * serves the middle. A late ping is only a loose bound, so jitter and a busy server can't pull band time or warn.
 */
export function addPing(clock: Clock, ping: Ping, grid: Grid | null): Clock {
  if (!usable(ping)) return clock;
  const now = ping.t1;
  const bound: Bound = { at: now, lo: ping.band - ping.t1, hi: ping.band - ping.t0 };
  const taken = hear(clock, bound);
  if (taken.clashes.length) return judge(taken, now);

  const fuller = { ...taken, points: taken.points.slice(-KEEP_POINTS), buckets: keepBucket(taken.buckets, bound, taken.skew) };
  const fitted = fuller.buckets === clock.buckets ? fuller : { ...fuller, ...fitRate(fuller, now) };
  const { next, env } = prune(fitted, now);
  if (!ready(next, env.loose)) return judge(next.hasSettled ? next : { ...next, loose: env.loose }, now);
  const target: Line = { at: now, offset: (env.lo + env.hi) / 2, skew: next.skew };
  return judge({ ...next, ...serve(clock, target, now, grid), hasSettled: true, resyncing: false, loose: env.loose }, now);
}

/**
 * How far off the served band time may be, in ms: how much the bounds disagree, how far it still has to slide, and the
 * drift since the last ping. Infinity until the clock settles. A path that is always slower one way does not show here.
 */
export function errorBound(clock: Clock, local: LocalMs): number {
  const line = servedLine(clock, local);
  if (!clock.hasSettled || !clock.served || !line || clock.heardAt === null) return Infinity;
  const slide = Math.abs(lineOffset(clock.step?.to ?? clock.served.to, local) - line.offset);
  const { conflict } = clock;
  const miss = conflict && disputed(clock) && local - conflict.since >= WARN.holdMs ? conflict.missMs : 0;
  return clock.loose + Math.max(slide, miss) + clock.rateError * Math.max(0, local - clock.heardAt);
}

const stepWaits = (clock: Clock, local: LocalMs) => clock.step !== null && local < clock.step.at;

/** The click keeps quiet rather than be wrong. */
export const muted = (clock: Clock, local: LocalMs) => stepWaits(clock, local) || errorBound(clock, local) > MUTE_MS;

const inBurst = (clock: Clock) => inTrouble(clock) && clock.quick < QUICK_PINGS;

/** More quick pings would still help. */
export const wantsPings = inBurst;

/** The wait before the next ping. Steady pings go in pairs, since the first wakes a dozing radio and the second gets a clean trip. */
export function nextPingMs(clock: Clock, local: LocalMs, pingIndex: number): number {
  if (inBurst(clock) || pingIndex % 2 === 0) return PAIR_MS;
  const cruising = clock.skewSpan >= CRUISE_AFTER_FIT_MS && errorBound(clock, local) < LOOSE_MS;
  return (cruising ? CRUISE_EVERY_MS : WARM_UP_EVERY_MS) - PAIR_MS;
}

export function adoptLead(clock: Clock, local: LocalMs): Line | null {
  return servedLine(clock, local);
}

export type Confidence = "syncing" | "synced" | "out-of-sync";

export function confidence(clock: Clock, local: LocalMs): Confidence {
  if (!clock.hasSettled || stepWaits(clock, local)) return "syncing";
  if (clock.warned) return "out-of-sync";
  if (!muted(clock, local)) return "synced";
  // Past the bound for less than the hold, the click is quiet but nothing says Out of sync yet.
  return clock.badSince !== null && local - clock.badSince >= WARN.holdMs ? "out-of-sync" : "syncing";
}

/** Rounds up to 10 ms as sync-budget.mjs does, so its modeled leads reproduce. */
export function leadMs(p99OneWayMs: number[]): number {
  const slowest = Math.max(0, ...p99OneWayMs);
  return Math.min(400, Math.max(150, Math.ceil((slowest + 30) / 10) * 10));
}

/** A count-in of 2 bars has firstBar -2, so bar 0 is the song's first downbeat. */
export interface Grid {
  bpm: number;
  beatsPerBar: number;
  startAt: BandMs;
  firstBar: number;
}

const EDGE = 1e-9;
const beatMs = (grid: Grid) => 60_000 / grid.bpm;
const barMs = (grid: Grid) => beatMs(grid) * grid.beatsPerBar;
export const beatTime = (grid: Grid, beat: number) => (grid.startAt + beat * beatMs(grid)) as BandMs;
export const barTime = (grid: Grid, bar: number) => (grid.startAt + (bar - grid.firstBar) * barMs(grid)) as BandMs;

function nextBeat(grid: Grid, t: BandMs): BandMs {
  return beatTime(grid, Math.max(0, Math.ceil((t - grid.startAt) / beatMs(grid) - EDGE)));
}

function nextBarLine(grid: Grid, t: BandMs): BandMs {
  const bars = Math.max(0, Math.ceil((t - grid.startAt) / barMs(grid) - EDGE));
  return barTime(grid, grid.firstBar + bars);
}

export function beatAt(grid: Grid, t: BandMs): { bar: number; beat: number } | null {
  if (t < grid.startAt) return null;
  const beats = Math.floor((t - grid.startAt) / beatMs(grid) + EDGE);
  return { bar: grid.firstBar + Math.floor(beats / grid.beatsPerBar), beat: beats % grid.beatsPerBar };
}

export type SnapRule = "song" | "section" | "countIn" | "tempo" | "scroll" | "stop";

export function snap(rule: SnapRule, earliest: BandMs, grid: Grid | null): BandMs {
  if (!grid) return earliest;
  switch (rule) {
    case "song":
    case "countIn":
    case "tempo":
      return nextBarLine(grid, earliest);
    case "section":
      return (nextBarLine(grid, (earliest + beatMs(grid)) as BandMs) - beatMs(grid)) as BandMs;
    case "scroll":
      return Math.max(barTime(grid, 0), nextBarLine(grid, earliest)) as BandMs;
    case "stop":
      return nextBeat(grid, earliest);
  }
}

export const flipNow = (at: BandMs, displayAt: BandMs, frameMs: number) => at - displayAt < frameMs / 2;
