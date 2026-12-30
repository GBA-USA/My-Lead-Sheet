/**
 * check:metronome-choice (Terry t2812u, Dec 30 2026). The metronome stays on or off as the musician last chose. With no
 * known tempo it waits, silent, and beats in once there is one.
 *
 * App's own `useMetronome`, metronome icon and `useBandFollow` run here on a made-up page address, a made-up audio clock
 * and the real gig state, with Lee leading and this phone following. Each case taps the icon as a player does, moves the
 * page, and reads the icon and the clicks given to the audio clock.
 *
 * - Band: a follower's off, and a follower's on, are kept through leaving the gig stage, coming back, a reload and a song change.
 *   The off is that musician's, so another account on the phone still hears the band.
 * - Solo: on stays on into the next song at its tempo, and off stays off. A song with no tempo is silent until it has one.
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { fakeDom, type FakeElement } from "./fake-dom.ts";

const entry = `
  export { stopMetronome } from "./src/metronome-audio.ts";
  export { StageMetronome, useMetronome } from "./src/metronome-view.tsx";
  export { MetronomeButton } from "./src/controls.tsx";
  export { metronomeId } from "./src/setlist-band-songs.ts";
  export { useBandFollow } from "./src/gig-live.tsx";
  export { reduce, startGig } from "./src/gig-state.ts";
  export { SIGNED_IN_KEY, forgetAccountHere } from "./src/storage.ts";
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
const bundle = join(mkdtempSync(join(tmpdir(), "check-metronome-choice-")), "metronome.mjs");
writeFileSync(bundle, bundled.outputFiles[0].text);

// ---- a page, its address, its storage and its audio clock ----------------------------------------------------------

/** Seconds, for the page, the audio clock and the band alike. */
let now = 1;
type Click = { time: number; gain: { cutAt: number | null } };
const clicks: Click[] = [];
const param = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
class FakeAudioContext {
  state = "running";
  destination = {};
  outputLatency = 0;
  baseLatency = 0;
  get currentTime() {
    return now;
  }
  getOutputTimestamp() {
    return { contextTime: now, performanceTime: now * 1000 };
  }
  resume() {
    return Promise.resolve();
  }
  createOscillator() {
    const osc = {
      type: "",
      frequency: param,
      gain: { cutAt: null } as Click["gain"],
      onended: null,
      connect: (gain: Click["gain"]) => void (osc.gain = gain),
      disconnect() {},
      start: (time: number) => void clicks.push({ time, gain: osc.gain }),
      stop() {},
    };
    return osc;
  }
  createGain() {
    const gain = { gain: param, cutAt: null as number | null, connect() {}, disconnect: () => void (gain.cutAt ??= now) };
    return gain;
  }
}

const timers = new Map<number, { at: number; every: number | null; run: () => void }>();
let nextTimer = 1;
const timer = (run: () => void, ms: number, every: boolean) => {
  timers.set(nextTimer, { at: now + ms / 1000, every: every ? ms / 1000 : null, run });
  return nextTimer++;
};
/** Moves the clock on, running each timer when it is due. */
function run(seconds: number) {
  const end = now + seconds;
  for (;;) {
    const [id, due] = [...timers].sort((a, b) => a[1].at - b[1].at)[0] ?? [];
    if (id === undefined || !due || due.at > end) break;
    now = Math.max(now, due.at);
    if (due.every === null) timers.delete(id);
    else due.at += due.every;
    due.run();
  }
  now = end;
}

const dom = fakeDom();
const store = new Map<string, string>();
const hashListeners = new Set<() => void>();
const location = { hash: "#/songs" };
const fakeWindow = {
  document: dom.document,
  location,
  performance: { timeOrigin: 0 },
  AudioContext: FakeAudioContext,
  HTMLIFrameElement: class {},
  setTimeout: (go: () => void, ms: number) => timer(go, ms, false),
  setInterval: (go: () => void, ms: number) => timer(go, ms, true),
  clearTimeout: (id: number) => timers.delete(id),
  clearInterval: (id: number) => timers.delete(id),
  addEventListener: (type: string, heard: () => void) => void (type === "hashchange" && hashListeners.add(heard)),
  removeEventListener: (type: string, heard: () => void) => void (type === "hashchange" && hashListeners.delete(heard)),
};
Object.assign(globalThis, {
  window: fakeWindow,
  document: dom.document,
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  },
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
});
const errors: string[] = [];
const { error: say } = console;
console.error = (...words: unknown[]) => {
  errors.push(words.map(String).join(" "));
  say(...words);
};

