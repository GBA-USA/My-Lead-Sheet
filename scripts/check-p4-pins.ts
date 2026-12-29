/**
 * check:p4-pins (plan 4, p4-cleanup). Pins what the player sees and does with the text size and scroll speed buttons, so
 * the plan-end cleanup can prove it changed nothing, and checks that each rule has one copy in the source.
 *
 * The six control groups: A− A+ in a song's top bar, A− A+ in Settings, the leader's corner A− A+ in a live gig, the
 * leader's corner Scroll slower and Scroll faster, the speed group at the bottom right of a song page while it scrolls,
 * and the same group above the nav on setlist Live.
 *
 * P1 to P4 are pins: boxes and names, seeded speed taps, seeded text taps, and the look. P5 to P7 read the source:
 * one live speed-steps component, one rule set for the A− A+ box, and no `textSize` on `PersonalSettings`.
 *
 * The harness is check:gig-corners': the real App in headless Chrome, App's `./gig-live` import wrapped only to
 * hand `useGigStage` stand-in deps, and a page-side band room. Songs are made up here. Every page stores
 * `leadSheetsTextScale` = 1 before the App first renders. Literals here are CSS facts (fixed boxes, computed colors,
 * radius, opacity); positions are relations.
 *
 * `--snapshot <file>` writes every button's box, font size, colors, border, radius and opacity for the six groups at
 * 360, 390 and 768 px, in the stage and day themes, with and without reduced motion, at rest and at the ends.
 * `--compare <a> <b>` prints every difference between two snapshots and exits 1 if there is one. `P4_SEED=<n>` replays a
 * seeded run.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { openSite, type Site } from "./chrome.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SMALL = { width: 360, height: 740, deviceScaleFactor: 2, mobile: true };
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const TABLET = { width: 768, height: 1024, deviceScaleFactor: 2, mobile: true };
const WIDTHS = [SMALL, PHONE, TABLET];
const THEMES = ["stage", "day"] as const;
const TAP_MS = 60;
const BPM = 120;
const SHEET_FONTS = ["13.6px", "16px", "18.4px", "20.8px", "24px", "27.2px"];
const SEQUENCES = 500;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const js = (value: unknown) => JSON.stringify(value);

// ---------------------------------------------------------------- the cases' tallies

const results = new Map<string, string[]>();
const CASES = ["P1 boxes and names", "P2 speed taps", "P3 text taps", "P4 look", "P5 one speed-steps component", "P6 one size rule set", "P7 no dead field"];
for (const name of CASES) results.set(name, []);
function expect(name: string, ok: boolean, reason: string) {
  if (!ok) results.get(name)!.push(reason);
  return ok;
}

// ---------------------------------------------------------------- made-up songs

const NAMES = ["Copper Kettle", "Lantern Road", "Paper Boats", "Slow Tide", "Orchard Hill", "Northbound", "Sawdust", "Blue Smoke", "Field Day", "Night Ferry", "Low Sun", "Long Way Round"];
const KEYS: [string, string, "major" | "minor"][] = [["A major", "A", "major"], ["D major", "D", "major"], ["E minor", "E", "minor"], ["G major", "G", "major"], ["C major", "C", "major"], ["B minor", "B", "minor"], ["F major", "F", "major"], ["A minor", "A", "minor"], ["E major", "E", "major"], ["F# minor", "F#", "minor"], ["Bb major", "Bb", "major"], ["D mixolydian over a pedal, capo 2 (sounds in E)", "D", "major"]];
const TEMPOS = [96, 100, 104, 108, 112, 116, 120, 124, 132, 128, 88, null];
const WORDS = ["amber", "bicycle", "canvas", "dandelion", "ember", "fiddle", "granite", "harbor", "ivy", "juniper", "kestrel", "lantern", "meadow", "nickel", "oatmeal", "pebble", "quill", "ribbon", "saffron", "thimble", "umber", "velvet", "willow", "yarrow", "zephyr"];
const rowWords = (n: number) => `${WORDS[n % WORDS.length]} ${WORDS[(n * 7 + 3) % WORDS.length]} ${n + 1}`;

type ChartLine = { chords?: string; lyrics?: string; bars?: string };
type Section = { heading: string; lines: ChartLine[] };
function body(rows: number, chips: string[]): Section[] {
  const lines: ChartLine[] = Array.from({ length: rows }, (_, n) => ({ chords: "A       D", lyrics: rowWords(n) }));
  return [{ heading: "VERSE", lines }, ...chips.map((heading, i) => ({ heading, lines: [{ chords: "E       A", lyrics: rowWords(rows + i) }] }))];
}
/** Long songs, so no scroll reaches the end while a seeded loop runs. */
const ROWS = 300;
const song = (i: number) => ({
  title: NAMES[i],
  artist: "The Test Pressings",
  keyLabel: KEYS[i][0],
  keyRoot: KEYS[i][1],
  keyMode: KEYS[i][2],
  keyNote: "",
  tempo: i === 0 ? BPM : TEMPOS[i],
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: body(ROWS, ["CHORUS", "BRIDGE", "OUTRO"]),
});
const SONGS = NAMES.map((_, i) => ({ songId: `s_${i + 1}`, song: song(i), bandTiming: null }));
const OWN = [song(0), song(3)];

