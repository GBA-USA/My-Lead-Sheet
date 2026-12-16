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
 * A phone that signed in before and opened with no signal gets its account back when the signal returns (VET3 V3-3).
 * The launch's GET /api/me with a signed-in mark is unchanged. When it gets no answer (no signal, a cut-off body, a
 * server error; not a 401), the phone asks again on the window's `online` event and each time the app comes back to the
 * screen: at most 3 times per launch, one at a time, each cut after 5 seconds, in the background. Coming back to the
 * screen with no signal (navigator.onLine false) sends nothing and spends no retry. An account it finds
 * is set with no reload, so + Add a song, Import files and the account button work. A 401 signs out exactly as the
 * launch's 401 does. A reply that lands after the 5 second cut, a sign-in, a sign-out or another tab's change is dropped.
 * An account sheet already open on Sign in when the account comes back shows the account; one a waiting invite opened
 * closes, so the invite goes on.
 *
 * Part 1 runs the built app in headless Chrome. A page-side stand-in answers every /api/ request in a network shape the
 * check switches (`window.__net`), counts the requests, and screenshots the songs screen at 360 to 1280 px, light and
 * dark. Part 2 runs the real `useAccount` in fake-dom with a mock fetch, a fake clock for the 5 second cap, and
 * stand-ins that count `clearPhone` and backup calls. Part 1 runs first, since part 2 replaces `window` and `fetch`.
 *
 * SESSION_RECOVER_PART=app or node runs one part. SESSION_RECOVER_SHOTS=<dir> saves the screens.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const PART = process.env.SESSION_RECOVER_PART ?? "";
const SHOTS = process.env.SESSION_RECOVER_SHOTS;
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
const MARK = "leadSheetsSignedIn";
const PENDING_INVITE_KEY = "leadSheetsPendingInvite";
/** A band code in the shape `readPayload` reads; nothing here checks its signature. */
const BAND_INVITE = `band.${"b".repeat(16)}.9999999999999.${"n".repeat(8)}.${"m".repeat(42)}A`;

const NAMES = {
  restores:
    "online restores: a launch with a mark and no signal (or a cut-off body or a server error) asks again on the online event or on coming back to the screen; the account loads and + Add a song, Import files and the account button work with no reload",
  offline:
    "still offline: retries that get no answer change nothing (no error, no wipe, the mark and owner stay), one at a time, at most 3 per launch, then the listeners leave",
  refused: "retry 401: a retry refused with 401 signs out exactly as the launch's 401 does (mark gone, phone cleared once, Sign in offered)",
  late: "late reply: a retry reply after its 5 second cut, a sign-in, a sign-out or another tab's change is dropped, and the first screen never waits on a retry",
  switches:
    "offline switches: coming back to the app while the phone has no signal (navigator.onLine false) sends nothing and spends no retry, so the online event after any number of switches still brings the account back",
  sheet: "open sheet: a Sign in sheet tapped open with no signal follows the account a retry brings back and shows the account, with no sign-in offered",
  invite: "invite sheet: the sheet a waiting band invite opens by itself with no signal closes once a retry brings the account back, so the invite goes on",
} as const;
const APP = (name: string) => `${name.split(":")[0]}, in the app`;

// ---- Part 1: the built app in headless Chrome ----------------------------------------------------------------------

