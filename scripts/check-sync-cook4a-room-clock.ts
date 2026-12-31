import { build, type Plugin } from "esbuild";
import { join, resolve } from "node:path";

/**
 * Band Live on the Room's clock: the app's own room line, links, gig state and live model, one copy per phone, on a
 * virtual clock against a small Room that keeps order and answers as worker/room.ts does. Each phone has its own clock
 * error and rate, its own path, and can freeze, sleep, lose signal or run an older build. Every delay comes from the seed.
 * The direct link is a stand-in (check:links and check:mirror open real ones), so what is checked here is when a phone
 * dials one and what it uses it for. The Room's own side runs for real in check:fanout.
 */
const js = JSON.stringify;
let failures = 0;
async function check(name: string, run: () => string | void | Promise<string | void>) {
  try {
    const note = await run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n").slice(0, 4).join("\n     ")}`);
  }
}
function must(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const f = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : String(n));

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- the app, bundled once -------------------------------------------------------------------------------------

const src = resolve(import.meta.dirname, "..", "src");
/** The real peer-link.ts opens an RTCPeerConnection. This one says when it dials and carries the wire over the test's own path. */
const fakePeer: Plugin = {
  name: "fake-peer",
  setup(b) {
    b.onResolve({ filter: /\/peer-link$/ }, () => ({ path: "peer-link", namespace: "fake" }));
    b.onLoad({ filter: /.*/, namespace: "fake" }, () => ({
      resolveDir: join(src, "links"),
      loader: "ts",
      contents: `
        import { WiredLink } from "./wire";
        export const WIFI_HEAD_START_MS = 1000;
        export const PRFLX_SETTLE_MS = 500;
        const peer = (a, rows, signal, dials, bandNow) => {
          const side = dials ? "d" : "a";
          const link = new WiredLink(rows[0]?.route ?? "wifi", (wire) => __direct.send(a, side, wire), () => __direct.end(a, side), bandNow);
          __direct.add(a, side, link, dials);
          if (dials) signal({ a, sdp: "offer" });
          return { a, link, hear(intro) { if (!intro.sdp) return; if (!dials) signal({ a, sdp: "answer" }); __direct.open(a); }, relabel: async () => {} };
        };
        export const dialPeer = (a, rows, signal) => peer(a, rows, signal, true, null);
        export const answerPeer = (a, rows, signal, bandNow) => peer(a, rows, signal, false, bandNow);`,
    }));
  },
};
const bundled = await build({
  stdin: {
    contents: `
      export { liveGig, leaderHeard, stripOf } from "./gig-live-model";
      export { roomLine } from "./links/server-link";
      export { asGigState } from "./leader-fanout";
      export { startGig } from "./gig-state";
      export * as routes from "./routes";`,
    resolveDir: src,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "iife",
  globalName: "__app",
  logLevel: "silent",
  plugins: [fakePeer],
});
const code = `${bundled.outputFiles[0].text}\nreturn __app;`;

// ---- virtual time ----------------------------------------------------------------------------------------------

type Phone = ReturnType<World["phone"]>;
type Path = { up: number; down: number; jitter: number };
type Setup = {
  ppm?: number;
  /** How far this phone's clock is from the Room's when the run begins. */
  off?: number;
  path?: Partial<Path>;
  /** A build from before the Room clock: no heartbeat, no `clock` on its joins. */
  old?: boolean;
  route?: "auto" | "band_wifi" | "direct_cell" | "server";
  /** Drops or rewrites what this phone hears. */
  hears?: (message: any) => any;
};
const GIG = "gig_one";
const EPOCH = 1_790_000_000_000;

class World {
  now = 0;
  private queue: { at: number; n: number; run: () => void }[] = [];
  private n = 0;
  readonly roll: () => number;
  phones: Phone[] = [];
  state: any = null;
  leader: string;
  sockets: { id: string; phone: Phone; open: boolean; gig: boolean; openedAt: number; joinedAt: number; beatAt: number; presence: string; give(data: string): void; drop(code: number): void }[] = [];
  /** A Room from before it kept time answers no time ping. */
  keepsTime = true;
  roomJump = 0;
  joins: any[] = [];
  leaderPings = 0;
  dials = 0;
  private direct = new Map<string, { links: Record<string, any>; phones: Record<string, Phone> }>();
  constructor(seed: number, leader = "lee") {
    this.roll = seeded(seed);
    this.leader = leader;
    const look = () => {
      this.presence(false);
      this.at(1000, look);
    };
    this.at(1000, look);
  }
  at(wait: number, run: () => void) {
    const item = { at: this.now + Math.max(0, wait), n: (this.n += 1), run };
    let i = this.queue.length;
    this.queue.push(item);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.before(this.queue[up], item)) break;
      this.queue[i] = this.queue[up];
      i = up;
    }
    this.queue[i] = item;
  }
  private before = (a: { at: number; n: number }, b: { at: number; n: number }) => a.at < b.at || (a.at === b.at && a.n < b.n);
  private pop() {
    const top = this.queue[0];
    const last = this.queue.pop()!;
    if (this.queue.length === 0) return top;
    let i = 0;
    for (;;) {
      let kid = 2 * i + 1;
      if (kid >= this.queue.length) break;
      if (kid + 1 < this.queue.length && this.before(this.queue[kid + 1], this.queue[kid])) kid += 1;
      if (this.before(last, this.queue[kid])) break;
      this.queue[i] = this.queue[kid];
      i = kid;
    }
    this.queue[i] = last;
    return top;
  }
  async run(ms: number, each?: () => void, everyMs = 20) {
    const end = this.now + ms;
    let next = this.now;
    while (this.now < end) {
      const soon = Math.min(end, each ? next : end);
      while (this.queue.length && this.queue[0].at <= soon) {
        const item = this.pop();
        this.now = Math.max(this.now, item.at);
        item.run();
        // The app's own promises (a ping's answer) settle before the next event.
        for (let i = 0; i < 4; i += 1) await null;
      }
      this.now = soon;
      if (each && soon >= next) {
        each();
        next += everyMs;
      }
    }
  }
  roomMs = () => EPOCH + this.now + this.roomJump;

  // -- the Room
  send(message: object, to = this.sockets) {
    const text = js(message);
    for (const socket of [...to]) if (socket.open) socket.give(text);
  }
  inGig = () => this.sockets.filter((socket) => socket.open && socket.gig);
  presence(everyone: boolean) {
    if (!this.state || this.state.status !== "live") return;
    const leader = this.state.leader;
    const heard = this.inGig().filter((s) => s.phone.id === leader).map((s) => Math.max(s.beatAt, s.joinedAt, s.openedAt));
    const quietMs = heard.length ? Math.round(this.now - Math.max(...heard)) : null;
    const state = quietMs === null || quietMs >= 30_000 ? "dropped" : quietMs >= 10_000 ? "quiet" : "answering";
    for (const socket of this.inGig()) {
      if (!everyone && socket.presence === `${leader} ${state}`) continue;
      socket.presence = `${leader} ${state}`;
      this.send({ kind: "leader-presence", gigId: GIG, leader, state, quietMs }, [socket]);
    }
  }
  hear(socket: World["sockets"][number], text: string) {
    if (!socket.open) return;
    if (text === "beat") {
      socket.beatAt = this.now;
      return socket.give("beat");
    }
    const message = JSON.parse(text);
    if (message.kind === "time") return this.keepsTime ? this.send({ kind: "time", n: message.n, t0: message.t0, at: Math.floor(this.roomMs()) + 0.5 }, [socket]) : this.send({ kind: "error", error: "bad-message" }, [socket]);
    if (message.kind === "join-gig" || message.kind === "gig-state") {
      this.joins.push({ who: socket.phone.id, ...message });
      if (!socket.gig) socket.openedAt = this.now;
      socket.gig = true;
    }
    if (message.kind === "gig-state") return this.send({ kind: "gig-state", state: this.state, at: this.state ? this.roomMs() : null }, [socket]);
    if (message.kind === "join-gig") {
      if (message.openedAt !== undefined) socket.openedAt = message.openedAt - EPOCH;
      socket.joinedAt = this.now;
      const leads = this.state?.leader ?? this.leader;
      const lead = this.inGig().filter((s) => s.phone.id === leads).sort((a, b) => a.openedAt - b.openedAt)[0];
      const tell = (to: World["sockets"][number]) => this.send({ kind: "gig", gigId: GIG, you: to.id, leader: lead?.id ?? null, openedAt: EPOCH + to.openedAt }, [to]);
      if (lead === socket) for (const other of this.inGig()) if (other !== socket) tell(other);
      tell(socket);
      return this.presence(true);
    }
    if (message.kind === "gig-start" || message.kind === "gig-op") {
      if (this.state && message.state.epoch < this.state.epoch) return this.send({ kind: "gig-refused", opId: message.op?.opId ?? null, refused: "stale-epoch" }, [socket]);
      this.state = message.state;
      this.send({ kind: "gig-state", state: this.state, at: this.roomMs() }, this.inGig().filter((other) => other !== socket));
      return this.presence(false);
    }
    if (message.kind === "link" && message.body?.k === "ping") this.leaderPings += 1;
    const target = this.sockets.find((other) => other.open && other.id === message.to);
    if (!target) return this.send({ kind: "error", error: "no-peer", to: message.to }, [socket]);
    this.send({ kind: message.kind, from: socket.id, body: message.body, rx: this.roomMs(), tx: this.roomMs() }, [target]);
  }

  // -- a phone
  phone(id: string, setup: Setup = {}) {
    const world = this;
    const path: Path = { up: 25, down: 25, jitter: 10, ...setup.path };
    const rate = 1 + (setup.ppm ?? 0) * 1e-6;
    const origin = EPOCH + (setup.off ?? 0);
    const born = world.now;
    let lost = 0;
    let frozen: (() => void)[] | null = null;
    let signal = true;
    let visible = "visible";
    const doc = new Map<string, Set<() => void>>();
    const clockMs = () => born + (world.now - born) * rate - lost;
    const awake = (run: () => void) => (frozen ? void frozen.push(run) : run());
    const timers = new Set<object>();
    const after = (run: () => void, ms = 0, every = false) => {
      const key = {};
      timers.add(key);
      const once = () => world.at(Math.max(0, ms) / rate, () => awake(() => {
        if (!timers.has(key)) return;
        if (every) once();
        else timers.delete(key);
        run();
      }));
      once();
      return key;
    };
    const clear = (key: object) => void timers.delete(key);
    let upAt = 0;
    let downAt = 0;
    const leg = (ms: number) => ms + world.roll() * path.jitter;
    class FakeSocket {
      static OPEN = 1;
      readyState = 0;
      private hearing = new Map<string, Set<(event: any) => void>>();
      private socket: World["sockets"][number];
      constructor() {
        const socket = (this.socket = {
          id: `${id}-${world.sockets.length + 1}`, phone: phone as Phone, open: false, gig: false, openedAt: 0, joinedAt: 0, beatAt: -Infinity, presence: "",
          give: (data: string) => {
            downAt = Math.max(downAt, world.now + leg(path.down));
            world.at(downAt - world.now, () => awake(() => {
              if (this.readyState !== 1 || !signal) return;
              let text = data;
              if (setup.hears && data !== "beat") {
                const changed = setup.hears(JSON.parse(data));
                if (changed === null) return;
                text = typeof changed === "string" ? changed : js(changed);
              }
              this.tell("message", { data: text });
            }));
          },
          drop: (code: number) => {
            if (this.readyState === 3) return;
            this.readyState = 3;
            socket.open = false;
            awake(() => this.tell("close", { code }));
          },
        });
        world.sockets.push(socket);
        world.at(leg(path.up), () => {
          if (!signal || this.readyState === 3) return socket.drop(1006);
          socket.open = true;
          this.readyState = 1;
          world.send({ kind: "hello", you: socket.id, peers: [], lineups: [GIG] }, [socket]);
        });
      }
      addEventListener(type: string, cb: (event: any) => void) {
        this.hearing.set(type, (this.hearing.get(type) ?? new Set()).add(cb));
      }
      private tell(type: string, event: any) {
        for (const cb of this.hearing.get(type) ?? []) cb(event);
      }
      send(text: string) {
        if (setup.old && text === "beat") return;
        upAt = Math.max(upAt, world.now + leg(path.up));
        if (signal) world.at(upAt - world.now, () => world.hear(this.socket, text));
      }
      close() {
        this.readyState = 3;
        this.socket.open = false;
      }
    }
    const document = {
      get visibilityState() {
        return visible;
      },
      addEventListener: (type: string, cb: () => void) => void doc.set(type, (doc.get(type) ?? new Set()).add(cb)),
      removeEventListener: (type: string, cb: () => void) => void doc.get(type)?.delete(cb),
    };
    const direct = {
      add(a: string, side: string, link: any, dials: boolean) {
        if (dials) world.dials += 1;
        const pair = world.direct.get(a) ?? { links: {}, phones: {} };
        pair.links[side] = link;
        pair.phones[side] = phone as Phone;
        world.direct.set(a, pair);
      },
      open(a: string) {
        for (const link of Object.values(world.direct.get(a)?.links ?? {})) link.opened();
      },
      send(a: string, side: string, wire: any) {
        const pair = world.direct.get(a)!;
        const to = side === "d" ? "a" : "d";
        if (wire.k === "ping") world.leaderPings += 1;
        world.at(2 + world.roll() * 2, () => pair.phones[to]?.awake(() => pair.links[to]?.receive(wire)));
      },
      end(a: string, side: string) {
        const to = side === "d" ? "a" : "d";
        world.at(2, () => world.direct.get(a)?.links[to]?.end("The link to the leader dropped"));
      },
    };
    const app = new Function("performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "document", "WebSocket", "fetch", "crypto", "__direct", "window", "Date", code)(
      { timeOrigin: origin, now: clockMs }, after, clear, (run: () => void, ms: number) => after(run, ms, true), clear, document, FakeSocket,
      () => Promise.reject(new Error("no network")), { randomUUID: () => `peer-${(world.n += 1)}` }, direct, undefined,
      // An op's id holds the time it was made. On the real clock two pages of one player could make the same id.
      class extends Date { static now = () => Math.floor(origin + clockMs()); },
    );
    let changes = 0;
    const local = () => origin + clockMs();
    const phone = {
      id,
      app,
      live: null as any,
      line: null as any,
      awake,
      local,
      joinedAt: 0,
      changes: () => changes,
      join() {
        phone.joinedAt = world.now;
        phone.line = app.roomLine("ws://room", { build: "a".repeat(12) });
        const route = setup.route ?? "auto";
        phone.live = app.liveGig({ me: id, gigId: GIG, room: phone.line, ...(app.routes.CHOICE_ROUTES ? { rows: app.routes.CHOICE_ROUTES[route] } : {}), onChange: () => (changes += 1) });
      },
      start(plan: object = {}) {
        phone.live.start({ order: ["s1", "s2", "s3"], admin: "lee", backup: "mo", lineup: world.phones.map((p) => p.id), route: setup.route ?? "auto", scrollAlong: true, ...plan });
      },
      tap: (body: object) => phone.live.tap(body),
      /** How far this phone's band time is from the Room's clock, in ms. */
      error: () => {
        const t = phone.live.bandAt(local());
        return t === null ? null : t - world.roomMs();
      },
      synced: () => phone.live.view().confidence === "synced" && phone.live.bandAt(local()) !== null,
      strip: () => app.stripOf({ me: id, gigName: "Porch night", plannedLeader: world.leader, names: {}, phase: "joined", view: phone.live.view(), bandNow: phone.live.bandNow() }),
      freeze: () => void (frozen ??= []),
      thaw() {
        const held = frozen ?? [];
        frozen = null;
        for (const run of held) run();
      },
      /** The page goes away and comes back, as at a lock. `stopped` ms of it are missing from the phone's clock. */
      hide() {
        visible = "hidden";
        for (const cb of doc.get("visibilitychange") ?? []) cb();
      },
      show(stopped = 0) {
        lost += stopped;
        phone.thaw();
        visible = "visible";
        for (const cb of doc.get("visibilitychange") ?? []) cb();
      },
      loseSignal() {
        signal = false;
        for (const socket of world.sockets) if (socket.phone === phone) socket.drop(1006);
      },
      findSignal: () => void (signal = true),
    };
    world.phones.push(phone);
    return phone;
  }
}

