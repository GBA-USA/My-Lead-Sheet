/**
 * check:leader-drawer (Terry t855u, Nov 29 2026). The phone that leads a live gig keeps the slim bar (Prev · Scroll · Next)
 * and gets a quiet pull-up drawer for the stage controls: section chips, Count in, Stop, − bpm +, Order, Lock and •••.
 *
 * At 360x740, 390x844, 412x915 and 430x932 (mobile, DPR 2 and 3), on an 8-section song, with Scroll off and on:
 *   - closed: the drawer starts closed and never opens by itself; the visible chart (header bottom → bar top) is at least
 *     70% of the screen; a "Stage controls" handle sits just above the Scroll pill, within 8 px of the bar's centre and
 *     between the two corner pairs; each corner pair's bottom is 0 to 16 px above the bar's top and does not move;
 *   - open: the drawer is at most 40% of the screen's height, every control in it is on screen, at least 44 px, and the
 *     one a tap at its centre reaches; the bar and the corner pairs stay where they were;
 *   - a tap on the handle and a touch swipe up open it, a tap and a touch swipe down close it.
 * Then, at 390x844 with Sam's phone following: hold to confirm still holds (a tap sends nothing), and section, countIn,
 * tempo, stop, undo, reorder, setBackup, handOff and, from the admin's •••, takeOver each go out through the gig's own
 * `send()` and reach Sam's phone; Lock leaves the handle, and a locked drawer has only Count in, Stop and Hold to unlock.
 *
 * The harness is check:band-chart-room's: the real App in headless Chrome, App's `./gig-live` import wrapped only to
 * hand `useGigStage` stand-in deps, a page-side band room, and a second phone in the same page, Sam, that follows the gig.
 * LEADER_DRAWER_SHOTS=<dir> also saves 360 px screenshots, closed and open, in the stage (dark) and day (light) looks.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { openSite, type Site } from "./chrome.ts";
import { loaded, settle, SETTLE_CAP_MS } from "./settle.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PHONES = [
  { width: 360, height: 740, deviceScaleFactor: 2, mobile: true },
  { width: 390, height: 844, deviceScaleFactor: 3, mobile: true },
  { width: 412, height: 915, deviceScaleFactor: 3, mobile: true },
  { width: 430, height: 932, deviceScaleFactor: 2, mobile: true },
];
const CHART_SHARE = 0.7;
const DRAWER_SHARE = 0.4;
const GAP_MAX = 16;
const CENTRE_SLACK = 8;
const TARGET_MIN = 44;
const HOLD_MS = 650;
const TAP_MS = 60;
const SHOTS = process.env.LEADER_DRAWER_SHOTS ?? "";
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
const song = (title: string, headings: string[], tempo: number | null = 100) => ({
  title,
  artist: "The Test Pressings",
  keyLabel: "G major",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo,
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
/** A set whose first song has no tempo and no sections yet: nothing to count in from, and no chips. */
const BARE = [{ songId: "s_bare", song: song("Bare Song", [], null), bandTiming: null }, ...SONGS.slice(1)];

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
      drop() { hub.down.add(me); tell({ kind: "room-down" }); },
      back() { hub.down.delete(me); tell({ kind: "hello", you: me + "-sock", peers: [], lineups: [GIG] }); },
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
    admins: async () => [w.__adminId],
    screenOn: async () => () => {},
  };

  let mounted = null;
  w.__boot = (cfg) => {
    if (mounted) mounted.unmount();
    if (w.__follower) w.__follower.close();
    w.__follower = null;
    if (w.__admin) w.__admin.close();
    w.__admin = null;
    for (const room of [...hub.rooms.values()]) room.close();
    hub.sends = [];
    hub.down = new Set();
    w.__me = cfg.me;
    w.__adminId = cfg.admin || "ann";
    localStorage.clear();
    localStorage.setItem("leadSheetsTextScale", "1");
    localStorage.setItem("leadSheetsSignedIn", cfg.me);
    // index.html applies the saved look before the bundle loads; this page has no index.html, so it is applied here.
    if (cfg.theme) localStorage.setItem("leadSheetsTheme", cfg.theme);
    document.documentElement.dataset.theme = cfg.theme || "stage";
    w.__pack = { gig: null, songs: cfg.songs, scrollWithLeader: false, secret: null, packRev: 1, expiresAt: null };
    w.__gig = { gigId: GIG, bandId: BAND, setlistId: "set_room", name: "Sunday at the Mill", date: "2026-11-29", lineup: ["terry", "mike", "sam", "ann"], leader: "terry", backup: "mike", route: "auto", status: "live" };
    w.__pack.gig = w.__gig;
    hub.held = startGig({ gigId: GIG, order: cfg.songs.map((s) => s.songId), leader: "terry", admin: w.__adminId, backup: "mike", lineup: ["terry", "mike", "sam", "ann"], route: "auto", scrollAlong: false, now: localNow() });
    history.replaceState(null, "", "#/bands");
    mounted = createRoot(document.getElementById("root"));
    mounted.render(<App />);
  };
  w.__follow = () => {
    w.__follower = liveGig({ me: "sam", gigId: GIG, room: fakeRoom("sam"), stun: [], rows: ["server"] });
  };
  /** A bandmate who may take the lead (the admin, or the backup), on their own phone in the same page. */
  w.__takerJoin = (who) => {
    w.__admin = liveGig({ me: who, gigId: GIG, room: fakeRoom(who), stun: [], rows: ["server"] });
  };
  w.__session = () => (w.__live && w.__live.joined ? w.__live.joined.session : null);
  w.__now = () => localNow();
  w.__leaderState = () => { const s = w.__session(); return s ? s.view().state : null; };
  w.__followerState = () => (w.__follower ? w.__follower.view().state : null);
  w.__ops = (me) => hub.sends.filter((s) => s.kind === "gig-op" && (!me || s.me === me)).map((s) => s.op);

  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
  const shown = (el) => !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== "hidden";
  w.__look = { rect, shown, box: (selector) => { const el = document.querySelector(selector); return shown(el) ? rect(el) : null; } };
  /** Brings a control into its scroller's view as a thumb would, then says whether a tap at its centre reaches it. */
  w.__reach = (selector) => {
    const el = document.querySelector(selector);
    if (!shown(el)) return { selector, ok: false, why: "not shown" };
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const onScreen = r.x >= 0 && r.y >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
    const hit = document.elementFromPoint(x, y);
    const reaches = !!hit && (hit === el || el.contains(hit));
    const big = r.width >= ${TARGET_MIN} - 0.5 && r.height >= ${TARGET_MIN} - 0.5;
    return { selector, ok: onScreen && reaches && big, why: [onScreen ? "" : "off screen", reaches ? "" : "covered by " + (hit ? hit.className || hit.tagName : "nothing"), big ? "" : "small " + Math.round(r.width) + "x" + Math.round(r.height)].filter(Boolean).join(", ") };
  };
