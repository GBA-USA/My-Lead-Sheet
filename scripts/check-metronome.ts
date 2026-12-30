import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { fakeDom, type FakeElement } from "./fake-dom.ts";
import { stylesText } from "./styles-text.ts";
import type { Song } from "../src/types.ts";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const entry = `
  export * as audio from "./src/metronome-audio.ts";
  export * as model from "./src/metronome.ts";
  export { METRONOME_PREFS_KEY } from "./src/storage.ts";
  export { LeadSheet } from "./src/sheet.tsx";
  export { MetronomeSheet } from "./src/metronome-sheet.tsx";
  export { SongControls } from "./src/controls.tsx";
  export { useMetronome } from "./src/metronome-view.tsx";
  export * as band from "./src/band-time.ts";
  export * as gig from "./src/gig-state.ts";
  export { useBandFollow } from "./src/gig-live.tsx";
  export { createElement } from "react";
  export { createRoot } from "react-dom/client";
`;
const bundled = await build({
  stdin: { contents: entry, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "tsx" },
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
const bundle = join(mkdtempSync(join(tmpdir(), "check-metronome-")), "metronome.mjs");
writeFileSync(bundle, bundled.outputFiles[0].text);

const FRAME = 1 / 60;
const EPSILON = 1e-9;
let now = 0;
let resumeRejects = false;
const started: number[] = [];
/** Every scheduled click with the audio time its gain was cut, so a click cut before it starts is never heard. */
const scheduled: { time: number; gain: { cutAt: number | null } }[] = [];
const timers = new Map<number, { at: number; every: number | null; run: () => void }>();
let nextTimer = 1;
let timersSet = 0;
let frames: (() => void)[] = [];

const param = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
const node = { connect() {}, disconnect() {} };

/** The audio clock runs at `rate` against the page clock `now`, and the output presents a frame `outputLatency` after the context renders it. */
class FakeAudioContext {
  static last: FakeAudioContext;
  static made = 0;
  state: AudioContextState = "suspended";
  outputLatency: number | undefined = 0.01;
  baseLatency: number | undefined = 0.005;
  rendering = true;
  base = 0;
  since = 0;
  rate = 1;
  /** How far off, in milliseconds, the next output timestamp says the page time is. */
  jitter = () => 0;
  options: AudioContextOptions | undefined;
  constructor(options?: AudioContextOptions) {
    this.options = options;
    FakeAudioContext.last = this;
    FakeAudioContext.made += 1;
  }
  destination = {};
  get currentTime() {
    return this.base + (now - this.since) * this.rate;
  }
  drift(rate: number) {
    this.base = this.currentTime;
    this.since = now;
    this.rate = rate;
  }
  /** The page time, in seconds, at which the output presents audio time `time`. */
  presented(time: number) {
    return this.since + (time + (this.outputLatency ?? 0) - this.base) / this.rate;
  }
  getOutputTimestamp() {
    if (!this.rendering) return { contextTime: 0, performanceTime: 0 };
    return { contextTime: this.currentTime - (this.outputLatency ?? 0), performanceTime: now * 1000 + this.jitter() };
  }
  resume() {
    if (resumeRejects) return Promise.reject(new Error("NotAllowedError"));
    this.state = "running";
    return Promise.resolve();
  }
  createOscillator() {
    const osc = {
      ...node,
      type: "",
      frequency: param,
      gain: { cutAt: null as number | null },
      connect: (gain: { cutAt: number | null }) => void (osc.gain = gain),
      start: (time: number) => {
        started.push(time);
        scheduled.push({ time, gain: osc.gain });
      },
      stop() {},
      onended: null,
    };
    return osc;
  }
  createGain() {
    const gain = { ...node, gain: param, cutAt: null as number | null, disconnect: () => void (gain.cutAt ??= FakeAudioContext.last.currentTime) };
    return gain;
  }
}
const heardClicks = (from: number) => scheduled.slice(from).filter((click) => click.gain.cutAt === null || click.gain.cutAt > click.time).map((click) => click.time);

const addTimer = (run: () => void, ms: number, every: boolean) => {
  const id = nextTimer++;
  timersSet += 1;
  timers.set(id, { at: now + ms / 1000, every: every ? ms / 1000 : null, run });
  return id;
};
const dom = fakeDom();
const fakeWindow: Record<string, unknown> = {
  document: dom.document,
  HTMLIFrameElement: class {},
  setTimeout: (run: () => void, ms: number) => addTimer(run, ms, false),
  setInterval: (run: () => void, ms: number) => addTimer(run, ms, true),
  clearTimeout: (id: number) => timers.delete(id),
  clearInterval: (id: number) => timers.delete(id),
  location: { hash: "#/songs" },
  addEventListener() {},
  removeEventListener() {},
};
const store = new Map<string, string>();
let outputs: { kind: string; deviceId: string; label: string }[] = [];
let permissionAsks = 0;
Object.assign(globalThis, {
  window: fakeWindow,
  document: dom.document,
  localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  requestAnimationFrame: (run: () => void) => frames.push(run),
  cancelAnimationFrame() {},
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    mediaDevices: {
      enumerateDevices: async () => outputs,
      getUserMedia: async () => {
        permissionAsks += 1;
        throw new Error("never ask");
      },
    },
  },
});

type Ui = {
  audio: typeof import("../src/metronome-audio.ts");
  model: typeof import("../src/metronome.ts");
  METRONOME_PREFS_KEY: string;
  LeadSheet: unknown;
  MetronomeSheet: unknown;
  useMetronome: typeof import("../src/metronome-view.tsx").useMetronome;
  band: typeof import("../src/band-time.ts");
  gig: typeof import("../src/gig-state.ts");
  useBandFollow: typeof import("../src/gig-live.tsx").useBandFollow;
  createElement: (type: unknown, props?: object | null, ...children: unknown[]) => unknown;
  createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
};
const ui: Ui = await import(pathToFileURL(bundle).href);
const { audio, model } = ui;
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((done) => setImmediate(done));
};

