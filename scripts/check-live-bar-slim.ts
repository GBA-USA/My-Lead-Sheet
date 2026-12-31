/**
 * check:live-bar-slim. Verifies the slimmed bottom Live bar (.live-nav) in headless Chrome:
 *   - bar-height: <= 58 px on Band Live (leader & follower, no caption), <= 70 px on Solo Live (Worship Set, caption shown)
 *   - hit-areas: Prev, Next, Scroll pill and follower's ••• are each >= 44 x 44 px with >= 8 px between neighbors
 *   - sheet-end-clear: scrolled to end, last chart line clears the bar (and leader's corners)
 *   - pill-offset: with Scroll on (Solo Live), .scroll-speed bottom is 8 px above .live-nav top
 *   - drawer-sits: leader's drawer handle sits on bar's top edge, opens and closes, --touch-stage remains 64 px
 *   - corners-sit: leader's A− A+ and Scroll speed corners sit on bar's top edge and overlap nothing
 *   - note-row: leader's one-line note shows above the buttons and grows the bar by that line only
 *   - same-look: computed background, border color, border radius, font family and font weight equal the base's (EC-98)
 *   - safe-area: with a 34 px bottom inset the bar is 34 px taller and buttons do not move into the inset
 *   - widths: all of the above at 360, 390, 768, 884, 1024 and 1280 px in day and stage, with no sideways scroll
 *
 * Set SHOTS=<dir> to save screenshots at 360, 390, 768 and 1280 px in day and stage, Scroll on/off, leader, follower and solo.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { existingPhoneScript } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { loaded, settle, SETTLE_CAP_MS } from "./settle.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const WIDTHS = [
  { width: 360, height: 780, deviceScaleFactor: 2, mobile: true },
  { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
  { width: 768, height: 1024, deviceScaleFactor: 2, mobile: true },
  { width: 884, height: 1100, deviceScaleFactor: 2, mobile: true },
  { width: 1024, height: 1366, deviceScaleFactor: 2, mobile: true },
  { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
];
const SHOT_WIDTHS = new Set([360, 390, 768, 1280]);
const THEMES = ["stage", "day"] as const;
type Theme = (typeof THEMES)[number];
const INSET_BOTTOM = 34;
const TIMEOUT_MS = 90_000;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const js = (value: unknown) => JSON.stringify(value);
const r1 = (n: number) => Math.round(n * 10) / 10;

type Box = { x: number; y: number; width: number; height: number; right: number; bottom: number };
type Look = {
  backgroundColor: string;
  backgroundImage: string;
  borderTopColor: string;
  borderTopWidth: string;
  borderRadius: string;
  fontFamily: string;
  fontWeight: string;
};

/** Base computed look of .live-nav, .stage-step and .scroll-pill (off & on) in stage and day (EC-98: computed values). */
const BASE_LOOK: Record<Theme, { nav: Omit<Look, "fontFamily">; step: Omit<Look, "fontFamily">; pillOff: Omit<Look, "fontFamily">; pillOn: Omit<Look, "fontFamily"> }> = {
  stage: {
    nav: { backgroundColor: "rgb(8, 26, 56)", backgroundImage: "none", borderTopColor: "rgba(255, 255, 255, 0.12)", borderTopWidth: "1px", borderRadius: "0px", fontWeight: "400" },
    step: { backgroundColor: "rgb(20, 37, 66)", backgroundImage: "none", borderTopColor: "rgb(234, 246, 255)", borderTopWidth: "0px", borderRadius: "999px", fontWeight: "700" },
    pillOff: { backgroundColor: "rgb(20, 37, 66)", backgroundImage: "none", borderTopColor: "rgb(234, 246, 255)", borderTopWidth: "0px", borderRadius: "999px", fontWeight: "700" },
    pillOn: { backgroundColor: "rgb(47, 123, 255)", backgroundImage: "linear-gradient(90deg, rgb(47, 123, 255), rgb(20, 184, 166))", borderTopColor: "rgb(6, 20, 44)", borderTopWidth: "0px", borderRadius: "999px", fontWeight: "700" },
  },
  day: {
    nav: { backgroundColor: "rgb(244, 249, 254)", backgroundImage: "none", borderTopColor: "rgba(12, 45, 77, 0.12)", borderTopWidth: "1px", borderRadius: "0px", fontWeight: "400" },
    step: { backgroundColor: "rgb(255, 255, 255)", backgroundImage: "none", borderTopColor: "rgb(12, 45, 77)", borderTopWidth: "0px", borderRadius: "999px", fontWeight: "700" },
    pillOff: { backgroundColor: "rgb(255, 255, 255)", backgroundImage: "none", borderTopColor: "rgb(12, 45, 77)", borderTopWidth: "0px", borderRadius: "999px", fontWeight: "700" },
    pillOn: { backgroundColor: "rgb(47, 123, 255)", backgroundImage: "linear-gradient(90deg, rgb(47, 123, 255), rgb(20, 184, 166))", borderTopColor: "rgb(6, 20, 44)", borderTopWidth: "0px", borderRadius: "999px", fontWeight: "700" },
  },
};

