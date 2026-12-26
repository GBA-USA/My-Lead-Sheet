/**
 * U-SCROLL-SYNC: auto-scroll paced from the song itself, the line being sung at the middle of the sheet, and live
 * − / + speed. Pure model checks with no browser: the app's modules are bundled with esbuild and driven with a fake
 * scroller, fake frames and a chart laid out by hand. Paths go through fileURLToPath so this runs on Windows and Linux.
 *
 * One run of three parts. This file also holds what were check:ux-scroll-sync and check:scroll
 * (docs/check-trim-ledger.md maps each of their asserts to its line here). Each part keeps its old cases, words and
 * summary line, and installs its own fakes at its start as its old file did at the top:
 *   1. the stage in a real browser (was check:ux-scroll-sync). It runs first, before any part fakes the clock or frames.
 *   2. the scroll model: pace, BPM, percent, teach, versions and song data (was check:scroll).
 *   3. the U-SCROLL-SYNC model (this check before the merge).
 * A part that throws counts as a failure, and the next part still runs.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { LibraryFile, Song } from "../src/types.ts";
import { openSite } from "./chrome.ts";
import { returningPhone } from "./app-page.ts";
import { stylesText } from "./styles-text.ts";

// ==== A laid-out chart and a fake scroller, also used by check:timing-autoscroll =====================================

/** One song line as the test lays it out: the box its rows fill, in px down the scroller. */
export interface LineBox {
  section: number;
  line: number;
  top: number;
  bottom: number;
}

export const ROWS = { heading: 34, pair: 52, chordsOnly: 26, bars: 28, lyric: 28, note: 44 };
const TOKEN = /[^\s|]+/g;

/**
 * Lays a song's chart out the way the sheet draws it on a phone `columns` characters wide: a heading per section, a
 * chord+lyric line wraps into one `.pair` per `columns` characters (each holding the chords that start in it), a bar
 * line into `.bars` rows the same way, a lyric-only line is one `.lyric-only`, a note one `.chart-note`. `grow` is
 * the text size: rows that many times taller.
 */
export function layOut(song: Song, chartTop: number, columns = 35, grow = 1) {
  const ROW = Object.fromEntries(Object.entries(ROWS).map(([kind, height]) => [kind, height * grow])) as typeof ROWS;
  let y = chartTop;
  const boxes: LineBox[] = [];
  const laid = song.body.map((section, s) => {
    const heading = { top: y, height: ROW.heading };
    y += ROW.heading;
    const rows: { kind: "pair" | "bars" | "lyric-only" | "chart-note"; chords: number; top: number; height: number }[] = [];
    section.lines.forEach((line, l) => {
      const first = rows.length;
      const wrap = (kind: "pair" | "bars", text: string, width: number, height: number) => {
        const starts = [...text.matchAll(TOKEN)].map((token) => token.index);
        for (let from = 0; from < Math.max(1, width); from += columns) {
          rows.push({ kind, chords: starts.filter((at) => at >= from && at < from + columns).length, top: y, height });
          y += height;
        }
      };
      if (line.chords !== undefined) wrap("pair", line.chords, Math.max(line.chords.length, line.lyrics?.length ?? 0), line.lyrics === undefined ? ROW.chordsOnly : ROW.pair);
      else if (line.lyrics !== undefined) {
        rows.push({ kind: "lyric-only", chords: 0, top: y, height: ROW.lyric });
        y += ROW.lyric;
      }
      if (line.bars !== undefined) wrap("bars", line.bars, line.bars.length, ROW.bars);
      if (line.note !== undefined) {
        rows.push({ kind: "chart-note", chords: 0, top: y, height: ROW.note });
        y += ROW.note;
      }
      if (rows.length > first) boxes.push({ section: s, line: l, top: rows[first].top, bottom: y });
    });
    return { heading, rows };
  });
  return { laid, boxes, chartTop, chartBottom: y };
}

export class Sheet {
  scrollTop = 0;
  clientHeight: number;
  scrollHeight: number;
  constructor(clientHeight: number, scrollHeight: number) {
    this.clientHeight = clientHeight;
    this.scrollHeight = scrollHeight;
  }
  listeners = new Map<string, () => void>();
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
  removeEventListener(type: string) {
    this.listeners.delete(type);
  }
  /** The player moves the sheet: the browser sets scrollTop, then fires scroll. */
  handScroll(top: number) {
    this.scrollTop = top;
    this.listeners.get("scroll")?.();
  }
}

// ==== Part 1, was check:ux-scroll-sync ==============================================================================

/**
 * U-SCROLL-SYNC on the stage: with Scroll on at #/live/1/0, the live − / + group stays off the stage bar. At 360, 390
 * and 412 px wide, each with no bottom inset and with a phone's 34 px, and at 1280 px: the group's box misses Prev,
 * the Scroll pill, the set line and Next, a tap at each button's centre reaches that button, every tap target is at
 * least 44 px, Prev and Next are no smaller than at rest, and a tap on Next goes to the next song. The song page keeps the
 * group in its bottom corner. Taps are real pointer events. Set SHOTS to a folder to save each Live screen while scrolling.
 */
