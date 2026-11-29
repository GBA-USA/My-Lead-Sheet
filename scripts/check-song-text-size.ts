import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import type { ChordProStoredSong } from "../src/storage.ts";
import type { Song } from "../src/types.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Each song opens at the text size this player last gave it (plan 4, cook p4-song-text-size), cases S1 to S17 and G1,
 * in the built app at 360 x 740 with a local Worker for the cases that sign in. Every page stores
 * `leadSheetsTextScale` = 1 before its first load unless the case is about the base. Sheet font sizes are 16 px times
 * the step's scale, so they are arithmetic, not pins.
 *
 * Cook song-text-size-persist (DataMuse A30) adds P1 to P5: a tapped size is kept after a reload, and a song with no
 * size of its own opens at the Settings base, never at an average of the sized songs. S6, S13, S14 and S16 asserted
 * that average and now assert the base.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const WIDTH = 360;
const HEIGHT = 740;
const SCALES = [0.85, 1, 1.15, 1.3, 1.5, 1.7];
const PX = ["13.6px", "16px", "18.4px", "20.8px", "24px", "27.2px"];
const KEY = "leadSheetsSongTextSize";
const BASE = "leadSheetsTextScale";
const PASSWORD = "violet tram 42 lantern";
/** `src/App.tsx` on origin/mls-int-20261113 at 02b9c87, the head this cook's first commit sits on. */
const APP_LINES_AT_BASE = 494;
const NEW_SHAPE = { "x-song-shape": "chordpro" } as const;
const NONE_SIZED = "Every song opens at this size until you give it its own.";
const NEAR = "Other songs open near your usual size.";
const PRIVACY_ROW = "For each account on this phone, the text size you picked for each song. Never backed up.";
const NOT_SAVED = "This phone did not keep that change. It lasts until you close the app.";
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

