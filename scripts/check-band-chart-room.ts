/**
 * check:band-chart-room (band-bar-revert, Terry Nov 29 2026 t848u-t851u). A phone that leads a live gig gets back the
 * slim bar it had before PR #106: Prev · Scroll · Next, as `StageBar` draws it. The chart has most of the screen again, and
 * the corner A− A+ and, while the sheet scrolls, Scroll slower and Scroll faster float over the chart's bottom corners,
 * right on top of that bar.
 *
 * At 360x740, 390x844, 412x915 and 430x932 (mobile, DPR 2 and 3), on an 8-section song, with Scroll off and on:
 *   - the visible chart, from the header's bottom to the bar's top, is at least 70% of the screen's height;
 *   - the bar is at most 1.25 times the pre-#106 `StageBar`, measured here on the 156b186 tree in the same browser;
 *   - no section chips, click row or tools row is in the DOM;
 *   - each corner pair's bottom is 0 to 16 px above the bar's top, the text pair in the left third, the speed pair in the
 *     right third (by their centres), both inside the sheet's box;
 * and Prev and Next on that bar move the band: Sam's phone, following the gig, goes to song 2 and back.
 *
 * The harness is check:gig-corners': the real App in headless Chrome, App's `./gig-live` import wrapped only to hand
 * `useGigStage` stand-in deps, a page-side band room, and a second phone in the same page, Sam, that follows the gig.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { openSite, type Site } from "./chrome.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The tree just before PR #106 (C22 "Stage controls", da2ce97) replaced the leader's `StageBar`. */
const BASE_TREE = "156b186";
const PHONES = [
  { width: 360, height: 740, deviceScaleFactor: 2, mobile: true },
  { width: 390, height: 844, deviceScaleFactor: 3, mobile: true },
  { width: 412, height: 915, deviceScaleFactor: 3, mobile: true },
  { width: 430, height: 932, deviceScaleFactor: 2, mobile: true },
];
const CHART_SHARE = 0.7;
const BAR_GROWTH = 1.25;
const GAP_MAX = 16;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const js = (value: unknown) => JSON.stringify(value);

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  return ok;
}

// ---------------------------------------------------------------- made-up songs

const SECTIONS = ["INTRO", "VERSE 1", "PRE-CHORUS 1", "CHORUS", "VERSE 2", "PRE-CHORUS 2", "CHORUS", "OUTRO"];
const WORDS = ["amber", "bicycle", "canvas", "dandelion", "ember", "fiddle", "granite", "harbor", "ivy", "juniper", "kestrel", "lantern", "meadow"];
const line = (n: number) => ({ chords: "G       C", lyrics: `${WORDS[n % WORDS.length]} ${WORDS[(n * 5 + 2) % WORDS.length]} ${n + 1}` });
const song = (title: string, headings: string[]) => ({
  title,
  artist: "The Test Pressings",
  keyLabel: "G major",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo: 100,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: headings.map((heading, s) => ({ heading, lines: Array.from({ length: 4 }, (_, n) => line(s * 4 + n)) })),
});
const SONGS = [
  { songId: "s_room", song: song("Harbor Lights", SECTIONS), bandTiming: null },
  { songId: "s_next", song: song("Second Song", ["VERSE", "CHORUS"]), bandTiming: null },
  { songId: "s_last", song: song("Third Song", ["VERSE", "CHORUS"]), bandTiming: null },
];

// ---------------------------------------------------------------- the page

const WRAP = `
  import * as real from "./src/gig-live.tsx";
  export const LiveGigStrip = real.LiveGigStrip;
  export const useBandFollow = real.useBandFollow;
  export function useGigStage(args) {
    const out = real.useGigStage({ ...args, deps: window.__deps });
    window.__live = out.live;
    return out;
  }
`;

