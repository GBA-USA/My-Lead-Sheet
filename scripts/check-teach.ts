import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { existingLibrary } from "./app-page.ts";
import { fakeDom, type FakeElement } from "./fake-dom.ts";
import type { ScrollVersions } from "../src/storage.ts";
import { SEEDED_ID, songDraftKey } from "./seeded-keys.ts";

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
}

const entry = `
  export { App } from "./src/App.tsx";
  export { loadScrollVersions, saveScrollVersions } from "./src/storage.ts";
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
const bundle = join(mkdtempSync(join(tmpdir(), "check-teach-")), "teach.mjs");
writeFileSync(bundle, bundled.outputFiles[0].text);

const CHAIN_BREAKER = 10;
const RUNTIME = 197;

let now = 0;
let nextId = 1;
const frames = new Map<number, (time: number) => void>();
const existing = await existingLibrary();
const store = new Map<string, string>([["leadSheetsSignedIn", SEEDED_ID], [existing.key, existing.text]]);
const dom = fakeDom();

/** #sheet-scroll: 800px tall over a 5000px page whose chord section runs from 1000px to 4000px. */
const sheet = {
  scrollTop: 0,
  scrollHeight: 5000,
  clientHeight: 800,
  listeners: new Map<string, () => void>(),
  getBoundingClientRect: () => ({ top: 0 }),
  scrollTo: (_x: number, y: number) => void (sheet.scrollTop = y),
  addEventListener: (type: string, run: () => void) => void sheet.listeners.set(type, run),
  removeEventListener: (type: string) => void sheet.listeners.delete(type),
};
const chart = { getBoundingClientRect: () => ({ top: 1000 - sheet.scrollTop }), offsetHeight: 3000 };
const getElementById = (id: string) => (id === "sheet-scroll" ? sheet : id === "chord-section" ? chart : null);
Object.assign(dom.document, {
  getElementById,
  oninput: null,
  querySelectorAll: () => [],
  createElementNS: (_namespace: string, name: string) => dom.document.createElement(name),
});

const location = { hash: `#/song/${CHAIN_BREAKER}` };
const windowListeners = new Map<string, Set<() => void>>();
Object.assign(globalThis, {
  window: {
    document: dom.document,
    location,
    HTMLIFrameElement: class {},
    addEventListener: (type: string, run: () => void) => void (windowListeners.get(type) ?? windowListeners.set(type, new Set()).get(type)!).add(run),
    removeEventListener: (type: string, run: () => void) => void windowListeners.get(type)?.delete(run),
    setTimeout: () => nextId++,
    clearTimeout() {},
    setInterval: () => nextId++,
    clearInterval() {},
  },
  document: dom.document,
  // Host stubs, signed-in start: App's signed-in hooks call the bare global (src/account.tsx:215).
  addEventListener: (type: string, run: () => void) => void (windowListeners.get(type) ?? windowListeners.set(type, new Set()).get(type)!).add(run),
  removeEventListener: (type: string, run: () => void) => void windowListeners.get(type)?.delete(run),
  history: { replaceState() {} },
  ResizeObserver: class {
    observe() {}
    disconnect() {}
  },
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
  requestAnimationFrame: (run: (time: number) => void) => {
    frames.set(nextId, run);
    return nextId++;
  },
  cancelAnimationFrame: (id: number) => frames.delete(id),
});
Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => now * 1000 } });

/** Loaded after the DOM stand-ins, since React checks for input events once, as it loads. */
const ui: Pick<typeof import("../src/storage.ts"), "loadScrollVersions" | "saveScrollVersions"> & {
  App: unknown;
  createElement: (type: unknown) => unknown;
  createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
} = await import(pathToFileURL(bundle).href);

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((done) => setImmediate(done));
};
async function play(seconds: number) {
  const end = now + seconds;
  while (now < end - 1e-9 && frames.size) {
    now += 1 / 60;
    const due = [...frames.values()];
    frames.clear();
    for (const run of due) run(now * 1000);
  }
  await settle();
}

