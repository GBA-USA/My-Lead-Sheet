/**
 * check:live-scroll-sync. The leader's Scroll pill and speed act on every phone of a Band Live session.
 *
 * First without a browser: the reducer's cases, then 500 seeded random walks of real `gigSync` phones and the real
 * `worker/room-relay.ts`, over links that lose, delay and reorder and room sockets that go down. Each walk has one
 * hand-off, one take-over and a phone that joins late, and holds S1 to S4 of the plan. `SEED=<n>` runs other walks.
 *
 * Then three phones, each its own headless Chrome, through the real Worker. Lee, a plain member, leads. Mo and Ana, the
 * band's admin, follow. The band setting is off unless a case turns it on. `ONLY=start-all,walks` runs some of the cases,
 * and `SHOTS=<folder>` keeps the screenshots of the widths case.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { BandMs } from "../src/band-time.ts";
import type { GigState, Op } from "../src/gig-state.ts";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

type Json = Record<string, any>;
type Reply = { status: number; body: Json };

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const band = (ms: number) => ms as BandMs;

const only = process.env.ONLY?.split(",");
const wanted = (name: string) => !only || only.some((start) => name.startsWith(start));
let failed = 0;
let where: () => Promise<string> = async () => "";
async function check(name: string, run: () => Promise<string | void> | string | void) {
  if (!wanted(name)) return;
  const from = Date.now();
  try {
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""} [${((Date.now() - from) / 1000).toFixed(1)} s]`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
    const at = await where().catch(() => "?");
    if (at) console.log(`     the phones were at ${at}`);
  }
}

// ---------------------------------------------------------------- without a browser

type Gig = typeof import("../src/gig-state.ts");
type Model = typeof import("../src/gig-live-model.ts");
type Fanout = typeof import("../src/leader-fanout.ts");
type Relay = typeof import("../worker/room-relay.ts");

const bundled = await build({
  stdin: {
    contents: `export * as G from "./src/gig-state.ts"; export * as M from "./src/gig-live-model.ts"; export * as F from "./src/leader-fanout.ts"; export * as R from "./worker/room-relay.ts";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  external: ["cloudflare:*"],
  logLevel: "silent",
});
const file = join(mkdtempSync(join(tmpdir(), "check-live-scroll-sync-")), "pure.mjs");
writeFileSync(file, bundled.outputFiles[0].text);
const { G, M, F, R } = (await import(pathToFileURL(file).href)) as { G: Gig; M: Model; F: Fanout; R: Relay };

const LEAD = 150;
const PLAN = { gigId: "gig-pure", order: ["a", "b", "c", "d"], leader: "lee", admin: "ana", backup: "sam", lineup: ["lee", "ana", "sam", "mo", "gus"], route: "auto" as const, scrollAlong: false };
type Body = Op extends infer O ? (O extends Op ? Omit<O, "opId" | "epoch"> : never) : never;
let ops = 0;
const reduceAs = (state: GigState, body: Body, now: number, by = state.leader) =>
  G.reduce(state, { ...body, opId: `op-${(ops += 1)}`, epoch: state.epoch } as Op, { by, now: band(now), lead: LEAD });
/** The state after the change, which must be taken. */
function took(state: GigState, body: Body, now: number): GigState {
  const out = reduceAs(state, body, now);
  assert.ok(out.ok, `${body.kind} is taken (${js(out)})`);
  return out.state;
}
const refusal = (state: GigState, body: Body, now: number, by?: string) => {
  const out = reduceAs(state, body, now, by);
  return out.ok ? "taken" : out.refused;
};
const placeAt = (state: GigState, t: number) => G.position(state, band(t)).scroll?.planSec ?? null;
const START: Body = { kind: "scrollStart", version: null, rate: 1, fromSec: 12 };
const STOP: Body = { kind: "scrollStop" };
const COUNT_IN: Body = { kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 };
const fresh = (scrollAlong = false) => G.startGig({ ...PLAN, scrollAlong, now: band(0) });

await check("reducer: scrollStart is taken with the band setting off", () => {
  const state = took(fresh(), START, 1_000);
  assert.equal(placeAt(state, 1_000 + LEAD + 2_000), 14, "2 s after it lands the chart is 2 s further on");
  assert.equal(placeAt(state, 1_000 + LEAD - 1), null, "and nothing runs before it lands");
});

