/**
 * check:stage (C22, PLAN.md 8.2 steps 11-16, 8.3). The leader's stage bar in a live gig, driven through the real App in
 * headless Chrome at 390×844. App's `./gig-live` import is wrapped only to hand `useGigStage` stand-in deps, so the
 * real `useLiveGig`, `liveGig`, `gigSync`, `reduce` and strip run. The band room is a page-side stand-in that speaks the
 * room's messages (hello, join-gig, gig-state, gig-op, link pings), and a second phone in the same page, Sam, follows the
 * gig through it on the server route, so "every phone flips" is read from a real follower's state.
 *
 * Every control is pressed with DevTools mouse events at its own box. A hold is 650 ms down, a tap 60 ms.
 *
 * Since Terry's t849u (Nov 29 2026, band-bar-revert) the leading phone has the slim pre-#106 `StageBar` again: Prev and Next
 * are taps that call `set.go`, and a one-line row carries the landing chip, Undo and a note only while one shows. The
 * cases for the leader's hold-Prev/Next hint and ring, Count in and Stop, − and +, Edit order, section chips, Stage lock
 * and the leader's ••• were retired with those controls; REPORT.md lists each by name.
 *
 * STAGE_SHOTS=<dir> also saves the slow-screen note's screenshots at each width, in the stage and day looks.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { existingPhoneScript } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { loaded, settle } from "./settle.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const HOLD_MS = 650;
const TAP_MS = 60;
const LEAD_MS = 150;
const BPM = 60;
const BEAT_MS = 60_000 / BPM;
const BAR_MS = BEAT_MS * 4;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const js = (value: unknown) => JSON.stringify(value);

const SHOTS = process.env.STAGE_SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
/** The one line a phone shows once its screen has been slow for 5 s, and until it has been well for 5 s. */
const SLOW_NOTE = "Screen is running slow · battery saver can cause this";
const SLOW_HOLD_MS = 5_000;

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
}

/**
 * The solo `#/live/1/0` bar at 390×844: its markup as the base tree (156b186) renders it, every button's height, the
 * bar's height less its count line (that line's height follows the phone's font), and the count line's own style. The
 * sizes are live-bar-slim's (Dec 28 2026): 44 px buttons and an 11 px caption on a 12 px line, down from 64 px and
 * 12 px.
 */
const SOLO_NAV = {
  html: '<nav class="live-nav" aria-label="Set"><button type="button" class="stage-step" aria-label="Previous song" disabled="">Prev</button><div class="stage-middle"><button type="button" class="scroll-pill" aria-pressed="false">Scroll: Off</button><span class="live-count">Worship Set · 1/4</span></div><button type="button" class="stage-step" aria-label="Next song">Next</button></nav>',
  heights: [44, 44, 44],
  chrome: 58,
  count: { fontSize: "11px", lineHeight: "12px" },
};

const library = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: Record<string, unknown>[] };
const content = (title: string) => {
  const { ref: _ref, id: _id, copy: _copy, ...song } = library.songs.find((each) => each.title === title)! as Record<string, unknown> & { body: unknown[] };
  return { ...song, tempo: BPM, timeSignature: "4/4", body: [...song.body, ...song.body] };
};
const SONGS = [
  { songId: "s_bayou", song: content("Born on the Bayou"), bandTiming: null },
  { songId: "s_brown", song: content("Brown Eyed Girl"), bandTiming: null },
  { songId: "s_reason", song: content("Give Me One Reason"), bandTiming: null },
];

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
  import { startGig, reduce, position } from "./src/gig-state.ts";
  import * as stage from "./src/stage-bar.tsx";
  import "./src/styles.css";

  const w = window;
  const GIG = "gig_stage";
  const BAND = "band_stage";
  const localNow = () => performance.timeOrigin + performance.now();
  w.__stage = stage;
  w.__pure = { startGig, reduce, position };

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
        if (m.kind === "join-gig") later(() => tell({ kind: "gig", gigId: GIG, you: me + "-sock", leader: hub.held ? hub.held.leader + "-sock" : null, openedAt: 0 }));
        else if (m.kind === "gig-state") later(() => tell({ kind: "gig-state", state: hub.held, at: hub.held ? hub.held.changedAt : null }));
        else if (m.kind === "link" && m.body && m.body.k === "ping") later(() => tell({ kind: "link", from: m.to, body: { k: "pong", n: m.body.n, t0: m.body.t0, band: localNow() }, rx: 0, tx: 0 }));
        else if (m.kind === "gig-op" || m.kind === "gig-start") {
          hub.sends.push({ me, kind: m.kind, op: m.op || null, rev: m.state.rev, epoch: m.state.epoch });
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
    admins: async () => ["ann"],
    screenOn: async () => (w.__wake ? () => {} : null),
  };

  // Every text the landing chip shows, in order, so a "Now" that lasts one lead (150 ms) is still seen.
  w.__chips = [];
  new MutationObserver(() => {
    const chip = document.querySelector("[data-stage-chip]");
    const text = chip ? chip.textContent : null;
    if (w.__chips[w.__chips.length - 1] !== text) w.__chips.push(text);
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });

  // Held frames for the slow-screen cases: no frame comes by itself. __replay gives the page's own frame callbacks one
  // frame after another, each [gap in ms, how many], and answers with every change of the stage's note and when it came.
  const nextFrame = w.requestAnimationFrame.bind(w);
  const dropFrame = w.cancelAnimationFrame.bind(w);
  let heldFrames = null;
  let frameId = 0;
  let frameAt = 0;
  w.requestAnimationFrame = (cb) => {
    if (!heldFrames) return nextFrame(cb);
    heldFrames.set(--frameId, cb);
    return frameId;
  };
  w.cancelAnimationFrame = (id) => (id < 0 ? void heldFrames?.delete(id) : dropFrame(id));
  const holdFrames = (on) => {
    for (const cb of heldFrames?.values() ?? []) nextFrame(cb);
    heldFrames = on ? new Map() : null;
    frameAt = performance.now();
  };
  const channel = new MessageChannel();
  const rendered = () => new Promise((done) => { channel.port1.onmessage = done; channel.port2.postMessage(null); });
  w.__replay = async (runs) => {
    const note = () => document.querySelector("[data-stage-note]")?.textContent ?? null;
    const changes = [];
    let shown = note();
    let at = 0;
    for (const [gap, frames] of runs) for (let i = 0; i < frames; i++) {
      at += gap;
      frameAt += gap;
      const due = [...heldFrames.values()];
      heldFrames.clear();
      for (const cb of due) cb(frameAt);
      await rendered();
      await rendered();
      if (note() !== shown) changes.push({ at: Math.round(at), words: (shown = note()) });
    }
    return changes;
  };

  let mounted = null;
  w.__boot = (cfg) => {
    if (mounted) mounted.unmount();
    holdFrames(!!cfg.heldFrames);
    if (w.__follower) w.__follower.close();
    w.__follower = null;
    for (const room of [...hub.rooms.values()]) room.close();
    hub.sends = [];
    hub.down = new Set();
    w.__chips = [];
    w.__me = cfg.me;
    w.__wake = cfg.wake !== false;
    // A fresh phone each boot: the click question is asked once per account, and its answer lives in localStorage.
    localStorage.clear();
    // An existing player's phone: the songs and setlists the app used to ship are on it.
    w.__putFifteen();
    if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);
    // signin-wall setup flip: the mock hub is a server that does not require accounts ("0").
    localStorage.setItem("leadSheetsAccountRequired", "0");
    const songs = cfg.songs;
    w.__pack = { gig: null, songs, scrollWithLeader: false, secret: null, packRev: 1, expiresAt: null };
    w.__gig = { gigId: GIG, bandId: BAND, setlistId: "set_stage", name: "Friday at the Elks", date: "2026-11-23", lineup: ["terry", "mike", "sam", "ann"], leader: "terry", backup: "mike", route: "auto", status: "live" };
    w.__pack.gig = w.__gig;
    hub.held = startGig({ gigId: GIG, order: songs.map((s) => s.songId), leader: "terry", admin: "ann", backup: "mike", lineup: ["terry", "mike", "sam", "ann"], route: "auto", scrollAlong: false, now: localNow() });
    history.replaceState(null, "", cfg.hash);
    mounted = createRoot(document.getElementById("root"));
    mounted.render(<App />);
  };
  w.__follow = () => {
    w.__follower = liveGig({ me: "sam", gigId: GIG, room: fakeRoom("sam"), stun: [], rows: ["server"] });
  };
  w.__session = () => (w.__live && w.__live.joined ? w.__live.joined.session : null);
  w.__now = () => localNow();
  w.__leaderState = () => { const s = w.__session(); return s ? s.view().state : null; };
  w.__followerState = () => (w.__follower ? w.__follower.view().state : null);
  w.__at = (state, t) => (state ? position(state, t) : null);
  w.__ops = (me) => hub.sends.filter((s) => s.kind === "gig-op" && (!me || s.me === me)).map((s) => s.op);

  // Busy frames for the slow-screen case: each frame's callback holds the main thread for ms, until ms is 0.
  let busyMs = 0;
  const busy = () => { const until = performance.now() + busyMs; while (performance.now() < until) {} if (busyMs) requestAnimationFrame(busy); };
  w.__busyFrames = (ms) => { const idle = !busyMs; busyMs = ms; if (ms && idle) requestAnimationFrame(busy); };