const elements = () => dom.container.elements;
const bar = () => elements().find((el) => el.getAttribute("class") === "teach-bar");
const barText = () => bar()?.textContent ?? "";
const button = (name: string, within: () => FakeElement | undefined = () => dom.container) =>
  within()?.elements.find((el) => el.nodeName === "BUTTON" && (el.getAttribute("aria-label") ?? el.textContent) === name);
const dialog = () => elements().find((el) => el.getAttribute("role") === "dialog");
const menuItems = () => elements().filter((el) => el.getAttribute("role")?.startsWith("menuitem"));
const moreButton = () => elements().find((el) => el.getAttribute("class") === "version-more");
const chip = () => line()?.elements.find((el) => el.getAttribute("role") === "radio" && el.getAttribute("aria-checked") === "true")?.textContent;
const line = () => elements().find((el) => el.getAttribute("class") === "song-line");
const lineText = () => line()?.textContent ?? "";
const drafted = () => store.has(songDraftKey(CHAIN_BREAKER));
const scrollOn = () => sheet.listeners.has("pointerdown");

async function tap(target: FakeElement | undefined, name: string) {
  if (!target) throw new Error(`no "${name}" button in: ${dom.container.textContent.slice(0, 300)}`);
  dom.click(target);
  await settle();
}
async function chooseVersion(item: string) {
  await tap(moreButton(), "More");
  await tap(menuItems().find((el) => el.textContent === item), item);
}
const question = () => elements().find((el) => el.getAttribute("role") === "dialog" && el.elements.some((child) => child.nodeName === "H2" && child.textContent === "Save this as your version?"));
async function route(hash: string) {
  location.hash = hash;
  for (const run of [...(windowListeners.get("hashchange") ?? [])]) run();
  await settle();
}
async function leaveAndAnswer(answer: "Save" | "Don't save") {
  await route("#/songs");
  await tap(button(answer, question), answer);
  await route(`#/song/${CHAIN_BREAKER}`);
}
const teach = async () => {
  await tap(button("Scroll settings"), "Scroll settings");
  await tap(button("Learn this song"), "Learn this song");
  await tap(button("Learn by user"), "Learn by user");
};
/** Sends `type` to `target` the way a browser does: capture listeners on the way down, then bubble listeners up. */
async function fire(target: FakeElement, type: string, extra: object = {}) {
  const event = { type, target, bubbles: true, cancelable: false, defaultPrevented: false, timeStamp: 0, preventDefault() {}, stopPropagation() {}, ...extra };
  const path: FakeElement[] = [];
  for (let node: FakeElement | null = target; node; node = node.parentNode) path.push(node);
  for (const [nodes, capture] of [[[...path].reverse(), true], [path, false]] as const) {
    for (const node of nodes) for (const listener of node.listeners.filter((each) => each.type === type && each.capture === capture)) listener.run(event);
  }
  await settle();
}
/** Types into a text field the way a browser does: a text input's value changes, then an input event bubbles up. */
async function type(field: FakeElement | undefined, text: string) {
  if (!field) throw new Error("no text field to type into");
  Object.assign(field, { type: "text", value: text });
  await fire(field, "input");
}
/** Taps a field, types `text`, and presses Enter, which leaves the field. */
async function enter(field: FakeElement | undefined, text: string) {
  if (!field) throw new Error(`no field to enter "${text}" in: ${dom.container.textContent.slice(0, 300)}`);
  await fire(field, "focusin");
  await type(field, text);
  await fire(field, "keydown", { key: "Enter" });
  await fire(field, "focusout");
}
const field = (label: string) => elements().find((el) => el.nodeName === "INPUT" && el.getAttribute("aria-label") === label);
const pageElements = () => dom.document.body.elements;
const metronomeSheet = () => pageElements().find((el) => el.getAttribute("role") === "dialog" && (el.getAttribute("class") ?? "").includes("metronome-sheet"));
/** The metronome's bpm in the Tempo sheet, which the speed beside the icon opens over the page and ✕ closes. */
async function metronomeBpm() {
  const speed = elements().find((el) => el.getAttribute("class") === "metronome-bpm");
  if (!speed) throw new Error(`no "the metronome's speed" button in: ${dom.container.textContent.slice(0, 300)}`);
  await tap(speed, "the metronome's speed");
  const bpm = Number(metronomeSheet()?.elements.find((el) => el.getAttribute("class") === "metronome")?.getAttribute("data-bpm"));
  await tap(button("Close", metronomeSheet), "Close");
  return bpm;
}

