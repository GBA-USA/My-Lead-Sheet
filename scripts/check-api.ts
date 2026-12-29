import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join as pathJoin } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { onRequest } from "../functions/api/[[path]].ts";
import { Phone, TEST_ORIGIN, startApi } from "./api-session.ts";
import { removeDir } from "./build-cache.ts";
import { openSite } from "./chrome.ts";
import { ACCOUNT_BACKUPS, ACCOUNT_CONNECTS, BUSY_RETRY_SECONDS, GLOBAL_BACKUPS, GLOBAL_CONNECTS, MINUTE_MS, capsFor, decide, minuteBucket, oldestKeptDay } from "../worker/usage-limits.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

type Message = Record<string, unknown> & { kind: string };

class Peer {
  readonly ws: WebSocket;
  private readonly inbox: Message[] = [];
  private waiting: ((m: Message) => void) | null = null;

  constructor(url: string, headers: Record<string, string>) {
    this.ws = new WebSocket(url, { headers } as unknown as string[]);
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as Message;
      if (this.waiting) this.waiting(message);
      else this.inbox.push(message);
    });
  }

  next(label: string): Promise<Message> {
    const queued = this.inbox.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), 5000);
      this.waiting = (message) => {
        clearTimeout(timer);
        this.waiting = null;
        resolve(message);
      };
    });
  }

  send(message: unknown) {
    this.ws.send(typeof message === "string" ? message : JSON.stringify(message));
  }
}

const roomUrl = (base: string, room: string) => new URL(`/api/rooms/${room}`, base);
const openPeer = (base: string, phone: Phone, room: string) =>
  new Peer(roomUrl(base, room).href.replace(/^http/, "ws"), { cookie: phone.cookie, origin: TEST_ORIGIN });

async function joinRoom(base: string, phone: Phone, room: string) {
  const peer = openPeer(base, phone, room);
  const hello = await peer.next(`hello in ${room}`);
  assert.equal(hello.kind, "hello", "a socket is greeted first");
  return { peer, id: String(hello.you), peers: hello.peers };
}

/**
 * A room with no band or DM meta is no-room (abuse-hardening). A band room relays only on a gig's lineup, so relays
 * run in the one bare room left: a live Test with a bandmate room, one per sync-check code.
 */
async function syncRoomOf(phone: Phone): Promise<string> {
  const code = await phone.call("/api/codes", { kind: "sync-check" });
  assert.equal(code.status, 200, `the test account makes a sync-check code (${JSON.stringify(code.body)})`);
  return (await phone.call("/api/codes/sync-check", { code: code.body.code })).body.room as string;
}