type Ui = {
  stopMetronome: typeof import("../src/metronome-audio.ts").stopMetronome;
  StageMetronome: unknown;
  useMetronome: typeof import("../src/metronome-view.tsx").useMetronome;
  MetronomeButton: unknown;
  metronomeId: typeof import("../src/setlist-band-songs.ts").metronomeId;
  useBandFollow: typeof import("../src/gig-live.tsx").useBandFollow;
  reduce: typeof import("../src/gig-state.ts").reduce;
  startGig: typeof import("../src/gig-state.ts").startGig;
  SIGNED_IN_KEY: string;
  forgetAccountHere: typeof import("../src/storage.ts").forgetAccountHere;
  createElement: (type: unknown, props?: object | null, ...children: unknown[]) => unknown;
  createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
};
const ui: Ui = await import(pathToFileURL(bundle).href);
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((done) => setImmediate(done));
};

// ---- a phone with three own songs, following a live gig that Lee leads ----------------------------------------------

type MadeSong = { id: number; ref: string; tempo: number | null; timeSignature: string };
const madeSong = (id: number, ref: string, tempo: number | null): MadeSong => ({ id, ref, tempo, timeSignature: "4/4" });
const SOLO: Record<string, MadeSong> = {
  "#/song/1": madeSong(1, "local:1", 120),
  "#/song/2": madeSong(2, "local:2", 90),
  "#/song/3": madeSong(3, "local:3", null),
};
const [FIRST, SECOND, NO_TEMPO] = Object.keys(SOLO);
const GIG: Record<string, MadeSong> = { a: madeSong(0, "band:x/a", 120), b: madeSong(0, "band:x/b", 90), c: madeSong(0, "band:x/c", null) };
const STAGE = "#/gig/band_x/gig_x/0";

const bandNow = () => (now * 1000) as never;
const startGig = () => ui.startGig({ gigId: "gig_x", order: Object.keys(GIG), leader: "lee", admin: "lee", backup: null, lineup: ["lee", "mo"], route: "auto", scrollAlong: false, now: bandNow() } as never);
let gig = startGig();
let ops = 0;
const session = { view: () => ({ state: gig, leading: false }), bandNow, bandAt: (local: number) => local, click: () => gig.click, tap: () => assert.fail("a follower's phone sends the band nothing") };
const following = { pack: { gig: { bandId: "x" } }, session };

let metronome: ReturnType<Ui["useMetronome"]>;
/** App's wiring of the metronome: the song in view, the band's click while it follows the gig on screen, and the icon. */
function Phone() {
  const onStage = location.hash === STAGE;
  const song = onStage ? GIG[gig.current[gig.current.length - 1].value as string] : SOLO[location.hash];
  metronome = ui.useMetronome(song ? ui.metronomeId(song as never, onStage) : null, song?.tempo ?? null);
  ui.useBandFollow((onStage ? following : null) as never, { current: () => {} }, metronome, (song ?? null) as never, { setScrolling() {} });
  if (!song) return null;
  const icon = ui.createElement(ui.MetronomeButton);
  if (!onStage) return icon;
  return ui.createElement(ui.StageMetronome, { value: { owner: {}, songTempo: song.tempo, metronome: { ...metronome, bpm: metronome.bpm ?? 0, toggle: metronome.toggleBand } } }, icon);
}
let root = ui.createRoot(dom.container);
const draw = async () => {
  root.render(ui.createElement(Phone));
  await settle();
};
const go = async (hash: string) => {
  location.hash = hash;
  for (const heard of [...hashListeners]) heard();
  await draw();
};
const reload = async () => {
  root.unmount();
  ui.stopMetronome();
  root = ui.createRoot(dom.container);
  await draw();
};
/** The app opens on My Songs for `who`, with nothing chosen on this phone before. */
const freshPhone = async (who: string) => {
  store.clear();
  store.set(ui.SIGNED_IN_KEY, who);
  location.hash = "#/songs";
  await reload();
};
const icon = () => dom.container.elements.find((el: FakeElement) => (el.getAttribute("class") ?? "").split(" ").includes("metronome-pill")) ?? assert.fail("no metronome icon");
const tapIcon = async () => {
  dom.click(icon());
  await settle();
};
const lee = async (op: object) => {
  const out = ui.reduce(gig, { opId: `op-${(ops += 1)}`, epoch: gig.epoch, ...op } as never, { by: "lee", now: bandNow(), lead: 150 } as never);
  assert.ok(out.ok, `Lee's change is taken (${JSON.stringify(out)})`);
  gig = out.state;
  await draw();
  run(3);
};
const leeMovesTo = (key: string) => lee({ kind: "goTo", key, tempo: { bpm: GIG[key].tempo, beatsPerBar: 4 } });

