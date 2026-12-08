// Scratch probe: L1's 30 px swipe on #/song/901 at 360x740. Prints maxScroll, hit element and scroll delta.
// usage: node --experimental-strip-types probe.ts <repoRoot> [cpuRate]
import { pathToFileURL } from "node:url";
import { join } from "node:path";
const root = process.argv[2];
const rate = Number(process.argv[3] ?? "1");
const { build } = await import(pathToFileURL(join(root, "node_modules/esbuild/lib/main.js")).href);
const { openSite } = await import(pathToFileURL(join(root, "scripts/chrome.ts")).href);
const { appPage, settle } = await import(pathToFileURL(join(root, "scripts/app-page.ts")).href);
const fake = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => fake.get(k) ?? null, setItem: (k: string, v: string) => void fake.set(k, v), removeItem: (k: string) => void fake.delete(k), get length() { return fake.size; }, key: (i: number) => [...fake.keys()][i] ?? null } });
const b = await build({ stdin: { contents: 'export * from "./src/storage.ts";', resolveDir: root, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral", loader: { ".json": "json" }, logLevel: "silent" });
const core = await import(`data:text/javascript;base64,${Buffer.from(b.outputFiles[0].text).toString("base64")}`);
const lines = (n: number) => ({ heading: `Verse ${n}`, lines: [{ chords: "C           G               D", lyrics: `Wooden oars against the stone ${n}` }, { lyrics: `Quiet ripples fade away ${n}` }] });
const song = { ref: core.localRef(901), id: 901, title: "Harbor Lanterns", artist: "Harbor Trio", keyLabel: "G major", keyRoot: "G", keyMode: "major", keyNote: "", tempo: 96, tempoNote: "", timeSignature: "4/4", officialRuntimeSec: 190, feel: "", sourceNote: "", atAGlance: "", howToPlay: "", practiceTip: "",
  body: [{ heading: "Verse 1", lines: [{ chords: "G           D/F#        Em", lyrics: "Paper boats on a silver tide" }, { lyrics: "Drifting past the lantern light" }, { bars: "| G | D/F# | Em | C |" }, { note: "Soft picking through the verse" }] },
    { heading: "Chorus", lines: [{ chords: "C", lyrics: "Lanterns glow along the harbor wall beside the quiet pine" }, { lyrics: "Hold the steady beat until the dawn" }] }, lines(2), lines(3), lines(4), lines(5), lines(6), lines(7)] };
const lib = { songs: [core.songToStored(song)], setlists: [], seedPrints: { songs: {}, setlists: {} }, lastSongId: 901 };
const site = await openSite(root, "l1probe");
const page = await appPage(site);
await site.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
await site.send("Page.navigate", { url: `${site.origin}/?n=1#/songs` });
await page.until(`!!document.querySelector(".app")`, "load");
await site.evaluate(`localStorage.setItem("leadSheetsLibraryV2", ${JSON.stringify(JSON.stringify(lib))})`);
await site.send("Page.navigate", { url: `${site.origin}/?n=2#/song/901` });
await page.until(`!!document.querySelector(".sheet .chart")`, "sheet");
await settle(400);
if (rate > 1) await site.send("Emulation.setCPUThrottlingRate", { rate });
let clock = Math.floor(Date.now() / 1000) + 100;
const N = Number(process.env.TRIALS ?? "3"); for (let trial = 1; trial <= N; trial += 1) {
  await site.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
  await settle(60);
  const info = await site.evaluate(`(() => { const s = document.getElementById("sheet-scroll"); const e = document.elementFromPoint(180, 500); return { max: s.scrollHeight - s.clientHeight, hit: e ? e.tagName + "." + e.className : null }; })()`);
  clock += 2;
  await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 180, y: 500, id: 1 }], timestamp: clock });
  for (let i = 1; i <= 6; i += 1) { clock += 0.016; await site.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 180, y: Math.round(500 - (30 * i) / 6), id: 1 }], timestamp: clock }); }
  clock += 0.016;
  await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: clock });
  await settle(180);
  const after = await site.evaluate(`document.getElementById("sheet-scroll").scrollTop`);
  await settle(800);
  const late = await site.evaluate(`document.getElementById("sheet-scroll").scrollTop`);
  console.log(`rate=${rate} trial=${trial} ${JSON.stringify(info)} after180=${after} after980=${late}`);
}
await site.close();
process.exit(0);