async function relayAndDefaults() {
  const { worker, base } = await startApi();
  const sockets: WebSocket[] = [];
  try {
    const player = new Phone(base);
    assert.equal((await player.createAccount("Room Tester")).status, 200, "a test account signs in");
    const bandA = await syncRoomOf(player);
    const bandB = await syncRoomOf(player);
    const http = (path: string) => fetch(new URL(path, base), { headers: { cookie: player.cookie } });
    const join = async (room: string) => {
      const joined = await joinRoom(base, player, room);
      sockets.push(joined.peer.ws);
      return joined;
    };

    const defaults = { connect: { account: ACCOUNT_CONNECTS, global: GLOBAL_CONNECTS }, backup: { account: ACCOUNT_BACKUPS, global: GLOBAL_BACKUPS } };
    assert.deepEqual(capsFor({}), defaults, "capsFor with ACCOUNT_BACKUPS_PER_MINUTE unset keeps the default caps");
    for (const bad of ["", " ", "abc", "0", "-3", "1.5"]) {
      assert.deepEqual(capsFor({ ACCOUNT_BACKUPS_PER_MINUTE: bad }), defaults, `capsFor with ACCOUNT_BACKUPS_PER_MINUTE ${JSON.stringify(bad)} keeps the default caps`);
    }
    assert.deepEqual(capsFor({ ACCOUNT_BACKUPS_PER_MINUTE: "1000" }), { ...defaults, backup: { ...defaults.backup, account: 1000 } }, "a whole number above zero replaces only the account backup cap");

    // This Worker runs with ACCOUNT_BACKUPS_PER_MINUTE unset, as production does, so one account's backup syncs stop at ACCOUNT_BACKUPS.
    const backupBurst = async (attempt: number): Promise<{ status: number; error: unknown; crossed: boolean }> => {
      const left = MINUTE_MS - (Date.now() % MINUTE_MS);
      if (left < 10_000) await new Promise((resolve) => setTimeout(resolve, left + 1000));
      const minute = minuteBucket(Date.now());
      const capped = new Phone(base);
      assert.equal((await capped.createAccount(`Cap Tester ${attempt}`)).status, 200, "a cap test account signs in");
      const sync = () =>
        fetch(new URL("/api/backup", base), {
          method: "POST",
          headers: { "content-type": "application/json", origin: TEST_ORIGIN, cookie: capped.cookie },
          body: JSON.stringify({ since: 0, changes: [] }),
        });
      for (let i = 0; i < ACCOUNT_BACKUPS; i++) {
        const reply = await sync();
        await reply.arrayBuffer();
        assert.equal(reply.status, 200, `backup sync ${i + 1} of ${ACCOUNT_BACKUPS} is admitted with the default cap`);
      }
      const over = await sync();
      const body = (await over.json()) as { error?: unknown };
      return { status: over.status, error: body.error, crossed: minuteBucket(Date.now()) !== minute };
    };
    let burst = await backupBurst(1);
    if (burst.crossed && burst.status === 200) burst = await backupBurst(2);
    assert.equal(burst.status, 429, `backup sync ${ACCOUNT_BACKUPS + 1} past the default account cap is 429 with ACCOUNT_BACKUPS_PER_MINUTE unset`);
    assert.equal(burst.error, "busy", "the refused backup sync says busy");

    const health = await http("/api/health");
    assert.equal(health.status, 200, "health returns 200");
    assert.deepEqual(await health.json(), { ok: true });

    const forwarded = await onRequest({
      request: new Request(new URL("/api/health", base)),
      env: { API: { fetch: (request: Request) => fetch(request) } },
    } as unknown as Parameters<typeof onRequest>[0]);
    assert.equal(forwarded.status, 200, "the Pages Function forwards /api/health to the Worker");

    assert.equal((await http("/api/nope")).status, 404, "an unknown api path is 404");
    assert.equal((await http("/api/rooms/bad%20id")).status, 404, "a room id outside [A-Za-z0-9_-] is 404");

    const empty = await http(`/api/rooms/${bandA}`);
    assert.equal(empty.status, 200, "a Room answers");
    assert.deepEqual(await empty.json(), { room: bandA, peers: 0 });

    const a = await join(bandA);
    assert.deepEqual(a.peers, [], "the first socket sees nobody");
    const b = await join(bandA);
    assert.deepEqual(b.peers, [a.id], "the second socket sees the first");
    assert.notEqual(a.id, b.id);
    assert.deepEqual(await (await http(`/api/rooms/${bandA}`)).json(), { room: bandA, peers: 2 });

    const offer = { sdp: "v=0 offer", fingerprint: "AB:CD" };
    b.peer.send({ kind: "intro", to: a.id, body: offer });
    const gotOffer = await a.peer.next("intro at a");
    assert.equal(gotOffer.kind, "intro");
    assert.equal(gotOffer.from, b.id, "the introduction names its sender");
    assert.deepEqual(gotOffer.body, offer, "the introduction body arrives unchanged");

    a.peer.send({ kind: "intro", to: b.id, body: { sdp: "v=0 answer" } });
    const gotAnswer = await b.peer.next("intro answer at b");
    assert.equal(gotAnswer.from, a.id);
    assert.deepEqual(gotAnswer.body, { sdp: "v=0 answer" }, "the answer comes back to the introducer");

    const before = Date.now();
    b.peer.send({ kind: "ping", to: a.id, body: { t0: 1234.5 } });
    const ping = await a.peer.next("ping at a");
    assert.equal(ping.kind, "ping");
    assert.equal(ping.from, b.id);
    assert.deepEqual(ping.body, { t0: 1234.5 });
    a.peer.send({ kind: "pong", to: b.id, body: { t0: 1234.5, band: 99 } });
    const pong = await b.peer.next("pong at b");
    const after = Date.now();
    assert.equal(pong.kind, "pong", "the relayed ping comes back as a pong");
    assert.equal(pong.from, a.id);
    assert.deepEqual(pong.body, { t0: 1234.5, band: 99 });
    for (const stamped of [ping, pong]) {
      const { rx, tx } = stamped as { rx: number; tx: number };
      assert.ok(before <= rx && rx <= tx && tx <= after, `room stamps rx ${rx} <= tx ${tx} inside the round trip`);
    }

    const other = await join(bandB);
    assert.deepEqual(other.peers, [], "rooms do not share sockets");
    other.peer.send({ kind: "intro", to: a.id, body: {} });
    assert.deepEqual(await other.peer.next("cross-room error"), { kind: "error", error: "no-peer", to: a.id }, "a socket cannot reach a peer in another room");

    for (const bad of ["not json", { kind: "chat", to: a.id }, { kind: "intro" }, [1]]) {
      b.peer.send(bad);
      assert.deepEqual(await b.peer.next(`error for ${JSON.stringify(bad)}`), { kind: "error", error: "bad-message" }, `refuses ${JSON.stringify(bad)}`);
    }

    b.peer.ws.close();
    const deadline = Date.now() + 5000;
    let peersAfterClose = 2;
    while (Date.now() < deadline && peersAfterClose !== 1) {
      peersAfterClose = ((await (await http(`/api/rooms/${bandA}`)).json()) as { peers: number }).peers;
    }
    assert.equal(peersAfterClose, 1, "a closed socket leaves the room");
    a.peer.send({ kind: "intro", to: b.id, body: {} });
    assert.deepEqual(await a.peer.next("error after close"), { kind: "error", error: "no-peer", to: b.id }, "a closed peer is gone");
  } finally {
    for (const ws of sockets) ws.close();
    await worker.dispose();
  }
}