/** Runs until `ok`, and returns how long it took. */
async function until(world: World, what: string, ms: number, ok: () => boolean) {
  const from = world.now;
  while (!ok()) {
    if (world.now - from >= ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await world.run(10);
  }
  return world.now - from;
}

const PEOPLE: [string, Setup][] = [
  ["lee", { ppm: 30, off: 4200, path: { up: 20, down: 20, jitter: 14 } }],
  ["mo", { ppm: -25, off: -900, path: { up: 30, down: 30, jitter: 20 } }],
  ["sam", { ppm: 45, off: 60_000, path: { up: 45, down: 45, jitter: 30 } }],
  ["ana", { ppm: -40, off: 13, path: { up: 12, down: 12, jitter: 8 } }],
];
/** A band in the gig, the leader started, everyone in time, and the click running. */
async function band(seed: number, change: Partial<Record<string, Setup>> = {}) {
  const world = new World(seed);
  const phones = PEOPLE.map(([id, setup]) => world.phone(id, { ...setup, ...change[id] }));
  for (const phone of phones) phone.join();
  const [lee, mo, sam, ana] = phones;
  await until(world, "Lee's phone to lead", 3000, () => lee.live.view().leading);
  lee.start();
  await until(world, "everyone in time", 3000, () => phones.every((phone) => phone.live.view().state && phone.synced()));
  must(lee.tap({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 }).ok, "Lee's count-in was refused");
  await until(world, "the click on every phone", 5000, () => phones.every((phone) => phone.live.click()?.some((step: any) => step.value)));
  return { world, phones, lee, mo, sam, ana };
}
/** Lee, the admin, and Mo, the backup, take the lead from each other. Mo's turn uses up the backup's seat, so Lee gives it back. */
function takeOver(world: World, lee: Phone, mo: Phone) {
  const back = world.state.leader === "mo";
  const out = (back ? lee : mo).tap({ kind: "takeOver" });
  must(out.ok, `a take-over was refused: ${out.refused}`);
  if (back) must(lee.tap({ kind: "setBackup", userId: "mo" }).ok, "Lee could not name Mo the backup");
}
/** Watches every phone each 20 ms: the largest step in its band time, and any moment with no click or no sync. */
function watch(phones: Phone[]) {
  const seen = phones.map((phone) => ({ phone, errors: [] as number[], step: 0, muted: 0, out: 0, last: null as number | null, keys: new Set<string>() }));
  const look = () => {
    for (const one of seen) {
      const error = one.phone.error();
      const { confidence } = one.phone.live.view();
      const click = one.phone.live.click();
      if (click === null || confidence !== "synced") one.muted += 20;
      if (confidence === "out-of-sync") one.out += 1;
      if (click) one.keys.add(js(click));
      if (error === null) continue;
      one.errors.push(Math.abs(error));
      if (one.last !== null) one.step = Math.max(one.step, Math.abs(error - one.last));
      one.last = error;
    }
  };
  return { seen, look };
}
const at = (list: number[], share: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))] ?? NaN;

