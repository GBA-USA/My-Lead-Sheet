/**
 * Quick lyric edit: cases L1 to L24, L7b, and guards G1 to G3.
 * Drives the built app in headless Chrome (360 x 740 default, plus L19 across 360, 390, 768, 1024, 1280, 1440 px)
 * with touch emulation on, real touch events (with explicit event-clock timestamps), and a real Worker for L12, L13, L14 and L7.
 * Set LYRIC_EDIT_SHOTS to a directory path to save 360 px light and dark screenshots.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import type { ChartLine, ChartSection, Song } from "../src/types.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { chordAnchors, type Row } from "./chord-anchors.ts";
import { openSite, type Site } from "./chrome.ts";
import { leaveScreen } from "./nav-shell.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.LYRIC_EDIT_SHOTS;
const js = (value: unknown) => JSON.stringify(value);

/** Optional: CHECK_CPU_THROTTLE=4 slows the page's CPU 4 times from its first load on. Unset (CI), nothing is slowed. */
const cpuThrottle = Number(process.env.CHECK_CPU_THROTTLE || 1);
if (!(cpuThrottle >= 1)) throw new Error(`CHECK_CPU_THROTTLE must be a number of 1 or more, not ${process.env.CHECK_CPU_THROTTLE}`);
if (cpuThrottle > 1) console.log(`CPU throttling: ${cpuThrottle}x`);

/** The same tab, slowed by `cpuThrottle`. Set again after each load, since a load can move the tab to a new process. */
async function slowed(site: Site): Promise<Site> {
  if (cpuThrottle === 1) return site;
  const slow = () => site.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  await slow();
  return {
    ...site,
    send: async (method, params) => {
      const reply = await site.send(method, params);
      if (method === "Page.navigate" || method === "Page.reload") await slow();
      return reply;
    },
  };
}

/** Baseline line count of src/App.tsx at the start of this cook (guard G3). */
const APP_LINE_LIMIT = 483;
const SEED = 20261202;
const PROP_COUNT = 500;
const REVIEW_WIDTHS = [360, 390, 768, 1024, 1280, 1440] as const;

const ASK = "Save this as your version?";
const SWITCH_HINT = "Switch to Chords to edit";
const EDITOR_NOTE = "You are editing the Original. Your version keeps its own words and chords.";

// -----------------------------------------------------------------------------
// Pure module bundles (quick-edit loaded inside try so commit 1 fails cleanly)
// -----------------------------------------------------------------------------
const fakeStore = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => fakeStore.get(key) ?? null,
    setItem: (key: string, value: string) => void fakeStore.set(key, String(value)),
    removeItem: (key: string) => void fakeStore.delete(key),
    get length() {
      return fakeStore.size;
    },
    key: (index: number) => [...fakeStore.keys()][index] ?? null,
  },
});

type CoreMod = typeof import("../src/chordpro.ts") &
  typeof import("../src/storage.ts") &
  typeof import("../src/song-version.ts") &
  typeof import("../src/chart-fit.ts") &
  typeof import("../src/data-kinds.ts") &
  typeof import("../src/song-text.ts");

const coreBuilt = await bundle({
  stdin: {
    contents: [
      'export * from "./src/chordpro.ts";',
      'export * from "./src/storage.ts";',
      'export * from "./src/song-version.ts";',
      'export * from "./src/chart-fit.ts";',
      'export * from "./src/data-kinds.ts";',
      'export * from "./src/song-text.ts";',
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  loader: { ".json": "json" },
  logLevel: "silent",
});
const core = (await import(
  `data:text/javascript;base64,${Buffer.from(coreBuilt.outputFiles[0].text).toString("base64")}`
)) as CoreMod;

type QuickEditMod = {
  retypeLine?: (line: ChartLine, nextLyrics: string) => ChartLine;
  editSongChart?: (song: Song, edit: { section: number; line: number; lyrics: string }) => string | null;
};

let quickEdit: QuickEditMod | null = null;
let quickEditMissing = "the line-retype function does not exist yet";
if (existsSync(join(root, "src", "quick-edit-model.ts"))) {
  try {
    const built = await bundle({
      entryPoints: [join(root, "src", "quick-edit-model.ts")],
      bundle: true,
      write: false,
      format: "esm",
      platform: "neutral",
      logLevel: "silent",
    });
    quickEdit = (await import(
      `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`
    )) as QuickEditMod;
    if (typeof quickEdit.retypeLine !== "function") {
      quickEditMissing = "src/quick-edit-model.ts does not export retypeLine";
      quickEdit = null;
    }
  } catch (error) {
    quickEditMissing = `src/quick-edit-model.ts failed to bundle (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`;
  }
}

// -----------------------------------------------------------------------------
// Made-up test songs (seeded via real songToStored)
// -----------------------------------------------------------------------------
const MAIN_ID = 901;
const COPY_ID = 902;
const PLAIN_ID = 903;
const SETLIST_ID = 910;

/** Build a chord row by exact columns: G over Paper (0), D/F# over on (12), Em over tide (24). */
function chordRowAt(placed: [string, number][]): string {
  let row = "";
  for (const [chord, at] of placed) row = row.padEnd(at) + chord;
  return row;
}

const ORIG_LYRICS = "Paper boats on a silver tide";
const ORIG_CHORDS = chordRowAt([
  ["G", ORIG_LYRICS.indexOf("Paper")],
  ["D/F#", ORIG_LYRICS.indexOf("on")],
  ["Em", ORIG_LYRICS.indexOf("tide")],
]);
const TYPED_LYRICS = "Paper boats on a old silver tide";
const TYPED_CHORDS = "G           D/F#            Em";
const TRANSPOSED_TYPED_CHORDS = "A           E/G#            F#m";
const DELETED_LYRICS = "Paper boats silver tide";
const DELETED_CHORDS = "G           D/F#   Em";
const LYRIC_ONLY = "Drifting past the lantern light";
const BAR_ROW = "| G | D/F# | Em | C |";
const NOTE_ROW = "Soft picking through the verse";

const LONG_LYRICS = "Lanterns glow along the harbor wall beside the quiet pine";
const LONG_CHORDS = chordRowAt([
  ["C", LONG_LYRICS.indexOf("Lanterns")],
  ["G", LONG_LYRICS.indexOf("harbor")],
  ["D", LONG_LYRICS.indexOf("quiet")],
]);

const VERSE2_LYRICS = "Wooden oars against the stone";
const VERSE2_CHORDS = chordRowAt([
  ["C", VERSE2_LYRICS.indexOf("Wooden")],
  ["G", VERSE2_LYRICS.indexOf("against")],
  ["D", VERSE2_LYRICS.indexOf("stone")],
]);

function makeSong(id: number, title: string, copy?: Song["copy"]): Song {
  const extraVerses: ChartSection[] = Array.from({ length: 5 }, (_, i) => ({
    heading: `Verse ${i + 3}`,
    lines: [
      { chords: VERSE2_CHORDS, lyrics: `${VERSE2_LYRICS} ${i + 3}` },
      { lyrics: `Quiet ripples fade away ${i + 3}` },
    ],
  }));
  return {
    ref: core.localRef(id),
    id,
    title,
    artist: "Harbor Trio",
    keyLabel: "G major",
    keyRoot: "G",
    keyMode: "major",
    keyNote: "",
    tempo: 96,
    tempoNote: "",
    timeSignature: "4/4",
    officialRuntimeSec: 190,
    feel: "",
    sourceNote: "",
    atAGlance: "",
    howToPlay: "",
    practiceTip: "",
    ...(copy ? { copy } : {}),
    body: [
      {
        heading: "Verse 1",
        lines: [
          { chords: ORIG_CHORDS, lyrics: ORIG_LYRICS },
          { lyrics: LYRIC_ONLY },
          { bars: BAR_ROW },
          { note: NOTE_ROW },
        ],
      },
      {
        heading: "Chorus",
        lines: [
          { chords: LONG_CHORDS, lyrics: LONG_LYRICS },
          { lyrics: "Hold the steady beat until the dawn" },
        ],
      },
      {
        heading: "Verse 2",
        lines: [
          { chords: VERSE2_CHORDS, lyrics: VERSE2_LYRICS },
          { lyrics: "Evening bells across the bay" },
        ],
      },
      ...extraVerses,
    ],
  };
}

const MAIN_SONG = makeSong(MAIN_ID, "Harbor Lanterns");
const COPY_SONG = makeSong(COPY_ID, "Borrowed Harbor", { id: "copy-friend-902", canSendOn: false, from: { name: "Alex" } });
const PLAIN_SONG = makeSong(PLAIN_ID, "Quiet Pier");

const SEED_LIBRARY = {
  songs: [MAIN_SONG, COPY_SONG, PLAIN_SONG].map((song) => core.songToStored(song)),
  setlists: [{ id: SETLIST_ID, name: "Harbor Set", songIds: [MAIN_ID, PLAIN_ID] }],
  seedPrints: { songs: {}, setlists: {} },
  lastSongId: PLAIN_ID,
};

const VERSIONS_KEY = (id: number) => `leadSheetsScrollVersions.${id}`;
const DRAFT_KEY = (id: number, owner?: string) => `leadSheetsSongDraft.${id}${owner ? `.${owner}` : ""}`;
/** Re-pin (signin-wall-on): in-page, the draft key of the account signed in on this phone (the `leadSheetsSignedIn` mark), or the signed-out key. */
const DRAFT_HERE = (id: number) => `(${js(DRAFT_KEY(id))} + ((owner) => (owner ? "." + owner : ""))(localStorage.getItem("leadSheetsSignedIn")))`;
const EVEN_PACE = { bpm: 100.5, marks: [{ at: 0, progress: 0 }, { at: 240, progress: 1 }] };

function editedChartFor(lyric: string, chords = ORIG_CHORDS): string {
  const { ref: _ref, id: _id, copy: _copy, ...content } = MAIN_SONG;
  const body = MAIN_SONG.body.map((sec, si) =>
    si !== 0 ? sec : { ...sec, lines: sec.lines.map((ln, li) => (li !== 0 ? ln : { chords, lyrics: lyric })) },
  );
  return core.songToChordPro({ ...content, body });
}

// -----------------------------------------------------------------------------
// Test runner
// -----------------------------------------------------------------------------
class Failed extends Error {}
let failures = 0;
let problems: string[] = [];
const expect = (ok: boolean, detail: string) => {
  if (!ok) problems.push(detail);
  return ok;
};

async function test(name: string, run: () => Promise<void> | void) {
  problems = [];
  try {
    await run();
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }
  if (problems.length) failures += 1;
  console.log(problems.length ? `FAIL ${name}: ${problems[0].split("\n")[0]}` : `ok   ${name}`);
}

// -----------------------------------------------------------------------------
// Browser helpers (360 x 740, touch emulation, event-clock touch dispatch)
// -----------------------------------------------------------------------------
type TouchPoint = { x: number; y: number; id: number };

/** The event time, in seconds, of the last touch sent. Only `nextGesture` and `sendTouch` move it. */
let touchClock = Date.now() / 1000;
/** Event time between gestures, past the app's double-tap (400 ms) and hold (500 ms) windows. */
const GESTURE_GAP_S = 1;
let navSeq = 0;

/**
 * Touches carry their own event times, so a stalled driver cannot turn a quick swipe into a hold. A time ahead of the
 * real clock is never sent: Chrome scrolls touches stamped 0.5 s or more ahead only 5 px of a 30 px swipe (L24).
 */
async function sendTouch(site: Site, type: "touchStart" | "touchMove" | "touchEnd", touchPoints: TouchPoint[], at: number) {
  const early = at * 1000 - Date.now();
  if (early > 0) await settle(early);
  touchClock = Math.max(touchClock, at);
  await site.send("Input.dispatchTouchEvent", { type, touchPoints, timestamp: at });
}

/** The event time a new gesture starts at, once the real clock has reached it. */
async function nextGesture(): Promise<number> {
  const at = Math.max(touchClock + GESTURE_GAP_S, Date.now() / 1000);
  const early = at * 1000 - Date.now();
  if (early > 0) await settle(early);
  return at;
}

async function setViewport(site: Site, width: number, height = 740) {
  await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
}

async function setupPhone(site: Site) {
  const page = await appPage(site);
  await setViewport(site, 360, 740);
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await site.send("Network.enable");
  return page;
}

/** Loads `hash` in a new document and returns once that document, known by its own `?n=`, has loaded, so no wait after it can read the page before. */
async function openHash(site: Site, hash: string) {
  navSeq += 1;
  const search = `?n=${navSeq}`;
  const { errorText } = await site.send("Page.navigate", { url: `${site.origin}/${search}${hash}` });
  if (errorText) throw new Error(`could not load ${search}${hash}: ${errorText}`);
  const end = Date.now() + 8000;
  while (!(await site.evaluate<boolean>(`location.search === ${js(search)} && document.readyState === "complete"`))) {
    if (Date.now() >= end) throw new Error(`timed out waiting for the new page ${search}${hash} at ${await site.evaluate<string>("location.href")}`);
    await settle(50);
  }
}

/** The sign-in screen with no ✕ and nothing of the app behind it: a phone with no account where one is required. */
const WALL = `document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".account-sheet[data-step] .account-close") && !document.querySelector(".shell-header")`;
/**
 * The screen this phone's launch ends on. The Worker requires an account, so a phone that holds none ends on the wall, but the
 * app can show first, then a wall still loading its ways to sign in. The app alone does not mean the launch is over.
 */
const LAUNCHED = `(localStorage.getItem("leadSheetsSignedIn") === null ? (${WALL}) : !!document.querySelector(".shell-header [aria-label=Settings]"))`;
/** Re-pin (signin-wall-on): a new account for each fresh phone to sign in to from the wall, so no case sees another case's backup. */
let wallPlayer: () => Promise<string> = async () => {
  throw new Error("no Worker yet");
};

/**
 * Password sign-in on the sign-in sheet that is already at its start screen (the wall, or one opened from Settings). Re-pin
 * (signin-wall-on): signed in from the wall the sheet may close itself; an account screen left open is closed with ✕.
 */
async function passwordOnSheet(page: Awaited<ReturnType<typeof appPage>>, handle: string, password: string, movePhoneSongs: boolean) {
  await page.until(`[...document.querySelectorAll(".account-sheet button")].some((b) => b.textContent.trim() === "Sign in with a password" && !b.disabled)`, "the password button");
  await page.click("Sign in with a password");
  await page.until(`document.querySelector(".account-sheet")?.dataset.step === "password"`, "password step");
  await page.type("Your @name", handle);
  await page.type("Password", password);
  await page.click("Sign in", `document.querySelector(".account-sheet")`);
  await page.until(`(() => { const step = document.querySelector(".account-sheet[data-step]")?.dataset.step; return step === undefined || step === "account" || step === "nudge"; })()`, "signed in account");
  if ((await page.text(".account-sheet[data-step]")) && (await page.texts(".account-sheet button")).includes("Not now") && !(await page.texts(".account-sheet button")).includes("Move them")) await page.click("Not now", `document.querySelector(".account-sheet")`);
  if (movePhoneSongs) {
    // Re-pin (signin-move-songs fix round 1): songs seeded before the account wait for Move them; tap it so they back up.
    if (!(await page.texts(".account-sheet button")).includes("Move them")) {
      await page.openMenu();
      await page.pick("Account");
      await page.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the account screen");
    }
    await page.click("Move them", `document.querySelector(".account-sheet")`);
    await page.until(`![...document.querySelectorAll(".account-sheet button")].some((b) => b.textContent.trim() === "Move them")`, "the songs made before the account to move");
  }
  if (await page.text(".account-sheet[data-step] .account-top")) await page.click("✕", `document.querySelector(".account-sheet[data-step] .account-top")`);
  await page.until(`!document.querySelector(".account-sheet[data-step]") && !!document.querySelector(".shell-header")`, "the app after sign-in", 15000);
  await page.closeMenu();
}

/**
 * Re-pin (signin-wall-on): a fresh phone (no cookie, cleared storage) opens on the sign-in wall, so it signs in to `signIn`
 * (the shared screen-case account by default) before the song opens; `signIn` null leaves it on the wall for a case that signs
 * in itself.
 */
async function seedAndOpen(site: Site, page: Awaited<ReturnType<typeof appPage>>, hash: string, extraStorage: Record<string, string> = {}, keepAuth = false, signIn: "new" | null = "new") {
  if (!keepAuth) await site.send("Network.clearBrowserCookies");
  await openHash(site, "#/songs");
  await page.until(`!!document.querySelector(".app")`, "page load");
  await site.evaluate(`(() => {
    const keep = ${js(keepAuth)} ? new Set(["leadSheetsSignedIn", "leadSheetsBackupV2", "leadSheetsLibraryMode", "leadSheetsPhoneOwner"]) : new Set();
    for (const k of Object.keys(localStorage)) if (!keep.has(k)) localStorage.removeItem(k);
    localStorage.setItem("leadSheetsLibraryV2", ${js(JSON.stringify(SEED_LIBRARY))});
    for (const [k, v] of Object.entries(${js(extraStorage)})) localStorage.setItem(k, v);
  })()`);
  await openHash(site, hash);
  await page.until(`!!document.querySelector(".shell-header") || (${WALL})`, "app mount");
  // The launch's GET /api/me decides between the app and the wall: wait for its answer, then for the screen it leads to.
  await page.until(`performance.getEntriesByType("resource").some((e) => new URL(e.name).pathname === "/api/me")`, "the launch's session check", 15000);
  await page.until(LAUNCHED, "the app or the sign-in wall after the session check", 15000);
  if (await site.evaluate<boolean>(WALL)) {
    if (signIn === null) return;
    await passwordOnSheet(page, await wallPlayer(), "violet tram 42 lantern", false);
    // Let the new session's first backup sync land, then open the song afresh as the signed-in phone, so no case races the sign-in.
    await triggerSync(site);
    await openHash(site, hash);
    await page.until(`!!document.querySelector(".shell-header")`, "the app, signed in", 15000);
  }
  if (hash.startsWith("#/song/") || hash.startsWith("#/live/") || hash.startsWith("#/band/")) {
    await page.until(`!!document.querySelector(".sheet .chart")`, "sheet chart");
    await site.evaluate(`document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))`);
  }
}

async function touchTap(site: Site, x: number, y: number, atSec: number) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  await sendTouch(site, "touchStart", [{ x: rx, y: ry, id: 1 }], atSec);
  await sendTouch(site, "touchEnd", [], atSec + 0.02);
}

async function doubleTap(site: Site, x: number, y: number, gapMs = 120) {
  const t = await nextGesture();
  await touchTap(site, x, y, t);
  await touchTap(site, x, y, t + gapMs / 1000);
  await settle(150);
}

async function doubleTapTwoPoints(site: Site, x1: number, y1: number, x2: number, y2: number, gapMs = 120) {
  const t = await nextGesture();
  await touchTap(site, x1, y1, t);
  await touchTap(site, x2, y2, t + gapMs / 1000);
  await settle(150);
}

async function touchSwipe(site: Site, x: number, startY: number, deltaY: number, start?: number) {
  let t = start ?? (await nextGesture());
  const steps = 6;
  await sendTouch(site, "touchStart", [{ x: Math.round(x), y: Math.round(startY), id: 1 }], t);
  for (let i = 1; i <= steps; i += 1) {
    t += 0.016;
    await sendTouch(site, "touchMove", [{ x: Math.round(x), y: Math.round(startY + (deltaY * i) / steps), id: 1 }], t);
  }
  await sendTouch(site, "touchEnd", [], t + 0.016);
  await settle(180);
}

/** The sheet's scrollTop once it passes `before`, or its last value after `waitMs`. A loaded runner can apply a swipe's scroll frames after touchend. */
async function scrollTopAfterSwipe(site: Site, before: number, waitMs = 3000): Promise<number> {
  const end = Date.now() + waitMs;
  for (;;) {
    const top = await site.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    if (top > before || Date.now() >= end) return top;
    await settle(50);
  }
}

/**
 * Stamps, in the page, the real time between a swipe's touchstart and its first touchmove. The app's chord hold
 * timer runs in real time, so a gap past 500 ms means the page heard the moves late. Passive, so it cannot block a scroll.
 */
async function armSwipeGap(site: Site) {
  await site.evaluate(`(() => {
    window.__swipeGap = { start: 0, firstMove: 0 };
    if (window.__swipeGapArmed) return;
    window.__swipeGapArmed = true;
    addEventListener("touchstart", () => { window.__swipeGap = { start: performance.now(), firstMove: 0 }; }, { capture: true, passive: true });
    addEventListener("touchmove", () => { if (!window.__swipeGap.firstMove) window.__swipeGap.firstMove = performance.now(); }, { capture: true, passive: true });
  })()`);
}

async function swipeGap(site: Site): Promise<string> {
  return site.evaluate<string>(`(() => {
    const g = window.__swipeGap;
    if (!g || !g.start) return "page heard no touchstart";
    if (!g.firstMove) return "page heard no touchmove";
    return "page heard the first move " + Math.round(g.firstMove - g.start) + " ms after the start";
  })()`);
}

/** Blocks this Node process for `ms` from its next turn, the way a loaded CI runner stalls the driver mid-gesture. */
function stallDriver(ms: number) {
  setImmediate(() => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      // busy: nothing in this process runs, as on a starved runner
    }
  });
}

