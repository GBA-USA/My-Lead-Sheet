import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join as pathJoin } from "node:path";
import { createRequire } from "node:module";
import { ACCOUNT_CONNECTS, ACCOUNT_BACKUPS, BUSY_RETRY_SECONDS, decide, GLOBAL_BACKUPS, GLOBAL_CONNECTS, MINUTE_MS, minuteBucket, oldestKeptDay } from "../worker/usage-limits.ts";
import { Phone, TEST_ORIGIN, startApi } from "./api-session.ts";

const TOKEN = "usage-check-token";
const BUSY_WORDS = "Server is busy, try again later";
const only = process.argv[2] ?? "";
const want = (title: string) => only === "" || title.includes(only) || only.includes(title);

let failures = 0;

function report(title: string, error?: unknown) {
  if (error) {
    failures += 1;
    console.log(`FAIL ${title}`);
    console.log(error instanceof Error ? error.stack ?? error.message : error);
    return;
  }
  console.log(`ok  ${title}`);
}

type BoxMessage = { kind: string; [key: string]: unknown };

class Mailbox {
  readonly ws: WebSocket;
  private readonly inbox: BoxMessage[] = [];
  private waiting: ((message: BoxMessage) => void) | null = null;

  constructor(base: string, cookie: string, room: string) {
    this.ws = new WebSocket(new URL(`/api/rooms/${room}`, base).href.replace(/^http/, "ws"), {
      headers: { cookie, origin: TEST_ORIGIN },
    } as unknown as string[]);
    this.ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      const message = JSON.parse(event.data) as BoxMessage;
      if (this.waiting) {
        const waiting = this.waiting;
        this.waiting = null;
        waiting(message);
      } else this.inbox.push(message);
    });
  }

  next(label: string): Promise<BoxMessage> {
    const queued = this.inbox.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${label}`)), 8000);
      this.waiting = (message) => {
        clearTimeout(timer);
        resolve(message);
      };
    });
  }

  send(message: unknown) {
    this.ws.send(JSON.stringify(message));
  }
}

async function join(base: string, cookie: string, room: string) {
  const box = new Mailbox(base, cookie, room);
  const hello = await box.next(`hello in ${room}`);
  assert.equal(hello.kind, "hello", "a socket is greeted");
  return { box, id: String(hello.you) };
}

function openAndClose(base: string, cookie: string, room: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(new URL(`/api/rooms/${room}`, base).href.replace(/^http/, "ws"), {
      headers: { cookie, origin: TEST_ORIGIN },
    } as unknown as string[]);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("timed out opening a socket"));
    }, 15000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      ws.close();
      resolve();
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("socket failed before the cap"));
    });
  });
}

async function fill(base: string, cookie: string, room: string, count: number) {
  let left = count;
  while (left > 0) {
    const batch = Math.min(40, left);
    await Promise.all(Array.from({ length: batch }, () => openAndClose(base, cookie, room)));
    left -= batch;
  }
}

function askUpgrade(base: string, cookie: string, room: string): Promise<{ status: number; body: { error?: string }; retryAfter: number; cache: string }> {
  const key = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const url = new URL(`/api/rooms/${room}`, base);
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: url.hostname,
      port: url.port,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers: {
        cookie,
        origin: TEST_ORIGIN,
        Upgrade: "websocket",
        Connection: "Upgrade",
        "Sec-WebSocket-Key": key,
        "Sec-WebSocket-Version": "13",
        Host: url.host,
      },
    });
    req.on("upgrade", (response, socket) => {
      resolve({ status: response.statusCode ?? 0, body: {}, retryAfter: Number(response.headers["retry-after"] ?? 0), cache: String(response.headers["cache-control"] ?? "") });
      socket.destroy();
    });
    req.on("response", (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk as Buffer));
      response.on("end", () => {
        let body: { error?: string } = {};
        try {
          body = JSON.parse(Buffer.concat(chunks).toString()) as { error?: string };
        } catch {
          body = {};
        }
        resolve({ status: response.statusCode ?? 0, body, retryAfter: Number(response.headers["retry-after"] ?? 0), cache: String(response.headers["cache-control"] ?? "") });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

async function postBackup(base: string, cookie: string, body: object) {
  const payload = JSON.stringify(body);
  const response = await fetch(new URL("/api/backup", base), {
    method: "POST",
    headers: { "content-type": "application/json", origin: TEST_ORIGIN, cookie },
    body: payload,
  });
  const text = await response.text();
  return {
    status: response.status,
    bytes: Buffer.byteLength(payload),
    retryAfter: Number(response.headers.get("retry-after")),
    cache: response.headers.get("cache-control") ?? "",
    body: JSON.parse(text) as { error?: string; rows?: { key: string; value: string | null }[] },
  };
}

async function admin(base: string, token: string | null, method: string, body?: object) {
  const response = await fetch(new URL("/api/admin/usage", base), {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let parsed: { error?: string; paused?: boolean; days?: { day: string; connects: number; messages: number; backups: number; bytes: number; busy: number }[] } | null = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

function pureCaps() {
  const now = minuteBucket(Date.now()) * MINUTE_MS + 30_000;
  assert.deepEqual(decide("connect", { account: ACCOUNT_CONNECTS - 1, global: GLOBAL_CONNECTS - 1 }, now), { admit: true });
  const accountFull = decide("connect", { account: ACCOUNT_CONNECTS, global: 0 }, now);
  assert.equal(accountFull.admit, false);
  if (!accountFull.admit) assert.equal(accountFull.retryAfter, 30);
  const globalFull = decide("connect", { account: 0, global: GLOBAL_CONNECTS }, now);
  assert.equal(globalFull.admit, false);
  assert.equal(decide("backup", { account: ACCOUNT_BACKUPS, global: 0 }, now).admit, false);
  assert.equal(decide("backup", { account: 0, global: GLOBAL_BACKUPS }, now).admit, false);
  assert.equal(oldestKeptDay(Date.UTC(2026, 11, 7)), "2026-11-07");
  assert.equal(BUSY_RETRY_SECONDS, 30);
}

async function freshMinute(roomMs = 20_000) {
  const into = Date.now() % MINUTE_MS;
  if (MINUTE_MS - into < roomMs) await new Promise((resolve) => setTimeout(resolve, MINUTE_MS - into + 50));
  return minuteBucket(Date.now());
}

async function limits() {
  pureCaps();
  const started = await freshMinute(45_000);
  const { worker, base } = await startApi({ ADMIN_TOKEN: TOKEN });
  const sockets: WebSocket[] = [];
  try {
    const player = new Phone(base);
    assert.equal((await player.createAccount("Cap")).status, 200);
    const first = await join(base, player.cookie, "band-a");
    const second = await join(base, player.cookie, "band-a");
    sockets.push(first.box.ws, second.box.ws);
    await fill(base, player.cookie, "band-a", ACCOUNT_CONNECTS - 2);
    const over = await askUpgrade(base, player.cookie, "band-a");
    assert.equal(over.status, 429, "the connect past the account cap is 429");
    assert.equal(over.body.error, "busy");
    assert.equal(over.cache, "no-store");
    assert.ok(over.retryAfter >= 1, "a busy connect tells the phone when to retry");
    const roomGet = await fetch(new URL("/api/rooms/band-a", base), { headers: { cookie: player.cookie } });
    assert.equal(roomGet.status, 429, "a room GET at the cap is busy and does not open a socket");
    assert.equal(((await roomGet.json()) as { error?: string }).error, "busy");
    assert.equal(roomGet.headers.get("cache-control"), "no-store");
    const capped = await admin(base, TOKEN, "GET");
    assert.equal(capped.body?.days?.[0]?.connects, ACCOUNT_CONNECTS, "the refused upgrade and the room GET do not consume a connect");
    assert.equal(capped.body?.days?.[0]?.busy, 2, "the refused upgrade and the room GET each count as busy");
    const offer = { sdp: "v=0 offer" };
    second.box.send({ kind: "intro", to: first.id, body: offer });
    const got = await first.box.next("intro after the cap");
    assert.equal(got.kind, "intro");
    assert.deepEqual(got.body, offer, "an open socket still relays after the cap");

    for (let i = 0; i < ACCOUNT_BACKUPS; i++) {
      const sync = await postBackup(base, player.cookie, { since: 0, changes: [] });
      assert.equal(sync.status, 200, `backup ${i + 1} is admitted`);
    }
    const backupOver = await postBackup(base, player.cookie, { since: 0, changes: [] });
    assert.equal(backupOver.status, 429, "the backup past the account cap is 429");
    assert.equal(backupOver.body.error, "busy");
    assert.equal(backupOver.cache, "no-store");
    assert.ok(backupOver.retryAfter >= 1);
    const notPost = await fetch(new URL("/api/backup", base), { headers: { cookie: player.cookie } });
    assert.equal(notPost.status, 404, "a non-POST backup is the room's 404 and is not capped");

    for (let i = 0; i < 9; i++) {
      const phone = new Phone(base);
      assert.equal((await phone.createAccount(`Cap ${i}`)).status, 200);
      await fill(base, phone.cookie, "band-a", ACCOUNT_CONNECTS);
      for (let sync = 0; sync < ACCOUNT_BACKUPS; sync++) {
        const reply = await postBackup(base, phone.cookie, { since: 0, changes: [] });
        assert.equal(reply.status, 200, "a later account's backup is admitted until the global cap");
      }
    }
    assert.equal(minuteBucket(Date.now()), started, "the global cap was measured inside one minute");
    const globalConnect = new Phone(base);
    assert.equal((await globalConnect.createAccount("Global connect")).status, 200);
    const connectBusy = await askUpgrade(base, globalConnect.cookie, "band-a");
    assert.equal(connectBusy.status, 429, "a new account is refused once the global connect cap is full");
    assert.equal(connectBusy.body.error, "busy");
    const globalBackup = new Phone(base);
    assert.equal((await globalBackup.createAccount("Global backup")).status, 200);
    const backupBusy = await postBackup(base, globalBackup.cookie, { since: 0, changes: [] });
    assert.equal(backupBusy.status, 429, "a new account is refused once the global backup cap is full");
    assert.equal(backupBusy.body.error, "busy");
  } finally {
    for (const socket of sockets) socket.close();
    await worker.dispose();
  }
}

const SAVED = { since: 0, changes: [{ key: "leadSheetsTextScale", kind: "settings", value: "1", base: 0 }] };

async function pause() {
  const dir = mkdtempSync(pathJoin(tmpdir(), "mls-usage-"));
  const first = await startApi({ ADMIN_TOKEN: TOKEN }, dir);
  const player = new Phone(first.base);
  const sockets: WebSocket[] = [];
  try {
    assert.equal((await player.createAccount("Pause")).status, 200);
    const a = await join(first.base, player.cookie, "band-a");
    const b = await join(first.base, player.cookie, "band-a");
    sockets.push(a.box.ws, b.box.ws);
    const saved = await postBackup(first.base, player.cookie, SAVED);
    assert.equal(saved.status, 200, "a row is stored before the pause");
    const paused = await admin(first.base, TOKEN, "POST", { paused: true });
    assert.equal(paused.status, 200);
    assert.equal(paused.body?.paused, true);
    const socket = await askUpgrade(first.base, player.cookie, "band-a");
    assert.equal(socket.status, 503, "a paused room refuses a new socket");
    assert.equal(socket.body.error, "busy");
    assert.equal(socket.retryAfter, BUSY_RETRY_SECONDS);
    assert.equal(socket.cache, "no-store");
    const signedOut = await askUpgrade(first.base, "", "band-a");
    assert.equal(signedOut.status, 401, "a paused relay still answers a signed-out socket with 401");
    const sync = await postBackup(first.base, player.cookie, { since: 0, changes: [] });
    assert.equal(sync.status, 503, "a paused room refuses a backup sync");
    assert.equal(sync.body.error, "busy");
    assert.equal(sync.retryAfter, BUSY_RETRY_SECONDS);
    const signIn = await player.call("/api/auth/passkey/sign-in/options", {});
    assert.equal(signIn.status, 200, "sign-in still answers while the relay is paused");
    b.box.send({ kind: "intro", to: a.id, body: { sdp: "still-open" } });
    const got = await a.box.next("intro while paused");
    assert.deepEqual(got.body, { sdp: "still-open" }, "an open socket still relays while paused");
    assert.equal((await admin(first.base, TOKEN, "POST", { paused: false })).body?.paused, false);
    const again = await postBackup(first.base, player.cookie, { since: 0, changes: [] });
    assert.equal(again.status, 200);
    assert.equal(again.body.rows?.find((row) => row.key === "leadSheetsTextScale")?.value, "1", "pausing does not delete the backup row");
  } finally {
    for (const socket of sockets) socket.close();
    await first.worker.dispose();
  }

  const held = await startApi({ ADMIN_TOKEN: TOKEN, RELAY_PAUSED: "1" }, dir);
  try {
    const socket = await askUpgrade(held.base, player.cookie, "band-a");
    assert.equal(socket.status, 503, "RELAY_PAUSED=1 refuses a new socket");
    const sync = await postBackup(held.base, player.cookie, { since: 0, changes: [] });
    assert.equal(sync.status, 503, "RELAY_PAUSED=1 refuses a backup sync");
  } finally {
    await held.worker.dispose();
  }

  const back = await startApi({ ADMIN_TOKEN: TOKEN }, dir);
  try {
    const again = await postBackup(back.base, player.cookie, { since: 0, changes: [] });
    assert.equal(again.status, 200);
    assert.equal(again.body.rows?.find((row) => row.key === "leadSheetsTextScale")?.value, "1", "the env pause does not delete the backup row");
  } finally {
    await back.worker.dispose();
  }
}

async function counter() {
  const bare = await startApi();
  try {
    const hidden = await admin(bare.base, TOKEN, "GET");
    assert.equal(hidden.status, 404, "the admin route stays hidden when ADMIN_TOKEN is unset");
  } finally {
    await bare.worker.dispose();
  }

  const { worker, base } = await startApi({ ADMIN_TOKEN: TOKEN });
  try {
    assert.equal((await admin(base, null, "GET")).status, 404, "a missing token is 404");
    assert.equal((await admin(base, "nope", "GET")).status, 404, "a wrong token is 404");
    const player = new Phone(base);
    assert.equal((await player.createAccount("Count")).status, 200);
    const joined = await join(base, player.cookie, "band-a");
    const message = JSON.stringify({ kind: "nope" });
    joined.box.send(JSON.parse(message));
    assert.deepEqual(await joined.box.next("bad message"), { kind: "error", error: "bad-message" });
    const sync = await postBackup(base, player.cookie, { since: 0, changes: [] });
    assert.equal(sync.status, 200);
    assert.equal((await admin(base, TOKEN, "POST", { paused: true })).body?.paused, true);
    const refused = await askUpgrade(base, player.cookie, "band-a");
    assert.equal(refused.status, 503);
    joined.box.ws.close();
    const usage = await admin(base, TOKEN, "GET");
    assert.equal(usage.status, 200);
    assert.equal(usage.body?.days?.length, 1, "the counter lists only the day that has traffic");
    const day = usage.body?.days?.[0];
    assert.ok(day, "the counter has today's row");
    assert.equal(day?.day, new Date().toISOString().slice(0, 10));
    assert.equal(day?.connects, 1);
    assert.equal(day?.messages, 1);
    assert.equal(day?.backups, 1);
    assert.equal(day?.busy, 1);
    assert.equal(day?.bytes, sync.bytes + new TextEncoder().encode(message).byteLength);
    assert.equal(usage.body?.paused, true, "the admin read shows the pause flag");
  } finally {
    await worker.dispose();
  }
}

function bundleRoomLine(): string {
  const require = createRequire(pathJoin(process.cwd(), "package.json"));
  const esbuild = require("esbuild") as typeof import("esbuild");
  const result = esbuild.buildSync({
    entryPoints: ["src/links/server-link.ts"],
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
    absWorkingDir: process.cwd(),
  });
  return result.outputFiles[0].text;
}

function startProxy(apiBase: string, html: string, script: string) {
  const upgrades = { n: 0 };
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (path === "/busy.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(html);
      return;
    }
    if (path === "/room-line.js") {
      response.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
      response.end(script);
      return;
    }
    forward(request, response, apiBase).catch(() => {
      response.writeHead(502);
      response.end();
    });
  });
  server.on("upgrade", (request, socket, head) => {
    upgrades.n += 1;
    const target = new URL(apiBase);
    const upstream = connect(Number(target.port), target.hostname, () => {
      const lines = [`${request.method} ${request.url} HTTP/1.1`];
      for (let i = 0; i < request.rawHeaders.length; i += 2) {
        const name = request.rawHeaders[i];
        const value = name.toLowerCase() === "host" ? target.host : request.rawHeaders[i + 1];
        lines.push(`${name}: ${value}`);
      }
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("error", () => upstream.destroy());
  });
  return new Promise<{ origin: string; upgrades: { n: number }; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve({
        origin: `http://127.0.0.1:${port}`,
        upgrades,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

async function forward(request: IncomingMessage, response: ServerResponse, apiBase: string) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const headers = Object.fromEntries(Object.entries(request.headers).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[0] !== "host"));
  const reply = await fetch(new URL(request.url ?? "/", apiBase), {
    method: request.method,
    headers,
    body: chunks.length && request.method !== "GET" && request.method !== "HEAD" ? Buffer.concat(chunks) : undefined,
    redirect: "manual",
  });
  const out: Record<string, string | string[] | number> = { "content-type": reply.headers.get("content-type") ?? "application/json" };
  const cookies = reply.headers.getSetCookie();
  if (cookies.length) out["set-cookie"] = cookies;
  const retry = reply.headers.get("retry-after");
  if (retry) out["retry-after"] = retry;
  response.writeHead(reply.status, out);
  response.end(Buffer.from(await reply.arrayBuffer()));
}

