import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { existingPhoneScript, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * The key readout's hold. A tap on the readout puts the song back at Settings' Transpose default (unchanged); a hold
 * (500 ms, a finger kept within 10 px), the menu key, Shift+F10 or a right-click opens one choice, "Return to original
 * key", which puts the song in the key it is written in. Escape or a tap outside closes it. No new button shows on the
 * song screen. Settings' Transpose note says when the default applies and what the hold does. Song 10 is written in
 * C major; the Transpose default is seeded at −2, so it opens in Bb major.
 *
 * Under it, "Back to my default" puts the song at Settings' Transpose default, only while that default is neither the key
 * shown nor the written key. Arrow keys move between the two. On a shared band song the pick changes only this player's key.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const SONG = 10;
const WRITTEN = "C major";
const DEFAULT_KEY = "Bb major";
const ITEM = "Return to original key";
const READOUT = `document.querySelector(".controls .key-readout")`;
const MENU = `document.querySelector(".key-menu[role=menu]")`;
const ITEM_EL = `[...document.querySelectorAll("[role=menuitem]")].find((b) => b.textContent.trim() === ${js(ITEM)} && b.getClientRects().length)`;
const MINE = "Back to my default";
const MINE_EL = ITEM_EL.replace(js(ITEM), js(MINE));
const ITEMS = `[...document.querySelectorAll(".key-menu [role=menuitem]")].filter((b) => b.getClientRects().length).map((b) => b.textContent.trim())`;
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = [
  ["day", "light"],
  ["stage", "dark"],
] as const;

const library = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: { id: number; keyLabel?: string }[] };
const songKey = library.songs.find((song) => song.id === SONG)?.keyLabel ?? "";

let failures = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function expect(ok: boolean, detail: string): asserts ok {
  if (!ok) throw new Error(detail);
}

const site = await openSite(root, "check-original-key-button");
// signin-wall setup flip: no Worker here says accounts are not required, so a fresh profile starts as a phone whose server said "0".
await site.send("Page.enable");
await site.send("Page.addScriptToEvaluateOnNewDocument", { source: 'try { if (localStorage.getItem("leadSheetsAccountRequired") === null) localStorage.setItem("leadSheetsAccountRequired", "0"); } catch {}' });
const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
async function until(expression: string, what: string, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await evaluate<boolean>(expression)) return;
  throw new Error(`timed out waiting for ${what} at ${await evaluate<string>("location.hash")}`);
}
const width = (pixels: number) => site.send("Emulation.setDeviceMetricsOverride", { width: pixels, height: 800, deviceScaleFactor: 2, mobile: pixels < 1024 });
const keyName = () => evaluate<string>(`document.querySelector(".controls .key-name")?.textContent?.trim() ?? ""`);
const menuOpen = () => evaluate<boolean>(`!!${MENU} && !!(${ITEM_EL})`);
const firstChord = () => evaluate<string>(`[...document.querySelectorAll("article.sheet .chords")].map((el) => el.textContent.trim()).find(Boolean) ?? ""`);
const personal = () => evaluate<string | null>(`localStorage.getItem("leadSheetsPersonal")`);
const active = () => evaluate<string>(`document.activeElement?.className ?? ""`);

/** A fresh, signed-out phone with the Transpose default at `transpose` and the look `theme`, at song 10. */
async function fresh(transpose = -2, theme = "stage") {
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  await until(`document.readyState === "complete"`, "the page");
  const seed = js({ "": { chordStyle: "notes", transpose, clickAsked: true } });
  await evaluate(`localStorage.clear(); sessionStorage.clear(); ${await existingPhoneScript()}; localStorage.setItem("leadSheetsTextScale", "1"); localStorage.setItem("leadSheetsPersonal", ${js(seed)}); localStorage.setItem("leadSheetsTheme", ${js(theme)}); 0`);
  await site.send("Page.navigate", { url: `${site.origin}/#/song/${SONG}` });
  await until(`location.hash === "#/song/${SONG}"`, "the song's address");
  await site.send("Page.reload");
  await until(`document.readyState === "complete" && !!document.querySelector("article.sheet") && !!${READOUT}`, "the song", 15000);
  await evaluate(`document.fonts.ready.then(() => true)`);
  await sleep(300);
}