// ---------------------------------------------------------------- the page (check:gig-corners' harness)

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
  import { startGig } from "./src/gig-state.ts";
  import { addOwnSetlist, addOwnSongs } from "./src/storage.ts";
  import "./src/styles.css";

  const w = window;
  const GIG = "gig_corners";
  const BAND = "band_corners";
  const localNow = () => performance.timeOrigin + performance.now();

  const hub = { held: null, sends: [], log: [], down: new Set(), rooms: new Map() };
  w.__hub = hub;
  function fakeRoom(me) {
    const listeners = new Set();
    const tell = (m) => [...listeners].forEach((cb) => cb(m));
    const later = (run) => setTimeout(() => { if (!hub.down.has(me)) run(); }, 5);
    const room = {
      get state() { return hub.down.has(me) ? "down" : "open"; },
      send(m) {
        if (hub.down.has(me)) return false;
        hub.log.push({ me, kind: m.kind });
        // As worker/room.ts joinGig does, the leader's socket joining is told to every other phone in the gig too.
        if (m.kind === "join-gig") {
          const peers = (you) => ({ kind: "gig", gigId: GIG, you: you + "-sock", leader: hub.held ? hub.held.leader + "-sock" : null, openedAt: 0 });
          later(() => tell(peers(me)));
          if (hub.held && hub.held.leader === me) for (const [who, other] of hub.rooms) if (who !== me) other.hear(peers(who));
        }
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
    screenOn: async () => () => {},
  };

  let mounted = null;
  w.__boot = (cfg) => {
    if (mounted) mounted.unmount();
    if (w.__follower) w.__follower.close();
    w.__follower = null;
    if (w.__mike) w.__mike.close();
    w.__mike = null;
    for (const room of [...hub.rooms.values()]) room.close();
    hub.sends = [];
    hub.log = [];
    hub.down = new Set();
    w.__me = cfg.me;
    if (!cfg.keepStorage) {
      localStorage.clear();
      localStorage.setItem("leadSheetsTextScale", String(cfg.text ?? 1));
      if (cfg.me) localStorage.setItem("leadSheetsSignedIn", cfg.me);
      // signin-wall setup flip: the mock hub is a server that does not require accounts ("0").
      localStorage.setItem("leadSheetsAccountRequired", "0");
    }
    let hash = cfg.hash;
    if (cfg.own) {
      const ids = addOwnSongs(cfg.own);
      const set = addOwnSetlist({ name: "Corner Set", songIds: ids });
      w.__own = { ids, set };
    }
    if (w.__own) hash = hash.replace("{song}", String(w.__own.ids[0])).replace("{set}", String(w.__own.set));
    const songs = cfg.songs;
    w.__pack = { gig: null, songs, scrollWithLeader: !!cfg.scrollAlong, secret: null, packRev: 1, expiresAt: null };
    w.__gig = { gigId: GIG, bandId: BAND, setlistId: "set_corners", name: "Saturday at the Grange", date: "2026-11-28", lineup: ["terry", "mike", "sam", "ann"], leader: "terry", backup: "mike", route: "auto", status: "live" };
    w.__pack.gig = w.__gig;
    if (!cfg.keepGig) {
      hub.held = startGig({ gigId: GIG, order: songs.map((s) => s.songId), leader: "terry", admin: "ann", backup: "mike", lineup: ["terry", "mike", "sam", "ann"], route: "auto", scrollAlong: !!cfg.scrollAlong, now: localNow() });
      if (cfg.at) {
        const s = hub.held;
        const key = s.order[s.order.length - 1].value[cfg.at];
        hub.held = { ...s, current: s.current.map((step) => ({ ...step, value: key })) };
      }
    }
    history.replaceState(null, "", hash);
    mounted = createRoot(document.getElementById("root"));
    mounted.render(<App />);
  };
  w.__follow = () => {
    w.__follower = liveGig({ me: "sam", gigId: GIG, room: fakeRoom("sam"), stun: [], rows: ["server"] });
  };
  /** Mike, the backup, on a phone of his own in the gig. */
  w.__backup = () => {
    w.__mike = liveGig({ me: "mike", gigId: GIG, room: fakeRoom("mike"), stun: [], rows: ["server"] });
  };
  w.__session = () => (w.__live && w.__live.joined ? w.__live.joined.session : null);
  w.__now = () => localNow();
  w.__leaderState = () => { const s = w.__session(); return s ? s.view().state : null; };
  w.__followerState = () => (w.__follower ? w.__follower.view().state : null);
  w.__gigSends = () => hub.log.filter((m) => m.me === w.__me && /^gig/.test(m.kind)).length + hub.sends.filter((s) => s.me === w.__me).length;

  /** px per second the sheet moves, a least-squares fit over every frame of a window of ms. */
  w.__rate = (ms) => new Promise((done) => {
    const el = document.getElementById("sheet-scroll");
    const points = [];
    let start = null;
    const frame = (t) => {
      start ??= t;
      points.push([t / 1000, el.scrollTop]);
      if (t - start < ms) return requestAnimationFrame(frame);
      const n = points.length;
      const mx = points.reduce((a, p) => a + p[0], 0) / n;
      const my = points.reduce((a, p) => a + p[1], 0) / n;
      const sxy = points.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0);
      const sxx = points.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
      done({ rate: sxx ? sxy / sxx : 0, frames: n });
    };
    requestAnimationFrame(frame);
  });
  w.__frames = (n) => new Promise((done) => { const tick = () => (--n <= 0 ? done(null) : requestAnimationFrame(tick)); requestAnimationFrame(tick); });

  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
  /** Shown: on screen with a box, not display:none or visibility:hidden anywhere up its tree. */
  const shown = (el) => !!el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== "hidden";
  w.__look = {
    rect,
    shown,
    box: (selector) => { const el = document.querySelector(selector); return shown(el) ? rect(el) : null; },
    /** The line boxes a text runs over. */
    lines: (el) => { if (!el) return 0; const range = document.createRange(); range.selectNodeContents(el); return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size; },
    /** The top of what shows of the sheet: below the open bar at rest, below the bar that hangs over it while it scrolls. */
    sheetTop: () => { const el = document.getElementById("sheet-scroll"); return el.getBoundingClientRect().top + (parseFloat(el.style.getPropertyValue("--chrome-over")) || 0); },
    rows: () => [...document.querySelectorAll("#chord-section .chart-section > :not(.chart-heading)")],
  };
`;

/** App imports "./gig-live"; only that import is swapped, for the wrapper above. */
const wrapLive: Plugin = {
  name: "corner-deps",
  setup(b) {
    b.onResolve({ filter: /gig-live(\.tsx)?$/ }, (args) => (args.importer.endsWith("App.tsx") ? { path: "corner-wrap", namespace: "corner" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "corner" }, () => ({ contents: WRAP, resolveDir: root, loader: "tsx" }));
  },
};

const P4_HELPERS = `(() => {
  const w = window;
  const rect = w.__look.rect;
  const look = (el) => { const s = getComputedStyle(el); return { font: s.fontSize, color: s.color, background: s.backgroundColor, border: [s.borderTopWidth, s.borderTopStyle, s.borderTopColor, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].join(" "), radius: s.borderRadius, opacity: s.opacity, shadow: s.boxShadow }; };
  const round = (box) => box && Object.fromEntries(Object.entries(box).map(([k, v]) => [k, Math.round(v * 100) / 100]));
  w.__p4 = {
    describe: (selector) => {
      const group = document.querySelector(selector);
      if (!group || !w.__look.shown(group)) return null;
      return {
        name: group.getAttribute("aria-label"),
        role: group.getAttribute("role"),
        box: rect(group),
        buttons: [...group.querySelectorAll("button")].map((b) => ({ name: b.getAttribute("aria-label"), text: b.textContent, box: rect(b), disabled: b.disabled, look: look(b) })),
        look: look(group),
      };
    },
    snap: (selector) => {
      const group = document.querySelector(selector);
      if (!group) return null;
      const out = { group: { box: round(rect(group)), ...look(group) } };
      group.querySelectorAll("button, [role=status]").forEach((b, i) => { out[i + ":" + (b.getAttribute("aria-label") || b.getAttribute("role"))] = { box: round(rect(b)), text: b.textContent, disabled: !!b.disabled, ...look(b) }; });
      return out;
    },
    speed: (group) => {
      const g = document.querySelector(group);
      if (!g) return null;
      const q = (s) => g.querySelector(s);
      const status = q('[role="status"]');
      const readout = q(".speed-readout");
      return { status: status ? status.textContent : null, readout: readout ? readout.textContent : null, label: readout ? readout.getAttribute("aria-label") : null, slowerOff: q('[aria-label="Scroll slower"]').disabled, fasterOff: q('[aria-label="Scroll faster"]').disabled };
    },
    text: (pair, target, size) => {
      const t = document.querySelector(target);
      const q = (s) => document.querySelector(pair + " " + s);
      const shownSize = size ? document.querySelector(size) : null;
      return { font: t ? getComputedStyle(t).fontSize : null, size: shownSize ? shownSize.textContent : null, smallerOff: q('[aria-label="Smaller text"]').disabled, largerOff: q('[aria-label="Larger text"]').disabled };
    },
    /** Clicks each selector in turn, lets React render, and reads the state after each tap. */
    run: async (taps, read) => {
      const reader = new Function("return " + read);
      const out = [];
      for (const tap of taps) {
        const el = document.querySelector(tap);
        if (!el) { out.push({ missing: tap }); break; }
        el.click();
        await new Promise((done) => setTimeout(done, 0));
        out.push(reader());
      }
      return out;
    },
  };
})()`;

type Box = { x: number; y: number; width: number; height: number; right: number; bottom: number };
type Look = { font: string; color: string; background: string; border: string; radius: string; opacity: string; shadow: string };
type Described = { name: string | null; role: string | null; box: Box; buttons: { name: string | null; text: string; box: Box; disabled: boolean; look: Look }[]; look: Look } | null;
type Metrics = typeof PHONE;

// ---------------------------------------------------------------- the source (P5 to P7)

const srcFiles = (ext: RegExp) =>
  readdirSync(join(root, "src"), { recursive: true })
    .map((name) => String(name).replaceAll("\\", "/"))
    .filter((name) => ext.test(name))
    .map((name) => ({ file: `src/${name}`, text: readFileSync(join(root, "src", name), "utf8").replace(/\r\n/g, "\n") }));

/** Each top-level declaration of a .tsx file, from its first line to the next top-level declaration. */
function components(text: string) {
  const parts: { name: string; text: string }[] = [];
  const starts = [...text.matchAll(/^(?:export )?(?:function|const) (\w+)/gm)];
  starts.forEach((start, i) => parts.push({ name: start[1], text: text.slice(start.index, i + 1 < starts.length ? starts[i + 1].index : text.length) }));
  return parts;
}

function sourceCases() {
  // P5: the live speed (`useScrollSpeed`) with its Scroll slower and Scroll faster buttons, and the 5% step
  // (`stepSpeed`), live in one component. The Scroll sheet's own pair (scroll-sheet.tsx) steps the song's saved pace,
  // holds no live speed, and is not a copy of this rule.
  const tsx = srcFiles(/\.tsx$/);
  const holders = tsx.flatMap(({ file, text }) => components(text).filter((part) => /useScrollSpeed\(/.test(part.text) && /"Scroll slower"/.test(part.text)).map((part) => ({ file, ...part })));
  const steppers = tsx.flatMap(({ file, text }) => components(text).filter((part) => /\bstepSpeed\(/.test(part.text)).map((part) => `${file} ${part.name}`));
  const P5 = CASES[4];
  expect(P5, holders.length === 1, `the live speed's Scroll slower and Scroll faster are written in ${holders.length} components (${holders.map((h) => `${h.file} ${h.name}`).join(", ")}), not 1`);
  expect(P5, steppers.length === 1, `stepSpeed is called in ${steppers.length} components (${steppers.join(", ")}), not 1`);
  for (const holder of holders) {
    for (const label of ["Scroll slower", "Scroll faster"]) {
      const count = holder.text.split(`"${label}"`).length - 1;
      expect(P5, count === 1, `${holder.file} ${holder.name} writes "${label}" ${count} times, not once`);
    }
  }

  // P6: across src/*.css, one rule set gives the A− A+ button its height and width, from one size variable; every other
  // .text-size rule sets only that variable.
  const P6 = CASES[5];
  const SIZE = /^(?:min-|max-)?(?:height|width)$/;
  const rules: { file: string; selector: string; decls: [string, string][] }[] = [];
  for (const { file, text } of srcFiles(/\.css$/)) {
    const clean = text.replace(/\/\*[\s\S]*?\*\//g, "");
    for (const match of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = match[1].trim().replace(/\s+/g, " ");
      const decls = match[2].split(";").map((d) => d.trim()).filter(Boolean).map((d) => { const at = d.indexOf(":"); return [d.slice(0, at).trim(), d.slice(at + 1).trim()] as [string, string]; });
      rules.push({ file, selector, decls });
    }
  }
  const pairButton = (selector: string) => selector.split(",").some((one) => /\.text-size\b[^,]*\bbutton\b/.test(one));
  const sized = rules.filter((rule) => pairButton(rule.selector) && rule.decls.some(([prop]) => SIZE.test(prop)));
  expect(P6, sized.length === 1, `the A− A+ button's height or width is declared in ${sized.length} rule sets (${sized.map((r) => `${r.file} "${r.selector}"`).join("; ")}), not 1`);
  const one = sized[0];
  const vars = new Set(one ? one.decls.filter(([prop]) => SIZE.test(prop)).map(([, value]) => /^var\((--[\w-]+)\)$/.exec(value)?.[1] ?? `not a variable: ${value}`) : []);
  expect(P6, vars.size === 1 && ![...vars][0].startsWith("not"), `that rule set's sizes come from ${js([...vars])}, not one variable`);
  const variable = [...vars][0];
  const textRules = rules.filter((rule) => rule.selector.split(",").some((s) => /\.text-size\b/.test(s)) && rule !== one);
  for (const rule of textRules) {
    const others = rule.decls.filter(([prop]) => prop.startsWith("--") && prop !== variable);
    expect(P6, others.length === 0, `${rule.file} "${rule.selector}" sets ${others.map(([p]) => p).join(", ")} besides the one size variable`);
  }
  expect(P6, textRules.some((rule) => rule.decls.some(([prop]) => prop === variable)), `no .text-size rule sets ${variable}`);

  // P7: PersonalSettings has no textSize field and the app type-checks.
  const P7 = CASES[6];
  const model = readFileSync(join(root, "src", "personal-settings-model.ts"), "utf8");
  const type = /export type PersonalSettings\b[^;]*;/.exec(model)?.[0] ?? "";
  expect(P7, type !== "", "src/personal-settings-model.ts has no PersonalSettings type");
  expect(P7, !/\btextSize\b/.test(type), `PersonalSettings still has textSize: ${type}`);
  expect(P7, !/\btextSize\b/.test(model), "src/personal-settings-model.ts still names textSize");
  const tsc = spawnSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "--noEmit", "-p", join(root, "tsconfig.json")], { cwd: root, encoding: "utf8" });
  expect(P7, tsc.status === 0, `tsc --noEmit exits ${tsc.status}: ${(tsc.stdout || tsc.stderr).split("\n")[0]}`);
}