const TOKEN = "usage-check-token";

/** Opens a socket and closes it once it is up, `count` times, 40 at a time. */
async function fill(base: string, phone: Phone, room: string, count: number) {
  const once = () =>
    new Promise<void>((resolve, reject) => {
      const { ws } = openPeer(base, phone, room);
      const timer = setTimeout(() => (ws.close(), reject(new Error("timed out opening a socket"))), 15000);
      ws.addEventListener("open", () => (clearTimeout(timer), ws.close(), resolve()));
      ws.addEventListener("error", () => (clearTimeout(timer), reject(new Error("socket failed before the cap"))));
    });
  for (let left = count; left > 0; left -= 40) await Promise.all(Array.from({ length: Math.min(40, left) }, once));
}

type Refusal = { status: number; error?: string; retryAfter: number };

/** Asks a room for a socket over plain HTTP, since a WebSocket hides the status and body of a refused upgrade. */
function askUpgrade(base: string, phone: Phone, room: string): Promise<Refusal> {
  const headers = {
    cookie: phone.cookie,
    origin: TEST_ORIGIN,
    Upgrade: "websocket",
    Connection: "Upgrade",
    "Sec-WebSocket-Key": Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64"),
    "Sec-WebSocket-Version": "13",
  };
  return new Promise((resolve, reject) => {
    const req = httpRequest(roomUrl(base, room), { headers });
    req.on("upgrade", (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode ?? 0, retryAfter: 0 });
    });
    req.on("response", async (response) => {
      let text = "";
      for await (const chunk of response) text += chunk;
      resolve({ status: response.statusCode ?? 0, error: JSON.parse(text).error, retryAfter: Number(response.headers["retry-after"] ?? 0) });
    });
    req.on("error", reject);
    req.end();
  });
}

const NO_CHANGES = { since: 0, changes: [] as object[] };

async function postBackup(base: string, phone: Phone, body = NO_CHANGES) {
  const payload = JSON.stringify(body);
  const response = await fetch(new URL("/api/backup", base), {
    method: "POST",
    headers: { "content-type": "application/json", origin: TEST_ORIGIN, cookie: phone.cookie },
    body: payload,
  });
  const reply = (await response.json()) as { error?: string; rows?: { key: string; value: string | null }[] };
  return { status: response.status, bytes: Buffer.byteLength(payload), retryAfter: Number(response.headers.get("retry-after")), ...reply };
}