// ---- the cases -------------------------------------------------------------------------------------------------

await check("finish line: 10 minutes with song changes, hand-offs and signal blips, and each phone has 0 Out of sync, 0 s muted and a clock error of at most 2 / 5 / 10 ms", async () => {
  const { world, phones, lee, mo } = await band(11);
  const { seen, look } = watch(phones);
  const keys = ["s2", "s3", "s1"];
  for (let i = 0; i < 20; i += 1) {
    const leads = phones.find((phone) => phone.id === world.state.leader)!;
    must(leads.tap({ kind: "goTo", key: keys[i % 3] }).ok, "a song change was refused");
    if (i % 5 === 4) takeOver(world, lee, mo);
    if (i % 7 === 3) {
      phones[2 + (i % 2)].loseSignal();
      world.at(4000, () => phones[2 + (i % 2)].findSignal());
    }
    await world.run(30_000, look);
  }
  const words = seen.map(({ phone, errors, muted, out }) => `${phone.id} ${f(at(errors, 0.5))}/${f(at(errors, 0.95))}/${f(at(errors, 1))}${muted || out ? ` muted ${muted} ms, out ${out}` : ""}`).join(", ");
  must(seen.every(({ errors, muted, out }) => errors.length > 29_000 && !muted && !out && at(errors, 0.5) <= 2 && at(errors, 0.95) <= 5 && at(errors, 1) <= 10), words);
  return words;
});