async function uxScrollSync(): Promise<number> {

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const MIN_TAP = 44;
const LIVE = "#/live/1/0";
const MUST_NOT_SHRINK = ["Prev", "Next"];
const SIZES = [
  { width: 360, height: 800, bottom: 0, mobile: true },
  { width: 360, height: 800, bottom: 34, mobile: true },
  { width: 390, height: 844, bottom: 0, mobile: true },
  { width: 390, height: 844, bottom: 34, mobile: true },
  { width: 412, height: 915, bottom: 0, mobile: true },
  { width: 412, height: 915, bottom: 34, mobile: true },
  { width: 1280, height: 800, bottom: 0, mobile: false },
];
type Size = (typeof SIZES)[number];
type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type Part = Box & { name: string; button: boolean; blockedBy: string | null };
type Seen = { view: { width: number; height: number }; hash: string; bar: (Part | { name: string; missing: true })[]; group: (Box & { buttons: Part[] }) | null };

const SEEN = `(() => {
  const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
  const name = (el) => el.getAttribute("aria-label") || el.textContent.trim() || el.className;
  const blocker = (el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit && (hit === el || el.contains(hit)) ? null : hit ? name(hit.closest("button, [role=group], nav") || hit) : "nothing";
  };
  const bar = document.querySelector(".live-nav");
  const parts = [["Prev", "[aria-label='Previous song']"], ["the Scroll pill", ".scroll-pill"], ["the set line", ".live-count"], ["Next", "[aria-label='Next song']"]];
  const group = document.querySelector(".scroll-speed");
  return {
    view: { width: innerWidth, height: innerHeight },
    hash: location.hash,
    bar: parts.map(([label, selector]) => {
      const el = bar && bar.querySelector(selector);
      return el ? { name: label, button: el.tagName === "BUTTON", blockedBy: blocker(el), ...box(el) } : { name: label, missing: true };
    }),
    group: group ? { ...box(group), buttons: [...group.querySelectorAll("button")].map((b) => ({ name: name(b), button: true, blockedBy: blocker(b), ...box(b) })) } : null,
  };
})()`;

let failures = 0;
async function test(name: string, run: () => Promise<string[]>) {
  try {
    const wrong = await run();
    if (wrong.length === 0) return console.log(`ok   ${name}`);
    failures += 1;
    console.log(`FAIL ${name}\n     ${wrong.join("\n     ")}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`);
  }
}

const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const spot = (b: Box) => `x ${Math.round(b.left)} to ${Math.round(b.right)}, y ${Math.round(b.top)} to ${Math.round(b.bottom)}`;
const found = (part: Seen["bar"][number]): part is Part => !("missing" in part);

const site = await openSite(root, "check-ux-scroll-sync");
try {
  await returningPhone(site);
  const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const until = async (expression: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await site.evaluate<boolean>(expression)) return true;
    throw new Error(`timed out waiting for ${what}`);
  };
  const painted = () => site.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
  const seen = () => site.evaluate<Seen>(SEEN);
  const tap = async (part: Box) => {
    const [x, y] = [part.left + part.width / 2, part.top + part.height / 2];
    for (const type of ["mousePressed", "mouseReleased"]) await site.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const size = async (screen: Size) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width: screen.width, height: screen.height, deviceScaleFactor: 2, mobile: screen.mobile });
    await site.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: screen.bottom } });
  };
  const open = async (hash: string, ready: string) => {
    await site.evaluate(`location.hash = "#/setlists"`);
    await until(`location.hash === "#/setlists" && !document.querySelector(".scroll-speed")`, "the setlists screen");
    await site.evaluate(`location.hash = ${JSON.stringify(hash)}`);
    await until(ready, hash, 15000);
    await site.evaluate("document.fonts.ready.then(() => true)");
    await painted();
  };

  await size(SIZES[0]);
  await site.send("Page.navigate", { url: `${site.origin}/#/setlists` });
  await until(`!!document.querySelector(".shell-header")`, "the app");

  for (const each of SIZES) {
    const where = `Live ${each.width}×${each.height}${each.bottom ? `, ${each.bottom} px bottom inset` : ""}`;
    await test(`${where}: with Scroll on, the − / + group clears Prev, the Scroll pill, the set line and Next, every tap target is at least 44 px, and a tap on Next goes to the next song`, async () => {
      await size(each);
      await open(LIVE, `!!document.querySelector(".live-nav .scroll-pill") && !!document.querySelector("#chord-section .chart-section")`);
      const rest = await seen();
      const wrong: string[] = [];
      if (rest.view.width !== each.width) wrong.push(`the page is ${rest.view.width} px wide, not ${each.width}`);
      if (rest.group) wrong.push("the − / + group shows before Scroll is on");
      const pill = rest.bar.find((part) => part.name === "the Scroll pill");
      if (!pill || !found(pill)) return [...wrong, "no Scroll pill on the stage bar"];
      await tap(pill);
      await until(`!!document.querySelector(".scroll-speed")`, "the − / + group after a tap on the stage bar's Scroll pill", 5000);
      await painted();
      const on = await seen();
      if (shots && each.mobile) writeFileSync(join(shots, `live-scrolling-${each.width}${each.bottom ? `-inset${each.bottom}` : ""}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
      const group = on.group!;
      const view = on.view;
      if (group.left < -0.5 || group.top < -0.5 || group.right > view.width + 0.5 || group.bottom > view.height + 0.5) wrong.push(`the group is not fully on screen (${spot(group)})`);
      for (const part of on.bar) {
        if (!found(part)) {
          wrong.push(`no ${part.name} on the stage bar`);
          continue;
        }
        if (overlap(group, part)) wrong.push(`the group (${spot(group)}) covers ${part.name} (${spot(part)})`);
        if (part.button && part.blockedBy) wrong.push(`a tap at the centre of ${part.name} lands on ${part.blockedBy}`);
        const before = rest.bar.find((old) => old.name === part.name);
        if (MUST_NOT_SHRINK.includes(part.name) && before && found(before) && (part.width < before.width - 0.5 || part.height < before.height - 0.5)) {
          wrong.push(`${part.name} shrank from ${Math.round(before.width)}×${Math.round(before.height)} at rest to ${Math.round(part.width)}×${Math.round(part.height)}`);
        }
      }
      if (group.buttons.length < 3) wrong.push(`the group has ${group.buttons.length} buttons, not − , the speed and +`);
      for (const button of group.buttons) if (button.blockedBy) wrong.push(`a tap at the centre of ${button.name} lands on ${button.blockedBy}`);
      for (const part of [...on.bar.filter(found).filter((part) => part.button), ...group.buttons]) {
        if (part.width < MIN_TAP || part.height < MIN_TAP) wrong.push(`${part.name} is ${Math.round(part.width)}×${Math.round(part.height)} px, under ${MIN_TAP} px`);
      }
      const next = on.bar.find((part) => part.name === "Next");
      if (next && found(next)) {
        await tap(next);
        const moved = await until(`location.hash === "#/live/1/1"`, "song 2", 3000).catch(() => false);
        if (!moved) {
          const after = await seen();
          wrong.push(`a tap at the centre of Next stayed on ${after.hash} (it landed on ${next.blockedBy ?? "Next"}; the speed reads ${after.group?.buttons.find((b) => /^Speed/.test(b.name))?.name ?? "nothing"})`);
        }
      }
      return wrong;
    });
  }

  const phone = SIZES[3];
  await test(`song page ${phone.width}×${phone.height}, ${phone.bottom} px bottom inset: with Scroll on, the − / + group keeps its bottom-right corner`, async () => {
    await size(phone);
    await open("#/song/1", `!!document.querySelector(".controls .scroll-pill") && !!document.querySelector("#chord-section .chart-section")`);
    const pill = await site.evaluate<Box>(`(() => { const r = document.querySelector(".controls .scroll-pill").getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);
    await tap(pill);
    await until(`!!document.querySelector(".scroll-speed")`, "the − / + group after a tap on Scroll", 5000);
    await painted();
    const { group, view } = await seen();
    const wrong: string[] = [];
    if (!group) return ["no − / + group while scrolling"];
    const [right, bottom] = [view.width - group.right, view.height - group.bottom];
    if (Math.abs(right - 12) > 0.5 || Math.abs(bottom - 12 - phone.bottom) > 0.5) wrong.push(`the group sits ${Math.round(right)} px from the right and ${Math.round(bottom)} px from the bottom, not 12 and ${12 + phone.bottom}`);
    for (const button of group.buttons) if (button.blockedBy) wrong.push(`a tap at the centre of ${button.name} lands on ${button.blockedBy}`);
    return wrong;
  });
} finally {
  await site.close();
}

if (failures) console.log(`${failures} ux-scroll-sync check(s) failed`);
else console.log("ux-scroll-sync: all checks passed");
return failures;
}

// ==== Part 2, was check:scroll =======================================================================================

async function scrollModel(): Promise<number> {

type App = typeof import("../src/scroll-timing.ts") &
  typeof import("../src/storage.ts") &
  typeof import("../src/song-data-editor.tsx") & { scrollPixelsPerSecond: typeof import("../src/music.ts").scrollPixelsPerSecond };

const seed = JSON.parse(readFileSync(new URL("../data/library.json", import.meta.url), "utf8")) as LibraryFile;

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${message}`);
  } else if (/^[DP]\d/.test(message)) console.log(`ok   ${message}`);
}
const near = (a: number, b: number, tolerance = 0.5) => Math.abs(a - b) <= tolerance;

async function loadApp(seedFile: LibraryFile): Promise<App> {
  const entry = `
    export * from "./src/scroll-timing.ts";
    export * from "./src/storage.ts";
    export * from "./src/song-data-editor.tsx";
    export { scrollPixelsPerSecond } from "./src/music.ts";
  `;
  const result = await build({
    stdin: { contents: entry, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
    plugins: [
      {
        name: "seed",
        setup(b) {
          b.onLoad({ filter: /library\.json$/ }, () => ({ contents: JSON.stringify(seedFile), loader: "json" }));
        },
      },
    ],
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-scroll-")), "app.mjs");
  writeFileSync(file, result.outputFiles[0].text);
  return import(`${pathToFileURL(file).href}?${Math.random()}`);
}

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
  },
});

let now = 0;
let frames: ((time: number) => void)[] = [];
Object.defineProperty(globalThis, "performance", { value: { now: () => now }, configurable: true });
Object.assign(globalThis, {
  requestAnimationFrame: (run: (time: number) => void) => frames.push(run),
  cancelAnimationFrame: () => {
    frames = [];
  },
});
function play(seconds: number) {
  const end = now + seconds * 1000;
  while (now < end - 1e-6 && frames.length) {
    now += 1000 / 60;
    const due = frames;
    frames = [];
    for (const run of due) run(now);
  }
}

/** A #sheet-scroll stand-in: 800px tall, chord section from 1000px to 4000px, page 5000px. */
class Sheet {
  scrollHeight = 5000;
  clientHeight = 800;
  top = 0;
  listeners = new Map<string, () => void>();
  get scrollTop() {
    return this.top;
  }
  set scrollTop(value: number) {
    this.top = Math.min(this.scrollHeight - this.clientHeight, Math.max(0, value));
    this.listeners.get("scroll")?.();
  }
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, listener);
  }
  removeEventListener(type: string) {
    this.listeners.delete(type);
  }
}
const SECTION = { start: 1000, end: 4000 - 800 };
const DISTANCE = SECTION.end - SECTION.start;

/** Frames 4 to 34 ms apart, and one in ten a stall of 120 to 520 ms. */
function playJittered(seconds: number, each: () => void) {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const end = now + seconds * 1000;
  while (now < end && frames.length) {
    now += random() < 0.1 ? 120 + random() * 400 : 4 + random() * 30;
    const due = frames;
    frames = [];
    for (const run of due) run(now);
    each();
  }
}

function scroller(app: App, start: Parameters<App["runScroll"]>[1]["current"], at = 0, time?: (frameMs: number) => number, band?: Parameters<App["runScroll"]>[7]) {
  const sheet = new Sheet();
  sheet.top = at;
  const motion = { current: start };
  const clock = { current: 0 };
  const stops: { reason: string; at: number }[] = [];
  const cancel = app.runScroll(sheet, motion, () => SECTION, clock, (reason) => {
    stops.push({ reason, at: now / 1000 });
    cancel();
  }, time, undefined, band);
  const startedAt = now / 1000;
  return { sheet, motion, clock, stops, startedAt, cancel, elapsed: () => now / 1000 - startedAt };
}

const app = await loadApp(seed);
const song = (id: number) => app.withSongData(seed.songs.find((item) => item.id === id) as Song, {});
const chain = song(10);
const take = song(5);
const half = song(13);

check(chain.officialRuntimeSec === 197 && chain.tempo === 78, "Chain Breaker has a 3:17 runtime at 78 BPM");

{
  const version = { name: "Band", bpm: 78, marks: [{ at: 0, progress: 0 }, { at: 60, progress: 0.5 }, { at: 100, progress: 1 }] };
  const live = (perfMs: number) => 1_731_560_412_345.678 + perfMs * (1 + 200e-6);
  let held: number | null = null;
  const band = (perfMs: number) => held ?? live(perfMs);
  const bandStart = band(now);
  const expected = () => {
    const sec = (band(now) - bandStart) / 1000;
    const progress = sec < 60 ? sec / 120 : Math.min(1, 0.5 + (sec - 60) / 80);
    return SECTION.start + DISTANCE * progress;
  };
  const run = scroller(app, app.scrollMotion(chain, version, null, 78, 100), SECTION.start, band);
  let worst = 0;
  let stalls = 0;
  let previous = now;
  playJittered(40, () => {
    worst = Math.max(worst, Math.abs(run.sheet.scrollTop - expected()));
    if (now - previous > 50) stalls += 1;
    previous = now;
  });
  check(stalls > 10 && worst < 0.01, `band time: the chart is where band time puts it on every frame, through ${stalls} stalled frames (worst ${worst.toFixed(4)} px)`);
  held = band(now);
  const heldAt = run.sheet.scrollTop;
  playJittered(5, () => (worst = Math.max(worst, Math.abs(run.sheet.scrollTop - heldAt))));
  check(worst < 0.01, "band time standing still holds the chart still");
  held = null;
  worst = 0;
  playJittered(20, () => (worst = Math.max(worst, Math.abs(run.sheet.scrollTop - expected()))));
  check(worst < 0.01 && run.stops.length === 0, `when band time moves again the chart is at the band's place on the next frame (worst ${worst.toFixed(4)} px)`);
  run.sheet.listeners.get("pointerdown")?.();
}

{
  const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100), SECTION.start + DISTANCE / 2);
  play(1);
  const before = run.clock.current;
  now += 5000;
  play(0.01);
  check(near(run.clock.current - before, 0.05, 1e-6), `solo: a 5 s gap between frames, as from a hidden tab, still moves the clock only 50 ms (moved ${((run.clock.current - before) * 1000).toFixed(1)} ms)`);
  run.sheet.listeners.get("pointerdown")?.();
}

{
  const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100));
  play(0.02);
  check(near(run.sheet.scrollTop, SECTION.start, 1), `even pace starts at the top of the chord section (at ${run.sheet.scrollTop})`);
  play(1.9);
  check(near(run.sheet.scrollTop, SECTION.start, 1), `even pace holds still for its first 2 seconds (at ${run.sheet.scrollTop})`);
  play(8.1);
  const speed = DISTANCE / 195;
  check(near(run.sheet.scrollTop, SECTION.start + speed * (run.elapsed() - 2)), `after the 2 s hold, even pace is section / (runtime - 2 s) px/s (${run.sheet.scrollTop.toFixed(1)} after ${run.elapsed().toFixed(2)}s)`);

  const before = run.sheet.scrollTop;
  run.motion.current = app.scrollMotion(chain, null, null, 117, 100);
  play(1);
  check(near(run.sheet.scrollTop - before, speed * 1.5), `117 BPM on a 78 BPM song moves 1.5x at once (${(run.sheet.scrollTop - before).toFixed(2)}px in 1s, want ${(speed * 1.5).toFixed(2)})`);

  const mid = run.sheet.scrollTop;
  run.motion.current = app.scrollMotion(chain, null, null, 78, 50);
  play(1);
  check(near(run.sheet.scrollTop - mid, speed * 0.5), "Scroll 50% halves the pace");
  check(chain.tempo === 78 && app.loadSongData("local/10").tempo === undefined, "the percent trim leaves the song's BPM alone");
}

{
  const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100));
  play(200);
  check(run.stops.length === 1 && run.stops[0].reason === "end", "even pace stops itself at the end of the chord section");
  check(near(run.stops[0].at - run.startedAt, 197, 0.1), `even pace reaches the end in the song's 197s (${(run.stops[0].at - run.startedAt).toFixed(2)}s)`);
  check(run.sheet.scrollTop === SECTION.end, "the end leaves the last chord line at the bottom of the view");
}

