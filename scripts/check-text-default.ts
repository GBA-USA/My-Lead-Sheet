import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { ChordProStoredSong } from "../src/storage.ts";
import type { Song } from "../src/types.ts";
import { appPage, existingLibrary, existingPhoneScript, returningPhone, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * A phone that never stored a text size opens songs at step 2 of TEXT_SCALES, 1.15 (plan 4, cook p4-text-default),
 * cases F1 to F5, in the built app at 360 x 740 and 390 x 844, signed out. A stored step 0 to 5 still wins, and
 * nothing is written to `leadSheetsTextScale` on load. Sheet font sizes are 16 px times the step's scale, so they are
 * arithmetic, not pins.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const PX = ["13.6px", "16px", "18.4px", "20.8px", "24px", "27.2px"];
const DEFAULT_PX = "18.4px";
const BASE = "leadSheetsTextScale";
const SIZES = "leadSheetsSongTextSize";
const SIZES_AT = [{ width: 360, height: 740 }, { width: 390, height: 844 }];
const UNREADABLE = ["x", "9", "-1", "1.5", ""];
const js = (value: unknown) => JSON.stringify(value);

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${(error instanceof Error ? error.message : String(error)).split("\n")[0]}`);
  }
}
function expect(ok: boolean, detail: string): asserts ok {
  if (!ok) throw new Error(detail);
}

// ---------------------------------------------------------------------------------------------- the app's storage code
const memory = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    get length() {
      return memory.size;
    },
    key: (index: number) => [...memory.keys()][index] ?? null,
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => void memory.set(key, String(value)),
    removeItem: (key: string) => void memory.delete(key),
    clear: () => memory.clear(),
  },
});
const storageBundle = await build({ entryPoints: [join(root, "src", "storage.ts")], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
const { songToStored, loadLibrary } = (await import(`data:text/javascript;base64,${Buffer.from(storageBundle.outputFiles[0].text).toString("base64")}`)) as {
  songToStored(song: Omit<Song, "ref">): ChordProStoredSong;
  loadLibrary(): { songs: Song[] };
};
/** The built-in songs, as the app's own loader lists them on a phone with nothing stored. */
const existing = await existingLibrary();
memory.set(existing.key, existing.text);
const BUILT_IN = loadLibrary().songs.map((song) => ({ id: song.id, title: song.title }));

// ---------------------------------------------------------------------------------------------- made-up songs
const makeSong = (id: number, title: string, lyric: string): Omit<Song, "ref"> => ({
  id,
  title,
  artist: "Pine Hollow",
  keyLabel: "G major",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo: 100,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 180,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [
    { heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }, { chords: "D       G", lyrics: "Humming the tune the porch boards know" }] },
    { heading: "Chorus", lines: [{ chords: "C       G", lyrics: "Round and round the kettle goes" }] },
  ],
});
const SONGS = [makeSong(901, "Porch Light Waltz", "Moths are circling the porch light"), makeSong(902, "Cedar Creek", "Cedar creek runs cold in spring")];
const TITLES = new Map<number, string>([...SONGS.map((song) => [song.id, song.title] as [number, string]), ...BUILT_IN.map((song) => [song.id, song.title] as [number, string])]);
const [A, B] = [901, 902];

// ---------------------------------------------------------------------------------------------- the page
const site = await openSite(root, "check-text-default");
await returningPhone(site);
const origin = site.origin.replace("127.0.0.1", "localhost");
const app = await appPage(site);
const atSize = async ({ width, height }: { width: number; height: number }) => {
  await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
  await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
};
await atSize(SIZES_AT[0]);

const ev = <T>(expression: string) => site.evaluate<T>(expression);
async function until(expression: string, what: string, ms = 10000) {
  for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await ev<boolean>(expression)) return;
  throw new Error(`timed out waiting for ${what} at ${await ev<string>("location.hash")}`);
}
const HEADER = `document.querySelector(".shell-header")`;
const SETTINGS = `document.querySelector(".settings")`;
const button = (scope: string, label: string) =>
  `[...(${scope}?.querySelectorAll("button, a") ?? [])].find((b) => (b.getAttribute("aria-label") === ${js(label)} || b.textContent.trim() === ${js(label)}) && b.getClientRects().length > 0)`;

/** A finger on the control: a press and release at its middle, which must land on the control itself. */
async function tap(scope: string, label: string, into = false) {
  const spot = await ev<{ x: number; y: number; on: boolean } | null>(`(() => {
    const el = ${button(scope, label)};
    if (!el || el.disabled) return null;
    ${into ? `el.scrollIntoView({ block: "center" });` : ""}
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    return { x, y, on: document.elementFromPoint(x, y)?.closest("button, a") === el };
  })()`);
  if (!spot) throw new Error(`no ${label} to tap at ${await ev<string>("location.hash")}`);
  if (!spot.on) throw new Error(`${label} is covered at ${await ev<string>("location.hash")}`);
  await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
  await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
  await settle(200);
}
const sheetFont = () => ev<string>(`(() => { const sheet = document.querySelector("article.sheet"); return sheet ? getComputedStyle(sheet).fontSize : "no sheet"; })()`);
const sampleFont = () => ev<string>(`(() => { const sample = document.querySelector(".settings [aria-label='Text size sample']"); return sample ? getComputedStyle(sample).fontSize : "no sample"; })()`);
const stored = (key: string) => ev<string | null>(`localStorage.getItem(${js(key)})`);
const pageErrors = async () => [...(await app.errors()), ...(await ev<string[]>(`window.__consoleErrors ?? []`))];

async function go(hash: string, ready: string, what: string) {
  await ev(`location.hash = ${js(hash)}`);
  await until(`location.hash === ${js(hash)} && (${ready})`, what);
  await settle(250);
}
async function openSong(id: number) {
  const title = TITLES.get(id);
  await go(`#/song/${id}`, `!!document.querySelector("article.sheet") && document.querySelector(".sheet .sheet-name")?.textContent === ${js(title)}`, `song ${id}`);
}
async function fontOf(id: number) {
  await openSong(id);
  return sheetFont();
}
async function openSettings() {
  await go("#/settings", `!!document.querySelector(".settings [role=group][aria-label='Text size']")`, "Settings");
}
async function reload(hash: string) {
  await ev(`window.__before = true`);
  await site.send("Page.navigate", { url: `${origin}/${hash}` });
  await until(`location.origin === ${js(origin)} && location.hash === ${js(hash)}`, `the address to show ${hash}`);
  await ev(`window.__before = true`);
  await site.send("Page.reload");
  await until(`!window.__before && document.readyState === "complete" && !!document.querySelector(".shell-header")`, `${hash} to load`, 20000);
  await settle(400);
}
await site.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `window.__consoleErrors = []; { const real = console.error; console.error = (...parts) => { __consoleErrors.push(parts.map(String).join(" ")); real.apply(console, parts); }; }`,
});

