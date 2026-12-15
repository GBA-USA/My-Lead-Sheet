/**
 * Backup on hide: a change saved a moment before the player leaves still reaches the backup. Hiding the page
 * (visibilitychange to hidden) or pagehide sends what changed with fetch keepalive, so the request outlives the page.
 * Nothing changed sends nothing, two hides in a row send one request, an offline hide shows no error and the next
 * visible sync retries as before, and a change over 64 KB goes as a plain request, because browsers refuse a bigger
 * keepalive body. The network is a mock API in this script, which counts every /api/backup request that reaches it.
 */
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { openSite } from "./chrome.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const settle = (ms = 100) => new Promise((done) => setTimeout(done, ms));
const USER = "u-hide";
const ACCOUNT = { userId: USER, handle: "hide", displayName: "Hide Check", ways: [] };

interface Seen {
  keepalive: boolean;
  keys: string[];
  bytes: number;
}
const seen: Seen[] = [];
let lastAt = 0;
let rev = 0;
/** How long the mock waits before it answers a backup request: a slow network. */
let slowMs = 0;
/** Backup requests the mock has not answered yet. */
let unanswered = 0;
const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const path = new URL(request.url ?? "/", "http://mock").pathname;
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(js(body));
    };
    if (path === "/api/me") return reply(200, { account: ACCOUNT });
    if (path !== "/api/backup" || request.method !== "POST") return reply(404, { error: "not-found" });
    const text = Buffer.concat(chunks).toString("utf8");
    const body = JSON.parse(text) as { changes: { key: string; value: string | null }[] };
    seen.push({
      keepalive: request.headers["x-check-keepalive"] === "1",
      keys: body.changes.map((change) => change.key),
      bytes: Buffer.byteLength(text),
    });
    lastAt = Date.now();
    const rows = body.changes.map((change) => ({ key: change.key, value: change.value, rev: (rev += 1) }));
    unanswered += 1;
    setTimeout(() => {
      unanswered -= 1;
      lastAt = Date.now();
      reply(200, { rev, rows, counts: {} });
    }, slowMs);
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
const mockBase = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

let failures = 0;
const results: string[] = [];
async function test(name: string, run: () => Promise<string[]>) {
  let problems: string[];
  try {
    problems = await run();
  } catch (error) {
    problems = [error instanceof Error ? error.message : String(error)];
  }
  if (problems.length > 0) failures += 1;
  results.push(`${problems.length ? "FAIL" : "ok  "} ${name}${problems.length ? `: ${problems.join("; ")}` : ""}`);
  console.log(results.at(-1));
}