/** Installed before the app runs: a phone signed in as Sam whose network the check switches through `window.__net`. */
const pageMock = (net: string, seedMark: boolean, invite: string | null) => `(() => {
  const sam = ${js(SAM)};
  try {
    const tip = localStorage.getItem(${js(HOLD_TIP_KEY)});
    localStorage.clear();
    if (tip !== null) localStorage.setItem(${js(HOLD_TIP_KEY)}, tip);
    ${seedMark ? `localStorage.setItem(${js(MARK)}, sam.userId);` : ""}
    ${invite ? `localStorage.setItem(${js(PENDING_INVITE_KEY)}, JSON.stringify({ code: ${js(invite)}, at: Date.now() }));` : ""}
  } catch {}
  window.__net = ${js(net)};
  window.__page = Math.random();
  const real = window.fetch.bind(window);
  const log = (window.__recover = { me: [], ends: [], other: 0 });
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  window.fetch = (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.href);
    if (!url.pathname.startsWith("/api/")) return real(input, init);
    const net = window.__net;
    if (url.pathname !== "/api/me") {
      log.other += 1;
      return net === "offline" || net === "stall" ? Promise.reject(new TypeError("Failed to fetch")) : real(input, init);
    }
    log.me.push({ net, signal: !!init.signal, at: Math.round(performance.now()) });
    if (net === "offline") return Promise.reject(new TypeError("Failed to fetch"));
    if (net === "ok") return Promise.resolve(json(200, { account: sam }));
    if (net === "401") return Promise.resolve(json(401, { error: "signed-out" }));
    if (net === "stall")
      return new Promise((done, fail) => {
        init.signal?.addEventListener("abort", () => { log.ends.push({ outcome: "aborted", at: Math.round(performance.now()) }); fail(new DOMException("The operation was aborted.", "AbortError")); });
      });
    return Promise.reject(new TypeError("unknown net " + net));
  };
})()`;

/** Every /api/ request that reaches the stub (signed in: the backup sync and the inbox). */
const stub = createServer((request, response) => {
  response.writeHead(404, { "content-type": "application/json" });
  response.end(js({ error: "not-found" }));
});
await new Promise<void>((done) => stub.listen(0, "127.0.0.1", done));
const stubAddress = stub.address();
const stubBase = `http://127.0.0.1:${typeof stubAddress === "object" && stubAddress ? stubAddress.port : 0}`;

type Log = { me: { net: string; signal: boolean; at: number }[]; ends: { outcome: string; at: number }[]; other: number };
const ERROR_WORDS = /can.t reach|something went wrong|signed out\.|try again|offline/i;
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];