// ---------------------------------------------------------------- seeded inputs

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEED = process.env.P4_SEED ? Number(process.env.P4_SEED) : Math.floor(Math.random() * 2 ** 31);

/** A run of one tap repeated, or a mix; `rare` comes up about one tap in ten. */
function sequence(next: () => number, ops: string[], rare?: string) {
  const pick = () => (rare && next() < 0.1 ? rare : ops[Math.floor(next() * ops.length)]);
  if (next() < 0.35) return Array<string>(6 + Math.floor(next() * 9)).fill(ops[Math.floor(next() * ops.length)]);
  return Array.from({ length: 1 + Math.floor(next() * 10) }, pick);
}

// ---------------------------------------------------------------- the browser

async function bundle() {
  const bundled = await build({
    stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "p4-harness.tsx" },
    bundle: true,
    write: false,
    outdir: join(root, ".p4-harness"),
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    plugins: [wrapLive],
    loader: { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  return {
    script: bundled.outputFiles.find((file) => file.path.endsWith(".js"))!.text,
    css: bundled.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n"),
  };
}

const TEXT_PAIR = '.gig-corners [role="group"][aria-label="Text size"]';
const SPEED_PAIR = '.gig-corners [role="group"][aria-label="Scroll speed"]';
const TOP_PAIR = ".shell-header .text-size";
const SETTINGS_PAIR = '.settings .settings-step[role="group"][aria-label="Text size"]';
const SONG_SPEED = '.scroll-speed[role="group"]';
const BAR = "[data-stage-bar]";
const NEXT = '[data-stage-bar] [aria-label="Next song"]';
const SMALLER = '[aria-label="Smaller text"]';
const LARGER = '[aria-label="Larger text"]';
const SLOWER = '[aria-label="Scroll slower"]';
const FASTER = '[aria-label="Scroll faster"]';
const READOUT = ".speed-readout";

type GroupName = "top bar" | "Settings" | "corner text" | "corner speed" | "song speed" | "Live speed";
const GROUPS: { name: GroupName; selector: string }[] = [
  { name: "top bar", selector: TOP_PAIR },
  { name: "Settings", selector: SETTINGS_PAIR },
  { name: "corner text", selector: TEXT_PAIR },
  { name: "corner speed", selector: SPEED_PAIR },
  { name: "song speed", selector: SONG_SPEED },
  { name: "Live speed", selector: SONG_SPEED },
];

async function driver(site: Site, script: string, css: string) {
  const { send, evaluate } = site;
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", PHONE);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await send("Emulation.setScriptExecutionDisabled", { value: true });
  const loaded = new Promise((resolve) => setTimeout(resolve, 1500));
  await send("Page.navigate", { url: `${site.origin}/?p4-harness` });
  await loaded;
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
  await evaluate(P4_HELPERS);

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
  const settle = () => page("window.__frames(3)");
  const box = (selector: string) => page<Box | null>(`window.__look.box(${js(selector)})`);
  const has = (selector: string) => page<boolean>(`!!document.querySelector(${js(selector)})`);
  const text = (selector: string) => page<string | null>(`document.querySelector(${js(selector)})?.textContent ?? null`);
  const mouse = (type: string, x: number, y: number) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, pointerType: "mouse" });
  async function tap(selector: string) {
    const at = await box(selector);
    if (!at) throw new Error(`no ${selector} on screen`);
    const x = at.x + at.width / 2;
    const y = at.y + at.height / 2;
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
    await mouse("mousePressed", x, y);
    await sleep(TAP_MS);
    await mouse("mouseReleased", x, y);
    await settle();
  }
  const leaderState = () => page<any>("window.__leaderState()");
  const now = () => page<number>("window.__now()");
  const latestGrid = (state: any) => state.click[state.click.length - 1].value as { startAt: number } | null;
  const scrollTop = () => page<number>(`document.getElementById("sheet-scroll").scrollTop`);
  const metrics = (phone: Metrics) => send("Emulation.setDeviceMetricsOverride", phone);
  const theme = async (name: string) => {
    await page(`document.documentElement.dataset.theme = ${js(name)}`);
    await settle();
    await sleep(500);
  };
  const motion = (value: "reduce" | "no-preference") => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });

  async function joinAs(me: string, options: { scrollAlong?: boolean } = {}) {
    await page(`window.__boot(${js({ me, hash: "#/bands", songs: SONGS, scrollAlong: options.scrollAlong })})`);
    await until("Join gig on the strip", () => page<boolean>(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent === "Join gig")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent === "Join gig").click()`);
    await until("the click question", () => page<boolean>(`[...document.querySelectorAll(".gig-question button")].some((b) => b.textContent === "Dot only")`), Boolean);
    await page(`[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent === "Dot only").click()`);
    await until("the gig sheet", () => page<string>("location.hash"), (hash) => hash.startsWith("#/gig/band_corners/gig_corners/") && !hash.endsWith("/"));
    await until("the sheet", () => has(".sheet .sheet-name"), Boolean);
    await until(`${me}'s session has the gig state`, () => leaderState(), (state) => state !== null);
    await until("the stage bar", () => has(BAR), Boolean);
    await settle();
  }
  const startClick = () =>
    page(`(() => { const s = window.__session(); const st = s.view().state; const key = st.current[st.current.length - 1].value; const songs = ${js(SONGS.map((each) => [each.songId, each.song.tempo]))}; const bpm = (songs.find((each) => each[0] === key) || [])[1] || ${BPM}; return s.tap({ kind: "countIn", bpm, beatsPerBar: 4, bars: 1, version: null, rate: 1 }).ok; })()`);
  const stopClick = () => page(`window.__session().tap({ kind: "stop" }).ok`);
  async function countIn() {
    await startClick();
    const grid = await until("the click to start", () => leaderState(), (state) => latestGrid(state) !== null).then(latestGrid);
    await until("the count-in to land", now, (t) => t > grid!.startAt + 50);
    const from = await scrollTop();
    await until("the band scroll to move the sheet", scrollTop, (top) => top > from + 5, 10_000);
    await until("the corner speed pair", () => box(SPEED_PAIR), Boolean);
    await settle();
  }
  async function solo(hash: string, ready = ".sheet .sheet-name") {
    await page(`window.__boot(${js({ me: null, hash, songs: SONGS, own: OWN })})`);
    await until(ready, () => has(ready), Boolean);
    await settle();
  }
  async function startScroll() {
    await page(`document.querySelector(".scroll-pill").click()`);
    await until("the song page speed group", () => box(SONG_SPEED), Boolean);
    await settle();
  }
  /** The song-page pill rests as a chip. Open it before a step, the readout, or the open look. */
  async function openSongPill() {
    if (await has(".scroll-speed .speed-chip")) await tap(".scroll-speed .speed-chip");
    await until("the open song speed control", () => has(`${SONG_SPEED} ${SLOWER}`), Boolean);
    await settle();
  }

  /** Opens the screen that shows `group`, at rest. Returns whether a speed group with no scroll was absent. */
  async function open(group: GroupName): Promise<{ idleSpeed: boolean }> {
    if (group === "top bar") await solo("#/song/{song}");
    if (group === "Settings") {
      await solo("#/settings", SETTINGS_PAIR);
      await page(`document.querySelector(${js(SETTINGS_PAIR)}).scrollIntoView({ block: "center" })`);
    }
    if (group === "corner text" || group === "corner speed") await joinAs("terry", { scrollAlong: true });
    if (group === "song speed") await solo("#/song/{song}");
    if (group === "Live speed") await solo("#/live/{set}/0");
    const idleSpeed = !(await has(SONG_SPEED)) && !(await has(SPEED_PAIR));
    if (group === "corner speed") await countIn();
    if (group === "song speed" || group === "Live speed") await startScroll();
    await sleep(300);
    return { idleSpeed };
  }
  const describe = (selector: string) => page<Described>(`window.__p4.describe(${js(selector)})`);
  const run = <T>(taps: string[], read: string) => page<T[]>(`window.__p4.run(${js(taps)}, ${js(read)})`);
  const groupOf = (name: GroupName) => GROUPS.find((g) => g.name === name)!.selector;
  /** Taps into the state where a button is off: the smallest text, or 50%. And back. */
  const toEnd = (name: GroupName) => (/speed/.test(name) ? run(Array(10).fill(`${groupOf(name)} ${SLOWER}`), "0") : run([`${groupOf(name)} ${SMALLER}`], "0"));
  const fromEnd = (name: GroupName) => (/speed/.test(name) ? run(Array(10).fill(`${groupOf(name)} ${FASTER}`), "0") : run([`${groupOf(name)} ${LARGER}`], "0"));

  return { page, until, settle, box, has, text, tap, metrics, theme, motion, open, openSongPill, describe, run, toEnd, fromEnd, stopClick, countIn, leaderState, latestGrid };
}
type Driver = Awaited<ReturnType<typeof driver>>;

