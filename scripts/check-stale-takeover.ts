/**
 * check:stale-takeover. A take-over or an accepted hand-off from a phone with an out-of-date copy changes who leads and
 * nothing else: each shared field keeps its later change, whichever copy holds it.
 *
 * No browser. Real `gigSync` phones and the real `worker/room-relay.ts`, over a room line and direct links where each
 * case says what arrives. Cases A to G are the repro of Dec 28, 2026. `old` cases replay them on states saved before a
 * field had a version. Then seeded walks hold the rule against a record of every change kept outside the app's code:
 * `SEED=<n>` runs other walks, `ONLY=B,F` some of the cases.
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { BandMs } from "../src/band-time.ts";
import type { GigState, Op } from "../src/gig-state.ts";

type Gig = typeof import("../src/gig-state.ts");
type Fanout = typeof import("../src/leader-fanout.ts");
type Relay = typeof import("../worker/room-relay.ts");

const bundled = await build({
  stdin: {
    contents: `export * as G from "./src/gig-state.ts"; export * as F from "./src/leader-fanout.ts"; export * as R from "./worker/room-relay.ts";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  external: ["cloudflare:*"],
  logLevel: "silent",
});
const file = join(mkdtempSync(join(tmpdir(), "check-stale-takeover-")), "pure.mjs");
writeFileSync(file, bundled.outputFiles[0].text);
const { G, F, R } = (await import(pathToFileURL(file).href)) as { G: Gig; F: Fanout; R: Relay };

const js = (value: unknown) => JSON.stringify(value);
const clone = <T>(value: T): T => JSON.parse(js(value));
const band = (ms: number) => ms as BandMs;

const only = process.env.ONLY?.split(",");
let failed = 0;
function check(name: string, run: () => string | void) {
  if (only && !only.some((start) => name.startsWith(start))) return;
  try {
    const note = run();
    console.log(`ok   ${name}${note ? ` (${note})` : ""}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---------------------------------------------------------------- the band

type Body = Op extends infer O ? (O extends Op ? Omit<O, "opId" | "epoch"> : never) : never;
type Message = { kind: string; [key: string]: unknown };
type Name = "lee" | "ana" | "sam" | "mo";
const NAMES: Name[] = ["lee", "ana", "sam", "mo"];
const LEAD = 150;
/** Lee leads, Ana is the admin, Sam the backup, Mo a player. */
const PLAN = { gigId: "gig-stale", order: ["a", "b", "c", "d"], leader: "lee", admin: "ana", backup: "sam", lineup: [...NAMES] as string[], route: "auto" as const, scrollAlong: false };

/** A state as it was saved before each field had a version. */
function unversioned(state: GigState): GigState {
  const { changed: _changed, ...old } = state as GigState & { changed?: unknown };
  if (old.last) delete (old.last.before as { changed?: unknown }).changed;
  return old;
}

