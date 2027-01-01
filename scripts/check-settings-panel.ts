import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { passwordKey } from "../src/password.ts";
import { startApi } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { contrastRatio, parseColor, type Rgb } from "./contrast.ts";
import { settle } from "./settle.ts";
import { setMetronome } from "./metronome-page.ts";

/**
 * Settings as a panel (plan 5, p5-settings-panel). Cases P1 to P15 and guard G1, one named line each, plus R1, the
 * address parser's property loop.
 *
 * The contract these cases fix:
 * - The one door is the header control named Settings, upper right on every screen. Signed out it shows a drawn icon
 *   and the word Guest; signed in it shows the first initial of the display name and no word.
 * - A tap opens one element whose role is dialog, named Settings, with aria-modal="true", over the screen in use. The
 *   screen under it stays mounted. Close, Escape, a tap on the dimmed part and Back each close it and leave the
 *   address of the screen under it. `#/settings` and `#/settings?from=<tab>` open it over that tab.
 * - Metronome sound and Beat dot are role=switch with aria-checked, named by their row, described by its help line.
 *   Dot sync and Chords are radiogroups of the pill the song's chord view uses.
 * - No stored key or value changes. The table of settings and every stored value below are written here by hand.
 * Every song here is made up for this check.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const SHOTS = process.env.SHOTS;
const SHAPE = { "X-Song-Shape": "chordpro" };
const PASSWORD = "violet tram 42 lantern";
/** `src/App.tsx` on this cook's base, c37ec28 (origin/mls-int-20261113 when the cook started). */
const BASE_APP_LINES = 488;
const BASE_COMMIT = "c37ec28";

/** SETTINGS_PANEL_CASE="H1 |H2 " runs only the cases whose names hold one of the parts. */
const ONLY = process.env.SETTINGS_PANEL_CASE?.split("|");

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  if (ONLY && !ONLY.some((part) => name.includes(part))) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const HELP = {
  "Metronome sound": "You hear the click.",
  "Beat dot": "A dot flashes on the beat.",
  "Dot sync": "Moves the dot to match a slow speaker, like Bluetooth.",
} as const;
const NOT_SAVED = "This phone did not keep that change. It lasts until you close the app.";
const THEMES = ["Stage", "Day", "Red-green safe", "Blue-yellow safe", "High contrast"];

/**
 * Every setting the app has today (plan 5 section 1, "Every setting today"), the control the panel must hold for it,
 * and where it is kept. `find` runs in the page with `panel` bound to the open Settings dialog.
 */
const SETTINGS_TABLE: { setting: string; control: string; key: string; signedIn?: boolean; find: string }[] = [
  { setting: "Theme", control: "five chips", key: "leadSheetsTheme", find: `${js(THEMES)}.every((name) => [...(panel.querySelector("[role=group][aria-label=Theme]")?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === name))` },
  { setting: "Metronome sound", control: "switch", key: "leadSheetsMetronome.sound", find: `!!__p5.switchNamed("Metronome sound")` },
  { setting: "Beat dot", control: "switch", key: "leadSheetsMetronome.indicator", find: `!!__p5.switchNamed("Beat dot")` },
  { setting: "Dot sync", control: "pill Auto On Off", key: "leadSheetsMetronome.syncMode", find: `__p5.radios("Dot sync").join() === "Auto,On,Off"` },
  { setting: "Chords default", control: "pill Chords Nashville", key: "leadSheetsPersonal[account].chordStyle", find: `__p5.radios("Chords").join() === "Chords,Nashville"` },
  { setting: "Text size", control: "A− and A+ with the sample", key: "leadSheetsTextScale", find: `!!panel.querySelector("[aria-label='Smaller text']") && !!panel.querySelector("[aria-label='Larger text']") && !!panel.querySelector("[aria-label='Text size sample']")` },
  { setting: "Transpose default", control: "− value +", key: "leadSheetsPersonal[account].transpose", find: `!!panel.querySelector("[aria-label='Transpose default down']") && !!panel.querySelector("[aria-label='Transpose default up']")` },
  { setting: "Account (signed out)", control: "note and Sign in", key: "server", signedIn: false, find: `__p5.buttons(panel.querySelector("[role=group][aria-label=Account]")).join() === "Sign in"` },
  { setting: "Account (signed in)", control: "who, Account, Friends, Messages, backup line", key: "server", signedIn: true, find: `__p5.buttons(panel.querySelector("[role=group][aria-label=Account]")).join() === "Account,Friends,Messages" && /Signed in as/.test(panel.querySelector("[role=group][aria-label=Account]").textContent)` },
  { setting: "Connection", control: "row to its screen", key: "leadSheetsConnection", find: `[...panel.querySelectorAll("button")].some((b) => b.textContent.trim().startsWith("Connection"))` },
  { setting: "Privacy", control: "link", key: "none", find: `[...panel.querySelectorAll("a")].some((a) => a.textContent.trim() === "Privacy: what we keep and why" && a.getAttribute("href") === "privacy.html")` },
];

/** Runs in every page: reads roles and names, records what leaves the page, and can make localStorage refuse a write. */
const PAGE = `(() => {
  window.__errors = [];
  addEventListener("error", (e) => __errors.push(String(e.message)));
  addEventListener("unhandledrejection", (e) => __errors.push(String(e.reason)));
  window.__failSet = false;
  const realSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (window.__failSet && this === window.localStorage) throw new DOMException("full", "QuotaExceededError");
    return realSet.call(this, key, value);
  };
  window.__calls = [];
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    try { __calls.push({ url: new URL(typeof input === "string" ? input : input.url, location.href).pathname, body: init && typeof init.body === "string" ? init.body : "" }); } catch {}
    return realFetch(input, init);
  };
  window.__sent = [];
  const RealSocket = window.WebSocket;
  window.WebSocket = class extends RealSocket {
    send(data) { if (typeof data === "string") __sent.push(data); return super.send(data); }
  };
  const textOf = (id) => document.getElementById(id)?.textContent.trim() ?? "";
  window.__p5 = {
    nameOf(el) {
      const ids = el.getAttribute("aria-labelledby");
      if (ids) return ids.split(/\\s+/).map(textOf).join(" ").trim();
      if (el.hasAttribute("aria-label")) return el.getAttribute("aria-label").trim();
      const label = el.closest("label");
      return (label ?? el).textContent.trim();
    },
    descOf(el) {
      const ids = el.getAttribute("aria-describedby");
      return ids ? ids.split(/\\s+/).map(textOf).join(" ").trim() : "";
    },
    roleOf(el) {
      return el.getAttribute("role") ?? (el.tagName === "DIALOG" ? "dialog" : "");
    },
    panels() {
      return [...document.querySelectorAll("dialog, [role=dialog]")].filter((el) => __p5.roleOf(el) === "dialog" && el.getClientRects().length > 0 && (el.tagName !== "DIALOG" || el.open) && __p5.nameOf(el) === "Settings");
    },
    panel() {
      const found = __p5.panels();
      return found.length === 1 ? found[0] : null;
    },
    settled() {
      const panel = __p5.panel();
      return !!panel && panel.getAnimations({ subtree: true }).every((a) => a.playState !== "running" && a.playState !== "pending");
    },
    switchNamed(name) {
      const panel = __p5.panel();
      return (panel && [...panel.querySelectorAll("[role=switch]")].find((el) => __p5.nameOf(el) === name)) ?? null;
    },
    radios(name) {
      const group = __p5.panel()?.querySelector('[role=radiogroup][aria-label="' + name + '"]');
      return [...(group?.querySelectorAll("[role=radio]") ?? [])].map((el) => el.textContent.trim());
    },
    checkedRadio(name, scope) {
      const group = (scope ?? __p5.panel())?.querySelector('[role=radiogroup][aria-label="' + name + '"]');
      return group?.querySelector("[role=radio][aria-checked=true]")?.textContent.trim() ?? "";
    },
    radio(name, option) {
      const group = __p5.panel()?.querySelector('[role=radiogroup][aria-label="' + name + '"]');
      return [...(group?.querySelectorAll("[role=radio]") ?? [])].find((el) => el.textContent.trim() === option) ?? null;
    },
    buttons(scope) {
      return [...(scope?.querySelectorAll("button") ?? [])].filter((b) => b.getClientRects().length > 0).map((b) => b.textContent.trim());
    },
    button(scope, text) {
      return [...(scope?.querySelectorAll("button, a") ?? [])].find((b) => (b.textContent.trim() === text || b.getAttribute("aria-label") === text) && b.getClientRects().length > 0) ?? null;
    },
    door() {
      return document.querySelector(".shell-header [aria-label=Settings]");
    },
  };
})();`;

const PANEL = `__p5.panel()`;
const DOOR = `__p5.door()`;

// ---------------------------------------------------------------------------------------------- the real modules