await check("reducer: scrollStop ends a running scroll and leaves the click; with no scroll it is not-running", () => {
  assert.equal(refusal(fresh(), STOP, 1_000), "not-running");
  const clicking = took(fresh(), COUNT_IN, 0);
  const running = took(clicking, START, 5_000);
  const stopped = took(running, STOP, 9_000);
  assert.notEqual(placeAt(stopped, 9_000 + LEAD - 1), null, "it runs until the stop lands");
  assert.equal(placeAt(stopped, 9_000 + LEAD), null, "and is stopped at the op's time");
  assert.deepEqual(G.latest(stopped.click), G.latest(running.click), "the click goes on");
  assert.equal(refusal(stopped, STOP, 12_000), "not-running", "a second stop has nothing to stop");
});

await check("reducer: scrollStop takes back a start still waiting for its bar line", () => {
  const clicking = took(fresh(), COUNT_IN, 0);
  const waiting = took(clicking, START, 5_000);
  const lands = G.latest(waiting.scroll)!.startAt;
  assert.ok(lands > 5_000 + LEAD, "the start waits");
  const stopped = took(waiting, STOP, 5_010);
  for (const t of [lands - 1, lands, lands + 5_000]) assert.equal(placeAt(stopped, t), null, `nothing runs at ${t}`);
});

/** A leader's session over one state, as `scrollPace` and `scrollFrom` use it. */
function sessionOver(state: GigState, leading = true) {
  const session = { now: 0, state, sent: [] as Body[], view: () => ({ state: session.state, leading }), bandNow: () => band(session.now), tap: (body: Body) => {
    session.sent.push(body);
    const out = reduceAs(session.state, body, session.now);
    if (out.ok) session.state = out.state;
    return out;
  } };
  return session as typeof session & Parameters<Model["scrollFrom"]>[0] & Parameters<Model["scrollPace"]>[0];
}

await check("reducer: a rate change keeps the place, with the click stopped and running, and quick taps add up", () => {
  for (const clicking of [false, true]) {
    const session = sessionOver(took(clicking ? took(fresh(), COUNT_IN, 0) : fresh(), START, 5_000));
    session.now = 20_000;
    const before = session.state;
    M.scrollPace(session, 1.05);
    session.now += 40;
    M.scrollPace(session, 1.1);
    assert.equal(session.sent.length, 2);
    const last = G.latest(session.state.scroll)!;
    assert.equal(last.rate, 1.1);
    assert.ok(Math.abs(placeAt(session.state, last.startAt)! - placeAt(before, last.startAt)!) < 0.02, `no jump as it lands, click ${clicking}`);
    assert.ok(Math.abs(placeAt(session.state, last.startAt + 10_000)! - placeAt(before, last.startAt)! - 11) < 0.02, "then 11 s of song in 10 s");
    for (let t = session.now; t < last.startAt + 1_000; t += 10) assert.ok(placeAt(session.state, t + 10)! > placeAt(session.state, t)!, `it never stands still or goes back, click ${clicking}`);
  }
  const follower = sessionOver(took(fresh(), START, 5_000), false);
  follower.now = 9_000;
  M.scrollPace(follower, 1.2);
  assert.equal(follower.sent.length, 0, "a follower's speed sends nothing");
  const stopped = sessionOver(fresh());
  M.scrollPace(stopped, 1.2);
  assert.equal(stopped.sent.length, 0, "and neither does the leader's with no scroll running");
});

await check("reducer: a count-in starts the scroll only with the setting on, and with it off leaves a running one alone", () => {
  assert.equal(G.latest(took(fresh(), COUNT_IN, 0).scroll), null, "off: no scroll starts");
  assert.notEqual(G.latest(took(fresh(true), COUNT_IN, 0).scroll), null, "on: it starts");
  const running = took(fresh(), START, 1_000);
  const counted = took(running, COUNT_IN, 6_000);
  assert.equal(placeAt(counted, 12_000), placeAt(running, 12_000), "off: the band's scroll goes on where it was");
});

await check("reducer: stop ends both the click and the scroll", () => {
  const stopped = took(took(took(fresh(), COUNT_IN, 0), START, 5_000), { kind: "stop" }, 9_000);
  assert.equal(G.latest(stopped.click), null);
  assert.equal(G.latest(stopped.scroll), null);
});

await check("reducer: a follower's start or stop is refused, the admin's and the backup's too", () => {
  const running = took(fresh(), START, 1_000);
  for (const by of ["mo", "ana", "sam"]) for (const body of [START, STOP]) assert.equal(refusal(running, body, 5_000, by), "not-allowed", `${by} ${body.kind}`);
});

