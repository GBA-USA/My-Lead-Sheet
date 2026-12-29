/**
 * Quick chord edit: cases C1 to C23 and guards G3 to G4 (G1 and G2 also run via their own npm checks).
 * Drives the built app in headless Chrome (360 x 740 default, plus 360/390 in C11/C16, 360..1440 in C17 and 360/768/1280 in C19)
 * with touch emulation on and explicit event-clock timestamps via Input.dispatchTouchEvent. No Worker needed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "esbuild";
import type { ChartLine, ChartSection, KeyMode, Song } from "../src/types.ts";
import { appPage, settle } from "./app-page.ts";
import { chordAnchors, type Row } from "./chord-anchors.ts";
import { openSite, type Site } from "./chrome.ts";
import { leaveScreen } from "./nav-shell.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.CHORD_EDIT_SHOTS;
const js = (value: unknown) => JSON.stringify(value);

/** Line limit of src/App.tsx, the same as check:lyric-edit G3 (guard G4). */
const APP_LINE_LIMIT = 483;
const SEED_C7 = 20261203;
const SEED_C14 = 20261204;
const LOOP_COUNT = 500;
const REVIEW_WIDTHS = [360, 390, 768, 1024, 1280, 1440] as const;
const PILL_WIDTHS = [360, 768, 1280] as const;

const ASK = "Save this as your version?";
const SWITCH_HINT = "Switch to Chords to edit";
const NOT_CHORD = "That is not a chord name";

// -----------------------------------------------------------------------------
// Pure module bundles (new exports loaded inside try so commit 1 fails cleanly)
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
  typeof import("../src/song-text.ts") &
  typeof import("../src/music.ts") & {
    chordsOfKey?: (root: string, mode: KeyMode, semitones?: number) => string[];
  };

const coreBuilt = await bundle({
  stdin: {
    contents: [
      'export * from "./src/chordpro.ts";',
      'export * from "./src/storage.ts";',
      'export * from "./src/song-version.ts";',
      'export * from "./src/chart-fit.ts";',
      'export * from "./src/song-text.ts";',
      'export * from "./src/music.ts";',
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

type ChordEdit =
  | { kind: "replace"; section: number; line: number; token: number; chord: string; semitones?: number }
  | { kind: "move"; section: number; line: number; token: number; column: number };

type QuickEditMod = {
  replaceChordInLine?: (line: ChartLine, tokenIndex: number, nextName: string) => ChartLine;
  moveChordInLine?: (line: ChartLine, tokenIndex: number, targetCol: number) => ChartLine;
  storedChordName?: (picked: string, song: Song, semitones: number) => string;
  chordListForSong?: (song: Song, semitones: number) => { inSong: string[]; inKey: string[] };
  applyChordEdit?: (song: Song, edit: ChordEdit) => ChartSection[];
  editSongChord?: (song: Song, edit: ChordEdit) => string | null;
};

let quickEdit: QuickEditMod = {};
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
  } catch {
    quickEdit = {};
  }
}

// -----------------------------------------------------------------------------
// Made-up test songs (A major: Paper boats on a silver tide + F#m + Intro bars)
// -----------------------------------------------------------------------------
const MAIN_ID = 931;
const COPY_ID = 932;
const SETLIST_ID = 940;
const TEST_USER = { userId: "u-chord-edit", handle: "alex", displayName: "Alex", ways: [] };

function chordRowAt(placed: [string, number][]): string {
  let row = "";
  for (const [chord, at] of placed) row = row.padEnd(at) + chord;
  return row;
}

const INTRO_BARS = "| A | D | E | A |";
const ORIG_LYRICS = "Paper boats on a silver tide";
const ORIG_CHORDS = chordRowAt([
  ["A", ORIG_LYRICS.indexOf("Paper")],
  ["D/F#", ORIG_LYRICS.indexOf("on")],
  ["E", ORIG_LYRICS.indexOf("tide")],
]);
const VERSE1_LINE1_LYRICS = "Drifting slow beneath the moon";
const VERSE1_LINE1_CHORDS = chordRowAt([
  ["F#m", VERSE1_LINE1_LYRICS.indexOf("Drifting")],
  ["E", VERSE1_LINE1_LYRICS.indexOf("moon")],
]);
const LONG_LYRICS = "Lanterns glow along the harbor wall beside the quiet pine";
const LONG_CHORDS = chordRowAt([
  ["A", LONG_LYRICS.indexOf("Lanterns")],
  ["D/F#", LONG_LYRICS.indexOf("harbor")],
  ["E", LONG_LYRICS.indexOf("quiet")],
]);
const VERSE2_LYRICS = "Wooden oars against the stone";
const VERSE2_CHORDS = chordRowAt([
  ["A", VERSE2_LYRICS.indexOf("Wooden")],
  ["D/F#", VERSE2_LYRICS.indexOf("against")],
  ["F#m", VERSE2_LYRICS.indexOf("stone")],
]);

function makeSong(id: number, title: string, copy?: Song["copy"]): Song {
  const extraVerses: ChartSection[] = Array.from({ length: 5 }, (_, i) => ({
    heading: `Verse ${i + 2}`,
    lines: [
      { chords: VERSE2_CHORDS, lyrics: `${VERSE2_LYRICS} ${i + 2}` },
      { lyrics: `Quiet ripples fade away ${i + 2}` },
    ],
  }));
  return {
    ref: core.localRef(id),
    id,
    title,
    artist: "Harbor Trio",
    keyLabel: "A major",
    keyRoot: "A",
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
        heading: "Intro",
        lines: [{ bars: INTRO_BARS }],
      },
      {
        heading: "Verse 1",
        lines: [
          { chords: ORIG_CHORDS, lyrics: ORIG_LYRICS },
          { chords: VERSE1_LINE1_CHORDS, lyrics: VERSE1_LINE1_LYRICS },
          { lyrics: "Soft waves wash along the pier" },
        ],
      },
      {
        heading: "Chorus",
        lines: [
          { chords: LONG_CHORDS, lyrics: LONG_LYRICS },
          { lyrics: "Hold the steady beat until the dawn" },
        ],
      },
      ...extraVerses,
    ],
  };
}

const MAIN_SONG = makeSong(MAIN_ID, "Silver Harbor");
const COPY_SONG = makeSong(COPY_ID, "Borrowed Silver", { id: "copy-friend-932", canSendOn: false, from: { name: "Sam" } });

const SEED_LIBRARY = {
  songs: [MAIN_SONG, COPY_SONG].map((song) => core.songToStored(song)),
  setlists: [{ id: SETLIST_ID, name: "Harbor Set", songIds: [MAIN_ID] }],
  seedPrints: { songs: {}, setlists: {} },
  lastSongId: MAIN_ID,
};

const VERSIONS_KEY = (id: number) => `leadSheetsScrollVersions.${id}`;
const DRAFT_KEY = (id: number, owner?: string) => `leadSheetsSongDraft.${id}${owner ? `.${owner}` : ""}`;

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
    // A case that throws mid-hold must not leave a finger down for the next case.
    touchClock += 0.02;
    await site.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [], timestamp: touchClock }).catch(() => undefined);
  }
  if (problems.length) failures += 1;
  console.log(problems.length ? `FAIL ${name}: ${problems[0].split("\n")[0]}` : `ok   ${name}`);
}

// -----------------------------------------------------------------------------
// Local API stub (no Worker needed; supports /api/me for band song & import preview in C9)
// -----------------------------------------------------------------------------
/** Whether the phone on screen holds the test user's session: only one seeded signed in, so a launch with no mark finds no account. */
let stubSession = false;
const stubServer = createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  if (path === "/api/me") {
    res.writeHead(stubSession ? 200 : 401, { "content-type": "application/json" });
    res.end(JSON.stringify(stubSession ? { account: TEST_USER } : { error: "signed-out" }));
    return;
  }
  if (path === "/api/auth/config") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ google: false, password: false, previewOpen: false }));
    return;
  }
  // No answer about a band, so its song plays from this phone. A 404 would say the band is gone, and the page then drops the song.
  if (path.startsWith("/api/bands/")) {
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "offline" }));
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: "not-found" }));
});
await new Promise<void>((resolve) => stubServer.listen(0, "127.0.0.1", resolve));
const stubAddr = stubServer.address();
const stubBase = `http://127.0.0.1:${typeof stubAddr === "object" && stubAddr ? stubAddr.port : 0}`;

// -----------------------------------------------------------------------------
// Browser & touch helpers (copied shape from check-lyric-edit.ts)
// -----------------------------------------------------------------------------
let touchClock = Math.floor(Date.now() / 1000) + 100;
let navSeq = 0;

async function setViewport(site: Site, width: number, height = 740, mobile = width < 768) {
  await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile });
}

async function setupPhone(site: Site) {
  const page = await appPage(site);
  await setViewport(site, 360, 740);
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  return page;
}

async function openHash(site: Site, hash: string) {
  navSeq += 1;
  await site.send("Page.navigate", { url: `${site.origin}/?n=${navSeq}${hash}` });
}

async function seedAndOpen(
  site: Site,
  page: Awaited<ReturnType<typeof appPage>>,
  hash: string,
  extraStorage: Record<string, string> = {},
) {
  await openHash(site, "#/songs");
  await page.until(`document.readyState === "complete" && !!document.querySelector(".app")`, "page load");
  await site.evaluate(`(() => {
    localStorage.clear();
    localStorage.setItem("leadSheetsLibraryV2", ${js(JSON.stringify(SEED_LIBRARY))});
    for (const [k, v] of Object.entries(${js(extraStorage)})) localStorage.setItem(k, v);
  })()`);
  stubSession = "leadSheetsSignedIn" in extraStorage;
  await openHash(site, hash);
  await page.until(`document.readyState === "complete" && !!document.querySelector(".app")`, "app mount");
  if (hash.startsWith("#/song/") || hash.startsWith("#/live/") || hash.startsWith("#/band/")) {
    await page.until(`!!document.querySelector(".sheet .chart")`, "sheet chart");
    await site.evaluate(`document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))`);
  }
}

async function touchTap(site: Site, x: number, y: number, durationSec = 0.02) {
  touchClock += 2;
  const rx = Math.round(x);
  const ry = Math.round(y);
  await site.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: rx, y: ry, id: 1 }],
    timestamp: touchClock,
  });
  touchClock += durationSec;
  await site.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
    timestamp: touchClock,
  });
}

async function touchDoubleTap(site: Site, x: number, y: number, gapSec = 0.12) {
  touchClock += 2;
  const rx = Math.round(x);
  const ry = Math.round(y);
  for (let i = 0; i < 2; i += 1) {
    if (i === 1) touchClock += gapSec;
    await site.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: rx, y: ry, id: 1 }],
      timestamp: touchClock,
    });
    touchClock += 0.02;
    await site.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
      timestamp: touchClock,
    });
  }
  await settle(150);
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

async function touchSwipe(site: Site, x: number, startY: number, deltaY: number, totalSec = 0.3) {
  touchClock += 2;
  const steps = 6;
  await site.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: Math.round(x), y: Math.round(startY), id: 1 }],
    timestamp: touchClock,
  });
  for (let i = 1; i <= steps; i += 1) {
    touchClock += totalSec / steps;
    await site.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: Math.round(x), y: Math.round(startY + (deltaY * i) / steps), id: 1 }],
      timestamp: touchClock,
    });
  }
  touchClock += 0.016;
  await site.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
    timestamp: touchClock,
  });
}

/** Starts a 600 ms touch hold (under 10 px movement) without releasing yet. */
async function touchHold(site: Site, x: number, y: number, dx = 2, dy = 0) {
  touchClock += 2;
  const rx = Math.round(x);
  const ry = Math.round(y);
  await site.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: rx, y: ry, id: 1 }],
    timestamp: touchClock,
  });
  touchClock += 0.6;
  await site.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: rx + dx, y: ry + dy, id: 1 }],
    timestamp: touchClock,
  });
}

async function touchMoveSteps(site: Site, fromX: number, fromY: number, toX: number, toY: number, steps = 5) {
  for (let i = 1; i <= steps; i += 1) {
    touchClock += 0.02;
    await site.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: Math.round(fromX + ((toX - fromX) * i) / steps),
          y: Math.round(fromY + ((toY - fromY) * i) / steps),
          id: 1,
        },
      ],
      timestamp: touchClock,
    });
  }
}

async function touchRelease(site: Site) {
  touchClock += 0.02;
  await site.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
    timestamp: touchClock,
  });
}

async function touchCancel(site: Site) {
  touchClock += 0.02;
  await site.send("Input.dispatchTouchEvent", {
    type: "touchCancel",
    touchPoints: [],
    timestamp: touchClock,
  });
}

async function pressKey(site: Site, key: string, code: string, windowsVirtualKeyCode: number) {
  await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode });
  await site.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
}