const elements = () => dom.container.elements;
const hasClass = (el: FakeElement, name: string) => (el.getAttribute("class") ?? "").split(" ").includes(name);
const byClass = (name: string) => elements().find((el) => hasClass(el, name));
const byLabel = (label: string) => elements().find((el) => el.getAttribute("aria-label") === label);
const tap = async (el: FakeElement | undefined) => {
  dom.click(el ?? fail("nothing to tap"));
  await settle();
};
const icon = () => byClass("metronome-pill") ?? fail("no metronome icon");
const iconState = () => icon().getAttribute("data-state");
/** Taps the metronome icon until it reads sound and beat dot, the state the old pad's On was. */
const tapToBoth = async () => {
  for (let taps = 0; taps < 4 && iconState() !== "both"; taps++) await tap(icon());
};
/** What a Settings row does: Metronome sound, Beat dot and Dot sync call the metronome's setPrefs. */
let current: ReturnType<typeof ui.useMetronome> | null = null;
const setting = async (patch: Record<string, unknown>) => {
  (current ?? fail("no metronome")).setPrefs(patch);
  await settle();
};
const sheetDot = () => byClass("beat-dot")?.getAttribute("data-beat") ?? "none";
const syncShown = () => !!byClass("metro-sync");
const savedPrefs = () => JSON.parse(store.get(ui.METRONOME_PREFS_KEY) ?? "null");

/** Advances the clock, firing timers and one animation frame per 60 Hz tick. Returns each frame's dot state. */
function run(seconds: number, read: () => string): { at: number; state: string }[] {
  const end = now + seconds;
  const seen: { at: number; state: string }[] = [];
  let frameAt = Math.ceil(now / FRAME + EPSILON) * FRAME;
  while (frameAt <= end) {
    const due = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (due && due[1].at <= frameAt) {
      now = due[1].at;
      if (due[1].every == null) timers.delete(due[0]);
      else due[1].at += due[1].every;
      due[1].run();
      continue;
    }
    now = frameAt;
    const queued = frames;
    frames = [];
    queued.forEach((draw) => draw());
    seen.push({ at: now, state: read() });
    frameAt += FRAME;
  }
  now = end;
  return seen;
}

const flashStarts = (seen: { at: number; state: string }[]) =>
  seen.filter((frame, index) => index > 0 && frame.state === "on" && seen[index - 1].state !== "on").map((frame) => frame.at);

/** Every flash lands within one frame after a heard click, and every click heard in the window flashes. */
function inSync(label: string, seen: { at: number; state: string }[], heard: number[], slack = EPSILON) {
  const flashes = flashStarts(seen);
  const lag = (flash: number) => Math.min(...heard.map((time) => (flash - time >= -slack ? flash - time : Infinity)));
  const from = seen[0].at;
  const to = seen[seen.length - 1].at - FRAME;
  const due = heard.filter((time) => time >= from && time <= to);
  const stray = flashes.filter((flash) => lag(flash) > FRAME + slack);
  const missed = due.filter((time) => !flashes.some((flash) => flash - time >= -slack && flash - time <= FRAME + slack));
  if (!due.length) fail(`${label}: no heard clicks in the window`);
  if (stray.length || missed.length) {
    fail(`${label}: ${stray.length} flashes off any heard click (first at ${stray[0]?.toFixed(4)}), ${missed.length} heard clicks never flashed (first at ${missed[0]?.toFixed(4)})`);
  }
  const worst = Math.max(...flashes.map(lag));
  console.log(`${label}: ${due.length} heard clicks, ${flashes.length} flashes, each 0..${(worst * 1000).toFixed(2)} ms after the heard click`);
}

const moduleDot = () => model.beatDotState(audio.secondsSinceHeardClick(0));
let failures = 0;
const startOrFail = (bpm: number) => audio.startMetronome(bpm, () => failures++);

fakeWindow.AudioContext = FakeAudioContext;
outputs = [{ kind: "audiooutput", deviceId: "default", label: "" }];
if ((await audio.highLatencyOutput()) || FakeAudioContext.made) fail("detection before any start must neither detect nor create an AudioContext");
delete fakeWindow.AudioContext;

if (moduleDot() !== "off") fail("dot shows before the metronome ever starts");
startOrFail(120);
if (failures !== 1) fail(`no AudioContext must report a failure (got ${failures})`);
if (run(1, moduleDot).some((frame) => frame.state !== "off")) fail("dot shows with no AudioContext");
fakeWindow.AudioContext = FakeAudioContext;

failures = 0;
resumeRejects = true;
startOrFail(120);
await settle();
if (failures !== 1) fail(`rejected resume must report a failure (got ${failures})`);
if (started.length || run(2, moduleDot).some((frame) => frame.state !== "off")) fail("rejected resume still scheduled clicks or showed the dot");
console.log("rejected resume: onFail ran once, 0 clicks scheduled, dot off for 2 s");

failures = 0;
resumeRejects = false;
startOrFail(0);
await settle();
if (started.length || moduleDot() !== "off") fail("bpm 0 (unset) started the click or showed the dot");

startOrFail(90);
await settle();
if (failures) fail("a resumed context reported a failure");
FakeAudioContext.last.outputLatency = 0;
FakeAudioContext.last.baseLatency = 0;
const firstClick = now;
const at90 = run(3, moduleDot);
audio.setMetronomeBpm(180);
const at180 = run(3, moduleDot);
inSync("sync, 90 then 180 bpm, no latency", [...at90, ...at180], started);
const gap = (times: number[]) => times[times.length - 1] - times[times.length - 2];
const late90 = started.filter((time) => time <= firstClick + 3);
if (Math.abs(gap(late90) - model.metronomeBeatSeconds(90)) > 1e-6) fail("clicks at 90 bpm are not 0.667 s apart");
if (Math.abs(gap(started.filter((time) => time <= now)) - model.metronomeBeatSeconds(180)) > 1e-6) fail("clicks after the change to 180 bpm are not 0.333 s apart");
if (model.BEAT_FLASH_SECONDS >= model.metronomeBeatSeconds(300)) fail("flash outlasts the beat at 300 bpm");

