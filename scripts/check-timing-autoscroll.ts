/**
 * Song timing's Min : Sec length and auto-scroll that lasts exactly that long (Brian's two Preview fixes).
 *   P1 to P7   the length fields: split, join, refuse, and the sheet mounted in a fake DOM.
 *   T1 to T14  the timing math, on the fake sheet check:scroll-sync lays out.
 *   B1 to B7   headless Chrome: the sheet at five widths in two themes, entry with no colon, and real scrolls timed on
 *              the page's own frame clock. About 7 minutes, 233 s of it the 3:53 song played through.
 * Set SHOTS to a folder to pick where B1's screenshots go (default artifacts/). Name cases to run only those:
 * `node --experimental-strip-types scripts/check-timing-autoscroll.ts P7 B2`.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { LibraryFile, Song, SongData } from "../src/types.ts";
import { returningPhone } from "./app-page.ts";
import { layOut, Sheet } from "./check-scroll-sync.ts";
import { openSite, type Site } from "./chrome.ts";
import { fakeDom, type FakeElement } from "./fake-dom.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as LibraryFile;
const js = (value: unknown) => JSON.stringify(value);
const picked = process.argv.slice(2);

let failures = 0;
async function test(id: string, name: string, run: () => void | Promise<void>) {
  if (picked.length && !picked.includes(id)) return;
  try {
    await run();
    console.log(`ok   ${id} ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${id} ${name}\n     ${error instanceof Error ? error.message : String(error)}`);
  }
}
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
const same = (got: unknown, want: unknown, what: string) => assert(js(got) === js(want), `${what}: got ${js(got)}, want ${js(want)}`);

type App = typeof import("../src/song-data-editor.tsx") &
  typeof import("../src/song-timing-form.tsx") &
  typeof import("../src/scroll-timing.ts") & {
    scrollPixelsPerSecond: typeof import("../src/music.ts").scrollPixelsPerSecond;
    createElement: (type: unknown, props?: object) => unknown;
    createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
  };

async function loadApp(): Promise<App> {
  const entry = `
    export * from "./src/song-data-editor.tsx";
    export * from "./src/song-timing-form.tsx";
    export * from "./src/scroll-timing.ts";
    export { scrollPixelsPerSecond } from "./src/music.ts";
    export { createElement } from "react";
    export { createRoot } from "react-dom/client";
  `;
  const result = await build({
    stdin: { contents: entry, resolveDir: root, loader: "tsx" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-timing-autoscroll-")), "app.mjs");
  writeFileSync(file, result.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

/** Sets globals the app reads, and gives back a way to put the real ones back before the browser cases. */
function swapGlobals(values: Record<string, unknown>): () => void {
  const before = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  return () => {
    for (const [name, old] of before) {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
}

const app = await loadApp();
const builtIn = (id: number) => seed.songs.find((song) => song.id === id)! as Song;
/** 3:53 with no BPM. */
const NO_HALF_STEPPIN = 13;
/** The id of a song a case makes for itself. */
const OWN = 902;

// ==== The length fields ==============================================================================================

const blankLength: Song = { ...builtIn(NO_HALF_STEPPIN), officialRuntimeSec: null };
const lengthOf = (min: string, sec: string, original = blankLength): SongData | null =>
  app.songDataFromForm(original, { runtime: app.joinRuntime(min, sec), bpm: "", timeSignature: "" });

await test("P1", "a stored length splits into Min and Sec", () => {
  const got = [233, 59, 3601, 123.5, null].map((seconds) => app.splitRuntime(seconds));
  same(got.map(({ min, sec }) => [min, sec]), [["3", "53"], ["0", "59"], ["60", "01"], ["2", "04"], ["", ""]], "233, 59, 3601, 123.5 and no length");
});

await test("P2", "Min and Sec join into seconds, a blank beside a filled field is 0", () => {
  const pairs = [["3", "53"], ["3", "5"], ["4", ""], ["", "45"], ["99", "59"]];
  same(pairs.map(([min, sec]) => app.parseRuntime(app.joinRuntime(min, sec))), [233, 185, 240, 45, 5999], "seconds");
});

await test("P3", "both fields blank keep the library's length", () => {
  const data = lengthOf("", "", builtIn(NO_HALF_STEPPIN));
  assert(data !== null && !("officialRuntimeSec" in data), `Save writes no length of its own (${js(data)})`);
});

await test("P4", "0:00 is refused", () => {
  same([["0", "0"], ["0", ""], ["", "0"], ["00", "00"]].map(([min, sec]) => lengthOf(min, sec)), [null, null, null, null], "every zero length");
});

await test("P5", "seconds over 59 are refused, not turned into minutes", () => {
  same(["60", "75", "99"].map((sec) => lengthOf("3", sec)), [null, null, null], "3:60, 3:75 and 3:99");
});

await test("P6", "every whole second from 0:01 to 99:59 survives the round trip", () => {
  const wrong: number[] = [];
  for (let seconds = 1; seconds <= 5999; seconds += 1) {
    const { min, sec } = app.splitRuntime(seconds);
    if (app.parseRuntime(app.joinRuntime(min, sec)) !== seconds) wrong.push(seconds);
  }
  assert(wrong.length === 0, `${wrong.length} lengths changed, the first ${wrong.slice(0, 5).join(", ")}`);
});

await test("P7", "the sheet takes digits in Minutes and Seconds, Enter goes on to Seconds, and Save stores 3:53", async () => {
  const dom = fakeDom();
  // React decides as it loads whether the page has input events, so this case loads the app with the fake page in place.
  Object.assign(dom.document, { oninput: null });
  const restore = swapGlobals({ window: { document: dom.document, HTMLIFrameElement: class {}, setTimeout, clearTimeout }, document: dom.document });
  const app = await loadApp();
  const settle = async () => {
    for (let i = 0; i < 10; i += 1) await new Promise((done) => setImmediate(done));
  };
  /** Sends an event down and back up the tree, as a browser does. Returns whether the app called preventDefault. */
  const fire = async (target: FakeElement, type: string, extra: object = {}) => {
    const path: FakeElement[] = [];
    for (let node: FakeElement | null = target; node; node = node.parentNode) path.push(node);
    const event = {
      type, target, bubbles: true, cancelable: true, defaultPrevented: false, timeStamp: 0,
      preventDefault() { event.defaultPrevented = true; },
      stopPropagation() {},
      ...extra,
    };
    for (const [nodes, capture] of [[[...path].reverse(), true], [path, false]] as const) {
      for (const node of nodes) node.listeners.filter((each) => each.type === type && each.capture === capture).forEach((each) => each.run(event));
    }
    await settle();
    return event.defaultPrevented;
  };
  const saved: SongData[] = [];
  const page = app.createRoot(dom.container);
  const elements = () => dom.container.elements;
  const attribute = (el: FakeElement, name: string) => [...el.attributes].find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1] ?? null;
  const field = (name: string) => {
    const found = elements().find((el) => el.nodeName === "INPUT" && el.getAttribute("aria-label") === name);
    assert(found, `an input named ${name}`);
    return found;
  };
  const put = async (name: string, text: string) => {
    field(name).value = text;
    await fire(field(name), "input");
  };
  const shown = () => [field("Minutes").value, field("Seconds").value];
  const save = () => elements().find((el) => el.nodeName === "BUTTON" && el.textContent === "Save")!;
  const invalid = () => ["Minutes", "Seconds"].map((name) => field(name).getAttribute("aria-invalid") === "true");
  const hint = () => {
    const id = field("Seconds").getAttribute("aria-describedby");
    return id ? (elements().find((el) => el.getAttribute("id") === id)?.textContent ?? "missing") : "";
  };
  try {
    page.render(app.createElement(app.SongDataEditor, { song: blankLength, original: blankLength, onSave: (data: SongData) => saved.push(data), onClose() {} }));
    await settle();
    const group = elements().find((el) => el.getAttribute("role") === "group" && el.elements.includes(field("Minutes")));
    assert(group && group.elements.includes(field("Seconds")), "Minutes and Seconds share one group");
    same(elements().find((el) => el.getAttribute("id") === group.getAttribute("aria-labelledby"))?.textContent, "Length", "the group's name");
    for (const name of ["Minutes", "Seconds"]) {
      same(["inputMode", "pattern", "maxLength", "autoComplete"].map((each) => attribute(field(name), each)), ["numeric", "[0-9]*", "2", "off"], `${name} keypad, pattern, longest and autocomplete`);
    }
    same(["Minutes", "Seconds"].map((name) => attribute(field(name), "enterKeyHint")), ["next", "done"], "the keyboard's action key");

    await put("Minutes", "a3:b");
    same(shown(), ["3", ""], "a3:b typed in Minutes");
    dom.document.activeElement = field("Minutes");
    assert(await fire(field("Minutes"), "keydown", { key: "Enter" }), "Enter on Minutes does not submit the form");
    assert(dom.document.activeElement === field("Seconds") && saved.length === 0, "Enter on Minutes goes to Seconds and saves nothing");
    assert(!(await fire(field("Seconds"), "keydown", { key: "Enter" })), "Enter on Seconds is left to submit the form");

    await put("Seconds", "75");
    same([invalid(), hint(), save().hasAttribute("disabled")], [[false, true], "Seconds go from 0 to 59.", true], "3:75");
    await put("Minutes", "0");
    await put("Seconds", "0");
    same([invalid(), hint(), save().hasAttribute("disabled")], [[true, true], "Enter a length above 0:00, or clear both to use the original.", true], "0:00");
    await put("Seconds", "");
    await put("Minutes", "");
    same([invalid(), hint(), save().hasAttribute("disabled")], [[false, false], "", false], "both blank");

    for (const [name, text] of [["Minutes", "4:05"], ["Seconds", "5.06"], ["Minutes", "6 07"]]) {
      dom.document.activeElement = null;
      await put(name, text);
      const [min, sec] = text.split(/\D/);
      same(shown(), [min, sec], `${text} in ${name}`);
      assert(dom.document.activeElement === field("Seconds"), `${text} in ${name} leaves the cursor in Seconds`);
    }
    await put("Minutes", "12");
    dom.document.activeElement = field("Minutes");
    assert(await fire(field("Minutes"), "keydown", { key: ":" }), "a colon after a full Minutes is taken as the separator");
    assert(dom.document.activeElement === field("Seconds"), "and goes on to Seconds");
    assert(await fire(field("Minutes"), "paste", { clipboardData: { getData: () => " 3:53 " } }), "a pasted length is taken whole");
    same(shown(), ["3", "53"], "3:53 pasted in Minutes");

    await put("Seconds", "5");
    await fire(field("Seconds"), "focusout");
    same(shown(), ["3", "05"], "one digit of seconds after leaving the field");
    await put("Seconds", "53");
    await fire(elements().find((el) => el.nodeName === "FORM")!, "submit");
    same(saved, [{ officialRuntimeSec: 233 }], "what Save stores");
  } finally {
    page.unmount();
    await settle();
    restore();
  }
});

// ==== The timing math ================================================================================================

const near = (got: number, want: number, within: number, what: string) => assert(Math.abs(got - want) <= within, `${what}: got ${got.toFixed(3)}, want ${want.toFixed(3)} within ${within}`);
type Lines = Song["body"][number]["lines"];
const songOf = (body: Song["body"], values: Partial<Song> = {}): Song => ({ ...builtIn(NO_HALF_STEPPIN), ref: `local/${OWN}`, id: OWN, title: "Timed", tempo: null, officialRuntimeSec: null, timeSignature: "4/4", body, ...values });
const paceOf = (song: Song) => {
  const pace = app.songPace(song);
  assert(pace, `${song.title} has a pace`);
  return pace;
};
const total = (song: Song) => paceOf(song).sections.flatMap((section) => section.lines).reduce((sum, line) => sum + line.length, 0);
/** A 4/4 bar at 90 BPM, and the 2-bar phrase a sung line lasts there. */
const BAR = (4 * 60) / 90;
const PHRASE = 2;
const SUNG = { chords: "C", lyrics: "la" };
/** How many 4/4 bars each section lasts in a song with no BPM and no length. */
const barsOf = (body: Song["body"]) => paceOf(songOf(body)).sections.map((section) => Math.round((section.length / BAR) * 1e6) / 1e6);

let now = 0;
let frames: ((time: number) => void)[] = [];
/** Runs the app's scroll over a chart on the fake sheet, 60 frames a second, with `below` px under the chart. */
function perform(song: Song, options: { clientHeight?: number; below?: number; laid?: boolean; bpm?: number | null } = {}) {
  const { clientHeight = 700, below = 96, laid = true, bpm = null } = options;
  const run = { chart: layOut(song, 300), seen: [] as { t: number; top: number; clock: number }[], stops: [] as { reason: string; t: number }[] };
  const sheet = new Sheet(clientHeight, run.chart.chartBottom + below);
  const clock = { current: 0 };
  const started = now;
  const cancel = app.runScroll(
    sheet,
    { current: app.scrollMotion(song, null, null, bpm, 100) },
    () => ({ start: run.chart.chartTop, end: run.chart.chartBottom - sheet.clientHeight, laid: () => (laid ? run.chart.laid : []) }),
    clock,
    (reason) => {
      run.stops.push({ reason, t: (now - started) / 1000 });
      cancel();
    },
  );
  const play = (seconds: number) => {
    for (const end = now + seconds * 1000; now < end - 1e-6 && frames.length; ) {
      now += 1000 / 60;
      const due = frames;
      frames = [];
      for (const each of due) each(now);
      run.seen.push({ t: (now - started) / 1000, top: sheet.scrollTop, clock: clock.current });
    }
  };
  return Object.assign(run, { sheet, play, cancel, limit: () => sheet.scrollHeight - sheet.clientHeight });
}

const NAMES = ["VERSE 1", "CHORUS A", "VERSE 2", "CHORUS B", "VERSE 3", "CHORUS C", "VERSE 4", "CHORUS D"];
/** Eight sections of an 8-bar line and five sung lines, 144 bars in all, much taller than any screen. */
const LONG: Song["body"] = NAMES.map((heading) => ({ heading, lines: [{ bars: "| C | G | Am | F | C | G | Am | F |" }, ...Array.from({ length: 5 }, () => ({ chords: "C       G", lyrics: "A line of the song here" }))] }));
const LONG_BARS = NAMES.flatMap(() => [8, 2, 2, 2, 2, 2]);
const LONG_TOTAL = LONG_BARS.reduce((sum, bars) => sum + bars, 0);

const restoreFrames = swapGlobals({
  performance: { now: () => now },
  requestAnimationFrame: (run: (time: number) => void) => frames.push(run),
  cancelAnimationFrame: () => void (frames = []),
});

await test("T1", "No Half Steppin', 3:53 and no BPM, lasts 233 s by its bars", () => {
  const song = builtIn(NO_HALF_STEPPIN);
  assert(song.tempo === null && song.officialRuntimeSec === 233, "the library's 3:53 song has no BPM");
  near(total(song), 233, 1e-9, "its lines add up");
  const want = [43.35, 54.19, 32.51, 37.93, 32.51, 32.51];
  paceOf(song).sections.forEach((section, i) => near(section.length, want[i], 0.01, song.body[i].heading));
});

await test("T2", "Fire Away's guess stretches to its 4:04, every line by one share", () => {
  const song = builtIn(1);
  const bars = [[4, 4], [4, 4], [4, 4], [4, 4, 4, 4], [4, 4], [4, 4], [8, 8, 8, 8], [4]];
  const bar = (3 * 60) / 116;
  near(total(song), 244, 1e-9, "its lines add up");
  paceOf(song).sections.forEach((section, s) => section.lines.forEach((line, l) => near(line.length, (bars[s][l] * bar * 244) / (92 * bar), 1e-9, `${song.body[s].heading} line ${l + 1}`)));
});

await test("T3", "Brown Eyed Girl's guess shrinks to its 3:03, counted bars with the rest", () => {
  const song = builtIn(16);
  const guess = total({ ...song, officialRuntimeSec: null });
  near(guess, 245, 1, "the guess from its bars at 149 BPM");
  near(total(song), 183, 1e-9, "its lines add up");
  near(paceOf(song).sections[0].length, (8 * 4 * 60) / 149 * (183 / guess), 1e-9, "the 8-bar intro takes 8 bars' share");
});

await test("T4", "with the length blank, a song lasts its bars at its BPM", () => {
  const song = { ...builtIn(1), officialRuntimeSec: null };
  near(total(song), (92 * 3 * 60) / 116, 1e-9, "Fire Away, 92 bars of 3/4 at 116");
  const motion = app.scrollMotion(song, null, null, 116, 100);
  assert(motion.kind === "timed", `it is timed (${motion.kind})`);
  near(motion.startAt(1, 0), (92 * 3 * 60) / 116, 1e-9, "the even path ends with it");
});

await test("T5", "with no length and no BPM, a song lasts its bars at 90, and the metronome leaves it alone", () => {
  const song = songOf(LONG);
  near(total(song), LONG_TOTAL * BAR, 1e-9, `${LONG_TOTAL} bars at 90`);
  const rates = [[null, 100], [140, 100], [140, 50]].map(([bpm, percent]) => {
    const motion = app.scrollMotion(song, null, null, bpm, percent!);
    assert(motion.kind === "timed" && motion.sung?.rate === motion.rate, `it is timed on one clock (${motion.kind})`);
    return motion.rate;
  });
  same(rates, [1, 1, 0.5], "rate with no metronome, at 140, and at 140 and 50%");
  const paced = app.scrollMotion({ ...song, tempo: 120 }, null, null, 180, 100);
  assert(paced.kind === "timed" && paced.rate === 1.5, "a song with a BPM still speeds up with the metronome");
});

await test("T6", "headings, lyrics and notes give a count or they don't", () => {
  const wrong: string[] = [];
  const see = (where: string, text: string, body: Song["body"], want: number) => {
    const got = barsOf([...body, { heading: "LAST", lines: [SUNG] }]);
    if (got[0] !== want || got[1] !== PHRASE) wrong.push(`${where} "${text}" lasts ${got[0]} bars and the next section ${got[1]}, want ${want} and ${PHRASE}`);
  };
  const headings: [string, number][] = [
    ["CHORUS x2", 2], ["CHORUS (2x)", 2], ["repeat twice", 2], ["two times", 2], ["BRIDGE (chant, x3)", 3], ["three times", 3],
    ["Repeat the bridge 3 times in total", 3], ["x0", 1], ["x1", 1], ["x10", 1], ["4x4 feel", 1], ["CHORUS — repeat", 1], ["Chorus 1 again", 1],
    ["INSTRUMENTAL (verse riff, x2) — then the ending", 2], ["CHORUS — repeat three times, then OUTRO", 3], ["CHORUS — repeat twice the second time through", 2],
    ["thrice", 3], ["4 times", 4],
  ];
  for (const [text, count] of headings) see("heading", text, [{ heading: text, lines: [SUNG] }], PHRASE * count);
  see("bar line", "(x3) then", [{ heading: "RIFF", lines: [{ bars: "| F#m | D2 | A5 | (x3) then | Esus |" }] }], 10);
  const lyrics: [string, number][] = [["Fire away (x2)", 2], ["la la (2x) ", 2], ["x2 la", 1], ["(x2) la", 1]];
  for (const [text, count] of lyrics) see("lyric", text, [{ heading: "VERSE", lines: [{ chords: "C", lyrics: text }] }], PHRASE * count);
  const notes: [string, number][] = [["Intro — instrumental, 12-bar blues in F# major, 4/4", 12], ["Guitar solo, 8 bars", 8], ["16 bar solo", 16], ["Two bars each, then back", 8], ["one chord per bar", 8], ["Last bass note: open E", 8]];
  for (const [text, bars] of notes) see("note", text, [{ heading: "SOLO", lines: [{ note: text }] }], bars);
  assert(headings.length + 1 + lyrics.length + notes.length === 29, "all 29 texts are covered");
  assert(wrong.length === 0, wrong.join("; "));
  const chorus = { heading: "CHORUS", lines: [SUNG, SUNG, SUNG] };
  same(barsOf([chorus, { ...chorus, heading: "CHORUS — repeat" }]), [6, 6], "a bare repeat over written lines is one play");
});

await test("T7", "a count comes from the heading, else a note, and a line's own count is that line's", () => {
  same(barsOf([{ heading: "BRIDGE", lines: [SUNG, { note: "Repeat the bridge 3 times in total" }] }]), [6], "a note's count plays its section three times");
  same(barsOf([{ heading: "BRIDGE (x2)", lines: [SUNG, { note: "Repeat the bridge 3 times in total" }] }]), [4], "a heading's count beats a note's");
  const lines = paceOf(songOf([{ heading: "VERSE", lines: [SUNG, { ...SUNG, lyrics: "la (x2)" }, SUNG] }])).sections[0].lines.map((line) => Math.round(line.length / BAR));
  same(lines, [2, 4, 2], "a lyric's (x2) doubles that line only");
  same(barsOf([{ heading: "RIFF (x2)", lines: [{ bars: "| A | E | (x3)" }] }]), [12], "a heading's (x2) over a bar line's (x3)");
  same(barsOf([{ heading: "HOOK", lines: [{ note: "the hook four times:" }, { ...SUNG, lyrics: "Here with you (x4)" }] }]), [8], "a note that repeats a line's own count does not multiply it");
  same(barsOf([{ heading: "TAG", lines: [{ note: "| A | E | (x3) then |" }] }]), [6], "a count inside a note's written bars counts once");
});

await test("T8", "a solo or note-only section is never 0 s", () => {
  const cases: [string, string, Lines, number][] = [
    ["SOLO with a note", "SOLO", [{ note: "Guitar solo" }], 8],
    ["a 12-bar note", "SOLO", [{ note: "12-bar blues in F#" }], 12],
    ["SOLO with no line", "SOLO", [], 8],
    ["SOLO (x2)", "SOLO (x2)", [], 16],
  ];
  for (const [what, heading, lines, want] of cases) same(barsOf([{ heading, lines }]), [want], what);
  same(barsOf([{ heading: "CHORUS 1", lines: [SUNG, SUNG, SUNG] }, { heading: "FINAL CHORUS", lines: [{ note: "Chorus 1 again" }] }]), [6, 6], "Chorus 1 again");
  same(barsOf([{ heading: "VERSE", lines: [SUNG, { note: "Last bass note: open E" }, SUNG] }]), [4], "a direction inside a sung section");
  const shared = paceOf(songOf([{ heading: "SOLO", lines: [{ note: "Guitar solo" }, { note: "Watch the drummer" }] }])).sections[0].lines.map((line) => line.length / BAR);
  same(shared, [4, 4], "two notes share the 8 bars");
});

await test("T9", "the sheet reaches its bottom as the length runs out, and the sung line keeps the middle until the ease", () => {
  const length = 120;
  const song = songOf(LONG, { officialRuntimeSec: length });
  for (const clientHeight of [700, 400]) {
    for (const moved of [0, 473]) {
      const what = `${clientHeight} px tall${moved ? `, Song info opened ${moved} px` : ""}`;
      const run = perform(song, { clientHeight });
      run.play(3);
      if (moved) {
        // Song info opens above the chart and the browser scrolls as far, so the line being read stays put.
        run.chart = layOut(song, 300 + moved);
        run.sheet.scrollHeight += moved;
        run.sheet.scrollTop += moved;
      }
      run.play(length + 5);
      const { seen, stops, chart } = run;
      const bottom = seen.find((frame) => frame.t > 3.1 && frame.top >= run.limit() - 0.5);
      near(bottom?.t ?? Infinity, length, 0.5, `${what}: the sheet reaches its bottom`);
      assert(stops.length === 1 && stops[0].reason === "end", `${what}: it stops once, by itself (${js(stops)})`);
      near(stops[0].t, length, 0.1, `${what}: the stop`);
      const back = seen.find((frame, i) => i > 0 && frame.top < seen[i - 1].top - 1e-9);
      assert(!back, `${what}: the sheet never moves back (${back?.t.toFixed(2)} s)`);
      const reading = clientHeight / 2;
      let bars = 0;
      let held = 0;
      chart.boxes.forEach((box, i) => {
        const mid = (length * (bars + LONG_BARS[i] / 2)) / LONG_TOTAL;
        bars += LONG_BARS[i];
        const middle = (box.top + box.bottom) / 2;
        if (middle < chart.boxes[0].top + 2 * reading || middle > chart.chartBottom - 2 * reading) return;
        held += 1;
        near(seen.find((frame) => frame.t > 3.1 && frame.top + reading >= middle)?.t ?? Infinity, mid, 60 / 90, `${what}: line ${i + 1} crosses the middle`);
      });
      assert(held >= 10, `${what}: ${held} lines sung on the middle`);
    }
  }
});

await test("T10", "with room below the chart the last line still ends on the middle", () => {
  const song = songOf(LONG, { officialRuntimeSec: 60 });
  const run = perform(song, { below: 700 });
  run.play(65);
  same(run.stops.map((stop) => stop.reason), ["end"], "stops");
  near(run.stops[0].t, 60, 0.1, "the stop");
  near(run.sheet.scrollTop + 350, run.chart.chartBottom, 0.5, "the chart's end against the middle");
});

await test("T11", "with no rows to measure, the chart passes at one even speed over the length, or over the guess", () => {
  const cases: [string, Song, number][] = [
    ["a length and no BPM", songOf(LONG, { officialRuntimeSec: 100 }), 100],
    ["a BPM and no length", songOf(LONG, { tempo: 240 }), (NAMES.length * (8 + 5 * 4) * 4 * 60) / 240],
  ];
  for (const [what, song, length] of cases) {
    const run = perform(song, { laid: false, bpm: song.tempo });
    run.play(length + 5);
    const start = run.chart.chartTop;
    const end = run.chart.chartBottom - 700;
    const off = run.seen.find((frame) => {
      const at = frame.t <= 2 ? 0 : ((frame.t - 2) * length) / (length - 2);
      return Math.abs(frame.top - (start + ((end - start) * Math.min(length, at)) / length)) > 1;
    });
    assert(!off, `${what}: ${off?.top.toFixed(1)} px at ${off?.t.toFixed(2)} s is off the even path`);
    assert(run.stops.length === 1 && run.stops[0].reason === "end", `${what}: it stops once, by itself (${js(run.stops)})`);
    near(run.stops[0].t, length, 0.1, `${what}: the stop`);
  }
});

await test("T12", "a bigger text size, then a shorter window, keep the line being sung and the length", () => {
  const length = 120;
  const song = songOf(LONG, { officialRuntimeSec: length });
  const run = perform(song);
  const lineAt = () => run.chart.boxes.findIndex((box) => box.bottom >= run.sheet.scrollTop + run.sheet.clientHeight / 2);
  const change = (what: string, act: () => void) => {
    const line = lineAt();
    act();
    run.play(1 / 60);
    assert(run.stops.length === 0, `${what} does not stop the scroll`);
    assert(Math.abs(lineAt() - line) <= 1, `${what}: line ${line + 1} was on the middle, then line ${lineAt() + 1}`);
  };
  run.play(length / 3);
  change("text 1.5 times the size", () => {
    run.chart = layOut(song, 300, 35, 1.5);
    run.sheet.scrollHeight = run.chart.chartBottom + 96;
  });
  run.play(length / 6);
  change("a window 400 px tall", () => (run.sheet.clientHeight = 400));
  run.play(length);
  const jump = run.seen.find((frame, i) => i > 0 && Math.abs(frame.clock - run.seen[i - 1].clock - 1 / 60) > 1e-6);
  assert(!jump, `the song's clock never jumps (${jump?.t.toFixed(2)} s)`);
  same(run.stops.map((stop) => stop.reason), ["end"], "stops");
  near(run.stops[0].t, length, 0.5, "the stop");
  near(run.sheet.scrollTop, run.limit(), 0.5, "where it stops");
});

await test("T13", "an empty chart is timed over its length, and keeps the page speed without one", () => {
  const timed = app.scrollMotion(songOf([], { officialRuntimeSec: 100 }), null, null, null, 100);
  assert(timed.kind === "timed" && !timed.sung && timed.startAt(1, 0) === 100 && timed.progressAt(25) === 0.25, "with a length it goes evenly over it");
  same(app.scrollMotion(songOf([]), null, null, null, 80), { kind: "pace", pxPerSec: app.scrollPixelsPerSecond(null, 80) }, "without one");
  same(app.scrollMotion(songOf([], { officialRuntimeSec: 0, tempo: 0 }), null, null, null, 100).kind, "pace", "a length and a BPM of 0 from an old import count as blank");
});

await test("T14", "teaching, a take, a taught version and a learned one are as they were", () => {
  const fire = builtIn(1);
  same([app.evenPlan({ ...fire, tempo: null }), app.evenPlan({ ...fire, officialRuntimeSec: null })], [null, null], "no even plan to teach from without a BPM or a length");
  same(app.evenPlan(fire), { bpm: 116, marks: [{ at: 0, progress: 0 }, { at: 244, progress: 1 }] }, "the even plan");
  const marks = [{ at: 0, progress: 0 }, { at: 50, progress: 0.2 }, { at: 150, progress: 1 }];
  const samples = [0, 25, 50, 100, 150];
  for (const song of [fire, { ...fire, tempo: null }, { ...fire, tempo: null, officialRuntimeSec: null }]) {
    const what = `BPM ${song.tempo}, length ${song.officialRuntimeSec}`;
    const take = app.scrollMotion(song, null, app.startTake(app.evenPlan(fire)!, 116), 58, 100);
    assert(take.kind === "timed" && take.take === true && !take.sung, `${what}: a take keeps its own clock`);
    same([take.rate, take.holdOpening, take.startAt(0.5, 0), take.progressAt(122)], [0.5, false, 0, 0.5], `${what}: a take`);
    const taught = app.scrollMotion(song, { name: "V1", bpm: 100, marks }, null, 150, 100);
    assert(taught.kind === "timed" && !taught.sung && !taught.take, `${what}: a taught version plays its own marks`);
    same([taught.rate, taught.holdOpening, ...samples.map((at) => Math.round(taught.progressAt(at) * 1e9) / 1e9)], [1.5, true, 0, 0.1, 0.2, 0.6, 1], `${what}: a taught version`);
    const learned = { beatsPerBar: 3, downbeat: 1, beats: [], sections: [{ heading: "A", at: 3 }, { heading: "B", at: 60 }], vocals: [] };
    same(app.scrollMotion(song, { name: "V2", bpm: 100, marks, learned }, null, 50, 100), { kind: "learned", rate: 0.5, arrivals: [3, 60, 150] }, `${what}: a learned version`);
  }
});

restoreFrames();

// ==== In the browser =================================================================================================

type Theme = "day" | "stage";

async function browserCases() {
  const site: Site = await openSite(root, "check-timing-autoscroll");
  const { send, evaluate } = site;
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const until = async (expression: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await pause(50)) if (await evaluate<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what} at ${await evaluate<string>("location.href")}`);
  };
  const size = (width: number, height: number) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1000 });
  let loads = 0;
  /** Opens a song on a phone that holds nothing else of the player's, `own` added to its songs, with `setup` run on its storage. */
  const openSong = async (id: number, options: { theme?: Theme; own?: Song; setup?: string } = {}) => {
    await send("Page.navigate", { url: `${site.origin}/?load=${(loads += 1)}#/songs` });
    await until(`document.readyState === "complete" && localStorage.getItem("leadSheetsLibraryV2") !== null`, "the app");
    await evaluate(`(() => {
      const library = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
      localStorage.clear();
      library.songs = library.songs.filter((song) => song.id !== ${OWN});
      ${options.own ? `library.songs.push(${js(options.own)});` : ""}
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(library));
      ${options.setup ?? ""}
    })()`);
    await send("Page.navigate", { url: `${site.origin}/?load=${(loads += 1)}#/song/${id}` });
    await until(`!!document.querySelector("#chord-section .chart-heading")`, `song ${id}`);
    await evaluate(`document.documentElement.dataset.theme = ${js(options.theme ?? "day")}`);
    await evaluate(`document.fonts.ready.then(() => true)`);
    await pause(200);
  };
  const SHEET = `document.querySelector(".song-data[role=dialog]")`;
  const openTiming = async () => {
    await evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await until(`!!document.querySelector("[role=menu]")`, "the More menu");
    await evaluate(`[...document.querySelectorAll("[role=menu] button")].find((each) => each.textContent.trim() === "Song timing").click()`);
    await until(`!!${SHEET}`, "Song timing");
  };
  const shots = process.env.SHOTS ?? join(root, "artifacts");

  try {
    await send("Page.enable");
    await returningPhone(site);

    await test("B1", "the Min : Sec pair fits the sheet at five widths, day and stage", async () => {
      mkdirSync(shots, { recursive: true });
      const wrong: string[] = [];
      for (const theme of ["day", "stage"] as const) {
        for (const [width, height] of [[360, 800], [390, 844], [768, 1024], [1024, 768], [1280, 800]]) {
          await size(width, height);
          await openSong(NO_HALF_STEPPIN, { theme });
          await openTiming();
          const seen = await evaluate<{ page: number; outside: string[]; inputs: { name: string; height: number; width: number; attributes: (string | number)[] }[]; group: string | null; colon: boolean; text: string }>(`(() => {
            const sheet = ${SHEET};
            const box = (el) => el.getBoundingClientRect();
            const inputs = ["Minutes", "Seconds"].map((name) => sheet.querySelector('input[aria-label="' + name + '"]')).filter(Boolean);
            const group = inputs[0]?.closest("[role=group]");
            const colon = [...(group?.querySelectorAll("[aria-hidden=true]") ?? [])].find((el) => el.textContent === ":");
            const edge = box(sheet);
            const outside = [...inputs, colon].filter((el) => el && (box(el).left < edge.left + 15 || box(el).right > edge.right - 15 || box(el).top < edge.top || box(el).bottom > edge.bottom)).map((el) => el.getAttribute("aria-label") || ":");
            return {
              page: document.documentElement.scrollWidth - innerWidth + Math.max(0, sheet.scrollWidth - sheet.clientWidth),
              outside,
              inputs: inputs.map((el) => ({ name: el.getAttribute("aria-label"), height: box(el).height, width: box(el).width, attributes: [el.type, el.inputMode, el.pattern, el.maxLength, el.autocomplete, el.enterKeyHint, el.value] })),
              group: group ? document.getElementById(group.getAttribute("aria-labelledby"))?.textContent ?? null : null,
              colon: !!colon,
              text: group?.innerText.replace(/\\s+/g, " ").trim() ?? "",
            };
          })()`);
          const png = (await send("Page.captureScreenshot", { format: "png" })).data;
          writeFileSync(join(shots, `song-timing-${width}-${theme}.png`), Buffer.from(png, "base64"));
          const at = `${width} px ${theme}`;
          if (seen.page > 0 || seen.outside.length) wrong.push(`${at}: ${seen.page} px of sideways scroll, outside the sheet: ${seen.outside.join(", ") || "none"}`);
          if (seen.group !== "Length" || !seen.colon || seen.text !== "Length Min : Sec") wrong.push(`${at}: the group reads ${js(seen.text)} and is named ${js(seen.group)}`);
          const want = [["Minutes", "next", "3"], ["Seconds", "done", "53"]].map(([name, key, value]) => ({ name, attributes: ["text", "numeric", "[0-9]*", 2, "off", key, value] }));
          if (js(seen.inputs.map(({ name, attributes }) => ({ name, attributes }))) !== js(want)) wrong.push(`${at}: the fields are ${js(seen.inputs)}`);
          if (seen.inputs.some((input) => input.height !== 40 || input.width < 44)) wrong.push(`${at}: the fields measure ${js(seen.inputs.map((input) => [input.width, input.height]))}`);
        }
      }
      assert(wrong.length === 0, wrong.join("; "));
    });

    await test("B2", "an Android phone's number pad enters 3:53 with no colon", async () => {
      const agent = await evaluate<string>("navigator.userAgent");
      await size(360, 800);
      await send("Emulation.setTouchEmulationEnabled", { enabled: true });
      await send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", platform: "Android" });
      const tap = async (target: string) => {
        const at = await evaluate<{ x: number; y: number } | null>(`(() => { const box = (${target})?.getBoundingClientRect(); return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : null; })()`);
        assert(at, `something to tap at ${target}`);
        await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
        await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await pause(150);
      };
      const key = async (name: string) => {
        const enter = name === "Enter";
        const code = enter ? 13 : name.charCodeAt(0);
        const event = { key: name, code: enter ? "Enter" : `Digit${name}`, windowsVirtualKeyCode: code };
        await send("Input.dispatchKeyEvent", { type: "keyDown", ...event, text: enter ? "\r" : name });
        await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
        await pause(50);
      };
      try {
        await openSong(OWN, { own: { ...blankLength, ref: `local/${OWN}`, id: OWN, title: "No length yet" } });
        await openTiming();
        await tap(`${SHEET}.querySelector("input[aria-label=Minutes]")`);
        await key("3");
        await key("Enter");
        same(await evaluate(`[document.activeElement.getAttribute("aria-label"), !!${SHEET}]`), ["Seconds", true], "Next on Minutes: the focused field, and the sheet still open");
        await key("5");
        await key("3");
        await tap(`[...${SHEET}.querySelectorAll("button")].find((each) => each.textContent.trim() === "Save")`);
        await until(`!${SHEET}`, "Song timing to close");
        same(await evaluate(`JSON.parse(localStorage.getItem("leadSheetsSongData.${OWN}"))?.officialRuntimeSec`), 233, "the stored length");
      } finally {
        await send("Emulation.setTouchEmulationEnabled", { enabled: false });
        await send("Emulation.setUserAgentOverride", { userAgent: agent });
      }
    });

    const PILL = `document.querySelector(".scroll-pill")`;
    interface Run {
      /** Seconds on the page's frame clock until the sheet first reached its scroll limit, and until the Scroll pill turned off. */
      bottom: number | null;
      off: number | null;
      /** Pixels to scroll as the run starts, and the window's height. */
      travel: number;
      height: number;
    }
    /** Turns Scroll on from the top and keeps time as the app does: the sum of frame gaps, each at most 50 ms. */
    const startRun = () =>
      evaluate(`(() => {
        const el = document.getElementById("sheet-scroll");
        el.scrollTop = 0;
        const run = (window.__run = { bottom: null, off: null, travel: 0, height: el.clientHeight, clock: 0 });
        let last = performance.now();
        ${PILL}.click();
        const tick = (now) => {
          run.clock += Math.min(50, Math.max(0, now - last)) / 1000;
          last = now;
          const travel = el.scrollHeight - el.clientHeight;
          if (run.clock < 0.5) run.travel = travel;
          else {
            if (run.bottom === null && el.scrollTop >= travel - 0.5) run.bottom = run.clock;
            if (${PILL}?.getAttribute("aria-pressed") !== "true") return void (run.off = run.clock);
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()`);
    const at = async (seconds: number) => until(`window.__run.clock >= ${seconds} || window.__run.off !== null`, `${seconds} s of scrolling`, seconds * 2000 + 20000);
    const endRun = async (seconds: number): Promise<Run> => {
      await until("window.__run.off !== null", `the scroll to end after ${seconds} s`, seconds * 2000 + 20000);
      return evaluate<Run>("window.__run");
    };
    const wrongEnd = (run: Run, want: number, within: number): string[] =>
      (["bottom", "off"] as const).filter((each) => run[each] === null || Math.abs(run[each]! - want) > within).map((each) => `${each === "bottom" ? "the bottom came" : "the pill turned off"} at ${run[each]?.toFixed(2) ?? "no time"} s, want ${want} within ${within}`);
    const measured = (id: string, what: string, run: Run) => console.log(`     ${id} ${what}: bottom at ${run.bottom?.toFixed(2)} s, Scroll off at ${run.off?.toFixed(2)} s, ${Math.round(run.travel)} px in a ${run.height} px window`);
    /** `sections` sections of six sung lines, each line numbered so a case can tell which one is on the middle. */
    const numbered = (sections: number): Song["body"] =>
      Array.from({ length: sections }, (_, s) => ({ heading: `PART ${s + 1}`, lines: Array.from({ length: 6 }, (_, l) => ({ chords: "C     G", lyrics: `Line ${s * 6 + l + 1} is sung` })) }));

    await test("B3", "the 3:53 song with no BPM reaches the bottom at 3:53", async () => {
      await size(390, 844);
      await openSong(NO_HALF_STEPPIN);
      await startRun();
      const run = await endRun(233);
      measured("B3", "No Half Steppin'", run);
      const wrong = wrongEnd(run, 233, 5);
      assert(wrong.length === 0, wrong.join("; "));
    });

    await test("B4", "a 0:20 song takes 20 s at every width", async () => {
      const wrong: string[] = [];
      for (const [width, height, theme] of [[360, 800, "day"], [390, 844, "stage"], [768, 1024, "day"], [1024, 768, "stage"], [1280, 800, "day"]] as const) {
        await size(width, height);
        await openSong(OWN, { theme, own: songOf(numbered(12), { officialRuntimeSec: 20 }) });
        await startRun();
        const run = await endRun(20);
        measured("B4", `${width} px ${theme}`, run);
        if (run.travel + run.height < 3 * run.height) wrong.push(`${width} px: the chart is under three screens (${run.travel} px to scroll in ${run.height})`);
        wrong.push(...wrongEnd(run, 20, 1.5).map((each) => `${width} px: ${each}`));
      }
      assert(wrong.length === 0, wrong.join("; "));
    });

    await test("B5", "bigger text at 8 s and a turned phone at 16 s keep the line and the 0:30", async () => {
      await size(390, 844);
      await openSong(OWN, { own: songOf(numbered(6), { officialRuntimeSec: 30 }) });
      /** The number of the line whose row is nearest the sheet's middle. */
      const LINE = `(() => {
        const sheet = document.getElementById("sheet-scroll").getBoundingClientRect();
        const middle = (sheet.top + sheet.bottom) / 2;
        const off = (el) => { const box = el.getBoundingClientRect(); return Math.abs((box.top + box.bottom) / 2 - middle); };
        const rows = [...document.querySelectorAll("#chord-section .pair")].filter((el) => /Line \\d+/.test(el.textContent));
        return Number(rows.reduce((best, el) => (off(el) < off(best) ? el : best)).textContent.match(/Line (\\d+)/)[1]);
      })()`;
      const FRAMES = `new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))`;
      const wrong: string[] = [];
      const kept = async (what: string, before: number) => {
        const after = await evaluate<number>(`${FRAMES}.then(() => ${LINE})`);
        if (after < before || after > before + 1) wrong.push(`${what}: line ${before} was on the middle, then line ${after}`);
        if ((await evaluate(`${PILL}?.getAttribute("aria-pressed")`)) !== "true") wrong.push(`${what} turned Scroll off`);
      };
      await startRun();
      await at(8);
      for (const tap of ["the first A+", "the second A+"]) {
        const before = await evaluate<number>(`(() => { const line = ${LINE}; document.querySelector('[aria-label="Larger text"]').click(); return line; })()`);
        await kept(tap, before);
      }
      await at(16);
      const before = await evaluate<number>(LINE);
      await size(844, 390);
      await until("innerWidth === 844", "the turned phone");
      await kept("turning the phone", before);
      const run = await endRun(30);
      measured("B5", "text size and rotation", run);
      wrong.push(...wrongEnd(run, 30, 2));
      assert(wrong.length === 0, wrong.join("; "));
    });

    await test("B6", "with the length blank, ten lines at 120 BPM and 200% take 20 s at two text sizes", async () => {
      const wrong: string[] = [];
      const body = [{ heading: "VERSE", lines: Array.from({ length: 10 }, (_, l) => ({ chords: "C     G", lyrics: `Line ${l + 1} is sung` })) }];
      await size(390, 600);
      for (const scale of [2, 5]) {
        await openSong(OWN, { own: songOf(body, { tempo: 120 }), setup: `localStorage.setItem("leadSheetsTextScale", "${scale}"); localStorage.setItem("leadSheetsScrollPercent.${OWN}", "200");` });
        await startRun();
        const run = await endRun(20);
        measured("B6", `text size step ${scale}`, run);
        if (run.travel < 100) wrong.push(`step ${scale}: only ${run.travel} px to scroll`);
        wrong.push(...wrongEnd(run, 20, 1.5).map((each) => `step ${scale}: ${each}`));
      }
      assert(wrong.length === 0, wrong.join("; "));
    });

    await test("B7", "Chords only fills by the length alone, with no note that it can't", async () => {
      await size(390, 844);
      await openSong(NO_HALF_STEPPIN);
      await evaluate(`[...document.querySelectorAll("[role=radiogroup][aria-label='Chord view'] button")].find((each) => each.textContent.trim() === "Chords only").click()`);
      await until(`!!document.querySelector("#chord-section .chord-fill")`, "Chords only");
      const note = await evaluate<string | null>(`[...document.querySelectorAll("#chord-section .chart-note")].map((each) => each.textContent).find((text) => /tempo and length|don't fill/.test(text)) ?? null`);
      assert(note === null, `no note about missing timing (${note})`);
      const playhead = () => evaluate<number>(`Number(document.getElementById("chord-section").style.getPropertyValue("--playhead") || -1)`);
      await startRun();
      const heads: number[] = [];
      for (const seconds of [3, 5, 7]) {
        await at(seconds);
        heads.push(await playhead());
      }
      assert(heads[0] > 0 && heads[1] > heads[0] && heads[2] > heads[1], `the fill moves down the chart (${heads.map((each) => each.toFixed(1)).join(", ")})`);
    });
  } finally {
    await site.close();
  }
}

if (!picked.length || picked.some((id) => id.startsWith("B"))) await browserCases();

if (failures) {
  console.error(`${failures} timing-autoscroll check(s) failed`);
  process.exit(1);
}
console.log("timing-autoscroll: all checks passed");
