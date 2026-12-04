/**
 * A touch double-tap on a lyric opens lyric edit and does not flash the song header or select the words.
 * Viewports: 360x780, 884x1000, 768x1024, 1280x800.
 */
import { fileURLToPath } from "node:url";
import { openSite, type Site } from "./chrome.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const chordpro = [
  "{title: Harbor Lights}",
  "{artist: Sam Trio}",
  "{key: G}",
  "{tempo: 96}",
  "{time: 4/4}",
  "{duration: 190}",
  "{start_of_verse: Verse}",
  "[G]Paper boats on a [D/F#]silver [Em]tide",
  "Lanterns drift across the quay",
  "{end_of_verse}",
].join("\n");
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

const site: Site = await openSite(root, "sheet-double-tap");
try {
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await site.send("Page.enable");
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  for (let i = 0; i < 50 && !(await site.evaluate<boolean>(`!!document.querySelector(".app")`)); i += 1) {
    await new Promise((r) => setTimeout(r, 100));
  }
  await site.evaluate(`localStorage.setItem("leadSheetsLibraryV2", ${JSON.stringify(JSON.stringify(library))})`);
  await site.send("Page.navigate", { url: `${site.origin}/?n=1#/song/9001` });
  for (let i = 0; i < 50 && !(await site.evaluate<boolean>(`!!document.querySelector(".lyrics")`)); i += 1) {
    await new Promise((r) => setTimeout(r, 100));
  }
  await site.evaluate(`document.fonts.ready`);

  let clock = Math.floor(Date.now() / 1000);
  for (const [width, height] of SIZES) {
    await site.evaluate(`document.querySelector(".quick-edit-done")?.click()`);
    await new Promise((r) => setTimeout(r, 50));
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
    await site.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    await new Promise((r) => setTimeout(r, 80));
    const point = await site.evaluate<{ x: number; y: number; hit: string } | null>(`(() => {
      const el = document.querySelector(".lyrics");
      const node = el && el.firstChild;
      if (!node) return null;
      const at = (node.textContent || "").indexOf("silver");
      if (at < 0) return null;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 6);
      const box = range.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      return { x, y, hit: hit ? hit.className : "" };
    })()`);
    if (!point || !String(point.hit).includes("lyrics")) {
      fail(`${width}x${height} lyric point missed the words (${JSON.stringify(point)})`);
      continue;
    }
    await site.evaluate(`(() => {
      const bar = document.querySelector(".song-chrome-bar");
      const snap = () => {
        const tabs = bar.querySelector(".tabs");
        const notes = bar.querySelector(".notes-switch");
        const version = bar.querySelector(".song-line");
        const shown = (el) => !!el && getComputedStyle(el).display !== "none" && el.getClientRects().length > 0;
        return [bar.getAttribute("data-folded") ?? "open", shown(tabs), shown(notes), shown(version)].join("|");
      };
      window.__tapWatch = { header: [], selection: [], start: snap() };
      window.__tapWatch.header.push(window.__tapWatch.start);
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
      window.__tapGen = (window.__tapGen || 0) + 1;
      const gen = window.__tapGen;
      let frames = 0;
      const loop = () => {
        if (gen !== window.__tapGen) return;
        window.__tapWatch.header.push(snap());
        if (++frames < 36) requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      window.__tapWatchStop = () => document.removeEventListener("selectionchange", noteSel);
    })()`);
    const tap = async (at: number) => {
      await site.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: Math.round(point.x), y: Math.round(point.y), id: 1 }],
        timestamp: at,
      });
      await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: at + 0.03 });
    };
    clock += 3;
    await tap(clock);
    await new Promise((r) => setTimeout(r, 70));
    const mid = await site.evaluate<string[]>(`window.__tapWatch.selection.slice()`);
    clock += 0.12;
    await tap(clock);
    await new Promise((r) => setTimeout(r, 500));
    const result = await site.evaluate<{
      header: string[];
      selection: string[];
      inputs: number;
      focused: boolean;
      lyricSelect: string;
      inputSelect: string;
    }>(`(() => {
      window.__tapWatchStop?.();
      const input = document.querySelector(".quick-edit-input");
      const lyric = document.querySelector(".lyrics, .lyric-only");
      return {
        header: window.__tapWatch.header,
        selection: window.__tapWatch.selection,
        inputs: document.querySelectorAll(".quick-edit-input").length,
        focused: document.activeElement === input,
        lyricSelect: lyric ? getComputedStyle(lyric).userSelect : "",
        inputSelect: input ? getComputedStyle(input).userSelect : "",
      };
    })()`);
    const name = `${width}x${height}`;
    const headerChanged = result.header.some((sample) => sample !== result.header[0]);
    const badSelection = [...mid, ...result.selection];
    if (headerChanged) fail(`${name} header changed (${[...new Set(result.header)].join(" -> ")})`);
    else ok(`${name} header stayed ${result.header[0]}`);
    if (result.inputs !== 1 || !result.focused) fail(`${name} lyric edit did not open (inputs=${result.inputs} focused=${result.focused})`);
    else ok(`${name} lyric edit opened`);
    if (badSelection.length > 0) fail(`${name} selected sheet text (${badSelection.join(", ")})`);
    else ok(`${name} no sheet selection`);
    if (result.lyricSelect !== "none") fail(`${name} lyric user-select is ${result.lyricSelect}`);
    if (result.inputSelect === "none") fail(`${name} edit field cannot select text`);
  }
} finally {
  await site.close();
}

if (fails.length) {
  console.log(`${fails.length} failed`);
  process.exit(1);
}
console.log("check:sheet-double-tap passed");