const marks = (...at: [number, number][]) => at.map(([time, progress]) => ({ at: time, progress }));
const V1 = { name: "V1", bpm: 78, marks: marks([0, 0], [40, 0.2], [48, 0.2], [RUNTIME + 8, 1]) };
const LEARNED = {
  name: "Slow intro",
  bpm: 78,
  marks: marks([0, 0], [3, 0], [RUNTIME, 1]),
  learned: { beatsPerBar: 4, downbeat: 3, beats: [3, 3.77], sections: [{ heading: "INTRO", at: 3 }], vocals: [] },
};
const saved = () => ui.loadScrollVersions(`local/${CHAIN_BREAKER}`);
const same = (a: ScrollVersions, b: ScrollVersions) => JSON.stringify(a) === JSON.stringify(b);

let root = ui.createRoot(dom.container);
async function open(versions: ScrollVersions) {
  root.unmount();
  for (const key of [...store.keys()]) if (key.startsWith("leadSheetsSongDraft")) store.delete(key);
  ui.saveScrollVersions(`local/${CHAIN_BREAKER}`, versions);
  now += 1;
  sheet.scrollTop = 0;
  root = ui.createRoot(dom.container);
  root.render(ui.createElement(ui.App));
  await settle();
}

async function scenario(name: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    check(false, `${name}: ${(error as Error).message}`);
  }
}

await scenario("Discard while teaching", async () => {
  const before = { versions: [V1], selected: 0 };
  await open(before);
  await teach();
  check(barText().startsWith("Teaching") && scrollOn(), "Teach starts a take and the scroll");
  check(!!button("Discard", bar) && !!button("Done", bar), `while teaching the bar offers Discard and Done (${barText()})`);
  await play(20);
  await tap(button("Hold"), "Hold");
  await play(4);
  await tap(button("Discard", bar), "Discard");
  check(barText().includes("Discard this take?") && !!button("Cancel", bar), `Discard asks once before throwing the take away (${barText()})`);
  check(scrollOn(), "asking does not stop the take yet");
  await tap(button("Cancel", bar), "Cancel");
  check(barText().startsWith("Teaching") && !!button("Continue", bar), "Cancel goes back to the take, still held");
  await tap(button("Discard", bar), "Discard");
  await tap(button("Discard", bar), "Discard (confirm)");
  check(!barText().startsWith("Teaching") && !scrollOn(), "confirming stops the take and the scroll");
  check(!dialog() && !drafted(), "a discarded take opens no sheet and leaves no draft");
  check(same(saved(), before), `Discard leaves the saved versions untouched (${JSON.stringify(saved().versions.map((v) => v.name))}, selected ${saved().selected})`);
});

await scenario("Delete a saved version", async () => {
  await open({ versions: [V1, LEARNED], selected: 1 });
  await chooseVersion("Delete");
  check(lineText().includes("Delete Slow intro?"), `Delete names the version and asks once (${lineText()})`);
  await tap(button("Cancel", line), "Cancel");
  check(saved().versions.length === 2 && saved().selected === 1, "Cancel keeps it");
  await chooseVersion("Delete");
  await tap(button("Delete", line), "Delete (confirm)");
  const after = saved();
  check(after.versions.length === 1 && after.versions[0].name === "V1", `only the learned "Slow intro" is deleted (${JSON.stringify(after.versions.map((v) => v.name))})`);
  check(after.selected === null && chip() === "Original", `the selection falls back to the default even scroll (selected ${after.selected}, ${chip()})`);
  check(!moreButton() && !button("Delete", line), "with Original chosen and one version there is no More button and nothing to delete");

  await open({ versions: [V1, LEARNED], selected: 0 });
  await chooseVersion("Delete");
  await tap(button("Delete", line), "Delete (confirm)");
  check(JSON.stringify(saved().versions.map((v) => v.name)) === '["Slow intro"]' && saved().selected === null, "deleting V1 keeps the other version and resets the selection");
});

