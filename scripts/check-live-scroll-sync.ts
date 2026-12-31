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

/** A leader's session over one state, as `moveScroll` uses it. */
function sessionOver(state: GigState, leading = true) {
  const session = { now: 0, state, sent: [] as Body[], view: () => ({ state: session.state, leading }), bandNow: () => band(session.now), tap: (body: Body) => {
    session.sent.push(body);
    const out = reduceAs(session.state, body, session.now);
    if (out.ok) session.state = out.state;
    return out;
  } };
  return session as typeof session & Parameters<Model["moveScroll"]>[0];
}

await check("reducer: a rate change keeps the place, with the click stopped and running, and quick taps add up", () => {
  for (const clicking of [false, true]) {
    const session = sessionOver(took(clicking ? took(fresh(), COUNT_IN, 0) : fresh(), START, 5_000));
    session.now = 20_000;
    M.moveScroll(session, { rate: 1.05 });
    session.now += 40;
    const before = session.state;
    M.moveScroll(session, { rate: 1.1 });
    assert.equal(session.sent.length, 2);
    const last = G.latest(session.state.scroll)!;
    assert.equal(last.rate, 1.1);
    const [due, got] = [placeAt(before, last.startAt)!, placeAt(session.state, last.startAt)!];
    assert.ok(Math.abs(got - due) < 0.02, `no jump as it lands, click ${clicking} (due ${due}, got ${got})`);
    assert.ok(Math.abs(placeAt(session.state, last.startAt + 10_000)! - placeAt(before, last.startAt)! - 11) < 0.02, "then 11 s of song in 10 s");
    for (let t = session.now; t < last.startAt + 1_000; t += 10) assert.ok(placeAt(session.state, t + 10)! > placeAt(session.state, t)!, `it never stands still or goes back, click ${clicking}`);
  }
  const follower = sessionOver(took(fresh(), START, 5_000), false);
  follower.now = 9_000;
  M.moveScroll(follower, { rate: 1.2 });
  assert.equal(follower.sent.length, 0, "a follower's speed sends nothing");
  const stopped = sessionOver(fresh());
  M.moveScroll(stopped, { rate: 1.2 });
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
  M.moveScroll(paced, { rate: 1.2 });
  assert.equal(at(paced.state, 30_000 + LEAD - 1)!.key, step.key, "a new speed takes over only as it lands");
  assert.equal(at(paced.state, 30_000 + LEAD)!.rate, 1.2);
  const dragged = sessionOver(started);
  dragged.now = 30_000;
  M.moveScroll(dragged, { fromSec: 80 });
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
    // Mo takes the offer once the room has it too. One taken off a direct link that the room never heard of is refused
    // there for good, which is so for every kind of change and older than the scroll's stop.
    for (const phone of phones) if (phone.sync.state()?.handoff?.to === phone.me && (JSON.parse(row.state) as GigState).handoff?.to === phone.me && chance(0.5)) tap(phone, { kind: "accept" });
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
  const atRoom = () => (JSON.parse(row.state) as GigState).leader;
  const agreed = () => phones.every((phone) => phone.sync.state()?.leader === atRoom());
  now += 5_000;

  const leader = phones.find((phone) => phone.me === atRoom())!;
  assert.ok(agreed() && leads(leader), `every phone and the room name one leader (${js(phones.map((phone) => [phone.me, phone.sync.state()?.leader, phone.sync.state()?.epoch]))}, room ${atRoom()})`);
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

// ---------------------------------------------------------------- three phones

const LIVE = ["start-all", "stop-all", "speed-all", "follower-pause", "follower-sends-nothing", "follower-alone", "next-song", "chart-end", "own-timing", "late-joiner", "count-in-setting", "no-signal-leader", "take-over", "take-it", "solo-unchanged", "widths"];
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const today = new Date();
const TODAY = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
const HOLD_MS = 700;
/** The largest gap allowed between any two phones' places. */
const NEAR_PX = 40;
const WIDTHS = [360, 390, 768, 884, 1024, 1280];
const THEMES = ["day", "stage"];
/** The strips of a phone in the session. */
const IN = ["leading", "syncing", "waiting", "synced"];

/** Polls `probe` until it gives a value, for at most `ms`. */
async function waitFor<T>(what: string, ms: number, probe: () => Promise<T | null | undefined | false> | T | null | undefined | false): Promise<T> {
  let last = "";
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) {
    try {
      const value = await probe();
      if (value) return value;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`${what}: not within ${ms / 1000} s${last ? ` (${last})` : ""}`);
}
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

/** Records each change to a gig this page sends, with its op id, and lets a case cut every line the page has. */
const LISTENER = `(() => {
  window.__sent = [];
  window.__lines = new Set();
  for (const line of [WebSocket, RTCDataChannel]) {
    const send = line.prototype.send;
    line.prototype.send = function (data) {
      const op = typeof data === "string" && data.match(/"op":\\{"kind":"(\\w+)".*?"opId":"([^"]+)"/);
      if (op) window.__sent.push({ kind: op[1], opId: op[2] });
      return send.call(this, data);
    };
  }
  for (const name of ["WebSocket", "RTCPeerConnection"]) {
    const Real = window[name];
    window[name] = class extends Real { constructor(...args) { super(...args); window.__lines.add(this); } };
  }
  window.__cut = () => { for (const line of window.__lines) line.close(); window.__lines.clear(); };
})();`;

const PILL = `document.querySelector(".live-nav .scroll-pill")`;
const PILL_ON = `${PILL}?.getAttribute("aria-pressed") === "true"`;
const FASTER = `document.querySelector('.gig-corners [aria-label="Scroll faster"]')`;
const SPEED = `document.querySelector('[aria-label="Scroll speed"]')`;
const METRONOME = `document.querySelector(".gig-stage .song-chrome-bar .metronome-pill")`;
const SHOWN = `((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible")`;
const control = (stage: string) => `document.querySelector('[data-stage=${js(stage)}]')`;
const TITLE = `document.querySelector(".sheet-name")?.textContent`;

if (LIVE.some(wanted)) {
  let apiBase = "";
  const sites: Site[] = await Promise.all(["lee", "mo", "ana"].map((who) => openSite(root, `check-live-scroll-sync-${who}`, () => apiBase, ["--autoplay-policy=no-user-gesture-required"])));
  // Every phone opens the first site's address, so the Worker has the one origin a real one has.
  const origin = sites[0].origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
  apiBase = base;

  const player = async (name: string, handle: string) => {
    const made = await passwordPlayer(base, origin, name, handle);
    const call = made.call.bind(made);
    return Object.assign(made, { post: async (path: string, body: object) => ok((await call(path, body, { "X-Song-Shape": "chordpro" })) as Reply, `${name}: ${path}`) });
  };
  type Player = Awaited<ReturnType<typeof player>>;
  type Session = { bandId: string; gigId: string };

  const phoneOn = async (site: Site, name: string) => {
    await appPage(site);
    await site.send("Network.enable");
    await site.send("Page.addScriptToEvaluateOnNewDocument", { source: LISTENER });
    const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
    const until = (expression: string, what: string, ms = 10_000) => waitFor(`${name}'s phone: ${what}`, ms, () => evaluate<boolean>(`!!(${expression})`));
    const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
    const button = (text: string, scope = "document") => `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;
    const strip = () => evaluate<string>(`document.querySelector(".gig-strip")?.dataset.strip ?? ""`);
    const signal = (offline: boolean) => site.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const phone = {
      site, name, evaluate, until, has, button, strip,
      go: (hash: string) => evaluate(`location.hash = ${js(hash)}`),
      /** A real touch in the middle of the control, so one that is covered or off the screen takes no tap. */
      async tap(target: string, what: string, ms = 10_000) {
        await until(`${SHOWN}(${target})`, what, ms);
        const at = await evaluate<{ x: number; y: number }>(`(() => { const r = ${target}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      },
      async hold(target: string, what: string) {
        await until(target, what);
        for (const type of ["pointerdown", "pointerup"]) {
          await evaluate(`${target}?.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
          await pause(HOLD_MS);
        }
      },
      async loseSignal() {
        await signal(true);
        await evaluate("window.__cut()");
      },
      findSignal: () => signal(false),
      size: (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: px < 700 ? 780 : px === 768 ? 1024 : 800, deviceScaleFactor: 1, mobile: px < 1100 }),
      async signIn(who: Player) {
        await site.send("Page.navigate", { url: `${origin}/#/songs` });
        await until(`document.readyState === "complete" && document.querySelector("#root")?.childElementCount`, "the app", 20_000);
        const post = (path: string, body: object) =>
          evaluate<{ status: number; body: Json }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
        const { salt } = (await post("/api/auth/password/salt", { handle: who.handle })).body;
        assert.equal((await post("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, `${who.name} signs in`);
        await evaluate(`(window.__old = true, localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)}), location.reload())`);
        await until(`!window.__old && document.querySelector(".shell-header")`, "the app, signed in", 20_000);
      },
      /** Into the session the way a player goes: Join gig when it is offered, and Click out loud the first time. */
      async into(gig: Session) {
        await phone.go(`#/gig/${gig.bandId}/${gig.gigId}/0`);
        let looked = 0;
        await waitFor(`${name}'s phone in the session`, 25_000, async () => {
          if (Date.now() - looked > 2_000) {
            looked = Date.now();
            await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
          }
          await evaluate(`(${button("Click out loud")} ?? ${button("Live", `document.querySelector(".gig-strip")`)})?.click()`);
          return IN.includes(await strip());
        });
        await until(`location.hash.startsWith(${js(`#/gig/${gig.bandId}/${gig.gigId}/`)}) && document.querySelector(".live-nav") && document.querySelector("#chord-section")`, "the gig's sheet");
      },
      synced: () => waitFor(`${name}'s phone to have the band's clock`, 20_000, async () => (await strip()) === "synced"),
      /** How far down the sheet is, in pixels. */
      place: () => evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`),
      /** How far down the sheet the middle of the screen is, where the scroll keeps the line being sung. Phones whose sheets
          differ in height, as with a menu open, agree here and not in `place`. */
      line: () => evaluate<number>(`((el) => el.scrollTop + el.clientHeight / 2)(document.getElementById("sheet-scroll"))`),
      /** The changes this phone sent, one for each op id, in order. */
      sent: async () => {
        const all = await evaluate<{ kind: string; opId: string }[]>("window.__sent");
        return all.filter((op, i) => all.findIndex((other) => other.opId === op.opId) === i).map((op) => op.kind);
      },
      async menu() {
        await until(`${control("more")} || document.querySelector("[data-stage-handle]")`, "••• or the drawer");
        if (!(await has(control("more")))) await phone.tap(`document.querySelector("[data-stage-handle]")`, "the drawer's handle");
        await phone.tap(control("more"), "•••");
        await until(`document.querySelector("[data-stage-menu]")`, "the menu");
      },
    };
    return phone;
  };
  type Phone = Awaited<ReturnType<typeof phoneOn>>;

  try {
    const players = await Promise.all([["Lee Orr", "leeorr"], ["Mo Diaz", "modiaz"], ["Ana Lowe", "analowe"]].map(([name, handle]) => player(name, handle)));
    const [lee, mo, ana] = players;
    const bandId = (await ana.post("/api/bands/create", { name: "The Late Shift" })).bandId as string;
    const code = (await ana.post("/api/codes", { kind: "band", bandId })).code as string;
    for (const who of [lee, mo]) await who.post("/api/bands/join", { code });
    const songIds: string[] = [];
    // Long and quick enough that a phone at another speed is past the 40 px limit within seconds.
    for (const title of ["Porch Light Waltz", "Harbor Bell"]) {
      const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", "{key: F#m}", "{tempo: 120}", "{time: 4/4}", "{duration: 2:00}", "{start_of_verse: Verse}", ...Array.from({ length: 120 }, () => "[F#m]amber [D]bicycle [C#m]canvas"), "{end_of_verse}"].join("\n");
      songIds.push((await ana.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId);
    }
    const setlistId = (await ana.post("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null })).setlistId as string;

    const phones = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo", "Ana"][i])));
    const [leePhone, moPhone, anaPhone] = phones;
    await Promise.all(phones.map((phone, i) => phone.signIn(players[i])));

    let session: Session | null = null;
    where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: ${await phone.evaluate("location.hash.slice(-2)")} strip=${await phone.strip()} at ${Math.round(await phone.place().catch(() => -1))} pill=${await phone.has(PILL_ON)} sent=${js(await phone.sent())}`))).join(" · ");
    /** A session of the case's own: the last one ended, each page started over, and Lee live with the named phones. */
    const live = async (joining: Phone[] = [moPhone, anaPhone], setting = false) => {
      if (session) await ana.post("/api/bands/gig/end", session).catch(() => {});
      await Promise.all(phones.map(async (phone) => {
        await phone.findSignal();
        await phone.go("#/songs");
        await phone.evaluate(`(window.__old = true, location.reload())`);
        await phone.until(`!window.__old && document.querySelector(".shell-header")`, "the app again", 20_000);
      }));
      await ana.post("/api/bands/settings", { bandId, scrollWithLeader: setting });
      const gigId = newId("gig");
      await lee.post("/api/bands/gig/go-live", { bandId, gigId, setlistId, date: TODAY, lineup: players.map((who) => who.userId) });
      const gig = (session = { bandId, gigId });
      await Promise.all([leePhone, ...joining].map((phone) => phone.into(gig)));
      await waitFor("Lee to lead", 10_000, async () => (await leePhone.strip()) === "leading");
      await Promise.all(joining.map((phone) => phone.synced()));
      return gig;
    };

    const places = (of: Phone[] = phones) => Promise.all(of.map((phone) => phone.place()));
    const lines = (of: Phone[] = phones) => Promise.all(of.map((phone) => phone.line()));
    const spread = (at: number[]) => Math.max(...at) - Math.min(...at);
    const moving = (of: Phone[], what: string, ms = 1_000) =>
      waitFor(what, ms, async () => {
        const from = await places(of);
        await pause(120);
        return (await places(of)).every((at, i) => at > from[i] + 1);
      });
    /** Every one of them stands still within `ms`, then for `keep` ms more. */
    const still = async (of: Phone[], what: string, keep: number, ms = 1_000) => {
      const at = await waitFor(what, ms, async () => {
        const from = await places(of);
        await pause(150);
        const next = await places(of);
        return next.every((px, i) => Math.abs(px - from[i]) < 1) && next;
      });
      for (const end = Date.now() + keep; Date.now() < end; await pause(200)) assert.ok((await places(of)).every((px, i) => Math.abs(px - at[i]) < 1), `${what}, and stays so (${js(at)} then ${js(await places(of))})`);
      return at;
    };
    const near = async (of: Phone[], what: string) => {
      const at = await lines(of);
      assert.ok(spread(at) < NEAR_PX, `${what} (${js(at.map(Math.round))})`);
      return Math.round(spread(at));
    };
    const scroll = () => leePhone.tap(PILL, "the Scroll pill");

    await check("start-all: Lee taps Scroll and within 1 s all three sheets move, with the band setting off", async () => {
      await live();
      assert.deepEqual(await places(), [0, 0, 0], "every sheet starts at its top");
      await scroll();
      await moving(phones, "all three sheets move");
      for (const phone of phones) await phone.until(PILL_ON, "the pill reads On", 1_000);
      assert.deepEqual(await leePhone.sent(), ["scrollStart"], "one start went out");
    });

    await check("stop-all: Lee taps again and within 1 s all three stand still, for 5 s", async () => {
      await live();
      await scroll();
      await moving(phones, "all three sheets move");
      await pause(1_500);
      await scroll();
      const at = await still(phones, "all three stand still", 5_000);
      assert.ok(spread(at) < NEAR_PX, `near each other (${js(at)})`);
      for (const phone of phones) assert.ok(!(await phone.has(PILL_ON)), `${phone.name}'s pill reads Off`);
      assert.deepEqual(await leePhone.sent(), ["scrollStart", "scrollStop"]);
      // And on again, from the place on screen.
      await scroll();
      await moving(phones, "all three move again");
      assert.ok((await places()).every((px, i) => px >= at[i] - 2 && px < at[i] + 200), "from where they stopped");
    });

    await check("speed-all: at Lee's 120% the three places agree within 40 px after 10 s, and through 30 s", async () => {
      await live();
      await scroll();
      await moving(phones, "all three sheets move");
      for (let i = 0; i < 4; i += 1) await leePhone.tap(FASTER, "Scroll faster");
      await leePhone.until(`document.querySelector(".gig-corner-percent")?.textContent === "120%"`, "120% on the corner", 1_500);
      assert.deepEqual(await leePhone.sent(), ["scrollStart", "scrollStart", "scrollStart", "scrollStart", "scrollStart"], "each tap sent one change");
      const from = { at: await leePhone.place(), ms: Date.now() };
      let widest = 0;
      let sung = 0;
      let atTen = 0;
      for (const end = Date.now() + 30_000; Date.now() < end; await pause(250)) {
        const [gap, song] = await Promise.all([places().then(spread), lines().then(spread)]);
        widest = Math.max(widest, gap);
        sung = Math.max(sung, song);
        if (!atTen && Date.now() - from.ms >= 10_000) atTen = Math.max(0.1, gap);
      }
      const pxPerSec = ((await leePhone.place()) - from.at) / ((Date.now() - from.ms) / 1000);
      assert.ok(atTen < NEAR_PX && widest < NEAR_PX, `gap ${atTen.toFixed(1)} px at 10 s, ${widest.toFixed(1)} px at most in 30 s`);
      assert.ok((pxPerSec * 0.2 * 10) / 1.2 > NEAR_PX * 1.5, `a phone left at 100% would show within 10 s (${pxPerSec.toFixed(0)} px/s)`);
      return `gap ${atTen.toFixed(1)} px at 10 s, ${widest.toFixed(1)} px at most in 30 s, ${sung.toFixed(1)} px at most between the lines being sung, at ${pxPerSec.toFixed(0)} px/s, sheets ${js(await Promise.all(phones.map((phone) => phone.evaluate("document.getElementById('sheet-scroll').clientHeight"))))} px high`;
    });

    for (const name of ["follower-pause", "follower-sends-nothing"].filter(wanted).slice(0, 1)) {
      let sent: string[] | null = null;
      await check(`${name}: Mo's tap stops Mo's sheet alone, and the next one puts it back within 40 px of Lee's in 1 s`, async () => {
        await live();
        await scroll();
        await moving(phones, "all three sheets move");
        assert.ok(!(await moPhone.has(SPEED)), "a follower has no speed control while the band's scroll runs");
        await moPhone.tap(PILL, "the Scroll pill");
        await still([moPhone], "Mo's sheet stands still", 0);
        await moPhone.until(`!(${PILL_ON})`, "the pill reads Off", 1_000);
        await moving([leePhone, anaPhone], "Lee's and Ana's go on");
        // A new speed leaves Mo's pause alone.
        await leePhone.tap(FASTER, "Scroll faster");
        await still([moPhone], "Mo's sheet stays put", 3_000);
        await moPhone.tap(PILL, "the Scroll pill");
        await pause(900);
        await near(phones, "Mo is back at Lee's place");
        await moving(phones, "all three sheets move");
        await moPhone.until(PILL_ON, "the pill reads On", 1_000);
        // And a pause ends with Lee's next start.
        await moPhone.tap(PILL, "the Scroll pill");
        await scroll();
        await still(phones, "all stand still", 500, 1_500);
        await scroll();
        await moving(phones, "Lee's next start takes Mo's phone along");
        sent = await moPhone.sent();
      });
      await check("follower-sends-nothing: across follower-pause Mo's phone sent no change", () => {
        assert.deepEqual(sent, []);
      });
    }

    await check("follower-alone: with the band's scroll stopped Mo's pill scrolls Mo's sheet alone, and Lee's next start takes over", async () => {
      await live();
      await moPhone.tap(PILL, "the Scroll pill");
      await moving([moPhone], "Mo's sheet moves");
      await still([leePhone, anaPhone], "Lee's and Ana's stand still", 2_500);
      await scroll();
      await moving(phones, "all three sheets move");
      await near(phones, "Mo is at Lee's place");
      assert.deepEqual(await moPhone.sent(), []);
    });

    await check("next-song: Lee taps Next while the scroll runs, and every phone opens the next song at its top and stands still", async () => {
      await live();
      await scroll();
      await moving(phones, "all three sheets move");
      await pause(2_000);
      await leePhone.tap(FASTER, "Scroll faster");
      await leePhone.tap(`document.querySelector('.live-nav [aria-label="Next song"]')`, "Next");
      for (const phone of phones) await phone.until(`${TITLE} === "Harbor Bell"`, "the next song", 3_000);
      assert.deepEqual(await still(phones, "the next song stands still", 2_000), [0, 0, 0], "at its top");
      for (const phone of phones) assert.ok(!(await phone.has(PILL_ON)), `${phone.name}'s pill reads Off`);
      await scroll();
      await moving(phones, "the next song scrolls too");
      await near(phones, "together");
      assert.equal(await leePhone.evaluate(`document.querySelector(".gig-corner-percent")?.textContent`), "", "back at 100%");
    });

    await check("chart-end: at the end of Lee's chart the band's scroll stops, so every pill reads Off and Lee's next tap is a start", async () => {
      await live();
      await scroll();
      await moving(phones, "all three sheets move");
      // Lee drags to near the end, which takes the band there, and lets the chart run out.
      await leePhone.evaluate(`((el) => { el.scrollTop = el.scrollHeight - el.clientHeight - 60; })(document.getElementById("sheet-scroll"))`);
      for (const phone of phones) await phone.until(`!(${PILL_ON})`, "the pill reads Off at the end", 15_000);
      const left = await Promise.all(phones.map((phone) => phone.evaluate<number>(`((el) => el.scrollHeight - el.clientHeight - el.scrollTop)(document.getElementById("sheet-scroll"))`)));
      assert.ok(left.every((px) => px < NEAR_PX), `every sheet is at its end (${js(left)} px left)`);
      assert.deepEqual(await leePhone.sent(), ["scrollStart", "scrollStart", "scrollStop"], "the start, the drag, the end");
      for (const phone of [moPhone, anaPhone]) assert.deepEqual(await phone.sent(), [], `${phone.name} sent nothing`);
      await scroll();
      await waitFor("a new start goes out", 1_000, async () => (await leePhone.sent()).length === 4);
    });

    await check("own-timing: Mo's own version of the song and Ana's own scroll percent change nothing while the band's scroll runs", async () => {
      const ref = `${bandId}/${songIds[0]}`;
      // A band's song is read only, so what a phone has of its own is a saved version in use. A draft is never read there.
      const marks = [{ at: 0, progress: 0 }, { at: 40, progress: 0.7 }, { at: 120, progress: 1 }];
      const saved = { versions: [{ name: "Mo's way", bpm: 120, marks, semitones: 0, metronomeBpm: 90, scrollPercent: 150, notation: "notes" }], selected: 0 };
      const [mine, percent] = [`leadSheetsScrollVersions.${ref}`, `leadSheetsScrollPercent.${ref}`];
      await moPhone.evaluate(`localStorage.setItem(${js(mine)}, ${js(js(saved))})`);
      await anaPhone.evaluate(`localStorage.setItem(${js(percent)}, "150")`);
      try {
        await live();
        assert.equal(await moPhone.evaluate(`JSON.parse(localStorage.getItem(${js(mine)}) ?? "{}").versions?.[0].scrollPercent`), 150, "Mo's phone holds the version");
        await scroll();
        await moving(phones, "all three sheets move");
        let widest = 0;
        for (const end = Date.now() + 12_000; Date.now() < end; await pause(250)) widest = Math.max(widest, spread(await places()));
        assert.ok(widest < NEAR_PX, `the three stay together (${widest.toFixed(1)} px)`);
        // Alone, Mo's version is Mo's again: the settings above do differ.
        await scroll();
        await still(phones, "all stand still", 0, 1_500);
        const own = [moPhone, anaPhone];
        const from = await places(own);
        for (const phone of own) await phone.tap(PILL, "the Scroll pill");
        await pause(3_000);
        const [moPace, anaPace] = (await places(own)).map((px, i) => (px - from[i]) / 3);
        assert.ok(moPace > 75, `Mo's own pace is another one (${moPace.toFixed(0)} px/s)`);
        assert.ok(anaPace > 60, `and so is Ana's (${anaPace.toFixed(0)} px/s)`);
        return `${widest.toFixed(1)} px at most in 12 s, then alone Mo at ${moPace.toFixed(0)} px/s and Ana at ${anaPace.toFixed(0)}`;
      } finally {
        await moPhone.evaluate(`localStorage.removeItem(${js(mine)})`);
        await anaPhone.evaluate(`localStorage.removeItem(${js(percent)})`);
      }
    });

    await check("late-joiner: Ana opens the session 10 s into the scroll, lands within 40 px of Lee's place and keeps pace", async () => {
      const gig = await live([moPhone]);
      await scroll();
      await moving([leePhone, moPhone], "the two sheets move");
      await pause(10_000);
      await anaPhone.into(gig);
      await anaPhone.synced();
      await anaPhone.until(PILL_ON, "the pill reads On", 2_000);
      await pause(300);
      const landed = await near(phones, "Ana lands at Lee's place");
      let widest = 0;
      for (const end = Date.now() + 5_000; Date.now() < end; await pause(250)) widest = Math.max(widest, spread(await places()));
      assert.ok(widest < NEAR_PX, `and keeps pace (${widest} px)`);
      return `${landed} px as she lands, ${widest.toFixed(1)} px at most after`;
    });

    await check("count-in-setting: with the setting on a count-in starts the scroll on all three, and with it off it does not", async () => {
      await live(undefined, true);
      await leePhone.tap(METRONOME, "the metronome");
      await moving(phones, "all three sheets move after the count-in", 5_000);
      await near(phones, "together");
      await live();
      await leePhone.tap(METRONOME, "the metronome");
      for (const phone of phones) await phone.until(`document.querySelector(".beat-pill")`, "the click");
      assert.deepEqual(await still(phones, "nothing scrolls", 4_000), [0, 0, 0]);
      // The click still runs as Lee starts the scroll, so it starts on a bar line, and a stop leaves the click going.
      await scroll();
      await moving(phones, "all three sheets move", 3_500);
      await scroll();
      await still(phones, "all stand still", 1_000);
      for (const phone of phones) assert.ok(await phone.has(`document.querySelector(".beat-pill")`), `${phone.name}'s click goes on`);
    });

    await check("no-signal-leader: the followers go on while Lee has no signal, and Lee's stop lands once on return and stays", async () => {
      await live();
      await scroll();
      await moving(phones, "all three sheets move");
      await leePhone.loseSignal();
      await pause(2_000);
      await moving([moPhone, anaPhone], "Mo's and Ana's go on");
      await leePhone.tap(FASTER, "Scroll faster");
      await scroll();
      await still([leePhone], "Lee's own sheet stands still", 0);
      await moving([moPhone, anaPhone], "Mo's and Ana's still go on, together");
      await near([moPhone, anaPhone], "together");
      await leePhone.findSignal();
      await still(phones, "all stand still once Lee is back", 6_000, 20_000);
      for (const phone of phones) assert.ok(!(await phone.has(PILL_ON)), `${phone.name}'s pill reads Off`);
      assert.deepEqual((await leePhone.sent()).filter((kind) => kind === "scrollStop"), ["scrollStop"], "one stop, by its op id");
      for (const phone of [moPhone, anaPhone]) assert.deepEqual(await phone.sent(), [], `${phone.name} sent nothing`);
    });

    await check("take-over: Lee drops, Mo, the backup, takes the lead mid-scroll, the scroll goes on from the same place, and Lee's later tap sends nothing", async () => {
      await live();
      await leePhone.menu();
      await leePhone.tap(control("change-backup"), "Change backup");
      await leePhone.tap(`document.querySelector('[data-stage-backup=${js(mo.userId)}]')`, "Mo");
      await leePhone.evaluate(`document.querySelector("[data-stage-handle][aria-expanded=true]")?.click()`);
      await scroll();
      await moving(phones, "all three sheets move");
      await leePhone.tap(FASTER, "Scroll faster");
      await leePhone.loseSignal();
      await waitFor("Mo is told Lee dropped", 45_000, async () => {
        if (!(await moPhone.has(`document.querySelector("[data-stage-menu]")`))) await moPhone.menu();
        return moPhone.has(control("take-lead"));
      });
      // The menu has just opened over Mo's sheet; its height has settled by now.
      await pause(500);
      await near([moPhone, anaPhone], "Mo and Ana are together");
      const before = { at: await moPhone.line(), ms: Date.now() };
      await pause(1_000);
      const pace = ((await moPhone.line()) - before.at) / (Date.now() - before.ms);
      await moPhone.hold(control("take-lead"), "Take the lead");
      await waitFor("Mo to lead", 5_000, async () => (await moPhone.strip()) === "leading");
      await pause(1_000);
      const due = before.at + pace * (Date.now() - before.ms);
      const at = await lines([moPhone, anaPhone]);
      assert.ok(at.every((px) => Math.abs(px - due) < NEAR_PX), `the scroll went on from the same place (${js(at)}, due ${due})`);
      await moPhone.until(`document.querySelector(".gig-corner-percent")?.textContent === "105%"`, "Lee's speed on Mo's corner", 1_500);
      await leePhone.findSignal();
      await leePhone.until(`document.querySelector(".gig-strip")?.dataset.strip !== "leading"`, "Lee to hear who leads", 20_000);
      await waitFor("Lee's phone to follow Mo", 20_000, async () => ["synced", "stepped-down"].includes(await leePhone.strip()));
      const sent = await leePhone.sent();
      await leePhone.tap(PILL, "the Scroll pill");
      await still([leePhone], "Lee's sheet alone stands still", 500);
      await moving([moPhone, anaPhone], "Mo's and Ana's go on");
      assert.deepEqual(await leePhone.sent(), sent, "Lee's tap sent nothing");
      await moPhone.tap(PILL, "Mo's Scroll pill");
      await still(phones, "Mo's stop stops everyone", 2_000);
      assert.deepEqual((await moPhone.sent()).slice(-2), ["takeOver", "scrollStop"]);
    });

    await check("solo-unchanged: solo Live and a plain song scroll on this phone alone, at its own speed, and send nothing", async () => {
      await live();
      const click = (target: string, what: string) => anaPhone.until(`${target} && (${target}.click(), true)`, what, 15_000);
      await anaPhone.go(`#/band/${bandId}`);
      await click(`document.querySelector('.band-setlist-row[data-name="Tonight"]')`, "the setlist on the band page");
      await click(anaPhone.button("Live", `document.querySelector(".shared-setlist-open")`), "Live");
      await click(anaPhone.button("Play Solo"), "Play Solo");
      const solo = `#/live/band/${bandId}/${setlistId}/0`;
      await anaPhone.until(`location.hash === ${js(solo)}`, "solo Live");
      for (const [hash, scope] of [[solo, ".live-nav"], [`#/band/${bandId}/song/${songIds[0]}`, ".app"]]) {
        const pill = `[...document.querySelectorAll('${scope} button')].find((b) => /^Scroll(: (On|Off))?$/.test(b.textContent.trim()) && ${SHOWN}(b))`;
        await anaPhone.go(hash);
        await anaPhone.until(`${TITLE} === "Porch Light Waltz" && ${pill}`, `the Scroll pill at ${hash}`);
        await anaPhone.tap(pill, "the Scroll pill");
        await moving([anaPhone], `the sheet moves at ${hash}`, 4_000);
        await anaPhone.tap(pill, "the Scroll pill");
        await still([anaPhone], "it stops", 500);
      }
      await still([leePhone, moPhone], "the session's sheets stand still", 500);
      assert.deepEqual(await anaPhone.sent(), []);
    });

    await check("widths: at six widths in day and stage the leader has the pill and the speed steps, a follower the pill alone, and nothing is cut or covered", async () => {
      await live([moPhone]);
      await scroll();
      const wrong: string[] = [];
      for (const [phone, role] of [[leePhone, "leader"], [moPhone, "follower"]] as const) {
        for (const theme of THEMES) {
          await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          for (const px of WIDTHS) {
            await phone.size(px);
            await pause(350);
            await phone.until(PILL_ON, "the pill reads On", 1_000);
            const bad = await phone.evaluate<string[]>(`(() => {
              const bad = [];
              const controls = [${PILL}, ...document.querySelectorAll('.gig-corners button'), ...document.querySelectorAll('.live-nav > button')].filter(${SHOWN});
              for (const el of controls) {
                const box = el.getBoundingClientRect();
                const name = el.getAttribute("aria-label") ?? el.textContent.trim();
                if (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) bad.push(name + " is off the screen");
                if (box.width < 44 || box.height < 44) bad.push(name + " is " + box.width + " by " + box.height + " px");
                if (!el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))) bad.push(name + " is covered");
              }
              if (document.documentElement.scrollWidth > innerWidth) bad.push("the page is wider than the screen");
              if (!!${SPEED} !== ${role === "leader"}) bad.push(${role === "leader"} ? "no speed steps" : "speed steps");
              return bad;
            })()`);
            if (bad.length) wrong.push(`the ${role} at ${px} px in ${theme}: ${bad.join("; ")}`);
            if (SHOTS && (px === 390 || px === 1280)) {
              const { data } = await phone.site.send("Page.captureScreenshot", { format: "png" });
              writeFileSync(join(SHOTS, `${role}-${px}-${theme}.png`), Buffer.from(data, "base64"));
            }
          }
        }
        await phone.size(390);
      }
      assert.deepEqual(wrong, []);
    });

    await check("take-it: offered the lead, Mo can see and tap Take it at five widths in day and stage, with the scroll on and off, and one tap takes it", async () => {
      await live([moPhone]);
      const TAKE = moPhone.button("Take it", `document.querySelector(".gig-strip")`);
      const offer = async (from: Phone, to: Player) => {
        await from.menu();
        await from.tap(control("hand-off"), "Hand off");
        await from.hold(`document.querySelector('[data-stage-to=${js(to.userId)}]')`, to.name);
      };
      /**
       * Each corner of the button and its middle, as a finger would find them, with the top bar as it is and with one
       * more row in it than today's. The bar folds as the sheet scrolls and reaches furthest down open, so a look at a
       * folded bar says so and does not count.
       */
      const covered = () => moPhone.evaluate<string[] | null>(`(() => {
        const bar = document.querySelector(".song-chrome-bar");
        if (bar.dataset.folded) return null;
        const el = ${TAKE};
        const look = () => {
          if (!el) return "no Take it";
          const box = el.getBoundingClientRect();
          if (box.height < 44 || box.width < 44) return "it is " + box.width + " by " + box.height + " px";
          if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) return "it is off the screen";
          const spots = [[0.5, 0.5], [0.1, 0.15], [0.9, 0.15], [0.1, 0.85], [0.9, 0.85]];
          const over = spots.map(([x, y]) => document.elementFromPoint(box.left + box.width * x, box.top + box.height * y)).find((hit) => !el.contains(hit));
          return over ? "it is under " + (over.id || over.className || over.tagName) : "";
        };
        const now = look();
        bar.insertAdjacentHTML("beforeend", '<div id="one-more-row" style="height:52px;grid-row:2;grid-column:1/-1"></div>');
        const lower = look();
        document.getElementById("one-more-row").remove();
        return [now, lower && lower !== now ? "with one more row " + lower : ""].filter(Boolean);
      })()`);
      const wrong: string[] = [];
      for (const on of [true, false]) {
        if ((await leePhone.has(PILL_ON)) !== on) await scroll();
        await moPhone.until(on ? PILL_ON : `!(${PILL_ON})`, `the scroll ${on ? "on" : "off"}`, 5_000);
        if (on) await moving([moPhone], "Mo's sheet moves", 5_000);
        for (const theme of THEMES) {
          await moPhone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await offer(leePhone, mo);
          await moPhone.until(TAKE, "Take it on Mo's strip", 5_000);
          for (const px of [360, 390, 768, 1024, 1280]) {
            await moPhone.size(px);
            await pause(350);
            const bad = await waitFor(`the open bar at ${px} px`, 5_000, async () => {
              const seen = await covered();
              if (!seen) await moPhone.tap(`document.querySelector(".shell-title")`, "the folded bar");
              return seen;
            });
            for (const words of bad) wrong.push(`${px} px ${theme}, scroll ${on ? "on" : "off"}: ${words}`);
            if (SHOTS) {
              const { data } = await moPhone.site.send("Page.captureScreenshot", { format: "png" });
              writeFileSync(join(SHOTS, `take-it-${px}-${theme}-scroll-${on ? "on" : "off"}.png`), Buffer.from(data, "base64"));
            }
          }
          await moPhone.size(390);
        }
      }
      assert.deepEqual(wrong, []);
      for (const on of [false, true]) {
        const [from, to, who] = on ? [moPhone, leePhone, lee] : [leePhone, moPhone, mo];
        if (on) {
          await moPhone.tap(PILL, "Mo's Scroll pill");
          await moving([leePhone], "Lee's sheet moves", 5_000);
        }
        await offer(from, who);
        await to.tap(to.button("Take it", `document.querySelector(".gig-strip")`), "Take it");
        await waitFor(`${who.name} to lead`, 5_000, async () => (await to.strip()) === "leading");
      }
    });

    await check("start-all: no page errors", async () => {
      for (const phone of phones) assert.deepEqual(await phone.evaluate<string[]>("window.__errors"), [], `${phone.name}'s phone`);
    });
  } catch (error) {
    failed += 1;
    console.log(`FAIL setup: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  } finally {
    await Promise.all(sites.map((site) => site.close()));
    await worker.dispose();
  }
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