/**
 * A signed-out phone with storage cleared, the made-up songs in its library when `songs`, and `base` as the raw text
 * of `leadSheetsTextScale` (absent when undefined), all before the app reads them.
 */
async function freshPhone({ base, songs = true }: { base?: string; songs?: boolean } = {}) {
  await reload("#/songs");
  await ev(`localStorage.clear(); sessionStorage.clear(); ${await existingPhoneScript()}; 0`);
  await reload("#/songs");
  await ev(`(() => {
    if (${songs}) {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
      const songs = ${js(SONGS.map(songToStored))};
      const ids = new Set(songs.map((song) => song.id));
      lib.songs = [...(lib.songs || []).filter((song) => !ids.has(song.id)), ...songs];
      lib.lastSongId = Math.max(lib.lastSongId || 0, ...ids);
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    }
    ${base === undefined ? "" : `localStorage.setItem(${js(BASE)}, ${js(base)});`}
    return 0;
  })()`);
  await reload("#/songs");
}

/** The chart rows of the open sheet: how many the fit code drew smaller than 13/16 of the sheet font, and any overhang. */
const chartFit = () =>
  ev<{ rows: number; shrunk: number; page: number; view: number; over: string[] }>(`(() => {
    const article = document.querySelector("article.sheet");
    const sheet = article.getBoundingClientRect();
    const rows = [...document.querySelectorAll("article.sheet .chart .pair, article.sheet .chart .bars")];
    const full = (13 * parseFloat(getComputedStyle(article).fontSize)) / 16;
    const over = [];
    let shrunk = 0;
    for (const row of rows) {
      const lines = row.matches(".bars") ? [row] : [...row.querySelectorAll(".chords, .lyrics")];
      if (lines.some((line) => parseFloat(getComputedStyle(line).fontSize) < full - 0.001)) shrunk += 1;
      for (const line of lines) {
        const range = document.createRange();
        range.selectNodeContents(line);
        const box = range.getBoundingClientRect();
        if (box.width > 0 && (box.left < sheet.left || box.right > sheet.right)) over.push(Math.round(box.left) + ".." + Math.round(box.right) + " outside " + Math.round(sheet.left) + ".." + Math.round(sheet.right));
      }
    }
    return { rows: rows.length, shrunk, page: document.documentElement.scrollWidth, view: document.documentElement.clientWidth, over };
  })()`);