const bundle = async (contents: string, name: string) => {
  const out = await build({ stdin: { contents, resolveDir: root, loader: "ts", sourcefile: name }, bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const storage = (await bundle(`export { songToStored } from "./src/storage.ts";`, "storage-entry.ts")) as { songToStored(song: Record<string, unknown>): { id: number; chordpro: string } };
type RouteMod = { parseHash(hash: string): unknown; screenHash?(hash: string): string; underSettings?(hash: string): string | null; settingsOver?(hash: string): string };
const newRoute = (await bundle(`export * from "./src/route.ts";`, "route-new.ts")) as RouteMod;
let oldRouteSource = "";
try {
  oldRouteSource = execFileSync("git", ["show", `${BASE_COMMIT}:src/route.ts`], { cwd: root, encoding: "utf8", maxBuffer: 1 << 24 });
} catch {
  oldRouteSource = "";
}
const oldRoute = oldRouteSource ? ((await bundle(oldRouteSource, "route-old.ts")) as RouteMod) : null;

const verse = (n: number) => ({
  heading: `Verse ${n}`,
  lines: [
    { chords: "G       C", lyrics: "Lantern on the porch rail" },
    { chords: "Em      D", lyrics: "Gravel on the long road" },
    { chords: "C       G", lyrics: "Crickets keep the slow time" },
    { chords: "D       G", lyrics: "Home before the light goes" },
  ],
});
const madeUp = (id: number, title: string, tempo: number) =>
  storage.songToStored({
    id,
    title,
    artist: "The Porch Lamps",
    keyLabel: "G major",
    keyRoot: "G",
    keyMode: "major",
    keyNote: "",
    tempo,
    tempoNote: "",
    timeSignature: "4/4",
    officialRuntimeSec: 600,
    feel: "",
    sourceNote: "",
    atAGlance: "",
    howToPlay: "",
    practiceTip: "",
    body: Array.from({ length: 14 }, (_, i) => verse(i + 1)),
  });
const SONGS = [madeUp(901, "Lantern Road", 96), madeUp(902, "Gravel Hymn", 120)];
const SONG = "#/song/901";

// ---------------------------------------------------------------------------------------------- the Worker and the phone

let apiBase = "";
const site = await openSite(root, "check-settings-panel", () => apiBase, ["--autoplay-policy=no-user-gesture-required"]);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
async function until(expression: string, what: string, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) if (await evaluate<boolean>(expression)) return;
  throw new Error(`timed out waiting for ${what} at ${await evaluate<string>("location.hash")}`);
}
const hash = () => evaluate<string>("location.hash");
type Box = { x: number; y: number; left: number; right: number; top: number; bottom: number; width: number; height: number; hit: boolean };
const boxOf = (expression: string) =>
  evaluate<Box | null>(`(() => {
    const el = ${expression};
    if (!el || !el.getClientRects().length) return null;
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const at = document.elementFromPoint(x, y);
    return { x, y, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, hit: !!at && (el === at || el.contains(at) || at.contains(el) || (at.closest("label") && at.closest("label") === el.closest("label"))) };
  })()`);
async function tapAt(x: number, y: number) {
  await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(120);
}
/** A real tap at the middle of the element, after making sure nothing covers it there. */
async function tap(expression: string, what: string) {
  const box = await boxOf(expression);
  assert.ok(box, `${what} is on screen to tap at ${await hash()}`);
  assert.ok(box.hit, `${what} is covered where a finger would tap it at ${await hash()}`);
  await tapAt(box.x, box.y);
}
async function key(name: "Escape" | "Tab" | "Space", shift = false) {
  const keys = { Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }, Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32 } }[name];
  const modifiers = shift ? 8 : 0;
  await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", modifiers, ...keys });
  if (name === "Space") await site.send("Input.dispatchKeyEvent", { type: "char", text: " ", modifiers, ...keys });
  await site.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers, ...keys });
  await sleep(120);
}
async function viewport(width: number, height = 740) {
  await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
  await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
}
async function ready() {
  await until(`!!document.querySelector(".shell-header") && document.readyState === "complete"`, "the app", 15000);
  await sleep(300);
}
async function load(next: string) {
  await site.send("Page.navigate", { url: `${origin}/${next}` });
  await until(`location.hash === ${js(next)}`, `the address ${next}`);
  await site.send("Page.reload");
  await ready();
}
async function go(next: string, readyWhen: string, what: string) {
  await evaluate(`location.hash = ${js(next)}`);
  await until(readyWhen, what, 15000);
  await sleep(150);
}
const onSong = (title = "Lantern Road") => `document.querySelector(".sheet .sheet-name")?.textContent === ${js(title)}`;
/** The sign-in screen with no ✕ and nothing of the app behind it: a phone with no account where one is required. */
const WALLED = `(() => { const sheet = document.querySelector(".account-sheet[data-step]"); return !!sheet && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
/** The one throwaway password account a fresh phone signs in to (signin-flip-account). */
let freshAccount: { handle: string; key: string; userId: string } | null = null;
/**
 * A fresh phone: empty storage, the two made-up songs saved the way the app saves a song, then `next` loaded. Re-pin
 * (signin-flip-account): accounts are required, so a phone with no account sees only the sign-in screen; the fresh phone
 * signs in to one throwaway password account (as `pageAs` does) before the app opens.
 */
async function fresh(next = "#/songs", setup = "") {
  await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await site.send("Network.setBlockedURLs", { urls: [] });
  await site.send("Emulation.setEmulatedMedia", { features: [] });
  await viewport(360);
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.readyState === "complete"`, "the page");
  await evaluate(`fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: "{}" }).catch(() => 0)`);
  // Since p4-text-default a phone with no stored size opens at 1.15; these cases start from the old base step, 100%.
  await evaluate(`localStorage.clear(); sessionStorage.clear(); localStorage.setItem("leadSheetsTextScale", "1"); 0`);
  if (!freshAccount) {
    const made = await passwordPlayer(base, origin, "Fresh Phone", "freshphone");
    const salt = (await made.call("/api/auth/password/salt", { handle: made.handle }, SHAPE)).body.salt as string;
    freshAccount = { handle: made.handle, key: await passwordKey(PASSWORD, salt), userId: made.userId };
  }
  const signedIn = await evaluate<number>(
    `fetch("/api/auth/password/sign-in", { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: ${js(js({ handle: freshAccount.handle, key: freshAccount.key }))} }).then((r) => r.status)`,
  );
  assert.equal(signedIn, 200, "the fresh phone signs in");
  await evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(freshAccount.userId)}); 0`);
  await site.send("Page.reload");
  await ready();
  await evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    const mine = ${js(SONGS)};
    lib.songs = (lib.songs || []).filter((each) => !mine.some((song) => song.id === each.id)).concat(mine);
    lib.lastSongId = Math.max(lib.lastSongId || 0, ...mine.map((song) => song.id));
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    ${setup};
  })()`);
  await load(next);
}
/** Taps the door with a real tap and waits for the panel to finish sliding in. */
async function openPanel(where: string) {
  const unfold = await evaluate<boolean>(`!${DOOR}?.getClientRects().length && !!document.querySelector(".song-chrome-bar[data-folded] .shell-title")`);
  if (unfold) {
    await tap(`document.querySelector(".song-chrome-bar[data-folded] .shell-title")`, "the folded song bar");
    await until(`!!${DOOR}?.getClientRects().length`, "the door after the bar unfolds", 3000);
  }
  await tap(DOOR, `the Settings door on ${where}`);
  await until(`__p5.settled()`, `the Settings panel over ${where}`, 4000);
}
const panelOpen = () => evaluate<boolean>(`!!${PANEL}`);
const closeBy = async (way: "Close" | "Escape" | "dimmed" | "Back") => {
  if (way === "Close") await tap(`__p5.button(${PANEL}, "Close")`, "Close");
  if (way === "Escape") await key("Escape");
  if (way === "dimmed") {
    const spot = await evaluate<{ x: number; y: number; covered: boolean } | null>(`(() => {
      const r = ${PANEL}?.getBoundingClientRect();
      if (!r) return null;
      const x = Math.max(4, r.left / 2), y = innerHeight / 2;
      return { x, y, covered: r.left >= 24 && !${PANEL}.contains(document.elementFromPoint(x, y)) };
    })()`);
    assert.ok(spot && spot.covered, `a dimmed part beside the panel to tap (${js(spot)})`);
    await tapAt(spot.x, spot.y);
  }
  if (way === "Back") await evaluate(`history.back()`);
  await until(`!${PANEL}`, `the panel to close by ${way}`, 4000);
  await sleep(150);
};
const switchState = (name: string) => evaluate<string | null>(`__p5.switchNamed(${js(name)})?.getAttribute("aria-checked") ?? null`);
const stored = <T>(name: string) => evaluate<T | null>(`JSON.parse(localStorage.getItem(${js(name)}) ?? "null")`);
const shot = async (name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const [theme, file] of [["day", "light"], ["stage", "dark"]]) {
    const was = await evaluate<string>(`document.documentElement.dataset.theme ?? ""`);
    await evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
    await sleep(150);
    writeFileSync(join(SHOTS, `${name}-${file}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    await evaluate(was ? `document.documentElement.dataset.theme = ${js(was)}` : `delete document.documentElement.dataset.theme`);
  }
};

/** Does the door read as the account indicator, sit upper right, and is it the right-most control in the header's first row. */
async function doorOnScreen(where: string, form: { initial: string }) {
  await until(`!!${DOOR}?.getClientRects().length`, `the door on ${where}`, 8000);
  const door = await evaluate<{ text: string; drawn: boolean; right: number; top: number; inner: number; rightmost: boolean; height: number; width: number }>(`(() => {
    const el = ${DOOR};
    const r = el.getBoundingClientRect();
    const row = [...document.querySelectorAll(".shell-header button, .shell-header a")].filter((b) => b.getClientRects().length && Math.abs(b.getBoundingClientRect().top - r.top) < r.height / 2);
    return { text: el.textContent.trim(), drawn: !!el.querySelector("svg"), right: r.right, top: r.top, inner: innerWidth, rightmost: row.every((b) => b.getBoundingClientRect().right <= r.right + 0.5), height: r.height, width: r.width };
  })()`);
  assert.ok(door.right >= door.inner - 16 && door.top < 72 && door.rightmost, `the door is not the upper-right control on ${where} (${js(door)})`);
  // Retired (signin-flip-account): the signed-out "Guest" door; with accounts required there is no Settings door without an account.
  assert.ok(door.text === form.initial && !/Guest/.test(door.text), `signed in the door on ${where} shows ${js(door.text)}, not ${form.initial}`);
  assert.ok(door.height >= 48 && door.width >= 48, `the door is ${Math.round(door.width)}x${Math.round(door.height)} on ${where}`);
}
async function doorOpensOver(where: string, form: { initial: string }) {
  await doorOnScreen(where, form);
  const before = await hash();
  await openPanel(where);
  assert.ok(await panelOpen(), `the door opened no Settings panel on ${where}`);
  await closeBy("Escape");
  assert.equal(await hash(), before, `closing the panel on ${where} left the address`);
}

try {
  await site.send("Page.enable");
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE });
  await viewport(360);

  // ------------------------------------------------------------------------------------------ G1 and R1

  await check(`G1 src/App.tsx has no more lines than on the base (${BASE_APP_LINES})`, () => {
    const lines = readFileSync(join(root, "src", "App.tsx"), "utf8").split("\n").length - 1;
    assert.ok(lines <= BASE_APP_LINES, `src/App.tsx has ${lines} lines`);
  });

  await check("R1 600 made-up addresses: none throws, the Settings layer reads as the screen under it, and every address without it parses as before", () => {
    assert.ok(oldRoute, `src/route.ts at ${BASE_COMMIT} could not be read from git`);
    assert.equal(typeof newRoute.screenHash, "function", "src/route.ts has no screenHash, the reader of the screen under the Settings layer");
    assert.equal(typeof newRoute.underSettings, "function", "src/route.ts has no underSettings");
    assert.equal(typeof newRoute.settingsOver, "function", "src/route.ts has no settingsOver");
    let seed = 0x5e771c;
    const rand = () => {
      seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
      seed ^= seed + Math.imul(seed ^ (seed >>> 7), 0x61c88647);
      return ((seed ^ (seed >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(items: readonly T[]) => items[Math.floor(rand() * items.length)];
    const id = () => pick(["band_a", "g-9", "x", "Abc_12", "0", "ünï", ""]);
    const n = () => pick(["0", "3", "12", "007", "-1", "x", ""]);
    const paths = [
      () => "/songs", () => "/setlists", () => "/bands", () => `/song/${n()}`, () => `/live/${n()}/${n()}`, () => `/live/${n()}`, () => "/messages", () => `/messages/${id()}`,
      () => `/band/${id()}`, () => `/band/${id()}/song/${id()}`, () => `/band/${id()}/plan/${id()}`, () => `/live/band/${id()}/${id()}/${n()}`, () => `/gig/${id()}/${id()}`,
      () => `/gig/${id()}/${id()}/${n()}`, () => "/settings", () => "", () => "/", () => "/nowhere", () => "/settingsx", () => "//songs",
    ];
    const queries = ["", "?from=setlists", "?from=songs", "?from=bands", "?from=nope", "?s=chat", "?setlist=set_1", "?from=setlists&s=gigs", "?", "?from="];
    const plain = () => `${pick(paths)()}${pick(["", "", "/"])}${pick(queries)}`;
    const junk = () => Array.from({ length: Math.floor(rand() * 24) }, () => pick([..."/#?&=%_-.aZ09 ", "é", "🎸"])).join("");
    const parseNew = (h: string) => newRoute.parseHash(h);
    const asBefore = (address: string) => {
      const before = oldRoute.parseHash(address) as { name?: string; bandId?: string; section?: string };
      const after = parseNew(address) as { name?: string; bandId?: string; section?: string };
      // Re-pin (band-page-setlists): bare #/band/<id> without ?s= now defaults to section "setlists" instead of the base default.
      if (after.name === "band" && before.name === "band" && after.bandId === before.bandId && after.section === "setlists" && !/[?&]s=/.test(address)) return;
      if (after.name !== "missing") return assert.deepEqual(after, before, `${address} parses differently from the base`);
      assert.deepEqual(before, { name: "songs" }, `${address} is the missing page, but the base opened ${js(before)}`);
      const path = (address.replace(/^#/, "").split("?")[0] || "/songs").replace(/\/$/, "") || "/songs";
      assert.notEqual(path, "/songs", `${address} is a Songs address but opens the missing page`);
    };
    let layered = 0;
    let compared = 0;
    for (let i = 0; i < 600; i++) {
      const kind = i % 4;
      if (kind === 3) {
        const raw = junk();
        for (const h of [raw, `#${raw}`, `#/settings${raw}`]) {
          assert.doesNotThrow(() => parseNew(h), `parseHash(${js(h)}) throws`);
          assert.doesNotThrow(() => newRoute.screenHash!(h), `screenHash(${js(h)}) throws`);
        }
        continue;
      }
      const path = plain();
      const address = `#${path}`;
      if (!path.startsWith("/settings")) {
        compared += 1;
        asBefore(address);
        assert.equal(newRoute.screenHash!(address), address, `${address} has no Settings layer but reads as ${newRoute.screenHash!(address)}`);
        assert.equal(newRoute.underSettings!(address), null, `${address} reads as Settings open`);
        if (path.startsWith("/") && !path.startsWith("//")) {
          layered += 1;
          const over = newRoute.settingsOver!(address);
          assert.ok(over.startsWith("#/settings"), `the layer over ${address} is ${over}`);
          assert.notEqual(newRoute.underSettings!(over), null, `${over} does not read as Settings open`);
          assert.deepEqual(parseNew(newRoute.screenHash!(over)), parseNew(address), `the screen under ${over} is not ${address}`);
          assert.deepEqual(parseNew(over), parseNew(address), `parseHash(${over}) is not the screen under it`);
          assert.equal(newRoute.settingsOver!(over), over, `opening Settings again over ${over} stacks a second layer`);
        }
      } else if (path.split("?")[0].replace(/\/$/, "") === "/settings") {
        compared += 1;
        asBefore(address);
        const from = new URLSearchParams(path.includes("?") ? path.slice(path.indexOf("?") + 1) : "").get("from");
        const tab = ["songs", "setlists", "bands"].includes(from ?? "") ? from : "songs";
        assert.equal(newRoute.screenHash!(address), `#/${tab}`, `${address} opens Settings over ${newRoute.screenHash!(address)}, not #/${tab}`);
      }
    }
    assert.ok(layered >= 200 && compared >= 300, `the loop made too few cases (${layered} layered, ${compared} compared)`);
  });

  // ------------------------------------------------------------------------------------------ a fresh phone (signed in)

  await fresh("#/songs");

  // Retired (signin-flip-account): P1 a door on My Songs, Setlists, Bands, a song and a personal setlist in Live, signed out
  // (the "Guest" door). No phone uses the app signed out once accounts are required; the band-page, band-song and gig-sheet
  // P1 cases below still check the door, signed in.

  await check("P2 it opens over the sheet", async () => {
    await go(SONG, onSong(), "the song");
    await openPanel("a song");
    const shape = await evaluate<{ count: number; modal: string | null; right: number; inner: number; title: boolean; hash: string }>(`(() => {
      const panel = ${PANEL};
      return { count: __p5.panels().length, modal: panel?.getAttribute("aria-modal") ?? null, right: panel?.getBoundingClientRect().right ?? -1, inner: innerWidth, title: ${onSong()}, hash: location.hash };
    })()`);
    assert.equal(shape.count, 1, `${shape.count} Settings dialogs`);
    assert.equal(shape.modal, "true", `aria-modal is ${shape.modal}`);
    assert.ok(Math.abs(shape.right - shape.inner) <= 0.5, `the panel's right edge is ${shape.right}, the screen's ${shape.inner}`);
    assert.ok(shape.title, "the song's title is gone from the page under the panel");
    await shot("panel-over-song-signed-out");
    await closeBy("Close");
    assert.equal(await hash(), SONG, "closing did not return to the song's address");
  });

  // Retired (signin-flip-account): P3 nothing lost (signed out); P3 nothing lost (signed in) below stays.

  await check("P4 the sheet survives", async () => {
    await go(SONG, onSong(), "the song");
    await evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    await setMetronome(site, "both");
    await until(`document.querySelector(".controls .metronome-pill")?.dataset.state === "both"`, "the metronome to play");
    const playing = () => evaluate<boolean>(`!!document.querySelector("article.sheet .beat-pill") && /bpm$/.test(document.querySelector(".controls .metronome-pill")?.getAttribute("aria-label") ?? "")`);
    assert.ok(await playing(), "the metronome is not playing before the panel opens");
    await tap(`document.querySelector(".controls .scroll-pill")`, "Scroll");
    await until(`document.getElementById("sheet-scroll").scrollTop >= 12`, "the chart to scroll", 15000);
    const scrollOn = () => evaluate<boolean>(`document.querySelector(".controls .scroll-pill")?.getAttribute("aria-pressed") === "true"`);
    const top = () => evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    await openPanel("a scrolling song");
    const at = await top();
    await sleep(900);
    const later = await top();
    assert.ok(at >= 12 && later > at, `with the panel open the chart went from ${at} to ${later}`);
    assert.ok(await scrollOn(), "the scroll stopped when the panel opened");
    assert.ok(await playing(), "the metronome stopped when the panel opened");
    await closeBy("Close");
    const after = await top();
    assert.ok(after >= later, `after closing the chart is at ${after}, it was at ${later}`);
    assert.ok(await scrollOn() && (await playing()), "after closing the scroll or the metronome is off");
    await tap(`document.querySelector(".controls .scroll-pill")`, "Scroll off");

    await tap(`document.querySelector("[aria-label='Scroll settings']")`, "the Scroll caret");
    await until(`!!__p5.button(document.querySelector("[role=dialog]"), "Learn this song")`, "the Scroll sheet");
    await tap(`__p5.button(document.querySelector("[role=dialog]"), "Learn this song")`, "Learn this song");
    await until(`[...document.querySelectorAll("[role=dialog] .learn-row button")].some((b) => b.textContent.trim().startsWith("Learn by user"))`, "the Learn chooser");
    await evaluate(`[...document.querySelectorAll("[role=dialog] .learn-row button")].find((b) => b.textContent.trim().startsWith("Learn by user")).click()`);
    const recording = () => evaluate<boolean>(`document.querySelector(".teach-bar .teach-status")?.textContent.trim() === "Teaching"`);
    await until(`document.querySelector(".teach-bar .teach-status")?.textContent.trim() === "Teaching" && !document.querySelector("[role=dialog]")`, "a take recording");
    const takeFrom = await top();
    await sleep(600);
    await openPanel("a song with a take recording");
    assert.ok(await recording(), "the take ended when the panel opened");
    await closeBy("Escape");
    assert.ok(await recording(), "the take ended when the panel closed");
    assert.ok((await top()) >= takeFrom, "the chart jumped back during the take");
    await evaluate(`__p5.button(document.querySelector(".teach-bar"), "Discard").click()`);
    await sleep(150);
    await evaluate(`__p5.button(document.querySelector(".teach-bar"), "Discard")?.click()`);
  });

  await check("P5 same stored value", async () => {
    await fresh("#/songs", `localStorage.setItem("leadSheetsMetronome", JSON.stringify({ indicator: true, sound: true, syncMode: "auto", syncOffsetMs: 30, speakerDelayMs: 45 }))`);
    await openPanel("My Songs");
    assert.equal(await switchState("Metronome sound"), "true", "Metronome sound does not start on");
    await tap(`__p5.switchNamed("Metronome sound")`, "the Metronome sound switch");
    assert.deepEqual(await stored("leadSheetsMetronome"), { indicator: true, sound: false, syncMode: "auto", syncOffsetMs: 30, speakerDelayMs: 45, startWithSong: false }, "Metronome sound off");
    await tap(`__p5.switchNamed("Beat dot")`, "the Beat dot switch");
    assert.deepEqual(await stored("leadSheetsMetronome"), { indicator: false, sound: false, syncMode: "auto", syncOffsetMs: 30, speakerDelayMs: 45, startWithSong: false }, "Beat dot off");
    await tap(`__p5.button(${PANEL}?.querySelector("[role=group][aria-label=Theme]"), "Day")`, "the Day chip");
    assert.equal(await evaluate<string | null>(`localStorage.getItem("leadSheetsTheme")`), "day", "Theme");
    await tap(`${PANEL}?.querySelector("[aria-label='Larger text']")`, "A+");
    assert.equal(await evaluate<string | null>(`localStorage.getItem("leadSheetsTextScale")`), "2", "Text size");
    await tap(`${PANEL}?.querySelector("[aria-label='Transpose default down']")`, "Transpose down");
    const personal = await stored<Record<string, { transpose?: number; chordStyle?: string }>>("leadSheetsPersonal");
    // Re-pin (signin-flip-account): the fresh phone is signed in, so its defaults sit under its account, not "" (signed out).
    assert.equal(personal?.[freshAccount!.userId]?.transpose, -1, `Transpose stored ${js(personal)}`);
    const kept = await evaluate<Record<string, string>>(`({ ...localStorage })`);
    await load("#/settings");
    await until(`__p5.settled()`, "the panel after a reload");
    assert.deepEqual(await stored("leadSheetsMetronome"), { indicator: false, sound: false, syncMode: "auto", syncOffsetMs: 30, speakerDelayMs: 45, startWithSong: false }, "after a reload");
    assert.equal(await switchState("Metronome sound"), "false", "Metronome sound after a reload");
    assert.equal(await switchState("Beat dot"), "false", "Beat dot after a reload");
    // signin-wall: the phone keeps the server's accounts answer in leadSheetsAccountRequired.
    const known = ["leadSheetsAccountRequired", "leadSheetsLibraryV2", "leadSheetsMetronome", "leadSheetsPersonal", "leadSheetsTextScale", "leadSheetsTheme"];
    // The account's backup state is there when the sign-in sheet's opening /api/me answered on this phone (src/App.tsx
    // onAccount). It is known by its exact name, and only while it names the account signed in here.
    const isBackupOf = (value: string, account: string) => {
      try {
        return JSON.parse(value)?.account === account;
      } catch {
        return false;
      }
    };
    const strangeIn = (store: Record<string, string>) =>
      Object.keys(store)
        .sort()
        .filter((name) => !known.includes(name) && !/^leadSheets(Notation|ScrollVersions|SongData|Connection|BackupKeys|SignedIn|Seen|Inbox)/.test(name))
        .filter((name) => !(name === "leadSheetsBackupV2" && isBackupOf(store[name], freshAccount!.userId)));
    const backupOf = (account: string) => JSON.stringify({ account, pulled: 0, synced: {}, at: null });
    assert.deepEqual(strangeIn({ leadSheetsBackupV2: backupOf(freshAccount!.userId) }), [], "the signed-in account's own backup state is known");
    for (const value of [backupOf("someone-else"), "null", "not json"]) assert.deepEqual(strangeIn({ leadSheetsBackupV2: value }), ["leadSheetsBackupV2"], `a backup state of ${value} is not known`);
    for (const name of ["leadSheetsBackup", "leadSheetsBackupV3", "leadSheetsBackupV2.x", "leadSheetsOther"]) assert.deepEqual(strangeIn({ [name]: backupOf(freshAccount!.userId) }), [name], `${name} is not known`);
    const strange = strangeIn(kept);
    assert.deepEqual(strange, [], `new stored keys: ${strange.join(", ")}`);
    await evaluate(`localStorage.setItem("leadSheetsTheme", "stage"); document.documentElement.dataset.theme = "stage"`);
  });

  await check("P6 a real switch, and focus", async () => {
    await fresh("#/songs");
    await tap(DOOR, "the door");
    await until(`__p5.settled()`, "the panel");
    const focus = await evaluate<boolean>(`!!${PANEL}?.contains(document.activeElement)`);
    assert.ok(focus, `opening left focus on ${await evaluate<string>("document.activeElement?.outerHTML.slice(0, 80)")}`);
    assert.ok(await evaluate<boolean>(`document.activeElement === ${PANEL}`), "the panel did not open with focus on itself");
    for (const name of ["Metronome sound", "Beat dot"]) {
      const shape = await evaluate<{ tag: string; type: string; checked: string | null; label: boolean } | null>(`(() => { const el = __p5.switchNamed(${js(name)}); return el && { tag: el.tagName, type: el.type, checked: el.getAttribute("aria-checked"), label: !!el.closest("label") }; })()`);
      assert.ok(shape && shape.checked === "true", `${name} is not a switch named by its row that starts on (${js(shape)})`);
      const row = await evaluate<{ x: number; y: number } | null>(`(() => {
        const el = __p5.switchNamed(${js(name)});
        const row = el.closest("label") ?? el.parentElement;
        row.scrollIntoView({ block: "nearest" });
        const r = row.getBoundingClientRect(), s = el.getBoundingClientRect();
        return { x: r.left + Math.min(24, (s.left - r.left) / 3), y: r.top + r.height / 2 };
      })()`);
      assert.ok(row, `${name} has no row`);
      await tapAt(row.x, row.y);
      assert.equal(await switchState(name), "false", `a tap on the ${name} row away from the switch did not flip it`);
      await evaluate(`__p5.switchNamed(${js(name)}).focus()`);
      await key("Space");
      assert.equal(await switchState(name), "true", `Space did not flip ${name}`);
    }
    await evaluate(`${PANEL}.focus()`);
    await key("Tab", true);
    assert.ok(await evaluate<boolean>(`!!${PANEL}?.contains(document.activeElement) && document.activeElement !== ${PANEL}`), `Shift+Tab from the panel itself left focus on ${await evaluate<string>("document.activeElement?.outerHTML.slice(0, 80)")}`);
    const count = await evaluate<number>(`${PANEL}.querySelectorAll("button, a, input").length`);
    for (let i = 0; i < count + 4; i++) {
      await key("Tab", i % 5 === 4);
      const inside = await evaluate<boolean>(`!!${PANEL}?.contains(document.activeElement)`);
      assert.ok(inside, `Tab ${i + 1} left the panel for ${await evaluate<string>("document.activeElement?.outerHTML.slice(0, 80)")}`);
    }
    await closeBy("Escape");
    assert.ok(await evaluate<boolean>(`document.activeElement === ${DOOR}`), `closing left focus on ${await evaluate<string>("document.activeElement?.outerHTML.slice(0, 80)")}, not the door`);
  });

  type Drawn = { left: number; top: number; right: number; bottom: number; color: string; border: string };
  type SwitchLook = { name: string; on: boolean; width: number; height: number; frame: string; fill: string; shadow: string; track: Drawn; knob: Drawn };
  /** Every switch on the panel as drawn: the input's own box, and its track and knob placed inside it. */
  const switchLooks = () =>
    evaluate<SwitchLook[]>(`[...${PANEL}.querySelectorAll(".settings-switch")].map((el) => {
      const box = el.getBoundingClientRect(), own = getComputedStyle(el);
      const drawn = (part) => {
        const css = getComputedStyle(el, part), move = new DOMMatrix(css.transform === "none" ? "" : css.transform);
        const left = el.clientLeft + parseFloat(css.left) + move.m41, top = el.clientTop + parseFloat(css.top) + move.m42;
        return { left, top, right: left + parseFloat(css.width), bottom: top + parseFloat(css.height), color: css.backgroundColor, border: css.borderTopWidth + " " + css.borderTopStyle };
      };
      return { name: document.getElementById(el.getAttribute("aria-labelledby")).textContent, on: el.checked, width: box.width, height: box.height,
        frame: own.borderTopWidth, fill: own.backgroundColor, shadow: own.boxShadow, track: drawn("::before"), knob: drawn("::after") };
    })`);
  /** Puts every switch on the panel at `on` with real taps, and waits until no knob is still sliding. */
  const setSwitches = async (on: boolean) => {
    for (const { name } of (await switchLooks()).filter((each) => each.on !== on)) await tap(`__p5.switchNamed(${js(name)})`, `the ${name} switch`);
    await settle(evaluate, ".settings-panel");
  };
  const pickTheme = async (theme: string) => {
    await tap(`__p5.button(${PANEL}, ${js(theme)})`, `the ${theme} chip`);
    await settle(evaluate, ".settings-panel");
  };
  const ratio = (a: string, b: string) => contrastRatio(parseColor(a)!.slice(0, 3) as Rgb, parseColor(b)!.slice(0, 3) as Rgb);

  await check("H1 every switch is a 56 by 48 switch with its knob inside its track, on and off, in all five themes at 360 and 1024 px; a plain checkbox and radio keep their High contrast box", async () => {
    const wrong: string[] = [];
    await fresh("#/songs");
    await openPanel("Songs");
    for (const width of [360, 1024]) {
      await viewport(width);
      for (const theme of THEMES) {
        await pickTheme(theme);
        for (const on of [true, false]) {
          await setSwitches(on);
          const looks = await switchLooks();
          assert.ok(looks.length >= 2 && looks.every((each) => each.on === on), `${theme} at ${width} px: the switches after tapping them ${on ? "on" : "off"}: ${js(looks.map((each) => [each.name, each.on]))}`);
          for (const { name, width: wide, height, frame, track, knob } of looks) {
            const what = `${theme} ${width} px ${name} ${on ? "on" : "off"}`;
            if (wide !== 56 || height !== 48) wrong.push(`${what}: ${wide} by ${height}`);
            if (frame !== "0px") wrong.push(`${what}: a square ${frame} frame around the switch`);
            if (knob.left < track.left || knob.right > track.right || knob.top < track.top || knob.bottom > track.bottom) wrong.push(`${what}: knob ${js(knob)} outside track ${js(track)}`);
            if (track.left < 0 || track.right > wide) wrong.push(`${what}: track ${js(track)} outside the switch`);
          }
          if (SHOTS && theme === "High contrast") {
            mkdirSync(SHOTS, { recursive: true });
            await evaluate(`__p5.switchNamed("Beat dot").scrollIntoView({ block: "center" })`);
            writeFileSync(join(SHOTS, `switches-contrast-${width}-${on ? "on" : "off"}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
          }
        }
      }
    }
    assert.deepEqual(wrong, [], `${wrong.length} wrong: ${wrong.slice(0, 3).join("; ")}`);
    await pickTheme("High contrast");
    const plain = await evaluate<[number, number, string][]>(`["checkbox", "radio"].map((type) => {
      const el = Object.assign(document.createElement("input"), { type });
      ${PANEL}.append(el);
      const r = el.getBoundingClientRect(), look = [r.width, r.height, getComputedStyle(el).borderTopWidth];
      el.remove();
      return look;
    })`);
    assert.deepEqual(plain, [[24, 24, "2px"], [24, 24, "2px"]], `a plain checkbox and radio in High contrast: ${js(plain)}`);
  });

  await check("H2 in High contrast an on track and an off track differ by 3 to 1, each knob stands 3 to 1 off its track, and the track keeps its outline", async () => {
    await fresh("#/songs");
    await openPanel("Songs");
    for (const width of [360, 1024]) {
      await viewport(width);
      await pickTheme("High contrast");
      await setSwitches(true);
      const on = await switchLooks();
      await setSwitches(false);
      const off = await switchLooks();
      on.forEach((lit, index) => {
        const what = `${lit.name} at ${width} px`;
        const tracks = ratio(lit.track.color, off[index].track.color);
        assert.ok(tracks >= 3, `${what}: on ${lit.track.color} against off ${off[index].track.color} is ${tracks.toFixed(2)} to 1`);
        for (const each of [lit, off[index]]) {
          const knob = ratio(each.knob.color, each.track.color);
          assert.ok(knob >= 3, `${what} ${each.on ? "on" : "off"}: knob ${each.knob.color} on ${each.track.color} is ${knob.toFixed(2)} to 1`);
          assert.equal(each.track.border, "2px solid", `${what} ${each.on ? "on" : "off"}: the track's outline`);
          assert.deepEqual([each.fill, each.shadow], ["rgba(0, 0, 0, 0)", "none"], `${what} ${each.on ? "on" : "off"}: nothing is painted behind the track`);
        }
      });
    }
  });

  await check("P7 the pill", async () => {
    await fresh("#/songs");
    await openPanel("My Songs");
    const both = await evaluate<boolean>(`!!${PANEL}?.querySelector('[role=radiogroup][aria-label="Dot sync"]') && !!${PANEL}?.querySelector('[role=radiogroup][aria-label="Chords"]')`);
    assert.ok(both, "Dot sync or Chords is not a radiogroup in the panel");
    assert.deepEqual(await evaluate<string[]>(`__p5.radios("Dot sync")`), ["Auto", "On", "Off"], "Dot sync parts");
    assert.equal(await evaluate<number>(`${PANEL}.querySelectorAll('[role=radiogroup][aria-label="Dot sync"] [aria-checked=true]').length`), 1, "Dot sync has one checked part");
    assert.equal(await evaluate<string>(`__p5.checkedRadio("Dot sync")`), "Auto", "Dot sync starts at Auto");
    for (const [option, value] of [["On", "on"], ["Off", "off"], ["Auto", "auto"]] as const) {
      await tap(`__p5.radio("Dot sync", ${js(option)})`, `Dot sync ${option}`);
      assert.equal((await stored<{ syncMode?: string }>("leadSheetsMetronome"))?.syncMode, value, `Dot sync ${option} stored`);
      assert.equal(await evaluate<string>(`__p5.checkedRadio("Dot sync")`), option, `Dot sync shows ${option}`);
    }
    assert.deepEqual(await evaluate<string[]>(`__p5.radios("Chords")`), ["Chords", "Nashville"], "Chords parts");
    for (const [option, value] of [["Nashville", "nashville"], ["Chords", "notes"]] as const) {
      await tap(`__p5.radio("Chords", ${js(option)})`, `Chords ${option}`);
      // Re-pin (signin-flip-account): stored under the fresh phone's account, not "" (signed out).
      assert.equal((await stored<Record<string, { chordStyle?: string }>>("leadSheetsPersonal"))?.[freshAccount!.userId]?.chordStyle, value, `Chords ${option} stored for this account`);
    }
    const pillShape = `(el) => el && [el.tagName, el.className.split(" ").filter((c) => c === "segmented-pill").join(), el.getAttribute("role"), el.children.length && [...el.children].every((c) => c.tagName === "BUTTON" && c.getAttribute("role") === "radio" && c.hasAttribute("tabindex"))].join("|")`;
    const inPanel = await evaluate<string[]>(`(() => { const shape = ${pillShape}; return ["Dot sync", "Chords"].map((name) => shape(${PANEL}.querySelector('[role=radiogroup][aria-label="' + name + '"]'))); })()`);
    await closeBy("Escape");
    await go(SONG, onSong(), "the song");
    const onSheet = await evaluate<string>(`(${pillShape})(document.querySelector('[role=radiogroup][aria-label="Chord view"]'))`);
    assert.ok(onSheet.includes("segmented-pill"), `the song's view switch reads ${onSheet}`);
    assert.deepEqual(inPanel, [onSheet, onSheet], "Dot sync and Chords are not the pill the song's view switch uses");
  });

  await check("P10 a full phone", async () => {
    await fresh("#/songs");
    await openPanel("My Songs");
    await evaluate(`window.__failSet = true`);
    await tap(`__p5.switchNamed("Metronome sound")`, "the Metronome sound switch");
    const said = await evaluate<string>(`[...${PANEL}.querySelectorAll("[role=alert]")].map((el) => el.textContent.trim()).join(" | ")`);
    assert.equal(said, NOT_SAVED, "the panel's not-saved line");
    assert.equal(await switchState("Metronome sound"), "false", "the switch does not show the new state");
    await evaluate(`window.__failSet = false`);
    await tap(`__p5.switchNamed("Metronome sound")`, "the Metronome sound switch again");
    assert.equal(await evaluate<number>(`${PANEL}.querySelectorAll("[role=alert]").length`), 0, "the not-saved line stays after a change is kept");
    await closeBy("Escape");
  });

  const sizes = async (width: number, who: string) => {
    await viewport(width);
    await go("#/songs", `!!document.querySelector(".song-row")`, "My Songs");
    await openPanel(`My Songs at ${width} px`);
    const report = await evaluate<{ small: string[]; outside: string[]; wrapped: string[]; page: number; inner: number; sideways: boolean }>(`(() => {
      const panel = ${PANEL};
      const controls = [...panel.querySelectorAll("button, a, [role=switch], input")].filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
      const label = (el) => (el.textContent.trim() || el.getAttribute("aria-label") || __p5.nameOf(el)).slice(0, 30);
      const small = controls.filter((el) => el.getBoundingClientRect().height < 48).map((el) => label(el) + " " + Math.round(el.getBoundingClientRect().height));
      const outside = controls.filter((el) => { const r = el.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5; }).map(label);
      const names = [...panel.querySelectorAll("[role=switch]")].map((el) => (el.getAttribute("aria-labelledby") || "").split(/\\s+/).map((id) => document.getElementById(id)).filter(Boolean)).flat();
      const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); return new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top))).size; };
      const wrapped = names.filter((el) => lines(el) !== 1).map((el) => el.textContent.trim());
      return { small, outside, wrapped: names.length >= 2 ? wrapped : ["(no row names found)"], page: document.documentElement.scrollWidth, inner: innerWidth, sideways: panel.scrollWidth > panel.clientWidth + 1 };
    })()`);
    assert.deepEqual(report.small, [], `${who} at ${width} px, under 48 px: ${report.small.join(", ")}`);
    assert.deepEqual(report.outside, [], `${who} at ${width} px, off the screen: ${report.outside.join(", ")}`);
    assert.deepEqual(report.wrapped, [], `${who} at ${width} px, row names on more than one line: ${report.wrapped.join(", ")}`);
    assert.ok(report.page <= report.inner && !report.sideways, `${who} at ${width} px the page or the panel scrolls sideways (${report.page} > ${report.inner})`);
    await closeBy("Escape");
  };
  /** The song header beside the door: its title is whole or not shown, never a cut word that reads like a key. */
  const songTitle = async (who: string) => {
    const cut: string[] = [];
    for (const width of [360, 390]) {
      await viewport(width);
      await go(SONG, `!!document.querySelector("article.sheet") && !!document.querySelector(".song-header .settings-door")`, `a song at ${width} px`);
      const title = await evaluate<{ text: string; shown: boolean; whole: boolean }>(`(() => {
        const title = document.querySelector(".song-header > .shell-title");
        const style = title && getComputedStyle(title);
        return { text: title?.textContent ?? "", shown: !!title && title.getClientRects().length > 0 && style.visibility !== "hidden" && style.display !== "none" && !["rgba(0, 0, 0, 0)", "transparent"].includes(style.color), whole: !!title && title.scrollWidth <= title.clientWidth };
      })()`);
      if (title.shown && !title.whole) cut.push(`${js(title.text)} cut at ${width} px`);
    }
    await viewport(360);
    assert.deepEqual(cut, [], `${who} the song header shows a cut title: ${cut.join(", ")}`);
  };
  const tablet = async (who: string) => {
    await viewport(768, 1024);
    await go("#/songs", `!!document.querySelector(".song-row")`, "My Songs");
    await openPanel("My Songs at 768 px");
    const shape = await evaluate<{ span: number; lefts: number[]; count: number }>(`(() => {
      const panel = ${PANEL};
      const parts = [...panel.querySelectorAll("button, a, [role=switch], [role=radiogroup], [role=group], h3, p")].filter((el) => el.getClientRects().length && !el.closest("header"));
      const left = Math.min(...parts.map((el) => el.getBoundingClientRect().left));
      const right = Math.max(...parts.map((el) => el.getBoundingClientRect().right));
      const heads = [...panel.querySelectorAll("h2")].filter((h) => __p5.nameOf(panel) !== h.textContent.trim()).map((h) => Math.round(h.getBoundingClientRect().left));
      return { span: right - left, lefts: [...new Set(heads)], count: heads.length };
    })()`);
    assert.ok(shape.span <= 560 && shape.count >= 4 && shape.lefts.length === 1, `${who} at 768 px the panel's content is not one column of 560 px or less (${js(shape)})`);
    await closeBy("Escape");
    await viewport(360);
  };
  // Retired (signin-flip-account): P11 sizes (signed out) and P16 the song header title (signed out); their signed-in twins stay.

  await check("P12 no signal", async () => {
    await fresh("#/songs");
    await site.send("Network.enable");
    await site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const probe = await evaluate<string>(`fetch("/api/me", { cache: "no-store" }).then(() => "reached", () => "offline")`);
    assert.equal(probe, "offline", "the network is still on");
    await openPanel("My Songs with no signal");
    await tap(`__p5.switchNamed("Beat dot")`, "the Beat dot switch");
    assert.equal(await switchState("Beat dot"), "false", "Beat dot did not flip offline");
    const noise = () =>
      evaluate<string>(`(() => {
        const panel = ${PANEL};
        if (!panel) return "no panel";
        const parts = [...panel.querySelectorAll("p, span, [role=status], [role=alert]")].filter((el) => !el.closest("[role=group][aria-label=Account]") && el.getClientRects().length);
        return parts.map((el) => el.textContent.trim()).filter((t) => /Checking|Loading|went wrong|Can.t reach|Try again|offline|\\u2026$/i.test(t)).join(" | ");
      })()`);
    assert.equal(await noise(), "", "error or waiting words on a row that does not talk to the server");
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await site.send("Network.setBlockedURLs", { urls: ["*/api/*"] });
    await load("#/settings");
    await until(`__p5.settled()`, "the panel after a reload with no server");
    assert.equal(await switchState("Beat dot"), "false", "Beat dot after a reload with no server");
    assert.equal(await noise(), "", "error or waiting words after the reload");
    await site.send("Network.setBlockedURLs", { urls: [] });
  });

  await check("P21 a signed-in phone that has not heard its account shows the signed-in circle with the person mark (CoS ruling 3)", async () => {
    for (const mark of ["u_probe123", "1"]) {
      await fresh("#/songs");
      await evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(mark)}); 0`);
      await site.send("Network.setBlockedURLs", { urls: ["*/api/*"] });
      const probe = await evaluate<string>(`fetch("/api/me", { cache: "no-store" }).then(() => "reached", () => "blocked")`);
      assert.equal(probe, "blocked", `the server is still reachable for mark ${js(mark)}`);
      await load("#/songs");
      await until(`!!${DOOR}?.getClientRects().length`, `the door with mark ${js(mark)}`, 8000);
      await sleep(600);
      const door = await evaluate<{ cls: string; text: string; person: boolean }>(`(() => {
        const el = ${DOOR};
        return { cls: el.className, text: el.textContent.trim(), person: !!el.querySelector(".settings-door-initial svg") };
      })()`);
      assert.ok(door.cls.split(" ").includes("is-signed-in") && door.person && door.text === "", `with leadSheetsSignedIn ${js(mark)} and no server the door is ${js(door)}, not the signed-in circle with the person mark`);
      await site.send("Network.setBlockedURLs", { urls: [] });
    }
  });

  await check("P13 four ways out, and motion", async () => {
    await fresh(SONG);
    for (const way of ["Close", "Escape", "dimmed", "Back"] as const) {
      await openPanel("a song");
      await closeBy(way);
      assert.equal(await hash(), SONG, `${way} left ${await hash()}, not the song`);
      assert.ok(await evaluate<boolean>(onSong()), `${way} did not show the song`);
    }
    await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await tap(DOOR, "the door");
    const moving = await evaluate<{ animations: number; style: string }>(`(() => { const panel = ${PANEL}; const s = panel ? getComputedStyle(panel) : null; return { animations: panel ? panel.getAnimations().length : -1, style: s ? s.animationName + " " + s.animationDuration + " " + s.transitionDuration : "" }; })()`);
    await until(`__p5.settled()`, "the panel");
    await closeBy("Escape");
    assert.ok(moving.animations > 0 || /[1-9]/.test(moving.style.split(" ").slice(1).join(" ")), `the panel does not slide in (${js(moving)})`);
    await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await tap(DOOR, "the door");
    const still = await evaluate<{ animations: number; style: string }>(`(() => { const panel = ${PANEL}; const s = panel ? getComputedStyle(panel) : null; return { animations: panel ? panel.getAnimations({ subtree: true }).length : -1, style: s ? s.animationName + " " + s.transitionDuration : "" }; })()`);
    await closeBy("Escape");
    await site.send("Emulation.setEmulatedMedia", { features: [] });
    assert.ok(still.animations === 0 && /^none 0s/.test(still.style), `with reduced motion the panel still moves (${js(still)})`);
  });

  await check("P14 plain words", async () => {
    await fresh("#/songs");
    await openPanel("My Songs");
    for (const [name, line] of Object.entries(HELP)) {
      const shown = await evaluate<string>(`(() => {
        const el = __p5.switchNamed(${js(name)}) ?? ${PANEL}?.querySelector('[role=radiogroup][aria-label=${js(name)}]');
        if (!el) return "(no control)";
        const described = __p5.descOf(el);
        if (described) return described;
        const row = el.closest("label, .settings-row, .settings-field, section");
        return row && row.textContent.includes(${js(line)}) ? ${js(line)} : "(no help line)";
      })()`);
      assert.equal(shown, line, `${name}'s help line`);
    }
    const size = () => evaluate<string>(`${PANEL}?.querySelector("[role=group][aria-label='Text size']")?.textContent.replace(/\\s+/g, " ").trim() ?? ""`);
    assert.match(await size(), /(^|\s)100%(\s|$)/, "Text size does not show 100%");
    await tap(`${PANEL}.querySelector("[aria-label='Larger text']")`, "A+");
    assert.match(await size(), /(^|\s)115%(\s|$)/, "one A+ does not show 115%");
    await closeBy("Escape");
  });

  await check("P15 the old address", async () => {
    await fresh("#/songs");
    await load("#/settings");
    await until(`__p5.settled()`, "the panel at #/settings", 5000);
    assert.ok(await evaluate<boolean>(`!!document.querySelector(".song-row") && !!${PANEL}`), "#/settings is not the panel over My Songs");
    await shot("panel-at-old-address");
    await closeBy("Close");
    assert.equal(await hash(), "#/songs", "closing #/settings did not land on My Songs");
    await load("#/settings?from=setlists");
    await until(`__p5.settled()`, "the panel at #/settings?from=setlists", 5000);
    assert.ok(await evaluate<boolean>(`document.querySelector(".nav-menu-panel [aria-current=page]")?.textContent.trim() === "Setlists"`), "#/settings?from=setlists is not over Setlists");
    await closeBy("Escape");
    assert.equal(await hash(), "#/setlists", "closing #/settings?from=setlists did not land on Setlists");
    await load("#/settings?from=nowhere");
    await until(`__p5.settled()`, "the panel at an unknown from", 5000);
    assert.ok(await evaluate<boolean>(`document.querySelector(".nav-menu-panel [aria-current=page]")?.textContent.trim() === "My Songs"`), "an unknown from is not over My Songs");
    await closeBy("Escape");
    await go("#/messages", `!!document.querySelector(".messages")`, "Messages");
    // The header Back arrow is gone (nav-hamburger): from Messages the way to Settings is the door.
    await evaluate(`${DOOR}.click()`);
    await until(`__p5.settled()`, "Settings from the door on Messages", 5000);
    assert.ok((await hash()).startsWith("#/settings"), `the door on Messages went to ${await hash()}`);
  });

  // ------------------------------------------------------------------------------------------ accounts

  const player = async (name: string, handle: string) => {
    const made = await passwordPlayer(base, origin, name, handle);
    const call = made.call.bind(made);
    made.call = (path, body, headers = {}) => call(path, body, { ...SHAPE, ...headers });
    const salt = (await made.call("/api/auth/password/salt", { handle })).body.salt as string;
    return Object.assign(made, { key: await passwordKey(PASSWORD, salt) });
  };
  type Player = Awaited<ReturnType<typeof player>>;
  /** Signs the phone in as `who` with their password and opens the app again, as a player would. */
  const pageAs = async (who: Player) => {
    const status = await evaluate<number>(
      `fetch("/api/auth/password/sign-in", { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: ${js(js({ handle: who.handle, key: who.key }))} }).then((r) => r.status)`,
    );
    assert.equal(status, 200, `${who.name} signs in on the phone`);
    await evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)})`);
    await load("#/songs");
    await until(`fetch("/api/me").then((r) => r.json()).then((b) => b.account?.userId === ${js(who.userId)})`, `${who.name} signed in`, 10000);
  };

  const ana = await player("Ana O'Neil", "anaoneil");
  const bo = await player("Bo Hart", "bohart");

  const SHEET = `document.querySelector(".account-sheet")`;
  /** The account sheet's step and the Sign out button's state, for a failure line. */
  const sheetState = () =>
    evaluate<string>(`(() => {
      const sheet = ${SHEET};
      if (!sheet) return "no account sheet";
      const out = __p5.button(sheet, "Sign out");
      return "account sheet data-step=" + (sheet.dataset.step ?? "(none)") + ", Sign out " + (out ? (out.disabled ? "disabled" : "enabled") : "not shown");
    })()`).catch((error: Error) => `sheet state unreadable: ${error.message.split("\n")[0]}`);
  /**
   * Re-pin (signin-move-songs fix round 1): `fresh` seeds SONGS with no account, so the first sign-in asks about them on the
   * account step in place of the account screen. Waits for that step and taps Not now (the songs stay on the phone), until
   * the account screen with Sign out shows.
   */
  const passMoveAsk = (what: string) =>
    until(
      `(() => { const sheet = ${SHEET}; if (sheet?.dataset.step !== "account") return false; const no = __p5.button(sheet, "Not now"); if (no) { if (!no.disabled) no.click(); return false; } return !!__p5.button(sheet, "Sign out"); })()`,
      `${what}: past the Move-songs ask`,
      15000,
    );
  /** Closes an account sheet left open, so a P9 failure stays in P9 and does not cover the Settings door for P3 and P11. */
  const closeAccountSheet = async () => {
    if (!(await evaluate<boolean>(`!!${SHEET}`).catch(() => false))) return;
    await evaluate(`(() => { const sheet = ${SHEET}; (__p5.button(sheet, "Close") ?? __p5.button(sheet, "✕"))?.click(); })()`).catch(() => {});
    await until(`!${SHEET}`, "the account sheet to close", 3000).catch(() => {});
    if (await evaluate<boolean>(`!!${SHEET}`).catch(() => false)) await key("Escape").catch(() => {});
    await until(`!${SHEET}`, "the account sheet to close", 3000).catch(() => {});
  };

  await check("P22 a late account reply that lands after Sign out does not put the account back on the sheet", async () => {
    try {
      await fresh("#/songs");
      await pageAs(ana);
      await doorOnScreen("My Songs, Ana signed in", { initial: "A" });
      await openPanel("My Songs, Ana signed in");
      await until(`/Signed in as Ana O'Neil/.test(${PANEL}?.textContent ?? "")`, "Ana in the Account group", 8000);
      // The order CI hit: the sheet's opening GET /api/me answers 20 ms after the Sign out reply.
      await evaluate(`(() => {
        const real = window.fetch;
        let held = [];
        window.__meLate = "waiting";
        window.fetch = function (input, init) {
          const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
          const reply = real.apply(this, arguments);
          // Re-pin (signin-flip-account): after Sign out the sign-in screen sends its own GET /api/me; one whose reply lands
          // after the release goes straight through instead of waiting for a release that already happened.
          if (path === "/api/me" && ((init && init.method) || "GET") === "GET") return reply.then((r) => new Promise((done) => (window.__meReleased ? done(r) : held.push(() => done(r)))));
          if (path !== "/api/auth/sign-out") return reply;
          return reply.then((r) => {
            setTimeout(() => { window.fetch = real; window.__meReleased = true; const go = held; held = []; go.forEach((each) => each()); window.__meLate = "answered " + go.length; }, 20);
            return r;
          });
        };
      })()`);
      await tap(`__p5.button(${PANEL}.querySelector("[role=group][aria-label=Account]"), "Account")`, "Account");
      await until(`!!${SHEET}`, "the account sheet");
      await until(`(() => { const out = __p5.button(${SHEET}, "Sign out"); if (!out || out.disabled) return false; out.click(); return true; })()`, "Sign out to be enabled", 15000);
      await until(`(window.__meLate ?? "").startsWith("answered")`, "the held account reply", 8000);
      assert.notEqual(await evaluate<string>(`window.__meLate`), "answered 0", "the sheet sent no GET /api/me before Sign out, so nothing was late");
      await sleep(500);
      // Re-pin (signin-flip-account): after Sign out the sign-in screen is a new sheet, which opens on "loading" first.
      await until(`${SHEET}?.dataset.step !== "loading"`, "the sign-in screen to finish opening", 8000);
      assert.equal(await evaluate<string>(`${SHEET}?.dataset.step ?? "(no sheet)"`), "start", `after the late reply: ${await sheetState()}`);
      assert.equal(await evaluate<number>(`fetch("/api/me").then((r) => r.status)`), 401, "the server still has Ana signed in");
      // Re-pin (signin-flip-account): no panel to read once signed out; the phone is on the sign-in screen, not Ana's panel.
      assert.ok(await evaluate<boolean>(WALLED), `after the late reply the phone is on the sign-in screen with no ✕, not Ana's panel (${await sheetState()})`);
    } finally {
      await closeAccountSheet();
    }
  });

  await check("P23 a 401 that answers the sheet's opening account call after a tap still signs the panel out", async () => {
    try {
      await fresh("#/songs");
      await pageAs(ana);
      await doorOnScreen("My Songs, Ana signed in", { initial: "A" });
      await openPanel("My Songs, Ana signed in");
      await until(`/Signed in as Ana O'Neil/.test(${PANEL}?.textContent ?? "")`, "Ana in the Account group", 8000);
      assert.equal((await ana.call("/api/auth/sign-out-everywhere", {})).status, 200, "Ana's other phone signs out everywhere");
      assert.equal(await evaluate<number>(`fetch("/api/me").then((r) => r.status)`), 401, "this phone's session is still alive on the server");
      await evaluate(`(() => {
        const real = window.fetch;
        let held = [];
        window.__heldMe = 0;
        window.__releaseMe = () => { window.fetch = real; const go = held; held = []; go.forEach((each) => each()); return go.length; };
        window.fetch = function (input, init) {
          const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
          const reply = real.apply(this, arguments);
          if (path !== "/api/me" || ((init && init.method) || "GET") !== "GET") return reply;
          window.__heldMe += 1;
          return reply.then((r) => new Promise((done) => held.push(() => done(r))));
        };
      })()`);
      await tap(`__p5.button(${PANEL}.querySelector("[role=group][aria-label=Account]"), "Account")`, "Account");
      await until(`!!${SHEET} && window.__heldMe >= 1`, "the account sheet and its held GET /api/me");
      await until(`(() => { const out = __p5.button(${SHEET}, "Delete account"); if (!out || out.disabled) return false; out.click(); return true; })()`, "Delete account", 8000);
      await until(`${SHEET}?.dataset.step === "delete"`, "the delete step", 5000);
      assert.notEqual(await evaluate<number>(`window.__releaseMe()`), 0, "the sheet sent no GET /api/me before the tap, so nothing was late");
      await sleep(500);
      await tap(`__p5.button(${SHEET}, "Cancel")`, "Cancel");
      await closeAccountSheet();
      await until(`__p5.buttons(${PANEL}?.querySelector("[role=group][aria-label=Account]")).join() === "Sign in"`, "the panel to show Sign in after the server answered 401", 5000).catch(async (error: Error) => {
        const rows = await evaluate<string>(`__p5.buttons(${PANEL}?.querySelector("[role=group][aria-label=Account]")).join()`).catch(() => "unreadable");
        throw new Error(`${error.message}: the panel still shows Ana signed in (Account buttons=${rows})`);
      });
      await until(`!!${SHEET} && !${SHEET}.querySelector(".account-close")`, "the session-ended sign-in screen, with no ✕, in front of the panel (session-end-keep-data)", 5000);
    } finally {
      await evaluate(`window.__releaseMe?.()`).catch(() => {});
      await closeAccountSheet();
    }
  });

  await check("P24 a stale 401 from the sheet's opening account call does not sign out a player who signed in after Sign out", async () => {
    try {
      await fresh("#/songs");
      await pageAs(ana);
      await doorOnScreen("My Songs, Ana signed in", { initial: "A" });
      await openPanel("My Songs, Ana signed in");
      await until(`/Signed in as Ana O'Neil/.test(${PANEL}?.textContent ?? "")`, "Ana in the Account group", 8000);
      await evaluate(`(() => {
        const real = window.fetch;
        let unsent = [];
        let unanswered = [];
        window.__heldMe = 0;
        window.__meStatus = [];
        window.__sendMe = () => { const go = unsent; unsent = []; go.forEach((each) => each()); return go.length; };
        window.__answerMe = () => { window.fetch = real; const go = unanswered; unanswered = []; go.forEach((each) => each()); return go.length; };
        window.fetch = function (input, init) {
          const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
          // Re-pin (signin-flip-account): only the sheet's opening call is held; after Sign out the sign-in screen is a new
          // sheet, whose own GET /api/me goes through so it can offer Sign in.
          if (path !== "/api/me" || ((init && init.method) || "GET") !== "GET" || window.__heldMe >= 1) return real.apply(this, arguments);
          window.__heldMe += 1;
          const self = this, args = arguments;
          return new Promise((sent) => unsent.push(sent)).then(() => real.apply(self, args)).then((r) => {
            window.__meStatus.push(r.status);
            return new Promise((done) => unanswered.push(() => done(r)));
          });
        };
      })()`);
      await tap(`__p5.button(${PANEL}.querySelector("[role=group][aria-label=Account]"), "Account")`, "Account");
      await until(`!!${SHEET} && window.__heldMe >= 1`, "the account sheet and its unsent GET /api/me");
      await passMoveAsk("Ana");
      await until(`(() => { const out = __p5.button(${SHEET}, "Sign out"); if (!out || out.disabled) return false; out.click(); return true; })()`, "Sign out", 15000);
      await until(`${SHEET}?.dataset.step === "start"`, "signed out", 8000);
      assert.notEqual(await evaluate<number>(`window.__sendMe()`), 0, "the sheet's GET /api/me was held");
      await until(`window.__meStatus.length >= 1`, "the server's answer to the held GET /api/me", 8000);
      assert.equal(await evaluate<number>(`window.__meStatus[0]`), 401, "the held GET /api/me reached the server after Sign out");
      await tap(`__p5.button(${SHEET}, "Sign in with a password")`, "Sign in with a password");
      await until(`${SHEET}?.dataset.step === "password"`, "the password step", 5000);
      await evaluate(`(() => {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        const fill = (input, value) => { set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); };
        fill(${SHEET}.querySelector("input[autocomplete=username]"), ${js(bo.handle)});
        fill(${SHEET}.querySelector("input[type=password]"), ${js(PASSWORD)});
      })()`);
      await until(`(() => { const out = __p5.button(${SHEET}, "Sign in"); if (!out || out.disabled) return false; out.click(); return true; })()`, "Sign in", 8000);
      // Re-pin (signin-flip-account): signed in from the sign-in screen, the sheet closes and the app opens for Bo.
      await until(`localStorage.getItem("leadSheetsSignedIn") === ${js(bo.userId)} && !!document.querySelector(".shell-header")`, "Bo signed in, the app open", 30000);
      assert.notEqual(await evaluate<number>(`window.__answerMe()`), 0, "the stale 401 was still unanswered");
      await sleep(2500);
      const state = await evaluate<string>(`"sheet step=" + (${SHEET}?.dataset.step ?? "(no sheet)") + ", sheet says Bo=" + /Bo Hart/.test(${SHEET}?.textContent ?? "") + ", mark=" + localStorage.getItem("leadSheetsSignedIn")`);
      console.log("P24 info: " + state + ", bo=" + bo.userId);
      assert.equal(await evaluate<string | null>(`localStorage.getItem("leadSheetsSignedIn")`), bo.userId, `the stale 401 signed Bo out on this phone (${state})`);
      assert.equal(await evaluate<number>(`fetch("/api/me").then((r) => r.status)`), 200, "the server still has Bo signed in");
    } finally {
      await evaluate(`(window.__sendMe?.(), window.__answerMe?.())`).catch(() => {});
      await closeAccountSheet();
    }
  });

  await check("P9 shared phone", async () => {
    let done = false;
    try {
      await fresh("#/songs");
      await pageAs(ana);
      await doorOnScreen("My Songs, Ana signed in", { initial: "A" });
      await openPanel("My Songs, Ana signed in");
      await until(`/Signed in as Ana O'Neil/.test(${PANEL}?.textContent ?? "")`, "Ana in the Account group", 8000);
      await shot("panel-over-list-signed-in");
      await tap(`__p5.radio("Chords", "Nashville")`, "Nashville");
      await tap(`${PANEL}.querySelector("[aria-label='Transpose default down']")`, "Transpose down");
      await tap(`__p5.switchNamed("Metronome sound")`, "Metronome sound");
      const phoneWide = async () => ({ theme: await evaluate<string | null>(`localStorage.getItem("leadSheetsTheme")`), sound: await switchState("Metronome sound") });
      const anaPhone = await phoneWide();
      const transpose = () => evaluate<string>(`${PANEL}?.querySelector("[role=group][aria-label=Transpose]")?.textContent.replace(/[^0-9+\\-−]/g, "") ?? ""`);
      assert.equal(await evaluate<string>(`__p5.checkedRadio("Chords")`), "Nashville", "Ana's Chords");
      assert.match(await transpose(), /^[−-]1$/, "Ana's Transpose");
      await tap(`__p5.button(${PANEL}.querySelector("[role=group][aria-label=Account]"), "Account")`, "Account");
      await until(`!!document.querySelector(".account-sheet")`, "the account sheet");
      await passMoveAsk("Ana");
      // Sign out is disabled while the sheet is busy (src/account.tsx), and a click on a disabled button does nothing.
      // So click it only once it shows and is enabled, both checked in the same turn as the click.
      await until(`(() => { const out = __p5.button(${SHEET}, "Sign out"); if (!out || out.disabled) return false; out.click(); return true; })()`, "Sign out to be enabled", 15000).catch(async (error: Error) => {
        throw new Error(`${error.message} (${await sheetState()})`);
      });
      await until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "signed out", 8000).catch(async (error: Error) => {
        throw new Error(`${error.message} (${await sheetState()}): REAL-RACE Sign out was clicked while enabled, and the sheet did not stay signed out`);
      });
      // Re-pin (signin-flip-account): the signed-out middle is gone. After Sign out the phone is on the sign-in screen, with
      // no ✕ to close it and nothing of the app (no panel, no door) behind it; Ana's theme stays on the phone.
      await until(WALLED, "the sign-in screen after Sign out", 8000);
      assert.equal(await evaluate<boolean>(`!!document.querySelector(".account-sheet .account-close")`), false, "after Sign out the sign-in screen has no ✕");
      assert.equal(await evaluate<boolean>(`!!document.querySelector(".shell-header") || !!${PANEL}`), false, "after Sign out nothing of the app shows behind the sign-in screen");
      assert.equal(await evaluate<string | null>(`localStorage.getItem("leadSheetsTheme")`), anaPhone.theme, "signing out changed the theme kept for the phone");
      await pageAs(bo);
      await openPanel("My Songs, Bo signed in");
      await until(`/Signed in as Bo Hart/.test(${PANEL}?.textContent ?? "")`, "Bo in the Account group", 8000);
      assert.equal(await evaluate<string>(`__p5.checkedRadio("Chords")`), "Chords", "Bo sees Ana's Chords");
      assert.match(await transpose(), /^0$/, "Bo sees Ana's Transpose");
      assert.deepEqual(await phoneWide(), anaPhone, "Bo's phone-wide settings differ from Ana's");
      await closeBy("Escape");
      done = true;
    } finally {
      await closeAccountSheet();
      // P3 and P11 (signed in) need Bo signed in, which a P9 failure after the server sign-out leaves undone.
      if (!done) await pageAs(bo).catch(() => {});
    }
  });

  await check("P3 nothing lost (signed in)", async () => {
    await go("#/songs", `!!document.querySelector(".song-row")`, "My Songs");
    await openPanel("My Songs, signed in");
    await until(`/Signed in as/.test(${PANEL}?.textContent ?? "")`, "the signed-in Account group", 8000);
    const lost: string[] = [];
    for (const row of SETTINGS_TABLE.filter((each) => each.signedIn !== false)) {
      if (!(await evaluate<boolean>(`(() => { const panel = ${PANEL}; if (!panel) return false; return ${row.find}; })()`))) lost.push(`${row.setting} (${row.control})`);
    }
    assert.deepEqual(lost, [], `not in the panel: ${lost.join(", ")}`);
    await closeBy("Escape");
  });

  await check("P11 sizes (signed in)", async () => {
    for (const width of [360, 390]) await sizes(width, "signed in");
    await tablet("signed in");
  });

  await check("P16 the song header title is whole or not shown (signed in)", async () => {
    await songTitle("signed in");
  });

  // ------------------------------------------------------------------------------------------ a band and a live gig

  const ok = (reply: { status: number; body: Record<string, any> }, what: string) => {
    assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
    return reply.body;
  };
  const CHARTS = [
    "{title: Porch Light Waltz}\n{artist: The Porch Lamps}\n{key: G}\n{tempo: 92}\n[G]Porch light [C]on, the [D]screen door [G]sings",
    "{title: Cold Brew Shuffle}\n{artist: The Porch Lamps}\n{key: A}\n{tempo: 118}\n[A]Up before the [D]sun, the [E]kettle's [A]done",
  ];
  const TITLES = ["Porch Light Waltz", "Cold Brew Shuffle"];
  let setupError = "";
  let lee = null as unknown as Player;
  let sam = null as unknown as Player;
  let bandId = "";
  let gigId = "";
  const songIds: string[] = [];
  let planned: Record<string, any> = {};
  try {
  lee = await player("Lee O'Brien", "leeobrien");
  sam = await player("Sam Rivera", "samrivera");
  bandId = ok(await lee.call("/api/bands/create", { name: "The Porch Lamps" }), "Lee makes a band").bandId as string;
  const code = ok(await lee.call("/api/codes", { kind: "band", bandId }), "Lee's invite").code as string;
  ok(await sam.call("/api/bands/join", { code }), "Sam joins");
  for (const chordpro of CHARTS) songIds.push(ok(await lee.call("/api/bands/library/share-song", { bandId, song: { chordpro }, choice: "public", localId: null }), "Lee shares a song").songId as string);
  const setlistId = ok(await lee.call("/api/bands/library/share-setlist", { bandId, name: "Tonight", songIds, tags: [], choice: "public", localId: null }), "Lee shares the set").setlistId as string;
  const day = new Date();
  const today = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  gigId = `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
  planned = ok(await lee.call("/api/bands/gig/plan", { bandId, setlistId, gigId, name: "Porch night", date: today, lineup: [lee.userId, sam.userId], leader: lee.userId, backup: null }), "Lee plans the gig");

  await fresh("#/songs");
  await pageAs(sam);
  } catch (error) {
    setupError = `the band was not set up: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`;
  }

  await check("P1 a door on a band page", async () => {
    assert.ok(!setupError, setupError);
    await go(`#/band/${bandId}`, `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})?.dataset.view === "band"`, "the band page");
    await doorOpensOver("a band page", { initial: "S" });
  });
  await check("P17 Escape closes the panel over Plan gig", async () => {
    assert.ok(!setupError, setupError);
    await go(`#/band/${bandId}/plan/${gigId}`, `!!document.querySelector(".plan-gig")`, "Plan gig");
    await openPanel("Plan gig");
    await closeBy("Escape");
    assert.ok(await evaluate<boolean>(`!!document.querySelector(".plan-gig")`), "Plan gig stays on screen after Escape closes the panel");
  });
  await check("P18 Escape closes only the panel, a half-typed band note stays", async () => {
    assert.ok(!setupError, setupError);
    const trio = ok(await sam.call("/api/bands/create", { name: "Sam's Trio" }), "Sam makes a band").bandId as string;
    const chordpro = "{title: Harbor Lights}\n{artist: Sam's Trio}\n{key: D}\n[D]Harbor lights are [G]calling [A]home";
    const harbor = ok(await sam.call("/api/bands/library/share-song", { bandId: trio, song: { chordpro }, choice: "public", localId: null }), "Sam shares a song").songId as string;
    const box = `document.querySelector(".song-notes textarea[aria-label='Note for the band']")`;
    const draft = "Half-typed: bridge goes to the four";
    const where = `#/band/${trio}/song/${harbor}`;
    await go(`#/band/${trio}?s=songs`, `!!document.querySelector(".band-page") && !document.querySelector(".band-page").textContent.includes("Loading")`, "Sam's band page");
    await sleep(500);
    await go(where, onSong("Harbor Lights"), "Sam's band song");
    const row = `[...document.querySelectorAll(".sheet button")].find((b) => b.textContent.trim().startsWith("Song info"))`;
    await until(`!!${row}`, "the Song info row");
    if ((await evaluate<string | null>(`${row}.getAttribute("aria-expanded")`)) !== "true") await tap(row, "Song info");
    const add = `[...(document.querySelector(".song-notes")?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Add a note")`;
    await until(`!!${add}`, "Add a note");
    await tap(add, "Add a note");
    await until(`!!${box}`, "the note box");
    await evaluate(`(() => {
      const el = ${box};
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, ${js(draft)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await sleep(150);
    await openPanel("a band song with a note half typed");
    assert.equal(await evaluate<string | null>(`${box}?.value ?? null`), draft, "the note box still holds the draft while Settings is open");
    await closeBy("Escape");
    assert.equal(await hash(), where, "Escape leaves the address of the band song");
    const kept = await evaluate<string | null>(`${box}?.value ?? null`);
    assert.equal(kept, draft, `Escape that closed Settings left the note box holding ${js(kept)}, not the half-typed note`);
    // A control in the panel that removes itself drops focus to the page, and Escape must still reach only the panel.
    await openPanel("a band song with a note half typed, focus on the page");
    await evaluate(`(document.activeElement instanceof HTMLElement && document.activeElement.blur(), 0)`);
    assert.ok(await evaluate<boolean>(`document.activeElement === document.body`), "focus is on the page before Escape");
    await closeBy("Escape");
    assert.equal(await hash(), where, "Escape with focus on the page leaves the address of the band song");
    const keptToo = await evaluate<string | null>(`${box}?.value ?? null`);
    assert.equal(keptToo, draft, `Escape with focus on the page left the note box holding ${js(keptToo)}, not the half-typed note`);
    // A sheet opened from the panel still closes alone on Escape, the panel waits for a second Escape, and the note under
    // both keeps its draft through each Escape.
    await openPanel("a band song, for the sheets the panel opens");
    const sheet = `document.querySelector("[role=dialog][aria-modal=true]")`;
    for (const name of ["Connection", "Account", "Friends"]) {
      await tap(`[...${PANEL}.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith(${js(name)}))`, `the ${name} row`);
      await until(`!!${sheet}`, `the ${name} sheet`);
      await key("Escape");
      await until(`!${sheet}`, `the ${name} sheet to close on Escape`, 4000);
      assert.ok(await panelOpen(), `the panel stays open after Escape closed the ${name} sheet`);
      const underSheet = await evaluate<string | null>(`${box}?.value ?? null`);
      assert.equal(underSheet, draft, `Escape that closed the ${name} sheet left the note box holding ${js(underSheet)}, not the half-typed note`);
    }
    await closeBy("Escape");
    assert.equal(await hash(), where, "the second Escape leaves the address of the band song");
    const keptLast = await evaluate<string | null>(`${box}?.value ?? null`);
    assert.equal(keptLast, draft, `the Escape after the sheets left the note box holding ${js(keptLast)}, not the half-typed note`);
  });
  await check("P1 a door on a band song", async () => {
    assert.ok(!setupError, setupError);
    await go(`#/band/${bandId}/song/${songIds[0]}`, `location.hash.includes("/song/") && !!document.querySelector(".shell-header")`, "the band song");
    await sleep(800);
    await doorOpensOver("a band song", { initial: "S" });
  });

  type Sock = { ws: WebSocket; heard: string[] };
  const openSock = async (who: Player) => {
    const ws = new WebSocket(who.socketUrl(bandId), { headers: { origin, cookie: who.cookie } } as unknown as string[]);
    const sock: Sock = { ws, heard: [] };
    ws.addEventListener("message", (event) => typeof event.data === "string" && sock.heard.push(event.data));
    for (const end = Date.now() + 5000; !sock.heard.some((m) => m.includes('"hello"')) && Date.now() < end; ) await sleep(50);
    assert.ok(sock.heard.some((m) => m.includes('"hello"')), `${who.name}'s socket greeted by the Room`);
    return sock;
  };
  let leeSock: Sock | null = null;
  let leeSite: Awaited<ReturnType<typeof openSite>> | null = null;
  let gigLive = false;
  const onLee = <T>(expression: string) => leeSite!.evaluate<T>(expression);
  const untilLee = async (expression: string, what: string, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await onLee<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what} on Lee's phone at ${await onLee<string>("location.hash")}`);
  };
  const stripWords = () => evaluate<string>(`document.querySelector(".gig-strip")?.textContent.trim() ?? ""`);
  const gigView = `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
  try {
    assert.ok(!setupError, setupError);
    // Lee leads from a second phone running the app, so the band clock and the move come from a real leader.
    leeSite = await openSite(root, "check-settings-panel-leader", undefined, ["--autoplay-policy=no-user-gesture-required"]);
    await leeSite.send("Page.enable");
    await leeSite.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE });
    await leeSite.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
    await leeSite.send("Page.navigate", { url: `${origin}/#/songs` });
    // Re-pin (signin-flip-account): Lee's phone is new, so it opens on the sign-in screen until he signs in.
    await untilLee(`document.readyState === "complete" && ${WALLED}`, "the sign-in screen on Lee's new phone");
    const status = await onLee<number>(
      `fetch("/api/auth/password/sign-in", { method: "POST", headers: { "content-type": "application/json", "X-Song-Shape": "chordpro" }, body: ${js(js({ handle: lee.handle, key: lee.key }))} }).then((r) => r.status)`,
    );
    assert.equal(status, 200, "Lee signs in on his phone");
    await onLee(`localStorage.setItem("leadSheetsSignedIn", ${js(lee.userId)})`);
    await leeSite.send("Page.reload");
    await untilLee(`document.readyState === "complete" && !!document.querySelector(".shell-header")`, "the app after signing in");
    await onLee(`location.hash = ${js(`#/gig/${bandId}/${gigId}`)}`);
    await untilLee(`!!${gigView} && !${gigView}.textContent.includes("Loading")`, "the gig view");
    if (await onLee<boolean>(`!!__p5.button(${gigView}, "Get ready")`)) {
      await onLee(`__p5.button(${gigView}, "Get ready").click()`);
      await untilLee(`!!${gigView}?.querySelector(".gig-count")`, "tonight's set");
    }
    await untilLee(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Hold to start the gig")`, "Hold to start");
    await onLee(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Hold to start the gig").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`);
    for (const end = Date.now() + 15000; Date.now() < end; await sleep(200)) {
      if (await onLee<boolean>(`!!document.querySelector(".gig-question")`)) await onLee(`document.querySelectorAll(".gig-question button")[1].click()`);
      if ((await lee.call("/api/bands/gig/open", { bandId, gigId })).body.gig?.status === "live") break;
    }
    assert.equal((await lee.call("/api/bands/gig/open", { bandId, gigId })).body.gig?.status, "live", "Lee's phone starts the gig");
    await onLee(`location.hash = ${js(`#/gig/${bandId}/${gigId}/0`)}`);
    await untilLee(onSong(TITLES[0]), "Lee's gig sheet");

    await go(`#/gig/${bandId}/${gigId}`, `!!${gigView} && !${gigView}.textContent.includes("Loading")`, "the gig view");
    if (await evaluate<boolean>(`!!__p5.button(${gigView}, "Get ready")`)) {
      await evaluate(`__p5.button(${gigView}, "Get ready").click()`);
      await until(`!!${gigView}?.querySelector(".gig-count")`, "tonight's set on Sam's phone", 15000);
    }
    await evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await until(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Live")`, "Join gig on Sam's strip", 15000);
    await evaluate(`[...document.querySelectorAll(".gig-strip button")].find((b) => b.textContent.trim() === "Live").click()`);
    // In the gig means this phone asked the Room to join it. "Getting the setlist" has no Live button and no question up yet either.
    const joined = `(window.__sent ?? []).some((text) => text.includes('"join-gig"'))`;
    for (const end = Date.now() + 15000; Date.now() < end && !(await evaluate<boolean>(joined)); await sleep(150)) {
      if (await evaluate<boolean>(`!!document.querySelector(".gig-question")`)) await evaluate(`document.querySelectorAll(".gig-question button")[1].click()`);
    }
    assert.ok(await evaluate<boolean>(joined), `Sam's phone never joined the gig (${await stripWords()})`);
    await go(`#/gig/${bandId}/${gigId}/0`, onSong(TITLES[0]), "the gig sheet at the first song");
    for (const end = Date.now() + 40000; /Syncing|answering/.test(await stripWords()) && Date.now() < end; ) await sleep(250);
    assert.ok(!/Syncing|answering/.test(await stripWords()), `Sam's phone never synced with Lee's (${await stripWords()})`);
    leeSock = await openSock(lee);
    leeSock.ws.send(js({ kind: "join-gig", gigId }));
    gigLive = true;
  } catch (error) {
    console.log(`     the gig did not start: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }

  await check("P1 a door on the gig sheet", async () => {
    assert.ok(await evaluate<boolean>(onSong(TITLES[0])), "the gig sheet is not up");
    await doorOpensOver("the gig sheet", { initial: "S" });
  });

  await check("P8 the band moves under it", async () => {
    assert.ok(leeSock && leeSite && gigLive, "the gig is not live");
    assert.ok(await evaluate<boolean>(onSong(TITLES[0])), "the gig sheet is not on the first song");
    await openPanel("the gig sheet");
    await shot("panel-over-gig-sheet-signed-in");
    const heardFrom = leeSock.heard.length;
    const sentFrom = await evaluate<number>(`__sent.length`);
    const callsFrom = await evaluate<number>(`__calls.length`);
    const leeKept = await onLee<string | null>(`localStorage.getItem("leadSheetsMetronome")`);
    await tap(`__p5.switchNamed("Metronome sound")`, "Metronome sound on the gig sheet");
    await tap(`__p5.radio("Dot sync", "On")`, "Dot sync On on the gig sheet");
    const next = `document.querySelector('[data-stage-bar] [aria-label="Next song"]')`;
    await untilLee(`!!${next} && !${next}.disabled`, "Next on the stage bar");
    await onLee(`${next}.click()`);
    await untilLee(onSong(TITLES[1]), "the next song on the leader's sheet", 5000);
    await until(onSong(TITLES[1]), "the next song under the panel", 10000);
    assert.ok(await panelOpen(), "the panel closed when the song under it changed");
    await sleep(800);
    assert.ok(await panelOpen(), "the panel closed after the song under it changed");
    await closeBy("Close");
    assert.ok(await evaluate<boolean>(onSong(TITLES[1])), "closing the panel does not show the new song");
    const mine = /"(sound|indicator|syncMode)"/;
    const heard = leeSock.heard.slice(heardFrom).filter((m) => mine.test(m));
    const sent = (await evaluate<string[]>(`__sent.slice(${sentFrom})`)).filter((m) => mine.test(m));
    const calls = (await evaluate<{ url: string; body: string }[]>(`__calls.slice(${callsFrom})`)).filter((c) => mine.test(c.body));
    assert.deepEqual([heard, sent, calls], [[], [], []], "the member's settings left the phone");
    assert.equal(await onLee<string | null>(`localStorage.getItem("leadSheetsMetronome")`), leeKept, "the leader's own metronome settings changed");
  });

  /** Lee moves the band with Next or Previous on the stage bar, and Lee's own sheet shows it. */
  const leeMoves = async (label: "Next song" | "Previous song", title: string) => {
    const button = `document.querySelector('[data-stage-bar] [aria-label="${label}"]')`;
    await untilLee(`!!${button} && !${button}.disabled`, `${label} on the stage bar`);
    await onLee(`${button}.click()`);
    await untilLee(onSong(title), `${title} on the leader's sheet`, 5000);
  };

  await check("P8b with Settings closed the member follows the leader's songs, back and on again", async () => {
    assert.ok(!(await panelOpen()), "Settings is open");
    await leeMoves("Previous song", TITLES[0]);
    await until(onSong(TITLES[0]), "the first song on the member's sheet", 10000);
    await leeMoves("Next song", TITLES[1]);
    await until(onSong(TITLES[1]), "the second song on the member's sheet", 10000);
  });

  await check("P8c a song change just as Settings opens reaches the member: Settings stays open and closing it shows the new song", async () => {
    for (const [label, title] of [["Previous song", TITLES[0]], ["Next song", TITLES[1]]] as const) {
      await Promise.all([leeMoves(label, title), openPanel("the gig sheet")]);
      await until(onSong(title), `${title} under the panel`, 10000);
      await settle(evaluate, ".settings-panel");
      assert.ok(await panelOpen(), "the panel closed when the song under it changed");
      await closeBy("Close");
      assert.ok(await evaluate<boolean>(onSong(title)), `closing the panel does not show ${title}`);
    }
  });

  await leeSite?.close().catch(() => null);
  leeSock?.ws.close();
  if (!setupError) await lee.call("/api/bands/gig/end", { bandId, gigId }).catch(() => null);

  const errors = await evaluate<string[]>("window.__errors ?? []");
  await check("no page errors", () => assert.deepEqual(errors, [], errors.join("; ")));

  // Learn this song left the main script so check:song-import perf 1 holds with the panel in (CoS ruling, DECISIONS.md).
  // Its code loads on the first tap of Learn by listen; these two cases stand where the sheet waits for it, as
  // check:song-import does for Import files.
  const LEARN = `document.querySelector(".learn[role=dialog]")`;
  const LISTEN = `[...document.querySelectorAll("[role=dialog] .learn-row button")].find((b) => b.textContent.trim().startsWith("Learn by listen"))`;
  const learnByListen = async () => {
    await until(`!!document.querySelector("[aria-label='Scroll settings']")`, "the Scroll caret", 15000);
    await evaluate(`document.querySelector("[aria-label='Scroll settings']").click()`);
    await until(`!!__p5.button(document.querySelector("[role=dialog]"), "Learn this song")`, "the Scroll sheet");
    await evaluate(`__p5.button(document.querySelector("[role=dialog]"), "Learn this song").click()`);
    await until(`!!${LISTEN}`, "Learn by listen in the Learn chooser");
    await evaluate(`${LISTEN}.click()`);
  };
  const learnOpens = async (what: string) => {
    await until(`!!${LEARN}?.querySelector("button[aria-label='Listen with the mic']")`, what, 15000);
    await evaluate(`__p5.button(${LEARN}, "Cancel").click()`);
    await until(`!${LEARN}`, "Cancel to close Learn this song");
  };
  /** The note's Close keeps the 44 px hit box at both phone widths. */
  const closeFits = async (scope: string) => {
    for (const width of [360, 390]) {
      await viewport(width);
      const box = await boxOf(`__p5.button(${scope}, "Close")`);
      assert.ok(box && box.width >= 44 && box.height >= 44, `Close on the note is ${box ? `${box.width} x ${box.height}` : "missing"} at ${width} px, under the 44 px hit box`);
    }
    await viewport(360);
  };

  await check("P19 when Learn this song's code cannot load, it says why, Escape and Close return to the song, and the next tap opens the sheet", async () => {
    await fresh(SONG);
    await site.send("Network.enable");
    await site.send("Network.setBypassServiceWorker", { bypass: true });
    await site.send("Network.setBlockedURLs", { urls: ["*learn-song-*.js"] });
    try {
      await load(SONG);
      await until(onSong(), "the song");
      await learnByListen();
      const words = "Learn this song couldn't load. Check your connection and try again.";
      await until(`(document.querySelector("[role=alertdialog]")?.textContent ?? "").includes(${js(words)})`, "the words for code that cannot load");
      assert.equal(await evaluate<boolean>(`!!document.querySelector(".missing")`), false, "the page itself stays up");
      await closeFits(`document.querySelector("[role=alertdialog]")`);
      await key("Escape");
      await until(`!document.querySelector("[role=alertdialog]") && location.hash === ${js(SONG)} && ${onSong()}`, "Escape to leave the note for the song");
      await learnByListen();
      await until(`(document.querySelector("[role=alertdialog]")?.textContent ?? "").includes(${js(words)})`, "the words again on the next tap");
      await tap(`__p5.button(document.querySelector("[role=alertdialog]"), "Close")`, "Close on the note");
      await until(`!document.querySelector("[role=alertdialog]") && location.hash === ${js(SONG)} && ${onSong()}`, "the song again");
    } finally {
      await site.send("Network.setBlockedURLs", { urls: [] });
      await site.send("Network.setBypassServiceWorker", { bypass: false });
    }
    await learnByListen();
    await learnOpens("Learn this song on the next tap");
  });

  await check("P20 when Learn this song's code is slow to arrive, it says it is opening, Escape and Close return to the song, and the next tap opens the sheet", async () => {
    await fresh(SONG);
    await site.send("Network.enable");
    await site.send("Network.setBypassServiceWorker", { bypass: true });
    await site.send("Fetch.enable", { patterns: [{ urlPattern: "*learn-song-*.js", requestStage: "Request" }] });
    try {
      await load(SONG);
      await until(onSong(), "the song");
      await learnByListen();
      await until(`(document.querySelector("[role=status]")?.textContent ?? "").includes("Opening Learn this song…")`, "a note that Learn this song is on its way");
      assert.equal(await evaluate<boolean>(`!!${LEARN} || !!document.querySelector("[role=alertdialog]")`), false, "neither the sheet nor its couldn't-load words yet");
      await closeFits(`document.querySelector(".song-data")`);
      await key("Escape");
      await until(`!document.querySelector(".song-data") && location.hash === ${js(SONG)} && ${onSong()}`, "Escape to leave the note for the song");
      await learnByListen();
      await until(`(document.querySelector("[role=status]")?.textContent ?? "").includes("Opening Learn this song…")`, "the opening note again on the next tap");
      await tap(`__p5.button(document.querySelector(".song-data"), "Close")`, "Close on the note");
      await until(`!document.querySelector(".song-data") && location.hash === ${js(SONG)} && ${onSong()}`, "the song again");
    } finally {
      await site.send("Fetch.disable");
      await site.send("Network.setBypassServiceWorker", { bypass: false });
    }
    await learnByListen();
    await learnOpens("Learn this song once its code arrives");
  });
} finally {
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("check:settings-panel passed");
