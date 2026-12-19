import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import { appPage, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { HOLD_TIP_KEY } from "../src/data-kinds.ts";
import { fakeDom } from "./fake-dom.ts";

/**
 * A phone whose storage was cleared (the iOS 7-day purge) while its sign-in cookie still lives (VET2 D19). A launch with
 * no signed-in mark sends one GET /api/me in the background, once, capped at 5 seconds. A reply with an account signs
 * the phone back in and starts its backup, so its songs come back. A reply is used only while the app is still signed
 * out (no account, no mark), so it never replaces a sign-in, a Preview account or a sign-out made meanwhile. Offline,
 * slow, refused or broken, the app is exactly what it was: signed out, nothing written, nothing shown, no retry.
 *
 * Part 1 runs the built app in headless Chrome. A page-side stand-in answers /api/me in each network shape, counts the
 * requests of each launch, and screenshots the first screen at 360 to 1280 px, light and dark. Part 2 runs the real
 * `useAccount` in fake-dom with a mock fetch, a fake clock for the 5 second cap, and stand-ins that count `clearPhone`
 * and backup calls. Part 1 runs first, since part 2 replaces `window` and `fetch` on `globalThis`.
 *
 * SESSION_PROBE_PART=app or node runs one part. SESSION_PROBE_SHOTS=<dir> saves the screens.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const PART = process.env.SESSION_PROBE_PART ?? "";
const SHOTS = process.env.SESSION_PROBE_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failed = 0;
const results: string[] = [];
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    results.push(`ok   ${name}`);
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    const line = `FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`;
    results.push(line);
    console.log(line);
  }
}
function expect(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}
const same = (got: unknown, want: unknown, what: string) => expect(js(got) === js(want), `${what}: got ${js(got)}, want ${js(want)}`);

const SAM = {
  userId: "u-sam",
  handle: "samrivera",
  displayName: "Sam Rivera",
  ways: [{ kind: "password", id: "w-sam", createdAt: 1, lastUsedAt: null }],
};
const ANN = {
  userId: "u-ann",
  handle: "annhorn",
  displayName: "Ann Horn",
  ways: [{ kind: "password", id: "w-ann", createdAt: 1, lastUsedAt: null }],
};
const PREVIEW = { userId: "u-preview", handle: "previewk2x9", displayName: "Band member", ways: [] };
const MARK = "leadSheetsSignedIn";

const NAMES = {
  valid:
    "valid session no mark: a phone with no signed-in mark and a live session loads the account, writes the mark and starts its backup, and the first screen was never held",
  offline:
    "offline and airplane mode: the one request fails at once; the phone is on the sign-in screen (airplane mode with the can't-reach words), writes nothing, and never asks again (no retry, no online listener)",
  slow: "slow network: the phone holds on Checking…; a reply at 4 seconds signs in, the request is cut at 5 seconds and the sign-in screen shows, and a reply at 6 seconds is dropped and changes nothing",
  server: "server error: 500, 503, a cut-off body and an empty reply leave the phone signed out on the sign-in screen, with nothing written and no error shown",
  refused: "401 no mark: a refused probe leaves the phone signed out on the sign-in screen, writes only the server's answer and has no sign-out side effects (no clearPhone, no backup off)",
  late: "late reply dropped: a reply that lands after a sign-in, a Preview auto-account, a sign-out or another tab's sign-in is dropped and never replaces that account",
  once: "one request per launch: a visitor with no session sends exactly one anonymous GET /api/me per launch, and a phone with a mark behaves exactly as today",
} as const;
const APP = (name: string) => `${name.split(":")[0]}, in the app`;

// ---- Part 1: the built app in headless Chrome ----------------------------------------------------------------------

/** Installed before the app runs: answers /api/me in one network shape and logs every /api/ request this launch makes. */
const pageMock = (mode: string) => `(() => {
  const mode = ${js(mode)};
  const sam = ${js(SAM)};
  // Each launch is a phone whose storage was cleared; only the Hold for more tip openSite seeds stays.
  try {
    const tip = localStorage.getItem(${js(HOLD_TIP_KEY)});
    localStorage.clear();
    if (tip !== null) localStorage.setItem(${js(HOLD_TIP_KEY)}, tip);
    // signin-flip-account: no "0" seed; a brand-new phone (no library) stores "1" and the stub's 401 says accounts are required.
  } catch {}
  const real = window.fetch.bind(window);
  const log = (window.__probe = { calls: [], ends: [] });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (!url.pathname.startsWith("/api/")) return real(input, init);
    const call = { path: url.pathname + url.search, method: init.method ?? "GET", body: init.body ?? null, signal: !!init.signal, at: Math.round(performance.now()) };
    log.calls.push(call);
    if (url.pathname !== "/api/me" || mode === "pass") return real(input, init);
    const end = (outcome) => log.ends.push({ outcome, at: Math.round(performance.now()) });
    const later = (ms, make) => new Promise((done, fail) => {
      const timer = ms === Infinity ? 0 : setTimeout(() => { end("answered"); done(make()); }, ms);
      init.signal?.addEventListener("abort", () => { clearTimeout(timer); end("aborted"); fail(new DOMException("The operation was aborted.", "AbortError")); });
    });
    if (mode === "ok") return Promise.resolve(json(200, { account: sam }));
    if (mode === "401") return Promise.resolve(json(401, { error: "signed-out", accountRequired: true }));
    if (mode === "500") return Promise.resolve(json(500, { error: "internal" }));
    if (mode === "503") return Promise.resolve(new Response("Service Unavailable", { status: 503 }));
    if (mode === "cut") {
      const body = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"account":{"userId":"u-s')); c.error(new TypeError("network connection was lost")); } });
      return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "application/json" } }));
    }
    if (mode === "offline") return Promise.reject(new TypeError("Failed to fetch"));
    if (mode === "slow4") return later(4000, () => json(200, { account: sam }));
    if (mode === "stall") return later(Infinity, () => null);
    return Promise.reject(new TypeError("unknown mode " + mode));
  };
})()`;

/** Every /api/ request that reaches the stub: in the app, the only ones are the backup sync after a sign-in. */
const reached: string[] = [];
const stub = createServer((request, response) => {
  reached.push(`${request.method} ${new URL(request.url ?? "/", "http://localhost").pathname}`);
  response.writeHead(404, { "content-type": "application/json" });
  response.end(js({ error: "not-found" }));
});
await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
const stubAddress = stub.address();
const stubBase = `http://127.0.0.1:${typeof stubAddress === "object" && stubAddress ? stubAddress.port : 0}`;

type Calls = { calls: { path: string; method: string; body: string | null; signal: boolean; at: number }[]; ends: { outcome: string; at: number }[] };
const ERROR_WORDS = /can.t reach|something went wrong|signed out\.|try again|offline/i;

/** The sign-in sheet with no ✕ and nothing of the app behind it; the Checking… hold has no sheet and no app. */
const WALL = `(() => { const sheet = document.querySelector(".account-sheet[data-step]"); return !!sheet && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
const HOLD = `!document.querySelector(".account-sheet") && !document.querySelector(".shell-header") && (document.body?.innerText ?? "").includes("Checking…")`;
const CANT_REACH = "Can't reach the server. Check your connection and try again.";

async function appPart(s: Site) {
  const app = await appPage(s);
  let script: string | null = null;
  let launches = 0;
  /** A launch of a brand-new phone; `shows` is the screen it waits for: the app (its library), the hold or the wall. */
  const launch = async (mode: string, width = 390, shows: "app" | "hold" | "wall" = "app") => {
    if (script) await s.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
    script = (await s.send("Page.addScriptToEvaluateOnNewDocument", { source: pageMock(mode) })).identifier;
    await s.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1024 });
    // The last launch's page leaves first, so a request its timers send (a signed-in page's follow-up backup sync)
    // lands before this launch's count starts.
    await s.send("Page.navigate", { url: "about:blank" });
    await settle(300);
    reached.length = 0;
    const started = Date.now();
    await s.send("Page.navigate", { url: `${s.origin}/?launch=${(launches += 1)}#/songs` });
    if (shows === "app") await app.library();
    else await app.until(shows === "hold" ? HOLD : WALL, shows === "hold" ? "the Checking… hold" : "the sign-in screen", 8000);
    return Date.now() - started;
  };
  const probe = () => s.evaluate<Calls>("window.__probe");
  const mark = () => s.evaluate<string | null>(`localStorage.getItem(${js(MARK)})`);
  const menu = async () => {
    const rows = await app.openMenu();
    await app.closeMenu();
    return rows;
  };
  const shown = () => s.evaluate<string>(`document.body.innerText`);
  /**
   * The launch's one probe: GET /api/me with no body and an abort signal. The sign-in screen, once it shows, asks the
   * server for itself, once: GET /api/auth/config and its own opening GET /api/me (no signal); nothing else is sent.
   */
  const probes = (log: Calls) => log.calls.filter((call) => call.path === "/api/me" && call.signal);
  const SHEET_ASKS = ["GET /api/auth/config no body", "GET /api/me no body"];
  const onlyMe = (log: Calls, what: string) => {
    same(
      log.calls.filter((call) => call.signal).map((call) => `${call.method} ${call.path} ${call.body === null ? "no body" : "body"}`),
      ["GET /api/me no body"],
      `${what}: the launch's probe requests`,
    );
    expect(log.calls[0].signal, `${what}: the probe carries an abort signal for its 5 second cap`);
    same(
      log.calls.filter((call) => !call.signal).map((call) => `${call.method} ${call.path} ${call.body === null ? "no body" : "body"}`).sort(),
      SHEET_ASKS,
      `${what}: the sign-in screen's own requests`,
    );
  };
  /** Re-pin (signin-flip-account): accounts are required, so a phone the probe does not sign in is on the sign-in screen. */
  const walledAsRequired = async (what: string, words: "none" | "can't reach" = "none") => {
    same(await mark(), null, `${what}: the signed-in mark`);
    expect(await s.evaluate<boolean>(WALL), `${what}: the sign-in screen, with no ✕ and nothing of the app behind it`);
    same(await s.evaluate<string | null>(`localStorage.getItem("leadSheetsAccountRequired")`), "1", `${what}: the stored answer`);
    const text = await shown();
    if (words === "can't reach") expect(text.includes(CANT_REACH), `${what}: the can't-reach words on the sign-in screen`);
    else expect(!ERROR_WORDS.test(text), `${what}: no error words on screen (${js(text.match(ERROR_WORDS)?.[0])})`);
    same(reached.filter((each) => each !== "GET /api/auth/config"), [], `${what}: requests past the stand-in`);
  };

  await check(APP(NAMES.valid), async () => {
    await launch("ok");
    await app.until(`localStorage.getItem(${js(MARK)}) === ${js(SAM.userId)}`, "the mark for Sam", 8000);
    same(await menu(), ["Account", "Friends", "Messages"], "signed in, Settings shows Account, Friends and Messages");
    for (const end = Date.now() + 5000; Date.now() < end && !reached.includes("POST /api/backup"); await settle(100));
    expect(reached.includes("POST /api/backup"), `the restored account's backup sync was sent (${js(reached)})`);
    const log = await probe();
    same(log.calls.filter((call) => call.path === "/api/me").length, 1, "GET /api/me requests this launch");
    same(log.calls[0].path, "/api/me", "the launch's first /api/ request");
    same(
      (await app.errors()).filter((e) => !/404|not-found/.test(e)),
      [],
      "page errors",
    );
  });

  await check(APP(NAMES.offline), async () => {
    try {
      await offlineLaunches();
    } finally {
      await s.send("Network.setBlockedURLs", { urls: [] });
    }
  });
  async function offlineLaunches() {
    for (const mode of ["offline", "blocked"]) {
      if (mode === "blocked") {
        await s.send("Network.enable");
        await s.send("Network.setBlockedURLs", { urls: ["*/api/*"] });
      }
      await launch(mode === "blocked" ? "pass" : "offline", 390, "wall");
      await settle(300);
      if (mode === "blocked") {
        const proof = await s.evaluate<string>(`fetch("/api/me").then(() => "answered", () => "no network")`);
        same(proof, "no network", "airplane mode: the network refuses /api/");
      }
      // Airplane mode refuses the sign-in screen's own /api/auth/config too, so it shows the can't-reach words.
      const words = mode === "blocked" ? "can't reach" : "none";
      const log = await probe();
      const first = probes(log);
      same(first.length, 1, `${mode}: the launch's /api/me probe requests`);
      expect(first[0].signal, `${mode}: the probe carries an abort signal`);
      const all = log.calls.length;
      same(all, 1 + SHEET_ASKS.length + (mode === "blocked" ? 1 : 0), `${mode}: /api/ requests (the probe, the sign-in screen's own two${mode === "blocked" ? ", plus the proof" : ""})`);
      await walledAsRequired(mode, words);
      await s.evaluate(`dispatchEvent(new Event("online"))`);
      await settle(6000);
      same((await probe()).calls.length, all, `${mode}: /api/ requests after 6 s and an online event`);
      await walledAsRequired(`${mode}, 6 s later`, words);
    }
  }

  await check(APP(NAMES.slow), async () => {
    await launch("slow4", 390, "hold");
    await settle(1000);
    expect(await s.evaluate<boolean>(HOLD), "a second in, before the 4 second reply: still on the Checking… hold");
    same(await mark(), null, "before the reply: no mark yet");
    same(await s.evaluate<number>(`window.__probe.ends.length`), 0, "before the reply: the probe is still out");
    await app.until(`localStorage.getItem(${js(MARK)}) === ${js(SAM.userId)}`, "the 4 second reply signing Sam in", 6000);
    await app.library();
    same(await menu(), ["Account", "Friends", "Messages"], "after the 4 second reply: signed in");

    await launch("stall", 390, "hold");
    await settle(5600);
    const log = await probe();
    same(
      log.ends.map((end) => end.outcome),
      ["aborted"],
      "a reply that never comes is cut",
    );
    const cutAt = log.ends[0].at - log.calls[0].at;
    expect(cutAt >= 4900 && cutAt <= 5600, `the cut lands at 5 seconds (${cutAt} ms after the request)`);
    onlyMe(log, "stall");
    await walledAsRequired("stall");

    // The sign-in screen each walled outcome leaves, at every width, light and dark: offline and 500 give the 401's screen.
    // A stalled probe's screen fits too; its sheet waits on its own /api/me, which the stand-in also holds, so it is not compared.
    const widths = [360, 390, 768, 1024, 1280];
    const shots: Record<string, string> = {};
    for (const mode of ["401", "stall", "offline", "500"]) {
      for (const width of widths) {
        await launch(mode, width, mode === "stall" ? "hold" : "wall");
        if (mode === "stall") await app.until(WALL, "the sign-in screen after the cut", 8000);
        await settle(300);
        for (const theme of ["day", "stage"]) {
          await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
          await settle(150);
          const data = (await s.send("Page.captureScreenshot", { format: "png" })).data as string;
          const key = `${width}-${theme}`;
          if (SHOTS) writeFileSync(join(SHOTS, `${mode}-${key}.png`), Buffer.from(data, "base64"));
          if (mode === "401") shots[key] = data;
          else if (mode !== "stall") expect(shots[key] === data, `the sign-in screen at ${key} with the probe ${mode} matches the one after a 401`);
        }
        const fit = await s.evaluate<number>(`document.documentElement.scrollWidth`);
        expect(fit <= width, `${mode} at ${width} px: no sideways scroll (${fit})`);
      }
    }
  });

  await check(APP(NAMES.server), async () => {
    for (const mode of ["500", "503", "cut"]) {
      await launch(mode, 390, "wall");
      await settle(400);
      onlyMe(await probe(), mode);
      await walledAsRequired(mode);
    }
  });
}

