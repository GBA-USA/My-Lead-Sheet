/**
 * check:live-speed-pill. While a song scrolls, the speed control rests as one 44 px chip that shows the percent.
 * A tap opens the same minus, percent, plus control. It closes itself three seconds after the last tap.
 *
 * Unit: `speedPillNext` over (open, lastActionAt, focusInside, now), with no clock.
 * Live: headless Chrome on the built app. `ONLY=chip-size,opens` runs those cases alone. `SHOTS=<folder>` keeps
 * screenshots at 360, 390 and 1280 px, day and stage, chip and open.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, returningPhone, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = process.env.SHOTS ?? "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const WIDTHS = [360, 390, 768, 884, 1024, 1280] as const;
const THEMES = ["day", "stage"] as const;
const SHOT_WIDTHS = new Set([360, 390, 1280]);
const CLOSE_MS = 3000;
const CHIP = 44;
const OPEN_W = 148;
const OPEN_H = 48;
const RIGHT = 8;
const COVER_MAX = 1936;
const only = process.env.ONLY?.split(",").map((each) => each.trim()).filter(Boolean);

/** The leader's corner pair, rendered without `readout`, as it was on the branch point. */
const CORNER_MARKUP =
  '<div class="gig-corner gig-corner-speed" role="group" aria-label="Scroll speed"><span class="gig-corner-percent" role="status"></span><button type="button" class="step" aria-label="Scroll slower"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg></button><button type="button" class="step" aria-label="Scroll faster"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg></button></div>';

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };
type PillState = { open: boolean; lastActionAt: number; focusInside: boolean };
type PillEvent = "open" | "step" | "escape" | "focus" | "blur" | "tick";

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  if (only && !only.some((start) => name.startsWith(start))) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const near = (got: number, want: number, slack = 0.6) => Math.abs(got - want) <= slack;

// ---- unit: the reducer ------------------------------------------------------------------------------------------

async function loadReducer(): Promise<(state: PillState, event: PillEvent, now: number) => PillState> {
  const result = await build({
    stdin: { contents: 'export { speedPillNext } from "./src/song-speed-pill.tsx";', resolveDir: root, loader: "tsx" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
  });
  const dir = mkdtempSync(join(tmpdir(), "check-live-speed-pill-"));
  const file = join(dir, "pill.mjs");
  writeFileSync(file, result.outputFiles[0].text);
  const mod = (await import(pathToFileURL(file).href)) as { speedPillNext?: (state: PillState, event: PillEvent, now: number) => PillState };
  assert.equal(typeof mod.speedPillNext, "function", "src/song-speed-pill.tsx exports speedPillNext");
  return mod.speedPillNext!;
}

await check("unit", async () => {
  const next = await loadReducer();
  const rest: PillState = { open: false, lastActionAt: 0, focusInside: false };
  const opened = next(rest, "open", 1000);
  assert.equal(opened.open, true, "a tap opens");
  assert.equal(opened.lastActionAt, 1000, "a tap records when");
  const stepped = next(opened, "step", 1800);
  assert.equal(stepped.open, true, "a step stays open");
  assert.equal(stepped.lastActionAt, 1800, "a step restarts the wait");
  assert.equal(next(stepped, "tick", 1800 + CLOSE_MS - 1).open, true, "still open just before 3 s");
  assert.equal(next(stepped, "tick", 1800 + CLOSE_MS).open, false, "closes after 3 s");
  const focused = next(opened, "focus", 1100);
  assert.equal(focused.focusInside, true, "focus inside is recorded");
  assert.equal(next(focused, "tick", 1100 + CLOSE_MS + 500).open, true, "stays open with focus inside");
  const escaped = next(opened, "escape", 1200);
  assert.equal(escaped.open, false, "Escape closes");
});

await check("corner-markup", async () => {
  const result = await build({
    stdin: {
      contents: `
        import { createElement } from "react";
        import { renderToStaticMarkup } from "react-dom/server";
        import { SpeedSteps } from "./src/controls.tsx";
        export const html = renderToStaticMarkup(createElement(SpeedSteps, { className: "gig-corner gig-corner-speed" }));
      `,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
  });
  const dir = mkdtempSync(join(tmpdir(), "check-live-speed-pill-corner-"));
  const file = join(dir, "corner.mjs");
  writeFileSync(file, result.outputFiles[0].text);
  const { html } = (await import(pathToFileURL(file).href)) as { html: string };
  assert.equal(html, CORNER_MARKUP, "the corner pair markup is byte for byte the base");
});

// ---- live song page ---------------------------------------------------------------------------------------------

const site = await openSite(root, "check-live-speed-pill");
await returningPhone(site);
const app = await appPage(site);

const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);

async function size(width: number, height = width >= 1024 ? 800 : 844) {
  await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 800 });
  await evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
}