await scenario("The take reaches the end", async () => {
  const before = { versions: [V1], selected: null };
  await open(before);
  await teach();
  await play(RUNTIME + 2);
  check(!scrollOn() && !dialog() && drafted(), "at the end of the song the take lands in the draft");
  await route("#/songs");
  check(!!button("Save", question) && !!button("Don't save", question), "leaving asks, with Save and Don't save");
  check(same(saved(), before), "nothing is saved before Save");
  await tap(button("Save", question), "Save");
  await route(`#/song/${CHAIN_BREAKER}`);
  const after = saved();
  check(after.versions.length === 2 && after.versions[1].name === "My version" && after.selected === 1, `Save stores the take as My version and selects it (${JSON.stringify(after.versions.map((v) => v.name))}, selected ${after.selected})`);
  const last = after.versions[1].marks.at(-1)!;
  check(after.versions[1].bpm === 78 && last.progress === 1 && Math.abs(last.at - RUNTIME) < 0.1, `the saved take ends where the song did (${last.at.toFixed(2)} s)`);
  check(!dialog() && !drafted() && chip() === "My version", `the question closes, the draft goes and the pill shows My version (${chip()})`);
  await tap(moreButton(), "More");
  const ticked = menuItems().filter((el) => el.getAttribute("aria-checked") === "true").map((el) => el.textContent);
  const listed = menuItems().filter((el) => el.getAttribute("role") === "menuitemradio").map((el) => el.textContent);
  check(JSON.stringify(ticked) === JSON.stringify([listed[1]]) && listed[1]?.endsWith("My version") === true, `More ticks the saved take, the second version (ticked ${JSON.stringify(ticked)} of ${JSON.stringify(listed)})`);
  await tap(moreButton(), "More");
  check(!("tempo" in after.versions[1]), `a take with no BPM entered saves one BPM, as before (${JSON.stringify(after.versions[1])})`);
});

await scenario("Done, then Don't save", async () => {
  const before = { versions: [V1], selected: 0 };
  await open(before);
  await teach();
  await play(30);
  await tap(button("Hold"), "Hold");
  await play(5);
  await tap(button("Done", bar), "Done");
  check(!scrollOn() && !dialog() && drafted(), "Done stops the scroll and puts the take in the draft");
  await leaveAndAnswer("Don't save");
  check(!dialog() && !drafted() && same(saved(), before), "Don't save stores nothing");
});

await scenario("Done mid-song, then Save", async () => {
  await open({ versions: [], selected: null });
  await teach();
  await play(30);
  await tap(button("Hold"), "Hold");
  await play(5);
  await tap(button("Continue"), "Continue");
  await play(10);
  await tap(button("Done", bar), "Done");
  await leaveAndAnswer("Save");
  const version = saved().versions[0];
  const [, hold, resume, end] = version?.marks ?? [];
  check(version?.name === "My version" && version.marks.length === 4, `Save keeps the default name and the Hold and Continue marks (${JSON.stringify(version?.marks)})`);
  check(Math.abs(resume.at - hold.at - 5) < 0.1 && resume.progress === hold.progress, "the 5 s hold is kept");
  check(Math.abs(end.at - (RUNTIME + 5)) < 0.1 && end.progress === 1, `the rest of the song plays at the take's pace, not in a rush (ends at ${end.at.toFixed(2)} s, want ${RUNTIME + 5} s)`);
});

