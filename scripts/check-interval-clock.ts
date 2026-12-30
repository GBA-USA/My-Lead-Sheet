import * as clockModule from "../src/band-time.ts";
import type { BandMs, Clock, Grid, LinkRoute, LocalMs, Ping } from "../src/band-time.ts";

/**
 * The interval clock (src/band-time.ts) against known clocks: one phone, one band clock, and a modeled path between them.
 * Every delay comes from a hash of the seed, so a run is the same every time. Scenarios, seeds and path numbers are the
 * 19 single-link ones of the Dec 29 2026 sync review.
 *
 * "adaptive" pings when `nextPingMs` says. "today" pings as src/links/attempt.ts does until it moves to `nextPingMs`.
 */
type Time = typeof clockModule;
const T = clockModule as Time;

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
}
/** A part that throws is one failed check, so a missing export still lets the rest run. */
function part(name: string, body: () => void) {
  try {
    body();
  } catch (error) {
    check(false, `${name}: ${(error as Error).message}`);
  }
}

const local = (ms: number) => ms as LocalMs;
const band = (ms: number) => ms as BandMs;
const f = (n: number, digits = 2) => (Number.isFinite(n) ? n.toFixed(digits) : String(n));
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

function hash(seed: number, i: number, salt: number) {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(i + 1, 0xc2b2ae35) ^ Math.imul(salt + 1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

type Path = { up: number; down: number; jitter: number; spikeP?: number; spike?: number; spikeLeg?: 0 | 1 };
type Span = { from: number; to: number };
type Scenario = Path & {
  name: string;
  route: LinkRoute;
  lastsMs?: number;
  /** This phone's clock: a constant rate, a rate that climbs from 0 over the whole run, and a jump. */
  driftPpm?: number;
  warmsPpm?: number;
  step?: { at: number; ms: number };
  asym?: { at: number; ms: number };
  routeChange?: { at: number; route: LinkRoute; path: Path };
  outage?: Span;
  sleep?: Span & { clockLostMs: number };
  /** A new phone's clock is the band clock, `ppm` off the old one, heard after `blindMs`. */
  leaders?: { at: number; ppm: number; blindMs: number }[];
  rates?: { at: number; ppm: number }[];
  /** A radio that dozes between sparse pings adds this to the way back. */
  dozeMs?: number;
  /** A busy server holds each message this long before it stamps it. */
  busy?: { bursts: Span[]; least: number; most: number };
  stampEveryMs?: number;
};
type Pace = "adaptive" | "today";
type Result = { median: number; p95: number; max: number; warned: number; falseWarned: number; muted: number; missed: number; resets: number; pings: number; recoverMs: number };

const SAMPLE_MS = 20;
const JOINED_MS = 5000;
const during = (span: Span | undefined, t: number) => !!span && t >= span.from && t < span.to;

function simulate(sc: Scenario, seed: number, pace: Pace): Result {
  const lasts = sc.lastsMs ?? 180_000;
  const adaptive = pace === "adaptive";
  const localOf = (t: number) => {
    let at = t * (1 + (sc.driftPpm ?? 0) * 1e-6) + ((sc.warmsPpm ?? 0) * 1e-6 * t * t) / (2 * lasts);
    if (sc.step && t >= sc.step.at) at += sc.step.ms;
    if (sc.sleep && t >= sc.sleep.to) at -= sc.sleep.clockLostMs;
    return local(at);
  };
  const bandOf = (t: number) => {
    let at = t;
    for (const c of [...(sc.leaders ?? []), ...(sc.rates ?? [])]) if (t >= c.at) at += c.ppm * 1e-6 * (t - c.at);
    return at;
  };
  const stamp = (t: number) => band(sc.stampEveryMs ? Math.floor(bandOf(t) / sc.stampEveryMs) * sc.stampEveryMs + sc.stampEveryMs / 2 : bandOf(t));
  const legMs = (t: number, leg: 0 | 1, idleMs: number) => {
    const path = sc.routeChange && t >= sc.routeChange.at ? sc.routeChange.path : sc;
    const slot = Math.floor(t / 5);
    let ms = (leg === 0 ? path.up : path.down) + hash(seed, slot, leg + 1) * path.jitter;
    if ((path.spikeLeg ?? leg) === leg && hash(seed, slot, leg + 11) < (path.spikeP ?? 0)) ms += path.spike! * (0.6 + 0.8 * hash(seed, slot, leg + 21));
    if (leg === 0 && sc.asym && t >= sc.asym.at) ms += sc.asym.ms;
    if (leg === 1 && sc.dozeMs && idleMs > 500) ms += sc.dozeMs * (0.5 + hash(seed, slot, 32));
    if (leg === 0 && sc.busy?.bursts.some((span) => during(span, t))) ms += sc.busy.least + (sc.busy.most - sc.busy.least) * hash(seed, slot, 41);
    return ms;
  };
  const deaf = (t: number) => during(sc.outage, t) || (sc.leaders ?? []).some((c) => t >= c.at && t < c.at + c.blindMs);

  let clock = T.newClock();
  let route = sc.route;
  let link = 0;
  let burst = T.BURST.pings;
  let out: number[] = [];
  let pings = 0;
  let nextTick = 0;
  let lastSent = -Infinity;
  let sampleAt = 0;
  const seen: { t: number; err: number; warned: boolean; muted: boolean }[] = [];

  type Event = { t: number; kind: "tick" | "reply" | "route" | "leader" | "wake"; link?: number; sent?: number; ping?: { t0: LocalMs; band: BandMs } };
  const events: Event[] = [];
  const push = (event: Event) => {
    let i = events.length;
    while (i > 0 && events[i - 1].t > event.t) i -= 1;
    events.splice(i, 0, event);
  };
  const tickAt = (t: number) => {
    nextTick = t;
    push({ t, kind: "tick", link });
  };
  tickAt(0);
  if (sc.routeChange) push({ t: sc.routeChange.at, kind: "route" });
  if (sc.sleep) push({ t: sc.sleep.to, kind: "wake" });
  for (const c of sc.leaders ?? []) push({ t: c.at + c.blindMs, kind: "leader" });

  const watch = (until: number) => {
    for (; sampleAt < until && sampleAt <= lasts; sampleAt += SAMPLE_MS) {
      if (sampleAt < JOINED_MS || during(sc.sleep, sampleAt)) continue;
      const at = localOf(sampleAt);
      const est = T.bandNow(clock, at);
      const says = T.confidence(clock, at);
      const quiet = T.muted ? T.muted(clock, at) : says !== "synced";
      seen.push({ t: sampleAt, err: est === null ? Infinity : Math.abs(est - bandOf(sampleAt)), warned: says === "out-of-sync", muted: quiet || says !== "synced" });
    }
  };

  while (events.length) {
    const event = events.shift()!;
    const { t } = event;
    if (t > lasts) break;
    watch(t);
    if (event.kind === "route" || event.kind === "leader" || event.kind === "wake") {
      link += 1;
      burst = T.BURST.pings;
      out = [];
      if (event.kind === "route") route = sc.routeChange!.route;
      if (event.kind === "leader") clock = T.newAnchor(clock);
      if (event.kind === "wake") clock = T.rebase(clock);
      tickAt(t);
      continue;
    }
    if (event.link !== link || during(sc.sleep, t)) continue;
    if (event.kind === "reply") {
      out = out.filter((sent) => sent !== event.sent);
      clock = T.addPing(clock, { ...event.ping!, t1: localOf(t) }, null);
      if (adaptive) {
        const wait = T.nextPingMs(clock, localOf(t), 1);
        if (wait < 1000 && nextTick > t + wait) tickAt(t + wait);
      } else if (burst <= 0 && T.wantsPings(clock)) {
        burst = T.BURST.pings;
        tickAt(t + T.BURST.everyMs);
      }
      continue;
    }
    if (t < nextTick) continue;
    out = out.filter((sent) => t - sent < 1000);
    if (out.length >= 3) {
      tickAt(t + T.BURST.everyMs);
      continue;
    }
    out.push(t);
    pings += 1;
    const up = legMs(t, 0, t - lastSent);
    const down = legMs(t + up, 1, t - lastSent);
    lastSent = t;
    if (!deaf(t) && !deaf(t + up)) push({ t: t + up + down, kind: "reply", link, sent: t, ping: { t0: localOf(t), band: stamp(t + up) } });
    tickAt(t + (adaptive ? T.nextPingMs(clock, localOf(t), pings) : burst-- > 0 ? T.BURST.everyMs : T.PING_EVERY_MS[route]));
  }
  watch(lasts);

  // What a muted phone would have played is never heard. Its seconds count as muted instead.
  const errs = seen.filter((s) => !s.muted).map((s) => s.err).sort((a, b) => a - b);
  const at = (q: number) => errs[Math.floor(q * (errs.length - 1))];
  const seconds = (which: (s: (typeof seen)[number]) => boolean) => (seen.filter(which).length * SAMPLE_MS) / 1000;
  const lastOff = seen.filter((s) => sc.step && s.t >= sc.step.at && s.err > 5).pop();
  return {
    median: at(0.5),
    p95: at(0.95),
    max: at(1),
    warned: seconds((s) => s.warned),
    falseWarned: seconds((s) => s.warned && s.err < 15),
    muted: seconds((s) => s.muted),
    missed: seconds((s) => !s.muted && s.err > 35),
    resets: clock.resets ?? 0,
    pings,
    recoverMs: lastOff ? lastOff.t - sc.step!.at : 0,
  };
}

/** The worst seed for each number, so one bad run can't hide in an average. `meanP95` is the average the sync review printed. */
function worst(sc: Scenario, pace: Pace, seeds = SEEDS): Result & { meanP95: number } {
  const runs = seeds.map((seed) => simulate(sc, seed, pace));
  const most = Object.fromEntries(Object.keys(runs[0]).map((key) => [key, Math.max(...runs.map((run) => run[key as keyof Result]))])) as Result;
  return { ...most, meanP95: runs.reduce((sum, run) => sum + run.p95, 0) / runs.length };
}
const line = (r: Result & { meanP95: number }) =>
  `median ${f(r.median)} p95 ${f(r.p95)} (mean ${f(r.meanP95)}) max ${f(r.max)} ms, warned ${f(r.warned)} s, muted ${f(r.muted)} s, over 35 ms unmuted ${f(r.missed)} s, resets ${r.resets}, ${r.pings} pings`;

const wifi: Path = { up: 4, down: 4, jitter: 3 };
const relay: Path = { up: 40, down: 40, jitter: 20, spikeP: 0.02, spike: 80 };
const home: Path = { up: 20, down: 20, jitter: 7, spikeP: 0.03, spike: 70 };

const ORIGINAL: Scenario[] = [
  { name: "clean Wi-Fi", route: "wifi", up: 3, down: 3, jitter: 2 },
  { name: "mild jitter", route: "wifi", up: 4, down: 4, jitter: 8 },
  { name: "heavy jitter", route: "internet", up: 12, down: 12, jitter: 35 },
  { name: "occasional spikes", route: "wifi", ...wifi, spikeP: 0.04, spike: 90 },
  { name: "server relay jitter", route: "server", up: 35, down: 35, jitter: 30, spikeP: 0.02, spike: 80 },
  { name: "clock step +40 ms", route: "wifi", ...wifi, step: { at: 70_000, ms: 40 } },
  { name: "80 ppm drift", route: "wifi", ...wifi, driftPpm: 80 },
  { name: "lopsided delay from 60 s", route: "wifi", up: 6, down: 6, jitter: 3, asym: { at: 60_000, ms: 50 } },
];

/**
 * What the original scenarios may reach. `mean` is the review's measure, its 8 seeds averaged, and `p95` holds each seed
 * alone to the 5 ms finish line. Today's pace hears a third as many pings on a relay, so its limits are its own.
 */
const LIMITS: Record<Pace, { mean: number; p95: number }> = { adaptive: { mean: 2.5, p95: 5 }, today: { mean: 3, p95: 5 } };

/** `p95` and `muted` are what each held-out scenario may reach. None may warn. */
const HELD_OUT: (Scenario & { may: { p95: number; muted: number } })[] = [
  { name: "Wi-Fi to relay", route: "wifi", ...wifi, routeChange: { at: 60_000, route: "server", path: relay }, may: { p95: 2.5, muted: 0 } },
  { name: "lost link 40 s", route: "server", ...relay, driftPpm: 25, outage: { from: 60_000, to: 100_000 }, may: { p95: 5, muted: 0 } },
  { name: "sleep 20 s with the clock stopped", route: "server", ...relay, sleep: { from: 60_000, to: 80_000, clockLostMs: 20_000 }, may: { p95: 5, muted: 1.5 } },
  { name: "leader change, 110 ppm", route: "server", ...relay, lastsMs: 300_000, leaders: [{ at: 60_000, ppm: 110, blindMs: 1000 }], may: { p95: 5, muted: 0 } },
  { name: "two leader changes", route: "server", ...relay, lastsMs: 300_000, leaders: [{ at: 60_000, ppm: 110, blindMs: 1000 }, { at: 180_000, ppm: -70, blindMs: 1000 }], may: { p95: 5, muted: 0 } },
  // No ping can tell a path that was always 50 ms longer one way from a clock 25 ms off.
  { name: "lopsided path from the start", route: "wifi", up: 56, down: 6, jitter: 3, may: { p95: 26.5, muted: 0 } },
  { name: "lopsided path for 14 min", route: "wifi", up: 6, down: 6, jitter: 3, asym: { at: 60_000, ms: 50 }, lastsMs: 900_000, may: { p95: 26.5, muted: 0 } },
  { name: "relay with a dozing radio", route: "server", ...relay, dozeMs: 14, may: { p95: 5, muted: 0 } },
  { name: "relay, spikes on one leg", route: "server", up: 22, down: 22, jitter: 8, spikeP: 0.45, spike: 110, spikeLeg: 0, may: { p95: 5, muted: 0 } },
  { name: "clock step +12 ms on relay", route: "server", ...relay, step: { at: 70_000, ms: 12 }, may: { p95: 12, muted: 0 } },
  { name: "rate wanders 0 to 40 ppm", route: "server", ...relay, lastsMs: 600_000, rates: [{ at: 120_000, ppm: 20 }, { at: 300_000, ppm: 20 }], may: { p95: 5, muted: 0 } },
];

const bursts = Array.from({ length: 6 }, (_, i) => ({ from: 40_000 + i * 45_000, to: 40_000 + i * 45_000 + [3_000, 10_000, 20_000][i % 3] }));

for (const pace of ["adaptive", "today"] as Pace[]) {
  for (const sc of ORIGINAL) {
    part(`${pace}: ${sc.name}`, () => {
      const r = worst(sc, pace);
      check((!!sc.step || (r.meanP95 < LIMITS[pace].mean && r.p95 <= LIMITS[pace].p95)) && r.resets === (sc.step ? 1 : 0) && r.falseWarned === 0 && r.warned === 0 && r.muted === 0, `${pace}: ${sc.name}: ${line(r)}`);
      if (sc.step && pace === "adaptive") check(r.recoverMs <= 5000, `${pace}: ${sc.name}: back within 5 ms after ${r.recoverMs} ms`);
    });
  }
}
for (const { may, ...sc } of HELD_OUT) {
  part(sc.name, () => {
    const r = worst(sc, "adaptive");
    check(r.p95 < may.p95 && r.warned === 0 && r.muted <= may.muted && r.missed === 0, `${sc.name}: ${line(r)}`);
  });
}

part("a rate fitted by luck", () => {
  // A few slots can line up on a rate no phone has, and band time then runs away with no warning. Of 2500 seeds, these did the most harm.
  const r = worst(ORIGINAL.find((sc) => sc.name === "server relay jitter")!, "today", [571, 2152, 1318, 1258, 501, 1200, 1686, 1788, 135, 1876]);
  check(r.max <= 10 && r.warned === 0 && r.muted === 0, `today: server relay jitter, the 10 hardest paths: ${line(r)}`);
});

for (const pace of ["adaptive", "today"] as Pace[]) {
  part(`${pace}: warming up`, () => {
    const r = worst({ name: "", route: "server", ...home, dozeMs: 7, warmsPpm: 20, stampEveryMs: 1, lastsMs: 30 * 60_000 }, pace, [1, 2, 3]);
    check(r.p95 < (pace === "adaptive" ? 2 : 5) && r.max <= 10 && r.resets === 0 && r.warned === 0 && r.muted === 0, `${pace}: 30 minutes while the phone warms from 0 to 20 ppm: ${line(r)}`);
  });
  part(`${pace}: busy server`, () => {
    const r = worst({ name: "", route: "server", ...home, driftPpm: 15, stampEveryMs: 1, lastsMs: 330_000, busy: { bursts, least: 10, most: 30 } }, pace);
    check(r.p95 <= 5 && r.resets === 0 && r.warned === 0 && r.muted === 0, `${pace}: a server 10 to 30 ms late in bursts: ${line(r)}`);
  });
  part(`${pace}: whole-ms stamps`, () => {
    const r = worst({ name: "", route: "server", up: 3, down: 3, jitter: 2, spikeP: 0.01, spike: 20, driftPpm: -30, stampEveryMs: 1, lastsMs: 600_000 }, pace);
    check(r.p95 < 2 && r.resets === 0 && r.warned === 0 && r.muted === 0, `${pace}: whole-ms stamps on an 8 ms round trip: ${line(r)}`);
  });
}

// ------------------------------------------------------------------------------- one clock, fed by hand

/** A ping of `rtt` ms heard at `at`, from a band clock `offset` ms ahead. */
const ping = (at: number, rtt: number, offset: number): Ping => ({ t0: local(at - rtt), t1: local(at), band: band(at - rtt / 2 + offset) });
const feed = (clock: Clock, pings: Ping[], grid: Grid | null = null) => pings.reduce((c, p) => T.addPing(c, p, grid), clock);
const steady = (from: number, count: number, everyMs: number, offset: number) => Array.from({ length: count }, (_, i) => ping(from + i * everyMs, 10, offset));
const settledAt = (offset: number) => feed(T.newClock(), steady(100, 60, 100, offset));
const offsetAt = (clock: Clock, at: number) => T.bandNow(clock, local(at))! - at;

part("a late ping", () => {
  const before = settledAt(5000);
  const late = T.addPing(before, { t0: local(6200), t1: local(6500), band: band(6490 + 5000) }, null);
  check(Math.abs(offsetAt(late, 6500) - 5000) < 0.1 && late.resets === 0, `a ping 285 ms late on the way out moves band time ${f(Math.abs(offsetAt(late, 6500) - 5000))} ms`);
});

part("one stray stamp", () => {
  const before = feed(settledAt(5000), steady(8000, 40, 2000, 5000));
  const after = feed(T.addPing(before, ping(88_000, 10, 5500), null), steady(90_000, 1, 2000, 5000));
  check(after.resets === 0 && Math.abs(offsetAt(after, 90_000) - 5000) < 0.1 && T.nextPingMs(after, local(90_000), 1) === 3920, `one ping stamped 500 ms off between good ones costs nothing (${after.resets} resets)`);
});

part("whole-ms stamps at both ends", () => {
  const run = (clock: Clock) => {
    for (let i = 0; i < 600; i += 1) {
      const sent = 1000 + i * 137 + hash(1, i, 1);
      clock = T.addPing(clock, { t0: local(Math.floor(sent)), t1: local(Math.floor(sent + 0.2)), band: band(Math.floor(sent + 0.1 + 5000.5)) }, null);
    }
    return clock.resets;
  };
  const [slack, none] = [run(T.newClock()), run(T.newClock(0))];
  check(slack === 0 && none > 0, `stamps cut to whole ms never clash (${slack} resets, ${none} with no slack)`);
});

part("the rate turns", () => {
  // Bounds up to 10 minutes old fit the old rate, not the new one. Picked from about 5400 paths, for what goes wrong when the old ones stay.
  for (const { seed, turnsAt, ppm } of [{ seed: 719, turnsAt: 1_000_000, ppm: 80 }, { seed: 479, turnsAt: 1_000_000, ppm: 80 }, { seed: 100_383, turnsAt: 600_000, ppm: -60 }, { seed: 35, turnsAt: 1_000_000, ppm: 80 }, { seed: 652, turnsAt: 1_000_000, ppm: 80 }]) {
    const offset = (t: number) => 5000 + ppm * 1e-6 * (Math.min(t, turnsAt) - Math.max(0, t - turnsAt));
    let clock = T.newClock();
    let off = 0;
    for (let i = 0; i < 24 + (turnsAt + 400_000) / 5000; i += 1) {
      const t = i < 24 ? i * 100 : (i - 20) * 5000;
      const up = 5 + 35 * hash(seed, i, 1);
      const back = t + up + 5 + 35 * hash(seed, i, 2);
      clock = T.addPing(clock, { t0: local(t), t1: local(back), band: band(t + up + offset(t + up)) }, null);
      if (t > turnsAt) off = Math.max(off, Math.abs(offsetAt(clock, back) - offset(back)));
    }
    check(off < 13 && clock.resets === 0, `a ${ppm} ppm rate that turns to ${-ppm} after ${turnsAt / 60_000 | 0} minutes: the old bounds go (at most ${f(off)} ms off, ${clock.resets} resets)`);
  }
});

part("a lopsided first ping", () => {
  let worstMiss = 0;
  for (let seed = 1; seed <= 300; seed += 1) {
    let clock = T.newClock();
    let narrowest = Infinity;
    for (let i = 0; i < 40 && !T.settled(clock); i += 1) {
      const up = 2 + 60 * hash(seed, i, 1);
      const down = 2 + 60 * hash(seed, i, 2);
      narrowest = Math.min(narrowest, up + down);
      const sent = 1000 + i * 130;
      clock = T.addPing(clock, { t0: local(sent), t1: local(sent + up + down), band: band(sent + up + 5000) }, null);
    }
    worstMiss = Math.max(worstMiss, Math.abs(offsetAt(clock, clock.points[clock.points.length - 1].at) - 5000) - narrowest / 2);
  }
  check(worstMiss <= 0.01, `the first band time served is never further off than half the fastest round trip (worst ${f(worstMiss)} ms past it, 300 paths)`);
});

part("the anchor changes", () => {
  const before = settledAt(5000);
  for (const [name, change] of [["newAnchor", T.newAnchor], ["softResync", T.softResync]] as const) {
    const after = change(before);
    const at = local(6200);
    check(
      T.settled(after) && !T.muted(after, at) && T.confidence(after, at) === "synced" && T.bandNow(after, at) === T.bandNow(before, at),
      `${name} keeps the click and band time going`,
    );
    check(T.nextPingMs(after, at, 1) === 80, `${name} asks for a ping every 80 ms (${T.nextPingMs(after, at, 1)})`);
    const three = feed(after, steady(6200, 3, 80, 5012));
    const four = feed(three, steady(6440, 1, 80, 5012));
    check(Math.abs(offsetAt(three, 6900) - 5000) < 0.1 && offsetAt(four, 6900) > 5000.3, `${name}: band time moves only once 4 fresh pings agree`);
  }
  const slept = T.rebase(before);
  check(!T.settled(slept) && T.muted(slept, local(6200)) && T.confidence(slept, local(6200)) === "syncing", "rebase is Syncing until it settles again");
});

part("pace", () => {
  let clock = T.newClock();
  check(T.nextPingMs(clock, local(0), 1) === 80, "a new clock pings every 80 ms");
  clock = settledAt(5000);
  const pair = (c: Clock, at: number) => [T.nextPingMs(c, local(at), 2), T.nextPingMs(c, local(at), 3)].join(" + ");
  check(pair(clock, 6100) === "80 + 1920", `a settled clock pings in pairs every 2 s (${pair(clock, 6100)})`);
  clock = feed(clock, steady(8000, 40, 2000, 5000));
  check(pair(clock, 86_100) === "80 + 3920", `one with a fitted rate, every 4 s (${pair(clock, 86_100)})`);
});

part("pings that never agree", () => {
  let clock = settledAt(5000);
  const says: string[] = [];
  let quick = 0;
  for (let i = 0; i < 400; i += 1) {
    const at = 6200 + i * 100;
    clock = T.addPing(clock, ping(at, 4, 5000 + (i % 2 ? 45 : -45)), null);
    says.push(T.confidence(clock, local(at + 1)));
    if (T.nextPingMs(clock, local(at), 1) === 80) quick += 1;
  }
  check(says.slice(0, 20).every((s) => s === "synced") && says.slice(21).every((s) => s === "out-of-sync"), `pings 45 ms either side say Out of sync after 2 s, not before (from ping ${says.indexOf("out-of-sync")})`);
  check(T.muted(clock, local(46_200)), "and the click is quiet");
  check(T.settled(clock), "the clock never goes back to Syncing");
  check(quick <= 60 && !T.wantsPings(clock), `quick pings stop when they do not help (${quick} of 400)`);
  const back = feed(clock, steady(46_300, 12, 100, 5000));
  check(T.confidence(back, local(47_401)) === "out-of-sync", "1 s of good pings is too soon to take the warning back");
  check(T.confidence(feed(back, steady(47_500, 24, 100, 5000)), local(49_801)) === "synced", "3.5 s of good pings takes it back");
  const loose = feed(clock, [ping(46_300, 10, 5000), ...steady(46_400, 40, 100, 5000).map((p) => ping(p.t1, 60, 5000))]);
  const bound = T.errorBound(loose, local(50_301));
  check(bound > 20 && bound < 35 && T.confidence(loose, local(50_301)) === "out-of-sync", `4 s of pings good to ${f(bound)} ms are not good enough to take it back`);
  clock = settledAt(5000);
  let quiet = 0;
  for (let i = 0; i < 200; i += 1) {
    clock = T.addPing(clock, ping(6200 + i * 100, 4, 5000 + (i % 2 ? 12 : -12)), null);
    if (T.confidence(clock, local(6201 + i * 100)) !== "synced") quiet += 1;
  }
  check(quiet === 0, `pings 12 ms either side never warn or mute (${quiet} of 200)`);
});

part("every other ping disagrees from the start", () => {
  // Each half agrees with itself, so a clock that forgets a clash at the next good ping settles on one half and says Synced.
  const run = (apart: number) => {
    let clock = T.newClock();
    const says: string[] = [];
    let loud = 0;
    for (let i = 0; i < 60; i += 1) {
      const at = i < 40 ? 100 + i * 100 : 4000 + (i - 39) * 5000;
      clock = T.addPing(clock, ping(at, 40, 5000 + (i % 2 ? apart : -apart)), null);
      says.push(T.confidence(clock, local(at + 1)));
      if (!T.muted(clock, local(at + 1))) loud += 1;
    }
    return { clock, says, loud };
  };
  const far = run(45);
  const from = far.says.indexOf("out-of-sync");
  check(from > 0 && from <= 30 && far.says.slice(from).every((s) => s === "out-of-sync") && !far.says.includes("synced"), `pings 45 ms either side from the first one: Syncing, then Out of sync for good (from ping ${from + 1}, ${far.says.filter((s) => s === "synced").length} said Synced)`);
  check(far.loud === 0, `and the click never plays (${far.loud} of 60)`);
  const back = feed(far.clock, steady(109_000, 36, 100, 5000));
  check(T.confidence(back, local(112_501)) === "synced", "3.5 s of good pings takes it back");
  const near = run(22);
  check(!near.says.includes("out-of-sync") && near.says.slice(30).every((s) => s === "synced"), `pings 22 ms either side only settle later, and never warn (Synced from ping ${near.says.indexOf("synced") + 1})`);
});

part("pings that disagree at random", () => {
  // A few in a row land on the same side by chance. That is no reason to believe them.
  let calm = 0;
  let loud = 0;
  for (let seed = 1; seed <= 200; seed += 1) {
    let clock = T.newClock();
    for (let i = 0; i < 300; i += 1) {
      const at = 100 + i * 100;
      clock = T.addPing(clock, ping(at, 20 + 20 * hash(seed, i, 1), 5000 + (hash(seed, i, 2) < 0.5 ? 45 : -45)), null);
      if (i >= 100 && !T.muted(clock, local(at + 1))) loud += 1;
    }
    if (T.confidence(clock, local(30_001)) !== "out-of-sync") calm += 1;
  }
  check(calm <= 2 && loud <= 600, `pings 45 ms to a random side end in Out of sync (${200 - calm} of 200 runs), and the click is quiet from 10 s on (${f((100 * loud) / 40_000)}% not)`);
});

part("two stray stamps", () => {
  // 3 good pings apart, 2 s each: near enough to doubt, and quick pings clear it before anything warns.
  let clock = feed(settledAt(5000), steady(8000, 40, 2000, 5000));
  clock = feed(clock, [ping(88_000, 10, 5500), ...steady(90_000, 3, 2000, 5000), ping(96_000, 10, 5500)]);
  const says: string[] = [];
  for (let at = 96_080; at < 99_000; ) {
    clock = feed(clock, steady(at, 1, 80, 5000));
    says.push(T.muted(clock, local(at)) ? "muted" : T.confidence(clock, local(at)));
    at += T.nextPingMs(clock, local(at), 1);
  }
  check(says.every((s) => s === "synced") && says.length >= 12 && clock.resets === 0, `two stamps 500 ms off within 5 pings: quick pings, no warning, no silence (${says.join(",")})`);
});

part("a coarse anchor", () => {
  const run = (clock: Clock) => {
    for (let i = 0; i < 600; i += 1) {
      const sent = 1000 + i * 137;
      clock = T.addPing(clock, { t0: local(sent), t1: local(sent + 4), band: band(Math.floor((sent + 2) / 20) * 20 + 10) }, null);
    }
    return clock.resets;
  };
  const [plain, wide] = [run(T.newClock()), run(T.newClock(21))];
  check(plain > 0 && wide === 0, `newClock(eps) sets the slack for an anchor that stamps every 20 ms (${plain} resets at 2 ms, ${wide} at 21)`);
});

part("any input", () => {
  const ODD = [NaN, Infinity, -Infinity, 1e300, -1e300, Number.MAX_VALUE, undefined as unknown as number, null as unknown as number, "5" as unknown as number];
  const INPUTS = 1000;
  let broken = 0;
  let took = 0;
  let grew = 0;
  let first = "";
  for (let seed = 1; seed <= INPUTS; seed += 1) {
    const r = (i: number, salt: number) => hash(seed, i, salt);
    let clock = T.newClock();
    let at = r(0, 1) < 0.5 ? 0 : 1.8e12;
    const offset = (r(0, 2) - 0.5) * 1e13;
    for (let i = 1; i <= 60; i += 1) {
      at += r(i, 3) < 0.05 ? r(i, 4) * 1e7 : r(i, 4) * 3000;
      const rtt = r(i, 5) * (r(i, 6) < 0.1 ? 60_000 : 100);
      let p = { t0: local(at), t1: local(at + rtt), band: band(at + offset + r(i, 7) * rtt) };
      const kind = r(i, 8);
      let malformed = false;
      if (kind < 0.12) {
        p = { ...p, [(["t0", "t1", "band"] as const)[Math.floor(r(i, 9) * 3)]]: ODD[Math.floor(r(i, 10) * ODD.length)] };
        malformed = true;
      } else if (kind < 0.2) {
        p = { ...p, t0: p.t1, t1: local(p.t0 - 1) };
        malformed = true;
      } else if (kind < 0.25) p = { ...p, band: band(p.band + (r(i, 11) - 0.5) * 1e6) };
      else if (kind < 0.3) p = { t0: local(p.t0 - 50_000), t1: local(p.t1 - 50_000), band: p.band };
      if (r(i, 12) < 0.02) clock = [T.rebase, T.newAnchor, T.softResync][Math.floor(r(i, 13) * 3)](clock);
      const next = T.addPing(clock, p, null);
      if (malformed && next !== clock) took += 1;
      clock = next;
      for (const later of [0, 700, 1e9]) {
        const when = local(at + rtt + later);
        const bound = T.errorBound(clock, when);
        const now = T.bandNow(clock, when);
        const wait = T.nextPingMs(clock, when, i);
        const ok = bound >= 0 && (T.settled(clock) ? Number.isFinite(bound) && Number.isFinite(clock.spread) && now !== null : bound === Infinity) && (now === null || Number.isFinite(now)) && wait >= 80 && wait <= 4000;
        if (!ok && !broken++) first = ` (first: seed ${seed} ping ${i}, bound ${bound}, band ${now}, wait ${wait})`;
      }
      if (clock.points.length > 48 || clock.buckets.length > 61 || clock.clashes.length > 1) grew += 1;
    }
  }
  check(broken === 0, `${INPUTS} random runs of 60 pings: the error bound is never NaN or negative, and finite once settled${first}`);
  check(took === 0, `a ping with a missing, endless or backward time changes nothing (${took} did)`);
  check(grew === 0, `the clock keeps at most 48 pings and 61 slots (${grew} times over)`);
});

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("check:interval-clock passed");