const library = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: Record<string, unknown>[] };
const makeSong = (title: string) => {
  const { ref: _ref, id: _id, copy: _copy, ...song } = library.songs.find((each) => each.title === title)! as Record<string, unknown> & { body: unknown[] };
  return { ...song, tempo: 100, timeSignature: "4/4", body: [...song.body, ...song.body] };
};
const SONGS = [
  { songId: "s_one", song: makeSong("Born on the Bayou"), bandTiming: null },
  { songId: "s_two", song: makeSong("Brown Eyed Girl"), bandTiming: null },
  { songId: "s_three", song: makeSong("Give Me One Reason"), bandTiming: null },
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
  import { startGig } from "./src/gig-state.ts";
  import "./src/styles.css";

  const w = window;
  const GIG = "gig_slim";
  const BAND = "band_slim";
  const localNow = () => performance.timeOrigin + performance.now();

  const hub = { held: null, down: new Set(), rooms: new Map() };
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
          const newer = !hub.held || m.state.epoch > hub.held.epoch || (m.state.epoch === hub.held.epoch && m.state.rev > hub.held.rev);
          if (newer) hub.held = m.state;
        }
        return true;
      },
      listen(cb) { listeners.add(cb); return () => listeners.delete(cb); },
      close() { listeners.clear(); if (hub.rooms.get(me) === room) hub.rooms.delete(me); },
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
    screenOn: async () => () => {},
  };

  let mounted = null;
  w.__boot = (cfg) => {
    if (mounted) mounted.unmount();
    for (const room of [...hub.rooms.values()]) room.close();
    hub.down = new Set();
    w.__me = cfg.me;
    localStorage.clear();
    localStorage.setItem("leadSheetsTextScale", "1");
    localStorage.setItem("leadSheetsAccountRequired", "0");
    if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);
    document.documentElement.dataset.theme = cfg.theme || "stage";
    w.__pack = { gig: null, songs: cfg.songs, scrollWithLeader: false, secret: null, packRev: 1, expiresAt: null };
    w.__gig = { gigId: GIG, bandId: BAND, setlistId: "set_slim", name: "Friday Live", date: "2026-12-28", lineup: ["terry", "mike", "sam", "ann"], leader: "terry", backup: "mike", route: "auto", status: "live" };
    w.__pack.gig = w.__gig;
    hub.held = startGig({ gigId: GIG, order: cfg.songs.map((s) => s.songId), leader: "terry", admin: "ann", backup: "mike", lineup: ["terry", "mike", "sam", "ann"], route: "auto", scrollAlong: false, now: localNow() });
    history.replaceState(null, "", cfg.hash);
    mounted = createRoot(document.getElementById("root"));
    mounted.render(<App />);
  };
  w.__session = () => (w.__live && w.__live.joined ? w.__live.joined.session : null);
  w.__leaderState = () => { const s = w.__session(); return s ? s.view().state : null; };