await scenario("Stopping the scroll mid-take", async () => {
  const before = { versions: [V1], selected: 0 };
  await open(before);
  await teach();
  await play(10);
  await tap(button("Hold"), "Hold");
  await play(2);
  await tap(button("Continue"), "Continue");
  await play(3);
  sheet.listeners.get("pointerdown")?.();
  await settle();
  check(!scrollOn() && drafted(), "grabbing the sheet mid-take puts the take in the draft");
  check(same(saved(), before), "and saves nothing yet");
  await leaveAndAnswer("Save");
  check(saved().versions.length === 1 && saved().versions[0].name === "V1" && saved().selected === 0 && JSON.stringify(saved().versions[0].marks) !== JSON.stringify(V1.marks), "Save from a stopped take stores it in V1, the version in use");

  await open(before);
  await teach();
  await play(10);
  await tap(button("Hold"), "Hold");
  sheet.listeners.get("wheel")?.();
  await settle();
  check(!scrollOn() && drafted(), "a wheel scroll mid-take puts the take in the draft too");
  await leaveAndAnswer("Don't save");
  check(same(saved(), before) && !drafted(), "Don't save from it stores nothing");

  await open(before);
  await teach();
  await play(10);
  sheet.listeners.get("pointerdown")?.();
  await settle();
  check(!scrollOn() && !dialog() && !drafted() && !barText().startsWith("Teaching"), "a take with no marks yet just stops, with nothing in the draft");
  check(same(saved(), before), "and stores nothing");
});

const near = (a: number | undefined, b: number, slack = 0.1) => a != null && Math.abs(a - b) < slack;
/** 78 BPM, then 117 from 0:30 on the clock, then 78 again from 1:15 (30 s at 117 runs 45 s of the clock). */
const TEMPO = [{ at: 0, bpm: 78 }, { at: 30, bpm: 117 }, { at: 75, bpm: 78 }];
const WALL_END = 30 + 30 + (RUNTIME - 75);
const MAPPED = { versions: [V1, { name: "V2", bpm: 78, marks: marks([0, 0], [RUNTIME, 1]), tempo: TEMPO }], selected: 1 };

await scenario("BPM changes while teaching", async () => {
  await open({ versions: [V1], selected: null });
  await teach();
  check(field("BPM")?.value === "78", `the teach bar shows the take's BPM (${field("BPM")?.value})`);
  check(["Discard", "Done", "Hold"].every((name) => !!button(name, bar)), "Discard, Done and Hold stay in the bar");
  await play(30);
  await enter(field("BPM"), "117");
  check(field("BPM")?.value === "117", `entering 117 moves the metronome at once, which the take bar's BPM shows (${field("BPM")?.value})`);
  await play(30);
  await enter(field("BPM"), "78");
  check(field("BPM")?.value === "78", `entering 78 brings the metronome back (${field("BPM")?.value})`);
  await play(WALL_END - 60 - 1);
  check(scrollOn() && !JSON.parse(store.get(songDraftKey(CHAIN_BREAKER)) ?? "null")?.plan, "the take is still going a second before the faster section's end time");
  await play(2);
  check(!scrollOn() && drafted(), "the 117 section scrolled faster, so the take ends early");
  await leaveAndAnswer("Save");
  const taught = saved();
  const tempo = taught.versions[1]?.tempo ?? [];
  check(
    tempo.length === 3 && tempo.every((change, i) => change.bpm === TEMPO[i].bpm && near(change.at, TEMPO[i].at)),
    `the saved version keeps each change's clock and BPM (${JSON.stringify(tempo)})`,
  );
  check(same({ versions: [taught.versions[0]], selected: null }, { versions: [V1], selected: null }), "the other version is untouched");
  await open(taught);
  check(same(saved(), taught), "the map survives a reload");

  await open({ versions: [V1], selected: null });
  await teach();
  await play(20);
  for (const bpm of ["79", "80", "81"]) await enter(field("BPM"), bpm);
  await play(10);
  await tap(button("Done", bar), "Done");
  await leaveAndAnswer("Save");
  const nudged = saved().versions[1]?.tempo ?? [];
  check(nudged.length === 2 && nudged[1].bpm === 81 && near(nudged[1].at, 20), `three quick BPM entries in the take bar are one change, to 81 (${JSON.stringify(nudged)})`);
});