{
  const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100), SECTION.start + DISTANCE / 2);
  play(1);
  check(near(run.clock.current, 197 / 2 + 1, 0.05), `Scroll On mid-chart resumes from that spot (clock ${run.clock.current.toFixed(2)})`);
  run.sheet.listeners.get("pointerdown")?.();
  const grabbed = run.sheet.scrollTop;
  play(1);
  const underFinger = run.sheet.scrollTop;
  run.sheet.listeners.get("pointerup")?.();
  play(1);
  const after = run.sheet.scrollTop - grabbed;
  check(
    run.stops.length === 0 && underFinger === grabbed && near(after, DISTANCE / 197, 0.05),
    `D2 grabbing the sheet without moving it keeps Scroll on: the place holds under the finger and goes on from there on release (stops ${JSON.stringify(run.stops.map((stop) => stop.reason))}, held ${(underFinger - grabbed).toFixed(2)} px, then ${after.toFixed(2)} px in 1 s, want ${(DISTANCE / 197).toFixed(2)})`,
  );
}

{
  const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100), 1500);
  play(1);
  run.sheet.scrollTop = 200;
  play(1);
  const fromAbove = run.sheet.scrollTop - 200;
  run.sheet.scrollTop = 2600;
  play(0.01);
  const clockAt = run.clock.current;
  const before = now;
  play(1);
  const fromInside = run.sheet.scrollTop - 2600;
  const inside = ((DISTANCE / 197) * (now - before)) / 1000 + DISTANCE / 197 / 60;
  check(
    run.stops.length === 0 && near(fromAbove, DISTANCE / 197, 0.05) && near(clockAt, (197 * 1600) / DISTANCE + 1 / 60, 0.02) && near(fromInside, inside, 0.05),
    `D3 a manual scroll keeps Scroll on and goes on from the new top, above the chart and inside it (stops ${JSON.stringify(run.stops.map((stop) => stop.reason))}, from 200 moved ${fromAbove.toFixed(2)} px in 1 s, want ${(DISTANCE / 197).toFixed(2)}; from 2600 the clock reads ${clockAt.toFixed(2)} s and moved ${fromInside.toFixed(2)} px, want ${inside.toFixed(2)})`,
  );
}

{
  const even = app.evenPlan(chain)!;
  const grab = scroller(app, app.scrollMotion(chain, null, app.startTake(even, 78), 78, 100), SECTION.start);
  play(3);
  grab.sheet.listeners.get("pointerdown")?.();
  const wheel = scroller(app, app.scrollMotion(chain, null, app.startTake(even, 78), 78, 100), SECTION.start);
  play(3);
  wheel.sheet.scrollTop = wheel.sheet.scrollTop + 300;
  check(
    grab.stops.length === 1 && grab.stops[0].reason === "user" && wheel.stops.length === 1 && wheel.stops[0].reason === "user",
    `D7 a teach take still stops when the sheet is grabbed or scrolled by hand (grab ${JSON.stringify(grab.stops.map((stop) => stop.reason))}, scroll ${JSON.stringify(wheel.stops.map((stop) => stop.reason))})`,
  );
}

for (const missing of [take, half]) {
  const motion = app.scrollMotion(missing, null, null, null, 100);
  const runtime = missing.officialRuntimeSec!;
  check(missing.tempo === null && motion.kind === "timed" && motion.rate === 1 && motion.startAt(1, 0) === runtime, `${missing.title} has no BPM, so it is timed over its length, ${runtime} s`);
  const run = scroller(app, motion, SECTION.start);
  play(runtime / 2);
  const half = SECTION.start + (DISTANCE * (runtime / 2 - 2)) / (runtime - 2);
  check(near(run.sheet.scrollTop, half), `${missing.title} is half its time down the chart after the 2 s opening hold (${run.sheet.scrollTop.toFixed(1)}, want ${half.toFixed(1)})`);
  play(runtime / 2 + 1);
  check(run.stops.length === 1 && run.stops[0].reason === "end" && near(run.stops[0].at - run.startedAt, runtime, 0.1), `${missing.title} ends by itself at ${runtime} s`);
  const bottom = scroller(app, motion, SECTION.end);
  play(0.02);
  check(near(bottom.sheet.scrollTop, SECTION.start), "starting at the bottom of the chart restarts at its top");
  bottom.cancel();
}
const noRuntime = { ...chain, officialRuntimeSec: null };
const guessed = app.scrollMotion(noRuntime, null, null, 78, 100);
check(guessed.kind === "timed" && guessed.startAt(1, 0) === app.songPace(noRuntime)!.length, "a song with a BPM but no runtime is timed over the guess from its bars");

{
  const speed = DISTANCE / app.songPace(noRuntime)!.length;
  const run = scroller(app, guessed, 1500);
  const moves: string[] = [];
  const onFor = (label: string, from: number) => {
    play(1);
    const moved = run.sheet.scrollTop - from;
    if (!near(moved, speed, speed / 60 + 0.05)) moves.push(`${label} moved ${moved.toFixed(2)} px in 1 s`);
  };
  onFor("before the hand scroll", 1500);
  run.sheet.scrollTop = 2600;
  onFor("from the hand-scrolled top", 2600);
  run.sheet.listeners.get("pointerdown")?.();
  const grabbed = run.sheet.scrollTop;
  play(1);
  if (run.sheet.scrollTop !== grabbed) moves.push(`a still press moved it ${(run.sheet.scrollTop - grabbed).toFixed(2)} px`);
  run.sheet.listeners.get("pointerup")?.();
  onFor("after the still press", grabbed);
  run.sheet.listeners.get("pointerdown")?.();
  run.sheet.scrollTop = 600;
  play(0.5);
  if (run.sheet.scrollTop !== 600) moves.push(`under the finger it sat at ${run.sheet.scrollTop.toFixed(2)}, want 600`);
  run.sheet.listeners.get("pointerup")?.();
  onFor("after the drag and lift", 600);
  check(
    run.stops.length === 0 && moves.length === 0,
    `D8 the guessed pace (no runtime) keeps Scroll on through a hand scroll, a still press and a drag, and goes on from the new top at ${speed.toFixed(2)} px/s (stops ${JSON.stringify(run.stops.map((stop) => stop.reason))}${moves.length ? `; ${moves.join("; ")}` : ""})`,
  );
}

{
  const taught = { name: "Taught", bpm: 78, marks: [{ at: 0, progress: 0 }, { at: 60, progress: 0.5 }, { at: 100, progress: 1 }] };
  const kinds = [
    { label: "a taught version", motion: app.scrollMotion(chain, taught, null, 78, 100), pxPerSec: (top: number) => (top - SECTION.start < DISTANCE / 2 ? DISTANCE / 120 : DISTANCE / 80) },
    { label: "even pace at 110%", motion: app.atSpeed(app.scrollMotion(chain, null, null, 78, 100), 1.1), pxPerSec: () => (DISTANCE / 197) * 1.1 },
  ];
  const wrong: string[] = [];
  for (const { label, motion, pxPerSec } of kinds) {
    const run = scroller(app, motion, SECTION.start + DISTANCE / 10);
    const onFor = (move: string, from: number) => {
      play(1);
      const moved = run.sheet.scrollTop - from;
      const want = pxPerSec(from);
      if (!near(moved, want, want / 60 + 0.05)) wrong.push(`${label} ${move}: moved ${moved.toFixed(2)} px in 1 s, want ${want.toFixed(2)}`);
    };
    play(1);
    const hand = SECTION.start + DISTANCE * 0.25;
    run.sheet.scrollTop = hand;
    onFor("from the hand-scrolled top", hand);
    run.sheet.listeners.get("pointerdown")?.();
    const grabbed = run.sheet.scrollTop;
    play(1);
    if (run.sheet.scrollTop !== grabbed) wrong.push(`${label}: a still press moved it ${(run.sheet.scrollTop - grabbed).toFixed(2)} px`);
    run.sheet.listeners.get("pointerup")?.();
    onFor("after the still press", grabbed);
    const dragged = SECTION.start + DISTANCE * 0.75;
    run.sheet.listeners.get("pointerdown")?.();
    run.sheet.scrollTop = dragged;
    play(0.5);
    if (run.sheet.scrollTop !== dragged) wrong.push(`${label}: under the finger it sat at ${run.sheet.scrollTop.toFixed(2)}, want ${dragged}`);
    run.sheet.listeners.get("pointerup")?.();
    onFor("after the drag and lift", dragged);
    if (run.stops.length) wrong.push(`${label} stops ${JSON.stringify(run.stops.map((stop) => stop.reason))}`);
    run.cancel();
  }
  check(wrong.length === 0, `D9 a taught version and even pace at 110% keep Scroll on through a hand scroll, a still press and a drag, and go on from the new top at their own pace${wrong.length ? ` (${wrong.join("; ")})` : ""}`);
}

{
  const version = { name: "Held", bpm: 78, marks: [{ at: 0, progress: 0 }, { at: 40, progress: 0.5 }, { at: 60, progress: 0.5 }, { at: 100, progress: 1 }] };
  const pace = DISTANCE / 2 / 40;
  const wrong: string[] = [];
  for (const scrolled of [false, true]) {
    const label = scrolled ? "after a hand scroll" : "on a fresh run";
    const run = scroller(app, app.scrollMotion(chain, version, null, 78, 100), SECTION.start);
    if (scrolled) {
      play(10);
      run.sheet.scrollTop = SECTION.start + DISTANCE / 4;
      play(25);
    } else play(45);
    const tapped = run.sheet.scrollTop;
    run.sheet.listeners.get("pointerdown")?.();
    play(0.2);
    run.sheet.listeners.get("pointerup")?.();
    play(14.5);
    if (!near(run.sheet.scrollTop, tapped, 0.05)) wrong.push(`${label}: ${(run.sheet.scrollTop - tapped).toFixed(2)} px off the held spot 14.5 s after the lift, want 0`);
    play(1.5);
    const from = run.sheet.scrollTop;
    play(1);
    const moved = run.sheet.scrollTop - from;
    if (!near(moved, pace, pace / 60 + 0.05)) wrong.push(`${label}: moved ${moved.toFixed(2)} px in 1 s after the hold's end, want ${pace.toFixed(2)}`);
    if (run.stops.length) wrong.push(`${label} stops ${JSON.stringify(run.stops.map((stop) => stop.reason))}`);
    run.cancel();
  }
  check(wrong.length === 0, `D10 a solo still tap in a taught hold keeps the hold, then goes on at the version's pace${wrong.length ? ` (${wrong.join("; ")})` : ""}`);
}