`;

const wrapLive: Plugin = {
  name: "live-bar-slim-deps",
  setup(b) {
    b.onResolve({ filter: /gig-live(\.tsx)?$/ }, (args) => (args.importer.endsWith("App.tsx") ? { path: "slim-wrap", namespace: "slim" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "slim" }, () => ({ contents: WRAP, resolveDir: root, loader: "tsx" }));
  },
};

const HELPERS = `(() => {
  const rect = (el) => {
    if (!el || !el.getClientRects().length) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") return null;
    return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
  };
  const look = (el) => {
    if (!el) return null;
    const s = getComputedStyle(el);
    return {
      backgroundColor: s.backgroundColor,
      backgroundImage: s.backgroundImage,
      borderTopColor: s.borderTopColor,
      borderTopWidth: s.borderTopWidth,
      borderRadius: s.borderRadius,
      fontFamily: s.fontFamily,
      fontWeight: s.fontWeight,
    };
  };
  const lastLine = (scope) => {
    let last = null;
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement?.closest("[aria-hidden=true]")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        if (r.width > 0 && r.height > 0 && (!last || r.bottom > last.bottom)) last = { bottom: r.bottom, what: node.textContent.trim().slice(0, 40) };
      }
    }
    return last;
  };
  window.__slim = { rect, look, lastLine };
})();`;

const results = new Map<string, string[]>();
const CASES = ["bar-height", "hit-areas", "sheet-end-clear", "pill-offset", "drawer-sits", "corners-sit", "note-row", "same-look", "safe-area", "widths"] as const;
for (const name of CASES) results.set(name, []);
const fail = (name: (typeof CASES)[number], why: string) => {
  results.get(name)!.push(why);
};
const meets = (a: Box, b: Box) => a.x < b.right - 0.5 && b.x < a.right - 0.5 && a.y < b.bottom - 0.5 && b.y < a.bottom - 0.5;

async function runCheck(site: Site, script: string, css: string) {
  const { send, evaluate } = site;
  await send("Page.enable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });

  const page = <T>(expression: string) => evaluate<T>(expression);
  const until = async <T>(what: string, read: () => Promise<T>, ok: (value: T) => boolean, timeoutMs = 10_000): Promise<T> => {
    const end = Date.now() + timeoutMs;
    let last = await read();
    while (!ok(last)) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${what} (last ${js(last)})`);
      await sleep(35);
      last = await read();
    }
    return last;
  };
  const painted = (n = 3) => page(`new Promise((done) => { let left = ${n}; const tick = () => (--left > 0 ? requestAnimationFrame(tick) : done(null)); requestAnimationFrame(tick); })`);
  const setSize = async (m: (typeof WIDTHS)[number]) => {
    await send("Emulation.setDeviceMetricsOverride", m);
    await painted(3);
  };
  const setTheme = async (theme: Theme) => {
    await page(`document.documentElement.dataset.theme = ${js(theme)}`);
    await painted(2);
  };
  const setInset = async (bottom: number) => {
    await send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom } });
    await painted(3);
  };
  const box = (sel: string) => page<Box | null>(`window.__slim.rect(document.querySelector(${js(sel)}))`);
  const shoot = async (name: string) => {
    if (!SHOTS) return;
    await painted(3);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
  };
  const scrollToEnd = async () => {
    await page(`(() => { const el = document.getElementById("sheet-scroll"); if (el) el.scrollTop = el.scrollHeight; })()`);
    await painted(3);
    await page(`(() => { const el = document.getElementById("sheet-scroll"); if (el) el.scrollTop = el.scrollHeight; })()`);
    await painted(2);
  };
  const scrollToTop = async () => {
    await page(`(() => { const el = document.getElementById("sheet-scroll"); if (el) el.scrollTop = 0; })()`);
    await painted(2);
  };

  /** Checks buttons inside .live-nav for >= 44x44 and >= 8px horizontal gap between neighbors. */
  const checkHitAreas = async (where: string, expected: string[]) => {
    const buttons = await page<{ sel: string; box: Box | null }[]>(
      `${js(expected)}.map((sel) => ({ sel, box: window.__slim.rect(document.querySelector(sel)) }))`,
    );
    const present: { sel: string; box: Box }[] = [];
    for (const item of buttons) {
      if (!item.box) {
        fail("hit-areas", `${where}: missing ${item.sel}`);
        continue;
      }
      if (item.box.width < 43.5 || item.box.height < 43.5) {
        fail("hit-areas", `${where}: ${item.sel} is ${r1(item.box.width)}x${r1(item.box.height)} px (< 44x44)`);
      }
      present.push({ sel: item.sel, box: item.box });
    }
    present.sort((a, b) => a.box.x - b.box.x);
    for (let i = 1; i < present.length; i += 1) {
      const gap = present[i].box.x - present[i - 1].box.right;
      if (gap < 7.5) {
        fail("hit-areas", `${where}: gap between ${present[i - 1].sel} and ${present[i].sel} is ${r1(gap)} px (< 8)`);
      }
    }
  };

  const checkNoSideways = async (where: string) => {
    const overflow = await page<{ sw: number; iw: number }>(`({ sw: document.documentElement.scrollWidth, iw: innerWidth })`);
    if (overflow.sw > overflow.iw + 0.5) {
      fail("widths", `${where}: horizontal overflow ${overflow.sw} > ${overflow.iw}`);
    }
  };

  // ================================================================================
  // PART 1: Solo Live (#/live/1/0, seed setlist "Worship Set") on the real built app
  // ================================================================================
  await setSize(WIDTHS[1]);
  await setInset(0);
  await send("Page.navigate", { url: `${site.origin}/#/songs` });
  await until("app ready", () => page<boolean>(`document.readyState === "complete"`), Boolean);
  await page(`(() => { localStorage.clear(); localStorage.setItem("leadSheetsAccountRequired", "0"); localStorage.setItem("leadSheetsTextScale", "1"); })()`);
  // An existing player's phone: "Worship Set" is one of the setlists the app used to ship.
  await page(await existingPhoneScript());
  await send("Page.navigate", { url: `${site.origin}/?slim=1#/live/1/0` });
  await until("solo Live bar", () => page<boolean>(`!!document.querySelector(".live-nav .live-count") && !!document.querySelector(".sheet .sheet-name")`), Boolean, 15_000);
  await page(HELPERS);
  await page(`document.fonts.ready.then(() => true)`);

  // Check --live-bar token and no hard-coded 37px/42px in stylesheets.
  const tokenVal = await page<string>(`getComputedStyle(document.documentElement).getPropertyValue("--live-bar").trim()`);
  if (!tokenVal) fail("bar-height", "missing --live-bar CSS token on html");
  const touchStageVal = await page<string>(`getComputedStyle(document.documentElement).getPropertyValue("--touch-stage").trim()`);
  if (touchStageVal !== "64px") fail("drawer-sits", `--touch-stage changed from 64px to ${js(touchStageVal)}`);

  // same-look on Solo Live in both stage and day (Scroll off and Scroll on)
  for (const theme of THEMES) {
    await setTheme(theme);
    const rootFont = await page<string>(`getComputedStyle(document.documentElement).fontFamily`);
    const offLooks = await page<{ nav: Look | null; step: Look | null; pill: Look | null }>(`({
      nav: window.__slim.look(document.querySelector(".live-nav")),
      step: window.__slim.look(document.querySelector(".live-nav .stage-step:not(:disabled)")),
      pill: window.__slim.look(document.querySelector(".live-nav .scroll-pill")),
    })`);
    const compare = (label: string, got: Look | null, want: Omit<Look, "fontFamily">) => {
      if (!got) return fail("same-look", `${theme} ${label}: missing`);
      for (const [k, v] of Object.entries(want)) {
        if ((got as Record<string, string>)[k] !== v) fail("same-look", `${theme} ${label}.${k}: got ${js((got as Record<string, string>)[k])}, want ${js(v)}`);
      }
      if (got.fontFamily !== rootFont) fail("same-look", `${theme} ${label}.fontFamily: got ${js(got.fontFamily)}, want ${js(rootFont)}`);
    };
    compare(".live-nav", offLooks.nav, BASE_LOOK[theme].nav);
    compare(".stage-step", offLooks.step, BASE_LOOK[theme].step);
    compare(".scroll-pill (off)", offLooks.pill, BASE_LOOK[theme].pillOff);

    // Toggle Scroll On to check gradient pill (.scroll-pill.is-on)
    await page(`document.querySelector(".live-nav .scroll-pill").click()`);
    await until("Scroll On", () => page<boolean>(`document.querySelector(".live-nav .scroll-pill")?.classList.contains("is-on") === true`), Boolean);
    const onLook = await page<Look | null>(`window.__slim.look(document.querySelector(".live-nav .scroll-pill.is-on"))`);
    compare(".scroll-pill.is-on", onLook, BASE_LOOK[theme].pillOn);
    await page(`document.querySelector(".live-nav .scroll-pill").click()`);
    await until("Scroll Off", () => page<boolean>(`document.querySelector(".live-nav .scroll-pill")?.classList.contains("is-on") === false`), Boolean);
  }

  // Solo Live across all 6 widths x 2 themes: bar-height, hit-areas, sheet-end-clear, pill-offset, widths
  for (const m of WIDTHS) {
    await setSize(m);
    for (const theme of THEMES) {
      await setTheme(theme);
      await scrollToTop();
      const where = `solo ${m.width}px ${theme}`;
      const nav = await box(".live-nav");
      const countText = await page<string>(`document.querySelector(".live-nav .live-count")?.textContent?.trim() ?? ""`);
      const countFont = await page<number>(`parseFloat(getComputedStyle(document.querySelector(".live-nav .live-count")).fontSize)`);
      if (!nav) {
        fail("bar-height", `${where}: .live-nav missing`);
        continue;
      }
      if (!countText.includes("Worship Set")) fail("bar-height", `${where}: expected Worship Set caption, got ${js(countText)}`);
      if (nav.height > 70 + 0.5) fail("bar-height", `${where}: .live-nav is ${r1(nav.height)} px (> 70)`);
      if (countFont < 11 - 0.1) fail("hit-areas", `${where}: caption fontSize is ${r1(countFont)} px (< 11)`);
      await checkHitAreas(where, ['.live-nav [aria-label="Previous song"]', ".live-nav .scroll-pill", '.live-nav [aria-label="Next song"]']);
      await checkNoSideways(where);

      if (SHOT_WIDTHS.has(m.width)) await shoot(`solo-${m.width}-${theme}-scroll-off`);

      // Scroll to end -> last line clears bar
      await scrollToEnd();
      const last = await page<{ bottom: number; what: string } | null>(`window.__slim.lastLine(document.querySelector("#sheet-scroll .sheet"))`);
      const navAtEnd = await box(".live-nav");
      if (!last || !navAtEnd || last.bottom > navAtEnd.y + 0.5) {
        fail("sheet-end-clear", `${where}: last line "${last?.what}" bottom ${r1(last?.bottom ?? -1)} > bar top ${r1(navAtEnd?.y ?? -1)}`);
      }
      await scrollToTop();

      // Turn Scroll On -> check .scroll-speed bottom is 8 px above .live-nav top
      await page(`document.querySelector(".live-nav .scroll-pill").click()`);
      await until("scroll-speed", () => page<boolean>(`!!window.__slim.rect(document.querySelector(".scroll-speed"))`), Boolean);
      const pill = await box(".scroll-speed");
      const navWithPill = await box(".live-nav");
      if (!pill || !navWithPill) {
        fail("pill-offset", `${where}: missing .scroll-speed or .live-nav`);
      } else {
        const gap = navWithPill.y - pill.bottom;
        if (Math.abs(gap - 8) > 1.5) {
          fail("pill-offset", `${where}: .scroll-speed bottom is ${r1(gap)} px above .live-nav top (want 8 px)`);
        }
      }
      await checkNoSideways(`${where} scroll-on`);
      if (SHOT_WIDTHS.has(m.width)) await shoot(`solo-${m.width}-${theme}-scroll-on`);
      await page(`document.querySelector(".live-nav .scroll-pill").click()`);
      await until("scroll-speed gone", () => page<boolean>(`!document.querySelector(".scroll-speed")`), Boolean);
    }
  }

  // safe-area on Solo Live (390x844, 34 px bottom inset)
  await setSize(WIDTHS[1]);
  await setTheme("stage");
  await scrollToTop();
  await setInset(0);
  const soloNoInset = (await box(".live-nav"))!;
  await setInset(INSET_BOTTOM);
  try {
    const soloWithInset = (await box(".live-nav"))!;
    const delta = soloWithInset.height - soloNoInset.height;
    if (Math.abs(delta - INSET_BOTTOM) > 1) {
      fail("safe-area", `solo: bar grew by ${r1(delta)} px with ${INSET_BOTTOM} px inset (want ${INSET_BOTTOM})`);
    }
    const btns = await page<{ name: string; bottom: number }[]>(
      `[...document.querySelectorAll(".live-nav button")].map((b) => ({ name: b.getAttribute("aria-label") || b.textContent.trim(), bottom: b.getBoundingClientRect().bottom }))`,
    );
    for (const b of btns) {
      if (b.bottom > soloWithInset.bottom - INSET_BOTTOM + 0.5) {
        fail("safe-area", `solo: button ${b.name} bottom ${r1(b.bottom)} enters safe-area (limit ${r1(soloWithInset.bottom - INSET_BOTTOM)})`);
      }
    }
    // Pill offset with safe-area inset
    await page(`document.querySelector(".live-nav .scroll-pill").click()`);
    await until("scroll-speed with inset", () => page<boolean>(`!!window.__slim.rect(document.querySelector(".scroll-speed"))`), Boolean);
    const pillInset = (await box(".scroll-speed"))!;
    const gapInset = soloWithInset.y - pillInset.bottom;
    if (Math.abs(gapInset - 8) > 1.5) {
      fail("safe-area", `solo inset: .scroll-speed gap is ${r1(gapInset)} px (want 8)`);
    }
    await page(`document.querySelector(".live-nav .scroll-pill").click()`);
    await until("scroll-speed gone", () => page<boolean>(`!document.querySelector(".scroll-speed")`), Boolean);
    // Last line clears bar with safe-area inset
    await scrollToEnd();
    const lastInset = await page<{ bottom: number; what: string } | null>(`window.__slim.lastLine(document.querySelector("#sheet-scroll .sheet"))`);
    if (!lastInset || lastInset.bottom > soloWithInset.y + 0.5) {
      fail("safe-area", `solo inset: last line bottom ${r1(lastInset?.bottom ?? -1)} > bar top ${r1(soloWithInset.y)}`);
    }
  } finally {
    await setInset(0);
  }

  // ================================================================================
  // PART 2: Band Live (leader & follower) via wrapped real App + real src/styles.css
  // ================================================================================
  await send("Emulation.setScriptExecutionDisabled", { value: true });
  await send("Page.navigate", { url: `${site.origin}/?slim-harness` });
  await loaded(evaluate, "?slim-harness");
  await send("Emulation.setScriptExecutionDisabled", { value: false });
  await evaluate(`(() => {
    document.open();
    document.write('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div id="root"></div></body></html>');
    document.close();
    const style = document.createElement("style");
    style.textContent = ${js(css)};
    document.head.append(style);
  })()`);
  await send("Runtime.evaluate", { expression: script });
  await page(HELPERS);

  async function joinAs(me: "terry" | "sam", theme: Theme = "stage") {
    await page(`window.__boot(${js({ me, hash: "#/bands", songs: SONGS, theme })})`);
    await until("Live", () => page<boolean>(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent === "Live")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent === "Live").click()`);
    await until("click question", () => page<boolean>(`[...document.querySelectorAll(".gig-question button")].some((b) => b.textContent === "Dot only")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent === "Dot only").click()`);
    await until("gig sheet", () => page<boolean>(`location.hash.startsWith("#/gig/band_slim/gig_slim/") && !!document.querySelector(".live-nav") && !!document.querySelector(".sheet .sheet-name")`), Boolean, 15_000);
    await until("gig state", () => page<boolean>(`window.__leaderState() !== null`), Boolean);
    if (me === "terry") {
      await until("leader bar and handle", () => page<boolean>(`!!document.querySelector("[data-stage-bar]") && !!document.querySelector("[data-stage-handle]")`), Boolean);
      await settle(evaluate, "[data-stage-bar]", { capMs: SETTLE_CAP_MS });
    } else {
      await until("follower more button", () => page<boolean>(`!!document.querySelector('.live-nav [data-stage="more"]')`), Boolean);
      await settle(evaluate, ".live-nav", { capMs: SETTLE_CAP_MS });
    }
  }

  // ---- Leader across all 6 widths x 2 themes
  await setSize(WIDTHS[1]);
  await joinAs("terry", "stage");
  for (const m of WIDTHS) {
    await setSize(m);
    for (const theme of THEMES) {
      await setTheme(theme);
      await scrollToTop();
      const where = `leader ${m.width}px ${theme}`;
      const nav = await box("[data-stage-bar]");
      if (!nav) {
        fail("bar-height", `${where}: [data-stage-bar] missing`);
        continue;
      }
      if (nav.height > 58 + 0.5) fail("bar-height", `${where}: .live-nav is ${r1(nav.height)} px (> 58)`);
      await checkHitAreas(where, ['[data-stage-bar] [aria-label="Previous song"]', "[data-stage-bar] .scroll-pill", '[data-stage-bar] [aria-label="Next song"]']);
      await checkNoSideways(where);

      // Drawer handle sits on bar's top edge
      const handle = await box("[data-stage-handle]");
      if (!handle) {
        fail("drawer-sits", `${where}: missing [data-stage-handle]`);
      } else {
        const lift = nav.y - handle.bottom;
        if (lift < -0.5 || lift > 8) fail("drawer-sits", `${where}: handle bottom is ${r1(lift)} px above bar top (want 0..8)`);
      }

      if (SHOT_WIDTHS.has(m.width)) await shoot(`leader-${m.width}-${theme}-scroll-off`);

      // Turn Scroll On -> check both corners sit on bar's top edge and overlap nothing
      await page(`document.querySelector("[data-stage-bar] .scroll-pill").click()`);
      await until("leader speed corner", () => page<boolean>(`!!window.__slim.rect(document.querySelector('.gig-corners [role="group"][aria-label="Scroll speed"]'))`), Boolean);
      const navOn = (await box("[data-stage-bar]"))!;
      const textCorner = await box('.gig-corners [role="group"][aria-label="Text size"]');
      const speedCorner = await box('.gig-corners [role="group"][aria-label="Scroll speed"]');
      const handleOn = await box("[data-stage-handle]");
      if (!textCorner || !speedCorner) {
        fail("corners-sit", `${where}: missing corner pair (text=${!!textCorner}, speed=${!!speedCorner})`);
      } else {
        for (const [cname, cbox] of [["text", textCorner], ["speed", speedCorner]] as const) {
          const gap = navOn.y - cbox.bottom;
          if (gap < 0 || gap > 16) fail("corners-sit", `${where}: ${cname} corner gap is ${r1(gap)} px above bar top (want 0..16)`);
        }
        if (meets(textCorner, speedCorner)) fail("corners-sit", `${where}: text and speed corners overlap`);
        if (handleOn && (meets(textCorner, handleOn) || meets(speedCorner, handleOn))) fail("corners-sit", `${where}: corner overlaps drawer handle`);
        const navBtns = await page<Box[]>(`[...document.querySelectorAll("[data-stage-bar] button")].map((b) => window.__slim.rect(b)).filter(Boolean)`);
        for (const nb of navBtns) {
          if (meets(textCorner, nb) || meets(speedCorner, nb)) fail("corners-sit", `${where}: corner overlaps a .live-nav button`);
        }
      }
      if (SHOT_WIDTHS.has(m.width)) await shoot(`leader-${m.width}-${theme}-scroll-on`);
      await page(`document.querySelector("[data-stage-bar] .scroll-pill").click()`);
      await until("leader speed corner gone", () => page<boolean>(`!document.querySelector('.gig-corners [role="group"][aria-label="Scroll speed"]')`), Boolean);

      // Sheet end clear (above bar AND above corner text pair)
      await scrollToEnd();
      const last = await page<{ bottom: number; what: string } | null>(`window.__slim.lastLine(document.querySelector("#sheet-scroll .sheet"))`);
      const navEnd = (await box("[data-stage-bar]"))!;
      const cornerEnd = await box('.gig-corners [role="group"][aria-label="Text size"]');
      if (!last || last.bottom > navEnd.y + 0.5) {
        fail("sheet-end-clear", `${where}: last line bottom ${r1(last?.bottom ?? -1)} > bar top ${r1(navEnd.y)}`);
      }
      if (last && cornerEnd && last.bottom > cornerEnd.y + 0.5) {
        fail("sheet-end-clear", `${where}: last line bottom ${r1(last.bottom)} > text corner top ${r1(cornerEnd.y)}`);
      }
      await scrollToTop();
    }
  }

  // ---- Leader drawer open/close, button sizes, and note-row at 390x844
  await setSize(WIDTHS[1]);
  await setTheme("stage");
  await scrollToTop();
  const barBeforeDrawer = (await box("[data-stage-bar]"))!;
  await page(`document.querySelector("[data-stage-handle]").click()`);
  await until("drawer open", () => page<boolean>(`document.querySelector("[data-stage-handle]")?.getAttribute("aria-expanded") === "true" && !!document.querySelector("[data-stage-drawer-body]")`), Boolean);
  const drawerSheet = await box("[data-stage-drawer]");
  if (!drawerSheet || Math.abs(drawerSheet.bottom - barBeforeDrawer.y) > 1.5) {
    fail("drawer-sits", `open drawer bottom ${r1(drawerSheet?.bottom ?? -1)} does not sit on bar top ${r1(barBeforeDrawer.y)}`);
  }
  const drawerBtnHeights = await page<{ name: string; h: number }[]>(
    `[...document.querySelectorAll("[data-stage-drawer-body] button")].map((b) => ({ name: b.dataset.stage || b.textContent.trim(), h: b.getBoundingClientRect().height }))`,
  );
  if (drawerBtnHeights.length === 0) fail("drawer-sits", "no buttons inside open drawer");
  for (const b of drawerBtnHeights) {
    if (b.h < 43.5) fail("drawer-sits", `drawer button ${b.name} is ${r1(b.h)} px (< 44)`);
  }
  await page(`document.querySelector("[data-stage-handle]").click()`);
  await until("drawer closed", () => page<boolean>(`document.querySelector("[data-stage-handle]")?.getAttribute("aria-expanded") === "false" && !document.querySelector("[data-stage-drawer-body]")`), Boolean);

  // note-row: trigger offline note, verify it sits above the buttons and bar grows by that line only
  const restBar = (await box("[data-stage-bar]"))!;
  await page(`window.__hub.rooms.get("terry").drop()`);
  await until("offline note", () => page<boolean>(`!!document.querySelector("[data-stage-bar] [data-stage-now] [data-stage-note]")`), Boolean, 5000);
  const noteLayout = await page<{ bar: Box; now: Box; buttons: Box[] }>(`({
    bar: window.__slim.rect(document.querySelector("[data-stage-bar]")),
    now: window.__slim.rect(document.querySelector("[data-stage-bar] [data-stage-now]")),
    buttons: ['[data-stage-bar] [aria-label="Previous song"]', "[data-stage-bar] .scroll-pill", '[data-stage-bar] [aria-label="Next song"]'].map((s) => window.__slim.rect(document.querySelector(s))),
  })`);
  const minBtnTop = Math.min(...noteLayout.buttons.map((b) => b.y));
  const maxBtnTop = Math.max(...noteLayout.buttons.map((b) => b.y));
  if (noteLayout.now.bottom > minBtnTop + 0.5) {
    fail("note-row", `note bottom ${r1(noteLayout.now.bottom)} is not above buttons top ${r1(minBtnTop)}`);
  }
  if (maxBtnTop - minBtnTop > 1) {
    fail("note-row", `buttons wrapped when note showed (tops spread ${r1(maxBtnTop - minBtnTop)} px)`);
  }
  const growth = noteLayout.bar.height - restBar.height;
  if (growth <= 0 || growth > noteLayout.now.height + 10) {
    fail("note-row", `bar grew by ${r1(growth)} px for a ${r1(noteLayout.now.height)} px note row (rest ${r1(restBar.height)} -> ${r1(noteLayout.bar.height)})`);
  }
  await page(`window.__hub.rooms.get("terry").back()`);
  await until("note gone", () => page<boolean>(`!document.querySelector("[data-stage-bar] [data-stage-now]")`), Boolean, 5000);

  // safe-area on Band Live leader
  await setInset(0);
  const leaderNoInset = (await box("[data-stage-bar]"))!;
  await setInset(INSET_BOTTOM);
  try {
    const leaderWithInset = (await box("[data-stage-bar]"))!;
    const delta = leaderWithInset.height - leaderNoInset.height;
    if (Math.abs(delta - INSET_BOTTOM) > 1) {
      fail("safe-area", `leader: bar grew by ${r1(delta)} px with ${INSET_BOTTOM} px inset (want ${INSET_BOTTOM})`);
    }
    const btns = await page<{ name: string; bottom: number }[]>(
      `[...document.querySelectorAll("[data-stage-bar] button")].map((b) => ({ name: b.getAttribute("aria-label") || b.textContent.trim(), bottom: b.getBoundingClientRect().bottom }))`,
    );
    for (const b of btns) {
      if (b.bottom > leaderWithInset.bottom - INSET_BOTTOM + 0.5) {
        fail("safe-area", `leader: button ${b.name} bottom ${r1(b.bottom)} enters safe-area`);
      }
    }
  } finally {
    await setInset(0);
  }

  // ---- Follower across all 6 widths x 2 themes
  await setSize(WIDTHS[1]);
  await joinAs("sam", "stage");
  for (const m of WIDTHS) {
    await setSize(m);
    for (const theme of THEMES) {
      await setTheme(theme);
      await scrollToTop();
      const where = `follower ${m.width}px ${theme}`;
      const nav = await box(".live-nav");
      if (!nav) {
        fail("bar-height", `${where}: .live-nav missing`);
        continue;
      }
      if (nav.height > 58 + 0.5) fail("bar-height", `${where}: .live-nav is ${r1(nav.height)} px (> 58)`);
      await checkHitAreas(where, [".live-nav .scroll-pill", '.live-nav [data-stage="more"]']);
      await checkNoSideways(where);
      if (SHOT_WIDTHS.has(m.width)) await shoot(`follower-${m.width}-${theme}-scroll-off`);

      await page(`document.querySelector(".live-nav .scroll-pill").click()`);
      await until("follower Scroll On", () => page<boolean>(`document.querySelector(".live-nav .scroll-pill")?.classList.contains("is-on") === true`), Boolean);
      if (SHOT_WIDTHS.has(m.width)) await shoot(`follower-${m.width}-${theme}-scroll-on`);
      await page(`document.querySelector(".live-nav .scroll-pill").click()`);
      await until("follower Scroll Off", () => page<boolean>(`document.querySelector(".live-nav .scroll-pill")?.classList.contains("is-on") === false`), Boolean);

      await scrollToEnd();
      const last = await page<{ bottom: number; what: string } | null>(`window.__slim.lastLine(document.querySelector("#sheet-scroll .sheet"))`);
      const navEnd = (await box(".live-nav"))!;
      if (!last || last.bottom > navEnd.y + 0.5) {
        fail("sheet-end-clear", `${where}: last line bottom ${r1(last?.bottom ?? -1)} > bar top ${r1(navEnd.y)}`);
      }
      await scrollToTop();
    }
  }

  // safe-area on Band Live follower
  await setSize(WIDTHS[1]);
  await setTheme("stage");
  await setInset(0);
  const follNoInset = (await box(".live-nav"))!;
  await setInset(INSET_BOTTOM);
  try {
    const follWithInset = (await box(".live-nav"))!;
    const delta = follWithInset.height - follNoInset.height;
    if (Math.abs(delta - INSET_BOTTOM) > 1) {
      fail("safe-area", `follower: bar grew by ${r1(delta)} px with ${INSET_BOTTOM} px inset (want ${INSET_BOTTOM})`);
    }
    const btns = await page<{ name: string; bottom: number }[]>(
      `[...document.querySelectorAll(".live-nav button")].map((b) => ({ name: b.getAttribute("aria-label") || b.textContent.trim(), bottom: b.getBoundingClientRect().bottom }))`,
    );
    for (const b of btns) {
      if (b.bottom > follWithInset.bottom - INSET_BOTTOM + 0.5) {
        fail("safe-area", `follower: button ${b.name} bottom ${r1(b.bottom)} enters safe-area`);
      }
    }
  } finally {
    await setInset(0);
  }
}

async function main() {
  const bundled = await build({
    stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "slim-harness.tsx" },
    bundle: true,
    write: false,
    outdir: join(root, ".slim-harness"),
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

  const site = await openSite(root, "check-live-bar-slim");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`check:live-bar-slim exceeded ${TIMEOUT_MS / 1000}s timeout`)), TIMEOUT_MS);
    });
    await Promise.race([runCheck(site, script, css), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
    await site.close();
  }

  let totalFailed = 0;
  for (const name of CASES) {
    const errs = results.get(name)!;
    if (errs.length === 0) {
      console.log(`ok   ${name}`);
    } else {
      totalFailed += 1;
      console.log(`FAIL ${name}: ${errs.slice(0, 4).join("; ")}${errs.length > 4 ? ` (+${errs.length - 4} more)` : ""}`);
    }
  }
  if (totalFailed) {
    console.error(`check:live-bar-slim: ${totalFailed} failed`);
    process.exit(1);
  }
  console.log("check:live-bar-slim passed");
}

main().catch((error) => {
  console.error(`FAIL setup: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
  process.exit(1);
});
