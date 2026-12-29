/**
 * check:live-key-lock. In a Band Live session every phone shows each song in the leader's key.
 *
 * First without a browser: the reducer's cases, then 500 seeded random walks of real `gigSync` phones and the real
 * `worker/room-relay.ts`, over links that lose, delay and reorder and room sockets that go down. Each walk has one
 * hand-off, one take-over and a phone that joins late, and holds K1 to K3 of the plan. `SEED=<n>` runs other walks.
 *
 * Then three phones, each its own headless Chrome, through the real Worker. Lee, a plain member, leads. Mo, the backup,
 * and Ana, the band's admin, follow. The cases share one session and run in order, so a case leaves the band where the
 * next one starts. `ONLY=reducer,walks` runs the part with no browser, `ONLY=take-over,session-only,planned-gig,old-state`
 * the cases that stand alone, and `SHOTS=<folder>` keeps the screenshots.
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
type Fanout = typeof import("../src/leader-fanout.ts");
type Relay = typeof import("../worker/room-relay.ts");

const bundled = await build({
  stdin: {
    contents: `export * as G from "./src/gig-state.ts"; export * as F from "./src/leader-fanout.ts"; export * as R from "./worker/room-relay.ts";`,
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
const file = join(mkdtempSync(join(tmpdir(), "check-live-key-lock-")), "pure.mjs");
writeFileSync(file, bundled.outputFiles[0].text);
const { G, F, R } = (await import(pathToFileURL(file).href)) as { G: Gig; F: Fanout; R: Relay };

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
const key = (semitones: number, song = "a"): Body => ({ kind: "key", song, semitones });
const fresh = (keys?: Record<string, number>) => G.startGig({ ...PLAN, keys, now: band(0) });
/** Every song's key as a phone shows it. */
const shownIn = (state: GigState) => PLAN.order.map((song) => G.semitonesOf(state, song));

await check("reducer: a session starts in the keys it is given, and a song with none is as written", () => {
  assert.deepEqual(shownIn(fresh({ a: 2, c: -3 })), [2, 0, -3, 0]);
  assert.deepEqual(shownIn(fresh()), [0, 0, 0, 0]);
});

await check("reducer: the leader's key is taken at once, for that song alone, and the song and click stay as they were", () => {
  const before = fresh({ a: 2 });
  const state = took(before, key(3, "b"), 1_000);
  assert.deepEqual(shownIn(state), [2, 3, 0, 0]);
  assert.deepEqual([state.current, state.click, state.scroll, state.section, state.order], [before.current, before.click, before.scroll, before.section, before.order]);
  assert.deepEqual(shownIn(took(state, key(0, "a"), 2_000)), [0, 3, 0, 0], "and back to as written");
});

await check("reducer: a follower's key is refused, the admin's and the backup's too", () => {
  for (const by of ["mo", "ana", "sam"]) assert.equal(refusal(fresh(), key(1), 1_000, by), "not-allowed", by);
});

await check("reducer: the key the song is in already is same-target", () => {
  assert.equal(refusal(fresh({ a: 2 }), key(2), 1_000), "same-target");
  assert.equal(refusal(fresh(), key(0), 1_000), "same-target", "as written, with none stored");
  assert.equal(refusal(took(fresh(), key(4), 1_000), key(4), 9_000), "same-target");
});

await check("reducer: a key is a whole number from -11 to 11, for a song in the set", () => {
  for (const semitones of [12, -12, 1.5, Number.NaN, Infinity, "3" as unknown as number, null as unknown as number]) assert.equal(refusal(fresh(), key(semitones), 1_000), "out-of-range", String(semitones));
  for (const semitones of [11, -11]) assert.equal(G.semitonesOf(took(fresh(), key(semitones), 1_000), "a"), semitones);
  assert.equal(refusal(fresh(), key(1, "zz"), 1_000), "unknown-song");
});

await check("reducer: Undo takes a key back until it lands, and is too late after", () => {
  const before = fresh({ a: 2 });
  const state = took(before, key(3), 1_000);
  const undo: Body = { kind: "undo", target: state.last!.opId };
  assert.deepEqual(shownIn(took(state, undo, 1_000 + LEAD - 1)), [2, 0, 0, 0]);
  assert.equal(refusal(state, undo, 1_000 + LEAD), "too-late");
  // Undoing another move leaves the key.
  const next = took(state, { kind: "goTo", key: "b" }, 5_000);
  assert.deepEqual(shownIn(took(next, { kind: "undo", target: next.last!.opId }, 5_010)), [3, 0, 0, 0]);
});

