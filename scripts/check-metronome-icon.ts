import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import { openSite, type Site } from "./chrome.ts";
import { contrastRatio, parseColor, type Rgb } from "./contrast.ts";
import { settle } from "./settle.ts";
import { HOLD_MS, holdIcon, iconState, METRONOME_ICON, METRONOME_PILL, METRONOME_SHEET, openMetronomeSheet, SETTINGS_AT_METRONOME, setMetronome, stepMetronome, tapIcon } from "./metronome-page.ts";

/**
 * check:metronome-icon (plan 5, Terry t494u to t496u; COS-112, Terry t1376u). On a song the control row's metronome is
 * one icon button, `.controls .metronome-pill`, with `data-state` off, sound, dot or both, `aria-pressed` true while it
 * runs, and an accessible name that starts with the literal for that state. A tap on the icon is on or off: from off it
 * starts at the last mode, Settings' stored Metronome sound and Beat dot pair (beat dot only when both are off), from any
 * running state it goes to off. The beat pill on the card, shown while it runs, steps sound only, sound and beat dot,
 * beat dot only, round again, never off, and saves each step as that pair (metronome-toggle, Brian via Carl, Dec 10).
 * On or off carries to the next song with a tempo until a reload (Dec 30): the solo choice is never stored. A 600 ms hold, or the menu key's
 * `contextmenu`, opens Settings at its Metronome group. Metronome sound, Beat dot and Dot sync live only in the Settings
 * panel (UI rule 2), where a change is the default and moves a running sheet at once. On the gig stage the pill keeps
 * stepping the four, off included, saving each tap and never starts or stops the band's click. Cases M1 to M26, the
 * pill's three-mode cycle and the icon's last mode, plus seeded loops over the state's mapping and the pill's order.
 * Songs are made up for this check.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
execFileSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "-p", "worker"], { cwd: root, stdio: "inherit" });

const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const PREFS_KEY = "leadSheetsMetronome";
const LIBRARY_KEY = "leadSheetsLibraryV2";
const TEMPO_SONG = 801;
const TEMPO = 96;
const NO_TEMPO_SONG = 802;
const STATES = ["off", "sound", "dot", "both"] as const;
type State = (typeof STATES)[number];
const NAMES: Record<State, string> = {
  off: "Metronome: off",
  sound: "Metronome: sound only",
  dot: "Metronome: beat dot only",
  both: "Metronome: sound and beat dot",
};
const PAIRS: Record<State, { sound: boolean; indicator: boolean }> = {
  off: { sound: false, indicator: false },
  sound: { sound: true, indicator: false },
  dot: { sound: false, indicator: true },
  both: { sound: true, indicator: true },
};
const SEEDED_PREFS = '{"indicator":false,"sound":true,"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0}';
/** Settings' pair as stored defaults, one per state an icon tap from off can start at. `null` stores nothing: the app's default, sound and beat dot. */
const PAIR_PREFS: [string, string | null, State][] = [
  ["nothing stored (the app's default)", null, "both"],
  ["Metronome sound on, Beat dot off", SEEDED_PREFS, "sound"],
  ["Metronome sound off, Beat dot on", '{"indicator":true,"sound":false,"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0}', "dot"],
  ["both on", '{"indicator":true,"sound":true,"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0}', "both"],
  ["both off (the icon still starts, at beat dot only)", '{"indicator":false,"sound":false,"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0}', "dot"],
];

let failed = 0;
/** `CASE=<words>` runs only the cases whose name holds them; `|` parts more than one. */
async function check(name: string, run: () => Promise<void> | void) {
  if (process.env.CASE && !process.env.CASE.split("|").some((part) => name.includes(part))) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

async function bundled<T>(entry: string): Promise<T> {
  const out = await build({ entryPoints: [entry], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`) as Promise<T>;
}

// ---------------------------------------------------------------------------------------------- the state's mapping

type MetronomeMod = {
  parseMetronomePrefs: (stored: unknown) => Record<string, unknown>;
  METRONOME_MODES?: readonly string[];
  nextMode?: (mode: string) => string;
  nextSheetMode?: (mode: string) => string;
  modeOf?: (pair: { sound: boolean; indicator: boolean }) => string;
  clickOf?: (mode: string) => { sound: boolean; indicator: boolean };
};
const now = await bundled<MetronomeMod>(join(root, "src", "metronome.ts"));
const baseDir = mkdtempSync(join(tmpdir(), "metronome-base-"));
writeFileSync(join(baseDir, "metronome.ts"), execFileSync("git", ["show", "origin/mls-int-20261113:src/metronome.ts"], { cwd: root, maxBuffer: 1 << 24 }));
const base = await bundled<MetronomeMod>(join(baseDir, "metronome.ts"));

await check("P. for 500 seeded inputs four steps come back, every Sound and Beat dot pair maps to a state and back, and any stored object parses as the base parser does", () => {
  const { METRONOME_MODES, nextMode, modeOf, clickOf } = now;
  assert.ok(METRONOME_MODES && nextMode && modeOf && clickOf, "src/metronome.ts exports METRONOME_MODES, nextMode, modeOf and clickOf");
  assert.deepEqual([...METRONOME_MODES], [...STATES], "the order is off, sound, dot, both");
  let seed = 0x5eed1234;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const JUNK: unknown[] = [true, false, 0, 1, -5, 7, 15, 123.456, 401, -60, 299, NaN, Infinity, -Infinity, "on", "off", "auto", "true", "", null, undefined, {}, [], [1]];
  const FIELDS = ["indicator", "sound", "syncMode", "syncOffsetMs", "speakerDelayMs", "playing", "mode", "bpm", "__proto__x"];
  for (let i = 0; i < 500; i += 1) {
    const state = pick(STATES);
    let at = state;
    for (let step = 0; step < 4; step += 1) at = nextMode(at) as State;
    assert.equal(at, state, `input ${i}: four steps from ${state} come back`);
    assert.equal(nextMode(state), STATES[(STATES.indexOf(state) + 1) % 4], `input ${i}: one step from ${state}`);
    const pair = { sound: random() < 0.5, indicator: random() < 0.5 };
    assert.deepEqual(clickOf(modeOf(pair)), pair, `input ${i}: ${js(pair)} maps to a state and back`);
    assert.deepEqual(modeOf(clickOf(state)), state, `input ${i}: ${state} maps to a pair and back`);
    const stored: Record<string, unknown> = {};
    for (const field of FIELDS) if (random() < 0.6) stored[field] = pick(JUNK);
    const input = random() < 0.08 ? pick(JUNK) : stored;
    assert.deepEqual(now.parseMetronomePrefs(input), { ...base.parseMetronomePrefs(input), startWithSong: false }, `input ${i}: ${js(input)} parses as on the base`);
  }
});

/** The beat pill's order on a sheet (metronome-toggle, Dec 10): sound only, sound and beat dot, beat dot only, round again. */
const SHEET_ORDER = ["sound", "both", "dot"] as const;

await check("P2 pill cycles three modes, for 500 seeded inputs: nextSheetMode never returns off, steps sound only, sound and beat dot, beat dot only, and three steps come back; nextMode keeps the four for the stage", () => {
  const { nextSheetMode, nextMode } = now;
  assert.ok(nextSheetMode, "src/metronome.ts exports nextSheetMode");
  let seed = 0x70991e;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < 500; i += 1) {
    const state = STATES[Math.floor(random() * STATES.length)];
    const one = nextSheetMode(state);
    assert.notEqual(one, "off", `input ${i}: one step from ${state} is never off`);
    assert.ok((SHEET_ORDER as readonly string[]).includes(one), `input ${i}: one step from ${state} gives ${js(one)}, one of the three`);
    const index = (SHEET_ORDER as readonly string[]).indexOf(state);
    assert.equal(one, SHEET_ORDER[(index + 1) % 3], `input ${i}: from ${state} the pill steps to ${SHEET_ORDER[(index + 1) % 3]}`);
    let at: string = one;
    const seen = [at];
    for (let step = 0; step < 3; step += 1) seen.push((at = nextSheetMode(at)));
    assert.ok(!seen.includes("off"), `input ${i}: from ${state}, steps ${js(seen)} never reach off`);
    assert.equal(at, one, `input ${i}: three steps from ${one} come back`);
    assert.equal(nextMode?.(state), STATES[(STATES.indexOf(state) + 1) % 4], `input ${i}: the stage's nextMode from ${state} is unchanged`);
  }
});

// ---------------------------------------------------------------------------------------------- no dead metronome CSS

/** Metronome-family names (holding "metro" or "lamp") in `css` that nothing uses: a class no file in `code` names, a
 * keyframes no `animation` plays, a custom property set and never read or read and never set. */
function deadMetronomeCss(css: string, code: string): string[] {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const family = (name: string) => /metro|lamp/.test(name);
  const named = (text: string, name: string) => new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`).test(text);
  const dead: string[] = [];
  for (const name of new Set([...rules.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]).filter(family))) {
    if (!named(code, name)) dead.push(`class .${name}`);
  }
  for (const name of new Set([...rules.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]).filter(family))) {
    if (!new RegExp(`animation(-name)?\\s*:[^;}]*\\b${name}\\b`).test(rules)) dead.push(`keyframes ${name}`);
  }
  const all = `${rules}\n${code}`;
  for (const name of new Set([...all.matchAll(/(--[\w-]+)/g)].map((m) => m[1]).filter(family))) {
    const read = new RegExp(`var\\(\\s*${name}[\\s,)]`).test(all);
    const set = new RegExp(`${name}["']?\\s*:|["']${name}["']\\s*[,)]`).test(all);
    if (set && !read) dead.push(`property ${name} (set, never read)`);
    if (read && !set) dead.push(`property ${name} (read, never set)`);
  }
  return dead;
}

await check("S1 no dead metronome CSS: every metro or lamp class, keyframes and custom property in src/*.css has a user, and a planted dead rule is caught", () => {
  const live = deadMetronomeCss(
    ".metronome-lamp { --metro-glow: 1; opacity: var(--metro-glow); animation: metro-pulse 1s; } @keyframes metro-pulse { to { opacity: 0; } }",
    '<i className="metronome-lamp" />',
  );
  assert.deepEqual(live, [], "a used class, its keyframes and its property are not dead");
  const planted = deadMetronomeCss(
    ".metro-ghost { color: red; } .lamp-x { background: var(--lamp-dim); --lamp-spare: 2px; } @keyframes metro-fade { to { opacity: 0; } }",
    '<i className="lamp-x" />',
  );
  assert.deepEqual(planted, ["class .metro-ghost", "keyframes metro-fade", "property --lamp-dim (read, never set)", "property --lamp-spare (set, never read)"], "a planted dead class, keyframes and properties are caught");
  const files = (readdirSync(join(root, "src"), { recursive: true }) as string[]).map((file) => join(root, "src", file));
  const css = files.filter((file) => file.endsWith(".css")).map((file) => readFileSync(file, "utf8")).join("\n");
  const code = [...files.filter((file) => /\.tsx?$/.test(file)), join(root, "index.html")].map((file) => readFileSync(file, "utf8")).join("\n");
  const dead = deadMetronomeCss(css, code);
  assert.deepEqual(dead, [], `src CSS has metronome rules nothing uses: ${dead.join(", ")}`);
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
const SONGS = [storage.songToStored(madeSong(TEMPO_SONG, "Paper Road", TEMPO)), storage.songToStored(madeSong(NO_TEMPO_SONG, "Borrowed Tune", null))];
const FAST_SONG = 803;
const FAST_TEMPO = 149;
const FAST = storage.songToStored(madeSong(FAST_SONG, "Lantern Hum", FAST_TEMPO));

/** Settings' pair at sound and beat dot, so the icon's tap from off lights the dot. */
const BOTH_PREFS = '{"indicator":true,"sound":true,"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0}';
/** `SHOTS=<folder>` also saves the icon on a lit frame at the five widths, light and dark. */
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (site: Site, name: string) => writeFileSync(join(SHOTS!, `${name}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));

/** Counts every click the page starts. */
const PAGE_SETUP = `(() => {
  window.__clicks = 0;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) { window.__clicks += 1; return start.apply(this, args); };
})()`;

const WIDTHS = [360, 390, 768, 1024, 1280, 1440];
const flags = ["--autoplay-policy=no-user-gesture-required"];
const sites: Site[] = [];

/** One pulse a beat: `count` of them, a beat apart at `bpm`, each gone again well before the next. */
const onTheBeat = (seen: { starts: number[]; lit: number[] }, count: number, bpm: number, what: string) => {
  const beat = 60_000 / bpm;
  const gaps = seen.starts.slice(1).map((at, index) => at - seen.starts[index]);
  assert.ok(seen.starts.length >= count && seen.starts.length <= count + 1, `${what}: ${seen.starts.length} pulses in ${count} beats`);
  assert.ok(gaps.every((gap) => Math.abs(gap - beat) < 70), `${what}: pulses ${js(gaps.map(Math.round))} ms apart, want ${Math.round(beat)}`);
  assert.ok(seen.lit.every((ms) => ms > 30 && ms < 180), `${what}: lit for ${js(seen.lit.map(Math.round))} ms, want about 100`);
};