/** Four phones that all hold a session Lee leads. Nothing moves until a case delivers it. */
function stage({ old = false, onTake = (_held: GigState, _sent: GigState, _kept: GigState) => {} } = {}) {
  const clock = { now: 10_000 };
  /** While on, every copy on its way and in the room is one from before versions. */
  let strip = old;
  const row = { leader: PLAN.leader, lineup: js(PLAN.lineup), status: "live", state: js(G.startGig({ ...PLAN, now: band(clock.now) })) };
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
  const wire = (message: Message): Message => {
    const copy = clone(message);
    if (strip && copy.state) copy.state = unversioned(copy.state as GigState);
    return copy;
  };
  const room = () => JSON.parse(row.state) as GigState;

  let air: { from: Name; to: Name; message: Message }[] = [];
  let ops = 0;
  const refusals: string[] = [];
  const phoneFor = (me: Name) => {
    const roomListeners = new Set<(message: Message) => void>();
    const linkListeners = new Set<(message: unknown) => void>();
    const up: Message[] = [];
    const down: Message[] = [];
    const line = {
      state: "open" as "open" | "down",
      send: (message: object) => line.state === "open" && up.push(wire(message as Message)) > 0,
      listen: (cb: (message: Message) => void) => (roomListeners.add(cb), () => void roomListeners.delete(cb)),
    };
    const link = {
      route: "wifi" as const, state: "open" as const, reason: null, ping: () => Promise.reject(new Error("no-pong")), close() {},
      send: (message: unknown) => void NAMES.forEach((to) => to !== me && air.push({ from: me, to, message: wire(message as Message) })),
      onMessage: (cb: (message: unknown) => void) => (linkListeners.add(cb), () => void linkListeners.delete(cb)),
    };
    const sync = F.gigSync({ me, gigId: PLAN.gigId, room: line, links: () => [link as never], bandNow: () => band(clock.now), lead: () => LEAD });
    sync.relink();
    return { me, up, down, line, sync, hearRoom: (message: Message) => roomListeners.forEach((cb) => cb(message)), hearLink: (message: unknown) => linkListeners.forEach((cb) => cb(message)) };
  };
  const phones = Object.fromEntries(NAMES.map((me) => [me, phoneFor(me)])) as Record<Name, ReturnType<typeof phoneFor>>;
  const each = NAMES.map((me) => phones[me]);
  const state = (me: Name) => phones[me].sync.state()!;
  const tell = (copy: Message, but?: Name) => each.forEach((phone) => phone.me !== but && phone.line.state === "open" && phone.down.push(wire(copy)));

  /** The room reads the next thing `me` sent. It answers as `takeGig` in worker/room.ts does. */
  function serve(me: Name) {
    const message = phones[me].up.shift();
    if (!message) return false;
    if (message.kind === "gig-state") return void phones[me].down.push(wire(R.gigRelay.copy(sql, PLAN.gigId) as Message)) ?? true;
    const held = room();
    const taken = R.gigRelay.take(sql, PLAN.gigId, me, message as never, clock.now);
    if (taken.stored) {
      onTake(held, message.state as GigState, room());
      tell(taken.copy as Message, taken.copy.state === message.state ? me : undefined);
    } else {
      refusals.push(`${me} ${taken.refused}`);
      phones[me].down.push({ kind: "gig-refused", opId: (message.op as Op | undefined)?.opId ?? null, refused: taken.refused });
    }
    if (strip) row.state = js(unversioned(room()));
    return true;
  }
  function hearRoom(me: Name) {
    const message = phones[me].down.shift();
    if (message) phones[me].hearRoom(message);
    return !!message;
  }

  const self = {
    clock, phones, room, state, refusals, sql,
    /** From here every phone and the room run this version, over whatever copies they hold. */
    upgrade: () => void (strip = false),
    /** `me` taps, `after` ms on. The change waits on the room line and the links. */
    tap(me: Name, body: Body, after = 1_000) {
      clock.now += after;
      const out = phones[me].sync.tap({ ...body, opId: `op${(ops += 1)}`, epoch: state(me).epoch } as Op);
      assert.ok(out.ok, `${me}'s ${body.kind} is taken (${js(out)})`);
      return out.state;
    },
    /** What `from` sent on the links reaches only these phones, and the rest of it is lost. */
    direct(from: Name, ...to: Name[]) {
      const sent = air.filter((one) => one.from === from);
      air = air.filter((one) => one.from !== from);
      for (const one of sent) if (to.includes(one.to)) phones[one.to].hearLink(one.message);
    },
    /** The room reads what `from` sent, and its copies reach only these phones. */
    viaRoom(from: Name, ...to: Name[]) {
      while (serve(from));
      for (const phone of each) if (to.includes(phone.me)) while (hearRoom(phone.me)); else phone.down.length = 0;
    },
    cut(me: Name) {
      phones[me].line.state = "down";
      phones[me].up.length = phones[me].down.length = 0;
      phones[me].hearRoom({ kind: "room-down" });
    },
    back(me: Name) {
      phones[me].line.state = "open";
      phones[me].hearRoom({ kind: "hello" });
    },
    /** Lost on the links. */
    loseAir: () => void (air = []),
    /** Everything on its way arrives. */
    all() {
      for (let busy = true; busy; ) {
        busy = false;
        for (const me of NAMES) while (serve(me) || hearRoom(me)) busy = true;
        for (const one of air.splice(0)) (phones[one.to].hearLink(one.message), (busy = true));
      }
    },
    /** Every phone asks the room again, as after a dropped line, and all of it arrives. */
    settle() {
      for (const me of NAMES) self.back(me);
      self.all();
    },
    serve, hearRoom,
    sendAir: () => air,
    dropAir: (i: number) => air.splice(i, 1)[0],
    roomSays: (copy: unknown) => (tell(copy as Message), strip && (row.state = js(unversioned(room())))),
    endRow: () => void (row.status = "ended"),
  };
  self.settle();
  assert.ok(each.every((phone) => phone.sync.state()), "every phone holds the session");
  return self;
}
type Stage = ReturnType<typeof stage>;

const START: Body = { kind: "scrollStart", version: null, rate: 1, fromSec: 0 };
const STOP: Body = { kind: "scrollStop" };
const TAKE: Body = { kind: "takeOver" };
const key = (semitones: number, song = "a"): Body => ({ kind: "key", song, semitones });
const running = (state: GigState) => G.latest(state.scroll) !== null;
const keysOf = (state: GigState) => PLAN.order.map((song) => G.semitonesOf(state, song));

/** The room and every phone name `leader` and show the same thing. */
function agree(g: Stage, leader: Name) {
  g.settle();
  const shown = (state: GigState) => js([state.leader, state.epoch, state.status, state.order, state.current, state.section, state.click, state.scroll, keysOf(state), state.lineup, state.backup, state.handoff]);
  for (const me of NAMES) assert.equal(shown(g.state(me)), shown(g.room()), `${me}'s phone agrees with the room`);
  assert.equal(g.room().leader, leader, "who leads");
}
const everywhere = (g: Stage) => [g.room(), ...NAMES.map(g.state)];