await check("places: every phone is given the step in force, at the leader's place, and a jump on its way a little early", () => {
  const started = took(fresh(), START, 1_000);
  const lands = 1_000 + LEAD;
  const at = (state: GigState, t: number) => M.bandStep(state, band(t));
  assert.equal(at(fresh(), 5_000), null, "nothing while the band's scroll is stopped");
  assert.equal(at(started, lands - 1), null, "nor before its start lands");
  const step = at(started, 30_000)!;
  assert.deepEqual([step.fromSec, step.startAt, step.rate], [12, lands, 1], "a late phone gets the step that started it");
  assert.equal(at(started, 60_000)!.key, step.key, "one step keeps one key");
  const paced = sessionOver(started);
  paced.now = 30_000;
  M.scrollPace(paced, 1.2);
  assert.equal(at(paced.state, 30_000 + LEAD - 1)!.key, step.key, "a new speed takes over only as it lands");
  assert.equal(at(paced.state, 30_000 + LEAD)!.rate, 1.2);
  const dragged = sessionOver(started);
  dragged.now = 30_000;
  M.scrollFrom(dragged, 80);
  assert.equal(dragged.sent.length, 1, "the leader's drag is sent with the band setting off");
  assert.equal(at(dragged.state, 30_010)!.fromSec, 80, "and moves the phones as it arrives");
});

// ---- the walks

/** mulberry32 */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
type Message = { kind: string; [key: string]: unknown };