async function mouseDoubleClick(site: Site, x: number, y: number) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rx, y: ry });
  await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: rx, y: ry, button: "left", clickCount: 1 });
  await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rx, y: ry, button: "left", clickCount: 1 });
  await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: rx, y: ry, button: "left", clickCount: 2 });
  await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rx, y: ry, button: "left", clickCount: 2 });
  await settle(150);
}

async function pressKey(site: Site, key: string, code: string, windowsVirtualKeyCode: number) {
  await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode });
  await site.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
  await settle(100);
}

/** Coordinates of character `charIndex` inside the `nth` element matching `selector` (scrolling it into view first). */
async function charCenter(site: Site, selector: string, charIndex: number, nth = 0): Promise<{ x: number; y: number }> {
  const point = await site.evaluate<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelectorAll(${js(selector)})[${nth}];
    if (!el) return null;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const node = el.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    const len = node.textContent.length;
    const at = Math.max(0, Math.min(len - 1, ${charIndex}));
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, Math.min(len, at + 1));
    const r = range.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!point) throw new Failed(`element ${selector}[${nth}] not found`);
  return point;
}

async function elementCenter(site: Site, selector: string, nth = 0): Promise<{ x: number; y: number }> {
  const point = await site.evaluate<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelectorAll(${js(selector)})[${nth}];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!point) throw new Failed(`element ${selector}[${nth}] not found`);
  return point;
}

async function inputState(site: Site) {
  return site.evaluate<{ count: number; focused: boolean; value: string; start: number | null; end: number | null; done: boolean }>(`(() => {
    const inputs = [...document.querySelectorAll(".chart input")];
    const input = inputs[0];
    const done = [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Done");
    return {
      count: inputs.length,
      focused: !!input && document.activeElement === input,
      value: input ? input.value : "",
      start: input ? input.selectionStart : null,
      end: input ? input.selectionEnd : null,
      done,
    };
  })()`);
}

async function firstPair(site: Site): Promise<{ chords: string; lyrics: string }> {
  return site.evaluate<{ chords: string; lyrics: string }>(`(() => {
    const pair = document.querySelector(".chart .pair");
    return {
      chords: pair?.querySelector(".chords")?.textContent ?? "",
      lyrics: pair?.querySelector(".lyrics")?.textContent ?? "",
    };
  })()`);
}

async function clickDone(site: Site) {
  const ok = await site.evaluate<boolean>(`(() => {
    const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Done");
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  if (!ok) throw new Failed("no Done button to tap");
  await settle(150);
}

async function setVisualViewport(site: Site, height: number) {
  await site.evaluate(`(() => {
    const vv = window.visualViewport;
    if (vv) {
      Object.defineProperty(vv, "height", { value: ${height}, configurable: true });
      Object.defineProperty(vv, "offsetTop", { value: 0, configurable: true });
      vv.dispatchEvent(new Event("resize"));
    }
  })()`);
  await settle(160);
}

async function readViewState(site: Site) {
  return site.evaluate<{ scrollTop: number; maxScroll: number; hash: string; notation: string; title: string }>(`(() => {
    const scroller = document.getElementById("sheet-scroll");
    const checked = [...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.getAttribute("aria-checked") === "true");
    return {
      scrollTop: scroller ? scroller.scrollTop : -1,
      maxScroll: scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : -1,
      hash: location.hash,
      notation: checked?.textContent?.trim() ?? "",
      title: document.querySelector(".sheet-name")?.textContent ?? "",
    };
  })()`);
}

/** Center of a visible `.chart .pair .lyrics` line that sits below y=380 (without scrolling), so shrinking visualViewport to 380 forces a scroll. */
async function visibleLowerLyricPoint(site: Site): Promise<{ x: number; y: number }> {
  const point = await site.evaluate<{ x: number; y: number } | null>(`(() => {
    const scroller = document.getElementById("sheet-scroll");
    const sr = scroller?.getBoundingClientRect();
    if (!sr) return null;
    const els = [...document.querySelectorAll(".chart .pair .lyrics")];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.top >= sr.top + 8 && r.bottom > 420 && r.bottom <= Math.min(sr.bottom, 730)) {
        return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2 };
      }
    }
    return null;
  })()`);
  if (!point) throw new Failed("no visible lyric line below 420px found at current scrollTop");
  return point;
}

async function signInPassword(site: Site, page: Awaited<ReturnType<typeof appPage>>, handle: string, password = "violet tram 42 lantern", movePhoneSongs = false) {
  // Re-pin (signin-wall-on): a phone with no account is on the sign-in wall, whose start screen is already open.
  await page.until(LAUNCHED, "the app or the sign-in wall", 15000);
  if (!(await site.evaluate<boolean>(WALL))) {
    await page.openMenu();
    await page.pick("Sign in");
  }
  await page.until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "sign-in start");
  await passwordOnSheet(page, handle, password, movePhoneSongs);
}

/**
 * Shows the page, which runs a full backup sync, and waits for that sync to land. `at` is stamped at the end of every
 * clean sync, so after the first one it is always set: wait for it to move off the value it had before this call.
 * The first sync keeps its `waitMs` for `at` to appear; a later sync waits up to `movedMs` for `at` to move.
 */
async function triggerSync(site: Site, waitMs = 6000, movedMs = 15000) {
  const before = await site.evaluate<number | null>(`(() => {
    const at = JSON.parse(localStorage.getItem("leadSheetsBackupV2") ?? "null")?.at ?? null;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    return at;
  })()`);
  const end = Date.now() + (before == null ? waitMs : movedMs);
  while (Date.now() < end) {
    const state = await site.evaluate<{ at: number | null } | null>(`JSON.parse(localStorage.getItem("leadSheetsBackupV2") ?? "null")`);
    if (state?.at != null && state.at !== before) break;
    await settle(150);
  }
  await settle(400);
}

/** Tiny proxy rewriting Origin to `origin`, so a second browser profile shares the Worker's APP_ORIGIN. */
async function originProxy(targetBase: string, allowedOrigin: string) {
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string" && k !== "host") headers[k] = k === "origin" ? allowedOrigin : v;
    }
    const reply = await fetch(new URL(req.url ?? "/", targetBase), {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
      redirect: "manual",
    });
    res.writeHead(reply.status, {
      "content-type": reply.headers.get("content-type") ?? "application/json",
      "set-cookie": reply.headers.getSetCookie(),
    });
    res.end(Buffer.from(await reply.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  return { base, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

async function savePairShots(site: Site, name: string) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  const prev = await site.evaluate<string>(`document.documentElement.dataset.theme ?? "stage"`);
  for (const [theme, suffix] of [["day", "light"], ["stage", "dark"]] as const) {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
    await settle(120);
    const shot = await site.send("Page.captureScreenshot", { format: "png" });
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(shots, `${name}-${suffix}.png`), Buffer.from(shot.data, "base64"));
  }
  await site.evaluate(`document.documentElement.dataset.theme = ${js(prev)}`);
  await settle(80);
}

// -----------------------------------------------------------------------------
// Guards G1 & G3 and pure case L9
// -----------------------------------------------------------------------------
await test("G1 chords in place", () => {
  const pieces = core.wrapAligned(LONG_CHORDS, LONG_LYRICS, 36);
  expect(pieces.length >= 2, `expected wrapped row (>= 2 pieces), got ${pieces.length}`);
  const want = chordAnchors([{ chords: LONG_CHORDS, lyrics: LONG_LYRICS }]);
  const got = chordAnchors(pieces);
  expect(JSON.stringify(got) === JSON.stringify(want), `wrapped anchors drifted: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
  let pos = 0;
  for (const piece of pieces) {
    while (pos < Math.max(LONG_CHORDS.length, LONG_LYRICS.length) && (LONG_CHORDS[pos] ?? " ") === " " && (LONG_LYRICS[pos] ?? " ") === " ") pos += 1;
    const span = Math.max(piece.chords.length, piece.lyrics?.length ?? 0);
    expect(LONG_LYRICS.slice(pos, pos + span).trimEnd() === (piece.lyrics ?? "").trimEnd(), `piece lyrics did not match slice at ${pos}`);
    pos += span;
  }
});

await test("G3 App.tsx", () => {
  const lines = readFileSync(join(root, "src", "App.tsx"), "utf8").replace(/\r?\n$/, "").split("\n").length;
  expect(lines <= APP_LINE_LIMIT, `src/App.tsx grew to ${lines} lines (limit ${APP_LINE_LIMIT})`);
});