function phoneOn(site: Site) {
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const until = async (expression: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await evaluate<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what} at ${await evaluate<string>("location.hash")}`);
  };
  let library = "";
  const seedLibrary = async () => {
    await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
    await until(`document.readyState === "complete" && !!document.querySelector(".shell-header")`, "the app", 15000);
    library = await evaluate<string>(`(() => {
      const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}) || "{}");
      lib.songs = [...(lib.songs || []).filter((each) => each.id !== ${TEMPO_SONG} && each.id !== ${NO_TEMPO_SONG}), ...${js(SONGS)}];
      lib.lastSongId = Math.max(lib.lastSongId || 0, ${NO_TEMPO_SONG});
      return JSON.stringify(lib);
    })()`);
  };
  /**
   * A fresh, signed-out phone holding the two made-up songs, at `hash`, with `prefs` stored as the metronome defaults.
   * By default Settings' pair is sound only, so the icon's tap from off starts at sound only and the beat pill can then
   * step every state; `null` stores nothing.
   */
  const fresh = async (hash = `#/song/${TEMPO_SONG}`, prefs: string | null = SEEDED_PREFS) => {
    await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
    await until(`document.readyState === "complete"`, "the page");
    await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem("leadSheetsTextScale", "1"); localStorage.setItem(${js(LIBRARY_KEY)}, ${js(library)}); ${prefs ? `localStorage.setItem(${js(PREFS_KEY)}, ${js(prefs)});` : ""} 0`);
    await site.send("Page.navigate", { url: `${site.origin}/${hash}` });
    await until(`location.hash === ${js(hash)}`, `the address ${hash}`);
    await site.send("Page.reload");
    await until(`document.readyState === "complete" && !!document.querySelector("article.sheet") && !!document.querySelector(${js(METRONOME_ICON)})`, "the song", 15000);
    await evaluate(`document.fonts.ready.then(() => true)`);
    await sleep(300);
  };
  const go = async (hash: string, ready: string, what: string) => {
    await evaluate(`location.hash = ${js(hash)}`);
    await until(ready, what, 10000);
    await sleep(250);
  };
  const toSong = (id = TEMPO_SONG) => go(`#/song/${id}`, `!!document.querySelector("article.sheet") && !!document.querySelector(${js(METRONOME_ICON)})`, `song ${id}`);
  const toSettings = (id = TEMPO_SONG) => go(`#/settings/song/${id}`, `!!document.querySelector(".settings [role=switch]")`, "Settings over the song");
  const label = (selector = METRONOME_ICON) => evaluate<string>(`document.querySelector(${js(selector)})?.getAttribute("aria-label") ?? ""`);
  /** The icon's own text, then, while its name says it runs at a speed, the speed shown beside it. */
  const text = (selector = METRONOME_ICON) =>
    evaluate<string>(`(() => { const icon = document.querySelector(${js(selector)}); const name = icon?.getAttribute("aria-label") ?? ""; return (icon?.textContent.trim() ?? "") + (/ bpm$/.test(name) ? icon.parentElement.querySelector(".metronome-bpm")?.textContent.trim() ?? "" : ""); })()`);
  const has = (expression: string) => evaluate<boolean>(`!!(${expression})`);
  const sheetCount = () => evaluate<number>(`document.querySelectorAll(".metronome-sheet[role=dialog]").length`);
  /** How many Settings panels are open, and whether the one open has focus in its Metronome group. */
  const panelCount = () => evaluate<number>(`document.querySelectorAll("dialog.settings-panel").length`);
  const atMetronome = () => evaluate<boolean>(`!!${SETTINGS_AT_METRONOME}`);
  /**
   * A touch tap at the middle of the element `expression` finds, scrolled into view first. A finger aims where the
   * control comes to rest, so the point is read once the element and its ancestors finish any running entrance (the
   * Settings panel slides in over 220 ms); a point read mid-slide lands beside the control.
   */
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
    assert.ok(at, `${what} to tap at ${await evaluate<string>("location.hash")}`);
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await sleep(40);
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(250);
  };
  const closeSheet = async () => {
    await touch(`${METRONOME_SHEET}?.querySelector("[aria-label=Close]")`, "the sheet's Close");
    await until(`!${METRONOME_SHEET}`, "the Metronome sheet to close");
  };
  const closePanel = async () => {
    await touch(`document.querySelector("dialog.settings-panel [aria-label=Close]")`, "Settings' Close");
    await until(`!document.querySelector("dialog.settings-panel") && !!document.querySelector(${js(METRONOME_ICON)})`, "Settings to close over the song");
  };
  const switchFor = (name: string) =>
    `[...(document.querySelector(".settings")?.querySelectorAll("[role=switch]") ?? [])].find((el) => document.getElementById(el.getAttribute("aria-labelledby"))?.textContent.trim() === ${js(name)})`;
  const switchOn = (name: string) => evaluate<string>(`String(${switchFor(name)}?.getAttribute("aria-checked"))`);
  const storedRaw = () => evaluate<string | null>(`localStorage.getItem(${js(PREFS_KEY)})`);
  const stored = async () => JSON.parse((await storedRaw()) ?? "null") as Record<string, unknown> | null;
  /** Over `ms`, the clicks the page started and how the beat dot in `scope` behaved, sampled every frame. */
  const watch = async (ms: number, scope = "article.sheet") => {
    const before = await evaluate<number>("window.__clicks");
    const seen = await evaluate<{ flashes: number; frames: number; present: number }>(`new Promise((done) => {
      let flashes = 0, frames = 0, present = 0, last = "none";
      const end = performance.now() + ${ms};
      const tick = () => {
        const dot = document.querySelector(${js(`${scope} .beat-dot`)});
        const state = dot ? dot.dataset.beat : "none";
        frames += 1;
        if (dot) present += 1;
        if (state === "on" && last !== "on") flashes += 1;
        last = state;
        if (performance.now() < end) requestAnimationFrame(tick);
        else done({ flashes, frames, present });
      };
      tick();
    })`);
    return { clicks: (await evaluate<number>("window.__clicks")) - before, ...seen };
  };
  /**
   * Over `ms`, every frame's read of the metronome icon `selector` and the card's beat dot: when each pulse of the icon
   * began and how long it stayed lit, how many times the dot flashed, and the sizes the icon was drawn at. `fromDark`
   * starts the clock on a dark frame, so a pulse already lit is not timed from its middle.
   */
  const pulses = async (ms: number, selector = METRONOME_ICON, fromDark = false) => {
    const before = await evaluate<number>("window.__clicks");
    const seen = await evaluate<{ starts: number[]; lit: number[]; dots: number; sizes: string[]; cut: boolean }>(`new Promise((done) => {
      const starts = [], lit = [], sizes = new Set();
      let dots = 0, dot = "off", icon = "off", first = performance.now(), waits = ${fromDark};
      const tick = () => {
        const now = performance.now(), el = document.querySelector(${js(selector)});
        if (waits && el?.dataset.beat === "on" && now - first < 1000) return requestAnimationFrame(tick);
        if (waits) [waits, first] = [false, now];
        const nextIcon = el?.dataset.beat ?? "off", nextDot = document.querySelector("article.sheet .beat-dot")?.dataset.beat ?? "off";
        const r = el?.getBoundingClientRect();
        sizes.add(r ? [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10).join(" ") : "gone");
        if (nextIcon === "on" && icon !== "on") starts.push(now);
        if (nextIcon !== "on" && icon === "on") lit.push(now - starts.at(-1));
        if (nextDot === "on" && dot !== "on") dots += 1;
        icon = nextIcon;
        dot = nextDot;
        if (now - first < ${ms}) requestAnimationFrame(tick);
        else done({ starts, lit, dots, sizes: [...sizes], cut: icon === "on" });
      };
      requestAnimationFrame(tick);
    })`);
    return { clicks: (await evaluate<number>("window.__clicks")) - before, ...seen };
  };
  /**
   * Waits for the icon to light and keeps the page on that frame while `look` reads or photographs it: the page's own
   * frame callbacks wait in a queue and run again after. A lit frame lasts 100 ms, too short to catch from out here.
   */
  const onLitFrame = async <T>(look: () => Promise<T>, selector = METRONOME_ICON) => {
    const lit = await evaluate<boolean>(`new Promise((done) => {
      const real = window.requestAnimationFrame.bind(window), queue = [], end = performance.now() + 4000;
      let dark = false;
      const wait = () => {
        const on = document.querySelector(${js(selector)})?.dataset.beat === "on";
        dark ||= !on;
        if (dark && on) {
          window.requestAnimationFrame = (run) => queue.push(run);
          window.__thaw = () => { window.requestAnimationFrame = real; queue.splice(0).forEach((run) => real(run)); };
          return setTimeout(() => done(document.querySelector(${js(selector)})?.dataset.beat === "on"), 40);
        }
        if (performance.now() > end) done(false);
        else real(wait);
      };
      real(wait);
    })`);
    try {
      assert.ok(lit, "the icon lights on a beat");
      return await look();
    } finally {
      await evaluate("(window.__thaw?.(), window.__thaw = undefined, 0)");
    }
  };
  const width = (pixels: number) => site.send("Emulation.setDeviceMetricsOverride", { width: pixels, height: 740, deviceScaleFactor: 2, mobile: true });
  /** Checks the icon reads `state`, by `data-state`, the name's literal and `aria-pressed`. */
  const reads = async (read: string, state: State, what: string) => {
    assert.equal(read, state, `${what}: data-state reads ${js(read)}, not ${state} (${await label()}; Settings panels open: ${await panelCount()})`);
    assert.ok((await label()).startsWith(NAMES[state]), `${what}: the name ${js(await label())} starts ${js(NAMES[state])}`);
    const pressed = await evaluate<string | null>(`document.querySelector(${js(METRONOME_ICON)})?.getAttribute("aria-pressed") ?? null`);
    assert.equal(pressed, String(state !== "off"), `${what}: aria-pressed reads ${js(pressed)} at ${state}`);
  };
  /**
   * Reaches `state` the player's way (`setMetronome`: from off one icon tap, at the last mode, then pill taps only if
   * that is not `state`), then checks it reads `state`.
   */
  const stepTo = async (state: State, what: string) => {
    await setMetronome(site, state);
    await reads(await iconState(site), state, what);
  };
  /** One tap on the icon itself, then checks it reads `state`. */
  const iconTo = async (state: State, what: string) => reads(await tapIcon(site), state, what);
  return { site, evaluate, until, seedLibrary, fresh, go, toSong, toSettings, label, text, has, sheetCount, panelCount, atMetronome, touch, closeSheet, closePanel, switchFor, switchOn, storedRaw, stored, watch, pulses, onLitFrame, width, stepTo, iconTo, reads };
}
type Phone = ReturnType<typeof phoneOn>;

/** Linux CI's Chrome allows motion and laptop Edge reports reduced motion; every case runs with motion, as on CI. */
const MOTION = { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] };