async function appPart(s: Site) {
  const app = await appPage(s);
  let script: string | null = null;
  let launches = 0;
  const launch = async (net: string, width = 390, seedMark = true, invite: string | null = null) => {
    if (script) await s.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
    script = (await s.send("Page.addScriptToEvaluateOnNewDocument", { source: pageMock(net, seedMark, invite) })).identifier;
    await s.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1024 });
    await s.send("Page.navigate", { url: "about:blank" });
    await settle(300);
    await s.send("Page.navigate", { url: `${s.origin}/?launch=${(launches += 1)}#/songs` });
    await app.library();
    await settle(300);
  };
  const log = () => s.evaluate<Log>("window.__recover");
  const net = (value: string) => s.evaluate(`window.__net = ${js(value)}`);
  const online = () => s.evaluate(`dispatchEvent(new Event("online"))`);
  const shown = () => s.evaluate<string>(`document.body.innerText`);
  const mark = () => s.evaluate<string | null>(`localStorage.getItem(${js(MARK)})`);
  const page = () => s.evaluate<number>("window.__page");
  const buttons = () => s.evaluate<string[]>(`[...document.querySelectorAll(".song-list-actions button")].map((b) => b.textContent.trim())`);
  const menu = async () => {
    const rows = await app.openMenu();
    await app.closeMenu();
    return rows;
  };
  const shot = async (name: string) => {
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    await settle(150);
    const data = (await s.send("Page.captureScreenshot", { format: "png" })).data as string;
    if (SHOTS) writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
    return data;
  };
  const theme = (value: string) => s.evaluate(`document.documentElement.dataset.theme = ${js(value)}`);
  const fits = async (what: string, width: number) => {
    const wide = await s.evaluate<number>(`document.documentElement.scrollWidth`);
    expect(wide <= width, `${what}: no sideways scroll (${wide} > ${width})`);
  };

  await check(APP(NAMES.restores), async () => {
    await launch("offline");
    const before = await page();
    same(await buttons(), [], "offline launch: no + Add a song or Import files yet");
    same((await log()).me.length, 1, "offline launch: the launch's one GET /api/me");
    await net("ok");
    await online();
    await app.until(`document.querySelectorAll(".song-list-actions button").length === 2`, "+ Add a song and Import files after the online event");
    same(await buttons(), ["+ Add a song", "Import files"], "after the online event");
    same(await page(), before, "the same page, with no reload");
    same(await mark(), SAM.userId, "the mark stays Sam's");
    const me = (await log()).me;
    same(
      me.map((call) => `${call.net} ${call.signal ? "signal" : "no signal"}`),
      ["offline no signal", "ok signal"],
      "GET /api/me: the launch's, then one retry with its 5 second cap",
    );
    same(await menu(), ["Account", "Friends", "Messages"], "Settings shows the account rows");
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the account screen");
    await app.click("✕");
    await app.closeMenu();
    await app.click("Import files");
    await app.until(`!!document.querySelector(".song-import[role=dialog] input[type=file]")`, "the Import files sheet");
    await app.click("Close", `document.querySelector(".song-import-bottom")`);
    await app.until(`!document.querySelector(".song-import")`, "Import files closed");
    await app.click("+ Add a song");
    await app.until(`!!document.querySelector("[role=dialog]")`, "the new song sheet");
    same(await page(), before, "still the same page after Add a song and Import files");

    for (const width of WIDTHS) {
      await launch("offline", width);
      await net("ok");
      await online();
      await app.until(`document.querySelectorAll(".song-list-actions button").length === 2`, `the buttons at ${width} px`);
      const boxes = await s.evaluate<{ top: number; height: number; width: number }[]>(
        `[...document.querySelectorAll(".song-list-actions button")].map((b) => { const r = b.getBoundingClientRect(); return { top: Math.round(r.top), height: r.height, width: r.width }; })`,
      );
      expect(
        boxes.every((box) => box.height >= 44 && box.width >= 44),
        `${width} px: 44 px hit boxes (${js(boxes)})`,
      );
      expect(boxes[0].top === boxes[1].top, `${width} px: + Add a song and Import files on one line (${js(boxes)})`);
      for (const each of THEMES) {
        await theme(each);
        await shot(`restored-${width}-${each}`);
      }
      await fits(`restored at ${width} px`, width);
    }
  });

  await check(APP(NAMES.offline), async () => {
    for (const width of WIDTHS) {
      await launch("offline", width);
      const before: Record<string, string> = {};
      for (const each of THEMES) {
        await theme(each);
        before[each] = await shot(`offline-before-${width}-${each}`);
      }
      const words = await shown();
      for (let i = 0; i < 6; i++) {
        await online();
        await s.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
        await settle(100);
      }
      await settle(500);
      same((await log()).me.length, 4, `${width} px: GET /api/me after 12 events (the launch's and 3 retries)`);
      same(await shown(), words, `${width} px: the words on screen`);
      expect(!ERROR_WORDS.test(words), `${width} px: no error words (${js(words.match(ERROR_WORDS)?.[0])})`);
      for (const each of THEMES) {
        await theme(each);
        same(
          (await shot(`offline-after-${width}-${each}`)) === before[each],
          true,
          `${width} px ${each}: the screen after the retries matches the one before`,
        );
      }
      same(await mark(), SAM.userId, `${width} px: the mark stays`);
      await fits(`still offline at ${width} px`, width);
    }
    await net("ok");
    await online();
    await settle(800);
    same((await log()).me.length, 4, "after the cap, an online event with signal back sends nothing more");
  });

  await check(APP(NAMES.refused), async () => {
    await launch("401");
    await settle(300);
    const today = { mark: await mark(), menu: await menu(), words: await shown() };
    same(today.mark, SAM.userId, "a launch 401: the session ends and the mark stays (session-end-keep-data)");

    await launch("offline");
    await net("401");
    await online();
    await app.until(`localStorage.getItem("leadSheetsSessionEnded") !== null`, "the retry's 401 ending the session (session-end-keep-data)");
    await settle(300);
    same({ mark: await mark(), menu: await menu(), words: await shown() }, today, "a retry 401 leaves the app as a launch 401 does");
    same((await log()).me.length, 3, "GET /api/me: the launch's, one retry and the session-ended sign-in sheet's own (session-end-keep-data)");
  });

  await check(APP(NAMES.late), async () => {
    await launch("offline");
    const before = await shot("late-before");
    await net("stall");
    await online();
    await settle(400);
    same(await shot("late-while-out"), before, "the screen while a retry is out (no spinner, no wait)");
    await online();
    await settle(5400);
    const out = await log();
    same(out.me.length, 2, "an online event while a retry is out sends no second one");
    same(
      out.ends.map((end) => end.outcome),
      ["aborted"],
      "the stalled retry is cut",
    );
    const cutAt = out.ends[0].at - out.me[1].at;
    expect(cutAt >= 4900 && cutAt <= 5600, `the cut lands at 5 seconds (${cutAt} ms)`);
    same(await buttons(), [], "nothing changed by the cut retry");
    await net("ok");
    await online();
    await app.until(`document.querySelectorAll(".song-list-actions button").length === 2`, "the next retry after a cut one");
  });

  await check(APP(NAMES.switches), async () => {
    await s.send("Network.enable");
    const signal = (on: boolean) => s.send("Network.emulateNetworkConditions", { offline: !on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      await launch("offline");
      await signal(false);
      same(await s.evaluate<boolean>("navigator.onLine"), false, "navigator.onLine with the signal off");
      for (let i = 0; i < 5; i++) {
        await s.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
        await settle(100);
      }
      await settle(300);
      same((await log()).me.length, 1, "5 returns to the app with no signal: no GET /api/me beyond the launch's");
      same(await buttons(), [], "still no + Add a song or Import files");
      await net("ok");
      // Chrome fires the window's online event itself when the signal comes back.
      await signal(true);
      await app.until(`document.querySelectorAll(".song-list-actions button").length === 2`, "+ Add a song and Import files once the signal is back");
      same(
        (await log()).me.map((call) => call.net),
        ["offline", "ok"],
        "GET /api/me: the launch's, then one retry when the signal came back",
      );
      same(await mark(), SAM.userId, "the mark stays Sam's");
    } finally {
      await signal(true);
    }
  });

  // The account sheet is the one `.account-sheet` with a step; the bands sheet an invite lands on shares the class.
  const ACCOUNT_SHEET = `document.querySelector(".account-sheet[data-step]")`;
  const step = () => s.evaluate<string | null>(`${ACCOUNT_SHEET}?.dataset.step ?? null`);
  const sheetWords = async () => (await s.evaluate<string>(`${ACCOUNT_SHEET}?.innerText ?? ""`)).replace(/\s+/g, " ");
  const onStep = (name: string, what: string, ms?: number) =>
    app.until(`${ACCOUNT_SHEET}?.dataset.step === ${js(name)}`, what, ms).catch(async (error) => {
      throw new Error(`${error.message}; the sheet is on ${js(await step())} showing ${js((await sheetWords()).slice(0, 120))}`);
    });

  await check(APP(NAMES.sheet), async () => {
    await launch("offline");
    same(await app.openMenu(), ["Sign in"], "offline launch: Settings offers Sign in");
    await app.pick("Sign in");
    await onStep("start", "the Sign in screen with no signal");
    await net("ok");
    await online();
    await app.until(`document.querySelectorAll(".song-list-actions button").length === 2`, "+ Add a song and Import files after the online event");
    await onStep("account", "the open sheet moving from Sign in to the account", 3000);
    expect(!/Create an account|Sign in with/.test(await sheetWords()), `the sheet offers no sign-in once signed in (${js(await sheetWords())})`);
    await app.click("✕");
    same(await menu(), ["Account", "Friends", "Messages"], "Settings shows the account rows");
  });

  await check(APP(NAMES.invite), async () => {
    await launch("offline", 390, true, BAND_INVITE);
    await onStep("start", "the invite's sheet opening by itself on Sign in with no signal");
    await net("ok");
    await online();
    await app.until(`!${ACCOUNT_SHEET}`, "the invite's sheet closing once the account is back", 3000).catch(async (error) => {
      throw new Error(`${error.message}; the sheet is on ${js(await step())}`);
    });
    await app.until(`!!document.querySelector(".bands-sheet")`, "the band invite landing on the bands sheet");
    same(await s.evaluate<string | null>(`localStorage.getItem(${js(PENDING_INVITE_KEY)})`), null, "the invite is no longer waiting");
    same(await mark(), SAM.userId, "the mark stays Sam's");
  });
}