/** The new leader still runs the session: starts, stops, moves a key and hands off, and every phone follows. */
function stillLeads(g: Stage, me: Name, to: Name) {
  for (const [body, seen] of [[START, running], [STOP, (s: GigState) => !running(s)], [key(7, "d"), (s: GigState) => G.semitonesOf(s, "d") === 7]] as [Body, (s: GigState) => boolean][]) {
    g.tap(me, body);
    g.all();
    assert.ok(everywhere(g).every(seen), `${me}'s ${body.kind} reaches everyone`);
  }
  g.tap(me, { kind: "handOff", to });
  g.all();
  g.tap(to, { kind: "accept" });
  g.all();
  agree(g, to);
}

/** Lee's scroll runs on every phone. */
function scrolling(old = false) {
  const g = stage({ old });
  g.tap("lee", START);
  g.all();
  assert.ok(everywhere(g).every(running), "the scroll runs everywhere");
  return g;
}
/** Lee has offered Mo the lead, and every phone knows. */
function offered(old = false) {
  const g = scrolling(old);
  g.tap("lee", { kind: "handOff", to: "mo" });
  g.all();
  return g;
}

// ---------------------------------------------------------------- the repro, with every copy new and with saved ones old

for (const old of [false, true]) {
  const tag = old ? " [states saved before versions]" : "";

  check(`A the backup takes over, the stop reached neither the room nor the backup: it stays as the copies have it${tag}`, () => {
    const g = scrolling(old);
    g.cut("lee");
    g.tap("lee", STOP);
    g.loseAir();
    g.upgrade();
    g.tap("sam", TAKE);
    // The room has the take-over before Lee's line is back, so it never takes the stop.
    g.all();
    agree(g, "sam");
    assert.ok(everywhere(g).every(running), "still running, on Lee's phone too");
    stillLeads(g, "sam", "mo");
  });

  check(`B the admin takes over, the stop reached the room but not the admin: it stays stopped${tag}`, () => {
    const g = scrolling(old);
    g.tap("lee", STOP);
    g.viaRoom("lee", "mo");
    g.loseAir();
    assert.ok(running(g.state("ana")) && !running(g.room()), "the admin missed the stop the room has");
    g.upgrade();
    g.tap("ana", TAKE);
    agree(g, "ana");
    assert.ok(!everywhere(g).some(running), "stopped everywhere");
    stillLeads(g, "ana", "mo");
  });

  for (const [name, reach] of [["C the taker had the stop and the room did not", false], ["D the taker and the room both had the stop", true]] as const)
    check(`${name}: it stays stopped${tag}`, () => {
      const g = scrolling(old);
      if (!reach) g.cut("lee");
      g.tap("lee", STOP);
      g.direct("lee", "sam");
      if (reach) g.viaRoom("lee");
      assert.equal(running(g.room()), !reach);
      g.upgrade();
      g.tap("sam", TAKE);
      agree(g, "sam");
      assert.ok(!everywhere(g).some(running), "stopped everywhere");
      stillLeads(g, "sam", "mo");
    });

  check(`E a hand-off accepted by a phone that had the stop: it stays stopped${tag}`, () => {
    const g = scrolling(old);
    g.tap("lee", STOP);
    g.all();
    g.tap("lee", { kind: "handOff", to: "mo" });
    g.all();
    g.upgrade();
    g.tap("mo", { kind: "accept" });
    agree(g, "mo");
    assert.ok(!everywhere(g).some(running), "stopped everywhere");
    stillLeads(g, "mo", "sam");
  });

  check(`F a hand-off offered, then the leader stops, and the offered phone never got the stop: it stays stopped${tag}`, () => {
    const g = offered(old);
    g.tap("lee", STOP);
    g.viaRoom("lee", "ana");
    g.loseAir();
    assert.ok(running(g.state("mo")) && !running(g.room()), "Mo missed the stop the room has");
    g.upgrade();
    g.tap("mo", { kind: "accept" });
    agree(g, "mo");
    assert.ok(!everywhere(g).some(running), "stopped everywhere");
    stillLeads(g, "mo", "sam");
  });

  check(`G a hand-off offered, then the leader stops, and the offered phone got the stop: it stays stopped${tag}`, () => {
    const g = offered(old);
    g.tap("lee", STOP);
    g.all();
    g.upgrade();
    g.tap("mo", { kind: "accept" });
    agree(g, "mo");
    assert.ok(!everywhere(g).some(running), "stopped everywhere");
    stillLeads(g, "mo", "sam");
  });

  check(`B-key the admin takes over without a key change the room has: the key stays${tag}`, () => {
    const g = scrolling(old);
    g.tap("lee", key(3));
    g.viaRoom("lee");
    g.loseAir();
    g.upgrade();
    g.tap("ana", TAKE);
    agree(g, "ana");
    assert.deepEqual(keysOf(g.room()), [3, 0, 0, 0]);
    stillLeads(g, "ana", "mo");
  });

  check(`F-key a hand-off offered, then a key change the offered phone never got: the key stays${tag}`, () => {
    const g = offered(old);
    g.tap("lee", key(-2, "b"));
    g.viaRoom("lee");
    g.loseAir();
    g.upgrade();
    g.tap("mo", { kind: "accept" });
    agree(g, "mo");
    assert.deepEqual(keysOf(g.room()), [0, -2, 0, 0]);
    stillLeads(g, "mo", "sam");
  });

  check(`taker-newer a stop and a key only the taker got, straight from the leader, survive the take-over${tag}`, () => {
    const g = scrolling(old);
    g.cut("lee");
    g.tap("lee", STOP);
    g.tap("lee", key(4));
    g.direct("lee", "ana");
    assert.ok(running(g.room()) && keysOf(g.room())[0] === 0, "the room missed both");
    g.upgrade();
    g.tap("ana", TAKE);
    agree(g, "ana");
    assert.ok(!everywhere(g).some(running), "the stop survives");
    assert.deepEqual(keysOf(g.room()), [4, 0, 0, 0], "and the key");
  });
}