const site = await openSite(root, "check-metronome-icon", undefined, flags);
// signin-wall setup flip: no Worker here says accounts are not required, so a fresh profile starts as a phone whose server said "0".
await site.send("Page.enable");
await site.send("Page.addScriptToEvaluateOnNewDocument", { source: 'try { if (localStorage.getItem("leadSheetsAccountRequired") === null) localStorage.setItem("leadSheetsAccountRequired", "0"); } catch {}' });
sites.push(site);
try {
  await site.send("Page.enable");
  await site.send("Emulation.setEmulatedMedia", MOTION);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SETUP });
  const phone: Phone = phoneOn(site);
  await phone.width(360);
  await phone.seedLibrary();

  await check("M1 the word is gone: off, the control row's metronome button is an icon with no text, no control row says Metronome, and its name starts Metronome: off", async () => {
    await phone.fresh();
    const icon = await phone.evaluate<{ text: string; svg: boolean; rows: string }>(`(() => { const el = document.querySelector(${js(METRONOME_ICON)}); return { text: el.textContent.trim(), svg: !!el.querySelector("svg"), rows: document.querySelector(".controls").textContent }; })()`);
    assert.equal(icon.text, "", `the button holds no text (${js(icon.text)})`);
    assert.ok(icon.svg, "the button holds an svg icon");
    assert.ok(!/Metronome/.test(icon.rows), `the control rows never say Metronome (${js(icon.rows)})`);
    assert.ok((await phone.label()).startsWith(NAMES.off), `the name ${js(await phone.label())} starts ${js(NAMES.off)}`);
    assert.equal(await iconState(site), "off", "data-state reads off");
  });

  // COS-112 (card 2) replaces the old M2, "four taps, in order: from off, four real taps give sound only, beat dot only,
  // sound and beat dot, off": the icon no longer steps the four.
  await check("M2 one tap on, one tap off: from off a tap gives the Settings pair, the next tap gives off", async () => {
    for (const [pair, prefs, on] of PAIR_PREFS) {
      await phone.fresh(`#/song/${TEMPO_SONG}`, prefs);
      const before = await phone.storedRaw();
      assert.equal(await iconState(site), "off", `${pair}: the song opens at off`);
      await phone.iconTo(on, `${pair}: one tap from off`);
      await phone.until(`!!document.querySelector(${js(METRONOME_PILL)})`, `${pair}: the beat pill while it runs`);
      assert.ok((await phone.label(METRONOME_PILL)).startsWith(NAMES[on]), `${pair}: the beat pill's name starts ${js(NAMES[on])} (${js(await phone.label(METRONOME_PILL))})`);
      await phone.iconTo("off", `${pair}: the next tap`);
      assert.ok(!(await phone.has(`document.querySelector(${js(METRONOME_PILL)})`)), `${pair}: at off the beat pill is gone`);
      await phone.iconTo(on, `${pair}: a third tap starts at the pair again`);
      assert.equal(await phone.storedRaw(), before, `${pair}: the taps stored nothing`);
      assert.equal(await phone.sheetCount(), 0, `${pair}: the taps open no sheet`);
      assert.equal(await phone.panelCount(), 0, `${pair}: the taps open no Settings`);
    }
    await phone.fresh(`#/song/${TEMPO_SONG}`, null);
    await phone.toSettings();
    assert.equal(await phone.switchOn("Start with each song"), "false", "Start with each song stays off by default (card 6d)");
  });

  await check("M3 each state is real: sound only clicks with no beat dot, beat dot only flashes with no click, both does both, off has no click, no dot and a stopped clock", async () => {
    await phone.fresh();
    await phone.stepTo("sound", "tap 1");
    await sleep(300);
    const sound = await phone.watch(2000);
    assert.ok(sound.clicks >= 2 && sound.present === 0, `sound only: clicks and no .beat-dot (${js(sound)})`);
    await phone.stepTo("dot", "tap 2");
    await sleep(300);
    const dot = await phone.watch(2000);
    assert.ok(dot.clicks === 0 && dot.flashes >= 2, `beat dot only: the dot flashes and no click sounds (${js(dot)})`);
    await phone.stepTo("both", "tap 3");
    await sleep(300);
    const both = await phone.watch(2000);
    assert.ok(both.clicks >= 2 && both.flashes >= 2, `sound and beat dot: both (${js(both)})`);
    await phone.stepTo("off", "tap 4");
    const off = await phone.watch((2 * 60_000) / TEMPO + 100);
    assert.ok(off.clicks === 0 && off.present === 0, `off: no click and no dot in two beat lengths (${js(off)})`);
    assert.ok(!(await phone.has(`document.querySelector("article.sheet .beat-pill")`)), "off: the clock is stopped, so the card has no beat pill");
    assert.ok(!/bpm/.test(await phone.text()), `off: the icon shows no bpm (${js(await phone.text())})`);
  });

  await check("M4 four looks: the icon's drawn shape differs between every pair of states, and it reaches 3:1 against its button in the stage, day and contrast themes", async () => {
    await phone.fresh();
    const shapes: Partial<Record<State, string>> = {};
    const shape = () =>
      phone.evaluate<string>(`[...(document.querySelector(${js(METRONOME_ICON)})?.querySelectorAll("svg :is(path, circle, line, rect, polyline, polygon, ellipse)") ?? [])].map((el) => el.tagName + ":" + ["d", "cx", "cy", "r", "x1", "y1", "x2", "y2", "x", "y", "width", "height", "points", "rx", "ry"].map((a) => el.getAttribute(a) ?? "").join(",")).join("|")`);
    const contrast = () =>
      phone.evaluate<number>(`(() => {
        const parse = (c) => { const n = (c.match(/[\\d.]+/g) || []).map(Number); return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]; };
        const button = document.querySelector(${js(METRONOME_ICON)});
        const layers = [];
        for (let el = button; el; el = el.parentElement) { const c = parse(getComputedStyle(el).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; }
        let bg = [255, 255, 255];
        for (const c of layers.reverse()) bg = bg.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
        const mark = button.querySelector("svg :is(path, circle, line, rect, polyline, polygon, ellipse)");
        const style = getComputedStyle(mark);
        const ink = parse(style.stroke && style.stroke !== "none" ? style.stroke : style.fill);
        const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const fg = ink.slice(0, 3).map((v, i) => v * ink[3] + bg[i] * (1 - ink[3]));
        const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
        return (hi + 0.05) / (lo + 0.05);
      })()`);
    /** The computed colours contrast() reads: the background of the button and every element above it, and the mark's stroke and fill. */
    const colours = () =>
      phone.evaluate<string>(`(() => {
        const button = document.querySelector(${js(METRONOME_ICON)});
        const backgrounds = [];
        for (let el = button; el; el = el.parentElement) backgrounds.push(getComputedStyle(el).backgroundColor);
        const style = getComputedStyle(button.querySelector("svg :is(path, circle, line, rect, polyline, polygon, ellipse)"));
        return "background " + backgrounds.join(" > ") + "; mark stroke " + style.stroke + " fill " + style.fill;
      })()`);
    /**
     * A theme switch starts the button's 150 ms background-color transition (src/song-controls.css .metronome-pill), so
     * a read soon after it can see the old theme's background (CI, Dec 1 to Dec 10: "off in day ... 1.09:1"). Waits
     * until the background and the mark's colour read the same on two reads 50 ms apart, at most 2 s, then measures.
     */
    const settled = async (what: string) => {
      const end = Date.now() + 2000;
      let last = await colours();
      for (;;) {
        await sleep(50);
        const next = await colours();
        if (next === last) return;
        if (Date.now() >= end) throw new Error(`${what}: the button's colours still change after 2 s, read ${js(last)} then ${js(next)}`);
        last = next;
      }
    };
    for (const [index, state] of (["off", "sound", "dot", "both"] as State[]).entries()) {
      if (index > 0) await phone.stepTo(state, `tap ${index}`);
      shapes[state] = await shape();
      assert.ok(shapes[state], `${state}: the icon draws a shape`);
      for (const theme of ["stage", "day", "contrast"]) {
        await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settled(`${state} in ${theme}`);
        const ratio = await contrast();
        assert.ok(ratio >= 3, `${state} in ${theme}: the icon reaches ${ratio.toFixed(2)}:1 against its button, under 3`);
      }
    }
    for (const a of STATES) for (const b of STATES) if (a < b) assert.notEqual(shapes[a], shapes[b], `${a} and ${b} draw the same shape`);
  });

  // metronome-toggle (Dec 10) re-pins M5's stored-bytes asserts: the pill's taps now save their mode as Settings' pair.
  /** The colours the icon is drawn in now, over whatever is behind it. */
  const iconColours = async () => {
    const read = await phone.evaluate<{ layers: string[]; ink: string }>(`(() => {
      const icon = document.querySelector(${js(METRONOME_ICON)}), layers = [];
      for (let el = icon; el; el = el.parentElement) layers.push(getComputedStyle(el).backgroundColor);
      return { layers, ink: getComputedStyle(icon.querySelector("svg path")).stroke };
    })()`);
    const over = read.layers.map((each) => parseColor(each)!);
    const solid = over.findIndex((each) => each[3] === 1);
    assert.ok(solid >= 0, `a solid colour behind the icon (${js(read.layers)})`);
    const fill = over.slice(0, solid).reverse().reduce<Rgb>((under, [r, g, b, a]) => [r, g, b].map((c, i) => c * a + under[i] * (1 - a)) as Rgb, over[solid].slice(0, 3) as Rgb);
    return { fill, ink: parseColor(read.ink)!.slice(0, 3) as Rgb };
  };
  await check("B1 the icon pulses on the beat: with the click and Beat dot on, 8 beats give 8 pulses of about 100 ms, in step with the card's dot, and the icon never moves or changes size, at 360, 390 and 1024 px", async () => {
    try {
      for (const pixels of [360, 390, 1024]) {
        await phone.width(pixels);
        await phone.fresh(`#/song/${TEMPO_SONG}`, BOTH_PREFS);
        assert.equal(await phone.evaluate<number>(`document.querySelectorAll('${METRONOME_ICON}[data-beat="on"]').length`), 0, `${pixels} px: not lit before the metronome runs`);
        await phone.iconTo("both", `${pixels} px: the icon on`);
        await phone.until(`document.querySelector("article.sheet .beat-dot")?.dataset.beat === "on"`, `${pixels} px: the first beat`);
        const seen = await phone.pulses(8 * (60_000 / TEMPO), METRONOME_ICON, true);
        onTheBeat(seen, 8, TEMPO, `${pixels} px`);
        assert.ok(Math.abs(seen.dots - seen.starts.length) <= 1, `${pixels} px: ${seen.starts.length} pulses beside ${seen.dots} flashes of the dot`);
        assert.ok(seen.clicks >= 7, `${pixels} px: the click still sounds (${seen.clicks})`);
        assert.equal(seen.sizes.length, 1, `${pixels} px: the icon stays put while it pulses (${js(seen.sizes)})`);
      }
    } finally {
      await phone.width(390);
    }
  });

  await check("B2 Beat dot off, sound on: the click sounds and the icon never pulses, and the pill's step to sound and beat dot starts the pulse", async () => {
    await phone.fresh();
    await phone.iconTo("sound", "the icon on");
    const silent = await phone.pulses(3000);
    assert.ok(silent.clicks >= 3, `the click sounds (${silent.clicks})`);
    assert.deepEqual(silent.starts, [], "pulses with Beat dot off");
    assert.ok(await setMetronome(site, "both"), "the pill steps to sound and beat dot");
    const lit = await phone.pulses(3000);
    assert.ok(lit.starts.length >= 4, `with Beat dot on the icon pulses (${lit.starts.length})`);
  });

  await check("B3 metronome off: the icon never pulses, and turned off in the middle of a pulse it goes dark at once and stays dark", async () => {
    await phone.fresh(`#/song/${TEMPO_SONG}`, BOTH_PREFS);
    assert.deepEqual((await phone.pulses(2000)).starts, [], "pulses before the metronome runs");
    await phone.iconTo("both", "the icon on");
    const dark = await phone.evaluate<{ lit: boolean; after: string }>(`new Promise((done) => {
      const icon = document.querySelector(${js(METRONOME_ICON)}), end = performance.now() + 4000;
      const wait = () => {
        if (icon.dataset.beat === "on") {
          icon.click();
          return requestAnimationFrame(() => requestAnimationFrame(() => done({ lit: true, after: icon.dataset.beat ?? "off" })));
        }
        if (performance.now() > end) done({ lit: false, after: "off" });
        else requestAnimationFrame(wait);
      };
      wait();
    })`);
    assert.deepEqual(dark, { lit: true, after: "off" }, "two frames after a tap in the middle of a pulse");
    await phone.reads(await iconState(site), "off", "the icon after that tap");
    assert.deepEqual((await phone.pulses(2000)).starts, [], "pulses after the metronome is off");
  });

  await check("B5 a pulse can be seen: in all five themes the lit icon and the unlit icon differ by 3 to 1, and the metronome drawn on it stays 3 to 1 against the lit icon", async () => {
    await phone.fresh(`#/song/${TEMPO_SONG}`, BOTH_PREFS);
    await phone.iconTo("both", "the icon on");
    const weak: string[] = [];
    try {
      for (const theme of ["stage", "day", "cb-rg", "cb-by", "contrast"]) {
        await phone.evaluate(`(document.documentElement.dataset.theme = ${js(theme)}, 0)`);
        await settle(phone.evaluate, METRONOME_ICON);
        const lit = await phone.onLitFrame(iconColours);
        // Read as soon as the pulse ends, so the next beat is still most of a beat away.
        await phone.until(`document.querySelector(${js(METRONOME_ICON)}).dataset.beat !== "on"`, `${theme}: the pulse to end`);
        const unlit = await iconColours();
        const pulse = contrastRatio(lit.fill, unlit.fill), drawn = contrastRatio(lit.ink, lit.fill);
        if (pulse < 3) weak.push(`${theme}: lit against unlit ${pulse.toFixed(2)}`);
        if (drawn < 3) weak.push(`${theme}: the metronome on the lit icon ${drawn.toFixed(2)}`);
      }
    } finally {
      await phone.evaluate("(document.documentElement.removeAttribute('data-theme'), 0)");
    }
    assert.deepEqual(weak, [], `under 3 to 1: ${weak.join("; ")}`);
  });

  // PR #379, check:beat-red reads the lamp at any moment, so a lamp that changes colour for the pulse failed it only when the read met one.
  await check("B6 the lamp keeps its colour through a pulse: in all five themes the lit icon's lamp is the unlit one's, red in the light and dark themes, and its ring stands 3 to 1 off the lamp and the lit icon", async () => {
    await phone.fresh(`#/song/${TEMPO_SONG}`, BOTH_PREFS);
    await phone.iconTo("both", "the icon on");
    const lamp = () => phone.evaluate<{ fill: string; ring: string }>(`(() => { const { fill, stroke } = getComputedStyle(document.querySelector(${js(`${METRONOME_ICON} .metronome-lamp`)})); return { fill, ring: stroke }; })()`);
    const wrong: string[] = [];
    try {
      for (const theme of ["stage", "day", "cb-rg", "cb-by", "contrast"]) {
        await phone.evaluate(`(document.documentElement.dataset.theme = ${js(theme)}, 0)`);
        await settle(phone.evaluate, METRONOME_ICON);
        const [lit, icon] = await phone.onLitFrame(async () => [await lamp(), await iconColours()] as const);
        await phone.until(`document.querySelector(${js(METRONOME_ICON)}).dataset.beat !== "on"`, `${theme}: the pulse to end`);
        const unlit = await lamp();
        if (lit.fill !== unlit.fill) wrong.push(`${theme}: the lamp is ${lit.fill} lit and ${unlit.fill} unlit`);
        const [r, g, b] = parseColor(lit.fill)!;
        if ((theme === "stage" || theme === "day") && !(r >= 180 && g <= 80 && b <= 100)) wrong.push(`${theme}: the lit lamp is not red (${lit.fill})`);
        const ring = parseColor(lit.ring)?.slice(0, 3) as Rgb | undefined;
        if (!ring) wrong.push(`${theme}: no ring round the lit lamp`);
        else if (contrastRatio(ring, [r, g, b]) < 3 || contrastRatio(ring, icon.fill) < 3) wrong.push(`${theme}: the ring is ${contrastRatio(ring, [r, g, b]).toFixed(2)} off the lamp and ${contrastRatio(ring, icon.fill).toFixed(2)} off the lit icon`);
      }
    } finally {
      await phone.evaluate("(document.documentElement.removeAttribute('data-theme'), 0)");
    }
    assert.deepEqual(wrong, [], wrong.join("; "));
  });

  if (SHOTS) {
    for (const pixels of [360, 390, 768, 1024, 1280]) {
      await phone.width(pixels);
      await phone.fresh(`#/song/${TEMPO_SONG}`, BOTH_PREFS);
      await phone.iconTo("both", "the icon on for a screenshot");
      for (const [theme, name] of [["day", "light"], ["stage", "dark"]]) {
        await phone.evaluate(`(document.documentElement.dataset.theme = ${js(theme)}, 0)`);
        await settle(phone.evaluate, METRONOME_ICON);
        await phone.onLitFrame(() => shot(site, `pulse-lit-${pixels}-${name}`));
      }
    }
    await phone.width(390);
  }

  await check("M5 for this sheet only: the icon's on and off are never stored, the pill's mode is saved as Settings' pair, and another song, or this one again, opens at off", async () => {
    await phone.fresh(`#/song/${TEMPO_SONG}`, SEEDED_PREFS);
    await phone.stepTo("sound", "tap 1, the icon on");
    assert.equal(await phone.storedRaw(), SEEDED_PREFS, `the icon's on leaves the bytes under ${PREFS_KEY} as they were`);
    let last: State = "sound";
    for (const [index, state] of (["dot", "both", "off", "sound", "dot"] as State[]).entries()) {
      await phone.stepTo(state, `step ${index + 2}`);
      if (state !== "off") last = state;
      const saved = await phone.stored();
      assert.deepEqual({ sound: saved?.sound, indicator: saved?.indicator }, PAIRS[last], `step ${index + 2}: the stored pair is the pill's last mode, ${last}`);
    }
    await phone.toSong(NO_TEMPO_SONG);
    assert.equal(await iconState(site), "off", "another song opens at off");
    await phone.toSong(TEMPO_SONG);
    assert.equal(await iconState(site), "dot", "this song, opened again, stays on at the last mode");
    await phone.toSettings();
    assert.equal(await phone.switchOn("Metronome sound"), "false", "Settings shows Metronome sound off, the pill's last mode");
    assert.equal(await phone.switchOn("Beat dot"), "true", "Settings shows Beat dot on, the pill's last mode");
  });

  await check("M6 a long press: 600 ms still opens Settings at its Metronome group and keeps the state, 600 ms moving 20 px opens and changes nothing, a 100 ms tap opens nothing", async () => {
    await phone.fresh();
    await phone.stepTo("sound", "tap 1");
    await holdIcon(site);
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "Settings at its Metronome group after a hold");
    assert.equal(await phone.sheetCount(), 0, "the hold opens no sheet on the song");
    assert.equal(await iconState(site), "sound", "the hold left the state at sound only");
    await phone.closePanel();
    assert.equal(await iconState(site), "sound", "closing Settings keeps the state");
    await holdIcon(site, { moveBy: 20 });
    await sleep(400);
    assert.equal(await phone.panelCount(), 0, "a hold that moves 20 px opens no Settings");
    assert.equal(await iconState(site), "sound", "a hold that moves 20 px changes nothing");
    // COS-112: a tap on the icon is on or off, so the 100 ms press that stepped sound only to beat dot only now turns it off.
    await holdIcon(site, { ms: 100 });
    await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === "off"`, "a 100 ms press to turn sound only off");
    await sleep(400);
    assert.equal(await phone.panelCount(), 0, "a 100 ms press opens no Settings");
    assert.equal(await iconState(site), "off", "a 100 ms press is a tap");
    await holdIcon(site, { ms: 100 });
    await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === "sound"`, "a second 100 ms press to turn it on at Settings' pair");
    await sleep(400);
    assert.equal(await phone.panelCount(), 0, "the second 100 ms press opens no Settings");
    assert.equal(await iconState(site), "sound", "the second 100 ms press is a tap too");
  });

  // COS-112 (card 2) replaces the old M7, "Enter and Space step the focused icon": a key on the icon is on or off now.
  await check("M7 keys, and Android's menu: Enter and Space turn the focused icon on at Settings' pair and off (Enter on, Space off, Space on, Enter off, Enter on), the menu key's contextmenu opens Settings at its Metronome group, and a long press that also fires contextmenu opens one panel one Close closes", async () => {
    await phone.fresh();
    /** Presses a key on the focused icon and waits until the state reads `next`. */
    const key = async (keyName: string, code: string, keyCode: number, text: string, next: State, what: string) => {
      await phone.evaluate(`document.querySelector(${js(METRONOME_ICON)}).focus()`);
      await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: keyName, code, windowsVirtualKeyCode: keyCode, text });
      await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: keyName, code, windowsVirtualKeyCode: keyCode });
      await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === ${js(next)}`, what);
      await sleep(150);
      assert.equal(await iconState(site), next, `${what}: one key press is one change`);
    };
    const enter = (next: State, what: string) => key("Enter", "Enter", 13, "\r", next, what);
    const space = (next: State, what: string) => key(" ", "Space", 32, " ", next, what);
    await enter("sound", "Enter to turn off on at Settings' pair, sound only");
    await space("off", "Space to turn sound only off");
    await space("sound", "Space to turn it on again at the pair");
    await enter("off", "Enter to turn it off");
    await enter("sound", "Enter to turn it on once more");
    const prevented = await phone.evaluate<boolean>(`!document.querySelector(${js(METRONOME_ICON)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    assert.ok(prevented, "the menu key's contextmenu is taken, so the browser's own menu does not open");
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "the menu key to open Settings at its Metronome group");
    assert.equal(await iconState(site), "sound", "the menu key does not step the state");
    await phone.closePanel();
    await holdIcon(site, {
      during: async () => {
        await sleep(250);
        await phone.evaluate(`document.querySelector(${js(METRONOME_ICON)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
      },
    });
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "a long press that fires contextmenu too to open Settings");
    await sleep(400);
    assert.equal(await phone.panelCount(), 1, `a long press that fires contextmenu too opens one panel (${await phone.panelCount()})`);
    assert.ok(await phone.atMetronome(), "at its Metronome group");
    assert.equal(await iconState(site), "sound", "and does not step the state");
    await phone.closePanel();
    assert.equal(await phone.panelCount(), 0, "one Close closes it");
    assert.equal(await phone.evaluate<string>("location.hash"), `#/song/${TEMPO_SONG}`, "and puts the song back in the address");
  });

  await check("M8 one home: the sheet repeats none of Metronome sound, Beat dot and Dot sync, which Settings holds as two switches and one radiogroup over the same syncMode and indicator the sheet's nudge reads", async () => {
    await phone.fresh(`#/song/${TEMPO_SONG}`, null);
    await openMetronomeSheet(site);
    const inSheet = await phone.evaluate<{ switches: number; radios: number; pad: boolean; words: string[] }>(`(() => {
      const sheet = ${METRONOME_SHEET};
      return { switches: sheet.querySelectorAll("[role=switch]").length, radios: sheet.querySelectorAll("[role=radiogroup], [role=group][aria-label='Sound'], [role=group][aria-label='Dot']").length, pad: !!sheet.querySelector(".metro-pad"), words: [...sheet.querySelectorAll("button")].map((b) => b.textContent.trim()).filter((t) => t === "On" || t === "Off") };
    })()`);
    assert.deepEqual(inSheet, { switches: 0, radios: 0, pad: false, words: [] }, `the sheet holds no Sound, Beat dot or Dot sync row and no On/Off pad (${js(inSheet)})`);
    assert.ok(await phone.has(`${METRONOME_SHEET}.querySelector("input[aria-label='Metronome speed in bpm']")`), "the sheet keeps the speed field");
    assert.ok(!(await phone.has(`${METRONOME_SHEET}.querySelector("[aria-label='Dot earlier']")`)), "with Dot sync on Auto and no slow speaker the nudge is not shown");
    await phone.closeSheet();
    await phone.toSettings();
    const rows = await phone.evaluate<{ switches: string[]; radiogroups: string[] }>(`(() => {
      const panel = document.querySelector(".settings");
      const named = (el) => (el.getAttribute("aria-label") ?? document.getElementById(el.getAttribute("aria-labelledby"))?.textContent ?? "").trim();
      return { switches: [...panel.querySelectorAll("[role=switch]")].map(named), radiogroups: [...panel.querySelectorAll("[role=radiogroup]")].map(named) };
    })()`);
    assert.ok(rows.switches.includes("Metronome sound") && rows.switches.includes("Beat dot"), `Settings has the Metronome sound and Beat dot switches (${js(rows.switches)})`);
    assert.ok(rows.radiogroups.includes("Dot sync"), `Settings has the Dot sync radiogroup (${js(rows.radiogroups)})`);
    await phone.touch(`[...document.querySelectorAll(".settings [role=radiogroup]")].find((g) => (g.getAttribute("aria-label") ?? document.getElementById(g.getAttribute("aria-labelledby"))?.textContent ?? "").trim() === "Dot sync")?.querySelector("[role=radio]:nth-of-type(2)")`, "Dot sync On");
    assert.equal((await phone.stored())?.syncMode, "on", "Dot sync On in Settings wrote syncMode");
    await phone.toSong();
    await openMetronomeSheet(site);
    assert.ok(await phone.has(`${METRONOME_SHEET}.querySelector("[aria-label='Dot earlier']")`), "the sheet's nudge reads Settings' Dot sync On");
    const names = await phone.evaluate<{ title: string; words: string }>(`({ title: ${METRONOME_SHEET}.querySelector("h2").textContent.trim(), words: ${METRONOME_SHEET}.innerText })`);
    assert.ok(names.title !== "Metronome" && !/dot sync|metronome sound|beat dot/i.test(names.words), `the sheet takes no name of Settings' Metronome group or its rows (${js(names)})`);
    await phone.closeSheet();
    await phone.toSettings();
    await phone.touch(phone.switchFor("Beat dot"), "the Beat dot switch");
    assert.equal((await phone.stored())?.indicator, false, "Beat dot off in Settings wrote indicator");
    await phone.toSong();
    await openMetronomeSheet(site);
    assert.ok(!(await phone.has(`${METRONOME_SHEET}.querySelector("[aria-label='Dot earlier']")`)), "the sheet's nudge goes with Settings' Beat dot off");
    await phone.closeSheet();
  });

  await check("M9 a default changed while running: Beat dot off in Settings at sound and beat dot takes the dot now and stores indicator false; Metronome sound off while stopped leaves the icon off and stores sound false", async () => {
    // COS-112: from off the icon starts at Settings' pair, so the app's own pair (nothing stored) reaches sound and beat dot in one tap.
    await phone.fresh(`#/song/${TEMPO_SONG}`, null);
    await phone.stepTo("both", "tap 1, at the app's own sound and beat dot pair");
    await phone.toSettings();
    await phone.touch(phone.switchFor("Beat dot"), "the Beat dot switch");
    assert.equal(await iconState(site), "sound", "the running sheet follows at once: sound only");
    assert.ok(!(await phone.has(`document.querySelector("article.sheet .beat-dot")`)), "the dot is gone at once");
    await phone.toSong();
    assert.ok((await phone.label()).startsWith(NAMES.sound), `the icon reads sound only (${await phone.label()})`);
    assert.equal((await phone.stored())?.indicator, false, "indicator is stored false");
    const heard = await phone.watch(1500);
    assert.ok(heard.clicks >= 1 && heard.present === 0, `the click goes on with no dot (${js(heard)})`);
    await phone.stepTo("dot", "tap 4");
    await phone.stepTo("both", "tap 5");
    await phone.stepTo("off", "tap 6");
    await phone.toSettings();
    await phone.touch(phone.switchFor("Metronome sound"), "the Metronome sound switch");
    await phone.toSong();
    assert.equal(await iconState(site), "off", "stopped, a default change leaves the icon off");
    assert.equal((await phone.stored())?.sound, false, "sound is stored false");
    const quiet = await phone.watch(1000);
    assert.ok(quiet.clicks === 0 && quiet.present === 0, `nothing starts (${js(quiet)})`);
  });

  await check("M10 no tempo: a tap opens the sheet with focus in the speed field, the state stays off and nothing sounds; type 100, close, tap: sound only at 100", async () => {
    await phone.fresh(`#/song/${NO_TEMPO_SONG}`);
    await tapIcon(site);
    await phone.until(`!!${METRONOME_SHEET}`, "the Metronome sheet after a tap on a song with no tempo");
    await sleep(200);
    assert.equal(await phone.evaluate<string>(`document.activeElement?.getAttribute("aria-label") ?? ""`), "Metronome speed in bpm", "focus is in the speed field");
    assert.equal(await iconState(site), "off", "the state stays off");
    const quiet = await phone.watch(1000);
    assert.equal(quiet.clicks, 0, "nothing sounds");
    await site.send("Input.insertText", { text: "100" });
    await phone.closeSheet();
    await phone.stepTo("sound", "the tap after a speed is set");
    assert.equal(await phone.text(), "100 bpm", "the icon shows 100 bpm");
    assert.ok((await phone.label()).includes("100 bpm"), `the name says 100 bpm (${await phone.label()})`);
    const heard = await phone.watch(1500);
    assert.ok(heard.clicks >= 1, `it clicks (${js(heard)})`);
  });

  // metronome-toggle fix pass 2 (Dec 10, CoS note on Terry t730u) re-pins one clause of M11, once "leave the song's
  // stored draft and every stored byte alone": the DECIDED line has each pill tap save the Sound and Beat dot pair, so
  // the song's draft and every other stored key stay byte for byte and the prefs change just in Sound and Beat dot, as
  // M11b pins. The rest of M11's text is the base's, word for word.
  await check("M11 never an edit: four taps show no Save or Revert, the song's draft and every other stored key stay byte for byte, metronome prefs change just in Sound and Beat dot (as M11b pins), and leaving asks nothing; a speed change is held for the leave-time question, not a header Save", async () => {
    await phone.fresh();
    const snapshot = () => phone.evaluate<Record<string, string>>(`Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)]))`);
    const others = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== PREFS_KEY));
    const headerHas = (word: string) => phone.has(`[...document.querySelectorAll(".shell-header button")].find((b) => b.textContent.trim() === ${js(word)} && b.getClientRects().length)`);
    const before = await snapshot();
    assert.equal(before[PREFS_KEY], SEEDED_PREFS, "the walk starts from the seeded prefs bytes");
    for (const [index, state] of (["sound", "dot", "both", "off"] as State[]).entries()) {
      await phone.stepTo(state, `tap ${index + 1}`);
      assert.ok(!(await headerHas("Save")) && !(await headerHas("Revert")), `tap ${index + 1}: no Save and no Revert`);
    }
    const walked = await snapshot();
    assert.deepEqual(others(walked), others(before), "no other stored byte changed, the song's draft included");
    assert.equal(walked[PREFS_KEY], SEEDED_PREFS.replace('"indicator":false', '"indicator":true'), "the prefs' bytes change just in Sound and Beat dot: the pill's last mode, sound and beat dot");
    await phone.go("#/songs", `location.hash === "#/songs" && !document.querySelector("article.sheet")`, "the song list");
    assert.ok(!(await phone.has(`document.querySelector("[role=dialog], [role=alertdialog]")`)), "leaving the song asks nothing");
    await phone.toSong();
    await openMetronomeSheet(site);
    await phone.touch(`${METRONOME_SHEET}.querySelector("[aria-label='Faster metronome']")`, "Faster metronome");
    await phone.closeSheet();
    assert.ok(!(await headerHas("Save")), "a speed change shows no Save in the header (save-on-exit asks on leaving instead)");
    assert.notDeepEqual(others(await snapshot()), others(before), "a speed change is held in the song's draft, so leaving can ask about it");
  });

  await check("M11b the pill saves only its pair: the same four taps show no Save or Revert, leave every other stored key byte for byte, and change the metronome prefs' bytes only in Sound and Beat dot, a field this build does not know and a default never stored included", async () => {
    const later = SEEDED_PREFS.replace(/}$/, ',"laterField":{"keep":[1,"a"]}}');
    await phone.fresh(`#/song/${TEMPO_SONG}`, later);
    const snapshot = () => phone.evaluate<Record<string, string>>(`Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)]))`);
    const headerHas = (word: string) => phone.has(`[...document.querySelectorAll(".shell-header button")].find((b) => b.textContent.trim() === ${js(word)} && b.getClientRects().length)`);
    const before = await snapshot();
    for (const [index, state] of (["sound", "dot", "both", "off"] as State[]).entries()) {
      await phone.stepTo(state, `tap ${index + 1}`);
      assert.ok(!(await headerHas("Save")) && !(await headerHas("Revert")), `tap ${index + 1}: no Save and no Revert`);
    }
    const { [PREFS_KEY]: prefsAfter, ...restAfter } = await snapshot();
    const { [PREFS_KEY]: _prefsBefore, ...restBefore } = before;
    assert.deepEqual(restAfter, restBefore, "no other stored byte changed, the song's draft included");
    assert.equal(prefsAfter, later.replace('"indicator":false', '"indicator":true'), "the prefs' bytes differ only in the pill's last pair, sound and beat dot; the unknown field stays and no default is added");
    await phone.fresh(`#/song/${TEMPO_SONG}`, prefsAfter);
    await phone.iconTo("both", "after a reload the saved bytes load and the icon turns on at the pill's last mode");
  });

  await check("M12 fits, and motion: at phone, tablet and computer widths the icon is at least 48 px, row 2 is one line and nothing scrolls sideways in every state; reduced motion stills it", async () => {
    for (const pixels of WIDTHS) {
      await phone.width(pixels);
      await phone.fresh();
      for (const [index, state] of (["off", "sound", "dot", "both"] as State[]).entries()) {
        if (index > 0) await phone.stepTo(state, `${pixels} px tap ${index}`);
        const fit = await phone.evaluate<{ w: number; h: number; tops: number[]; scroll: number; inner: number }>(`(() => {
          const icon = document.querySelector(${js(METRONOME_ICON)}).getBoundingClientRect();
          const row = document.querySelector(${js(METRONOME_ICON)}).closest(".control-row");
          return { w: icon.width, h: icon.height, tops: [...row.children].map((c) => Math.round(c.getBoundingClientRect().top)), scroll: document.documentElement.scrollWidth, inner: window.innerWidth };
        })()`);
        assert.ok(fit.w >= 48 && fit.h >= 48, `${pixels} px ${state}: the icon is ${fit.w} x ${fit.h}`);
        assert.equal(new Set(fit.tops).size, 1, `${pixels} px ${state}: row 2 is one line (${js(fit.tops)})`);
        assert.ok(fit.scroll <= fit.inner, `${pixels} px ${state}: the page scrolls sideways (${fit.scroll} > ${fit.inner})`);
      }
    }
    await phone.width(360);
    const motion = () =>
      phone.evaluate<{ transitions: string[]; animations: string[] }>(`(() => {
        const icon = document.querySelector(${js(METRONOME_ICON)});
        const all = [icon, ...icon.querySelectorAll("*")].map((el) => getComputedStyle(el));
        return { transitions: all.map((s) => s.transitionDuration).filter((d) => d.split(",").some((one) => parseFloat(one) > 0)), animations: all.map((s) => s.animationName).filter((n) => n !== "none") };
      })()`);
    await site.send("Emulation.setEmulatedMedia", MOTION);
    await phone.fresh();
    await phone.stepTo("sound", "tap 1");
    const moving = await motion();
    assert.ok(moving.transitions.length + moving.animations.length > 0, `with motion allowed the running icon moves (${js(moving)})`);
    await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await sleep(100);
    assert.deepEqual(await motion(), { transitions: [], animations: [] }, "with reduced motion the icon has no transition or animation");
    await site.send("Emulation.setEmulatedMedia", MOTION);
  });

  // COS-112 (card 2) replaces the old M13, "a pill tap moves the icon, an icon tap moves the pill": the icon no longer steps.
  // metronome-toggle (Dec 10) re-pins M13: the pill steps sound only, sound and beat dot, beat dot only, never off, and saves.
  await check("M13 the pill cycles: from sound, pill taps give both, beat dot, sound, never off, the icon follows each and each is saved; from the app's own pair the pill goes to beat dot", async () => {
    await phone.width(360);
    await phone.fresh();
    const PILL = METRONOME_PILL;
    await phone.iconTo("sound", "the icon on, at Settings' sound only pair");
    assert.ok((await phone.label(PILL)).startsWith(NAMES.sound), `the beat pill's name starts ${js(NAMES.sound)} (${js(await phone.label(PILL))})`);
    for (const state of ["both", "dot", "sound"] as State[]) {
      await phone.touch(`document.querySelector(${js(PILL)})`, "the beat pill");
      await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === ${js(state)}`, `a pill tap to move the icon to ${state}`, 3000);
      await phone.reads(await iconState(site), state, `a pill tap: the icon follows to ${state}`);
      assert.ok((await phone.label(PILL)).startsWith(NAMES[state]), `the pill names ${state} (${js(await phone.label(PILL))})`);
      const saved = await phone.stored();
      assert.deepEqual({ sound: saved?.sound, indicator: saved?.indicator }, PAIRS[state], `the pill's tap to ${state} is saved as Settings' pair`);
    }
    // From the app's own pair, sound and beat dot, the pill's next step is beat dot only, and the pill stays.
    await phone.fresh(`#/song/${TEMPO_SONG}`, null);
    await phone.iconTo("both", "the icon on, at the app's own sound and beat dot pair");
    await phone.touch(`document.querySelector(${js(PILL)})`, "the beat pill");
    await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === "dot"`, "a pill tap at sound and beat dot to beat dot only", 3000);
    assert.ok(await phone.has(`document.querySelector(${js(PILL)})`), "and the pill stays");
  });

  /** Fingers on the icon, by id: touchStart lists every finger now down, touchEnd lists the fingers it lifts ([] lifts all). */
  const iconAt = () => phone.evaluate<{ x: number; y: number }>(`(() => { const r = document.querySelector(${js(METRONOME_ICON)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const fingers = (type: "touchStart" | "touchEnd", touchPoints: { x: number; y: number; id: number }[]) => site.send("Input.dispatchTouchEvent", { type, touchPoints });

  await check("M15 a finger hold: a touch held down opens Settings at its Metronome group, and lifting the finger leaves it open, changes no setting, and keeps the state", async () => {
    await phone.fresh();
    await phone.stepTo("sound", "tap 1");
    const before = { prefs: await phone.storedRaw(), theme: await phone.evaluate<string | null>(`localStorage.getItem("leadSheetsTheme")`) };
    const at = await iconAt();
    await fingers("touchStart", [{ ...at, id: 1 }]);
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "Settings at its Metronome group while the finger is still down", 3000);
    await fingers("touchEnd", []);
    await sleep(500);
    assert.ok(await phone.atMetronome(), "lifting the finger leaves Settings open at its Metronome group");
    const after = { prefs: await phone.storedRaw(), theme: await phone.evaluate<string | null>(`localStorage.getItem("leadSheetsTheme")`) };
    assert.deepEqual(after, before, "the lift flips no setting under the finger");
    assert.equal(await iconState(site), "sound", "and the hold steps nothing");
    await phone.closePanel();
    assert.equal(await phone.panelCount(), 0, "Close closes it");
  });

  /** Records every `data-state` the icon takes from now on, in `window.__iconStates`. */
  const recordStates = () =>
    phone.evaluate(`(() => {
      window.__iconStates = [];
      const icon = document.querySelector(${js(METRONOME_ICON)});
      new MutationObserver(() => window.__iconStates.push(icon.dataset.state)).observe(icon, { attributes: true, attributeFilter: ["data-state"] });
      return 0;
    })()`);
  const recorded = () => phone.evaluate<string[]>("window.__iconStates");

  // COS-112 (card 2) replaces the old M16, "two finger taps 80 ms apart step off to sound only to beat dot only".
  await check("M16 two fast taps: two finger taps 80 ms apart turn the icon on at Settings' pair and off again, nothing more, and open nothing", async () => {
    await phone.fresh();
    await recordStates();
    const at = await iconAt();
    const tap = () => Promise.all([fingers("touchStart", [{ ...at, id: 1 }]), fingers("touchEnd", [])]);
    const first = tap();
    await sleep(80);
    await Promise.all([first, tap()]);
    await phone.until(`window.__iconStates.length >= 2`, "two taps to turn the icon on and off", 3000);
    await sleep(HOLD_MS);
    assert.deepEqual(await recorded(), ["sound", "off"], "two taps are on, then off");
    assert.equal(await iconState(site), "off", "and it ends at off");
    assert.ok(!(await phone.has(`document.querySelector(${js(METRONOME_PILL)})`)), "with no beat pill");
    const quiet = await phone.watch(1000);
    assert.ok(quiet.clicks === 0 && quiet.present === 0, `and no click or dot after the second tap (${js(quiet)})`);
    assert.equal(await phone.sheetCount(), 0, "and open no sheet");
    assert.equal(await phone.panelCount(), 0, "and no Settings");
  });

  await check("M17 another finger during a hold: a second finger tapping the icon while the first holds steps nothing, and the hold still opens Settings at its Metronome group", async () => {
    await phone.fresh();
    const at = await iconAt();
    await fingers("touchStart", [{ ...at, id: 1 }]);
    await sleep(200);
    await fingers("touchStart", [{ ...at, id: 1 }, { x: at.x + 8, y: at.y, id: 2 }]);
    await sleep(50);
    await fingers("touchEnd", [{ x: at.x + 8, y: at.y, id: 2 }]);
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "the first finger's hold to open Settings at its Metronome group", 3000);
    await fingers("touchEnd", []);
    await sleep(500);
    assert.ok(await phone.atMetronome(), "and lifting it leaves Settings open");
    assert.equal(await iconState(site), "off", "the second finger's tap stepped nothing");
    await phone.closePanel();
  });

  await check("M18 the menu key again: the menu key opens Settings at its Metronome group, Close, and the menu key at once opens it again", async () => {
    await phone.fresh();
    const menu = () => phone.evaluate(`document.querySelector(${js(METRONOME_ICON)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    await menu();
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "the menu key to open Settings at its Metronome group");
    await phone.closePanel();
    await menu();
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "the menu key right after Close to open it again");
    await phone.closePanel();
    assert.equal(await iconState(site), "off", "and steps nothing");
  });

  await check("M19 the group in view: at phone, tablet and computer widths a hold opens Settings with the Metronome heading and its first row below the panel's header and inside the panel", async () => {
    for (const pixels of WIDTHS) {
      await phone.width(pixels);
      await phone.fresh();
      await holdIcon(site);
      await phone.until(`!!${SETTINGS_AT_METRONOME}`, `Settings at its Metronome group after a hold at ${pixels} px`);
      await sleep(300);
      const seen = await phone.evaluate<{ head: number; heading: number; rowTop: number; rowBottom: number; bottom: number }>(`(() => {
        const panel = document.querySelector("dialog.settings-panel");
        const group = [...panel.querySelectorAll(".settings-group")].find((g) => g.querySelector("h2")?.textContent.trim() === "Metronome");
        const row = document.activeElement.closest(".settings-line-row") ?? document.activeElement;
        const box = (el) => el.getBoundingClientRect();
        return { head: box(panel.querySelector(".settings-panel-head")).bottom, heading: box(group.querySelector("h2")).top, rowTop: box(row).top, rowBottom: box(row).bottom, bottom: Math.min(box(panel).bottom, innerHeight) };
      })()`);
      assert.ok(seen.heading >= seen.head - 0.5, `at ${pixels} px the Metronome heading sits below the panel's header (heading top ${seen.heading.toFixed(1)}, header bottom ${seen.head.toFixed(1)})`);
      assert.ok(seen.rowTop >= seen.head - 0.5 && seen.rowBottom <= seen.bottom + 0.5, `at ${pixels} px the group's first row is in view (${seen.rowTop.toFixed(1)} to ${seen.rowBottom.toFixed(1)}, header bottom ${seen.head.toFixed(1)}, panel bottom ${seen.bottom.toFixed(1)})`);
      await phone.closePanel();
    }
    await phone.width(360);
  });

  await check("M20 a default turned on while stopped: Metronome sound and Beat dot on in Settings over a stopped song leave it off, with no click, no beat pill, and both stored true", async () => {
    await phone.fresh(`#/song/${TEMPO_SONG}`, '{"indicator":false,"sound":false,"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0}');
    assert.equal(await iconState(site), "off", "the song opens stopped");
    await phone.toSettings();
    for (const name of ["Metronome sound", "Beat dot"]) {
      await phone.touch(phone.switchFor(name), `the ${name} switch`);
      assert.equal(await phone.switchOn(name), "true", `${name} reads on in Settings`);
    }
    await phone.toSong();
    assert.equal(await iconState(site), "off", "the stopped song stays off");
    assert.ok((await phone.label()).startsWith(NAMES.off), `the icon reads off (${await phone.label()})`);
    const quiet = await phone.watch(2000);
    assert.ok(quiet.clicks === 0 && quiet.present === 0, `nothing starts in 2 s (${js(quiet)})`);
    assert.ok(!(await phone.has(`document.querySelector("article.sheet .beat-pill")`)), "no beat pill on the card");
    const saved = await phone.stored();
    assert.ok(saved?.sound === true && saved?.indicator === true, `both defaults are stored true (${js(saved)})`);
  });

  await check("M21 the speed beside Send: signed in, with Send on row 2, at phone, tablet and computer widths the speed's whole label sits inside its own button and left of Send, for a two- and a three-digit tempo, in every state", async () => {
    const api = createServer((request, response) => {
      response.setHeader("content-type", "application/json");
      if (new URL(request.url ?? "/", "http://check").pathname === "/api/me") return void response.end(js({ account: { userId: "u_check", handle: "check", displayName: "Check Player", ways: [] } }));
      response.writeHead(404);
      response.end(js({ error: "not-found" }));
    });
    await new Promise<void>((done) => api.listen(0, "127.0.0.1", () => done()));
    const apiBase = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
    const signed = await openSite(root, "check-metronome-icon-signed-in", () => apiBase, flags);
    sites.push(signed);
    try {
      await signed.send("Page.enable");
      await signed.send("Emulation.setEmulatedMedia", MOTION);
      await signed.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SETUP });
      const other: Phone = phoneOn(signed);
      await other.width(360);
      await other.seedLibrary();
      await other.fresh();
      await other.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}));
        lib.songs = [...lib.songs.filter((each) => each.id !== ${FAST_SONG}), ${js(FAST)}];
        lib.lastSongId = Math.max(lib.lastSongId || 0, ${FAST_SONG});
        localStorage.setItem(${js(LIBRARY_KEY)}, JSON.stringify(lib));
        localStorage.setItem("leadSheetsSignedIn", "u_check");
        return 0;
      })()`);
      await signed.send("Page.reload");
      await other.until(`!!document.querySelector("article.sheet") && !!document.querySelector(".controls .send-btn")`, "the signed-in song with Send", 15000);
      for (const pixels of WIDTHS) {
        await other.width(pixels);
        for (const [id, speed] of [[TEMPO_SONG, TEMPO], [FAST_SONG, FAST_TEMPO]] as const) {
          await other.toSong(id);
          await other.until(`!!document.querySelector(".controls .send-btn")`, `Send on song ${id}`);
          if (pixels !== WIDTHS[0] || id !== TEMPO_SONG) {
            await other.until(`!!document.querySelector(${js(`${METRONOME_ICON}:not([data-state="off"])`)})`, `song ${id} kept the metronome on`);
            await tapIcon(signed);
          }
          assert.equal(await iconState(signed), "off", "the walk starts at off");
          for (const [index, state] of (["off", "sound", "dot", "both"] as State[]).entries()) {
            if (index > 0) assert.equal(await stepMetronome(signed), state, `${pixels} px song ${id} tap ${index}`);
            const fit = await other.evaluate<{ text: string; button: number[]; label: number[]; send: number[] | null }>(`(() => {
              const bpm = document.querySelector(".controls .metronome-bpm");
              const send = document.querySelector(".controls .send-btn");
              const range = document.createRange();
              range.selectNodeContents(bpm);
              const rects = [...range.getClientRects()];
              const b = bpm.getBoundingClientRect();
              const s = send?.getBoundingClientRect();
              return { text: bpm.textContent.trim(), button: [b.left, b.right, b.top, b.bottom], label: [Math.min(...rects.map((r) => r.left)), Math.max(...rects.map((r) => r.right)), Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.bottom))], send: s ? [s.left, s.right] : null };
            })()`);
            const where = `${pixels} px song ${id} ${state} (${js(fit)})`;
            assert.ok(fit.send, `Send is on row 2: ${where}`);
            assert.equal(fit.text, `${speed} bpm`, `the speed reads ${speed} bpm: ${where}`);
            const [left, right, top, bottom] = fit.button;
            assert.ok(fit.label[0] >= left - 0.5 && fit.label[1] <= right + 0.5 && fit.label[2] >= top - 0.5 && fit.label[3] <= bottom + 0.5, `the label sits inside its button: ${where}`);
            assert.ok(right <= fit.send[0] + 0.5 && fit.label[1] <= fit.send[0] - 0.5, `the label ends left of Send: ${where}`);
            assert.ok(right - left >= 48 && bottom - top >= 48, `the speed button is at least 48 x 48: ${where}`);
          }
        }
      }
    } finally {
      api.close();
    }
  });

  await check("M22 a press that ends with no click eats nothing after it: after a touch hold, a right-click, a touch drag or the menu key, the next activation with no press of its own (a scripted or assistive click) steps the icon", async () => {
    const activate = async (from: State, to: State, what: string) => {
      assert.equal(await iconState(site), from, `${what}: the icon reads ${from} before the activation`);
      await phone.evaluate(`document.querySelector(${js(METRONOME_ICON)}).click()`);
      await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === ${js(to)}`, `${what}: the next activation to step ${from} to ${to}`, 2000);
    };
    await phone.fresh();
    const at = await iconAt();
    await fingers("touchStart", [{ ...at, id: 1 }]);
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "Settings at its Metronome group while the finger is down", 4000);
    await fingers("touchEnd", []);
    await phone.closePanel();
    await activate("off", "sound", "after a touch hold and a tap on Close");

    await phone.fresh();
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "right", buttons: 2, clickCount: 1 });
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "right", buttons: 0, clickCount: 1 });
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "Settings at its Metronome group after a right-click", 4000);
    await phone.closePanel();
    await activate("off", "sound", "after a right-click");

    await phone.fresh();
    await fingers("touchStart", [{ ...at, id: 1 }]);
    for (let step = 1; step <= 4; step += 1) {
      await sleep(20);
      await site.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x, y: at.y - 10 * step, id: 1 }] });
    }
    await fingers("touchEnd", []);
    await sleep(300);
    assert.equal(await phone.panelCount(), 0, "a drag opens no Settings");
    await activate("off", "sound", "after a touch drag that started on the icon");

    await phone.fresh();
    await phone.evaluate(`document.querySelector(${js(METRONOME_ICON)}).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "Settings at its Metronome group after the menu key", 4000);
    await phone.closePanel();
    await activate("off", "sound", "after the menu key");
  });

  // COS-112 (card 2) replaces the old M23, "a 40 ms tap while the page is busy ... steps once": each tap is one on or off now.
  await check("M23 a busy page: a 40 ms tap while the page is busy past the hold's time turns the icon on or off once and opens nothing; a press held 600 ms while the page is busy past the hold still opens Settings and changes nothing", async () => {
    // A song loading or the clock starting can keep the page busy when the hold's time comes; the press keeps its length.
    const busy = (afterMs: number, forMs: number) =>
      phone.evaluate(`addEventListener("pointerdown", () => setTimeout(() => { const end = performance.now() + ${forMs}; while (performance.now() < end); }, ${afterMs}), { once: true, capture: true })`);
    await phone.fresh();
    await recordStates();
    await busy(10, 900);
    await phone.iconTo("sound", "a tap through a busy page");
    await sleep(300);
    assert.equal(await phone.panelCount(), 0, "a tap through a busy page opens no Settings");
    // The hold's timer comes due a few ms before the queued lift is handled: the measured shape of M4's tap-to-hold.
    for (const [forMs, state] of [[495, "off"], [505, "sound"], [520, "off"]] as const) {
      await busy(10, forMs);
      await phone.iconTo(state, `a tap through a page busy until ${10 + forMs} ms`);
      await sleep(300);
      assert.equal(await phone.panelCount(), 0, `a tap through a page busy until ${10 + forMs} ms opens no Settings`);
    }
    assert.deepEqual(await recorded(), ["sound", "off", "sound", "off"], "each busy tap is exactly one change");
    await phone.iconTo("sound", "a tap after the busy taps");
    await busy(300, 700);
    await holdIcon(site);
    await phone.until(`!!${SETTINGS_AT_METRONOME}`, "Settings at its Metronome group after a hold through a busy page", 4000);
    assert.equal(await iconState(site), "sound", "the hold steps nothing");
    await phone.closePanel();
  });

  await check("M24 a hold opens Settings in time: a finger and a mouse press held down open dialog.settings-panel under 1000 ms after the press, and not before 450 ms", async () => {
    // Every other hold case lifts at 600 ms, which opens on the lift, or waits 3 s with the press down; neither sees a slow hold timer.
    const CAP_MS = 1000;
    const FLOOR_MS = 450;
    /** Notes the press's pointerdown time and when the panel first appears, both on the page's performance.now() clock. */
    const armClock = () =>
      phone.evaluate(`(() => {
        window.__hold = { down: null, open: null };
        addEventListener("pointerdown", (event) => { window.__hold.down = event.timeStamp; }, { capture: true, once: true });
        const seen = new MutationObserver(() => {
          if (!document.querySelector("dialog.settings-panel")) return;
          window.__hold.open = performance.now();
          seen.disconnect();
        });
        seen.observe(document, { childList: true, subtree: true });
        return true;
      })()`);
    const gap = async (what: string) => {
      const hold = await phone.evaluate<{ down: number | null; open: number | null }>("window.__hold");
      assert.ok(hold.down !== null && hold.open !== null, `${what}: the press and the panel were both seen (${js(hold)})`);
      return hold.open! - hold.down!;
    };
    await phone.fresh();
    await phone.stepTo("sound", "tap 1");
    const at = await iconAt();
    await armClock();
    await fingers("touchStart", [{ ...at, id: 1 }]);
    await phone.until(`!!document.querySelector("dialog.settings-panel")`, "Settings while the finger is still down", 3000);
    await fingers("touchEnd", []);
    const finger = await gap("a finger hold");
    assert.ok(finger < CAP_MS, `a finger hold opened Settings ${finger.toFixed(0)} ms after the press, not under ${CAP_MS}`);
    assert.ok(finger >= FLOOR_MS, `a finger hold opened Settings ${finger.toFixed(0)} ms after the press, before ${FLOOR_MS}`);
    assert.ok(await phone.atMetronome(), "the finger hold opened Settings at its Metronome group");
    await phone.closePanel();
    await armClock();
    await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y, button: "none", buttons: 0 });
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", buttons: 1, clickCount: 1 });
    await phone.until(`!!document.querySelector("dialog.settings-panel")`, "Settings while the mouse button is still down", 3000);
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "left", buttons: 0, clickCount: 1 });
    const mouse = await gap("a mouse hold");
    assert.ok(mouse < CAP_MS, `a mouse hold opened Settings ${mouse.toFixed(0)} ms after the press, not under ${CAP_MS}`);
    assert.ok(mouse >= FLOOR_MS, `a mouse hold opened Settings ${mouse.toFixed(0)} ms after the press, before ${FLOOR_MS}`);
    assert.equal(await iconState(site), "sound", "the holds step nothing");
    console.log(`     M24 press to panel: finger ${finger.toFixed(0)} ms, mouse ${mouse.toFixed(0)} ms (cap ${CAP_MS})`);
    await phone.closePanel();
  });

  const storedPair = async () => {
    const saved = await phone.stored();
    return { sound: saved?.sound, indicator: saved?.indicator };
  };
  /** One finger tap on the card's beat pill, then the icon reads `state`. */
  const pillTo = async (state: State, what: string) => {
    await phone.touch(`document.querySelector(${js(METRONOME_PILL)})`, `the beat pill (${what})`);
    await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === ${js(state)}`, `${what}: the icon at ${state}`, 3000);
    await phone.reads(await iconState(site), state, what);
  };

  // metronome-toggle (Dec 10) re-pins M25: the icon's on now gives the pill's last mode, saved as Settings' pair.
  await check("M25 back on at the last mode: a pill tap to sound and beat dot, the icon off, the icon on again gives sound and beat dot, not the first pair; and the icon turns off every state the pill reaches", async () => {
    await phone.fresh();
    await phone.iconTo("sound", "the icon on at the pair");
    await pillTo("both", "a pill tap to sound and beat dot");
    await phone.iconTo("off", "the icon at sound and beat dot");
    assert.ok(!(await phone.has(`document.querySelector(${js(METRONOME_PILL)})`)), "the icon's off removes the pill");
    const quiet = await phone.watch(1000);
    assert.ok(quiet.clicks === 0 && quiet.present === 0, `off by the icon: no click and no dot (${js(quiet)})`);
    await phone.iconTo("both", "the icon on again: the last mode, not the sound only pair it first started at");
    await pillTo("dot", "the pill to beat dot only");
    await phone.iconTo("off", "the icon at beat dot only");
    await phone.iconTo("dot", "the icon on again at beat dot only");
    await pillTo("sound", "the pill to sound only");
    await phone.iconTo("off", "the icon at sound only");
    assert.deepEqual(await storedPair(), PAIRS.sound, "the last pill tap's mode is what is stored");
  });

  // metronome-toggle (Dec 10) re-pins M26's last tap: the next song's first icon tap gives the last mode the pill chose.
  await check("M26 a song change while running: the next song opens at off with no click, and its first icon tap gives the last mode, the one the pill chose", async () => {
    await phone.fresh();
    await phone.iconTo("sound", "the icon on at the pair");
    await phone.stepTo("dot", "the pill to beat dot only");
    await phone.toSong(NO_TEMPO_SONG);
    assert.equal(await iconState(site), "off", "another song opens at off");
    await phone.toSong(TEMPO_SONG);
    assert.equal(await iconState(site), "dot", "the song opened again stays on at the last mode");
    const heard = await phone.watch(1000);
    assert.ok(heard.flashes >= 1 && heard.present > 0 && heard.clicks === 0, `the beat dot runs on, silent, after the song change (${js(heard)})`);
  });

  // ------------------------------------------------------------------------- metronome-toggle (Brian via Carl, Dec 10)
  await check("pill cycles three modes: at 360, 390, 768, 1024, 1280 and 1440 px in day and stage, pill taps from sound only step sound and beat dot, beat dot only, sound only, round twice, never off; each tap keeps the pill a named 44 px target on screen and saves its pair; two fast taps step twice", async () => {
    for (const pixels of WIDTHS) {
      for (const theme of ["day", "stage"]) {
        const at = `${pixels} px ${theme}`;
        await phone.width(pixels);
        await phone.fresh();
        await phone.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await phone.iconTo("sound", `${at}: the icon on at Settings' sound only pair`);
        for (const [index, state] of (["both", "dot", "sound", "both", "dot", "sound"] as State[]).entries()) {
          await pillTo(state, `${at} pill tap ${index + 1}`);
          const pill = await phone.evaluate<{ name: string; w: number; h: number; inside: boolean; hit: boolean; scroll: number; inner: number } | null>(`(() => {
            const pill = document.querySelector(${js(METRONOME_PILL)});
            if (!pill) return null;
            const r = pill.getBoundingClientRect();
            return { name: pill.getAttribute("aria-label") ?? "", w: r.width, h: r.height, inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(".beat-pill") === pill, scroll: document.documentElement.scrollWidth, inner: innerWidth };
          })()`);
          assert.ok(pill, `${at} pill tap ${index + 1}: the pill is still there at ${state}, never off`);
          assert.ok(pill.name.startsWith(NAMES[state]), `${at} pill tap ${index + 1}: the pill's name ${js(pill.name)} starts ${js(NAMES[state])}`);
          assert.ok(pill.w >= 44 && pill.h >= 44 && pill.inside && pill.hit, `${at} pill tap ${index + 1}: the pill is a 44 px tap target on screen (${js(pill)})`);
          assert.ok(pill.scroll <= pill.inner, `${at} pill tap ${index + 1}: the page scrolls sideways (${pill.scroll} > ${pill.inner})`);
          assert.deepEqual(await storedPair(), PAIRS[state], `${at} pill tap ${index + 1}: ${state} is saved as Settings' pair`);
        }
      }
    }
    await phone.width(360);
    const running = await phone.watch(1500);
    assert.ok(running.clicks >= 1, `after six pill taps the click still runs at sound only (${js(running)})`);
    // Two finger taps on the pill 80 ms apart: two steps, and the saved pair is the one shown.
    const { x, y } = await phone.evaluate<{ x: number; y: number }>(`(() => { const r = document.querySelector(${js(METRONOME_PILL)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (let tap = 0; tap < 2; tap += 1) {
      await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await sleep(40);
      await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(40);
    }
    await phone.until(`document.querySelector(${js(METRONOME_ICON)})?.dataset.state === "dot"`, "two fast pill taps from sound only to beat dot only", 3000);
    await sleep(400);
    await phone.reads(await iconState(site), "dot", "two fast pill taps step twice, no more");
    assert.deepEqual(await storedPair(), PAIRS.dot, "after two fast taps the saved pair is beat dot only, the one shown");
  });

  await check("icon on gives last mode: the icon off and on returns to the pill's last mode, also after a reload and on the next song; Settings shows that pair without a reload; both off stored starts at beat dot only; old saved data still loads; a song with no tempo opens the Tempo sheet", async () => {
    await phone.width(360);
    await phone.fresh();
    await phone.iconTo("sound", "the icon on at Settings' sound only pair");
    await pillTo("both", "pill tap 1");
    await pillTo("dot", "pill tap 2");
    await phone.iconTo("off", "the icon off at beat dot only");
    assert.ok(!(await phone.has(`document.querySelector(${js(METRONOME_PILL)})`)), "the icon's off removes the pill");
    const quiet = await phone.watch(1000);
    assert.ok(quiet.clicks === 0 && quiet.present === 0, `off: no click and no dot (${js(quiet)})`);
    await phone.iconTo("dot", "the icon on again: the pill's last mode, beat dot only");
    // A second screen, Settings over the song: it shows the pill's pair at once, with no reload.
    await phone.toSettings();
    assert.equal(await phone.switchOn("Metronome sound"), "false", "Settings shows Metronome sound off, the pill's pair");
    assert.equal(await phone.switchOn("Beat dot"), "true", "Settings shows Beat dot on, the pill's pair");
    await phone.toSong();
    assert.equal(await iconState(site), "dot", "Settings over the song left it at beat dot only");
    await phone.iconTo("off", "the icon off before a reload");
    // After a reload, with a third song that has a tempo put in the library for the next-song step.
    await phone.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}));
      lib.songs = [...lib.songs.filter((each) => each.id !== ${FAST_SONG}), ${js(FAST)}];
      lib.lastSongId = Math.max(lib.lastSongId || 0, ${FAST_SONG});
      localStorage.setItem(${js(LIBRARY_KEY)}, JSON.stringify(lib));
      return 0;
    })()`);
    await site.send("Page.reload");
    await phone.until(`document.readyState === "complete" && !!document.querySelector("article.sheet") && !!document.querySelector(${js(METRONOME_ICON)})`, "the song after a reload", 15000);
    await sleep(300);
    assert.equal(await iconState(site), "off", "after a reload the song opens at off");
    await phone.iconTo("dot", "after a reload the icon on gives the last mode, beat dot only");
    await phone.toSong(FAST_SONG);
    assert.equal(await iconState(site), "dot", "the next song stays on at the last mode, beat dot only");
    await pillTo("sound", "a pill tap on the next song");
    await phone.toSong(TEMPO_SONG);
    assert.equal(await iconState(site), "sound", "back on the first song it stays on at sound only, the last pill tap's mode");
    // A song with no tempo: the icon opens the Tempo sheet, stays off and keeps the saved pair.
    const before = await storedPair();
    await phone.toSong(NO_TEMPO_SONG);
    await tapIcon(site);
    await phone.until(`!!${METRONOME_SHEET}`, "the Tempo sheet after a tap on a song with no tempo");
    assert.equal(await iconState(site), "off", "with no tempo the state stays off");
    assert.equal((await phone.watch(800)).clicks, 0, "with no tempo nothing sounds");
    assert.deepEqual(await storedPair(), before, "with no tempo the saved pair is unchanged");
    await phone.closeSheet();
    // Both off stored: the icon on starts at beat dot only, and the pill steps on from there and saves.
    await phone.fresh(`#/song/${TEMPO_SONG}`, '{"indicator":false,"sound":false,"syncMode":"auto","syncOffsetMs":0,"speakerDelayMs":0}');
    await phone.iconTo("dot", "both off stored: the icon on at beat dot only");
    assert.deepEqual(await storedPair(), PAIRS.off, "the icon on saves nothing: both off stays stored");
    await pillTo("sound", "both off stored: a pill tap from beat dot only");
    assert.deepEqual(await storedPair(), PAIRS.sound, "that tap saves sound only");
    await phone.iconTo("off", "the icon off");
    await phone.iconTo("sound", "the icon on again gives sound only");
    // Old saved data, from before Beat dot and Start with each song were stored: Beat dot falls back to on.
    await phone.fresh(`#/song/${TEMPO_SONG}`, '{"sound":false}');
    await phone.iconTo("dot", "old saved data with only sound false: the icon on at beat dot only");
    await pillTo("sound", "old saved data: a pill tap");
    const saved = await phone.storedRaw();
    assert.equal(saved, '{"sound":true,"indicator":false}', "a pill tap writes only its pair into old saved data");
    await phone.fresh(`#/song/${TEMPO_SONG}`, saved);
    await phone.iconTo("sound", "after a reload old saved data with the pill's pair loads, and the icon turns on at sound only");
  });
} finally {
  for (const each of sites.splice(0)) await each.close();
}