`;

/** App imports "./gig-live"; only that import is swapped, for the wrapper above. */
const wrapLive: Plugin = {
  name: "drawer-deps",
  setup(b) {
    b.onResolve({ filter: /gig-live(\.tsx)?$/ }, (args) => (args.importer.endsWith("App.tsx") ? { path: "drawer-wrap", namespace: "drawer" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "drawer" }, () => ({ contents: WRAP, resolveDir: root, loader: "tsx" }));
  },
};

type Box = { x: number; y: number; width: number; height: number; right: number; bottom: number } | null;
type Op = { kind: string; opId?: string; [key: string]: unknown };

async function main() {
  const bundled = await build({
    stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "drawer-harness.tsx" },
    bundle: true,
    write: false,
    outdir: join(root, ".drawer-harness"),
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    plugins: [wrapLive],
    loader: { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const app = {
    script: bundled.outputFiles.find((file) => file.path.endsWith(".js"))!.text,
    css: bundled.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n"),
  };
  const site = await openSite(root, "check-leader-drawer");
  try {
    await run(site, app);
  } finally {
    await site.close();
  }
}

async function run(site: Site, app: { script: string; css: string }) {
  const { send, evaluate } = site;
  await send("Page.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await send("Emulation.setScriptExecutionDisabled", { value: true });
  await send("Page.navigate", { url: `${site.origin}/?leader-drawer` });
  await loaded(evaluate, "?leader-drawer");
  await send("Emulation.setScriptExecutionDisabled", { value: false });
  await evaluate(`(() => {
    document.open();
    document.write('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div id="root"></div></body></html>');
    document.close();
    const style = document.createElement("style");
    style.textContent = ${js(app.css)};
    document.head.append(style);
  })()`);
  await send("Runtime.evaluate", { expression: app.script });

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
  const soon = <T>(what: string, read: () => Promise<T>, ok: (value: T) => boolean, timeoutMs = 3000) => until(what, read, ok, timeoutMs).catch(() => read());
  const steady = (selector: string, capMs = SETTLE_CAP_MS) => settle(evaluate, selector, { capMs });
  const box = (selector: string) => page<Box>(`window.__look.box(${js(selector)})`);
  const has = (selector: string) => page<boolean>(`!!document.querySelector(${js(selector)})`);
  const attr = (selector: string, name: string) => page<string | null>(`document.querySelector(${js(selector)})?.getAttribute(${js(name)}) ?? null`);
  const text = (selector: string) => page<string | null>(`document.querySelector(${js(selector)})?.textContent ?? null`);
  const ops = (me = "terry") => page<Op[]>(`window.__ops(${js(me)})`);
  const mouse = (type: string, x: number, y: number) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  async function press(selector: string, ms: number) {
    // A control at the end of the drawer's own scroll is brought into view first, as a thumb would.
    await page(`document.querySelector(${js(selector)})?.scrollIntoView({ block: "nearest", inline: "nearest" })`);
    await steady(selector);
    const at = await box(selector);
    if (!at) throw new Error(`no ${selector} on screen`);
    const x = at.x + at.width / 2;
    const y = at.y + at.height / 2;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await mouse("mousePressed", x, y);
    await sleep(ms);
    await mouse("mouseReleased", x, y);
    await shown();
  }
  /** After a tap or swipe: the open drawer's body, else the handle, else the sheet, is shown and still. */
  const shown = async () => steady((await has(BODY)) ? BODY : (await has(HANDLE)) ? HANDLE : ".sheet .sheet-name");
  const tap = (selector: string) => press(selector, TAP_MS);
  const hold = (selector: string) => press(selector, HOLD_MS);
  /** A finger on `selector` that slides `dy` px (up is negative) in eight steps and lifts, as real touch events. */
  async function swipe(selector: string, dy: number) {
    await steady(selector);
    const at = await box(selector);
    if (!at) throw new Error(`no ${selector} on screen`);
    const x = at.x + at.width / 2;
    const y = at.y + at.height / 2;
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    for (let i = 1; i <= 8; i += 1) {
      await sleep(16);
      await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (dy * i) / 8, id: 1 }] });
    }
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await shown();
  }

  const BAR = "[data-stage-bar]";
  const HANDLE = "[data-stage-handle]";
  const DRAWER = "[data-stage-drawer]";
  const BODY = "[data-stage-drawer-body]";
  const PILL = `${BAR} .scroll-pill`;
  const NEXT = `${BAR} [aria-label="Next song"]`;
  const TEXT_PAIR = '.gig-corners [role="group"][aria-label="Text size"]';
  const SPEED_PAIR = '.gig-corners [role="group"][aria-label="Scroll speed"]';
  const CHIP = (i: number) => `${DRAWER} [data-stage-section="${i}"]`;
  const CTRL = (name: string) => `${DRAWER} [data-stage="${name}"]`;
  const CONTROLS = [...SECTIONS.map((_, i) => CHIP(i)), ...["count-in", "stop", "slower", "faster", "edit-order", "lock", "more"].map(CTRL)];
  const isOpen = async () => (await attr(HANDLE, "aria-expanded")) === "true" && (await has(BODY));
  const isShut = async () => (await attr(HANDLE, "aria-expanded")) === "false" && !(await has(BODY));

  async function lead(theme?: string, songs: typeof SONGS = SONGS, admin = "ann") {
    await page(`window.__boot(${js({ me: "terry", songs, theme, admin })})`);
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
    await steady(BAR);
    await steady(HANDLE);
  }

  type Room = { vh: number; header: number; bar: NonNullable<Box>; pill: Box; handle: Box; drawer: Box; text: Box; speed: Box; sections: number };
  const measure = () =>
    page<Room>(`(() => {
      const L = window.__look;
      const above = [".song-chrome-bar", ".gig-strip", "#sheet-scroll"].map((s) => document.querySelector(s)).filter(L.shown);
      const header = Math.max(...above.map((el) => (el.id === "sheet-scroll" ? el.getBoundingClientRect().top : el.getBoundingClientRect().bottom)));
      return {
        vh: innerHeight,
        header,
        bar: L.rect(document.querySelector(${js(BAR)})) || { x: 0, y: innerHeight, width: 0, height: 0, right: 0, bottom: innerHeight },
        pill: L.box(${js(PILL)}),
        handle: L.box(${js(HANDLE)}),
        drawer: L.box(${js(DRAWER)}),
        text: L.box(${js(TEXT_PAIR)}),
        speed: L.box(${js(SPEED_PAIR)}),
        sections: document.querySelectorAll("#chord-section .chart-section").length,
      };
    })()`);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const boxWords = (b: Box) => (b ? js([r1(b.x), r1(b.y), r1(b.right), r1(b.bottom)]) : "none");
  const same = (a: Box, b: Box) => (a === null && b === null) || (!!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

  // ------------------------------------------------ the theme tokens
  const css = readFileSync(join(root, "src", "stage.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const literal = css.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/gi) ?? [];
  check(literal.length === 0, `src/stage.css colours come from theme tokens only (literals found: ${js(literal)})`);
  // Impeccable detector rule side-tab: the landing chip's countdown is a tint across the whole pill, not a thin stripe along one edge.
  const chipAfter = /\.stage-chip::after\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  const stripe = /(?:^|;|\s)(?:height|width)\s*:\s*[0-6]px/.test(chipAfter) || /(?:^|;|\s)(?:top|bottom|left|right)\s*:\s*0\b/.test(chipAfter);
  check(chipAfter !== "" && !stripe, `the landing chip's countdown is a full tint, not a stripe along its edge (${js(chipAfter.replace(/\s+/g, " ").trim())})`);

  // ------------------------------------------------ closed and open, at each width
  const numbers: string[] = [];
  for (const phone of PHONES) {
    await send("Emulation.setDeviceMetricsOverride", phone);
    await lead();
    for (const selector of [".gig-strip", TEXT_PAIR]) await steady(selector);
    await sleep(1200); // the absence window under test: a drawer that opens by itself after the lead starts would land here
    for (const scrolling of [false, true]) {
      const at = `at ${phone.width}x${phone.height} (DPR ${phone.deviceScaleFactor}), Scroll ${scrolling ? "on" : "off"}`;
      if (scrolling) {
        await tap(PILL);
        await soon("the Scroll pill to turn on", () => attr(PILL, "aria-pressed"), (on) => on === "true");
        await steady(SPEED_PAIR, 400);
        await steady(BAR);
        await sleep(400); // the absence window under test: a drawer that opens by itself once Scroll is on would land here
      }
      const shut = await measure();
      const share = (shut.bar.y - shut.header) / shut.vh;
      check(shut.sections === SECTIONS.length, `${at}: the chart shows the 8-section song (${shut.sections} sections)`);
      if (!check(shut.handle !== null && (await attr(HANDLE, "aria-label")) === "Stage controls", `${at}: the bar has a "Stage controls" handle (${js(await attr(HANDLE, "aria-label"))})`)) continue;
      check(await isShut(), `${at}: the drawer starts closed and has not opened by itself (aria-expanded ${js(await attr(HANDLE, "aria-expanded"))}, body ${await has(BODY)})`);
      check(share >= CHART_SHARE, `${at}: closed, the visible chart (header bottom ${r1(shut.header)} → bar top ${r1(shut.bar.y)}) is at least 70% of the ${shut.vh} px screen (${(share * 100).toFixed(1)}%)`);
      const h = shut.handle!;
      const barCentre = shut.bar.x + shut.bar.width / 2;
      const handleCentre = h.x + h.width / 2;
      check(Math.abs(handleCentre - barCentre) <= CENTRE_SLACK, `${at}: the handle's centre is within 8 px of the bar's centre (${r1(handleCentre)} against ${r1(barCentre)})`);
      const lift = shut.bar.y - h.bottom;
      const overPill = !!shut.pill && handleCentre >= shut.pill.x && handleCentre <= shut.pill.right;
      check(lift >= 0 && lift <= GAP_MAX && overPill, `${at}: the handle sits just above the Scroll pill (its bottom ${r1(lift)} px above the bar's top, centre over the pill ${boxWords(shut.pill)})`);
      check(h.width >= TARGET_MIN && h.height >= TARGET_MIN, `${at}: the handle is a 44 px target (${r1(h.width)}x${r1(h.height)})`);
      const clear = (!shut.text || shut.text.right <= h.x) && (!shut.speed || shut.speed.x >= h.right);
      check(clear, `${at}: the handle is between the corner pairs, overlapping neither (text ${boxWords(shut.text)}, handle ${boxWords(h)}, speed ${boxWords(shut.speed)})`);
      for (const [name, pair] of [["text", shut.text], ["speed", shut.speed]] as const) {
        if (!pair) {
          check(name === "speed" && !scrolling, `${at}: the ${name} pair is on screen`);
          continue;
        }
        const g = shut.bar.y - pair.bottom;
        check(g >= 0 && g <= GAP_MAX, `${at}: closed, the ${name} pair's bottom is 0 to 16 px above the bar's top (${r1(g)} px)`);
      }
      await sleep(800);
      const still = await measure();
      check(same(still.text, shut.text) && same(still.speed, shut.speed) && same(still.handle, shut.handle), `${at}: with the drawer left closed nothing jumps (text ${boxWords(still.text)}, speed ${boxWords(still.speed)}, handle ${boxWords(still.handle)})`);

      // Tap open.
      await tap(HANDLE);
      const tappedOpen = await soon("the drawer to open", isOpen, Boolean);
      check(tappedOpen, `${at}: a tap on the handle opens the drawer`);
      const open = await measure();
      const drawerH = open.drawer?.height ?? Number.NaN;
      check(!!open.drawer && drawerH <= DRAWER_SHARE * open.vh, `${at}: open, the drawer is at most 40% of the screen (${r1(drawerH)} px of ${open.vh}, ${((drawerH / open.vh) * 100).toFixed(1)}%)`);
      check(!!open.drawer && open.drawer.bottom <= open.bar.y + 0.5 && same(open.bar, shut.bar), `${at}: open, the drawer rises from the bar's top and the bar does not move (drawer ${boxWords(open.drawer)}, bar ${boxWords(open.bar)} was ${boxWords(shut.bar)})`);
      check(same(open.text, shut.text) && same(open.speed, shut.speed), `${at}: open, the corner pairs stay on the bar, not riding up the chart (text ${boxWords(open.text)}, speed ${boxWords(open.speed)})`);
      check(!!open.handle && (await attr(HANDLE, "aria-expanded")) === "true", `${at}: open, the handle is still there to close it (aria-expanded ${js(await attr(HANDLE, "aria-expanded"))})`);
      const reach = await page<{ selector: string; ok: boolean; why: string }[]>(`${js(CONTROLS)}.map((s) => window.__reach(s))`);
      const missed = reach.filter((r) => !r.ok);
      check(missed.length === 0, `${at}: open, all ${CONTROLS.length} controls (8 section chips, Count in, Stop, − +, Order, Lock, •••) can be reached by a tap (${missed.map((m) => `${m.selector}: ${m.why}`).join("; ") || "all"})`);
      // Tap shut.
      await tap(HANDLE);
      check(await soon("the drawer to close", isShut, Boolean), `${at}: a tap on the handle closes it`);
      const after = await measure();
      check(same(after.text, shut.text) && same(after.speed, shut.speed) && same(after.handle, shut.handle) && same(after.bar, shut.bar), `${at}: closed again, the handle, bar and corner pairs are back where they were`);
      // Swipe open and shut.
      await swipe(HANDLE, -80);
      check(await soon("a swipe up to open the drawer", isOpen, Boolean), `${at}: a swipe up on the handle opens the drawer`);
      await swipe(HANDLE, 80);
      check(await soon("a swipe down to close the drawer", isShut, Boolean), `${at}: a swipe down on the handle closes it`);
      numbers.push(`${at}: viewport h ${shut.vh}, chart ${(share * 100).toFixed(1)}% closed, drawer h ${r1(drawerH)} open (${((drawerH / shut.vh) * 100).toFixed(1)}%), bar ${boxWords(shut.bar)}, handle ${boxWords(shut.handle)}, text pair ${boxWords(shut.text)}, speed pair ${boxWords(shut.speed)}`);
    }
    // A song change does not open it either.
    if (await has(NEXT)) {
      await tap(NEXT);
      await sleep(600);
      check(await isShut(), `at ${phone.width}: after Next moves the band the drawer is still closed`);
    }
  }
  for (const words of numbers) console.log(`       ${words}`);

  // ------------------------------------------------ the ops, at 390x844 with Sam following
  await send("Emulation.setDeviceMetricsOverride", PHONES[1]);
  await lead();
  const samClock = await until("Sam's band clock", () => page<number | null>("window.__follower.bandNow()"), (t) => t !== null, 20_000).catch(() => null);
  check(samClock !== null, "Sam's phone has the band's clock");
  const samRev = () => page<number>("window.__followerState()?.rev ?? -1");
  /** Waits for one more op of `kind` from Terry's phone, then for Sam's phone to have applied the state it made. */
  async function sent(kind: string, since: number): Promise<Op | null> {
    const list = await soon(`a ${kind} op`, () => ops(), (all) => all.slice(since).some((op) => op.kind === kind), 2000);
    const op = list.slice(since).find((each) => each.kind === kind) ?? null;
    return op;
  }
  async function reachedSam(before: number) {
    return (await soon("Sam's phone to apply it", samRev, (rev) => rev > before)) > before;
  }
  const opsNow = async () => (await ops()).length;
  if (!check(await has(HANDLE), "the leader's bar has the Stage controls handle")) {
    console.log("check:leader-drawer: no handle, so the drawer's ops cannot be pressed");
  } else {
    await tap(HANDLE);
    await soon("the drawer to open", isOpen, Boolean);
    // Hold to confirm is unchanged: a tap sends nothing and says how.
    let n = await opsNow();
    const quiet = { drawer: await box(DRAWER), stop: await box(CTRL("stop")), chip: await box(CHIP(0)), bar: await box(BAR) };
    await tap(CTRL("count-in"));
    await steady("[data-stage-note]", 200);
    await sleep(200); // the absence window under test: a late countIn would land here
    check((await opsNow()) === n && (await text("[data-stage-note]")) === "Hold to move the band", `a tap on Count in sends nothing and says "Hold to move the band" (${js(await text("[data-stage-note]"))})`);
    const noted = { drawer: await box(DRAWER), stop: await box(CTRL("stop")), chip: await box(CHIP(0)), bar: await box(BAR) };
    check(same(noted.drawer, quiet.drawer) && same(noted.stop, quiet.stop) && same(noted.chip, quiet.chip) && same(noted.bar, quiet.bar), `while the note shows, the drawer, its controls and the bar stay put, so a held finger stays on its control (drawer ${boxWords(noted.drawer)} was ${boxWords(quiet.drawer)}, bar ${boxWords(noted.bar)} was ${boxWords(quiet.bar)})`);
    const noteBox = await box("[data-stage-note]");
    check(!!noteBox && !!noted.drawer && noteBox.bottom <= noted.drawer.y, `the note shows just above the open drawer (note ${boxWords(noteBox)}, drawer ${boxWords(noted.drawer)})`);

    let rev = await samRev();
    n = await opsNow();
    await hold(CTRL("count-in"));
    const countIn = await sent("countIn", n);
    check(countIn?.bpm === 100 && countIn?.beatsPerBar === 4, `a hold on Count in sends countIn at the song's 100 bpm in 4 (${js(countIn)})`);
    check(await reachedSam(rev), "and Sam's phone applies it");

    rev = await samRev();
    n = await opsNow();
    await hold(CTRL("faster"));
    const faster = await sent("tempo", n);
    check(faster?.bpm === 101, `a hold on + sends tempo 101 (${js(faster)})`);
    check(await reachedSam(rev), "and Sam's phone applies it");
    check((await soon("the bpm to read 101", () => text(`${BODY} [data-stage-bpm]`), (t) => t === "101")) === "101", `the drawer reads 101 bpm (${js(await text(`${BODY} [data-stage-bpm]`))})`);
    n = await opsNow();
    await hold(CTRL("slower"));
    const slower = await sent("tempo", n);
    check(slower?.bpm === 100, `a hold on − sends tempo 100 (${js(slower)})`);

    // A section lands on the next bar line; wait for one to pass so the hold and the Undo tap both fit in the bar.
    const grid = await page<{ startAt: number; bpm: number; beatsPerBar: number } | null>("(() => { const s = window.__leaderState(); return s.click[s.click.length - 1].value; })()");
    if (grid) {
      const barMs = (60_000 / grid.bpm) * grid.beatsPerBar;
      const t = await page<number>("window.__now()");
      await sleep(barMs - ((((t - grid.startAt) % barMs) + barMs) % barMs) + 40);
    }
    rev = await samRev();
    n = await opsNow();
    await hold(CHIP(3));
    const section = await sent("section", n);
    check(section?.index === 3, `a hold on the fourth section chip sends section 3 (${js(section)})`);
    check(await reachedSam(rev), "and Sam's phone applies it");
    const undoShown = await soon("Undo", () => has(`${DRAWER} [data-stage-now] [data-stage="undo"]`), Boolean, 1000);
    if (check(undoShown, "the section move offers Undo, just above the open drawer, until it lands")) {
      rev = await samRev();
      n = await opsNow();
      await tap(`${DRAWER} [data-stage-now] [data-stage="undo"]`);
      const undo = await sent("undo", n);
      check(!!undo && undo.target === section?.opId, `Undo sends undo for that section move (${js(undo)})`);
      check(await reachedSam(rev), "and Sam's phone applies it");
    }

    rev = await samRev();
    n = await opsNow();
    await hold(CTRL("stop"));
    check((await sent("stop", n)) !== null, "a hold on Stop sends stop");
    check(await reachedSam(rev), "and Sam's phone applies it");

    // Order: swap songs 2 and 3, then Done.
    await tap(CTRL("edit-order"));
    const listed = await soon("the order list", () => page<string[]>(`[...document.querySelectorAll("${BODY} [data-stage-order] li")].map((li) => li.dataset.song)`), (keys) => keys.length === 3);
    check(js(listed) === js(["s_room", "s_next", "s_last"]), `Order lists tonight's three songs (${js(listed)})`);
    // Impeccable craft floor: drawn icons, not Unicode glyphs standing in for them (▲ ▼).
    const moveGlyphs = await page<string[]>(`[...document.querySelectorAll("${BODY} [data-stage-move]")].filter((b) => !b.querySelector("svg") || b.textContent.trim()).map((b) => b.textContent.trim())`);
    check(listed.length > 0 && moveGlyphs.length === 0, `the Order list's up and down buttons draw an icon, not a glyph (${js(moveGlyphs)})`);
    const panelBox = await box(DRAWER);
    check(!!panelBox && panelBox.height <= DRAWER_SHARE * PHONES[1].height, `with Order open the drawer is still at most 40% of the screen (${r1(panelBox?.height ?? Number.NaN)} px)`);
    if (listed.length === 3) {
      await tap(`${BODY} [data-stage-order] li[data-song="s_next"] [data-stage-move="down"]`);
      rev = await samRev();
      n = await opsNow();
      await tap(`${BODY} [data-stage="done"]`);
      const reorder = await sent("reorder", n);
      check(js(reorder?.order) === js(["s_room", "s_last", "s_next"]), `Done sends reorder with songs 2 and 3 swapped (${js(reorder)})`);
      check(await reachedSam(rev), "and Sam's phone applies it");
      check(await soon("the chips again", () => has(CHIP(0)), Boolean), "Done goes back to the drawer's controls");
    }

    // Lock: the handle stays; a locked drawer has Count in, Stop and Hold to unlock only.
    await tap(CTRL("lock"));
    const lockedButtons = () => page<string[]>(`[...document.querySelectorAll("${DRAWER} button:not([data-stage-handle])")].filter(window.__look.shown).map((b) => b.dataset.stage || b.dataset.stageSection || b.textContent)`);
    const locked = await soon("the locked drawer", lockedButtons, (list) => js(list) === js(["count-in", "stop", "unlock"]));
    check(js(locked) === js(["count-in", "stop", "unlock"]), `a locked drawer shows only Count in, Stop and Hold to unlock (${js(locked)})`);
    check(!!(await box(HANDLE)), "locked and open, the handle is still there");
    await tap(HANDLE);
    check((await soon("the drawer to close", isShut, Boolean)) && !!(await box(HANDLE)), "locked, a tap closes the drawer and the handle stays visible");
    await swipe(HANDLE, -80);
    check(await soon("the drawer to open", isOpen, Boolean), "locked, a swipe up opens it again");
    check(js(await lockedButtons()) === js(["count-in", "stop", "unlock"]), `and it is still locked (${js(await lockedButtons())})`);
    rev = await samRev();
    n = await opsNow();
    await hold(CTRL("count-in"));
    check((await sent("countIn", n)) !== null && (await reachedSam(rev)), "locked, a hold on Count in still sends countIn to the band");
    n = await opsNow();
    await hold(CTRL("stop"));
    check((await sent("stop", n)) !== null, "locked, a hold on Stop still sends stop");
    await tap(CTRL("unlock"));
    await steady(CTRL("unlock"), 200);
    await sleep(200); // the absence window under test: a late unlock would land here
    const afterTap = await lockedButtons();
    check(js(afterTap) === js(["count-in", "stop", "unlock"]), `a tap on Hold to unlock does not unlock, and a pending move offers no Undo while locked (${js(afterTap)})`);
    await hold(CTRL("unlock"));
    check(await soon("the chips again", () => has(CHIP(0)), Boolean), "a hold on Hold to unlock brings the drawer's controls back");

    // •••: Change backup, then Hand off.
    const moreLook = await page<{ svg: boolean; text: string } | null>(`(() => { const b = document.querySelector('${CTRL("more")}'); return b && { svg: !!b.querySelector("svg"), text: b.textContent.trim() }; })()`);
    check(!!moreLook && moreLook.svg && moreLook.text === "", `the drawer's ••• draws an icon, not a glyph (${js(moreLook)})`);
    await tap(CTRL("more"));
    await soon("the ••• menu", () => has(`${BODY} [data-stage="change-backup"]`), Boolean);
    await tap(`${BODY} [data-stage="change-backup"]`);
    await soon("the backup list", () => has(`${BODY} [data-stage-backup="sam"]`), Boolean);
    rev = await samRev();
    n = await opsNow();
    await tap(`${BODY} [data-stage-backup="sam"]`);
    const backup = await sent("setBackup", n);
    check(backup?.userId === "sam", `Change backup → Sam sends setBackup sam (${js(backup)})`);
    check(await reachedSam(rev), "and Sam's phone applies it");
    await tap(CTRL("more"));
    await soon("the ••• menu", () => has(`${BODY} [data-stage="hand-off"]`), Boolean);
    await tap(`${BODY} [data-stage="hand-off"]`);
    await soon("the hand-off list", () => has(`${BODY} [data-stage-to="mike"]`), Boolean);
    rev = await samRev();
    n = await opsNow();
    await hold(`${BODY} [data-stage-to="mike"]`);
    const handOff = await sent("handOff", n);
    check(handOff?.to === "mike", `Hand off → hold Mike sends handOff to mike (${js(handOff)})`);
    check(await reachedSam(rev), "and Sam's phone applies it");

    // Escape closes the drawer.
    await page(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
    await steady(HANDLE);
    check(await soon("the drawer to close", isShut, Boolean), "Escape closes the drawer");
  }

  // takeOver comes from the admin's ••• on a phone that isn't leading; the leader's drawer must not take that away.
  await page(`window.__boot(${js({ me: "ann", songs: SONGS })})`);
  await until("Join gig on the strip", () => page<boolean>(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent === "Join gig")`), Boolean);
  await page(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent === "Join gig").click()`);
  await until("the click question", () => page<boolean>(`[...document.querySelectorAll(".gig-question button")].some((b) => b.textContent === "Dot only")`), Boolean);
  await page(`[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent === "Dot only").click()`);
  await until("Ann's session", () => page<unknown>("window.__leaderState()"), (state) => state !== null);
  check(!(await has(HANDLE)), "a phone that isn't leading gets no drawer handle");
  const annClock = await until("Ann's band clock", () => page<number | null>("window.__session().bandNow()"), (t) => t !== null, 20_000).catch(() => null);
  if (check(annClock !== null && (await has('[data-stage="more"]')), "the admin's phone has its ••• and the band's clock")) {
    await tap('[data-stage="more"]');
    await soon("Take the lead", () => has('[data-stage="take-lead"]'), Boolean);
    await hold('[data-stage="take-lead"]');
    const take = await soon("a takeOver", () => ops("ann"), (list) => list.some((op) => op.kind === "takeOver"));
    check(take.some((op) => op.kind === "takeOver"), `the admin's hold on Take the lead sends takeOver (${js(take)})`);
    const leads = await soon("Ann to lead", () => page<string | null>("window.__leaderState()?.leader ?? null"), (who) => who === "ann", 4000);
    check(leads === "ann", `the gig names Ann the leader (${js(leads)})`);
    check(!!(await soon("Ann's handle", () => box(HANDLE), Boolean, 3000)), "and Ann's phone now has the Stage controls handle, closed");
  }

  // ------------------------------------------------ refusals, no click, offline (verify P2-2)
  const NOTE = "[data-stage-note]";
  const noteNow = () => text(NOTE);
  await lead();
  await tap(HANDLE);
  await soon("the drawer to open", isOpen, Boolean);
  // Nothing is running yet: a hold on Stop goes to the gig, which refuses it, and the refusal is the leader's note.
  let quiet = await opsNow();
  await hold(CTRL("stop"));
  const stopWords = await soon("the refusal note", noteNow, (t) => t === "The click isn't running", 1500);
  check(stopWords === "The click isn't running" && (await opsNow()) === quiet, `a hold on Stop with nothing running sends nothing and says "The click isn't running" (${js(stopWords)}, ops ${(await opsNow()) - quiet})`);
  // − and + need a running click; with none they say so and send nothing.
  await sleep(2700);
  quiet = await opsNow();
  await hold(CTRL("faster"));
  const tempoWords = await soon("the no-click note", noteNow, (t) => t === "The click isn't running", 1500);
  check(tempoWords === "The click isn't running" && (await opsNow()) === quiet && (await text(`${BODY} [data-stage-bpm]`)) === "100", `a hold on + with no click running sends no tempo and says "The click isn't running" (${js(tempoWords)}, ops ${(await opsNow()) - quiet}, bpm ${js(await text(`${BODY} [data-stage-bpm]`))})`);
  // The gig refuses a second hold on the section the band is already going to.
  quiet = await opsNow();
  await hold(CHIP(2));
  check((await sent("section", quiet)) !== null, "a hold on the third section chip sends section 2");
  await sleep(2700);
  quiet = await opsNow();
  await hold(CHIP(2));
  const againWords = await soon("the same-target note", noteNow, (t) => t === "Already there", 1500);
  check(againWords === "Already there" && (await opsNow()) === quiet && (await isOpen()), `a second hold on that chip sends nothing, says "Already there" and leaves the drawer open (${js(againWords)}, ops ${(await opsNow()) - quiet})`);
  // Offline with the drawer open: the leader is told, and the drawer and its controls stay where they are.
  await sleep(2700);
  const online = { drawer: await box(DRAWER), stop: await box(CTRL("stop")) };
  await page(`window.__hub.rooms.get("terry").drop()`);
  const offWords = await soon("the offline note", noteNow, (t) => t === "Your phone isn't reaching anyone", 4000);
  const offNote = await box(NOTE);
  const offline = { drawer: await box(DRAWER), stop: await box(CTRL("stop")) };
  check(offWords === "Your phone isn't reaching anyone", `offline with the drawer open, the leader reads "Your phone isn't reaching anyone" (${js(offWords)})`);
  check((await isOpen()) && same(offline.drawer, online.drawer) && same(offline.stop, online.stop) && !!offNote && !!offline.drawer && offNote.bottom <= offline.drawer.y, `and the drawer stays open and put, with the note above it (note ${boxWords(offNote)}, drawer ${boxWords(offline.drawer)} was ${boxWords(online.drawer)})`);
  await page(`window.__hub.rooms.get("terry").back()`);
  const backWords = await soon("the offline note to go", noteNow, (t) => t !== "Your phone isn't reaching anyone", 6000);
  check(backWords !== "Your phone isn't reaching anyone", `back online, the offline note goes (${js(backWords)})`);
  // The gig refuses a new order: the leader reads why, and the Order list stays open with the swap kept.
  await tap(CTRL("edit-order"));
  if (await soon("the order list", () => has(`${BODY} [data-stage-order] li[data-song="s_next"]`), Boolean)) {
    await tap(`${BODY} [data-stage-order] li[data-song="s_next"] [data-stage-move="down"]`);
    await page(`(() => { const s = window.__session(); const real = s.tap; s.tap = (body) => body.kind === "reorder" ? (s.tap = real, { ok: false, refused: "stale-epoch" }) : real.call(s, body); })()`);
    quiet = await opsNow();
    await tap(`${BODY} [data-stage="done"]`);
    const doneWords = await soon("the refused-order note", noteNow, (t) => t === "You're not leading now", 1500);
    const kept = await page<string[]>(`[...document.querySelectorAll("${BODY} [data-stage-order] li")].map((li) => li.dataset.song)`);
    check(doneWords === "You're not leading now" && (await opsNow()) === quiet, `a Done the gig refuses sends no reorder and says "You're not leading now" (${js(doneWords)}, ops ${(await opsNow()) - quiet})`);
    check(js(kept) === js(["s_room", "s_last", "s_next"]), `and the Order list stays open with the swap kept (${js(kept)})`);
    await tap(CTRL("edit-order"));
  } else check(false, "the Order list opens for the refused-Done case");

  // ------------------------------------------------ the lead lost and won back (verify P2-1)
  const leaderNow = () => page<string | null>("window.__leaderState()?.leader ?? null");
  /** `who` (the admin, or the backup) joins on their own phone and gets the band's clock. */
  async function takerJoins(who: string) {
    await page(`window.__takerJoin(${js(who)})`);
    await until(`${who}'s phone has the gig state`, () => page<unknown>("window.__admin.view().state"), (state) => state !== null);
    return (await until(`${who}'s band clock`, () => page<number | null>("window.__admin.bandNow()"), (t) => t !== null, 20_000).catch(() => null)) !== null;
  }
  /** The taker holds Take the lead on their phone; Terry's phone drops to the follower's bar. */
  async function takesOver(who: string) {
    const out = await page<{ ok: boolean }>(`window.__admin.tap({ kind: "takeOver" })`);
    const leader = await soon(`Terry's phone to hear ${who} leads`, leaderNow, (id) => id === who, 4000);
    await soon("Terry's handle to go", () => has(HANDLE), (h) => !h, 3000);
    await steady(".sheet .sheet-name");
    return out.ok && leader === who;
  }
  /** The taker hands the lead back and Terry's phone accepts; nothing touches Terry's drawer. */
  async function terryLeadsAgain() {
    const offer = await page<{ ok: boolean }>(`window.__admin.tap({ kind: "handOff", to: "terry" })`);
    await soon("Terry's phone to hear the offer", () => page<string | null>("window.__leaderState()?.handoff?.to ?? null"), (to) => to === "terry", 4000);
    const took = await page<{ ok: boolean }>(`window.__session().tap({ kind: "accept" })`);
    const leader = await soon("Terry to lead again", leaderNow, (id) => id === "terry", 4000);
    await soon("Terry's handle", () => has(HANDLE), Boolean, 3000);
    await steady(HANDLE);
    return offer.ok && took.ok && leader === "terry";
  }
  const shownButtons = () => page<string[]>(`[...document.querySelectorAll("${DRAWER} button:not([data-stage-handle])")].filter(window.__look.shown).map((b) => b.dataset.stage || b.dataset.stageSection || b.textContent)`);

  // Open and locked when the admin takes the lead: won back, the drawer is closed and unlocked, as on a first lead.
  await lead();
  if (check(await takerJoins("ann"), "Ann's phone joins the gig and has the band's clock")) {
    await tap(HANDLE);
    await soon("the drawer to open", isOpen, Boolean);
    await tap(CTRL("lock"));
    await soon("the locked drawer", shownButtons, (list) => list.includes("unlock"));
    check(await takesOver("ann"), "Ann takes the lead while Terry's drawer is open and locked");
    check(!(await has(HANDLE)) && !(await has(BODY)), "Terry's phone, no longer leading, shows no drawer");
    check(await terryLeadsAgain(), "Ann hands the lead back and Terry accepts");
    check(await isShut(), `won back, Terry's drawer is closed: it did not open by itself (aria-expanded ${js(await attr(HANDLE, "aria-expanded"))}, body ${await has(BODY)})`);
    await tap(HANDLE);
    await soon("the drawer to open", isOpen, Boolean);
    const fresh = await shownButtons();
    check(fresh.includes("lock") && fresh.includes("0") && !fresh.includes("unlock"), `opened again, it is not still locked: the chips, − + and Lock are back (${js(fresh)})`);
  }

  // Terry leads and is the band's admin, with the Order list open, when Mike (the backup) takes the lead. As a follower
  // Terry still has the admin's •••, so a stale panel would show there: "Tonight's order" with a Done that can't reorder.
  await lead(undefined, SONGS, "terry");
  if (check(await takerJoins("mike"), "Mike's phone joins the gig and has the band's clock")) {
    await tap(HANDLE);
    await soon("the drawer to open", isOpen, Boolean);
    await tap(CTRL("edit-order"));
    await soon("the order list", () => has(`${BODY} [data-stage-order]`), Boolean);
    check(await takesOver("mike"), "Mike takes the lead while Terry's Order list is open");
    check(await has('[data-stage="more"]'), "Terry, following now, keeps the admin's •••");
    const orderShown = await page<boolean>(`!!document.querySelector("[data-stage-order]") || [...document.querySelectorAll(".stage-panel-title")].some((p) => p.textContent === "Tonight's order")`);
    check(!orderShown, `Terry's phone, now following, does not show "Tonight's order" with its Done (shown ${orderShown})`);
    check(await terryLeadsAgain(), "Mike hands the lead back and Terry accepts");
    check(await isShut(), `won back, Terry's drawer is closed (aria-expanded ${js(await attr(HANDLE, "aria-expanded"))}, body ${await has(BODY)})`);
    await tap(HANDLE);
    await soon("the drawer to open", isOpen, Boolean);
    const back = await shownButtons();
    check(!(await has(`${BODY} [data-stage-order]`)) && back.includes("0"), `opened again, the drawer shows its controls, not the old Order list (${js(back)})`);
  }

  // ------------------------------------------------ a song with no tempo and no sections (verify P2-2)
  await lead(undefined, BARE);
  await tap(HANDLE);
  await soon("the drawer to open", isOpen, Boolean);
  const bare = await shownButtons();
  check(!bare.includes("count-in") && !(await has(`${DRAWER} .drawer-sections`)), `on a song with no tempo and no sections, the drawer has no Count in and no chips row (${js(bare)})`);
  check(bare.includes("stop") && bare.includes("slower") && bare.includes("faster") && (await text(`${BODY} [data-stage-bpm]`)) === "–", `and still has Stop and − + with the bpm shown as "–" (${js(bare)}, bpm ${js(await text(`${BODY} [data-stage-bpm]`))})`);

  // ------------------------------------------------ screenshots for the report
  if (SHOTS) {
    await send("Emulation.setDeviceMetricsOverride", PHONES[0]);
    for (const theme of ["stage", "day"]) {
      await lead(theme);
      const shoot = async (name: string) => {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        writeFileSync(join(SHOTS, `leader-drawer-360-${theme}-${name}.png`), Buffer.from(shot.data, "base64"));
      };
      await shoot("closed");
      if (await has(HANDLE)) {
        await tap(HANDLE);
        await steady(BODY);
        await shoot("open");
      }
    }
    console.log(`       screenshots in ${SHOTS}`);
  }
}

await main().catch((error) => {
  failures += 1;
  console.log(`FAIL check:leader-drawer could not run: ${(error as Error).stack ?? error}`);
});
if (failures > 0) {
  console.log(`check:leader-drawer: ${failures} FAIL`);
  process.exit(1);
}
console.log("check:leader-drawer passed");
