/**
 * check:update-now-model — the two models behind Update now, without a browser. This file replaces check:update-now-rule
 * and check:update-now-wait (docs/check-trim-ledger.md maps each old assert to its line here).
 *
 * U14 (was check:update-now-rule, moved there unchanged from check:update-now): the version rule in
 * src/gig-check-in-model.ts on its own: 500 seeded rosters against an oracle written from the brief, the rule's edges
 * one by one, and the roster rule beside it. check:update-now shows the same rule on the leader's screen.
 *
 * W1 to W12 (was check:update-now-wait): `reloadOntoPublished` in src/app-build.ts, the wait behind every Update now and
 * the leader's Reload, against a fake build.json, a fake service worker registration and a fake clock, so the 120 s
 * wait for a new worker runs out in no time. check:update-now drives the same code on two real builds in a real
 * browser. U14 runs first: W1 to W12 replace fetch, document, navigator, location and the timers.
 *
 * Prints `ok   [part] <name>` or `FAIL [part] <name>: <reason>`; the check exits 1 on any FAIL.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

let failed = 0;
async function check(tag: string, name: string, run: () => Promise<void>) {
  const t0 = performance.now();
  try {
    await run();
    console.log(`ok   [${tag}] ${name} (${(performance.now() - t0).toFixed(1)} ms)`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL [${tag}] ${name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
}

// ==== U14, the version rule (was check:update-now-rule) ==============================================================

const MODEL = join(root, "src", "gig-check-in-model.ts");
const js = (value: unknown) => JSON.stringify(value);

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Stand = "current" | "needs-update" | "cannot-be-reached";
type VersionModel = {
  versionOf: (published: string, builds: readonly (string | null)[]) => Stand;
  asBuildId: (value: unknown) => string | null;
  rosterRows: (lineup: string[], sockets: { userId: string; lastBeat: number | null; build?: string | null }[], receipts: never[], now: number) => { userId: string; builds: (string | null)[] }[];
};

/**
 * The brief's rule, written here on its own: what a phone reported counts as an id only when it is a string of at most
 * 64 characters, else as none. A player needs the update exactly when any phone's id is missing or differs from the
 * published one, and cannot be reached exactly when every phone that differs reported none.
 */
function oracle(published: string, reported: unknown[]): Stand {
  let differs = 0;
  let differsWithId = 0;
  for (const value of reported) {
    const id = typeof value === "string" && value.length <= 64 ? value : null;
    if (id === published) continue;
    differs += 1;
    if (id !== null) differsWithId += 1;
  }
  if (differs === 0) return "current";
  return differsWithId === 0 ? "cannot-be-reached" : "needs-update";
}

const POOL = ["m-version", "a-version", "z-version", "m-version-2", "M-VERSION", "m-versio", "0", "~", "x".repeat(64)];
const BAD: unknown[] = [7, "x".repeat(65), { id: "m-version" }, true, ["m-version"], null, 0];