await check("settle: every phone, the leader too, is in time under 1 s after it joins", async () => {
  const slow: string[] = [];
  let worst = 0;
  for (let seed = 1; seed <= 100; seed += 1) {
    const world = new World(seed);
    const phones = PEOPLE.map(([id, setup]) => world.phone(id, setup));
    for (const phone of phones) phone.join();
    // Lee starts at the first moment the app may: the instant the Room names Lee's phone the leader.
    await until(world, "Lee's phone to lead", 3000, () => phones[0].live.view().leading);
    phones[0].start();
    const took = new Map<string, number>();
    await until(world, "everyone in time", 3000, () => {
      for (const phone of phones) if (!took.has(phone.id) && phone.synced()) took.set(phone.id, world.now - phone.joinedAt);
      return took.size === phones.length;
    });
    for (const [id, ms] of took) {
      worst = Math.max(worst, ms);
      if (ms >= 1000) slow.push(`${id} seed ${seed} ${ms} ms`);
    }
    await until(world, "the gig on the Room", 2000, () => world.state !== null);
    must(Math.abs(world.state.changedAt - world.roomMs()) < 3000, `the gig was stamped ${f(world.state.changedAt - world.roomMs())} ms from the Room's clock`);
  }
  must(slow.length === 0, slow.join(", "));
  return `the slowest took ${worst} ms`;
});

