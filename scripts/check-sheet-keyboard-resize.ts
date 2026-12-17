/**
 * A soft keyboard that opens for a lyric edit shrinks the window's height. That must not end the edit it opened for
 * (Fold 7 flash: the edit opened, the keyboard shrank the window, the edit closed). A width change still ends it.
 * Viewports: 360x780, 412x915, 884x1000, 832x740.
 */
import { fileURLToPath } from "node:url";
import { returningPhone } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const body = ["[G]Paper boats on a [D/F#]silver [Em]tide", ...Array.from({ length: 120 }, () => "Lanterns drift across the quay")];
const chordpro = ["{title: Harbor Lights}", "{artist: Sam Trio}", "{key: G}", "{tempo: 96}", "{time: 4/4}", "{duration: 190}", "{start_of_verse: Verse}", ...body, "{end_of_verse}"].join("\n");
const library = { songs: [{ id: 9001, chordpro }], setlists: [], seedPrints: { songs: {}, setlists: {} }, lastSongId: 9001 };
const SIZES = [[360, 780], [412, 915], [884, 1000], [832, 740]] as const;
const fails: string[] = [];
const fail = (m: string) => { fails.push(m); console.log(`FAIL ${m}`); };
const ok = (m: string) => console.log(`ok   ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const POINT = `(() => {
  const bar = document.querySelector(".song-chrome-bar");
  const floor = (bar ? bar.getBoundingClientRect().bottom : 0) + 36;
  for (const el of document.querySelectorAll(".lyric-only, .lyrics")) {
    const box = el.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) continue;
    const x = Math.min(box.right - 8, Math.max(box.left + 8, box.left + box.width / 2)), y = box.top + box.height / 2;
    if (y < floor || y > innerHeight - 36) continue;
    const hit = document.elementFromPoint(x, y);
    if (!hit || !el.contains(hit)) continue;
    return { x, y };
  }
  return null;
})()`;

const site: Site = await openSite(root, "sheet-keyboard-resize");
await returningPhone(site);
try {
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await site.send("Page.enable");
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  for (let i = 0; i < 50 && !(await site.evaluate<boolean>(`!!document.querySelector(".app")`)); i += 1) await sleep(100);
  await site.evaluate(`localStorage.setItem("leadSheetsLibraryV2", ${JSON.stringify(JSON.stringify(library))})`);
  await site.send("Page.navigate", { url: `${site.origin}/?n=1#/song/9001` });
  for (let i = 0; i < 50 && !(await site.evaluate<boolean>(`!!document.querySelector(".lyrics")`)); i += 1) await sleep(100);
  await site.evaluate(`document.fonts.ready`);
  const touch = (type: "touchStart" | "touchEnd", at: number, x = 0, y = 0) =>
    site.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: Math.round(x), y: Math.round(y), id: 1 }], timestamp: at });
  const state = () => site.evaluate<{ inputs: number; focused: boolean }>(`({ inputs: document.querySelectorAll(".quick-edit-input").length, focused: document.activeElement?.classList.contains("quick-edit-input") === true })`);

  let clock = Math.floor(Date.now() / 1000);
  for (const [width, height] of SIZES) {
    const name = `${width}x${height}`;
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
    await sleep(80);
    await site.evaluate(`document.querySelector(".quick-edit-done")?.click()`);
    await site.evaluate(`(() => { const el = document.getElementById("sheet-scroll"); el.scrollTop = el.scrollHeight / 2; })()`);
    await sleep(500);
    const at = await site.evaluate<{ x: number; y: number } | null>(POINT);
    if (!at) { fail(`${name} no lyric to double-tap`); continue; }
    clock += 3;
    await touch("touchStart", clock, at.x, at.y); await touch("touchEnd", clock + 0.07);
    await sleep(130);
    await touch("touchStart", clock + 0.2, at.x, at.y); await touch("touchEnd", clock + 0.27);
    await sleep(250);
    const opened = await state();
    if (opened.inputs !== 1 || !opened.focused) { fail(`${name} double-tap did not open the edit (${JSON.stringify(opened)})`); continue; }
    // The soft keyboard: the window keeps its width and loses about half its height.
    await site.send("Emulation.setDeviceMetricsOverride", { width, height: Math.round(height * 0.55), deviceScaleFactor: 2, mobile: true });
    await sleep(400);
    const kept = await state();
    if (kept.inputs !== 1 || !kept.focused) fail(`${name} the keyboard's height change ended the edit (${JSON.stringify(kept)})`);
    else ok(`${name} edit stayed open and focused when the window lost height`);
    // A real change of screen still ends it.
    await site.send("Emulation.setDeviceMetricsOverride", { width: width + 60, height: Math.round(height * 0.55), deviceScaleFactor: 2, mobile: true });
    await sleep(300);
    const ended = await state();
    if (ended.inputs !== 0) fail(`${name} a width change did not end the edit`);
    else ok(`${name} a width change still ended the edit`);
  }
} finally {
  await site.close();
}
if (fails.length) { console.log(`${fails.length} failed`); process.exit(1); }
console.log("check:sheet-keyboard-resize passed");
