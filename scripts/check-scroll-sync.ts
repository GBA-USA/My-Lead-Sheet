/**
 * U-SCROLL-SYNC: auto-scroll paced from the song itself, the line being sung at the middle of the sheet, and live
 * − / + speed. Pure model checks with no browser: the app's modules are bundled with esbuild and driven with a fake
 * scroller, fake frames and a chart laid out by hand. Paths go through fileURLToPath so this runs on Windows and Linux.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { LibraryFile, Song } from "../src/types.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const seed = JSON.parse(readFileSync(join(ROOT, "data", "library.json"), "utf8")) as LibraryFile;
const css = readFileSync(join(ROOT, "src", "styles.css"), "utf8");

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

/** One song line as the test lays it out: the box its rows fill, in px down the scroller. */
interface LineBox {
  section: number;
  line: number;
  top: number;
  bottom: number;
}

const ROW = { heading: 34, pair: 52, chordsOnly: 26, bars: 28, lyric: 28, note: 44 };
const TOKEN = /[^\s|]+/g;

/**
 * Lays a song's chart out the way the sheet draws it on a phone `columns` characters wide: a heading per section, a
 * chord+lyric line wraps into one `.pair` per `columns` characters (each holding the chords that start in it), a bar
 * line into `.bars` rows the same way, a lyric-only line is one `.lyric-only`, a note one `.chart-note`.
 */
function layOut(song: Song, chartTop: number, columns = 35) {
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

class Sheet {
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
  const run = perform(app, app.scrollMotion(fireAway, null, null, 116, 100), fireAway, clientHeight);
  run.run(expected.at(-1)!.start + expected.at(-1)!.length + 5);
  const wrong: string[] = [];
  for (const line of expected) {
    const box = run.chart.boxes.find((each) => each.section === line.section && each.line === line.line)!;
    const at = crossing(run.seen, clientHeight, (box.top + box.bottom) / 2);
    const heading = fireAway.body[line.section].heading.split(/\s+[(—]/)[0];
    if (Math.abs(at - line.mid) > beat) wrong.push(`${heading} line ${line.line + 1} centered at ${at.toFixed(2)} s, want ${line.mid.toFixed(2)} s`);
  }
  assert(wrong.length === 0, `every Fire Away line is centered within one beat (${beat.toFixed(3)} s) of its time: ${wrong.join("; ")}`);
  const outro = expected.at(-1)!;
  assert(Math.abs(outro.start - 88 * 3 * beat) < 1e-9, "the outro starts 88 bars in, after the doubled last chorus");
  assert(run.stops.length === 1 && run.stops[0] === "end", `the scroll ends by itself once the song is sung (${run.stops.join(",")})`);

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
    run.run(60);
    run.cancel();
    return run.chart.boxes.slice(0, 8).map((box) => crossing(run.seen, clientHeight, (box.top + box.bottom) / 2).toFixed(3));
  };
  const album = centers(244);
  assert(album.every((at) => at !== "Infinity"), `the first eight lines reach the middle in the first minute (${album.join(", ")})`);
  assert(JSON.stringify(centers(180)) === JSON.stringify(album), "a shorter recorded length does not change when a line is centered");
  assert(JSON.stringify(centers(null)) === JSON.stringify(album), "a song with a BPM and no recorded length still gets the song's own pace");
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
    const run = perform(app, app.scrollMotion(fireAway, null, null, 116, 100), fireAway, clientHeight);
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
    const run = perform(app, app.scrollMotion(fireAway, null, null, 116, 100), fireAway, clientHeight, undefined, firstLine - ROW.heading);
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
    const start = () => perform(app, app.scrollMotion(fireAway, null, null, 116, 100), fireAway, clientHeight, undefined, firstLine - ROW.heading);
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
  assert(paced.kind === "pace" && sped.kind === "pace" && Math.abs(sped.pxPerSec - paced.pxPerSec * 1.1) < 1e-9, "a song with no BPM speeds its page scroll by the same factor");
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
  const noRuntime = { ...fireAway, officialRuntimeSec: null };
  const sungKinds: { label: string; motion: ReturnType<typeof app.scrollMotion>; kind: string; speed: number }[] = [
    { label: "sung", motion: app.scrollMotion(fireAway, null, null, 116, 100), kind: "timed", speed: 1 },
    { label: "sung at 110%", motion: app.atSpeed(app.scrollMotion(fireAway, null, null, 116, 100), 1.1), kind: "timed", speed: 1.1 },
    { label: "sung on page speed (no runtime)", motion: app.scrollMotion(noRuntime, null, null, 116, 100), kind: "pace", speed: 1 },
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

/** When the song's own pace ends, in seconds at its BPM. */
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

test("every built-in song's own pace ends by its recording's end", () => {
  const timed = seed.songs.filter((song) => (song.tempo ?? 0) > 0 && (song.officialRuntimeSec ?? 0) > 0);
  assert(timed.length >= 10, `the library has songs with a BPM and a recorded length (${timed.length})`);
  const over = timed
    .map((song) => ({ title: song.title, ratio: paceEnd(song) / song.officialRuntimeSec! }))
    .filter((each) => each.ratio > 1.05)
    .map((each) => `${each.title} ${each.ratio.toFixed(2)}`);
  assert(over.length === 0, `no song's pace runs more than 5% past its recording: ${over.join("; ")}`);
  const brown = seed.songs.find((song) => song.title === "Brown Eyed Girl")!;
  const intro = app.songPace(brown)!.sections[0];
  const bar = (4 * 60) / brown.tempo!;
  assert(Math.abs(intro.length - 8 * bar) < 1e-9, `the bars a chart counts keep their length when its guessed lines shrink (Brown Eyed Girl intro ${intro.length.toFixed(2)} s, want ${(8 * bar).toFixed(2)} s)`);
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
    const song = builtIn(title);
    const bar = paceEnd({ ...song, officialRuntimeSec: null, body: [{ heading: "ONE BAR", lines: [{ bars: "| C |" }] }] });
    const got = app.songPace(song)!.sections[section].lines[line].length / bar;
    if (Math.abs(got - bars) > 1e-9) wrong.push(`${title} "${song.body[section].heading}" line ${line + 1} is ${got.toFixed(2)} bars, want ${bars}`);
  }
  assert(wrong.length === 0, wrong.join("; "));
});

if (failures) {
  console.error(`${failures} scroll-sync check(s) failed`);
  process.exit(1);
}
console.log("scroll-sync: all checks passed");