audio.stopMetronome();
if (run(2, moduleDot).some((frame) => frame.state !== "off")) fail("dot not hidden after stop");
console.log("stop: dot off for every frame of the next 2 s");

failures = 0;
startOrFail(120);
await settle();
if (run(1, moduleDot).every((frame) => frame.state === "off")) fail("dot never lights while the click plays");
FakeAudioContext.last.state = "suspended";
resumeRejects = true;
dom.document.listeners.filter((listener) => listener.type === "visibilitychange").forEach((listener) => listener.run({}));
await settle();
if (failures !== 1) fail(`a refused resume on return to the page must report a failure (got ${failures})`);
const clicksBefore = started.length;
if (run(2, moduleDot).some((frame) => frame.state !== "off") || started.length !== clicksBefore) fail("click or dot kept going after a refused resume on return");
console.log("return to page, resume refused: onFail ran once, clicks stopped, dot off");
resumeRejects = false;
FakeAudioContext.last.outputLatency = 0.01;
FakeAudioContext.last.baseLatency = 0.005;

const library = JSON.parse(readFileSync(new URL("../scripts/fixtures/seed-15.json", import.meta.url), "utf8")) as { songs: Song[] };
const song = library.songs.find((each) => each.tempo === 90) ?? fail("no 90 bpm seed song");
const beat = model.metronomeBeatSeconds(90);
function Sheet() {
  const metronome = ui.useMetronome(song.id, song.tempo);
  current = metronome;
  const none = () => {};
  return ui.createElement(
    "div",
    null,
    ui.createElement(ui.SongControls, { keyLabel: "D", onTransposeDown: none, onTransposeUp: none, onOriginalKey: none, notation: "notes", onNotation: none, scrolling: false, onToggleScroll: none, onScrollSheet: none }),
    ui.createElement(ui.LeadSheet, { song, scale: 1, semitones: 0, notation: "notes", metronome }),
    ui.createElement(ui.MetronomeSheet, { songTempo: song.tempo, metronome, onClose() {} }),
  );
}
let root = ui.createRoot(dom.container);
root.render(ui.createElement(Sheet));
await settle();

if (sheetDot() !== "none" || iconState() !== "off" || !(icon().getAttribute("aria-label") ?? "").startsWith("Metronome: off")) fail("the sheet must open with the metronome off and no dot");
if (/double/i.test(dom.container.textContent + (icon().getAttribute("aria-label") ?? ""))) fail("the sheet still mentions a double tap");

const heardFrom = (shift: number) => started.map((time) => time + shift);
const sinceTap = started.length;
await tapToBoth();
if (iconState() !== "both" || !(icon().getAttribute("aria-label") ?? "").startsWith("Metronome: sound and beat dot")) fail("taps on the metronome icon must turn it on with sound and beat dot");
const playing = run(3, sheetDot);
if (started.length <= sinceTap) fail("one tap on Metronome scheduled no clicks");
inSync("one tap on: sheet dot", playing, heardFrom(0.01));
const states = new Set(playing.map((frame) => frame.state));
if ([...states].some((state) => state !== "on" && state !== "off")) fail(`dot shows a state other than fully on or off: ${[...states]}`);
const runs = playing.reduce<number[]>((lengths, frame, index) => {
  if (frame.state === "on") {
    if (playing[index - 1]?.state === "on") lengths[lengths.length - 1]++;
    else lengths.push(1);
  }
  return lengths;
}, []);
const flashFrames = Math.round(model.BEAT_FLASH_SECONDS / FRAME);
if (runs.slice(1).some((length) => Math.abs(length - flashFrames) > 1)) fail(`a flash should stay lit ${flashFrames} frames, got ${runs}`);
console.log(`hard flash: only on and off in ${playing.length} frames, each flash lit ${Math.min(...runs.slice(1))}-${Math.max(...runs.slice(1))} frames, off in between`);

await tap(icon());
const offClicks = started.length;
const afterOff = run(2, sheetDot);
if (iconState() !== "off" || afterOff.some((frame) => frame.state !== "none") || started.length !== offClicks) {
  fail("a second single tap must turn the metronome off: no clicks, no dot");
}
console.log("on/off: one tap starts, the next single tap stops; no double tap involved");

const offWithNoDot = () => iconState() === "off" && run(2, sheetDot).every((frame) => frame.state === "none");
FakeAudioContext.last.state = "suspended";
resumeRejects = true;
await tap(icon());
if (!offWithNoDot()) fail("a refused resume on tap must leave the pad Off with no dot");
resumeRejects = false;
await tapToBoth();
if (iconState() !== "both" || run(1, sheetDot).every((frame) => frame.state !== "on")) fail("once audio starts, the pad says On and the dot lights");
FakeAudioContext.last.state = "suspended";
resumeRejects = true;
dom.document.listeners.filter((listener) => listener.type === "visibilitychange").forEach((listener) => listener.run({}));
await settle();
if (!offWithNoDot()) fail("a refused resume on return to the page must turn the pad Off and remove the dot");
resumeRejects = false;
console.log("sheet: a refused resume, on tap or on return to the page, leaves the pad Off and no dot; a working start shows On and lights the dot");

await tapToBoth();

await setting({ indicator: false });
const quietDot = started.length;
if (run(2, sheetDot).some((frame) => frame.state !== "none")) fail("beat dot off must remove the dot");
if (started.length <= quietDot) fail("beat dot off must not stop the click");
if (savedPrefs()?.indicator !== false) fail("beat dot off was not saved");
console.log(`beat dot off: no dot for 2 s while ${started.length - quietDot} clicks still sounded; saved`);
await setting({ indicator: true });

await setting({ sound: false });
run(0.2, sheetDot);
const lastAudible = started[started.length - 1];
const audible = started.length;
const silent = run(3, sheetDot);
if (started.length !== audible) fail(`sound off still scheduled ${started.length - audible} audible clicks`);
const grid = Array.from({ length: 12 }, (_, index) => lastAudible + (index + 1) * beat + 0.01);
inSync("sound off: no click scheduled, dot still on the beat", silent, grid);
if (savedPrefs()?.sound !== false) fail("sound off was not saved");
await setting({ sound: true });
run(0.5, sheetDot);
if (started.length === audible) fail("sound on did not bring the click back");

