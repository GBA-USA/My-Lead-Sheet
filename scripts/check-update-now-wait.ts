/**
 * check:update-now-wait — `reloadOntoPublished` in src/app-build.ts, the wait behind every Update now and the leader's
 * Reload, against a fake build.json, a fake service worker registration and a fake clock, so the 120 s wait for a new
 * worker runs out in no time. check:update-now drives the same code on two real builds in a real browser.
 *
 * Cases W1 to W12 print `ok   <name>` or `FAIL <name>: <reason>`; the check exits 1 on any FAIL.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

type Outcome = "offline" | "current" | "stopped" | "reloading";
const root = fileURLToPath(new URL("..", import.meta.url));
const THIS_PAGE = "this-page-version";
const PUBLISHED = "published-version";
const BASE = "http://localhost/app/";
/** How long Update now waits for the new service worker, read from the app so the check follows it. */
const NEW_WORKER_WAIT_MS = Number(/const NEW_WORKER_WAIT_MS = ([\d_]+);/.exec(readFileSync(join(root, "src", "app-build.ts"), "utf8"))?.[1].replaceAll("_", ""));
assert.ok(NEW_WORKER_WAIT_MS > 0, "src/app-build.ts still names NEW_WORKER_WAIT_MS");

const code = (
  await build({
    entryPoints: [join(root, "src", "app-build.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    define: { __BUILD_ID__: JSON.stringify(THIS_PAGE) },
    logLevel: "silent",
  })
).outputFiles[0].text;
const { reloadOntoPublished } = (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)) as typeof import("../src/app-build.ts");

// ---- The fakes: a clock, a service worker and its registration, build.json, and the page's reload ------------------

// The first Response a process reads starts its body machinery: paid here, not by W1.
await Response.json({}).json();

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
/** Lets every promise the code is waiting on run: a few turns of the event loop, since reading a Response takes more than one. */
const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((done) => setImmediate(done));
};

/** A clock that moves only when `tick` moves it; it runs every timer that falls due on the way, in order. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  globalThis.setTimeout = ((run: () => void, ms = 0) => {
    timers.set(next, { at: now + ms, run });
    return next++;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = ((id: number) => void timers.delete(id)) as typeof clearTimeout;
  return {
    async tick(ms: number) {
      await settle();
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].run();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

type State = "installing" | "installed" | "activating" | "activated" | "redundant";
class FakeWorker {
  state: State;
  private listeners: (() => void)[] = [];
  constructor(state: State) {
    this.state = state;
  }
  addEventListener(_type: "statechange", listener: () => void) {
    this.listeners.push(listener);
  }
  become(state: State) {
    this.state = state;
    for (const listener of this.listeners.splice(0)) listener();
  }
}

/** A registration whose active worker holds this page's version. `update` either fails or starts a new worker installing. */
class FakeRegistration {
  active: FakeWorker | null = new FakeWorker("activated");
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  updates = 0;
  private readonly onUpdate: "finds a new worker" | "finds nothing new" | "fails";
  constructor(onUpdate: FakeRegistration["onUpdate"]) {
    this.onUpdate = onUpdate;
  }
  async update() {
    this.updates += 1;
    if (this.onUpdate === "fails") throw new TypeError("Failed to update a ServiceWorker: network error");
    if (this.onUpdate === "finds a new worker") this.installing = new FakeWorker("installing");
  }
  /** The new worker fetched every file: installed, then in charge, as sw.js's skipWaiting and claim make it. */
  async takeCharge() {
    const incoming = this.installing!;
    this.installing = null;
    this.waiting = incoming;
    incoming.become("installed");
    await settle();
    this.waiting = null;
    this.active = incoming;
    incoming.become("activating");
    await settle();
    incoming.become("activated");
    await settle();
  }
  /** A file the new worker precaches did not come, so it never installs. */
  async failInstall() {
    const incoming = this.installing!;
    this.installing = null;
    incoming.become("redundant");
    await settle();
  }
}

type BuildJson = { id: unknown } | 404 | "no network" | "on its way";
/** One page: what build.json answers, the service worker it has (or none), and every fetch and reload it makes. */
function page(buildJson: BuildJson, registration: FakeRegistration | null) {
  const fetches: { url: string; cache: string | undefined }[] = [];
  let release: (() => void) | null = null;
  const seen = { fetches, reloads: 0, answerBuildJson: () => release?.() };
  const fetch = async (url: URL, init?: RequestInit) => {
    fetches.push({ url: String(url), cache: init?.cache });
    if (buildJson === "no network") throw new TypeError("Failed to fetch");
    if (buildJson === "on its way") await new Promise<void>((done) => (release = done));
    if (buildJson === 404) return new Response("", { status: 404 });
    return Response.json(buildJson === "on its way" ? { id: PUBLISHED } : buildJson);
  };
  const serviceWorker = registration ? { getRegistration: async () => registration } : undefined;
  for (const [name, value] of Object.entries({
    fetch,
    document: { baseURI: BASE },
    navigator: { serviceWorker },
    location: { reload: () => void (seen.reloads += 1) },
  }))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return seen;
}

