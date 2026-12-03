import { deepStrictEqual } from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import type { Song } from "../src/types.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};

const baseRef = process.argv[2];
if (!baseRef) {
  console.error("Usage: node --experimental-strip-types scripts/compare-builds.ts <base-ref>");
  process.exit(1);
}

const js = (value: unknown) => JSON.stringify(value);
const THEMES = ["stage", "day", "contrast"] as const;
const WIDTHS = [360, 390] as const;
const HEIGHT = 844;
const TEMPO_SONG = 801;
const NO_TEMPO_SONG = 802;
const LIBRARY_KEY = "leadSheetsLibraryV2";
const THEME_KEY = "leadSheetsTheme";
const SIGNED_IN_KEY = "leadSheetsSignedIn";

const makeSong = (id: number, title: string, tempo: number | null): Song => ({
  id,
  title,
  artist: "The Tin Lanterns",
  keyLabel: "D major",
  keyRoot: "D",
  keyMode: "major",
  keyNote: "",
  tempo,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 180,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [
    {
      heading: "Verse 1",
      lines: [
        { chords: "D       G", lyrics: "Pebbles on a paper road" },
        { chords: "A       D", lyrics: "Lanterns hum a borrowed tune" },
      ],
    },
    {
      heading: "Chorus",
      lines: [{ chords: "G       D", lyrics: "Round and round the window goes" }],
    },
  ],
});

const SEEDED_RAW_SONGS = [makeSong(TEMPO_SONG, "Paper Road", 96), makeSong(NO_TEMPO_SONG, "Borrowed Tune", null)];
let SEEDED_SONGS: unknown[] = [];

let failures = 0;
function report(ok: boolean, name: string, detail = "no difference") {
  if (!ok) failures += 1;
  const line = detail.split("\n")[0];
  console.log(ok ? `ok   ${name}: ${line}` : `FAIL ${name}: ${line}`);
}

