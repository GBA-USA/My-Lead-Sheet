import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { iconState, METRONOME_ICON, METRONOME_SHEET, openMetronomeSettings, openMetronomeSheet, SETTINGS_AT_METRONOME, setMetronome, tapIcon } from "./metronome-page.ts";
import { BACK_ARROW } from "./nav-shell.ts";
import { settle } from "./settle.ts";

/**
 * Start with each song: a third switch in Settings' Metronome group, under Beat dot. On, every sheet (a song from My
 * Songs, a song from a setlist, Live, a band song) opens with the metronome in the mode Metronome sound and Beat dot
 * give; off, every sheet opens at off. The gig stage and a metronome with no song id never start by themselves, and a
 * sheet never reads a running state while the audio clock is not running. The field is `startWithSong` in the
 * `leadSheetsMetronome` object, kept for the phone.
 *
 * Cases A1 to A11 and the guards G1 and G2. A1 to A3 and A6 to A11 run in Chrome with the autoplay flag; A4 and A5
 * run in a second Chrome with no autoplay flag, where the page gets no input but the taps the case names. Songs, setlists and
 * bands here are made up for this check.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const PREFS_KEY = "leadSheetsMetronome";
const LIBRARY_KEY = "leadSheetsLibraryV2";
const SWITCH = "Start with each song";
/** Every layout assert on the switch row runs at each of these widths, as in check:metronome-icon. */
const WIDTHS = [360, 390, 768, 1024, 1280, 1440];
const HELP = "Each song opens with the metronome on, the way these two switches are set.";
const PRIVACY_PART = "whether the metronome starts with each song";
const STATES = ["off", "sound", "dot", "both"] as const;
type State = (typeof STATES)[number];
const NAMES: Record<State, string> = {
  off: "Metronome: off",
  sound: "Metronome: sound only",
  dot: "Metronome: beat dot only",
  both: "Metronome: sound and beat dot",
};

/** Stored objects, as bytes. */
const SEEDED = '{"indicator":false,"sound":true,"syncMode":"auto","syncOffsetMs":30,"speakerDelayMs":45}';
const SEEDED_ON = '{"indicator":false,"sound":true,"syncMode":"auto","syncOffsetMs":30,"speakerDelayMs":45,"startWithSong":true}';
const SEEDED_OFF = '{"indicator":false,"sound":true,"syncMode":"auto","syncOffsetMs":30,"speakerDelayMs":45,"startWithSong":false}';
const prefsWith = (sound: boolean, indicator: boolean, startWithSong: boolean) =>
  `{"indicator":${indicator},"sound":${sound},"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0,"startWithSong":${startWithSong}}`;
const SOUND_ONLY_ON = prefsWith(true, false, true);

const PAPER = { id: 801, title: "Paper Road", tempo: 96 };
const LANTERN = { id: 803, title: "Lantern Hum", tempo: 149 };
const BORROWED = { id: 802, title: "Borrowed Tune", tempo: null };
const SETLIST = { id: 901, name: "Made-up Friday", songIds: [PAPER.id, LANTERN.id, BORROWED.id] };
const BAND_SONG = { title: "Tin Roof Waltz", tempo: 112 };
const GIG_SONGS = [
  { title: "Kettle Drum Blues", tempo: 100 },
  { title: "Porch Light Shuffle", tempo: 132 },
];

let failed = 0;
/** `CASE=A2,A9` runs only the cases whose names start with one of them. */
const only = process.env.CASE ? process.env.CASE.split(",") : null;
async function check(name: string, run: () => Promise<void> | void) {
  if (only && !only.some((part) => name.startsWith(part))) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}
const wanted = (...ids: string[]) => !only || only.some((part) => ids.some((id) => part.startsWith(id)));