await test("L9 property loop", () => {
  if (!quickEdit?.retypeLine) throw new Failed(quickEditMissing);
  const retype = quickEdit.retypeLine;

  // Deterministic xorshift32 PRNG
  let state = SEED >>> 0;
  const nextInt = (max: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };
  const pick = <T,>(arr: readonly T[]): T => arr[nextInt(arr.length)];

  const CHORDS = ["G", "D/F#", "Em", "F#m7b5", "C/E", "N.C.", "(x2)", "Bbmaj7", "Am9", "E7#9"] as const;
  const WORDS = [
    "paper", "boats", "silver", "tide", "lantern", "harbor", "wind", "pine", "shore", "moon",
    `it's`, `"so"`, `[loud]`, `{now}`, `\\`, "🎸", "#tag", "drift", "quiet", "bell",
  ] as const;
  const INSERTS = [
    "old ", "bright ", "very long ", "a ", "", " ", "line\nbreak", "two\r\nlines",
    `it's "so" [loud] {now} \\ 🎸 `, "#lead ", "  ",
  ] as const;

  for (let iter = 0; iter < PROP_COUNT; iter += 1) {
    // Build a random valid line using placeChords
    const wordCount = 3 + nextInt(6);
    const baseWords = Array.from({ length: wordCount }, () => pick(WORDS));
    const baseLyrics = baseWords.join(" ");
    const chordCount = nextInt(5); // 0..4 chords
    const wordStarts: number[] = [];
    for (const m of baseLyrics.matchAll(/\S+/g)) wordStarts.push(m.index);
    const chosen: { name: string; at: number }[] = [];
    const usedSlots = new Set<number>();
    for (let c = 0; c < chordCount; c += 1) {
      const wi = nextInt(wordStarts.length);
      const offset = nextInt(Math.max(1, Math.min(3, baseWords[wi].length)));
      const at = wordStarts[wi] + offset;
      if (usedSlots.has(at)) continue;
      usedSlots.add(at);
      chosen.push({ name: pick(CHORDS), at });
    }
    chosen.sort((a, b) => a.at - b.at);

    const oldLine: ChartLine = chosen.length > 0 ? core.placeChords(chosen, baseLyrics).line : { lyrics: baseLyrics };
    const oldLyrics = oldLine.lyrics ?? "";
    const oldTokens = [...(oldLine.chords ?? "").matchAll(/\S+/g)].map((m) => ({ name: m[0], at: m.index }));

    // Pick a random edit kind: insert (0), delete (1), replace (2), or clear-all (3 on every 50th)
    const mode = iter % 50 === 49 ? 3 : nextInt(3);
    const place = nextInt(3); // 0=start, 1=middle, 2=end
    let start = 0;
    let end = 0;
    let insert = "";
    if (mode === 3) {
      start = 0;
      end = oldLyrics.length;
      insert = "";
    } else if (mode === 0) {
      start = place === 0 ? 0 : place === 2 ? oldLyrics.length : nextInt(oldLyrics.length + 1);
      end = start;
      insert = pick(INSERTS);
    } else if (mode === 1) {
      start = place === 0 ? 0 : place === 2 ? Math.max(0, oldLyrics.length - 1 - nextInt(Math.min(6, oldLyrics.length + 1))) : nextInt(oldLyrics.length);
      const delLen = 1 + nextInt(Math.max(1, oldLyrics.length - start));
      end = Math.min(oldLyrics.length, start + delLen);
      insert = "";
    } else {
      start = place === 0 ? 0 : place === 2 ? Math.max(0, oldLyrics.length - 1 - nextInt(Math.min(5, oldLyrics.length + 1))) : nextInt(oldLyrics.length);
      const delLen = 1 + nextInt(Math.max(1, oldLyrics.length - start));
      end = Math.min(oldLyrics.length, start + delLen);
      insert = pick(INSERTS);
    }

    const rawNext = oldLyrics.slice(0, start) + insert + oldLyrics.slice(end);
    const edited = retype(oldLine, rawNext);
    const newLyrics = edited.lyrics ?? "";
    const newTokens = [...(edited.chords ?? "").matchAll(/\S+/g)].map((m) => ({ name: m[0], at: m.index }));

    const fail = (why: string) => {
      throw new Failed(`seed=${SEED} iter=${iter}: ${why}`);
    };

    // 1. No trailing space, no line break
    if (/[\r\n]/.test(newLyrics)) fail(`lyrics kept a line break: ${js(newLyrics)}`);
    if (newLyrics !== newLyrics.trimEnd()) fail(`lyrics kept trailing space: ${js(newLyrics)}`);

    // 2. Chord tokens identical and in same order
    if (JSON.stringify(newTokens.map((t) => t.name)) !== JSON.stringify(oldTokens.map((t) => t.name))) {
      fail(`chord tokens changed: ${js(oldTokens.map((t) => t.name))} -> ${js(newTokens.map((t) => t.name))}`);
    }

    // 3. No two chords touch (at least one space between consecutive tokens)
    for (let k = 1; k < newTokens.length; k += 1) {
      const gap = newTokens[k].at - (newTokens[k - 1].at + newTokens[k - 1].name.length);
      if (gap < 1) fail(`chords touched at ${k}: ${js(edited.chords)}`);
    }

    // 4. Independent tagged-character model for alignment of chords outside the retyped span
    const cleanedInsert = insert.replace(/\r\n?|\n/g, " ");
    const cleanedRaw = (oldLyrics.slice(0, start) + cleanedInsert + oldLyrics.slice(end)).trimEnd();
    // Compute exact diff span [prefix, oldEnd) between oldLyrics and cleanedRaw
    let prefix = 0;
    const minLen = Math.min(oldLyrics.length, cleanedRaw.length);
    while (prefix < minLen && oldLyrics[prefix] === cleanedRaw[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < minLen - prefix && oldLyrics[oldLyrics.length - 1 - suffix] === cleanedRaw[cleanedRaw.length - 1 - suffix]) suffix += 1;
    const diffOldEnd = oldLyrics.length - suffix;
    const diffNewEnd = cleanedRaw.length - suffix;
    const diffDelta = diffNewEnd - diffOldEnd;

    // Build tagged characters of cleanedRaw: each character carries its original index (or null if newly inserted)
    type Tagged = { ch: string; orig: number | null };
    const baseTags: Tagged[] = [];
    for (let i = 0; i < prefix; i += 1) baseTags.push({ ch: oldLyrics[i], orig: i });
    for (let i = prefix; i < diffNewEnd; i += 1) baseTags.push({ ch: cleanedRaw[i], orig: null });
    for (let i = diffOldEnd; i < oldLyrics.length; i += 1) baseTags.push({ ch: oldLyrics[i], orig: i });

    // Apply placeChords's word-gap spacing to the tagged array so we know where each tagged character lives in newLyrics
    const prePlaced = oldTokens.map((t) => ({
      name: t.name,
      at: t.at < prefix ? t.at : t.at >= diffOldEnd ? t.at + diffDelta : Math.min(t.at, diffNewEnd),
    }));
    const modelTags = [...baseTags];
    const modelChords = prePlaced.map((c) => ({ ...c }));
    let intraWordCollision = false;
    for (let k = 1; k < modelChords.length; k += 1) {
      const before = modelChords[k - 1];
      const short = before.at + before.name.length + 1 - modelChords[k].at;
      if (short <= 0) continue;
      if (modelChords[k].at >= modelTags.length) {
        modelChords[k].at += short;
        continue;
      }
      let gap = -1;
      for (let g = modelChords[k].at; g >= 0; g -= 1) {
        if (modelTags[g]?.ch === " ") {
          gap = g;
          break;
        }
      }
      if (gap > before.at) {
        modelTags.splice(gap, 0, ...Array.from({ length: short }, () => ({ ch: " ", orig: null })));
        for (let m = k; m < modelChords.length; m += 1) modelChords[m].at += short;
      } else {
        intraWordCollision = true;
        modelChords[k].at += short;
      }
    }

    if (!intraWordCollision) {
      const editLo = Math.min(start, prefix);
      const editHi = Math.max(end, diffOldEnd);
      for (let k = 0; k < oldTokens.length; k += 1) {
        const oldAt = oldTokens[k].at;
        if (oldAt >= oldLyrics.length) continue;
        if (oldAt < editLo || oldAt >= editHi) {
          const newAt = newTokens[k].at;
          if (newAt >= newLyrics.length || modelTags[newAt]?.orig !== oldAt || newLyrics[newAt] !== oldLyrics[oldAt]) {
            fail(
              `chord ${oldTokens[k].name} outside span [${editLo},${editHi}) moved off char ${oldAt} (${js(oldLyrics[oldAt])}): landed at ${newAt} (${js(newLyrics[newAt])}, tag=${modelTags[newAt]?.orig})`,
            );
          }
        }
      }
    }

    // 5. Section and line counts unchanged, and chordProToSong(songToChordPro(song)).body equals edited body
    const songCopy: Song = {
      ...MAIN_SONG,
      body: MAIN_SONG.body.map((sec, si) =>
        si !== 0 ? sec : { ...sec, lines: sec.lines.map((ln, li) => (li !== 0 ? ln : edited)) },
      ),
    };
    const { ref: _ref, id: _id, copy: _copy, ...content } = songCopy;
    const roundTripped = core.chordProToSong(core.songToChordPro(content)).body;
    if (roundTripped.length !== MAIN_SONG.body.length || roundTripped[0].lines.length !== MAIN_SONG.body[0].lines.length) {
      fail(`section/line count changed`);
    }
    if (JSON.stringify(roundTripped) !== JSON.stringify(songCopy.body)) {
      fail(`ChordPro round-trip differed: got ${js(roundTripped[0].lines[0])} vs edited ${js(edited)}`);
    }
  }
});

// -----------------------------------------------------------------------------
// Screen cases (L1..L8, L10..L18, G2) with real Worker + two browser profiles
// -----------------------------------------------------------------------------
let apiBase = "";
let proxyBase = "";
const closers: (() => Promise<unknown> | unknown)[] = [];

const siteA = await slowed(await openSite(root, "lyric-edit-a", () => apiBase));
closers.push(() => siteA.close());
const origin = siteA.origin;
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "127.0.0.1", PASSWORD_PEPPER });
apiBase = base;
closers.push(() => worker.dispose());
const proxy = await originProxy(base, origin);
proxyBase = proxy.base;
closers.push(proxy.close);

const pageA = await setupPhone(siteA);
let wallPlayers = 0;
wallPlayer = async () => (await passwordPlayer(base, origin, "Lee Lyric", `leelyric${++wallPlayers}`)).handle;