const site = await openSite(root, "check-backup-on-hide", () => mockBase);
try {
  await site.send("Page.enable");
  await site.send("Network.enable");
  await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  // Every fetch the page makes is tagged with its keepalive flag, so the mock API can tell, and noted in __sent.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__errors = []; window.__sent = [];
      addEventListener("error", (e) => __errors.push(String(e.message)));
      addEventListener("unhandledrejection", (e) => __errors.push(String(e.reason)));
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init = {}) => {
        const headers = new Headers(init.headers);
        headers.set("x-check-keepalive", init.keepalive ? "1" : "0");
        if (String(input).includes("/api/backup")) __sent.push({ keepalive: !!init.keepalive, bytes: String(init.body ?? "").length });
        return realFetch(input, { ...init, headers });
      };`,
  });
  const until = async (expression: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle()) if (await site.evaluate<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what}`);
  };
  /** Waits until every backup request is answered and none has reached the mock or been answered for 600 ms. */
  const quiet = async () => {
    for (const end = Date.now() + 10_000; Date.now() < end; await settle())
      if (unanswered === 0 && Date.now() - lastAt > 600 && (await site.evaluate<number>("__sent.length")) <= seen.length) return;
  };
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  await until(`!!document.querySelector(".shell-header")`, "the app");
  await site.evaluate(`(() => {
    localStorage.setItem("leadSheetsSignedIn", ${js(USER)});
    localStorage.setItem("leadSheetsBackupV2", JSON.stringify({ account: ${js(USER)}, pulled: 0, synced: {}, at: null }));
  })()`);
  await site.send("Page.reload");
  await until(`!!document.querySelector(".shell-header")`, "the app signed in");
  for (const end = Date.now() + 8000; Date.now() < end && seen.length === 0;) await settle();
  if (seen.length === 0) throw new Error("the first backup never reached the mock");
  // The app syncs more than once as it starts (launch, then the account's answer, then once more), so wait them all out.
  await settle(3000);
  await quiet();

  let n = 0;
  /** Saves a new value of one song's timing versions, as the song sheet does, and returns its key. */
  const save = async (name = "Take", size = 0) => {
    n += 1;
    const key = `leadSheetsScrollVersions.${100 + n}`;
    const value = js({ versions: [{ name: `${name} ${n}`, padding: "x".repeat(size), seconds: 150 }], selected: 0 });
    await site.evaluate(`localStorage.setItem(${js(key)}, ${js(value)})`);
    return key;
  };
  const hide = () =>
    site.evaluate(`(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    })()`);
  const show = () =>
    site.evaluate(`(() => {
      delete document.visibilityState;
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    })()`);
  const pagehide = () => site.evaluate(`dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }))`);
  const errors = () =>
    site.evaluate<string[]>(`[...__errors, ...[...document.querySelectorAll("[role=alert]")].map((el) => "alert: " + el.textContent)]`);
  /** The backup requests that reached the mock from `from` on, waiting up to `ms` for at least `least` of them. */
  const arrived = async (from: number, least = 1, ms = 1000) => {
    for (const end = Date.now() + ms; Date.now() < end && seen.length - from < least;) await settle(25);
    return seen.slice(from);
  };

  await test("save then hide: a song saved and hidden within 1 s goes out with keepalive", async () => {
    const before = seen.length;
    const key = await save();
    await settle(200);
    const hiddenAt = Date.now();
    await hide();
    const got = await arrived(before);
    const took = Date.now() - hiddenAt;
    await quiet();
    await show();
    await quiet();
    const problems: string[] = [];
    if (got.length !== 1) problems.push(`${got.length} backup requests within 1 s of hiding, want 1`);
    else if (!got[0].keepalive || !got[0].keys.includes(key))
      problems.push(`request keepalive=${got[0].keepalive} keys=${js(got[0].keys)}, want keepalive with ${key}`);
    else if (took > 1000) problems.push(`took ${took} ms`);
    return problems;
  });

  await test("pagehide: pagehide alone, page still visible, sends the change with keepalive", async () => {
    const before = seen.length;
    const key = await save();
    await settle(200);
    await pagehide();
    const got = await arrived(before);
    await quiet();
    return got.length === 1 && got[0].keepalive && got[0].keys.includes(key) ? [] : [`got ${js(got)}, want one keepalive request with ${key}`];
  });

  await test("two hides: hidden then pagehide sends one request, and two more hides with nothing changed send none", async () => {
    const before = seen.length;
    const triedBefore = await site.evaluate<number>("__sent.length");
    const key = await save();
    await settle(200);
    await hide();
    await pagehide();
    await arrived(before, 2, 1500);
    await quiet();
    const first = seen.slice(before);
    const mid = seen.length;
    await pagehide();
    await hide();
    await settle(1500);
    const again = seen.slice(mid);
    const tried = (await site.evaluate<number>("__sent.length")) - triedBefore;
    const reached = seen.length - before;
    await show();
    await quiet();
    const problems: string[] = [];
    if (first.length !== 1 || !first[0].keepalive || !first[0].keys.includes(key))
      problems.push(`a change then two hides sent ${js(first)}, want one keepalive request with ${key}`);
    if (again.length !== 0) problems.push(`two hides with nothing changed sent ${again.length} requests, want 0`);
    if (tried !== reached) problems.push(`page tried ${tried} backup sends, mock saw ${reached}`);
    return problems;
  });

  await test("offline: an offline hide tries keepalive, shows no error, and the next visible sync retries as today", async () => {
    const errorsBefore = await errors();
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const before = seen.length;
    const triedBefore = await site.evaluate<number>("__sent.length");
    const key = await save();
    await settle(200);
    await hide();
    await settle(1000);
    const tries = await site.evaluate<{ keepalive: boolean }[]>(`__sent.slice(${triedBefore})`);
    const reachedOffline = seen.length - before;
    const errorsHidden = await errors();
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const back = seen.length;
    await show();
    const retry = await arrived(back, 1, 3000);
    await quiet();
    const errorsAfter = await errors();
    const problems: string[] = [];
    if (tries.length !== 1 || !tries[0].keepalive) problems.push(`offline hide tried ${js(tries)}, want one keepalive send`);
    if (reachedOffline !== 0) problems.push(`${reachedOffline} requests reached the server while offline`);
    if (errorsHidden.length !== errorsBefore.length || errorsAfter.length !== errorsBefore.length)
      problems.push(`errors shown: ${js(errorsAfter.slice(errorsBefore.length))}`);
    if (retry.length < 1 || retry[0].keepalive || !retry[0].keys.includes(key))
      problems.push(`visible again sent ${js(retry)}, want a plain request with ${key}`);
    return problems;
  });

  await test("over 64 KB: a 70 KB change on hide goes as today's plain request, no throw", async () => {
    const before = seen.length;
    const errorsBefore = await errors();
    const key = await save("Long", 70_000);
    await settle(200);
    await hide();
    const got = await arrived(before);
    await quiet();
    await show();
    await quiet();
    const errorsAfter = await errors();
    const problems: string[] = [];
    if (got.length !== 1 || got[0].keepalive || !got[0].keys.includes(key) || got[0].bytes <= 64 * 1024)
      problems.push(`got ${js(got.map(({ keys, ...rest }) => ({ ...rest, keys: keys.length })))}, want one plain request over 64 KB with ${key}`);
    if (errorsAfter.length !== errorsBefore.length) problems.push(`errors: ${js(errorsAfter.slice(errorsBefore.length))}`);
    return problems;
  });

  await test("visible: coming back to the page still syncs as today, without keepalive", async () => {
    const before = seen.length;
    const key = await save();
    await show();
    const got = await arrived(before);
    await quiet();
    return got.length === 1 && !got[0].keepalive && got[0].keys.includes(key) ? [] : [`got ${js(got)}, want one plain request with ${key}`];
  });

  await test("slow network: a song saved while a slow sync is on its way, then hidden, still goes out with keepalive", async () => {
    slowMs = 2500;
    const before = seen.length;
    await show();
    await arrived(before);
    await settle(300);
    const key = await save();
    await settle(200);
    await hide();
    const got = await arrived(before, 2, slowMs + 2000);
    slowMs = 0;
    await quiet();
    await show();
    await quiet();
    const carrying = got.filter((request) => request.keys.includes(key));
    return carrying.length === 1 && carrying[0].keepalive
      ? []
      : [`${got.length} requests since the slow sync began, ${js(carrying.map(({ keepalive }) => ({ keepalive })))} carried ${key}, want one keepalive request with it`];
  });

  await test("leave: a change saved just before navigating away reaches the server after the page is gone", async () => {
    const before = seen.length;
    const key = await save();
    await settle(200);
    await site.send("Page.navigate", { url: `${site.origin}/left-the-app` });
    const got = await arrived(before, 1, 3000);
    return got.length === 1 && got[0].keepalive && got[0].keys.includes(key) ? [] : [`got ${js(got)}, want one keepalive request with ${key}`];
  });
} finally {
  await site.close();
  server.close();
}

console.log(failures ? `check:backup-on-hide: ${failures} of ${results.length} failed` : `check:backup-on-hide passed: ${results.length} cases`);
process.exit(failures ? 1 : 0);
