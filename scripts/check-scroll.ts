import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { LibraryFile, Song } from "../src/types.ts";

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
  check(motion.kind === "pace" && motion.pxPerSec === app.scrollPixelsPerSecond(null, 100), `${missing.title} has no BPM, so it keeps the old 90 BPM page speed`);
  const run = scroller(app, motion, 100);
  play(2);
  check(near(run.sheet.scrollTop, 100 + 22.5 * run.elapsed()), `${missing.title} scrolls the whole page at 22.5px/s as before (${run.sheet.scrollTop.toFixed(1)})`);
  const bottom = scroller(app, motion, 4200);
  play(0.02);
  check(bottom.sheet.scrollTop < 10, "starting at the bottom of the page still restarts at the top");
}
const noRuntime = { ...chain, officialRuntimeSec: null };
check(app.scrollMotion(noRuntime, null, null, 78, 100).kind === "pace", "a song with a BPM but no runtime keeps the old page speed");

{
  const speed = app.scrollPixelsPerSecond(78, 100);
  const run = scroller(app, app.scrollMotion(noRuntime, null, null, 78, 100), 1500);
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
    `D8 page speed (no runtime) keeps Scroll on through a hand scroll, a still press and a drag, and goes on from the new top at ${speed.toFixed(2)} px/s (stops ${JSON.stringify(run.stops.map((stop) => stop.reason))}${moves.length ? `; ${moves.join("; ")}` : ""})`,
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

if (failures) {
  console.error(`${failures} scroll check(s) failed`);
  process.exit(1);
}
console.log("scroll ok: even pace over the runtime, BPM and percent scale it at once, teach holds and continues, BPM stretch, versions, entered song data, old behavior kept for missing data");