`;

/** App imports "./gig-live"; only that import is swapped, for the wrapper above. */
const wrapLive: Plugin = {
  name: "stage-deps",
  setup(b) {
    b.onResolve({ filter: /gig-live(\.tsx)?$/ }, (args) => (args.importer.endsWith("App.tsx") ? { path: "stage-wrap", namespace: "stage" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "stage" }, () => ({ contents: WRAP, resolveDir: root, loader: "tsx" }));
  },
};

type Box = { x: number; y: number; width: number; height: number } | null;

async function main() {
  const bundled = await build({
    stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "stage-harness.tsx" },
    bundle: true,
    write: false,
    outdir: join(root, ".stage-harness"),
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    plugins: [wrapLive],
    loader: { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const script = bundled.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
  const css = bundled.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n");

  const site = await openSite(root, "check-stage");
  try {
    await run(site, script, css);
  } finally {
    await site.close();
  }
}

async function run(site: Site, script: string, css: string) {
  const { send, evaluate } = site;
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", PHONE);
  // The app's own page with its script held back gives the harness a real origin, with localStorage, that the app never ran on.
  await send("Emulation.setScriptExecutionDisabled", { value: true });
  await send("Page.navigate", { url: `${site.origin}/?stage-harness` });
  await loaded(evaluate, "?stage-harness");
  await send("Emulation.setScriptExecutionDisabled", { value: false });
  // signin-wall setup flip: src/account.tsx reads leadSheetsAccountRequired as the bundle loads; the mock hub is a server that does not require accounts ("0").
  await evaluate(`localStorage.setItem("leadSheetsAccountRequired", "0")`);
  await evaluate(`(() => {
    document.open();
    document.write('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div id="root"></div></body></html>');
    document.close();
    const style = document.createElement("style");
    style.textContent = ${js(css)};
    document.head.append(style);
  })()`);
  await send("Runtime.evaluate", { expression: script });

  const page = <T>(expression: string) => evaluate<T>(expression);
  await page(`window.__putFifteen = () => { ${await existingPhoneScript()}; }`);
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
  const box = (selector: string) =>
    page<Box>(`(() => { const el = document.querySelector(${js(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return r.width && r.height ? { x: r.x, y: r.y, width: r.width, height: r.height } : null; })()`);
  const text = (selector: string) => page<string | null>(`document.querySelector(${js(selector)})?.textContent ?? null`);
  const has = (selector: string) => page<boolean>(`!!document.querySelector(${js(selector)})`);
  const mouse = (type: string, x: number, y: number) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  async function press(selector: string, ms: number, during?: () => Promise<void>) {
    await settle(evaluate, selector);
    const at = await box(selector);
    if (!at) throw new Error(`no ${selector} on screen`);
    const x = at.x + at.width / 2;
    const y = at.y + at.height / 2;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await mouse("mousePressed", x, y);
    const start = Date.now();
    if (during) await during();
    await sleep(Math.max(0, ms - (Date.now() - start)));
    await mouse("mouseReleased", x, y);
  }
  const hold = (selector: string, during?: () => Promise<void>) => press(selector, HOLD_MS, during);
  const tap = (selector: string) => press(selector, TAP_MS);
  const click = (selector: string) => page<boolean>(`(() => { const el = document.querySelector(${js(selector)}); if (!el) return false; el.click(); return true; })()`);
  const ops = (me = "terry") => page<{ kind: string; [key: string]: unknown }[]>(`window.__ops(${js(me)})`);
  const chips = () => page<(string | null)[]>("window.__chips");
  const title = () => text(".shell-title");
  const followerAt = (t: number) => page<{ song: { key: string }; section: number | null; beat: unknown } | null>(`window.__at(window.__followerState(), ${t})`);
  const leaderState = () => page<any>("window.__leaderState()");
  const followerState = () => page<any>("window.__followerState()");
  const now = () => page<number>("window.__now()");
  const latestGrid = (state: any) => state.click[state.click.length - 1].value as { bpm: number; beatsPerBar: number; startAt: number; firstBar: number } | null;
  const gridAt = (state: any, t: number) => {
    let grid = null;
    for (const step of state.click) if (step.at <= t) grid = step.value;
    return grid as { bpm: number; beatsPerBar: number; startAt: number; firstBar: number } | null;
  };
  const onBarLine = (grid: { startAt: number; bpm: number; beatsPerBar: number }, t: number) => {
    const bar = (60_000 / grid.bpm) * grid.beatsPerBar;
    const off = (((t - grid.startAt) % bar) + bar) % bar;
    return Math.min(off, bar - off) < 1;
  };

  /** Boots the App as `me`, joins the live gig through the strip, answers the click question, and waits for the gig sheet. */
  async function joinAs(me: string, options: { songs?: typeof SONGS; wake?: boolean; follower?: boolean; heldFrames?: boolean } = {}) {
    await page(`window.__boot(${js({ me, hash: "#/bands", songs: options.songs ?? SONGS, wake: options.wake, heldFrames: options.heldFrames })})`);
    await until("Join gig on the strip", () => page<boolean>(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent === "Live")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent === "Live").click()`);
    await until("the click question", () => page<boolean>(`[...document.querySelectorAll(".gig-question button")].some((b) => b.textContent === "Dot only")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent === "Dot only").click()`);    await until("the gig sheet", () => page<string>("location.hash"), (hash) => hash.startsWith("#/gig/band_stage/gig_stage/0"));
    await until(`${me}'s session has the gig state`, () => leaderState(), (state) => state !== null);
    if (options.follower !== false) {
      await page("window.__follow()");
      await until("Sam's phone has the gig state", () => followerState(), (state) => state !== null);
    }
  }
  const asLeader = (options: { songs?: typeof SONGS; wake?: boolean; follower?: boolean; heldFrames?: boolean } = {}) =>
    joinAs("terry", options).then(() => until("the stage bar", () => has("[data-stage-bar]"), Boolean));

  /**
   * Starts the band's click as the leader's own metronome does (`useBandFollow` sends this op when it starts on the leading
   * phone), and waits until it has started. The leader's bar has no Count in since Terry's t849u revert.
   */
  async function startClick() {
    await page(`window.__session().tap({ kind: "countIn", bpm: ${BPM}, beatsPerBar: 4, bars: 1, version: null, rate: 1 })`);
    await until("the click to start", () => leaderState(), (state) => latestGrid(state) !== null);
    const grid = latestGrid(await leaderState())!;
    await until("the count-in to land", now, (t) => t > grid.startAt + 50);
    return grid;
  }
  /** Waits for a band moment just after a bar line, so a tap that starts now lands on the next bar line, about a bar away. */
  async function afterBarLine(grid: { startAt: number }, plusMs = 30) {
    const t = await now();
    const into = (((t - grid.startAt) % BAR_MS) + BAR_MS) % BAR_MS;
    await sleep(BAR_MS - into + plusMs);
  }
  const NEXT = '[data-stage-bar] [aria-label="Next song"]';
  const PREV = '[data-stage-bar] [aria-label="Previous song"]';

  const cases: [string, () => Promise<void>][] = [];
  const it = (name: string, body: () => Promise<void>) => cases.push([name, body]);

  it("a tap on Next moves the band and the chip names the beat it lands on", async () => {
    await asLeader();
    const grid = await startClick();
    await afterBarLine(grid);
    await tap(NEXT);
    const sent = (await ops()).filter((op) => op.kind !== "countIn");
    const goTo = sent.filter((op) => op.kind === "goTo");
    check(goTo.length === 1 && goTo[0].key === "s_brown" && sent.length === 1, `the tap sent one goTo to song 2 (sent ${js(sent)})`);
    const state = await leaderState();
    const at = state.last?.at as number;
    check(onBarLine(grid, at) && at - state.changedAt >= LEAD_MS && at - state.changedAt <= LEAD_MS + BAR_MS, `the move lands on the next bar line at least the lead ahead (lands ${at - state.changedAt} ms after the tap)`);
    const chip = await until("the chip", () => text("[data-stage-chip]"), (words) => !!words, 1000).catch(() => text("[data-stage-chip]"));
    check(chip === "On 1 ▸", `the chip names the beat it lands on: "On 1 ▸" (saw ${js(chip)})`);
    check((await title())?.startsWith("1 of 3") ?? false, `before the landing the leader's chart is still song 1 (${js(await title())})`);
    const f = await until("Sam's phone to hear the move", () => followerState(), (s) => s?.rev === state.rev);
    check((await followerAt(at - 5))?.song.key === "s_bayou" && (await followerAt(at + 5))?.song.key === "s_brown", "Sam's phone flips to song 2 at the landing, not before");
    check(f.last?.at === at, "Sam's phone holds the same landing time");
    await until("the landing", now, (t) => t > at + 100);
    const after = await until("the leader's chart to flip", title, (words) => words?.startsWith("2 of 3") ?? false, 3000).catch(title);
    check(after?.startsWith("2 of 3") ?? false, `after the landing the leader's chart is song 2 (${js(after)})`);
    await sleep(300);
    check(!(await has("[data-stage-now]")), "once the move has landed and nothing is left to say, the bar has no note row");
  });

  const goToKeys = async () => (await ops()).filter((op) => op.kind === "goTo").map((op) => op.key);
  /** True while the leader's last move has not landed yet: the chip shows and band time is before its landing. */
  const stillPending = async () => {
    const state = await leaderState();
    return (await has("[data-stage-chip]")) && !!state.last && (await now()) < state.last.at;
  };

  it("Next, Next inside one bar steps from the move already on its way: the band goes two songs on", async () => {
    await asLeader();
    const grid = await startClick();
    await afterBarLine(grid);
    await tap(NEXT);
    const first = await stillPending();
    await tap(NEXT);
    check(first && (await stillPending()), "the first Next is still on its way when the second tap lands");
    check(js(await goToKeys()) === js(["s_brown", "s_reason"]), `the two taps sent goTo song 2 then song 3 (sent ${js(await goToKeys())})`);
    check(!(await has("[data-stage-note]")), `nothing is refused (row ${js(await text("[data-stage-now]"))})`);
    check(await page<boolean>(`document.querySelector(${js(NEXT)}).disabled`), "with a move to the last song on its way, Next is disabled");
    const state = await leaderState();
    await until("the landing", now, (t) => t > state.last.at + 100);
    const after = await until("the leader's chart to flip", title, (words) => words?.startsWith("3 of 3") ?? false, 3000).catch(title);
    check(after?.startsWith("3 of 3") ?? false, `the leader's chart lands on song 3 (${js(after)})`);
    await until("Sam's phone to hear it", () => followerState(), (s) => s?.rev === state.rev);
    check((await followerAt(state.last.at + 5))?.song.key === "s_reason", `Sam's phone lands on song 3 (${js((await followerAt(state.last.at + 5))?.song.key)})`);
  });

  it("Next, Prev inside one bar on song 2 takes back the move: the band stays on song 2", async () => {
    await asLeader();
    await tap(NEXT);
    await until("song 2 with no click", title, (words) => words?.startsWith("2 of 3") ?? false, 3000);
    await until("the bar to settle", () => has("[data-stage-chip]"), (shown) => !shown, 3000);
    const grid = await startClick();
    await afterBarLine(grid);
    await tap(NEXT);
    const first = await stillPending();
    check(!(await page<boolean>(`document.querySelector(${js(PREV)}).disabled`)), "Prev is enabled with a move to song 3 on its way");
    await tap(PREV);
    check(first && (await stillPending()), "the Next is still on its way when Prev lands");
    check(js(await goToKeys()) === js(["s_brown", "s_reason", "s_brown"]), `Prev sent goTo song 2, the song the band is on, not song 1 (sent ${js(await goToKeys())})`);
    const state = await leaderState();
    await until("the landing", now, (t) => t > state.last.at + 100);
    await sleep(300);
    check((await title())?.startsWith("2 of 3") ?? false, `the leader's chart stays on song 2 (${js(await title())})`);
    await until("Sam's phone to hear it", () => followerState(), (s) => s?.rev === state.rev);
    check((await followerAt(state.last.at + 5))?.song.key === "s_brown", `Sam's phone stays on song 2 (${js((await followerAt(state.last.at + 5))?.song.key)})`);
  });

  it("a Prev or Next the gig refuses says why on the bar's note row", async () => {
    await asLeader();
    // The gig refuses a leader's move only in a race (a take-over not heard yet) or after hours idle, so the session's answer is stubbed once.
    await page(`(() => { const s = window.__session(); const real = s.tap; s.tap = (body) => body.kind === "goTo" ? (s.tap = real, { ok: false, refused: "stale-epoch" }) : real.call(s, body); })()`);
    await tap(NEXT);
    const row = await until("the note row", () => text("[data-stage-note]"), (words) => !!words, 1000).catch(() => text("[data-stage-note]"));
    check(row === "You're not leading now", `the refused Next says "You're not leading now" (row ${js(row)})`);
    check((await goToKeys()).length === 0, "and nothing went to the band");
  });

  it("every stage bar target is at least 44 px tall", async () => {
    await asLeader();
    await startClick();
    await tap(NEXT);
    const sizes = await page<{ name: string; height: number }[]>(
      `[...document.querySelectorAll("[data-stage-bar] button")].filter((b) => b.getBoundingClientRect().height > 0).map((b) => ({ name: b.dataset.stage ?? b.getAttribute("aria-label") ?? b.textContent, height: b.getBoundingClientRect().height }))`,
    );
    const names = sizes.map((s) => s.name);
    for (const need of ["Previous song", "Next song", "Scroll: Off", "undo"]) check(names.includes(need), `the stage bar shows ${need}`);
    const small = sizes.filter((s) => s.height < 44);
    check(sizes.length >= 4 && small.length === 0, `all ${sizes.length} stage bar targets are at least 44 px tall (too small: ${js(small)})`);
    const bar = await box("[data-stage-bar]");
    check(!!bar && bar.y + bar.height <= PHONE.height + 0.5 && bar.y >= PHONE.height / 2, `the stage bar sits in the bottom half of the 844 px screen (${js(bar)})`);
  });

  it("Prev and Next show their whole label at 360 and 390 wide, with nothing pending and with a move pending", async () => {
    const cut = () =>
      page<{ what: string; text: string; out: boolean; w: string; h: string }[]>(`[...document.querySelectorAll("[data-stage-bar] .stage-step")].map((b) => {
        const r = b.getBoundingClientRect();
        return { what: b.getAttribute("aria-label"), text: b.textContent, out: r.left < -0.5 || r.right > innerWidth + 0.5, w: b.scrollWidth + "/" + b.clientWidth, h: b.scrollHeight + "/" + b.clientHeight, cut: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1 };
      }).filter((b) => b.cut || b.out)`);
    const labels = () => page<string[]>(`[...document.querySelectorAll("[data-stage-bar] .stage-step")].map((b) => b.textContent)`);
    try {
      for (const [width, height] of [[360, 780], [390, 844]]) {
        await send("Emulation.setDeviceMetricsOverride", { ...PHONE, width, height });
        await asLeader();
        const idle = await cut();
        check(idle.length === 0 && js(await labels()) === js(["Prev", "Next"]), `at ${width} px, with nothing pending, Prev and Next are whole (cut: ${js(idle)}, labels ${js(await labels())})`);
        const grid = await startClick();
        await afterBarLine(grid);
        await tap(NEXT);
        check((await has('[data-stage="undo"]')) && (await has("[data-stage-chip]")), `at ${width} px the pending move shows its chip and Undo`);
        const pending = await cut();
        check(pending.length === 0 && js(await labels()) === js(["Prev", "Next"]), `at ${width} px, with Next pending, Prev and Next are whole (cut: ${js(pending)})`);
      }
    } finally {
      await send("Emulation.setDeviceMetricsOverride", PHONE);
    }
  });

  // Phone, tablet and computer widths (Terry t929u, Nov 30 2026). The note row's `grid-column: 1 / -1` (stage.css) is what
  // keeps it off the Prev · Scroll · Next line: without it the row takes Prev's column, Prev the middle and Next wraps under.
  it("with the chip and Undo showing, the note row spans the bar above Prev · Scroll · Next at phone, tablet and computer widths", async () => {
    const WIDTHS = [
      { width: 360, height: 780, deviceScaleFactor: 2, mobile: true },
      { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
      { width: 768, height: 1024, deviceScaleFactor: 2, mobile: true },
      { width: 1024, height: 1366, deviceScaleFactor: 2, mobile: true },
      { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
    ];
    const layout = () =>
      page<{ content: number; now: { top: number; bottom: number; left: number; width: number }; buttons: { name: string; top: number; bottom: number; left: number }[] } | null>(`(() => {
        const bar = document.querySelector("[data-stage-bar]");
        const now = bar?.querySelector("[data-stage-now]");
        if (!bar || !now) return null;
        const style = getComputedStyle(bar);
        const at = (el) => el.getBoundingClientRect();
        const n = at(now);
        const buttons = [${js(PREV)}, "[data-stage-bar] .scroll-pill", ${js(NEXT)}].map((s) => document.querySelector(s)).filter(Boolean).map((b) => ({ name: b.textContent, top: at(b).top, bottom: at(b).bottom, left: at(b).left }));
        return { content: bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), now: { top: n.top, bottom: n.bottom, left: n.left, width: n.width }, buttons };
      })()`);
    try {
      for (const metrics of WIDTHS) {
        const at = `at ${metrics.width} px`;
        await send("Emulation.setDeviceMetricsOverride", metrics);
        await asLeader();
        const grid = await startClick();
        await afterBarLine(grid);
        await tap(NEXT);
        check((await stillPending()) && (await has('[data-stage-bar] [data-stage-now] [data-stage="undo"]')), `${at} the pending move shows its chip and Undo on the note row`);
        const l = await layout();
        if (!l || l.buttons.length !== 3) {
          check(false, `${at} the bar has the note row and Prev, Scroll and Next (${js(l)})`);
          continue;
        }
        const [prev, scroll, next] = l.buttons;
        const top = Math.min(...l.buttons.map((b) => b.top));
        check(l.now.bottom <= top + 0.5, `${at} the note row sits above Prev, Scroll and Next (row bottom ${l.now.bottom}, buttons top ${top})`);
        const line = Math.max(...l.buttons.map((b) => b.top)) - top <= 1 && Math.max(...l.buttons.map((b) => b.top)) < Math.min(...l.buttons.map((b) => b.bottom));
        check(line && prev.left < scroll.left && scroll.left < next.left, `${at} Prev, Scroll and Next stay in order on one line, sharing a row top (${js(l.buttons.map((b) => [b.name, Math.round(b.left), Math.round(b.top)]))})`);
        check(Math.abs(l.now.width - l.content) <= 1, `${at} the note row spans the bar's content width (row ${l.now.width}, bar less padding ${l.content})`);
      }
    } finally {
      await send("Emulation.setDeviceMetricsOverride", PHONE);
    }
  });

  it("Undo within 5 s before the landing cancels and no phone flips", async () => {
    await asLeader();
    const grid = await startClick();
    await afterBarLine(grid);
    await tap(NEXT);
    const moved = await leaderState();
    const at = moved.last.at as number;
    const shown = await until("Undo", () => box('[data-stage="undo"]'), Boolean, 1000).catch(() => null);
    check(!!shown, "Undo shows after the tap");
    await tap('[data-stage="undo"]');
    const sent = await ops();
    const undo = sent.find((op) => op.kind === "undo");
    check(!!undo && undo.target === sent.find((op) => op.kind === "goTo")?.opId, `Undo sent an undo op for the goTo (sent ${js(sent.map((op) => op.kind))})`);
    const undone = await until("Sam's phone to hear the undo", () => followerState(), (s) => s?.rev === moved.rev + 1);
    check((await now()) < at, "the undo was sent before the landing");
    await until("the landing time to pass", now, (t) => t > at + 200);
    check((await page<any>(`window.__at(window.__followerState(), ${at + 100})`))?.song.key === "s_bayou", "Sam's phone never flips: still song 1 after the landing time");
    check(undone.current.every((step: { value: string }) => step.value === "s_bayou"), "Sam's phone holds no step to song 2");
    check((await title())?.startsWith("1 of 3") ?? false, `the leader's chart never flips (${js(await title())})`);
    check(!(await box('[data-stage="undo"]')), "Undo is gone once the move is undone");
  });

  it("Undo shows for at most 5 s and is gone once the move has landed", async () => {
    await asLeader();
    await tap(NEXT);
    await sleep(LEAD_MS + 300);
    check(!(await box('[data-stage="undo"]')), "with no click the move lands after the lead, and Undo is gone after it lands");
    const { at } = (await leaderState()).last ?? { at: 0 };
    await sleep(5200);
    check(!(await box('[data-stage="undo"]')) && (await now()) > at, "5 s on, no Undo is offered");
  });

  it("a section op held in the last beat before Next lands never turns song 2 (reducer sweep)", async () => {
    // Every moment a section op can land while Next is pending, on the real reducer: song 2 stays at its top a bar after it opens.
    const sweep = await page<string[]>(`(() => {
      const { startGig, reduce, position } = window.__pure;
      let n = 0;
      const op = (s, body, now) => reduce(s, { opId: "terry-" + ++n, epoch: s.epoch, ...body }, { by: "terry", now, lead: ${LEAD_MS} });
      const s0 = op(startGig({ gigId: "g", order: ["a", "b"], leader: "terry", admin: "ann", backup: null, lineup: ["terry"], route: "auto", scrollAlong: false, now: 0 }), { kind: "countIn", bpm: ${BPM}, beatsPerBar: 4, bars: 1, version: null, rate: 1 }, 0).state;
      const start = s0.click[s0.click.length - 1].value.startAt;
      const wrong = [];
      for (let nextAt = start + ${BAR_MS} + 50; nextAt < start + ${2 * BAR_MS}; nextAt += 500) {
        const one = op(s0, { kind: "goTo", key: "b" }, nextAt).state;
        const songAt = one.current[one.current.length - 1].at;
        for (let fire = nextAt + 100; fire < songAt; fire += 100) {
          const out = op(one, { kind: "section", index: 2 }, fire);
          const s = out.ok ? out.state : one;
          const sections = [5, ${BAR_MS + 5}, ${2 * BAR_MS + 5}].map((d) => position(s, songAt + d).section);
          if (sections.some((section) => section !== null)) wrong.push("Next at +" + (nextAt - start) + ", section at " + (fire - songAt) + " ms: " + JSON.stringify(sections));
        }
      }
      return wrong;
    })()`);
    check(sweep.length === 0, `no section op before Next lands turns song 2 (${sweep.length} wrong${sweep.length ? ": " + sweep.slice(0, 3).join("; ") : ""})`);
  });

  it("Hand off, Change backup and Take the lead appear only for the roles PLAN section 6 allows", async () => {
    const matrix = await page<Record<string, unknown> | null>(`(() => {
      const menu = window.__stage.stageMenu;
      if (typeof menu !== "function") return null;
      const { startGig } = window.__pure;
      const s = startGig({ gigId: "g", order: ["a"], leader: "terry", admin: "ann", backup: "mike", lineup: ["terry", "mike", "sam", "ann", "gus"], route: "auto", scrollAlong: false, now: 0 });
      const out = {};
      for (const me of ["terry", "ann", "mike", "sam", "gus", "rob"]) for (const heard of ["answering", "quiet", "dropped"]) out[me + "/" + heard] = menu(s, me, heard);
      out["ann-leads/answering"] = menu({ ...s, leader: "ann", backup: "mike" }, "ann", "answering");
      return out;
    })()`);
    check(matrix !== null, "stage-bar.tsx exports stageMenu(state, me, heard)");
    if (matrix) {
      const want = (handOff: boolean, changeBackup: boolean, takeLead: boolean) => js({ handOff, changeBackup, takeLead });
      const rows: [string, string][] = [];
      for (const heard of ["answering", "quiet", "dropped"]) {
        rows.push([`terry/${heard}`, want(true, true, false)]);
        rows.push([`ann/${heard}`, want(false, true, true)]);
        rows.push([`mike/${heard}`, want(false, false, heard === "dropped")]);
        rows.push([`sam/${heard}`, want(false, false, false)]);
        rows.push([`gus/${heard}`, want(false, false, false)]);
        rows.push([`rob/${heard}`, want(false, false, false)]);
      }
      rows.push(["ann-leads/answering", want(true, true, false)]);
      const wrong = rows.filter(([key, expected]) => js(matrix[key]) !== expected).map(([key, expected]) => `${key}: ${js(matrix[key])} not ${expected}`);
      check(wrong.length === 0, `leader: Hand off and Change backup; admin: Change backup and Take the lead any time; backup: Take the lead once the leader dropped; member, guest, removed: none (${wrong.join("; ") || "all 19 rows"})`);
    }
    await asLeader();
    check(!(await has('[data-stage="more"]')), "the leading phone's slim bar has no ••• (Terry t849u)");

    await joinAs("ann", { follower: false });
    check(!(await has("[data-stage-bar]")), "the admin who isn't leading gets no stage bar");
    const menuItems = async (name: string) => {
      await until(`${name}'s •••`, () => has('[data-stage="more"]'), Boolean);
      await tap('[data-stage="more"]');
      await until(`${name}'s menu`, () => has("[data-stage-menu]"), Boolean);
      return page<string[]>(`[...document.querySelectorAll("[data-stage-menu] button")].map((b) => b.dataset.stage)`);
    };
    const annItems = await menuItems("Ann");
    check(!annItems.includes("hand-off") && annItems.includes("change-backup") && annItems.includes("take-lead"), `the admin's ••• has Change backup and Take the lead (${js(annItems)})`);
    await joinAs("sam", { follower: false });
    const samItems = await menuItems("Sam");
    check(js(samItems) === js(["cancel"]) && !(await has("[data-stage-bar]")), `a member's ••• has Close only, with Leave on the top bar, and no stage bar (${js(samItems)})`);
    await joinAs("mike", { follower: false });
    const mikeItems = await menuItems("Mike");
    check(js(mikeItems) === js(["cancel"]), `the backup's ••• has no Take the lead while the leader is answering (${js(mikeItems)})`);
  });

  it("the admin's Change backup sends the backup they tap and closes, and Escape closes the ••• menu", async () => {
    await joinAs("ann");
    await until("the admin's •••", () => has('[data-stage="more"]'), Boolean);
    // As for Take the lead, the admin's phone sends an op once it has the band's clock.
    await until("Ann's band clock", () => page<number | null>("window.__session().bandNow()"), (t) => t !== null, 20_000);
    await tap('[data-stage="more"]');
    await tap('[data-stage="change-backup"]');
    await until("the backup list", () => has('[data-stage-backup="sam"]'), Boolean);
    check(!(await has('[data-stage-backup="terry"]')) && (await has('[data-stage-backup=""]')), "the list offers the bandmates and No backup, not the leader");
    await tap('[data-stage-backup="sam"]');
    const sent = await ops("ann");
    check(sent.length === 1 && sent[0].kind === "setBackup" && sent[0].userId === "sam", `tapping Sam sends one setBackup to Sam (sent ${js(sent)})`);
    check(!(await has("[data-stage-panel]")) && !(await has("[data-stage-menu]")), "the list closes");
    const state = await until("the gig to hold Sam as the backup", () => leaderState(), (s) => s?.backup === "sam");
    const f = await until("Sam's phone to hear it", () => followerState(), (s) => s?.rev === state.rev);
    check(f.backup === "sam", `Sam's phone holds Sam as the backup (${js(f.backup)})`);
    await tap('[data-stage="more"]');
    await settle(evaluate, '[data-stage="change-backup"]', { capMs: 300 });
    check((await text('[data-stage="change-backup"]')) === "Change backup · Sam", `the menu names the new backup (${js(await text('[data-stage="change-backup"]'))})`);
    await tap('[data-stage="change-backup"]');
    await until("the backup list", () => has('[data-stage-backup="sam"]'), Boolean);
    await tap('[data-stage-backup="sam"]');
    await settle(evaluate, '[data-stage="more"]', { capMs: 100 });
    await sleep(100); // the absence window under test: a late setBackup would land here
    check((await ops("ann")).length === 1 && !(await has("[data-stage-panel]")), `tapping the backup already picked sends nothing and closes the list (sent ${js(await ops("ann"))})`);
    await tap('[data-stage="more"]');
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await settle(evaluate, '[data-stage="more"]', { capMs: 100 });
    await sleep(100); // the absence window under test: a late send would land here
    check(!(await has("[data-stage-menu]")), "Escape closes the ••• menu");
    check((await ops("ann")).length === 1, "and sends nothing");
  });

  it("the admin's Take the lead in ••• takes the lead only on a hold and closes the menu", async () => {
    await joinAs("ann", { follower: false });
    await until("the admin's •••", () => has('[data-stage="more"]'), Boolean);
    // A take-over needs the band's clock, which a follower's phone has once a link to the leader answers (about 9 s here).
    await until("Ann's band clock", () => page<number | null>("window.__session().bandNow()"), (t) => t !== null, 20_000);
    await tap('[data-stage="more"]');
    await until("Take the lead", () => has('[data-stage="take-lead"]'), Boolean);
    await tap('[data-stage="take-lead"]');
    await sleep(LEAD_MS);
    check((await ops("ann")).length === 0, `a tap on Take the lead sends nothing (sent ${js(await ops("ann"))})`);
    check(await has('[data-stage="take-lead"]'), "and the menu stays open");
    await hold('[data-stage="take-lead"]');
    const sent = await ops("ann");
    check(sent.length === 1 && sent[0].kind === "takeOver", `a hold sends one takeOver (sent ${js(sent)})`);
    check(!(await has("[data-stage-menu]")), "the menu closes");
    const state = await until("Ann to lead", () => leaderState(), (s) => s?.leader === "ann");
    check(state.leader === "ann", "the gig names Ann the leader");
    check(!!(await until("Ann's stage bar", () => has("[data-stage-bar]"), Boolean, 3000).catch(() => false)), "Ann's phone now has the stage bar");
  });

  it("a refused wake lock says 'Your screen may sleep', and a held one says nothing", async () => {
    const words = () => page<string>("document.body.textContent");
    await asLeader({ wake: false });
    await until("the wake-lock note", words, (all) => all.includes("Your screen may sleep"), 3000).catch(() => "");
    check((await words()).includes("Your screen may sleep"), "a refused wake lock says \"Your screen may sleep\"");
    await asLeader({ wake: true });
    await sleep(500);
    check(!(await words()).includes("Your screen may sleep"), "a held wake lock says nothing");
  });

  /** Frames as [gap in ms, how many]: a well screen's, a slow one's, and the 22 ms of Terry's Fold as its refresh rate dips. */
  type Frames = [gapMs: number, frames: number];
  const well = (ms: number): Frames => [16.7, Math.round(ms / 16.7)];
  const slow = (ms: number): Frames => [33, Math.round(ms / 33)];
  const lasts = (runs: Frames[]) => runs.reduce((ms, [gap, frames]) => ms + gap * frames, 0);
  const replay = (...runs: Frames[]) => page<{ at: number; words: string | null }[]>(`window.__replay(${js(runs)})`);
  const heldLeader = () => asLeader({ follower: false, heldFrames: true });
  /** The note follows the middle of the last 30 frames, so it turns up to one second after the 5 s, and never before them. */
  const justAfterHold = (ms: number) => ms >= SLOW_HOLD_MS && ms <= SLOW_HOLD_MS + 1000;

  it("slow screen (a): short dips in the frame rate never show the note", async () => {
    const dips = (gapMs: number): Frames[] => Array.from({ length: 26 }, () => [well(6_800 - 15 * gapMs), [gapMs, 15]] as Frames[]).flat();
    await heldLeader();
    const fold = await replay(...dips(22));
    check(fold.length === 0, `0.3 s of 22 ms frames every 6.8 s for 3 minutes, Terry's Fold, shows no note (${fold.filter((c) => c.words).length} shown, first ${js(fold[0] ?? null)})`);
    await heldLeader();
    const deep = await replay(...dips(33));
    check(deep.length === 0, `nor do dips to 33 ms frames (${deep.filter((c) => c.words).length} shown, first ${js(deep[0] ?? null)})`);
    await heldLeader();
    const cinema = await replay([20.8, 1000]);
    check(cinema.length === 0, `nor does a screen that always runs at 48 Hz, 20.8 ms a frame (${js(cinema)})`);
  });

  it("slow screen (b): steady 33 ms frames show the note after 5 s, not before", async () => {
    await heldLeader();
    const lead = [well(2_000)];
    const seen = await replay(...lead, slow(12_000));
    const after = seen.length ? seen[0].at - lasts(lead) : NaN;
    check(seen.length === 1 && seen[0].words === SLOW_NOTE && justAfterHold(after), `the note shows once, ${Math.round(after)} ms after the frames slowed, and stays (${js(seen)})`);
    await heldLeader();
    const broken = await replay(well(2_000), slow(4_500), well(1_000), slow(4_500), well(1_000));
    check(broken.length === 0, `two slow stretches of 4.5 s with a second between them do not add up to one (${js(broken)})`);
  });

  it("slow screen (c): back at 16.7 ms frames the note clears after 5 s, not before", async () => {
    await heldLeader();
    check((await replay(well(2_000), slow(8_000))).at(-1)?.words === SLOW_NOTE, "the note is up");
    const relapse = await replay(well(4_000), slow(2_000), well(4_000), slow(2_000));
    check(relapse.length === 0, `4 s of well frames at a time do not clear it (${js(relapse)})`);
    const seen = await replay(well(12_000));
    check(seen.length === 1 && seen[0].words === null && justAfterHold(seen[0].at), `it clears once, ${seen[0]?.at} ms after the frames recovered (${js(seen)})`);
  });

  it("slow screen (e): stalls over 50 ms do not count, and no frames show nothing", async () => {
    await heldLeader();
    const stalls = await replay([60, 400]);
    check(stalls.length === 0, `24 s of nothing but 60 ms stalls, so no frame to go by, shows no note (${js(stalls)})`);
    const away = await replay(well(2_000), slow(1_500), [10_000, 1], slow(1_500));
    check(away.length === 0, `10 s with the app in the background is no slow screen (${js(away)})`);
    await heldLeader();
    const mixed = await replay(...Array.from({ length: 100 }, () => [[33, 3], [60, 1]] as Frames[]).flat());
    check(mixed.length === 1 && mixed[0].words === SLOW_NOTE, `stalls among steady 33 ms frames do not hide the slow screen either (${js(mixed)})`);
  });

  /** What is wrong with where the note stands on the screen now: its words cut or on over two lines, a control under it, a small tap target, a sideways scroll. */
  const noteFaults = () =>
    page<string[]>(`(() => {
      const note = document.querySelector("[data-stage-note]");
      if (!note) return ["no note"];
      const faults = [];
      const range = document.createRange();
      range.selectNodeContents(note);
      const print = range.getBoundingClientRect();
      const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      if (lines > 2) faults.push(lines + " lines");
      const box = note.getBoundingClientRect();
      if (print.left < box.left - 1 || print.right > box.right + 1 || print.top < box.top - 1 || print.bottom > box.bottom + 1) faults.push("words cut: " + Math.round(print.width) + " px in " + Math.round(box.width));
      if (box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight) faults.push("off the screen");
      for (const control of document.querySelectorAll("button, a, input, select")) {
        const r = control.getBoundingClientRect();
        if (!r.width || !r.height || control.closest("[inert]")) continue;
        const name = control.getAttribute("aria-label") || control.textContent;
        if (r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top) faults.push("over " + name);
        if (control.closest(".live-nav, .stage-drawer-body") && (r.width < 43.5 || r.height < 43.5)) faults.push(name + " is " + Math.round(r.width) + "x" + Math.round(r.height));
      }
      if (document.documentElement.scrollWidth > innerWidth) faults.push("scrolls sideways");
      return faults;
    })()`);

  it("slow screen (d): a screen that stays slow gets the new words, which fit at every width, and nothing says Low Power", async () => {
    const note = () => text("[data-stage-note]");
    const lowPower = () => page<boolean>(`/low power/i.test(document.body.textContent)`);
    async function layouts(who: string) {
      for (const theme of ["stage", "day"]) {
        for (const width of [360, 390, 768, 1024, 1280]) {
          await send("Emulation.setDeviceMetricsOverride", { ...PHONE, width });
          await page(`document.documentElement.dataset.theme = ${js(theme)}`);
          await settle(evaluate, "[data-stage-note]");
          const faults = await noteFaults();
          check(faults.length === 0, `${who}, ${width} px, ${theme}: the note fits and covers nothing (${faults.join("; ") || "ok"})`);
          if (!SHOTS) continue;
          const { data } = await send("Page.captureScreenshot", { format: "png" });
          writeFileSync(join(SHOTS, `${who.replaceAll(" ", "-")}-${width}-${theme}.png`), Buffer.from(data, "base64"));
        }
      }
      await send("Emulation.setDeviceMetricsOverride", PHONE);
    }
    try {
      await asLeader({ follower: false });
      await page("window.__busyFrames(28)");
      const shown = await until("the slow-screen note", note, (words) => words !== null, SLOW_HOLD_MS + 5_000);
      check(shown === SLOW_NOTE, `a slow screen says "${SLOW_NOTE}" (saw ${js(shown)})`);
      check(!(await lowPower()), "no text on the leader's screen says Low Power");
      check(await has("[data-stage-bar] [data-stage-now] [data-stage-note]"), "the note is on the bar's own row");
      await layouts("leader");
      await tap("[data-stage-handle]");
      await layouts("leader drawer");
      await tap("[data-stage-handle]");
      await send("Emulation.setDeviceMetricsOverride", { ...PHONE, width: 360 });
      await afterBarLine(await startClick());
      await tap(NEXT);
      const row = await page<{ chip: boolean; undo: boolean; words: string | null; note: number } | null>(`(() => { const row = document.querySelector("[data-stage-now]"); const note = row?.querySelector("[data-stage-note]"); return note ? { chip: !!row.querySelector("[data-stage-chip]"), undo: !!row.querySelector('[data-stage="undo"]'), words: note.textContent, note: Math.round(note.getBoundingClientRect().height) } : null; })()`);
      check(!!row?.chip && row.undo && row.words === SLOW_NOTE && row.note <= 24, `beside the landing chip and Undo at 360 px the note keeps to one line (${js(row)})`);
      await send("Emulation.setDeviceMetricsOverride", PHONE);
      await page(`window.__hub.rooms.get("terry").drop()`);
      const lost = await until("the lost-reach note", note, (words) => words !== SLOW_NOTE, 3000).catch(note);
      check(lost === "Your phone isn't reaching anyone", `a phone that reaches nobody says that first (saw ${js(lost)})`);
      await page(`window.__hub.rooms.get("terry").back()`);
      await until("the slow-screen note again", note, (words) => words === SLOW_NOTE, 5000);
      await page("window.__busyFrames(0)");
      await until("the note to clear", () => has("[data-stage-now]"), (there) => !there, SLOW_HOLD_MS + 5_000);
      check((await note()) === null, "once the screen has recovered the note goes, and the row with it");

      await joinAs("sam", { follower: false });
      await page("window.__busyFrames(28)");
      const follower = await until("the follower's slow-screen note", note, (words) => words !== null, SLOW_HOLD_MS + 5_000);
      check(follower === SLOW_NOTE && !(await lowPower()), `a follower's phone says the same (saw ${js(follower)})`);
      await layouts("follower");
    } finally {
      await page("window.__busyFrames(0)");
      await send("Emulation.setDeviceMetricsOverride", PHONE);
      await page(`delete document.documentElement.dataset.theme`);
    }
  });

  it("a gig with one song disables Prev and Next", async () => {
    await asLeader({ songs: SONGS.slice(0, 1) });
    const both = await page<{ disabled: boolean; text: string }[]>(`[${js(PREV)}, ${js(NEXT)}].map((s) => document.querySelector(s)).filter(Boolean).map((b) => ({ disabled: b.disabled, text: b.textContent }))`);
    check(both.length === 2 && both.every((b) => b.disabled), `Prev and Next are there and disabled (${js(both)})`);
    await page(`document.querySelector(${js(NEXT)})?.click()`);
    await sleep(LEAD_MS);
    check((await ops()).length === 0, "a click on the disabled Next sends nothing");
  });

  it("no grid shows the chip as 'Now'", async () => {
    await asLeader();
    await page("window.__chips = []");
    await tap(NEXT);
    const state = await leaderState();
    check(state.last.at - state.changedAt === LEAD_MS, `with the click stopped the move lands one lead (${LEAD_MS} ms) after the tap (${state.last.at - state.changedAt} ms)`);
    await sleep(LEAD_MS + 100);
    check((await chips()).includes("Now") && !(await chips()).some((c) => c?.startsWith("On ")), `the chip says "Now" (saw ${js(await chips())})`);
  });

  it("a leader who lost every route sees 'Your phone isn't reaching anyone', and the controls still move the leader's own chart", async () => {
    await asLeader();
    await sleep(300);
    check(!(await has("[data-stage-now]")), "with nothing to say the bar has no note row");
    await page(`window.__hub.rooms.get("terry").drop()`);
    const note = await until("the note", () => text("[data-stage-note]"), (words) => words === "Your phone isn't reaching anyone", 3000).catch(() => text("[data-stage-note]"));
    check(note === "Your phone isn't reaching anyone", `the stage bar says "Your phone isn't reaching anyone" (saw ${js(note)})`);
    check(await has("[data-stage-bar] [data-stage-now] [data-stage-note]"), "on the bar's one-line row");
    await tap(NEXT);
    const after = await until("the leader's chart to flip", title, (words) => words?.startsWith("2 of 3") ?? false, 3000).catch(title);
    check(after?.startsWith("2 of 3") ?? false, `the leader's own chart moves to song 2 (${js(after)})`);
    check((await followerAt(await now()))?.song.key === "s_bayou", "Sam's phone, out of reach, stays on song 1");
    await tap(NEXT);
    await until("the leader's chart to flip again", title, (words) => words?.startsWith("3 of 3") ?? false, 3000).catch(title);
    check((await ops()).length === 0, "nothing was sent while out of reach");
    // Re-tick during reconnect: two moves while out of reach, then the room comes back.
    await page(`window.__hub.rooms.get("terry").back()`);
    await until("Sam's phone to catch up", () => followerAt(Date.now() + 1e9), (at) => at?.song.key === "s_reason", 5000).catch(() => null);
    const f = await page<any>(`window.__at(window.__followerState(), window.__now())`);
    check(f?.song.key === "s_reason", `back in reach, Sam's phone shows song 3 (${js(f?.song)})`);
    const revs = await page<number[]>(`window.__hub.sends.filter((s) => s.me === "terry" && s.kind === "gig-op").map((s) => s.rev)`);
    check(new Set(revs).size === revs.length && revs.length >= 1, `the band got the latest state once, no duplicate (${js(revs)})`);
    await sleep(300);
    check((await text("[data-stage-note]")) !== "Your phone isn't reaching anyone", "the note goes once the room is back");
  });

  it("a follower phone that drops out and comes back shows the band's song", async () => {
    await asLeader();
    await page(`window.__hub.rooms.get("sam").drop()`);
    await tap(NEXT);
    const state = await leaderState();
    await sleep(LEAD_MS + 100);
    check((await followerState()).rev < state.rev, "while out, Sam's phone does not have the move");
    await page(`window.__hub.rooms.get("sam").back()`);
    const f = await until("Sam's phone to catch up", () => followerState(), (s) => s?.rev === state.rev, 5000).catch(() => followerState());
    check(f?.rev === state.rev && (await followerAt(await now()))?.song.key === "s_brown", `back, Sam's phone is on song 2 (${js(f?.rev)} of ${state.rev})`);
  });

  it("the gig stage bar shows only while this phone leads a live gig, and it is the slim Prev · Scroll · Next bar", async () => {
    await page(`window.__boot(${js({ me: "terry", hash: "#/bands", songs: SONGS })})`);
    await sleep(300);
    check(!(await has("[data-stage-bar]")), "before joining, no stage bar");
    await asLeader();
    check(await has("[data-stage-bar]"), "leading the live gig, the stage bar is up");
    const bar = await page<{ nav: boolean; buttons: { label: string | null; text: string; height: number }[] } | null>(`(() => {
      const bar = document.querySelector("[data-stage-bar]");
      return bar && { nav: bar.matches("nav.live-nav"), buttons: [...bar.querySelectorAll("button")].map((b) => ({ label: b.getAttribute("aria-label"), text: b.textContent, height: Math.round(b.getBoundingClientRect().height) })) };
    })()`);
    check(!!bar?.nav && js(bar.buttons) === js([{ label: "Previous song", text: "Prev", height: 44 }, { label: null, text: "Scroll: Off", height: 44 }, { label: "Next song", text: "Next", height: 44 }]), `it is the StageBar: Prev, Scroll: Off and Next, each 44 px (${js(bar)})`);
    await page(`(() => { const s = window.__hub.held; window.__hub.held = { ...s, rev: s.rev + 1, status: "ended" }; window.__hub.rooms.get("terry").hear({ kind: "gig-state", state: window.__hub.held, at: s.changedAt }); })()`);
    await until("the gig to end", () => page<string>("document.body.textContent"), (all) => all.includes("That's the gig. Nice playing."), 4000).catch(() => "");
    check(!(await has("[data-stage-bar]")), "once the gig has ended, no stage bar");
  });

  it("the existing Live buttons are unchanged outside a gig", async () => {
    const nav = async () =>
      page<{ html: string; heights: number[]; chrome: number; count: { fontSize: string; lineHeight: string } } | null>(`(() => {
        const nav = document.querySelector(".live-nav");
        if (!nav) return null;
        const count = nav.querySelector(".live-count");
        const style = getComputedStyle(count);
        return {
          html: nav.outerHTML,
          heights: [...nav.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().height)),
          chrome: Math.round(nav.getBoundingClientRect().height - count.getBoundingClientRect().height),
          count: { fontSize: style.fontSize, lineHeight: style.lineHeight },
        };
      })()`);
    await page(`window.__boot(${js({ me: null, hash: "#/live/1/0", songs: SONGS })})`);
    const solo = await until("the solo bar", nav, (found) => found !== null);
    check(solo?.html === SOLO_NAV.html, `signed out, #/live/1/0's bar has the base markup${solo?.html === SOLO_NAV.html ? "" : `: ${solo?.html}`}`);
    const sized = (bar: typeof solo) => js(bar?.heights) === js(SOLO_NAV.heights) && bar?.chrome === SOLO_NAV.chrome && js(bar?.count) === js(SOLO_NAV.count);
    const sizes = (bar: typeof solo) => `${js(bar?.heights)}, bar ${bar?.chrome} px past its count line, count ${js(bar?.count)}`;
    check(sized(solo), `and the base sizes (${sizes(solo)})`);
    for (const font of ["serif", "monospace"]) {
      await page(`(() => { const s = document.createElement("style"); s.id = "font-probe"; s.textContent = "* { font-family: ${font} !important; }"; document.head.append(s); })()`);
      const other = await nav();
      await page(`document.getElementById("font-probe").remove()`);
      check(sized(other), `and the same sizes in ${font}, as another phone's font would give (${sizes(other)})`);
    }
    check(!(await has("[data-stage-bar]")), "with no gig there is no stage bar");
    await joinAs("terry");
    await page(`location.hash = "#/live/1/0"`);
    const during = await until("the solo bar", nav, (found) => found !== null);
    check(during?.html === SOLO_NAV.html && js(during?.heights) === js(SOLO_NAV.heights), `while this phone leads a gig, #/live/1/0 still has the base bar${during?.html === SOLO_NAV.html ? "" : `: ${during?.html}`}`);
    check(!(await has("[data-stage-bar]")), "and no stage bar");
  });

  // CHECK_STAGE_ONLY=<words> runs the cases whose name holds them, for working on one.
  const only = process.env.CHECK_STAGE_ONLY;
  for (const [name, body] of cases) {
    if (only && !name.includes(only)) continue;
    const before = failures;
    try {
      await body();
    } catch (error) {
      check(false, `${name}: ${(error as Error).message}`);
    }
    console.log(`${failures === before ? "ok  " : "FAIL"} ${name}`);
  }
}

await main().catch((error) => {
  failures += 1;
  console.log(`FAIL check:stage could not run: ${(error as Error).stack ?? error}`);
});
if (failures > 0) {
  console.log(`check:stage: ${failures} FAIL`);
  process.exit(1);
}
console.log("check:stage passed");