async function bundled<T>(entry: string): Promise<T> {
  const out = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`) as Promise<T>;
}

const baseCommit = execFileSync("git", ["merge-base", "HEAD", "origin/mls-int-20261113"], { cwd: root, encoding: "utf8" }).trim();
const atBase = (path: string) => execFileSync("git", ["show", `${baseCommit}:${path}`], { cwd: root, maxBuffer: 1 << 24, encoding: "utf8" });

// ---------------------------------------------------------------------------------------------- pure cases

await check("G1 guard: src/App.tsx has no more lines than on the base commit", () => {
  const lines = (text: string) => text.split("\n").length;
  const now = lines(readFileSync(join(root, "src", "App.tsx"), "utf8"));
  const base = lines(atBase("src/App.tsx"));
  assert.ok(now <= base, `src/App.tsx has ${now} lines, the base ${baseCommit.slice(0, 7)} has ${base}`);
});

await check("G2 guard: the metronome glyph's body and arm paths are written once in src, in src/settings-rows.tsx, and every icon that draws them imports them", () => {
  const glyph = ["M8.5 20.5h7L13.6 4.5h-3.2z", "M12 17l4.5-9.5"];
  const sources = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" }).filter((file) => /\.tsx?$/.test(file));
  for (const path of glyph) {
    const holders = sources.filter((file) => readFileSync(join(root, "src", file), "utf8").includes(path)).map((file) => file.replaceAll("\\", "/"));
    assert.deepEqual(holders, ["settings-rows.tsx"], `the path ${js(path)} is written in ${js(holders)}; import METRONOME_BODY and METRONOME_ARM from src/settings-rows.tsx instead`);
  }
});

type Prefs = Record<string, unknown>;
type MetronomeMod = { parseMetronomePrefs: (stored: unknown) => Prefs; openingMode?: (prefs: Prefs, hasTempo: boolean, mayStart: boolean) => string };
const now = await bundled<MetronomeMod>(join(root, "src", "metronome.ts"));
const baseDir = mkdtempSync(join(tmpdir(), "metronome-start-base-"));
writeFileSync(join(baseDir, "metronome.ts"), atBase("src/metronome.ts"));
const base = await bundled<MetronomeMod>(join(baseDir, "metronome.ts"));

await check("A6 old and bad values: no startWithSong, \"yes\", 1, null and {} read as off; 500 seeded stored objects never throw, give exactly true or false, and keep every other field as the base parser gives it; the start rule follows Sound and Beat dot only when on, with a tempo, where it may start", () => {
  const OLD = { indicator: false, sound: true, syncMode: "on", syncOffsetMs: 30, speakerDelayMs: 45 };
  const OLD_PARSED = { indicator: false, sound: true, syncMode: "on", syncOffsetMs: 30, speakerDelayMs: 45, startWithSong: false };
  assert.deepEqual(now.parseMetronomePrefs(OLD), OLD_PARSED, "a stored object with no startWithSong reads as off, and its other fields stay");
  for (const odd of ["yes", 1, null, {}, "true", 0, []]) {
    assert.deepEqual(now.parseMetronomePrefs({ ...OLD, startWithSong: odd }), OLD_PARSED, `startWithSong ${js(odd)} reads as off`);
  }
  assert.deepEqual(now.parseMetronomePrefs({ ...OLD, startWithSong: true }), { ...OLD_PARSED, startWithSong: true }, "startWithSong true reads as on");
  assert.equal(now.parseMetronomePrefs(null).startWithSong, false, "nothing stored reads as off");

  let seed = 0x51a27;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const JUNK: unknown[] = [true, false, 0, 1, -5, 15, 123.456, 401, NaN, Infinity, "on", "off", "auto", "true", "yes", "", null, undefined, {}, [], [true], { startWithSong: true }];
  const FIELDS = ["indicator", "sound", "syncMode", "syncOffsetMs", "speakerDelayMs", "startWithSong", "playing", "mode"];
  const OTHERS = ["indicator", "sound", "syncMode", "syncOffsetMs", "speakerDelayMs"];
  const openingMode = now.openingMode;
  assert.ok(openingMode, "src/metronome.ts exports the start rule openingMode");
  const MODE_OF = (sound: boolean, indicator: boolean): State => (sound ? (indicator ? "both" : "sound") : indicator ? "dot" : "off");
  for (let i = 0; i < 500; i += 1) {
    const stored: Record<string, unknown> = {};
    for (const field of FIELDS) if (random() < 0.6) stored[field] = random() < 0.25 && field === "startWithSong" ? true : pick(JUNK);
    const input = random() < 0.06 ? pick(JUNK) : stored;
    let parsed: Prefs;
    try {
      parsed = now.parseMetronomePrefs(input);
    } catch (error) {
      throw new Error(`input ${i}: ${js(input)} throws ${String(error)}`);
    }
    const expected = !!input && typeof input === "object" && (input as Record<string, unknown>).startWithSong === true;
    assert.equal(parsed.startWithSong, expected, `input ${i}: ${js(input)} gives startWithSong ${js(parsed.startWithSong)}, not exactly ${expected}`);
    const kept = base.parseMetronomePrefs(input);
    for (const field of OTHERS) assert.deepEqual(parsed[field], kept[field], `input ${i}: ${js(input)} gives ${field} ${js(parsed[field])}, the base parser ${js(kept[field])}`);
    const hasTempo = random() < 0.7;
    const mayStart = random() < 0.7;
    const want = expected && hasTempo && mayStart ? MODE_OF(parsed.sound as boolean, parsed.indicator as boolean) : "off";
    assert.equal(openingMode(parsed, hasTempo, mayStart), want, `input ${i}: ${js(parsed)} with a tempo ${hasTempo}, may start ${mayStart}, opens at ${want}`);
  }
});

// ---------------------------------------------------------------------------------------------- the app

type Song = Record<string, unknown>;
const storage = await bundled<{ songToStored: (song: Song) => { id: number; chordpro: string } }>(join(root, "src", "storage.ts"));
const madeSong = (id: number, title: string, tempo: number | null): Song => ({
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
    { heading: "Verse 1", lines: [{ chords: "D       G", lyrics: "Pebbles on a paper road" }, { chords: "A       D", lyrics: "Lanterns hum a borrowed tune" }] },
    { heading: "Chorus", lines: [{ chords: "G       D", lyrics: "Round and round the window goes" }] },
  ],
});
const SONGS = [PAPER, LANTERN, BORROWED].map((song) => storage.songToStored(madeSong(song.id, song.title, song.tempo)));
const wire = (title: string, tempo: number) => ({ chordpro: storage.songToStored(madeSong(1, title, tempo)).chordpro });

/** Counts every click the page starts with the audio time it starts at, every audio clock made, every socket send and every page error. */
const PAGE_SETUP = `(() => {
  window.__clicks = 0;
  window.__starts = [];
  window.__contexts = [];
  window.__sent = [];
  window.__errors = [];
  addEventListener("error", (e) => window.__errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => window.__errors.push(String(e.reason)));
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) { window.__clicks += 1; window.__starts.push(args[0] ?? 0); return start.apply(this, args); };
  const Real = window.AudioContext;
  window.AudioContext = class extends Real { constructor(...args) { super(...args); window.__contexts.push(this); } };
  const ws = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) { window.__sent.push(String(data)); return ws.apply(this, arguments); };
})()`;

const SHEET_READY = `!!document.querySelector("article.sheet") && !!document.querySelector(${js(METRONOME_ICON)})`;
const titled = (title: string) => `${SHEET_READY} && document.querySelector(".sheet .sheet-name")?.textContent.trim() === ${js(title)}`;

function phoneOn(site: Site, origin: string) {
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const until = async (expression: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await evaluate<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what} at ${await evaluate<string>("location.hash")}`);
  };
  const hash = () => evaluate<string>("location.hash");
  let library = "";
  const seedLibrary = async () => {
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await until(`document.readyState === "complete" && !!document.querySelector(".shell-header")`, "the app", 15000);
    library = await evaluate<string>(`(() => {
      const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}) || "{}");
      const ids = ${js(SONGS.map((song) => song.id))};
      lib.songs = [...(lib.songs || []).filter((each) => !ids.includes(each.id)), ...${js(SONGS)}];
      lib.setlists = [...(lib.setlists || []).filter((each) => each.id !== ${SETLIST.id}), ${js(SETLIST)}];
      lib.lastSongId = Math.max(lib.lastSongId || 0, ...ids);
      return JSON.stringify(lib);
    })()`);
  };
  /** A fresh, signed-out phone holding the made-up songs and setlist, at `at`, with `prefs` stored as the metronome object. */
  const fresh = async (at: string, prefs: string | null) => {
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await until(`document.readyState === "complete"`, "the page");
    await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem("leadSheetsTextScale", "1"); localStorage.setItem(${js(LIBRARY_KEY)}, ${js(library)}); ${prefs ? `localStorage.setItem(${js(PREFS_KEY)}, ${js(prefs)});` : ""} 0`);
    await site.send("Page.navigate", { url: `${origin}/${at}` });
    await until(`location.hash === ${js(at)}`, `the address ${at}`);
    await site.send("Page.reload");
    // Re-pin (signin-wall-on): a phone with no account on a Worker that requires one ends on the sign-in wall instead of the app.
    await until(`document.readyState === "complete" && (!!document.querySelector(".shell-header") || !!document.querySelector(".account-sheet[data-step]"))`, "the app, or the sign-in wall", 15000);
    await evaluate(`document.fonts.ready.then(() => true)`);
  };
  /** Stores `prefs` as the metronome object and reloads, keeping the songs, the session and everything else. */
  const storePrefs = async (prefs: string) => {
    await evaluate(`localStorage.setItem(${js(PREFS_KEY)}, ${js(prefs)}); location.hash = "#/songs"; 0`);
    await until(`location.hash === "#/songs"`, "My Songs");
    await evaluate(`window.__beforeReload = true`);
    await site.send("Page.reload");
    await until(`!window.__beforeReload && document.readyState === "complete" && !!document.querySelector(".shell-header")`, "the reload", 15000);
  };
  const go = async (at: string, ready: string, what: string, ms = 10000) => {
    await evaluate(`location.hash = ${js(at)}`);
    await until(ready, what, ms);
  };
  /** Opens `at` from My Songs, so the sheet opens as a song change does. */
  const open = async (at: string, title: string) => {
    if ((await hash()) !== "#/songs") await go("#/songs", `!!document.querySelector(".shell-header") && !document.querySelector("article.sheet")`, "My Songs");
    await go(at, titled(title), `the sheet ${title}`);
  };
  const label = (selector = METRONOME_ICON) => evaluate<string>(`document.querySelector(${js(selector)})?.getAttribute("aria-label") ?? ""`);
  const stored = () => evaluate<string | null>(`localStorage.getItem(${js(PREFS_KEY)})`);
  /** Over `ms`, the clicks the page started, their audio times, and how the card's beat dot behaved, sampled every frame. */
  const watch = async (ms: number) => {
    const before = await evaluate<number>("window.__clicks");
    const startsBefore = await evaluate<number>("window.__starts.length");
    const seen = await evaluate<{ flashes: number; present: number }>(`new Promise((done) => {
      let flashes = 0, present = 0, last = "none";
      const end = performance.now() + ${ms};
      const tick = () => {
        const dot = document.querySelector("article.sheet .beat-dot");
        const state = dot ? dot.dataset.beat : "none";
        if (dot) present += 1;
        if (state === "on" && last !== "on") flashes += 1;
        last = state;
        if (performance.now() < end) requestAnimationFrame(tick);
        else done({ flashes, present });
      };
      tick();
    })`);
    const starts = (await evaluate<number[]>("window.__starts")).slice(startsBefore);
    const gaps = starts.slice(1).map((at, i) => at - starts[i]).sort((a, b) => a - b);
    const bpm = gaps.length ? Math.round(60 / gaps[Math.floor(gaps.length / 2)]) : null;
    return { clicks: (await evaluate<number>("window.__clicks")) - before, bpm, ...seen };
  };
  /**
   * The sheet in view reads `state` by `data-state` and its name, and does what the state says: at sound only a click
   * at `tempo`, at beat dot only a flashing dot with no click, at both both, at off neither.
   */
  const reads = async (state: State, tempo: number | null, what: string) => {
    if (state !== "off") {
      await until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === ${js(state)}`, `${what} to read ${state}`, 4000).catch(async () => {
        throw new Error(`${what}: the icon reads ${js(await iconState(site))} (${await label()}), not ${state}`);
      });
    }
    const seen = await watch(state === "off" ? 1500 : 2600);
    const read = await iconState(site);
    assert.equal(read, state, `${what}: the icon reads ${js(read)} (${await label()}), not ${state}`);
    assert.ok((await label()).startsWith(NAMES[state]), `${what}: the icon's name ${js(await label())} starts ${js(NAMES[state])}`);
    const sound = state === "sound" || state === "both";
    const dot = state === "dot" || state === "both";
    if (sound) {
      assert.ok(seen.clicks >= 2, `${what}: the click sounds (${js(seen)})`);
      assert.equal(seen.bpm, tempo, `${what}: the click runs at the song's ${tempo} bpm (${js(seen)})`);
    } else assert.equal(seen.clicks, 0, `${what}: no click sounds (${js(seen)})`);
    if (dot) assert.ok(seen.flashes >= 1, `${what}: the beat dot flashes (${js(seen)})`);
    else assert.equal(seen.present, 0, `${what}: no beat dot shows (${js(seen)})`);
  };
  const switchFor = (name: string, scope = `document.querySelector(".settings")`) =>
    `[...(${scope}?.querySelectorAll("[role=switch]") ?? [])].find((el) => document.getElementById(el.getAttribute("aria-labelledby"))?.textContent.trim() === ${js(name)})`;
  const toSettings = async (over: string) => {
    await go(`#/settings/${over.replace(/^#\//, "")}`, `!!${switchFor("Beat dot")}`, "Settings");
  };
  const switchOn = (name: string) => evaluate<string>(`String(${switchFor(name)}?.getAttribute("aria-checked"))`);
  const flip = async (name: string, on: boolean) => {
    const flipped = await evaluate<boolean>(`(() => { const el = ${switchFor(name)}; if (!el) return false; if (el.checked !== ${on}) el.click(); return true; })()`);
    assert.ok(flipped, `a switch named ${js(name)} in Settings at ${await hash()}`);
    await until(`${switchFor(name)}?.getAttribute("aria-checked") === ${js(String(on))}`, `${name} to read ${on}`);
  };
  const call = (path: string, body: object) =>
    evaluate<{ status: number; body: Record<string, any> }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json", "x-song-shape": "chordpro" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }))`,
    );
  /** A real touch tap at the middle of what `expression` finds, once it and its ancestors stop moving. */
  const touch = async (expression: string, what: string) => {
    const at = await evaluate<{ x: number; y: number } | null>(`(async () => {
      const el = ${expression};
      if (!el) return null;
      const moving = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.target?.contains(el) && Number.isFinite(a.effect.getComputedTiming().endTime));
      await Promise.all(moving.map((a) => a.finished.catch(() => null)));
      if (!el.isConnected) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    assert.ok(at, `${what} to tap at ${await hash()}`);
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await sleep(40);
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  /** A mouse press on what `expression` finds, held `ms`. */
  const press = async (expression: string, what: string, ms: number) => {
    const at = await evaluate<{ x: number; y: number } | null>(`(() => { const el = ${expression}; if (!el) return null; el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    assert.ok(at, `${what} to press at ${await hash()}`);
    await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", buttons: 1, clickCount: 1 });
    await sleep(ms);
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "left", buttons: 0, clickCount: 1 });
  };
  const buttonIn = (scope: string, text: string) =>
    `[...(${scope}?.querySelectorAll("button") ?? [])].find((b) => (b.textContent.trim() === ${js(text)} || b.getAttribute("aria-label") === ${js(text)}) && b.getClientRects().length > 0 && !b.disabled)`;
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const width = (pixels: number) => site.send("Emulation.setDeviceMetricsOverride", { width: pixels, height: 740, deviceScaleFactor: 2, mobile: true });
  const shot = async (path: string) => writeFileSync(path, Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  const countIns = () => evaluate<number>(`window.__sent.filter((each) => each.includes('"countIn"')).length`);
  return { site, evaluate, until, hash, seedLibrary, fresh, storePrefs, go, open, label, stored, watch, reads, switchFor, toSettings, switchOn, flip, call, touch, press, buttonIn, has, width, shot, countIns };
}
type Phone = ReturnType<typeof phoneOn>;

/** Linux CI's Chrome allows motion and laptop Edge reports reduced motion; every case runs with motion, as on CI. */
const MOTION = { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] };
const sites: Site[] = [];