// ---------------------------------------------------------------- every shared field, and the ways a copy travels

const FIELDS: [string, Body][] = [
  ["current", { kind: "goTo", key: "c" }],
  ["section", { kind: "section", index: 2 }],
  ["click", { kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 }],
  ["order", { kind: "reorder", order: ["d", "c", "b", "a"] }],
  ["backup", { kind: "setBackup", userId: "mo" }],
];
for (const [field, body] of FIELDS)
  check(`field ${field}: a change the taker missed stays, and the taker's next change of it wins`, () => {
    const g = stage();
    g.tap("lee", body);
    g.viaRoom("lee");
    g.loseAir();
    const kept = js(g.room()[field as "order"]);
    assert.notEqual(js(g.state("ana")[field as "order"]), kept, "Ana missed it");
    g.tap("ana", TAKE);
    agree(g, "ana");
    assert.equal(js(g.room()[field as "order"]), kept);
    const next: Record<string, Body> = { current: { kind: "goTo", key: "b" }, section: { kind: "section", index: 4 }, click: { kind: "stop" }, order: { kind: "reorder", order: PLAN.order }, backup: { kind: "setBackup", userId: "lee" } };
    g.tap("ana", next[field]);
    agree(g, "ana");
    assert.notEqual(js(g.room()[field as "order"]), kept, "Ana's own change is taken");
  });

for (const old of [false, true])
  check(`field lineup: a player the room let in stays through a stale take-over, and can be handed the lead${old ? " [states saved before versions]" : ""}`, () => {
    const g = stage({ old });
    R.gigRelay.letIn(g.sql, PLAN.gigId, "gus");
    if (old) g.roomSays(R.gigRelay.copy(g.sql, PLAN.gigId));
    for (const me of NAMES) g.phones[me].down.length = 0;
    g.upgrade();
    g.tap("ana", TAKE);
    agree(g, "ana");
    assert.ok(everywhere(g).every((state) => state.lineup.includes("gus")), "Gus is on every copy");
    g.tap("ana", { kind: "handOff", to: "gus" as Name });
    agree(g, "ana");
    assert.equal(g.room().handoff?.to, "gus");
  });

check("keys: two songs moved on two copies both keep their key", () => {
  const g = stage();
  g.tap("lee", key(3, "a"));
  g.viaRoom("lee");
  g.loseAir();
  g.cut("ana");
  g.tap("ana", TAKE);
  g.tap("ana", key(-4, "b"));
  agree(g, "ana");
  assert.deepEqual(keysOf(g.room()), [3, -4, 0, 0]);
});

check("the same field moved on both copies: the later change wins, whoever made it", () => {
  for (const takerLast of [true, false]) {
    const g = scrolling();
    g.cut("ana");
    g.cut("lee");
    g.loseAir();
    const lee = () => (g.tap("lee", key(1)), g.loseAir());
    const ana = () => (g.tap("ana", TAKE), g.tap("ana", key(2)), g.loseAir());
    if (takerLast) (lee(), ana());
    else (ana(), lee());
    // Lee's reaches the room first.
    g.back("lee");
    while (g.serve("lee") || g.hearRoom("lee"));
    assert.equal(keysOf(g.room())[0], 1);
    agree(g, "ana");
    assert.equal(keysOf(g.room())[0], takerLast ? 2 : 1, takerLast ? "the taker's" : "the old leader's");
  }
});