await scenario("A saved tempo map plays back", async () => {
  await open(MAPPED);
  await tap(button("Scroll: Off"), "Scroll: Off");
  await play(29);
  const opening = await metronomeBpm();
  check(opening === 78, `the metronome opens at 78 (${opening})`);
  const want = 1000 + 2200 * (29 / RUNTIME);
  check(Math.abs(sheet.scrollTop - want) < 3, `the chart is on the clock with no 2 s opening hold, so a change lands on its taught spot (${sheet.scrollTop.toFixed(1)}px, want ${want.toFixed(1)}px)`);
  await play(2);
  const faster = await metronomeBpm();
  check(faster === 117, `at 0:30 it moves to 117 (${faster})`);
  await play(30);
  const back = await metronomeBpm();
  check(back === 78, `and back to 78 at the end of that section (${back})`);
  await play(WALL_END - 61 - 1);
  check(scrollOn(), "the scroll is still going a second before the end");
  await play(2);
  check(!scrollOn(), "the scroll ends on the taught length, faster through the 117 section");
});

await scenario("Editing the tempo map later", async () => {
  await open(MAPPED);
  await chooseVersion("Edit tempo");
  check(!!dialog() && field("BPM of change 1")?.value === "117", `Edit tempo lists the changes (${dialog()?.textContent})`);
  check(field("Start of change 1")?.value === "0:30" && field("Start of change 2")?.value === "1:00", "each start shows as heard: 0:30, and 1:00 after 30 s at 117");
  await type(field("BPM of change 1"), "135");
  check(field("Start of change 2")?.value === "0:56", `a faster change 1 brings change 2's start earlier, on the same spot in the chart (${field("Start of change 2")?.value})`);
  await tap(button("Add change", dialog), "Add change");
  await enter(field("Start of change 3"), "2:00");
  await type(field("BPM of change 3"), "90");
  await tap(button("Save", dialog), "Save");
  const edited = saved().versions[1].tempo ?? [];
  const want = [{ at: 0, bpm: 78 }, { at: 30, bpm: 135 }, { at: 75, bpm: 78 }, { at: 75 + (120 - 56), bpm: 90 }];
  check(
    edited.length === 4 && edited.every((change, i) => change.bpm === want[i].bpm && near(change.at, want[i].at)),
    `Save keeps the map with the new BPM and the added change (${JSON.stringify(edited)})`,
  );
  check(same({ versions: [saved().versions[0]], selected: null }, { versions: [V1], selected: null }), "the other version is untouched");

  await tap(button("Scroll: Off"), "Scroll: Off");
  await play(31);
  const edited135 = await metronomeBpm();
  check(edited135 === 135, `playback follows the edit: 135 from 0:30 (${edited135})`);
  await play(56 - 31 + 1);
  const edited78 = await metronomeBpm();
  check(edited78 === 78, `and 78 from 0:56 heard (${edited78})`);
  await play(120 - 57 + 1);
  const edited90 = await metronomeBpm();
  check(edited90 === 90, `and 90 from 2:00 heard (${edited90})`);
  await tap(button("Scroll: On"), "Scroll: On");

  await chooseVersion("Edit tempo");
  await tap(button("Remove change 1", dialog), "Remove change 1");
  await tap(button("Save", dialog), "Save");
  const removed = saved().versions[1].tempo ?? [];
  check(removed.length === 2 && removed[1].bpm === 90 && near(removed[1].at, want[3].at), `removing the 135 change merges the two 78 stretches (${JSON.stringify(removed)})`);

  await chooseVersion("Edit tempo");
  await tap(button("Remove change 1", dialog), "Remove change 1");
  await tap(button("Save", dialog), "Save");
  check(!("tempo" in saved().versions[1]), "removing every change leaves one BPM, with no map");
});

root.unmount();
if (failures) {
  console.error(`${failures} teach check(s) failed`);
  process.exit(1);
}
console.log("teach ok: Discard with a confirm, Delete with a confirm, the take in the draft at the end, on Done and on a mid-take stop, Save in the question keeps it, BPM changes saved, played and edited");