const context = FakeAudioContext.last;
run(1.1, sheetDot);
await settle();
if (syncShown()) fail("Auto must hide dot sync at a 10 ms wired output latency");
context.outputLatency = 0.2;
inSync("outputLatency 200 ms, read live", run(3, sheetDot), heardFrom(0.2));
await settle();
if (!syncShown()) fail("Auto must show dot sync once outputLatency passes the threshold");
console.log(`auto: dot sync hidden at 10 ms, shown at 200 ms (threshold ${model.HIGH_OUTPUT_LATENCY_SECONDS * 1000} ms)`);

for (let i = 0; i < 5; i++) await tap(byLabel("Dot later"));
if (byLabel("Dot sync offset")?.textContent !== "+50 ms") fail(`dot sync should read +50 ms, got ${byLabel("Dot sync offset")?.textContent}`);
if (savedPrefs()?.syncOffsetMs !== 50) fail("dot sync offset was not saved");
inSync("outputLatency 200 ms + manual +50 ms", run(3, sheetDot), heardFrom(0.25));

context.outputLatency = undefined;
context.baseLatency = 0.03;
inSync("no outputLatency, baseLatency 30 ms + manual +50 ms", run(3, sheetDot), heardFrom(0.08));
await settle();
if (syncShown()) fail("Auto must hide dot sync when the browser reports no outputLatency");

const detected = async (devices: typeof outputs) => {
  outputs = devices;
  run(1.1, sheetDot);
  await settle();
  return syncShown();
};
const output = (deviceId: string, label: string) => ({ kind: "audiooutput", deviceId, label });
if (!(await detected([output("default", "Default - AirPods Pro (Bluetooth)"), output("a1", "AirPods Pro (Bluetooth)")]))) fail("Auto must show dot sync for a Bluetooth output label");
if (await detected([output("default", "Default - MacBook Pro Speakers"), output("a1", "AirPods Pro")])) fail("Auto must follow the current output, not any paired one");
if (await detected([output("", ""), output("", "")])) fail("Auto must hide dot sync when labels are hidden");
if (permissionAsks) fail("detection asked for a permission");
console.log("auto: shown for a Bluetooth label on the current output, hidden for speakers or hidden labels, never asked for a permission");

await setting({ syncMode: "on" });
if (!syncShown()) fail("On must show dot sync with no detection");
context.outputLatency = 0.2;
await setting({ syncMode: "off" });
run(1.1, sheetDot);
await settle();
if (syncShown()) fail("Off must hide dot sync even at 200 ms");
await setting({ syncMode: "on" });
await setting({ indicator: false });
if (syncShown()) fail("dot sync must hide while the beat dot is off");
await setting({ indicator: true });
console.log("on and off: On shows dot sync without detection, Off hides it at 200 ms");

root.unmount();
root = ui.createRoot(dom.container);
root.render(ui.createElement(Sheet));
await settle();
if (byLabel("Dot sync offset")?.textContent !== "+50 ms") fail("dot sync offset did not persist across a reload");
const reloaded = current ? (current as { prefs: { indicator: boolean; sound: boolean; syncMode: string } }).prefs : null;
if (reloaded?.indicator !== true || reloaded?.sound !== true || reloaded?.syncMode !== "on") fail("settings did not reload as saved");
store.set(ui.METRONOME_PREFS_KEY, JSON.stringify({ indicator: false, sound: "loud", syncMode: "maybe", syncOffsetMs: 9999 }));
const parsed = model.parseMetronomePrefs(JSON.parse(store.get(ui.METRONOME_PREFS_KEY)!));
if (parsed.indicator !== false || parsed.sound !== true || parsed.syncMode !== "auto" || parsed.syncOffsetMs !== model.SYNC_OFFSET_MAX_MS) fail("bad saved fields must fall back one by one");
console.log(`persist: +50 ms and the switches reload; bad fields fall back alone; offset ${model.SYNC_OFFSET_MIN_MS}..+${model.SYNC_OFFSET_MAX_MS} ms in ${model.SYNC_OFFSET_STEP_MS} ms steps`);
root.unmount();

