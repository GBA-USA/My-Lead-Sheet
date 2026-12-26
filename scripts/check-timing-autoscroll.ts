/**
 * Song timing's Min : Sec length and auto-scroll that lasts exactly that long (Brian's two Preview fixes).
 *   P1 to P7   the length fields: split, join, refuse, and the sheet mounted in a fake DOM.
 *   B1 and B2  the Song timing sheet in headless Chrome: five widths in two themes, and entry with no colon.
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
import { openSite, type Site } from "./chrome.ts";
import { fakeDom, type FakeElement } from "./fake-dom.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const seed = JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8")) as LibraryFile;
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

type App = typeof import("../src/song-data-editor.tsx") & {
    createElement: (type: unknown, props?: object) => unknown;
    createRoot: (container: unknown) => { render: (element: unknown) => void; unmount: () => void };
  };

async function loadApp(): Promise<App> {
  const entry = `
    export * from "./src/song-data-editor.tsx";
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

// ==== In the browser =================================================================================================

type Theme = "day" | "stage";
const OWN = 902;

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