// ---------------------------------------------------------------------------------------------- M14 on the gig stage

/**
 * The real App in a live gig, as check:stage runs it: App's `./gig-live` import is wrapped only to hand `useGigStage`
 * stand-in deps and to read the metronome App hands `useBandFollow`. The band room is a page-side stand-in. The card
 * draws its beat pill only while this phone's own metronome plays, which nothing on the stage starts, so the case mounts
 * the real BeatDot on that same metronome in its own corner of the page.
 */
const WRAP = `
  import * as real from "./src/gig-live.tsx";
  export const LiveGigStrip = real.LiveGigStrip;
  export function useBandFollow(following, sink, metronome, song, scroll) {
    window.__metronome = metronome;
    return real.useBandFollow(following, sink, metronome, song, scroll);
  }
  export function useGigStage(args) {
    const out = real.useGigStage({ ...args, deps: window.__deps });
    window.__live = out.live;
    return out;
  }
`;
const HARNESS = `
  import { useEffect, useState } from "react";
  import { createRoot } from "react-dom/client";
  import { App } from "./src/App.tsx";
  import { BeatDot } from "./src/metronome-view.tsx";
  import { liveGig } from "./src/gig-live-model.ts";
  import { startGig } from "./src/gig-state.ts";
  import "./src/styles.css";

  const w = window;
  w.__clicks = 0;
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (...args) { w.__clicks += 1; return start.apply(this, args); };
  const GIG = "gig_stage";
  const BAND = "band_stage";
  const LINEUP = ["terry", "mike", "sam", "ann"];
  const localNow = () => performance.timeOrigin + performance.now();
  const hub = { held: null, sends: [], rooms: new Map() };
  w.__hub = hub;
  function fakeRoom(me) {
    const listeners = new Set();
    const tell = (m) => [...listeners].forEach((cb) => cb(m));
    const later = (run) => setTimeout(run, 5);
    const room = {
      get state() { return "open"; },
      send(m) {
        if (m.kind === "join-gig") later(() => tell({ kind: "gig", gigId: GIG, you: me + "-sock", leader: hub.held ? hub.held.leader + "-sock" : null, openedAt: 0 }));
        else if (m.kind === "gig-state") later(() => tell({ kind: "gig-state", state: hub.held, at: hub.held ? hub.held.changedAt : null }));
        else if (m.kind === "link" && m.body && m.body.k === "ping") later(() => tell({ kind: "link", from: m.to, body: { k: "pong", n: m.body.n, t0: m.body.t0, band: localNow() }, rx: 0, tx: 0 }));
        else if (m.kind === "gig-op" || m.kind === "gig-start") {
          hub.sends.push({ me, kind: m.kind, op: m.op || null });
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
  function StagePill() {
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 50); return () => clearInterval(t); }, []);
    return w.__metronome ? <BeatDot metronome={w.__metronome} battery={null} /> : null;
  }
  w.__boot = (cfg) => {
    w.__me = cfg.me;
    localStorage.clear();
    localStorage.setItem("leadSheetsSignedIn", cfg.me);
    w.__pack = { gig: null, songs: cfg.songs, scrollWithLeader: false, secret: null, packRev: 1, expiresAt: null };
    w.__gig = { gigId: GIG, bandId: BAND, setlistId: "set_stage", name: "Friday at the Grange", date: "2026-11-23", lineup: LINEUP, leader: "terry", backup: "mike", route: "auto", status: "live" };
    w.__pack.gig = w.__gig;
    hub.held = startGig({ gigId: GIG, order: cfg.songs.map((s) => s.songId), leader: "terry", admin: "ann", backup: "mike", lineup: LINEUP, route: "auto", scrollAlong: false, now: localNow() });
    history.replaceState(null, "", "#/bands");
    createRoot(document.getElementById("root")).render(<App />);
    createRoot(document.getElementById("stage-pill")).render(<StagePill />);
  };
  w.__lead = () => { w.__leader = liveGig({ me: "terry", gigId: GIG, room: fakeRoom("terry"), stun: [], rows: ["server"] }); };
  w.__session = () => (w.__leader ? w.__leader : w.__live && w.__live.joined ? w.__live.joined.session : null);
  w.__grid = () => { const s = w.__session(); const state = s ? s.view().state : null; return state ? state.click[state.click.length - 1].value : null; };
  w.__ops = () => hub.sends.filter((s) => s.kind === "gig-op").map((s) => ({ me: s.me, kind: s.op ? s.op.kind : null }));
`;
const wrapLive: Plugin = {
  name: "stage-deps",
  setup(b) {
    b.onResolve({ filter: /gig-live(\.tsx)?$/ }, (args) => (args.importer.endsWith("App.tsx") ? { path: "stage-wrap", namespace: "stage" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "stage" }, () => ({ contents: WRAP, resolveDir: root, loader: "tsx" }));
  },
};

const seedSongs = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: Record<string, unknown>[] };
const stageSong = (songId: string, title: string) => {
  const { ref: _ref, id: _id, copy: _copy, ...song } = seedSongs.songs[0] as Record<string, unknown>;
  return { songId, song: { ...song, title, artist: "The Tin Lanterns", tempo: 60, timeSignature: "4/4" }, bandTiming: null };
};
const STAGE_SONGS = [stageSong("s_paper", "Paper Road"), stageSong("s_tune", "Borrowed Tune")];