await check("reducer: a hand-off, its answer and a take-over keep the keys, and only the new leader changes them", () => {
  const state = took(fresh({ a: 2, b: -3 }), key(5), 1_000);
  const offered = took(state, { kind: "handOff", to: "mo" }, 2_000);
  const accepted = reduceAs(offered, { kind: "accept" }, 3_000, "mo");
  const taken = reduceAs(state, { kind: "takeOver" }, 3_000, "sam");
  assert.ok(accepted.ok && taken.ok);
  for (const after of [offered, accepted.state, taken.state]) assert.deepEqual(shownIn(after), [5, -3, 0, 0]);
  assert.equal(refusal(accepted.state, key(6), 4_000, "lee"), "not-allowed");
  assert.deepEqual(shownIn(took(accepted.state, key(6), 4_000)), [6, -3, 0, 0]);
});

await check("reducer: a state stored with no keys passes the phone's and the room's guard, reads as written and takes a key", () => {
  const { keys: _none, ...stored } = fresh({ a: 2 });
  const old = F.asGigState(JSON.parse(js(stored)));
  assert.ok(old, "it is a gig state");
  assert.deepEqual(shownIn(old), [0, 0, 0, 0]);
  const state = took(old, key(1), 1_000);
  assert.deepEqual(shownIn(state), [1, 0, 0, 0]);
  assert.deepEqual(shownIn(took(state, { kind: "undo", target: state.last!.opId }, 1_001)), [0, 0, 0, 0], "and Undo reads as written again");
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
  let steps = 0;
  let moves = 0;
  const row = { leader: PLAN.leader, lineup: js(PLAN.lineup), status: "planned", state: js(G.startGig({ ...PLAN, keys: { a: 2, c: -3 }, now: band(now) })) };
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
    const phone = {
      me, room, up, down,
      sync: undefined as unknown as ReturnType<Fanout["gigSync"]>,
      hearRoom: (message: Message) => roomListeners.forEach((cb) => cb(message)),
      hearLink: (message: unknown) => linkListeners.forEach((cb) => cb(message)),
    };
    phone.sync = F.gigSync({ me, gigId: PLAN.gigId, room, links: () => [link as never], bandNow: () => band(now), lead: () => LEAD, onChange: () => {} });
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
    const out = phone.sync.tap({ ...body, opId: `w${(steps += 1)}`, epoch: before.epoch } as Op);
    // K3. A new leader starts from the keys on that phone's own screen.
    if (out.ok && out.state.leader !== before.leader) assert.deepEqual(shownIn(out.state), shownIn(before), `K3: ${phone.me}'s ${body.kind} keeps the keys`);
    if (out.ok && body.kind === "key") moves += 1;
    return out;
  }
  const leadMove = (state: GigState): Body => {
    const at = roll();
    if (at < 0.6) return { kind: "key", song: pick(PLAN.order), semitones: Math.floor(roll() * 23) - 11 };
    if (at < 0.7 && state.last) return { kind: "undo", target: state.last.opId };
    if (at < 0.78) return { kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 };
    if (at < 0.84) return { kind: "scrollStart", version: null, rate: 1, fromSec: 0 };
    if (at < 0.9) return { kind: "stop" };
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
      if (leads(leader)) tap(leader, leadMove(leader.sync.state()!));
    } else if (at < 0.6) {
      // K2: a phone that does not lead changes no phone's key and sends nothing.
      const follower = pick(phones.filter((phone) => !leads(phone)));
      const waiting = [follower.up.length, air.length];
      const before = js(phones.map((phone) => phone.sync.state()?.keys));
      if (follower.sync.state()) assert.deepEqual(tap(follower, { kind: "key", song: pick(PLAN.order), semitones: pick([-7, 1, 9]) }), { ok: false, refused: "not-allowed" }, "K2");
      assert.deepEqual([follower.up.length, air.length], waiting, "K2: nothing went out");
      assert.equal(js(phones.map((phone) => phone.sync.state()?.keys)), before, "K2: no key changed");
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
  const atRoom = () => JSON.parse(row.state) as GigState;
  const leader = phones.find((phone) => phone.me === atRoom().leader)!;
  assert.ok(phones.every((phone) => phone.sync.state()?.leader === leader.me), `every phone and the room name one leader (${js(phones.map((phone) => [phone.me, phone.sync.state()?.leader, phone.sync.state()?.epoch]))}, room ${leader.me})`);
  const truth = shownIn(leader.sync.state()!);
  for (const phone of phones) assert.deepEqual(shownIn(phone.sync.state()!), truth, `K1: ${phone.me}'s keys are the leader's`);
  assert.deepEqual(shownIn(atRoom()), truth, "K1: and the room's, for whoever joins next");
  assert.ok(handed && taken, "one hand-off and one take-over");
  return { moves, moved: js(truth) !== js([2, 0, -3, 0]), epochs: leader.sync.state()!.epoch };
}

await check("walks: 500 random walks hold K1 (every phone has the leader's keys), K2 (a follower changes no key) and K3 (a new leader keeps the keys)", () => {
  const seed = Number(process.env.SEED ?? 20261229);
  const total = { walks: 0, moves: 0, moved: 0, twoTakes: 0 };
  for (let i = 0; i < 500; i += 1) {
    try {
      const end = walk(seed + i);
      total.walks += 1;
      total.moves += end.moves;
      total.moved += end.moved ? 1 : 0;
      total.twoTakes += end.epochs >= 2 ? 1 : 0;
    } catch (error) {
      throw new Error(`SEED=${seed + i}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  assert.ok(total.moves > 2_500 && total.moved > 400, `key changes are common (${js(total)})`);
  return `SEED=${seed} to ${seed + 499}, ${js(total)}`;
});

// ---------------------------------------------------------------- three phones

const LIVE = ["starts-in-setlist-key", "leader-changes", "hold-traps", "notation-own", "follower-locked", "next-song", "late-joiner", "reload", "widths", "after-leave", "take-over", "session-only", "planned-gig", "old-state"];
const newId = (kind: string) => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const today = new Date();
const TODAY = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
const HOLD_MS = 700;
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

/** Every painted frame's song, key in the title and first chord, as the player sees them, while they change. */
const FRAMES = `(() => {
  window.__frames = [];
  window.__stall = 0;
  let last = 0;
  const look = (t) => {
    window.__stall = Math.max(window.__stall, t - last);
    last = t;
    const seen = window.__shown?.();
    if (seen?.song && JSON.stringify(window.__frames.at(-1)) !== JSON.stringify(seen)) window.__frames.push(seen);
    requestAnimationFrame(look);
  };
  window.__shown = () => {
    const song = document.querySelector(".sheet .sheet-name")?.textContent ?? null;
    const key = document.querySelector(".gig-key-line")?.textContent.split(" · ")[0] ?? null;
    const sheet = document.querySelector(".sheet .meta")?.textContent.match(/Key: (.*?) •/)?.[1] ?? null;
    const chords = document.querySelector("#chord-section :is(.chords, .bars)")?.textContent.trim().split(/\\s+/).slice(0, 3).join(" ") ?? null;
    return { song, key, sheet, chords, lyrics: !!document.querySelector("#chord-section .lyrics") };
  };
  requestAnimationFrame(look);
})();`;
type Seen = { song: string | null; key: string | null; sheet: string | null; chords: string | null; lyrics: boolean };

const SHOWN = `((el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible")`;
const control = (stage: string) => `document.querySelector('[data-stage=${js(stage)}]')`;
const HANDLE = `document.querySelector("[data-stage-handle]")`;
/** Anything on a stage that could change a key. */
const KEY_CONTROLS = `[...document.querySelectorAll('[data-stage^="key"], [aria-label*="ranspose"], .transpose, .key-readout')]`;
/** The session this phone's stage bar holds, from React's own tree, so a case can force a change no control offers. */
const SESSION = `(() => {
  const bar = document.querySelector(".live-nav");
  let fiber = bar?.[Object.keys(bar).find((name) => name.startsWith("__reactFiber$"))];
  while (fiber && !fiber.memoizedProps?.gig?.session) fiber = fiber.return;
  return fiber?.memoizedProps.gig.session;
})()`;

/** Two songs in C and G. The setlist has the first two semitones up and the second three down. */
const PORCH = { title: "Porch Light Waltz", key: "C", chords: ["C", "F", "G"] };
const HARBOR = { title: "Harbor Bell", key: "G", chords: ["G", "C", "D"] };
const IN_KEY: Record<string, Record<number, [key: string, chords: string]>> = {
  [PORCH.title]: { 0: ["C major", "C F G"], 1: ["Db major", "Db Gb Ab"], 2: ["D major", "D G A"], 3: ["Eb major", "Eb Ab Bb"], 4: ["E major", "E A B"], 5: ["F major", "F Bb C"] },
  [HARBOR.title]: { 0: ["G major", "G C D"], [-3]: ["E major", "E A B"], [-2]: ["F major", "F Bb C"] },
};

if (LIVE.some(wanted)) {
  let apiBase = "";
  const sites: Site[] = await Promise.all(["lee", "mo", "ana"].map((who) => openSite(root, `check-live-key-lock-${who}`, () => apiBase, ["--autoplay-policy=no-user-gesture-required"])));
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
    await site.send("Page.addScriptToEvaluateOnNewDocument", { source: FRAMES });
    // The lines a page holds, so a case can cut them: offline alone leaves an open socket up.
    await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__lines = new Set(); for (const name of ["WebSocket", "RTCPeerConnection"]) { const Real = window[name]; window[name] = class extends Real { constructor(...args) { super(...args); window.__lines.add(this); } }; } window.__cut = () => { for (const line of window.__lines) line.close(); window.__lines.clear(); };`,
    });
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
      /** The press alone, so what it does is timed from the moment the hold is long enough. */
      async press(target: string, type: "pointerdown" | "pointerup") {
        await until(target, "the control");
        await evaluate(`${target}.dispatchEvent(new PointerEvent(${js(type)}, { bubbles: true, pointerId: 1, button: 0, isPrimary: true }))`);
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
          await evaluate(`(${button("Click out loud")} ?? ${button("Join gig", `document.querySelector(".gig-strip")`)})?.click()`);
          return IN.includes(await strip());
        });
        await until(`location.hash.startsWith(${js(`#/gig/${gig.bandId}/${gig.gigId}/`)}) && document.querySelector(".live-nav") && document.querySelector("#chord-section")`, "the gig's sheet");
      },
      synced: () => waitFor(`${name}'s phone to have the band's clock`, 20_000, async () => (await strip()) === "synced"),
      seen: () => evaluate<Seen>("window.__shown()"),
      frames: () => evaluate<Seen[]>("window.__frames"),
      reload: async (hash: string) => {
        await evaluate(`(window.__old = true, history.replaceState(null, "", ${js(hash)}), location.reload())`);
        await until(`!window.__old && document.querySelector("#root")?.childElementCount`, "the app again", 20_000);
      },
      async openDrawer() {
        await until(HANDLE, "the drawer's handle");
        if ((await evaluate(`${HANDLE}.getAttribute("aria-expanded")`)) !== "true") await phone.tap(HANDLE, "the drawer's handle");
        await until(control("key-up"), "the key controls in the drawer");
      },
      async closeDrawer() {
        await evaluate(`document.querySelector("[data-stage-handle][aria-expanded=true]")?.click()`);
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
    for (const { title, key: root, chords } of [PORCH, HARBOR]) {
      const line = `[${chords[0]}]amber [${chords[1]}]bicycle [${chords[2]}]canvas`;
      const chordpro = [`{title: ${title}}`, "{artist: The Late Shift}", `{key: ${root}}`, "{tempo: 120}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 24 }, () => line), "{end_of_verse}"].join("\n");
      songIds.push((await ana.post("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null })).songId);
    }
    const keys = { [songIds[0]]: 2, [songIds[1]]: -3 };
    const setlistId = (await ana.post("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], keys, choice: "public", localId: null })).setlistId as string;
    const storedKeys = async () => (await ana.post("/api/bands/library", { bandId })).setlists.find((item: Json) => item.setlistId === setlistId).keys;
    assert.deepEqual(await storedKeys(), keys, "the setlist holds its keys");

    const phones = await Promise.all(sites.map((site, i) => phoneOn(site, ["Lee", "Mo", "Ana"][i])));
    const [leePhone, moPhone, anaPhone] = phones;
    await Promise.all(phones.map((phone, i) => phone.signIn(players[i])));
    // Each account's own way of showing chords, and Mo's own key and speed for the first song, all set before the session.
    const [ref] = songIds.map((id) => `${bandId}/${id}`);
    const own = { versions: [{ name: "Mo's way", bpm: 120, marks: [{ at: 0, progress: 0 }, { at: 40, progress: 0.7 }, { at: 120, progress: 1 }], semitones: 5, metronomeBpm: 120, scrollPercent: 100, notation: "notes" }], selected: 0 };
    for (const id of songIds) {
      await moPhone.evaluate(`localStorage.setItem(${js(`leadSheetsNotation.${bandId}/${id}`)}, ${js(js("nashville"))})`);
      await anaPhone.evaluate(`localStorage.setItem(${js(`leadSheetsNotation.${bandId}/${id}`)}, ${js(js("chords"))})`);
    }
    await moPhone.evaluate(`localStorage.setItem(${js(`leadSheetsScrollVersions.${ref}`)}, ${js(js(own))})`);
    await Promise.all(phones.map((phone) => phone.reload("#/songs")));

    where = async () => (await Promise.all(phones.map(async (phone) => `${phone.name}: ${await phone.evaluate("location.hash.slice(0, 40)")} strip=${await phone.strip()} ${js(await phone.seen())}`))).join(" · ");
    /** What a phone must show for a song at `semitones`: its own way of showing chords, in the band's key. */
    const due = (phone: Phone, song: string, semitones: number): Seen => {
      const [name, chords] = IN_KEY[song][semitones];
      return { song, key: name, sheet: name, chords: phone === moPhone ? "1 4 5" : chords, lyrics: phone !== anaPhone };
    };
    const allShow = (song: string, semitones: number, ms = 1_000, of: Phone[] = phones) =>
      Promise.all(of.map((phone) => waitFor(`${phone.name}'s phone shows ${song} at ${semitones}`, ms, async () => {
        const seen = await phone.seen();
        if (js(seen) !== js(due(phone, song, semitones))) throw new Error(`it shows ${js(seen)}, due ${js(due(phone, song, semitones))}`);
        return true;
      })));
    /**
     * One hold on the leader's step. The time counts from the half second the hold takes. A miss says whether the change
     * came late or never, and the longest this phone went without a frame, since the hold is timed by frames.
     */
    const step = async (phone: Phone, way: "key-up" | "key-down", song: string, to: number, of: Phone[] = phones) => {
      await phone.openDrawer();
      await phone.evaluate("void (window.__stall = 0)");
      await phone.press(control(way), "pointerdown");
      await pause(500);
      const from = Date.now();
      await allShow(song, to, 1_000, of).catch(async (error: Error) => {
        const late = await allShow(song, to, 5_000, of).then(() => `all in the new key ${Date.now() - from} ms after the hold`, () => "never in the new key");
        throw new Error(`${error.message}; ${late}, and ${phone.name}'s page went ${Math.round(await phone.evaluate<number>("window.__stall"))} ms without a frame`);
      });
      const took = Date.now() - from;
      await phone.press(control(way), "pointerup");
      return took;
    };

    const session = { bandId, gigId: newId("gig") };
    let begun = false;
    /** The one session the cases share, begun by the first of them that runs. */
    const live = async () => {
      if (begun) return;
      begun = true;
      await lee.post("/api/bands/gig/go-live", { ...session, setlistId, date: TODAY, lineup: players.map((who) => who.userId) });
      await Promise.all(phones.map((phone) => phone.into(session)));
      await waitFor("Lee to lead", 10_000, async () => (await leePhone.strip()) === "leading");
      await Promise.all([moPhone, anaPhone].map((phone) => phone.synced()));
    };
    await check("starts-in-setlist-key: Lee goes live and all three show song 1 two semitones up", async () => {
      await live();
      await allShow(PORCH.title, 2, 5_000);
      for (const phone of phones) for (const frame of await phone.frames()) if (frame.song === PORCH.title) assert.equal(frame.sheet, "D major", `${phone.name}'s first frame of the song is in the band's key`);
    });

    await check("leader-changes: Lee holds the drawer's plus once, and within 1 s all three sheets and titles show the new key", async () => {
      const took = await step(leePhone, "key-up", PORCH.title, 3);
      assert.ok((await leePhone.evaluate<string>(`document.querySelector("[data-stage-key]")?.textContent`)).includes("Eb"), "the drawer names the key too");
      return `${took} ms after the hold`;
    });

    await check("hold-traps: a tap moves nothing and says how, and one long hold is one step", async () => {
      await leePhone.openDrawer();
      await leePhone.tap(control("key-up"), "a quick tap on plus");
      await leePhone.until(`document.querySelector("[data-stage-note]")?.textContent.trim() === "Hold to move the band"`, "the hint", 2_000);
      await pause(700);
      await allShow(PORCH.title, 3);
      await leePhone.press(control("key-down"), "pointerdown");
      await pause(1_800);
      await allShow(PORCH.title, 2);
      await leePhone.press(control("key-down"), "pointerup");
      await pause(300);
      await allShow(PORCH.title, 2);
      await step(leePhone, "key-up", PORCH.title, 3);
    });

    await check("notation-own: after Lee's change Mo still reads numbers, Ana chords with no words and Lee chords over words, in the new key", async () => {
      const [leeSees, moSees, anaSees] = await Promise.all(phones.map((phone) => phone.seen()));
      assert.deepEqual([leeSees.chords, leeSees.lyrics], ["Eb Ab Bb", true]);
      assert.deepEqual([moSees.chords, moSees.lyrics, moSees.key], ["1 4 5", true, "Eb major"]);
      assert.deepEqual([anaSees.chords, anaSees.lyrics], ["Eb Ab Bb", false]);
    });

    await check("follower-locked: Mo's own +5 does not show, no control on Mo's stage changes the key, and a change forced from Mo's phone moves nothing", async () => {
      assert.equal(await moPhone.evaluate(`JSON.parse(localStorage.getItem(${js(`leadSheetsScrollVersions.${ref}`)})).versions[0].semitones`), 5, "Mo's phone holds the +5");
      for (const phone of [moPhone, anaPhone]) {
        assert.equal(await phone.evaluate(`${KEY_CONTROLS}.length`), 0, `${phone.name}'s stage has no key control`);
        await phone.menu();
        assert.equal(await phone.evaluate(`${KEY_CONTROLS}.length`), 0, `nor does ${phone.name}'s •••`);
        await phone.tap(control("more"), "••• again");
      }
      const forced = await moPhone.evaluate<Json>(`${SESSION}.tap({ kind: "key", song: ${js(songIds[0])}, semitones: 7 })`);
      // Past the phone's own rule too: Mo's socket names a key in a state it says the leader made.
      const sent = await moPhone.evaluate<number>(`(() => {
        const state = ${SESSION}.view().state;
        const op = { kind: "key", song: ${js(songIds[0])}, semitones: 7, opId: "forced-1", epoch: state.epoch };
        const lines = [...window.__lines].filter((line) => line instanceof WebSocket && line.readyState === 1 && line.url.includes("/api/rooms/"));
        for (const leader of [state.leader, ${js(mo.userId)}]) for (const line of lines) line.send(JSON.stringify({ kind: "gig-op", op, at: state.changedAt + 1, state: { ...state, leader, keys: { ...state.keys, [op.song]: 7 }, rev: state.rev + 1 } }));
        return lines.length;
      })()`);
      assert.ok(sent > 0, "Mo's phone has a line to the room");
      await pause(1_000);
      await allShow(PORCH.title, 3);
      assert.deepEqual(forced, { ok: false, refused: "not-allowed" });
      await Promise.all([moPhone, anaPhone].map((phone) => phone.synced()));
    });

    await check("next-song: on Next every phone shows the next song in its own session key, and Prev brings the first back in its key", async () => {
      await leePhone.closeDrawer();
      await leePhone.tap(`document.querySelector('.live-nav [aria-label="Next song"]')`, "Next");
      await allShow(HARBOR.title, -3, 3_000);
      await step(leePhone, "key-up", HARBOR.title, -2);
      await leePhone.closeDrawer();
      await leePhone.tap(`document.querySelector('.live-nav [aria-label="Previous song"]')`, "Prev");
      await allShow(PORCH.title, 3, 3_000);
    });

    await check("late-joiner: Ana opens the session after a change, and her first painted frame of the song is in the leader's key", async () => {
      await anaPhone.reload("#/songs");
      await step(leePhone, "key-up", PORCH.title, 4, [leePhone, moPhone]);
      await anaPhone.evaluate("void (window.__frames = [])");
      await anaPhone.into(session);
      await allShow(PORCH.title, 4, 5_000);
      const frames = await anaPhone.frames();
      assert.deepEqual(frames.map((frame) => [frame.sheet, frame.chords]), frames.map(() => ["E major", "E A B"]), "no frame in another key");
      return `${frames.length} distinct frame(s)`;
    });

    await check("reload: a phone that reloads on the stage paints the leader's key from its first frame", async () => {
      await moPhone.reload(await moPhone.evaluate("location.hash"));
      await allShow(PORCH.title, 4, 15_000);
      await moPhone.synced();
      const frames = await moPhone.frames();
      assert.deepEqual(frames.map((frame) => frame.sheet), frames.map(() => "E major"), "no frame in another key");
    });

    await check("widths: at six widths in day and stage the leader's drawer has the key steps, a follower has none, and nothing is cut or covered", async () => {
      const wrong: string[] = [];
      await leePhone.openDrawer();
      for (const [phone, role] of [[leePhone, "leader"], [moPhone, "follower"]] as const) {
        for (const theme of THEMES) {
          await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          for (const px of WIDTHS) {
            await phone.size(px);
            await pause(300);
            const bad = await phone.evaluate<string[]>(`(() => {
              const bad = [];
              for (const el of document.querySelectorAll(".drawer-click button, .drawer-click [role=group]")) {
                const box = el.getBoundingClientRect();
                const name = el.getAttribute("aria-label") ?? el.textContent.trim();
                if (box.left < 0 || box.right > innerWidth || box.bottom > innerHeight || box.top < 0) bad.push(name + " is off the screen");
                if (el.tagName === "BUTTON" && (box.width < 44 || box.height < 44)) bad.push(name + " is " + box.width + " by " + box.height + " px");
                if (!el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))) bad.push(name + " is covered");
              }
              const drawer = document.querySelector("[data-stage-drawer-body]");
              if (drawer && drawer.scrollHeight > drawer.clientHeight + 1) bad.push("the drawer is cut");
              const label = document.querySelector("[data-stage-key]");
              if (label && label.scrollWidth > label.clientWidth + 1) bad.push("the key's name is cut");
              if (document.documentElement.scrollWidth > innerWidth) bad.push("the page is wider than the screen");
              if (${KEY_CONTROLS}.length > 0 !== ${role === "leader"}) bad.push(${role === "leader"} ? "no key steps" : "a key control");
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
      await leePhone.closeDrawer();
      assert.deepEqual(wrong, []);
    });

    await check("after-leave: Mo leaves the session and Mo's own +5 shows again on the song outside it", async () => {
      await moPhone.tap(control("exit"), "Leave on the top bar");
      await moPhone.tap(`document.querySelector('[data-live-exit] [data-exit="go"]:not([disabled])')`, "Leave in the question");
      await moPhone.until(`!document.querySelector(".live-nav")`, "off the stage");
      await moPhone.go(`#/band/${bandId}/song/${songIds[0]}`);
      // The song comes from the band read, which the app gives 15 s before it says the song isn't here. The case is about the
      // key, so it waits longer than that and says how long the page took.
      const from = Date.now();
      await waitFor("Mo's own key", 25_000, async () => {
        const { song, sheet } = await moPhone.seen();
        return song === PORCH.title && sheet === "F major";
      }).catch(async (error: Error) => {
        const page = await moPhone.evaluate<string>(`document.querySelector(".missing")?.textContent ?? "no words"`);
        const reads = await moPhone.evaluate<string>(`JSON.stringify({ now: Math.round(performance.now()), reads: performance.getEntriesByType("resource").filter((r) => /bands\\/(library|open)$/.test(r.name)).map((r) => [r.name.split("/").pop(), Math.round(r.startTime), Math.round(r.duration), r.responseStatus]) })`);
        throw new Error(`${error.message}; the page says "${page}", band reads [name, start, ms, status] ${reads}`);
      });
      const took = Date.now() - from;
      await allShow(PORCH.title, 4, 1_000, [leePhone, anaPhone]);
      await moPhone.into(session);
      await moPhone.synced();
      await allShow(PORCH.title, 4, 5_000);
      return `Mo's page took ${took} ms`;
    });

    await check("take-over: Lee drops, Mo, the backup, takes the lead, the keys stay, and Mo's change reaches all three", async () => {
      await live();
      await leePhone.openDrawer();
      await leePhone.hold(control("key-up"), "plus");
      const at = await moPhone.evaluate<Record<string, number>>(`${SESSION}.view().state.keys`);
      const now = at[songIds[0]];
      assert.notEqual(now, 2, "Lee has moved it from the setlist's key");
      await leePhone.menu();
      await leePhone.tap(control("change-backup"), "Change backup");
      await leePhone.tap(`document.querySelector('[data-stage-backup=${js(mo.userId)}]')`, "Mo");
      await leePhone.closeDrawer();
      await waitFor("Mo's phone to know", 5_000, () => moPhone.evaluate(`${SESSION}.view().state.backup === ${js(mo.userId)}`));
      await leePhone.loseSignal();
      await waitFor("Mo is told Lee dropped", 45_000, async () => {
        if (!(await moPhone.has(`document.querySelector("[data-stage-menu]")`))) await moPhone.menu();
        return moPhone.has(control("take-lead"));
      });
      await moPhone.hold(control("take-lead"), "Take the lead");
      await waitFor("Mo to lead", 5_000, async () => (await moPhone.strip()) === "leading");
      await allShow(PORCH.title, now, 2_000);
      assert.deepEqual(await moPhone.evaluate(`${SESSION}.view().state.keys`), at, "every song's key came with the lead");
      await leePhone.findSignal();
      await waitFor("Lee's phone to follow Mo", 20_000, async () => ["synced", "stepped-down"].includes(await leePhone.strip()));
      assert.equal(await leePhone.evaluate(`${KEY_CONTROLS}.length`), 0, "Lee has no key steps now");
      await step(moPhone, "key-down", PORCH.title, now - 1);
    });

    await check("session-only: after End the band setlist's keys are what they were before the session", async () => {
      await live();
      await ana.post("/api/bands/gig/end", session);
      assert.deepEqual(await storedKeys(), keys);
    });

    const planned = async (name: string) => {
      const gig = { bandId, gigId: newId("gig") };
      await ana.post("/api/bands/gig/plan", { ...gig, setlistId, name, date: TODAY, lineup: players.map((who) => who.userId), leader: lee.userId });
      return gig;
    };
    await check("planned-gig: a planned gig started from its pack begins in the setlist's keys", async () => {
      const gig = await planned("Friday");
      const pack = await mo.post("/api/bands/gig/pack", gig);
      assert.deepEqual(pack.keys, keys, "the pack carries the keys");
      // The strip of the gig just ended stays until the player closes it, and holds back the next gig's Start.
      const close = `document.querySelector('.gig-strip[data-strip="ended"] [aria-label="Close"]')`;
      if ((await leePhone.strip()) === "ended") await leePhone.tap(close, "Close on the ended gig");
      await leePhone.until(`!${close}`, "the ended gig's strip gone");
      await leePhone.go(`#/gig/${bandId}/${gig.gigId}`);
      await leePhone.tap(`(${leePhone.button("Get ready")} ?? document.querySelector(".gig-count"))`, "Get ready, or the set already here", 15_000);
      const start = leePhone.button("Hold to start the gig", `document.querySelector(".gig-strip")`);
      await leePhone.until(start, "Hold to start", 15_000);
      await leePhone.hold(start, "Hold to start");
      await waitFor("Lee to lead", 10_000, () => leePhone.evaluate(`!!${SESSION}?.view().state`));
      await Promise.all([moPhone, anaPhone].map((phone) => phone.into(gig)));
      await allShow(PORCH.title, 2, 5_000);
      await ana.post("/api/bands/gig/end", gig);
    });

    await check("old-state: a session whose stored state has no keys opens and shows every song as written", async () => {
      const gig = await planned("Saturday");
      // The start an older app sends, over a socket of Lee's.
      const { keys: _none, ...state } = G.startGig({ gigId: gig.gigId, order: songIds, leader: lee.userId, admin: ana.userId, backup: null, lineup: players.map((who) => who.userId), route: "auto", scrollAlong: false, now: band(Date.now()) });
      const line = new WebSocket(lee.socketUrl(bandId), { headers: { origin, cookie: lee.cookie } } as unknown as string[]);
      const heard: Json[] = [];
      line.addEventListener("message", (event) => heard.push(JSON.parse(String(event.data))));
      const hear = (kind: string) => waitFor(`the room's ${kind}`, 5_000, () => heard.some((message) => message.kind === kind));
      await hear("hello");
      line.send(js({ kind: "join-gig", gigId: gig.gigId }));
      await hear("gig");
      line.send(js({ kind: "gig-start", state, at: state.changedAt }));
      await waitFor("the session to be live", 5_000, async () => (await ana.post("/api/bands/gig/open", gig)).gig.status === "live");
      line.close();
      await Promise.all(phones.map((phone) => phone.into(gig)));
      await allShow(PORCH.title, 0, 5_000);
      // And it takes a key like any other.
      await step(leePhone, "key-up", PORCH.title, 1);
    });

    await check("starts-in-setlist-key: no page errors", async () => {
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