/** One walk. Gives how it ended, or throws at the first broken rule. */
function walk(seed: number) {
  const roll = random(seed);
  const chance = (p: number) => roll() < p;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)];
  let now = 10_000;
  let starts = 0;
  let steps = 0;
  const row = { leader: PLAN.leader, lineup: js(PLAN.lineup), status: "planned", state: js(G.startGig({ ...PLAN, now: band(now) })) };
  const opIds = new Set<unknown>();
  const sql = {
    exec(query: string, ...args: unknown[]) {
      if (/^SELECT leader/.test(query)) return { toArray: () => [row] };
      if (/^UPDATE gigs SET state = \?/.test(query)) row.state = args[0] as string;
      if (/^SELECT 1 FROM gig_ops/.test(query)) return { toArray: () => (opIds.has(args[1]) ? [1] : []) };
      if (/^INSERT INTO gig_ops/.test(query)) opIds.add(args[1]);
      return { toArray: () => [] };
    },
  } as unknown as Parameters<Relay["gigRelay"]["take"]>[0];

  type Phone = ReturnType<typeof phoneFor>;
  const phones: Phone[] = [];
  /** Direct messages on their way: any may be lost, and they arrive in any order. */
  let air: { to: string; message: unknown }[] = [];
  const clone = <T>(value: T): T => JSON.parse(js(value));

  /** Every stop a leader made: whose stretch of leading it was in, and the starts it ended. */
  const stops = new Map<string, { epoch: number; leader: string; ended: Set<string> }>();
  let revived = 0;

  function phoneFor(me: string) {
    const roomListeners = new Set<(message: Message) => void>();
    const up: Message[] = [];
    const down: Message[] = [];
    const linkListeners = new Set<(message: unknown) => void>();
    const room = {
      state: "open" as "open" | "down",
      send(message: object) {
        if (room.state !== "open") return false;
        up.push(clone(message) as Message);
        return true;
      },
      listen(cb: (message: Message) => void) {
        roomListeners.add(cb);
        return () => void roomListeners.delete(cb);
      },
    };
    // One link per phone, which carries what it says to every other phone.
    const link = {
      route: "wifi" as const, state: "open" as const, reason: null, ping: () => Promise.reject(new Error("no-pong")), close() {},
      send(message: unknown) {
        for (const other of phones) if (other.me !== me) air.push({ to: other.me, message: clone(message) });
      },
      onMessage(cb: (message: unknown) => void) {
        linkListeners.add(cb);
        return () => void linkListeners.delete(cb);
      },
    };
    const held = new Set<string>();
    const seen = () => {
      const state = phone.sync?.state();
      if (!state) return;
      const showing = G.latest(state.scroll)?.version ?? null;
      for (const id of held) {
        const stop = stops.get(id)!;
        if (showing === null || !stop.ended.has(showing)) continue;
        // S3. The one way back is a later stretch of leading by a phone the stop never reached.
        const taker = !state.recentOps.includes(id) && (state.epoch > stop.epoch || (state.epoch === stop.epoch && state.leader !== stop.leader));
        assert.ok(taker, `S3: ${me} held stop ${id} (epoch ${stop.epoch}, ${stop.leader}) and shows ${showing} again, from ${state.leader} at epoch ${state.epoch}`);
        held.delete(id);
        revived += 1;
      }
      for (const id of state.recentOps) if (stops.has(id)) held.add(id);
    };
    const phone = {
      me, room, up, down,
      sync: undefined as unknown as ReturnType<Fanout["gigSync"]>,
      hearRoom: (message: Message) => roomListeners.forEach((cb) => cb(message)),
      hearLink: (message: unknown) => linkListeners.forEach((cb) => cb(message)),
    };
    phone.sync = F.gigSync({ me, gigId: PLAN.gigId, room, links: () => [link as never], bandNow: () => band(now), lead: () => LEAD, onChange: seen });
    phone.sync.relink();
    return phone;
  }

  /** The room reads one thing a phone sent, and answers on the sockets that are up. */
  function serve(phone: Phone) {
    const message = phone.up.shift();
    if (!message) return;
    if (message.kind === "gig-state") return void phone.down.push(clone(R.gigRelay.copy(sql, PLAN.gigId)) as Message);
    const taken = R.gigRelay.take(sql, PLAN.gigId, phone.me, message as never, now);
    if (taken.stored) for (const other of phones) other.room.state === "open" && other.down.push(clone(taken.copy) as Message);
    else phone.down.push({ kind: "gig-refused", opId: (message.op as Op | undefined)?.opId ?? null, refused: taken.refused });
  }
  function hear(phone: Phone) {
    const message = phone.down.shift();
    if (message) phone.hearRoom(message);
  }
  function drop(phone: Phone) {
    phone.room.state = "down";
    phone.up.length = phone.down.length = 0;
    phone.hearRoom({ kind: "room-down" });
  }
  function reconnect(phone: Phone) {
    phone.room.state = "open";
    phone.hearRoom({ kind: "hello" });
  }

  function tap(phone: Phone, body: Body) {
    const before = phone.sync.state()!;
    const op = { ...body, opId: `w${(steps += 1)}`, epoch: before.epoch } as Op;
    if (body.kind === "scrollStop") {
      const ended = new Set([...Array(starts).keys()].map((n) => `s${n + 1}`));
      stops.set(op.opId, { epoch: before.epoch, leader: phone.me, ended });
    }
    const out = phone.sync.tap(op);
    if (!out.ok) stops.delete(op.opId);
    return out;
  }
  const leadMove = (): Body => {
    const at = roll();
    if (at < 0.4) return { kind: "scrollStart", version: `s${(starts += 1)}`, rate: 0.5 + roll(), fromSec: roll() * 100 };
    if (at < 0.7) return { kind: "scrollStop" };
    if (at < 0.78) return { kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 };
    if (at < 0.84) return { kind: "tempo", bpm: 90 + Math.floor(roll() * 60) };
    if (at < 0.92) return { kind: "stop" };
    return { kind: "goTo", key: pick(PLAN.order) };
  };
  const leads = (phone: Phone) => phone.sync.state()?.leader === phone.me;

  for (const me of ["lee", "ana", "sam", "mo"]) phones.push(phoneFor(me));
  for (const phone of phones) while (phone.up.length || phone.down.length) (serve(phone), hear(phone));

  const STEPS = 60;
  const handOffAt = 5 + Math.floor(roll() * 45);
  const takeOverAt = 5 + Math.floor(roll() * 45);
  const joinAt = 5 + Math.floor(roll() * 50);
  let handed = false;
  let taken = false;
  for (let step = 0; step < STEPS; step += 1) {
    now += Math.floor(roll() * 900) + 10;
    const at = roll();
    if (at < 0.45) {
      const leader = pick(phones.filter(leads).length ? phones.filter(leads) : phones);
      if (leads(leader)) tap(leader, leadMove());
    } else if (at < 0.6) {
      // S2: a phone that does not lead changes no one's scroll and sends nothing.
      const follower = pick(phones.filter((phone) => !leads(phone)));
      const waiting = [follower.up.length, air.length];
      const before = js(phones.map((phone) => phone.sync.state()?.scroll));
      if (follower.sync.state()) for (const body of [START, STOP, { kind: "stop" } as Body]) assert.deepEqual(tap(follower, body), { ok: false, refused: "not-allowed" }, "S2");
      assert.deepEqual([follower.up.length, air.length], waiting, "S2: nothing went out");
      assert.equal(js(phones.map((phone) => phone.sync.state()?.scroll)), before, "S2: no scroll changed");
    } else if (at < 0.7) {
      const phone = pick(phones);
      if (phone.room.state === "open") drop(phone);
      else reconnect(phone);
    }
    if (step >= handOffAt && !handed) {
      const from = phones.find(leads);
      const to = phones.find((phone) => phone.me === "mo")!;
      if (from && from !== to && tap(from, { kind: "handOff", to: "mo" }).ok) handed = true;
    }
    for (const phone of phones) if (phone.sync.state()?.handoff?.to === phone.me && chance(0.5)) tap(phone, { kind: "accept" });
    if (step >= takeOverAt && !taken) {
      const taker = phones.find((phone) => phone.me === (seed % 2 ? "ana" : "sam"))!;
      if (!leads(taker)) taken = tap(taker, { kind: "takeOver" }).ok;
    }
    if (step === joinAt) phones.push(phoneFor("gus"));
    // Some of what is on its way arrives, in any order on the air and in order on each socket, and some is lost.
    for (const phone of phones) {
      while (phone.up.length && chance(0.6)) serve(phone);
      while (phone.down.length && chance(0.6)) hear(phone);
    }
    for (let n = Math.floor(roll() * 6); n > 0 && air.length; n -= 1) {
      const [{ to, message }] = air.splice(Math.floor(roll() * air.length), 1);
      if (chance(0.7)) phones.find((phone) => phone.me === to)?.hearLink(message);
    }
  }

  // The signal comes back and everything still on its way arrives, the oldest direct messages last.
  for (const phone of phones) if (phone.room.state === "down") reconnect(phone);
  const settle = () => {
    for (let busy = true; busy; ) {
      busy = false;
      for (const phone of phones) while (phone.up.length || phone.down.length) (serve(phone), hear(phone), (busy = true));
      for (const { to, message } of air.splice(0).reverse()) (phones.find((phone) => phone.me === to)!.hearLink(message), (busy = true));
    }
  };
  settle();
  now += 5_000;

  const room = JSON.parse(row.state) as GigState;
  const leader = phones.find((phone) => phone.me === room.leader)!;
  assert.ok(leader && leads(leader), "the room's leader leads");
  const truth = leader.sync.state()!;
  const running = placeAt(truth, now);
  for (const phone of phones) {
    const state = phone.sync.state()!;
    const rule = phone.me === "gus" ? "S4" : "S1";
    assert.ok(state, `${rule}: ${phone.me} has the session`);
    assert.deepEqual(state.scroll, truth.scroll, `${rule}: ${phone.me}'s scroll is the leader's`);
    // Where the sheet is put, which is what the player sees.
    const step = M.bandStep(state, band(now));
    const place = step && step.fromSec + (step.rate * (now - step.startAt)) / 1000;
    if (running === null) assert.equal(place, null, `${rule}: ${phone.me} stands still`);
    else assert.ok(place !== null && Math.abs(place - running) < 1e-6, `${rule}: ${phone.me} is put at ${place}, the leader is at ${running}`);
  }
  assert.ok(handed && taken, "one hand-off and one take-over");
  return { running: running !== null, stops: stops.size, epochs: truth.epoch, revived };
}

await check("walks: 500 random walks hold S1 (all phones agree), S2 (a follower moves no one), S3 (a stop stays stopped) and S4 (a late phone is placed)", () => {
  const seed = Number(process.env.SEED ?? 20261228);
  const total = { walks: 0, running: 0, stops: 0, twoTakes: 0, revived: 0 };
  for (let i = 0; i < 500; i += 1) {
    try {
      const end = walk(seed + i);
      total.walks += 1;
      total.running += end.running ? 1 : 0;
      total.stops += end.stops;
      total.twoTakes += end.epochs >= 2 ? 1 : 0;
      total.revived += end.revived;
    } catch (error) {
      throw new Error(`SEED=${seed + i}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  assert.ok(total.running > 50 && total.running < 450, `walks end both ways (${total.running} running)`);
  assert.ok(total.stops > 1_000, `stops are common (${total.stops})`);
  return `SEED=${seed} to ${seed + 499}, ${js(total)}`;
});