async function phoneSite(name: string, flags: string[], apiBase?: () => string) {
  const site = await openSite(root, name, apiBase, flags);
  sites.push(site);
  await site.send("Page.enable");
  await site.send("Emulation.setEmulatedMedia", MOTION);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SETUP });
  return site;
}

const dayFromNow = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};
const newGigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;

// ---------------------------------------------------------------------------------------------- launch 1: autoplay flag

let apiBase = "";
let worker: Awaited<ReturnType<typeof startApi>>["worker"] | null = null;
const flagged = ["--autoplay-policy=no-user-gesture-required"];
if (wanted("A1", "A2", "A3", "A7", "A8", "A9")) {
  try {
    const site = await phoneSite("check-metronome-start", flagged, () => apiBase);
    const origin = site.origin.replace("127.0.0.1", "localhost");
    const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
    worker = api.worker;
    apiBase = api.base;
    const app = await appPage(site);
    const phone = phoneOn(site, origin);
    await phone.width(360);
    // Re-pin (signin-wall-on): this Worker requires an account, so a new phone opens on the sign-in wall. It signs up once here;
    // the session cookie outlives each fresh() (which clears only storage), so every case below still starts from fresh storage.
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone", 15000);
    await app.signUp("Pat Player");
    await phone.seedLibrary();

    await check("A7 the privacy page: the entry for leadSheetsMetronome says whether the metronome starts with each song", async () => {
      await site.send("Page.navigate", { url: `${origin}/privacy.html` });
      await phone.until(`document.readyState === "complete" && !!document.querySelector("li code")`, "the privacy page");
      const entry = await phone.evaluate<string | null>(`[...document.querySelectorAll("li")].find((li) => li.querySelector("code")?.textContent === ${js(PREFS_KEY)})?.textContent ?? null`);
      assert.ok(entry, `an entry for ${PREFS_KEY} on the privacy page`);
      assert.ok(entry.includes(PRIVACY_PART), `the entry ${js(entry)} contains ${js(PRIVACY_PART)}`);
    });

    await check("A1 the switch: Settings has Start with each song under Beat dot with its help line, the hold on the icon opens it, the Tempo sheet holds no second copy; off on a fresh phone; on stores startWithSong true beside the seeded nudge and speaker delay, survives a reload, and leaves the song in view at off", async () => {
      await phone.fresh(`#/song/${PAPER.id}`, null);
      await phone.until(titled(PAPER.title), "the song");
      await phone.toSettings(`#/song/${PAPER.id}`);
      const rows = await phone.evaluate<{ names: string[]; help: string; height: number; nameFits: boolean }>(`(() => {
        const group = [...document.querySelectorAll(".settings .settings-group")].find((g) => g.querySelector("h2")?.textContent.trim() === "Metronome");
        const switches = [...(group?.querySelectorAll("[role=switch]") ?? [])];
        const names = switches.map((el) => document.getElementById(el.getAttribute("aria-labelledby"))?.textContent.trim() ?? "");
        const mine = switches[names.indexOf(${js(SWITCH)})];
        const name = mine && document.getElementById(mine.getAttribute("aria-labelledby"));
        const row = mine?.closest(".settings-line-row");
        return { names, help: mine ? document.getElementById(mine.getAttribute("aria-describedby"))?.textContent.trim() ?? "" : "", height: row ? row.getBoundingClientRect().height : 0, nameFits: !!name && name.scrollWidth <= name.clientWidth && name.getClientRects().length === 1 };
      })()`);
      assert.deepEqual(rows.names.slice(0, 3), ["Metronome sound", "Beat dot", SWITCH], `the Metronome group's switches read ${js(rows.names)}`);
      assert.equal(rows.help, HELP, "the help line");
      assert.ok(rows.height >= 48, `the row is at least 48 px tall (${rows.height})`);
      assert.ok(rows.nameFits, "the name sits on one line at 360 px");
      assert.equal(await phone.switchOn(SWITCH), "false", "off on a fresh phone");
      await phone.go(`#/song/${PAPER.id}`, titled(PAPER.title), "the song");
      await openMetronomeSheet(site);
      assert.equal(await phone.has(phone.switchFor(SWITCH, METRONOME_SHEET)), false, "the Tempo sheet holds no second Start with each song (UI rule 2)");
      await phone.touch(`${METRONOME_SHEET}?.querySelector("[aria-label=Close]")`, "the Tempo sheet's Close");
      await phone.until(`!${METRONOME_SHEET}`, "the Tempo sheet to close");
      await openMetronomeSettings(site);
      const atHold = await phone.evaluate<string[]>(`(() => { const panel = ${SETTINGS_AT_METRONOME}; const group = [...(panel?.querySelectorAll(".settings-group") ?? [])].find((g) => g.querySelector("h2")?.textContent.trim() === "Metronome"); return [...(group?.querySelectorAll("[role=switch]") ?? [])].map((el) => document.getElementById(el.getAttribute("aria-labelledby"))?.textContent.trim() ?? ""); })()`);
      assert.deepEqual(atHold.slice(0, 3), ["Metronome sound", "Beat dot", SWITCH], `the hold opens Settings at the Metronome group with the switch under Beat dot (${js(atHold)})`);

      await phone.fresh(`#/song/${PAPER.id}`, SEEDED);
      await phone.until(titled(PAPER.title), "the song");
      await phone.reads("off", PAPER.tempo, "switch off, the song opens");
      await phone.toSettings(`#/song/${PAPER.id}`);
      await phone.flip(SWITCH, true);
      assert.equal(await phone.stored(), SEEDED_ON, "on stores startWithSong true and keeps the seeded nudge and speaker delay");
      await phone.go(`#/song/${PAPER.id}`, titled(PAPER.title), "back on the song");
      await phone.reads("off", PAPER.tempo, "the song in view when the switch turned on");
      await phone.toSettings(`#/song/${PAPER.id}`);
      await phone.flip(SWITCH, false);
      assert.equal(await phone.stored(), SEEDED_OFF, "off stores startWithSong false and keeps the rest");
      await phone.go(`#/song/${PAPER.id}`, titled(PAPER.title), "back on the song");
      await phone.reads("off", PAPER.tempo, "the song in view when the switch turned off");
      await phone.toSettings(`#/song/${PAPER.id}`);
      await phone.flip(SWITCH, true);
      await phone.evaluate(`window.__beforeReload = true`);
      await site.send("Page.reload");
      await phone.until(`!window.__beforeReload && !!${phone.switchFor("Beat dot")}`, "Settings after a reload", 15000);
      assert.equal(await phone.switchOn(SWITCH), "true", "on after a reload");
      assert.equal(await phone.stored(), SEEDED_ON, "the stored object after a reload");
    });

    await check(`A1 the switch row at every width (${WIDTHS.join(", ")} px): the hold on the icon opens Settings with Start with each song third in the Metronome group, at least 48 px tall, its name on one line, below the panel header and inside the panel, and the panel's scroll-padding-top clears the header`, async () => {
      try {
        for (const pixels of WIDTHS) {
          await phone.width(pixels);
          await phone.fresh(`#/song/${PAPER.id}`, null);
          await phone.until(titled(PAPER.title), `the song at ${pixels} px`);
          await openMetronomeSettings(site);
          const marked = await phone.evaluate<boolean>(`(() => { const row = ${phone.switchFor(SWITCH, SETTINGS_AT_METRONOME)}?.closest(".settings-line-row"); if (!row) return false; row.dataset.check = "start-row"; return true; })()`);
          assert.ok(marked, `the Start with each song row in the hold-opened Settings at ${pixels} px`);
          const { box } = await settle(phone.evaluate, `dialog.settings-panel [data-check="start-row"]`);
          const at = await phone.evaluate<{ names: string[]; nameFits: boolean; headBottom: number; headHeight: number; panelTop: number; panelBottom: number; padTop: number }>(`(() => {
            const panel = document.querySelector("dialog.settings-panel");
            const head = panel.querySelector(".settings-panel-head").getBoundingClientRect();
            const group = [...panel.querySelectorAll(".settings-group")].find((g) => g.querySelector("h2")?.textContent.trim() === "Metronome");
            const names = [...group.querySelectorAll("[role=switch]")].map((el) => document.getElementById(el.getAttribute("aria-labelledby"))?.textContent.trim() ?? "");
            const name = panel.querySelector('[data-check="start-row"] .settings-row-name');
            const box = panel.getBoundingClientRect();
            return { names, nameFits: !!name && name.scrollWidth <= name.clientWidth && name.getClientRects().length === 1, headBottom: head.bottom, headHeight: head.height, panelTop: box.top, panelBottom: box.top + panel.clientHeight, padTop: parseFloat(getComputedStyle(panel).scrollPaddingTop) || 0 };
          })()`);
          const where = `at ${pixels} px (${js({ row: box, ...at })})`;
          assert.deepEqual(at.names.slice(0, 3), ["Metronome sound", "Beat dot", SWITCH], `the Metronome group's switches ${where}`);
          assert.ok(box.height >= 48, `the row is at least 48 px tall ${where}`);
          assert.ok(at.nameFits, `the name sits on one line ${where}`);
          assert.ok(box.y >= at.headBottom - 0.5, `the row's top is not under the panel header ${where}`);
          assert.ok(box.y + box.height <= at.panelBottom + 0.5, `the row's bottom is inside the panel ${where}`);
          assert.ok(at.padTop >= at.headHeight - 0.5, `scroll-padding-top clears the panel header ${where}`);
        }
      } finally {
        await phone.width(360);
      }
    });

    await check("A1 a live flip applies from the next song: at 390 px with no reload, the switch turned on leaves the song in view at off and the next song opens at sound only at its tempo; turned off, the song in view keeps running and the next song opens at off", async () => {
      await phone.width(390);
      try {
        await phone.fresh("#/songs", SEEDED);
        await phone.open(`#/song/${PAPER.id}`, PAPER.title);
        await phone.reads("off", PAPER.tempo, "switch off, song 1 opens");
        await phone.toSettings(`#/song/${PAPER.id}`);
        await phone.flip(SWITCH, true);
        await phone.go(`#/song/${PAPER.id}`, titled(PAPER.title), "back on song 1");
        await phone.reads("off", PAPER.tempo, "song 1, in view when the switch turned on");
        await phone.open(`#/song/${LANTERN.id}`, LANTERN.title);
        await phone.reads("sound", LANTERN.tempo, "song 2, the first song opened after the live flip on");
        await phone.toSettings(`#/song/${LANTERN.id}`);
        await phone.flip(SWITCH, false);
        await phone.go(`#/song/${LANTERN.id}`, titled(LANTERN.title), "back on song 2");
        await phone.reads("sound", LANTERN.tempo, "song 2, in view when the switch turned off");
        await phone.open(`#/song/${PAPER.id}`, PAPER.title);
        await phone.reads("off", PAPER.tempo, "song 1, the first song opened after the live flip off");
      } finally {
        await phone.width(360);
      }
    });

    let signedIn = false;
    await check("A1 the switch, account switch: account A turns it on and signs out, account B signs in, and it is still on, like Metronome sound", async () => {
      // Re-pin (signin-wall-on): drop the setup account's cookie so this is a phone with no account, on the wall, as the case needs.
      await site.send("Network.clearBrowserCookies");
      await phone.fresh("#/songs", SEEDED);
      await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
      await app.signUp("Ada Alto");
      await phone.width(360);
      await phone.toSettings("#/songs");
      await phone.flip(SWITCH, true);
      await phone.flip("Metronome sound", false);
      const out = await phone.call("/api/auth/sign-out", {});
      assert.ok(out.status < 400, `account A signs out (${out.status})`);
      await phone.go("#/songs", `!!document.querySelector(".shell-header")`, "My Songs");
      await site.send("Page.reload");
      await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
      await app.signUp("Bo Bass");
      signedIn = true;
      await phone.width(360);
      await phone.toSettings("#/songs");
      assert.equal(await phone.switchOn(SWITCH), "true", "account B sees the phone's Start with each song on");
      assert.equal(await phone.switchOn("Metronome sound"), "false", "as it sees the phone's Metronome sound");
      const kept = JSON.parse((await phone.stored()) ?? "null");
      assert.deepEqual(kept, { indicator: false, sound: false, syncMode: "auto", syncOffsetMs: 30, speakerDelayMs: 45, startWithSong: true }, "the stored object");
    });
    if (!signedIn && wanted("A2", "A3", "A8", "A10", "A11")) {
      const me = await phone.evaluate<{ account?: { userId: string } }>(`fetch("/api/me").then((r) => r.json()).catch(() => ({}))`);
      if (!me.account?.userId) {
        await phone.go("#/songs", `!!document.querySelector(".shell-header")`, "My Songs");
        await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
        await app.signUp("Bo Bass");
        await phone.width(360);
      }
      signedIn = true;
    }

    const configs: { prefs: string; state: State; what: string }[] = [
      { prefs: prefsWith(true, false, true), state: "sound", what: "on, Sound on, Beat dot off" },
      { prefs: prefsWith(false, true, true), state: "dot", what: "on, Sound off, Beat dot on" },
      { prefs: prefsWith(true, true, true), state: "both", what: "on, both on" },
      { prefs: prefsWith(false, false, true), state: "off", what: "on, both off" },
      { prefs: prefsWith(true, true, false), state: "off", what: "switch off, both on" },
    ];
    const kinds = ["My Songs", "a setlist", "Live", "a band song"] as const;
    const misses: Record<(typeof kinds)[number], string[]> = { "My Songs": [], "a setlist": [], Live: [], "a band song": [] };
    if (wanted("A2")) {
      let bandSong: string | null = null;
      try {
        assert.ok(signedIn, "signed in for the band song");
        const made = await phone.call("/api/bands/create", { name: "The Made-up Lanterns" });
        assert.equal(made.status, 200, `a band (${js(made.body)})`);
        const shared = await phone.call("/api/bands/library/share-song", { bandId: made.body.bandId, song: wire(BAND_SONG.title, BAND_SONG.tempo), choice: "public", localId: null });
        assert.equal(shared.status, 200, `the band song (${js(shared.body)})`);
        await phone.go(`#/band/${made.body.bandId}`, `!!document.querySelector(${js(`.band-page[data-band="${made.body.bandId}"]`)}) && !document.querySelector(".band-page").textContent.includes("Loading")`, "the band page", 15000);
        bandSong = `#/band/${made.body.bandId}/song/${shared.body.songId}`;
      } catch (error) {
        misses["a band song"].push(`the band song could not be set up: ${error instanceof Error ? error.message : String(error)}`);
      }
      const sheets: Record<(typeof kinds)[number], { at: string | null; title: string; tempo: number }> = {
        "My Songs": { at: `#/song/${PAPER.id}`, title: PAPER.title, tempo: PAPER.tempo },
        "a setlist": { at: `#/song/${LANTERN.id}?from=setlists`, title: LANTERN.title, tempo: LANTERN.tempo },
        Live: { at: `#/live/${SETLIST.id}/0`, title: PAPER.title, tempo: PAPER.tempo },
        "a band song": { at: bandSong, title: BAND_SONG.title, tempo: BAND_SONG.tempo },
      };
      for (const config of configs) {
        await phone.storePrefs(config.prefs);
        for (const kind of kinds) {
          const sheet = sheets[kind];
          if (!sheet.at || misses[kind].length) continue;
          try {
            await phone.open(sheet.at, sheet.title);
            await phone.reads(config.state, sheet.tempo, `${config.what}, ${kind} opens`);
          } catch (error) {
            misses[kind].push(error instanceof Error ? error.message : String(error));
          }
        }
      }
    }
    for (const kind of kinds) {
      await check(`A2 every sheet starts from Settings, ${kind}: on with Sound only opens at sound only with the click at the song's tempo; Beat dot only at beat dot only; both at both; both off at off; switch off at off`, () => {
        if (misses[kind].length) throw new Error(misses[kind][0]);
      });
    }

    await check("A8 no control row, no start: with the switch and Sound on a sheet starts, while Add a song with a tempo typed in and the import preview make no click and show no beat dot", async () => {
      assert.ok(signedIn, "signed in for Add a song and Import files");
      await phone.storePrefs(SOUND_ONLY_ON);
      await phone.open(`#/song/${PAPER.id}`, PAPER.title);
      await phone.reads("sound", PAPER.tempo, "a sheet with a control row");
      await phone.go("#/songs", `!!${phone.buttonIn("document", "+ Add a song")}`, "My Songs with + Add a song");
      const editor = `document.querySelector(".song-editor[role=dialog]")`;
      await phone.evaluate(`${phone.buttonIn("document", "+ Add a song")}.click()`);
      await phone.until(`!!${editor}`, "the song editor");
      const typed = await phone.evaluate<boolean>(`(() => {
        const fill = (label, value) => {
          const el = [...${editor}.querySelectorAll("label")].find((l) => l.textContent.trim() === label)?.control;
          if (!el) return false;
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
          el.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        };
        return fill("Title", "Made-up Gate") && fill("BPM", "120") && fill("Chart", "[Verse]\\n[D]Gravel on the [G]garden gate");
      })()`);
      assert.ok(typed, "Title, BPM and Chart in the editor");
      await phone.until(`!!${editor}.querySelector(".song-editor-preview .chart")`, "the editor's preview");
      const inEditor = await phone.watch(2500);
      const editorDot = await phone.has(`document.querySelector(".beat-dot")`);
      assert.equal(inEditor.clicks, 0, `Add a song makes no click (${js(inEditor)})`);
      assert.equal(editorDot, false, "and shows no beat dot");
      await phone.evaluate(`${phone.buttonIn(editor, "Cancel")}.click()`);
      await phone.evaluate(`${phone.buttonIn(`${editor}.querySelector(".song-editor-ask")`, "Discard")}.click()`);
      await phone.until(`!${editor}`, "the editor to close");

      const sheet = `document.querySelector(".song-import")`;
      await phone.go("#/songs", `!!${phone.buttonIn("document", "Import files")}`, "Import files on My Songs");
      await phone.evaluate(`${phone.buttonIn("document", "Import files")}.click()`);
      await phone.until(`!!${phone.buttonIn(sheet, "Choose files")}`, "the import sheet");
      const folder = mkdtempSync(join(tmpdir(), "metronome-start-import-"));
      const file = join(folder, "porch.txt");
      writeFileSync(file, "{title: Made-up Porch}\n{artist: The Tin Lanterns}\n{tempo: 120}\n\n{start_of_verse: Verse 1}\n[D]Moths around the [G]porch light\n[A]Humming [D]low\n{end_of_verse}\n");
      const { result } = await site.send("Runtime.evaluate", { expression: `document.querySelector(".song-import input[type=file]")` });
      assert.ok(result.objectId, "the import sheet's file input");
      await site.send("DOM.setFileInputFiles", { files: [file], objectId: result.objectId });
      await phone.until(`document.querySelectorAll(".song-import-row").length === 1 && ![...document.querySelectorAll(".song-import-row")].some((r) => ["waiting", "reading"].includes(r.dataset.mark))`, "the row read", 10000);
      await phone.evaluate(`[...document.querySelectorAll(".song-import-open")].find((b) => b.textContent.trim() === "porch.txt")?.click()`);
      await phone.until(`!!document.querySelector(".song-import-preview .chart")`, "the import preview");
      const inImport = await phone.watch(2500);
      const importDot = await phone.has(`document.querySelector(".beat-dot")`);
      assert.equal(inImport.clicks, 0, `the import preview makes no click (${js(inImport)})`);
      assert.equal(importDot, false, "and shows no beat dot");
      await phone.evaluate(`${phone.buttonIn(sheet, "Close")}?.click()`);
      await phone.until(`!!${phone.buttonIn("document", "Leave")}`, "the Leave without saving ask");
      await phone.evaluate(`${phone.buttonIn("document", "Leave")}?.click()`);
      await phone.until(`!${sheet}`, "the import sheet closed");
    });

    await check("A9 each song starts fresh: in Live with Sound only on, song 1 opens at sound only, a tap takes it to off, Next opens song 2 at sound only at its tempo, Previous opens song 1 at sound only again, the song with no tempo opens at off with no error, and nothing a tap did is stored", async () => {
      await phone.storePrefs(SOUND_ONLY_ON);
      await phone.open(`#/live/${SETLIST.id}/0`, PAPER.title);
      await phone.reads("sound", PAPER.tempo, "song 1");
      assert.ok(await setMetronome(site, "off"), "taps take song 1 to off");
      await phone.reads("off", PAPER.tempo, "song 1 after the taps");
      const next = `document.querySelector(".live-nav [aria-label='Next song']")`;
      const previous = `document.querySelector(".live-nav [aria-label='Previous song']")`;
      await phone.evaluate(`${next}.click()`);
      await phone.until(titled(LANTERN.title), "song 2");
      await phone.reads("sound", LANTERN.tempo, "Next, song 2");
      await phone.evaluate(`${previous}.click()`);
      await phone.until(titled(PAPER.title), "song 1 again");
      await phone.reads("sound", PAPER.tempo, "Previous, song 1 again");
      await phone.evaluate(`${next}.click()`);
      await phone.until(titled(LANTERN.title), "song 2");
      await phone.evaluate(`${next}.click()`);
      await phone.until(titled(BORROWED.title), "song 3, with no tempo");
      await phone.reads("off", null, "the song with no tempo");
      assert.equal(await phone.has(`document.querySelector("[role=alert]")`), false, "no error on the song with no tempo");
      assert.deepEqual(await phone.evaluate<string[]>("window.__errors"), [], "no page error");
      assert.equal(await phone.stored(), SOUND_ONLY_ON, "nothing a tap did is stored");
    });

    await check("A10 each band song starts fresh: in a band setlist in Live with Sound only on, song 1 opens at sound only, a tap takes it to off, Next opens song 2 at sound only at its tempo, Previous opens song 1 at sound only again, and nothing a tap did is stored", async () => {
      assert.ok(signedIn, "signed in for the band");
      const made = await phone.call("/api/bands/create", { name: "The Made-up Weathervanes" });
      assert.equal(made.status, 200, `a band (${js(made.body)})`);
      const bandId = made.body.bandId as string;
      const songIds: string[] = [];
      for (const song of GIG_SONGS) {
        const shared = await phone.call("/api/bands/library/share-song", { bandId, song: wire(song.title, song.tempo), choice: "public", localId: null });
        assert.equal(shared.status, 200, `the band song ${song.title} (${js(shared.body)})`);
        songIds.push(shared.body.songId);
      }
      const setlist = await phone.call("/api/bands/library/share-setlist", { bandId, name: "Made-up weathervane set", songIds, tags: [], choice: "public", localId: null });
      assert.equal(setlist.status, 200, `the band setlist (${js(setlist.body)})`);
      await phone.storePrefs(SOUND_ONLY_ON);
      await phone.go(`#/band/${bandId}`, `!!document.querySelector(${js(`.band-page[data-band="${bandId}"]`)}) && !document.querySelector(".band-page").textContent.includes("Loading")`, "the band page", 15000);
      await phone.open(`#/live/band/${bandId}/${setlist.body.setlistId}/0`, GIG_SONGS[0].title);
      await phone.reads("sound", GIG_SONGS[0].tempo, "band song 1");
      assert.ok(await setMetronome(site, "off"), "taps take band song 1 to off");
      await phone.reads("off", GIG_SONGS[0].tempo, "band song 1 after the taps");
      const next = `document.querySelector(".live-nav [aria-label='Next song']")`;
      const previous = `document.querySelector(".live-nav [aria-label='Previous song']")`;
      await phone.evaluate(`${next}.click()`);
      await phone.until(titled(GIG_SONGS[1].title), "band song 2");
      await phone.reads("sound", GIG_SONGS[1].tempo, "Next, band song 2");
      await phone.evaluate(`${previous}.click()`);
      await phone.until(titled(GIG_SONGS[0].title), "band song 1 again");
      await phone.reads("sound", GIG_SONGS[0].tempo, "Previous, band song 1 again");
      assert.deepEqual(await phone.evaluate<string[]>("window.__errors"), [], "no page error");
      assert.equal(await phone.stored(), SOUND_ONLY_ON, "nothing a tap did is stored");
    });

    await check("A11 into and out of the gig: a band song started by Settings, followed straight to the gig sheet, sends no count-in and makes no click; from the gig sheet straight to a band song, it starts from Settings", async () => {
      assert.ok(signedIn, "the leader is signed in");
      const leaderId = (await phone.evaluate<{ account?: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`)).account?.userId ?? "";
      assert.ok(leaderId, "the leader's account");
      await phone.storePrefs(SOUND_ONLY_ON);
      const made = await phone.call("/api/bands/create", { name: "The Made-up Hinges" });
      assert.equal(made.status, 200, `a band (${js(made.body)})`);
      const bandId = made.body.bandId as string;
      const songIds: string[] = [];
      for (const song of GIG_SONGS) songIds.push((await phone.call("/api/bands/library/share-song", { bandId, song: wire(song.title, song.tempo), choice: "public", localId: null })).body.songId);
      const setlist = await phone.call("/api/bands/library/share-setlist", { bandId, name: "Made-up hinge set", songIds, tags: [], choice: "public", localId: null });
      assert.equal(setlist.status, 200, `the band's setlist (${js(setlist.body)})`);
      const plan = await phone.call("/api/bands/gig/plan", { bandId, setlistId: setlist.body.setlistId, gigId: newGigId(), name: "Made-up hinge night", date: dayFromNow(0), lineup: [leaderId], leader: leaderId });
      assert.equal(plan.status, 200, `the gig is planned (${js(plan.body)})`);
      const gigId = plan.body.gig.gigId as string;
      const bandPage = `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
      const card = `${bandPage}?.querySelector(".next-gig")`;
      const strip = `document.querySelector(".gig-strip")`;
      // Re-pin (band-page-setlists): next-gig card lives in Gigs (?s=gigs).
      await phone.go(`#/band/${bandId}?s=gigs`, `!!${bandPage} && /Pack 2 of 2 downloaded/.test(${card}?.textContent ?? "")`, "the gig's pack", 25000);
      await phone.evaluate(`${phone.buttonIn(card, "Start gig")}.click()`);
      await phone.until(`!!${phone.buttonIn(strip, "Hold to start the gig")}`, "Hold to start the gig", 15000);
      await phone.press(phone.buttonIn(strip, "Hold to start the gig"), "Hold to start the gig", 900);
      for (const end = Date.now() + 15000; Date.now() < end && (await phone.evaluate<string | null>(`${strip}?.dataset.strip ?? null`)) !== "leading"; await sleep(100)) {
        if (await phone.has(phone.buttonIn(`document.querySelector(".gig-question")`, "Click out loud"))) await phone.evaluate(`${phone.buttonIn(`document.querySelector(".gig-question")`, "Click out loud")}.click()`);
      }
      await phone.until(`${strip}?.dataset.strip === "leading"`, "the leader leading", 5000);
      await phone.storePrefs(SOUND_ONLY_ON);

      await phone.go("#/songs", `!!document.querySelector(".shell-header") && !document.querySelector("article.sheet")`, "My Songs");
      await phone.go(`#/band/${bandId}/song/${songIds[0]}`, titled(GIG_SONGS[0].title), "the band song", 15000);
      await phone.reads("sound", GIG_SONGS[0].tempo, "the band song before the gig");
      const sentBefore = await phone.countIns();
      await phone.go(`#/gig/${bandId}/${gigId}/0`, `document.querySelector(".sheet .sheet-name")?.textContent.trim() === ${js(GIG_SONGS[0].title)}`, "the gig sheet, straight from the band song", 15000);
      const into = await phone.watch(3000);
      assert.equal(await phone.countIns(), sentBefore, "into: the gig sheet opened straight from a running band song sends no count-in");
      assert.equal(into.clicks, 0, `into: and makes no click (${js(into)})`);

      await phone.go(`#/band/${bandId}/song/${songIds[1]}`, titled(GIG_SONGS[1].title), "a band song, straight from the gig sheet", 15000);
      await phone.reads("sound", GIG_SONGS[1].tempo, "out: a band song opened straight from the gig sheet");
      assert.equal(await phone.countIns(), sentBefore, "out: still no count-in");
      await phone.call("/api/bands/gig/end", { bandId, gigId }).catch(() => null);
    });

    await check("A3 a gig never starts by itself: the leader with the switch and Sound on opens the gig sheet and moves to the next song, and no count-in is sent and the member's phone makes no click; the leader holds Count in and both click; the member with the switch on clicks only after the count-in", async () => {
      assert.ok(signedIn, "the leader is signed in");
      const memberSite = await phoneSite("check-metronome-start-member", flagged, () => apiBase);
      const memberApp = await appPage(memberSite);
      const member = phoneOn(memberSite, origin);
      await member.width(360);
      await memberSite.send("Page.navigate", { url: `${origin}/#/songs` });
      await memberApp.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
      await memberApp.signUp("Mo Member");
      const leader: Phone = phone;
      const me = (who: Phone) => who.evaluate<{ account?: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`).then((reply) => reply.account?.userId ?? "");
      const leaderId = await me(leader);
      const memberId = await me(member);
      assert.ok(leaderId && memberId, "both phones are signed in");
      const made = await leader.call("/api/bands/create", { name: "The Made-up Porch Band" });
      const bandId = made.body.bandId as string;
      const invite = (await leader.call("/api/codes", { kind: "band", bandId })).body.code as string;
      assert.equal((await member.call("/api/bands/join", { code: invite })).status, 200, "the member joins the band");
      const songIds: string[] = [];
      for (const song of GIG_SONGS) songIds.push((await leader.call("/api/bands/library/share-song", { bandId, song: wire(song.title, song.tempo), choice: "public", localId: null })).body.songId);
      const setlist = await leader.call("/api/bands/library/share-setlist", { bandId, name: "Made-up porch set", songIds, tags: [], choice: "public", localId: null });
      assert.equal(setlist.status, 200, `the band's setlist (${js(setlist.body)})`);
      const plan = await leader.call("/api/bands/gig/plan", { bandId, setlistId: setlist.body.setlistId, gigId: newGigId(), name: "Made-up porch night", date: dayFromNow(0), lineup: [leaderId, memberId], leader: leaderId });
      assert.equal(plan.status, 200, `the gig is planned (${js(plan.body)})`);
      const gigId = plan.body.gig.gigId as string;
      for (const who of [leader, member]) await who.storePrefs(SOUND_ONLY_ON);

      const bandPage = `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
      for (const [who, name] of [[leader, "the leader"], [member, "the member"]] as const) {
        await who.go(`#/band/${bandId}`, `!!${bandPage} && !document.querySelector(".band-page").textContent.includes("Loading")`, `the band page on ${name}'s phone`, 15000);
        await who.go(`#/band/${bandId}/song/${songIds[0]}`, titled(GIG_SONGS[0].title), `the band song on ${name}'s phone`, 15000);
        await who.reads("sound", GIG_SONGS[0].tempo, `outside the gig, the band song on ${name}'s phone`);
        await who.go("#/songs", `!!document.querySelector(".shell-header") && !document.querySelector("article.sheet")`, "My Songs");
      }
      const card = `${bandPage}?.querySelector(".next-gig")`;
      await leader.go(`#/band/${bandId}?s=gigs`, `!!${bandPage} && /Pack 2 of 2 downloaded/.test(${card}?.textContent ?? "")`, "the gig's pack on the leader's phone", 25000);
      await leader.evaluate(`${leader.buttonIn(card, "Start gig")}.click()`);
      await leader.until(`!!${leader.buttonIn(`document.querySelector(".gig-strip")`, "Hold to start the gig")}`, "Hold to start the gig", 15000);
      const sentAtStart = await leader.countIns();
      await leader.press(leader.buttonIn(`document.querySelector(".gig-strip")`, "Hold to start the gig"), "Hold to start the gig", 900);
      for (const end = Date.now() + 15000; Date.now() < end && (await leader.evaluate<string | null>(`document.querySelector(".gig-strip")?.dataset.strip ?? null`)) !== "leading"; await sleep(100)) {
        if (await leader.has(leader.buttonIn(`document.querySelector(".gig-question")`, "Click out loud"))) await leader.evaluate(`${leader.buttonIn(`document.querySelector(".gig-question")`, "Click out loud")}.click()`);
      }
      await leader.until(`document.querySelector(".gig-strip")?.dataset.strip === "leading"`, "the leader leading", 5000);

      const gigView = `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
      await member.go(`#/gig/${bandId}/${gigId}`, `!!${gigView} && !${gigView}.textContent.includes("Loading")`, "the gig's screen on the member's phone", 15000);
      await member.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
      if (await member.has(member.buttonIn(gigView, "Get ready"))) await member.evaluate(`${member.buttonIn(gigView, "Get ready")}.click()`);
      await member.until(`!!${member.buttonIn(`document.querySelector(".gig-strip")`, "Join gig")}`, "Join gig on the member's strip", 20000);
      await member.evaluate(`${member.buttonIn(`document.querySelector(".gig-strip")`, "Join gig")}.click()`);
      const joined = `window.__sent.some((each) => each.includes('"join-gig"') && each.includes(${js(gigId)}))`;
      for (const end = Date.now() + 15000; Date.now() < end && !(await member.evaluate<boolean>(joined)); await sleep(100)) {
        if (await member.has(member.buttonIn(`document.querySelector(".gig-question")`, "Click out loud"))) await member.evaluate(`${member.buttonIn(`document.querySelector(".gig-question")`, "Click out loud")}.click()`);
      }
      await member.until(`${joined} && document.querySelector(".gig-strip")?.dataset.strip !== "join" && !document.querySelector(".gig-question")`, "the member following the gig", 15000);

      const sentBefore = await leader.countIns();
      await leader.go(`#/gig/${bandId}/${gigId}/0`, `document.querySelector(".sheet .sheet-name")?.textContent.trim() === ${js(GIG_SONGS[0].title)}`, "the leader's gig sheet", 15000);
      await sleep(1500);
      await leader.evaluate(`document.querySelector(".live-nav [aria-label='Next song']").click()`);
      await leader.until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === ${js(GIG_SONGS[1].title)}`, "the next song on the leader's sheet", 10000);
      await check("A3 a gig never starts by itself, from Start gig: from the hold on Start gig through the gig sheet and the next song, the leader's phone sends no count-in", async () => {
        assert.equal(await leader.countIns(), sentAtStart, "a count-in went out before the leader held Count in");
      });
      const [memberQuiet, leaderQuiet] = await Promise.all([member.watch(3000), leader.watch(3000)]);
      assert.equal(await leader.countIns(), sentBefore, "opening the gig sheet and moving to the next song sends no count-in");
      assert.equal(memberQuiet.clicks, 0, `the member's phone makes no click before the count-in (${js(memberQuiet)})`);
      assert.equal(leaderQuiet.clicks, 0, `the leader's phone makes no click before the count-in (${js(leaderQuiet)})`);

      await leader.evaluate(`document.querySelector("[data-stage-handle]").click()`);
      await leader.until(`!!document.querySelector("[data-stage=count-in]")`, "Count in in the leader's stage drawer");
      await leader.press(`document.querySelector("[data-stage=count-in]")`, "Count in", 900);
      await leader.until(`window.__sent.filter((each) => each.includes('"countIn"')).length > ${sentBefore}`, "the count-in sent", 5000);
      const clicksWithin = async (who: Phone, ms: number) => {
        let seen = await who.watch(1200);
        for (const end = Date.now() + ms; Date.now() < end && seen.clicks === 0; ) seen = await who.watch(1200);
        return seen;
      };
      const [memberClick, leaderClick] = await Promise.all([clicksWithin(member, 20000), clicksWithin(leader, 20000)]);
      assert.ok(memberClick.clicks >= 1, `after Count in the member's phone clicks (${js(memberClick)})`);
      assert.ok(leaderClick.clicks >= 1, `and the leader's (${js(leaderClick)})`);
      await leader.call("/api/bands/gig/end", { bandId, gigId }).catch(() => null);
    });
  } finally {
    for (const each of sites.splice(0)) await each.close();
    await worker?.dispose();
    worker = null;
  }
}

// ---------------------------------------------------------------------------------------------- launch 2: no autoplay flag

if (wanted("A4", "A5")) {
  try {
    const site = await phoneSite("check-metronome-start-locked", []);
    // signin-wall setup flip: this static site has no Worker to answer, so a fresh profile starts as a phone whose server said accounts are not required ("0").
    await site.send("Page.addScriptToEvaluateOnNewDocument", { source: 'try { if (localStorage.getItem("leadSheetsAccountRequired") === null) localStorage.setItem("leadSheetsAccountRequired", "0"); } catch {}' });
    const phone = phoneOn(site, site.origin);
    await phone.width(360);
    await phone.seedLibrary();

    await check("A4 locked audio: with no autoplay flag and no input, a song loaded with the switch and Sound on reads off, schedules no click, shows no error or banner, and never reads a running state while the audio clock is not running", async () => {
      await phone.fresh(`#/song/${PAPER.id}`, SOUND_ONLY_ON);
      await phone.until(titled(PAPER.title), "the song");
      const samples = await phone.evaluate<{ state: string; running: boolean }[]>(`new Promise((done) => {
        const out = [];
        const sample = () => {
          out.push({ state: document.querySelector(${js(METRONOME_ICON)})?.dataset.state ?? "", running: window.__contexts.some((c) => c.state === "running") });
          if (out.length < 21) setTimeout(sample, 100);
          else done(out);
        };
        sample();
      })`);
      const wrong = samples.filter((each) => each.state !== "off" && !each.running);
      assert.deepEqual(wrong, [], `the icon read a running state with the audio clock stopped (${js(wrong.slice(0, 3))})`);
      assert.deepEqual([...new Set(samples.map((each) => each.state))], ["off"], `the icon reads off every 100 ms for 2 s (${js(samples.map((each) => each.state))})`);
      assert.equal(await phone.evaluate<number>("window.__clicks"), 0, "no click is scheduled");
      assert.equal(await phone.has(`document.querySelector("[role=alert], .banner, .toast")`), false, "no error text and no banner");
      assert.deepEqual(await phone.evaluate<string[]>("window.__errors"), [], "no page error");
      await phone.go(`#/settings/song/${PAPER.id}`, `!!${phone.switchFor("Beat dot")}`, "Settings, with no tap");
      assert.equal(await phone.switchOn(SWITCH), "true", "Settings reads Start with each song on");
      assert.equal(await phone.switchOn("Metronome sound"), "true", "and Metronome sound on");
      await phone.go(`#/song/${PAPER.id}`, titled(PAPER.title), "the song again, with no tap");
      await phone.reads("off", PAPER.tempo, "still with no tap");
    });

    await check("A5 the first tap: carrying on from A4, a real tap on Back and a real tap on another song open it at sound only with the click sounding; back on the first song, a real tap on the icon from off starts sound only, sounding", async () => {
      const back = BACK_ARROW;
      const row = (id: number) => `document.querySelector(${js(`a.song-row[href="#/song/${id}"]`)})`;
      await phone.go(`#/song/${PAPER.id}`, titled(PAPER.title), "the first song, with no tap");
      await phone.touch(back, "Back");
      await phone.until(`location.hash === "#/songs" && !!${row(LANTERN.id)}`, "My Songs after Back");
      for (const end = Date.now() + 3000; Date.now() < end && !(await phone.evaluate<boolean>("window.__contexts.some((c) => c.state === 'running')")); await sleep(50));
      await phone.touch(row(LANTERN.id), LANTERN.title);
      await phone.until(titled(LANTERN.title), "the other song");
      await phone.reads("sound", LANTERN.tempo, "the song tapped after the first tap");
      await phone.touch(back, "Back");
      await phone.until(`location.hash === "#/songs" && !!${row(PAPER.id)}`, "My Songs after Back");
      await phone.touch(row(PAPER.id), PAPER.title);
      await phone.until(titled(PAPER.title), "the first song");
      await phone.reads("sound", PAPER.tempo, "the first song, opened after the first tap");
      assert.ok(await setMetronome(site, "off"), "taps take it to off");
      const read = await tapIcon(site);
      assert.equal(read, "sound", `a real tap on the icon from off reads ${js(read)}`);
      await phone.reads("sound", PAPER.tempo, "the icon tapped from off");
    });

    await check("A5 a cold launch: with the switch and Sound on and no autoplay flag, the first input the page ever gets is a real tap on a song row, and that song opens at sound only with the click sounding", async () => {
      const row = `document.querySelector(${js(`a.song-row[href="#/song/${LANTERN.id}"]`)})`;
      await phone.fresh("#/songs", SOUND_ONLY_ON);
      await phone.until(`!!${row}`, "My Songs");
      assert.deepEqual(await phone.evaluate<string[]>("window.__contexts.map((c) => c.state)"), [], "no audio clock before the first tap");
      await phone.touch(row, LANTERN.title);
      await phone.until(titled(LANTERN.title), "the song tapped first");
      await phone.reads("sound", LANTERN.tempo, "the song whose row took the first tap");
    });

    const liveNav = (name: string) => `document.querySelector(".live-nav [aria-label='${name}']")`;
    const firstTapInLive = async (at: number, from: typeof PAPER, button: string, to: typeof PAPER, prefs: string) => {
      await phone.fresh(`#/live/${SETLIST.id}/${at}`, prefs);
      await phone.until(`${titled(from.title)} && !!${liveNav(button)}`, `${from.title} in Live`);
      assert.equal(await phone.has("window.__contexts.some((c) => c.state === 'running')"), false, "no running audio clock before the first tap");
      assert.equal(await iconState(site), "off", `${from.title}, deep linked with the audio clock locked, reads off`);
      await phone.touch(liveNav(button), button);
      await phone.until(titled(to.title), `${to.title} after ${button}`);
    };

    await check("A5 the first tap is Live's Next: deep linked to #/live/901/0 with the switch and Sound on and the audio clock locked, the first input is a real tap on Next, with no wait for the clock, and song 2 opens at sound only with the click sounding", async () => {
      await firstTapInLive(0, PAPER, "Next song", LANTERN, SOUND_ONLY_ON);
      await phone.reads("sound", LANTERN.tempo, "song 2, opened by the first tap");
    });

    await check("A5 the first tap is Live's Previous: deep linked to #/live/901/1 with the switch and Sound on and the audio clock locked, the first input is a real tap on Previous, with no wait for the clock, and song 1 opens at sound only with the click sounding", async () => {
      await firstTapInLive(1, LANTERN, "Previous song", PAPER, SOUND_ONLY_ON);
      await phone.reads("sound", PAPER.tempo, "song 1, opened by the first tap");
    });

    await check("A5 the first tap with the switch off: deep linked to #/live/901/0 with Sound on and Start with each song off, a real tap on Next opens song 2 at off with no click and no audio clock made", async () => {
      await firstTapInLive(0, PAPER, "Next song", LANTERN, prefsWith(true, false, false));
      await phone.reads("off", LANTERN.tempo, "song 2 with the switch off");
      assert.deepEqual(await phone.evaluate<string[]>("window.__contexts.map((c) => c.state)"), [], "no audio clock made with the switch off");
    });
  } finally {
    for (const each of sites.splice(0)) await each.close();
  }
}

console.log(failed ? `check:metronome-start: ${failed} failed` : "check:metronome-start passed");
process.exit(failed ? 1 : 0);