if (PART !== "node") {
  let site: Site | null = null;
  try {
    site = await openSite(root, "check-session-recover", () => stubBase);
  } catch (error) {
    for (const name of Object.values(NAMES)) {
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

type Hook = { account: { userId: string } | null; setAccount: (account: unknown) => void; checking: boolean; owner: string | null | undefined };
type Real = {
  h: (type: unknown, props: object | null) => unknown;
  createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
  Probe: unknown;
  seen: { account: string | null; checking: boolean; owner: string | null }[];
  hook: { current: Hook | null };
};
type Listener = { type: string; run: (event: object) => void };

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
  const file = join(mkdtempSync(join(tmpdir(), "check-session-recover-")), "probe.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);

  const store = new Map<string, string>();
  const listeners: Listener[] = [];
  const stand = { log: [] as string[] };
  const dom = fakeDom();
  Object.assign(dom.document, {
    getElementById: () => null,
    querySelectorAll: () => [],
    createElementNS: (_: string, name: string) => dom.document.createElement(name),
  });
  const docListeners = (dom.document as unknown as { listeners: Listener[] }).listeners;
  /** The phone's signal bars (navigator.onLine). True on every launch, as for a phone whose network is up. */
  let onLine = true;
  Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, get: () => onLine });
  const listen = (type: string, run: (event: object) => void) => listeners.push({ type, run });
  const unlisten = (type: string, run: (event: object) => void) => {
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
  const noSignal = () => Promise.reject(new TypeError("Failed to fetch"));
  const cutBody = () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"account":{"userId":"u-s'));
        controller.error(new TypeError("network connection was lost"));
      },
    });
    return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "application/json" } }));
  };

  type Call = { path: string; init: RequestInit; at: number };
  let calls: Call[] = [];
  /** The network now: every request gets this answer until the case switches it. */
  let answer: (call: Call) => Promise<Response> = () => new Promise(() => {});
  globalThis.fetch = ((input: string, init: RequestInit = {}) => {
    const call = { path: String(input), init, at: now };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;

  let mounted: ReturnType<Real["createRoot"]> | null = null;
  /** A launch of a phone signed in as Sam (the mark set) whose launch check gets `first`. */
  const launch = async (first: (call: Call) => Promise<Response>, seed: Record<string, string> = { [MARK]: SAM.userId }) => {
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
    docListeners.length = 0;
    onLine = true;
    (dom.document as unknown as { visibilityState: string }).visibilityState = "visible";
    answer = first;
    mounted = real.createRoot(dom.container);
    mounted.render(real.h(real.Probe, null));
    await tick();
  };
  const hook = () => real.hook.current as Hook;
  const state = () => ({ account: hook().account?.userId ?? null, owner: hook().owner ?? null, mark: store.get(MARK) ?? null });
  const writes = () => Object.fromEntries(store);
  const online = async () => {
    for (const each of listeners.filter((listener) => listener.type === "online")) each.run({ type: "online" });
    await tick();
  };
  const visible = async (shown = "visible") => {
    (dom.document as unknown as { visibilityState: string }).visibilityState = shown;
    for (const each of docListeners.filter((listener) => listener.type === "visibilitychange")) each.run({ type: "visibilitychange" });
    await tick();
  };
  const armed = () => ({
    online: listeners.filter((listener) => listener.type === "online").length,
    visibilitychange: docListeners.filter((listener) => listener.type === "visibilitychange").length,
  });
  const retries = () => calls.slice(1);
  /** The retries: each GET /api/me with no body and an abort signal. */
  const retryShape = (what: string, count: number) => {
    same(
      calls.map((call) => `${call.init.method} ${call.path} ${call.init.body === undefined ? "no body" : "body"}`),
      Array(count + 1).fill("GET /api/me no body"),
      `${what}: requests this launch (the launch's and ${count} retries)`,
    );
    expect(calls[0].init.signal === undefined, `${what}: the launch check is today's, with no cap`);
    for (const call of retries()) expect(call.init.signal instanceof AbortSignal, `${what}: each retry carries an abort signal`);
  };
  /** Seen index after the launch check, so the retries' renders can be told apart. */
  const neverWaits = (what: string, from: number) =>
    expect(
      real.seen.slice(from).every((each) => !each.checking),
      `${what}: checking never turns on for a retry (${js(real.seen.slice(from).map((each) => each.checking))})`,
    );
  const OFFLINE_SAM = { account: null, owner: SAM.userId, mark: SAM.userId };
  const SIGNED_IN = { account: SAM.userId, owner: SAM.userId, mark: SAM.userId };
  const SIGNED_OUT = { account: null, owner: null, mark: null };

  await check(NAMES.restores, async () => {
    const shapes: [string, (call: Call) => Promise<Response>][] = [
      ["no signal", noSignal],
      ["airplane mode", () => Promise.reject(new DOMException("The Internet connection appears to be offline.", "NetworkError"))],
      ["a cut-off body", cutBody],
      ["503", () => Promise.resolve(new Response("Service Unavailable", { status: 503 }))],
    ];
    for (const [shape, first] of shapes) {
      for (const via of ["online", "visible"] as const) {
        const what = `${shape}, then ${via === "online" ? "the online event" : "coming back to the screen"}`;
        await launch(first);
        same(state(), OFFLINE_SAM, `${what}: after the launch check`);
        same(hook().checking, false, `${what}: the launch check ended`);
        same(set, [], `${what}: no timer before a retry`);
        same(armed(), { online: 1, visibilitychange: 1 }, `${what}: the retry listeners`);
        const from = real.seen.length;
        answer = () => Promise.resolve(json(200, { account: SAM }));
        if (via === "visible") {
          await visible("hidden");
          same(calls.length, 1, `${what}: going to the background sends nothing`);
          await visible();
        } else await online();
        retryShape(what, 1);
        same(set, ["5000"], `${what}: the retry's 5 second cap`);
        same(state(), SIGNED_IN, `${what}: Sam is back`);
        same(stand.log, [], `${what}: no wipe and no backup change (the mark's backup was on)`);
        same(timers.length, 0, `${what}: the cap is cleared once the reply is in`);
        same(armed(), { online: 0, visibilitychange: 0 }, `${what}: the listeners leave`);
        neverWaits(what, from);
        await online();
        await visible();
        await advance(60_000);
        same(calls.length, 2, `${what}: requests after more events and a minute`);
      }
    }
  });

  await check(NAMES.offline, async () => {
    await launch(noSignal, { [MARK]: SAM.userId, leadSheetsLibrary: js({ songs: [] }) });
    const before = writes();
    const from = real.seen.length;
    for (let i = 0; i < 10; i++) {
      await online();
      await visible();
    }
    retryShape("10 online events and 10 returns", 3);
    same(state(), OFFLINE_SAM, "still offline: owner and mark stay Sam's");
    same(writes(), before, "still offline: this phone's storage");
    same(stand.log, [], "still offline: clearPhone and backup calls");
    same(timers.length, 0, "still offline: timers left waiting");
    same(armed(), { online: 0, visibilitychange: 0 }, "after 3 retries the listeners leave");
    neverWaits("still offline", from);
    await advance(120_000);
    same(calls.length, 4, "still offline: requests after 2 minutes");

    // One at a time: events while a retry is out send nothing more; a hidden screen sends nothing.
    await launch(noSignal);
    answer = () => new Promise(() => {});
    await visible("hidden");
    same(calls.length, 1, "going to the background sends no retry");
    for (let i = 0; i < 5; i++) await online();
    same(calls.length, 2, "5 online events while one retry is out: one retry");
    await advance(5000);
    expect(calls[1].init.signal?.aborted, "the stalled retry is cut at 5 s");
    answer = noSignal;
    await online();
    await online();
    same(calls.length, 4, "the cap counts the cut retry too");
    await online();
    same(calls.length, 4, "no fourth retry");
    same(state(), OFFLINE_SAM, "after the cap: as before");

    // Leaving the screen ends it: the listeners go and a retry that is out is cut.
    await launch(noSignal);
    answer = () => new Promise(() => {});
    await online();
    const out = calls[1].init.signal;
    mounted?.unmount();
    mounted = null;
    await tick();
    same(armed(), { online: 0, visibilitychange: 0 }, "unmounted: the listeners leave");
    expect(out?.aborted, "unmounted: the retry that was out is cut");

    // A launch whose check answered is today's: no listeners at all.
    for (const [what, first] of [
      ["a live session", () => Promise.resolve(json(200, { account: SAM }))],
      ["a launch 401", () => Promise.resolve(json(401, { error: "signed-out" }))],
    ] as const) {
      await launch(first);
      same(armed(), { online: 0, visibilitychange: 0 }, `${what}: no retry listeners`);
      await online();
      same(calls.length, 1, `${what}: an online event sends nothing`);
    }
    await launch(noSignal, {});
    await online();
    same(
      calls.filter((call) => call.init.signal === undefined).length,
      0,
      "with no mark, the probe is the only request (signed-out-session-probe owns it)",
    );
    same(calls.length, 1, "with no mark, an online event sends nothing more");
  });

  await check(NAMES.refused, async () => {
    await launch(() => Promise.resolve(json(401, { error: "signed-out" })));
    const today = { state: state(), log: [...stand.log], store: writes() };
    same({ state: today.state, log: today.log }, { state: OFFLINE_SAM, log: [] }, "a launch 401 ends the session: owner and mark stay, no wipe (session-end-keep-data)");

    await launch(noSignal);
    const from = real.seen.length;
    answer = () => Promise.resolve(json(401, { error: "signed-out" }));
    await online();
    retryShape("retry 401", 1);
    same({ state: state(), log: [...stand.log], store: writes() }, today, "a retry 401 leaves the phone as a launch 401 does");
    same(armed(), { online: 0, visibilitychange: 0 }, "after a 401 the listeners leave");
    neverWaits("retry 401", from);
    await online();
    same(calls.length, 2, "no retry after the 401");
  });

  await check(NAMES.late, async () => {
    // The 5 second cap: a reply at 4 s is used; at 6 s it is cut, or dropped if it ignores the cut.
    await launch(noSignal);
    answer = (call) => after(4000, call.init, () => json(200, { account: SAM }));
    const from = real.seen.length;
    await online();
    await advance(3999);
    same(state(), OFFLINE_SAM, "at 3.999 s the retry is still out");
    neverWaits("a retry out", from);
    await advance(1);
    same(state(), SIGNED_IN, "a 4 second retry reply signs Sam back in");

    for (const heeds of [true, false]) {
      const what = heeds ? "a 6 second retry reply" : "a 6 second retry reply that ignores the cut";
      await launch(noSignal);
      answer = (call) => after(6000, call.init, () => json(200, { account: SAM }), heeds);
      await online();
      await advance(4999);
      expect(!calls[1].init.signal?.aborted, `${what}: still out at 4.999 s`);
      await advance(1);
      expect(calls[1].init.signal?.aborted, `${what}: cut at 5 s`);
      await advance(2000);
      same(state(), OFFLINE_SAM, `${what}: dropped`);
      same(stand.log, [], `${what}: no wipe or backup call`);
      answer = noSignal;
      await online();
      same(calls.length, 3, `${what}: the next online event sends the next retry`);
    }

    // A retry reply after something else decided the account, or after another tab changed the mark, is dropped.
    const meanwhile: [string, () => void, ReturnType<typeof state>, string[]][] = [
      ["a sign-in meanwhile", () => hook().setAccount(ANN), { account: ANN.userId, owner: ANN.userId, mark: ANN.userId }, []],
      ["a sign-out meanwhile", () => hook().setAccount(null), SIGNED_OUT, ["clearPhone"]],
      ["another tab's sign-out", () => store.delete(MARK), { account: null, owner: SAM.userId, mark: null }, []],
      ["another tab's sign-in as Ann", () => store.set(MARK, ANN.userId), { account: null, owner: SAM.userId, mark: ANN.userId }, []],
    ];
    for (const [reply, make] of [
      ["Sam's account", () => json(200, { account: SAM })],
      ["a 401", () => json(401, { error: "signed-out" })],
    ] as const) {
      for (const [what, act, want, log] of meanwhile) {
        const name = `${reply} after ${what}`;
        await launch(noSignal);
        answer = (call) => after(2000, call.init, make);
        await online();
        same(calls.length, 2, `${name}: the retry went out`);
        await advance(1000);
        act();
        await tick();
        await advance(1000);
        same(calls[1].init.signal?.aborted ?? null, false, `${name}: the reply came before the cap`);
        same(state(), want, `${name}: dropped`);
        same(stand.log, log, `${name}: wipe and backup calls (only the sign-out's own)`);
        await online();
        await visible();
        await advance(10_000);
        same(state(), want, `${name}: 10 s and more events later`);
        same(calls.length, 2, `${name}: no retry once the account was decided`);
      }
    }
  });

  await check(NAMES.switches, async () => {
    // The judge's case: 3 switches away and back with no signal, then the signal returns. And 10, as for a long day.
    for (const times of [3, 10]) {
      const what = `${times} app switches with no signal, then the signal returns`;
      await launch(noSignal);
      const from = real.seen.length;
      onLine = false;
      for (let i = 0; i < times; i++) {
        await visible("hidden");
        await visible();
      }
      same(calls.length, 1, `${what}: no request while the phone has no signal`);
      same(armed(), { online: 1, visibilitychange: 1 }, `${what}: the retry listeners stay`);
      same(state(), OFFLINE_SAM, `${what}: as before`);
      answer = () => Promise.resolve(json(200, { account: SAM }));
      onLine = true;
      await online();
      retryShape(what, 1);
      same(state(), SIGNED_IN, `${what}: Sam is back`);
      same(stand.log, [], `${what}: no wipe and no backup change`);
      neverWaits(what, from);
    }

    // Two retries spent with signal bars but no answer; switches with no signal keep the third for the online event.
    await launch(noSignal);
    await online();
    await visible();
    same(calls.length, 3, "two retries with signal bars and no answer");
    onLine = false;
    for (let i = 0; i < 5; i++) {
      await visible("hidden");
      await visible();
    }
    same(calls.length, 3, "5 switches with no signal after them: nothing sent");
    answer = () => Promise.resolve(json(200, { account: SAM }));
    onLine = true;
    await online();
    retryShape("the third retry, kept for the signal", 3);
    same(state(), SIGNED_IN, "the third retry brings Sam back");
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