await check("start: the leader's strip says Leading only once the gig runs, so the first tap after it moves the band", async () => {
  const early: string[] = [];
  for (let seed = 1; seed <= 20; seed += 1) {
    const world = new World(seed);
    const phones = PEOPLE.map(([id, setup]) => world.phone(id, setup));
    const [lee, mo] = phones;
    for (const phone of phones) phone.join();
    await until(world, "Lee's phone to lead", 3000, () => lee.live.view().leading);
    if (lee.strip().key === "leading") early.push(`seed ${seed} before the start`);
    lee.start();
    await until(world, "Lee's strip to say Leading", 3000, () => lee.strip().key === "leading");
    const tapped = lee.tap({ kind: "scrollStart", version: null, rate: 1, fromSec: 0 });
    if (!tapped.ok) early.push(`seed ${seed} the first tap was refused: ${tapped.refused}`);
    else await until(world, "the band's scroll on Mo's phone", 2000, () => mo.live.view().state?.scroll.some((step: { value: unknown }) => step.value !== null));
  }
  must(early.length === 0, early.join(", "));
});

await check("reload: a leader back in a running gig reads Leading only once in time, so the first tap after it moves the band", async () => {
  const early: string[] = [];
  let worst = 0;
  for (let seed = 1; seed <= 20; seed += 1) {
    const { world, lee, mo } = await band(seed);
    lee.live.close();
    lee.line.close();
    const again = world.phone("lee", PEOPLE[0][1]);
    again.join();
    worst = Math.max(worst, await until(world, "Lee's strip to say Leading", 2000, () => again.strip().key === "leading"));
    const tapped = again.tap({ kind: "scrollStart", version: null, rate: 1, fromSec: 0 });
    if (!tapped.ok) early.push(`seed ${seed} the first tap was refused: ${tapped.refused}`);
    else await until(world, "the band's scroll on Mo's phone", 2000, () => mo.live.view().state?.scroll.some((step: { value: unknown }) => step.value !== null));
  }
  must(early.length === 0, early.join(", "));
  return `Leading after at most ${worst} ms`;
});