/** Bounding box and center of a character inside `selector[nth]` (firstChild text node). */
async function charRect(
  site: Site,
  selector: string,
  charIndex: number,
  nth = 0,
  scroll = true,
): Promise<{ left: number; top: number; right: number; bottom: number; x: number; y: number }> {
  const rect = await site.evaluate<{ left: number; top: number; right: number; bottom: number; x: number; y: number } | null>(`(() => {
    const el = document.querySelectorAll(${js(selector)})[${nth}];
    if (!el) return null;
    if (${scroll}) el.scrollIntoView({ block: "center", behavior: "instant" });
    const node = el.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    const len = node.textContent.length;
    const at = Math.max(0, Math.min(len - 1, ${charIndex}));
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, Math.min(len, at + 1));
    const r = range.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!rect) throw new Failed(`element ${selector}[${nth}] not found`);
  return rect;
}

/** Center of a character inside `selector[nth]` (firstChild text node). */
async function charCenter(
  site: Site,
  selector: string,
  charIndex: number,
  nth = 0,
  scroll = true,
): Promise<{ x: number; y: number }> {
  const rect = await charRect(site, selector, charIndex, nth, scroll);
  return { x: rect.x, y: rect.y };
}

/** Center of a token matching `tokenText` (or `occ`-th occurrence) inside `selector[nth]`. */
async function tokenCenter(
  site: Site,
  selector: string,
  tokenText: string,
  nth = 0,
  occ = 0,
  scroll = true,
): Promise<{ x: number; y: number }> {
  const point = await site.evaluate<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelectorAll(${js(selector)})[${nth}];
    if (!el) return null;
    if (${scroll}) el.scrollIntoView({ block: "center", behavior: "instant" });
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let seen = 0;
    for (let node; (node = walker.nextNode()); ) {
      for (const m of node.textContent.matchAll(/[^\\s|]+/g)) {
        if (m[0] !== ${js(tokenText)}) continue;
        if (seen === ${occ}) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const r = range.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        seen += 1;
      }
    }
    return null;
  })()`);
  if (!point) throw new Failed(`token ${js(tokenText)} not found in ${selector}[${nth}]`);
  return point;
}

/** Page expression: the label of the lifted chord once one lifts, or "" when none lifts within `ms`. */
function liftedLabelWithin(ms: number): string {
  return `new Promise((resolve) => {
    const end = performance.now() + ${ms};
    const poll = () => {
      const label = document.querySelector('[data-chord-lifted="true"]')?.getAttribute("data-chord-label") ?? "";
      if (label || performance.now() >= end) resolve(label);
      else requestAnimationFrame(poll);
    };
    poll();
  })`;
}

async function verse1Pair(site: Site): Promise<{ chords: string; lyrics: string }> {
  return site.evaluate<{ chords: string; lyrics: string }>(`(() => {
    const pair = document.querySelector(".chart .chart-section:nth-of-type(2) .pair");
    return {
      chords: pair?.querySelector(".chords")?.textContent ?? "",
      lyrics: pair?.querySelector(".lyrics")?.textContent ?? "",
    };
  })()`);
}

async function savePairShots(site: Site, name: string) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  const prev = await site.evaluate<string>(`document.documentElement.dataset.theme ?? "stage"`);
  for (const [theme, suffix] of [["day", "light"], ["stage", "dark"]] as const) {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
    await settle(180);
    const shot = await site.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(shots, `${name}-${suffix}.png`), Buffer.from(shot.data, "base64"));
  }
  await site.evaluate(`document.documentElement.dataset.theme = ${js(prev)}`);
}

// -----------------------------------------------------------------------------
// Guard G4 (App.tsx line limit) + Pure property loop C14
// -----------------------------------------------------------------------------
await test("G4 App.tsx", () => {
  const lines = readFileSync(join(root, "src", "App.tsx"), "utf8").replace(/\r?\n$/, "").split("\n").length;
  expect(lines <= APP_LINE_LIMIT, `src/App.tsx grew to ${lines} lines (limit ${APP_LINE_LIMIT})`);
});

await test("C14 property loop", () => {
  if (typeof quickEdit.replaceChordInLine !== "function") throw new Failed("replaceChordInLine does not exist yet");
  if (typeof quickEdit.moveChordInLine !== "function") throw new Failed("moveChordInLine does not exist yet");
  const replace = quickEdit.replaceChordInLine;
  const move = quickEdit.moveChordInLine;

  let state = SEED_C14 >>> 0;
  const nextInt = (max: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % max;
  };
  const pick = <T,>(arr: readonly T[]): T => arr[nextInt(arr.length)];

  const VALID_CHORDS = [
    "A", "Bm", "C#m", "D", "D/F#", "E", "F#m", "F#m7b5", "G#dim", "C/E", "N.C.", "Bbmaj7", "Am9", "E7#9", "Dsus4", "G6/9",
  ] as const;
  const WORDS = [
    "paper", "boats", "silver", "tide", "lantern", "harbor", "wind", "pine", "shore", "moon",
    "drift", "quiet", "bell", "river", "stone", "meadow", "light", "harbor's",
  ] as const;

  let anchoredChecked = 0;

  for (let iter = 0; iter < LOOP_COUNT; iter += 1) {
    const wordCount = 4 + nextInt(5);
    const baseWords = Array.from({ length: wordCount }, () => pick(WORDS));
    const baseLyrics = baseWords.join(" ");
    const wordStarts: number[] = [];
    for (const m of baseLyrics.matchAll(/\S+/g)) wordStarts.push(m.index);

    const chordCount = 1 + nextInt(4); // 1..4 chords
    const chosen: { name: string; at: number }[] = [];
    const used = new Set<number>();
    for (let c = 0; c < chordCount; c += 1) {
      const wi = nextInt(wordStarts.length);
      const at = wordStarts[wi] + nextInt(Math.min(2, baseWords[wi].length));
      if (used.has(at)) continue;
      used.add(at);
      chosen.push({ name: pick(VALID_CHORDS), at });
    }
    chosen.sort((a, b) => a.at - b.at);
    const line0: ChartLine = core.placeChords(chosen, baseLyrics).line;

    const fail = (why: string) => {
      throw new Failed(`seed=${SEED_C14} iter=${iter}: ${why}`);
    };

    const verifyCommon = (before: ChartLine, after: ChartLine, label: string) => {
      const bTok = [...(before.chords ?? "").matchAll(/\S+/g)].map((m) => ({ name: m[0], at: m.index }));
      const aTok = [...(after.chords ?? "").matchAll(/\S+/g)].map((m) => ({ name: m[0], at: m.index }));
      if (aTok.length !== bTok.length) fail(`${label}: chord count changed ${bTok.length} -> ${aTok.length}`);
      for (let k = 1; k < aTok.length; k += 1) {
        if (aTok[k].at - (aTok[k - 1].at + aTok[k - 1].name.length) < 1) {
          fail(`${label}: tokens touched in ${js(after.chords)}`);
        }
      }
      if ((after.chords ?? "") !== (after.chords ?? "").trimEnd()) fail(`${label}: trailing space in chords`);
      if ((after.lyrics ?? "") !== (after.lyrics ?? "").trimEnd()) fail(`${label}: trailing space in lyrics`);

      const songCopy: Song = {
        ...MAIN_SONG,
        body: MAIN_SONG.body.map((sec, si) =>
          si !== 1 ? sec : { ...sec, lines: sec.lines.map((ln, li) => (li !== 0 ? ln : after)) },
        ),
      };
      const { ref: _r, id: _i, copy: _c, ...content } = songCopy;
      const rt = core.chordProToSong(core.songToChordPro(content)).body;
      if (rt.length !== MAIN_SONG.body.length || rt[1].lines.length !== MAIN_SONG.body[1].lines.length) {
        fail(`${label}: section/line counts changed`);
      }
      if (JSON.stringify(rt) !== JSON.stringify(songCopy.body)) {
        fail(`${label}: ChordPro round-trip differed: ${js(rt[1].lines[0])} vs ${js(after)}`);
      }
    };

    // 1. Random replace
    const rToks = [...(line0.chords ?? "").matchAll(/\S+/g)];
    const rIdx = nextInt(rToks.length);
    const rName = pick(VALID_CHORDS);
    const afterReplace = replace(line0, rIdx, rName);
    verifyCommon(line0, afterReplace, "replace");
    const repToks = [...(afterReplace.chords ?? "").matchAll(/\S+/g)];
    if (repToks[rIdx]?.[0] !== rName) fail(`replace: token ${rIdx} was ${js(repToks[rIdx]?.[0])}, want ${js(rName)}`);

    // 2. Random move on afterReplace
    const beforeMove = afterReplace;
    const oldLyrics = beforeMove.lyrics ?? "";
    const oldToks = [...(beforeMove.chords ?? "").matchAll(/\S+/g)].map((m, id) => ({ id, name: m[0], at: m.index }));
    const moveIdx = nextInt(oldToks.length);
    const targetWordStarts = [...oldLyrics.matchAll(/\S+/g)].map((m) => m.index);
    const targetCol = iter % 5 === 0 ? nextInt(oldLyrics.length) : pick(targetWordStarts);

    const afterMove = move(beforeMove, moveIdx, targetCol);
    verifyCommon(beforeMove, afterMove, "move");

    // Independent tagged-character model
    const newLyrics = afterMove.lyrics ?? "";
    const newToks = [...(afterMove.chords ?? "").matchAll(/\S+/g)].map((m) => ({ name: m[0], at: m.index }));
    type Tagged = { ch: string; orig: number | null };
    const modelTags: Tagged[] = [...oldLyrics].map((ch, i) => ({ ch, orig: i }));
    const modelChords = oldToks
      .map((t) => ({ id: t.id, name: t.name, at: t.id === moveIdx ? targetCol : t.at, moved: t.id === moveIdx }))
      .sort((a, b) => a.at - b.at || (a.moved === b.moved ? a.id - b.id : a.moved ? 1 : -1));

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
      anchoredChecked += 1;
      for (let k = 0; k < modelChords.length; k += 1) {
        const mc = modelChords[k];
        const actual = newToks[k];
        if (!actual || actual.name !== mc.name) {
          fail(`move: token ${k} mismatch ${js(actual)} vs ${js(mc)}`);
        }
        const wantOrig = mc.moved ? targetCol : oldToks[mc.id].at;
        if (wantOrig < oldLyrics.length) {
          if (actual.at >= newLyrics.length || modelTags[actual.at]?.orig !== wantOrig || newLyrics[actual.at] !== oldLyrics[wantOrig]) {
            fail(
              `move: ${mc.moved ? "moved" : "unmoved"} chord ${mc.name} landed at ${actual.at} (orig=${modelTags[actual.at]?.orig}, ch=${js(newLyrics[actual.at])}), want orig=${wantOrig} (${js(oldLyrics[wantOrig])})`,
            );
          }
        }
      }
    }
  }
  expect(anchoredChecked >= 350, `too few collision-free anchor checks: ${anchoredChecked}`);
});

await test("C20 a transposed pick keeps the song's spelling", () => {
  if (typeof quickEdit.chordListForSong !== "function") throw new Failed("chordListForSong does not exist yet");
  if (typeof quickEdit.editSongChord !== "function") throw new Failed("editSongChord does not exist yet");
  // C major with the flat seven (Bb), viewed 2 up in D major, where Bb shows as C.
  const lyrics = "Sail the bay and home";
  const song: Song = {
    ...MAIN_SONG,
    keyLabel: "C major",
    keyRoot: "C",
    keyMode: "major",
    body: [
      {
        heading: "Verse",
        lines: [
          { chords: "C        Bb      F", lyrics },
          { chords: "G", lyrics: "Wind along the shore" },
        ],
      },
    ],
  };
  const list = quickEdit.chordListForSong(song, 2);
  expect(js(list.inSong) === js(["D", "C", "G", "A"]), `In this song at +2 was ${js(list.inSong)}, want ["D","C","G","A"]`);

  const storedRow = (shown: string) => {
    const chart = quickEdit.editSongChord!(song, { kind: "replace", section: 0, line: 0, token: 2, chord: shown, semitones: 2 });
    return chart === null ? null : core.chordProToSong(chart).body[0]?.lines[0]?.chords;
  };
  const fromSong = storedRow("C");
  expect(fromSong === "C        Bb      Bb", `In this song pick C at +2 stored ${js(fromSong)}, want "C        Bb      Bb"`);
  const fromKey = storedRow("Bm");
  expect(fromKey === "C        Bb      Am", `In this key pick Bm at +2 stored ${js(fromKey)}, want "C        Bb      Am"`);
});

// -----------------------------------------------------------------------------
// Screen cases (C1..C13, G3) in headless Chrome at 360 x 740 with touch
// -----------------------------------------------------------------------------
const site = await openSite(root, "chord-edit", () => stubBase);
const page = await setupPhone(site);

