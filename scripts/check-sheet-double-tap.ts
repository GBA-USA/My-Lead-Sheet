/**
 * A touch double-tap on a lyric opens lyric edit, leaves a folded header folded, and selects nothing.
 * A 30px move inside that window still scrolls. Viewports: 360x780, 884x1000, 768x1024, 1280x800.
 */
import { fileURLToPath } from "node:url";
import { openSite, type Site } from "./chrome.ts";
import { returningPhone } from "./app-page.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const body = ["[G]Paper boats on a [D/F#]silver [Em]tide", ...Array.from({ length: 120 }, () => "Lanterns drift across the quay")];
const chordpro = ["{title: Harbor Lights}", "{artist: Sam Trio}", "{key: G}", "{tempo: 96}", "{time: 4/4}", "{duration: 190}", "{start_of_verse: Verse}", ...body, "{end_of_verse}"].join("\n");
const library = {
  songs: [{ id: 9001, chordpro }],
  setlists: [],
  seedPrints: { songs: {}, setlists: {} },
  lastSongId: 9001,
};
const SIZES = [
  [360, 780],
  [884, 1000],
  [768, 1024],
  [1280, 800],
] as const;

const fails: string[] = [];
const fail = (message: string) => {
  fails.push(message);
  console.log(`FAIL ${message}`);
};
const ok = (message: string) => console.log(`ok   ${message}`);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const POINT = `(() => {
  const bar = document.querySelector(".song-chrome-bar");
  const floor = (bar ? bar.getBoundingClientRect().bottom : 0) + 36;
  const lines = [...document.querySelectorAll(".lyric-only, .lyrics")];
  for (const el of lines) {
    const box = el.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) continue;
    const x = Math.min(box.right - 8, Math.max(box.left + 8, box.left + box.width / 2));
    const y = box.top + box.height / 2;
    if (y < floor || y > innerHeight - 36) continue;
    const hit = document.elementFromPoint(x, y);
    if (!hit || !el.contains(hit)) continue;
    return { x, y, hit: el.className };
  }
  return null;
})()`;

const site: Site = await openSite(root, "sheet-double-tap");
try {
  await returningPhone(site);
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await site.send("Page.enable");
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  for (let i = 0; i < 50 && !(await site.evaluate<boolean>(`!!document.querySelector(".app")`)); i += 1) await sleep(100);
  await site.evaluate(`localStorage.setItem("leadSheetsLibraryV2", ${JSON.stringify(JSON.stringify(library))})`);
  await site.send("Page.navigate", { url: `${site.origin}/?n=1#/song/9001` });
  for (let i = 0; i < 50 && !(await site.evaluate<boolean>(`!!document.querySelector(".lyrics")`)); i += 1) await sleep(100);
  await site.evaluate(`document.fonts.ready`);
  await site.evaluate(`window.touchCallout = async (selector) => {
    const el = document.querySelector(selector);
    if (!el) return "missing";
    const computed = getComputedStyle(el).getPropertyValue("-webkit-touch-callout") || getComputedStyle(el).webkitTouchCallout;
    if (computed) return computed;
    let css = [...document.querySelectorAll("style")].map((node) => node.textContent || "").join("\\n");
    for (const link of document.querySelectorAll('link[rel="stylesheet"]')) css += await (await fetch(link.href)).text();
    let value = "";
    for (const match of css.matchAll(/([^{}]+)\\{([^{}]*)\\}/g)) {
      const declared = match[2].match(/-webkit-touch-callout:\\s*([^;}]+)/);
      if (!declared) continue;
      try { if (el.matches(match[1].trim())) value = declared[1].trim(); } catch {}
    }
    return value;
  }`);

  const touch = async (type: "touchStart" | "touchMove" | "touchEnd", at: number, x = 0, y = 0) => {
    await site.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: Math.round(x), y: Math.round(y), id: 1 }],
      timestamp: at,
    });
  };
  const tap = async (at: number, x: number, y: number) => {
    await touch("touchStart", at, x, y);
    await touch("touchEnd", at + 0.03, x, y);
  };
  const fold = async (name: string) => {
    await site.evaluate(`document.querySelector(".quick-edit-done")?.click()`);
    await sleep(40);
    await site.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    await sleep(40);
    await site.evaluate(`document.getElementById("sheet-scroll").scrollTop = document.getElementById("sheet-scroll").scrollHeight`);
    let folded = false;
    for (let i = 0; i < 15 && !folded; i += 1) {
      folded = await site.evaluate<boolean>(`document.querySelector(".song-chrome-bar")?.getAttribute("data-folded") === "song"`);
      if (!folded) await sleep(40);
    }
    if (!folded) {
      const metrics = await site.evaluate<string>(`(() => {
        const el = document.getElementById("sheet-scroll");
        const bar = document.querySelector(".song-chrome-bar");
        return JSON.stringify({ w: innerWidth, h: innerHeight, top: el && el.scrollTop, height: el && el.scrollHeight, client: el && el.clientHeight, folded: bar && bar.getAttribute("data-folded"), lines: document.querySelectorAll(".lyric-only, .lyrics").length, select: document.documentElement.dataset.sheetSelect });
      })()`);
      fail(`${name} header did not fold ${metrics}`);
    }
    return folded;
  };

  let clock = Math.floor(Date.now() / 1000);
  for (const [width, height] of SIZES) {
    const name = `${width}x${height}`;
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
    await sleep(80);
    if (!(await fold(name))) continue;
    const lyricCallout = await site.evaluate<string>(`touchCallout(".lyric-only, .lyrics")`);
    if (lyricCallout !== "none") fail(`${name} lyric -webkit-touch-callout is ${lyricCallout || "empty"}`);
    else ok(`${name} lyric touch-callout none`);

    const heldAt = await site.evaluate<{ x: number; y: number; hit: string } | null>(POINT);
    if (!heldAt) {
      fail(`${name} no lyric for the long press`);
      continue;
    }
    clock += 3;
    await touch("touchStart", clock, heldAt.x, heldAt.y);
    await sleep(600);
    await touch("touchEnd", clock + 0.65, heldAt.x, heldAt.y);
    const held = await site.evaluate<{ ranges: number; text: string }>(`(() => {
      const sel = getSelection();
      return { ranges: sel ? sel.rangeCount : 0, text: sel ? sel.toString() : "" };
    })()`);
    if (held.ranges > 0 || held.text) fail(`${name} long-press selected sheet text (${held.ranges} ${held.text})`);
    else ok(`${name} long-press selected nothing`);

    await site.evaluate(`(() => {
      const el = document.getElementById("sheet-scroll");
      el.scrollTop = Math.max(40, Math.round(el.scrollHeight / 2));
    })()`);
    await sleep(40);
    const moveAt = await site.evaluate<{ x: number; y: number } | null>(POINT);
    if (!moveAt) {
      fail(`${name} no lyric for the 30px move`);
      continue;
    }
    const before = await site.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    clock += 3;
    await tap(clock, moveAt.x, moveAt.y);
    clock += 0.12;
    await touch("touchStart", clock, moveAt.x, moveAt.y);
    await touch("touchMove", clock + 0.04, moveAt.x, moveAt.y - 15);
    await touch("touchMove", clock + 0.08, moveAt.x, moveAt.y - 30);
    await touch("touchEnd", clock + 0.12, moveAt.x, moveAt.y - 30);
    await sleep(40);
    const after = await site.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    if (after === before) fail(`${name} 30px move left scrollTop at ${before}`);
    else ok(`${name} 30px move scrolled ${before} -> ${after}`);

    if (!(await fold(name))) continue;
    const first = await site.evaluate<{ x: number; y: number; hit: string } | null>(POINT);
    if (!first) {
      fail(`${name} no lyric for the double-tap`);
      continue;
    }
    await site.evaluate(`(() => {
      const bar = document.querySelector(".song-chrome-bar");
      const snap = () => {
        const shown = (el) => !!el && getComputedStyle(el).display !== "none" && el.getClientRects().length > 0;
        return [bar.getAttribute("data-folded") ?? "open", shown(bar.querySelector(".text-size")), shown(bar.querySelector(".notes-switch")), shown(bar.querySelector(".song-line"))].join("|");
      };
      window.__tapWatch = { header: [snap()], selection: [] };
      const noteSel = () => {
        const sel = getSelection();
        if (!sel || !sel.rangeCount) return;
        const node = sel.anchorNode;
        const el = node && (node.nodeType === 1 ? node : node.parentElement);
        const sheet = el && el.closest && el.closest(".sheet");
        const field = el && el.closest && el.closest("input, textarea");
        const editing = el && el.closest && el.closest(".quick-edit");
        if (field) return;
        if (editing && sel.isCollapsed) return;
        if (sheet || sel.toString()) window.__tapWatch.selection.push((el && el.className) || sel.toString());
      };
      document.addEventListener("selectionchange", noteSel);
      window.__tapObs?.disconnect();
      window.__tapObs = new MutationObserver(() => window.__tapWatch.header.push(snap()));
      window.__tapObs.observe(bar, { attributes: true, subtree: true, attributeFilter: ["data-folded", "class", "style"] });
      window.__tapWatchStop = () => document.removeEventListener("selectionchange", noteSel);
    })()`);
    clock += 3;
    const started = Date.now();
    await tap(clock, first.x, first.y);
    await site.evaluate(`(() => {
      const el = document.getElementById("sheet-scroll");
      el.scrollTop = el.scrollTop - 24;
    })()`);
    const second = await site.evaluate<{ x: number; y: number; hit: string } | null>(POINT);
    if (!second) {
      fail(`${name} lyric left the screen between taps`);
      continue;
    }
    const apart = Math.hypot(second.x - first.x, second.y - first.y);
    if (apart > 30) {
      fail(`${name} second tap left the 30px window (${apart.toFixed(1)}px)`);
      continue;
    }
    clock += 0.12;
    await tap(clock, second.x, second.y);
    const left = 450 - (Date.now() - started);
    if (left > 0) await sleep(left);
    const result = await site.evaluate<{
      header: string[];
      selection: string[];
      inputs: number;
      focused: boolean;
      lyricSelect: string;
      inputSelect: string;
      inputCallout: string;
    }>(`(async () => {
      window.__tapWatchStop?.();
      window.__tapObs?.disconnect();
      const input = document.querySelector(".quick-edit-input");
      const lyric = document.querySelector(".lyrics, .lyric-only");
      return {
        header: window.__tapWatch.header,
        selection: window.__tapWatch.selection,
        inputs: document.querySelectorAll(".quick-edit-input").length,
        focused: document.activeElement === input,
        lyricSelect: lyric ? getComputedStyle(lyric).userSelect : "",
        inputSelect: input ? getComputedStyle(input).userSelect : "",
        inputCallout: await touchCallout(".quick-edit-input"),
      };
    })()`);
    const headerChanged = result.header.some((sample) => sample !== result.header[0]);
    if (!result.header[0]?.startsWith("song|")) fail(`${name} double-tap did not start folded (${result.header[0]})`);
    else if (headerChanged) fail(`${name} header changed (${[...new Set(result.header)].join(" -> ")})`);
    else ok(`${name} folded header stayed ${result.header[0]}`);
    if (result.inputs !== 1 || !result.focused) fail(`${name} lyric edit did not open (inputs=${result.inputs} focused=${result.focused})`);
    else ok(`${name} lyric edit opened`);
    if (result.selection.length > 0) fail(`${name} selected sheet text (${result.selection.join(", ")})`);
    else ok(`${name} no sheet selection`);
    if (result.lyricSelect !== "none") fail(`${name} lyric user-select is ${result.lyricSelect}`);
    if (result.inputSelect === "none") fail(`${name} edit field cannot select text`);
    if (result.inputCallout !== "default") fail(`${name} input -webkit-touch-callout is ${result.inputCallout || "empty"}`);
    else ok(`${name} input touch-callout default`);
  }
} finally {
  await site.close();
}

if (fails.length) {
  console.log(`${fails.length} failed`);
  process.exit(1);
}
console.log("check:sheet-double-tap passed");