async function stagePhone(name: string, me: string) {
  const out = await build({
    stdin: { contents: HARNESS, resolveDir: root, loader: "tsx", sourcefile: "metronome-stage-harness.tsx" },
    bundle: true,
    write: false,
    outdir: join(root, ".metronome-stage-harness"),
    format: "iife",
    platform: "browser",
    jsx: "automatic",
    plugins: [wrapLive],
    loader: { ".woff2": "empty", ".woff": "empty", ".svg": "dataurl", ".png": "dataurl" },
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  const script = out.outputFiles.find((file) => file.path.endsWith(".js"))!.text;
  const css = out.outputFiles.filter((file) => file.path.endsWith(".css")).map((file) => file.text).join("\n");
  const stage = await openSite(root, name, undefined, flags);
  sites.push(stage);
  await stage.send("Page.enable");
  await stage.send("Emulation.setEmulatedMedia", MOTION);
  await stage.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
  await stage.send("Emulation.setScriptExecutionDisabled", { value: true });
  await stage.send("Page.navigate", { url: `${stage.origin}/?metronome-stage` });
  await sleep(1500);
  await stage.send("Emulation.setScriptExecutionDisabled", { value: false });
  await stage.evaluate(`(() => {
    document.open();
    document.write('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"><div id="root"></div><div id="stage-pill" style="position:fixed;left:150px;top:420px;width:60px;height:60px;z-index:50"></div></body></html>');
    document.close();
    const style = document.createElement("style");
    style.textContent = ${js(css)};
    document.head.append(style);
  })()`);
  await stage.send("Runtime.evaluate", { expression: script });
  const p = phoneOn(stage);
  const PILL = "#stage-pill .beat-pill";
  await stage.evaluate(`window.__boot(${js({ me, songs: STAGE_SONGS })})`);
  await p.until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent === "Live")`, "Join gig on the strip", 15000);
  await stage.evaluate(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent === "Live").click()`);
  await p.until(`[...document.querySelectorAll(".gig-question button")].some((b) => b.textContent === "Click out loud")`, "the click question");
  await stage.evaluate(`[...document.querySelectorAll(".gig-question button")].find((b) => b.textContent === "Click out loud").click()`);
  await p.until(`location.hash.startsWith("#/gig/band_stage/gig_stage")`, "the gig stage", 10000);
  await p.until(`!!window.__metronome && !!document.querySelector(${js(PILL)})`, "the stage's beat pill", 10000);
  const pillTap = async () => {
    await p.touch(`document.querySelector(${js(PILL)})`, "the stage's beat pill");
    await sleep(150);
  };
  const ops = () => stage.evaluate<{ me: string; kind: string | null }[]>("window.__ops()");
  const grid = () => stage.evaluate<{ startAt: number; bpm: number } | null>("window.__grid()");
  return { ...p, PILL, pillTap, ops, grid };
}