/** Starts the reload and reads its outcome as it lands, "pending" until then. */
function start(stop = new AbortController()) {
  const run = { outcome: "pending" as Outcome | "pending", stop };
  void reloadOntoPublished(stop.signal).then((outcome) => (run.outcome = outcome));
  return run;
}

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  const t0 = performance.now();
  try {
    await run();
    console.log(`ok   ${name} (${(performance.now() - t0).toFixed(1)} ms)`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
}

// ---- The cases ------------------------------------------------------------------------------------------------------

await check("W1 build.json names this page's version: current, and no update is asked", async () => {
  const registration = new FakeRegistration("finds a new worker");
  const seen = page({ id: THIS_PAGE }, registration);
  const run = start();
  await settle();
  assert.equal(run.outcome, "current");
  assert.deepEqual(seen.fetches, [{ url: `${BASE}build.json`, cache: "no-store" }], "build.json is asked beside the page, past every cache");
  assert.equal(registration.updates, 0, "the service worker is not asked to update");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await check("W2 no network for build.json: offline", async () => {
  const seen = page("no network", new FakeRegistration("finds a new worker"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await check("W3 build.json answers 404: offline", async () => {
  const seen = page(404, new FakeRegistration("finds a new worker"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await check("W4 build.json names an id longer than 64 characters: offline", async () => {
  const seen = page({ id: "x".repeat(65) }, new FakeRegistration("finds a new worker"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await check("W5 a page with no service worker: reloads at once", async () => {
  const seen = page({ id: PUBLISHED }, null);
  const run = start();
  await settle();
  assert.equal(run.outcome, "reloading");
  assert.equal(seen.reloads, 1, "the page reloads once");
});

await check("W6 the service worker's update check fails: offline", async () => {
  const seen = page({ id: PUBLISHED }, new FakeRegistration("fails"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await check("W7 the new worker takes charge within the wait: reloads once, only then", async () => {
  const clock = fakeClock();
  const registration = new FakeRegistration("finds a new worker");
  const seen = page({ id: PUBLISHED }, registration);
  const run = start();
  await clock.tick(NEW_WORKER_WAIT_MS - 1);
  assert.deepEqual([run.outcome, seen.reloads], ["pending", 0], "no reload while the new worker installs: the old one would answer it");
  await registration.takeCharge();
  assert.equal(run.outcome, "reloading");
  assert.equal(seen.reloads, 1, "the page reloads once");
});

await check(`W8 the new worker still installs when the ${NEW_WORKER_WAIT_MS / 1000} s wait runs out: offline then, not before, and no reload later`, async () => {
  const clock = fakeClock();
  const registration = new FakeRegistration("finds a new worker");
  const seen = page({ id: PUBLISHED }, registration);
  const run = start();
  await clock.tick(NEW_WORKER_WAIT_MS - 1);
  assert.equal(run.outcome, "pending", `still waiting 1 ms before ${NEW_WORKER_WAIT_MS} ms`);
  await clock.tick(1);
  assert.equal(run.outcome, "offline", `given up at ${NEW_WORKER_WAIT_MS} ms`);
  await registration.takeCharge();
  await clock.tick(NEW_WORKER_WAIT_MS);
  assert.equal(seen.reloads, 0, "the new worker taking charge after the wait gave up reloads nothing");
});

await check("W9 the new worker fails to install: offline at once", async () => {
  const clock = fakeClock();
  const registration = new FakeRegistration("finds a new worker");
  const seen = page({ id: PUBLISHED }, registration);
  const run = start();
  await clock.tick(1000);
  await registration.failInstall();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload onto the old worker");
});

await check("W10 Not now while the new worker installs: stopped, and no reload once it takes charge", async () => {
  const clock = fakeClock();
  const registration = new FakeRegistration("finds a new worker");
  const seen = page({ id: PUBLISHED }, registration);
  const run = start();
  await clock.tick(1000);
  run.stop.abort();
  await settle();
  assert.equal(run.outcome, "stopped");
  await registration.takeCharge();
  await clock.tick(NEW_WORKER_WAIT_MS);
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await check("W11 Not now while build.json is on its way: stopped, and no reload once it answers", async () => {
  const clock = fakeClock();
  const registration = new FakeRegistration("finds a new worker");
  const seen = page("on its way", registration);
  const run = start();
  await settle();
  run.stop.abort();
  seen.answerBuildJson();
  await settle();
  await registration.takeCharge();
  await clock.tick(NEW_WORKER_WAIT_MS);
  assert.equal(run.outcome, "stopped");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await check("W12 the update check finds no newer worker: reloads, since the active worker is the newest", async () => {
  const seen = page({ id: PUBLISHED }, new FakeRegistration("finds nothing new"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "reloading");
  assert.equal(seen.reloads, 1, "the page reloads once");
});

process.exit(failed ? 1 : 0);