function archiveTree(ref: string, into: string) {
  const paths = ["src", "public", "data", "index.html", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "scripts"];
  const tar = execFileSync("git", ["archive", "--format=tar", ref, ...paths], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  execFileSync("tar", ["-x", "-f", "-"], { cwd: into, input: tar });
  symlinkSync(join(root, "node_modules"), join(into, "node_modules"), "junction");
}

function buildApp(treeDir: string, outDir: string) {
  const viteBin = join(root, "node_modules", "vite", "bin", "vite.js");
  execFileSync(process.execPath, [viteBin, "build", "--outDir", outDir, "--emptyOutDir"], {
    cwd: treeDir,
    env: { ...process.env, MLS_BUILD_ID: "compare" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function bundleModule(file: string): Promise<Record<string, any>> {
  const result = await esbuild({ entryPoints: [file], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString("base64")}`);
}

function runG3(baseMod: Record<string, any>, branchMod: Record<string, any>) {
  const sharedFunctions = Object.keys(baseMod)
    .filter((k) => typeof baseMod[k] === "function" && typeof branchMod[k] === "function")
    .sort();
  const sharedConstants = Object.keys(baseMod)
    .filter((k) => typeof baseMod[k] !== "function" && k in branchMod)
    .sort();

  const expectedFns = [
    "beatDotState",
    "clampMetronomeBpm",
    "clampSpeakerDelayMs",
    "clampSyncOffsetMs",
    "clickOf",
    "initialMetronomeBpm",
    "isHighLatencyOutput",
    "metronomeBeatSeconds",
    "metronomePadAction",
    "modeOf",
    "nextMode",
    "openingMode",
    "parseMetronomePrefs",
  ];
  for (const name of expectedFns) {
    if (!sharedFunctions.includes(name)) {
      throw new Error(`expected pure function ${name} missing from base or branch src/metronome.ts`);
    }
  }
  for (const name of sharedConstants) {
    deepStrictEqual(branchMod[name], baseMod[name], `constant ${name} differs`);
  }

  let seed = 0x5eed1234;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];

  const MODES = ["off", "sound", "dot", "both"] as const;
  const BPM_EDGES = [-10, 0, 29, 29.4, 29.5, 30, 31, 96, 299, 300, 300.5, 301, 500, NaN, Infinity, -Infinity];
  const SYNC_EDGES = [-100, -55, -51, -50, -49, -45, -1, 0, 5, 10, 395, 399, 400, 401, 405, 500];
  const SPEAKER_EDGES = [-20, -5, -1, 0, 1, 2.5, 5, 10, 295, 299, 300, 301, 305, 400];
  const TAP_EDGES = [-10, 0, 1, 349, 350, 351, 1000, null];
  const FLASH_EDGES = [-0.1, 0, 0.05, 0.099, 0.1, 0.101, 0.5, null];
  const LATENCY_EDGES = [-1, 0, 0.05, 0.099, 0.1, 0.101, 0.25];
  const LABELS = [[], ["Built-in Speaker"], ["AirPods Pro"], ["Bluetooth Audio"], ["Studio Beats"], ["Galaxy Buds"], ["USB DAC"]];
  const JUNK: unknown[] = [true, false, 0, 1, -50, -51, 30, 300, 301, 400, 401, -5, 7, 15, 123.456, NaN, Infinity, -Infinity, "on", "off", "auto", "true", "", null, undefined, {}, []];
  const FIELDS = ["indicator", "sound", "syncMode", "syncOffsetMs", "speakerDelayMs", "startWithSong", "playing", "mode", "bpm"];

  const COUNT = 600;
  for (let i = 0; i < COUNT; i += 1) {
    const bpmVal = i < BPM_EDGES.length ? BPM_EDGES[i] : Math.floor(random() * 400) - 40;
    const tempoVal = random() < 0.15 ? null : bpmVal;
    deepStrictEqual(branchMod.initialMetronomeBpm(tempoVal), baseMod.initialMetronomeBpm(tempoVal), `input ${i}: initialMetronomeBpm(${js(tempoVal)})`);
    deepStrictEqual(branchMod.clampMetronomeBpm(bpmVal), baseMod.clampMetronomeBpm(bpmVal), `input ${i}: clampMetronomeBpm(${js(bpmVal)})`);
    if (Number.isFinite(bpmVal)) {
      deepStrictEqual(branchMod.metronomeBeatSeconds(bpmVal), baseMod.metronomeBeatSeconds(bpmVal), `input ${i}: metronomeBeatSeconds(${js(bpmVal)})`);
    }

    const detail = Math.floor(random() * 3);
    const msSince = i < TAP_EDGES.length ? TAP_EDGES[i] : random() < 0.2 ? null : Math.floor(random() * 600) - 20;
    const hasBpm = random() < 0.5;
    deepStrictEqual(branchMod.metronomePadAction(detail, msSince, hasBpm), baseMod.metronomePadAction(detail, msSince, hasBpm), `input ${i}: metronomePadAction`);

    const flash = i < FLASH_EDGES.length ? FLASH_EDGES[i] : random() < 0.2 ? null : random() * 0.3;
    deepStrictEqual(branchMod.beatDotState(flash), baseMod.beatDotState(flash), `input ${i}: beatDotState(${js(flash)})`);

    const mode = pick(MODES);
    deepStrictEqual(branchMod.nextMode(mode), baseMod.nextMode(mode), `input ${i}: nextMode(${mode})`);
    deepStrictEqual(branchMod.clickOf(mode), baseMod.clickOf(mode), `input ${i}: clickOf(${mode})`);
    const pair = { sound: random() < 0.5, indicator: random() < 0.5 };
    deepStrictEqual(branchMod.modeOf(pair), baseMod.modeOf(pair), `input ${i}: modeOf(${js(pair)})`);
    const openPrefs = { ...pair, startWithSong: random() < 0.5 };
    const hasTempo = random() < 0.5;
    const mayStart = random() < 0.5;
    deepStrictEqual(branchMod.openingMode(openPrefs, hasTempo, mayStart), baseMod.openingMode(openPrefs, hasTempo, mayStart), `input ${i}: openingMode`);

    const syncMs = i < SYNC_EDGES.length ? SYNC_EDGES[i] : Math.floor(random() * 600) - 100;
    deepStrictEqual(branchMod.clampSyncOffsetMs(syncMs), baseMod.clampSyncOffsetMs(syncMs), `input ${i}: clampSyncOffsetMs(${syncMs})`);

    const speakerMs = i < SPEAKER_EDGES.length ? SPEAKER_EDGES[i] : Math.floor(random() * 450) - 50;
    deepStrictEqual(branchMod.clampSpeakerDelayMs(speakerMs), baseMod.clampSpeakerDelayMs(speakerMs), `input ${i}: clampSpeakerDelayMs(${speakerMs})`);

    const stored: Record<string, unknown> = {};
    for (const field of FIELDS) {
      if (random() < 0.65) stored[field] = pick(JUNK);
    }
    if (i < SYNC_EDGES.length) stored.syncOffsetMs = SYNC_EDGES[i];
    if (i < SPEAKER_EDGES.length) stored.speakerDelayMs = SPEAKER_EDGES[i];
    const input = random() < 0.1 ? pick(JUNK) : stored;
    deepStrictEqual(branchMod.parseMetronomePrefs(input), baseMod.parseMetronomePrefs(input), `input ${i}: parseMetronomePrefs(${js(input)})`);

    const latency = i < LATENCY_EDGES.length ? LATENCY_EDGES[i] : random() * 0.25;
    const labels = pick(LABELS);
    deepStrictEqual(branchMod.isHighLatencyOutput(latency, labels), baseMod.isHighLatencyOutput(latency, labels), `input ${i}: isHighLatencyOutput`);
  }
}

interface BuildServer {
  origin: string;
  setSignedIn(on: boolean): void;
  close(): Promise<void>;
}

async function startBuildServer(distDir: string): Promise<BuildServer> {
  let signedIn = false;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (pathname === "/api/me") {
      if (signedIn) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ account: { userId: "compare-user", handle: "pat", displayName: "Pat Player", ways: [] } }));
      } else {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "unauthorized" }));
      }
      return;
    }
    if (pathname === "/api/auth/config") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ google: false, password: true }));
      return;
    }
    if (pathname === "/api/backup") {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "failed" }));
      return;
    }
    if (pathname.startsWith("/api/")) {
      res.writeHead(signedIn ? 200 : 401, { "content-type": "application/json" });
      res.end(JSON.stringify(signedIn ? { bands: [], chats: [], friends: [], gigs: [], messages: [], rooms: [], unread: 0 } : { error: "unauthorized" }));
      return;
    }
    const file = join(distDir, pathname === "/" ? "index.html" : pathname);
    try {
      const body = readFileSync(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    setSignedIn(on: boolean) {
      signedIn = on;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

interface ChromeSession {
  send(method: string, params?: object): Promise<any>;
  evaluate<T>(expression: string): Promise<T>;
  close(): Promise<void>;
}

async function launchChrome(): Promise<ChromeSession> {
  const profile = mkdtempSync(join(tmpdir(), "mls-compare-chrome-"));
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--autoplay-policy=no-user-gesture-required",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const endpoint = await new Promise<string>((resolve, reject) => {
    let log = "";
    chrome.stderr.on("data", (chunk) => {
      log += chunk;
      const match = log.match(/DevTools listening on (ws:\S+)/);
      if (match) resolve(match[1]);
    });
    chrome.on("exit", () => reject(new Error(`Chrome exited before DevTools was up:\n${log}`)));
  });

  const socket = new WebSocket(endpoint);
  await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
  const pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  socket.addEventListener("message", (event) => {
    const msg = JSON.parse(String(event.data));
    const waiter = pending.get(msg.id);
    if (!waiter) return;
    pending.delete(msg.id);
    if (msg.error) waiter.reject(new Error(msg.error.message));
    else waiter.resolve(msg.result);
  });
  let nextId = 0;
  let sessionId: string | undefined;
  const send = (method: string, params: object = {}): Promise<any> => {
    const id = (nextId += 1);
    socket.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  };
  const evaluate = async <T>(expression: string): Promise<T> => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value as T;
  };
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  sessionId = (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  await send("Page.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      window.__errors = [];
      const origErr = console.error.bind(console);
      console.error = (...args) => { __errors.push(args.map((a) => (a instanceof Error ? a.stack || a.message : String(a))).join(" ")); origErr(...args); };
      addEventListener("error", (e) => __errors.push(String(e.message)));
      addEventListener("unhandledrejection", (e) => __errors.push(String(e.reason)));
      window.__inflight = 0;
      const realFetch = window.fetch;
      window.fetch = function (...args) {
        window.__inflight += 1;
        return realFetch.apply(this, args).finally(() => { window.__inflight -= 1; });
      };
      window.__failSet = false;
      const realSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.__failSet && this === window.localStorage) throw new DOMException("full", "QuotaExceededError");
        return realSet.call(this, key, value);
      };
    })()`,
  });

  return {
    send,
    evaluate,
    close: async () => {
      socket.close();
      chrome.kill();
      await new Promise((resolve) => {
        if (chrome.exitCode !== null || chrome.signalCode !== null) return resolve(null);
        const timer = setTimeout(resolve, 10_000);
        chrome.once("exit", () => resolve(clearTimeout(timer)));
      });
      try {
        rmSync(profile, { recursive: true, force: true, maxRetries: 10 });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== "EPERM" && code !== "EBUSY") throw error;
        console.error(`WARN leftover temp folder ${profile}: ${code}`);
      }
    },
  };
}

interface ElementSnapshot {
  tag: string;
  role: string;
  name: string;
  states: Record<string, string | boolean | null>;
  text: string;
  box: { x: number; y: number; w: number; h: number };
  textBoxes: number[][];
}

interface StopSnapshot {
  elements: ElementSnapshot[];
  screenshots: Buffer[];
}

const SNAPSHOT_FN = `((scopeSelector) => {
  const root = scopeSelector ? document.querySelector(scopeSelector) : document.body;
  if (!root) return null;
  const textById = (id) => document.getElementById(id)?.textContent?.trim() ?? "";
  const implicitRole = (el) => {
    const tag = el.tagName;
    if (tag === "DIALOG") return "dialog";
    if (tag === "BUTTON") return "button";
    if (tag === "A" && el.hasAttribute("href")) return "link";
    if (tag === "INPUT") {
      if (el.type === "checkbox") return "checkbox";
      if (el.type === "radio") return "radio";
      return "textbox";
    }
    if (tag === "SECTION" && (el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby"))) return "region";
    if (/^H[1-6]$/.test(tag)) return "heading";
    return "";
  };
  const nameOf = (el) => {
    const labelled = el.getAttribute("aria-labelledby");
    if (labelled) return labelled.split(/\\s+/).map(textById).join(" ").trim();
    const label = el.getAttribute("aria-label");
    if (label !== null) return label.trim();
    if (el.tagName === "INPUT" && el.closest("label")) return el.closest("label").textContent.trim().replace(/\\s+/g, " ");
    return "";
  };
  const round = (n) => Math.round(n * 10) / 10;
  const nodes = [root, ...root.querySelectorAll("*")];
  const elements = [];
  for (const el of nodes) {
    if (el.tagName === "SCRIPT" || el.tagName === "STYLE") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const textNodes = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE);
    const directText = textNodes
      .map((n) => n.textContent)
      .join("")
      .trim()
      .replace(/\\s+/g, " ");
    const textBoxes = [];
    for (const node of textNodes) {
      if (!node.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const t of range.getClientRects()) textBoxes.push([round(t.x), round(t.y), round(t.width), round(t.height)]);
    }
    elements.push({
      tag: el.tagName,
      role: el.getAttribute("role") ?? implicitRole(el),
      name: nameOf(el),
      states: {
        checked: "checked" in el ? Boolean(el.checked) : null,
        disabled: "disabled" in el ? Boolean(el.disabled) : null,
        open: el.tagName === "DIALOG" ? Boolean(el.open) : null,
        ariaChecked: el.getAttribute("aria-checked"),
        ariaPressed: el.getAttribute("aria-pressed"),
        ariaExpanded: el.getAttribute("aria-expanded"),
        ariaModal: el.getAttribute("aria-modal"),
        ariaCurrent: el.getAttribute("aria-current"),
        dataState: el.getAttribute("data-state"),
        focused: document.activeElement === el,
      },
      text: directText,
      box: { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height) },
      textBoxes,
    });
  }
  const clip = scopeSelector ? root.getBoundingClientRect() : null;
  return {
    elements,
    clip: clip ? { x: Math.max(0, clip.x), y: Math.max(0, clip.y), width: clip.width, height: clip.height, scale: 1 } : null,
  };
})`;

async function until(chrome: ChromeSession, expr: string, what: string, timeoutMs = 12_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await chrome.evaluate<boolean>(expr)) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  const snap = await chrome.evaluate<string>(`JSON.stringify({ href: location.href, theme: document.documentElement.dataset.theme, errors: window.__errors, body: document.body?.textContent?.slice(0, 300) ?? null })`);
  throw new Error(`timed out waiting for ${what}: ${snap}`);
}

async function flushPaint(chrome: ChromeSession) {
  await chrome.evaluate<void>(`(async () => {
    while (document.readyState !== "complete") await new Promise((r) => setTimeout(r, 10));
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(r));
  })()`);
}

/** Waits until the page has no request in flight and two pictures in a row are the same, so a late answer cannot land between the snapshot and the screenshot. */
async function settle(chrome: ChromeSession, what: string, timeoutMs = 12_000) {
  await until(chrome, `window.__inflight === 0`, `${what}: requests to finish`, timeoutMs);
  const deadline = Date.now() + timeoutMs;
  let last = (await chrome.send("Page.captureScreenshot", { format: "png" })).data as string;
  while (Date.now() < deadline) {
    await flushPaint(chrome);
    const next = (await chrome.send("Page.captureScreenshot", { format: "png" })).data as string;
    if (next === last && (await chrome.evaluate<boolean>(`window.__inflight === 0`))) return;
    last = next;
  }
  throw new Error(`${what}: the picture did not settle`);
}

async function capture(chrome: ChromeSession, scopeSelector: string | null = null): Promise<StopSnapshot> {
  await flushPaint(chrome);
  // The text caret blinks on a timer, so it is hidden while the pictures are taken; focus is still in the element states.
  await chrome.evaluate<void>(`(() => {
    const style = document.createElement("style");
    style.id = "compare-builds-caret";
    style.textContent = "* { caret-color: transparent !important; }";
    document.head.append(style);
  })()`);
  await settle(chrome, scopeSelector ?? "page");
  const data = await chrome.evaluate<{ elements: ElementSnapshot[]; clip: { x: number; y: number; width: number; height: number; scale: number } | null } | null>(
    `(${SNAPSHOT_FN})(${js(scopeSelector)})`,
  );
  if (!data) throw new Error(`missing scope ${scopeSelector ?? "body"}`);
  const shoot = async () => {
    const shot = await chrome.send("Page.captureScreenshot", { format: "png", ...(data.clip ? { clip: data.clip } : {}) });
    return Buffer.from(shot.data, "base64");
  };
  const screenshots = [await shoot()];
  // Rows below the fold of a sheet or panel are shown by scrolling each scroll box inside a dialog one screen at a time.
  const scrollers = `(() => {
    const root = ${js(scopeSelector)} ? document.querySelector(${js(scopeSelector)}) : document.body;
    const inDialogs = [...root.querySelectorAll("dialog, [role=dialog]")].flatMap((d) => [d, ...d.querySelectorAll("*")]);
    return [...new Set(inDialogs)].filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1);
  })()`;
  const starts = await chrome.evaluate<number[]>(`${scrollers}.map((el) => el.scrollTop)`);
  for (let s = 0; s < starts.length; s += 1) {
    for (let step = 1; ; step += 1) {
      const more = await chrome.evaluate<boolean>(`(() => {
        const el = ${scrollers}[${s}];
        const end = el.scrollHeight - el.clientHeight;
        if (el.scrollTop >= end) return false;
        el.scrollTo({ top: Math.min(end, ${step} * el.clientHeight), behavior: "instant" });
        return true;
      })()`);
      if (!more) break;
      await flushPaint(chrome);
      screenshots.push(await shoot());
    }
    await chrome.evaluate<void>(`${scrollers}[${s}].scrollTo({ top: ${starts[s]}, behavior: "instant" })`);
  }
  await chrome.evaluate<void>(`document.getElementById("compare-builds-caret")?.remove()`);
  await flushPaint(chrome);
  return { elements: data.elements, screenshots };
}

async function prepareOrigin(chrome: ChromeSession, server: BuildServer, theme: string, signedIn: boolean) {
  server.setSignedIn(signedIn);
  await chrome.send("Page.navigate", { url: `${server.origin}/#/songs` });
  await until(chrome, `document.readyState === "complete" && !!document.querySelector(".shell-header")`, "app boot");
  await chrome.evaluate<void>(`(() => {
    window.__failSet = false;
    const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}) || "{}");
    lib.songs = [...(lib.songs || []).filter((each) => each.id !== ${TEMPO_SONG} && each.id !== ${NO_TEMPO_SONG}), ...${js(SEEDED_SONGS)}];
    lib.lastSongId = Math.max(lib.lastSongId || 0, ${NO_TEMPO_SONG});
    localStorage.clear();
    localStorage.setItem(${js(THEME_KEY)}, ${js(theme)});
    localStorage.setItem(${js(LIBRARY_KEY)}, JSON.stringify(lib));
    if (${js(signedIn)}) localStorage.setItem(${js(SIGNED_IN_KEY)}, "compare-user");
  })()`);
  await chrome.send("Page.navigate", { url: "about:blank" });
  await until(chrome, `location.href === "about:blank"`, "blank reset");
}

async function captureBuildStops(chrome: ChromeSession, server: BuildServer): Promise<Map<string, StopSnapshot>> {
  const results = new Map<string, StopSnapshot>();
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      await chrome.send("Emulation.setDeviceMetricsOverride", { width, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
      const label = (stop: string) => `${stop} (${theme}, ${width}px)`;

      // 1. Settings panel signed out
      await prepareOrigin(chrome, server, theme, false);
      await chrome.send("Page.navigate", { url: `${server.origin}/#/settings/songs` });
      await until(chrome, `document.readyState === "complete" && document.documentElement.dataset.theme === ${js(theme)} && !!document.querySelector("dialog.settings-panel")`, "settings signed out");
      results.set(label("settings-signed-out"), await capture(chrome));

      // 2. Settings panel with not-saved line showing
      await chrome.evaluate<void>(`(() => {
        window.__failSet = true;
        const btn = [...document.querySelectorAll("dialog.settings-panel [role=group][aria-label=Theme] button")].find((b) => b.getAttribute("aria-pressed") === "true");
        btn?.click();
      })()`);
      await until(chrome, `!!document.querySelector("dialog.settings-panel .settings-error[role=alert]")`, "not-saved alert");
      results.set(label("settings-not-saved"), await capture(chrome));

      // 3. Connection screen (opened from Settings panel)
      await chrome.evaluate<void>(`(() => {
        window.__failSet = false;
        const btn = [...document.querySelectorAll("dialog.settings-panel button")].find((b) => b.textContent.trim().startsWith("Connection"));
        btn?.click();
      })()`);
      await until(chrome, `!!document.querySelector(".account-sheet .gig-plan-route label")`, "connection screen");
      results.set(label("connection"), await capture(chrome));

      // 4. Settings panel signed in
      await prepareOrigin(chrome, server, theme, true);
      await chrome.send("Page.navigate", { url: `${server.origin}/#/settings/songs` });
      await until(
        chrome,
        `document.documentElement.dataset.theme === ${js(theme)} && /Signed in as Pat Player/.test(document.querySelector("dialog.settings-panel")?.textContent ?? "") && !!document.querySelector("dialog.settings-panel [role=group][aria-label=Account] [role=status]")`,
        "settings signed in",
      );
      results.set(label("settings-signed-in"), await capture(chrome));

      // 5. Settings panel over a song
      await prepareOrigin(chrome, server, theme, false);
      await chrome.send("Page.navigate", { url: `${server.origin}/#/settings/song/${TEMPO_SONG}` });
      await until(
        chrome,
        `document.documentElement.dataset.theme === ${js(theme)} && !!document.querySelector("dialog.settings-panel") && !!document.querySelector(".sheet")`,
        "settings over song",
      );
      results.set(label("settings-over-song"), await capture(chrome));

      // 6. Control row in each metronome state (off, sound, dot, both) + 7. Metronome sheet (with tempo)
      await chrome.send("Page.navigate", { url: `${server.origin}/#/song/${TEMPO_SONG}` });
      await until(chrome, `document.querySelector(".controls .metronome-pill")?.dataset.state === "off" && !!document.querySelector(".controls .metronome-bpm")`, "song with tempo");
      for (const expectedState of ["off", "sound", "dot", "both"] as const) {
        if (expectedState !== "off") {
          await chrome.evaluate<void>(`document.querySelector(".controls .metronome-pill").click()`);
          await until(chrome, `document.querySelector(".controls .metronome-pill")?.dataset.state === ${js(expectedState)}`, `metronome state ${expectedState}`);
        }
        results.set(label(`controls-${expectedState}`), await capture(chrome, ".controls"));
      }
      // Step back to off before opening Tempo sheet so live beat dot doesn't flash in the sheet screenshot
      await chrome.evaluate<void>(`document.querySelector(".controls .metronome-pill").click()`);
      await until(chrome, `document.querySelector(".controls .metronome-pill")?.dataset.state === "off"`, "metronome off");
      await chrome.evaluate<void>(`document.querySelector(".controls .metronome-bpm").click()`);
      await until(chrome, `!!document.querySelector(".metronome-sheet[role=dialog]")`, "metronome sheet with tempo");
      results.set(label("metronome-sheet-tempo"), await capture(chrome));

      // 8. Metronome sheet for a song with no tempo
      await chrome.send("Page.navigate", { url: `${server.origin}/#/song/${NO_TEMPO_SONG}` });
      await until(chrome, `!!document.querySelector(".controls .metronome-pill") && !document.querySelector(".controls .metronome-bpm")`, "song with no tempo");
      await chrome.evaluate<void>(`document.querySelector(".controls .metronome-pill").click()`);
      await until(chrome, `!!document.querySelector(".metronome-sheet[role=dialog]") && document.activeElement?.classList.contains("metro-input")`, "metronome sheet no tempo");
      results.set(label("metronome-sheet-no-tempo"), await capture(chrome));
    }
  }
  return results;
}

function compareStop(base: StopSnapshot, branch: StopSnapshot): string | null {
  if (base.elements.length !== branch.elements.length) {
    return `element count differs (base ${base.elements.length}, branch ${branch.elements.length})`;
  }
  for (let i = 0; i < base.elements.length; i += 1) {
    const a = base.elements[i];
    const b = branch.elements[i];
    if (a.tag !== b.tag || a.role !== b.role || a.name !== b.name || a.text !== b.text) {
      return `element #${i} differs: base=${js({ tag: a.tag, role: a.role, name: a.name, text: a.text })} branch=${js({ tag: b.tag, role: b.role, name: b.name, text: b.text })}`;
    }
    if (js(a.states) !== js(b.states)) {
      return `element #${i} (${a.tag} ${a.name || a.text}) states differ: base=${js(a.states)} branch=${js(b.states)}`;
    }
    if (a.box.x !== b.box.x || a.box.y !== b.box.y || a.box.w !== b.box.w || a.box.h !== b.box.h) {
      return `element #${i} (${a.tag} ${a.name || a.text}) box differs: base=${js(a.box)} branch=${js(b.box)}`;
    }
    if (js(a.textBoxes) !== js(b.textBoxes)) {
      return `element #${i} (${a.tag} ${a.name || a.text}) text boxes differ: base=${js(a.textBoxes)} branch=${js(b.textBoxes)}`;
    }
  }
  if (base.screenshots.length !== branch.screenshots.length) {
    return `screenshot count differs (base ${base.screenshots.length}, branch ${branch.screenshots.length})`;
  }
  for (let i = 0; i < base.screenshots.length; i += 1) {
    if (Buffer.compare(base.screenshots[i], branch.screenshots[i]) !== 0) {
      return `screenshot ${i + 1} of ${base.screenshots.length} differs (base ${base.screenshots[i].length} bytes, branch ${branch.screenshots[i].length} bytes)`;
    }
  }
  return null;
}

const work = mkdtempSync(join(tmpdir(), "mls-compare-builds-"));
const baseTree = join(work, "base-tree");
const baseDist = join(work, "base-dist");
const branchDist = join(work, "branch-dist");
let baseServer: BuildServer | null = null;
let branchServer: BuildServer | null = null;
let chrome: ChromeSession | null = null;

try {
  mkdirSync(baseTree, { recursive: true });
  archiveTree(baseRef, baseTree);

  const storageMod = await bundleModule(join(root, "src", "storage.ts"));
  SEEDED_SONGS = SEEDED_RAW_SONGS.map((song) => storageMod.songToStored(song));

  // G3: pure functions in src/metronome.ts
  try {
    const baseMod = await bundleModule(join(baseTree, "src", "metronome.ts"));
    const branchMod = await bundleModule(join(root, "src", "metronome.ts"));
    runG3(baseMod, branchMod);
    report(true, "G3 metronome pure functions (600 seeded inputs)");
  } catch (error) {
    report(false, "G3 metronome pure functions (600 seeded inputs)", error instanceof Error ? error.message : String(error));
  }

  // G1: build both trees and compare every stop in one Chrome
  buildApp(baseTree, baseDist);
  buildApp(root, branchDist);

  baseServer = await startBuildServer(baseDist);
  branchServer = await startBuildServer(branchDist);
  chrome = await launchChrome();

  const baseStops = await captureBuildStops(chrome, baseServer);
  const branchStops = await captureBuildStops(chrome, branchServer);

  for (const [name, baseSnap] of baseStops) {
    const branchSnap = branchStops.get(name);
    if (!branchSnap) {
      report(false, `G1 ${name}`, "missing in branch capture");
      continue;
    }
    const diff = compareStop(baseSnap, branchSnap);
    report(diff === null, `G1 ${name}`, diff ?? "no difference");
  }
} finally {
  if (chrome) await chrome.close();
  if (baseServer) await baseServer.close();
  if (branchServer) await branchServer.close();
  try {
    rmSync(work, { recursive: true, force: true, maxRetries: 10 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== "EPERM" && code !== "EBUSY") throw error;
    console.error(`WARN leftover temp folder ${work}: ${code}`);
  }
}

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed: no difference");