try {
  // ---------------------------------------------------------------------------
  // G3 no stray change (guard — green on commit 1 and after implementation)
  // ---------------------------------------------------------------------------
  await test("G3 no stray change", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
    await touchHold(site, pt.x, pt.y);
    await touchRelease(site);
    await settle(150);
    const hasDialog = await site.evaluate<boolean>(`!!document.querySelector('[role="dialog"]')`);
    if (hasDialog) {
      await page.click("Cancel", `document.querySelector('[role="dialog"]')`);
      await page.until(`!document.querySelector('[role="dialog"]')`, "picker closed");
    }
    await leaveScreen(site);
    await settle(200);
    const asked = await site.evaluate<boolean>(`(document.querySelector('[role="dialog"]')?.textContent ?? "").includes(${js(ASK)})`);
    const draftKeys = await site.evaluate<string[]>(`Object.keys(localStorage).filter((k) => k.startsWith("leadSheetsSongDraft"))`);
    expect(!asked, "leaving after lift + Cancel asked to save");
    expect(draftKeys.length === 0, `lift + Cancel wrote draft keys: ${js(draftKeys)}`);
  });

  // ---------------------------------------------------------------------------
  // C1 a hold lifts
  // ---------------------------------------------------------------------------
  await test("C1 a hold lifts", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const chordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    const dfPt = await tokenCenter(site, chordSel, "D/F#");

    // 1. 150 ms tap lifts nothing
    await touchTap(site, dfPt.x, dfPt.y, 0.15);
    await settle(100);
    const afterTap = await site.evaluate<{ lifted: number; dialog: boolean }>(`({
      lifted: document.querySelectorAll('[data-chord-lifted="true"]').length,
      dialog: !!document.querySelector('[role="dialog"]'),
    })`);
    expect(afterTap.lifted === 0 && !afterTap.dialog, `150 ms tap lifted or opened dialog: ${js(afterTap)}`);

    // 2. 30 px move within 300 ms starting on D/F# scrolls sheet and lifts nothing
    await site.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    const dfPt2 = await tokenCenter(site, chordSel, "D/F#", 0, 0, false);
    const scrollBefore = await site.evaluate<number>(`document.getElementById("sheet-scroll").scrollTop`);
    await touchSwipe(site, dfPt2.x, dfPt2.y, -30, 0.3);
    await settle(120);
    const afterSwipe = await site.evaluate<{ scrollTop: number; lifted: number; dialog: boolean }>(`({
      scrollTop: document.getElementById("sheet-scroll").scrollTop,
      lifted: document.querySelectorAll('[data-chord-lifted="true"]').length,
      dialog: !!document.querySelector('[role="dialog"]'),
    })`);
    expect(afterSwipe.scrollTop > scrollBefore, `30 px move starting on chord did not scroll (${scrollBefore} -> ${afterSwipe.scrollTop})`);
    expect(afterSwipe.lifted === 0 && !afterSwipe.dialog, `30 px move lifted chord or opened dialog: ${js(afterSwipe)}`);

    // 3. 600 ms hold on a lyric word lifts nothing
    await site.evaluate(`document.getElementById("sheet-scroll").scrollTop = 0`);
    const wordPt = await charCenter(site, ".chart .chart-section:nth-of-type(2) .pair .lyrics", ORIG_LYRICS.indexOf("silver"));
    await touchHold(site, wordPt.x, wordPt.y);
    const wordLifted = await site.evaluate<number>(`document.querySelectorAll('[data-chord-lifted="true"]').length`);
    await touchRelease(site);
    expect(wordLifted === 0, "600 ms hold on a lyric word lifted something");

    // 4. 600 ms hold on D/F# with <10 px move lifts that chord + polite status "Moving D/F#"
    const dfPt3 = await tokenCenter(site, chordSel, "D/F#");
    await touchHold(site, dfPt3.x, dfPt3.y, 3, 2);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted chord state", 2000);
    const liftedState = await site.evaluate<{ count: number; label: string; status: string; live: string }>(`(() => {
      const els = [...document.querySelectorAll('[data-chord-lifted="true"]')];
      const st = [...document.querySelectorAll('[role="status"]')].find((e) => e.textContent.trim().startsWith("Moving "));
      return {
        count: els.length,
        label: els[0]?.getAttribute("aria-label") ?? "",
        status: st?.textContent?.trim() ?? "",
        live: st?.getAttribute("aria-live") ?? "",
      };
    })()`);
    expect(liftedState.count === 1 && liftedState.label === "Chord D/F#", `lifted chord mismatch: ${js(liftedState)}`);
    expect(liftedState.status === "Moving D/F#" && liftedState.live === "polite", `polite status mismatch: ${js(liftedState)}`);
    await touchCancel(site);
  });

  // ---------------------------------------------------------------------------
  // C2 the list
  // ---------------------------------------------------------------------------
  await test("C2 the list", async () => {
    if (typeof core.chordsOfKey !== "function") throw new Failed("chordsOfKey does not exist yet");
    if (typeof quickEdit.chordListForSong !== "function") throw new Failed("chordListForSong does not exist yet");

    // Pure check: chords of common major and minor keys against music-theory literals
    const expectedKeys: [string, KeyMode, string[]][] = [
      ["A", "major", ["A", "Bm", "C#m", "D", "E", "F#m", "G#dim"]],
      ["C", "major", ["C", "Dm", "Em", "F", "G", "Am", "Bdim"]],
      ["G", "major", ["G", "Am", "Bm", "C", "D", "Em", "F#dim"]],
      ["F", "major", ["F", "Gm", "Am", "Bb", "C", "Dm", "Edim"]],
      ["Bb", "major", ["Bb", "Cm", "Dm", "Eb", "F", "Gm", "Adim"]],
      ["E", "major", ["E", "F#m", "G#m", "A", "B", "C#m", "D#dim"]],
      ["A", "minor", ["Am", "Bdim", "C", "Dm", "Em", "F", "G"]],
      ["E", "minor", ["Em", "F#dim", "G", "Am", "Bm", "C", "D"]],
      ["D", "minor", ["Dm", "Edim", "F", "Gm", "Am", "Bb", "C"]],
    ];
    for (const [rootNote, mode, want] of expectedKeys) {
      const got = core.chordsOfKey(rootNote, mode);
      expect(js(got) === js(want), `chordsOfKey(${rootNote}, ${mode}) was ${js(got)}, want ${js(want)}`);
    }

    // Screen check: hold D/F# and release in place
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
    await touchHold(site, pt.x, pt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted chord", 2000);
    await touchRelease(site);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "Change chord dialog", 2000);

    await savePairShots(site, "chord-picker-360");

    const info = await site.evaluate<{
      heading: string;
      groups: { title: string; items: { text: string; current: boolean }[] }[];
      hasInput: boolean;
      hasUse: boolean;
      hasCancel: boolean;
      orderOk: boolean;
    }>(`(() => {
      const dlg = document.querySelector('[role="dialog"]');
      const heading = dlg.querySelector("h2")?.textContent?.trim() ?? "";
      const groups = [...dlg.querySelectorAll('[role="group"]')].map((g) => ({
        title: g.querySelector("h3")?.textContent?.trim() ?? "",
        items: [...g.querySelectorAll("button")].map((b) => ({
          text: b.textContent.trim(),
          current: b.getAttribute("aria-current") === "true",
        })),
      }));
      const input = dlg.querySelector('input[type="text"]');
      const useBtn = [...dlg.querySelectorAll("button")].find((b) => b.textContent.trim() === "Use");
      const cancelBtn = [...dlg.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cancel");
      const gEls = [...dlg.querySelectorAll('[role="group"]')];
      const orderOk =
        gEls.length === 2 &&
        !!input &&
        !!useBtn &&
        !!cancelBtn &&
        Boolean(gEls[0].compareDocumentPosition(gEls[1]) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        Boolean(gEls[1].compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        Boolean(input.compareDocumentPosition(useBtn) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        Boolean(useBtn.compareDocumentPosition(cancelBtn) & Node.DOCUMENT_POSITION_FOLLOWING);
      return { heading, groups, hasInput: !!input, hasUse: !!useBtn, hasCancel: !!cancelBtn, orderOk };
    })()`);

    expect(info.heading === "Change chord", `dialog heading was ${js(info.heading)}, want "Change chord"`);
    expect(info.groups[0]?.title === "In this song", `first group heading was ${js(info.groups[0]?.title)}`);
    expect(
      js(info.groups[0]?.items.map((i) => i.text)) === js(["A", "D/F#", "E", "F#m"]),
      `In this song was ${js(info.groups[0]?.items.map((i) => i.text))}`,
    );
    expect(info.groups[1]?.title === "In this key", `second group heading was ${js(info.groups[1]?.title)}`);
    expect(
      js(info.groups[1]?.items.map((i) => i.text)) === js(["Bm", "C#m", "D", "G#dim"]),
      `In this key was ${js(info.groups[1]?.items.map((i) => i.text))}`,
    );
    const currents = info.groups.flatMap((g) => g.items.filter((i) => i.current).map((i) => i.text));
    expect(js(currents) === js(["D/F#"]), `current chord marked was ${js(currents)}, want ["D/F#"]`);
    expect(info.hasInput && info.hasUse && info.hasCancel && info.orderOk, `controls/order invalid: ${js(info)}`);
  });

  // ---------------------------------------------------------------------------
  // C3 only that chord changes
  // ---------------------------------------------------------------------------
  await test("C3 only that chord changes", async () => {
    if (typeof quickEdit.replaceChordInLine !== "function") throw new Failed("replaceChordInLine does not exist yet");

    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
    await touchHold(site, pt.x, pt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted chord", 2000);
    await touchRelease(site);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "picker open", 2000);
    await page.click("Bm", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "picker closed", 2000);

    const row = await verse1Pair(site);
    const wantChords = "A           Bm          E";
    expect(row.chords === wantChords, `chords row was ${js(row.chords)}, want ${js(wantChords)}`);
    expect(row.lyrics === ORIG_LYRICS, `lyrics changed to ${js(row.lyrics)}`);
    const anchors = chordAnchors([row]);
    const wantAnchors = ['A on word 1 "Paper" at 0', 'Bm on word 3 "on" at 0', 'E on word 6 "tide" at 0'];
    expect(js(anchors) === js(wantAnchors), `anchors were ${js(anchors)}, want ${js(wantAnchors)}`);

    // Every other line in the stored draft body is deep-equal to before (including Chorus D/F#!)
    const draftChart = await site.evaluate<string | null>(`JSON.parse(localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))}) ?? "null")?.chart ?? null`);
    expect(typeof draftChart === "string", "no draft chart written after picking Bm");
    if (draftChart) {
      const body = core.chordProToSong(draftChart).body;
      const expectedBody = MAIN_SONG.body.map((sec, si) =>
        si !== 1 ? sec : { ...sec, lines: sec.lines.map((ln, li) => (li !== 0 ? ln : { chords: wantChords, lyrics: ORIG_LYRICS })) },
      );
      expect(js(body) === js(expectedBody), `other lines changed when replacing D/F#: Chorus=${js(body[2]?.lines[0])}`);
    }
  });

  // ---------------------------------------------------------------------------
  // C4 a typed name
  // ---------------------------------------------------------------------------
  await test("C4 a typed name", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);

    const openForToken1 = async (currentToken: string) => {
      const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", currentToken);
      await touchHold(site, pt.x, pt.y);
      await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted", 2000);
      await touchRelease(site);
      await page.until(`!!document.querySelector('[role="dialog"]')`, "picker open", 2000);
    };

    const submitTyped = async (text: string) => {
      await site.evaluate(`(() => {
        const input = document.querySelector('[role="dialog"] input[type="text"]');
        input.focus();
        input.setSelectionRange(0, input.value.length);
      })()`);
      if (text.length === 0) {
        await pressKey(site, "Backspace", "Backspace", 8);
      } else {
        await pressKey(site, "Backspace", "Backspace", 8);
        await site.send("Input.insertText", { text });
      }
      await page.click("Use", `document.querySelector('[role="dialog"]')`);
    };

    let current = "D/F#";
    for (const good of ["F#m7b5", "C/E", "N.C."]) {
      await openForToken1(current);
      await submitTyped(good);
      await page.until(`!document.querySelector('[role="dialog"]')`, `picker closed for ${good}`, 2000);
      const shown = (await verse1Pair(site)).chords;
      const toks = shown.trim().split(/\s+/);
      expect(toks[1] === good, `typed ${good} was not shown (got ${js(shown)})`);
      current = good;
    }

    const beforeBad = await verse1Pair(site);
    await openForToken1(current);
    for (const bad of ["H7", "", `Gmaj${"x".repeat(20)}`, "A B"]) {
      await submitTyped(bad);
      const alertState = await site.evaluate<{ open: boolean; alert: string }>(`({
        open: !!document.querySelector('[role="dialog"]'),
        alert: document.querySelector('[role="dialog"] [role="alert"]')?.textContent?.trim() ?? "",
      })`);
      expect(alertState.open, `dialog closed for invalid chord ${js(bad)}`);
      expect(alertState.alert === NOT_CHORD, `alert for ${js(bad)} was ${js(alertState.alert)}, want ${js(NOT_CHORD)}`);
      const afterBad = await verse1Pair(site);
      expect(js(afterBad) === js(beforeBad), `invalid chord ${js(bad)} modified the line`);
    }
    await page.click("Cancel", `document.querySelector('[role="dialog"]')`);
  });

  // ---------------------------------------------------------------------------
  // C5 a drag moves it
  // ---------------------------------------------------------------------------
  await test("C5 a drag moves it", async () => {
    if (typeof quickEdit.moveChordInLine !== "function") throw new Failed("moveChordInLine does not exist yet");

    // 1. Hold E, slide to over silver, release
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const chordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    const lyricSel = ".chart .chart-section:nth-of-type(2) .pair .lyrics";
    const ePt = await tokenCenter(site, chordSel, "E");
    const silverPt = await charCenter(site, lyricSel, ORIG_LYRICS.indexOf("silver"), 0, false);

    await touchHold(site, ePt.x, ePt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted E", 2000);
    await touchMoveSteps(site, ePt.x, ePt.y, silverPt.x, silverPt.y);
    await savePairShots(site, "chord-drag-360");
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "E dropped", 2000);

    const moved = await verse1Pair(site);
    const movedAnchors = chordAnchors([moved]);
    expect(
      js(movedAnchors) === js(['A on word 1 "Paper" at 0', 'D/F# on word 3 "on" at 0', 'E on word 5 "silver" at 0']),
      `after moving E to silver anchors were ${js(movedAnchors)} (row=${js(moved)})`,
    );

    // 2. Slide D/F# to one character after A (col 1, 'a' of Paper): never touch, each still over a syllable
    const dfPt = await tokenCenter(site, chordSel, "D/F#", 0, 0, false);
    const col1Pt = await charCenter(site, lyricSel, 1, 0, false);
    await touchHold(site, dfPt.x, dfPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted D/F#", 2000);
    await touchMoveSteps(site, dfPt.x, dfPt.y, col1Pt.x, col1Pt.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "D/F# dropped", 2000);

    const closeRow = await verse1Pair(site);
    const toks = [...closeRow.chords.matchAll(/\S+/g)];
    expect(toks.length === 3, `expected 3 tokens after close drop, got ${js(closeRow.chords)}`);
    for (let k = 1; k < toks.length; k += 1) {
      expect(
        toks[k].index - (toks[k - 1].index + toks[k - 1][0].length) >= 1,
        `tokens touched after close drop: ${js(closeRow.chords)}`,
      );
    }
    const closeAnchors = chordAnchors([closeRow]);
    expect(closeAnchors.every((a) => !a.includes("after word")), `chord fell off syllables: ${js(closeAnchors)}`);

    // 3. Release on chord's own column writes no draft
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const ePt2 = await tokenCenter(site, chordSel, "E");
    const tidePt = await charCenter(site, lyricSel, ORIG_LYRICS.indexOf("tide"), 0, false);
    await touchHold(site, ePt2.x, ePt2.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted E for same-col", 2000);
    await touchMoveSteps(site, ePt2.x, ePt2.y, ePt2.x - 30, ePt2.y);
    await touchMoveSteps(site, ePt2.x - 30, ePt2.y, tidePt.x, tidePt.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "same-col dropped", 2000);
    const sameRow = await verse1Pair(site);
    const draftAfter = await site.evaluate<string | null>(`localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))})`);
    expect(sameRow.chords === ORIG_CHORDS, `same-column drop changed row to ${js(sameRow.chords)}`);
    expect(draftAfter === null, `same-column drop wrote draft: ${draftAfter}`);
  });

  // ---------------------------------------------------------------------------
  // C6 a wrapped line, and out of bounds
  // ---------------------------------------------------------------------------
  await test("C6 a wrapped line, and out of bounds", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const chorusLyricsSel = ".chart .chart-section:nth-of-type(3) .pair .lyrics";
    const chorusChordsSel = ".chart .chart-section:nth-of-type(3) .pair .chords";
    const pieces = await site.evaluate<string[]>(`[...document.querySelectorAll(${js(chorusLyricsSel)})].map((el) => el.textContent)`);
    expect(pieces.length >= 2, `Chorus line did not wrap at 360 px: ${js(pieces)}`);

    const piece1Idx = pieces.findIndex((p) => p.includes("beside"));
    expect(piece1Idx >= 1, `"beside" not in piece 2 of Chorus: ${js(pieces)}`);

    // Drag A from piece 0 to "beside" in piece 2
    const aPt = await tokenCenter(site, chorusChordsSel, "A", 0);
    const localBeside = (pieces[piece1Idx] ?? "").indexOf("beside");
    const besidePt = await charCenter(site, chorusLyricsSel, localBeside, piece1Idx, false);
    await touchHold(site, aPt.x, aPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted wrapped A", 2000);
    await touchMoveSteps(site, aPt.x, aPt.y, besidePt.x, besidePt.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "dropped wrapped A", 2000);

    const draftChart = await site.evaluate<string | null>(`JSON.parse(localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))}) ?? "null")?.chart ?? null`);
    expect(typeof draftChart === "string", "no draft written after wrapped cross-piece drag");
    if (draftChart) {
      const chorusLine = core.chordProToSong(draftChart).body[2]?.lines[0];
      const aTok = [...(chorusLine?.chords ?? "").matchAll(/\S+/g)].find((m) => m[0] === "A");
      const wantCol = LONG_LYRICS.indexOf("beside");
      expect(aTok?.index === wantCol, `wrapped A stored at col ${aTok?.index}, want ${wantCol} (line=${js(chorusLine)})`);
    }

    // Drag onto another line -> returns, no draft
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const v1ChordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    const dfPt = await tokenCenter(site, v1ChordSel, "D/F#", 0);
    const otherLinePt = await charCenter(site, ".chart .chart-section:nth-of-type(2) .pair .lyrics", 5, 1, false);
    await touchHold(site, dfPt.x, dfPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted for other-line", 2000);
    await touchMoveSteps(site, dfPt.x, dfPt.y, otherLinePt.x, otherLinePt.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "other-line released", 2000);
    expect(
      (await site.evaluate<string | null>(`localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))})`)) === null,
      "dropping onto another line wrote a draft",
    );

    // Drag off the chart -> returns, no draft
    const dfPt2 = await tokenCenter(site, v1ChordSel, "D/F#", 0);
    await touchHold(site, dfPt2.x, dfPt2.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted for off-chart", 2000);
    await touchMoveSteps(site, dfPt2.x, dfPt2.y, 180, 12);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "off-chart released", 2000);
    expect(
      (await site.evaluate<string | null>(`localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))})`)) === null,
      "dropping off the chart wrote a draft",
    );
  });

  // ---------------------------------------------------------------------------
  // C7 a transposed view (+ 500-iteration seeded loop)
  // ---------------------------------------------------------------------------
  await test("C7 a transposed view", async () => {
    if (typeof quickEdit.storedChordName !== "function") throw new Failed("storedChordName does not exist yet");
    const toStored = quickEdit.storedChordName;

    // No transposition: stored equals picked exactly
    for (const sym of ["A", "D/F#", "Bm", "F#m7b5", "Eb/G", "N.C."]) {
      expect(toStored(sym, MAIN_SONG, 0) === sym, `0-step stored ${sym} as ${toStored(sym, MAIN_SONG, 0)}`);
    }

    // Seeded 500-iteration loop
    let state = SEED_C7 >>> 0;
    const nextInt = (max: number) => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) % max;
    };
    const pick = <T,>(arr: readonly T[]): T => arr[nextInt(arr.length)];
    const ROOTS = ["C", "C#", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"] as const;
    const MODES: readonly KeyMode[] = ["major", "minor"];
    const QUALITIES = ["", "m", "7", "maj7", "m7", "m7b5", "sus4", "dim", "aug", "add9", "6/9", "7#9"] as const;

    for (let iter = 0; iter < LOOP_COUNT; iter += 1) {
      const keyRoot = pick(ROOTS);
      const keyMode = pick(MODES);
      const steps = nextInt(13) - 6; // -6..+6
      const testSong: Song = { ...MAIN_SONG, keyRoot, keyMode, keyLabel: `${keyRoot} ${keyMode}` };
      const picked =
        iter % 25 === 0
          ? "N.C."
          : `${pick(ROOTS)}${pick(QUALITIES)}${nextInt(3) === 0 ? `/${pick(ROOTS)}` : ""}`;
      const stored = toStored(picked, testSong, steps);
      if (((steps % 12) + 12) % 12 === 0 && stored !== picked) {
        throw new Failed(`seed=${SEED_C7} iter=${iter}: 0-step changed ${picked} -> ${stored}`);
      }
      const shown = core.displayChordLine(stored, testSong, steps, "notes").trim();
      if (picked === "N.C.") {
        if (shown !== "N.C.") throw new Failed(`seed=${SEED_C7} iter=${iter}: N.C. became ${shown}`);
        continue;
      }
      const pWant = core.parseChord(picked);
      const pGot = core.parseChord(shown);
      if (!pWant || !pGot) {
        throw new Failed(`seed=${SEED_C7} iter=${iter}: parse failed picked=${picked} stored=${stored} shown=${shown}`);
      }
      const sameRoot = core.pitchClass(pGot.root) === core.pitchClass(pWant.root);
      const sameQual = pGot.quality === pWant.quality;
      const sameBass = (pGot.bass ? core.pitchClass(pGot.bass) : null) === (pWant.bass ? core.pitchClass(pWant.bass) : null);
      if (!sameRoot || !sameQual || !sameBass) {
        throw new Failed(
          `seed=${SEED_C7} iter=${iter} key=${keyRoot} ${keyMode} steps=${steps}: picked ${picked}, stored ${stored}, shown ${shown}`,
        );
      }
    }

    // Screen test: transpose up +2 (B major shown), open list, pick C#m -> shows C#m, stores Bm
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    for (let i = 0; i < 2; i += 1) {
      await site.evaluate(`document.querySelector('[aria-label="Transpose up"]').click()`);
    }
    await page.until(
      `(document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords")?.textContent ?? "").includes("E/G#")`,
      "transposed to B major",
    );
    const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "E/G#");
    await touchHold(site, pt.x, pt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted E/G#", 2000);
    await touchRelease(site);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "transposed picker open", 2000);

    const songGroup = await site.evaluate<string[]>(
      `[...document.querySelectorAll('[role="dialog"] [role="group"]:first-of-type button')].map((b) => b.textContent.trim())`,
    );
    expect(js(songGroup) === js(["B", "E/G#", "F#", "G#m"]), `transposed In this song was ${js(songGroup)}`);

    await page.click("C#m", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "transposed picker closed", 2000);

    const shown = await verse1Pair(site);
    expect(shown.chords === "B           C#m         F#", `transposed sheet showed ${js(shown.chords)}`);
    const draftChart = await site.evaluate<string | null>(`JSON.parse(localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))}) ?? "null")?.chart ?? null`);
    expect(typeof draftChart === "string", "no draft written in transposed view");
    if (draftChart) {
      const storedChords = core.chordProToSong(draftChart).body[1]?.lines[0]?.chords;
      expect(storedChords === "A           Bm          E", `stored chart held ${js(storedChords)}, want "A           Bm          E"`);
      const wantNash = core.displayChordLine(storedChords, MAIN_SONG, 2, "nashville");
      await site.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === "Nashville").click()`);
      await page.until(
        `[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.getAttribute("aria-checked") === "true")?.textContent?.trim() === "Nashville"`,
        "Nashville after the transposed edit",
      );
      const nash = await verse1Pair(site);
      expect(nash.chords === wantNash, `Nashville showed ${js(nash.chords)}, want ${js(wantNash)}`);
    }
  });

  // ---------------------------------------------------------------------------
  // C8 a bar row
  // ---------------------------------------------------------------------------
  await test("C8 a bar row", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const barsSel = ".chart .chart-section:first-of-type .bars";
    const dPt = await tokenCenter(site, barsSel, "D");
    await touchHold(site, dPt.x, dPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted bar chord", 2000);
    await touchRelease(site);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "bar picker open", 2000);

    await site.evaluate(`document.querySelector('[role="dialog"] input[type="text"]').focus()`);
    await site.send("Input.insertText", { text: "Dsus4" });
    await page.click("Use", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "bar picker closed", 2000);

    const barText = await site.evaluate<string>(`document.querySelector(${js(barsSel)})?.textContent ?? ""`);
    expect(barText === "| A | Dsus4 | E | A |", `bar row read ${js(barText)}, want "| A | Dsus4 | E | A |"`);

    // Slide while holding moves nothing
    const dsusPt = await tokenCenter(site, barsSel, "Dsus4");
    await touchHold(site, dsusPt.x, dsusPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted bar chord for slide", 2000);
    await touchMoveSteps(site, dsusPt.x, dsusPt.y, dsusPt.x + 80, dsusPt.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "bar slide released", 2000);
    const barAfter = await site.evaluate<string>(`document.querySelector(${js(barsSel)})?.textContent ?? ""`);
    expect(barAfter === "| A | Dsus4 | E | A |", `sliding bar row changed it to ${js(barAfter)}`);
  });

  // ---------------------------------------------------------------------------
  // C9 where it is off (+ Nashville & Chords-only hint)
  // ---------------------------------------------------------------------------
  await test("C9 where it is off", async () => {
    // First confirm own song lifts (so commit 1 fails C9 cleanly!)
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const ownPt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
    await touchHold(site, ownPt.x, ownPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "own song lifts", 2000);
    await touchCancel(site);

    const assertNoLift = async (label: string, selector: string, token: string, scroll = true) => {
      const pt = await tokenCenter(site, selector, token, 0, 0, scroll);
      await touchHold(site, pt.x, pt.y);
      const lifted = await site.evaluate<number>(`document.querySelectorAll('[data-chord-lifted="true"]').length`);
      await touchRelease(site);
      const dialog = await site.evaluate<boolean>(`!!document.querySelector(".chord-picker")`);
      expect(lifted === 0 && !dialog, `chord lifted or opened on ${label}`);
    };

    // 1. Friend's copy
    await seedAndOpen(site, page, `#/song/${COPY_ID}`);
    await assertNoLift("friend's copy", ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");

    // 2. Band song (seeded in IndexedDB mls-phone with signed-in user via stub /api/me)
    const { ref: _r, id: _i, copy: _c, ...mainContent } = MAIN_SONG;
    const mainChordPro = core.songToChordPro(mainContent);
    await seedAndOpen(site, page, "#/songs", {
      leadSheetsSignedIn: TEST_USER.userId,
      leadSheetsPhoneOwner: TEST_USER.userId,
    });
    await site.evaluate(`(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("mls-phone", 2);
        req.onupgradeneeded = () => {
          for (const s of ["bandSongs", "gigPacks", "syncHistory"]) {
            if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("bandSongs", "readwrite");
        tx.objectStore("bandSongs").put(
          { bandId: "b1", bandName: "Test Band", songId: "s1", song: { chordpro: ${js(mainChordPro)} }, sharedAs: "public", updatedAt: Date.now() },
          "b1/s1",
        );
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    })()`);
    await openHash(site, "#/band/b1/song/s1");
    await page.until(`!!document.querySelector(".chart .pair .chords")`, "band song chart");
    await assertNoLift("band song", ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");

    // 3. Live route of own setlist
    await seedAndOpen(site, page, `#/live/${SETLIST_ID}/0`);
    await assertNoLift("Live route", ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");

    // 4. Editor preview
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`, { leadSheetsSignedIn: TEST_USER.userId });
    await site.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await page.until(`[...document.querySelectorAll('[role="menuitem"]')].some((b) => b.textContent.trim() === "Edit")`, "Edit menu");
    await site.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent.trim() === "Edit").click()`);
    await page.until(`!!document.querySelector(".song-editor-preview .chart .pair .chords")`, "editor preview");
    await assertNoLift("editor preview", ".song-editor-preview .chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
    await page.click("Cancel", `document.querySelector(".song-editor")`);
    await page.until(`!document.querySelector(".song-editor")`, "editor closed");

    // 5. Import preview
    await openHash(site, "#/songs");
    await page.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Import files")`, "Import files button");
    await page.click("Import files");
    await page.until(`!!document.querySelector('.song-import input[type="file"]')`, "import sheet");
    await site.evaluate(`(() => {
      const input = document.querySelector('.song-import input[type="file"]');
      const dt = new DataTransfer();
      dt.items.add(new File([${js(mainChordPro)}], "silver.cho", { type: "text/plain" }));
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await page.until(`!!document.querySelector(".song-import-open")`, "import row ready");
    await site.evaluate(`document.querySelector(".song-import-open").click()`);
    await page.until(`!!document.querySelector(".song-import .chart .pair .chords")`, "import preview sheet");
    await assertNoLift("import preview", ".song-import .chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");

    // 6. While a take is running.
    // A layout shift (a font finishing, the learn sheet closing) moves the scroller, and any scroll the take did not
    // write ends the take. The chart is editable again, and the hold then lifts. Wait until the sheet height has
    // stayed put, then hold. The control bar sits on the chord's box, so the finger has to pass through it.
    const sheetSettled = `(() => {
      const sheet = document.getElementById("sheet-scroll");
      const h = String(sheet ? sheet.scrollHeight : 0);
      const same = sheet?.getAttribute("data-c9-h") === h;
      sheet?.setAttribute("data-c9-h", h);
      return document.fonts.status === "loaded" && !document.querySelector(".bottom-sheet") && same && h !== "0";
    })()`;
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    await page.until(sheetSettled, "sheet layout settled");
    await site.evaluate(`document.querySelector(".scroll-caret")?.click()`);
    await page.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Learn this song")`, "scroll sheet");
    await site.evaluate(`[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Learn this song").click()`);
    await page.until(`!!document.querySelector('button[aria-label="Learn by user"]')`, "learn chooser");
    await site.evaluate(`document.querySelector('button[aria-label="Learn by user"]').click()`);
    await page.until(`!!document.querySelector(".teach-bar") && !document.querySelector(".chart.is-editable")`, "take bar, chart locked");
    await site.evaluate(`[...document.querySelectorAll(".teach-bar button")].find((b) => b.textContent.trim() === "Hold")?.click()`);
    await page.until(`[...document.querySelectorAll(".teach-bar button")].some((b) => b.textContent.trim() === "Continue") && !document.querySelector(".chart.is-editable") && ${sheetSettled}`, "take held, chart locked, layout settled");
    await site.evaluate(`document.querySelector(".controls")?.style.setProperty("pointer-events", "none")`);
    await assertNoLift("while take runs", ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#", false);
    await site.evaluate(`document.querySelector(".controls")?.style.removeProperty("pointer-events")`);
    await site.evaluate(`[...document.querySelectorAll(".teach-bar button")].find((b) => b.textContent.trim() === "Discard")?.click()`);
    await settle(80);
    await site.evaluate(`[...document.querySelectorAll(".teach-bar button")].find((b) => b.textContent.trim() === "Discard")?.click()`);
    await page.until(`!document.querySelector(".teach-bar")`, "take discarded");

    // 7. Heard row drawn by a learned version during playback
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
          ...(idx === 1 ? { heard: ["A", "D/F#", "E", null] } : {}),
        })),
        vocals: [{ start: 8.5, end: 50 }],
      },
    };
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`, {
      [VERSIONS_KEY(MAIN_ID)]: JSON.stringify({ versions: [learnedVersion], selected: 0 }),
    });
    await site.evaluate(`document.querySelector(".scroll-pill").click()`);
    await page.until(
      `(document.querySelector(".chart .chart-section:nth-of-type(2) .bars")?.textContent ?? "").startsWith("Heard |")`,
      "Heard row",
    );
    await assertNoLift("Heard row", ".chart .chart-section:nth-of-type(2) .bars", "D/F#", false);

    // 8. Nashville and Chords only: hold shows "Switch to Chords to edit" and lifts nothing
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    for (const [mode, token] of [["Nashville", "4/6"], ["Chords only", "D/F#"]] as const) {
      await site.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === ${js(mode)}).click()`);
      await page.until(
        `[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.getAttribute("aria-checked") === "true")?.textContent?.trim() === ${js(mode)}`,
        `switched to ${mode}`,
      );
      const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", token);
      await touchHold(site, pt.x, pt.y);
      await page.until(
        `[...document.querySelectorAll('[role="status"]')].some((e) => e.textContent.trim() === ${js(SWITCH_HINT)})`,
        `${mode} switch hint`,
        2000,
      );
      const lifted = await site.evaluate<number>(`document.querySelectorAll('[data-chord-lifted="true"]').length`);
      await touchRelease(site);
      expect(lifted === 0, `${mode} hold lifted a chord`);
    }
  });

  // ---------------------------------------------------------------------------
  // C10 saved, Original untouched
  // ---------------------------------------------------------------------------
  await test("C10 saved, Original untouched", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const libBefore = await site.evaluate<string>(`localStorage.getItem("leadSheetsLibraryV2")`);
    const chordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    const lyricSel = ".chart .chart-section:nth-of-type(2) .pair .lyrics";

    // Pick Bm for D/F#
    const dfPt = await tokenCenter(site, chordSel, "D/F#");
    await touchHold(site, dfPt.x, dfPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted D/F#", 2000);
    await touchRelease(site);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "picker open", 2000);
    await page.click("Bm", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "picker closed", 2000);

    // Drag E over silver
    const ePt = await tokenCenter(site, chordSel, "E");
    const silverPt = await charCenter(site, lyricSel, ORIG_LYRICS.indexOf("silver"), 0, false);
    await touchHold(site, ePt.x, ePt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted E", 2000);
    await touchMoveSteps(site, ePt.x, ePt.y, silverPt.x, silverPt.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "E dropped", 2000);

    // Back -> Save
    await leaveScreen(site);
    await page.until(`(document.querySelector('[role="dialog"]')?.textContent ?? "").includes(${js(ASK)})`, "save prompt");
    await page.click("Save", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "save prompt closed");

    const libAfter = await site.evaluate<string>(`localStorage.getItem("leadSheetsLibraryV2")`);
    expect(libAfter === libBefore, "leadSheetsLibraryV2 changed after saving chord edits");

    const saved = await site.evaluate<{ versions: { chart?: string }[]; selected: number | null }>(
      `JSON.parse(localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))}) ?? '{"versions":[],"selected":null}')`,
    );
    const chart = saved.selected != null ? saved.versions[saved.selected]?.chart : undefined;
    expect(typeof chart === "string", `saved version missing chart: ${js(saved)}`);
    if (chart) {
      const line0 = core.chordProToSong(chart).body[1]?.lines[0];
      expect(
        js(chordAnchors([line0 as Row])) === js(['A on word 1 "Paper" at 0', 'Bm on word 3 "on" at 0', 'E on word 5 "silver" at 0']),
        `saved chart line 0 was ${js(line0)}`,
      );
    }

    // Reopen -> My version shows new chords; Original shows old chords
    await openHash(site, `#/song/${MAIN_ID}`);
    await page.until(`!!document.querySelector(".chart .pair .chords")`, "reopened song");
    const mineRow = await verse1Pair(site);
    expect(
      js(chordAnchors([mineRow])) === js(['A on word 1 "Paper" at 0', 'Bm on word 3 "on" at 0', 'E on word 5 "silver" at 0']),
      `My version showed ${js(mineRow.chords)}`,
    );
    await site.evaluate(`[...document.querySelectorAll('.song-line [role="radio"]')].find((b) => b.textContent.trim() === "Original")?.click()`);
    await page.until(
      `document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords")?.textContent === ${js(ORIG_CHORDS)}`,
      "Original restored",
    );
    await site.evaluate(`[...document.querySelectorAll('.song-line [role="radio"]')].find((b) => b.textContent.trim() === "My version")?.click()`);
    await page.until(
      `(document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords")?.textContent ?? "").includes("Bm")`,
      "My version back",
    );

    // Don't save keeps nothing
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const dfPt2 = await tokenCenter(site, chordSel, "D/F#");
    await touchHold(site, dfPt2.x, dfPt2.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted for drop", 2000);
    await touchRelease(site);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "picker for drop", 2000);
    await page.click("Bm", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "picker closed for drop", 2000);
    await leaveScreen(site);
    await page.until(`(document.querySelector('[role="dialog"]')?.textContent ?? "").includes(${js(ASK)})`, "drop prompt");
    await page.click("Don't save", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "drop prompt closed");
    const afterDrop = await site.evaluate<{ v: string | null; d: string | null }>(`({
      v: localStorage.getItem(${js(VERSIONS_KEY(MAIN_ID))}),
      d: localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))}),
    })`);
    expect(afterDrop.v === null && afterDrop.d === null, `Don't save left data: ${js(afterDrop)}`);
  });

  // ---------------------------------------------------------------------------
  // C11 keys, mouse and sizes
  // ---------------------------------------------------------------------------
  await test("C11 keys, mouse and sizes", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);

    // Tab reaches each chord of Verse 1 line 0 with accessible name "Chord <name>"
    const firstChordExists = await site.evaluate<boolean>(`!!document.querySelector('.chart button[aria-label="Chord A"]')`);
    expect(firstChordExists, "editable chord buttons with aria-label 'Chord A' do not exist");

    // Focus the first chord button on Verse 1 line 0, Tab through its siblings
    const line0Btns = await site.evaluate<string[]>(`(() => {
      const row = document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords");
      return [...(row?.querySelectorAll("button") ?? [])].map((b) => b.getAttribute("aria-label") ?? "");
    })()`);
    expect(js(line0Btns) === js(["Chord A", "Chord D/F#", "Chord E"]), `Verse 1 line 0 chord buttons were ${js(line0Btns)}`);

    // One Tab stop per chord row. The other chords on the row stay in the page but out of the Tab order.
    const stops = await site.evaluate<number[]>(`[...document.querySelectorAll(".chart .chart-section:nth-of-type(2) .pair .chords")].map((row) => [...row.querySelectorAll("button")].filter((b) => b.tabIndex === 0).length)`);
    expect(js(stops) === js([1, 1]), `Verse 1 Tab stops per row were ${js(stops)}`);
    await site.evaluate(`document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords button")?.focus()`);
    const tab1 = await site.evaluate<string>(`document.activeElement?.getAttribute("aria-label") ?? ""`);
    await pressKey(site, "Tab", "Tab", 9);
    const tab2 = await site.evaluate<string>(`document.activeElement?.getAttribute("aria-label") ?? ""`);
    await pressKey(site, "Tab", "Tab", 9);
    const tab3 = await site.evaluate<string>(`document.activeElement?.getAttribute("aria-label") ?? ""`);
    expect(js([tab1, tab2, tab3]) === js(["Chord A", "Chord F#m", "Chord A"]), `Tab order was ${js([tab1, tab2, tab3])}`);

    // Focus Chord D/F#: Enter opens dialog named by its heading; Escape closes and returns focus
    await site.evaluate(`document.querySelector('.chart .chart-section:nth-of-type(2) .pair .chords button[aria-label="Chord D/F#"]').focus()`);
    await pressKey(site, "Enter", "Enter", 13);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "Enter opened picker", 2000);
    const dlgName = await site.evaluate<{ labeledBy: string; headingText: string }>(`(() => {
      const d = document.querySelector('[role="dialog"]');
      const id = d?.getAttribute("aria-labelledby") ?? "";
      return { labeledBy: id, headingText: id ? document.getElementById(id)?.textContent?.trim() ?? "" : "" };
    })()`);
    expect(dlgName.labeledBy !== "" && dlgName.headingText === "Change chord", `dialog not named by heading: ${js(dlgName)}`);

    // Check 44 px sizes and no clipping at 360 and 390 px
    try {
      for (const width of [360, 390]) {
        await setViewport(site, width, 740);
        await site.evaluate(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
        const geom = await site.evaluate<{ pageWidth: number; bad: string[] }>(`(() => {
          const dlg = document.querySelector('[role="dialog"]');
          const bad = [];
          const items = [...dlg.querySelectorAll("button, input")];
          for (const el of items) {
            const r = el.getBoundingClientRect();
            const label = el.tagName === "INPUT" ? "input" : el.textContent.trim();
            if (r.height < 44) bad.push(label + " h=" + r.height.toFixed(1));
            if (r.left < -0.5 || r.right > ${width} + 0.5) bad.push(label + " x=[" + r.left.toFixed(1) + "," + r.right.toFixed(1) + "]");
            if (el.scrollWidth > el.clientWidth + 0.5) bad.push(label + " clipped " + el.scrollWidth + ">" + el.clientWidth);
          }
          return { pageWidth: document.documentElement.scrollWidth, bad };
        })()`);
        expect(geom.pageWidth <= width + 0.5, `@${width}px dialog caused horizontal scroll (${geom.pageWidth})`);
        expect(geom.bad.length === 0, `@${width}px dialog target/clip issues: ${geom.bad.join(", ")}`);
      }
    } finally {
      await setViewport(site, 360, 740);
    }

    // Escape closes dialog with no change and returns focus to Chord D/F#
    await pressKey(site, "Escape", "Escape", 27);
    await page.until(`!document.querySelector('[role="dialog"]')`, "Escape closed dialog", 2000);
    await page.until(`document.activeElement?.getAttribute("aria-label") === "Chord D/F#"`, "focus returned to Chord D/F#", 2000);
    expect((await verse1Pair(site)).chords === ORIG_CHORDS, "Escape changed the chord row");

    // ArrowRight moves D/F# one column right; ArrowLeft moves it back
    await pressKey(site, "ArrowRight", "ArrowRight", 39);
    await page.until(
      `document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords")?.textContent === "A            D/F#       E"`,
      "ArrowRight moved D/F# +1 col",
      2000,
    );
    await pressKey(site, "ArrowLeft", "ArrowLeft", 37);
    await page.until(
      `document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords")?.textContent === ${js(ORIG_CHORDS)}`,
      "ArrowLeft moved D/F# -1 col",
      2000,
    );

    // Escape cancels a lift too
    const dfPt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
    await touchHold(site, dfPt.x, dfPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted before Escape", 2000);
    await pressKey(site, "Escape", "Escape", 27);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "Escape cleared lift", 2000);
    await touchCancel(site);

    // 600 ms mouse press, move, release moves E over silver
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const ePt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "E");
    const silverPt = await charCenter(site, ".chart .chart-section:nth-of-type(2) .pair .lyrics", ORIG_LYRICS.indexOf("silver"), 0, false);
    await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(ePt.x), y: Math.round(ePt.y) });
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: Math.round(ePt.x), y: Math.round(ePt.y), button: "left", clickCount: 1 });
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "mouse 600ms hold lifted E", 2000);
    for (let i = 1; i <= 4; i += 1) {
      await site.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: Math.round(ePt.x + ((silverPt.x - ePt.x) * i) / 4),
        y: Math.round(ePt.y + ((silverPt.y - ePt.y) * i) / 4),
        buttons: 1,
      });
    }
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: Math.round(silverPt.x), y: Math.round(silverPt.y), button: "left", clickCount: 1 });
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "mouse drop done", 2000);
    const mouseRow = await verse1Pair(site);
    expect(
      js(chordAnchors([mouseRow])) === js(['A on word 1 "Paper" at 0', 'D/F# on word 3 "on" at 0', 'E on word 5 "silver" at 0']),
      `mouse drag did not move E to silver: ${js(mouseRow)}`,
    );
  });

  // ---------------------------------------------------------------------------
  // C12 reduced motion
  // ---------------------------------------------------------------------------
  await test("C12 reduced motion", async () => {
    try {
      await site.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
      await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
      const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
      await touchHold(site, pt.x, pt.y);
      await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted in reduced motion", 2000);

      const chordMotion = await site.evaluate<{ td: string; tp: string; an: string; ad: string }>(`(() => {
        const el = document.querySelector('[data-chord-lifted="true"]');
        const cs = getComputedStyle(el);
        return { td: cs.transitionDuration, tp: cs.transitionProperty, an: cs.animationName, ad: cs.animationDuration };
      })()`);
      const noTrans = (td: string, tp: string) => tp === "none" || td.split(",").every((s) => parseFloat(s) === 0);
      const noAnim = (an: string, ad: string) => an === "none" || ad.split(",").every((s) => parseFloat(s) === 0);
      expect(noTrans(chordMotion.td, chordMotion.tp) && noAnim(chordMotion.an, chordMotion.ad), `lifted chord animated under reduced motion: ${js(chordMotion)}`);

      await touchRelease(site);
      await page.until(`!!document.querySelector('[role="dialog"]')`, "picker open in reduced motion", 2000);
      const dlgMotion = await site.evaluate<{ td: string; tp: string; an: string; ad: string }>(`(() => {
        const el = document.querySelector('[role="dialog"]');
        const cs = getComputedStyle(el);
        return { td: cs.transitionDuration, tp: cs.transitionProperty, an: cs.animationName, ad: cs.animationDuration };
      })()`);
      expect(noTrans(dlgMotion.td, dlgMotion.tp) && noAnim(dlgMotion.an, dlgMotion.ad), `picker animated under reduced motion: ${js(dlgMotion)}`);
    } finally {
      await site.send("Emulation.setEmulatedMedia", { features: [] });
    }
  });

  // ---------------------------------------------------------------------------
  // C13 the scroll
  // ---------------------------------------------------------------------------
  await test("C13 the scroll", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);

    const visibleChordPoint = async (): Promise<{ x: number; y: number }> => {
      const pt = await site.evaluate<{ x: number; y: number } | null>(`(() => {
        const chromeBottom = document.querySelector(".song-chrome-bar")?.getBoundingClientRect().bottom ?? 0;
        for (const row of document.querySelectorAll(".chart .pair .chords")) {
          const r = row.getBoundingClientRect();
          if (r.top <= chromeBottom + 12 || r.bottom >= innerHeight - 20) continue;
          const node = row.querySelector("[aria-hidden='true']")?.firstChild ?? row.firstChild;
          if (!node || node.nodeType !== Node.TEXT_NODE) continue;
          const m = node.textContent.match(/\\S+/);
          if (!m) continue;
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const cr = range.getBoundingClientRect();
          return { x: cr.left + cr.width / 2, y: cr.top + cr.height / 2 };
        }
        return null;
      })()`);
      if (!pt) throw new Failed("no visible chord row below song chrome during scroll");
      return pt;
    };

    // Start scroll -> hold stops it -> Cancel keeps it off
    await site.evaluate(`document.querySelector(".scroll-pill").click()`);
    await page.until(`!!document.querySelector(".scroll-pill.is-on")`, "scroll started");
    await site.evaluate(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const pt1 = await visibleChordPoint();
    await touchHold(site, pt1.x, pt1.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted during scroll", 2000);
    expect(!(await site.evaluate<boolean>(`!!document.querySelector(".scroll-pill.is-on")`)), "hold did not stop auto-scroll");
    await touchRelease(site);
    await page.until(`!!document.querySelector('[role="dialog"]')`, "picker opened during scroll", 2000);
    await page.click("Cancel", `document.querySelector('[role="dialog"]')`);
    await page.until(`!document.querySelector('[role="dialog"]')`, "picker closed", 2000);
    expect(!(await site.evaluate<boolean>(`!!document.querySelector(".scroll-pill.is-on")`)), "closing picker restarted auto-scroll");

    // Start scroll again -> hold & drag -> stays off
    await site.evaluate(`document.querySelector(".scroll-pill").click()`);
    await page.until(`!!document.querySelector(".scroll-pill.is-on")`, "scroll restarted");
    await site.evaluate(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const pt2 = await visibleChordPoint();
    await touchHold(site, pt2.x, pt2.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted for drag during scroll", 2000);
    await touchMoveSteps(site, pt2.x, pt2.y, pt2.x + 60, pt2.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "drag ended during scroll", 2000);
    expect(!(await site.evaluate<boolean>(`!!document.querySelector(".scroll-pill.is-on")`)), "ending drag restarted auto-scroll");
  });

  // ---------------------------------------------------------------------------
  // C15 chords-only double-tap shows Switch to Chords hint
  // ---------------------------------------------------------------------------
  await test("C15 chords-only double-tap", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    await site.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === "Chords only").click()`);
    await page.until(
      `[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.getAttribute("aria-checked") === "true")?.textContent?.trim() === "Chords only"`,
      "switched to Chords only",
    );

    const chordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    const pt = await tokenCenter(site, chordSel, "D/F#");

    // Single short tap should not trigger hint or lift
    await touchTap(site, pt.x, pt.y, 0.02);
    await settle(100);
    const afterSingle = await site.evaluate<{ hint: boolean; lifted: number; dialog: boolean }>(`({
      hint: [...document.querySelectorAll('[role="status"]')].some((e) => e.textContent.trim() === ${js(SWITCH_HINT)}),
      lifted: document.querySelectorAll('[data-chord-lifted="true"]').length,
      dialog: !!document.querySelector('[role="dialog"]'),
    })`);
    expect(!afterSingle.hint && afterSingle.lifted === 0 && !afterSingle.dialog, `single tap in Chords only triggered: ${js(afterSingle)}`);

    // Touch double-tap on the chord row must show "Switch to Chords to edit" and lift nothing
    await touchDoubleTap(site, pt.x, pt.y, 0.12);
    const afterDouble = await site.evaluate<{ hint: boolean; lifted: number; dialog: boolean; input: boolean }>(`({
      hint: [...document.querySelectorAll('[role="status"]')].some((e) => e.textContent.trim() === ${js(SWITCH_HINT)}),
      lifted: document.querySelectorAll('[data-chord-lifted="true"]').length,
      dialog: !!document.querySelector('[role="dialog"]'),
      input: !!document.querySelector(".quick-edit-input"),
    })`);
    expect(afterDouble.hint, `touch double-tap on chord row in Chords only did not show ${js(SWITCH_HINT)}: ${js(afterDouble)}`);
    expect(afterDouble.lifted === 0 && !afterDouble.dialog && !afterDouble.input, `double-tap in Chords only opened edit/lift: ${js(afterDouble)}`);

    // Mouse double-click on the chord row in Chords only also shows "Switch to Chords to edit"
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    await site.evaluate(`[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.textContent.trim() === "Chords only").click()`);
    await page.until(
      `[...document.querySelectorAll('.controls [role="radio"]')].find((b) => b.getAttribute("aria-checked") === "true")?.textContent?.trim() === "Chords only"`,
      "switched to Chords only for mouse",
    );
    const ptMouse = await tokenCenter(site, chordSel, "D/F#");
    await mouseDoubleClick(site, ptMouse.x, ptMouse.y);
    const afterMouse = await site.evaluate<boolean>(
      `[...document.querySelectorAll('[role="status"]')].some((e) => e.textContent.trim() === ${js(SWITCH_HINT)})`,
    );
    expect(afterMouse, `mouse double-click on chord row in Chords only did not show ${js(SWITCH_HINT)}`);
  });

  // ---------------------------------------------------------------------------
  // C16 lyric top-edge double-tap under chord at 360 and 390 px
  // ---------------------------------------------------------------------------
  await test("C16 lyric top-edge double-tap under chord", async () => {
    const lyricSel = ".chart .chart-section:nth-of-type(2) .pair .lyrics";
    const chordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    try {
      for (const width of [360, 390]) {
        await setViewport(site, width, 740, true);
        await seedAndOpen(site, page, `#/song/${MAIN_ID}`);

        // Verify .chord-hit::after reserves a 44x44 touch box
        const hitBox = await site.evaluate<{ minW: number; minH: number }>(`(() => {
          const hit = document.querySelector(".chart .chart-section:nth-of-type(2) .pair .chords .chord-hit");
          const cs = hit ? getComputedStyle(hit, "::after") : null;
          return { minW: parseFloat(cs?.minWidth ?? "0"), minH: parseFloat(cs?.minHeight ?? "0") };
        })()`);
        expect(hitBox.minW >= 44 && hitBox.minH >= 44, `@${width}px .chord-hit::after min box was ${js(hitBox)}`);

        // Double-tap the very top edge (top + 1 px) of "on" directly under D/F#
        const onIdx = ORIG_LYRICS.indexOf("on");
        const onRect = await charRect(site, lyricSel, onIdx, 0);
        const topY = onRect.top + 1;
        const hitEl = await site.evaluate<string>(`(() => {
          const el = document.elementFromPoint(${Math.round(onRect.x)}, ${Math.round(topY)});
          return el ? el.className : "null";
        })()`);
        expect(hitEl.includes("lyrics"), `@${width}px elementFromPoint at top edge of "on" under D/F# hit ${js(hitEl)}, want .lyrics`);

        await touchDoubleTap(site, onRect.x, topY, 0.12);
        const editOn = await site.evaluate<{ open: boolean; value: string; caret: number; lifted: number }>(`(() => {
          const input = document.querySelector(".quick-edit-input");
          return {
            open: !!input,
            value: input?.value ?? "",
            caret: input?.selectionStart ?? -1,
            lifted: document.querySelectorAll('[data-chord-lifted="true"]').length,
          };
        })()`);
        expect(
          editOn.open && editOn.value === ORIG_LYRICS && editOn.lifted === 0,
          `@${width}px double-tap top edge of "on" under D/F# did not open lyric typing: ${js(editOn)}`,
        );
        if (editOn.open) {
          await pressKey(site, "Escape", "Escape", 27);
          await page.until(`!document.querySelector(".quick-edit-input")`, "lyric editor closed");
        }

        // Also check bottom edge of line 0 "Paper" directly above line 1's F#m
        const pRect = await charRect(site, lyricSel, 0, 0);
        const botHit = await site.evaluate<string>(`(() => {
          const el = document.elementFromPoint(${Math.round(pRect.x)}, ${Math.round(pRect.bottom - 1)});
          return el ? el.className : "null";
        })()`);
        expect(botHit.includes("lyrics"), `@${width}px elementFromPoint at bottom edge of "Paper" above F#m hit ${js(botHit)}, want .lyrics`);

        // Verify holding D/F# still lifts it at this width
        const dfPt = await tokenCenter(site, chordSel, "D/F#", 0, 0, false);
        await touchHold(site, dfPt.x, dfPt.y);
        await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, `@${width}px D/F# still lifts`, 2000);
        await touchCancel(site);
        await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, `@${width}px D/F# put back`, 2000);

        // Where a touch lands, not what the CSS says: a 600 ms hold anywhere in the 44 x 44 box
        // centred on D/F# lifts D/F#, even where the box lies over the lyric rows above and below.
        const sweep: [number, number][] = [[0, -21], [0, -11], [0, 11], [0, 21], [-21, 0], [21, 0]];
        const missed: string[] = [];
        for (const [dx, dy] of sweep) {
          await touchHold(site, dfPt.x + dx, dfPt.y + dy, 1, 0);
          const liftedLabel = await site.evaluate<string>(liftedLabelWithin(1500));
          if (liftedLabel !== "D/F#") missed.push(`(${dx},${dy})->${js(liftedLabel)}`);
          await touchCancel(site);
          await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, `@${width}px sweep put back`, 2000);
        }
        expect(missed.length === 0, `@${width}px hold inside the 44 px box of D/F# did not lift it at ${missed.join(" ")}`);

        // A hold on the top edge of a word with no chord within 22 px lifts nothing.
        const silverRect = await charRect(site, lyricSel, ORIG_LYRICS.indexOf("silver") + 2, 0, false);
        await touchHold(site, silverRect.x, silverRect.top + 1, 1, 0);
        const silverLifted = await site.evaluate<string>(liftedLabelWithin(1500));
        await touchCancel(site);
        expect(silverLifted === "", `@${width}px a hold on "silver" (no chord near) lifted ${js(silverLifted)}`);
      }
    } finally {
      await setViewport(site, 360, 740, true);
    }
  });

  // ---------------------------------------------------------------------------
  // C17 layout widths (360, 390, 768, 1024, 1280, 1440 px)
  // ---------------------------------------------------------------------------
  await test(`C17 layout widths (${REVIEW_WIDTHS.join(", ")})`, async () => {
    const chordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    const measured: number[] = [];
    try {
      for (const width of REVIEW_WIDTHS) {
        const height = width >= 1024 ? 900 : 740;
        await setViewport(site, width, height, width < 768);
        await seedAndOpen(site, page, `#/song/${MAIN_ID}`);

        const dfPt = await tokenCenter(site, chordSel, "D/F#");
        if (width < 768) {
          await touchHold(site, dfPt.x, dfPt.y);
        } else {
          await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(dfPt.x), y: Math.round(dfPt.y) });
          await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: Math.round(dfPt.x), y: Math.round(dfPt.y), button: "left", clickCount: 1 });
        }
        await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, `@${width}px lifted D/F#`, 2000);

        const liftedGeom = await site.evaluate<{ pageWidth: number; ok: boolean; detail: string }>(`(() => {
          const el = document.querySelector('[data-chord-lifted="true"]');
          const r = el.getBoundingClientRect();
          const ok = r.width > 0 && r.height > 0 && r.left >= -0.5 && r.right <= ${width} + 0.5 && r.top >= -0.5 && r.bottom <= ${height} + 0.5;
          return {
            pageWidth: document.documentElement.scrollWidth,
            ok,
            detail: JSON.stringify({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height }),
          };
        })()`);
        expect(liftedGeom.pageWidth <= width + 0.5, `@${width}px lifted chord caused horizontal scroll (${liftedGeom.pageWidth})`);
        expect(liftedGeom.ok, `@${width}px lifted chord out of bounds: ${liftedGeom.detail}`);

        if (width < 768) {
          await touchRelease(site);
        } else {
          await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: Math.round(dfPt.x), y: Math.round(dfPt.y), button: "left", clickCount: 1 });
        }
        await page.until(`!!document.querySelector('[role="dialog"]')`, `@${width}px picker open`, 2000);
        // Measure the settled dialog, not a frame of its 140 ms entry animation.
        await page.until(
          `(() => {
            const dlg = document.querySelector('[role="dialog"]');
            const root = dlg?.closest(".chord-picker-backdrop") ?? dlg;
            return !!root && root.getAnimations({ subtree: true }).every((a) => a.playState === "finished");
          })()`,
          `@${width}px picker animation finished`,
          2000,
        );

        const dlgGeom = await site.evaluate<{ pageWidth: number; dlgRect: { left: number; right: number; top: number; bottom: number; width: number }; bad: string[] }>(`(() => {
          const dlg = document.querySelector('[role="dialog"]');
          const dr = dlg.getBoundingClientRect();
          const bad = [];
          if (dr.left < -0.5 || dr.right > ${width} + 0.5 || dr.top < -0.5 || dr.bottom > ${height} + 0.5) {
            bad.push("dialog rect=" + JSON.stringify({ l: dr.left, r: dr.right, t: dr.top, b: dr.bottom }));
          }
          if (${width} >= 768 && dr.width > 460) {
            bad.push("dialog too wide w=" + dr.width.toFixed(1));
          }
          for (const el of dlg.querySelectorAll("button, input")) {
            const r = el.getBoundingClientRect();
            const label = el.tagName === "INPUT" ? "input" : el.textContent.trim();
            if (r.height < 44) bad.push(label + " h=" + r.height.toFixed(1));
            if (r.left < -0.5 || r.right > ${width} + 0.5) bad.push(label + " x=[" + r.left.toFixed(1) + "," + r.right.toFixed(1) + "]");
            if (el.scrollWidth > el.clientWidth + 0.5) bad.push(label + " clipped " + el.scrollWidth + ">" + el.clientWidth);
            if (el.tagName === "BUTTON" && el.firstChild && el.firstChild.nodeType === Node.TEXT_NODE && el.firstChild.textContent.trim()) {
              const range = document.createRange();
              range.selectNodeContents(el.firstChild);
              const rects = [...range.getClientRects()].filter((cr) => cr.width > 0 && cr.height > 0);
              if (rects.length !== 1) bad.push(label + " lines=" + rects.length);
            }
          }
          return {
            pageWidth: document.documentElement.scrollWidth,
            dlgRect: { left: dr.left, right: dr.right, top: dr.top, bottom: dr.bottom, width: dr.width },
            bad,
          };
        })()`);
        expect(dlgGeom.pageWidth <= width + 0.5, `@${width}px dialog caused horizontal scroll (${dlgGeom.pageWidth})`);
        expect(dlgGeom.bad.length === 0, `@${width}px dialog geometry issues: ${dlgGeom.bad.join(", ")}`);

        await pressKey(site, "Escape", "Escape", 27);
        await page.until(`!document.querySelector('[role="dialog"]')`, `@${width}px dialog closed`, 2000);
        await page.until(`document.activeElement?.getAttribute("aria-label") === "Chord D/F#"`, `@${width}px focus returned`, 2000);
        if (width === 768 || width === 1024) {
          const touchPt = await tokenCenter(site, chordSel, "D/F#");
          await touchHold(site, touchPt.x, touchPt.y);
          await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, `@${width}px touch hold lifted D/F#`, 2000);
          await touchMoveSteps(site, touchPt.x, touchPt.y, touchPt.x + 36, touchPt.y);
          await touchRelease(site);
          await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, `@${width}px touch released`, 2000);
          if (await site.evaluate<boolean>(`!!document.querySelector('[role="dialog"]')`)) {
            await pressKey(site, "Escape", "Escape", 27);
            await page.until(`!document.querySelector('[role="dialog"]')`, `@${width}px touch picker closed`, 2000);
          }
        }
        measured.push(width);
      }
      console.log(`     C17 widths measured: ${measured.join(", ")}`);
      expect(measured.length === REVIEW_WIDTHS.length, `C17 measured only ${measured.join(", ")} of ${REVIEW_WIDTHS.join(", ")}`);
    } finally {
      await setViewport(site, 360, 740, true);
    }
  });

  // ---------------------------------------------------------------------------
  // C18 touch hold blocks selection and context menu (onSelectStart & onContextMenu)
  // ---------------------------------------------------------------------------
  await test("C18 touch hold blocks selection and context menu", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const chordSel = ".chart .chart-section:nth-of-type(2) .pair .chords";
    const barsSel = ".chart .chart-section:first-of-type .bars";
    const lyricSel = ".chart .chart-section:nth-of-type(2) .pair .lyrics";
    const onIdx = ORIG_LYRICS.indexOf("on");
    const onRect = await charRect(site, lyricSel, onIdx, 0);
    const edgeY = onRect.top + 1;

    // Confirm the touch point lands on .lyrics (not .chord-hit), directly under D/F#
    const edgeHit = await site.evaluate<string>(`(() => {
      const el = document.elementFromPoint(${Math.round(onRect.x)}, ${Math.round(edgeY)});
      return el ? el.className : "null";
    })()`);
    expect(edgeHit.includes("lyrics"), `top edge of "on" under D/F# hit ${js(edgeHit)}, want .lyrics`);

    const probeEvents = async (selector: string) =>
      site.evaluate<{ liftedCount: number; selectBlocked: boolean; contextBlocked: boolean; selectedText: string }>(`(() => {
        const el = document.querySelector(${js(selector)});
        const textNode = el?.firstChild ?? el;
        const sel = new Event("selectstart", { bubbles: true, cancelable: true });
        textNode.dispatchEvent(sel);
        const cm = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 });
        el.dispatchEvent(cm);
        return {
          liftedCount: document.querySelectorAll('[data-chord-lifted="true"]').length,
          selectBlocked: sel.defaultPrevented,
          contextBlocked: cm.defaultPrevented,
          selectedText: window.getSelection()?.toString() ?? "",
        };
      })()`);

    // 1. Negative control: with no gesture active, selectstart and contextmenu on .lyrics are allowed
    const idle = await probeEvents(lyricSel);
    expect(!idle.selectBlocked && !idle.contextBlocked, `idle .lyrics events were blocked: ${js(idle)}`);

    // 2. Pending touch press (< 500 ms) on the lyric edge under D/F# blocks both selectstart and contextmenu
    touchClock += 2;
    await site.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: Math.round(onRect.x), y: Math.round(edgeY), id: 1 }],
      timestamp: touchClock,
    });
    const pending = await probeEvents(lyricSel);
    expect(pending.liftedCount === 0, `chord lifted immediately on touchStart: ${js(pending)}`);
    expect(pending.selectBlocked, `selectstart on lyric edge under D/F# was not default-prevented while press pending: ${js(pending)}`);
    expect(pending.contextBlocked, `contextmenu on lyric edge under D/F# was not default-prevented while press pending: ${js(pending)}`);
    expect(pending.selectedText === "", `selection was non-empty while press pending: ${js(pending.selectedText)}`);

    // 3. Once the hold lifts D/F# (>= 500 ms), both selectstart and contextmenu remain blocked
    touchClock += 0.6;
    await site.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: Math.round(onRect.x) + 1, y: Math.round(edgeY), id: 1 }],
      timestamp: touchClock,
    });
    await page.until(
      `document.querySelector('[data-chord-lifted="true"]')?.getAttribute("data-chord-label") === "D/F#"`,
      "D/F# lifted from lyric edge",
      2000,
    );
    const realSelection = await site.evaluate<string>(`window.getSelection()?.toString() ?? ""`);
    expect(realSelection === "", `real touch hold on the lyric edge selected ${js(realSelection)}`);
    const liftedEv = await probeEvents(lyricSel);
    expect(liftedEv.selectBlocked, `selectstart on lyric edge was not default-prevented while lifted: ${js(liftedEv)}`);
    expect(liftedEv.contextBlocked, `contextmenu on lyric edge was not default-prevented while lifted: ${js(liftedEv)}`);
    expect(liftedEv.selectedText === "", `selection was non-empty while lifted: ${js(liftedEv.selectedText)}`);

    await touchCancel(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "D/F# put back after hold", 2000);

    // 4. After touch ends, .lyrics selectstart and contextmenu are allowed again
    const afterCancel = await probeEvents(lyricSel);
    expect(!afterCancel.selectBlocked && !afterCancel.contextBlocked, `events stayed blocked after touchCancel: ${js(afterCancel)}`);

    // 5. Negative control: holding on a lyric word far from any chord ("silver") does not block selectstart or contextmenu
    const silverRect = await charRect(site, lyricSel, ORIG_LYRICS.indexOf("silver") + 2, 0, false);
    touchClock += 2;
    await site.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: Math.round(silverRect.x), y: Math.round(silverRect.top + 1), id: 1 }],
      timestamp: touchClock,
    });
    const farWord = await probeEvents(lyricSel);
    await touchCancel(site);
    expect(!farWord.selectBlocked && !farWord.contextBlocked, `hold on "silver" (no chord near) blocked events: ${js(farWord)}`);

    // 6. Right-click on a chord is allowed when no gesture is running, and blocked on a lyric word the same way.
    const rightClickProbe = async (x: number, y: number) => {
      const rx = Math.round(x);
      const ry = Math.round(y);
      await site.evaluate(`(() => {
        window.__cmProbe = { fired: false, prevented: false, targetClass: "" };
        window.__cmListener = (ev) => {
          window.__cmProbe = {
            fired: true,
            prevented: ev.defaultPrevented,
            targetClass: ev.target instanceof Element ? ev.target.className : "",
          };
          ev.preventDefault();
        };
        window.addEventListener("contextmenu", window.__cmListener);
      })()`);
      try {
        await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rx, y: ry });
        await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: rx, y: ry, button: "right", clickCount: 1 });
        await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: rx, y: ry, button: "right", clickCount: 1 });
        await settle(50);
        return await site.evaluate<{ fired: boolean; prevented: boolean; targetClass: string }>(`window.__cmProbe`);
      } finally {
        await site.evaluate(`(() => {
          if (window.__cmListener) window.removeEventListener("contextmenu", window.__cmListener);
          delete window.__cmListener;
          delete window.__cmProbe;
        })()`);
      }
    };

    const dfPt = await tokenCenter(site, chordSel, "D/F#", 0, 0, false);
    const rcChord = await rightClickProbe(dfPt.x, dfPt.y);
    expect(
      rcChord.fired && rcChord.targetClass.includes("chord-hit") && !rcChord.prevented,
      `right-click on D/F# chord-hit was blocked with no gesture: ${js(rcChord)}`,
    );

    const barDPt = await tokenCenter(site, barsSel, "D");
    const rcBar = await rightClickProbe(barDPt.x, barDPt.y);
    expect(
      rcBar.fired && rcBar.targetClass.includes("chord-hit") && !rcBar.prevented,
      `right-click on bar chord-hit D was blocked with no gesture: ${js(rcBar)}`,
    );

    const silverPt = await charRect(site, lyricSel, ORIG_LYRICS.indexOf("silver") + 2, 0);
    const rcLyric = await rightClickProbe(silverPt.x, silverPt.y);
    expect(
      rcLyric.fired && rcLyric.targetClass.includes("lyrics") && !rcLyric.prevented,
      `right-click on .lyrics ("silver") was unexpectedly blocked or missed: ${js(rcLyric)}`,
    );
  });

  // ---------------------------------------------------------------------------
  // C19 the beat pill stays tappable over an own song's rows (metronome on)
  // ---------------------------------------------------------------------------
  const ICON = ".controls .metronome-pill";
  const PILL = "article.sheet .beat-pill";
  const iconState = () => site.evaluate<string>(`document.querySelector(${js(ICON)})?.dataset.state ?? ""`);
  const metronomeTo = async (state: string, label: string) => {
    for (let taps = 0; taps < 4; taps += 1) {
      const now = await iconState();
      if (now === state) return;
      const at = await site.evaluate<{ x: number; y: number }>(`(() => {
        const r = document.querySelector(${js(ICON)}).getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await touchTap(site, at.x, at.y, 0.04);
      await page.until(`(document.querySelector(${js(ICON)})?.dataset.state ?? "") !== ${js(now)}`, `${label} metronome icon stepped from ${now}`, 2000);
    }
    if ((await iconState()) !== state) throw new Failed(`${label} metronome icon never read ${state}`);
  };

  await test(`C19 beat pill over editable rows (${PILL_WIDTHS.join(", ")})`, async () => {
    const summary: string[] = [];
    try {
      for (const width of PILL_WIDTHS) {
        const height = width >= 1024 ? 900 : 740;
        await setViewport(site, width, height, width < 768);
        await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
        await metronomeTo("both", `@${width}px`);
        await page.until(`!!document.querySelector(${js(PILL)}) && !!document.querySelector(".chart.is-editable")`, `@${width}px beat pill on an own song`, 3000);

        // The pill's left edge reaches over the text column; sweep the sheet and hit-test that edge.
        const sweep = await site.evaluate<{ overRow: number; missed: string[]; tapTop: number | null }>(`(() => {
          const scroller = document.getElementById("sheet-scroll");
          const pill = document.querySelector(${js(PILL)});
          const rows = ".lyrics, .bars, .lyric-only, .chart-note, .chart-heading";
          const max = scroller.scrollHeight - scroller.clientHeight;
          let overRow = 0;
          let tapTop = null;
          const missed = [];
          for (let i = 0; i < 60; i += 1) {
            const top = Math.round((max * i) / 59);
            scroller.scrollTop = top;
            const r = pill.getBoundingClientRect();
            const x = r.left + 2;
            const y = r.top + r.height / 2;
            const under = document.elementsFromPoint(x, y).some((el) => el.matches(rows) && !!el.closest(".chart.is-editable"));
            if (under) {
              overRow += 1;
              if (tapTop === null) tapTop = top;
            }
            const hit = document.elementFromPoint(x, y);
            if (hit?.closest(".beat-pill") !== pill) missed.push(top + " " + (hit?.className || hit?.tagName || "null"));
          }
          return { overRow, missed, tapTop };
        })()`);
        summary.push(`${width}px rows under edge ${sweep.overRow}/60, lost ${sweep.missed.length}/60`);
        expect(sweep.overRow > 0 && sweep.tapTop !== null, `@${width}px no scroll position put a chart row under the pill's left edge`);
        expect(sweep.missed.length === 0, `@${width}px pill's left edge lost ${sweep.missed.length}/60 hit tests to the chart: ${sweep.missed.slice(0, 3).join(", ")}`);
        if (sweep.tapTop === null) continue;

        // A real tap on the left edge where a row lies under it steps the metronome (both -> beat dot only).
        // metronome-toggle fix pass 2 (Dec 10, CoS note on Terry t730u) re-pins only the state this tap lands at, once
        // "off": the pill now steps sound only, sound and beat dot, beat dot only and never off, and the icon alone
        // turns it off. The hit tests above and the tap itself are unchanged.
        await site.evaluate(`document.getElementById("sheet-scroll").scrollTop = ${sweep.tapTop}`);
        await settle(120);
        const edge = await site.evaluate<{ x: number; y: number }>(`(() => {
          const r = document.querySelector(${js(PILL)}).getBoundingClientRect();
          return { x: r.left + 2, y: r.top + r.height / 2 };
        })()`);
        await touchTap(site, edge.x, edge.y, 0.04);
        const after = await site.evaluate<string>(`new Promise((resolve) => {
          const end = performance.now() + 1500;
          const poll = () => {
            const state = document.querySelector(${js(ICON)})?.dataset.state ?? "";
            if (state !== "both" || performance.now() >= end) resolve(state);
            else requestAnimationFrame(poll);
          };
          poll();
        })`);
        summary.push(`${width}px edge tap -> ${after}`);
        expect(after === "dot", `@${width}px tap on the pill's left edge at scrollTop ${sweep.tapTop} left the metronome at ${js(after)}, want "dot"`);
      }
      console.log(`     C19 ${summary.join("; ")}`);
    } finally {
      if ((await iconState()) !== "off") await metronomeTo("off", "C19 end").catch(() => undefined);
      await setViewport(site, 360, 740, true);
    }
  });

  // C21 repeats the C6 wrapped-line drag after the text is larger.
  await test("C21 wrapped line at a larger text size", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    for (let i = 0; i < 2; i += 1) await site.evaluate(`document.querySelector('[aria-label="Larger text"]').click()`);
    await settle(80);
    const chorusLyricsSel = ".chart .chart-section:nth-of-type(3) .pair .lyrics";
    const chorusChordsSel = ".chart .chart-section:nth-of-type(3) .pair .chords";
    const pieces = await site.evaluate<string[]>(`[...document.querySelectorAll(${js(chorusLyricsSel)})].map((el) => el.textContent)`);
    expect(pieces.length >= 2, `Chorus did not wrap at a larger text size: ${js(pieces)}`);
    const piece1Idx = pieces.findIndex((p) => p.includes("beside"));
    expect(piece1Idx >= 1, `"beside" not in a later piece at a larger text size: ${js(pieces)}`);
    const aPt = await tokenCenter(site, chorusChordsSel, "A", 0);
    const localBeside = (pieces[piece1Idx] ?? "").indexOf("beside");
    const besidePt = await charCenter(site, chorusLyricsSel, localBeside, piece1Idx, false);
    await touchHold(site, aPt.x, aPt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted A at larger text", 2000);
    await touchMoveSteps(site, aPt.x, aPt.y, besidePt.x, besidePt.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "dropped A at larger text", 2000);
    const draftChart = await site.evaluate<string | null>(`JSON.parse(localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))}) ?? "null")?.chart ?? null`);
    expect(typeof draftChart === "string", "no draft written after the larger-text drag");
    if (draftChart) {
      const chorusLine = core.chordProToSong(draftChart).body[2]?.lines[0];
      const aTok = [...(chorusLine?.chords ?? "").matchAll(/\S+/g)].find((m) => m[0] === "A");
      expect(aTok?.index === LONG_LYRICS.indexOf("beside"), `larger-text A stored at col ${aTok?.index}, want ${LONG_LYRICS.indexOf("beside")}`);
    }
  });

  // C22 a chord row with no lyric under it, read after a transpose so the shown text is not the stored text.
  await test("C22 chord row with no lyric", async () => {
    const bare = { ...MAIN_SONG, body: [{ heading: "Chords", lines: [{ chords: "A       D" }] }] };
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`, {
      leadSheetsLibraryV2: JSON.stringify({
        songs: [core.songToStored(bare), core.songToStored(COPY_SONG)],
        setlists: [{ id: SETLIST_ID, name: "Harbor Set", songIds: [MAIN_ID] }],
        seedPrints: { songs: {}, setlists: {} },
        lastSongId: MAIN_ID,
      }),
    });
    await site.evaluate(`document.querySelector('[aria-label="Transpose up"]').click()`);
    await page.until(`(document.querySelector(".chart .pair .chords")?.textContent ?? "").includes("Bb")`, "transposed lyric-less row");
    const from = await tokenCenter(site, ".chart .pair .chords", "Bb");
    const shownCol = 4;
    const gap = await site.evaluate<{ x: number; y: number; shown: string }>(`(() => {
      const el = document.querySelector(".chart .pair .chords");
      const node = el.querySelector("[aria-hidden='true']")?.firstChild ?? el.firstChild;
      const shown = node.textContent ?? "";
      const range = document.createRange();
      range.setStart(node, ${shownCol});
      range.setEnd(node, ${shownCol} + 1);
      const r = range.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, shown };
    })()`);
    expect(gap.shown === "Bb      Eb", `shown lyric-less row was ${js(gap.shown)}`);
    await touchHold(site, from.x, from.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted lyric-less chord", 2000);
    await touchMoveSteps(site, from.x, from.y, gap.x, gap.y);
    await touchRelease(site);
    await page.until(`!document.querySelector('[data-chord-lifted="true"]')`, "dropped lyric-less chord", 2000);
    const draftChart = await site.evaluate<string | null>(`JSON.parse(localStorage.getItem(${js(DRAFT_KEY(MAIN_ID))}) ?? "null")?.chart ?? null`);
    expect(typeof draftChart === "string", "no draft after a drop on a lyric-less chord row");
    if (draftChart) {
      const line = core.chordProToSong(draftChart).body[0]?.lines[0];
      const aTok = [...(line?.chords ?? "").matchAll(/\S+/g)].find((m) => m[0] === "A");
      expect(aTok?.index === 3, `lyric-less A stored at ${aTok?.index} (${js(line?.chords)}), want stored column 3 for shown column ${shownCol}`);
    }
  });

  // C23 a short visual viewport, as when a phone keyboard covers the picker.
  await test("C23 picker input above the keyboard", async () => {
    await seedAndOpen(site, page, `#/song/${MAIN_ID}`);
    const pt = await tokenCenter(site, ".chart .chart-section:nth-of-type(2) .pair .chords", "D/F#");
    await touchHold(site, pt.x, pt.y);
    await page.until(`!!document.querySelector('[data-chord-lifted="true"]')`, "lifted for the keyboard case", 2000);
    await touchRelease(site);
    await page.until(`!!document.querySelector(".chord-picker-input")`, "picker input", 2000);
    await site.evaluate(`(() => {
      const vv = window.visualViewport;
      Object.defineProperty(vv, "height", { configurable: true, get: () => 300 });
      Object.defineProperty(window, "innerHeight", { configurable: true, get: () => 740 });
      vv.dispatchEvent(new Event("resize"));
    })()`);
    await settle(60);
    const box = await site.evaluate<{ ok: boolean; detail: string }>(`(() => {
      const input = document.querySelector(".chord-picker-input");
      const r = input.getBoundingClientRect();
      const bottom = window.visualViewport.offsetTop + window.visualViewport.height;
      const ok = r.height >= 44 && r.top >= -0.5 && r.bottom <= bottom + 0.5;
      return { ok, detail: JSON.stringify({ top: r.top, bottom: r.bottom, height: r.height, viewBottom: bottom }) };
    })()`);
    expect(box.ok, `picker input not visible above the keyboard: ${box.detail}`);
  });
} finally {
  await site.close();
  await new Promise<void>((resolve) => stubServer.close(() => resolve()));
}

if (failures > 0) {
  console.error(`check:chord-edit failed (${failures} case${failures === 1 ? "" : "s"})`);
  process.exit(1);
}
console.log(`check:chord-edit passed: C1-C23 and G3-G4 ok (C7 seed=${SEED_C7} x${LOOP_COUNT}, C14 seed=${SEED_C14} x${LOOP_COUNT})`);