// ---------------------------------------------------------------- P1 boxes and names

const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;
const inside = (a: Box, b: Box) => a.x >= b.x - 0.5 && a.right <= b.right + 0.5 && a.y >= b.y - 0.5 && a.bottom <= b.bottom + 0.5;
/** Buttons whose box the CSS fixes: [width, height]; a readout fixes only its height and a floor of that size. */
const FIXED: Record<GroupName, number> = { "top bar": 48, Settings: 48, "corner text": 56, "corner speed": 56, "song speed": 44, "Live speed": 44 };
const NAMES_OF: Record<GroupName, { group: string | null; buttons: (string | null)[]; texts?: string[] }> = {
  "top bar": { group: null, buttons: ["Smaller text", "Larger text"], texts: ["A−", "A+"] },
  Settings: { group: "Text size", buttons: ["Smaller text", "Larger text"], texts: ["A−", "A+"] },
  "corner text": { group: "Text size", buttons: ["Smaller text", "Larger text"], texts: ["A−", "A+"] },
  "corner speed": { group: "Scroll speed", buttons: ["Scroll slower", "Scroll faster"] },
  "song speed": { group: "Scroll speed", buttons: ["Scroll speed, 100%"], texts: ["100%"] },
  "Live speed": { group: "Scroll speed", buttons: ["Scroll speed, 100%"], texts: ["100%"] },
};