async function theme(name: "day" | "stage") {
  await evaluate(`localStorage.setItem("leadSheetsTheme", ${js(name)}); document.documentElement.dataset.theme = ${js(name)}`);
  await evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
}

async function motion(value: "reduce" | "no-preference") {
  await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
}

async function tapBox(box: Box) {
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  for (const type of ["mousePressed", "mouseReleased"]) await site.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await settle(80);
}

async function tapSel(selector: string) {
  const box = await evaluate<Box | null>(`(() => { const el = document.querySelector(${js(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);
  assert.ok(box, `a ${selector} to tap`);
  await tapBox(box);
}

async function key(name: string, code: string, vk: number) {
  await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: vk, text: name === "Enter" ? "\r" : undefined });
  await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: vk });
  await settle(50);
}

const GROUP = `document.querySelector(".scroll-speed")`;
const boxOf = (selector: string) =>
  evaluate<Box | null>(`(() => { const el = document.querySelector(${js(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);

async function groupBox(): Promise<Box> {
  const box = await boxOf(".scroll-speed");
  assert.ok(box, "the speed control is on screen");
  return box;
}

async function openSong(id = 1) {
  await site.send("Page.navigate", { url: `${site.origin}/#/setlists` });
  await until(`location.hash === "#/setlists"`, "the setlists screen");
  await site.send("Page.navigate", { url: `${site.origin}/#/song/${id}` });
  await until(`!!document.querySelector(".controls .scroll-pill") && !!document.querySelector("#chord-section .chart-section")`, `song ${id}`, 15000);
  await evaluate("document.fonts.ready.then(() => true)");
}

async function resetSpeed() {
  await scrollOn();
  const chip = await evaluate<string>(`document.querySelector(".scroll-speed .speed-chip")?.textContent.trim() ?? document.querySelector(".scroll-speed .speed-readout")?.textContent.trim() ?? ""`);
  if (chip && chip !== "100%") {
    await openPill();
    await tapSel(".scroll-speed .speed-readout");
    await key("Escape", "Escape", 27);
    await until(`document.querySelector(".scroll-speed .speed-chip")?.textContent.trim() === "100%"`, "speed back to 100%");
  }
  await blurPill();
}

async function scrollOn() {
  if (!(await evaluate<boolean>(`!!${GROUP}`))) await evaluate(`document.querySelector(".controls .scroll-pill")?.click()`);
  await until(`!!${GROUP}`, "the speed control once Scroll is on", 15000);
  await settle(80);
}

async function scrollOff() {
  if (await evaluate<boolean>(`document.querySelector(".controls .scroll-pill")?.getAttribute("aria-pressed") === "true"`)) {
    await tapSel(".controls .scroll-pill");
    await until(`!${GROUP}`, "the speed control gone once Scroll is off");
  }
}

async function blurPill() {
  await evaluate(`document.activeElement && document.activeElement.blur()`);
  await settle(40);
}

async function openPill() {
  const chip = await boxOf(".scroll-speed .speed-chip");
  if (chip) await tapBox(chip);
  else await tapSel(".scroll-speed");
  await until(`!!document.querySelector('.scroll-speed [aria-label="Scroll slower"]')`, "the minus, percent, plus control");
}

async function shot(name: string) {
  if (!SHOTS) return;
  const { data } = await site.send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
}

function coverArea(control: Box, sheet: Box) {
  const left = Math.max(control.left, sheet.left);
  const right = Math.min(control.right, sheet.right);
  const top = Math.max(control.top, sheet.top);
  const bottom = Math.min(control.bottom, sheet.bottom);
  return Math.max(0, right - left) * Math.max(0, bottom - top);
}

await size(390);
await openSong(1);

await check("chip-size", async () => {
  await size(390);
  await theme("day");
  await openSong(1);
  await resetSpeed();
  const box = await groupBox();
  const view = await evaluate<{ width: number }>(`({ width: innerWidth })`);
  const text = await evaluate<string>(`${GROUP}?.textContent.trim() ?? ""`);
  const buttons = await evaluate<number>(`${GROUP}?.querySelectorAll("button").length ?? 0`);
  const name = await evaluate<string>(`${GROUP}?.querySelector("button")?.getAttribute("aria-label") ?? ""`);
  assert.ok(near(box.width, CHIP) && near(box.height, CHIP), `the control is ${box.width.toFixed(1)} x ${box.height.toFixed(1)} px, not 44 x 44`);
  assert.equal(text, "100%", `the chip shows ${js(text)}, not "100%"`);
  assert.equal(buttons, 1, `the control has ${buttons} buttons, not one chip`);
  assert.equal(name, "Scroll speed, 100%", `the chip's name is ${js(name)}`);
  assert.ok(near(view.width - box.right, RIGHT), `the chip is ${(view.width - box.right).toFixed(1)} px from the right edge, not 8`);
  await shot("chip-390-day");
});

await check("opens", async () => {
  await size(390);
  await openSong(1);
  await resetSpeed();
  await openPill();
  const box = await groupBox();
  assert.ok(box.width <= OPEN_W + 0.6 && box.height <= OPEN_H + 0.6, `open it is ${box.width.toFixed(1)} x ${box.height.toFixed(1)} px, over 148 x 48`);
  const hits = await evaluate<{ name: string; width: number; height: number }[]>(
    `[...document.querySelectorAll(".scroll-speed button")].map((b) => { const r = b.getBoundingClientRect(); return { name: b.getAttribute("aria-label") || b.textContent.trim(), width: r.width, height: r.height }; })`,
  );
  assert.equal(hits.length, 3, `open it has ${hits.length} buttons, not minus, percent, plus`);
  for (const hit of hits) assert.ok(hit.width >= CHIP - 0.5 && hit.height >= CHIP - 0.5, `${hit.name} hit area is ${hit.width.toFixed(1)} x ${hit.height.toFixed(1)}, under 44`);
  await shot("open-390-day");
});

await check("closes-itself", async () => {
  await size(390);
  await openSong(1);
  await scrollOn();
  await openPill();
  await pause(CLOSE_MS + 250);
  let box = await groupBox();
  assert.ok(near(box.width, CHIP) && near(box.height, CHIP), `3 s after the last tap it is ${box.width.toFixed(1)} x ${box.height.toFixed(1)}, not a chip`);
  await openPill();
  await pause(1500);
  await tapSel('.scroll-speed [aria-label="Scroll faster"]');
  await pause(1500);
  box = await groupBox();
  assert.ok(box.width > CHIP + 8, `a step inside the wait closed it early (${box.width.toFixed(1)} px)`);
  await pause(1800);
  box = await groupBox();
  assert.ok(near(box.width, CHIP) && near(box.height, CHIP), `3 s after the step it is ${box.width.toFixed(1)} x ${box.height.toFixed(1)}, not a chip`);
});

await check("steps-work", async () => {
  await size(390);
  await openSong(1);
  await resetSpeed();
  // Fire Away's intro crawls for about ten seconds before the sung pace. Wait until the sheet is moving.
  const started = await evaluate<number>(`document.getElementById("sheet-scroll")?.scrollTop ?? 0`);
  await until(`(document.getElementById("sheet-scroll")?.scrollTop ?? 0) >= ${started} + 20`, "the sheet to leave the intro", 25000);
  const pace = async () => {
    const top = await evaluate<number>(`document.getElementById("sheet-scroll")?.scrollTop ?? 0`);
    await pause(3000);
    const later = await evaluate<number>(`document.getElementById("sheet-scroll")?.scrollTop ?? 0`);
    return later - top;
  };
  const at100 = await pace();
  await evaluate(`document.querySelector(".scroll-speed .speed-chip")?.click()`);
  await until(`!!document.querySelector('.scroll-speed [aria-label="Scroll faster"]')`, "the open speed control");
  const readout = () => evaluate<string>(`document.querySelector(".scroll-speed .speed-readout")?.textContent ?? document.querySelector(".scroll-speed .speed-chip")?.textContent ?? ""`);
  assert.equal(await readout(), "100%", "the readout starts at 100%");
  await evaluate(`document.querySelector('.scroll-speed [aria-label="Scroll faster"]')?.click()`);
  await settle(80);
  assert.equal(await readout(), "105%", "plus moves the speed by 5%");
  await evaluate(`document.querySelector('.scroll-speed [aria-label="Scroll faster"]')?.click()`);
  await settle(80);
  assert.equal(await readout(), "110%", "a second plus reads 110%");
  const at110 = await pace();
  assert.ok(at100 > 8, `the sheet scrolled at 100% (${at100.toFixed(1)} px)`);
  assert.ok(at110 > at100 * 1.04, `the sheet's pace at 110% (${at110.toFixed(1)}) is not faster than at 100% (${at100.toFixed(1)})`);
  if (!(await evaluate<boolean>(`!!document.querySelector('.scroll-speed [aria-label="Scroll slower"]')`))) {
    await evaluate(`document.querySelector(".scroll-speed .speed-chip")?.click()`);
    await until(`!!document.querySelector('.scroll-speed [aria-label="Scroll slower"]')`, "the open speed control after the pace");
  }
  await evaluate(`document.querySelector('.scroll-speed [aria-label="Scroll slower"]')?.click()`);
  await settle(50);
  await evaluate(`document.querySelector('.scroll-speed [aria-label="Scroll slower"]')?.click()`);
  await settle(50);
  assert.equal(await readout(), "100%", "two minuses put it back to 100%");
});

await check("chip-shows-change", async () => {
  await size(390);
  await openSong(1);
  await resetSpeed();
  await openPill();
  await tapSel('.scroll-speed [aria-label="Scroll faster"]');
  await tapSel('.scroll-speed [aria-label="Scroll faster"]');
  await key("Escape", "Escape", 27);
  await until(`!!document.querySelector(".scroll-speed .speed-chip")`, "the chip after Escape");
  const text = await evaluate<string>(`document.querySelector(".scroll-speed .speed-chip")?.textContent.trim() ?? ""`);
  const name = await evaluate<string>(`document.querySelector(".scroll-speed .speed-chip")?.getAttribute("aria-label") ?? ""`);
  assert.equal(text, "110%", `at 110% the chip reads ${js(text)}`);
  assert.equal(name, "Scroll speed, 110%", `the chip's name is ${js(name)}`);
  await openPill();
  await tapSel(".scroll-speed .speed-readout");
  await key("Escape", "Escape", 27);
});

await check("keyboard", async () => {
  await size(390);
  await openSong(1);
  await scrollOn();
  await resetSpeed();
  await evaluate(`document.querySelector(".controls .scroll-pill")?.focus()`);
  let reached = false;
  for (let i = 0; i < 20; i += 1) {
    await key("Tab", "Tab", 9);
    const onChip = await evaluate<boolean>(`document.activeElement?.classList.contains("speed-chip") === true`);
    if (onChip) {
      reached = true;
      break;
    }
  }
  assert.ok(reached, "Tab reaches the chip");
  await key("Enter", "Enter", 13);
  await until(`!!document.querySelector('.scroll-speed [aria-label="Scroll slower"]')`, "Enter opens the control");
  const focused = await evaluate<string>(`document.activeElement?.getAttribute("aria-label") || document.activeElement?.className || ""`);
  assert.ok(/Scroll slower|Scroll faster|Speed /.test(focused) || (await evaluate<boolean>(`${GROUP}?.contains(document.activeElement)`)), `after Enter, focus is ${js(focused)}, not inside the open control`);
  await key("Tab", "Tab", 9);
  assert.ok(await evaluate<boolean>(`${GROUP}?.contains(document.activeElement)`), "Tab moves among the steps");
  await pause(CLOSE_MS + 250);
  assert.ok(await evaluate<boolean>(`!!document.querySelector('.scroll-speed [aria-label="Scroll slower"]')`), "it stays open while focus is inside");
  await key("Escape", "Escape", 27);
  await until(`!!document.querySelector(".scroll-speed .speed-chip")`, "Escape closes to the chip");
  assert.ok(await evaluate<boolean>(`document.activeElement?.classList.contains("speed-chip") === true`), "Escape returns focus to the chip");
});

await check("lyrics-clear", async () => {
  await size(390);
  await openSong(1);
  await resetSpeed();
  await pause(CLOSE_MS + 100);
  const control = await groupBox();
  const sheet = await evaluate<Box>(`(() => { const el = document.querySelector("#sheet-scroll") || document.querySelector(".sheet"); const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);
  const area = coverArea(control, sheet);
  assert.ok(area <= COVER_MAX + 1, `at rest the control covers ${area.toFixed(0)} square px of the sheet, over ${COVER_MAX}`);
});

await check("take", async () => {
  await size(390);
  await site.send("Page.navigate", { url: `${site.origin}/#/song/10` });
  await until(`!!document.querySelector(".controls .scroll-pill")`, "song 10", 15000);
  await tapSel('[aria-label="Scroll settings"]');
  await until(`!!document.querySelector("[role=dialog]")`, "the Scroll sheet");
  await evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Learn this song")?.click()`);
  await until(`[...document.querySelectorAll("[role=dialog] .learn-row button")].some((b) => b.textContent.trim().startsWith("Learn by user"))`, "the Learn chooser");
  await evaluate(`[...document.querySelectorAll("[role=dialog] .learn-row button")].find((b) => b.textContent.trim().startsWith("Learn by user")).click()`);
  await until(`!!document.querySelector(".teach-bar")`, "the take bar");
  assert.equal(await evaluate<boolean>(`!!${GROUP}`), false, "during a take the speed control is hidden");
  await evaluate(`[...document.querySelectorAll(".teach-bar button")].find((b) => b.textContent.trim() === "Discard")?.click()`);
  await settle(200);
  const confirm = await evaluate<boolean>(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Discard" && b.closest("[role=dialog], .confirm, .teach-bar"))`);
  if (confirm) await evaluate(`[...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Discard").at(-1)?.click()`);
  await until(`!document.querySelector(".teach-bar")`, "the take to end");
});

await check("reduced-motion", async () => {
  await motion("reduce");
  await size(390);
  await openSong(1);
  await scrollOn();
  await blurPill();
  const moving = await evaluate<{ group: string; chip: string }>(`(() => {
    const group = document.querySelector(".scroll-speed");
    const chip = document.querySelector(".scroll-speed .speed-chip") || group;
    const g = getComputedStyle(group);
    const c = getComputedStyle(chip);
    return { group: g.transitionDuration + " " + g.animationDuration, chip: c.transitionDuration + " " + c.animationDuration };
  })()`);
  const still = (value: string) => value.split(/\s+/).every((part) => part === "0s" || part === "0ms" || part === "");
  assert.ok(still(moving.group) && still(moving.chip), `with reduced motion, opening still animates (${js(moving)})`);
  await openPill();
  const openMoving = await evaluate<string>(`getComputedStyle(document.querySelector(".scroll-speed")).transitionDuration`);
  assert.ok(still(openMoving), `with reduced motion, the open control still animates (${openMoving})`);
  await motion("no-preference");
});

await check("widths", async () => {
  for (const width of WIDTHS) {
    for (const look of THEMES) {
      await size(width, width >= 1024 ? 800 : 844);
      await theme(look);
      await openSong(1);
      await resetSpeed();
      const chip = await groupBox();
      const view = await evaluate<{ width: number }>(`({ width: innerWidth })`);
      const text = await evaluate<string>(`${GROUP}?.textContent.trim() ?? ""`);
      assert.ok(near(chip.width, CHIP) && near(chip.height, CHIP), `${width} ${look}: chip is ${chip.width.toFixed(1)} x ${chip.height.toFixed(1)}`);
      assert.equal(text, "100%", `${width} ${look}: chip shows ${js(text)}`);
      assert.ok(near(view.width - chip.right, RIGHT), `${width} ${look}: chip is ${(view.width - chip.right).toFixed(1)} px from the right`);
      if (SHOT_WIDTHS.has(width)) await shot(`chip-${width}-${look}`);
      await openPill();
      const open = await groupBox();
      assert.ok(open.width <= OPEN_W + 0.6 && open.height <= OPEN_H + 0.6, `${width} ${look}: open is ${open.width.toFixed(1)} x ${open.height.toFixed(1)}`);
      const hits = await evaluate<{ width: number; height: number }[]>(
        `[...document.querySelectorAll(".scroll-speed button")].map((b) => { const r = b.getBoundingClientRect(); return { width: r.width, height: r.height }; })`,
      );
      for (const hit of hits) assert.ok(hit.width >= CHIP - 0.5 && hit.height >= CHIP - 0.5, `${width} ${look}: a step is ${hit.width.toFixed(1)} x ${hit.height.toFixed(1)}`);
      if (SHOT_WIDTHS.has(width)) await shot(`open-${width}-${look}`);
      await key("Escape", "Escape", 27);
      await scrollOff();
    }
  }
});

await site.close();

// ---- editor note ------------------------------------------------------------------------------------------------

const ACCOUNT = { userId: "u-speed-pill", handle: "pillkeys", displayName: "Pill Keys", ways: [] };
const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const me = path === "/api/me";
  response.writeHead(me ? 200 : 404, { "content-type": "application/json" });
  response.end(js(me ? { account: ACCOUNT } : { error: "not-found" }));
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddress = api.address();
const stubBase = `http://127.0.0.1:${typeof apiAddress === "object" && apiAddress ? apiAddress.port : 0}`;

await check("editor-note", async () => {
  const editorSite = await openSite(root, "check-live-speed-pill-editor", () => stubBase);
  try {
    const page = await appPage(editorSite);
    const ev = <T>(expression: string) => editorSite.evaluate<T>(expression);
    await editorSite.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await editorSite.send("Page.navigate", { url: `${editorSite.origin}/#/songs` });
    await page.library();
    await ev(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)})`);
    await editorSite.send("Page.reload");
    await page.library();
    await page.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add a song")`, "+ Add a song", 15000);
    await page.click("+ Add a song");
    await page.until(`!!document.querySelector(".song-editor[role=dialog]")`, "the New song editor");
    const fill = async (label: string, value: string) => {
      const done = await ev<boolean>(`(() => {
        const el = [...document.querySelectorAll(".song-editor[role=dialog] label")].find((l) => l.textContent.trim() === ${js(label)})?.control;
        if (!el) return false;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${js(value)});
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      assert.ok(done, `a ${label} field`);
      await settle(150);
    };
    await fill("Title", "Pill Note");
    await fill("Artist", "The Check Band");
    await fill("Chart", "VERSE\nG\nA kept line for the note");
    await page.click("Save");
    await page.until(`!!document.querySelector(".sheet .sheet-name") && !document.querySelector(".song-editor")`, "the new song");
    await ev(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await page.until(`!!document.querySelector("[role=menu]")`, "More");
    await page.click("Edit");
    await page.until(`!!document.querySelector(".song-editor[role=dialog]")`, "Edit");
    await fill("Title", "Pill Note kept");
    await editorSite.send("Page.reload");
    await page.until(`!!document.querySelector(".kept-note") && !!document.querySelector(".controls .scroll-pill")`, "the kept note", 15000);
    await ev(`document.querySelector(".controls .scroll-pill").click()`);
    await page.until(`!!document.querySelector(".scroll-speed")`, "Scroll on with the note");
    const overlap = async (when: string) => {
      const hit = await ev<boolean>(`(() => {
        const a = document.querySelector(".scroll-speed")?.getBoundingClientRect();
        const b = document.querySelector(".kept-note")?.getBoundingClientRect();
        if (!a || !b) return true;
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      })()`);
      assert.equal(hit, false, `the kept note overlaps the speed control ${when}`);
    };
    await overlap("closed");
    await ev(`document.querySelector(".scroll-speed .speed-chip")?.click() || document.querySelector(".scroll-speed").click()`);
    await page.until(`!!document.querySelector('.scroll-speed [aria-label="Scroll slower"]')`, "the open control");
    await overlap("open");
  } finally {
    await editorSite.close();
  }
});

api.close();

// ---- Band Live corner pair --------------------------------------------------------------------------------------

await check("corner-pair-same", async () => {
  let apiBase = "";
  const gig = await openSite(root, "check-live-speed-pill-gig", () => apiBase);
  const origin = gig.origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
  apiBase = base;
  try {
    const page = await appPage(gig);
    const ev = <T>(expression: string) => gig.evaluate<T>(expression);
    const terry = await passwordPlayer(base, origin, "Terry Bass", "terrypill");
    const did = async (path: string, body: object, what: string) => {
      const reply = await terry.call(path, body);
      assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
      return reply.body as Record<string, any>;
    };
    const bandId = (await did("/api/bands/create", { name: "The Pill Tides" }, "Terry makes the band")).bandId as string;
    const chordpro = ["{title: Harbor Lights}", "{artist: The Pill Tides}", "{key: G}", "{tempo: 100}", "{time: 4/4}", "{start_of_verse: Verse}", ...Array.from({ length: 40 }, () => "[G]amber [C]bicycle [D]canvas"), "{end_of_verse}"].join("\n");
    const songId = (await did("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null }, "Terry shares a song")).songId as string;
    const setlistId = (await did("/api/bands/library/share-setlist", { bandId, name: "Friday", songIds: [songId], tags: [], choice: "public", localId: null }, "Terry shares a setlist")).setlistId as string;
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const gigId = `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
    await did("/api/bands/gig/go-live", { bandId, gigId, setlistId, date, lineup: [terry.userId] }, "Terry goes live");

    await gig.send("Page.navigate", { url: `${origin}/#/songs` });
    await page.until(`document.readyState === "complete"`, "the app", 20000);
    const post = (path: string, body: object) =>
      ev<{ status: number; body: Record<string, unknown> }>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
    const { salt } = (await post("/api/auth/password/salt", { handle: terry.handle })).body as { salt: string };
    assert.equal((await post("/api/auth/password/sign-in", { handle: terry.handle, key: await passwordKey("violet tram 42 lantern", salt) })).status, 200, "Terry signs in");
    await ev(`localStorage.setItem("leadSheetsSignedIn", ${js(terry.userId)})`);
    await gig.send("Page.reload");
    await page.until(`!!document.querySelector(".shell-header")`, "signed in", 20000);
    await ev(`location.hash = ${js(`#/gig/${bandId}/${gigId}/0`)}`);
    for (const end = Date.now() + 25000; Date.now() < end; await pause(200)) {
      await ev(`document.dispatchEvent(new Event("visibilitychange"))`);
      await ev(`([...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Click out loud" || (b.closest(".gig-strip") && b.textContent.trim() === "Live") || b.textContent.trim() === "Dot only"))?.click()`);
      if (await ev<boolean>(`!!document.querySelector(".live-nav, [data-stage-bar]")`)) break;
    }
    await page.until(`!!document.querySelector("[data-stage-bar], .live-nav")`, "the stage bar", 20000);
    const scroll = `document.querySelector(".live-nav .scroll-pill, [data-stage-bar] .scroll-pill, .scroll-pill")`;
    await page.until(`!!${scroll}`, "Scroll on the stage");
    if (!(await ev<boolean>(`${scroll}.getAttribute("aria-pressed") === "true" || /On/.test(${scroll}.textContent)`))) await ev(`${scroll}.click()`);
    await page.until(`!!document.querySelector(".gig-corner-speed")`, "the leader's speed corners", 15000);
    const html = await ev<string>(`document.querySelector(".gig-corner-speed")?.outerHTML ?? ""`);
    assert.equal(html, CORNER_MARKUP, `Band Live corner markup is ${html}`);
    const boxes = await ev<{ group: Box; slower: Box; faster: Box }>(`(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const group = document.querySelector(".gig-corner-speed");
      return { group: box(group), slower: box(group.querySelector('[aria-label="Scroll slower"]')), faster: box(group.querySelector('[aria-label="Scroll faster"]')) };
    })()`);
    assert.ok(near(boxes.slower.width, 56) && near(boxes.slower.height, 56), `Scroll slower is ${boxes.slower.width} x ${boxes.slower.height}, not 56`);
    assert.ok(near(boxes.faster.width, 56) && near(boxes.faster.height, 56), `Scroll faster is ${boxes.faster.width} x ${boxes.faster.height}, not 56`);
    assert.equal(await ev<boolean>(`!!document.querySelector(".scroll-speed")`), false, "Band Live does not show the song-page pill");
    void worker;
  } finally {
    await gig.close();
    await worker.dispose?.();
  }
});

if (failed) {
  console.log(`${failed} live-speed-pill check(s) failed`);
  process.exit(1);
}
console.log("live-speed-pill: all checks passed");