const HARNESS = `
  import { createRoot } from "react-dom/client";
  import { App } from "./src/App.tsx";
  import { liveGig } from "./src/gig-live-model.ts";
  import { startGig, position } from "./src/gig-state.ts";
  import "./src/styles.css";

  const w = window;
  const GIG = "gig_room";
  const BAND = "band_room";
  const localNow = () => performance.timeOrigin + performance.now();

  const hub = { held: null, sends: [], down: new Set(), rooms: new Map() };
  w.__hub = hub;
  function fakeRoom(me) {
    const listeners = new Set();
    const tell = (m) => [...listeners].forEach((cb) => cb(m));
    const later = (run) => setTimeout(() => { if (!hub.down.has(me)) run(); }, 5);
    const room = {
      get state() { return hub.down.has(me) ? "down" : "open"; },
      send(m) {
        if (hub.down.has(me)) return false;
        if (m.kind === "join-gig") {
          const peers = (you) => ({ kind: "gig", gigId: GIG, you: you + "-sock", leader: hub.held ? hub.held.leader + "-sock" : null, openedAt: 0 });
          later(() => tell(peers(me)));
          if (hub.held && hub.held.leader === me) for (const [who, other] of hub.rooms) if (who !== me) other.hear(peers(who));
        }
        else if (m.kind === "gig-state") later(() => tell({ kind: "gig-state", state: hub.held, at: hub.held ? hub.held.changedAt : null }));
        else if (m.kind === "link" && m.body && m.body.k === "ping") later(() => tell({ kind: "link", from: m.to, body: { k: "pong", n: m.body.n, t0: m.body.t0, band: localNow() }, rx: 0, tx: 0 }));
        else if (m.kind === "gig-op" || m.kind === "gig-start") {
          hub.sends.push({ me, kind: m.kind, op: m.op || null, rev: m.state.rev });
          const newer = !hub.held || m.state.epoch > hub.held.epoch || (m.state.epoch === hub.held.epoch && m.state.rev > hub.held.rev);
          if (newer) hub.held = m.state;
          for (const [who, other] of hub.rooms) if (who !== me) other.hear({ kind: "gig-state", state: hub.held, at: m.at });
        }
        return true;
      },
      listen(cb) { listeners.add(cb); return () => listeners.delete(cb); },
      close() { listeners.clear(); if (hub.rooms.get(me) === room) hub.rooms.delete(me); },
      hear(m) { later(() => tell(m)); },
    };
    hub.rooms.set(me, room);
    later(() => tell({ kind: "hello", you: me + "-sock", peers: [], lineups: [GIG] }));
    return room;
  }

  w.__deps = {
    gigs: async () => [w.__gig],
    pack: async () => w.__pack,
    room: () => fakeRoom(w.__me),
    names: async () => ({ terry: "Terry", mike: "Mike", sam: "Sam", ann: "Ann" }),
    admins: async () => ["ann"],
    screenOn: async () => () => {},
  };

  let mounted = null;
  w.__boot = (cfg) => {
    if (mounted) mounted.unmount();
    if (w.__follower) w.__follower.close();
    w.__follower = null;
    for (const room of [...hub.rooms.values()]) room.close();
    hub.sends = [];
    hub.down = new Set();
    w.__me = cfg.me;
    localStorage.clear();
    localStorage.setItem("leadSheetsTextScale", "1");
    localStorage.setItem("leadSheetsSignedIn", cfg.me);
    w.__pack = { gig: null, songs: cfg.songs, scrollWithLeader: false, secret: null, packRev: 1, expiresAt: null };
    w.__gig = { gigId: GIG, bandId: BAND, setlistId: "set_room", name: "Sunday at the Mill", date: "2026-11-29", lineup: ["terry", "mike", "sam", "ann"], leader: "terry", backup: "mike", route: "auto", status: "live" };
    w.__pack.gig = w.__gig;
    hub.held = startGig({ gigId: GIG, order: cfg.songs.map((s) => s.songId), leader: "terry", admin: "ann", backup: "mike", lineup: ["terry", "mike", "sam", "ann"], route: "auto", scrollAlong: false, now: localNow() });
    history.replaceState(null, "", "#/bands");
    mounted = createRoot(document.getElementById("root"));
    mounted.render(<App />);
  };
  w.__follow = () => {
    w.__follower = liveGig({ me: "sam", gigId: GIG, room: fakeRoom("sam"), stun: [], rows: ["server"] });
  };
  w.__session = () => (w.__live && w.__live.joined ? w.__live.joined.session : null);
  w.__leaderState = () => { const s = w.__session(); return s ? s.view().state : null; };
  w.__followerState = () => (w.__follower ? w.__follower.view().state : null);
  /** The song Sam's phone is on now, as the band's own position reads it. */
  w.__samSong = () => { const s = w.__followerState(); return s ? position(s, localNow()).song.key : null; };
  w.__frames = (n) => new Promise((done) => { const tick = () => (--n <= 0 ? done(null) : requestAnimationFrame(tick)); requestAnimationFrame(tick); });

  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
  const shown = (el) => !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== "hidden";
  w.__look = { rect, shown, box: (selector) => { const el = document.querySelector(selector); return shown(el) ? rect(el) : null; } };
`;