async function P1(d: Driver) {
  const P = CASES[0];
  for (const phone of WIDTHS) {
    await d.metrics(phone);
    for (const { name, selector } of GROUPS) {
      const at = `${name} at ${phone.width} px`;
      const { idleSpeed } = await d.open(name);
      expect(P, idleSpeed, `${at}: a speed group shows before any scroll runs`);
      const g = await d.describe(selector);
      if (!expect(P, g !== null, `${at}: no ${selector} on screen`)) continue;
      const want = NAMES_OF[name];
      expect(P, g!.name === want.group, `${at}: the group is named ${js(g!.name)}, not ${js(want.group)}`);
      if (want.group) expect(P, g!.role === "group", `${at}: the group's role is ${js(g!.role)}`);
      expect(P, js(g!.buttons.map((b) => b.name)) === js(want.buttons), `${at}: the buttons are ${js(g!.buttons.map((b) => b.name))}, not ${js(want.buttons)}`);
      if (want.texts) expect(P, js(g!.buttons.map((b) => b.text)) === js(want.texts), `${at}: the buttons read ${js(g!.buttons.map((b) => b.text))}`);
      if (name === "song speed" || name === "Live speed") expect(P, g!.buttons[0]?.text === "100%", `${at}: the chip reads ${js(g!.buttons[0]?.text)}`);
      expect(P, g!.buttons.every((b) => !b.disabled), `${at}: a button is off at rest`);
      for (const b of g!.buttons) {
        const size = FIXED[name];
        if (b.name?.startsWith("Speed ")) expect(P, near(b.box.height, size) && b.box.width >= size - 0.5, `${at}: the readout is ${b.box.width} x ${b.box.height}, not ${size} high and at least ${size} wide`);
        else expect(P, near(b.box.width, size) && near(b.box.height, size), `${at}: ${b.name} is ${b.box.width} x ${b.box.height}, not ${size} x ${size}`);
      }
      const xs = g!.buttons.map((b) => b.box.x);
      expect(P, xs.every((x, i) => i === 0 || x >= g!.buttons[i - 1].box.right - 0.5), `${at}: the buttons do not run left to right in order (${js(xs)})`);
      const view = { x: 0, y: 0, width: phone.width, height: phone.height, right: phone.width, bottom: phone.height };
      for (const b of g!.buttons) expect(P, inside(b.box, view), `${at}: ${b.name} is off screen (${js(b.box)})`);
      if (name === "top bar") {
        const header = (await d.box(".shell-header"))!;
        for (const b of g!.buttons) expect(P, inside(b.box, header), `${at}: ${b.name} is not inside the top bar (${js(b.box)} in ${js(header)})`);
      }
      if (name === "Settings") {
        const shown = (await d.box(".settings-size"))!;
        const [smaller, larger] = g!.buttons;
        expect(P, smaller.box.right <= shown.x + 0.5 && shown.right <= larger.box.x + 0.5, `${at}: Settings does not read A−, the size, A+ (${smaller.box.right}, ${shown.x}-${shown.right}, ${larger.box.x})`);
        expect(P, near(smaller.box.y + smaller.box.height / 2, larger.box.y + larger.box.height / 2), `${at}: Settings' A− and A+ are not on one line`);
      }
      if (name === "corner text" || name === "corner speed") {
        const bar = (await d.box(BAR))!;
        const gap = bar.y - g!.box.bottom;
        expect(P, gap >= 0 && gap <= 16, `${at}: the pair's bottom is ${gap} px above the stage bar's top, not 0 to 16`);
        const centre = g!.box.x + g!.box.width / 2;
        if (name === "corner text") expect(P, centre < phone.width / 3, `${at}: the text pair's centre ${centre} is not in the left third`);
        else expect(P, centre > (2 * phone.width) / 3, `${at}: the speed pair's centre ${centre} is not in the right third`);
      }
      if (name === "song speed" || name === "Live speed") {
        const right = phone.width - g!.box.right;
        expect(P, right >= 0 && right <= 16, `${at}: the group is ${right} px from the right edge, not 0 to 16`);
        if (name === "song speed") {
          const bottom = phone.height - g!.box.bottom;
          expect(P, bottom >= 0 && bottom <= 16, `${at}: the group is ${bottom} px from the bottom, not 0 to 16`);
        } else {
          const nav = await d.box(".live-nav");
          expect(P, !!nav && nav.y - g!.box.bottom >= 0, `${at}: the group's bottom ${g!.box.bottom} is not above the nav's top ${nav?.y}`);
        }
      }
    }
  }
  await d.metrics(PHONE);
}