try {
  // ---------------------------------------------------------------------------
  // G2 no stray change (guard — green on commit 1 and after implementation)
  // ---------------------------------------------------------------------------
  await test("G2 no stray change", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt.x, sPt.y, 120);
    const state = await inputState(siteA);
    if (state.count > 0) await clickDone(siteA);
    await leaveScreen(siteA);
    await settle(250);
    const asked = await siteA.evaluate<boolean>(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`);
    const draftKeys = await siteA.evaluate<string[]>(`Object.keys(localStorage).filter((k) => k.startsWith("leadSheetsSongDraft"))`);
    expect(!asked, "leaving after no-change Done asked to save");
    expect(draftKeys.length === 0, `no-change Done wrote draft keys: ${js(draftKeys)}`);
  });

  // ---------------------------------------------------------------------------
  // L1 opens where tapped
  // ---------------------------------------------------------------------------
  await test("L1 opens where tapped", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const sIndex = ORIG_LYRICS.indexOf("silver");
    const sPt = await charCenter(siteA, ".chart .pair .lyrics", sIndex);

    // Single tap opens nothing
    await touchTap(siteA, sPt.x, sPt.y, await nextGesture());
    await settle(120);
    expect((await inputState(siteA)).count === 0, "a single tap opened typing");

    // Two taps 600 ms apart open nothing
    await doubleTap(siteA, sPt.x, sPt.y, 600);
    expect((await inputState(siteA)).count === 0, "two taps 600 ms apart opened typing");

    // Two taps 60 px apart open nothing
    await doubleTapTwoPoints(siteA, sPt.x, sPt.y, sPt.x + 60, sPt.y, 120);
    expect((await inputState(siteA)).count === 0, "two taps 60 px apart opened typing");

    // A 30 px vertical swipe opens nothing and scrolls the sheet
    await siteA.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    await settle(60);
    const beforeScroll = await siteA.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    await armSwipeGap(siteA);
    await touchSwipe(siteA, 180, 500, -30);
    const afterScroll = await scrollTopAfterSwipe(siteA, beforeScroll);
    expect((await inputState(siteA)).count === 0, "a 30 px vertical swipe opened typing");
    expect(afterScroll > beforeScroll, `a 30 px vertical swipe did not scroll the sheet (${beforeScroll} -> ${afterScroll}; ${await swipeGap(siteA)})`);

    // Double-tap on 's' of silver opens one focused input with full line and cursor before 's'
    await siteA.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    await settle(60);
    const sPt2 = await charCenter(siteA, ".chart .pair .lyrics", sIndex);
    await doubleTap(siteA, sPt2.x, sPt2.y, 120);
    const opened = await inputState(siteA);
    expect(opened.count === 1, `expected 1 input on double-tap, got ${opened.count}`);
    expect(opened.focused, "input was not focused after double-tap");
    expect(opened.value === ORIG_LYRICS, `input value was ${js(opened.value)}, want ${js(ORIG_LYRICS)}`);
    expect(opened.start === sIndex && opened.end === sIndex, `cursor at ${opened.start}/${opened.end}, want ${sIndex}`);
    expect(opened.done, "Done button did not show");

    await pressKey(siteA, "Escape", "Escape", 27);
    expect((await inputState(siteA)).count === 0, "Escape did not close input");

    // Mouse double-click on 's' of silver also opens with cursor before 's'
    const sPt3 = await charCenter(siteA, ".chart .pair .lyrics", sIndex);
    await mouseDoubleClick(siteA, sPt3.x, sPt3.y);
    const clicked = await inputState(siteA);
    expect(clicked.count === 1 && clicked.focused, `mouse double-click did not open focused input (${js(clicked)})`);
    expect(clicked.value === ORIG_LYRICS && clicked.start === sIndex, `mouse double-click value/cursor mismatch (${js(clicked)})`);
    await pressKey(siteA, "Escape", "Escape", 27);
  });

  // ---------------------------------------------------------------------------
  // L22 L1's swipe still scrolls when the driver stalls mid-gesture. L1 read 0 -> 0 on CI at 4fe1724 and 6a1d09b:
  // (180,500) is in reach of a chord, so the touch starts a chord press. A starved runner held the moves past the
  // app's real-time hold timer (HOLD_MS), the press lifted, and onTouchMove ate moves the finger made within 100 ms.
  // ---------------------------------------------------------------------------
  await test("L22 a swipe survives a driver stall", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    await siteA.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    await settle(60);
    const beforeScroll = await siteA.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    await armSwipeGap(siteA);
    const start = await nextGesture();
    stallDriver(700);
    await touchSwipe(siteA, 180, 500, -30, start);
    const afterScroll = await siteA.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    expect((await inputState(siteA)).count === 0, "a 30 px vertical swipe opened typing");
    expect(afterScroll > beforeScroll, `a 30 px swipe with the driver stalled 700 ms did not scroll the sheet (${beforeScroll} -> ${afterScroll}; ${await swipeGap(siteA)})`);
  });

  // ---------------------------------------------------------------------------
  // L23 the same stalled swipe, slower: the finger is still moving past HOLD_MS. The early moves already showed a
  // swipe, so no chord may stay lifted under the scrolling finger, and the later moves must not drag one.
  // ---------------------------------------------------------------------------
  await test("L23 a slow stalled swipe lifts no chord", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    await siteA.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    await settle(60);
    const chordState = `({
      chords: [...document.querySelectorAll(".chart .chords")].map((el) => el.textContent).join("|"),
      lifted: document.querySelectorAll('[data-chord-lifted="true"]').length,
      dialog: !!document.querySelector('[role="dialog"]'),
    })`;
    const before = await siteA.evaluate<{ chords: string; lifted: number; dialog: boolean }>(chordState);
    await armSwipeGap(siteA);
    const t0 = await nextGesture();
    stallDriver(700);
    await sendTouch(siteA, "touchStart", [{ x: 180, y: 500, id: 1 }], t0);
    for (let i = 1; i <= 6; i += 1) {
      await sendTouch(siteA, "touchMove", [{ x: 180, y: 500 - 10 * i, id: 1 }], t0 + 0.12 * i);
    }
    await settle(60);
    const moving = await siteA.evaluate<{ chords: string; lifted: number; dialog: boolean }>(chordState);
    await sendTouch(siteA, "touchEnd", [], t0 + 0.12 * 6 + 0.016);
    await settle(180);
    const after = await siteA.evaluate<{ chords: string; lifted: number; dialog: boolean }>(chordState);
    const gap = await swipeGap(siteA);
    expect(moving.lifted === 0 && !moving.dialog, `a chord stayed lifted under a slow stalled swipe (${js(moving)}; ${gap})`);
    expect((await inputState(siteA)).count === 0, "a slow stalled swipe opened typing");
    expect(after.lifted === 0 && !after.dialog, `a slow stalled swipe left a chord lifted or a dialog open (${js(after)})`);
    expect(after.chords === before.chords, `a slow stalled swipe moved a chord (${js(before.chords)} -> ${js(after.chords)}; ${gap})`);
  });

  // ---------------------------------------------------------------------------
  // L24 L1's swipe moves the sheet with the finger. L1 read 0 -> 0 on CI at e56d449, twice, with the move heard
  // 118 ms after the start: touches stamped 0.5 s or more ahead of real time scroll Chrome 5 px of a 30 px swipe,
  // and one 5 px correction undid that. Two swipes in a row, so a clock that drifts ahead shows on the second.
  // ---------------------------------------------------------------------------
  await test("L24 a swipe scrolls with the finger", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    for (const swipe of ["first", "second"]) {
      await siteA.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
      await settle(60);
      await armSwipeGap(siteA);
      await touchSwipe(siteA, 180, 500, -30);
      const moved = await siteA.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
      expect(moved >= 15, `the ${swipe} 30 px swipe scrolled the sheet ${moved} px, want at least half the finger's travel (${await swipeGap(siteA)})`);
    }
  });

  // ---------------------------------------------------------------------------
  // L2 typing moves chords with words
  // ---------------------------------------------------------------------------
  await test("L2 typing moves chords with words", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt.x, sPt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing");
    await siteA.send("Input.insertText", { text: "old " });
    await clickDone(siteA);
    const row = await firstPair(siteA);
    expect(row.lyrics === TYPED_LYRICS, `lyrics read ${js(row.lyrics)}, want ${js(TYPED_LYRICS)}`);
    expect(row.chords === TYPED_CHORDS, `chords read ${js(row.chords)}, want ${js(TYPED_CHORDS)}`);
    const anchors = chordAnchors([row]);
    const expectedAnchors = [
      'G on word 1 "Paper" at 0',
      'D/F# on word 3 "on" at 0',
      'Em on word 7 "tide" at 0',
    ];
    expect(JSON.stringify(anchors) === JSON.stringify(expectedAnchors), `chord anchors were ${js(anchors)}, want ${js(expectedAnchors)}`);
  });

  // ---------------------------------------------------------------------------
  // L3 deleting
  // ---------------------------------------------------------------------------
  await test("L3 deleting", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt.x, sPt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing");
    // Cursor is before 's' of silver (index 17); 5 backspaces delete "on a "
    for (let i = 0; i < 5; i += 1) await pressKey(siteA, "Backspace", "Backspace", 8);
    await clickDone(siteA);
    const row = await firstPair(siteA);
    expect(row.lyrics === DELETED_LYRICS, `lyrics after delete were ${js(row.lyrics)}, want ${js(DELETED_LYRICS)}`);
    expect(row.chords === DELETED_CHORDS, `chords after delete were ${js(row.chords)}, want ${js(DELETED_CHORDS)}`);
    const anchors = chordAnchors([row]);
    const expectedAnchors = [
      'G on word 1 "Paper" at 0',
      'D/F# on word 3 "silver" at 0',
      'Em on word 4 "tide" at 0',
    ];
    expect(JSON.stringify(anchors) === JSON.stringify(expectedAnchors), `anchors after delete were ${js(anchors)}, want ${js(expectedAnchors)}`);
    const tokens = [...row.chords.matchAll(/\S+/g)];
    expect(tokens.map((t) => t[0]).join(",") === "G,D/F#,Em", `tokens order changed: ${js(row.chords)}`);
    for (let k = 1; k < tokens.length; k += 1) {
      expect(tokens[k].index - (tokens[k - 1].index + tokens[k - 1][0].length) >= 1, `tokens touched in ${js(row.chords)}`);
    }

    // Delete every word on the lyric-only line -> empty line stays, section keeps same line count
    const lyricOnlyPt = await charCenter(siteA, ".chart .lyric-only", 0);
    await doubleTap(siteA, lyricOnlyPt.x, lyricOnlyPt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap on lyric-only line did not open typing");
    await siteA.evaluate(`(() => { const el = document.querySelector(".chart input"); el.setSelectionRange(0, el.value.length); })()`);
    await pressKey(siteA, "Backspace", "Backspace", 8);
    await clickDone(siteA);
    const draftChart = await siteA.evaluate<string | null>(`JSON.parse(localStorage.getItem(${DRAFT_HERE(MAIN_ID)}) ?? "null")?.chart ?? null`);
    expect(typeof draftChart === "string", "no draft chart written after emptying lyric-only line");
    if (draftChart) {
      const parsed = core.chordProToSong(draftChart);
      expect(parsed.body[0].lines.length === MAIN_SONG.body[0].lines.length, `section 0 line count changed: ${parsed.body[0].lines.length} vs ${MAIN_SONG.body[0].lines.length}`);
      expect(parsed.body[0].lines[1].lyrics === "", `emptied lyric-only line was ${js(parsed.body[0].lines[1])}`);
    }

    // Delete every word on the chord+lyric line -> chords stay in order one space apart, section keeps same line count
    const pPt = await charCenter(siteA, ".chart .pair .lyrics", 0);
    await doubleTap(siteA, pPt.x, pPt.y, 120);
    await siteA.evaluate(`(() => { const el = document.querySelector(".chart input"); el.setSelectionRange(0, el.value.length); })()`);
    await pressKey(siteA, "Backspace", "Backspace", 8);
    await clickDone(siteA);
    const draftChart2 = await siteA.evaluate<string | null>(`JSON.parse(localStorage.getItem(${DRAFT_HERE(MAIN_ID)}) ?? "null")?.chart ?? null`);
    if (draftChart2) {
      const parsed = core.chordProToSong(draftChart2);
      expect(parsed.body[0].lines.length === MAIN_SONG.body[0].lines.length, `section 0 line count changed after clearing chord line`);
      expect(parsed.body[0].lines[0].chords === "G D/F# Em", `chords on emptied line were ${js(parsed.body[0].lines[0].chords)}`);
    }
  });

  // ---------------------------------------------------------------------------
  // L4 every way to end
  // ---------------------------------------------------------------------------
  await test("L4 every way to end", async () => {
    const startEdit = async (insert: string) => {
      await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
      const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
      await doubleTap(siteA, sPt.x, sPt.y, 120);
      if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing");
      await siteA.send("Input.insertText", { text: insert });
      await settle(60);
    };
    const assertClosed = async (label: string) => {
      const st = await inputState(siteA);
      expect(st.count === 0 && !st.focused && !st.done, `${label}: input or Done still up (${js(st)})`);
    };

    // 1. Done
    await startEdit("one ");
    await clickDone(siteA);
    await assertClosed("Done");
    expect((await firstPair(siteA)).lyrics === "Paper boats on a one silver tide", "Done did not keep text");

    // 2. Tap on the header (must commit via blur)
    await startEdit("two ");
    const hdr = await elementCenter(siteA, ".shell-header .shell-title");
    await touchTap(siteA, hdr.x, hdr.y, await nextGesture());
    await settle(180);
    await assertClosed("header tap");
    expect((await firstPair(siteA)).lyrics === "Paper boats on a two silver tide", "header tap did not keep text");

    // 3. Enter
    await startEdit("three ");
    await pressKey(siteA, "Enter", "Enter", 13);
    await assertClosed("Enter");
    expect((await firstPair(siteA)).lyrics === "Paper boats on a three silver tide", "Enter did not keep text");

    // 4. Back button
    await startEdit("four ");
    await leaveScreen(siteA);
    await settle(250);
    await assertClosed("Back button");
    const backAsk = await siteA.evaluate<boolean>(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`);
    const backDraft = await siteA.evaluate<string | null>(`JSON.parse(localStorage.getItem(${DRAFT_HERE(MAIN_ID)}) ?? "null")?.chart ?? null`);
    expect(backAsk && !!backDraft?.includes("four silver"), `Back button did not keep text and ask (${backAsk}, ${js(backDraft?.slice(0, 80))})`);

    // 5. history.back()
    await seedAndOpen(siteA, pageA, "#/songs");
    await siteA.evaluate(`location.hash = "#/song/${MAIN_ID}"`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "song from list");
    await settle(150);
    const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt.x, sPt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing before history.back");
    await siteA.send("Input.insertText", { text: "five " });
    await siteA.evaluate(`history.back()`);
    await settle(250);
    await assertClosed("history.back");
    const histAsk = await siteA.evaluate<boolean>(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`);
    const histDraft = await siteA.evaluate<string | null>(`JSON.parse(localStorage.getItem(${DRAFT_HERE(MAIN_ID)}) ?? "null")?.chart ?? null`);
    expect(histAsk && !!histDraft?.includes("five silver"), `history.back() did not keep text and ask (${histAsk}, ${js(histDraft?.slice(0, 80))})`);

    // 6. Window resize
    await startEdit("six ");
    await siteA.send("Emulation.setDeviceMetricsOverride", { width: 420, height: 740, deviceScaleFactor: 2, mobile: true });
    await settle(180);
    await assertClosed("window resize");
    expect((await firstPair(siteA)).lyrics === "Paper boats on a six silver tide", "window resize did not keep text");
    await siteA.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
    await settle(120);

    // 7. Page going hidden
    await startEdit("seven ");
    await siteA.evaluate(`(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    })()`);
    await settle(180);
    await assertClosed("visibility hidden");
    expect((await firstPair(siteA)).lyrics === "Paper boats on a seven silver tide", "page hidden did not keep text");

    // 8. Escape cancels and restores the line
    await startEdit("nope ");
    await pressKey(siteA, "Escape", "Escape", 27);
    await assertClosed("Escape");
    expect((await firstPair(siteA)).lyrics === ORIG_LYRICS, `Escape did not restore original line: ${js((await firstPair(siteA)).lyrics)}`);

    // 9. Closing restores the same scroll position and the same view (after keyboard pushes scrollTop)
    const checkScrollAndViewRestored = async (
      label: string,
      startScroll: "top" | "mid" | "bottom",
      closeAction: () => Promise<void>,
      expectSamePage = true,
    ) => {
      await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
      const initial = await readViewState(siteA);
      const targetTop = startScroll === "top" ? 0 : startScroll === "mid" ? Math.min(180, Math.floor(initial.maxScroll / 2)) : initial.maxScroll;
      await siteA.evaluate(`document.getElementById("sheet-scroll").scrollTop = ${targetTop}`);
      await settle(80);
      const before = await readViewState(siteA);
      const pt = await visibleLowerLyricPoint(siteA);
      await doubleTap(siteA, pt.x, pt.y, 120);
      if ((await inputState(siteA)).count !== 1) throw new Failed(`${label}: double-tap did not open typing`);
      await setVisualViewport(siteA, 380);
      const during = await readViewState(siteA);
      expect(during.scrollTop > before.scrollTop + 5, `${label}: keyboard did not scroll sheet to clear keyboard (${before.scrollTop} -> ${during.scrollTop})`);

      await closeAction();
      await setVisualViewport(siteA, 740);
      await assertClosed(label);

      const after = await readViewState(siteA);
      if (expectSamePage) {
        expect(Math.abs(after.scrollTop - before.scrollTop) <= 1, `${label}: scrollTop not restored (${before.scrollTop} -> ${during.scrollTop} -> ${after.scrollTop}, max ${after.maxScroll})`);
        expect(after.hash === before.hash && after.notation === "Chords" && after.title === "Harbor Lanterns", `${label}: view changed after close (${js(after)} vs ${js(before)})`);
      } else {
        expect(after.hash === "#/songs", `${label}: Back did not navigate to #/songs (${js(after.hash)})`);
      }
    };

    await checkScrollAndViewRestored("Done from top", "top", async () => {
      await siteA.send("Input.insertText", { text: "warm " });
      await clickDone(siteA);
    });
    await checkScrollAndViewRestored("Enter from top", "top", async () => {
      await siteA.send("Input.insertText", { text: "warm " });
      await pressKey(siteA, "Enter", "Enter", 13);
    });
    await checkScrollAndViewRestored("blur (header tap) from top", "top", async () => {
      await siteA.send("Input.insertText", { text: "warm " });
      const hdr2 = await elementCenter(siteA, ".shell-header .shell-title");
      await touchTap(siteA, hdr2.x, hdr2.y, await nextGesture());
      await settle(180);
    });
    await checkScrollAndViewRestored("Escape from top", "top", async () => {
      await siteA.send("Input.insertText", { text: "nope " });
      await pressKey(siteA, "Escape", "Escape", 27);
    });
    await checkScrollAndViewRestored("window resize from top", "top", async () => {
      await siteA.send("Input.insertText", { text: "warm " });
      await siteA.send("Emulation.setDeviceMetricsOverride", { width: 420, height: 740, deviceScaleFactor: 2, mobile: true });
      await settle(180);
      await siteA.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
      await settle(120);
    });
    await checkScrollAndViewRestored("visibility hidden from top", "top", async () => {
      await siteA.send("Input.insertText", { text: "warm " });
      await siteA.evaluate(`(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
        Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      })()`);
      await settle(180);
    });
    await checkScrollAndViewRestored("Done from mid-sheet", "mid", async () => {
      await siteA.send("Input.insertText", { text: "warm " });
      await clickDone(siteA);
    });
    await checkScrollAndViewRestored("Done from bottom", "bottom", async () => {
      await siteA.send("Input.insertText", { text: "warm " });
      await clickDone(siteA);
    });
    await checkScrollAndViewRestored(
      "Back with keyboard up",
      "top",
      async () => {
        await siteA.send("Input.insertText", { text: "warm " });
        await leaveScreen(siteA);
        await settle(250);
        const askUp = await siteA.evaluate<boolean>(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`);
        expect(askUp, "Back with keyboard up did not show save prompt");
      },
      false,
    );
  });

  // ---------------------------------------------------------------------------
  // L5 saved in My version, Original untouched
  // ---------------------------------------------------------------------------
  await test("L5 saved in My version, Original untouched", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const libBefore = await siteA.evaluate<string>(`localStorage.getItem("leadSheetsLibraryV2")`);
    const parsedBefore = JSON.parse(libBefore) as { songs: { id: number }[] };
    const idsBefore = parsedBefore.songs.map((s) => s.id).join(",");

    const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt.x, sPt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing");
    await siteA.send("Input.insertText", { text: "old " });
    await leaveScreen(siteA);
    await pageA.until(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`, "save prompt");
    await pageA.click("Save", `document.querySelector("[role=dialog]")`);
    await settle(200);

    const libAfter = await siteA.evaluate<string>(`localStorage.getItem("leadSheetsLibraryV2")`);
    const parsedAfter = JSON.parse(libAfter) as { songs: { id: number }[] };
    const saved = await siteA.evaluate<{ versions: { chart?: string }[]; selected: number | null }>(`JSON.parse(localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))}) ?? '{"versions":[],"selected":null}')`);
    expect(libAfter === libBefore, "leadSheetsLibraryV2 changed after saving a lyric edit");
    expect(parsedAfter.songs.length === parsedBefore.songs.length && parsedAfter.songs.map((s) => s.id).join(",") === idsBefore, "song count or ids changed");
    expect(saved.selected !== null && typeof saved.versions[saved.selected]?.chart === "string", `saved version missing chart (${js(saved)})`);

    // Reopen song -> shows typed words
    await openHash(siteA, `#/song/${MAIN_ID}`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "reopened song");
    expect((await firstPair(siteA)).lyrics === TYPED_LYRICS, `reopened song showed ${js((await firstPair(siteA)).lyrics)}`);

    // Don't save: no version, no draft, old words
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const sPt2 = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt2.x, sPt2.y, 120);
    await siteA.send("Input.insertText", { text: "dropped " });
    await leaveScreen(siteA);
    await pageA.until(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`, "save prompt for drop");
    await pageA.click("Don't save", `document.querySelector("[role=dialog]")`);
    await settle(200);
    const afterDropVersions = await siteA.evaluate<string | null>(`localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))})`);
    const afterDropDraft = await siteA.evaluate<string | null>(`localStorage.getItem(${DRAFT_HERE(MAIN_ID)})`);
    expect(afterDropVersions === null && afterDropDraft === null, `Don't save left data behind (versions=${afterDropVersions}, draft=${afterDropDraft})`);
    await siteA.evaluate(`location.hash = "#/song/${MAIN_ID}"`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "reopened after drop");
    expect((await firstPair(siteA)).lyrics === ORIG_LYRICS, `after Don't save line was ${js((await firstPair(siteA)).lyrics)}`);
  });

  // ---------------------------------------------------------------------------
  // L20 typing back to Original asks nothing
  // ---------------------------------------------------------------------------
  await test("L20 typing back to Original asks nothing", async () => {
    // Path 1: type "old " before silver -> Done -> double-tap -> delete "old " -> Done -> Back
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt.x, sPt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing");
    await siteA.send("Input.insertText", { text: "old " });
    await clickDone(siteA);
    expect((await firstPair(siteA)).lyrics === TYPED_LYRICS, `after typing line was ${js((await firstPair(siteA)).lyrics)}`);
    const midDraft = await siteA.evaluate<{ chart?: string } | null>(`JSON.parse(localStorage.getItem(${DRAFT_HERE(MAIN_ID)}) ?? "null")`);
    expect(typeof midDraft?.chart === "string" && midDraft.chart.includes("old silver"), `draft missing edited chart before revert (${js(midDraft)})`);

    const sPt2 = await charCenter(siteA, ".chart .pair .lyrics", TYPED_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt2.x, sPt2.y, 120);
    const reopened = await inputState(siteA);
    expect(reopened.count === 1 && reopened.value === TYPED_LYRICS, `second double-tap value was ${js(reopened)}`);
    for (let i = 0; i < 4; i += 1) await pressKey(siteA, "Backspace", "Backspace", 8);
    expect((await inputState(siteA)).value === ORIG_LYRICS, `after deleting "old ", input was ${js((await inputState(siteA)).value)}`);
    await clickDone(siteA);
    const reverted = await firstPair(siteA);
    expect(reverted.lyrics === ORIG_LYRICS && reverted.chords === ORIG_CHORDS, `reverted pair was ${js(reverted)}, want Original`);
    const revertedDraft = await siteA.evaluate<{ chart?: string } | null>(`JSON.parse(localStorage.getItem(${DRAFT_HERE(MAIN_ID)}) ?? "null")`);
    expect(revertedDraft !== null && revertedDraft.chart === undefined, `draft missing or still held chart after typing back to Original: ${js(revertedDraft)}`);

    await leaveScreen(siteA);
    await settle(250);
    const askedDone = await siteA.evaluate<boolean>(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`);
    const hashDone = await siteA.evaluate<string>(`location.hash`);
    const versionsDone = await siteA.evaluate<string | null>(`localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))})`);
    expect(!askedDone, "leaving after typing words back to Original asked to save");
    expect(hashDone === "#/songs", `Back after reverting to Original landed on ${js(hashDone)}`);
    expect(versionsDone === null, `reverting to Original created versions: ${versionsDone}`);

    // Path 2: type "old " -> Done -> double-tap -> delete "old " -> Back directly (blur commits original body)
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const sPt3 = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt3.x, sPt3.y, 120);
    await siteA.send("Input.insertText", { text: "old " });
    await clickDone(siteA);
    const sPt4 = await charCenter(siteA, ".chart .pair .lyrics", TYPED_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt4.x, sPt4.y, 120);
    for (let i = 0; i < 4; i += 1) await pressKey(siteA, "Backspace", "Backspace", 8);
    await leaveScreen(siteA);
    await settle(250);
    const askedDirect = await siteA.evaluate<boolean>(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`);
    const hashDirect = await siteA.evaluate<string>(`location.hash`);
    expect(!askedDirect, "leaving directly after deleting edit back to Original asked to save");
    expect(hashDirect === "#/songs", `Back directly after reverting landed on ${js(hashDirect)}`);
  });

  // ---------------------------------------------------------------------------
  // L21 learned version with Heard bar row during playback
  // ---------------------------------------------------------------------------
  await test("L21 learned version with Heard bar row", async () => {
    const learnedVersion = {
      name: "Learned take",
      bpm: 96,
      marks: [{ at: 0, progress: 0 }, { at: 190, progress: 1 }],
      semitones: 0,
      scrollPercent: 100,
      notation: "notes" as const,
      learned: {
        beatsPerBar: 4,
        downbeat: 8,
        beats: [8, 8.625, 9.25, 9.875, 10.5],
        sections: MAIN_SONG.body.map((section, idx) => ({
          heading: section.heading,
          at: 8 + idx * 24,
          ...(idx === 0
            ? { heard: ["G", "D/F#", "Em", null] }
            : idx === 1
              ? { heard: ["C", "G", "D", "G"] }
              : {}),
        })),
        vocals: [{ start: 8.5, end: 50 }],
      },
    };
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`, {
      [VERSIONS_KEY(MAIN_ID)]: JSON.stringify({ versions: [learnedVersion], selected: 0 }),
    });

    const startLearnedScroll = async () => {
      await siteA.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
      await siteA.evaluate(`document.querySelector(".scroll-pill").click()`);
      await pageA.until(
        `!!document.querySelector(".scroll-pill.is-on") && (document.querySelector(".chart .chart-section:first-of-type .bars")?.textContent ?? "").startsWith("Heard |")`,
        "learned Heard bar row during scroll",
      );
      await settle(120);
    };

    // 1. Start learned scroll: Heard bar row sits above Verse 1 line 0
    await startLearnedScroll();

    // Double-tapping the Heard bar row itself opens nothing and leaves scroll running
    const heardPt = await charCenter(siteA, ".chart .chart-section:first-of-type .bars", 0);
    await doubleTap(siteA, heardPt.x, heardPt.y, 120);
    expect((await inputState(siteA)).count === 0, "double-tap on Heard bar row opened typing");
    expect(await siteA.evaluate<boolean>(`!!document.querySelector(".scroll-pill.is-on")`), "double-tap on Heard bar row stopped scroll");

    // 2. Double-tap line 0 ("Paper boats on a silver tide") while Heard bar row is above it
    const sIdx = ORIG_LYRICS.indexOf("silver");
    const line0Pt = await charCenter(siteA, ".chart .chart-section:first-of-type .pair .lyrics", sIdx);
    await doubleTap(siteA, line0Pt.x, line0Pt.y, 120);
    const st0 = await inputState(siteA);
    expect(st0.count === 1 && st0.focused, `double-tap on Verse 1 line 0 during learned scroll did not open focused input (${js(st0)})`);
    expect(st0.value === ORIG_LYRICS, `Verse 1 line 0 opened ${js(st0.value)}, want ${js(ORIG_LYRICS)}`);
    expect(st0.start === sIdx && st0.end === sIdx, `Verse 1 line 0 caret at ${st0.start}/${st0.end}, want ${sIdx}`);
    expect(!(await siteA.evaluate<boolean>(`!!document.querySelector(".scroll-pill.is-on")`)), "opening typing during learned scroll did not stop auto-scroll");

    await siteA.send("Input.insertText", { text: "old " });
    await clickDone(siteA);
    const afterLine0 = await firstPair(siteA);
    const line1After0 = await siteA.evaluate<string>(`document.querySelector(".chart .chart-section:first-of-type .lyric-only")?.textContent ?? ""`);
    expect(afterLine0.lyrics === TYPED_LYRICS && afterLine0.chords === TYPED_CHORDS, `after line 0 edit got ${js(afterLine0)}, want ${js({ lyrics: TYPED_LYRICS, chords: TYPED_CHORDS })}`);
    expect(line1After0 === LYRIC_ONLY, `editing line 0 during learned scroll modified line 1: ${js(line1After0)}`);
    expect(!(await siteA.evaluate<boolean>(`!!document.querySelector(".scroll-pill.is-on")`)), "Done restarted auto-scroll after learned edit");

    // 3. Restart learned scroll so Heard bar row reappears, then double-tap line 1 (lyric-only, rowIndex=2 while Heard is row 0)
    await startLearnedScroll();
    const pIdx = LYRIC_ONLY.indexOf("past");
    const line1Pt = await charCenter(siteA, ".chart .chart-section:first-of-type .lyric-only", pIdx);
    await doubleTap(siteA, line1Pt.x, line1Pt.y, 120);
    const st1 = await inputState(siteA);
    expect(st1.count === 1 && st1.focused, `double-tap on Verse 1 line 1 during learned scroll did not open focused input (${js(st1)})`);
    expect(st1.value === LYRIC_ONLY, `Verse 1 line 1 opened ${js(st1.value)}, want ${js(LYRIC_ONLY)}`);
    expect(st1.start === pIdx && st1.end === pIdx, `Verse 1 line 1 caret at ${st1.start}/${st1.end}, want ${pIdx}`);
    expect(!(await siteA.evaluate<boolean>(`!!document.querySelector(".scroll-pill.is-on")`)), "opening typing on line 1 did not stop learned scroll");

    await siteA.send("Input.insertText", { text: "slowly " });
    await clickDone(siteA);
    const line1After1 = await siteA.evaluate<string>(`document.querySelector(".chart .chart-section:first-of-type .lyric-only")?.textContent ?? ""`);
    const line0After1 = (await firstPair(siteA)).lyrics;
    expect(line1After1 === "Drifting slowly past the lantern light", `line 1 after edit was ${js(line1After1)}`);
    expect(line0After1 === TYPED_LYRICS, `editing line 1 changed line 0 to ${js(line0After1)}`);

    const draftAfter = await siteA.evaluate<{ chart?: string; learned?: { sections?: { heard?: unknown }[] } } | null>(
      `JSON.parse(localStorage.getItem(${DRAFT_HERE(MAIN_ID)}) ?? "null")`,
    );
    expect(typeof draftAfter?.chart === "string" && !!draftAfter?.learned?.sections?.[0]?.heard, `draft lost chart or learned heard data: ${js(draftAfter)}`);
    if (draftAfter?.chart) {
      const parsed = core.chordProToSong(draftAfter.chart);
      expect(
        parsed.body.length === MAIN_SONG.body.length && parsed.body[0].lines.length === MAIN_SONG.body[0].lines.length,
        `learned edit changed section/line counts (${parsed.body.length}/${parsed.body[0]?.lines.length})`,
      );
    }
  });

  // ---------------------------------------------------------------------------
  // L6 the pill switches words
  // ---------------------------------------------------------------------------
  await test("L6 the pill switches words", async () => {
    const versionChart = editedChartFor(TYPED_LYRICS, TYPED_CHORDS);
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`, {
      [VERSIONS_KEY(MAIN_ID)]: JSON.stringify({
        versions: [{ name: "My version", semitones: 0, scrollPercent: 100, notation: "notes", chart: versionChart, ...EVEN_PACE }],
        selected: 0,
      }),
    });

    const readMeta = () =>
      siteA.evaluate<{ title: string; meta: string; lyrics: string }>(`({
        title: document.querySelector(".sheet-name")?.textContent ?? "",
        meta: document.querySelector(".meta")?.textContent ?? "",
        lyrics: document.querySelector(".chart .pair .lyrics")?.textContent ?? "",
      })`);

    const mine = await readMeta();
    expect(mine.lyrics === TYPED_LYRICS, `My version showed ${js(mine.lyrics)}, want ${js(TYPED_LYRICS)}`);
    await savePairShots(siteA, "version-mine-360");

    await siteA.evaluate(`[...document.querySelectorAll('.song-line [role="radio"]')].find((b) => b.textContent.trim() === "Original")?.click()`);
    await settle(180);
    const orig = await readMeta();
    expect(orig.lyrics === ORIG_LYRICS, `Original showed ${js(orig.lyrics)}, want ${js(ORIG_LYRICS)}`);
    expect(orig.title === mine.title && orig.meta === mine.meta, `title/meta differed between Original and My version (${js(orig)} vs ${js(mine)})`);
    await savePairShots(siteA, "version-original-360");

    // Switch back to My version, then rename Original in the full editor
    await siteA.evaluate(`[...document.querySelectorAll('.song-line [role="radio"]')].find((b) => b.textContent.trim() === "My version")?.click()`);
    await settle(180);
    await siteA.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await pageA.until(`[...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent.trim() === "Edit")`, "Edit menu item");
    await siteA.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.trim() === "Edit").click()`);
    await pageA.until(`!!document.querySelector(".song-editor")`, "song editor");
    await siteA.evaluate(`document.querySelector(".song-editor-fold")?.click()`);
    await settle(100);
    await siteA.evaluate(`(() => {
      const input = [...document.querySelectorAll(".song-editor label")].find((l) => l.textContent.trim() === "Title").control;
      input.focus();
      input.setSelectionRange(0, input.value.length);
    })()`);
    await siteA.send("Input.insertText", { text: "Harbor Lanterns Renamed" });
    await pageA.click("Save", `document.querySelector(".song-editor")`);
    await pageA.until(`!document.querySelector(".song-editor")`, "editor closed");
    await settle(180);

    const afterRename = await readMeta();
    expect(afterRename.title === "Harbor Lanterns Renamed", `My version title was ${js(afterRename.title)}, want "Harbor Lanterns Renamed"`);
    expect(afterRename.lyrics === TYPED_LYRICS, `My version lost its words after Original rename: ${js(afterRename.lyrics)}`);
  });

  // ---------------------------------------------------------------------------
  // L8 odd text
  // ---------------------------------------------------------------------------
  await test("L8 odd text", async () => {
    const ODD = `it's "so" [loud] {now} \\ 🎸`;
    const HASH_LINE = "#sharp opening";
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);

    // Line 0: odd characters
    const pt0 = await charCenter(siteA, ".chart .pair .lyrics", 0);
    await doubleTap(siteA, pt0.x, pt0.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing");
    await siteA.evaluate(`(() => { const el = document.querySelector(".chart input"); el.setSelectionRange(0, el.value.length); })()`);
    await siteA.send("Input.insertText", { text: ODD });
    await clickDone(siteA);

    // Line 1 (lyric-only): leading '#'
    const pt1 = await charCenter(siteA, ".chart .lyric-only", 0);
    await doubleTap(siteA, pt1.x, pt1.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap on lyric-only line did not open");
    await siteA.evaluate(`(() => { const el = document.querySelector(".chart input"); el.setSelectionRange(0, el.value.length); })()`);
    await siteA.send("Input.insertText", { text: HASH_LINE });
    await clickDone(siteA);

    // Verse 2 line 0: paste text containing a line break
    const v2Pt = await charCenter(siteA, ".chart .chart-section:nth-of-type(3) .pair .lyrics", 0);
    await doubleTap(siteA, v2Pt.x, v2Pt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap on Verse 2 did not open");
    await siteA.evaluate(`(() => {
      const el = document.querySelector(".chart input");
      el.setSelectionRange(0, el.value.length);
      const dt = new DataTransfer();
      dt.setData("text/plain", "line one\\nline two");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    })()`);
    await settle(100);
    await clickDone(siteA);

    // Save and reload
    await leaveScreen(siteA);
    await pageA.until(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`, "save prompt");
    await pageA.click("Save", `document.querySelector("[role=dialog]")`);
    await settle(200);
    await openHash(siteA, `#/song/${MAIN_ID}`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "reloaded odd text");

    const shown = await siteA.evaluate<{ l0: string; c0: string; l1: string; v2: string }>(`({
      l0: document.querySelector(".chart .pair .lyrics")?.textContent ?? "",
      c0: document.querySelector(".chart .pair .chords")?.textContent ?? "",
      l1: document.querySelector(".chart .lyric-only")?.textContent ?? "",
      v2: document.querySelector(".chart .chart-section:nth-of-type(3) .pair .lyrics")?.textContent ?? "",
    })`);
    expect(shown.l0 === ODD, `odd line showed ${js(shown.l0)}, want ${js(ODD)}`);
    expect(shown.c0.trim().split(/\s+/).join(",") === "G,D/F#,Em", `odd line chords broke: ${js(shown.c0)}`);
    expect(shown.l1 === HASH_LINE, `hash line showed ${js(shown.l1)}, want ${js(HASH_LINE)}`);
    expect(shown.v2 === "line one line two", `pasted newline line showed ${js(shown.v2)}, want "line one line two"`);

    const saved = await siteA.evaluate<{ versions: { chart?: string }[]; selected: number | null }>(`JSON.parse(localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))}) ?? '{"versions":[],"selected":null}')`);
    const chart = saved.selected != null ? saved.versions[saved.selected]?.chart : undefined;
    expect(typeof chart === "string", "no saved chart");
    if (chart) {
      const decoded = core.chordProToSong(chart);
      expect(decoded.body[0].lines[0].lyrics === ODD, `decoded odd line was ${js(decoded.body[0].lines[0].lyrics)}`);
      expect(decoded.body[0].lines[1].lyrics === HASH_LINE, `decoded hash line was ${js(decoded.body[0].lines[1].lyrics)}`);
      expect(decoded.body[2].lines[0].lyrics === "line one line two", `decoded paste line was ${js(decoded.body[2].lines[0].lyrics)}`);
    }
  });

  // ---------------------------------------------------------------------------
  // L10 a wrapped row
  // ---------------------------------------------------------------------------
  await test("L10 a wrapped row", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    const chorusPieces = await siteA.evaluate<string[]>(`[...document.querySelectorAll(".chart .chart-section:nth-of-type(2) .pair .lyrics")].map((el) => el.textContent)`);
    expect(chorusPieces.length >= 2, `Chorus line did not wrap at 360 px: ${js(chorusPieces)}`);
    const secondText = chorusPieces[1] ?? "";
    const localQ = secondText.indexOf("quiet");
    expect(localQ >= 0, `word "quiet" not in second wrapped piece (${js(chorusPieces)})`);
    const qPt = await charCenter(siteA, ".chart .chart-section:nth-of-type(2) .pair .lyrics", localQ, 1);
    await doubleTap(siteA, qPt.x, qPt.y, 120);
    const st = await inputState(siteA);
    const fullQ = LONG_LYRICS.indexOf("quiet");
    expect(st.count === 1 && st.focused, `double-tap on second piece did not open focused input (${js(st)})`);
    expect(st.value === LONG_LYRICS, `wrapped input held ${js(st.value)}, want whole line ${js(LONG_LYRICS)}`);
    expect(st.start === fullQ, `wrapped cursor was at ${st.start}, want ${fullQ}`);
    await pressKey(siteA, "Escape", "Escape", 27);
  });

  // ---------------------------------------------------------------------------
  // L11 transposed view
  // ---------------------------------------------------------------------------
  await test("L11 transposed view", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    // Transpose up twice (+2 semitones: G -> A)
    for (let i = 0; i < 2; i += 1) {
      await siteA.evaluate(`document.querySelector('[aria-label="Transpose up"]').click()`);
      await settle(100);
    }
    const sPt = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPt.x, sPt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing while transposed");
    await siteA.send("Input.insertText", { text: "old " });
    await clickDone(siteA);
    await leaveScreen(siteA);
    await pageA.until(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`, "save prompt");
    await pageA.click("Save", `document.querySelector("[role=dialog]")`);
    await settle(200);

    await siteA.evaluate(`location.hash = "#/song/${MAIN_ID}"`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "reopened transposed");
    const row = await firstPair(siteA);
    expect(row.lyrics === TYPED_LYRICS, `transposed lyrics were ${js(row.lyrics)}`);
    expect(row.chords === TRANSPOSED_TYPED_CHORDS, `transposed shown chords were ${js(row.chords)}, want ${js(TRANSPOSED_TYPED_CHORDS)}`);

    const saved = await siteA.evaluate<{ versions: { chart?: string }[]; selected: number | null }>(`JSON.parse(localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))}) ?? '{"versions":[],"selected":null}')`);
    const chart = saved.selected != null ? saved.versions[saved.selected]?.chart : undefined;
    expect(typeof chart === "string", "no saved chart in transposed view");
    if (chart) {
      const storedChords = core.chordProToSong(chart).body[0].lines[0].chords;
      expect(storedChords === TYPED_CHORDS, `stored chart held ${js(storedChords)} instead of original-key ${js(TYPED_CHORDS)}`);
    }
  });

  // ---------------------------------------------------------------------------
  // L15 keyboard room (and 360 px light/dark typing screenshots)
  // ---------------------------------------------------------------------------
  await test("L15 keyboard room", async () => {
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);
    // Pick a line near the bottom of the sheet so it starts below y = 380
    const lastIdx = await siteA.evaluate<number>(`document.querySelectorAll(".chart .pair .lyrics").length - 1`);
    const pt = await charCenter(siteA, ".chart .pair .lyrics", 0, lastIdx);
    await doubleTap(siteA, pt.x, pt.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("double-tap did not open typing");

    // Simulate mobile keyboard shrinking visualViewport to 360 x 380 while innerHeight stays 740
    await siteA.evaluate(`(() => {
      const vv = window.visualViewport;
      if (vv) {
        Object.defineProperty(vv, "height", { value: 380, configurable: true });
        Object.defineProperty(vv, "offsetTop", { value: 0, configurable: true });
        vv.dispatchEvent(new Event("resize"));
      }
    })()`);
    await settle(200);

    const geom = await siteA.evaluate<{
      input: { top: number; bottom: number; left: number; right: number; fontSize: number };
      done: { top: number; bottom: number; left: number; right: number; width: number; height: number; name: string; lineCount: number; scrollWidth: number; clientWidth: number; textRight: number } | null;
    }>(`(() => {
      const input = document.querySelector(".chart input");
      const ir = input.getBoundingClientRect();
      const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Done");
      const br = btn?.getBoundingClientRect();
      let lineCount = 0;
      let textRight = 0;
      if (btn) {
        const range = document.createRange();
        range.selectNodeContents(btn);
        const tops = [];
        for (const cr of [...range.getClientRects()].filter((c) => c.width > 0 && c.height > 0)) {
          if (!tops.some((t) => Math.abs(t - cr.top) <= 2)) tops.push(cr.top);
        }
        lineCount = tops.length;
        textRight = range.getBoundingClientRect().right;
      }
      return {
        input: { top: ir.top, bottom: ir.bottom, left: ir.left, right: ir.right, fontSize: parseFloat(getComputedStyle(input).fontSize) },
        done: btn && br ? { top: br.top, bottom: br.bottom, left: br.left, right: br.right, width: br.width, height: br.height, name: btn.getAttribute("aria-label") || btn.textContent.trim(), lineCount, scrollWidth: btn.scrollWidth, clientWidth: btn.clientWidth, textRight } : null,
      };
    })()`);

    expect(geom.input.top >= 0 && geom.input.bottom <= 380 && geom.input.left >= 0 && geom.input.right <= 360, `input outside 360x380 visible area: ${js(geom.input)}`);
    expect(geom.input.fontSize >= 16, `input font size ${geom.input.fontSize}px < 16px`);
    expect(geom.done !== null, "no Done button");
    if (geom.done) {
      expect(geom.done.top >= 0 && geom.done.bottom <= 380 && geom.done.left >= 0 && geom.done.right <= 360, `Done outside 360x380 visible area: ${js(geom.done)}`);
      expect(geom.done.height >= 44 && geom.done.width >= 44, `Done box ${geom.done.width}x${geom.done.height}px < 44x44px`);
      expect(geom.done.name === "Done", `Done accessible name was ${js(geom.done.name)}`);
      expect(geom.done.lineCount === 1 && geom.done.scrollWidth <= geom.done.clientWidth + 0.5 && geom.done.textRight <= geom.done.right + 0.5, `Done is not cleanly on one line at 360 px: ${js(geom.done)}`);
    }

    await savePairShots(siteA, "typing-keyboard-360");
    await pressKey(siteA, "Escape", "Escape", 27);
  });

  // ---------------------------------------------------------------------------
  // L19 layout widths (360, 390, 768, 1024, 1280, 1440 px) and one-line controls
  // ---------------------------------------------------------------------------
  await test(`L19 layout widths (${REVIEW_WIDTHS.join(", ")})`, async () => {
    const sIndex = ORIG_LYRICS.indexOf("silver");
    const fullQ = LONG_LYRICS.indexOf("quiet");
    try {
      for (const w of REVIEW_WIDTHS) {
        await setViewport(siteA, w, 740);
        await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`);

        // 1. Caret mapping on normal line (touch double-tap at all widths, plus mouse double-click at tablet/desktop widths)
        const sPt = await charCenter(siteA, ".chart .pair .lyrics", sIndex);
        await doubleTap(siteA, sPt.x, sPt.y, 120);
        const touchSt = await inputState(siteA);
        expect(touchSt.count === 1 && touchSt.focused && touchSt.value === ORIG_LYRICS && touchSt.start === sIndex && touchSt.end === sIndex && touchSt.done, `${w}px touch double-tap caret/open failed: ${js(touchSt)}`);
        await pressKey(siteA, "Escape", "Escape", 27);

        if (w >= 768) {
          const sPtMouse = await charCenter(siteA, ".chart .pair .lyrics", sIndex);
          await mouseDoubleClick(siteA, sPtMouse.x, sPtMouse.y);
          const mouseSt = await inputState(siteA);
          expect(mouseSt.count === 1 && mouseSt.focused && mouseSt.value === ORIG_LYRICS && mouseSt.start === sIndex && mouseSt.end === sIndex && mouseSt.done, `${w}px mouse double-click caret/open failed: ${js(mouseSt)}`);
          await pressKey(siteA, "Escape", "Escape", 27);
        }

        // 2. Caret mapping on long Chorus line (wrapped at 360 and 390 px, unwrapped at wider widths)
        const chorusPieces = await siteA.evaluate<string[]>(`[...document.querySelectorAll(".chart .chart-section:nth-of-type(2) .pair .lyrics")].map((el) => el.textContent)`);
        if (w <= 390) {
          expect(chorusPieces.length >= 2, `${w}px Chorus line did not wrap: ${js(chorusPieces)}`);
        }
        const pieceIdx = chorusPieces.findIndex((t) => t.includes("quiet"));
        expect(pieceIdx >= 0, `${w}px word "quiet" not found in Chorus pieces (${js(chorusPieces)})`);
        if (pieceIdx >= 0) {
          const localQ = chorusPieces[pieceIdx].indexOf("quiet");
          const qPt = await charCenter(siteA, ".chart .chart-section:nth-of-type(2) .pair .lyrics", localQ, pieceIdx);
          await doubleTap(siteA, qPt.x, qPt.y, 120);
          const qSt = await inputState(siteA);
          expect(qSt.count === 1 && qSt.focused && qSt.value === LONG_LYRICS && qSt.start === fullQ, `${w}px Chorus caret mapping failed (got ${js(qSt)}, want ${fullQ})`);
          await pressKey(siteA, "Escape", "Escape", 27);
        }

        // 3. Typing line & Done geometry (with simulated keyboard at phone widths 360 and 390 px)
        const lastIdx = await siteA.evaluate<number>(`document.querySelectorAll(".chart .pair .lyrics").length - 1`);
        const lastPt = await charCenter(siteA, ".chart .pair .lyrics", 0, lastIdx);
        await doubleTap(siteA, lastPt.x, lastPt.y, 120);
        if ((await inputState(siteA)).count !== 1) throw new Failed(`${w}px double-tap on last line did not open typing`);

        const visibleH = w <= 390 ? 380 : 740;
        if (w <= 390) {
          await siteA.evaluate(`(() => {
            const vv = window.visualViewport;
            if (vv) {
              Object.defineProperty(vv, "height", { value: 380, configurable: true });
              Object.defineProperty(vv, "offsetTop", { value: 0, configurable: true });
              vv.dispatchEvent(new Event("resize"));
            }
          })()`);
          await settle(180);
        }

        const editGeom = await siteA.evaluate<{
          pageWidth: number;
          box: { left: number; right: number; top: number; bottom: number };
          input: { left: number; right: number; top: number; bottom: number; fontSize: number };
          done: { left: number; right: number; top: number; bottom: number; width: number; height: number; name: string; lineCount: number; scrollWidth: number; clientWidth: number; textLeft: number; textRight: number } | null;
        }>(`(() => {
          const box = document.querySelector(".chart .quick-edit");
          const input = document.querySelector(".chart .quick-edit-input");
          const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Done");
          const xr = box.getBoundingClientRect();
          const ir = input.getBoundingClientRect();
          let done = null;
          if (btn) {
            const br = btn.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(btn);
            const tops = [];
            for (const cr of [...range.getClientRects()].filter((c) => c.width > 0 && c.height > 0)) {
              if (!tops.some((t) => Math.abs(t - cr.top) <= 2)) tops.push(cr.top);
            }
            const tr = range.getBoundingClientRect();
            done = {
              left: br.left,
              right: br.right,
              top: br.top,
              bottom: br.bottom,
              width: br.width,
              height: br.height,
              name: btn.getAttribute("aria-label") || btn.textContent.trim(),
              lineCount: tops.length,
              scrollWidth: btn.scrollWidth,
              clientWidth: btn.clientWidth,
              textLeft: tr.left,
              textRight: tr.right,
            };
          }
          return {
            pageWidth: document.documentElement.scrollWidth,
            box: { left: xr.left, right: xr.right, top: xr.top, bottom: xr.bottom },
            input: { left: ir.left, right: ir.right, top: ir.top, bottom: ir.bottom, fontSize: parseFloat(getComputedStyle(input).fontSize) },
            done,
          };
        })()`);

        expect(editGeom.pageWidth <= w + 0.5, `${w}px typing view scrolls sideways (scrollWidth=${editGeom.pageWidth})`);
        expect(editGeom.input.left >= -0.5 && editGeom.input.right <= w + 0.5 && editGeom.input.top >= -0.5 && editGeom.input.bottom <= visibleH + 0.5, `${w}px input outside visible ${w}x${visibleH}: ${js(editGeom.input)}`);
        expect(editGeom.input.fontSize >= 16, `${w}px input fontSize ${editGeom.input.fontSize}px < 16px`);
        expect(editGeom.done !== null, `${w}px Done button missing`);
        if (editGeom.done) {
          expect(editGeom.done.left >= -0.5 && editGeom.done.right <= w + 0.5 && editGeom.done.top >= -0.5 && editGeom.done.bottom <= visibleH + 0.5, `${w}px Done outside visible ${w}x${visibleH}: ${js(editGeom.done)}`);
          expect(editGeom.done.width >= 44 && editGeom.done.height >= 44, `${w}px Done smaller than 44x44: ${js(editGeom.done)}`);
          expect(editGeom.done.name === "Done", `${w}px Done accessible name was ${js(editGeom.done.name)}`);
          expect(editGeom.done.lineCount === 1 && editGeom.done.scrollWidth <= editGeom.done.clientWidth + 0.5 && editGeom.done.textLeft >= editGeom.done.left - 0.5 && editGeom.done.textRight <= editGeom.done.right + 0.5, `${w}px Done is not on one line without clipping: ${js(editGeom.done)}`);
          expect(editGeom.input.right <= editGeom.done.left + 0.5 && editGeom.done.right <= editGeom.box.right + 0.5, `${w}px Done overlaps input or overflows quick-edit box: ${js(editGeom)}`);
        }
        await pressKey(siteA, "Escape", "Escape", 27);

        // 4. Switch to Chords hint in Nashville view: visible, in bounds, and strictly on one line
        await siteA.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === "Nashville").click()`);
        await settle(150);
        const hintPt = await charCenter(siteA, ".chart .pair .lyrics", 0);
        await doubleTap(siteA, hintPt.x, hintPt.y, 120);
        expect((await inputState(siteA)).count === 0, `${w}px Nashville double-tap opened typing`);
        const hintGeom = await siteA.evaluate<{
          found: boolean;
          pageWidth: number;
          left: number;
          right: number;
          top: number;
          bottom: number;
          lineCount: number;
          scrollWidth: number;
          clientWidth: number;
          textLeft: number;
          textRight: number;
        }>(`(() => {
          const el = [...document.querySelectorAll('[role="status"]')].find((e) => e.textContent.trim() === ${js(SWITCH_HINT)});
          if (!el) return { found: false, pageWidth: document.documentElement.scrollWidth, left: 0, right: 0, top: 0, bottom: 0, lineCount: 0, scrollWidth: 0, clientWidth: 0, textLeft: 0, textRight: 0 };
          const r = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          const tops = [];
          for (const cr of [...range.getClientRects()].filter((c) => c.width > 0 && c.height > 0)) {
            if (!tops.some((t) => Math.abs(t - cr.top) <= 2)) tops.push(cr.top);
          }
          const tr = range.getBoundingClientRect();
          return {
            found: true,
            pageWidth: document.documentElement.scrollWidth,
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            lineCount: tops.length,
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
            textLeft: tr.left,
            textRight: tr.right,
          };
        })()`);
        expect(hintGeom.found, `${w}px Switch to Chords hint did not appear`);
        expect(hintGeom.pageWidth <= w + 0.5, `${w}px hint caused sideways scroll (${hintGeom.pageWidth})`);
        expect(hintGeom.left >= -0.5 && hintGeom.right <= w + 0.5 && hintGeom.top >= -0.5 && hintGeom.bottom <= 740.5, `${w}px hint outside viewport: ${js(hintGeom)}`);
        expect(hintGeom.lineCount === 1 && hintGeom.scrollWidth <= hintGeom.clientWidth + 0.5 && hintGeom.textLeft >= hintGeom.left - 0.5 && hintGeom.textRight <= hintGeom.right + 0.5, `${w}px hint is not on one line without clipping: ${js(hintGeom)}`);
      }
    } finally {
      await setViewport(siteA, 360, 740);
      await settle(100);
    }
  });

  // ---------------------------------------------------------------------------
  // L16 privacy list
  // ---------------------------------------------------------------------------
  await test("L16 privacy list", async () => {
    const byKey = new Map(core.DATA_KINDS.map((k) => [k.key, k.what]));
    const checks: [string, string][] = [
      ["leadSheetsScrollVersions", "and the words and chords of the chart if you changed them on the sheet"],
      ["leadSheetsSongDraft", "and words and chords you changed on the sheet"],
      ["backup_items", "your saved versions, with their timing and any words and chords you changed on the sheet"],
    ];
    for (const [key, phrase] of checks) {
      const what = byKey.get(key) ?? "";
      expect(what.includes(phrase), `${key} missing expected phrase (${js(what)})`);
      expect(!what.includes("'") && !what.includes("’"), `${key} contains an apostrophe (${js(what)})`);
    }
    const html = await (await fetch(`${siteA.origin}/privacy.html`)).text();
    for (const [key, phrase] of checks) {
      expect(html.includes(phrase), `built privacy.html missing ${key} wording`);
    }
  });

  // ---------------------------------------------------------------------------
  // L17 the full editor says so
  // ---------------------------------------------------------------------------
  await test("L17 the full editor says so", async () => {
    const versionChart = editedChartFor(TYPED_LYRICS, TYPED_CHORDS);
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`, {
      [VERSIONS_KEY(MAIN_ID)]: JSON.stringify({
        versions: [{ name: "My version", semitones: 0, scrollPercent: 100, notation: "notes", chart: versionChart, ...EVEN_PACE }],
        selected: 0,
      }),
      [VERSIONS_KEY(PLAIN_ID)]: JSON.stringify({
        versions: [{ name: "My version", semitones: 2, scrollPercent: 100, notation: "notes", ...EVEN_PACE }],
        selected: 0,
      }),
    });

    // Song with chart version -> shows exact line
    await siteA.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await pageA.until(`[...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent.trim() === "Edit")`, "Edit on MAIN");
    await siteA.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.trim() === "Edit").click()`);
    await pageA.until(`!!document.querySelector(".song-editor")`, "editor on MAIN");
    const withChartText = await siteA.evaluate<string>(`document.querySelector(".song-editor")?.textContent ?? ""`);
    expect(withChartText.includes(EDITOR_NOTE), `editor on song with chart version did not show ${js(EDITOR_NOTE)}`);
    await pageA.click("Cancel", `document.querySelector(".song-editor")`);
    await pageA.until(`!document.querySelector(".song-editor")`, "editor closed");

    // Song with NO chart version -> does not show the line
    await siteA.evaluate(`location.hash = "#/song/${PLAIN_ID}"`);
    await pageA.until(`document.querySelector(".sheet-name")?.textContent === "Quiet Pier"`, "plain song");
    await siteA.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await pageA.until(`[...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent.trim() === "Edit")`, "Edit on PLAIN");
    await siteA.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.trim() === "Edit").click()`);
    await pageA.until(`!!document.querySelector(".song-editor")`, "editor on PLAIN");
    const noChartText = await siteA.evaluate<string>(`document.querySelector(".song-editor")?.textContent ?? ""`);
    expect(!noChartText.includes(EDITOR_NOTE), "editor on song without chart version showed the Original warning");
    await pageA.click("Cancel", `document.querySelector(".song-editor")`);
  });

  // ---------------------------------------------------------------------------
  // L18 a bad stored chart
  // ---------------------------------------------------------------------------
  await test("L18 a bad stored chart", async () => {
    const goodChart = editedChartFor(TYPED_LYRICS, TYPED_CHORDS);
    const goodVersion = { name: "Good", semitones: 0, scrollPercent: 100, notation: "notes", chart: goodChart, ...EVEN_PACE };

    // First verify that the valid chart actually renders (fails on commit 1!)
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`, {
      [VERSIONS_KEY(MAIN_ID)]: JSON.stringify({ versions: [goodVersion], selected: 0 }),
    });
    expect((await firstPair(siteA)).lyrics === TYPED_LYRICS, "valid version chart is not read yet");

    const badCases: [string, unknown][] = [
      ["empty string", ""],
      ["2000-char junk", "z".repeat(2000)],
      ["number", 42],
    ];
    for (const [label, badChart] of badCases) {
      const badVersion = { name: "Bad", semitones: 0, scrollPercent: 100, notation: "notes", chart: badChart, ...EVEN_PACE };
      await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`, {
        [VERSIONS_KEY(MAIN_ID)]: JSON.stringify({ versions: [goodVersion, badVersion], selected: 1 }),
      });
      const errs = await pageA.errors();
      const lyrics = (await firstPair(siteA)).lyrics;
      expect(errs.length === 0, `bad chart (${label}) threw page errors: ${js(errs)}`);
      expect(lyrics === ORIG_LYRICS, `bad chart (${label}) showed ${js(lyrics)} instead of Original ${js(ORIG_LYRICS)}`);

      // Switch to Good version via version menu (when >1 versions) or pill (when bad entry was dropped)
      const hasMore = await siteA.evaluate<boolean>(`(() => {
        const more = document.querySelector('.song-line [aria-label="More version options"]');
        if (!more) return false;
        more.click();
        return true;
      })()`);
      if (hasMore) await settle(100);
      const switched = await siteA.evaluate<boolean>(`(() => {
        const item = [...document.querySelectorAll('[role="menuitemradio"]')].find((b) => b.textContent.includes("Good"));
        if (item) { item.click(); return true; }
        const mine = [...document.querySelectorAll('.song-line [role="radio"]')].find((b) => b.textContent.trim() === "My version");
        if (mine) { mine.click(); return true; }
        return false;
      })()`);
      await settle(150);
      const goodLyrics = (await firstPair(siteA)).lyrics;
      expect(switched && goodLyrics === TYPED_LYRICS, `bad chart (${label}) prevented other version "Good" from loading (switched=${switched}, lyrics=${js(goodLyrics)})`);
    }
  });

  // ---------------------------------------------------------------------------
  // Signed-in cases: L7 (includes Band song & Import preview), L12, L13, L14
  // ---------------------------------------------------------------------------
  const playerA = await passwordPlayer(base, origin, "Alex Singer", "alexsinger");
  const friendB = await passwordPlayer(base, origin, "Sam Guitar", "samguitar");
  // Make Alex and Sam friends for L14
  await playerA.call("/api/friends/request", { handle: friendB.handle });
  await friendB.call("/api/friends/accept", { userId: playerA.userId });
  // Create a band and share MAIN_SONG into it for L7
  const bandRes = await playerA.call("/api/bands/create", { name: "Harbor Band" });
  const bandId: string = bandRes.body.bandId;
  const { ref: _r, id: _i, copy: _c, ...mainContent } = MAIN_SONG;
  const bandSongRes = await playerA.call("/api/bands/library/share-song", {
    bandId,
    song: { chordpro: core.songToChordPro(mainContent) },
    choice: "public",
    localId: MAIN_ID,
  });
  const bandSongId: string = bandSongRes.body.songId;

  // ---------------------------------------------------------------------------
  // L7 where it is off (+ Nashville and Chords only hint)
  // ---------------------------------------------------------------------------
  await test("L7 where it is off", async () => {
    // Re-pin (signin-wall-on): this case signs in itself, so the fresh phone stays on the wall.
    await seedAndOpen(siteA, pageA, `#/song/${MAIN_ID}`, {}, false, null);
    await signInPassword(siteA, pageA, playerA.handle);
    // Re-seed our local songs under this account and verify
    await siteA.evaluate(`localStorage.setItem("leadSheetsLibraryV2", ${js(JSON.stringify(SEED_LIBRARY))})`);
    await openHash(siteA, `#/song/${COPY_ID}`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "friend copy");

    const assertNoOpen = async (label: string, selector = ".chart .pair .lyrics") => {
      const pt = await charCenter(siteA, selector, 0);
      await doubleTap(siteA, pt.x, pt.y, 120);
      expect((await inputState(siteA)).count === 0, `typing opened on ${label}`);
    };

    // 1. Friend's copy
    await assertNoOpen("friend's copy");

    // 2. Band song (open band songs tab first so the phone caches the band song, then open it)
    await openHash(siteA, `#/band/${bandId}?s=songs`);
    await pageA.until(`[...document.querySelectorAll(".band-library-row")].some((el) => el.textContent.includes("Harbor Lanterns"))`, "band songs list", 10000);
    await siteA.evaluate(`[...document.querySelectorAll(".band-library-row")].find((el) => el.textContent.includes("Harbor Lanterns")).click()`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "band song", 10000);
    await assertNoOpen("band song");

    // 3. Live route of own setlist
    await openHash(siteA, `#/live/${SETLIST_ID}/0`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "live route");
    await assertNoOpen("Live route");

    // 4. Full editor preview
    await openHash(siteA, `#/song/${MAIN_ID}`);
    await pageA.until(`document.querySelector(".sheet-name")?.textContent === "Harbor Lanterns"`, "own song");
    await siteA.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await pageA.until(`[...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent.trim() === "Edit")`, "Edit menu");
    await siteA.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.trim() === "Edit").click()`);
    await pageA.until(`!!document.querySelector(".song-editor-preview .chart .pair .lyrics")`, "editor preview");
    await assertNoOpen("editor preview", ".song-editor-preview .chart .pair .lyrics");
    await pageA.click("Cancel", `document.querySelector(".song-editor")`);
    await pageA.until(`!document.querySelector(".song-editor")`, "editor closed");

    // 5. Import preview
    await siteA.evaluate(`location.hash = "#/songs"`);
    await pageA.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Import files")`, "Import files button");
    await pageA.click("Import files");
    await pageA.until(`!!document.querySelector('.song-import input[type="file"]')`, "import sheet");
    await siteA.evaluate(`(() => {
      const input = document.querySelector('.song-import input[type="file"]');
      const dt = new DataTransfer();
      dt.items.add(new File([${js(core.songToChordPro(mainContent))}], "harbor.cho", { type: "text/plain" }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await pageA.until(`!!document.querySelector(".song-import-open")`, "import row ready", 10000);
    await siteA.evaluate(`document.querySelector(".song-import-open").click()`);
    await pageA.until(`!!document.querySelector(".song-import .chart .pair .lyrics")`, "import preview sheet");
    await assertNoOpen("import preview", ".song-import .chart .pair .lyrics");
    await siteA.evaluate(`document.querySelector('.song-import [aria-label="Close"]')?.click()`);
    await settle(120);
    await siteA.evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Leave" || b.textContent.trim() === "Discard" || b.textContent.trim() === "Close")?.click()`);
    await settle(150);

    // 6. Song page while a take is running
    await openHash(siteA, `#/song/${MAIN_ID}`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "song for take");
    await siteA.evaluate(`document.querySelector(".scroll-caret")?.click()`);
    await pageA.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Learn this song")`, "scroll sheet");
    await siteA.evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Learn this song").click()`);
    await pageA.until(`!!document.querySelector('button[aria-label="Learn by user"]')`, "learn chooser");
    await siteA.evaluate(`document.querySelector('button[aria-label="Learn by user"]').click()`);
    await pageA.until(`!!document.querySelector(".teach-bar")`, "take bar");
    // Read on-screen coordinates without calling scrollIntoView (which fires scroll and cancels the take before tap 1).
    const takePt = await elementCenter(siteA, ".chart .pair .lyrics", 0);
    expect(await siteA.evaluate<boolean>(`!!document.querySelector(".teach-bar")`), "take bar disappeared before double-tap");
    await doubleTap(siteA, takePt.x, takePt.y, 120);
    expect((await inputState(siteA)).count === 0, "typing opened on song while take is running");
    await siteA.evaluate(`[...document.querySelectorAll(".teach-bar button")].find((b) => b.textContent.trim() === "Discard")?.click()`);
    await settle(100);
    await siteA.evaluate(`[...document.querySelectorAll(".teach-bar button")].find((b) => b.textContent.trim() === "Discard")?.click()`);
    await pageA.until(`!document.querySelector(".teach-bar")`, "take discarded");

    // 7. Bar row, note, heading open nothing in Chords view
    await assertNoOpen("bar row", ".chart .bars");
    await assertNoOpen("note", ".chart .chart-note");
    await assertNoOpen("heading", ".chart .chart-heading");

    // 8. Nashville view: double-tap shows "Switch to Chords to edit" (role status) and opens nothing
    await siteA.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === "Nashville").click()`);
    await settle(150);
    const nashPt = await charCenter(siteA, ".chart .pair .lyrics", 0);
    await doubleTap(siteA, nashPt.x, nashPt.y, 120);
    const nashStatus = await siteA.evaluate<{ text: string; oneLine: boolean }>(`(() => {
      const el = [...document.querySelectorAll('[role="status"]')].find((e) => e.textContent.trim() === ${js(SWITCH_HINT)});
      if (!el) return { text: "", oneLine: false };
      const range = document.createRange();
      range.selectNodeContents(el);
      const tops = [];
      for (const cr of [...range.getClientRects()].filter((c) => c.width > 0 && c.height > 0)) {
        if (!tops.some((t) => Math.abs(t - cr.top) <= 2)) tops.push(cr.top);
      }
      return { text: el.textContent.trim(), oneLine: tops.length === 1 && el.scrollWidth <= el.clientWidth + 0.5 };
    })()`);
    expect(nashStatus.text === SWITCH_HINT, `Nashville double-tap did not show "${SWITCH_HINT}" (role=status)`);
    expect(nashStatus.oneLine, `Nashville "${SWITCH_HINT}" hint wrapped or clipped at 360 px`);
    expect((await inputState(siteA)).count === 0, "Nashville double-tap opened typing");
    await savePairShots(siteA, "hint-switch-to-chords-360");

    // Next tap (on neutral title area, not Back) clears the hint
    const neutral = await elementCenter(siteA, ".sheet-title");
    await touchTap(siteA, neutral.x, neutral.y, await nextGesture());
    await settle(150);
    const cleared = await siteA.evaluate<boolean>(`![...document.querySelectorAll('[role="status"]')].some((e) => e.textContent.trim() === ${js(SWITCH_HINT)})`);
    expect(cleared, "next tap did not clear Switch to Chords hint");

    // Bar/note/heading in Nashville open nothing and show no hint
    await assertNoOpen("bar row in Nashville", ".chart .bars");
    await assertNoOpen("note in Nashville", ".chart .chart-note");
    await assertNoOpen("heading in Nashville", ".chart .chart-heading");

    // 9. Chords only view: double-tap shows "Switch to Chords to edit" (role status) and opens nothing
    await siteA.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === "Chords only").click()`);
    await settle(150);
    const coPt = await elementCenter(siteA, ".chart .pair", 0);
    await doubleTap(siteA, coPt.x, coPt.y, 120);
    const coStatus = await siteA.evaluate<{ text: string; oneLine: boolean }>(`(() => {
      const el = [...document.querySelectorAll('[role="status"]')].find((e) => e.textContent.trim() === ${js(SWITCH_HINT)});
      if (!el) return { text: "", oneLine: false };
      const range = document.createRange();
      range.selectNodeContents(el);
      const tops = [];
      for (const cr of [...range.getClientRects()].filter((c) => c.width > 0 && c.height > 0)) {
        if (!tops.some((t) => Math.abs(t - cr.top) <= 2)) tops.push(cr.top);
      }
      return { text: el.textContent.trim(), oneLine: tops.length === 1 && el.scrollWidth <= el.clientWidth + 0.5 };
    })()`);
    expect(coStatus.text === SWITCH_HINT, `Chords only double-tap did not show "${SWITCH_HINT}" (role=status)`);
    expect(coStatus.oneLine, `Chords only "${SWITCH_HINT}" hint wrapped or clipped at 360 px`);
    expect((await inputState(siteA)).count === 0, "Chords only double-tap opened typing");
  });

  // ---------------------------------------------------------------------------
  // L12 two phones, real Worker (sync + offline edit + no duplicate song)
  // ---------------------------------------------------------------------------
  const syncUser = await passwordPlayer(base, origin, "Jordan Keys", "jordankeys");
  const siteB = await slowed(await openSite(root, "lyric-edit-b", () => proxyBase));
  closers.push(() => siteB.close());
  const pageB = await setupPhone(siteB);

  const serverRow = async (key: string) => {
    const reply = await syncUser.call("/api/backup", { since: 0, changes: [] }, { "x-song-shape": "chordpro" });
    return (reply.body.rows as { key: string; value: string }[]).find((r) => r.key === key)?.value ?? null;
  };

  // ---------------------------------------------------------------------------
  // L7b a gesture whose first press came while a take was running
  // ---------------------------------------------------------------------------
  await test("L7b a double-tap that ends the take opens nothing", async () => {
    // Every press as the page saw it, with whether the take bar was still up, so a take that ended early cannot pass as "off".
    const startTake = async () => {
      await openHash(siteA, `#/song/${MAIN_ID}`);
      await pageA.until(`document.readyState === "complete" && !!document.querySelector(".chart .pair")`, "song for take");
      // L7 leaves the song in Chords only view.
      await siteA.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === "Chords").click()`);
      await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "Chords view");
      await siteA.evaluate(`(() => {
        window.__presses = [];
        for (const type of ["pointerdown", "click", "dblclick"]) window.addEventListener(type, (e) => window.__presses.push({ type, take: !!document.querySelector(".teach-bar"), lyric: !!e.target.closest?.(".lyrics") }), true);
        document.querySelector(".scroll-caret").click();
      })()`);
      await pageA.click("Learn this song");
      await pageA.until(`!!document.querySelector('button[aria-label="Learn by user"]')`, "learn chooser");
      await siteA.evaluate(`document.querySelector('button[aria-label="Learn by user"]').click()`);
      await pageA.until(`!!document.querySelector(".teach-bar")`, "take bar");
      await settle(300);
      await siteA.evaluate(`void (window.__presses = [])`);
    };
    // A lyric nothing covers, found without scrolling: a scroll ends the take before the first tap.
    const openLyric = async () => {
      const point = await siteA.evaluate<{ x: number; y: number } | null>(`(() => {
        for (const el of document.querySelectorAll(".chart .pair .lyrics")) {
          const r = el.getBoundingClientRect();
          const x = Math.round(r.left + Math.min(r.width / 2, 60));
          const y = Math.round(r.top + r.height / 2);
          if (r.width > 0 && el.contains(document.elementFromPoint(x, y))) return { x, y };
        }
        return null;
      })()`);
      if (!point) throw new Failed("no uncovered lyric while the take is running");
      return point;
    };
    type Press = { type: string; take: boolean; lyric: boolean };
    const presses = () => siteA.evaluate<Press[]>(`window.__presses`);
    const opened = async () => (await inputState(siteA)).count > 0;

    // Touch: tap 1 ends the take, tap 2 lands on a sheet that can be edited again.
    await startTake();
    const lyric = await openLyric();
    await doubleTap(siteA, lyric.x, lyric.y, 120);
    const touched = await presses();
    const downs = touched.filter((p) => p.type === "pointerdown");
    expect(downs.length === 2 && downs[0].take && downs[0].lyric, `the first tap did not land on a lyric during the take: ${js(touched)}`);
    expect(!(await opened()), `a double-tap that began during a take opened typing: ${js(touched)}`);

    // Mouse: the same on a computer.
    await startTake();
    const at = await openLyric();
    for (const clickCount of [1, 2]) {
      await siteA.send("Input.dispatchMouseEvent", { type: "mousePressed", x: at.x, y: at.y, button: "left", clickCount });
      await siteA.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at.x, y: at.y, button: "left", clickCount });
    }
    await settle(150);
    const clicked = await presses();
    expect(clicked.some((p) => p.type === "dblclick") && clicked[0].take, `no double-click that began during the take: ${js(clicked)}`);
    expect(!(await opened()), `a double-click that began during a take opened typing: ${js(clicked)}`);

    // Holding a chord: the hold that ends the take does not go on to lift the chord either.
    await startTake();
    const chord = await siteA.evaluate<{ x: number; y: number } | null>(`(() => {
      for (const el of document.querySelectorAll(".chart .pair .chords")) {
        const r = el.getBoundingClientRect();
        const x = Math.round(r.left + 5);
        const y = Math.round(r.top + r.height / 2);
        if (/^\\S/.test(el.textContent) && el.contains(document.elementFromPoint(x, y))) return { x, y };
      }
      return null;
    })()`);
    if (!chord) throw new Failed("no uncovered chord while the take is running");
    const held = await nextGesture();
    await sendTouch(siteA, "touchStart", [{ ...chord, id: 1 }], held);
    await sendTouch(siteA, "touchEnd", [], held + 0.7);
    await settle(150);
    expect((await presses())[0]?.take === true, "the hold did not begin during the take");
    expect(await siteA.evaluate<boolean>(`!document.querySelector('[role="dialog"]')`), "a hold that began during a take opened the chord picker");

    // The take is over, so the next double-tap is an ordinary one.
    await pageA.until(`!document.querySelector(".teach-bar")`, "the take to end");
    const after = await openLyric();
    await doubleTap(siteA, after.x, after.y, 120);
    expect(await opened(), "a fresh double-tap after the take did not open typing");
    // And right after the tap that ended a take: that tap must not count against the pair that follows it.
    await startTake();
    const three = await openLyric();
    const t = await nextGesture();
    await touchTap(siteA, three.x, three.y, t);
    await touchTap(siteA, three.x, three.y, t + 0.5);
    await touchTap(siteA, three.x, three.y, t + 0.62);
    await settle(150);
    expect(await opened(), "a double-tap half a second after the tap that ended the take did not open typing");
  });

  await test("L12 two phones, real Worker", async () => {
    // Phone A signs in with seeded song 901 and syncs
    // Re-pin (signin-wall-on): this case signs in itself, so the fresh phone stays on the wall.
    await seedAndOpen(siteA, pageA, "#/songs", {}, false, null);
    await signInPassword(siteA, pageA, syncUser.handle, undefined, true);
    await triggerSync(siteA);
    const serverSongBefore = await serverRow(`${core.SONG_ROW}.${MAIN_ID}`);
    expect(serverSongBefore !== null, "song 901 did not back up to server before edit");

    // Phone A opens song 901, types "old ", saves, syncs
    await siteA.evaluate(`location.hash = "#/song/${MAIN_ID}"`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "A opens 901");
    const sPtA = await charCenter(siteA, ".chart .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await doubleTap(siteA, sPtA.x, sPtA.y, 120);
    if ((await inputState(siteA)).count !== 1) throw new Failed("Phone A double-tap did not open typing");
    await siteA.send("Input.insertText", { text: "old " });
    await clickDone(siteA);
    await leaveScreen(siteA);
    await pageA.until(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`, "A save prompt");
    await pageA.click("Save", `document.querySelector("[role=dialog]")`);
    await settle(200);
    await triggerSync(siteA);

    const serverSongAfter = await serverRow(`${core.SONG_ROW}.${MAIN_ID}`);
    expect(serverSongAfter === serverSongBefore, "server song row changed after lyric edit");

    // Phone B (separate browser profile) signs in to same account and syncs
    await siteB.send("Page.navigate", { url: `${siteB.origin}/#/songs` });
    await signInPassword(siteB, pageB, syncUser.handle);
    await triggerSync(siteB);
    await siteB.send("Page.navigate", { url: `${siteB.origin}/#/songs` });
    await pageB.until(`document.querySelectorAll(".song-row").length > 0`, "B songs list");

    const bHarborRows = await siteB.evaluate<number>(`[...document.querySelectorAll(".song-row .song-title")].filter((el) => el.textContent.includes("Harbor Lanterns")).length`);
    expect(bHarborRows === 1, `Phone B My Songs had ${bHarborRows} Harbor Lanterns rows, want 1`);

    await siteB.evaluate(`location.hash = "#/song/${MAIN_ID}"`);
    await pageB.until(`!!document.querySelector(".chart .pair .lyrics")`, "B opens 901");
    expect((await firstPair(siteB)).lyrics === TYPED_LYRICS, `Phone B My version showed ${js((await firstPair(siteB)).lyrics)}, want ${js(TYPED_LYRICS)}`);

    await siteB.evaluate(`[...document.querySelectorAll('.song-line [role="radio"]')].find((b) => b.textContent.trim() === "Original")?.click()`);
    await settle(150);
    expect((await firstPair(siteB)).lyrics === ORIG_LYRICS, `Phone B Original showed ${js((await firstPair(siteB)).lyrics)}`);

    // Switch B back to My version, go offline, edit again, save, reload, go online, sync
    await siteB.evaluate(`[...document.querySelectorAll('.song-line [role="radio"]')].find((b) => b.textContent.trim() === "My version")?.click()`);
    await settle(150);
    await siteB.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    const sPtB = await charCenter(siteB, ".chart .pair .lyrics", TYPED_LYRICS.indexOf("silver"));
    await doubleTap(siteB, sPtB.x, sPtB.y, 120);
    if ((await inputState(siteB)).count !== 1) throw new Failed("Phone B offline double-tap did not open");
    await siteB.send("Input.insertText", { text: "bright " });
    await clickDone(siteB);
    await leaveScreen(siteB);
    await pageB.until(`(document.querySelector("[role=dialog]")?.textContent ?? "").includes(${js(ASK)})`, "B offline save prompt");
    await pageB.click("Save", `document.querySelector("[role=dialog]")`);
    await settle(200);

    const verse1Lyrics = (site: Site) =>
      site.evaluate<string>(`[...document.querySelectorAll(".chart .chart-section:first-of-type .pair .lyrics")].map((el) => el.textContent.trim()).join(" ")`);

    // Reopen while offline
    await siteB.evaluate(`location.hash = "#/song/${MAIN_ID}"`);
    await pageB.until(`!!document.querySelector(".chart .pair .lyrics")`, "B reopened offline");
    const B_EDITED = "Paper boats on a old bright silver tide";
    expect((await verse1Lyrics(siteB)) === B_EDITED, `Phone B offline showed ${js(await verse1Lyrics(siteB))}`);

    // Go back online and sync B, then A
    await siteB.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await siteB.send("Page.reload");
    await pageB.until(`!!document.querySelector(".chart .pair .lyrics")`, "B reloaded online");
    expect((await verse1Lyrics(siteB)) === B_EDITED, `Phone B after reload showed ${js(await verse1Lyrics(siteB))}`);
    await triggerSync(siteB);
    await triggerSync(siteA);

    await siteA.send("Page.navigate", { url: `${siteA.origin}/#/songs` });
    await pageA.until(`document.querySelectorAll(".song-row").length > 0`, "A songs list after B sync");
    const aHarborRows = await siteA.evaluate<number>(`[...document.querySelectorAll(".song-row .song-title")].filter((el) => el.textContent.includes("Harbor Lanterns")).length`);
    expect(aHarborRows === 1, `Phone A My Songs had ${aHarborRows} Harbor Lanterns rows, want 1`);
    await siteA.evaluate(`location.hash = "#/song/${MAIN_ID}"`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "A opens 901 after B sync");
    expect((await verse1Lyrics(siteA)) === B_EDITED, `Phone A showed ${js(await verse1Lyrics(siteA))}, want ${js(B_EDITED)}`);
  });

  // ---------------------------------------------------------------------------
  // L13 an older build's write
  // ---------------------------------------------------------------------------
  await test("L13 an older build's write", async () => {
    const mergeUser = await passwordPlayer(base, origin, "Casey Bass", "caseybass");

    // Phone A seeds song 901 and syncs initial state; Phone B syncs that initial state
    // Re-pin (signin-wall-on): this case signs in itself, so the fresh phone stays on the wall.
    await seedAndOpen(siteA, pageA, "#/songs", {}, false, null);
    await signInPassword(siteA, pageA, mergeUser.handle, undefined, true);
    await triggerSync(siteA);

    await siteB.send("Network.clearBrowserCookies");
    await openHash(siteB, "#/songs");
    await siteB.evaluate(`localStorage.clear()`);
    await openHash(siteB, "#/songs");
    await signInPassword(siteB, pageB, mergeUser.handle);
    await triggerSync(siteB);

    // Phone A writes a version WITH chart and syncs to server
    const aChart = editedChartFor(TYPED_LYRICS, TYPED_CHORDS);
    await siteA.evaluate(`localStorage.setItem(${js(VERSIONS_KEY(MAIN_ID))}, ${js(JSON.stringify({
      versions: [{ name: "My version", semitones: 0, scrollPercent: 100, notation: "notes", chart: aChart, ...EVEN_PACE }],
      selected: 0,
    }))})`);
    await triggerSync(siteA);

    // Phone B (before pulling A's version) rewrites the version WITHOUT chart (what an older build writes)
    await siteB.evaluate(`localStorage.setItem(${js(VERSIONS_KEY(MAIN_ID))}, ${js(JSON.stringify({
      versions: [{ name: "My version", semitones: 2, scrollPercent: 100, notation: "notes", ...EVEN_PACE }],
      selected: 0,
    }))})`);
    await triggerSync(siteB);
    await triggerSync(siteA);

    for (const [label, site, page] of [["Phone A", siteA, pageA], ["Phone B", siteB, pageB]] as const) {
      const stored = await site.evaluate<{ versions: { name: string; chart?: string }[] }>(`JSON.parse(localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))}) ?? '{"versions":[]}')`);
      const withChart = stored.versions.filter((v) => typeof v.chart === "string" && v.chart.includes("old silver"));
      const withoutChart = stored.versions.filter((v) => v.chart === undefined);
      expect(stored.versions.length === 2, `${label} had ${stored.versions.length} versions, want 2 (${js(stored.versions.map((v) => v.name))})`);
      expect(withChart.length === 1 && withoutChart.length === 1, `${label} lost chart or older version (${js(stored.versions)})`);

      // Verify the chart version actually renders A's typed words on this phone (fails on commit 1!)
      const chartIdx = stored.versions.findIndex((v) => typeof v.chart === "string");
      await site.evaluate(`(() => {
        const cur = JSON.parse(localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))}));
        cur.selected = ${chartIdx};
        localStorage.setItem(${js(VERSIONS_KEY(MAIN_ID))}, JSON.stringify(cur));
      })()`);
      await openHash(site, `#/song/${MAIN_ID}`);
      await page.until(`!!document.querySelector(".chart .pair .lyrics")`, `${label} opens chart version`);
      expect((await firstPair(site)).lyrics === TYPED_LYRICS, `${label} did not render typed words (${js((await firstPair(site)).lyrics)})`);
    }
  });

  // ---------------------------------------------------------------------------
  // L14 a send carries no chart
  // ---------------------------------------------------------------------------
  await test("L14 a send carries no chart", async () => {
    const SECRET = "Paper boats on a secret silver tide";
    const secretChart = editedChartFor(SECRET, chordRowAt([["G", 0], ["D/F#", 12], ["Em", SECRET.indexOf("tide")]]));
    const timedWithChart = {
      name: "Stage take",
      bpm: 96,
      marks: [{ at: 0, progress: 0 }, { at: 190, progress: 1 }],
      semitones: 0,
      scrollPercent: 100,
      notation: "notes" as const,
      chart: secretChart,
    };

    // Pure check: version loads with chart, and timingVersions omits chart
    fakeStore.clear();
    fakeStore.set(VERSIONS_KEY(MAIN_ID), JSON.stringify({ versions: [timedWithChart], selected: 0 }));
    const loaded = core.loadSongVersions(core.localRef(MAIN_ID)).versions[0] as { chart?: string } | undefined;
    expect(typeof loaded?.chart === "string" && loaded.chart.includes("secret silver"), "loadSongVersions did not load version chart yet");
    const forSend = core.timingVersions(core.localRef(MAIN_ID));
    expect(forSend.length === 1 && !("chart" in forSend[0]) && !JSON.stringify(forSend).includes("secret silver"), `timingVersions leaked chart: ${js(forSend)}`);

    // Real UI send request to friendB on the real Worker
    // Re-pin (signin-wall-on): this case signs in itself, so the fresh phone stays on the wall.
    await seedAndOpen(siteA, pageA, "#/songs", {}, false, null);
    await signInPassword(siteA, pageA, playerA.handle);
    await siteA.evaluate(`(() => {
      localStorage.setItem("leadSheetsLibraryV2", ${js(JSON.stringify(SEED_LIBRARY))});
      localStorage.setItem(${js(VERSIONS_KEY(MAIN_ID))}, ${js(JSON.stringify({ versions: [timedWithChart], selected: 0 }))});
    })()`);
    await openHash(siteA, `#/song/${MAIN_ID}`);
    await pageA.until(`!!document.querySelector(".chart .pair .lyrics")`, "song for send");

    await siteA.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await pageA.until(`[...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent.includes("Send to a friend"))`, "Send menu item");
    await siteA.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.includes("Send to a friend")).click()`);
    await pageA.until(`[...document.querySelectorAll(".send-song-sheet button")].some((b) => b.textContent.includes("Sam Guitar"))`, "friend in send sheet");
    await siteA.evaluate(`[...document.querySelectorAll(".send-song-sheet button")].find((b) => b.textContent.includes("Sam Guitar")).click()`);
    await pageA.until(`[...document.querySelectorAll(".send-song-sheet label")].some((l) => l.textContent.includes("Stage take"))`, "Stage take checkbox");
    await siteA.evaluate(`[...document.querySelectorAll(".send-song-sheet label")].find((l) => l.textContent.includes("Stage take")).querySelector("input").click()`);
    await pageA.click("Public", `document.querySelector(".send-song-sheet")`);
    await pageA.click("Send to Sam Guitar", `document.querySelector(".send-song-sheet")`);
    await pageA.until(`location.hash.startsWith("#/messages/")`, "DM room after send", 10000);

    const dmRoom = (await friendB.call("/api/chat/dm", { userId: playerA.userId })).body.roomId as string;
    const msgs = ((await friendB.call("/api/chat/open", { roomId: dmRoom })).body.messages as { kind: string; text: string }[]).filter((m) => m.kind === "song");
    expect(msgs.length > 0, "no song message arrived in DM");
    const latest = msgs.at(-1)!;
    expect(!latest.text.includes("secret silver"), `sent song body contained version's typed words`);
    const parsedMsg = JSON.parse(latest.text) as { versions: Record<string, unknown>[] };
    expect(parsedMsg.versions.length === 1 && !("chart" in parsedMsg.versions[0]), `sent version carried chart field: ${js(parsedMsg.versions)}`);
  });
} finally {
  for (const close of closers.reverse()) {
    try {
      await close();
    } catch {}
  }
}

if (failures > 0) {
  console.error(`check:lyric-edit failed (${failures} case${failures === 1 ? "" : "s"})`);
  process.exit(1);
}
console.log(`check:lyric-edit passed: L1-L24 and G1-G3 ok (property loop seed=${SEED}, ${PROP_COUNT} runs)`);