// ---------------------------------------------------------------------------------------------- the size model, alone
type Sizes = Record<string, number>;
type Model = {
  accountEntry(stored: unknown, owner: string): unknown;
  validSizes(entry: unknown, steps: number, keep?: (key: string) => boolean): Sizes;
  /** `scales` is what the size model took while it averaged; the fixed model ignores it, so the head fails on the rule, not on a missing argument. */
  songTextIndex(sizes: Sizes, key: string, base: number, scales?: readonly number[]): number;
};
/** Every import of the model file becomes an empty module, so the bundle holds the model's own code and nothing else. */
const alone: Plugin = {
  name: "model-alone",
  setup(on) {
    on.onResolve({ filter: /.*/ }, (args) => (args.kind === "entry-point" ? undefined : { path: args.path, namespace: "elsewhere" }));
    on.onLoad({ filter: /.*/, namespace: "elsewhere" }, () => ({ contents: "module.exports = {};", loader: "js" }));
  },
};
let model: Model | null = null;
let modelProblem = "the size model does not exist yet";
const MODEL_FILE = join(root, "src", "song-text-size.ts");
if (existsSync(MODEL_FILE)) {
  try {
    const bundle = await build({ entryPoints: [MODEL_FILE], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent", plugins: [alone] });
    const loaded = (await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`)) as Partial<Model>;
    if (typeof loaded.songTextIndex === "function" && typeof loaded.validSizes === "function" && typeof loaded.accountEntry === "function") model = loaded as Model;
    else modelProblem = "src/song-text-size.ts has no songTextIndex, validSizes and accountEntry";
  } catch (error) {
    modelProblem = `src/song-text-size.ts does not build alone (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`;
  }
}
const needModel = (): Model => {
  if (!model) throw new Error(modelProblem);
  return model;
};

// ---------------------------------------------------------------------------------------------- made-up songs
const storageBundle = await build({ entryPoints: [join(root, "src", "storage.ts")], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
const { songToStored } = (await import(`data:text/javascript;base64,${Buffer.from(storageBundle.outputFiles[0].text).toString("base64")}`)) as {
  songToStored(song: Omit<Song, "ref">): ChordProStoredSong;
};

const makeSong = (id: number, title: string, artist: string, lyric: string): Omit<Song, "ref"> => ({
  id,
  title,
  artist,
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
const TWIN_LYRIC = "Two pines lean over the creek";
const SONGS = [
  makeSong(12, "Gravel Road", "Pine Hollow", "Gravel crunching under the wheels"),
  makeSong(801, "Tin Roof Shuffle", "Pine Hollow", "Rain taps out a beat on the tin"),
  makeSong(802, "Molly's Lantern", "O'Leary Band", "Molly hangs her lantern by the door"),
  makeSong(803, "Copper Kettle", "Pine Hollow", "Copper kettle singing on the stove"),
  makeSong(804, "Lantern Bay", "Harbor Folk", "Boats come home to lantern bay"),
  makeSong(805, "Slow Tide", "Harbor Folk", "The slow tide pulls the sand away"),
  makeSong(806, "Twin Pines", "Maple Trio", TWIN_LYRIC),
  makeSong(807, "Twin Pines", "Maple Trio", TWIN_LYRIC),
];
const TITLES = new Map(SONGS.map((song) => [song.id, song.title]));
const SETLIST = { id: 801, name: "Porch Set", songIds: [801, 802] };
const BUILT_IN = { 3: "Say It Ain't So", 4: "The Middle", 10: "Chain Breaker", 11: "East to West" } as Record<number, string>;

// ---------------------------------------------------------------------------------------------- the page
const PAGE_HOOKS = `
  window.__consoleErrors = [];
  { const real = console.error; console.error = (...parts) => { __consoleErrors.push(parts.map(String).join(" ")); real.apply(console, parts); }; }
  {
    const log = (entry) => { try { const all = JSON.parse(sessionStorage.getItem("__sent") || "[]"); all.push(entry); sessionStorage.setItem("__sent", JSON.stringify(all)); } catch {} };
    const realFetch = window.fetch;
    window.fetch = function (input, init) {
      const url = String(input && input.url ? input.url : input);
      if (/^https?:/.test(url) && new URL(url).origin !== location.origin) return Promise.resolve(new Response("{}", { status: 503 }));
      const body = typeof init?.body === "string" ? init.body : "";
      return realFetch.apply(this, arguments).then((reply) => { log({ url: new URL(url, location.href).pathname, body, status: reply.status }); return reply; });
    };
    const realSend = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) { log({ url: "socket", body: typeof data === "string" ? data : "", status: 0 }); return realSend.call(this, data); };
  }
`;

let apiBase = "";
const site = await openSite(root, "check-song-text-size", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
const app = await appPage(site);
await site.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_HOOKS });
const atWidth = async (width: number) => {
  await site.send("Emulation.setDeviceMetricsOverride", { width, height: HEIGHT, deviceScaleFactor: 2, mobile: true });
  await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
};
await atWidth(WIDTH);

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
const larger = (times = 1) => taps("Larger text", times);
const smaller = (times = 1) => taps("Smaller text", times);
async function taps(label: string, times: number) {
  for (let i = 0; i < times; i += 1) await tap(HEADER, label);
}
const sheetFont = () => ev<string>(`(() => { const sheet = document.querySelector("article.sheet"); return sheet ? getComputedStyle(sheet).fontSize : "no sheet"; })()`);
const stored = (key: string) => ev<string | null>(`localStorage.getItem(${js(key)})`);
const sizesStored = async (): Promise<Record<string, Record<string, unknown>>> => JSON.parse((await stored(KEY)) ?? "{}");

async function go(hash: string, ready: string, what: string) {
  await ev(`location.hash = ${js(hash)}`);
  await until(`location.hash === ${js(hash)} && (${ready})`, what);
  await settle(250);
}
async function openSong(id: number) {
  const title = TITLES.get(id) ?? BUILT_IN[id];
  await go(`#/song/${id}`, `!!document.querySelector("article.sheet") && document.querySelector(".sheet .sheet-name")?.textContent === ${js(title)}`, `song ${id} (${title})`);
}
async function fontOf(id: number) {
  await openSong(id);
  return sheetFont();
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
async function seedSongs() {
  await ev(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    const songs = ${js(SONGS.map(songToStored))};
    const ids = new Set(songs.map((song) => song.id));
    lib.songs = [...(lib.songs || []).filter((song) => !ids.has(song.id)), ...songs];
    lib.setlists = [...(lib.setlists || []).filter((set) => set.id !== ${SETLIST.id}), ${js(SETLIST)}];
    lib.lastSongId = Math.max(lib.lastSongId || 0, ...ids);
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    return true;
  })()`);
}
/**
 * A signed-out phone with the made-up songs, the base at `base` and the size key as `sizes` (raw text) before the app
 * reads it. `base: null` stores no base at all, as on a player's phone that never opened Settings.
 */
async function freshPhone({ base = "1", sizes }: { base?: string | null; sizes?: string } = {}) {
  const setBase = base === null ? `localStorage.removeItem(${js(BASE)});` : `localStorage.setItem(${js(BASE)}, ${js(base)});`;
  await reload("#/songs");
  await ev(`localStorage.clear(); sessionStorage.clear(); ${setBase} 0`);
  await reload("#/songs");
  await seedSongs();
  await ev(`${setBase} ${sizes === undefined ? "" : `localStorage.setItem(${js(KEY)}, ${js(sizes)});`} 0`);
  await reload("#/songs");
}
/** The same phone, signed in as it is, with the made-up songs and the size key set to `sizes` before a reload. */
async function setUp(sizes: string | null, hash = "#/songs") {
  await seedSongs();
  await ev(`localStorage.setItem(${js(BASE)}, "1"); ${sizes === null ? `localStorage.removeItem(${js(KEY)})` : `localStorage.setItem(${js(KEY)}, ${js(sizes)})`}; 0`);
  await reload(hash);
}

type Player = Awaited<ReturnType<typeof passwordPlayer>>;
const accountStep = (step: string, ms = 10000) => until(`document.querySelector(".account-sheet")?.dataset.step === ${js(step)}`, `the account sheet's ${step} screen`, ms);
async function closeAccountSheet() {
  await ev(`document.querySelector(".account-sheet .account-close")?.click()`);
  await until(`!document.querySelector(".account-sheet")`, "the account sheet to close");
  await app.closeMenu();
}
async function signIn(who: Player) {
  await go("#/songs", `!!document.querySelector(".shell-header [aria-label=Settings]")`, "My Songs");
  await app.openMenu();
  await app.pick("Sign in");
  await accountStep("start");
  await app.click("Sign in with a password");
  await accountStep("password");
  await app.type("Your @name", who.handle);
  await app.type("Password", PASSWORD);
  await app.click("Sign in");
  await accountStep("account", 40000);
  await closeAccountSheet();
  await until(`localStorage.getItem("leadSheetsSignedIn") === ${js(who.userId)}`, `${who.name} signed in on this phone`);
}
async function signOut() {
  await go("#/songs", `!!document.querySelector(".shell-header [aria-label=Settings]")`, "My Songs");
  await app.openMenu();
  await app.pick("Account");
  await accountStep("account");
  await app.click("Sign out");
  await accountStep("start");
  await closeAccountSheet();
  await until(`localStorage.getItem("leadSheetsSignedIn") === null`, "the phone signed out");
}
const sent = () => ev<{ url: string; body: string; status: number }[]>(`JSON.parse(sessionStorage.getItem("__sent") || "[]")`);
const settingsLine = () =>
  ev<string>(`(() => { const field = [...document.querySelectorAll(".settings .settings-field")].find((el) => el.querySelector("h3")?.textContent.trim() === "Text size"); return [...(field?.querySelectorAll("p") ?? [])].filter((p) => !p.matches("[aria-label='Text size sample']")).map((p) => p.textContent.trim()).join(" | "); })()`);
const hasClear = () => ev<boolean>(`!!(${button(SETTINGS, "Clear song sizes")})`);
async function openSettings() {
  await go("#/settings", `!!document.querySelector(".settings [role=group][aria-label='Text size']")`, "Settings");
}

let ana: Player | null = null;
let bo: Player | null = null;
let privacyText = "";

try {
  // -------------------------------------------------------------------------------------------- S1
  await check("S1 remembered", async () => {
    await freshPhone();
    await openSong(801);
    expect((await sheetFont()) === PX[1], `song A opened at ${await sheetFont()}, not the base 16px`);
    await larger(2);
    expect((await sheetFont()) === PX[3], `song A two steps up is ${await sheetFont()}`);
    await openSong(802);
    const opened = await sheetFont();
    const at = PX.indexOf(opened);
    expect(at > 0, `song B opened at ${opened}`);
    await smaller(1);
    const left = await sheetFont();
    expect(left === PX[at - 1], `song B one step down from ${opened} is ${left}`);
    expect((await fontOf(801)) === PX[3], `song A came back at ${await sheetFont()}, not 20.8px`);
    expect((await fontOf(802)) === left, `song B came back at ${await sheetFont()}, not ${left}`);
    await until(`!!navigator.serviceWorker?.controller`, "the service worker to control the page", 20000);
    await site.send("Network.enable");
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      expect((await ev<string>(`fetch("/api/me").then(() => "online", () => "offline")`)) === "offline", "the network is not off");
      await reload("#/song/801");
      expect((await fontOf(801)) === PX[3], `offline after a reload song A is ${await sheetFont()}, not 20.8px`);
      expect((await fontOf(802)) === left, `offline after a reload song B is ${await sheetFont()}, not ${left}`);
    } finally {
      await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    }
  });

  // -------------------------------------------------------------------------------------------- S2
  await check("S2 upgrade (guard)", async () => {
    await freshPhone({ base: "3" });
    for (const id of [801, 802, 10]) expect((await fontOf(id)) === PX[3], `with the stored base 3 and no song sized, song ${id} opened at ${await sheetFont()}`);
  });

  // -------------------------------------------------------------------------------------------- S3
  await check("S3 not an edit (guard)", async () => {
    await freshPhone();
    await openSong(801);
    const snapshot = () =>
      ev<string>(`JSON.stringify([
        Object.entries(localStorage).filter(([key]) => key.startsWith("leadSheetsSongDraft")).sort(),
        localStorage.getItem("leadSheetsLibraryV2"),
        ["leadSheetsScrollVersions", "leadSheetsSongData", "leadSheetsScrollPercent", "leadSheetsNotation"].map((key) => localStorage.getItem(key + ".801")),
      ])`);
    const before = await snapshot();
    const fonts: string[] = [];
    for (const label of ["Larger text", "Larger text", "Smaller text", "Larger text"]) {
      await tap(HEADER, label);
      fonts.push(await sheetFont());
      expect((await snapshot()) === before, `after ${label} a song draft, the song's record or its per-song values changed`);
      const shown = await ev<string[]>(`[...document.querySelectorAll("button")].filter((b) => b.getClientRects().length > 0).map((b) => b.textContent.trim()).filter((t) => /^(Save|Revert|Save as…)$/.test(t))`);
      expect(shown.length === 0, `after ${label} the page shows ${shown.join(", ")}`);
    }
    expect(js(fonts) === js([PX[2], PX[3], PX[2], PX[3]]), `the four changes showed ${js(fonts)}`);
  });

  // -------------------------------------------------------------------------------------------- S5
  await check("S5 two items, same chart", async () => {
    await freshPhone();
    const text = await ev<string[]>(`(() => { const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2")); return [806, 807].map((id) => lib.songs.find((song) => song.id === id).chordpro); })()`);
    expect(text[0] === text[1], "the two songs are not stored with the same text");
    await openSong(806);
    await larger(3);
    expect((await sheetFont()) === PX[4], `the first copy is ${await sheetFont()} after three steps up`);
    await openSong(807);
    expect((await sheetFont()) === PX[1], `the second copy opened at ${await sheetFont()}, not the base 16px`);
    await smaller(1);
    expect((await sheetFont()) === PX[0], `the second copy is ${await sheetFont()} after one step down`);
    expect((await fontOf(806)) === PX[4], `the first copy came back at ${await sheetFont()}, not 24px`);
    expect((await fontOf(807)) === PX[0], `the second copy came back at ${await sheetFont()}, not 13.6px`);
  });

  // -------------------------------------------------------------------------------------------- S8
  await check("S8 unreadable values", async () => {
    for (const bad of ["garbage", "[1,2]", '{"":{"12":9}}', '{"":{"12":"2"}}', '{"":{"12":1.5}}']) {
      await freshPhone({ sizes: bad });
      expect((await fontOf(12)) === PX[1], `with ${bad} stored, song 12 opened at ${await sheetFont()}`);
      expect((await fontOf(801)) === PX[1], `with ${bad} stored, song 801 opened at ${await sheetFont()}`);
      await openSong(12);
      await larger(1);
      expect((await sheetFont()) === PX[2], `with ${bad} stored, A+ on song 12 shows ${await sheetFont()}`);
      const now = await stored(KEY);
      expect(now === js({ "": { 12: 2 } }), `with ${bad} stored, the next A+ stored ${now}`);
      const errors = [...(await ev<string[]>("window.__errors")), ...(await ev<string[]>("window.__consoleErrors"))];
      expect(errors.length === 0, `with ${bad} stored the page logged ${errors.join("; ")}`);
    }
  });

  // -------------------------------------------------------------------------------------------- S9
  await check("S9 write refused", async () => {
    await freshPhone();
    const refuse = (keys: string[]) =>
      ev(`(() => {
        window.__refuse = ${js(keys)};
        if (!window.__realSetItem) {
          window.__realSetItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            if (window.__refuse.includes(String(key))) throw new DOMException("full", "QuotaExceededError");
            return window.__realSetItem.call(this, key, value);
          };
        }
        return true;
      })()`);
    await openSong(801);
    await refuse([KEY]);
    await larger(1);
    expect((await sheetFont()) === PX[2], `with the write refused A+ shows ${await sheetFont()}`);
    expect((await ev<string[]>("window.__errors")).length === 0, `the refused write threw: ${(await ev<string[]>("window.__errors")).join("; ")}`);
    expect((await ev<string>(`[...document.querySelectorAll("[role=alert]")].filter((el) => el.getClientRects().length > 0).map((el) => el.textContent.trim()).join(" | ")`)) === "", "the song shows an error");
    expect((await stored(KEY)) === null && (await stored(BASE)) === "1", `the refused size went to storage anyway (${await stored(KEY)}, base ${await stored(BASE)})`);
    expect((await fontOf(802)) !== "no sheet" && (await fontOf(801)) === PX[2], `song 801 came back at ${await sheetFont()} in the same visit`);
    await reload("#/songs");
    expect((await fontOf(801)) === PX[1], `after a reload song 801 opened at ${await sheetFont()}, though nothing was kept`);
  });
  // -------------------------------------------------------------------------------------------- S16
  // Self-check fix pass 1 (judge at b444d0d, P2): "for this visit" must outlast any other storage write in the visit.
  await check("S16 write refused, kept through other writes", async () => {
    await freshPhone();
    await openSong(802);
    await larger(1);
    expect((await sizesStored())[""]?.["802"] === 2, `song 802 at 18.4px was not stored (${await stored(KEY)})`);
    await ev(`(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (String(key) === ${js(KEY)}) throw new DOMException("full", "QuotaExceededError");
        return real.call(this, key, value);
      };
      return true;
    })()`);
    await openSong(801);
    expect((await sheetFont()) === PX[1], `with song 802 sized, song 801 opened at ${await sheetFont()}, not the base 16px`);
    await larger(2);
    expect((await sheetFont()) === PX[3], `with the write refused, song 801 two steps up from 16px shows ${await sheetFont()}`);
    const deleteSong = async (id: number) => {
      await openSong(id);
      await ev(`document.querySelector('.shell-header [aria-label="More"]').click()`);
      await until(`!!document.querySelector("[role=menu]")`, "the More menu");
      await tap(`document.querySelector("[role=menu]")`, "Delete");
      await until(`!!document.querySelector("[role=alertdialog]")`, "the Delete question");
      await tap(`document.querySelector("[role=alertdialog]")`, "Delete");
      await until(`location.hash === "#/songs" && !document.querySelector("[role=alertdialog]")`, `My Songs after deleting ${id}`);
    };
    await deleteSong(803);
    expect((await fontOf(801)) === PX[3], `after deleting another song in the same visit, song 801 shows ${await sheetFont()}, not its refused 20.8px`);
    await openSettings();
    await tap(SETTINGS, "Clear song sizes", true);
    expect((await fontOf(801)) === PX[1] && (await fontOf(802)) === PX[1], `after a refused Clear song sizes song 801 or 802 opened at ${await sheetFont()}, not 16px`);
    await deleteSong(804);
    expect((await fontOf(802)) === PX[1], `after a refused Clear and another delete, song 802 came back at ${await sheetFont()}, not 16px`);
    expect((await fontOf(801)) === PX[1], `after a refused Clear and another delete, song 801 came back at ${await sheetFont()}, not 16px`);
    expect((await ev<string[]>("window.__errors")).length === 0, `the refused writes threw: ${(await ev<string[]>("window.__errors")).join("; ")}`);
    await reload("#/songs");
    expect((await fontOf(802)) === PX[2], `after a reload song 802 opened at ${await sheetFont()}, not its stored 18.4px`);
    expect((await fontOf(801)) === PX[1], `after a reload song 801 opened at ${await sheetFont()}, not the base 16px, though nothing of it was kept`);
  });
  await check("S17 a deleted song's refused size is never saved later", async () => {
    await freshPhone();
    await ev(`(() => {
      window.__refuseSizes = true;
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.__refuseSizes && String(key) === ${js(KEY)}) throw new DOMException("full", "QuotaExceededError");
        return real.call(this, key, value);
      };
      return true;
    })()`);
    await openSong(803);
    await larger(1);
    await ev(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await until(`!!document.querySelector("[role=menu]")`, "the More menu");
    await tap(`document.querySelector("[role=menu]")`, "Delete");
    await until(`!!document.querySelector("[role=alertdialog]")`, "the Delete question");
    await tap(`document.querySelector("[role=alertdialog]")`, "Delete");
    await until(`location.hash === "#/songs" && !document.querySelector("[role=alertdialog]")`, "My Songs after deleting 803");
    await ev(`window.__refuseSizes = false`);
    await openSong(805);
    await larger(1);
    const own = (await sizesStored())[""] ?? {};
    expect(own["805"] === 2, `once the browser takes writes again, song 805's A+ was not stored (${await stored(KEY)})`);
    expect(!("803" in own), `the deleted song 803's refused size was saved with the next write (${await stored(KEY)})`);
  });
  await check("S9 write refused, Settings words (guard)", async () => {
    await freshPhone();
    await ev(`(() => {
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if ([${js(KEY)}, ${js(BASE)}].includes(String(key))) throw new DOMException("full", "QuotaExceededError");
        return real.call(this, key, value);
      };
      return true;
    })()`);
    await openSettings();
    await tap(SETTINGS, "Larger text", true);
    const shown = await ev<string>(`document.querySelector(".settings .settings-error")?.textContent.trim() ?? ""`);
    expect(shown === NOT_SAVED, `with the base write refused Settings says ${js(shown)}`);
    expect((await ev<string[]>("window.__errors")).length === 0, "the refused base write threw");
  });

  // -------------------------------------------------------------------------------------------- S14
  // Rule changed by cook song-text-size-persist (DataMuse A30): a song with no size of its own opens at the Settings base,
  // never at an average of the sized songs, so sizing one song does not move another. Same songs and taps as before.
  await check("S14 no average", async () => {
    const m = needModel();
    expect(m.songTextIndex({ a: 4, b: 2 }, "c", 1, SCALES) === 1, `the model gives ${m.songTextIndex({ a: 4, b: 2 }, "c", 1, SCALES)} for an unsized song beside 24px and 18.4px, not the base`);
    expect(m.songTextIndex({ a: 4 }, "c", 1, SCALES) === 1, "the model does not give the base for an unsized song beside one at 24px");
    expect(m.songTextIndex({ a: 1, b: 2 }, "b", 0, SCALES) === 2, "the model does not give a sized song its own step");
    await freshPhone();
    await openSong(801);
    await larger(3);
    await openSong(802);
    expect((await sheetFont()) === PX[1], `song B opened at ${await sheetFont()} after A went to 24px, not the base 16px`);
    await larger(1);
    expect((await sheetFont()) === PX[2], `song B is ${await sheetFont()}, not 18.4px`);
    expect((await fontOf(803)) === PX[1], `with A at 24px and B at 18.4px a new song opened at ${await sheetFont()}, not the base 16px`);
    await freshPhone();
    await openSong(801);
    await larger(3);
    expect((await fontOf(803)) === PX[1], `with only A at 24px a new song opened at ${await sheetFont()}, not the base 16px`);
    await freshPhone();
    await openSong(801);
    await larger(1);
    await smaller(1);
    await openSong(802);
    await larger(1);
    expect(JSON.parse((await stored(KEY)) ?? "{}")[""]?.["801"] === 1, `song A is not stored as sized at 16px (${await stored(KEY)})`);
    expect((await fontOf(803)) === PX[1], `with A at 16px and B at 18.4px a new song opened at ${await sheetFont()}, not the base 16px`);
  });

  // -------------------------------------------------------------------------------------------- S15
  await check("S15 one value, every control", async () => {
    await freshPhone();
    await openSong(801);
    await larger(2);
    await openSong(802);
    expect((await sheetFont()) === PX[1], `song 802 opened at ${await sheetFont()}, not the base 16px`);
    await smaller(1);
    expect((await sheetFont()) === PX[0], `song 802 is ${await sheetFont()}`);
    await go("#/live/801/0", `document.querySelector(".sheet .sheet-name")?.textContent === ${js(TITLES.get(801))}`, "the setlist's Live view");
    expect((await sheetFont()) === PX[3], `on #/live song 801 opened at ${await sheetFont()}, not 20.8px`);
    await larger(1);
    expect((await sheetFont()) === PX[4], `A+ on #/live shows ${await sheetFont()}`);
    await go("#/live/801/1", `document.querySelector(".sheet .sheet-name")?.textContent === ${js(TITLES.get(802))}`, "the next song in Live");
    expect((await sheetFont()) === PX[0], `the next song in Live opened at ${await sheetFont()}, not 13.6px`);
    expect((await fontOf(801)) === PX[4], `the change made on #/live shows ${await sheetFont()} on the song page`);
    expect((await fontOf(802)) === PX[0], `song 802 is ${await sheetFont()} on its page`);
  });

  // -------------------------------------------------------------------------------------------- P1 to P4 (cook song-text-size-persist, DataMuse A30)
  // A size a player taps belongs to the open song only. Nothing is seeded under the size key: the taps write it, and every
  // size is read again after a real reload. P1 and P2 start with no stored base, as on a phone that never opened Settings.
  await check("P1 kept after a reload (A30)", async () => {
    await freshPhone({ base: null });
    await openSong(801);
    const opened = await sheetFont();
    expect(opened === PX[2], `with no stored base song A opened at ${opened}, not the default 18.4px`);
    expect((await stored(KEY)) === null, `a size was stored before any tap (${await stored(KEY)})`);
    await larger(2);
    expect((await sheetFont()) === PX[4], `song A two steps up is ${await sheetFont()}`);
    expect((await sizesStored())[""]?.["801"] === 4, `the two taps stored ${await stored(KEY)}, not song A at step 4`);
    await reload("#/song/801");
    expect((await fontOf(801)) === PX[4], `after a reload song A opened at ${await sheetFont()}, not the 24px it was given`);
    await go("#/songs", `!!document.querySelector('input[aria-label="Search songs"]')`, "My Songs");
    expect((await fontOf(801)) === PX[4], `after a reload and back to My Songs, song A opened at ${await sheetFont()}`);
  });

  await check("P2 one song's size is not every song's (A30)", async () => {
    for (const width of [360, 390]) {
      await atWidth(width);
      await freshPhone({ base: null });
      await openSong(801);
      await larger(2);
      expect((await sheetFont()) === PX[4], `at ${width} px song A two steps up is ${await sheetFont()}`);
      const b = await fontOf(802);
      expect(b === PX[2], `at ${width} px song B, with no size of its own, opened at ${b} after song A went to 24px, not the base 18.4px`);
      expect(!("802" in ((await sizesStored())[""] ?? {})), `at ${width} px opening song B stored a size for it (${await stored(KEY)})`);
      await reload("#/song/802");
      expect((await fontOf(802)) === PX[2], `at ${width} px after a reload song B opened at ${await sheetFont()}, not the base 18.4px`);
      expect((await fontOf(801)) === PX[4], `at ${width} px after a reload song A opened at ${await sheetFont()}, not 24px`);
    }
    await atWidth(WIDTH);
  });

  await check("P3 two sized songs keep their own", async () => {
    await freshPhone();
    await openSong(801);
    await larger(2);
    await openSong(802);
    expect((await sheetFont()) === PX[1], `song B opened at ${await sheetFont()} after song A was sized, not the base 16px`);
    await smaller(1);
    expect((await sheetFont()) === PX[0], `song B one step down is ${await sheetFont()}`);
    await reload("#/song/801");
    expect((await fontOf(801)) === PX[3], `after a reload song A opened at ${await sheetFont()}, not 20.8px`);
    await reload("#/song/802");
    expect((await fontOf(802)) === PX[0], `after a reload song B opened at ${await sheetFont()}, not 13.6px`);
    await openSong(801);
    await larger(2);
    expect((await sheetFont()) === PX[5], `song A two more steps up is ${await sheetFont()}`);
    expect((await fontOf(802)) === PX[0], `after song A changed again song B opened at ${await sheetFont()}, not its own 13.6px`);
    await reload("#/song/802");
    expect((await fontOf(802)) === PX[0], `after a reload song B opened at ${await sheetFont()}, not 13.6px`);
    expect((await fontOf(801)) === PX[5], `after a reload song A opened at ${await sheetFont()}, not 27.2px`);
    expect((await stored(KEY)) === js({ "": { 801: 5, 802: 0 } }), `the size key holds ${await stored(KEY)}`);
  });

  await check("P4 the Settings base moves only songs with no size", async () => {
    await freshPhone();
    await openSong(801);
    await larger(3);
    expect((await sheetFont()) === PX[4], `song A three steps up is ${await sheetFont()}`);
    await openSettings();
    await tap(SETTINGS, "Larger text", true);
    expect((await stored(BASE)) === "2", `Settings A+ stored the base ${await stored(BASE)}`);
    expect((await fontOf(802)) === PX[2], `with the base at 18.4px song B, with no size of its own, opened at ${await sheetFont()}`);
    expect((await fontOf(801)) === PX[4], `after the base changed song A opened at ${await sheetFont()}, not its own 24px`);
    await reload("#/songs");
    expect((await fontOf(802)) === PX[2], `after a reload song B opened at ${await sheetFont()}, not the base 18.4px`);
    expect((await fontOf(801)) === PX[4], `after a reload song A opened at ${await sheetFont()}, not its own 24px`);
  });

  // -------------------------------------------------------------------------------------------- S4
  ana = await passwordPlayer(base, origin, "Ana Reed", "anareed");
  bo = await passwordPlayer(base, origin, "Bo Lane", "bolane");
  await check("S4 accounts", async () => {
    if (!ana || !bo) throw new Error("the two accounts were not made");
    await freshPhone();
    await openSong(11);
    await larger(2);
    expect((await sheetFont()) === PX[3], `signed out, song 11 is ${await sheetFont()}`);
    await signIn(ana);
    await openSong(10);
    expect((await sheetFont()) === PX[1], `Ana's song 10 opened at ${await sheetFont()}, not the base 16px`);
    await larger(3);
    const anas = await sheetFont();
    expect(anas === PX[4], `Ana sized song 10 to ${anas}, not 24px`);
    await signOut();
    expect((await fontOf(10)) !== PX[4], `signed out, song 10 opened at Ana's ${PX[4]}`);
    await signIn(bo);
    expect((await fontOf(10)) !== PX[4], `Bo opened song 10 at Ana's ${PX[4]}`);
    expect((await fontOf(11)) === PX[3], `Bo, with no sizes yet, opened song 11 at ${await sheetFont()}, not the signed-out 20.8px`);
    await signOut();
    await signIn(ana);
    expect((await fontOf(10)) === PX[4], `Ana signed in again opened song 10 at ${await sheetFont()}, not 24px`);
    const all = await sizesStored();
    expect(all[""]?.["10"] === undefined && all[""]?.["11"] === 3, `the signed-out sizes are ${js(all[""])}`);
    expect(all[ana.userId]?.["10"] === 4, `Ana's sizes are ${js(all[ana.userId])}`);
  });

  // -------------------------------------------------------------------------------------------- P5 (signed out, then two accounts)
  await check("P5 signed out: kept, not global, never another account's", async () => {
    if (!ana || !bo) throw new Error("the two accounts were not made");
    if ((await stored("leadSheetsSignedIn")) !== null) await signOut();
    await freshPhone();
    await openSong(10);
    await larger(2);
    expect((await sheetFont()) === PX[3], `signed out, song 10 two steps up is ${await sheetFont()}`);
    expect((await fontOf(11)) === PX[1], `signed out, song 11 opened at ${await sheetFont()} after song 10 was sized, not the base 16px`);
    await reload("#/song/10");
    expect((await fontOf(10)) === PX[3], `signed out, after a reload song 10 opened at ${await sheetFont()}, not 20.8px`);
    await reload("#/song/11");
    expect((await fontOf(11)) === PX[1], `signed out, after a reload song 11 opened at ${await sheetFont()}, not the base 16px`);
    const before = await stored(KEY);
    expect(before === js({ "": { 10: 3 } }), `signed out, the size key holds ${before}`);
    await signIn(ana);
    expect((await stored(KEY)) === before, `signing in changed the size key from ${before} to ${await stored(KEY)}`);
    await openSong(3);
    await larger(1);
    expect((await sheetFont()) === PX[2], `Ana's song 3 one step up is ${await sheetFont()}`);
    expect((await fontOf(11)) === PX[1], `after Ana sized song 3 her song 11 opened at ${await sheetFont()}, not the base 16px`);
    const all = await sizesStored();
    expect(js(all[""]) === js({ 10: 3 }), `after Ana sized song 3 the signed-out sizes are ${js(all[""])}`);
    await signOut();
    expect((await fontOf(3)) === PX[1], `signed out, song 3 opened at ${await sheetFont()}, Ana's size, not the base 16px`);
    expect((await fontOf(10)) === PX[3], `signed out again, song 10 opened at ${await sheetFont()}, not 20.8px`);
    await signIn(bo);
    expect((await fontOf(3)) === PX[1], `Bo opened song 3 at ${await sheetFont()}, not the base 16px (Ana's is 18.4px)`);
    expect(!(bo.userId in (await sizesStored())), `signing in as Bo stored sizes for Bo (${await stored(KEY)})`);
    await signOut();
  });

  // -------------------------------------------------------------------------------------------- S6 (Ana signed in)
  await check("S6 delete and ids", async () => {
    if (!ana) throw new Error("Ana was not made");
    if ((await stored("leadSheetsSignedIn")) !== ana.userId) await signIn(ana);
    await setUp(js({ "someone-else": { 803: 2, 804: 0 } }));
    await openSong(803);
    await larger(4);
    await openSong(804);
    expect((await sheetFont()) === PX[1], `song Y opened at ${await sheetFont()} after X went to 27.2px, not the base 16px (someone else's 13.6px is not Ana's)`);
    await larger(1);
    expect((await sheetFont()) === PX[2], `song Y is ${await sheetFont()}`);
    expect((await fontOf(805)) === PX[1], `with X at 27.2px and Y at 18.4px song Z opened at ${await sheetFont()}, not the base 16px`);
    await openSong(803);
    await ev(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await until(`!!document.querySelector("[role=menu]")`, "the More menu");
    await tap(`document.querySelector("[role=menu]")`, "Delete");
    await until(`!!document.querySelector("[role=alertdialog]")`, "the Delete question");
    await tap(`document.querySelector("[role=alertdialog]")`, "Delete");
    await until(`location.hash === "#/songs" && !document.querySelector("[role=alertdialog]")`, "My Songs after the delete");
    const all = await sizesStored();
    const left = Object.entries(all).filter(([, sizes]) => sizes && typeof sizes === "object" && "803" in sizes).map(([who]) => who || "signed out");
    expect(left.length === 0, `after the delete song X still has a size for ${left.join(", ")}`);
    expect((await fontOf(805)) === PX[1], `after the delete song Z opened at ${await sheetFont()}, not the base 16px`);
    expect((await fontOf(804)) === PX[2], `after the delete song Y opened at ${await sheetFont()}, not its own 18.4px`);
    await go("#/songs", `[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ Add a song")`, "+ Add a song");
    await tap("document", "+ Add a song");
    const editor = `document.querySelector(".song-editor[role=dialog]")`;
    await until(`!!${editor}`, "the song editor");
    for (const [label, value] of [["Title", "Porch Light Rag"], ["Artist", "Pine Hollow"], ["Chart", ["Verse", "G       C", "Porch light burning, supper on the stove"].join("\n")]]) {
      const set = await ev<boolean>(`(() => {
        const el = [...${editor}.querySelectorAll("label")].find((l) => l.textContent.trim() === ${js(label)})?.control;
        if (!el) return false;
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${js(value)});
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      })()`);
      expect(set, `no ${label} field in the editor`);
      await settle(150);
    }
    await tap(editor, "Save", true);
    await until(`/^#\\/song\\/\\d+$/.test(location.hash) && !document.querySelector(".song-editor") && !!document.querySelector("article.sheet")`, "the new song's page");
    await settle(300);
    const made = Number((await ev<string>("location.hash")).split("/").pop());
    expect(made !== 803 && Number.isInteger(made), `the new song got id ${made}`);
    expect((await sheetFont()) === PX[1], `the new song ${made} opened at ${await sheetFont()}, not the base 16px`);
    await ev(`(() => { const all = JSON.parse(localStorage.getItem(${js(KEY)})); all[${js(ana.userId)}]["7777"] = 5; localStorage.setItem(${js(KEY)}, JSON.stringify(all)); return true; })()`);
    await reload("#/songs");
    expect((await fontOf(804)) === PX[2], `with a size stored for an id that has no song, song Y opened at ${await sheetFont()}`);
    expect((await fontOf(805)) === PX[1], `with a size stored for an id that has no song, song Z opened at ${await sheetFont()}, not the base 16px`);
  });

  // -------------------------------------------------------------------------------------------- S7 (Ana signed in)
  await check("S7 Clear song sizes", async () => {
    if (!ana) throw new Error("Ana was not made");
    if ((await stored("leadSheetsSignedIn")) !== ana.userId) await signIn(ana);
    await setUp("{}");
    await openSettings();
    expect((await settingsLine()) === NONE_SIZED, `with no song sized Settings says ${js(await settingsLine())}`);
    expect(!(await hasClear()), "with no song sized Settings shows Clear song sizes");
    await openSong(801);
    await larger(1);
    await openSettings();
    expect((await settingsLine()) === `1 song has its own size. ${NEAR}`, `with one song sized Settings says ${js(await settingsLine())}`);
    await openSong(802);
    expect((await sheetFont()) === PX[1], `song 802 opened at ${await sheetFont()}, not the base 16px`);
    await larger(2);
    expect((await sheetFont()) === PX[3], `song 802 is ${await sheetFont()}`);
    await openSettings();
    expect((await settingsLine()) === `2 songs have their own size. ${NEAR}`, `with two songs sized Settings says ${js(await settingsLine())}`);
    for (const width of [360, 390]) {
      await atWidth(width);
      const fit = await ev<{ page: number; line: number; clear: { top: number; bottom: number; left: number; right: number } | null }>(`(() => {
        const field = [...document.querySelectorAll(".settings .settings-field")].find((el) => el.querySelector("h3")?.textContent.trim() === "Text size");
        const line = [...field.querySelectorAll("p")].find((p) => p.textContent.includes("own size"));
        const clear = ${button(SETTINGS, "Clear song sizes")};
        return { page: document.documentElement.scrollWidth, line: line ? line.getBoundingClientRect().right : 1e9, clear: clear ? clear.getBoundingClientRect().toJSON() : null };
      })()`);
      expect(fit.page <= width && fit.line <= width, `at ${width} px the Settings line reaches ${Math.round(fit.line)} px and the page is ${fit.page} px wide`);
      expect(!!fit.clear && fit.clear.bottom - fit.clear.top >= 44 && fit.clear.left >= 0 && fit.clear.right <= width, `at ${width} px Clear song sizes is ${js(fit.clear)}`);
    }
    await atWidth(WIDTH);
    await tap(SETTINGS, "Clear song sizes", true);
    expect((await settingsLine()) === NONE_SIZED, `after Clear song sizes Settings says ${js(await settingsLine())}`);
    expect(!(await hasClear()), "after Clear song sizes the button is still there");
    expect((await fontOf(801)) === PX[1], `after Clear song sizes song 801 opened at ${await sheetFont()}`);
    expect((await fontOf(802)) === PX[1], `after Clear song sizes song 802 opened at ${await sheetFont()}`);
  });

  // -------------------------------------------------------------------------------------------- S12 (Ana signed in)
  await check("S12 gig plan preview", async () => {
    if (!ana) throw new Error("Ana was not made");
    if ((await stored("leadSheetsSignedIn")) !== ana.userId) await signIn(ana);
    const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
    const bandId = (await terry.call("/api/bands/create", { name: "The Low Tides" })).body.bandId as string;
    const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
    const shared = await terry.call("/api/bands/library/share-song", { bandId, song: { chordpro: songToStored(makeSong(0, "Ferry Lights", "Terry Bass", "Ferry lights across the water")).chordpro }, choice: "public", localId: null }, NEW_SHAPE);
    expect(shared.status === 200, `Terry's share answered ${shared.status}`);
    const songId = shared.body.songId as string;
    const joined = await ev<number>(`fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json", "x-song-shape": "chordpro" }, body: ${js(js({ code }))} }).then((r) => r.status)`);
    expect(joined === 200, `Ana joining the band answered ${joined}`);
    await setUp("{}");
    await go(`#/band/${bandId}?s=songs`, `document.querySelectorAll(".band-library-songs li").length === 1`, "the band's Songs on this phone");
    await settle(400);
    await go(`#/band/${bandId}/song/${songId}`, `document.querySelector(".sheet .sheet-name")?.textContent === "Ferry Lights"`, "the band song");
    expect((await sheetFont()) === PX[1], `the band song opened at ${await sheetFont()}`);
    await larger(3);
    expect((await sheetFont()) === PX[4], `the band song is ${await sheetFont()}`);
    await openSong(801);
    expect((await sheetFont()) === PX[1], `song 801 opened at ${await sheetFont()}, not the base 16px`);
    await smaller(1);
    expect((await sheetFont()) === PX[0], `song 801 is ${await sheetFont()}`);
    expect((await stored(BASE)) === "1", `the base is ${await stored(BASE)}`);
    await go("#/songs", `!!document.querySelector('input[aria-label="Search songs"]')`, "the search box");
    await ev(`document.querySelector('input[aria-label="Search songs"]').focus()`);
    await site.send("Input.insertText", { text: "ferry" });
    await until(`[...document.querySelectorAll(".search-group .song-row")].some((row) => row.querySelector(".song-title")?.textContent === "Ferry Lights")`, "Ferry Lights in the search");
    const row = `[...document.querySelectorAll(".search-group .song-row")].find((row) => row.querySelector(".song-title")?.textContent === "Ferry Lights")`;
    const spot = await ev<{ x: number; y: number }>(`(() => { const box = ${row}.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", ...spot, button: "left", clickCount: 1 });
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...spot, button: "left", clickCount: 1 });
    await until(`!!document.querySelector(".search-open article.sheet")`, "the band song's preview");
    const preview = await ev<string>(`getComputedStyle(document.querySelector(".search-open article.sheet")).fontSize`);
    expect(preview === PX[4], `the preview opened the band song at ${preview}, not its 24px (base 16px)`);
  });

  // -------------------------------------------------------------------------------------------- S11 (Ana signed in, then a second phone)
  await check("S11 nothing is sent (guard)", async () => {
    if (!ana) throw new Error("Ana was not made");
    if ((await stored("leadSheetsSignedIn")) !== ana.userId) await signIn(ana);
    await setUp("{}");
    await ev(`sessionStorage.setItem("__sent", "[]")`);
    await openSettings();
    await tap(SETTINGS, "Larger text", true);
    expect((await stored(BASE)) === "2", `Settings A+ stored the base ${await stored(BASE)}`);
    await openSong(3);
    await larger(2);
    expect((await sheetFont()) === PX[4], `song 3 is ${await sheetFont()} after two steps up from the base 18.4px`);
    await openSong(4);
    expect((await sheetFont()) === PX[2], `song 4 opened at ${await sheetFont()}, not the base 18.4px`);
    await larger(3);
    expect((await sheetFont()) === PX[5], `song 4 is ${await sheetFont()} after three steps up`);
    const mark = (await sent()).length;
    await reload("#/songs");
    await until(`JSON.parse(sessionStorage.getItem("__sent") || "[]").slice(${mark}).some((entry) => entry.url === "/api/backup" && entry.status === 200)`, "a backup run", 20000);
    await settle(500);
    const bodies = await sent();
    const backups = bodies.filter((entry) => entry.url === "/api/backup");
    expect(backups.some((entry) => entry.body.includes(BASE)), "no backup body carried the changed base, so the log saw no backup data");
    const carrying = bodies.filter((entry) => entry.body.includes(KEY)).map((entry) => entry.url);
    expect(carrying.length === 0, `request bodies to ${carrying.join(", ")} hold ${KEY}`);
    await site.send("Network.enable");
    await site.send("Network.clearBrowserCookies");
    await ev(`localStorage.clear(); sessionStorage.setItem("__sent", "[]"); indexedDB.deleteDatabase("mls-phone"); localStorage.setItem(${js(BASE)}, "0"); 0`);
    await reload("#/songs");
    expect((await stored("leadSheetsSignedIn")) === null, "the second phone starts signed in");
    await signIn(ana);
    await until(`JSON.parse(sessionStorage.getItem("__sent") || "[]").some((entry) => entry.url === "/api/backup" && entry.status === 200)`, "the second phone's backup run", 20000);
    await settle(800);
    const own = Number(await stored(BASE));
    expect(Number.isInteger(own) && own >= 0 && own <= 5, `the second phone's base is ${await stored(BASE)}`);
    expect((await fontOf(3)) === PX[own], `the second phone opened song 3 at ${await sheetFont()}, not its own base ${PX[own]}`);
    expect((await fontOf(4)) === PX[own], `the second phone opened song 4 at ${await sheetFont()}, not its own base ${PX[own]}`);
  });

  // -------------------------------------------------------------------------------------------- S10 (the page part)
  privacyText = await ev<string>(`fetch("/privacy.html").then((r) => r.text()).then((html) => new DOMParser().parseFromString(html, "text/html").body.textContent.replace(/\\s+/g, " "))`);
} finally {
  await site.close();
  await worker.dispose();
}

await check("S10 privacy line", () => {
  expect(privacyText.includes(PRIVACY_ROW), `the built privacy page does not say ${js(PRIVACY_ROW)}`);
  const run = spawnSync(process.execPath, ["--experimental-strip-types", join("scripts", "check-privacy.ts")], { cwd: root, encoding: "utf8", env: process.env });
  const lines = `${run.stdout}\n${run.stderr}`.split("\n").filter((line) => line.startsWith("FAIL"));
  expect(run.status === 0, `check:privacy exited ${run.status}: ${lines[0] ?? `no FAIL line; last stderr: ${run.stderr.trim().split("\n").at(-1) ?? ""}`}`);
});

// ---------------------------------------------------------------------------------------------- S13
await check("S13 property loop", () => {
  const m = needModel();
  const seed = Number(process.env.SEED ?? Date.now() % 2147483647);
  console.log(`     S13 seed ${seed} (SEED=${seed} runs it again)`);
  let state = seed >>> 0 || 1;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const BAD: unknown[] = [9, 6, -1, 1.5, 0.5, "2", "x", null, true, {}, [], [2], 5.0000001, Number.NaN];
  const isStep = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 5;
  for (let round = 0; round < 500; round += 1) {
    const entry: Record<string, unknown> = {};
    const count = Math.floor(random() * 41);
    for (let i = 0; i < count; i += 1) entry[random() < 0.8 ? String(1 + Math.floor(random() * 60)) : `band-${Math.floor(random() * 4)}/song-${Math.floor(random() * 9)}`] = random() < 0.7 ? Math.floor(random() * 6) : pick(BAD);
    const keys = Object.keys(entry);
    const ref = keys.length && random() < 0.5 ? pick(keys) : String(1 + Math.floor(random() * 60));
    const base = Math.floor(random() * 6);
    const answer = m.songTextIndex(m.validSizes(entry, SCALES.length), ref, base, SCALES);
    const valid = Object.entries(entry).filter(([, value]) => isStep(value)) as [string, number][];
    // Rule changed by cook song-text-size-persist (DataMuse A30): the song's own valid step, else the base. No average.
    const expected = isStep(entry[ref]) ? (entry[ref] as number) : base;
    const input = `seed ${seed} round ${round}: ref ${ref}, base ${base}, entries ${JSON.stringify(entry)}`;
    expect(isStep(answer), `the answer ${answer} is not a whole step 0 to 5 (${input})`);
    expect(answer === expected, `the model gives ${answer}, the reference ${expected} (${input})`);
    if (isStep(entry[ref])) expect(answer === entry[ref], `a valid own entry did not win (${input})`);
    if (valid.length === 0) expect(answer === base, `with no valid entry the answer is not the base (${input})`);
    if (!isStep(entry[ref])) expect(answer === base, `a song with no valid size of its own did not get the base (${input})`);
  }
});

// ---------------------------------------------------------------------------------------------- G1
await check("G1 guard", () => {
  const text = readFileSync(join(root, "src", "App.tsx"), "utf8");
  const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  expect(lines <= APP_LINES_AT_BASE, `src/App.tsx has ${lines} lines, more than the ${APP_LINES_AT_BASE} it had at the base`);
});

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("check:song-text-size passed");