function roster(seed: number) {
  const random = mulberry(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const published = pick(POOL);
  const players: unknown[][] = [];
  for (let p = 0, n = 1 + Math.floor(random() * 6); p < n; p += 1) {
    const phones: unknown[] = [];
    for (let k = 0, m = 1 + Math.floor(random() * 3); k < m; k += 1) {
      const roll = random();
      phones.push(roll < 0.4 ? published : roll < 0.7 ? pick(POOL.filter((id) => id !== published)) : roll < 0.85 ? undefined : pick(BAD));
    }
    players.push(phones);
  }
  return { published, players };
}

async function u14() {
  let model: Partial<VersionModel>;
  try {
    model = (await import(pathToFileURL(MODEL).href)) as Partial<VersionModel>;
  } catch (error) {
    throw new Error(`src/gig-check-in-model.ts did not load: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (typeof model.versionOf !== "function" || typeof model.asBuildId !== "function") throw new Error("the version rule is not there yet");
  const { versionOf, asBuildId, rosterRows } = model as VersionModel;
  let sawHigher = 0;
  let sawLower = 0;
  for (let seed = 1; seed <= 500; seed += 1) {
    const { published, players } = roster(seed);
    for (const phones of players) {
      const builds = phones.map((value) => asBuildId(value));
      const got = versionOf(published, builds);
      const want = oracle(published, phones);
      if (got !== want) throw new Error(`seed ${seed}: versionOf(${js(published)}, ${js(builds)}) is ${got} but the rule says ${want} for the phones ${js(phones)}`);
      for (const id of builds) {
        if (typeof id !== "string" || id === published) continue;
        if (id > published) sawHigher += 1;
        else sawLower += 1;
      }
    }
  }
  assert.ok(sawHigher > 50 && sawLower > 50, `the rosters hold other ids that sort both above and below the published one (${sawHigher} above, ${sawLower} below)`);
  assert.equal(versionOf("m", ["a"]), "needs-update", "an id that sorts lower needs the update");
  assert.equal(versionOf("m", ["z"]), "needs-update", "an id that sorts higher needs the update too: ids are never ranked");
  assert.equal(versionOf("m", ["m", "m"]), "current", "two phones on the published id are current");
  assert.equal(versionOf("m", ["m", "a"]), "needs-update", "two phones of one player: behind while either is");
  assert.equal(versionOf("m", ["m", null]), "cannot-be-reached", "the only phone behind reported no id: it cannot be reached");
  assert.equal(versionOf("m", [null]), "cannot-be-reached", "a phone that reported no id cannot be reached");
  assert.equal(versionOf("m", ["a", null]), "needs-update", "one reachable phone behind is enough to need the update");
  assert.equal(asBuildId(7), null, "a number is no id");
  assert.equal(asBuildId("x".repeat(65)), null, "a 65 character id is no id");
  assert.equal(asBuildId("x".repeat(64)), "x".repeat(64), "a 64 character id is kept");
  assert.equal(asBuildId(undefined), null, "a missing id is none");
  // The roster rule beside it: one entry per fresh socket, so a second phone counts and a quiet one does not.
  const now = 1_000_000;
  const rows = rosterRows(
    ["p1", "p2"],
    [
      { userId: "p1", lastBeat: now - 1000, build: "m" },
      { userId: "p1", lastBeat: null, build: "a" },
      { userId: "p2", lastBeat: now - 60_000, build: "a" },
      { userId: "p2", lastBeat: null },
    ],
    [],
    now,
  );
  assert.deepEqual(rows.map((row) => [row.userId, row.builds]), [["p1", ["m", "a"]], ["p2", [null]]], "builds holds one entry per fresh socket; a quiet socket's id is left out");
  assert.equal(versionOf("m", rows[0].builds), "needs-update", "p1's row is behind while either phone is");
}

await check("update-now-rule", "U14 the rule, 500 rosters", u14);

// ==== W1 to W12, the wait behind Update now (was check:update-now-wait) ==============================================

type Outcome = "offline" | "current" | "stopped" | "reloading";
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

const wait = (name: string, run: () => Promise<void>) => check("update-now-wait", name, run);

// ---- The cases ------------------------------------------------------------------------------------------------------

await wait("W1 build.json names this page's version: current, and no update is asked", async () => {
  const registration = new FakeRegistration("finds a new worker");
  const seen = page({ id: THIS_PAGE }, registration);
  const run = start();
  await settle();
  assert.equal(run.outcome, "current");
  assert.deepEqual(seen.fetches, [{ url: `${BASE}build.json`, cache: "no-store" }], "build.json is asked beside the page, past every cache");
  assert.equal(registration.updates, 0, "the service worker is not asked to update");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await wait("W2 no network for build.json: offline", async () => {
  const seen = page("no network", new FakeRegistration("finds a new worker"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await wait("W3 build.json answers 404: offline", async () => {
  const seen = page(404, new FakeRegistration("finds a new worker"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await wait("W4 build.json names an id longer than 64 characters: offline", async () => {
  const seen = page({ id: "x".repeat(65) }, new FakeRegistration("finds a new worker"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await wait("W5 a page with no service worker: reloads at once", async () => {
  const seen = page({ id: PUBLISHED }, null);
  const run = start();
  await settle();
  assert.equal(run.outcome, "reloading");
  assert.equal(seen.reloads, 1, "the page reloads once");
});

await wait("W6 the service worker's update check fails: offline", async () => {
  const seen = page({ id: PUBLISHED }, new FakeRegistration("fails"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload");
});

await wait("W7 the new worker takes charge within the wait: reloads once, only then", async () => {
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

await wait(`W8 the new worker still installs when the ${NEW_WORKER_WAIT_MS / 1000} s wait runs out: offline then, not before, and no reload later`, async () => {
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

await wait("W9 the new worker fails to install: offline at once", async () => {
  const clock = fakeClock();
  const registration = new FakeRegistration("finds a new worker");
  const seen = page({ id: PUBLISHED }, registration);
  const run = start();
  await clock.tick(1000);
  await registration.failInstall();
  assert.equal(run.outcome, "offline");
  assert.equal(seen.reloads, 0, "the page does not reload onto the old worker");
});

await wait("W10 Not now while the new worker installs: stopped, and no reload once it takes charge", async () => {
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

await wait("W11 Not now while build.json is on its way: stopped, and no reload once it answers", async () => {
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

await wait("W12 the update check finds no newer worker: reloads, since the active worker is the newest", async () => {
  const seen = page({ id: PUBLISHED }, new FakeRegistration("finds nothing new"));
  const run = start();
  await settle();
  assert.equal(run.outcome, "reloading");
  assert.equal(seen.reloads, 1, "the page reloads once");
});

process.exit(failed ? 1 : 0);