await check("hand-offs: 6 in a row move no phone's band time by more than 1 ms, mute no click and leave the click as it was", async () => {
  const { world, phones, lee, mo } = await band(5);
  await world.run(20_000);
  const { seen, look } = watch(phones);
  await world.run(500, look);
  for (let i = 0; i < 6; i += 1) {
    takeOver(world, lee, mo);
    await world.run(2500, look);
    must(world.state.leader === (i % 2 ? "lee" : "mo"), `take-over ${i + 1} never reached the Room`);
  }
  const words = seen.map(({ phone, step, muted, keys }) => `${phone.id} step ${f(step)} ms, muted ${muted} ms, ${keys.size} click`).join("; ");
  must(seen.every(({ step, muted, keys }) => step <= 1 && muted === 0 && keys.size === 1), words);
  return words;
});

await check("one click: leader and member hold the same click state, and a song change stops it on no phone's own account", async () => {
  const { world, phones, lee } = await band(6);
  await world.run(3000);
  const same = () => {
    const t = world.roomMs();
    const at = (click: any[]) => js(click.filter((step) => step.at <= t).at(-1)?.value ?? null);
    const all = phones.map((phone) => at(phone.live.click() ?? [{ at: 0, value: "none" }]));
    must(new Set(all).size === 1, `the clicks differ: ${all.join(" / ")}`);
    return all[0];
  };
  must(same() !== "null", "no click is running");
  must(lee.tap({ kind: "goTo", key: "s2" }).ok, "Lee's Next was refused");
  await world.run(5000);
  same();
  must(phones.every((phone) => phone.live.view().state.current.at(-1).value === "s2"), "a phone missed the next song");
});

await check("late join: with the leader's page frozen, a new phone is in time in under 2 s", async () => {
  const { world, lee } = await band(7);
  await world.run(5000);
  lee.freeze();
  await world.run(3000);
  const kit = world.phone("kit", { ppm: 20, off: -7000, path: { up: 60, down: 60, jitter: 40 } });
  kit.join();
  const took = await until(world, "Kit in time", 2000, () => kit.synced() && kit.live.view().state !== null && kit.live.click() !== null);
  must(Math.abs(kit.error()!) <= 10, `Kit is ${f(kit.error()!)} ms off`);
  return `${took} ms`;
});

await check("wake: a leader hidden 30 s, its clock stopped for 20 of them, is back in time in under 2 s and stays within 5 ms", async () => {
  const { world, phones, lee } = await band(8);
  await world.run(60_000);
  lee.hide();
  lee.freeze();
  await world.run(30_000);
  lee.show(20_000);
  const took = await until(world, "Lee in time", 2000, () => lee.synced() && Math.abs(lee.error()!) <= 5);
  const { seen, look } = watch([phones[0]]);
  await world.run(20_000, look);
  must(at(seen[0].errors, 1) <= 5 && !seen[0].out, `Lee was up to ${f(at(seen[0].errors, 1))} ms off after`);
  must(Math.abs(lee.live.bandNow() - world.roomMs()) <= 5, `Lee's screen shows ${f(lee.live.bandNow() - world.roomMs())} ms off`);
  return `${took} ms`;
});

await check("wake: from the first moment back, no phone says Synced while its band time is wrong", async () => {
  const { world, lee, sam } = await band(8);
  await world.run(60_000);
  for (const phone of [lee, sam]) {
    phone.hide();
    phone.freeze();
  }
  await world.run(30_000);
  for (const phone of [lee, sam]) phone.show(20_000);
  for (let ms = 0; ms <= 2000; ms += 10) {
    for (const phone of [lee, sam]) must(!phone.synced() || Math.abs(phone.error()!) <= 10, `${phone.id} says Synced ${ms} ms after the wake, ${f(phone.error()!)} ms off`);
    await world.run(10);
  }
  must(lee.synced() && sam.synced(), "a phone is still not in time 2 s after the wake");
});

await check("reconnect: with the leader's page frozen, a phone whose first line went dead before any answer is in time under 1 s after the next one opens", async () => {
  const { world, lee } = await band(21);
  lee.freeze();
  let hellos = 0;
  let openedAt = 0;
  const kit = world.phone("kit", {
    ppm: 20, off: -7000, path: { up: 40, down: 40, jitter: 20 },
    hears: (message: any) => {
      if (message.kind !== "hello") return hellos === 1 ? null : message;
      hellos += 1;
      openedAt = world.now;
      return message;
    },
  });
  kit.join();
  await world.run(1500);
  must(hellos === 1 && !kit.synced(), "the first line was not a dead one");
  kit.loseSignal();
  kit.findSignal();
  await until(world, "the next line", 5000, () => hellos === 2);
  await until(world, "Kit in time", 1000, () => kit.synced() && Math.abs(kit.error()!) <= 10);
  return `${Math.round(world.now - openedAt)} ms`;
});

await check("hard reset: when the band clock goes back a minute, the time on screen goes back with it", async () => {
  const { world, phones, sam } = await band(9);
  await world.run(20_000);
  world.roomJump = -60_000;
  await until(world, "Sam on the Room's new time", 8000, () => Math.abs(sam.live.bandNow() - world.roomMs()) <= 10);
  await world.run(3000);
  must(phones.every((phone) => Math.abs(phone.live.bandNow() - world.roomMs()) <= 10), "a phone still shows the old time");
});