if (PART !== "node") {
  let site: Site | null = null;
  try {
    site = await openSite(root, "check-session-probe", () => stubBase);
  } catch (error) {
    for (const name of [NAMES.valid, NAMES.offline, NAMES.slow, NAMES.server]) {
      failed += 1;
      console.log(`FAIL ${APP(name)}: the app or Chrome did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
    }
  }
  if (site) {
    try {
      await appPart(site);
    } finally {
      await site.close();
    }
  }
}
stub.close();

// ---- Part 2: the real useAccount in fake-dom, with a fake clock -----------------------------------------------------

const PROBE = `
  import { createElement as h } from "react";
  import { useAccount } from "./src/account.tsx";
  export { createRoot } from "react-dom/client";
  export { h };
  export const seen = [];
  export const hook = { current: null };
  export function Probe() {
    const got = useAccount();
    hook.current = got;
    seen.push({ account: got.account?.userId ?? null, checking: got.checking, owner: got.owner ?? null });
    return null;
  }
`;

/** account.tsx's phone wipe and backup, counted instead of run. */
const standIns: Plugin = {
  name: "stand-ins",
  setup(b) {
    b.onResolve({ filter: /^\.\/(phone-db|backup)$/ }, (args) =>
      args.importer.endsWith("account.tsx") ? { path: args.path.slice(2), namespace: "stand-in" } : undefined,
    );
    b.onLoad({ filter: /.*/, namespace: "stand-in" }, (args) => ({
      loader: "js",
      contents:
        args.path === "phone-db"
          ? `export const clearPhone = async () => { globalThis.__stand.log.push("clearPhone"); };`
          : `export const backupOn = (id) => globalThis.__stand.log.push("backupOn " + id);
             export const backupOff = () => globalThis.__stand.log.push("backupOff");
             export const syncBackup = () => { globalThis.__stand.log.push("syncBackup"); return Promise.resolve({ changed: [], at: null, ok: true, heldBack: 0 }); };`,
    }));
  },
};

type Hook = { account: { userId: string } | null; setAccount: (account: unknown) => void; checking: boolean; owner: string | null | undefined; required: boolean; waiting: boolean };
type Real = {
  h: (type: unknown, props: object | null) => unknown;
  createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
  Probe: unknown;
  seen: { account: string | null; checking: boolean; owner: string | null }[];
  hook: { current: Hook | null };
};

async function nodePart() {
  const bundled = await build({
    stdin: { contents: PROBE, resolveDir: root, loader: "tsx" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    plugins: [standIns],
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-session-probe-")), "probe.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);

  const store = new Map<string, string>();
  const listeners: { type: string; run: () => void }[] = [];
  const stand = { log: [] as string[] };
  const dom = fakeDom();
  Object.assign(dom.document, {
    getElementById: () => null,
    querySelectorAll: () => [],
    createElementNS: (_: string, name: string) => dom.document.createElement(name),
  });
  const listen = (type: string, run: () => void) => listeners.push({ type, run });
  const unlisten = (type: string, run: () => void) => {
    const at = listeners.findIndex((each) => each.type === type && each.run === run);
    if (at >= 0) listeners.splice(at, 1);
  };
  Object.assign(globalThis, {
    __stand: stand,
    window: {
      document: dom.document,
      location: { hash: "#/songs", search: "", href: "http://app.test/#/songs" },
      HTMLIFrameElement: class {},
      addEventListener: listen,
      removeEventListener: unlisten,
    },
    document: dom.document,
    location: { hash: "#/songs", search: "", href: "http://app.test/#/songs" },
    addEventListener: listen,
    removeEventListener: unlisten,
    localStorage: {
      get length() {
        return store.size;
      },
      key: (index: number) => [...store.keys()][index] ?? null,
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, String(value)),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
    },
  });
  const real = (await import(pathToFileURL(file).href)) as Real;

  // The fake clock: timeouts of a second or more wait for `advance`; shorter ones (React, the runtime) stay real.
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  let now = 0;
  let nextTimer = 1;
  let timers: { id: number; at: number; ms: number; run: () => void }[] = [];
  const set: string[] = [];
  Object.assign(globalThis, {
    setTimeout: (run: () => void, ms = 0, ...rest: unknown[]) => {
      if (ms < 1000) return realSetTimeout(run, ms, ...rest);
      const id = nextTimer++;
      timers.push({ id, at: now + ms, ms, run });
      set.push(`${ms}`);
      return id;
    },
    clearTimeout: (id: unknown) => {
      if (typeof id === "number") timers = timers.filter((timer) => timer.id !== id);
      else realClearTimeout(id as Parameters<typeof clearTimeout>[0]);
    },
  });
  const tick = async () => {
    for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
  };
  const advance = async (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      now = next.at;
      next.run();
      await tick();
    }
    now = end;
    await tick();
  };
  /** A reply `ms` from now on the fake clock; `heeds` says whether the request's abort signal cuts it, as a real fetch does. */
  const after = (ms: number, init: RequestInit, make: () => Response, heeds = true) =>
    new Promise<Response>((done, fail) => {
      const id = nextTimer++;
      timers.push({ id, at: now + ms, ms, run: () => done(make()) });
      if (heeds)
        init.signal?.addEventListener("abort", () => {
          timers = timers.filter((timer) => timer.id !== id);
          fail(new DOMException("The operation was aborted.", "AbortError"));
        });
    });
  const json = (status: number, body: unknown) => new Response(js(body), { status, headers: { "content-type": "application/json" } });

  type Call = { path: string; init: RequestInit; at: number };
  let calls: Call[] = [];
  let answer: (call: Call) => Promise<Response> = () => new Promise(() => {});
  globalThis.fetch = ((input: string, init: RequestInit = {}) => {
    const call = { path: String(input), init, at: now };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;

  let mounted: ReturnType<Real["createRoot"]> | null = null;
  const launch = async (reply: (call: Call) => Promise<Response>, seed: Record<string, string> = {}) => {
    mounted?.unmount();
    await tick();
    store.clear();
    for (const [key, value] of Object.entries(seed)) store.set(key, value);
    calls = [];
    timers = [];
    set.length = 0;
    now = 0;
    stand.log.length = 0;
    real.seen.length = 0;
    listeners.length = 0;
    answer = reply;
    mounted = real.createRoot(dom.container);
    mounted.render(real.h(real.Probe, null));
    await tick();
  };
  const hook = () => real.hook.current as Hook;
  const state = () => ({ account: hook().account?.userId ?? null, owner: hook().owner ?? null, mark: store.get(MARK) ?? null });
  const writes = () => Object.fromEntries(store);
  /** The one probe this launch: GET /api/me, no body, an abort signal, and a 5 second timer behind it. */
  const probeSent = (what: string) => {
    same(
      calls.map((call) => `${call.init.method} ${call.path} ${call.init.body === undefined ? "no body" : "body"}`),
      ["GET /api/me no body"],
      `${what}: requests this launch`,
    );
    expect(calls[0].init.signal instanceof AbortSignal, `${what}: the request carries an abort signal`);
    same(set, ["5000"], `${what}: timers set at launch`);
  };
  const neverHeld = (what: string) => {
    expect(
      real.seen.length > 0 && real.seen[0].account === null && real.seen[0].owner === null,
      `${what}: the first screen renders signed out at once (${js(real.seen[0])})`,
    );
    expect(
      real.seen.every((each) => !each.checking),
      `${what}: checking never turns on, so nothing waits (${js(real.seen.map((each) => each.checking))})`,
    );
  };
  const quietSignedOut = async (what: string, before: Record<string, string>) => {
    same(state(), { account: null, owner: null, mark: null }, `${what}: signed out`);
    same(writes(), before, `${what}: this phone's storage`);
    same(stand.log, [], `${what}: clearPhone and backup calls`);
    // Re-pin (signin-flip-account): accounts are required on this phone (no library, so "1") and the hold is over: App walls.
    same({ required: hook().required, waiting: hook().waiting }, { required: true, waiting: false }, `${what}: required, the hold over`);
    neverHeld(what);
    await advance(60_000);
    for (const each of listeners.filter((listener) => listener.type === "online")) each.run();
    await advance(60_000);
    same(calls.length, 1, `${what}: requests after 2 minutes and an online event`);
    same(timers.length, 0, `${what}: timers left waiting`);
  };
  const OTHER = { leadSheetsLibrary: js({ songs: [] }) };

  await check(NAMES.valid, async () => {
    await launch(() => Promise.resolve(json(200, { account: SAM })));
    probeSent("valid session");
    neverHeld("valid session");
    same(state(), { account: SAM.userId, owner: SAM.userId, mark: SAM.userId }, "after the reply");
    same(stand.log, [`backupOn ${SAM.userId}`, "syncBackup"], "the restored account's backup is turned on and synced");
    same(timers.length, 0, "the 5 second cap is cleared once the reply is in");
    await advance(60_000);
    same(calls.length, 1, "requests after a minute");
    same(state().account, SAM.userId, "still signed in after the cap would have run");
  });

  await check(NAMES.offline, async () => {
    for (const [mode, error] of [
      ["offline", () => new TypeError("Failed to fetch")],
      ["airplane mode", () => new DOMException("The Internet connection appears to be offline.", "NetworkError")],
    ] as const) {
      await launch(() => Promise.reject(error()), OTHER);
      probeSent(mode);
      same(listeners.filter((listener) => listener.type === "online").length, 0, `${mode}: online listeners`);
      await quietSignedOut(mode, OTHER);
    }
  });

  await check(NAMES.slow, async () => {
    await launch((call) => after(4000, call.init, () => json(200, { account: SAM })));
    probeSent("4 second reply");
    neverHeld("4 second reply");
    await advance(3999);
    same(state(), { account: null, owner: null, mark: null }, "at 3.999 s, before the reply");
    same(hook().waiting, true, "at 3.999 s, App holds on Checking…");
    await advance(1);
    same(state(), { account: SAM.userId, owner: SAM.userId, mark: SAM.userId }, "at 4 s, the reply signs Sam in");
    same(hook().waiting, false, "at 4 s, the hold is over");
    same(timers.length, 0, "the cap is cleared by the 4 second reply");

    for (const heeds of [true, false]) {
      const what = heeds ? "6 second reply" : "6 second reply that ignores the abort";
      await launch((call) => after(6000, call.init, () => json(200, { account: SAM }), heeds));
      probeSent(what);
      await advance(4999);
      expect(!calls[0].init.signal?.aborted, `${what}: still out at 4.999 s`);
      await advance(1);
      expect(calls[0].init.signal?.aborted, `${what}: the request is cut at 5 s`);
      await advance(2000);
      same(state(), { account: null, owner: null, mark: null }, `${what}: after 7 s`);
      await quietSignedOut(what, {});
    }
  });

  await check(NAMES.server, async () => {
    const cut = () => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"account":{"userId":"u-s'));
          controller.error(new TypeError("network connection was lost"));
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    };
    for (const [mode, make] of [
      ["500", () => json(500, { error: "internal" })],
      ["503", () => new Response("Service Unavailable", { status: 503 })],
      ["cut-off body", cut],
      ["200 with no account", () => json(200, {})],
      ["200 with a null account", () => json(200, { account: null })],
    ] as const) {
      await launch(() => Promise.resolve(make()), OTHER);
      probeSent(mode);
      await quietSignedOut(mode, OTHER);
    }
  });

  await check(NAMES.refused, async () => {
    await launch(() => Promise.resolve(json(401, { error: "signed-out", accountRequired: true })), OTHER);
    probeSent("401");
    await quietSignedOut("401", { ...OTHER, leadSheetsAccountRequired: "1" });
  });

  await check(NAMES.late, async () => {
    const meanwhile: [string, () => void, { account: string | null; owner: string | null; mark: string | null }][] = [
      ["a sign-in made meanwhile", () => hook().setAccount(ANN), { account: ANN.userId, owner: ANN.userId, mark: ANN.userId }],
      ["a Preview auto-account", () => hook().setAccount(PREVIEW), { account: PREVIEW.userId, owner: PREVIEW.userId, mark: PREVIEW.userId }],
      ["a sign-out meanwhile", () => hook().setAccount(null), { account: null, owner: null, mark: null }],
      ["another tab's sign-in", () => store.set(MARK, ANN.userId), { account: null, owner: null, mark: ANN.userId }],
    ];
    for (const [what, act, want] of meanwhile) {
      await launch((call) => after(2000, call.init, () => json(200, { account: SAM })));
      probeSent(what);
      await advance(1000);
      act();
      await tick();
      stand.log.length = 0;
      await advance(1000);
      same(calls[0].init.signal?.aborted ?? null, false, `${what}: the reply came in before the cap`);
      same(state(), want, `${what}: after Sam's late reply`);
      same(stand.log, [], `${what}: backup or wipe calls from the late reply`);
      await advance(10_000);
      same(state(), want, `${what}: 10 s later`);
      same(calls.length, 1, `${what}: requests`);
    }
  });

  await check(NAMES.once, async () => {
    for (let run = 1; run <= 3; run++) {
      await launch(() => Promise.resolve(json(401, { error: "signed-out" })));
      probeSent(`no session, launch ${run}`);
      mounted?.render(real.h(real.Probe, null));
      await tick();
      hook().setAccount(null);
      await tick();
      await advance(120_000);
      same(calls.length, 1, `no session, launch ${run}: requests after a re-render, a sign-out and 2 minutes`);
    }

    // A phone with a mark: the check it always made, untimed and in the foreground, with today's outcomes.
    const today: [string, (call: Call) => Promise<Response>, { account: string | null; owner: string | null; mark: string | null }, string[]][] = [
      ["a live session", () => Promise.resolve(json(200, { account: SAM })), { account: SAM.userId, owner: SAM.userId, mark: SAM.userId }, []],
      ["an ended session", () => Promise.resolve(json(401, { error: "signed-out" })), { account: null, owner: SAM.userId, mark: SAM.userId }, []],
      ["no signal", () => Promise.reject(new TypeError("Failed to fetch")), { account: null, owner: SAM.userId, mark: SAM.userId }, []],
    ];
    for (const [what, reply, want, log] of today) {
      await launch(reply, { [MARK]: SAM.userId });
      same(real.seen[0], { account: null, checking: true, owner: SAM.userId }, `with a mark, ${what}: the first render waits on the check as today`);
      same(
        calls.map((call) => `${call.init.method} ${call.path} ${call.init.signal ? "signal" : "no signal"}`),
        ["GET /api/me no signal"],
        `with a mark, ${what}: requests`,
      );
      same(set, [], `with a mark, ${what}: timers (no cap on today's check)`);
      same(state(), want, `with a mark, ${what}: after the reply`);
      same(stand.log, log, `with a mark, ${what}: clearPhone and backup calls`);
      same(hook().checking, false, `with a mark, ${what}: checking ends`);
      await advance(60_000);
      same(calls.length, 1, `with a mark, ${what}: requests after a minute`);
    }
  });

  mounted?.unmount();
}

if (PART !== "app") {
  try {
    await nodePart();
  } catch (error) {
    failed += 1;
    console.log(`FAIL the fake-dom part did not run: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  }
}

console.log(`\n${results.length - failed} of ${results.length} cases ok${failed ? `, ${failed} FAIL` : ""}`);
process.exit(failed ? 1 : 0);