// ---------------------------------------------------------------- P2 speed taps

const speedWant = (k: number, corner: boolean) => {
  const p = k * 5;
  return corner
    ? { status: p === 100 ? "" : `${p}%`, readout: null, label: null, slowerOff: k <= 10, fasterOff: k >= 30 }
    : { status: null, readout: `${p}%`, label: `Speed ${p}%. Tap for 100%.`, slowerOff: k <= 10, fasterOff: k >= 30 };
};

async function P2(d: Driver) {
  const P = CASES[1];
  const next = seeded(SEED);
  for (const name of ["corner speed", "song speed"] as const) {
    const corner = name === "corner speed";
    const group = corner ? SPEED_PAIR : SONG_SPEED;
    await d.open(name);
    let k = 20;
    let song = 0;
    const seen = new Set<number>();
    let taps = 0;
    for (let i = 0; i < SEQUENCES; i += 1) {
      if (!corner) await d.openSongPill();
      const ops = corner ? ["slower", "faster"] : ["slower", "faster"];
      const seq = sequence(next, ops, corner ? undefined : "readout");
      const sels = seq.map((op) => `${group} ${op === "slower" ? SLOWER : op === "faster" ? FASTER : READOUT}`);
      const got = await d.run<any>(sels, `window.__p4.speed(${js(group)})`);
      let bad = "";
      seq.forEach((op, j) => {
        if (bad) return;
        k = op === "slower" ? Math.max(10, k - 1) : op === "faster" ? Math.min(30, k + 1) : 20;
        seen.add(k);
        taps += 1;
        const want = speedWant(k, corner);
        if (js(got[j]) !== js(want)) bad = `${name}, seed ${SEED}, sequence ${i} tap ${j} (${op}): shows ${js(got[j])}, not ${js(want)}`;
      });
      if (!expect(P, !bad, bad)) break;
      if (i % 100 === 99 && i < SEQUENCES - 1) {
        // A new song puts the speed back at 100%.
        if (corner) {
          await d.stopClick();
          await d.until("Stop to land", () => d.leaderState(), (state) => d.latestGrid(state) === null);
          await d.until("the speed pair to go", () => d.has(SPEED_PAIR), (there) => !there, 4000);
          await d.tap(NEXT);
          song += 1;
          await d.until(`song ${song + 1}`, () => d.text(".shell-title"), (words) => words?.startsWith(`${song + 1} of 12`) ?? false);
          await d.settle();
          await d.countIn();
        } else {
          song = 1 - song;
          await d.page(`location.hash = "#/song/" + window.__own.ids[${song}]`);
          await d.until("the other song", () => d.text(".sheet .sheet-name"), (words) => words === OWN[song].title);
          await d.until("the speed group to go", () => d.has(SONG_SPEED), (there) => !there);
          await d.page(`document.querySelector(".scroll-pill").click()`);
          await d.until("the song page speed group", () => d.box(SONG_SPEED), Boolean);
          await d.openSongPill();
        }
        k = 20;
        const after = await d.page<any>(`window.__p4.speed(${js(group)})`);
        expect(P, js(after) === js(speedWant(20, corner)), `${name}, seed ${SEED}: after a song change it shows ${js(after)}, not 100%`);
      }
    }
    expect(P, seen.has(10) && seen.has(30), `${name}, seed ${SEED}: the loop never reached both 50% and 150% (${js([...seen].sort((a, b) => a - b))})`);
    console.log(`       P2 ${name}: ${taps} taps in ${SEQUENCES} sequences, seed ${SEED}`);
  }
}