async function centerOf(expression: string, what: string) {
  const at = await evaluate<{ x: number; y: number } | null>(`(() => { const el = ${expression}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  expect(!!at, `no ${what} on screen`);
  return at;
}
/** A finger on `expression` for `ms`, then lifted. */
async function press(expression: string, what: string, ms: number) {
  const at = await centerOf(expression, what);
  await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await sleep(ms);
  await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(250);
}
const tapOn = (expression: string, what: string) => press(expression, what, 60);
const holdReadout = () => press(READOUT, "key readout", 700);
const tapControl = (label: string) => tapOn(`document.querySelector(".controls [aria-label='${label}']")`, label);
/** A real key press; `text` makes it a typed key, which is how Enter reaches a button as a click. */
async function key(name: string, code: string, keyCode: number, modifiers = 0, text?: string) {
  await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code, windowsVirtualKeyCode: keyCode, modifiers, ...(text ? { text } : {}) });
  await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode, modifiers });
  await sleep(250);
}

try {
  await site.send("Page.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__errors = []; addEventListener("error", (event) => window.__errors.push(String(event.message))); addEventListener("unhandledrejection", (event) => window.__errors.push(String(event.reason)));`,
  });
  await width(390);

  await check("the song is written in C major and the default −2 opens it in Bb major", async () => {
    expect(songKey === WRITTEN, `scripts/fixtures/seed-15.json says song ${SONG} is in ${js(songKey)}`);
    await fresh();
    expect((await keyName()) === DEFAULT_KEY, `it opened in ${await keyName()}`);
  });

  await check("hold then choose shows the written key", async () => {
    await fresh();
    for (let step = 0; step < 3; step += 1) await tapControl("Transpose up");
    const up = await keyName();
    expect(up !== DEFAULT_KEY && up !== WRITTEN, `−2 then +3 reads ${up}`);
    await holdReadout();
    expect(await menuOpen(), `a 700 ms hold opened no ${js(ITEM)} (menu ${await evaluate<string>(`${MENU}?.outerHTML ?? "none"`)})`);
    expect((await keyName()) === up, `the hold itself changed the key to ${await keyName()}`);
    await tapOn(ITEM_EL, ITEM);
    expect((await keyName()) === WRITTEN, `choosing ${js(ITEM)} shows ${await keyName()}, not ${WRITTEN}`);
    expect(!(await menuOpen()), "the choice is still open after choosing it");
  });

  await check("the chart moves with the readout: after the choice its chords read as the written key's", async () => {
    await fresh(0);
    const written = await firstChord();
    await fresh();
    const lowered = await firstChord();
    expect(written !== "" && lowered !== written, `the chart's first chords read ${js(written)} written and ${js(lowered)} at −2`);
    await holdReadout();
    await tapOn(ITEM_EL, ITEM);
    expect((await firstChord()) === written, `after the choice the chart reads ${js(await firstChord())}, not ${js(written)}`);
  });

  await check("the choice leaves Settings' Transpose default alone, and the next tap returns to it", async () => {
    await fresh();
    const before = await personal();
    await holdReadout();
    await tapOn(ITEM_EL, ITEM);
    expect((await personal()) === before, `the stored default changed: ${await personal()}`);
    await tapOn(READOUT, "key readout");
    expect((await keyName()) === DEFAULT_KEY, `the tap after the choice went to ${await keyName()}, not ${DEFAULT_KEY}`);
  });

  await check("a 100 ms tap returns to the default −2 and opens no menu", async () => {
    await fresh();
    for (let step = 0; step < 3; step += 1) await tapControl("Transpose up");
    await press(READOUT, "key readout", 100);
    expect((await keyName()) === DEFAULT_KEY, `a 100 ms tap went to ${await keyName()}, not ${DEFAULT_KEY}`);
    expect(!(await menuOpen()), "a 100 ms tap opened the choice");
  });

  await check("a 20 px drag on the readout opens nothing and changes nothing", async () => {
    await fresh();
    await tapControl("Transpose up");
    const before = await keyName();
    const at = await centerOf(READOUT, "key readout");
    await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    for (let moved = 5; moved <= 20; moved += 5) {
      await sleep(30);
      await site.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: at.x + moved, y: at.y }] });
    }
    await sleep(700);
    await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(300);
    expect(!(await menuOpen()), "a 20 px drag opened the choice");
    expect((await keyName()) === before, `a 20 px drag changed the key from ${before} to ${await keyName()}`);
  });

  await check("already in the written key the choice keeps it and closes", async () => {
    await fresh(0);
    expect((await keyName()) === WRITTEN, `with default 0 it opened in ${await keyName()}`);
    await holdReadout();
    expect(await menuOpen(), "a hold in the written key opened no choice");
    await tapOn(ITEM_EL, ITEM);
    expect((await keyName()) === WRITTEN && !(await menuOpen()), `the choice reads ${await keyName()}, open ${await menuOpen()}`);
    const errors = await evaluate<string[]>(`window.__errors ?? []`);
    expect(errors.length === 0, `the page threw: ${errors.join("; ")}`);
  });

  await check("menu key opens the choice", async () => {
    await fresh();
    await tapControl("Transpose up");
    await evaluate(`${READOUT}.focus()`);
    await key("ContextMenu", "ContextMenu", 93);
    let how = "the menu key";
    if (!(await menuOpen())) {
      // Headless Chrome on some hosts sends no contextmenu for the key; the event the key sends opens it the same way.
      const taken = await evaluate<boolean>(`!${READOUT}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
      expect(taken, "the readout lets the browser's own menu open");
      how = "the menu key's contextmenu";
    }
    expect(await menuOpen(), `${how} opened no choice`);
    console.log(`     (opened by ${how})`);
    expect((await evaluate<string>(`document.activeElement?.textContent?.trim() ?? ""`)) === ITEM, `focus is on ${js(await active())}, not the choice`);
    await key("Enter", "Enter", 13, 0, "\r");
    expect((await keyName()) === WRITTEN, `Enter on the choice shows ${await keyName()}`);
    expect(!(await menuOpen()) && (await active()).includes("key-readout"), `after Enter the choice is open ${await menuOpen()}, focus on ${js(await active())}`);
  });

  await check("Shift+F10 and a right-click open it too", async () => {
    await fresh();
    await evaluate(`${READOUT}.focus()`);
    await key("F10", "F10", 121, 8);
    if (!(await menuOpen())) await evaluate(`${READOUT}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
    expect(await menuOpen(), "Shift+F10 opened no choice");
    await key("Escape", "Escape", 27);
    expect(!(await menuOpen()), "Escape left it open");
    const at = await centerOf(READOUT, "key readout");
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "right", buttons: 2, clickCount: 1 });
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "right", buttons: 0, clickCount: 1 });
    await sleep(250);
    expect(await menuOpen(), "a right-click opened no choice");
    expect((await keyName()) === DEFAULT_KEY, `a right-click changed the key to ${await keyName()}`);
  });

  await check("Escape or a tap outside closes it and the key stays", async () => {
    await fresh();
    await tapControl("Transpose up");
    const up = await keyName();
    await holdReadout();
    expect(await menuOpen(), "the hold opened no choice");
    await key("Escape", "Escape", 27);
    expect(!(await menuOpen()), "Escape left the choice open");
    expect((await active()).includes("key-readout"), `after Escape focus is on ${js(await active())}, not the readout`);
    expect((await keyName()) === up, `Escape changed the key to ${await keyName()}`);
    await holdReadout();
    expect(await menuOpen(), "a second hold opened no choice");
    await tapOn(`document.querySelector("article.sheet")`, "the chart");
    expect(!(await menuOpen()), "a tap on the chart left the choice open");
    expect((await keyName()) === up, `a tap outside changed the key to ${await keyName()}`);
    await holdReadout();
    await tapOn(READOUT, "key readout");
    expect(!(await menuOpen()), "a tap on the readout left the choice open");
    expect((await keyName()) === up, `a tap on the readout while the choice was open changed the key to ${await keyName()}`);
  });

  await check("no new button: closed, the song screen shows no Return to original key and the rows are as before", async () => {
    await fresh();
    const seen = await evaluate<number>(`[...document.querySelectorAll("button")].filter((b) => /original key/i.test(b.textContent) && b.getClientRects().length).length`);
    expect(seen === 0, `${seen} visible buttons read "original key" with the choice closed`);
    const label = await evaluate<string>(`${READOUT}.getAttribute("aria-label")`);
    expect(label.startsWith(`Key ${DEFAULT_KEY}.`) && /hold/.test(label), `the readout's name is ${js(label)}`);
    expect((await evaluate<string>(`${READOUT}.getAttribute("aria-haspopup")`)) === "menu", "the readout does not say it opens a menu");
  });

  for (const pixels of WIDTHS) {
    for (const [theme, look] of THEMES) {
      await check(`at ${pixels} px in ${look}, the hold opens the choice on screen, 48 px tall, readable, and it works`, async () => {
        await width(pixels);
        await fresh(-2, theme);
        expect((await evaluate<string>(`document.documentElement.dataset.theme ?? ""`)) === theme, `the page is not in ${theme}`);
        await holdReadout();
        expect(await menuOpen(), "the hold opened no choice");
        const box = await evaluate<{ top: number; left: number; right: number; bottom: number; w: number; h: number; vw: number; vh: number; hit: boolean; color: string; bg: string; scroll: number }>(`(() => {
          const item = ${ITEM_EL};
          const r = item.getBoundingClientRect();
          const m = ${MENU}.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { top: m.top, left: m.left, right: m.right, bottom: m.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, hit: item.contains(hit), color: getComputedStyle(item).color, bg: getComputedStyle(${MENU}).backgroundColor, scroll: document.documentElement.scrollWidth };
        })()`);
        expect(box.h >= 48 && box.w >= 48, `the item is ${box.w} x ${box.h}`);
        expect(box.left >= 0 && box.right <= box.vw && box.top >= 0 && box.bottom <= box.vh, `the choice sits at ${js(box)} off the ${box.vw} x ${box.vh} screen`);
        expect(box.hit, "the item is covered at its middle");
        expect(box.scroll <= box.vw, `the page scrolls sideways (${box.scroll} > ${box.vw})`);
        expect(contrast(box.color, box.bg) >= 4.5, `the item's text ${box.color} on ${box.bg} reads at ${contrast(box.color, box.bg).toFixed(2)}:1`);
        await tapOn(ITEM_EL, ITEM);
        expect((await keyName()) === WRITTEN, `the choice shows ${await keyName()}`);
      });
    }
  }

  // The song screen's control rows, counted as check:ux-sheet-controls-save counts them: 3 under 430 px, 2 from 430 px.
  const controlRows = () => evaluate<number>(`new Set([...document.querySelectorAll(".controls button, .controls input, .controls [role=group]")].filter((el) => el.getClientRects().length).map((el) => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })).size`);
  await check("two control rows: the hold adds no row at any width, closed or after the choice closes", async () => {
    for (const pixels of [...WIDTHS, 430]) {
      await width(pixels);
      await fresh();
      const want = pixels < 430 ? 3 : 2;
      const closed = await controlRows();
      expect(closed === want, `at ${pixels} px the controls sit on ${closed} rows (want ${want})`);
      await holdReadout();
      expect(await menuOpen(), `at ${pixels} px the hold opened no choice`);
      await key("Escape", "Escape", 27);
      expect(!(await menuOpen()), `at ${pixels} px Escape left the choice open`);
      const after = await controlRows();
      expect(after === want, `at ${pixels} px after the choice closes the controls sit on ${after} rows (want ${want})`);
    }
  });
  await width(390);

  await check("with the bar folded mid-song, the hold still opens the choice on screen", async () => {
    await fresh();
    await evaluate(`document.getElementById("sheet-scroll").scrollTo(0, 500)`);
    await until(`document.querySelector(".song-chrome-bar")?.dataset.folded === "song"`, "the bar to fold");
    await sleep(300);
    await holdReadout();
    expect(await menuOpen(), "the hold on the folded bar opened no choice");
    const fits = await evaluate<boolean>(`(() => { const r = (${ITEM_EL}).getBoundingClientRect(); const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && (${ITEM_EL}).contains(hit); })()`);
    expect(fits, "the choice is off screen or covered over the folded bar");
    await tapOn(ITEM_EL, ITEM);
    expect((await keyName()) === WRITTEN, `the choice shows ${await keyName()}`);
  });

  await check("Settings note names open, tap and tap-and-hold", async () => {
    await fresh();
    await evaluate(`location.hash = "#/settings"`);
    await until(`!!document.querySelector(".settings [role=group][aria-label=Transpose]")`, "Settings' Transpose");
    const note = await evaluate<string>(`document.querySelector(".settings [role=group][aria-label=Transpose]").parentElement.querySelector(".settings-note")?.textContent ?? ""`);
    for (const words of ["when you open it", "when you tap the key", "Tap and hold the key", "written key"]) expect(note.includes(words), `the note ${js(note)} does not say ${js(words)}`);
    expect(!/Original Key/.test(note), `the note still names a button: ${js(note)}`);
  });

  const items = () => evaluate<string[]>(ITEMS);
  const focused = () => evaluate<string>(`document.activeElement?.textContent?.trim() ?? ""`);
  /** A mouse: a right-click on the readout opens the menu, a left click picks. */
  async function click(expression: string, what: string, button: "left" | "right" = "left") {
    const at = await centerOf(expression, what);
    await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button, buttons: button === "left" ? 1 : 2, clickCount: 1 });
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button, buttons: 0, clickCount: 1 });
    await sleep(250);
  }

  await check("Back to my default sets the Settings default", async () => {
    await fresh();
    const before = await personal();
    for (let step = 0; step < 3; step += 1) await tapControl("Transpose up");
    const up = await keyName();
    await holdReadout();
    expect(js(await items()) === js([ITEM, MINE]), `the hold at ${up} shows ${js(await items())}`);
    expect((await keyName()) === up, `the hold itself changed the key to ${await keyName()}`);
    await tapOn(MINE_EL, MINE);
    expect((await keyName()) === DEFAULT_KEY, `choosing ${js(MINE)} shows ${await keyName()}, not ${DEFAULT_KEY}`);
    expect(!(await menuOpen()), "the menu is still open after the pick");
    expect((await active()).includes("key-readout"), `after the pick focus is on ${js(await active())}, not the readout`);
    expect((await personal()) === before, `the stored default changed: ${await personal()}`);
  });

  await check("in the written key, off the default, Back to my default shows and goes to the default", async () => {
    await fresh();
    await holdReadout();
    await tapOn(ITEM_EL, ITEM);
    expect((await keyName()) === WRITTEN, `the written key reads ${await keyName()}`);
    await holdReadout();
    expect(js(await items()) === js([ITEM, MINE]), `the hold in the written key shows ${js(await items())}`);
    await tapOn(MINE_EL, MINE);
    expect((await keyName()) === DEFAULT_KEY, `the pick shows ${await keyName()}`);
  });

  await check("key shown = default hides the item", async () => {
    await fresh();
    await holdReadout();
    expect(js(await items()) === js([ITEM]), `at the default the hold shows ${js(await items())}`);
    await key("Escape", "Escape", 27);
    expect(!(await menuOpen()) && (await active()).includes("key-readout"), `after Escape the menu is open ${await menuOpen()}, focus on ${js(await active())}`);
    expect((await keyName()) === DEFAULT_KEY, `Escape changed the key to ${await keyName()}`);
    await tapControl("Transpose up");
    await tapOn(READOUT, "key readout");
    expect((await keyName()) === DEFAULT_KEY, `the tap went to ${await keyName()}, not ${DEFAULT_KEY}`);
  });

  await check("the default is the written key: the item is absent and a tap still returns to it", async () => {
    await fresh(0);
    for (let step = 0; step < 2; step += 1) await tapControl("Transpose up");
    const up = await keyName();
    expect(up !== WRITTEN, `+2 reads ${up}`);
    await holdReadout();
    expect(js(await items()) === js([ITEM]), `with default 0 the hold shows ${js(await items())}`);
    await key("Escape", "Escape", 27);
    expect(!(await menuOpen()) && (await active()).includes("key-readout"), `after Escape the menu is open ${await menuOpen()}, focus on ${js(await active())}`);
    expect((await keyName()) === up, `Escape changed the key to ${await keyName()}`);
    await tapOn(READOUT, "key readout");
    expect((await keyName()) === WRITTEN, `the tap went to ${await keyName()}, not ${WRITTEN}`);
  });

  await check("an octave from the default is the default: 12 ups from it hide the item", async () => {
    await fresh();
    for (let step = 0; step < 12; step += 1) await tapControl("Transpose up");
    expect((await keyName()) === DEFAULT_KEY, `−2 then +12 reads ${await keyName()}`);
    await holdReadout();
    expect(js(await items()) === js([ITEM]), `an octave above the default the hold shows ${js(await items())}`);
  });

  await check("arrow keys move between the items and Enter picks", async () => {
    await fresh();
    await tapControl("Transpose up");
    await holdReadout();
    expect((await focused()) === ITEM, `the menu opened with focus on ${js(await focused())}`);
    const moves: [string, string, number, string][] = [
      ["ArrowDown", "ArrowDown", 40, MINE],
      ["ArrowDown", "ArrowDown", 40, ITEM],
      ["ArrowUp", "ArrowUp", 38, MINE],
      ["Home", "Home", 36, ITEM],
      ["End", "End", 35, MINE],
    ];
    for (const [name, code, keyCode, want] of moves) {
      await key(name, code, keyCode);
      expect((await focused()) === want, `${name} put focus on ${js(await focused())}, not ${js(want)}`);
    }
    await key("Enter", "Enter", 13, 0, "\r");
    expect((await keyName()) === DEFAULT_KEY, `Enter on ${js(MINE)} shows ${await keyName()}`);
    expect(!(await menuOpen()) && (await active()).includes("key-readout"), `after Enter the menu is open ${await menuOpen()}, focus on ${js(await active())}`);
  });

  for (const pixels of WIDTHS) {
    for (const [theme, look] of THEMES) {
      const input = theme === "day" ? "touch" : "mouse";
      await check(`at ${pixels} px in ${look} by ${input}, Back to my default sits on screen, 48 px tall, readable, and sets the default`, async () => {
        await width(pixels);
        await fresh(-2, theme);
        await tapControl("Transpose up");
        if (input === "touch") await holdReadout();
        else await click(READOUT, "key readout", "right");
        expect(js(await items()) === js([ITEM, MINE]), `the menu shows ${js(await items())}`);
        const box = await evaluate<{ top: number; left: number; right: number; bottom: number; w: number; h: number; vw: number; vh: number; hit: boolean; color: string; bg: string; scroll: number; inline: string }>(`(() => {
          const item = ${MINE_EL};
          const r = item.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, hit: item.contains(hit), color: getComputedStyle(item).color, bg: getComputedStyle(${MENU}).backgroundColor, scroll: document.documentElement.scrollWidth, inline: item.getAttribute("style") ?? "" };
        })()`);
        expect(box.h >= 48 && box.w >= 48, `the item is ${box.w} x ${box.h}`);
        expect(box.left >= 0 && box.right <= box.vw && box.top >= 0 && box.bottom <= box.vh, `the item sits at ${js(box)} off the ${box.vw} x ${box.vh} screen`);
        expect(box.hit, "the item is covered at its middle");
        expect(box.scroll <= box.vw, `the page scrolls sideways (${box.scroll} > ${box.vw})`);
        expect(box.inline === "", `the item carries an inline style ${js(box.inline)}`);
        expect(contrast(box.color, box.bg) >= 4.5, `the item's text ${box.color} on ${box.bg} reads at ${contrast(box.color, box.bg).toFixed(2)}:1`);
        if (input === "touch") await tapOn(MINE_EL, MINE);
        else await click(MINE_EL, MINE);
        expect((await keyName()) === DEFAULT_KEY, `the pick shows ${await keyName()}`);
        expect(!(await menuOpen()), "the menu is still open after the pick");
      });
    }
  }
  await width(390);

  await check("a shared band song: Back to my default changes this player's key only", async () => {
    execFileSync(process.execPath, [join(root, "node_modules", "typescript", "bin", "tsc"), "-p", "worker"], { cwd: root, stdio: "inherit" });
    // Its own Chrome page, whose /api goes on to a real Worker; the page above stays as it was.
    let apiBase = "";
    const band = await openSite(root, "check-original-key-button-band", () => apiBase);
    const origin = band.origin.replace("127.0.0.1", "localhost");
    const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
    apiBase = api.base;
    const on = <T>(expression: string) => band.evaluate<T>(expression);
    const wait = async (expression: string, what: string, ms = 15000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await on<boolean>(expression)) return;
      throw new Error(`timed out waiting for ${what} at ${await on<string>("location.hash")}`);
    };
    const finger = async (expression: string, what: string, ms: number) => {
      const at = await on<{ x: number; y: number } | null>(`(() => { const el = ${expression}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      expect(!!at, `no ${what} on screen`);
      await band.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
      await sleep(ms);
      await band.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await sleep(250);
    };
    const bandKey = () => on<string>(`document.querySelector(".controls .key-name")?.textContent?.trim() ?? ""`);
    const keyUp = () => finger(`document.querySelector(".controls [aria-label='Transpose up']")`, "Transpose up", 60);
    try {
      await band.send("Page.enable");
      await band.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 2, mobile: true });
      const terry = await passwordPlayer(api.base, origin, "Terry Keys", "terrykeys");
      const sam = await passwordPlayer(api.base, origin, "Sam Rivera", "samrivera");
      const bandId = (await terry.call("/api/bands/create", { name: "The Porch Lights" })).body.bandId as string;
      const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
      const chordpro = ["{title: Harbor Bell Hymn}", "{key: C}", "{tempo: 80}", "[C]Bell on the [F]harbor [C]wall", "[F]Ring for the [G]ones who [C]call"].join("\n");
      const shared = await terry.call("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null }, { "x-song-shape": "chordpro" });
      expect(shared.status === 200, `the band share answered ${shared.status}`);
      const songId = shared.body.songId as string;
      const terrySees = async () => js((await terry.call("/api/bands/library", { bandId }, { "x-song-shape": "chordpro" })).body.songs);

      await band.send("Network.clearBrowserCookies");
      const [cookieName, cookieValue] = sam.cookie.split(/=(.*)/s);
      await band.send("Network.setCookie", { name: cookieName, value: cookieValue, url: origin, httpOnly: true, secure: true, sameSite: "Lax" });
      await band.send("Page.navigate", { url: `${origin}/#/songs` });
      await wait(`document.readyState === "complete"`, "the page");
      const seed = js({ "": { chordStyle: "notes", transpose: -2, clickAsked: true } });
      await on(`localStorage.clear(); localStorage.setItem("leadSheetsTextScale", "1"); localStorage.setItem("leadSheetsPersonal", ${js(seed)}); localStorage.setItem("leadSheetsSignedIn", "1"); 0`);
      await band.send("Page.reload");
      await wait(`localStorage.getItem("leadSheetsSignedIn") === ${js(sam.userId)}`, "Sam's account to answer");
      const joined = await on<number>(`fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json", "x-song-shape": "chordpro" }, body: ${js(js({ code }))} }).then((r) => r.status)`);
      expect(joined === 200, `joining the band answered ${joined}`);
      await on(`location.hash = ${js(`#/band/${bandId}?s=songs`)}`);
      await wait(`document.querySelectorAll(".band-library-songs li").length === 1`, "the band's songs");
      await on(`location.hash = ${js(`#/band/${bandId}/song/${songId}`)}`);
      await wait(`!!document.querySelector("article.sheet") && !!${READOUT}`, "the band song");
      await sleep(400);
      expect((await bandKey()) === DEFAULT_KEY, `Sam's band song opened in ${await bandKey()}, not ${DEFAULT_KEY}`);
      for (let step = 0; step < 3; step += 1) await keyUp();
      const up = await bandKey();
      expect(up !== DEFAULT_KEY, `+3 reads ${up}`);
      const before = await terrySees();
      await on(`(() => {
        window.__writes = [];
        const send = window.fetch;
        window.fetch = (input, init) => {
          const method = String(init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
          if (method !== "GET") window.__writes.push(method + " " + String(input instanceof Request ? input.url : input));
          return send(input, init);
        };
        const say = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (String(data).includes(${js(songId)})) window.__writes.push("socket " + String(data).slice(0, 120));
          return say.call(this, data);
        };
        return 0;
      })()`);
      await finger(READOUT, "key readout", 700);
      const shown = await on<string[]>(ITEMS);
      expect(js(shown) === js([ITEM, MINE]), `the hold on the band song shows ${js(shown)}`);
      await finger(MINE_EL, MINE, 60);
      expect((await bandKey()) === DEFAULT_KEY, `the pick on the band song shows ${await bandKey()}`);
      await sleep(500);
      const writes = await on<string[]>(`window.__writes`);
      expect(writes.length === 0, `the pick sent ${js(writes)}`);
      expect((await terrySees()) === before, "Terry's band library changed after Sam's pick");
    } finally {
      await band.close();
      await api.worker.dispose();
    }
  });
} finally {
  await site.close();
}

/** WCAG contrast of two computed rgb() colors. */
function contrast(fore: string, back: string) {
  const parts = (color: string) => (color.match(/[\d.]+/g) ?? []).map(Number);
  const [r, g, b, a = 1] = parts(back);
  const [fr, fg, fb] = parts(fore);
  const mix = (c: number, base: number) => c * a + base * (1 - a);
  const lum = ([x, y, z]: number[]) => {
    const one = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * one(x) + 0.7152 * one(y) + 0.0722 * one(z);
  };
  const behind = a < 1 ? [mix(r, 0), mix(g, 0), mix(b, 0)] : [r, g, b];
  const [hi, lo] = [lum([fr, fg, fb]), lum(behind)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

console.log(failures ? `\n${failures} failed` : "\nall ok");
process.exit(failures ? 1 : 0);