check("a direct copy: a phone that has the stop never shows the scroll again", () => {
  const g = scrolling();
  g.tap("lee", STOP);
  g.viaRoom("lee", "mo");
  g.loseAir();
  const before = g.state("mo");
  const sent = g.tap("ana", TAKE);
  g.direct("ana", "mo", "sam");
  assert.equal(g.state("mo").leader, "ana", "Mo follows Ana");
  assert.ok(!running(g.state("mo")), "and is still stopped");
  assert.ok(g.state("mo").rev > Math.max(before.rev, sent.rev), "on a copy newer than both");
  assert.ok(running(g.state("sam")), "Sam, who had no stop, took the stale copy");
  const held = g.room();
  while (g.serve("ana"));
  assert.ok(g.room().rev > Math.max(held.rev, sent.rev), "the room's copy is newer than both");
  while (g.hearRoom("sam") || g.hearRoom("ana"));
  assert.ok(!running(g.state("sam")) && !running(g.state("ana")), "so Sam and Ana take it");
  agree(g, "ana");
});

check("a phone with only a direct link hears the room's correction from the new leader", () => {
  const g = scrolling();
  g.cut("sam");
  g.tap("lee", STOP);
  g.viaRoom("lee");
  g.loseAir();
  g.tap("ana", TAKE);
  g.direct("ana", "sam");
  assert.ok(running(g.state("sam")));
  g.all();
  assert.ok(!running(g.state("sam")), "Sam's phone stops with no room line");
});

check("a change the new leader makes before hearing the correction is kept, with the correction, and is not refused", () => {
  const g = scrolling();
  g.tap("lee", STOP);
  g.viaRoom("lee");
  g.loseAir();
  g.tap("ana", TAKE);
  g.tap("ana", key(5));
  g.tap("ana", { kind: "section", index: 3 }, 10);
  agree(g, "ana");
  assert.ok(!everywhere(g).some(running));
  assert.equal(keysOf(g.room())[0], 5);
  assert.equal(G.latest(g.room().section), 3);
  // A phone may send its last change twice, and the room drops the second.
  assert.deepEqual(g.refusals.filter((refusal) => refusal !== "ana repeat"), []);
});

check("a change the new leader made with its line down reaches the room with the correction kept", () => {
  const g = scrolling();
  g.tap("lee", STOP);
  g.viaRoom("lee");
  g.loseAir();
  g.tap("ana", TAKE);
  while (g.serve("ana"));
  g.cut("ana");
  g.tap("ana", key(5));
  g.loseAir();
  g.back("ana");
  agree(g, "ana");
  assert.ok(!everywhere(g).some(running));
  assert.equal(keysOf(g.room())[0], 5);
});

check("undo: the new leader's undo puts back what the band has, not what its old copy had", () => {
  const g = scrolling();
  g.tap("lee", STOP);
  g.tap("lee", key(2));
  g.viaRoom("lee");
  g.loseAir();
  g.tap("ana", TAKE);
  const started = g.tap("ana", START);
  g.all();
  assert.ok(running(g.room()), "Ana's own start is taken");
  g.tap("ana", { kind: "undo", target: started.last!.opId }, LEAD - 1);
  agree(g, "ana");
  assert.ok(!everywhere(g).some(running), "back to Lee's stop");
  assert.equal(keysOf(g.room())[0], 2, "and Lee's key is untouched");
});

check("undo: made before the correction arrives, it brings back nothing the leader before had stopped", () => {
  for (const line of ["up", "down"] as const) {
    const g = scrolling();
    g.tap("lee", STOP);
    g.viaRoom("lee");
    g.loseAir();
    if (line === "down") g.cut("ana");
    g.tap("ana", TAKE);
    const started = g.tap("ana", { ...START, fromSec: 40 } as Body);
    g.tap("ana", { kind: "undo", target: started.last!.opId }, LEAD - 1);
    agree(g, "ana");
    assert.ok(!everywhere(g).some(running), `Ana's line ${line}`);
  }
});