async function busyScreen() {
  const { worker, base } = await startApi({ ADMIN_TOKEN: TOKEN });
  let proxy: Awaited<ReturnType<typeof startProxy>> | null = null;
  let browser: { close: () => Promise<void> } | null = null;
  try {
    const player = new Phone(base);
    assert.equal((await player.createAccount("Busy screen")).status, 200);
    assert.equal((await admin(base, TOKEN, "POST", { paused: true })).body?.paused, true);
    const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;font:24px/1.3 system-ui,sans-serif"><p id="line" style="padding:24px"></p><script type="module">
      import { roomLine, refusedWords } from "/room-line.js";
      const line = roomLine("ws://" + location.host + "/api/rooms/band-a");
      line.listen((message) => { if (message.kind === "room-refused") document.getElementById("line").textContent = refusedWords(Number(message.code)); });
    </script></body></html>`;
    proxy = await startProxy(base, html, bundleRoomLine());
    const require = createRequire("/tmp/pw/node_modules/playwright-core/package.json");
    const { chromium } = require("playwright-core") as typeof import("playwright-core");
    browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await context.addCookies([{ name: player.cookie.split("=")[0], value: player.cookie.split("=").slice(1).join("="), url: proxy.origin }]);
    const page = await context.newPage();
    await page.clock.install();
    await page.goto(`${proxy.origin}/busy.html`);
    await page.waitForFunction((words) => document.querySelector("#line")?.textContent === words, BUSY_WORDS);
    mkdirSync("artifacts", { recursive: true });
    mkdirSync("/opt/cursor/artifacts", { recursive: true });
    await page.screenshot({ path: "/opt/cursor/artifacts/busy-390.png" });
    writeFileSync("artifacts/busy-390.png", readFileSync("/opt/cursor/artifacts/busy-390.png"));
    assert.equal(proxy.upgrades.n, 1, "the paused room has been asked once");
    await page.clock.fastForward(29_000);
    await page.waitForTimeout(300);
    assert.equal(proxy.upgrades.n, 1, "the line does not retry before 30 seconds");
    await page.clock.fastForward(1_000);
    await page.waitForTimeout(1000);
    assert.equal(proxy.upgrades.n, 2, "the line retries once 30 seconds have passed");
  } finally {
    await browser?.close();
    await proxy?.close();
    await worker.dispose();
  }
}

const cases: [string, () => Promise<void>][] = [
  ["per-account and global limits refuse busy", limits],
  ["paused refuses sockets and backup, keeps data", pause],
  ["daily counter; admin route needs token", counter],
  ["paused room shows busy words", busyScreen],
];

for (const [title, run] of cases) {
  if (!want(title)) continue;
  try {
    await run();
    report(title);
  } catch (error) {
    report(title, error);
  }
}

if (failures > 0) process.exit(1);