try {
  await check("M14 the gig stage: the icon is on the top bar, and no control rows are; the member's beat pill steps the same order and saves each tap, and at off that phone is silent while the leader's clicks; no pill tap sends a count-in or a stop", async () => {
    const leader = await stagePhone("check-metronome-icon-leader", "terry");
    await leader.until(`!!document.querySelector("[data-stage-bar]")`, "the leader's stage bar", 10000);
    // Count in left the leader's stage bar (int 561d109); the band's click starts with the op the leader's own metronome
    // sends (useBandFollow), sent here the way check:stage and check:gig-corners send it.
    await leader.until(`!!window.__session() && !!window.__session().view().leading`, "the leader leading on the stage", 10000);
    await leader.evaluate(`window.__session().tap({ kind: "countIn", bpm: 60, beatsPerBar: 4, bars: 1, version: null, rate: 1 })`);
    await leader.until(`!!window.__grid()`, "the band's click on the leader's phone", 8000);
    const member = await stagePhone("check-metronome-icon-member", "mike");
    await member.evaluate("window.__lead()");
    await member.until(`!!window.__leader.view().state && window.__leader.view().leading`, "the band's leader in the member's room", 10000);
    await member.evaluate(`window.__leader.tap({ kind: "countIn", bpm: 60, beatsPerBar: 4, bars: 1, version: null, rate: 1 })`);
    await member.until(`!!window.__grid()`, "the band's click in the member's room", 8000);
    for (const phone of [leader, member]) {
      await phone.until(`document.querySelectorAll(".metronome-pill").length === 1 && !!document.querySelector(".gig-key-row .metronome-pill")`, "the one metronome icon, on the stage's top bar");
      assert.ok(!(await phone.has(`document.querySelector(".controls")`)), "the stage has no control rows");
    }
    for (const end = Date.now() + 20000; Date.now() < end && (await member.watch(1200)).clicks === 0; );
    const memberGrid = await member.grid();
    const leaderGrid = await leader.grid();
    const memberOps = (await member.ops()).length;

    for (const [index, state] of (["off", "sound", "dot", "both"] as State[]).entries()) {
      await member.pillTap();
      const name = await member.label(member.PILL);
      assert.ok(name.startsWith(NAMES[state]), `member tap ${index + 1}: the stage pill's name ${js(name)} starts ${js(NAMES[state])}`);
      const saved = await member.stored();
      assert.deepEqual({ sound: saved?.sound, indicator: saved?.indicator }, PAIRS[state], `member tap ${index + 1}: ${state} is stored under ${PREFS_KEY}`);
      if (state === "off") {
        const [mine, theirs] = await Promise.all([member.watch(2500, "#stage-pill"), leader.watch(2500, "#stage-pill")]);
        assert.ok(mine.clicks === 0 && mine.present === 0, `at off the member's phone makes no click and shows no dot (${js(mine)})`);
        assert.ok(theirs.clicks >= 1, `while the leader's phone still clicks (${js(theirs)})`);
      }
    }
    const back = await member.watch(2500, "#stage-pill");
    assert.ok(back.clicks >= 1 && back.flashes >= 1, `back at sound and beat dot the band's click and dot come back on the member's phone (${js(back)})`);
    assert.equal((await member.ops()).length, memberOps, `the member's taps sent nothing (${js((await member.ops()).slice(memberOps))})`);
    assert.deepEqual(await member.grid(), memberGrid, "the band's click on the member's phone never restarted");

    const leaderOps = (await leader.ops()).length;
    for (const [index, state] of (["off", "sound", "dot", "both"] as State[]).entries()) {
      await leader.pillTap();
      assert.ok((await leader.label(leader.PILL)).startsWith(NAMES[state]), `leader tap ${index + 1}: ${state}`);
      await sleep(300);
      assert.deepEqual((await leader.ops()).slice(leaderOps), [], `leader tap ${index + 1}: no count-in and no stop is sent`);
    }
    assert.deepEqual(await leader.grid(), leaderGrid, "the band's click on the leader's phone never restarted");
    assert.deepEqual(await member.grid(), memberGrid, "and the member's click never restarted");
  });

  await check("B4 in a live gig: with beat dot only a follower's icon pulses on the band's beat and makes no click, as the leader's does, and it stops when the leader stops the click", async () => {
    const STAGE_ICON = ".gig-key-row .metronome-pill";
    const member = await stagePhone("check-metronome-icon-follower", "mike");
    const leader = await stagePhone("check-metronome-icon-pulse-leader", "terry");
    await leader.until("!!window.__session()?.view().leading", "the leader leading on the stage", 10000);
    assert.deepEqual((await leader.pulses(1000, STAGE_ICON)).starts, [], "pulses on the leader's icon before the count-in");
    await tapIcon(leader.site, STAGE_ICON);
    await leader.until(`document.querySelector(${js(STAGE_ICON)})?.dataset.beat === "on"`, "the leader's icon to light after the count-in tap", 12000);
    assert.ok((await leader.pulses(3000, STAGE_ICON)).starts.length >= 2, "the leader's icon pulses on the band's beat");
    await member.evaluate("window.__lead()");
    await member.until(`!!window.__leader.view().state && window.__leader.view().leading`, "the band's leader in the follower's room", 10000);
    for (const state of ["off", "sound", "dot"] as State[]) {
      await member.pillTap();
      assert.ok((await member.label(member.PILL)).startsWith(NAMES[state]), `the stage pill steps to ${state}`);
    }
    assert.deepEqual((await member.pulses(2000, STAGE_ICON)).starts, [], "pulses while the icon waits for the count-in");
    await member.evaluate(`window.__leader.tap({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 })`);
    await member.until(`document.querySelector(${js(STAGE_ICON)})?.dataset.beat === "on"`, "the follower's icon to light on the band's first beat", 12000);
    const grid = (await member.grid())!;
    const seen = await member.pulses(4000, STAGE_ICON, true);
    onTheBeat(seen, 8, grid.bpm, "the follower's icon");
    assert.equal(seen.clicks, 0, "clicks on a phone at beat dot only");
    const beat = 60_000 / grid.bpm, origin = await member.evaluate<number>("performance.timeOrigin");
    const late = seen.starts.map((at) => (((origin + at - grid.startAt) % beat) + beat) % beat);
    assert.ok(late.every((ms) => ms < 80 || ms > beat - 25), `each pulse starts on the band's beat (${js(late.map(Math.round))} ms after it)`);
    if (SHOTS) {
      for (const pixels of [360, 390, 768, 1024, 1280]) {
        await member.width(pixels);
        for (const [theme, name] of [["day", "light"], ["stage", "dark"]]) {
          await member.evaluate(`(document.documentElement.dataset.theme = ${js(theme)}, 0)`);
          await settle(member.evaluate, STAGE_ICON);
          await member.onLitFrame(() => shot(member.site, `pulse-lit-live-${pixels}-${name}`), STAGE_ICON);
        }
      }
    }
    await member.evaluate(`window.__leader.tap({ kind: "stop" })`);
    await member.until("!window.__grid()", "the band's click to stop", 8000);
    await sleep(300);
    assert.deepEqual((await member.pulses(2500, STAGE_ICON)).starts, [], "pulses after the leader stops the click");
    assert.ok((await member.label(STAGE_ICON)).startsWith(NAMES.dot), "the follower's icon still waits at beat dot only");
  });
} finally {
  for (const each of sites) await each.close();
}

console.log(failed ? `check:metronome-icon: ${failed} failed` : "check:metronome-icon passed");
process.exit(failed ? 1 : 0);