// ---------------------------------------------------------------- P3 text taps

async function P3(d: Driver) {
  const P = CASES[2];
  const next = seeded(SEED ^ 0x5bd1e995);
  for (const name of ["top bar", "Settings", "corner text"] as const) {
    const pair = name === "top bar" ? TOP_PAIR : name === "Settings" ? SETTINGS_PAIR : TEXT_PAIR;
    const target = name === "Settings" ? '[aria-label="Text size sample"]' : ".sheet";
    const size = name === "Settings" ? ".settings-size" : null;
    await d.open(name);
    let index = 1;
    let taps = 0;
    const seen = new Set<number>();
    for (let i = 0; i < SEQUENCES; i += 1) {
      const seq = sequence(next, ["smaller", "larger"]);
      const got = await d.run<any>(seq.map((op) => `${pair} ${op === "smaller" ? SMALLER : LARGER}`), `window.__p4.text(${js(pair)}, ${js(target)}, ${js(size)})`);
      let bad = "";
      seq.forEach((op, j) => {
        if (bad) return;
        index = op === "smaller" ? Math.max(0, index - 1) : Math.min(5, index + 1);
        seen.add(index);
        taps += 1;
        const want = { font: SHEET_FONTS[index], size: size ? `${[85, 100, 115, 130, 150, 170][index]}%` : null, smallerOff: index === 0, largerOff: index === 5 };
        if (js(got[j]) !== js(want)) bad = `${name}, seed ${SEED}, sequence ${i} tap ${j} (${op}): shows ${js(got[j])}, not ${js(want)}`;
      });
      if (!expect(P, !bad, bad)) break;
    }
    expect(P, seen.size === 6, `${name}, seed ${SEED}: the loop never reached every step (${js([...seen])})`);
    console.log(`       P3 ${name}: ${taps} taps in ${SEQUENCES} sequences, seed ${SEED}`);
  }
}

// ---------------------------------------------------------------- P4 look

/**
 * Today's look of each group's first button (and the readout), and the opacity of a button that is off, in the stage
 * and day themes. Computed values, the same on every platform.
 */
const LOOK: Record<string, Record<string, string>> = {
  "top bar stage": {"background":"rgb(20, 37, 66)","color":"rgb(234, 246, 255)","border":"0px none rgb(234, 246, 255) 0px 0px 0px","radius":"50%","opacity":"1","off":"Smaller text 0.35"},
  "top bar day": {"background":"rgb(255, 255, 255)","color":"rgb(12, 45, 77)","border":"0px none rgb(12, 45, 77) 0px 0px 0px","radius":"50%","opacity":"1","off":"Smaller text 0.35"},
  "Settings stage": {"background":"rgb(20, 37, 66)","color":"rgb(234, 246, 255)","border":"0px none rgb(234, 246, 255) 0px 0px 0px","radius":"50%","opacity":"1","off":"Smaller text 0.35"},
  "Settings day": {"background":"rgb(255, 255, 255)","color":"rgb(12, 45, 77)","border":"0px none rgb(12, 45, 77) 0px 0px 0px","radius":"50%","opacity":"1","off":"Smaller text 0.35"},
  "corner text stage": {"background":"color(srgb 0.0784314 0.145098 0.258824 / 0.72)","color":"rgb(255, 255, 255)","border":"0px none rgb(255, 255, 255) 0px 0px 0px","radius":"50%","opacity":"1","off":"Smaller text 0.35"},
  "corner text day": {"background":"color(srgb 1 1 1 / 0.72)","color":"rgb(6, 20, 44)","border":"0px none rgb(6, 20, 44) 0px 0px 0px","radius":"50%","opacity":"1","off":"Smaller text 0.35"},
  "corner speed stage": {"background":"color(srgb 0.0784314 0.145098 0.258824 / 0.72)","color":"rgb(255, 255, 255)","border":"0px none rgb(255, 255, 255) 0px 0px 0px","radius":"50%","opacity":"1","off":"Scroll slower 0.35"},
  "corner speed day": {"background":"color(srgb 1 1 1 / 0.72)","color":"rgb(6, 20, 44)","border":"0px none rgb(6, 20, 44) 0px 0px 0px","radius":"50%","opacity":"1","off":"Scroll slower 0.35"},
  "song speed stage": {"background":"rgb(47, 123, 255)","color":"rgb(6, 20, 44)","border":"0px none rgb(6, 20, 44) 0px 0px 0px","radius":"50%","opacity":"1","readout background":"rgba(0, 0, 0, 0)","readout color":"rgb(234, 246, 255)","readout border":"0px none rgb(234, 246, 255) 0px 0px 0px","readout radius":"0px","group background":"rgb(20, 37, 66)","group radius":"999px","off":"Scroll slower 0.35"},
  "song speed day": {"background":"rgb(47, 123, 255)","color":"rgb(6, 20, 44)","border":"0px none rgb(6, 20, 44) 0px 0px 0px","radius":"50%","opacity":"1","readout background":"rgba(0, 0, 0, 0)","readout color":"rgb(12, 45, 77)","readout border":"0px none rgb(12, 45, 77) 0px 0px 0px","readout radius":"0px","group background":"rgb(255, 255, 255)","group radius":"999px","off":"Scroll slower 0.35"},
  "Live speed stage": {"background":"rgb(47, 123, 255)","color":"rgb(6, 20, 44)","border":"0px none rgb(6, 20, 44) 0px 0px 0px","radius":"50%","opacity":"1","readout background":"rgba(0, 0, 0, 0)","readout color":"rgb(234, 246, 255)","readout border":"0px none rgb(234, 246, 255) 0px 0px 0px","readout radius":"0px","group background":"rgb(20, 37, 66)","group radius":"999px","off":"Scroll slower 0.35"},
  "Live speed day": {"background":"rgb(47, 123, 255)","color":"rgb(6, 20, 44)","border":"0px none rgb(6, 20, 44) 0px 0px 0px","radius":"50%","opacity":"1","readout background":"rgba(0, 0, 0, 0)","readout color":"rgb(12, 45, 77)","readout border":"0px none rgb(12, 45, 77) 0px 0px 0px","readout radius":"0px","group background":"rgb(255, 255, 255)","group radius":"999px","off":"Scroll slower 0.35"},
};

