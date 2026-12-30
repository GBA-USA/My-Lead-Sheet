/**
 * check:live-session-server. A band member goes live from a band setlist with the lineup they chose, through the real
 * Worker: `POST /api/bands/gig/go-live`, then let in, hand off, end and the roster, which follow whoever leads now.
 *
 * Ada is the band's admin. Mo, Kit and Lee are plain members, Rex was removed, Gus holds a guest pass and Zed is a
 * stranger. Every case goes live on a setlist of its own, so one case's session never blocks another's.
 *
 * The Room's clock answer (`kind: "time"`) and the leader's presence (`kind: "leader-presence"`) are checked twice: on
 * the real Worker, and on the real `Room` class in Node over SQLite with a clock the case sets, so 10 s and 30 s are
 * exact and hundreds of random inputs take no waiting.
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import type { GigState, Op } from "../src/gig-state.ts";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";

type Reply = Awaited<ReturnType<Phone["call"]>>;
type Json = Reply["body"];
type Mod = { Room: new (ctx: unknown, env: unknown) => Json } & Pick<typeof import("../src/gig-state.ts"), "startGig" | "reduce" | "receive"> & Pick<typeof import("../src/chordpro.ts"), "chordProToSong"> & Partial<Pick<typeof import("../worker/room-gig.ts"), "mayAdmit" | "mayEnd">>;

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: "gig" | "pass") => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const HOUR = 3_600_000;
const refusal = (reply: Reply) => [reply.status, reply.body.error];
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** `cloudflare:workers` as a stub, so the Room class loads in Node. */
const cloudflare: Plugin = {
  name: "cloudflare-stub",
  setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare-workers", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }", loader: "js" }));
  },
};
const bundled = await build({
  stdin: { contents: `export { startGig, reduce, receive } from "./src/gig-state.ts"; export { chordProToSong } from "./src/chordpro.ts"; export * from "./worker/room-gig.ts"; export { Room } from "./worker/room.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  plugins: [cloudflare],
  logLevel: "silent",
});
const modFile = join(mkdtempSync(join(tmpdir(), "check-live-session-server-")), "m.mjs");
writeFileSync(modFile, bundled.outputFiles[0].text);
const m = (await import(pathToFileURL(modFile).href)) as Mod;

type Player = Phone & { name: string; userId: string };
type Message = { kind: string } & Json;

const BEAT = "beat";
/** Every message about the leader's presence, in the order heard. */
const presences = (heard: Message[], gigId: string) => heard.filter((message) => message.kind === "leader-presence" && message.gigId === gigId);

/** One phone's socket in the band's room, keeping every message it hears. */
class Sock {
  readonly heard: Message[] = [];
  /** The state this phone holds: its own taps, and each copy it hears put through its own `receive`. */
  held: GigState | null = null;
  closeCode: number | null = null;
  readonly who: Player;
  readonly ws: WebSocket;
  constructor(who: Player, room: string) {
    this.who = who;
    this.ws = new WebSocket(who.socketUrl(room), { headers: { origin: TEST_ORIGIN, cookie: who.cookie } } as unknown as string[]);
    this.ws.addEventListener("message", (event) => {
      if (event.data === BEAT) return;
      const message = JSON.parse(String(event.data)) as Message;
      if (message.kind === "gig-state" && message.state) this.held = m.receive(this.held, message.state).state;
      this.heard.push(message);
    });
    this.ws.addEventListener("close", (event) => (this.closeCode = event.code));
  }
  send(message: object) {
    this.ws.send(js(message));
  }
  async hear(match: (message: Message) => boolean, what: string, from = 0): Promise<Message> {
    for (const end = Date.now() + 5000; Date.now() < end; await pause(25)) {
      const found = this.heard.slice(from).find(match);
      if (found) return found;
    }
    throw new Error(`${this.who.name} never heard ${what} (heard ${js(this.heard.slice(from).map((message) => message.kind))}, close ${this.closeCode})`);
  }
  /** Joins the gig the way the phone does, then asks for the room's copy of its state. */
  async join(gigId: string): Promise<this> {
    await this.hear((message) => message.kind === "hello", "the hello");
    this.send({ kind: "join-gig", gigId });
    await this.hear((message) => message.kind === "gig" && message.gigId === gigId, "the join answered");
    this.send({ kind: "gig-state", gigId });
    await this.hear((message) => message.kind === "gig-state", "the room's copy");
    return this;
  }
  get state(): GigState {
    assert.ok(this.held, `${this.who.name} holds a state`);
    return this.held;
  }
  stateWhere(match: (state: GigState) => boolean, what: string, from = 0) {
    return this.hear((message) => message.kind === "gig-state" && !!message.state && match(message.state), what, from);
  }
}

let ops = 0;
/** This phone's own `reduce` on `state`, sent as the phone sends it. Returns the state it made. */
function tap(sock: Sock, body: Json, state = sock.state, change: Partial<GigState> = {}): GigState {
  const op = { ...body, opId: `op-${(ops += 1)}`, epoch: state.epoch } as Op;
  const now = Date.now() as never;
  const out = m.reduce(state, op, { by: sock.who.userId, now, lead: 0 });
  assert.ok(out.ok, `${sock.who.name}'s ${body.kind} is refused on their own phone (${js(out)})`);
  const next = { ...out.state, ...change };
  sock.held = next;
  sock.send({ kind: "gig-op", op, state: next, at: now });
  return next;
}

// ---- The Room class in Node, on a clock the case sets ------------------------------------------------------------------

/** One socket as the Room sees it. `lastBeat` is when the runtime last answered its heartbeat, which never wakes the Room. */
class FakeSocket {
  readyState = 1;
  lastBeat: number | null = null;
  readonly heard: Message[] = [];
  readonly tags: string[];
  private kept: unknown = { version: 1 };
  constructor(id: string, userId: string) {
    this.tags = [id, `user:${userId}`];
  }
  send(text: string) {
    this.heard.push(JSON.parse(text));
  }
  close() {
    this.readyState = 3;
  }
  serializeAttachment(value: unknown) {
    this.kept = structuredClone(value);
  }
  deserializeAttachment() {
    return structuredClone(this.kept);
  }
}

const FAKE_START = Date.UTC(2026, 11, 29, 20);
/** A live gig led by `mo`, with `kit` and `ada` on its lineup, in a Room whose storage, alarm and Directory are counted. */
class FakeRoom {
  readonly gigId = newId("gig");
  readonly sockets: FakeSocket[] = [];
  readonly counted = { usage: 0, storage: 0 };
  now = FAKE_START;
  alarmAt: number | null = null;
  readonly room: Json;

  constructor() {
    const db = new DatabaseSync(":memory:");
    const exec = (query: string, ...args: SQLInputValue[]) => {
      this.counted.storage += 1;
      const rows = args.length === 0 && !/^\s*(SELECT|PRAGMA)/i.test(query) ? (db.exec(query), []) : db.prepare(query).all(...args);
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
    };
    const ctx = {
      id: { name: "band_fake" },
      storage: {
        sql: { exec },
        getAlarm: async () => ((this.counted.storage += 1), this.alarmAt),
        setAlarm: async (at: number) => void ((this.counted.storage += 1), (this.alarmAt = at)),
        transactionSync: <T>(run: () => T) => run(),
      },
      setWebSocketAutoResponse() {},
      getWebSockets: (tag?: string) => this.sockets.filter((ws) => tag === undefined || ws.tags.includes(tag)),
      getTags: (ws: FakeSocket) => ws.tags,
      getWebSocketAutoResponseTimestamp: (ws: FakeSocket) => (ws.lastBeat === null ? null : new Date(ws.lastBeat)),
    };
    const recordUsage = async () => void (this.counted.usage += 1);
    this.room = new m.Room(ctx, { DIRECTORY: { getByName: () => ({ recordUsage }) } });
    this.room.createBand({ userId: "ada", name: "Ada" }, "The Late Shift", this.now);
    for (const userId of ["mo", "kit"]) this.room.joinBand({ userId, name: userId }, { inviterId: "ada", madeAt: this.now }, this.now);
    const song = m.chordProToSong("{title: Porch Light}\n{artist: The Late Shift}\n{key: G}\n[G]Play");
    const { songId } = this.room.shareSong("ada", { song, print: "p1", choice: "public", sentId: null }, null, this.now);
    const { setlistId } = this.room.shareSetlist("ada", { name: "Set", songIds: [songId], tags: [], choice: "public" }, this.now);
    this.room.gigGoLive("mo", { gigId: this.gigId, setlistId, date: new Date(this.now).toISOString().slice(0, 10), lineup: ["mo", "kit", "ada"] }, this.now);
  }

  open(userId: string): FakeSocket {
    const ws = new FakeSocket(crypto.randomUUID(), userId);
    this.sockets.push(ws);
    return ws;
  }
  say(ws: FakeSocket, message: object | string | ArrayBuffer): Promise<void> {
    return this.room.webSocketMessage(ws, typeof message === "string" || message instanceof ArrayBuffer ? message : js(message));
  }
  /** Opens a socket and joins, sending the first beat as a phone does. */
  async join(userId: string): Promise<FakeSocket> {
    const ws = this.open(userId);
    await this.say(ws, { kind: "join-gig", gigId: this.gigId });
    ws.lastBeat = this.now;
    return ws;
  }
  /** The runtime still lists a socket while its close is handled. */
  async drop(ws: FakeSocket) {
    await this.room.webSocketClose(ws, 1000, "");
    this.sockets.splice(this.sockets.indexOf(ws), 1);
  }
  /** Moves the clock on by `ms`, beating `beating` every second and firing only the alarms the Room set itself. */
  async pass(ms: number, ...beating: FakeSocket[]) {
    for (const end = this.now + ms; ; ) {
      const next = Math.min(end, Math.floor(this.now / 1000) * 1000 + 1000);
      this.now = this.alarmAt !== null && this.alarmAt <= next ? Math.max(this.alarmAt, this.now) : next;
      if (this.now === next) for (const ws of beating) ws.lastBeat = this.now;
      if (this.alarmAt !== null && this.alarmAt <= this.now) {
        this.alarmAt = null;
        await this.room.alarm();
        assert.ok(this.alarmAt === null || this.alarmAt > this.now, "the Room looks again later, never at once");
      }
      if (this.now >= end && (this.alarmAt === null || this.alarmAt > end)) return;
    }
  }
  told = (ws: FakeSocket) => presences(ws.heard, this.gigId).map(({ leader, state, quietMs }) => [leader, state, quietMs]);
}

/** Runs a case with the Room's clock in place of the machine's. Nothing else runs meanwhile. */
async function onFakeClock(run: (fake: FakeRoom) => Promise<void>) {
  const real = Date.now;
  (globalThis.WebSocket as unknown as { READY_STATE_OPEN: number }).READY_STATE_OPEN = 1;
  (globalThis as Json).WebSocketRequestResponsePair ??= class {};
  let fake: FakeRoom | null = null;
  Date.now = () => fake?.now ?? FAKE_START;
  try {
    fake = new FakeRoom();
    await run(fake);
  } finally {
    Date.now = real;
  }
}

/** mulberry32, so a failing input is the same input on every run. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const BAD_MESSAGE = { kind: "error", error: "bad-message" };

await check("time-touches-nothing: the Room answers a clock ping from the clock alone, with no storage, no alarm and no usage count", () =>
  onFakeClock(async (fake) => {
    const mo = await fake.join("mo");
    const kit = await fake.join("kit");
    await fake.say(mo, { kind: "roster-ask", gigId: fake.gigId });
    assert.ok(fake.counted.usage > 0 && fake.counted.storage > 0, "any other message is counted and reads storage");
    const before = { ...fake.counted };
    const [heard, others] = [mo.heard.length, kit.heard.length];
    await fake.say(mo, { kind: "time", n: 3, t0: 41.75 });
    await fake.say(mo, `{ "t0": -2, "n": 4, "kind": "time" }`);
    assert.deepEqual(mo.heard.slice(heard), [{ kind: "time", n: 3, t0: 41.75, at: fake.now + 0.5 }, { kind: "time", n: 4, t0: -2, at: fake.now + 0.5 }], "both answers");
    assert.equal(kit.heard.length, others, "Kit hears nothing");
    assert.deepEqual(fake.counted, before, "nothing stored, read or counted");
  }));

await check("presence-edges: the leader reads answering, quiet at 10 s, dropped at 30 s and answering again, each sent once to everyone", () =>
  onFakeClock(async (fake) => {
    const mo = await fake.join("mo");
    const kit = await fake.join("kit");
    assert.deepEqual(fake.told(kit), [["mo", "answering", 0]], "Kit is told where the leader stands on joining");
    const from = [mo, kit].map((ws) => fake.told(ws).length);
    await fake.pass(60_000, mo, kit);
    assert.deepEqual([mo, kit].map((ws) => fake.told(ws).length), from, "a minute of beats changes nothing, so nothing is sent");
    await fake.pass(9_999, kit);
    assert.equal(fake.told(kit).length, from[1], "9.999 s is still answering");
    await fake.pass(1, kit);
    assert.deepEqual(fake.told(kit).at(-1), ["mo", "quiet", 10_000], "10 s is quiet");
    await fake.pass(19_999, kit);
    assert.equal(fake.told(kit).length, from[1] + 1, "29.999 s is still quiet, said once");
    await fake.pass(1, kit);
    assert.deepEqual(fake.told(kit).at(-1), ["mo", "dropped", 30_000], "30 s is dropped");
    const late = await fake.join("ada");
    assert.deepEqual(fake.told(late), [["mo", "dropped", 30_000]], "a phone joining now is told so at once");
    await fake.pass(5_000, mo, kit);
    assert.deepEqual(fake.told(kit).at(-1)!.slice(0, 2), ["mo", "answering"], "beats that resume read answering within 5 s");
    assert.deepEqual(fake.told(mo).map(([, state]) => state).slice(from[0]), ["quiet", "dropped", "dropped", "answering"], "the leader's own phone hears the same, and Ada's join");
  }));

await check("presence-sockets: two leader phones, a closed one, a return, a hand off, a phone that never beats and an ended gig", () =>
  onFakeClock(async (fake) => {
    const kit = await fake.join("kit");
    assert.deepEqual(fake.told(kit), [["mo", "dropped", null]], "no leader phone in the gig is dropped, with no silence to measure");
    const pocket = await fake.join("mo");
    const stand = await fake.join("mo");
    const from = fake.told(kit).length;
    await fake.pass(45_000, stand, kit);
    assert.equal(fake.told(kit).length, from, "one phone silent for 45 s and one beating is still answering");
    await fake.drop(pocket);
    assert.equal(fake.told(kit).length, from, "closing the silent one changes nothing");
    await fake.drop(stand);
    assert.deepEqual(fake.told(kit).slice(from), [["mo", "dropped", null]], "closing the last one is dropped at once");
    const back = await fake.join("mo");
    assert.deepEqual(fake.told(kit).at(-1), ["mo", "answering", 0], "a phone that comes back is answering");

    const asked = async (ws: FakeSocket) => {
      await fake.say(ws, { kind: "gig-state", gigId: fake.gigId });
      return ws.heard.findLast((message) => message.kind === "gig-state")!.state as GigState;
    };
    const act = async (ws: FakeSocket, userId: string, body: Json) => {
      const held = await asked(ws);
      const op = { ...body, opId: `fake-${(ops += 1)}`, epoch: held.epoch } as Op;
      const out = m.reduce(held, op, { by: userId, now: fake.now as never, lead: 0 });
      assert.ok(out.ok, `${userId}'s ${body.kind}`);
      await fake.say(ws, { kind: "gig-op", op, state: out.state, at: fake.now });
    };
    await fake.pass(12_000, kit);
    assert.deepEqual(fake.told(kit).at(-1)!.slice(0, 2), ["mo", "quiet"], "Mo's phone goes quiet");
    await act(back, "mo", { kind: "handOff", to: "kit" });
    await act(kit, "kit", { kind: "accept" });
    assert.deepEqual([fake.told(kit).at(-1), fake.told(back).at(-1)], Array(2).fill(["kit", "answering", 0]), "the new leader is the one measured now");

    const watcher = await fake.join("ada");
    await fake.drop(kit);
    const silent = fake.open("kit");
    await fake.say(silent, { kind: "join-gig", gigId: fake.gigId });
    const joined = fake.told(watcher).length;
    await fake.pass(30_000, watcher);
    assert.deepEqual(fake.told(watcher).slice(joined), [["kit", "quiet", 10_000], ["kit", "dropped", 30_000]], "a phone that never beats is measured from its join");
    const heard = fake.told(watcher).length;
    fake.room.gigEnd("ada", fake.gigId, fake.now);
    await fake.drop(silent);
    assert.equal(fake.told(watcher).length, heard, "an ended gig says nothing more");
  }));

await check("seeded-loop: 600 random clock pings and 600 random heartbeat histories give the right answer, no crash and no usage", () =>
  onFakeClock(async (fake) => {
    const random = seeded(20261229);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)];
    const number = () => pick([0, 1, -1, 0.25, Math.floor(random() * 1e6), random() * 1e13, -random() * 1e9, Number.MAX_SAFE_INTEGER, 1e300]);
    const notNumber = () => pick(["null", `"12"`, "true", "[]", "{}", "1e999", "-1e999", `""`]);
    const ping = await fake.join("mo");
    const peer = await fake.join("kit");
    const before = { ...fake.counted };
    const others = peer.heard.length;
    for (let i = 0; i < 600; i += 1) {
      fake.now += Math.floor(random() * 50);
      const [n, t0] = [number(), number()];
      const good = random() < 0.5;
      const text = good
        ? pick([js({ kind: "time", n, t0 }), js({ t0, n, kind: "time" }), js({ kind: "time", n, t0, more: "x" })])
        : pick([
            `{"kind":"time","n":${notNumber()},"t0":${t0}}`,
            `{"kind":"time","n":${n},"t0":${notNumber()}}`,
            js({ kind: "time", t0 }),
            js({ kind: "time", n }),
            `{"kind":"time","n":NaN,"t0":${t0}}`,
            js({ kind: "time", n, t0 }).slice(0, 14 + Math.floor(random() * 4)),
            js({ kind: "time", n, t0, pad: "x".repeat(300 + Math.floor(random() * 5000)) }),
            js({ pad: "x".repeat(300), n, t0, kind: "time" }),
          ]);
      const from = ping.heard.length;
      await fake.say(ping, text);
      assert.deepEqual(ping.heard.slice(from), [good ? { kind: "time", n, t0, at: fake.now + 0.5 } : BAD_MESSAGE], `ping ${i}: ${text.slice(0, 90)}`);
    }
    assert.equal(peer.heard.length, others, "no ping reaches a peer");
    assert.deepEqual(fake.counted, before, "no ping is stored or counted");

    await fake.drop(ping);
    const leaders: FakeSocket[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 600; i += 1) {
      const roll = random();
      if (roll < 0.15 && leaders.length < 4) leaders.push(await fake.join("mo"));
      else if (roll < 0.25 && leaders.length > 0) await fake.drop(leaders.splice(Math.floor(random() * leaders.length), 1)[0]);
      else for (const ws of leaders) if (random() < 0.3) ws.lastBeat = fake.now;
      fake.now += pick([0, 1, 2_000, 9_999, 10_000, Math.floor(random() * 40_000)]);
      const from = fake.told(peer).length;
      const was = fake.told(peer).at(-1)![1];
      fake.alarmAt = null;
      await fake.room.alarm();
      const quietMs = leaders.length === 0 ? null : Math.min(...leaders.map((ws) => fake.now - ws.lastBeat!));
      const state = quietMs === null || quietMs >= 30_000 ? "dropped" : quietMs >= 10_000 ? "quiet" : "answering";
      seen.add(state);
      assert.deepEqual(fake.told(peer).slice(from), was === state ? [] : [["mo", state, quietMs]], `history ${i}: ${js(leaders.map((ws) => fake.now - ws.lastBeat!))}`);
    }
    assert.equal(seen.size, 3, "every state came up");
  }));

const ADMIN_TOKEN = "check-live-session-server-usage";
const { worker, base } = await startApi({ ADMIN_TOKEN });
const socks: Sock[] = [];

try {
  const player = async (name: string): Promise<Player> => {
    const phone = new Phone(base);
    const made = ok(await phone.createAccount(name), `${name} signs up`);
    return Object.assign(phone, { name, userId: made.account.userId as string });
  };
  const ada = await player("Ada Lowe");
  const mo = await player("Mo Diaz");
  const kit = await player("Kit Lark");
  const lee = await player("Lee Orr");
  const rex = await player("Rex Moon");
  const gus = await player("Gus Horn");
  const zed = await player("Zed Pike");
  const nobody = Object.assign(new Phone(base), { name: "A signed-out phone", userId: "" });

  const bandId = ok(await ada.call("/api/bands/create", { name: "The Late Shift" }), "Ada makes the band").bandId as string;
  const code = ok(await ada.call("/api/codes", { kind: "band", bandId }), "Ada's invite").code as string;
  for (const who of [mo, kit, lee, rex]) ok(await who.call("/api/bands/join", { code }), `${who.name} joins`);
  ok(await ada.call("/api/bands/remove", { bandId, userId: rex.userId }), "Ada removes Rex");
  const songIds: string[] = [];
  for (const title of ["Porch Light", "Cold Brew", "Harbor Bell"]) {
    const song = { chordpro: `{title: ${title}}\n{artist: The Late Shift}\n{key: G}\n{tempo: 100}\n[G]Play ${title}` };
    songIds.push(ok(await ada.call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null }, { "X-Song-Shape": "chordpro" }), `Ada shares ${title}`).songId);
  }
  const newSet = async (name: string) =>
    ok(await ada.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null }), `Ada shares ${name}`).setlistId as string;

  const ids = (...who: Player[]) => who.map((one) => one.userId);
  const goLive = (who: Player, setlistId: string, lineup: unknown, over: Json = {}) => who.call("/api/bands/gig/go-live", { bandId, gigId: newId("gig"), setlistId, date: day(0), lineup, ...over });
  const started = async (who: Player, setlistId: string, lineup: string[]) => ok(await goLive(who, setlistId, lineup), `${who.name} goes live`).gig.gigId as string;
  const gigCall = (who: Player, what: string, gigId: string, more: Json = {}) => who.call(`/api/bands/gig/${what}`, { bandId, gigId, ...more });
  const opened = async (gigId: string) => ok(await gigCall(ada, "open", gigId), "Ada reads the session");
  const rowsOf = async (setlistId: string) => {
    const list = ok(await ada.call("/api/bands/gig/list", { bandId }), "Ada reads the band's gigs");
    return [...list.gigs, ...list.past].map((view: Json) => view.gig).filter((gig: Json) => gig.setlistId === setlistId);
  };
  const sock = async (who: Player, gigId: string) => {
    const made = new Sock(who, bandId);
    socks.push(made);
    return made.join(gigId);
  };
  const plan = (who: Player, setlistId: string, over: Json = {}) => who.call("/api/bands/gig/plan", { bandId, gigId: newId("gig"), setlistId, name: "Grange Hall", date: day(0), ...over });
  /** Kit asks and `by` lets them in. */
  const letIn = async (by: Player, asker: Player, gigId: string) => {
    ok(await gigCall(asker, "ask", gigId), `${asker.name} asks`);
    return ok(await gigCall(by, "admit", gigId, { userId: asker.userId }), `${by.name} lets ${asker.name} in`);
  };
  /** `from` offers the lead to `to`, who accepts. */
  const handOff = async (from: Sock, to: Sock) => {
    tap(from, { kind: "handOff", to: to.who.userId });
    await to.stateWhere((state) => state.handoff?.to === to.who.userId, "the offer");
    tap(to, { kind: "accept" });
    await from.stateWhere((state) => state.leader === to.who.userId, `${to.who.name} leading`);
  };

  /** Socket messages counted so far, once the count has stopped moving. */
  const usage = async () => {
    const read = async () => {
      const reply = await fetch(new URL("/api/admin/usage", base), { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } });
      return ((await reply.json()) as Json).days.reduce((sum: number, row: Json) => sum + row.messages, 0) as number;
    };
    for (let last = await read(); ; ) {
      await pause(300);
      const next = await read();
      if (next === last) return next;
      last = next;
    }
  };

  await check("time-ping: the Worker answers the sender alone with its n, its t0 and the Room's clock, and counts no usage", async () => {
    const gigId = await started(mo, await newSet("Clock set"), ids(mo, kit));
    const leader = await sock(mo, gigId);
    const peer = await sock(kit, gigId);
    const before = await usage();
    const heard = peer.heard.length;
    const from = Date.now();
    for (let n = 0; n < 15; n += 1) leader.send({ kind: "time", n, t0: n * 80 + 0.125 });
    await leader.hear((message) => message.kind === "time" && message.n === 14, "the last answer");
    const until = Date.now();
    const answers = leader.heard.filter((message) => message.kind === "time");
    assert.deepEqual(answers.map(({ kind, n, t0 }) => ({ kind, n, t0 })), Array.from({ length: 15 }, (_, n) => ({ kind: "time", n, t0: n * 80 + 0.125 })), "one answer each, in order");
    // The Worker's clock can read some ms off Node's on one machine (check:api saw 8). The exact stamp is time-touches-nothing's.
    for (const { at } of answers) assert.ok(at % 1 === 0.5 && at >= from - 100 && at <= until + 100, `${at} is the Room's clock, half a ms on, between ${from} and ${until}`);
    assert.equal(await usage(), before, "no usage counted");
    leader.send({ kind: "roster-ask", gigId });
    await pause(200);
    assert.equal(await usage(), before + 1, "any other message is still counted");
    assert.deepEqual(peer.heard.slice(heard).filter((message) => message.kind === "time"), [], "Kit hears none of it");
  });

  await check("time-malformed: a broken clock ping is refused cleanly, counts no usage and leaves the socket working", async () => {
    const gigId = await started(mo, await newSet("Broken clock set"), ids(mo));
    const leader = await sock(mo, gigId);
    const before = await usage();
    const broken = [
      js({ kind: "time" }),
      js({ kind: "time", n: 1 }),
      js({ kind: "time", t0: 1 }),
      js({ kind: "time", n: NaN, t0: 1 }),
      js({ kind: "time", n: 1, t0: "1" }),
      `{"kind":"time","n":1e999,"t0":1}`,
      `{"kind":"time","n":NaN,"t0":1}`,
      `{"kind":"time",`,
      js({ kind: "time", n: 1, t0: 1, pad: "x".repeat(100_000) }),
    ];
    const heard = leader.heard.length;
    for (const text of broken) leader.ws.send(text);
    leader.send({ kind: "time", n: 99, t0: 1 });
    await leader.hear((message) => message.kind === "time", "an answer after the broken ones");
    assert.deepEqual(leader.heard.slice(heard, -1), broken.map(() => BAD_MESSAGE), "each broken one is a bad message");
    assert.equal(await usage(), before, "no usage counted");
    assert.equal(leader.closeCode, null, "the socket stays open");
  });

  // Runs beside the cases below, since it waits out a real 30 s of silence. The two cases above read the usage count, so they go first.
  const slow = check("leader-presence: on the Worker, two leader phones, then 10 s and 30 s of real silence, a return and a close", async () => {
    const gigId = await started(mo, await newSet("Presence set"), ids(mo, kit));
    const pocket = await sock(mo, gigId);
    const stand = await sock(mo, gigId);
    const follower = await sock(kit, gigId);
    const states = () => presences(follower.heard, gigId).map((message) => message.state);
    const next = async (state: string, ms: number) => {
      const from = presences(follower.heard, gigId).length;
      for (const end = Date.now() + ms; Date.now() < end; await pause(25)) {
        const said = presences(follower.heard, gigId)[from];
        if (said) return (assert.deepEqual([said.leader, said.state], [mo.userId, state], `then ${state}`), said);
      }
      throw new Error(`Kit never heard the leader ${state} within ${ms} ms (heard ${js(states())})`);
    };
    await follower.hear((message) => message.kind === "leader-presence" && message.gigId === gigId, "where the leader stands on joining");
    assert.deepEqual(states(), ["answering"], "answering");
    pocket.ws.send(BEAT);
    for (let beat = 0; beat < 5; beat += 1) {
      stand.ws.send(BEAT);
      await pause(2500);
    }
    stand.ws.send(BEAT);
    const lastBeat = Date.now();
    assert.deepEqual(states(), ["answering"], "one phone silent for 12 s and one beating is still answering");
    const quiet = await next("quiet", 13_000);
    const quietAfter = Date.now() - lastBeat;
    assert.ok(quietAfter >= 9_900 && quiet.quietMs >= 10_000 && quiet.quietMs < 13_000, `quiet after 10 s (${quietAfter} ms, said ${quiet.quietMs})`);
    const dropped = await next("dropped", 23_000);
    const droppedAfter = Date.now() - lastBeat;
    assert.ok(droppedAfter >= 29_900 && dropped.quietMs >= 30_000 && dropped.quietMs < 33_000, `dropped after 30 s (${droppedAfter} ms, said ${dropped.quietMs})`);
    pocket.ws.send(BEAT);
    await next("answering", 7_000);
    stand.ws.close();
    pocket.ws.close();
    assert.equal((await next("dropped", 5_000)).quietMs, null, "no leader phone left");
  });

  await check("member-starts: a member who is no admin goes live and leads, whatever role or leader the body names", async () => {
    const setlistId = await newSet("Tuesday run");
    const reply = ok(await goLive(mo, setlistId, ids(mo, kit), { leader: ada.userId, role: "admin", backup: ada.userId, name: "Not this" }), "Mo goes live");
    const { gig } = reply;
    assert.deepEqual([gig.status, gig.leader, gig.backup, gig.name], ["live", mo.userId, null, "Tuesday run"], "live at once, led by Mo, named for the setlist");
    assert.deepEqual(reply.songIds, songIds, "the setlist's songs in its order");
    const leader = await sock(mo, gig.gigId);
    const follower = await sock(kit, gig.gigId);
    assert.equal(leader.heard.find((message) => message.kind === "gig")!.leader, leader.heard[0].you, "the Room names Mo's own socket the leader");
    assert.deepEqual([leader.state.leader, leader.state.admin, leader.state.status], [mo.userId, ada.userId, "live"], "the live state says so too, with the band's admin");
    tap(leader, { kind: "goTo", key: songIds[1] });
    await follower.stateWhere((state) => state.current.at(-1)!.value === songIds[1], "Mo's song change");
    const chat = ok(await kit.call("/api/chat/open", { roomId: bandId }), "Kit reads the band chat");
    assert.ok(!chat.messages.some((message: Json) => message.ref === gig.gigId), "no chat card");
  });

  await check("lineup-required: no lineup, one without the caller, or one with a non-member is refused, and nobody is added unasked", async () => {
    const setlistId = await newSet("Lineup set");
    for (const [what, lineup] of [["no lineup", undefined], ["a null lineup", null], ["a word", "everyone"]] as const)
      assert.deepEqual(refusal(await goLive(mo, setlistId, lineup)), [400, "bad-request"], what);
    for (const [what, lineup] of [["an empty lineup", []], ["one without Mo", ids(kit)], ["a stranger on it", ids(mo, zed)], ["a removed member on it", ids(mo, rex)]] as const)
      assert.deepEqual(refusal(await goLive(mo, setlistId, lineup)), [400, "not-on-lineup"], what);
    assert.deepEqual(refusal(await goLive(mo, setlistId, ids(mo), { date: day(-3) })), [400, "gig-date-past"], "a past day");
    assert.deepEqual(refusal(await goLive(mo, "setlist_gone", ids(mo))), [404, "not-found"], "a setlist the band does not have");
    assert.deepEqual(await rowsOf(setlistId), [], "no refused start left a row");
    const alone = ok(await goLive(mo, setlistId, ids(mo, mo)), "Mo goes live alone").gig;
    assert.deepEqual(alone.lineup, ids(mo), "only Mo is on it, once");
    assert.deepEqual((await opened(alone.gigId)).gig.lineup, ids(mo), "and the next read says the same");
  });

  await check("start-once: the same gigId twice, or twice at once, gives one row and one answer", async () => {
    const setlistId = await newSet("Once set");
    const gigId = newId("gig");
    const replies = await Promise.all([goLive(mo, setlistId, ids(mo, kit), { gigId }), goLive(mo, setlistId, ids(mo, kit), { gigId })]);
    const again = await goLive(mo, setlistId, ids(mo, kit), { gigId });
    const bodies = [...replies, again].map((reply) => ok(reply, "each try"));
    for (const body of bodies) assert.deepEqual(body, bodies[0], "each try answers the same");
    assert.deepEqual((await rowsOf(setlistId)).map((gig) => gig.gigId), [gigId], "one row");
  });

  await check("already-live: a second start on that setlist is 409 already-live with the first gigId", async () => {
    const setlistId = await newSet("Busy set");
    const waiting = ok(await plan(ada, setlistId), "Ada plans a gig on the same setlist").gig.gigId as string;
    const both = await Promise.all([goLive(mo, setlistId, ids(mo, kit)), goLive(kit, setlistId, ids(kit))]);
    const first = both.find((reply) => reply.status === 200);
    const second = both.find((reply) => reply.status === 409);
    assert.ok(first && second, `one start wins, past a gig only planned there (${js(both.map(refusal))})`);
    const { gigId } = first.body.gig;
    assert.deepEqual(second.body, { error: "already-live", gigId }, "the other hears which session is on");
    assert.deepEqual((await goLive(lee, setlistId, ids(lee))).body, { error: "already-live", gigId }, "and so does a later one");
    await started(lee, await newSet("Quiet set"), ids(lee));
    ok(await gigCall(ada, "end", gigId), "Ada ends it");
    await started(lee, setlistId, ids(lee));
    assert.equal((await opened(waiting)).gig.status, "planned", "Ada's planned gig is untouched");
  });

  await check("stale-session: a session idle for 8 hours is ended and the new start succeeds", async () => {
    const setlistId = await newSet("Stale set");
    const old = await started(mo, setlistId, ids(mo));
    const leader = await sock(mo, old);
    const idleFor = async (ms: number) => {
      const watcher = await sock(mo, old);
      tap(leader, { kind: "goTo", key: watcher.state.current.at(-1)!.value === songIds[1] ? songIds[2] : songIds[1] }, watcher.state, { changedAt: (Date.now() - ms) as never });
      await watcher.stateWhere((state) => Date.now() - state.changedAt >= ms, "the idle state");
    };
    await idleFor(8 * HOUR - 60_000);
    assert.deepEqual((await goLive(kit, setlistId, ids(kit))).body, { error: "already-live", gigId: old }, "a minute short of 8 hours is still live");
    assert.deepEqual(refusal(await goLive(kit, setlistId, ids(mo))), [400, "not-on-lineup"], "a refused start");
    assert.equal((await opened(old)).gig.status, "live", "ends nothing");
    await idleFor(8 * HOUR);
    const fresh = await started(kit, setlistId, ids(kit));
    assert.equal((await opened(old)).gig.status, "ended", "the idle session is over");
    assert.equal((await opened(fresh)).gig.status, "live", "and the new one is on");
    leader.send({ kind: "gig-state", gigId: old });
    await leader.stateWhere((state) => state.gigId === old && state.status === "ended", "the end of the idle session");
  });

  await check("idle-ends-on-read: a session idle for 8 hours is ended for the band's list, the live poll, an ask, a joining phone and a late change", async () => {
    const setlistId = await newSet("Forgotten set");
    const gigId = await started(mo, setlistId, ids(mo, kit));
    const planned = ok(await plan(ada, setlistId), "Ada plans a gig on the same setlist").gig.gigId as string;
    const leader = await sock(mo, gigId);
    const idleFor = (ms: number) => tap(leader, { kind: "goTo", key: leader.state.current.at(-1)!.value === songIds[1] ? songIds[2] : songIds[1] }, leader.state, { changedAt: (Date.now() - ms) as never });
    const listed = async (part: "gigs" | "past") => ok(await kit.call("/api/bands/gig/list", { bandId }), "Kit reads the band's gigs")[part].map((view: Json) => view.gig.gigId);
    const polled = async () => ok(await kit.call("/api/bands/gig/live", {}), "Kit's phone asks what is live").gigs.find((gig: Json) => gig.gigId === gigId)?.status;

    idleFor(8 * HOUR - 60_000);
    const early = await sock(kit, gigId);
    assert.ok(Date.now() - early.state.changedAt > 7 * HOUR, "the room holds the idle state");
    assert.deepEqual([early.state.status, await polled(), (await listed("gigs")).includes(gigId)], ["live", "live", true], "a minute short of 8 hours it is still on");
    ok(await gigCall(lee, "ask", gigId), "and Lee may ask to join it");

    // A fresh copy of the leader's phone: the state it sends next is the last one before nobody touched it for 9 hours.
    const last = idleFor(9 * HOUR);
    await early.stateWhere((state) => state.changedAt === last.changedAt, "the last change");
    assert.deepEqual([(await listed("gigs")).includes(gigId), (await listed("past")).includes(gigId)], [false, true], "the band's list has it with the ended gigs");
    assert.equal(await polled(), "ended", "and so has the live poll");
    const late = await sock(kit, gigId);
    assert.deepEqual([late.state.status, late.state.rev], ["ended", last.rev + 1], "a phone that joins it hears it ended, one rev past the last change");
    assert.deepEqual(m.receive(last, late.state).result, "applied", "which a phone still holding the last change takes");
    assert.deepEqual(refusal(await gigCall(lee, "ask", gigId)), [409, "gig-ended"], "an ask is refused");
    assert.deepEqual(refusal(await gigCall(mo, "admit", gigId, { userId: lee.userId })), [409, "gig-ended"], "and so is letting in one that waited");
    const from = leader.heard.length;
    tap(leader, { kind: "goTo", key: songIds[0] }, { ...last, changedAt: Date.now() as never });
    const answer = await leader.hear((message) => message.kind === "gig-refused", "the late change refused", from);
    assert.equal(answer.refused, "ended", "a change made after it ended does not bring it back");
    const ended = ok(await gigCall(mo, "end", gigId), "Mo ends it by hand after all");
    assert.equal(ended.gig.status, "ended", "which changes nothing");
    assert.equal((await opened(planned)).gig.status, "planned", "the gig only planned there is untouched");
  });

  await check("admitted-can-lead: a member asks, is let in, and accepts a hand off", async () => {
    const gigId = await started(mo, await newSet("Late set"), ids(mo));
    const leader = await sock(mo, gigId);
    const view = await letIn(mo, kit, gigId);
    assert.deepEqual(view.gig.lineup, ids(mo, kit), "Kit is on the lineup");
    await leader.stateWhere((state) => state.lineup.includes(kit.userId), "Kit on the live lineup");
    const late = await sock(kit, gigId);
    await handOff(leader, late);
    tap(late, { kind: "goTo", key: songIds[2] });
    await leader.stateWhere((state) => state.leader === kit.userId && state.current.at(-1)!.value === songIds[2], "Kit's song change");
  });

  await check("let-in-keeps-taps: a song change made before the leader hears of a let in is kept, and so is the player", async () => {
    const gigId = await started(mo, await newSet("Race set"), ids(mo, lee));
    const leader = await sock(mo, gigId);
    const follower = await sock(lee, gigId);
    const before = leader.state;
    await letIn(ada, kit, gigId);
    const one = tap(leader, { kind: "goTo", key: songIds[1] }, before);
    tap(leader, { kind: "goTo", key: songIds[2] }, one);
    for (const phone of [leader, follower])
      await phone.stateWhere((state) => state.current.at(-1)!.value === songIds[2] && state.lineup.includes(kit.userId), "both taps with Kit still on");
    assert.ok(!leader.heard.some((message) => message.kind === "gig-refused"), "neither tap is refused");
    tap(leader, { kind: "handOff", to: kit.userId });
    await follower.stateWhere((state) => state.handoff?.to === kit.userId, "the offer to Kit");
  });

  await check("new-leader-ends: after a hand off the new leader lets in and ends, and the old leader hears 403 not-allowed", async () => {
    const gigId = await started(mo, await newSet("Hand off set"), ids(mo, kit));
    const old = await sock(mo, gigId);
    const now = await sock(kit, gigId);
    await handOff(old, now);
    ok(await gigCall(lee, "ask", gigId), "Lee asks");
    assert.deepEqual(refusal(await gigCall(mo, "admit", gigId, { userId: lee.userId })), [403, "not-allowed"], "Mo no longer lets anyone in");
    assert.deepEqual(refusal(await gigCall(mo, "end", gigId)), [403, "not-allowed"], "nor ends it");
    assert.equal((await opened(gigId)).gig.status, "live", "so it is still live");
    ok(await gigCall(kit, "admit", gigId, { userId: lee.userId }), "Kit lets Lee in");
    const ended = ok(await gigCall(kit, "end", gigId), "Kit ends it");
    assert.equal(ended.gig.status, "ended", "ended");
    await old.stateWhere((state) => state.status === "ended", "the end");
    assert.deepEqual(ok(await gigCall(kit, "end", gigId), "Kit ends it again"), ended, "ending again answers the same");
    assert.deepEqual(refusal(await gigCall(mo, "end", gigId)), [403, "not-allowed"], "and Mo is still refused");

    const second = await started(mo, await newSet("Backup set"), ids(mo, kit));
    const leader = await sock(mo, second);
    const backup = await sock(kit, second);
    assert.deepEqual(refusal(await gigCall(kit, "end", second)), [403, "not-allowed"], "Kit is only on the lineup");
    tap(leader, { kind: "setBackup", userId: kit.userId });
    await backup.stateWhere((state) => state.backup === kit.userId, "Kit as backup");
    ok(await gigCall(kit, "end", second), "the live backup ends it");
  });

  const guestOn = async (gigId: string) => {
    const pass = ok(await ada.call("/api/bands/guests/create", { bandId, gigId, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false }), "Ada makes Gus a pass");
    ok(await gus.call("/api/guest/claim", { code: pass.code }), "Gus claims it");
  };

  await check("roster-to-lineup: a joined lineup player receives the roster, a guest does not, and asks still reach only the leader and the admins", async () => {
    const gigId = await started(mo, await newSet("Roster set"), ids(mo, kit));
    await guestOn(gigId);
    const leader = await sock(mo, gigId);
    const member = await sock(kit, gigId);
    const guest = await sock(gus, gigId);
    const lineupRows = (message: Message) => message.kind === "roster" && js(message.rows.map((row: Json) => [row.userId, row.connected])) === js([[mo.userId, true], [kit.userId, true]]);
    for (const phone of [leader, member]) await phone.hear(lineupRows, "the roster with both players on");
    guest.send({ kind: "roster-ask", gigId });
    ok(await gigCall(lee, "ask", gigId), "Lee asks");
    await leader.hear((message) => message.kind === "lineup-asks" && message.asks.some((ask: Json) => ask.userId === lee.userId), "Lee's ask");
    const asked = member.heard.length;
    member.send({ kind: "roster-ask", gigId });
    await member.hear(lineupRows, "the roster Kit asked for", asked);
    await pause(500);
    assert.equal(guest.closeCode, null, "Gus's socket is in the session");
    assert.deepEqual(guest.heard.filter((message) => message.kind === "roster" || message.kind === "lineup-asks"), [], "Gus hears no roster and no ask");
    assert.deepEqual(member.heard.filter((message) => message.kind === "lineup-asks"), [], "Kit hears no ask");
  });

  await check("presence-to-guest: a guest in the gig hears where the leader stands, and a player on the band's socket but not in the gig does not", async () => {
    const gigId = await started(mo, await newSet("Guest clock set"), ids(mo, kit));
    await guestOn(gigId);
    const outside = new Sock(kit, bandId);
    socks.push(outside);
    await outside.hear((message) => message.kind === "hello", "the hello");
    const guest = await sock(gus, gigId);
    await sock(mo, gigId);
    await guest.hear((message) => message.kind === "leader-presence" && message.leader === mo.userId && message.state === "answering", "Mo answering");
    assert.deepEqual(presences(guest.heard, gigId).map((message) => message.state), ["dropped", "answering"], "dropped before Mo's phone joined, then answering");
    assert.deepEqual(presences(outside.heard, gigId), [], "Kit's phone is not in the gig");
  });

  await check("outsiders-refused: a guest, a removed member, a stranger and a signed-out caller are refused on go-live, ask and admit, with no data", async () => {
    const setlistId = await newSet("Door set");
    const gigId = await started(mo, setlistId, ids(mo));
    await guestOn(gigId);
    ok(await gigCall(kit, "ask", gigId), "Kit asks");
    const free = await newSet("Free set");
    for (const [who, status, error] of [[gus, 403, "guest"], [rex, 403, "not-a-member"], [zed, 403, "not-a-member"], [nobody, 401, "signed-out"]] as const) {
      const tries = {
        "go-live": await goLive(who, free, [who.userId, mo.userId]),
        "go-live on a live setlist": await goLive(who, setlistId, [who.userId]),
        "go-live with the live gigId": await goLive(who, setlistId, [who.userId], { gigId }),
        ask: await gigCall(who, "ask", gigId),
        admit: await gigCall(who, "admit", gigId, { userId: kit.userId }),
      };
      for (const [what, reply] of Object.entries(tries)) assert.deepEqual([reply.status, reply.body], [status, { error }], `${who.name}: ${what}`);
    }
    assert.deepEqual(await rowsOf(free), [], "no session was started");
    const after = await opened(gigId);
    assert.deepEqual([after.gig.lineup, after.asks.map((ask: Json) => ask.userId)], [ids(mo), ids(kit)], "the lineup and the asks are as they were");
  });

  await check("planned-gig-unchanged: only an admin plans, a plan takes every member and posts its card, and only an admin ends it before it starts", async () => {
    const setlistId = await newSet("Planned set");
    assert.deepEqual(refusal(await plan(mo, setlistId)), [403, "not-allowed"], "Mo may not plan");
    const { gig } = ok(await plan(ada, setlistId, { leader: mo.userId, backup: kit.userId }), "Ada plans");
    assert.deepEqual([gig.status, gig.leader, gig.backup, [...gig.lineup].sort()], ["planned", mo.userId, kit.userId, ids(ada, mo, kit, lee).sort()], "planned, with every member on it");
    const chat = ok(await kit.call("/api/chat/open", { roomId: bandId }), "Kit reads the band chat");
    assert.equal(chat.messages.filter((message: Json) => message.kind === "gig" && message.ref === gig.gigId).length, 1, "its card is in the chat");
    for (const who of [mo, kit]) assert.deepEqual(refusal(await gigCall(who, "end", gig.gigId)), [403, "not-allowed"], `${who.name} may not end it yet`);
    assert.deepEqual(refusal(await gigCall(lee, "ask", gig.gigId)), [403, "not-allowed"], "nobody asks to join it yet");
    const leader = new Sock(mo, bandId);
    socks.push(leader);
    await leader.join(gig.gigId);
    const now = Date.now() as never;
    const state = m.startGig({ gigId: gig.gigId, order: songIds, leader: mo.userId, admin: ada.userId, backup: kit.userId, lineup: gig.lineup, route: "auto", scrollAlong: false, now });
    leader.send({ kind: "gig-start", state, at: now });
    for (const end = Date.now() + 5000; (await opened(gig.gigId)).gig.status !== "live"; await pause(50)) if (Date.now() > end) throw new Error("Mo's start never made it live");
    assert.equal(ok(await gigCall(kit, "end", gig.gigId), "the backup ends it once live").gig.status, "ended", "ended");
  });

  await check("who-may: letting in and ending, for the admin, the leader now, the leader before, the backup and a player", () => {
    const { mayAdmit, mayEnd } = m;
    assert.ok(mayAdmit && mayEnd, "worker/room-gig.ts exports the two rules");
    const state = js({ status: "live", leader: "now", backup: "live-backup" });
    const rows = {
      planned: { leader: "before", backup: "planned-backup", status: "planned", state: null },
      live: { leader: "before", backup: "planned-backup", status: "live", state },
      ended: { leader: "before", backup: "planned-backup", status: "ended", state },
      "ended unplayed": { leader: "before", backup: "planned-backup", status: "ended", state: null },
    } as const;
    const people = ["admin", "now", "before", "live-backup", "planned-backup", "player"];
    const allowed = (rule: typeof mayEnd, row: (typeof rows)[keyof typeof rows]) => people.filter((who) => rule(row, who === "admin", who));
    assert.deepEqual(allowed(mayAdmit, rows.live), ["admin", "now"], "let in on a live session");
    assert.deepEqual(allowed(mayEnd, rows.planned), ["admin"], "end while planned");
    assert.deepEqual(allowed(mayEnd, rows.live), ["admin", "now", "live-backup"], "end while live");
    assert.deepEqual(allowed(mayEnd, rows.ended), ["admin", "now", "live-backup"], "end again");
    assert.deepEqual(allowed(mayEnd, rows["ended unplayed"]), ["admin", "before", "planned-backup"], "end again on a gig that never started");
  });

  await slow;
} finally {
  for (const one of socks) one.ws.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("check:live-session-server passed");
process.exit(0);
