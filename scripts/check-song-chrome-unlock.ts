import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { bandSectionSelected, openBandSection } from "./nav-band.ts";

const SCROLL_VERSIONS_KEY = "leadSheetsScrollVersions";
const THEME_KEY = "leadSheetsTheme";

/**
 * Unlocking the top controls on a song never covers the start of the sheet, and mid-song the chart does not jump.
 * Set SHOTS to a folder to save 390 and 1280 px day/stage before-and-after screenshots.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as {
  songs: (SongContent & { id: number })[];
  setlists: { id: number; name: string; songIds: number[] }[];
};
const eastToWest = seed.songs.find((song) => song.id === 11)!;
const contentOf = ({ id: _id, ...song }: SongContent & { id: number }): SongContent => song;

const VIEW_W = 600;
const VIEW_H = 590;
const WIDTHS = [360, 390, 768, 884, 1024, 1280] as const;
const THEMES = ["day", "stage"] as const;
const SHOT_WIDTHS = new Set([390, 1280]);

type ChromeState = {
  folded: string | null;
  barBottom: number;
  spacer: number;
  scrollTop: number;
  maxScroll: number;
  titleTop: number;
  titleBottom: number;
  songLineShown: boolean;
};

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

// --------------------------------------------------------------------------------------------------------------- Unit

type SongChromeMod = {
  unlockScrollTop?: (scrollTop: number, spacer: number, room: number) => number;
};

async function loadChromeModule(): Promise<SongChromeMod> {
  const result = await build({
    stdin: { contents: 'export * from "./src/song-chrome.tsx";', resolveDir: root, loader: "tsx" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
    logLevel: "silent",
  });
  const dir = mkdtempSync(join(tmpdir(), "check-song-chrome-unlock-"));
  const file = join(dir, "chrome.mjs");
  try {
    writeFileSync(file, result.outputFiles[0].text);
    return (await import(pathToFileURL(file).href)) as SongChromeMod;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await check("unit: unlockScrollTop at 0, 9 px, room - 1, room, and 700 px", async () => {
  const mod = await loadChromeModule();
  assert.equal(typeof mod.unlockScrollTop, "function", "src/song-chrome.tsx exports unlockScrollTop");
  const fn = mod.unlockScrollTop!;
  const room = 64;
  const spacer = 64;
  // Real offset = scrollTop - spacer, tested with folded spacer (= room) and with spacer = 0.
  assert.equal(fn(spacer + 0, spacer, room), 0, "offset 0 with folded spacer goes to 0");
  assert.equal(fn(0, 0, room), 0, "offset 0 with spacer 0 goes to 0");
  assert.equal(fn(0, spacer, room), 0, "scrollTop 0 with folded spacer goes to 0");
  assert.equal(fn(spacer + 9, spacer, room), 0, "offset 9 px with folded spacer goes to 0");
  assert.equal(fn(9, 0, room), 0, "offset 9 px with spacer 0 goes to 0");
  assert.equal(fn(spacer + room - 1, spacer, room), 0, "offset room - 1 with folded spacer goes to 0");
  assert.equal(fn(room - 1, 0, room), 0, "offset room - 1 with spacer 0 goes to 0");
  assert.equal(fn(spacer + room, spacer, room), spacer + room, "offset room keeps scrollTop");
  assert.equal(fn(room, 0, room), room, "offset room with spacer 0 keeps scrollTop");
  assert.equal(fn(spacer + 700, spacer, room), spacer + 700, "offset 700 px with folded spacer keeps scrollTop");
  assert.equal(fn(700, spacer, room), 700, "scrollTop 700 px with folded spacer keeps scrollTop");
  assert.equal(fn(50, 0, 0), 50, "room 0 leaves scrollTop unchanged");
});

// --------------------------------------------------------------------------------------------------------------- Live

let apiBase = "";
const site = await openSite(root, "check-song-chrome-unlock", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "" });
apiBase = base;

try {
  const app = await appPage(site);
  let loads = 0;

  const painted = (count = 4) =>
    site.evaluate(`new Promise((done) => { let left = ${count}; const tick = () => (--left > 0 ? requestAnimationFrame(tick) : done(null)); requestAnimationFrame(tick); })`);

  const setViewport = async (width: number, height = VIEW_H) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width <= 884 });
    await painted(4);
  };

  const setTheme = async (theme: (typeof THEMES)[number]) => {
    await site.evaluate(`(() => { localStorage.setItem(${js(THEME_KEY)}, ${js(theme)}); document.documentElement.dataset.theme = ${js(theme)}; })()`);
    await painted(3);
  };

  const openRoute = async (hash: string, width = VIEW_W, height = VIEW_H) => {
    await setViewport(width, height);
    await site.send("Page.navigate", { url: `${origin}/?u=${(loads += 1)}${hash}` });
    await app.until(`!!document.querySelector(".sheet .sheet-name") && !!document.querySelector(".controls")`, `song at ${hash}`, 15000);
    await site.evaluate(`document.fonts.ready`);
    await painted(6);
  };

  const state = () =>
    site.evaluate<ChromeState>(`(() => {
      const bar = document.querySelector(".song-chrome-bar");
      const room = document.querySelector(".song-chrome-room");
      const title = document.querySelector(".sheet-title");
      const scroller = document.getElementById("sheet-scroll");
      const line = document.querySelector(".song-line");
      const b = bar.getBoundingClientRect();
      const t = title.getBoundingClientRect();
      return {
        folded: bar.getAttribute("data-folded"),
        barBottom: b.bottom,
        spacer: room ? room.getBoundingClientRect().height : 0,
        scrollTop: scroller.scrollTop,
        maxScroll: scroller.scrollHeight - scroller.clientHeight,
        titleTop: t.top,
        titleBottom: t.bottom,
        songLineShown: !!line && line.getBoundingClientRect().height > 0,
      };
    })()`);

  const clickScrollButton = async (label: "Scroll: Off" | "Scroll: On") => {
    const clicked = await site.evaluate<boolean>(
      `(() => { const b = [...document.querySelectorAll("button")].find((el) => el.textContent.trim() === ${js(label)}); b?.click(); return !!b; })()`,
    );
    assert.ok(clicked, `a ${label} button to click`);
  };

  const lockWithScrollToggle = async () => {
    await clickScrollButton("Scroll: Off");
    await app.until(`document.querySelector(".song-chrome-bar")?.dataset.folded === "song"`, "bar to lock when Scroll turns on", 8000);
    await clickScrollButton("Scroll: On");
    await app.until(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Scroll: Off")`, "Scroll to stop", 5000);
    await settle(200);
    await painted(4);
    const locked = await state();
    assert.equal(locked.folded, "song", "bar stays locked after Scroll turns off");
    assert.ok(locked.spacer > 0, `folded spacer is positive (${locked.spacer})`);
    return locked;
  };

  const scrollBySteps = (target: number, step = 20) =>
    site.evaluate(`(async () => {
      const el = document.getElementById("sheet-scroll");
      while (el.scrollTop < ${target} - 0.5 && el.scrollTop < el.scrollHeight - el.clientHeight - 0.5) {
        el.scrollTop = Math.min(${target}, el.scrollTop + ${step});
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      }
      await new Promise((done) => setTimeout(done, 250));
    })()`);

  const tapBar = async () => {
    await site.evaluate(`document.querySelector(".shell-header .shell-title").click()`);
    await settle(200);
    await painted(4);
  };

  const shoot = async (name: string) => {
    if (!shots) return;
    mkdirSync(shots, { recursive: true });
    const png = await site.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(shots, `${name}.png`), Buffer.from(png.data, "base64"));
  };

  const assertClearAtTop = (after: ChromeState, label: string) => {
    assert.equal(after.folded, null, `${label}: controls are open`);
    assert.ok(after.scrollTop <= 0.5, `${label}: scrollTop is 0 (got ${after.scrollTop.toFixed(1)})`);
    assert.ok(
      after.titleTop >= after.barBottom - 0.5,
      `${label}: title top (${after.titleTop.toFixed(1)} px) is at or below open bar bottom (${after.barBottom.toFixed(1)} px), overlap ${Math.max(0, after.barBottom - after.titleTop).toFixed(1)} px`,
    );
  };

  // Seed a clean initial load so localStorage is reachable before cases set theme.
  await openRoute("#/live/1/0");
  await setTheme("day");

  await check("unlock-at-start", async () => {
    await openRoute("#/live/1/0");
    await lockWithScrollToggle();
    await tapBar();
    assertClearAtTop(await state(), "unlock-at-start");
  });

  await check("unlock-near-start", async () => {
    await openRoute("#/live/1/0");
    const locked = await lockWithScrollToggle();
    const nearTarget = locked.spacer + 40;
    await scrollBySteps(nearTarget, 10);
    const before = await state();
    assert.equal(before.folded, "song", "bar remains locked 40 px down");
    assert.ok(before.scrollTop - before.spacer >= 38 && before.scrollTop - before.spacer < before.spacer, `real offset is ~40 px (${(before.scrollTop - before.spacer).toFixed(1)} px)`);
    await tapBar();
    assertClearAtTop(await state(), "unlock-near-start");
  });

  await check("unlock-mid-song", async () => {
    await openRoute("#/live/1/0");
    await scrollBySteps(700, 40);
    const before = await state();
    assert.equal(before.folded, "song", "bar is locked at 700 px down");
    const picked = await site.evaluate<{ index: number; top: number; text: string }>(`(() => {
      const mid = innerHeight / 2;
      const rows = [...document.querySelectorAll(".lyrics, .lyric-only")];
      let best = { index: -1, dist: Infinity, top: 0, text: "" };
      rows.forEach((el, index) => {
        const r = el.getBoundingClientRect();
        if (r.height < 4 || r.bottom < 120 || r.top > innerHeight) return;
        const dist = Math.abs(r.top - mid);
        if (dist < best.dist) best = { index, dist, top: r.top, text: el.textContent.trim().slice(0, 32) };
      });
      return { index: best.index, top: best.top, text: best.text };
    })()`);
    assert.ok(picked.index >= 0, "found a lyric line near the middle of the screen");
    await tapBar();
    const after = await state();
    assert.equal(after.folded, null, "controls opened mid-song");
    const afterTop = await site.evaluate<number>(`document.querySelectorAll(".lyrics, .lyric-only")[${picked.index}].getBoundingClientRect().top`);
    assert.ok(
      Math.abs(afterTop - picked.top) <= 2,
      `mid-song lyric "${picked.text}" stayed within 2 px (before ${picked.top.toFixed(1)}, after ${afterTop.toFixed(1)}, drift ${(afterTop - picked.top).toFixed(1)} px)`,
    );
  });

  await check("unlock-while-scrolling", async () => {
    const startAt = 700;
    const runMs = 5000;

    // Untapped baseline run.
    await openRoute("#/live/1/0");
    await scrollBySteps(startAt, 40);
    assert.equal((await state()).folded, "song", "untapped run starts locked mid-song");
    const t0 = Date.now();
    await clickScrollButton("Scroll: Off");
    await settle(runMs - (Date.now() - t0));
    const untapped = await state();
    await clickScrollButton("Scroll: On");
    assert.ok(untapped.scrollTop > startAt + 15, `untapped scroll advanced (${untapped.scrollTop.toFixed(1)} from ${startAt})`);

    // Tapped run: unlock the bar while scrolling continues.
    await openRoute("#/live/1/0");
    await scrollBySteps(startAt, 40);
    assert.equal((await state()).folded, "song", "tapped run starts locked mid-song");
    const t1 = Date.now();
    await clickScrollButton("Scroll: Off");
    await settle(350);
    await tapBar();
    assert.equal((await state()).folded, null, "bar opened while scroll kept running");
    const left = runMs - (Date.now() - t1);
    if (left > 0) await settle(left);
    const tapped = await state();
    const stillScrolling = await site.evaluate<boolean>(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Scroll: On")`);
    await clickScrollButton("Scroll: On");
    assert.ok(stillScrolling, "scroll kept running after unlocking the bar");
    assert.ok(
      Math.abs(tapped.scrollTop - untapped.scrollTop) <= 24,
      `after 5 s tapped scroll (${tapped.scrollTop.toFixed(1)}) is within 24 px of untapped (${untapped.scrollTop.toFixed(1)}), diff ${Math.abs(tapped.scrollTop - untapped.scrollTop).toFixed(1)} px`,
    );
  });

  await check("fold-again", async () => {
    await openRoute("#/live/1/0");
    await lockWithScrollToggle();
    await tapBar();
    assertClearAtTop(await state(), "fold-again after unlock");
    await scrollBySteps(400, 20);
    const foldedAgain = await state();
    assert.equal(foldedAgain.folded, "song", "scrolling down after unlocking folds controls again");
  });

  await check("keyboard", async () => {
    await openRoute("#/live/1/0");
    await lockWithScrollToggle();
    const focused = await site.evaluate<boolean>(`(() => {
      const bar = document.querySelector(".song-chrome-bar");
      bar.focus();
      return document.activeElement === bar;
    })()`);
    assert.ok(focused, "folded .song-chrome-bar is keyboard-focusable");
    for (const type of ["keyDown", "keyUp"]) {
      await site.send("Input.dispatchKeyEvent", {
        type,
        key: "Enter",
        code: "Enter",
        text: type === "keyDown" ? "\r" : undefined,
        windowsVirtualKeyCode: 13,
      });
    }
    await settle(200);
    await painted(4);
    assertClearAtTop(await state(), "keyboard Enter on bar");
  });

  await check("widths", async () => {
    for (const theme of THEMES) {
      await setTheme(theme);
      for (const width of WIDTHS) {
        await openRoute("#/live/1/0", width, VIEW_H);
        await setTheme(theme);
        await lockWithScrollToggle();
        if (SHOT_WIDTHS.has(width)) await shoot(`${width}-${theme}-before`);
        await tapBar();
        if (SHOT_WIDTHS.has(width)) await shoot(`${width}-${theme}-after`);
        assertClearAtTop(await state(), `width ${width} ${theme}`);
      }
    }
    await setTheme("day");
  });

  // Sign in for signed-in-rows and band song route.
  await setViewport(390, 844);
  await site.send("Page.navigate", { url: `${origin}/?u=${(loads += 1)}#/songs` });
  await app.library();
  await app.signUp("Sam Rivera");
  await app.library();

  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const bandId = (await terry.call("/api/bands/create", { name: "Unlock Band" })).body.bandId as string;
  const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
  const joinReply = await site.evaluate<{ status: number }>(
    `fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ code }))} }).then((r) => ({ status: r.status }))`,
  );
  assert.equal(joinReply.status, 200, "Sam joins Unlock Band");
  const shared = await terry.call("/api/bands/library/share-song", {
    bandId,
    song: { ...contentOf(eastToWest), title: "Band East to West" },
    choice: "public",
    localId: null,
  });
  assert.equal(shared.status, 200, "Terry shares song into Unlock Band");
  const bandSongId = shared.body.songId as string;

  const lockAtStartByScroll = async () => {
    const rest = await state();
    assert.equal(rest.folded, null, "controls start open before scrolling");
    const target = Math.max(80, Math.round(rest.barBottom - 116) + 12);
    await scrollBySteps(target, 16);
    const locked = await state();
    assert.equal(locked.folded, "song", `bar locked near start (scrollTop ${locked.scrollTop.toFixed(1)}, spacer ${locked.spacer.toFixed(1)})`);
    assert.ok(locked.scrollTop - locked.spacer < locked.spacer, `real offset (${(locked.scrollTop - locked.spacer).toFixed(1)}) is under room (${locked.spacer.toFixed(1)})`);
    return locked;
  };

  await check("signed-in-rows", async () => {
    // Give East to West a saved timing version (with Original selected) so the signed-in open chrome renders its extra .song-line row.
    const saved = {
      versions: [{ name: "Sunday", bpm: 78, marks: [{ at: 0, progress: 0 }, { at: 200, progress: 1 }] }],
      selected: null,
    };
    await site.evaluate(`localStorage.setItem(${js(`${SCROLL_VERSIONS_KEY}.11`)}, ${js(js(saved))})`);
    try {
      await openRoute("#/live/1/0");
      const open = await state();
      assert.ok(open.songLineShown, "open controls include the extra version row when signed in");
      assert.ok(open.barBottom > 200, `taller signed-in open chrome (${Math.round(open.barBottom)} px)`);
      await lockWithScrollToggle();
      await tapBar();
      assertClearAtTop(await state(), "signed-in-rows");
    } finally {
      await site.evaluate(`localStorage.removeItem(${js(`${SCROLL_VERSIONS_KEY}.11`)})`);
    }
  });

  await check("song-route", async () => {
    // 1. #/song/<id> (East to West)
    await openRoute("#/song/11");
    await lockAtStartByScroll();
    await tapBar();
    assertClearAtTop(await state(), "song-route #/song/11");

    // 2. Band song (#/band/<bandId>/song/<songId>)
    await setViewport(VIEW_W, VIEW_H);
    await site.send("Page.navigate", { url: `${origin}/?u=${(loads += 1)}#/band/${bandId}` });
    const pageSel = `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
    await app.until(`${pageSel}?.dataset.view === "band" && !${pageSel}.textContent.includes("Loading")`, "band page", 15000);
    await openBandSection(site, bandId, "Songs");
    await app.until(bandSectionSelected(bandId, "Songs"), "band Songs section", 10000);
    await app.until(`${pageSel}.querySelectorAll(".band-library-songs li").length >= 1`, "band song listed", 15000);
    const tappedRow = await site.evaluate<boolean>(
      `(() => { const row = [...${pageSel}.querySelectorAll(".band-library-songs .band-library-row")].find((b) => b.querySelector(".band-library-name")?.textContent.trim() === "Band East to West"); row?.click(); return !!row; })()`,
    );
    assert.ok(tappedRow, "opened Band East to West from band Songs");
    await app.until(`location.hash === ${js(`#/band/${bandId}/song/${bandSongId}`)} && !!document.querySelector(".sheet .sheet-name")`, "band song route", 15000);
    await site.evaluate(`document.fonts.ready`);
    await painted(6);
    await lockAtStartByScroll();
    await tapBar();
    assertClearAtTop(await state(), "song-route band song");
  });

  assert.deepEqual(await app.errors(), [], "no page errors");
} finally {
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.log(`check:song-chrome-unlock: ${failed} failed`);
  process.exit(1);
}
console.log("check:song-chrome-unlock passed");