{
  const speed = DISTANCE / 195;
  const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100));
  play(1);
  run.sheet.listeners.get("pointerdown")?.();
  play(0.2);
  run.sheet.listeners.get("pointerup")?.();
  play(0.7);
  const still = run.sheet.scrollTop - SECTION.start;
  play(0.5);
  const from = run.sheet.scrollTop;
  play(1);
  const moved = run.sheet.scrollTop - from;
  check(
    run.stops.length === 0 && near(still, 0, 0.05) && near(moved, speed, speed / 60 + 0.05),
    `D11 a solo still tap in even pace's 2 s opening hold keeps the rest of the hold (${still.toFixed(2)} px off the top 0.7 s after the lift, want 0; then ${moved.toFixed(2)} px in 1 s, want ${speed.toFixed(2)})`,
  );
}

let saved: ReturnType<App["finishTake"]>;
{
  const even = app.evenPlan(chain)!;
  let recording = app.startTake(even, 78);
  const motionFor = () => app.scrollMotion(chain, null, recording, 78, 100);
  const run = scroller(app, motionFor(), 2500);
  play(0.02);
  check(near(run.sheet.scrollTop, SECTION.start, 1), "teaching always starts from the top of the chord section");
  play(30);
  const holdAt = run.clock.current;
  recording = app.toggleHold(recording, holdAt);
  run.motion.current = motionFor();
  const heldPosition = run.sheet.scrollTop;
  play(8);
  check(near(run.sheet.scrollTop, heldPosition, 0.05), "Hold stops the scroll while teaching");
  recording = app.toggleHold(recording, run.clock.current);
  run.motion.current = motionFor();
  play(1);
  check(run.sheet.scrollTop > heldPosition + 5, "Continue moves it again");
  play(300);
  check(run.stops[0]?.reason === "end", "the take ends at the end of the chord section");
  check(near(run.stops[0].at - run.startedAt, 197 + 8, 0.2), `the take lasts the song plus the 8s hold (${(run.stops[0].at - run.startedAt).toFixed(2)}s)`);
  saved = app.finishTake(recording, run.clock.current);
  check(saved.bpm === 78 && saved.marks.length === 4, "the take saves its BPM and four marks");
  check(saved.marks.every((mark) => mark.progress >= 0 && mark.progress <= 1), "marks are fractions of the chord section, not pixels");
  check(near(saved.marks[1].at, 30, 0.05) && near(saved.marks[2].at - saved.marks[1].at, 8, 0.05), "marks are seconds at the taught BPM");
}

{
  const version = { name: "V1", ...saved };
  const holdStart = saved.marks[1].at;
  const holdEnd = saved.marks[2].at;
  const run = scroller(app, app.scrollMotion(chain, version, null, 78, 100));
  play(holdStart + 1);
  const held = run.sheet.scrollTop;
  play(holdEnd - holdStart - 2);
  check(near(run.sheet.scrollTop, held, 0.05), "playback holds where the player tapped Hold");
  play(2);
  check(run.sheet.scrollTop > held + 5, "playback continues where the player tapped Continue");
  play(300);
  check(near(run.stops[0].at - run.startedAt, saved.marks[3].at, 0.1), "playback reaches the end when the take did");

  const fast = scroller(app, app.scrollMotion(chain, version, null, 156, 100));
  play(holdStart / 2 + 0.5);
  const fastHeld = fast.sheet.scrollTop;
  play((holdEnd - holdStart) / 2 - 1);
  check(near(fast.sheet.scrollTop, fastHeld, 0.05), "at double BPM the hold starts at half the time");
  play(1);
  check(fast.sheet.scrollTop > fastHeld + 5, "at double BPM the hold ends at half the time");
  play(300);
  check(near(fast.stops[0].at - fast.startedAt, saved.marks[3].at / 2, 0.1), `taught timing stretches by taughtBpm/currentBpm (${(fast.stops[0].at - fast.startedAt).toFixed(2)}s)`);

  const marks = [{ at: 0, progress: 0 }, { at: 10, progress: 0.5 }, { at: 20, progress: 0.5 }, { at: 30, progress: 1 }];
  for (const offset of [-0.6, 0, 0.6]) {
    const spot = SECTION.start + DISTANCE / 2 + offset;
    const resume = scroller(app, app.scrollMotion(chain, { name: "Hold", bpm: 78, marks }, null, 78, 100), spot);
    play(0.5);
    check(resume.sheet.scrollTop > spot + 5, `Scroll On ${offset}px from a held spot moves on rather than waiting out the hold`);
  }
  const top = scroller(app, app.scrollMotion(chain, { name: "Intro", bpm: 78, marks: [{ at: 0, progress: 0 }, { at: 15, progress: 0 }, { at: 30, progress: 1 }] }, null, 78, 100), SECTION.start + 0.4);
  play(1);
  check(near(top.sheet.scrollTop, SECTION.start, 0.01), "Scroll On at the top still plays a held intro");
}

{
  // Seeded inputs: a sheet dragged or scrolled to a new top goes on from the progress at that top, and a band step puts
  // the clock on its fromSec, held until its startAt, then on at the song's pace. The model is the even plan's straight
  // line: 197 s from the chord section's top to its end.
  const SEED = 20261128;
  const COUNT = 500;
  let state = SEED;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const topAt = (sec: number) => SECTION.start + DISTANCE * Math.min(1, sec / 197);
  let worst = 0;
  let wrong = "";
  let drags = 0;
  let steps = 0;
  for (let i = 0; i < COUNT; i += 1) {
    const from = SECTION.start + random() * DISTANCE * 0.9;
    if (i % 2 === 0) {
      drags += 1;
      const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100), from);
      play(0.1 + random() * 2);
      const to = Math.round(SECTION.start + random() * (DISTANCE - 40));
      const byFinger = random() < 0.5;
      if (byFinger) run.sheet.listeners.get("pointerdown")?.();
      run.sheet.scrollTop = to;
      if (byFinger) {
        play(random() * 0.5);
        run.sheet.listeners.get("pointerup")?.();
      }
      const clockWant = (197 * (to - SECTION.start)) / DISTANCE;
      const clockOff = Math.abs(run.clock.current - clockWant);
      const before = now;
      play(0.2 + random() * 2);
      const topOff = Math.abs(run.sheet.scrollTop - topAt(clockWant + (now - before) / 1000));
      worst = Math.max(worst, topOff);
      if (!wrong && (clockOff > 1e-6 || topOff > 0.01 || run.stops.length)) wrong = `drag ${i}: to ${to}, clock off ${clockOff.toExponential(2)} s, top off ${topOff.toFixed(4)} px, stops ${run.stops.length}`;
      run.cancel();
    } else {
      steps += 1;
      let step: { key: string; fromSec: number; startAt: number } | null = null;
      const band = { step: () => step };
      const run = scroller(app, app.scrollMotion(chain, null, null, 78, 100), from, (perfMs) => perfMs, band);
      play(0.1 + random());
      const fromSec = Math.round(random() * 1900) / 10;
      const wait = 50 + random() * 2000;
      step = { key: `step ${i}`, fromSec, startAt: now + wait };
      play(Math.max(1 / 60, (wait * random()) / 1000));
      const heldOff = now < step.startAt ? Math.abs(run.clock.current - fromSec) : 0;
      play(wait / 1000 + 0.2 + random());
      const clockWant = fromSec + (now - step.startAt) / 1000;
      const clockOff = Math.abs(run.clock.current - clockWant);
      const topOff = Math.abs(run.sheet.scrollTop - topAt(clockWant));
      worst = Math.max(worst, topOff);
      if (!wrong && (heldOff > 1e-9 || clockOff > 1e-6 || topOff > 0.01 || run.stops.length)) wrong = `step ${i}: fromSec ${fromSec}, held off ${heldOff.toExponential(2)}, clock off ${clockOff.toExponential(2)} s, top off ${topOff.toFixed(4)} px, stops ${run.stops.length}`;
      run.cancel();
    }
  }
  check(!wrong, `P1 seeded loop, seed ${SEED}, ${COUNT} inputs (${drags} drag or scroll offsets, ${steps} band fromSec steps): the clock is the progress at the new top, or fromSec held to startAt, and the next top follows from there (worst ${worst.toFixed(4)} px${wrong ? `; first wrong: ${wrong}` : ""})`);
}

{
  check(app.nextVersionName([]) === "V1", "the first version is V1");
  const v1 = { name: "V1", ...saved };
  check(app.nextVersionName([v1]) === "V2", "the next is V2");
  check(app.nextVersionName([v1, { ...v1, name: "V3" }]) === "V4", "a rename to V3 is skipped");
  app.saveScrollVersions("local/10", { versions: [v1, { ...v1, name: "V2" }], selected: 1 });
  const loaded = app.loadScrollVersions("local/10");
  check(loaded.versions.length === 2 && loaded.selected === 1, "versions and the chosen one survive a reload");
  app.saveScrollVersions("local/10", { versions: loaded.versions.map((v, i) => (i === 0 ? { ...v, name: "Slow intro" } : v)), selected: 0 });
  check(app.loadScrollVersions("local/10").versions[0].name === "Slow intro", "a version can be renamed");
  app.saveScrollVersions("local/10", { ...app.loadScrollVersions("local/10"), selected: null });
  const reset = app.loadScrollVersions("local/10");
  check(reset.selected === null && reset.versions.length === 2, "reset goes back to the even pace and keeps the versions");
  check(app.scrollMotion(chain, null, null, 78, 100).startAt(0.5) === 197 / 2, "after reset the song plays the even pace");
  check(app.loadScrollVersions("local/11").versions.length === 0, "versions are per song");
  store.set("leadSheetsScrollVersions.10", JSON.stringify({ versions: [{ name: "bad", bpm: 78, marks: [{ at: 0, progress: 0 }] }, v1], selected: 7 }));
  const repaired = app.loadScrollVersions("local/10");
  check(repaired.versions.length === 1 && repaired.selected === null, "a broken saved version is dropped instead of breaking the song");
}

{
  check(app.parseRuntime("4:04") === 244 && app.parseRuntime("404") === null && app.parseRuntime("4:60") === null, "length reads m:ss");
  check(app.formatRuntime(197) === "3:17", "length shows as m:ss");
  const data = app.songDataFromForm(half, { runtime: "3:53", bpm: "96", timeSignature: "4/4" });
  check(JSON.stringify(data) === JSON.stringify({ tempo: 96 }), `only changed fields are saved (${JSON.stringify(data)})`);
  check(app.songDataFromForm(half, { runtime: "", bpm: "", timeSignature: "" })?.tempo === undefined, "blank fields keep the library's values");
  check(app.songDataFromForm(half, { runtime: "3:5", bpm: "", timeSignature: "" }) === null, "an unreadable length can't be saved");
  check(app.songDataFromForm(half, { runtime: "", bpm: "999", timeSignature: "" }) === null, "a BPM outside the metronome range can't be saved");

  app.saveSongData("local/13", data!);
  app.saveSongData("local/10", { officialRuntimeSec: 200, timeSignature: "6/8" });
  const updatedSeed = JSON.parse(JSON.stringify(seed)) as LibraryFile;
  const seedChain = updatedSeed.songs.find((item) => item.id === 10)!;
  seedChain.officialRuntimeSec = 190;
  seedChain.feel = "Updated feel";
  const reloaded = await loadApp(updatedSeed);
  const library = reloaded.loadLibrary();
  const edited = (id: number) => reloaded.withSongData(library.songs.find((item) => item.id === id)!, reloaded.loadSongData(`local/${id}`));
  check(edited(13).tempo === 96, "an entered BPM survives a reload");
  check(edited(10).officialRuntimeSec === 200 && edited(10).timeSignature === "6/8", "entered values beat a seed update");
  check(edited(10).feel === "Updated feel" && edited(10).tempo === 78, "fields not entered still follow the seed");
  check(reloaded.scrollMotion(edited(13), null, null, null, 100).kind === "timed", "No Half Steppin' scrolls timed once its BPM is entered");
  check(reloaded.evenPlan(edited(13))!.bpm === 96, "the entered BPM is the scroll's base BPM");
  reloaded.saveSongData("local/10", {});
  check(store.get("leadSheetsSongData.10") === undefined, "Use original removes the entry");
  check(reloaded.withSongData(library.songs.find((item) => item.id === 10)!, reloaded.loadSongData("local/10")).officialRuntimeSec === 190, "Use original goes back to the seed value");
}