type Usage = { paused?: boolean; days?: { day: string; connects: number; messages: number; backups: number; bytes: number; busy: number }[] };

async function admin(base: string, token: string | null, body?: object) {
  const response = await fetch(new URL("/api/admin/usage", base), {
    method: body ? "POST" : "GET",
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, ...((await response.json().catch(() => ({}))) as Usage) };
}

async function newPhone(base: string, name: string): Promise<Phone> {
  const phone = new Phone(base);
  assert.equal((await phone.createAccount(name)).status, 200, `${name} signs in`);
  return phone;
}

async function bandOf(phone: Phone, name: string): Promise<string> {
  const made = await phone.call("/api/bands/create", { name });
  assert.equal(made.status, 200, `${name} is made (${JSON.stringify(made.body)})`);
  return made.body.bandId as string;
}

function pureCaps() {
  const now = minuteBucket(Date.now()) * MINUTE_MS + 30_000;
  assert.deepEqual(decide("connect", { account: ACCOUNT_CONNECTS - 1, global: GLOBAL_CONNECTS - 1 }, now), { admit: true });
  assert.deepEqual(decide("connect", { account: ACCOUNT_CONNECTS, global: 0 }, now), { admit: false, retryAfter: 30 });
  assert.equal(decide("connect", { account: 0, global: GLOBAL_CONNECTS }, now).admit, false);
  assert.equal(decide("backup", { account: ACCOUNT_BACKUPS, global: 0 }, now).admit, false);
  assert.equal(decide("backup", { account: 0, global: GLOBAL_BACKUPS }, now).admit, false);
  assert.equal(oldestKeptDay(Date.UTC(2026, 11, 7)), "2026-11-07");
  assert.equal(BUSY_RETRY_SECONDS, 30);
}

/** The caps count by the clock's minute, so the case starts in one with at least 30 s left. */
async function limits() {
  pureCaps();
  const left = MINUTE_MS - (Date.now() % MINUTE_MS);
  if (left < 30_000) await new Promise((resolve) => setTimeout(resolve, left + 50));
  const started = minuteBucket(Date.now());
  const { worker, base } = await startApi();
  const sockets: WebSocket[] = [];
  try {
    const player = await newPhone(base, "Cap");
    const room = await syncRoomOf(player);
    const first = await joinRoom(base, player, room);
    const second = await joinRoom(base, player, room);
    sockets.push(first.peer.ws, second.peer.ws);
    await fill(base, player, room, ACCOUNT_CONNECTS - 2);
    const over = await askUpgrade(base, player, room);
    assert.equal(over.status, 429, "the connect past the account cap is 429");
    assert.equal(over.error, "busy");
    assert.ok(over.retryAfter >= 1, "a busy connect tells the phone when to retry");
    const offer = { sdp: "v=0 offer" };
    second.peer.send({ kind: "intro", to: first.id, body: offer });
    const got = await first.peer.next("intro after the cap");
    assert.equal(got.kind, "intro");
    assert.deepEqual(got.body, offer, "an open socket still relays after the cap");

    for (let i = 0; i < ACCOUNT_BACKUPS; i++) assert.equal((await postBackup(base, player)).status, 200, `backup ${i + 1} is admitted`);
    const backupOver = await postBackup(base, player);
    assert.equal(backupOver.status, 429, "the backup past the account cap is 429");
    assert.equal(backupOver.error, "busy");
    assert.ok(backupOver.retryAfter >= 1, "a busy backup tells the phone when to retry");

    for (let i = 0; i < 9; i++) {
      const phone = await newPhone(base, `Cap ${i}`);
      await fill(base, phone, await bandOf(phone, `Cap band ${i}`), ACCOUNT_CONNECTS);
      for (let sent = 0; sent < ACCOUNT_BACKUPS; sent += 20) {
        const replies = await Promise.all(Array.from({ length: 20 }, () => postBackup(base, phone)));
        for (const reply of replies) assert.equal(reply.status, 200, "a later account's backup is admitted until the global cap");
      }
    }
    assert.equal(minuteBucket(Date.now()), started, "the global cap was measured inside one minute");
    const late = await newPhone(base, "Global connect");
    const connectBusy = await askUpgrade(base, late, await bandOf(late, "Global band"));
    assert.equal(connectBusy.status, 429, "a new account is refused once the global connect cap is full");
    assert.equal(connectBusy.error, "busy");
    const backupBusy = await postBackup(base, await newPhone(base, "Global backup"));
    assert.equal(backupBusy.status, 429, "a new account is refused once the global backup cap is full");
    assert.equal(backupBusy.error, "busy");
  } finally {
    for (const socket of sockets) socket.close();
    await worker.dispose();
  }
}

const SAVED = { since: 0, changes: [{ key: "leadSheetsTextScale", kind: "settings", value: "1", base: 0 }] };

async function pause() {
  const dir = mkdtempSync(pathJoin(tmpdir(), "mls-usage-"));
  const withWorker = async (extra: Record<string, string>, run: (base: string) => Promise<void>) => {
    const { worker, base } = await startApi({ ADMIN_TOKEN: TOKEN, ...extra }, dir);
    try {
      await run(base);
    } finally {
      await worker.dispose();
    }
  };
  const keptRow = async (base: string, message: string) => {
    const again = await postBackup(base, player);
    assert.equal(again.status, 200);
    assert.equal(again.rows?.find((row) => row.key === "leadSheetsTextScale")?.value, "1", message);
  };
  let player!: Phone;
  let room!: string;
  try {
    await withWorker({}, async (base) => {
      player = await newPhone(base, "Pause");
      room = await syncRoomOf(player);
      const a = await joinRoom(base, player, room);
      const b = await joinRoom(base, player, room);
      try {
        assert.equal((await postBackup(base, player, SAVED)).status, 200, "a row is stored before the pause");
        const paused = await admin(base, TOKEN, { paused: true });
        assert.equal(paused.status, 200);
        assert.equal(paused.paused, true);
        const socket = await askUpgrade(base, player, room);
        assert.equal(socket.status, 503, "a paused room refuses a new socket");
        assert.equal(socket.error, "busy");
        const sync = await postBackup(base, player);
        assert.equal(sync.status, 503, "a paused room refuses a backup sync");
        assert.equal(sync.error, "busy");
        const signIn = await player.call("/api/auth/passkey/sign-in/options", {});
        assert.equal(signIn.status, 200, "sign-in still answers while the relay is paused");
        b.peer.send({ kind: "intro", to: a.id, body: { sdp: "still-open" } });
        assert.deepEqual((await a.peer.next("intro while paused")).body, { sdp: "still-open" }, "an open socket still relays while paused");
        assert.equal((await admin(base, TOKEN, { paused: false })).paused, false);
        await keptRow(base, "pausing does not delete the backup row");
      } finally {
        a.peer.ws.close();
        b.peer.ws.close();
      }
    });
    await withWorker({ RELAY_PAUSED: "1" }, async (base) => {
      assert.equal((await askUpgrade(base, player, room)).status, 503, "RELAY_PAUSED=1 refuses a new socket");
      assert.equal((await postBackup(base, player)).status, 503, "RELAY_PAUSED=1 refuses a backup sync");
    });
    await withWorker({}, (base) => keptRow(base, "the env pause does not delete the backup row"));
  } finally {
    await removeDir(dir);
  }
}

async function counter() {
  const bare = await startApi();
  try {
    assert.equal((await admin(bare.base, TOKEN)).status, 404, "the admin route stays hidden when ADMIN_TOKEN is unset");
  } finally {
    await bare.worker.dispose();
  }

  const { worker, base } = await startApi({ ADMIN_TOKEN: TOKEN });
  try {
    assert.equal((await admin(base, null)).status, 404, "a missing token is 404");
    assert.equal((await admin(base, "nope")).status, 404, "a wrong token is 404");
    assert.equal((await admin(base, "x".repeat(TOKEN.length))).status, 404, "a wrong token of the right length is 404");
    const player = await newPhone(base, "Count");
    const room = await bandOf(player, "Count band");
    const { peer } = await joinRoom(base, player, room);
    const message = JSON.stringify({ kind: "nope" });
    peer.send(message);
    assert.deepEqual(await peer.next("bad message"), { kind: "error", error: "bad-message" });
    const sync = await postBackup(base, player);
    assert.equal(sync.status, 200);
    assert.equal((await admin(base, TOKEN, { paused: true })).paused, true);
    assert.equal((await askUpgrade(base, player, room)).status, 503);
    peer.ws.close();
    const usage = await admin(base, TOKEN);
    assert.equal(usage.status, 200);
    assert.deepEqual(
      usage.days?.[0],
      { day: new Date().toISOString().slice(0, 10), connects: 1, messages: 1, backups: 1, bytes: sync.bytes + Buffer.byteLength(message), busy: 1 },
      "today's row counts the connect, the message, the backup, their bytes and the refusal",
    );
    assert.equal(usage.paused, true, "the admin read shows the pause flag");
  } finally {
    await worker.dispose();
  }
}

/** Runs the app's own room line in a page. Its timers run on a clock the case moves, and each socket it opens is counted. */
const BUSY_PAGE = (bundle: string, room: string) => `(async () => {
  let now = 0, nextId = 0;
  const timers = new Map();
  window.setTimeout = (run, ms = 0) => (timers.set(++nextId, { run, at: now + ms }), nextId);
  window.clearTimeout = (id) => timers.delete(id);
  window.forward = (ms) => {
    now += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= now && timers.delete(id)) timer.run();
  };
  window.asked = 0;
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    constructor(url) {
      super(url);
      window.asked += 1;
    }
  };
  const { roomLine, refusedWords } = await import(${JSON.stringify(bundle)});
  roomLine("ws://" + location.host + "/api/rooms/${room}").listen((message) => {
    if (message.kind === "room-refused") document.body.textContent = refusedWords(Number(message.code));
  });
})()`;

async function busyScreen() {
  const { worker, base } = await startApi({ ADMIN_TOKEN: TOKEN });
  let site: Awaited<ReturnType<typeof openSite>> | null = null;
  try {
    const player = await newPhone(base, "Busy screen");
    const room = await bandOf(player, "Busy band");
    assert.equal((await admin(base, TOKEN, { paused: true })).paused, true);
    const bundled = await build({ entryPoints: [pathJoin(root, "src/links/server-link.ts")], bundle: true, write: false, format: "esm", platform: "browser", logLevel: "silent" });
    const bundle = `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].contents).toString("base64")}`;
    site = await openSite(root, "api", () => base);
    const { origin, send, evaluate } = site;
    const [name, ...value] = player.cookie.split("=");
    await send("Network.setCookie", { name, value: value.join("="), url: origin });
    // Any page on the site's own origin will do. This one runs none of the app.
    await send("Page.navigate", { url: `${origin}/api/health` });
    const until = async (expression: string, label: string) => {
      const deadline = Date.now() + 15_000;
      while (!(await evaluate<boolean>(expression))) {
        assert.ok(Date.now() < deadline, `timed out waiting for ${label}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    await until(`location.origin === ${JSON.stringify(origin)} && document.readyState === "complete"`, "the page");
    await evaluate(BUSY_PAGE(bundle, room));
    await until(`document.body.textContent === "Server is busy, try again later"`, "the busy words");
    assert.equal(await evaluate("window.asked"), 1, "the paused room has been asked once");
    await evaluate("window.forward(29_000)");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await evaluate("window.asked"), 1, "the line does not retry before 30 seconds");
    await evaluate("window.forward(1_000)");
    await until("window.asked === 2", "the retry once 30 seconds have passed");
  } finally {
    await site?.close();
    await worker.dispose();
  }
}

const CASES: [string, () => Promise<void>][] = [
  ["capsFor defaults, default backup cap 429, health, Pages forwarding, Room answers, intro relay, ping relay with stamps, room isolation, bad messages, close", relayAndDefaults],
  ["per-account and global limits refuse busy", limits],
  ["paused refuses sockets and backup, keeps data", pause],
  ["daily counter; admin route needs token", counter],
  ["paused room shows busy words", busyScreen],
];

// `npm run check:api -- busy` runs only the cases whose title holds that text.
const only = process.argv[2] ?? "";
const picked = CASES.filter(([title]) => title.includes(only));
let failures = picked.length ? 0 : 1;
if (!picked.length) console.log(`FAIL no case title holds "${only}"`);
for (const [title, run] of picked) {
  try {
    await run();
    console.log(`ok   ${title}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${title}`);
    console.log(error);
  }
}
process.exit(failures ? 1 : 0);