audio.stopMetronome();
const speaker = FakeAudioContext.last;
speaker.outputLatency = 0.012;
speaker.drift(1 + 50e-6);
const ORIGIN = 1_731_560_000_000;
const follower = { at: ORIGIN, offset: 412_345.678, skew: 30e-6 };
const bandAt = (perfMs: number): number => ui.band.bandAt(follower as never, (ORIGIN + perfMs) as never);
const bandNow = () => bandAt(now * 1000);
const SPEAKER_MS = 40;
const heardPage = (time: number) => speaker.presented(time) + SPEAKER_MS / 1000;
const heardBand = (time: number) => bandAt(heardPage(time) * 1000);
let gigState = ui.gig.startGig({ gigId: "gig", order: ["song"], leader: "lead", admin: "lead", backup: null, lineup: ["lead"], route: "auto", scrollAlong: false, now: bandNow() as never });
let opId = 0;
const leaderDoes = (op: object) => {
  const out = ui.gig.reduce(gigState, { opId: String(++opId), epoch: 0, ...op } as never, { by: "lead", now: bandNow() as never, lead: 150 });
  if (!out.ok) fail(`the leader's ${JSON.stringify(op)} was refused: ${out.refused}`);
  gigState = out.state;
};
leaderDoes({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
const bandGrid = gigState.click[gigState.click.length - 1].value ?? fail("count-in made no grid");
const beatMs = 60_000 / bandGrid.bpm;
const bandFrom = scheduled.length;
failures = 0;
speaker.rendering = false;
audio.followBand(gigState.click, bandAt, SPEAKER_MS, () => failures++);
await settle();
run(0.05, moduleDot);
if (scheduled.length !== bandFrom) fail("a band click was scheduled before the output reported a timestamp");
speaker.rendering = true;
const tenMinutes = run(600, moduleDot);
const end = bandNow();
const gridBeats: number[] = [];
for (let n = 0; ui.band.beatTime(bandGrid, n) < end - 200; n++) gridBeats.push(ui.band.beatTime(bandGrid, n));
const bandHeard = heardClicks(bandFrom).map(heardBand).filter((at) => at < end - 199);
if (bandHeard.length !== gridBeats.length) fail(`10 minutes at 120 bpm: ${bandHeard.length} clicks heard for ${gridBeats.length} grid beats`);
const worstMs = Math.max(...gridBeats.map((at, i) => Math.abs(bandHeard[i] - at)));
if (!(worstMs <= 0.1)) fail(`click times drift from the band grid under 50 ppm audio drift: worst ${worstMs.toFixed(3)} ms`);
if (failures) fail("a band click reported a failure");
console.log(`band click, 50 ppm audio drift, 30 ppm band skew, ${SPEAKER_MS} ms speaker delay: ${gridBeats.length} clicks over 10 min, each heard within ${(worstMs * 1000).toFixed(2)} µs of its grid beat`);
inSync("band click: dot on each heard click", tenMinutes.slice(-600), heardClicks(bandFrom).map(heardPage), 1e-5);

leaderDoes({ kind: "stop" });
const stopAt = gigState.click[gigState.click.length - 1].at;
if (gigState.click[gigState.click.length - 1].value !== null) fail("Stop made no stop step");
run((stopAt - 60 - bandNow()) / 1000, moduleDot);
if (!heardClicks(bandFrom).some((time) => Math.abs(heardBand(time) - stopAt) < 0.1)) fail("setup: the beat at Stop should already be queued when the Stop arrives 60 ms early");
audio.followBand(gigState.click, bandAt, SPEAKER_MS, () => failures++);
const afterStop = run(3, moduleDot);
const allHeard = heardClicks(bandFrom).map(heardBand);
const pastStop = allHeard.filter((at) => at >= stopAt - 0.1);
if (pastStop.length) fail(`${pastStop.length} clicks heard at or after Stop`);
if (Math.abs(allHeard[allHeard.length - 1] - (stopAt - beatMs)) > 0.1) fail("the last click must be the beat before Stop");
if (afterStop.some((frame) => bandAt(frame.at * 1000) >= stopAt && frame.state !== "off")) fail("the dot lit after Stop");
console.log("band Stop arriving 60 ms before it lands: the queued beat at Stop is silenced, the last click is the beat before, no dot after");

audio.stopMetronome();
leaderDoes({ kind: "countIn", bpm: 100, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
const rejoinGrid = gigState.click[gigState.click.length - 1].value ?? fail("second count-in made no grid");
run((rejoinGrid.startAt + 10_000 - bandNow()) / 1000, moduleDot);
const rejoinFrom = scheduled.length;
const rejoinedAt = bandNow();
audio.followBand(gigState.click, bandAt, SPEAKER_MS, () => failures++);
await settle();
run(2, moduleDot);
const rejoined = heardClicks(rejoinFrom).map(heardBand);
const onRejoinGrid = (at: number) => Math.abs(((at - rejoinGrid.startAt) * rejoinGrid.bpm) / 60_000 - Math.round(((at - rejoinGrid.startAt) * rejoinGrid.bpm) / 60_000)) * (60_000 / rejoinGrid.bpm) < 0.1;
if (!rejoined.length || rejoined.some((at) => at < rejoinedAt) || !rejoined.every(onRejoinGrid)) fail("joining a running grid must click only beats still to come, each on the grid");
console.log(`joining a grid 10 s in: ${rejoined.length} clicks in 2 s, none for beats already past, each on the grid`);

audio.stopMetronome();
const badFrom = scheduled.length;
for (const bpm of [-120, 0, 1e7]) {
  const startAt = bandNow() + 100;
  audio.followBand([{ at: startAt, value: { bpm, beatsPerBar: 4, startAt, firstBar: 0 } }] as never, bandAt, SPEAKER_MS, () => failures++);
  await settle();
  run(0.5, moduleDot);
}
if (scheduled.length !== badFrom) fail(`a band grid at an impossible bpm scheduled ${scheduled.length - badFrom} clicks`);
console.log("band grid at -120, 0 or 10,000,000 bpm: no clicks");

audio.stopMetronome();
speaker.drift(1);
const soloFrom = started.length;
startOrFail(90);
await settle();
run(3, moduleDot);
const solo = started.slice(soloFrom);
if (solo.length < 4 || solo.some((time, i) => i > 0 && Math.abs(time - solo[i - 1] - model.metronomeBeatSeconds(90)) > 1e-6)) fail("solo after a gig must click at 90 bpm again");
audio.stopMetronome();
console.log("solo after a gig: clicks 0.667 s apart on the audio clock");

leaderDoes({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
audio.followBand(gigState.click, bandAt, SPEAKER_MS, () => failures++);
await settle();
for (let i = 0; i < 10; i++) {
  run(0.1, moduleDot);
  audio.followBand(gigState.click, bandAt, SPEAKER_MS, () => failures++);
}
const timersBefore = timersSet;
run(1, moduleDot);
const ticks = timersSet - timersBefore;
if (Math.abs(ticks - 40) > 1) fail(`10 timelines while running must leave one 25 ms scheduler: ${ticks} timers in 1 s, expected 40`);
console.log(`band: 11 timelines delivered while running, then ${ticks} scheduler ticks in the next second`);
audio.stopMetronome();

const restartFrom = started.length;
startOrFail(70);
await settle();
run(2, moduleDot);
const before78 = started.length;
startOrFail(78);
await settle();
run(3, moduleDot);
const restarted = started.slice(restartFrom);
const gaps = restarted.slice(1).map((time, i) => time - restarted[i]);
const expected = gaps.map((_, i) => model.metronomeBeatSeconds(i < before78 - restartFrom ? 70 : 78));
if (gaps.length < 5 || gaps.some((gap, i) => Math.abs(gap - expected[i]) > 1e-6)) {
  fail(`start at 78 bpm on a running 70 bpm click must change the gaps from the next unscheduled beat: ${gaps.map((gap) => gap.toFixed(4)).join(" ")}`);
}
audio.stopMetronome();
console.log(`solo start at 78 bpm while 70 plays: ${before78 - restartFrom} beats 0.857 s apart, then ${gaps.length - (before78 - restartFrom)} gaps of 0.769 s`);

const oldStart = bandNow() + 100;
const oldGrid = { bpm: 120, beatsPerBar: 4, startAt: oldStart, firstBar: 0 };
audio.followBand([{ at: oldStart, value: oldGrid }] as never, bandAt, SPEAKER_MS, () => failures++);
await settle();
run(1.51, moduleDot);
const queuedClick = scheduled[scheduled.length - 1];
if (!(queuedClick.time > speaker.currentTime)) fail("setup: a band click should still be queued");
const queuedBeat = ui.band.beatTime(oldGrid as never, Math.round(((heardBand(queuedClick.time) - oldStart) * 120) / 60_000));
const newStart = queuedBeat + 0.015;
const coincideFrom = scheduled.length - 1;
audio.followBand(
  [
    { at: oldStart, value: oldGrid },
    { at: queuedBeat - 100, value: null },
    { at: newStart, value: { bpm: 120, beatsPerBar: 4, startAt: newStart, firstBar: 0 } },
  ] as never,
  bandAt,
  SPEAKER_MS,
  () => failures++,
);
run(1, moduleDot);
const nearBeat = heardClicks(coincideFrom).map(heardBand).filter((at) => Math.abs(at - newStart) < 1);
if (nearBeat.length !== 1 || Math.abs(nearBeat[0] - newStart) > 0.1) fail(`a new grid beat 15 µs after a queued stopped beat must click once on the new grid: ${nearBeat.length} clicks`);
audio.stopMetronome();
console.log("Stop then a count-in whose first beat is 15 µs after a queued beat: one click, on the new grid");

// ---- a live gig that changes hands, tempo or speaker while the click runs ----------------------------------------

let caseFailures = 0;
async function check(name: string, body: () => Promise<string> | string) {
  try {
    console.log(`ok   ${name} (${await body()})`);
  } catch (error) {
    caseFailures += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
/** The clicks still to sound that nothing has silenced. */
const queued = () => scheduled.filter((click) => click.time > speaker.currentTime && click.gain.cutAt === null);
type Click = Parameters<typeof audio.followBand>[0];
/** Every beat of the click from `from` up to `to`, in band time. Each step's beats end where the next step begins. */
function beatsOf(click: Click, from: number, to: number) {
  const beats: number[] = [];
  click.forEach(({ at, value }, i) => {
    if (!value) return;
    const end = Math.min(to, (click[i + 1]?.at ?? Infinity) - 0.01);
    for (let n = 0; ui.band.beatTime(value, n) < end; n += 1) if (ui.band.beatTime(value, n) >= Math.max(from, at - 0.01)) beats.push(ui.band.beatTime(value, n));
  });
  return beats;
}
/** Asserts each beat is heard once, within `near` milliseconds of its band time, and nothing else is heard. */
function eachOnce(beats: number[], heard: number[], near: number) {
  assert.ok(beats.length > 0, "setup: there are beats to hear");
  const counts = beats.map((beat) => heard.filter((at) => Math.abs(at - beat) <= near).length);
  const twice = counts.filter((count) => count > 1).length;
  const never = counts.filter((count) => count === 0).length;
  assert.ok(!twice && !never && heard.length === beats.length, `${beats.length} beats, ${heard.length} clicks heard: ${twice} beats doubled, ${never} missed`);
}

fakeWindow.performance = { timeOrigin: ORIGIN };
audio.setMetronomeSound(true);
speaker.outputLatency = 0.012;
speaker.jitter = () => 0;

/** One phone of a two-player gig that Lee starts leading: App's `useBandFollow` on the real gig state, with every tap written down. */
async function bandPhone(me: "lee" | "mo", speakerDelayMs: number) {
  let state = ui.gig.startGig({ gigId: "gig", order: ["song"], leader: "lee", admin: "lee", backup: null, lineup: ["lee", "mo"], route: "auto", scrollAlong: false, now: bandNow() as never });
  let ops = 0;
  let render = () => {};
  /** Every step the click has had. The gig itself keeps only the latest. */
  let steps = state.click;
  const taps: string[] = [];
  const scrolling: boolean[] = [];
  const act = (by: "lee" | "mo", op: { kind: string }) => {
    const out = ui.gig.reduce(state, { opId: `op-${(ops += 1)}`, epoch: state.epoch, ...op } as never, { by, now: bandNow() as never, lead: 150 });
    assert.ok(out.ok, `${by}'s ${op.kind} is taken (${JSON.stringify(out)})`);
    state = out.state;
    steps = [...steps.filter((step) => step.at < state.click[0].at), ...state.click];
  };
  const session = {
    view: () => ({ state, leading: state.leader === me }),
    bandNow,
    bandAt: (local: number) => ui.band.bandAt(follower as never, local as never),
    click: () => state.click,
    tap(op: { kind: string }) {
      taps.push(op.kind);
      act(me, op);
      render();
      return { ok: true };
    },
  };
  let delay = speakerDelayMs;
  const song = { id: 1, ref: "local:1", timeSignature: "4/4" };
  const scroll = { setScrolling: (on: boolean) => void scrolling.push(on) };
  function Phone() {
    const metronome = { bpm: 120, playing: false, prefs: { ...model.DEFAULT_METRONOME_PREFS, speakerDelayMs: delay }, setPrefs() {} };
    ui.useBandFollow({ pack: null, session } as never, { current: () => {} }, metronome as never, song as never, scroll);
    return null;
  }
  const page = ui.createRoot(dom.container);
  render = () => page.render(ui.createElement(Phone));
  render();
  await settle();
  return {
    taps,
    scrolling,
    state: () => state,
    steps: () => steps,
    async does(by: "lee" | "mo", op: { kind: string }) {
      act(by, op);
      render();
      await settle();
    },
    async delayBy(ms: number) {
      delay = ms;
      render();
      await settle();
    },
    async leave() {
      page.unmount();
      await settle();
    },
  };
}
const COUNT_IN = { kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 };
const SCROLL = { kind: "scrollStart", version: null, rate: 1, fromSec: 0 };
/** The page stands still for `seconds` while the audio plays on. Timers that came due run when it moves again. */
function holdPage(seconds: number) {
  now += seconds;
  for (const timer of timers.values()) timer.at = Math.max(timer.at, now);
}
/** Runs until a click is queued but has not sounded. */
function untilQueued() {
  for (let i = 0; i < 400 && queued().length === 0; i += 1) run(0.005, moduleDot);
  assert.ok(queued().length > 0, "setup: a click is queued");
}

await check("lead hand-off: the phone handed the lead sends no stop, and the click and the scroll run on", async () => {
  const phone = await bandPhone("mo", 0);
  const from = scheduled.length;
  const begun = bandNow();
  await phone.does("lee", COUNT_IN);
  await phone.does("lee", SCROLL);
  run(3, moduleDot);
  for (const [giver, taker] of [["lee", "mo"], ["mo", "lee"], ["lee", "mo"]] as const) {
    untilQueued();
    await phone.does(giver, { kind: "handOff", to: taker });
    await phone.does(taker, { kind: "accept" });
    const stops = phone.taps.filter((kind) => kind === "stop").length;
    assert.equal(stops, 0, `the phone sent ${stops} stop ops when ${giver} handed ${taker} the lead`);
    run(2, moduleDot);
  }
  const { click, scroll, leader } = phone.state();
  const end = bandNow();
  const heard = heardClicks(from).map((time) => bandAt(speaker.presented(time) * 1000));
  const scrolls = [...phone.scrolling];
  await phone.leave();
  assert.equal(leader, "mo", "setup: the lead has moved");
  assert.ok(ui.gig.latest(click) && ui.gig.latest(scroll), "the band's click and scroll still run");
  assert.ok(scrolls.lastIndexOf(false) < scrolls.indexOf(true), `the chart never stops once it scrolls: ${scrolls}`);
  eachOnce(beatsOf(click, begun, end - 200), heard.filter((at) => at < end - 200), 1);
  return `3 hand-offs, 0 stops, ${heard.length} clicks`;
});

await check("tempo and speaker delay: an update moves the running click in place, with no beat doubled or missed and no stray click", async () => {
  const phone = await bandPhone("lee", 40);
  await phone.does("lee", COUNT_IN);
  run(3, moduleDot);
  const from = scheduled.length;
  const begun = bandNow() + 200;
  let updates = 0;
  for (const [bpm, delay] of [[126, 10], [96, 45], [150, 0], [120, 30]]) {
    for (const update of [() => phone.delayBy(delay), () => phone.does("lee", { kind: "tempo", bpm })]) {
      untilQueued();
      const lit = audio.secondsSinceHeardClick(0);
      await update();
      updates += 1;
      assert.ok(lit !== null && audio.secondsSinceHeardClick(0) !== null, "the click carries on: the last beat heard is still known after the update");
      run(2.5, moduleDot);
    }
  }
  const end = bandNow();
  // A click already queued keeps its time when the speaker delay moves, so a beat may be up to that move off.
  const heard = heardClicks(from).map((time) => bandAt(speaker.presented(time) * 1000)).filter((at) => at >= begun && at < end - 200);
  untilQueued();
  await phone.leave();
  assert.equal(queued().length, 0, "leaving the gig silences what was queued");
  const beats = beatsOf(phone.steps(), 0, end + 1_000);
  const near = heard.map((at) => beats.findIndex((beat) => Math.abs(beat - at) <= 60));
  assert.ok(near.every((n) => n >= 0), `${near.filter((n) => n < 0).length} clicks off the band's grid`);
  const doubled = near.length - new Set(near).size;
  assert.equal(doubled, 0, `${doubled} beats clicked twice`);
  assert.equal(near[near.length - 1] - near[0] + 1, near.length, "no beat is missed");
  return `${updates} updates, ${heard.length} clicks`;
});

const gridFrom = (startAt: number, bpm: number) => [{ at: startAt, value: { bpm, beatsPerBar: 4, startAt, firstBar: 0 } }] as never as Click;
const follow = (click: Click) => audio.followBand(click, bandAt as never, SPEAKER_MS, () => failures++);

await check("stop and restart: stopMetronome silences every queued click, so a quick restart never doubles one", async () => {
  const from = scheduled.length;
  const begun = bandNow() + 100;
  const click = gridFrom(begun, 240);
  let leaked = 0;
  for (let i = 0; i < 40; i += 1) {
    follow(click);
    await settle();
    run(0.03 + (i % 7) * 0.02, moduleDot);
    audio.stopMetronome();
    leaked += queued().length;
    follow(click);
  }
  run(1, moduleDot);
  const end = bandNow();
  audio.stopMetronome();
  leaked += queued().length;
  assert.equal(leaked, 0, `${leaked} queued clicks outlived a stop`);
  const heard = heardClicks(from).map(heardBand);
  eachOnce(beatsOf(click, begun, end - 200), heard.filter((at) => at < end - 200), 0.1);

  // A move too small to read as a new output, made while stopped, leaves no old stamps to pull the next start off.
  follow(click);
  run(0.5, moduleDot);
  audio.stopMetronome();
  speaker.outputLatency = 0.032;
  const again = scheduled.length;
  follow(click);
  run(0.5, moduleDot);
  audio.stopMetronome();
  const off = scheduled.slice(again).map(({ time }) => Math.min(...beatsOf(click, heardBand(time) - 150, heardBand(time) + 150).map((beat) => Math.abs(beat - heardBand(time)))));
  speaker.outputLatency = 0.012;
  assert.ok(off.length > 0 && off.every((ms) => ms <= 0.1), `after a stop, a 20 ms output move and a start, clicks are ${off.map((ms) => ms.toFixed(2))} ms off`);

  startOrFail(200);
  await settle();
  untilQueued();
  audio.stopMetronome();
  assert.equal(queued().length, 0, "a solo stop silences its queued click too");
  return `43 stops, ${heard.length} clicks`;
});

await check("audio route: a jump past 30 ms is followed at once, and a stamp of 0 mid-gig is ignored", async () => {
  // Late stamps on every third read, as an Android phone gives, so only a smoothed anchor holds the beat.
  let stamps = 0;
  speaker.jitter = () => ((stamps += 1) % 3 === 0 ? 20 : 0);
  try {
    const from = scheduled.length;
    const click = gridFrom(bandNow() + 100, 200);
    follow(click);
    await settle();
    run(2, moduleDot);
    for (const latency of [0.2, 0.012, 0.09]) {
      for (let i = 0; i < 4; i += 1) {
        speaker.rendering = false;
        run(0.03, moduleDot);
        speaker.rendering = true;
        run(0.3, moduleDot);
      }
      speaker.outputLatency = latency;
      stamps = 0;
      const moved = scheduled.length;
      run(1.5, moduleDot);
      const off = scheduled.slice(moved).map(({ time }) => {
        const [beat] = beatsOf(click, heardBand(time) - 150, heardBand(time) + 150);
        return Math.abs(heardBand(time) - beat);
      });
      assert.ok(off.length >= 4 && off.every((ms) => ms <= 0.1), `clicks queued after the output moved to ${latency * 1000} ms are ${Math.max(...off).toFixed(2)} ms off`);
    }
    assert.ok(scheduled.slice(from).every(({ time }) => Number.isFinite(time)), "every click has a time");
    audio.stopMetronome();
    assert.equal(queued().length, 0, "the stop silences what was queued");
    return `3 moves, 12 zero stamps, ${scheduled.length - from} clicks`;
  } finally {
    speaker.jitter = () => 0;
    speaker.rendering = true;
    speaker.outputLatency = 0.012;
    audio.stopMetronome();
  }
});

await check("lookahead: a page held still for 120 ms misses no band beat, and the audio clock is asked for low latency", async () => {
  const from = scheduled.length;
  const begun = bandNow() + 200;
  const click = gridFrom(begun, 187);
  follow(click);
  await settle();
  for (let i = 0; i < 60; i += 1) {
    run(0.2 + (i % 11) * 0.007, moduleDot);
    holdPage(0.12);
  }
  run(0.5, moduleDot);
  const end = bandNow();
  audio.stopMetronome();
  eachOnce(beatsOf(click, begun, end - 200), heardClicks(from).map(heardBand).filter((at) => at < end - 200), 0.1);
  assert.equal(speaker.options?.latencyHint, "interactive", "the AudioContext's latencyHint");
  return "60 holds";
});

await check("500 seeded gigs of late stamps, output moves, stops and starts: every beat within 2 ms, none doubled, no click left behind", async () => {
  let seed = Number(process.env.SEED ?? 20261229);
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (low: number, high: number) => low + random() * (high - low);
  // The band's clock runs 30 ppm off the page's, which adds a few microseconds to a stamp's 2 ms. Every stamp is up to 2 ms off, and every third one after a start or an output move is 8 to 24 ms off.
  let stamps = 0;
  speaker.jitter = () => ((stamps += 1) % 3 === 0 ? (random() < 0.5 ? -1 : 1) * between(8, 24) : between(-2, 2));
  let worst = 0;
  let leaked = 0;
  let doubled = 0;
  let clicks = 0;
  try {
    for (let input = 0; input < 500; input += 1) {
      const click = gridFrom(bandNow() + between(-3_000, 200), Math.round(between(40, 240)));
      let from = scheduled.length;
      const close = () => {
        const beats = heardClicks(from).map((time) => Math.round(((heardBand(time) - click[0].value!.startAt) * click[0].value!.bpm) / 60_000));
        doubled += beats.length - new Set(beats).size;
      };
      const start = async () => {
        stamps = 0;
        from = scheduled.length;
        follow(click);
        await settle();
      };
      await start();
      for (let step = 0; step < 4; step += 1) {
        const mark = scheduled.length;
        run(between(0.05, 0.5), moduleDot);
        for (const { time } of scheduled.slice(mark)) {
          const { bpm, startAt } = click[0].value!;
          const beat = ((heardBand(time) - startAt) * bpm) / 60_000;
          worst = Math.max(worst, Number.isFinite(beat) ? (Math.abs(beat - Math.round(beat)) * 60_000) / bpm : Infinity);
          clicks += 1;
        }
        if (random() < 0.5) {
          audio.stopMetronome();
          leaked += queued().length;
          close();
          await start();
        } else {
          close();
          from = scheduled.length;
          // A move of 40 ms or more is a new output. Its first stamps are good ones, as after a start.
          speaker.outputLatency = (speaker.outputLatency ?? 0) > 0.1 ? between(0.005, 0.05) : between(0.15, 0.3);
          stamps = 0;
        }
      }
      audio.stopMetronome();
      leaked += queued().length;
      close();
    }
  } finally {
    speaker.jitter = () => 0;
    speaker.outputLatency = 0.012;
    audio.stopMetronome();
  }
  const result = `worst ${worst.toFixed(2)} ms, ${doubled} doubled, ${leaked} left behind, ${clicks} clicks`;
  assert.ok(clicks > 1_000 && worst <= 2.01 && doubled === 0 && leaked === 0, result);
  return result;
});

const css = stylesText();
const dotRule = css.match(/\.beat-dot \{[^}]*\}/)?.[0] ?? fail("no .beat-dot rule");
if (!/width: 12px/.test(dotRule) || !/height: 12px/.test(dotRule)) fail("the beat dot must be 12 px");
if (/\.beat-dot[^{]*\{[^}]*(opacity|transition|animation)/.test(css)) fail("the beat dot must flash hard: no dim, fade or animation");
console.log("dot style: 12 px, no dim, fade or animation");

if (caseFailures) fail(`${caseFailures} live gig cases failed`);
console.log("metronome checks passed");
process.exit(0);