{
  store.clear();
  const old = JSON.parse(JSON.stringify(seed)) as LibraryFile & { songs: Partial<Song>[] };
  for (const item of old.songs) delete item.officialRuntimeSec;
  (await loadApp(old as LibraryFile)).loadLibrary();
  const stored = JSON.parse(store.get("leadSheetsLibraryV2")!);
  stored.songs.push({ ...stored.songs[0], id: 99, title: "My own song" });
  store.set("leadSheetsLibraryV2", JSON.stringify(stored));
  const library = app.loadLibrary();
  check(library.songs.find((item) => item.id === 10)?.officialRuntimeSec === 197, "a library saved before runtimes picks them up from the seed");
  const own = library.songs.find((item) => item.id === 99);
  check(own != null && app.withSongData(own, {}).officialRuntimeSec === null, "a song saved without a runtime still loads, with no runtime");
}

if (failures) console.error(`${failures} scroll check(s) failed`);
else console.log("scroll ok: even pace over the runtime, BPM and percent scale it at once, teach holds and continues, BPM stretch, versions, entered song data, old behavior kept for missing data");
return failures;
}

// ==== Part 3, the U-SCROLL-SYNC model ================================================================================

async function scrollSyncModel(): Promise<number> {

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const seed = JSON.parse(readFileSync(join(ROOT, "data", "library.json"), "utf8")) as LibraryFile;
const css = stylesText();

type Timing = typeof import("../src/scroll-timing.ts");
type App = Timing & {
  SongControls: typeof import("../src/controls.tsx").SongControls;
  renderToStaticMarkup: typeof import("react-dom/server").renderToStaticMarkup;
  createElement: typeof import("react").createElement;
};

const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, String(value)),
    removeItem: (key: string) => void store.delete(key),
  },
});