await check("silence: a leader heard from by no one is quiet after 10 s and dropped after 30 s, and answers again on return", async () => {
  const { world, lee, sam } = await band(10);
  await world.run(12_000);
  must(sam.live.view().heard === "answering", `heard ${sam.live.view().heard} while Lee is there`);
  lee.freeze();
  const quiet = await until(world, "quiet", 17_000, () => sam.live.view().heard === "quiet");
  const dropped = quiet + (await until(world, "dropped", 25_000, () => sam.live.view().heard === "dropped"));
  must(quiet >= 5000 && dropped >= 24_000 && dropped <= 36_000, `quiet after ${quiet} ms, dropped after ${dropped} ms`);
  must(sam.synced() && sam.live.click() !== null && !sam.strip().quiet, "Sam's click went quiet with the leader");
  lee.thaw();
  await until(world, "answering", 8000, () => sam.live.view().heard === "answering");
  return `quiet after ${quiet} ms, dropped after ${dropped} ms`;
});

await check("older leader: a leader's phone with no heartbeat is still heard, and mutes no one", async () => {
  const { world, phones, sam } = await band(12, { lee: { old: true } });
  const { seen, look } = watch(phones);
  const heard = new Set<string>();
  await world.run(60_000, () => {
    look();
    heard.add(sam.live.view().heard);
  });
  must(seen.every(({ muted, out }) => !muted && !out), "a click went quiet");
  must(!heard.has("dropped"), `Sam's phone said ${[...heard].join(", ")}`);
});

await check("no signal: 8 s off the Room and back leaves the clock, the click and the sync alone, and the missed song arrives", async () => {
  const { world, lee, sam } = await band(13);
  await world.run(20_000);
  const { seen, look } = watch([sam]);
  sam.loseSignal();
  await world.run(2000, look);
  must(lee.tap({ kind: "goTo", key: "s3" }).ok, "Lee's change was refused");
  await world.run(6000, look);
  sam.findSignal();
  await world.run(10_000, look);
  must(!seen[0].muted && !seen[0].out && at(seen[0].errors, 1) <= 10, `muted ${seen[0].muted} ms, up to ${f(at(seen[0].errors, 1))} ms off`);
  must(sam.live.view().state.current.at(-1).value === "s3", "Sam missed the song");
});

await check("quiet wires: while the Room is healthy an auto gig sends the leader no clock pings and dials no direct link", async () => {
  const { world, mo } = await band(14);
  await world.run(30_000);
  must(mo.tap({ kind: "takeOver" }).ok, "the take-over was refused");
  await world.run(30_000);
  must(world.leaderPings === 0 && world.dials === 0, `${world.leaderPings} pings to the leader, ${world.dials} dials`);
});

await check("Wi-Fi gig: phones dial a direct link, and with the Room gone the leader's changes and time still arrive on it", async () => {
  const wifi: Setup = { route: "band_wifi" };
  const { world, phones, lee, sam } = await band(15, { lee: { ...PEOPLE[0][1], ...wifi }, mo: { ...PEOPLE[1][1], ...wifi }, sam: { ...PEOPLE[2][1], ...wifi }, ana: { ...PEOPLE[3][1], ...wifi } });
  await until(world, "the Wi-Fi link", 8000, () => sam.live.view().route === "wifi");
  await world.run(60_000);
  must(world.leaderPings === 0, `${world.leaderPings} pings to the leader while the Room is healthy`);
  for (const phone of phones) phone.loseSignal();
  const { seen, look } = watch(phones);
  await world.run(2000, look);
  must(lee.tap({ kind: "goTo", key: "s2" }).ok, "Lee's change was refused");
  await world.run(600_000, look, 100);
  must(sam.live.view().state.current.at(-1).value === "s2", "Sam missed the song with the Room gone");
  must(world.leaderPings > 0 && sam.live.view().heard === "answering", `Sam's phone heard the leader as ${sam.live.view().heard}`);
  must(seen.every(({ out, muted }) => !out && !muted), seen.map(({ phone, out, muted }) => `${phone.id} out ${out} muted ${muted}`).join(", "));
  const spread = phones.map((phone) => phone.error()!);
  must(Math.max(...spread) - Math.min(...spread) <= 10, `the band is ${f(Math.max(...spread) - Math.min(...spread))} ms apart after 10 minutes`);
  return `${f(Math.max(...spread) - Math.min(...spread))} ms apart after 10 minutes with no Room`;
});

await check("a Room that keeps no time: the band runs on the leader's clock as before", async () => {
  const world = new World(16);
  world.keepsTime = false;
  const phones = PEOPLE.map(([id, setup]) => world.phone(id, setup));
  for (const phone of phones) phone.join();
  await until(world, "Lee's phone to lead", 3000, () => phones[0].live.view().leading);
  phones[0].start();
  must(phones[0].live.view().state, "Lee's start waited for a clock that never comes");
  must(phones[0].live.view().state.clock === undefined, "the gig claims the Room's clock");
  await until(world, "everyone in time", 5000, () => phones.every((phone) => phone.live.view().state && phone.synced()));
  must(world.leaderPings > 0, "no phone asked the leader for the time");
});