/** The times of the clicks heard over the next `seconds`: scheduled, and not silenced before they sound. */
async function heard(seconds = 4): Promise<number[]> {
  const from = now;
  run(seconds);
  await settle();
  return clicks.filter(({ time, gain }) => time >= from && time < now && (gain.cutAt === null || gain.cutAt > time)).map(({ time }) => time);
}
const isOn = async (bpm: number, what: string) => {
  const times = await heard();
  assert.equal(icon().getAttribute("aria-pressed"), "true", `${what}: the icon reads on`);
  assert.ok(times.length >= Math.floor((4 * bpm) / 60) - 1, `${what}: the click sounds (${times.length} clicks in 4 s)`);
  for (const [i, time] of times.slice(1).entries()) assert.ok(Math.abs(time - times[i] - 60 / bpm) < 1e-3, `${what}: the click runs at ${bpm} bpm (a gap of ${(time - times[i]).toFixed(3)} s)`);
  return times;
};
const isOff = async (what: string) => {
  assert.deepEqual(await heard(), [], `${what}: no click sounds`);
  assert.equal(icon().getAttribute("aria-pressed"), "false", `${what}: the icon reads off`);
};
/** A new gig, with the musician on its stage and the band's click running at the first song's tempo. */
const onStageWithClick = async (who: string) => {
  await freshPhone(who);
  gig = startGig();
  await go(STAGE);
  await lee({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
  await isOn(120, "setup, the band's click");
};

let failed = 0;
async function check(name: string, body: () => Promise<void>) {
  errors.length = 0;
  try {
    await body();
    assert.deepEqual(errors, [], "no error is reported");
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---- the band ------------------------------------------------------------------------------------------------------

await check("B1 a follower turns the click off, leaves the stage and returns: still off, after a reload too", async () => {
  await onStageWithClick("mo");
  await tapIcon();
  await isOff("once turned off");
  await go("#/songs");
  await go(STAGE);
  await isOff("back on the stage");
  await reload();
  await isOff("after a reload");
});

await check("B2 a follower leaves the click on, leaves the stage and returns: still on", async () => {
  await onStageWithClick("mo");
  await go("#/songs");
  await go(STAGE);
  await isOn(120, "back on the stage");
});

await check("B3 a new choice replaces the old one: off, then on again, leaves and returns on", async () => {
  await onStageWithClick("mo");
  await tapIcon();
  await tapIcon();
  await go("#/songs");
  await go(STAGE);
  await isOn(120, "back on the stage");
});

await check("B4 the off is that musician's: another account on the phone hears the band, and the first one is still off", async () => {
  await onStageWithClick("mo");
  await tapIcon();
  await go("#/songs");
  store.set(ui.SIGNED_IN_KEY, "kit");
  await go(STAGE);
  await isOn(120, "Kit on the same phone");
  await go("#/songs");
  store.set(ui.SIGNED_IN_KEY, "mo");
  await go(STAGE);
  await isOff("Mo again");
});

await check("B5 a band song change keeps an on choice on, waits through a song with no tempo, and beats in on a bar line", async () => {
  await onStageWithClick("mo");
  await leeMovesTo("b");
  await isOn(90, "the next song");
  await leeMovesTo("c");
  assert.deepEqual(await heard(), [], "a song with no tempo is silent");
  await lee({ kind: "tempo", bpm: 100 });
  const { startAt } = gig.click[gig.click.length - 1].value ?? assert.fail("the band's click runs again");
  assert.ok(clicks.some(({ time, gain }) => Math.abs(time * 1000 - startAt) < 1 && gain.cutAt === null), "the first beat of the new bar sounds");
  assert.ok(!clicks.some(({ time }) => time * 1000 > startAt - 4000 && time * 1000 < startAt - 1), "and nothing sounds before that bar line");
  await isOn(100, "once the song has a tempo");
});

await check("B6 a band song change keeps an off choice off, through a song with no tempo and after a return", async () => {
  await onStageWithClick("mo");
  await tapIcon();
  for (const key of ["b", "c", "b"]) {
    await leeMovesTo(key);
    await isOff(`on song ${key}`);
  }
  await go("#/songs");
  await go(STAGE);
  await leeMovesTo("a");
  await isOff("on the song after the return");
});

await check("B7 a change in Settings keeps the off, and deleting the account takes it off the phone", async () => {
  await onStageWithClick("mo");
  await tapIcon();
  await go("#/songs");
  metronome.setPrefs({ syncOffsetMs: 40 });
  await go(STAGE);
  await isOff("after a change in Settings");
  await go("#/songs");
  assert.ok(ui.forgetAccountHere("mo"), "the phone forgets the account");
  assert.ok(![...store.values()].some((value) => value.includes('"mo"')), "nothing stored names the account");
  await go(STAGE);
  await isOn(120, "with nothing chosen any more");
});

// ---- solo practice -------------------------------------------------------------------------------------------------

await check("S1 solo, on: the next song clicks at its own tempo, straight on or by way of the list, and after the gig stage", async () => {
  await freshPhone("mo");
  await go(FIRST);
  await tapIcon();
  await isOn(120, "the first song");
  await go(SECOND);
  await isOn(90, "the next song");
  await go("#/songs");
  assert.deepEqual(await heard(), [], "the list of songs is silent");
  await go(FIRST);
  await isOn(120, "a song opened from the list");
  await go(STAGE);
  await go(SECOND);
  await isOn(90, "a song after the gig stage");
});

await check("S2 solo, off: the next song stays off, whether never turned on or turned off again", async () => {
  await freshPhone("mo");
  await go(FIRST);
  await isOff("never turned on");
  await go(SECOND);
  await isOff("the next song");
  await tapIcon();
  await isOn(90, "turned on");
  await tapIcon();
  await go(FIRST);
  await isOff("the song after it is turned off");
});

await check("S3 solo, on: a song with no tempo is silent, then beats in at the tempo it is given", async () => {
  await freshPhone("mo");
  await go(FIRST);
  await tapIcon();
  await go(NO_TEMPO);
  await isOff("no tempo");
  const setAt = now;
  metronome.setBpm(100);
  await settle();
  const [first] = await isOn(100, "once it has a tempo");
  assert.ok(first - setAt < 0.6, `it beats in at once (${(first - setAt).toFixed(3)} s)`);
  await go(NO_TEMPO);
  await go(SECOND);
  await isOn(90, "the song after it");
});

await check("S4 solo, never turned on: a song with no tempo never starts the click, not even once it has a tempo", async () => {
  await freshPhone("mo");
  await go(NO_TEMPO);
  await isOff("no tempo");
  metronome.setBpm(100);
  await settle();
  await isOff("with a tempo");
});

await check("S5 solo, on: another account on the phone does not inherit it", async () => {
  await freshPhone("mo");
  await go(FIRST);
  await tapIcon();
  await go("#/songs");
  store.set(ui.SIGNED_IN_KEY, "kit");
  await go(SECOND);
  await isOff("Kit's first song");
});

root.unmount();
if (failed) {
  console.error(`check:metronome-choice failed: ${failed} cases`);
  process.exit(1);
}
console.log("check:metronome-choice passed");