async function loadApp(): Promise<App> {
  const entry = `
    export * from "./src/scroll-timing.ts";
    export { SongControls } from "./src/controls.tsx";
    export { renderToStaticMarkup } from "react-dom/server";
    export { createElement } from "react";
  `;
  const result = await build({
    stdin: { contents: entry, resolveDir: ROOT, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-scroll-sync-")), "app.mjs");
  writeFileSync(file, result.outputFiles[0].text);
  return import(`${pathToFileURL(file).href}?${Math.random()}`);
}

let failures = 0;
function test(name: string, run: () => void) {
  try {
    run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`);
  }
}
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

let now = 0;
let frames: ((time: number) => void)[] = [];
Object.defineProperty(globalThis, "performance", { value: { now: () => now }, configurable: true });
Object.assign(globalThis, {
  requestAnimationFrame: (run: (time: number) => void) => frames.push(run),
  cancelAnimationFrame: () => void (frames = []),
});
function play(seconds: number, each?: () => void) {
  const end = now + seconds * 1000;
  while (now < end - 1e-6 && frames.length) {
    now += 1000 / 60;
    const due = frames;
    frames = [];
    for (const run of due) run(now);
    each?.();
  }
}

/** Runs the app's scroll over a laid-out chart and records where the reading line is, in chart px, every frame. */
function perform(app: App, motion: ReturnType<Timing["scrollMotion"]>, song: Song, clientHeight: number, lines?: () => number[], chartTop = 1200) {
  const chart = layOut(song, chartTop);
  const sheet = new Sheet(clientHeight, chart.chartBottom + clientHeight);
  const ref = { current: motion };
  const clock = { current: 0 };
  const stops: string[] = [];
  const section = () => ({ start: chart.chartTop, end: chart.chartBottom - clientHeight, laid: () => chart.laid, ...(lines ? { lines } : {}) });
  const started = now;
  const seen: { t: number; top: number; clock: number }[] = [];
  const cancel = app.runScroll(sheet, ref, section, clock, (reason) => {
    stops.push(reason);
    cancel();
  });
  const run = (seconds: number) => play(seconds, () => seen.push({ t: (now - started) / 1000, top: sheet.scrollTop, clock: clock.current }));
  return { chart, sheet, ref, clock, stops, seen, run, cancel, elapsed: () => (now - started) / 1000 };
}

/** When the reading line (the sheet's middle) first reaches `y`, in seconds since Scroll On. */
function crossing(seen: { t: number; top: number }[], clientHeight: number, y: number): number {
  return seen.find((frame) => frame.top + clientHeight / 2 >= y)?.t ?? Infinity;
}

const app = await loadApp();
const fireAway = { ...seed.songs.find((song) => song.title === "Fire Away")!, ref: "local/1" } as Song;
/** Fire Away with its length blank: every line lasts its bars at 116 BPM, as `expectedLines(FIRE_AWAY)` has them. */
const fireAwayBlank: Song = { ...fireAway, officialRuntimeSec: null };

/**
 * Fire Away as it is played, read off the chart: the intro is two lines of four bars, and it is "the same pattern as
 * the verse start", so every sung line is four bars of 3/4. The last chorus is sung twice, and the outro is the
 * four chorus bars "| F#m | E | A | D E |" once.
 */
const FIRE_AWAY = {
  bpm: 116,
  beatsPerBar: 3,
  bars: [[4, 4], [4, 4], [4, 4], [4, 4, 4, 4], [4, 4], [4, 4], [4, 4, 4, 4], [4]],
  plays: [1, 1, 1, 1, 1, 1, 2, 1],
};
const beat = 60 / FIRE_AWAY.bpm;

/** Each line's start and length in seconds, from bars × beats per bar × 60 / BPM, summed in play order. */
function expectedLines(spec: { bpm: number; beatsPerBar: number; bars: number[][]; plays: number[] }) {
  const bar = (spec.beatsPerBar * 60) / spec.bpm;
  let at = 0;
  return spec.bars.flatMap((section, s) =>
    section.map((bars, line) => {
      const length = bars * bar * spec.plays[s];
      const each = { section: s, line, start: at, length, mid: at + length / 2 };
      at += length;
      return each;
    }),
  );
}

test("a known song layout reaches screen center at the expected beat times within one beat", () => {
  assert(fireAway.tempo === 116 && fireAway.timeSignature.startsWith("3/4"), "Fire Away is 116 BPM in 3/4");
  const expected = expectedLines(FIRE_AWAY);
  assert(expected.length === fireAway.body.flatMap((section) => section.lines).length, "the expected plan covers every chart line");
  const clientHeight = 700;
  const outro = expected.at(-1)!;
  assert(Math.abs(outro.start - 88 * 3 * beat) < 1e-9, "the outro starts 88 bars in, after the doubled last chorus");
  // With the length blank each line comes at its BPM time. With the length on, every line's time is stretched to fill it.
  for (const [song, stretch] of [[fireAwayBlank, 1], [fireAway, fireAway.officialRuntimeSec! / (outro.start + outro.length)]] as const) {
    const run = perform(app, app.scrollMotion(song, null, null, 116, 100), song, clientHeight);
    run.run((outro.start + outro.length) * stretch + 5);
    const wrong: string[] = [];
    for (const line of expected) {
      const box = run.chart.boxes.find((each) => each.section === line.section && each.line === line.line)!;
      const at = crossing(run.seen, clientHeight, (box.top + box.bottom) / 2);
      const heading = fireAway.body[line.section].heading.split(/\s+[(—]/)[0];
      if (Math.abs(at - line.mid * stretch) > beat) wrong.push(`${heading} line ${line.line + 1} centered at ${at.toFixed(2)} s, want ${(line.mid * stretch).toFixed(2)} s`);
    }
    assert(wrong.length === 0, `every Fire Away line is centered within one beat (${beat.toFixed(3)} s) of its time, stretched ${stretch.toFixed(3)} times: ${wrong.join("; ")}`);
    assert(run.stops.length === 1 && run.stops[0] === "end", `the scroll ends by itself once the song is sung (${run.stops.join(",")})`);
  }

  const mixed: Song = {
    ...fireAway,
    title: "Mixed bars",
    tempo: 90,
    timeSignature: "4/4",
    officialRuntimeSec: null,
    body: [
      { heading: "INTRO", lines: [{ bars: "| C | G |" }, { bars: "| Am | F | C | G | Am | F |" }, { bars: "| C |" }] },
      { heading: "VERSE", lines: [{ chords: "C            G", lyrics: "Short line here" }, { note: "Sing this one softly" }, { chords: "Am", lyrics: "Another line" }] },
      { heading: "TAG", lines: [{ bars: "| F | G | C | C | F | G | C | C |" }] },
    ],
  };
  const mixedLines = expectedLines({ bpm: 90, beatsPerBar: 4, bars: [[2, 6, 1], [2, 0, 2], [8]], plays: [1, 1, 1] });
  const mixedRun = perform(app, app.scrollMotion(mixed, null, null, 90, 100), mixed, clientHeight);
  mixedRun.run(mixedLines.at(-1)!.start + mixedLines.at(-1)!.length + 5);
  const off: string[] = [];
  for (const line of mixedLines.filter((each) => each.length > 0)) {
    const box = mixedRun.chart.boxes.find((each) => each.section === line.section && each.line === line.line)!;
    const at = crossing(mixedRun.seen, clientHeight, (box.top + box.bottom) / 2);
    if (Math.abs(at - line.mid) > 60 / 90) off.push(`${mixed.body[line.section].heading} line ${line.line + 1} at ${at.toFixed(2)} s, want ${line.mid.toFixed(2)} s`);
  }
  assert(off.length === 0, `lines of 1, 2, 6 and 8 bars in one chart each get their own length, not a section average: ${off.join("; ")}`);
});

const CHORD_VIEW_PILL = /<div[^>]* role="radiogroup"[^>]* aria-label="Chord view"[^>]*>[\s\S]*?<\/div>/;

function offersAlbumOrRadio(html: string): boolean {
  return /album|radio/i.test(html.replace(CHORD_VIEW_PILL, (pill) => pill.replace(/ role="radio(group)?"/g, "")));
}

test("the pace comes from the song alone; there is no album or radio-edit choice", () => {
  const clientHeight = 700;
  const centers = (runtime: number | null) => {
    const song = { ...fireAway, officialRuntimeSec: runtime };
    const run = perform(app, app.scrollMotion(song, null, null, 116, 100), song, clientHeight);
    run.run(90);
    run.cancel();
    return run.chart.boxes.slice(0, 8).map((box) => crossing(run.seen, clientHeight, (box.top + box.bottom) / 2));
  };
  const show = (times: number[]) => times.map((at) => at.toFixed(2)).join(", ");
  const own = centers(null);
  const mids = expectedLines(FIRE_AWAY).slice(0, 8).map((line) => line.mid);
  assert(own.every((at, i) => Math.abs(at - mids[i]) <= beat), `a song with a BPM and no recorded length still gets the song's own pace (${show(own)}, want ${show(mids)})`);
  const guess = 92 * 3 * beat;
  for (const length of [244, 180]) {
    const at = centers(length);
    assert(at.every((each, i) => Math.abs(each - (own[i] * length) / guess) < 0.05), `a ${length} s length moves every line by the one share ${(length / guess).toFixed(3)} (${show(at)}, from ${show(own)})`);
  }
  const picker = /album|radio/i;
  const names = Object.keys(app).filter((name) => picker.test(name));
  assert(names.length === 0, `scroll-timing exports no album or radio-edit choice (${names.join(", ")})`);
  const html = app.renderToStaticMarkup(app.createElement(app.SongControls, controlsProps(true)));
  assert(!offersAlbumOrRadio(html), "the song controls offer no album or radio-edit choice");
  const pill = html.match(CHORD_VIEW_PILL)?.[0] ?? "";
  assert(pill !== "", "the song controls hold the Chord view pill this case sets aside");
  const planted: [string, string][] = [
    ["a Pace radio group with Full and Short", `${html}<div role="radiogroup" aria-label="Pace"><button role="radio" aria-checked="true">Full</button><button role="radio" aria-checked="false">Short</button></div>`],
    ["a Radio edit button", `${html}<button type="button">Radio edit</button>`],
    ["an Album part inside the Chord view pill", html.replace(pill, () => pill.replace(/<\/div>$/, () => `<button type="button" role="radio" aria-checked="false">Album</button></div>`))],
    ["a second group also named Chord view", html.replace(pill, () => pill + pill)],
  ];
  for (const [name, markup] of planted) assert(offersAlbumOrRadio(markup), `${name} still counts as an album or radio-edit choice`);
});

test("the current lyric+chord line is at the vertical midpoint, with lines ahead below and lines just played above", () => {
  const expected = expectedLines(FIRE_AWAY);
  for (const clientHeight of [520, 700, 940]) {
    const run = perform(app, app.scrollMotion(fireAwayBlank, null, null, 116, 100), fireAwayBlank, clientHeight);
    run.run(expected[9].mid + 1);
    run.cancel();
    const wrong: string[] = [];
    for (const line of expected.slice(0, 10)) {
      const i = run.chart.boxes.findIndex((each) => each.section === line.section && each.line === line.line);
      const box = run.chart.boxes[i];
      const frame = run.seen.reduce((best, each) => (Math.abs(each.t - line.mid) < Math.abs(best.t - line.mid) ? each : best));
      const reading = frame.top + clientHeight / 2;
      const center = (box.top + box.bottom) / 2;
      if (Math.abs(center - reading) > 2) wrong.push(`line ${i + 1}'s center is ${(center - frame.top).toFixed(1)} px down a ${clientHeight} px sheet`);
      if (i > 0 && run.chart.boxes[i - 1].bottom > reading) wrong.push(`line ${i} (just played) is not above the middle`);
      if (run.chart.boxes[i + 1] && run.chart.boxes[i + 1].top < reading) wrong.push(`line ${i + 2} (ahead) is not below the middle`);
    }
    assert(wrong.length === 0, `at ${clientHeight} px the line being sung sits at ${clientHeight / 2} px: ${wrong.join("; ")}`);
  }
});

/**
 * Windows with Song info closed: the chart's first line is `firstLine` px down a sheet `clientHeight` px tall, above
 * its middle. Opening Song info drops the chart `infoOpens` px.
 */
const ABOVE_MIDDLE = [
  { name: "360 x 740", clientHeight: 444, firstLine: 207, infoOpens: 1102 },
  { name: "390 x 844", clientHeight: 548, firstLine: 207, infoOpens: 1035 },
  { name: "1280 x 800", clientHeight: 554, firstLine: 192, infoOpens: 473 },
];

test("chart above middle: sung line reaches and holds the middle", () => {
  const expected = expectedLines(FIRE_AWAY);
  const songEnd = expected.at(-1)!.start + expected.at(-1)!.length;
  for (const { name, clientHeight, firstLine } of ABOVE_MIDDLE) {
    const middle = clientHeight / 2;
    const run = perform(app, app.scrollMotion(fireAwayBlank, null, null, 116, 100), fireAwayBlank, clientHeight, undefined, firstLine - ROWS.heading);
    run.run(songEnd + 5);
    run.cancel();
    const first = run.chart.boxes[0].top;
    assert(first < middle, `${name}: the first line starts ${first} px down, above the middle at ${middle} px`);

    const opening = run.seen.filter((frame) => frame.t <= 2.5);
    const still = opening.filter((frame, i) => frame.top <= (opening[i - 1]?.top ?? 0));
    assert(opening.length > 100 && still.length === 0, `${name}: the sheet moves on every frame from Scroll On, with no hold (${still.length} of ${opening.length} frames in the first 2.5 s did not move, the first ${still[0]?.t.toFixed(2)} s in)`);

    // At half the song's pace the sung line drops 1 px for every 2 px of chart sung, so it is on the middle once the
    // song is twice the opening gap down the chart.
    const reached = first + 2 * (middle - first);
    const lines = expected.map((line, i) => {
      const box = run.chart.boxes.find((each) => each.section === line.section && each.line === line.line)!;
      const frame = run.seen.reduce((best, each) => (Math.abs(each.t - line.mid) < Math.abs(best.t - line.mid) ? each : best));
      const center = (box.top + box.bottom) / 2;
      return { label: `line ${i + 1}`, center, shown: center - frame.top };
    });
    const easing = lines.filter((line) => line.center < reached);
    const held = lines.filter((line) => line.center >= reached);
    assert(easing.length >= 1 && held.length >= 10, `${name}: the chart has lines sung before the middle is reached and after (${easing.length} before, ${held.length} after)`);

    const offPace = easing.filter((line) => Math.abs(line.shown - (first + line.center) / 2) > 2).map((line) => `${line.label}'s center is ${line.shown.toFixed(1)} px down, want ${((first + line.center) / 2).toFixed(1)} px`);
    assert(offPace.length === 0, `${name}: while the sung line eases down to the middle the sheet moves at half the song's pace: ${offPace.join("; ")}`);
    const [arriving, ...later] = held;
    assert(Math.abs(arriving.shown - middle) <= 2, `${name}: the sung line reaches the middle by ${arriving.label}, the first one centered past ${reached} px (its center is ${arriving.shown.toFixed(1)} px down a ${clientHeight} px sheet)`);
    const drifted = later.filter((line) => Math.abs(line.shown - middle) > 2).map((line) => `${line.label}'s center is ${line.shown.toFixed(1)} px down`);
    assert(drifted.length === 0, `${name}: every later line's center is at ${middle} px at its time, to the song's end: ${drifted.join("; ")}`);
  }
});

test("chart moved mid-scroll: sung line stays where an untouched scroll has it", () => {
  const expected = expectedLines(FIRE_AWAY);
  const songEnd = expected.at(-1)!.start + expected.at(-1)!.length;
  for (const { name, clientHeight, firstLine, infoOpens } of ABOVE_MIDDLE) {
    const start = () => perform(app, app.scrollMotion(fireAwayBlank, null, null, 116, 100), fireAwayBlank, clientHeight, undefined, firstLine - ROWS.heading);
    const still = start();
    still.run(songEnd + 5);
    still.cancel();

    const moved = start();
    moved.run(1);
    const opened = moved.seen.length;
    // Song info opens. The chart and all below it drop, and Song info scrolls the sheet as far, so the row being read stays put.
    const { chart, sheet } = moved;
    chart.chartTop += infoOpens;
    chart.chartBottom += infoOpens;
    for (const part of chart.laid) {
      part.heading.top += infoOpens;
      for (const row of part.rows) row.top += infoOpens;
    }
    sheet.scrollHeight += infoOpens;
    sheet.scrollTop += infoOpens;
    moved.run(songEnd + 5);
    moved.cancel();

    assert(opened > 0 && moved.seen.length === still.seen.length, `${name}: the moved scroll ends when the untouched one does (${moved.seen.length} frames, untouched ${still.seen.length})`);
    const off = moved.seen.slice(opened).map((frame, i) => ({ t: frame.t, px: frame.top - infoOpens - still.seen[opened + i].top }));
    assert(Math.abs(off[0].px) <= 2, `${name}: on the frame after Song info opens the row being read stays put (it is ${off[0].px.toFixed(1)} px from where an untouched scroll has it)`);
    const worst = off.reduce((most, each) => (Math.abs(each.px) > Math.abs(most.px) ? each : most));
    assert(Math.abs(worst.px) <= 2, `${name}: to the song's end every row is within 2 px of where an untouched scroll has it (${worst.px.toFixed(1)} px off, ${worst.t.toFixed(2)} s in)`);
  }
});

test("plus and minus change the pace in small steps during playback without a jump", () => {
  assert(typeof app.stepSpeed === "function", "scroll-timing exports stepSpeed");
  assert(typeof app.atSpeed === "function", "scroll-timing exports atSpeed");
  const up = app.stepSpeed(1, 1);
  const down = app.stepSpeed(1, -1);
  assert(Math.abs(up - 1.05) < 1e-9 && Math.abs(down - 0.95) < 1e-9, `one tap is 5% (+ ${up}, − ${down})`);
  let fast = 1;
  let slow = 1;
  for (let i = 0; i < 40; i += 1) {
    fast = app.stepSpeed(fast, 1);
    slow = app.stepSpeed(slow, -1);
  }
  assert(Math.abs(fast - 1.5) < 1e-9 && Math.abs(slow - 0.5) < 1e-9, `the speed stays between 50% and 150% (${slow} to ${fast})`);
  let walk = 1;
  for (let i = 0; i < 7; i += 1) walk = app.stepSpeed(walk, 1);
  for (let i = 0; i < 7; i += 1) walk = app.stepSpeed(walk, -1);
  assert(walk === 1, `seven taps up and seven down land back on 100% exactly (${walk})`);

  const clientHeight = 700;
  const base = app.scrollMotion(fireAway, null, null, 116, 100);
  const run = perform(app, base, fireAway, clientHeight);
  run.run(40);
  const steps = (from: number) => run.seen.slice(from + 1).map((frame, i) => frame.top - run.seen[from + i].top);
  const before = run.seen.length;
  const clockBefore = run.clock.current;
  run.ref.current = app.atSpeed(base, up);
  run.run(20);
  const around = steps(before - 30).slice(0, 60);
  const typical = around.slice(0, 25).reduce((sum, step) => sum + step, 0) / 25;
  const worst = Math.max(...around.map((step) => Math.abs(step)));
  assert(worst < Math.max(2, typical * 3), `the sheet moves on smoothly through the tap (largest frame step ${worst.toFixed(2)} px, typical ${typical.toFixed(2)} px)`);
  const moved = run.clock.current - clockBefore;
  assert(Math.abs(moved - 20 * 1.05) < 0.05, `after + the song's clock runs 5% faster (${moved.toFixed(3)} s of song in 20 s)`);
  const mark = run.seen.length;
  const clockMid = run.clock.current;
  run.ref.current = app.atSpeed(base, app.stepSpeed(app.stepSpeed(up, -1), -1));
  run.run(20);
  const back = steps(mark - 30).slice(0, 60);
  assert(Math.max(...back.map((step) => Math.abs(step))) < Math.max(2, typical * 3), "two taps of − also move on without a jump");
  assert(Math.abs(run.clock.current - clockMid - 20 * 0.95) < 0.05, `and slow the song's clock to 95% (${(run.clock.current - clockMid).toFixed(3)} s in 20 s)`);
  assert(run.stops.length === 0, "speed taps never stop the scroll");
  run.cancel();

  const paced = app.scrollMotion({ ...fireAway, tempo: null }, null, null, null, 100);
  const sped = app.atSpeed(paced, 1.1);
  assert(paced.kind === "timed" && sped.kind === "timed" && paced.rate === 1 && Math.abs(sped.rate - 1.1) < 1e-9 && Math.abs(sped.sung!.rate - 1.1) < 1e-9, "a song with no BPM speeds its clock by the same factor");
});

function controlsProps(scrolling: boolean) {
  const none = () => {};
  return {
    keyLabel: "A major",
    onTransposeDown: none,
    onTransposeUp: none,
    onOriginalKey: none,
    notation: "notes" as const,
    onNotation: none,
    scrolling,
    onToggleScroll: none,
    onScrollSheet: none,
    onMetronome: none,
  };
}

/** The declarations of every rule whose selector list names `selector` exactly, outside @media blocks too. */
function rules(selector: string): string[] {
  const found: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(",").map((each) => each.trim());
    if (selectors.includes(selector)) found.push(match[2]);
  }
  return found;
}
const px = (declarations: string[], property: string) =>
  declarations.map((each) => each.match(new RegExp(`(?:^|;|\\s)${property}:\\s*(\\d+)px`))?.[1]).filter(Boolean).map(Number);

test("the speed buttons are at least 48 px and reachable while scrolling", () => {
  const on = app.renderToStaticMarkup(app.createElement(app.SongControls, controlsProps(true)));
  const off = app.renderToStaticMarkup(app.createElement(app.SongControls, controlsProps(false)));
  const group = on.match(/<div class="scroll-speed"[^>]*>([\s\S]*?)<\/div>/);
  assert(group, "Scroll: On shows the speed group");
  assert(!off.includes("scroll-speed"), "Scroll: Off hides it, so the bar at rest is unchanged");
  assert(/^Scroll: On$/.test(on.match(/<button[^>]*class="scroll-pill is-on"[^>]*>(?:<svg[\s\S]*?<\/svg>)?([^<]*)<\/button>/)?.[1]?.trim() ?? ""), "the Scroll pill still reads Scroll: On");
  const buttons = [...group[1].matchAll(/<button([^>]*)>/g)].map((each) => each[1]);
  const slower = buttons.find((each) => /aria-label="Scroll slower"/.test(each));
  const faster = buttons.find((each) => /aria-label="Scroll faster"/.test(each));
  assert(slower && faster, `the group has Scroll slower and Scroll faster buttons (${buttons.length} buttons)`);
  const classOf = (attrs: string) => attrs.match(/class="([^"]*)"/)?.[1].split(/\s+/) ?? [];
  for (const attrs of [slower, faster]) {
    const sizes = classOf(attrs).flatMap((name) => {
      const found = rules(`.${name}`);
      return [...px(found, "width"), ...px(found, "min-width")].concat(px(found, "height"), px(found, "min-height"));
    });
    const widths = classOf(attrs).flatMap((name) => [...px(rules(`.${name}`), "width"), ...px(rules(`.${name}`), "min-width")]);
    const heights = classOf(attrs).flatMap((name) => [...px(rules(`.${name}`), "height"), ...px(rules(`.${name}`), "min-height")]);
    assert(sizes.length > 0 && Math.max(...widths) >= 48 && Math.max(...heights) >= 48, `${attrs.match(/aria-label="([^"]*)"/)?.[1]} is at least 48 × 48 px (widths ${widths.join("/")}, heights ${heights.join("/")})`);
  }
  const groupRules = rules(".scroll-speed");
  assert(groupRules.some((each) => /position:\s*fixed/.test(each)), "the group is fixed on screen, so it stays in reach while the sheet scrolls under it");
  const hidden = [...css.matchAll(/([^{}]+)\{([^{}]*display:\s*none[^{}]*)\}/g)].filter((match) => /scroll-speed/.test(match[1]));
  assert(hidden.length === 0, `no rule hides the group, folded bar included (${hidden.map((match) => match[1].trim()).join(" | ")})`);
});

test("a learned song (Learn timings) keeps following its learned marks", () => {
  const clientHeight = 700;
  const sectionsAt = [3, 15, 27, 39, 64, 76, 88, 120];
  const learned = {
    name: "V1",
    bpm: 116,
    marks: [{ at: 0, progress: 0 }, { at: 150, progress: 1 }],
    learned: { beatsPerBar: 3, downbeat: 3 * beat, beats: [], sections: fireAway.body.map((section, i) => ({ heading: section.heading, at: sectionsAt[i] })), vocals: [] },
  };
  const motion = app.scrollMotion(fireAway, learned, null, 116, 100);
  assert(motion.kind === "learned", `a learned version plays by its headings (${motion.kind})`);
  const chart = layOut(fireAway, 1200);
  const headings = chart.laid.map((section) => section.heading.top);
  const run = perform(app, motion, fireAway, clientHeight, () => [...headings, chart.chartBottom].map((top) => top - app.READING_LINE));
  run.run(152);
  const wrong: string[] = [];
  sectionsAt.forEach((at, i) => {
    const frame = run.seen.find((each) => each.clock >= at)!;
    const line = headings[i] - frame.top;
    if (Math.abs(line - app.READING_LINE) > 1.5) wrong.push(`${fireAway.body[i].heading.split(/\s+[(—]/)[0]} at ${line.toFixed(1)} px`);
  });
  assert(wrong.length === 0, `each heading lands on the learned reading line (${app.READING_LINE} px) at its learned time, not the computed pace: ${wrong.join("; ")}`);

  const taught = { name: "V2", bpm: 116, marks: [{ at: 0, progress: 0 }, { at: 60, progress: 0.3 }, { at: 90, progress: 0.3 }, { at: 150, progress: 1 }], tempo: [{ at: 0, bpm: 116 }, { at: 90, bpm: 120 }] };
  const timed = app.scrollMotion(fireAway, taught, null, 116, 100);
  const held = perform(app, timed, fireAway, clientHeight);
  held.run(75);
  const { start, end } = { start: held.chart.chartTop, end: held.chart.chartBottom - clientHeight };
  const want = start + (end - start) * 0.3;
  assert(Math.abs(held.sheet.scrollTop - want) < 1, `a taught version with a tempo map holds where its marks hold (${held.sheet.scrollTop.toFixed(1)} px, want ${want.toFixed(1)} px)`);
  held.cancel();
});

test("a hand scroll, a still press and a drag keep a sung or learned scroll on, and it goes on from the new top at the song's pace", () => {
  const clientHeight = 700;
  const center = clientHeight / 2;
  const wrong: string[] = [];
  type Run = ReturnType<typeof perform>;
  /** Seconds until the reading line, `line` px down the view, reaches chart px `y`. */
  const until = (run: Run, line: number, y: number, seconds: number) => {
    const at = run.elapsed();
    run.run(seconds);
    const frame = run.seen.find((each) => each.t > at && each.top + line >= y);
    return frame ? frame.t - at : Infinity;
  };
  const still = (run: Run, label: string) => {
    const grabbed = run.sheet.scrollTop;
    run.sheet.listeners.get("pointerdown")?.();
    run.run(1);
    if (run.sheet.scrollTop !== grabbed) wrong.push(`${label}: a still press moved it ${(run.sheet.scrollTop - grabbed).toFixed(2)} px`);
    run.sheet.listeners.get("pointerup")?.();
  };
  const drag = (run: Run, label: string, top: number) => {
    run.sheet.listeners.get("pointerdown")?.();
    run.sheet.handScroll(top);
    run.run(1);
    if (run.sheet.scrollTop !== top) wrong.push(`${label}: under the finger it sat at ${run.sheet.scrollTop.toFixed(1)}, want ${top.toFixed(1)}`);
    run.sheet.listeners.get("pointerup")?.();
  };

  const lines = expectedLines(FIRE_AWAY);
  /** Fire Away's bars run 142.76 s at 116 BPM and its length is 244 s, so with the length on they pass this much slower. */
  const slowed = (lines.at(-1)!.start + lines.at(-1)!.length) / fireAway.officialRuntimeSec!;
  const sungKinds: { label: string; motion: ReturnType<typeof app.scrollMotion>; kind: string; speed: number }[] = [
    { label: "sung", motion: app.scrollMotion(fireAway, null, null, 116, 100), kind: "timed", speed: slowed },
    { label: "sung at 110%", motion: app.atSpeed(app.scrollMotion(fireAway, null, null, 116, 100), 1.1), kind: "timed", speed: 1.1 * slowed },
    { label: "sung on the guess (no runtime)", motion: app.scrollMotion(fireAwayBlank, null, null, 116, 100), kind: "timed", speed: 1 },
  ];
  for (const { label, motion, kind, speed } of sungKinds) {
    assert(motion.kind === kind && "sung" in motion && motion.sung, `Fire Away ${label} plays its sung pace on the ${kind} motion (got ${motion.kind})`);
    const sung = perform(app, motion, fireAway, clientHeight);
    sung.run(10);
    const midOf = (i: number) => {
      const box = sung.chart.boxes.find((each) => each.section === lines[i].section && each.line === lines[i].line)!;
      return (box.top + box.bottom) / 2;
    };
    const sungFrom = (move: string, i: number, act: () => void) => {
      act();
      const want = (lines[i + 1].mid - lines[i].mid) / speed;
      const took = until(sung, center, midOf(i + 1), want + 5);
      if (Math.abs(took - want) > beat) wrong.push(`${label} ${move}: the next line reached the middle after ${took.toFixed(2)} s, want ${want.toFixed(2)} s`);
    };
    sungFrom("hand scroll", 9, () => sung.sheet.handScroll(midOf(9) - center));
    sungFrom("still press", 10, () => {
      sung.sheet.handScroll(midOf(10) - center);
      still(sung, label);
    });
    sungFrom("drag", 3, () => drag(sung, label, midOf(3) - center));
    if (sung.stops.length) wrong.push(`${label} stops ${JSON.stringify(sung.stops)}`);
    sung.cancel();
  }

  const sectionsAt = [3, 15, 27, 39, 64, 76, 88, 120];
  const version = {
    name: "V1",
    bpm: 116,
    marks: [{ at: 0, progress: 0 }, { at: 150, progress: 1 }],
    learned: { beatsPerBar: 3, downbeat: 3 * beat, beats: [], sections: fireAway.body.map((section, i) => ({ heading: section.heading, at: sectionsAt[i] })), vocals: [] },
  };
  const learnedMotion = app.scrollMotion(fireAway, version, null, 116, 100);
  assert(learnedMotion.kind === "learned", `a learned version plays by its headings (${learnedMotion.kind})`);
  const chart = layOut(fireAway, 1200);
  const headings = chart.laid.map((section) => section.heading.top);
  const learned = perform(app, learnedMotion, fireAway, clientHeight, () => [...headings, chart.chartBottom].map((top) => top - app.READING_LINE));
  learned.run(10);
  const learnedFrom = (label: string, i: number, move: () => void) => {
    move();
    const want = sectionsAt[i + 1] - sectionsAt[i];
    const took = until(learned, app.READING_LINE, headings[i + 1], want + 5);
    if (Math.abs(took - want) > 0.1) wrong.push(`learned ${label}: the next heading reached the reading line after ${took.toFixed(2)} s, want ${want.toFixed(2)} s`);
  };
  learnedFrom("hand scroll", 4, () => learned.sheet.handScroll(headings[4] - app.READING_LINE));
  learnedFrom("still press", 5, () => {
    learned.sheet.handScroll(headings[5] - app.READING_LINE);
    still(learned, "learned");
  });
  learnedFrom("drag", 1, () => drag(learned, "learned", headings[1] - app.READING_LINE));
  if (learned.stops.length) wrong.push(`learned stops ${JSON.stringify(learned.stops)}`);
  learned.cancel();

  assert(wrong.length === 0, wrong.join("; "));
});

test("the live speed stays out of a Learn take: at 110%, a take's clock still runs on the song's time", () => {
  const even = app.evenPlan(fireAway)!;
  const take = app.startTake(even, 116);
  const motion = app.atSpeed(app.scrollMotion(fireAway, null, take, 116, 100), app.stepSpeed(app.stepSpeed(1, 1), 1));
  const run = perform(app, motion, fireAway, 700);
  run.run(20);
  run.cancel();
  assert(Math.abs(run.clock.current - 20) < 0.05, `20 s of a take is 20 s on its clock, so its marks land on the song's time (${run.clock.current.toFixed(3)} s)`);
  const held = app.toggleHold(take, run.clock.current);
  const want = app.takeProgress(take, 20);
  assert(Math.abs(held.marks.at(-1)!.progress - want) < 0.001, `a Hold tapped 20 s in marks where the song is at 20 s (${held.marks.at(-1)!.progress.toFixed(4)}, want ${want.toFixed(4)})`);
});

/** When the song's own pace ends: its sections' seconds, summed. */
const paceEnd = (song: Song) => app.songPace(song)!.sections.reduce((end, section) => end + section.length, 0);

test("a bar has the beats of a time signature that stands for the whole song", () => {
  const riff = (timeSignature: string): Song => ({ ...fireAway, tempo: 60, timeSignature, officialRuntimeSec: null, body: [{ heading: "RIFF", lines: [{ bars: "| E | E |" }] }] });
  const beats = (timeSignature: string) => paceEnd(riff(timeSignature)) / 2;
  const wrong = [
    ["4/4", 4],
    ["7/4", 7],
    ["3/4 — waltz, count 1-2-3", 3],
    ["6/8 (felt in two)", 6],
    ["7/4 on the verse riff — count 7, not 4", 4],
    ["", 4],
  ].filter(([signature, want]) => beats(signature as string) !== want).map(([signature, want]) => `"${signature}" gives ${beats(signature as string)} beats, want ${want}`);
  assert(wrong.length === 0, `a leading N/M alone or before an aside sets the bar; one that names a part of the song does not: ${wrong.join("; ")}`);
});

test("every built-in song's own pace ends on its recorded length", () => {
  const timed = seed.songs.filter((song) => (song.officialRuntimeSec ?? 0) > 0) as Song[];
  assert(timed.length >= 15 && timed.some((song) => song.tempo === null), `the library has songs with a recorded length, some with no BPM (${timed.length})`);
  const off = timed
    .map((song) => ({ title: song.title, by: paceEnd(song) - song.officialRuntimeSec! }))
    .filter((each) => Math.abs(each.by) > 1e-9)
    .map((each) => `${each.title} ${each.by.toFixed(3)} s`);
  assert(off.length === 0, `every song's lines add up to its recording: ${off.join("; ")}`);
  const brown = seed.songs.find((song) => song.title === "Brown Eyed Girl")! as Song;
  const intro = app.songPace(brown)!.sections[0];
  const bar = (4 * 60) / brown.tempo!;
  const want = (8 * bar * brown.officialRuntimeSec!) / paceEnd({ ...brown, officialRuntimeSec: null });
  assert(want < 8 * bar && Math.abs(intro.length - want) < 1e-9, `the bars a chart counts shrink with its guessed lines (Brown Eyed Girl intro ${intro.length.toFixed(2)} s, want ${want.toFixed(2)} s)`);
});

const builtIn = (title: string) => seed.songs.find((song) => song.title === title)! as Song;

test("Jumper's CHORUS — repeat holds its one bar line for a full chorus, not three bars", () => {
  const jumper = builtIn("Jumper");
  const repeat = jumper.body[2];
  assert(/^CHORUS — repeat$/.test(repeat.heading) && repeat.lines.length === 1 && /full chorus/.test(repeat.lines[0].bars ?? ""), `Jumper's third section is the one-line repeat (${repeat.heading})`);
  const pace = app.songPace(jumper)!;
  const chorus = pace.sections[0].length;
  const { at, length } = pace.sections[2];
  assert(Math.abs(length - chorus) < 1e-9, `the repeat lasts as long as the opening chorus (${length.toFixed(2)} s, want ${chorus.toFixed(2)} s)`);
  const clientHeight = 700;
  const jumperBeat = 60 / jumper.tempo!;
  const run = perform(app, app.scrollMotion(jumper, null, null, jumper.tempo, 100), jumper, clientHeight);
  run.run(at + chorus + 10);
  run.cancel();
  const box = (section: number) => run.chart.boxes.find((each) => each.section === section && each.line === 0)!;
  const held = crossing(run.seen, clientHeight, (box(2).top + box(2).bottom) / 2);
  assert(Math.abs(held - (at + chorus / 2)) < jumperBeat, `the repeat's bar line is on the middle halfway through the chorus (${held.toFixed(2)} s, want ${(at + chorus / 2).toFixed(2)} s)`);
  const verse = crossing(run.seen, clientHeight, (box(3).top + box(3).bottom) / 2);
  const want = at + chorus + pace.sections[3].lines[0].length / 2;
  assert(Math.abs(verse - want) < jumperBeat, `VERSE 2's first line is on the middle only after the chorus (${verse.toFixed(2)} s, want ${want.toFixed(2)} s)`);
});

/**
 * Every built-in section that writes a repeat or a direction in place of its music. A stand-in lasts as long as the
 * section it names times its plays; a bar line's "(x4)" plays the bars before it four times. A section that writes
 * its own bars, as "same chords as the chorus" or "Repeat the chorus chords | F#m | E | A | D E |", keeps them.
 */
const STANDS_IN: { title: string; section: number; plays: number; times: number }[] = [
  { title: "Jumper", section: 2, plays: 0, times: 1 },
  { title: "Jumper", section: 6, plays: 0, times: 3 },
  { title: "The Middle", section: 4, plays: 2, times: 2 },
  { title: "The Middle", section: 7, plays: 2, times: 2 },
  { title: "Say It Ain't So", section: 5, plays: 2, times: 1 },
  { title: "Neon Moon", section: 4, plays: 2, times: 1 },
  { title: "To The Table", section: 8, plays: 3, times: 1 },
];
const WRITTEN_BARS: { title: string; section: number; line: number; bars: number }[] = [
  { title: "Jumper", section: 4, line: 0, bars: 12 },
  { title: "Possum Kingdom", section: 0, line: 0, bars: 8 },
  { title: "Possum Kingdom", section: 3, line: 2, bars: 8 },
  { title: "East to West", section: 0, line: 0, bars: 6 },
  { title: "To The Table", section: 6, line: 2, bars: 13 },
  { title: "Fire Away", section: 7, line: 0, bars: 4 },
  { title: "Neon Moon", section: 5, line: 0, bars: 4 },
  { title: "Born on the Bayou", section: 5, line: 1, bars: 4 },
];

test("every built-in repeat or direction lasts as long as the music it stands for", () => {
  const wrong: string[] = [];
  for (const { title, section, plays, times } of STANDS_IN) {
    const pace = app.songPace(builtIn(title))!;
    const got = pace.sections[section].length;
    const want = pace.sections[plays].length * times;
    if (Math.abs(got - want) > 1e-9) wrong.push(`${title} "${builtIn(title).body[section].heading}" ${got.toFixed(2)} s, want ${times} × "${builtIn(title).body[plays].heading}" = ${want.toFixed(2)} s`);
  }
  for (const { title, section, line, bars } of WRITTEN_BARS) {
    const song: Song = { ...builtIn(title), officialRuntimeSec: null };
    const bar = paceEnd({ ...song, body: [{ heading: "ONE BAR", lines: [{ bars: "| C |" }] }] });
    const got = app.songPace(song)!.sections[section].lines[line].length / bar;
    if (Math.abs(got - bars) > 1e-9) wrong.push(`${title} "${song.body[section].heading}" line ${line + 1} is ${got.toFixed(2)} bars, want ${bars}`);
  }
  assert(wrong.length === 0, wrong.join("; "));
});

if (failures) console.error(`${failures} scroll-sync check(s) failed`);
else console.log("scroll-sync: all checks passed");
return failures;
}

// ==== The run ========================================================================================================

let failed = 0;
// check:timing-autoscroll imports the laid-out chart above, and must not start this run.
const parts = basename(process.argv[1] ?? "") === "check-timing-autoscroll.ts" ? [] : ([
  ["ux-scroll-sync", uxScrollSync],
  ["scroll", scrollModel],
  ["scroll-sync", scrollSyncModel],
] as const);
for (const [name, part] of parts) {
  try {
    failed += await part();
  } catch (error) {
    failed += 1;
    console.error(`FAIL the ${name} part stopped: ${error instanceof Error ? error.stack : String(error)}`);
  }
}
if (parts.length) process.exit(failed ? 1 : 0);