await check("a gig an older build began, on its leader's own clock: members follow that leader's clock, not the Room's", async () => {
  const world = new World(17);
  const phones = PEOPLE.map(([id, setup]) => world.phone(id, setup));
  const [lee] = phones;
  const { clock: _, ...old } = lee.app.startGig({ gigId: GIG, order: ["s1", "s2"], leader: "lee", admin: "lee", backup: "mo", lineup: phones.map((p) => p.id), route: "auto", scrollAlong: true, now: lee.local() });
  world.state = old;
  for (const phone of phones) phone.join();
  await until(world, "everyone in time", 5000, () => phones.every((phone) => phone.live.view().state && phone.synced()));
  await world.run(20_000);
  must(world.leaderPings > 0, "no phone asked the leader for the time");
  const apart = phones.map((phone) => Math.abs(phone.error()! - lee.error()!));
  must(Math.abs(lee.error()!) > 4000 && Math.max(...apart) <= 10, `members are ${apart.map(f).join(", ")} ms from Lee, who is ${f(lee.error()!)} ms from the Room`);
});

await check("the gig says whose clock it runs on, a bad value is refused, and each join says this build reads the Room's", async () => {
  const { world, lee } = await band(18);
  must(world.state.clock === "room", `the gig's clock is ${js(world.state.clock)}`);
  const { asGigState } = lee.app;
  must(asGigState(world.state) !== null, "a Room-clock gig is refused");
  must(asGigState({ ...world.state, clock: undefined }) !== null, "an older gig is refused");
  for (const clock of ["phone", 1, null, {}, "ROOM"]) must(asGigState({ ...world.state, clock }) === null, `clock ${js(clock)} is taken`);
  must(world.joins.length > 0 && world.joins.every((join) => join.clock === "room"), `a join without it: ${js(world.joins.find((join) => join.clock !== "room"))}`);
});

await check("500 seeded runs: late, lost, doubled and malformed time replies never put a phone more than 10 ms off or Out of sync", async () => {
  const BAD = [
    (m: any) => ({ ...m, at: undefined }), (m: any) => ({ ...m, at: null }), (m: any) => ({ ...m, at: "12" }), (m: any) => ({ ...m, at: -1e300 }),
    (m: any) => ({ ...m, n: m.n + 1e6, at: 5 }), (m: any) => ({ ...m, n: "1", at: 5 }), (m: any) => ({ ...m, t0: m.t0 - 60_000, at: m.at + 60_000 }),
    (m: any) => ({ ...m, t0: null, at: 1 }), () => ({ kind: "time" }), () => ({ kind: "error", error: "bad-message" }), () => "{", () => "null", () => "[]",
  ];
  let worst = 0;
  let bad = "";
  let hurt = 0;
  for (let seed = 1; seed <= 500; seed += 1) {
    const world = new World(1000 + seed);
    const roll = seeded(seed);
    const leg = 5 + roll() * 90;
    const lossy = roll() * 0.25;
    const phone = world.phone("sam", {
      ppm: roll() * 100 - 50, off: roll() * 200_000 - 100_000, path: { up: leg, down: leg, jitter: roll() * 60 },
      hears: (message) => {
        if (message.kind !== "time" || roll() >= lossy) return message;
        hurt += 1;
        const pick = Math.floor(roll() * (BAD.length + 1));
        return pick === BAD.length ? null : BAD[pick](message);
      },
    });
    phone.join();
    let done = false;
    const limit = 8;
    try {
      await until(world, "a clock", 4000, () => phone.synced());
      done = true;
    } catch {
      bad ||= `seed ${seed} never settled`;
    }
    await world.run(limit * 1000, () => {
      const error = Math.abs(phone.error() ?? 0);
      worst = Math.max(worst, error);
      if (done && (error > 10 || phone.live.view().confidence !== "synced")) bad ||= `seed ${seed}: ${f(error)} ms off, ${phone.live.view().confidence}`;
    }, 100);
    phone.live.close();
    phone.line.close();
  }
  must(!bad && hurt > 1000, bad || `only ${hurt} replies were spoiled`);
  return `${hurt} spoiled replies, at most ${f(worst)} ms off`;
});

await check("closing: a phone that leaves sends the Room nothing more", async () => {
  const { world, sam } = await band(19);
  sam.live.close();
  const sent: string[] = [];
  const hear = world.hear.bind(world);
  world.hear = (socket, text) => {
    if (socket.phone.id === "sam" && text !== "beat") sent.push(text);
    hear(socket, text);
  };
  await world.run(500);
  sent.length = 0;
  await world.run(20_000);
  must(sent.length === 0, `Sam's phone sent ${sent.length} more, first ${sent[0]}`);
});

if (failures) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("check:sync-cook4a-room-clock passed");