for (const old of [false, true])
  check(`tempo: a new tempo from a phone that missed the stop moves the click and starts no scroll${old ? " [states saved before versions]" : ""}`, () => {
    for (const line of ["up", "down"] as const) {
      const g = stage({ old });
      g.tap("lee", { kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
      g.tap("lee", START, 5_000);
      g.all();
      g.tap("lee", STOP, 5_000);
      g.viaRoom("lee");
      g.loseAir();
      g.upgrade();
      if (line === "down") g.cut("ana");
      g.tap("ana", TAKE);
      g.tap("ana", { kind: "tempo", bpm: 90 });
      agree(g, "ana");
      assert.ok(!everywhere(g).some(running), `still stopped, Ana's line ${line}`);
      assert.equal(G.latest(g.room().click)?.bpm, 90);
      g.tap("ana", START);
      g.all();
      const { rate } = G.latest(g.room().scroll)!;
      g.tap("ana", { kind: "tempo", bpm: 180 }, 5_000);
      agree(g, "ana");
      assert.equal(G.latest(g.room().scroll)?.rate, rate * 2, "and her own scroll follows her tempo");
    }
  });

check("tempo: changing only the click leaves a scroll the taker has not heard of alone", () => {
  const g = stage();
  g.tap("lee", { kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
  g.all();
  g.tap("lee", START, 5_000);
  g.viaRoom("lee");
  g.loseAir();
  g.tap("ana", TAKE);
  g.tap("ana", { kind: "tempo", bpm: 90 });
  agree(g, "ana");
  assert.ok(everywhere(g).every(running), "Lee's scroll goes on");
  assert.equal(G.latest(g.room().click)?.bpm, 90);
});

check("ended: a gig the room ended stays ended on a phone that then hears a stale take-over, and the room takes none of it", () => {
  const g = scrolling();
  g.endRow();
  const copy = R.gigRelay.end(g.sql, PLAN.gigId);
  g.roomSays(copy);
  for (const me of ["lee", "ana", "sam"] as const) g.phones[me].down.length = 0;
  while (g.hearRoom("mo"));
  g.loseAir();
  assert.equal(g.state("mo").status, "ended");
  g.tap("ana", TAKE);
  g.direct("ana", "mo");
  assert.equal(g.state("mo").status, "ended", "Mo's phone does not come back to life");
  g.settle();
  assert.deepEqual(everywhere(g).map((state) => state.status), Array(5).fill("ended"));
  assert.equal(g.room().leader, "lee", "the room's copy is as it ended");
});

check("claim ties: the admin and the backup take over apart, and in either order the admin leads and the room's stop stays", () => {
  for (const first of ["ana", "sam"] as const) {
    const g = scrolling();
    g.tap("lee", STOP);
    g.viaRoom("lee");
    g.loseAir();
    g.cut("ana");
    g.cut("sam");
    g.tap("ana", TAKE);
    g.tap("sam", TAKE);
    g.loseAir();
    g.back(first);
    while (g.serve(first) || g.hearRoom(first));
    agree(g, "ana");
    assert.ok(!everywhere(g).some(running), `${first} first`);
    assert.equal(g.room().backup, "sam", "and the backup steps down to backup again");
  }
});

check("backup: a backup who led and lost the lead again is still the backup, on whichever copy the take-over came from", () => {
  const g = stage();
  g.tap("lee", { kind: "setBackup", userId: "mo" });
  g.all();
  // Ana takes over from Mo's own copy, where a leading Mo is no backup, and Lee's phone and the room never saw Mo lead.
  g.cut("mo");
  g.tap("mo", TAKE);
  g.direct("mo", "ana");
  assert.equal(g.state("ana").backup, null);
  g.tap("ana", TAKE);
  agree(g, "ana");
  assert.deepEqual(everywhere(g).map((state) => state.backup), Array(5).fill("mo"));
});

check("a copy that adds nothing changes nothing: a current taker's take-over is stored as sent, and repeats and old copies are dropped", () => {
  const g = scrolling();
  g.tap("lee", STOP);
  g.all();
  const before = g.state("mo");
  const sent = g.tap("ana", TAKE);
  const took = G.receive(before, sent);
  assert.ok(took.result === "applied" && took.state === sent, "taken as it is, with no new rev");
  assert.equal(G.receive(sent, clone(sent)).result, "duplicate");
  const old = G.receive(sent, before);
  assert.ok(old.result === "old-epoch" && old.state === sent);
  g.all();
  assert.equal(g.room().rev, sent.rev);
});

check("clock: a gig on the Room's clock stays on it through a take-over, a stale copy and a merge, and an older gig claims none", () => {
  for (const clock of ["room", "phone"] as const) {
    const first = G.startGig({ ...PLAN, leader: "lee", now: band(1000), clock } as never);
    const said = clock === "room" ? "room" : undefined;
    assert.equal(first.clock, said, `begun on ${clock}`);
    const moved = G.reduce(first, { kind: "goTo", key: first.order[0].value[1], opId: "c1", epoch: 0 }, { by: "lee", now: band(2000), lead: LEAD });
    const taken = G.reduce(first, { kind: "takeOver", opId: "c2", epoch: 0 }, { by: PLAN.admin, now: band(3000), lead: LEAD });
    assert.ok(moved.ok && taken.ok, "both changes are allowed");
    assert.equal(G.receive(moved.state, taken.state).state.clock, said, "after the take-over");
    assert.equal(G.receive(taken.state, moved.state).state.clock, said, "after the old leader's late change");
  }
});
check("guard: a state with broken versions is refused, one with none or sound ones passes, and 200 moved songs fit in one send", () => {
  const state = G.startGig({ ...PLAN, now: band(0) }) as GigState & { changed?: unknown };
  assert.ok(F.asGigState(clone(state)), "none");
  for (const changed of [null, 3, [], { scroll: 5 }, { scroll: { at: "1", epoch: 0, by: "lee" } }, { scroll: { at: 1, by: "lee" } }, { scroll: { at: 1, epoch: 0 } }])
    assert.equal(F.asGigState(clone({ ...state, changed })), null, js(changed));
  const order = Array.from({ length: 200 }, (_, i) => `song_${String(i).padStart(22, "0")}`);
  let big = G.startGig({ ...PLAN, order, leader: "user_0123456789012345678901", now: band(1_800_000_000_000) });
  order.forEach((song, i) => {
    const out = G.reduce(big, { kind: "key", song, semitones: 5, opId: `op_0123456789012345678901_${i}`, epoch: 0 }, { by: big.leader, now: band(1_800_000_000_000 + i + 0.123), lead: LEAD });
    assert.ok(out.ok);
    big = out.state;
  });
  assert.ok(F.asGigState(clone(big)), "sound ones");
  const size = js({ kind: "gig-op", op: { kind: "takeOver", opId: "x", epoch: 0 }, state: big, at: 1 }).length;
  assert.ok(size < F.GIG_SEND_MAX_CHARS * 0.75, `${size} characters`);
  return `${size} of ${F.GIG_SEND_MAX_CHARS} characters`;
});

check("guard: a version named after who leads, or any name that is no shared field, carries nothing across copies", () => {
  const g = scrolling();
  g.tap("lee", STOP);
  g.all();
  const held = g.room();
  const sent = clone(g.tap("ana", TAKE));
  const late = { at: 9e12, epoch: 9, by: "sam" };
  const names = ["leader", "epoch", "admin", "claim", "gigId", "rev", "extra"];
  const forged = { ...clone(held), leader: "sam", admin: "sam", extra: 1, changed: { ...held.changed, ...Object.fromEntries(names.map((name) => [name, late])) } } as GigState;
  assert.ok(F.asGigState(clone(forged)), "a name this version does not know is no reason to refuse the copy");
  const { state } = G.receive(forged, sent);
  for (const name of names.filter((name) => name !== "rev")) assert.equal(js(state[name as "leader"]), js(sent[name as "leader"]), name);
});

check("guard: versions nested as deep as one send can hold are read without running out of stack", () => {
  const g = scrolling();
  const deep = (open: string, close: string) => {
    const depth = Math.floor((F.GIG_SEND_MAX_CHARS - js(g.room()).length) / (open.length + close.length));
    return JSON.parse(`${open.repeat(depth)}null${close.repeat(depth)}`) as unknown;
  };
  const from = deep('{"at":1,"epoch":0,"by":"l","from":', "}");
  const sent = g.tap("ana", TAKE);
  const nested = { ...clone(sent), changed: { ...sent.changed, scroll: from } } as GigState;
  assert.ok(js(nested).length > F.GIG_SEND_MAX_CHARS * 0.9);
  assert.ok(F.asGigState(nested));
  assert.equal(G.receive(g.room(), nested).state.leader, "ana");
  assert.equal(G.receive(nested, clone(nested)).result, "duplicate");
});

// ---------------------------------------------------------------- walks

/** mulberry32 */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const WATCHED = ["order", "current", "section", "click", "scroll", "backup", ...PLAN.order.map((song) => `key ${song}`)];
const valueOf = (state: GigState, field: string) => (field.startsWith("key ") ? G.semitonesOf(state, field.slice(4)) : state[field as "order"]);
const TOUCHES: Record<string, string[]> = {
  goTo: ["current", "section", "click", "scroll"], section: ["section"], countIn: ["click"], tempo: ["click", "scroll"], stop: ["click", "scroll"],
  scrollStart: ["scroll"], scrollStop: ["scroll"], reorder: ["order"], setBackup: ["backup"],
};

/**
 * One walk. `made` is the test's own record of each change: when, which fields, and what it left in them. At every
 * take-over the room stores, each field must be what the latest change known to either copy left there. With `undos` the
 * leaders also take changes back, and only where every phone ends is held.
 */
function walk(seed: number, undos: boolean, total: { taken: number; stale: number; both: number; checked: number; agreed: number }) {
  const roll = random(seed);
  const chance = (p: number) => roll() < p;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)];
  /** `root` is when a scroll was started or stopped. A tempo only moves the scroll it finds, so it keeps that one's root. */
  const made = new Map<string, { at: number; root: number; fields: string[]; left: GigState }>();
  const led = new Set<string>();
  const first = clone(G.startGig({ ...PLAN, now: band(10_000) }));
  const g = stage({
    onTake(held, sent, kept) {
      if (undos || sent.epoch === held.epoch) return;
      total.taken += 1;
      const known = (state: GigState) => state.recentOps.filter((id) => made.has(id));
      const missed = known(held).filter((id) => !sent.recentOps.includes(id)).length > 0;
      const added = known(sent).filter((id) => !held.recentOps.includes(id)).length > 0;
      total.stale += missed ? 1 : 0;
      total.both += missed && added ? 1 : 0;
      assert.equal(kept.leader, sent.leader, "the taker leads");
      const all = [...new Set([...known(held), ...known(sent)])];
      for (const field of WATCHED) {
        const latest = all.filter((id) => made.get(id)!.fields.includes(field)).sort((a, b) => {
          const [one, two] = [made.get(a)!, made.get(b)!];
          return (field === "scroll" ? two.root - one.root : 0) || two.at - one.at;
        })[0];
        let due: unknown = latest ? valueOf(made.get(latest)!.left, field) : valueOf(first, field);
        // A backup who takes the lead stops being the backup, with no change of it.
        if (field === "backup" && (due === kept.leader || (kept.backup === null && led.has(due as string)))) due = null;
        assert.equal(js(valueOf(kept, field)), js(due), `${field} is what ${latest ?? "the start"} left`);
        total.checked += 1;
      }
    },
  });
  const tap = (me: Name, body: Body) => {
    g.clock.now += 1;
    const before = g.state(me);
    const op = { ...body, opId: `w${made.size}-${me}-${g.clock.now}`, epoch: before.epoch } as Op;
    // Recorded before it is sent, as the room may read it at once.
    const out = G.reduce(before, op, { by: me, now: band(g.clock.now), lead: LEAD });
    if (!out.ok) return;
    led.add(out.state.leader);
    const fields = body.kind === "key" ? [`key ${body.song}`] : (TOUCHES[body.kind] ?? []);
    const found = body.kind === "tempo" ? [...made.values()].find((one) => js(one.left.scroll) === js(before.scroll)) : undefined;
    if (fields.length) made.set(op.opId, { at: g.clock.now, root: found?.root ?? g.clock.now, fields: body.kind === "tempo" && !running(before) ? ["click"] : fields, left: clone(out.state) });
    g.phones[me].sync.tap(op);
  };
  const move = (): Body =>
    pick<() => Body>([
      () => ({ ...START, fromSec: Math.floor(roll() * 100) }) as Body, () => STOP, () => key(Math.floor(roll() * 23) - 11, pick(PLAN.order)), () => key(Math.floor(roll() * 23) - 11, pick(PLAN.order)),
      () => ({ kind: "goTo", key: pick(PLAN.order) }), () => ({ kind: "section", index: Math.floor(roll() * 6) }), () => ({ kind: "stop" }), () => ({ kind: "tempo", bpm: 80 + Math.floor(roll() * 60) }),
      () => ({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 }), () => ({ kind: "reorder", order: [...PLAN.order].sort(() => roll() - 0.5) }), () => ({ kind: "setBackup", userId: pick(NAMES) }),
    ])();
  for (let step = 0; step < 60; step += 1) {
    g.clock.now += Math.floor(roll() * 900) + 10;
    const leaders = NAMES.filter((me) => g.state(me).leader === me);
    const at = roll();
    if (at < 0.5 && leaders.length) {
      const me = pick(leaders);
      tap(me, move());
      const { last } = g.state(me);
      if (undos && last && chance(0.5)) tap(me, { kind: "undo", target: last.opId });
    }
    else if (at < 0.6) tap(pick(["ana", "sam"] as const), TAKE);
    else if (at < 0.65 && leaders.length) tap(pick(leaders), { kind: "handOff", to: pick(NAMES) });
    else if (at < 0.78) {
      const me = pick(NAMES);
      if (g.phones[me].line.state === "open") g.cut(me);
      else g.back(me);
    }
    for (const me of NAMES) if (g.state(me).handoff?.to === me && chance(0.5)) tap(me, { kind: "accept" });
    for (const me of NAMES) {
      while (chance(0.6) && g.serve(me));
      while (chance(0.6) && g.hearRoom(me));
    }
    for (let n = Math.floor(roll() * 6); n > 0 && g.sendAir().length; n -= 1) {
      const { to, message } = g.dropAir(Math.floor(roll() * g.sendAir().length));
      if (chance(0.6)) g.phones[to].hearLink(message);
    }
  }
  g.settle();
  // A phone that took an offer, or a place as backup, that the room never heard of is refused there for good. That is
  // who may lead, which this check leaves as it was, so such a walk ends with that phone on its own.
  if (g.refusals.some((refusal) => refusal.endsWith("not-allowed"))) return;
  agree(g, g.room().leader as Name);
  total.agreed += 1;
}

/** 500 walks, and how often what they are about came up. */
function walks(undos: boolean) {
  const seed = Number(process.env.SEED ?? 20261229);
  const total = { taken: 0, stale: 0, both: 0, checked: 0, agreed: 0 };
  for (let i = 0; i < 500; i += 1) {
    try {
      walk(seed + i, undos, total);
    } catch (error) {
      throw new Error(`SEED=${seed + i}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  assert.ok(total.agreed > 250, `most walks have every lead change taken (${js(total)})`);
  return { seed, total };
}

check("walks: 500 random walks: at every take-over the room keeps each field's later change, and every phone ends on the room's copy", () => {
  const { seed, total } = walks(false);
  assert.ok(total.stale > 100 && total.both > 20, `stale take-overs are common (${js(total)})`);
  return `SEED=${seed} to ${seed + 499}, ${js(total)}`;
});

check("walks with undo: 500 random walks where leaders also undo: every phone ends on the room's copy", () => {
  const { seed, total } = walks(true);
  return `SEED=${seed} to ${seed + 499}, ${total.agreed} with every lead change taken`;
});

console.log(failed ? `${failed} FAILED` : "All stale take-over checks pass");
process.exit(failed ? 1 : 0);