try {
  // -------------------------------------------------------------------------------------------- F1
  await check("F1 a fresh phone", async () => {
    await freshPhone();
    expect((await stored(BASE)) === null, `${BASE} is ${js(await stored(BASE))} before the first song opens`);
    for (const size of SIZES_AT) {
      await atSize(size);
      expect((await fontOf(A)) === DEFAULT_PX, `with nothing stored song A opened at ${await sheetFont()} at ${size.width} px, not ${DEFAULT_PX}`);
    }
    await atSize(SIZES_AT[0]);
    expect((await stored(BASE)) === null, `after the song loaded ${BASE} is ${js(await stored(BASE))}, not absent`);
    await reload("#/settings");
    await openSettings();
    expect((await sampleFont()) === DEFAULT_PX, `with nothing stored the Settings sample is ${await sampleFont()}, not ${DEFAULT_PX}`);
    expect((await stored(BASE)) === null, `after Settings loaded ${BASE} is ${js(await stored(BASE))}, not absent`);
    expect((await pageErrors()).length === 0, `the page logged ${js(await pageErrors())}`);
  });

  // -------------------------------------------------------------------------------------------- F2 (guard)
  await check("F2 a stored size stays (guard)", async () => {
    for (let step = 0; step < PX.length; step += 1) {
      await freshPhone({ base: String(step) });
      expect((await fontOf(A)) === PX[step], `with ${BASE} = ${step} song A opened at ${await sheetFont()}, not ${PX[step]}`);
      expect((await fontOf(B)) === PX[step], `with ${BASE} = ${step} song B opened at ${await sheetFont()}, not ${PX[step]}`);
      expect((await stored(BASE)) === String(step), `after the songs loaded ${BASE} is ${js(await stored(BASE))}, not ${js(String(step))}`);
    }
  });

  // -------------------------------------------------------------------------------------------- F3
  await check("F3 an unreadable stored size", async () => {
    for (const raw of UNREADABLE) {
      await freshPhone({ base: raw });
      expect((await fontOf(A)) === DEFAULT_PX, `with ${BASE} = ${js(raw)} song A opened at ${await sheetFont()}, not ${DEFAULT_PX}`);
      expect((await pageErrors()).length === 0, `with ${BASE} = ${js(raw)} the page logged ${js(await pageErrors())}`);
      expect((await stored(BASE)) === raw, `with ${BASE} = ${js(raw)} it reads ${js(await stored(BASE))} after the song loaded`);
    }
  });

  // -------------------------------------------------------------------------------------------- F4
  await check("F4 song sizes still win", async () => {
    await freshPhone();
    await openSong(A);
    for (let taps = 0; taps < PX.length && (await sheetFont()) !== PX[4]; taps += 1) await tap(HEADER, "Larger text");
    expect((await sheetFont()) === PX[4], `song A did not reach 24px with Larger text (${await sheetFont()})`);
    await reload("#/songs");
    expect((await fontOf(A)) === PX[4], `song A with its own 24px opened at ${await sheetFont()}`);
    expect((await fontOf(B)) === DEFAULT_PX, `never-sized song B opened at ${await sheetFont()}, not the default ${DEFAULT_PX}, after song A went to 24px`);
    expect((await stored(BASE)) === null, `after sizing song A ${BASE} is ${js(await stored(BASE))}, not absent`);
    await openSettings();
    await tap(SETTINGS, "Clear song sizes", true);
    expect((await fontOf(A)) === DEFAULT_PX, `after Clear song sizes song A opened at ${await sheetFont()}, not ${DEFAULT_PX}`);
    expect((await fontOf(B)) === DEFAULT_PX, `after Clear song sizes song B opened at ${await sheetFont()}, not ${DEFAULT_PX}`);
    expect((await stored(BASE)) === null, `after Clear song sizes ${BASE} is ${js(await stored(BASE))}, not absent`);
  });

  // -------------------------------------------------------------------------------------------- F5
  await check("F5 the built-in songs fit", async () => {
    expect(BUILT_IN.length === 15, `the app's loader lists ${BUILT_IN.length} of the 15 songs on an existing phone`);
    const problems: string[] = [];
    const counts: string[] = [];
    for (const base of [undefined, "1"]) {
      for (const size of SIZES_AT) {
        await atSize(size);
        await freshPhone({ base, songs: false });
        let rows = 0;
        let shrunk = 0;
        const fonts = new Set<string>();
        for (const song of BUILT_IN) {
          await openSong(song.id);
          const font = await sheetFont();
          const fit = await chartFit();
          fonts.add(font);
          rows += fit.rows;
          shrunk += fit.shrunk;
          if (base === undefined && font !== DEFAULT_PX) problems.push(`built-in song ${song.id} opened at ${font} at ${size.width} px, not ${DEFAULT_PX}`);
          if (fit.rows === 0) problems.push(`built-in song ${song.id} has no chart rows at ${size.width} px`);
          if (fit.page > fit.view) problems.push(`built-in song ${song.id} scrolls sideways at ${size.width} px (${fit.page} > ${fit.view})`);
          if (fit.over.length) problems.push(`built-in song ${song.id} at ${size.width} px has a row wider than the sheet: ${fit.over[0]}`);
        }
        counts.push(`${base === undefined ? "nothing stored" : "stored 1"} (sheet ${[...fonts].join("/")}) at ${size.width} px: ${shrunk} of ${rows} chart rows shrunk`);
        if (base === undefined) expect((await stored(BASE)) === null, `after the built-in songs ${BASE} is ${js(await stored(BASE))}, not absent`);
      }
    }
    await atSize(SIZES_AT[0]);
    console.log(`     shrink counts across ${BUILT_IN.length} built-in songs: ${counts.join("; ")}`);
    expect(problems.length === 0, `${problems.length} problems, first ${problems[0]}`);
  });
} finally {
  await site.close();
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("check:text-default passed");