/** App imports "./gig-live"; only that import is swapped, for the wrapper above. */
const wrapLive: Plugin = {
  name: "room-deps",
  setup(b) {
    b.onResolve({ filter: /gig-live(\.tsx)?$/ }, (args) => (args.importer.endsWith("App.tsx") ? { path: "room-wrap", namespace: "room" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "room" }, () => ({ contents: WRAP, resolveDir: root, loader: "tsx" }));
  },
};

/** The pre-#106 `StageBar` alone, as the leading phone's gig sheet drew it: Prev, Scroll, Next, and no caption on a gig. */
const BASE_HARNESS = `
  import { createRoot } from "react-dom/client";
  import { StageBar } from "./src/stage-bar.tsx";
  import "./src/styles.css";
  window.__bootBase = () => {
    const set = { count: 3, index: 0, song: undefined, go: () => {}, caption: null };
    createRoot(document.getElementById("root")).render(
      <div className="app"><div className="scroll" id="sheet-scroll" style={{ flex: 1 }} /><StageBar set={set} canMove={true} scroll={{ on: false, toggle: () => {} }} /></div>,
    );
  };
`;

const LOADERS = { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl" } as const;

async function bundle(contents: string, dir: string, plugins: Plugin[]) {
  const bundled = await build({
    stdin: { contents, resolveDir: dir, loader: "tsx", sourcefile: "room-harness.tsx" },
    bundle: true,
    write: false,
    outdir: join(dir, ".room-harness"),
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    plugins,
    nodePaths: [join(root, "node_modules")],
    loader: LOADERS,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  return {
    script: bundled.outputFiles.find((file) => file.path.endsWith(".js"))!.text,
    css: bundled.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n"),
  };
}

/** Writes `src` and `data` of `commit` into `into`, read through one `git cat-file --batch`, so no tar is needed. */
function extract(commit: string, into: string) {
  const names = execFileSync("git", ["ls-tree", "-r", "--name-only", commit, "--", "src", "data"], { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").filter(Boolean);
  const out = execFileSync("git", ["cat-file", "--batch"], { cwd: root, input: names.map((name) => `${commit}:${name}`).join("\n") + "\n", maxBuffer: 256 << 20 });
  let at = 0;
  for (const name of names) {
    const end = out.indexOf(10, at);
    const size = Number(out.subarray(at, end).toString("utf8").split(" ")[2]);
    const file = join(into, ...name.split("/"));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, out.subarray(end + 1, end + 1 + size));
    at = end + 1 + size + 1;
  }
}

type Box = { x: number; y: number; width: number; height: number; right: number; bottom: number } | null;

async function main() {
  const app = await bundle(HARNESS, root, [wrapLive]);
  const baseTree = mkdtempSync(join(tmpdir(), "mls-band-chart-room-"));
  let base: Awaited<ReturnType<typeof bundle>>;
  try {
    extract(BASE_TREE, baseTree);
    base = await bundle(BASE_HARNESS, baseTree, []);
  } finally {
    rmSync(baseTree, { recursive: true, force: true });
  }
  const site = await openSite(root, "check-band-chart-room");
  try {
    await run(site, app, base);
  } finally {
    await site.close();
  }
}

async function run(site: Site, app: { script: string; css: string }, base: { script: string; css: string }) {
  const { send, evaluate } = site;
  await send("Page.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  /** The app's own page with its script held back gives the harness a real origin, with localStorage, that the app never ran on. */
  async function load(page: { script: string; css: string }) {
    await send("Emulation.setScriptExecutionDisabled", { value: true });
    const loaded = new Promise((resolve) => setTimeout(resolve, 1500));
    await send("Page.navigate", { url: `${site.origin}/?band-chart-room` });
    await loaded;
    await send("Emulation.setScriptExecutionDisabled", { value: false });
    await evaluate(`(() => {
      document.open();
      document.write('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div id="root"></div></body></html>');
      document.close();
      const style = document.createElement("style");
      style.textContent = ${js(page.css)};
      document.head.append(style);
    })()`);
    await send("Runtime.evaluate", { expression: page.script });
  }
  const page = <T>(expression: string) => evaluate<T>(expression);
  const until = async <T>(what: string, read: () => Promise<T>, ok: (value: T) => boolean, timeoutMs = 8000): Promise<T> => {
    const end = Date.now() + timeoutMs;
    let last = await read();
    while (!ok(last)) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${what} (last ${js(last)})`);
      await sleep(40);
      last = await read();
    }
    return last;
  };
  const settle = () => page("window.__frames(4)");
  const box = (selector: string) => page<Box>(`window.__look.box(${js(selector)})`);
  const has = (selector: string) => page<boolean>(`!!document.querySelector(${js(selector)})`);
  const mouse = (type: string, x: number, y: number) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  async function tap(selector: string) {
    const at = await box(selector);
    if (!at) throw new Error(`no ${selector} on screen`);
    const x = at.x + at.width / 2;
    const y = at.y + at.height / 2;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await mouse("mousePressed", x, y);
    await sleep(60);
    await mouse("mouseReleased", x, y);
    await settle();
  }

  // ------------------------------------------------ the pre-#106 bar, measured on the 156b186 tree
  await load(base);
  await page("window.__bootBase()");
  const baseHeight = new Map<number, number>();
  for (const phone of PHONES) {
    await send("Emulation.setDeviceMetricsOverride", phone);
    await sleep(100);
    const nav = await page<number | null>(`document.querySelector(".live-nav")?.getBoundingClientRect().height ?? null`);
    baseHeight.set(phone.width, nav ?? Number.NaN);
  }
  console.log(`       pre-#106 StageBar at ${BASE_TREE}: ${PHONES.map((p) => `${p.width}x${p.height} ${baseHeight.get(p.width)} px`).join(", ")}`);
  check(PHONES.every((p) => (baseHeight.get(p.width) ?? 0) > 0), `the ${BASE_TREE} StageBar was measured at every width (${js([...baseHeight.values()])})`);

  // ------------------------------------------------ the leading phone today
  await load(app);
  const BAR = "[data-stage-bar]";
  const TEXT_PAIR = '.gig-corners [role="group"][aria-label="Text size"]';
  const SPEED_PAIR = '.gig-corners [role="group"][aria-label="Scroll speed"]';
  const NEXT = `${BAR} [aria-label="Next song"]`;
  const PREV = `${BAR} [aria-label="Previous song"]`;
  const PILL = `${BAR} .scroll-pill`;

  async function lead() {
    await page(`window.__boot(${js({ me: "terry", songs: SONGS })})`);
    await until("Join gig on the strip", () => page<boolean>(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent === "Join gig")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent === "Join gig").click()`);
    await until("the click question", () => page<boolean>(`[...document.querySelectorAll(".gig-question button")].some((b) => b.textContent === "Dot only")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent === "Dot only").click()`);
    await until("the gig sheet", () => page<string>("location.hash"), (hash) => hash.startsWith("#/gig/band_room/gig_room/") && !hash.endsWith("/"));
    await until("the sheet", () => has(".sheet .sheet-name"), Boolean);
    await until("Terry's session has the gig state", () => page<unknown>("window.__leaderState()"), (state) => state !== null);
    await until("the stage bar", () => has(BAR), Boolean);
    await page("window.__follow()");
    await until("Sam's phone has the gig state", () => page<unknown>("window.__followerState()"), (state) => state !== null);
    await sleep(300);
    await settle();
  }

  type Room = { vh: number; header: number; barTop: number; barHeight: number; sheet: NonNullable<Box>; paper: { x: number; right: number } | null; text: Box; speed: Box; leftover: string[]; sections: number };
  const measure = () =>
    page<Room>(`(() => {
      const L = window.__look;
      const above = [".song-chrome-bar", ".gig-strip", "#sheet-scroll"].map((s) => document.querySelector(s)).filter(L.shown);
      const header = Math.max(...above.map((el) => (el.id === "sheet-scroll" ? el.getBoundingClientRect().top : el.getBoundingClientRect().bottom)));
      const bar = document.querySelector(${js(BAR)});
      const r = bar ? bar.getBoundingClientRect() : null;
      const paper = document.querySelector(".sheet");
      return {
        vh: innerHeight,
        header,
        barTop: r ? r.top : innerHeight,
        barHeight: r ? r.height : 0,
        sheet: L.rect(document.getElementById("sheet-scroll")),
        paper: paper ? { x: paper.getBoundingClientRect().x, right: paper.getBoundingClientRect().right } : null,
        text: L.box(${js(TEXT_PAIR)}),
        speed: L.box(${js(SPEED_PAIR)}),
        leftover: [".stage-sections", ".stage-click", ".stage-tools"].filter((s) => document.querySelector(s)),
        sections: document.querySelectorAll("#chord-section .chart-section").length,
      };
    })()`);

  const r1 = (n: number) => Math.round(n * 10) / 10;
  const numbers: string[] = [];
  for (const phone of PHONES) {
    await send("Emulation.setDeviceMetricsOverride", phone);
    await lead();
    for (const scrolling of [false, true]) {
      const at = `at ${phone.width}x${phone.height} (DPR ${phone.deviceScaleFactor}), Scroll ${scrolling ? "on" : "off"}`;
      if (scrolling) {
        if (!check(await has(PILL), `${at}: the bar has the Scroll pill`)) continue;
        await tap(PILL);
        await until("the Scroll pill to turn on", () => page<string | null>(`document.querySelector(${js(PILL)}).getAttribute("aria-pressed")`), (on) => on === "true", 3000).catch(() => null);
        await sleep(400);
        await settle();
      }
      const m = await measure();
      const share = (m.barTop - m.header) / m.vh;
      const baseH = baseHeight.get(phone.width)!;
      const gap = (pair: Box) => (pair ? r1(m.barTop - pair.bottom) : null);
      numbers.push(`${at}: viewport h ${m.vh}, header bottom ${r1(m.header)}, bar top ${r1(m.barTop)}, bar h ${r1(m.barHeight)} (base ${baseH}), chart ${(share * 100).toFixed(1)}%, text pair ${js(m.text && [r1(m.text.x), r1(m.text.y), r1(m.text.right), r1(m.text.bottom)])} gap ${gap(m.text)}, speed pair ${js(m.speed && [r1(m.speed.x), r1(m.speed.y), r1(m.speed.right), r1(m.speed.bottom)])} gap ${gap(m.speed)}`);
      check(m.sections === SECTIONS.length, `${at}: the chart shows the 8-section song (${m.sections} sections)`);
      check(share >= CHART_SHARE, `${at}: the visible chart (header bottom ${r1(m.header)} → bar top ${r1(m.barTop)}) is at least 70% of the ${m.vh} px screen (${(share * 100).toFixed(1)}%)`);
      check(m.barHeight > 0 && m.barHeight <= BAR_GROWTH * baseH, `${at}: the bar is at most 1.25 times the pre-#106 StageBar (${r1(m.barHeight)} px against ${baseH} px at ${BASE_TREE}, ${(m.barHeight / baseH).toFixed(2)}x)`);
      check(m.leftover.length === 0, `${at}: no section chips, click row or tools row in the DOM (found ${js(m.leftover)})`);
      const pairs: [string, Box, (centre: number) => boolean, string][] = [
        ["text", m.text, (c) => c < phone.width / 3, "left"],
        ["speed", m.speed, (c) => c > (2 * phone.width) / 3, "right"],
      ];
      for (const [name, pair, third, side] of pairs) {
        if (name === "speed" && !scrolling) {
          check(pair === null, `${at}: with the sheet still there is no speed pair`);
          continue;
        }
        if (!check(pair !== null, `${at}: the ${name} pair is on screen`)) continue;
        const g = m.barTop - pair!.bottom;
        const centre = pair!.x + pair!.width / 2;
        check(g >= 0 && g <= GAP_MAX, `${at}: the ${name} pair's bottom is 0 to 16 px above the bar's top (${r1(g)} px)`);
        check(third(centre), `${at}: the ${name} pair is in the ${side} third (centre ${r1(centre)} of ${phone.width})`);
        const inside = pair!.x >= m.sheet.x && pair!.right <= m.sheet.right && pair!.y >= m.sheet.y && pair!.bottom <= m.sheet.bottom && !!m.paper && pair!.x >= m.paper.x && pair!.right <= m.paper.right;
        check(inside, `${at}: the ${name} pair floats over the chart, inside the sheet's box (${js(pair)} in ${js(m.sheet)}, paper ${js(m.paper)})`);
      }
    }
  }
  for (const words of numbers) console.log(`       ${words}`);

  // ------------------------------------------------ Prev and Next move the band
  await send("Emulation.setDeviceMetricsOverride", PHONES[1]);
  await lead();
  await until("Sam's band clock", () => page<string | null>("window.__samSong()"), (key) => key !== null, 20_000).catch(() => null);
  const samBefore = await page<string | null>("window.__samSong()");
  check(await has(NEXT), `the leader's bar has Next (${NEXT})`);
  if (await has(NEXT)) {
    await tap(NEXT);
    const two = await until("Sam's phone on song 2", () => page<string | null>("window.__samSong()"), (key) => key === "s_next", 5000).catch(() => page<string | null>("window.__samSong()"));
    check(samBefore === "s_room" && two === "s_next", `a tap on Next moves the band: Sam's phone goes from song 1 to song 2 (${samBefore} → ${two})`);
    await until("the leader on song 2", () => page<string>(`document.querySelector(".shell-title")?.textContent ?? ""`), (words) => words.startsWith("2 of 3"), 5000).catch(() => null);
    await settle();
    await sleep(300);
    if (check(await has(PREV), `the leader's bar has Prev (${PREV})`)) {
      await tap(PREV);
      const one = await until("Sam's phone back on song 1", () => page<string | null>("window.__samSong()"), (key) => key === "s_room", 5000).catch(() => page<string | null>("window.__samSong()"));
      check(one === "s_room", `a tap on Prev moves the band back: Sam's phone is on song 1 again (${one})`);
    }
  }
}

await main().catch((error) => {
  failures += 1;
  console.log(`FAIL check:band-chart-room could not run: ${(error as Error).stack ?? error}`);
});
if (failures > 0) {
  console.log(`check:band-chart-room: ${failures} FAIL`);
  process.exit(1);
}
console.log("check:band-chart-room passed");