async function P4(d: Driver) {
  const P = CASES[3];
  await d.metrics(PHONE);
  const seenLook: Record<string, Record<string, string>> = {};
  for (const { name, selector } of GROUPS) {
    await d.open(name);
    if (name === "song speed" || name === "Live speed") await d.openSongPill();
    for (const themeName of THEMES) {
      await d.theme(themeName);
      if (name === "song speed" || name === "Live speed") await d.openSongPill();
      const g = (await d.describe(selector))!;
      const key = `${name} ${themeName}`;
      const first = g.buttons[0].look;
      const got: Record<string, string> = { background: first.background, color: first.color, border: first.border, radius: first.radius, opacity: first.opacity };
      const readout = g.buttons.find((b) => b.name?.startsWith("Speed "));
      if (readout) Object.assign(got, { "readout background": readout.look.background, "readout color": readout.look.color, "readout border": readout.look.border, "readout radius": readout.look.radius });
      if (name === "song speed" || name === "Live speed") Object.assign(got, { "group background": g.look.background, "group radius": g.look.radius });
      if (name === "song speed" || name === "Live speed") await d.openSongPill();
      await d.toEnd(name);
      await d.settle();
      if (name === "song speed" || name === "Live speed") await d.openSongPill();
      const ended = (await d.describe(selector))!;
      const off = ended.buttons.filter((b) => b.disabled);
      got["off"] = off.map((b) => `${b.name} ${b.look.opacity}`).join(", ");
      if (name === "song speed" || name === "Live speed") await d.openSongPill();
      await d.fromEnd(name);
      await d.settle();
      seenLook[key] = got;
      const want = LOOK[key];
      if (!expect(P, !!want, `${key}: no pinned look (computed ${js(got)})`)) continue;
      for (const prop of Object.keys(want)) expect(P, got[prop] === want[prop], `${key}: ${prop} is ${js(got[prop])}, not ${js(want[prop])}`);
    }
  }
  if (process.env.P4_PRINT_LOOK) for (const [key, value] of Object.entries(seenLook)) console.log(`  ${js(key)}: ${js(value)},`);
  await d.theme("stage");
}

// ---------------------------------------------------------------- the snapshot

async function snapshot(d: Driver, file: string) {
  const out: Record<string, unknown> = {};
  for (const phone of WIDTHS) {
    await d.metrics(phone);
    for (const { name, selector } of GROUPS) {
      await d.open(name);
      for (const reduced of ["no-preference", "reduce"] as const) {
        await d.motion(reduced);
        for (const themeName of THEMES) {
          await d.theme(themeName);
          for (const state of ["rest", "end"] as const) {
            if (state === "end") await d.toEnd(name);
            await d.settle();
            await new Promise((done) => setTimeout(done, 300));
            out[`${name} | ${phone.width} | ${themeName} | ${reduced} | ${state}`] = await d.page(`window.__p4.snap(${js(selector)})`);
            if (state === "end") await d.fromEnd(name);
          }
        }
      }
      await d.motion("no-preference");
      await d.theme("stage");
    }
  }
  writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`snapshot: ${Object.keys(out).length} views written to ${file}`);
}

function compare(a: string, b: string) {
  const left = JSON.parse(readFileSync(a, "utf8")) as Record<string, any>;
  const right = JSON.parse(readFileSync(b, "utf8")) as Record<string, any>;
  const lines: string[] = [];
  const walk = (path: string, x: any, y: any) => {
    if (x && y && typeof x === "object" && typeof y === "object") {
      for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) walk(`${path} > ${key}`, x[key], y[key]);
    } else if (js(x) !== js(y)) lines.push(`${path}: ${js(x)} -> ${js(y)}`);
  };
  walk("", left, right);
  for (const line of lines) console.log(line);
  console.log(`compare: ${Object.keys(left).length} and ${Object.keys(right).length} views, ${lines.length} differences`);
  process.exit(lines.length ? 1 : 0);
}

// ---------------------------------------------------------------- main

const args = process.argv.slice(2);
if (args[0] === "--compare") compare(args[1], args[2]);
else {
  const snapFile = args[0] === "--snapshot" ? args[1] : null;
  if (!snapFile) sourceCases();
  console.log(`seed ${SEED}`);
  const { script, css } = await bundle();
  const site = await openSite(root, "check-p4-pins");
  try {
    const d = await driver(site, script, css);
    if (snapFile) await snapshot(d, snapFile);
    else {
      // P4_ONLY=P1,P4 runs only those browser cases, for working on one.
      const only = process.env.P4_ONLY?.split(",");
      for (const [name, body] of [[CASES[0], P1], [CASES[1], P2], [CASES[2], P3], [CASES[3], P4]] as const) {
        if (only && !only.some((part) => name.startsWith(part))) continue;
        try {
          await body(d);
        } catch (error) {
          expect(name, false, (error as Error).message);
        }
      }
    }
  } catch (error) {
    expect(CASES[0], false, `check:p4-pins could not run: ${(error as Error).message}`);
  } finally {
    await site.close();
  }
  if (!snapFile) {
    let failed = 0;
    for (const [name, reasons] of results) {
      if (reasons.length) failed += 1;
      console.log(reasons.length ? `FAIL ${name}: ${reasons[0].split("\n")[0]}` : `ok   ${name}`);
      for (const more of reasons.slice(1, 6)) console.log(`       ${more.split("\n")[0]}`);
    }
    if (failed) {
      console.log(`check:p4-pins: ${failed} FAIL`);
      process.exit(1);
    }
    console.log("check:p4-pins passed");
  }
}
