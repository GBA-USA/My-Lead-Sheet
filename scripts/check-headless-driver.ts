import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import type { ChordProStoredSong } from "../src/storage.ts";
import type { Song } from "../src/types.ts";
import { openHeadless, type Headless } from "./headless.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const IDLE_CAP_MS = 10_000;

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

function allFiles(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[])
    .map((name) => join(dir, name))
    .filter((file) => statSync(file).isFile());
}

const storageBundle = await esbuild({
  entryPoints: [join(root, "src", "storage.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
});
const { songToStored } = (await import(
  `data:text/javascript;base64,${Buffer.from(storageBundle.outputFiles[0].text).toString("base64")}`
)) as { songToStored(song: Omit<Song, "ref">): ChordProStoredSong };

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
    { heading: "VERSE 1", lines: [{ chords: "G       C", lyrics: lyric }, { chords: "D       G", lyrics: "Hold the beat along the road" }] },
    { heading: "CHORUS", lines: [{ chords: "C       G", lyrics: "Sing the chorus once again" }] },
  ],
});

const MODEL_SONGS = [
  makeSong(911, "Cedar Bridge", "North Folk", "Cedar bridge above the stream"),
  makeSong(912, "Harbor Wind", "North Folk", "Harbor wind across the pier"),
  makeSong(913, "O’Connor’s Lantern", "O’Leary Band", "Molly’s lantern lights the quay"),
  makeSong(914, "Copper Bell", "Maple Trio", "Copper bell rings out at dawn"),
  makeSong(915, "Paper Boats", "Maple Trio", "Paper boats drift past the bend"),
];

const ACCOUNT = { userId: "u-driver-check", handle: "drivercheck", displayName: "Driver Check", ways: [] };
let signedIn = false;
let holdMe: Array<() => void> | null = null;
const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const isMe = path === "/api/me";
  const answer = () => {
    response.writeHead(isMe ? (signedIn ? 200 : 401) : 404, { "content-type": "application/json" });
    // signin-wall setup flip: the stub answers as a Worker with accounts not required ("accountRequired": false).
    response.end(js(isMe ? (signedIn ? { account: ACCOUNT } : { error: "signed-out", accountRequired: false }) : { error: "not-found" }));
  };
  if (isMe && holdMe) holdMe.push(answer);
  else answer();
});
function releaseMe() {
  const waiting = holdMe ?? [];
  holdMe = null;
  for (const answer of waiting) answer();
}
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddr = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddr === "object" && apiAddr ? apiAddr.port : 0}`;

// ---------------------------------------------------------------------------------------------------------------
// Case 1: live build has no driver
await check("live build has no driver", async () => {
  const liveDir = mkdtempSync(join(tmpdir(), "check-driver-live-"));
  const testDir = mkdtempSync(join(tmpdir(), "check-driver-test-"));
  const prev = process.env.VITE_GROOVIST_TEST;
  try {
    delete process.env.VITE_GROOVIST_TEST;
    await viteBuild({ root, logLevel: "silent", build: { outDir: liveDir, emptyOutDir: true } });
    const liveFiles = allFiles(liveDir);
    assert.ok(liveFiles.length > 0, "normal build emitted files");
    const driverChunks = liveFiles.filter((file) => /test-driver/i.test(file));
    assert.deepEqual(driverChunks, [], `normal build emitted a driver chunk: ${driverChunks.join(", ")}`);
    const withMarker = liveFiles.filter((file) => readFileSync(file, "utf8").includes("__groovistTest"));
    assert.deepEqual(withMarker, [], `normal build contains __groovistTest in: ${withMarker.join(", ")}`);

    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Record<string, string> };
    assert.equal(pkg.scripts.build.includes("VITE_GROOVIST_TEST"), false, "package.json build script never sets VITE_GROOVIST_TEST");
    const workflowsDir = join(root, ".github", "workflows");
    if (existsSync(workflowsDir)) {
      for (const name of readdirSync(workflowsDir).filter((file) => /\.ya?ml$/i.test(file))) {
        const content = readFileSync(join(workflowsDir, name), "utf8");
        assert.equal(content.includes("VITE_GROOVIST_TEST"), false, `.github/workflows/${name} never sets VITE_GROOVIST_TEST`);
      }
    }

    process.env.VITE_GROOVIST_TEST = "1";
    await viteBuild({ root, logLevel: "silent", build: { outDir: testDir, emptyOutDir: true } });
    const testFiles = allFiles(testDir);
    const hasMarker = testFiles.some((file) => /\.js$/.test(file) && readFileSync(file, "utf8").includes("__groovistTest"));
    assert.equal(hasMarker, true, "build with VITE_GROOVIST_TEST=1 includes __groovistTest");
  } finally {
    if (prev === undefined) delete process.env.VITE_GROOVIST_TEST;
    else process.env.VITE_GROOVIST_TEST = prev;
    rmSync(liveDir, { recursive: true, force: true });
    rmSync(testDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Browser cases (2..10)
const seedModelSongs = async (page: Headless) => {
  await page.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    const songs = ${js(MODEL_SONGS.map(songToStored))};
    const ids = new Set(songs.map((s) => s.id));
    lib.songs = [...(lib.songs || []).filter((s) => !ids.has(s.id)), ...songs];
    lib.lastSongId = Math.max(lib.lastSongId || 0, ...ids);
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("leadSheetsEditDraft.")) localStorage.removeItem(key);
    }
    return true;
  })()`);
  await page.reload({ hash: "#/songs" });
};

const chartFor = (lyric: string) =>
  ["VERSE 1", "G       C", lyric, "D       G", "Hold the beat along the road", "", "CHORUS", "C       G", "Sing the chorus once again"].join("\n");

/** How many page frames a held chunk stays held before release: long enough for a two-frame idle() to resolve if it would. */
const HOLD_FRAMES = 12;
const SONG_EDITOR_CHUNK = /\/song-editor-[^/]*\.js$/;
const SETLIST_BUILDER_CHUNK = /\/setlist-builder-[^/]*\.js$/;

/** Resolves after `n` animation frames in the page, so a held chunk is held by the page's clock, not a sleep. */
const pageFrames = (page: Headless, n: number) =>
  page.evaluate<number>(`new Promise((resolve) => {
    let left = ${n};
    const step = () => (--left <= 0 ? resolve(performance.now()) : requestAnimationFrame(step));
    requestAnimationFrame(step);
  })`);

/** Runs `run` with the service worker and cache bypassed, so chunk requests reach the network where Fetch can hold them. */
const withChunkNetwork = async (page: Headless, run: () => Promise<void>) => {
  await page.site.send("Network.enable");
  await page.site.send("Network.setBypassServiceWorker", { bypass: true });
  await page.site.send("Network.setCacheDisabled", { cacheDisabled: true });
  try {
    await run();
  } finally {
    await page.site.send("Fetch.disable").catch(() => undefined);
    await page.site.send("Network.setBlockedURLs", { urls: [] }).catch(() => undefined);
    await page.site.send("Network.setBypassServiceWorker", { bypass: false }).catch(() => undefined);
    await page.site.send("Network.setCacheDisabled", { cacheDisabled: false }).catch(() => undefined);
    await page.site.send("Network.disable").catch(() => undefined);
  }
};

/** Clicks a button by its text, then, a frame at a time, the menu item that click opens (React commits the menu after the click). */
const tapThenMenuItem = (page: Headless, button: string, item: string) =>
  page.evaluate<boolean>(`(async () => {
    const header = document.querySelector(".shell-header") ?? document;
    const btn = [...header.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").trim() === ${js(button)});
    if (!btn) throw new Error("no " + ${js(button)} + " button");
    btn.click();
    for (let frame = 0; frame < 30; frame++) {
      const entry = [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].find((el) => el.textContent?.trim() === ${js(item)});
      if (entry) {
        entry.click();
        return true;
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    throw new Error("no " + ${js(item)} + " menu item after " + ${js(button)});
  })()`);

/**
 * Starts idle() while a Fetch-held chunk is still held, keeps it held for HOLD_FRAMES page frames, releases it, and proves
 * idle() settled only after the release, and that the chunk really was in flight across the release.
 */
const idleAcrossRelease = async (page: Headless, label: string, chunk: RegExp, beforeRelease?: () => Promise<void>) => {
  let released = false;
  let early: unknown = null;
  const idle = page.idle();
  idle.then(
    (res) => {
      if (!released) early = res;
    },
    () => undefined,
  );
  await pageFrames(page, HOLD_FRAMES);
  if (beforeRelease) await beforeRelease();
  const releasedAt = await page.evaluate<number>("performance.now()");
  released = true;
  await page.site.send("Fetch.disable");
  const settled = await idle;
  assert.equal(early, null, `${label}: idle() resolved while the chunk was held (${js(early)})`);
  assert.ok(settled.at > releasedAt, `${label}: idle() settled at ${settled.at.toFixed(1)} ms, after the release at ${releasedAt.toFixed(1)} ms`);
  assert.ok(settled.frames >= HOLD_FRAMES, `${label}: idle() ran ${settled.frames} frames, at least the ${HOLD_FRAMES} the chunk was held`);
  const timing = await page.evaluate<{ start: number; end: number } | null>(`(() => {
    const entry = performance.getEntriesByType("resource").filter((r) => ${chunk}.test(r.name)).pop();
    return entry ? { start: entry.startTime, end: entry.responseEnd } : null;
  })()`);
  assert.ok(
    timing && timing.start < releasedAt && releasedAt < timing.end,
    `${label}: the chunk was in flight across the release (${js(timing)}, released at ${releasedAt.toFixed(1)} ms)`,
  );
  return settled;
};

/** Races idle() against cap + 1500 ms and returns its rejection, or null if it resolved. */
const idleRejection = async (page: Headless) => {
  const start = Date.now();
  try {
    await Promise.race([
      page.idle(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`idle() exceeded cap + 500 ms (still running at ${IDLE_CAP_MS + 1500} ms)`)), IDLE_CAP_MS + 1500),
      ),
    ]);
    return { err: null, elapsed: Date.now() - start };
  } catch (caught) {
    return { err: caught instanceof Error ? caught : new Error(String(caught)), elapsed: Date.now() - start };
  }
};

const runLazySheetCheck = async (page: Headless, label: string, reducedMotion: boolean) => {
  await page.setAnimations("on");
  await page.setReducedMotion(reducedMotion);
  await page.route.go("#/songs");
  await page.evaluate(`(() => {
    window.__driverEnds = [];
    if (!window.__driverEndsBound) {
      window.__driverEndsBound = true;
      for (const type of ["animationend", "transitionend"]) {
        document.addEventListener(type, (e) => {
          window.__driverEnds.push({ type, name: e.animationName || e.propertyName || "", at: performance.now() });
        }, true);
      }
    }
    return true;
  })()`);

  const moved = await page.route.go("#/settings");
  const snap = await page.evaluate<{
    hasPanel: boolean;
    right: number;
    inner: number;
    running: number;
    totalAnims: number;
    ends: { type: string; name: string; at: number }[];
  }>(`(() => {
    const panel = document.querySelector(".settings-panel");
    const rect = panel ? panel.getBoundingClientRect() : { right: -1 };
    const anims = document.getAnimations();
    return {
      hasPanel: !!panel,
      right: rect.right,
      inner: innerWidth,
      running: anims.filter((a) => a.pending || a.playState === "running").length,
      totalAnims: anims.length,
      ends: window.__driverEnds || [],
    };
  })()`);

  assert.equal(snap.hasPanel, true, `${label}: Settings sheet mounted`);
  assert.ok(Math.abs(snap.right - snap.inner) <= 0.5, `${label}: Settings panel slid all the way in (right ${snap.right} of ${snap.inner})`);
  assert.equal(snap.running, 0, `${label}: no running animations when idle() resolved`);
  assert.equal(snap.totalAnims, 0, `${label}: document.getAnimations() is empty when idle() resolved`);
  const slide = snap.ends.find((e) => e.name === "settings-slide");
  if (reducedMotion) {
    assert.equal(slide, undefined, `${label}: reduced motion skips settings-slide animation`);
  } else {
    assert.ok(slide, `${label}: settings-slide animationend fired (${js(snap.ends)})`);
    assert.ok(moved.idle.at >= slide.at, `${label}: idle() resolved at ${moved.idle.at.toFixed(1)} ms >= slide end ${slide.at.toFixed(1)} ms`);
  }

  // Prove a truly lazy sheet (setlist-builder, built with lazySheet) is not preloaded,
  // stays pending in idle() during the 0-400 ms silent Suspense window while its chunk is held,
  // and is mounted with the chunk loaded once released.
  await page.site.send("Network.enable");
  await page.site.send("Network.setBypassServiceWorker", { bypass: true });
  await page.site.send("Network.setCacheDisabled", { cacheDisabled: true });
  try {
    await page.reload({ hash: "#/setlists" });
    const preloaded = await page.evaluate<boolean>(
      `performance.getEntriesByType("resource").some((r) => /setlist-builder-/.test(r.name))`,
    );
    assert.equal(preloaded, false, `${label}: setlist-builder chunk is not preloaded before open`);

    await page.site.send("Fetch.enable", { patterns: [{ urlPattern: "*setlist-builder-*.js" }] });
    try {
      await page.evaluate(`(() => {
        const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "+ New setlist");
        if (!btn) throw new Error("no + New setlist button on #/setlists");
        btn.click();
        return true;
      })()`);
      // Held for HOLD_FRAMES page frames; the builder itself cannot mount before its chunk arrives.
      await idleAcrossRelease(page, `${label} setlist builder`, SETLIST_BUILDER_CHUNK, async () => {
        const absent = await page.evaluate<boolean>(`!document.querySelector(".setlist-builder")`);
        assert.equal(absent, true, `${label}: the setlist builder is not mounted while its chunk is held`);
      });
    } finally {
      await page.site.send("Fetch.disable").catch(() => undefined);
    }

    const lazy = await page.evaluate<{ builder: boolean; waitNote: boolean; chunkLoaded: boolean; anims: number }>(`(() => ({
      builder: !!document.querySelector(".setlist-builder"),
      waitNote: !!document.querySelector(".setlist-builder-wait"),
      chunkLoaded: performance.getEntriesByType("resource").some((r) => /setlist-builder-/.test(r.name)),
      anims: document.getAnimations().filter((a) => a.pending || a.playState === "running").length,
    }))()`);
    assert.equal(lazy.chunkLoaded, true, `${label}: setlist-builder lazy chunk loaded`);
    assert.equal(lazy.builder, true, `${label}: lazy setlist-builder sheet mounted`);
    assert.equal(lazy.waitNote, false, `${label}: lazy waiting note cleared`);
    assert.equal(lazy.anims, 0, `${label}: getAnimations() empty after lazy sheet opened`);
    await page.route.go("#/songs");
  } finally {
    await page.site.send("Network.setBypassServiceWorker", { bypass: false }).catch(() => undefined);
    await page.site.send("Network.setCacheDisabled", { cacheDisabled: false }).catch(() => undefined);
    await page.site.send("Network.disable").catch(() => undefined);
  }
};

const runModelSequences = async (
  page: Headless,
  options: {
    steps: number;
    seed: number;
    label: string;
    minReloads: number;
    minReloadsWithDraft: number;
    minTypes: number;
  },
) => {
  await seedModelSongs(page);
  let state = options.seed >>> 0;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = <T>(items: readonly T[]) => items[Math.floor(rand() * items.length)];

  type SongModel = { title: string; lyric: string };
  const ids = MODEL_SONGS.map((s) => s.id);
  const savedModel = new Map<number, SongModel>(
    MODEL_SONGS.map((s) => [s.id, { title: s.title, lyric: s.body[0].lines[0].lyrics ?? "" }]),
  );
  const draftModel = new Map<number, SongModel | null>(ids.map((id) => [id, null]));
  let currentId: number | null = null;
  let editorOpen = false;
  let editorForm: SongModel | null = null;
  const counts: Record<string, number> = {};
  let reloadsWithDraft = 0;

  const verifySong = async (id: number, step: number, action: string) => {
    const storedSong = await page.saved.song(id);
    const expected = savedModel.get(id)!;
    assert.ok(storedSong, `${options.label} seed=${options.seed} step=${step} action=${action}: saved.song(${id}) exists`);
    assert.equal(storedSong.title, expected.title, `${options.label} seed=${options.seed} step=${step} action=${action}: saved title for ${id}`);
    const lyrics = storedSong.body.flatMap((sec) => sec.lines.map((l) => l.lyrics ?? ""));
    assert.ok(lyrics.includes(expected.lyric), `${options.label} seed=${options.seed} step=${step} action=${action}: saved lyric for ${id}`);

    const storedDraft = await page.saved.draft(id);
    const expectedDraft = draftModel.get(id) ?? null;
    if (expectedDraft === null) {
      assert.equal(storedDraft, null, `${options.label} seed=${options.seed} step=${step} action=${action}: no draft expected for ${id}`);
    } else {
      assert.ok(storedDraft, `${options.label} seed=${options.seed} step=${step} action=${action}: draft expected for ${id}`);
      assert.equal(storedDraft.form.title, expectedDraft.title, `${options.label} seed=${options.seed} step=${step} action=${action}: draft title for ${id}`);
      assert.ok(
        storedDraft.form.chart.includes(expectedDraft.lyric),
        `${options.label} seed=${options.seed} step=${step} action=${action}: draft lyric for ${id}`,
      );
    }
  };

  for (let step = 0; step < options.steps; step += 1) {
    const actions: string[] = [];
    if (editorOpen) {
      if (currentId !== null && draftModel.get(currentId) !== null) {
        actions.push("type", "save", "cancel", "navigate", "reload", "reload");
      } else {
        actions.push("type", "type", "type", "save", "cancel", "navigate", "reload");
      }
    } else if (currentId !== null) {
      actions.push("edit", "edit", "open", "navigate");
      if (draftModel.get(currentId) !== null) actions.push("discard", "reload", "reload");
      else if (step % 3 === 0) actions.push("reload");
    } else {
      actions.push("open", "open", "open", "open");
      if (step % 4 === 0) actions.push("reload");
    }
    const action = pick(actions);
    counts[action] = (counts[action] ?? 0) + 1;
    let touchedId = currentId ?? ids[0];

    if (action === "open") {
      const target = pick(ids);
      await page.songs.open(target);
      currentId = target;
      editorOpen = false;
      editorForm = null;
      touchedId = target;
    } else if (action === "edit" && currentId !== null) {
      if (draftModel.get(currentId) !== null && rand() < 0.5) await page.edit.keepEditing();
      else await page.edit.open();
      editorOpen = true;
      editorForm = { ...(draftModel.get(currentId) ?? savedModel.get(currentId)!) };
      touchedId = currentId;
    } else if (action === "type" && editorOpen && currentId !== null && editorForm) {
      const revert = rand() < 0.2;
      const base = savedModel.get(currentId)!;
      const next: SongModel = revert
        ? { ...base }
        : {
            title: `Song “${currentId}” O’Reel #${step}`,
            lyric: `Lantern’s light on “water” step ${step}`,
          };
      await page.edit.set({ title: next.title, chart: chartFor(next.lyric) });
      editorForm = next;
      const same = next.title === base.title && next.lyric === base.lyric;
      draftModel.set(currentId, same ? null : { ...next });
      touchedId = currentId;
    } else if (action === "save" && editorOpen && currentId !== null && editorForm) {
      const res = await page.edit.save();
      assert.equal(res.ok, true, `${options.label} seed=${options.seed} step=${step}: save ok (${res.refusal})`);
      savedModel.set(currentId, { ...editorForm });
      draftModel.set(currentId, null);
      editorOpen = false;
      editorForm = null;
      touchedId = currentId;
    } else if (action === "cancel" && editorOpen && currentId !== null) {
      await page.edit.cancel();
      draftModel.set(currentId, null);
      editorOpen = false;
      editorForm = null;
      touchedId = currentId;
    } else if (action === "discard" && !editorOpen && currentId !== null && draftModel.get(currentId) !== null) {
      await page.edit.discard();
      draftModel.set(currentId, null);
      touchedId = currentId;
    } else if (action === "navigate") {
      await page.route.go("#/songs");
      currentId = null;
      editorOpen = false;
      editorForm = null;
    } else if (action === "reload") {
      if (currentId !== null && draftModel.get(currentId) !== null) reloadsWithDraft += 1;
      await page.reload();
      editorOpen = false;
      editorForm = null;
    }

    await verifySong(touchedId, step, action);
  }

  // Final full sweep across all 5 songs.
  for (const id of ids) await verifySong(id, options.steps, "final");

  assert.ok(
    (counts.type ?? 0) >= options.minTypes,
    `${options.label} seed=${options.seed}: expected >= ${options.minTypes} type steps (got ${counts.type ?? 0}, counts=${js(counts)})`,
  );
  assert.ok(
    (counts.reload ?? 0) >= options.minReloads,
    `${options.label} seed=${options.seed}: expected >= ${options.minReloads} reload steps (got ${counts.reload ?? 0}, counts=${js(counts)})`,
  );
  assert.ok(
    reloadsWithDraft >= options.minReloadsWithDraft,
    `${options.label} seed=${options.seed}: expected >= ${options.minReloadsWithDraft} reloads while open song holds a kept edit (got ${reloadsWithDraft}, counts=${js(counts)})`,
  );
};

let headless: Headless | null = null;
try {
  headless = await openHeadless(root, { name: "check-headless-driver", apiBase: () => apiBase, animations: "on" });
  await seedModelSongs(headless);

  // Case 2
  await check("idle waits for a lazy sheet", async () => {
    await runLazySheetCheck(headless!, "case 2", false);
  });

  // Case 3
  await check("idle rejects when fetch never answers", async () => {
    holdMe = [];
    signedIn = true;
    await headless!.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)}); true`);
    try {
      await headless!.reload({ hash: "#/songs", waitForIdle: false });
      const start = Date.now();
      let err: Error | null = null;
      try {
        await Promise.race([
          headless!.idle(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`idle() exceeded cap + 500 ms (still running at ${IDLE_CAP_MS + 1500} ms)`)), IDLE_CAP_MS + 1500),
          ),
        ]);
      } catch (caught) {
        err = caught instanceof Error ? caught : new Error(String(caught));
      }
      const elapsed = Date.now() - start;
      assert.ok(err, "idle() rejected while /api/me hung");
      assert.match(err.message, /^not idle: fetch\b/, `rejected with not idle: fetch (got: ${err.message})`);
      assert.ok(elapsed >= IDLE_CAP_MS - 500 && elapsed <= IDLE_CAP_MS + 500, `rejected within cap + 500 ms (${elapsed} ms)`);
    } finally {
      signedIn = false;
      releaseMe();
      await headless!.evaluate(`localStorage.removeItem("leadSheetsSignedIn"); true`);
      await headless!.reload({ hash: "#/songs" });
    }
  });

  // Case 4
  await check("idle rejects on a never-ending animation", async () => {
    await headless!.setAnimations("on");
    await headless!.setReducedMotion(false);
    await headless!.evaluate(`(() => {
      document.getElementById("__driver_inf")?.remove();
      const box = document.createElement("div");
      box.id = "__driver_inf";
      box.innerHTML = '<style>@keyframes __driver_spin { from { opacity: 1; } to { opacity: 0.4; } } #__driver_dot { position: fixed; left: 4px; top: 4px; width: 12px; height: 12px; animation: __driver_spin 300ms linear infinite; }</style><div id="__driver_dot"></div>';
      document.body.appendChild(box);
      return true;
    })()`);
    try {
      const start = Date.now();
      let err: Error | null = null;
      try {
        await Promise.race([
          headless!.idle(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`idle() exceeded cap + 500 ms (still running at ${IDLE_CAP_MS + 1500} ms)`)), IDLE_CAP_MS + 1500),
          ),
        ]);
      } catch (caught) {
        err = caught instanceof Error ? caught : new Error(String(caught));
      }
      const elapsed = Date.now() - start;
      assert.ok(err, "idle() rejected on infinite animation");
      assert.match(err.message, /^not idle: animation\b/, `rejected with not idle: animation (got: ${err.message})`);
      assert.ok(elapsed >= IDLE_CAP_MS - 500 && elapsed <= IDLE_CAP_MS + 500, `rejected within cap + 500 ms (${elapsed} ms)`);
    } finally {
      await headless!.evaluate(`document.getElementById("__driver_inf")?.remove(); true`);
      await headless!.idle();
    }
  });

  // Case 4b: idle rejects on non-stop DOM mutations
  await check("idle rejects on non-stop DOM mutations", async () => {
    await headless!.setAnimations("off");
    await headless!.evaluate(`(() => {
      window.__driverMutStop = false;
      document.getElementById("__driver_mut")?.remove();
      const box = document.createElement("div");
      box.id = "__driver_mut";
      box.style.display = "none";
      document.body.appendChild(box);
      let n = 0;
      const step = () => {
        if (window.__driverMutStop) return;
        box.textContent = String((n += 1));
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return true;
    })()`);
    try {
      const start = Date.now();
      let err: Error | null = null;
      try {
        await Promise.race([
          headless!.idle(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`idle() exceeded cap + 500 ms (still running at ${IDLE_CAP_MS + 1500} ms)`)), IDLE_CAP_MS + 1500),
          ),
        ]);
      } catch (caught) {
        err = caught instanceof Error ? caught : new Error(String(caught));
      }
      const elapsed = Date.now() - start;
      assert.ok(err, "idle() rejected on non-stop DOM mutations");
      assert.match(err.message, /^not idle: mutation\b/, `rejected with not idle: mutation (got: ${err.message})`);
      assert.ok(elapsed >= IDLE_CAP_MS - 500 && elapsed <= IDLE_CAP_MS + 500, `rejected within cap + 500 ms (${elapsed} ms)`);
    } finally {
      await headless!.evaluate(`window.__driverMutStop = true; document.getElementById("__driver_mut")?.remove(); true`);
      await headless!.idle();
    }
  });

  // Case 4c: route.go rejects at cap when hashchange never fires
  await check("route.go rejects at cap when hashchange never fires", async () => {
    await headless!.setAnimations("off");
    await headless!.route.go("#/songs");
    await headless!.evaluate(`(() => {
      if (window.__driverBlockHash) window.removeEventListener("hashchange", window.__driverBlockHash, true);
      window.__driverBlockHash = (event) => { event.stopImmediatePropagation(); };
      window.addEventListener("hashchange", window.__driverBlockHash, true);
      return true;
    })()`);
    try {
      const start = Date.now();
      let err: Error | null = null;
      try {
        await Promise.race([
          headless!.route.go("#/setlists"),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`route.go() exceeded cap + 500 ms (still running at ${IDLE_CAP_MS + 1500} ms)`)), IDLE_CAP_MS + 1500),
          ),
        ]);
      } catch (caught) {
        err = caught instanceof Error ? caught : new Error(String(caught));
      }
      const elapsed = Date.now() - start;
      assert.ok(err, "route.go() rejected when hashchange never fired");
      assert.match(err.message, /^not idle: no hashchange\b/, `rejected with not idle: no hashchange (got: ${err.message})`);
      assert.ok(elapsed >= IDLE_CAP_MS - 500 && elapsed <= IDLE_CAP_MS + 500, `rejected within cap + 500 ms (${elapsed} ms)`);
    } finally {
      await headless!.evaluate(`(() => {
        if (window.__driverBlockHash) {
          window.removeEventListener("hashchange", window.__driverBlockHash, true);
          delete window.__driverBlockHash;
        }
        return true;
      })()`);
      await headless!.reload({ hash: "#/songs" });
    }
  });

  // Case 4d: idle rejects when a lazy sheet chunk never loads (reviewer repro)
  await check("idle rejects when a lazy sheet chunk never loads", async () => {
    await headless!.setAnimations("off");
    await headless!.site.send("Network.enable");
    await headless!.site.send("Network.setBypassServiceWorker", { bypass: true });
    await headless!.site.send("Network.setCacheDisabled", { cacheDisabled: true });
    try {
      await headless!.reload({ hash: "#/setlists" });
      await headless!.site.send("Fetch.enable", { patterns: [{ urlPattern: "*setlist-builder-*.js" }] });
      try {
        await headless!.evaluate(`(() => {
          const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "+ New setlist");
          if (!btn) throw new Error("no + New setlist button on #/setlists");
          btn.click();
          return true;
        })()`);
        const start = Date.now();
        let err: Error | null = null;
        try {
          await Promise.race([
            headless!.idle(),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`idle() exceeded cap + 500 ms (still running at ${IDLE_CAP_MS + 1500} ms)`)), IDLE_CAP_MS + 1500),
            ),
          ]);
        } catch (caught) {
          err = caught instanceof Error ? caught : new Error(String(caught));
        }
        const elapsed = Date.now() - start;
        assert.ok(err, "idle() rejected while setlist-builder lazy chunk hung");
        assert.match(err.message, /^not idle:\s/, `rejected with not idle: (got: ${err.message})`);
        assert.ok(elapsed >= IDLE_CAP_MS - 500 && elapsed <= IDLE_CAP_MS + 500, `rejected within cap + 500 ms (${elapsed} ms)`);
      } finally {
        await headless!.site.send("Fetch.disable").catch(() => undefined);
      }
    } finally {
      await headless!.site.send("Network.setBypassServiceWorker", { bypass: false }).catch(() => undefined);
      await headless!.site.send("Network.setCacheDisabled", { cacheDisabled: false }).catch(() => undefined);
      await headless!.site.send("Network.disable").catch(() => undefined);
      await headless!.reload({ hash: "#/songs" });
    }
  });

  // Case 4e (PR 165 deep fix, finding 2): the song page's unsaved-edit note comes with the song editor chunk, which shows
  // nothing while it loads, so idle() must wait for that chunk after a reload.
  await check("idle waits for the song editor chunk after a reload", async () => {
    const page = headless!;
    await page.setAnimations("off");
    await seedModelSongs(page);
    try {
      await page.songs.open(911);
      await page.edit.open();
      await page.edit.set({ title: "Kept title" });
      await withChunkNetwork(page, async () => {
        await page.site.send("Fetch.enable", { patterns: [{ urlPattern: "*song-editor-*.js" }] });
        await page.reload({ waitForIdle: false });
        await idleAcrossRelease(page, "reload with a kept edit", SONG_EDITOR_CHUNK);
        assert.equal((await page.saved.draft(911))?.form.title, "Kept title", "the kept edit is stored");
        const note = await page.edit.note();
        assert.equal(note.visible, true, `the unsaved-edit note shows when idle() resolves (${js(note)})`);
      });
    } finally {
      await seedModelSongs(page);
    }
  });

  // Case 4f: an Edit tap before the song editor chunk comes shows "Opening the song editor…" until it comes.
  await check("idle waits for the Opening the song editor note", async () => {
    const page = headless!;
    await page.setAnimations("off");
    await page.songs.open(911);
    try {
      await withChunkNetwork(page, async () => {
        await page.site.send("Fetch.enable", { patterns: [{ urlPattern: "*song-editor-*.js" }] });
        await page.reload({ waitForIdle: false });
        await tapThenMenuItem(page, "More", "Edit");
        await idleAcrossRelease(page, "Edit tapped while the chunk is held", SONG_EDITOR_CHUNK, async () => {
          const opening = await page.evaluate<string>(`document.querySelector('.song-data-backdrop [role="status"]')?.textContent?.trim() ?? ""`);
          assert.match(opening, /^Opening the song editor/, `the Opening note shows while the chunk is held (got ${js(opening)})`);
        });
        const status = await page.edit.status();
        assert.equal(status.open, true, "the song editor is open when idle() resolves");
        await page.edit.cancel();
      });
    } finally {
      await page.reload({ hash: "#/songs" });
    }
  });

  // Case 4g: the failure pair of 4e. A song editor chunk that never comes keeps idle() pending until the cap.
  await check("idle rejects when the song editor chunk never loads", async () => {
    const page = headless!;
    await page.setAnimations("off");
    try {
      await withChunkNetwork(page, async () => {
        await page.site.send("Fetch.enable", { patterns: [{ urlPattern: "*song-editor-*.js" }] });
        await page.reload({ hash: "#/song/911", waitForIdle: false });
        const { err, elapsed } = await idleRejection(page);
        assert.ok(err, "idle() rejected while the song editor chunk hung");
        assert.match(err.message, /^not idle: chunk\b/, `rejected with not idle: chunk (got: ${err.message})`);
        assert.ok(elapsed >= IDLE_CAP_MS - 500 && elapsed <= IDLE_CAP_MS + 500, `rejected within cap + 500 ms (${elapsed} ms)`);
      });
    } finally {
      await page.reload({ hash: "#/songs" });
    }
  });

  // Case 4h: a song editor chunk that fails settles idle() on the "couldn't load" note, not on "Opening".
  await check("idle settles when the song editor chunk fails", async () => {
    const page = headless!;
    await page.setAnimations("off");
    try {
      await withChunkNetwork(page, async () => {
        await page.site.send("Network.setBlockedURLs", { urls: ["*song-editor-*.js"] });
        await page.reload({ hash: "#/song/911" });
        await tapThenMenuItem(page, "More", "Edit");
        await page.idle();
        const alert = await page.evaluate<string>(`document.querySelector('.song-data-backdrop [role="alert"]')?.textContent?.trim() ?? ""`);
        assert.match(alert, /^The song editor couldn't load\./, `idle() settles on the couldn't-load note (got ${js(alert)})`);
      });
    } finally {
      await page.reload({ hash: "#/songs" });
    }
  });

  // Case 4i: a lazy sheet chunk that fails settles idle() on the "couldn't load" sheet.
  await check("idle settles when a lazy sheet chunk fails", async () => {
    const page = headless!;
    await page.setAnimations("off");
    try {
      await withChunkNetwork(page, async () => {
        await page.site.send("Network.setBlockedURLs", { urls: ["*setlist-builder-*.js"] });
        await page.reload({ hash: "#/setlists" });
        await page.evaluate(`(() => {
          const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "+ New setlist");
          if (!btn) throw new Error("no + New setlist button on #/setlists");
          btn.click();
          return true;
        })()`);
        await page.idle();
        const text = await page.evaluate<string>(`document.body.innerText`);
        assert.match(text, /The setlist builder couldn't load\./, "idle() settles on the setlist builder's couldn't-load note");
      });
    } finally {
      await page.reload({ hash: "#/songs" });
    }
  });

  // Case 4j: leaving a lazy sheet while its chunk is held settles idle() on the new screen, and the sheet never appears.
  await check("idle settles on My Songs after leaving a held lazy sheet", async () => {
    const page = headless!;
    await page.setAnimations("off");
    try {
      await withChunkNetwork(page, async () => {
        await page.reload({ hash: "#/setlists" });
        await page.site.send("Fetch.enable", { patterns: [{ urlPattern: "*setlist-builder-*.js" }] });
        await page.evaluate(`(() => {
          const btn = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "+ New setlist");
          if (!btn) throw new Error("no + New setlist button on #/setlists");
          btn.click();
          return true;
        })()`);
        await pageFrames(page, 2);
        const moved = await page.route.go("#/songs");
        assert.deepEqual(moved.route, { name: "songs" }, "route.go settles on My Songs while the chunk is still held");
        await page.site.send("Fetch.disable");
        await page.idle();
        // The absence read below means something only once the held chunk has arrived, so wait for it by page frames.
        const arrived = await page.evaluate<boolean>(`(async () => {
          for (let frame = 0; frame < 120; frame++) {
            const entry = performance.getEntriesByType("resource").filter((r) => ${SETLIST_BUILDER_CHUNK}.test(r.name)).pop();
            if (entry && entry.responseEnd > 0) {
              for (let more = 0; more < 2; more++) await new Promise((resolve) => requestAnimationFrame(resolve));
              return true;
            }
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          return false;
        })()`);
        assert.equal(arrived, true, "the held setlist-builder chunk arrived after the release (within 120 frames)");
        const builder = await page.evaluate<boolean>(`!!document.querySelector(".setlist-builder, .setlist-builder-wait")`);
        assert.equal(builder, false, "the setlist builder never appears after leaving");
      });
    } finally {
      await page.reload({ hash: "#/songs" });
    }
  });

  // Case 4k (finding 4): headless checks hold a chunk by page frames, never by a fixed sleep.
  await check("headless checks hold chunks by page frames, not sleeps", async () => {
    const sleep = /new Promise\(\(?(resolve|done)\)?\s*=>\s*setTimeout\(\s*(resolve|done)\s*,/;
    const files = readdirSync(join(root, "scripts")).filter((name) => /^check-headless-.*\.ts$|^headless\.ts$/.test(name));
    assert.ok(files.length >= 4, `found the headless scripts (${files.join(", ")})`);
    const sleeping = files.flatMap((name) =>
      readFileSync(join(root, "scripts", name), "utf8")
        .split("\n")
        .flatMap((line, i) => (sleep.test(line) ? [`${name}:${i + 1}`] : [])),
    );
    assert.deepEqual(sleeping, [], `fixed sleeps in headless checks: ${sleeping.join(", ")}`);
  });

  // Case 4l (finding 1): the runner's npm ci logs are gitignored and never tracked.
  await check("the tree tracks no runner install log", async () => {
    const tracked = execFileSync("git", ["ls-files", "--", ".npm-ci.out", ".npm-ci.out.err"], { cwd: root, encoding: "utf8" }).trim();
    assert.equal(tracked, "", `git tracks ${tracked.split("\n").join(", ")}`);
  });

  // Case 5
  await check("unknown song", async () => {
    await headless!.setAnimations("off");
    const before = await headless!.saved.dump();
    for (const ref of [999999, "local/999999", "missing/nope"]) {
      let err: Error | null = null;
      try {
        await headless!.songs.open(ref);
      } catch (caught) {
        err = caught instanceof Error ? caught : new Error(String(caught));
      }
      assert.ok(err, `songs.open(${js(ref)}) rejected`);
      assert.match(err.message, /no such song/i, `error says no such song (got: ${err.message})`);
    }
    const after = await headless!.saved.dump();
    assert.deepEqual(after, before, "unknown songs.open never writes to storage");
  });

  // Case 6
  await check("empty title refused", async () => {
    await headless!.songs.open(911);
    const before = await headless!.saved.song(911);
    assert.ok(before, "song 911 is stored");
    await headless!.edit.open();
    await headless!.edit.set({ title: "" });
    const res = await headless!.edit.save();
    assert.equal(res.ok, false, "save refused with empty title");
    assert.ok(res.refusal && /Add a title/i.test(res.refusal), `refusal text returned (got: ${js(res.refusal)})`);
    assert.deepEqual(await headless!.saved.song(911), before, "storage unchanged when empty title refused");
    await headless!.edit.cancel();
  });

  // Case 7
  await check("full phone", async () => {
    await headless!.songs.open(911);
    await headless!.edit.open();
    await headless!.evaluate(`(() => {
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (String(key).startsWith("leadSheetsEditDraft.") || String(key) === "leadSheetsLibraryV2") {
          throw new DOMException("Storage full", "QuotaExceededError");
        }
        return window.__origSetItem.call(this, key, value);
      };
      return true;
    })()`);
    try {
      const setRes = await headless!.edit.set({ title: "Full Phone Title" });
      assert.ok(setRes.storageError, "edit.set reports storageError when draft write throws");
      assert.equal(setRes.storageError.name, "QuotaExceededError", `storageError name is QuotaExceededError (got ${setRes.storageError.name})`);
      assert.match(setRes.status, /couldn.t keep a copy/i, `editor shows couldn't-keep status (got ${js(setRes.status)})`);
      assert.equal(await headless!.saved.draft(911), null, "nothing stored in draft key when full");

      const saveRes = await headless!.edit.save();
      assert.equal(saveRes.ok, false, "edit.save fails when library write throws");
      assert.ok(saveRes.storageError, "edit.save reports storageError when library write throws");
      assert.equal(saveRes.storageError.name, "QuotaExceededError", "save storageError is QuotaExceededError");
      assert.ok(saveRes.refusal && /couldn.t save/i.test(saveRes.refusal), `save refusal shown (got ${js(saveRes.refusal)})`);
    } finally {
      await headless!.evaluate(`(() => { if (window.__origSetItem) { Storage.prototype.setItem = window.__origSetItem; delete window.__origSetItem; } return true; })()`);
      await headless!.edit.cancel();
    }
  });

  // Case 8: 500+ model sequences, input variants (curly quotes, empty chart, 20,000-char chart), two pages, 500+ saved.draft fuzz
  await check("sequences match the model", async () => {
    await headless!.setAnimations("off");
    const SEED = 20261201;
    await runModelSequences(headless!, {
      steps: 520,
      seed: SEED,
      label: "main",
      minReloads: 20,
      minReloadsWithDraft: 10,
      minTypes: 50,
    });

    // Input variants: curly quotes/apostrophes, empty chart, and 20,000-char chart.
    await headless!.songs.open(912);
    await headless!.edit.open();
    const curlyTitle = "“Harbor’s Edge” — O’Neill’s Tune";
    const curlyChart = chartFor("She said “hold the line” at O’Neill’s dock");
    await headless!.edit.set({ title: curlyTitle, chart: curlyChart });
    const curlySaved = await headless!.edit.save();
    assert.equal(curlySaved.ok, true, "curly-quote song saved");
    await headless!.reload();
    const gotCurly = await headless!.saved.song(912);
    assert.equal(gotCurly?.title, curlyTitle, "curly-quote title persisted");
    assert.ok(gotCurly?.body[0].lines[0].lyrics?.includes("O’Neill’s dock"), "curly-quote lyric persisted");

    // Empty chart keeps no draft and refuses save.
    await headless!.edit.open();
    await headless!.edit.set({ chart: "   \n  " });
    assert.equal(await headless!.saved.draft(912), null, "empty/whitespace chart keeps no draft");
    const emptySave = await headless!.edit.save();
    assert.equal(emptySave.ok, false, "empty chart refuses save");
    await headless!.edit.cancel();

    // Very long chart (20,000+ characters).
    const longLines = Array.from({ length: 420 }, (_, i) => `G       C\nLine ${String(i + 1).padStart(3, "0")} rolling down the harbor road tonight`).join("\n");
    const longChart = `VERSE 1\n${longLines}`;
    assert.ok(longChart.length >= 20_000, `long chart is >= 20,000 chars (${longChart.length})`);
    await headless!.edit.open();
    await headless!.edit.set({ chart: longChart });
    const longDraft = await headless!.saved.draft(912);
    assert.ok(longDraft && longDraft.form.chart.length >= 20_000, "20,000-char draft stored");
    const longSaved = await headless!.edit.save();
    assert.equal(longSaved.ok, true, "20,000-char chart saved");
    await headless!.reload();
    const gotLong = await headless!.saved.song(912);
    assert.ok(gotLong && gotLong.body[0].lines.length >= 420, "20,000-char chart persisted after reload");

    // Two pages on one browser: page A edits, page B sees the kept note and draft without reload.
    await headless!.songs.open(913);
    const pageB = await headless!.openPage("#/song/913");
    try {
      await headless!.edit.open();
      await headless!.edit.set({ title: "Two-Page O’Connor’s" });
      await pageB.idle();
      const noteB = await pageB.edit.note();
      assert.equal(noteB.visible, true, "second page shows unsaved note while first page edits");
      assert.equal((await pageB.saved.draft(913))?.form.title, "Two-Page O’Connor’s", "second page reads same draft from shared storage");
      await headless!.edit.cancel();
      await pageB.idle();
      assert.equal((await pageB.edit.note()).visible, false, "second page clears note after first page cancels");
      assert.deepEqual(await pageB.errors(), [], "no page errors on second page");
    } finally {
      await pageB.close();
    }

    // 500+ seeded stored texts for saved.draft (never throws, always null or whole KeptEdit).
    const fuzzSeed = 20261202;
    const fuzzResult = await headless!.evaluate<{ count: number; problem: string | null }>(`(() => {
      const key = "leadSheetsEditDraft.914";
      const prev = localStorage.getItem(key);
      let s = ${fuzzSeed} >>> 0;
      const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
      const pick = (a) => a[Math.floor(r() * a.length)];
      const chars = ["a", "Z", "0", " ", "\\n", '"', "\\\\", "{", "}", "[", "]", ":", ",", "“", "’", "é", "🎸", "\\u0000", "major", "minor"];
      const txt = () => Array.from({ length: Math.floor(r() * 20) }, () => pick(chars)).join("");
      const fields = ["title", "artist", "keyRoot", "keyMode", "bpm", "timeSignature", "chart", "keyNote"];
      const badVals = [null, 42, true, [], {}];
      let count = 0;
      try {
        for (let i = 0; i < 60; i += 1) {
          const form = Object.fromEntries(fields.map((f) => [f, f === "keyMode" ? pick(["major", "minor"]) : txt()]));
          const valid = JSON.stringify({ form, over: txt() });
          const f = pick(fields);
          const samples = [
            valid,
            valid.slice(0, Math.floor(r() * valid.length)),
            JSON.stringify({ form: Object.fromEntries(Object.entries(form).filter(([k]) => k !== f)), over: txt() }),
            JSON.stringify({ form: { ...form, [f]: pick(badVals) }, over: txt() }),
            JSON.stringify({ form: { ...form, keyMode: "dorian" }, over: txt() }),
            JSON.stringify({ form }),
            JSON.stringify({ form, over: pick(badVals) }),
            JSON.stringify(pick(badVals)),
            txt(),
          ];
          for (const raw of samples) {
            count += 1;
            localStorage.setItem(key, raw);
            const got = window.__groovistTest.saved.draft(914);
            if (got !== null) {
              if (!got.form || typeof got.over !== "string" || !fields.every((k) => typeof got.form[k] === "string") || (got.form.keyMode !== "major" && got.form.keyMode !== "minor")) {
                return { count, problem: "seed=" + ${fuzzSeed} + " round=" + i + " malformed KeptEdit" };
              }
            }
          }
        }
        return { count, problem: null };
      } catch (err) {
        return { count, problem: "seed=" + ${fuzzSeed} + " threw: " + String(err) };
      } finally {
        if (prev === null) localStorage.removeItem(key);
        else localStorage.setItem(key, prev);
      }
    })()`);
    assert.equal(fuzzResult.problem, null, `saved.draft fuzz failed: ${fuzzResult.problem}`);
    assert.ok(fuzzResult.count >= 500, `saved.draft fuzzed >= 500 texts (got ${fuzzResult.count})`);
  });

  // Case 9: addresses
  await check("addresses", async () => {
    await headless!.setAnimations("off");
    const r1 = await headless!.route.go("#/song/3");
    assert.deepEqual(r1.route, { name: "song", id: 3, from: "songs" }, "#/song/3 parses as song 3");
    assert.equal(await headless!.evaluate<boolean>(`!!document.querySelector("article.sheet")`), true, "#/song/3 shows sheet");

    const r2 = await headless!.route.go("#/song/3?x=1");
    assert.deepEqual(r2.route, { name: "song", id: 3, from: "songs" }, "#/song/3?x=1 parses as song 3");
    assert.equal(await headless!.evaluate<boolean>(`!!document.querySelector("article.sheet")`), true, "#/song/3?x=1 shows sheet");

    const r3 = await headless!.route.go("#/song/3/");
    assert.deepEqual(r3.route, { name: "song", id: 3, from: "songs" }, "#/song/3/ parses as song 3");
    assert.equal(await headless!.evaluate<boolean>(`!!document.querySelector("article.sheet")`), true, "#/song/3/ shows sheet");

    const r4 = await headless!.route.go("#/song/999999");
    assert.deepEqual(r4.route, { name: "song", id: 999999, from: "songs" }, "#/song/999999 parses as unknown song id");
    const missingText = await headless!.evaluate<string>(`document.querySelector(".missing")?.textContent ?? ""`);
    assert.match(missingText, /isn't in this library/i, `unknown id fails kindly (got: ${js(missingText)})`);

    const r5 = await headless!.route.go("");
    assert.deepEqual(r5.route, { name: "songs" }, "empty hash parses as songs");
    assert.deepEqual((await headless!.route.current()).route, { name: "songs" }, "route.current matches songs");
    assert.equal(await headless!.evaluate<boolean>(`!!document.querySelector(".song-list")`), true, "empty hash shows song list");
  });

  // Case 10: views (cases 2 and 8 at 360, 768 and 1280, and with prefers-reduced-motion: reduce on and off)
  await check("views", async () => {
    const viewConfigs = [
      { width: 360, height: 780, reducedMotion: false },
      { width: 768, height: 1024, reducedMotion: false },
      { width: 1280, height: 800, reducedMotion: false },
      { width: 360, height: 780, reducedMotion: true },
      { width: 768, height: 1024, reducedMotion: true },
      { width: 1280, height: 800, reducedMotion: true },
    ];
    for (let i = 0; i < viewConfigs.length; i += 1) {
      const view = viewConfigs[i];
      const tag = `${view.width}px reduced=${view.reducedMotion}`;
      await headless!.setViewport(view.width, view.height, view.width <= 768);
      await runLazySheetCheck(headless!, tag, view.reducedMotion);
      await headless!.setAnimations("off");
      await runModelSequences(headless!, {
        steps: 50,
        seed: 20261210 + i,
        label: tag,
        minReloads: 2,
        minReloadsWithDraft: 1,
        minTypes: 2,
      });
    }
    await headless!.setReducedMotion(false);
    await headless!.setViewport(360, 780, true);
    assert.deepEqual(await headless!.errors(), [], "no uncaught page errors");
  });

  // Case 11: headless ports enforce 360 and 390 in check() for every case
  await check("headless ports run every case at 360 and 390", async () => {
    for (const file of ["check-headless-edit.ts", "check-headless-text-size.ts"]) {
      const source = readFileSync(join(root, "scripts", file), "utf8");
      assert.match(
        source,
        /const\s+WIDTHS\s*=\s*\[\s*360\s*,\s*390\s*\]/,
        `${file} defines WIDTHS = [360, 390]`,
      );
      const checkFn = source.match(/async\s+function\s+check\b[\s\S]*?\n\}/);
      assert.ok(checkFn, `${file} defines async function check(...)`);
      assert.match(
        checkFn[0],
        /for\s*\(\s*const\s+width\s+of\s+WIDTHS\s*\)/,
        `${file} check() loops every case across WIDTHS (360 and 390)`,
      );
      assert.match(
        checkFn[0],
        /setViewport\(\s*width\b/,
        `${file} check() calls setViewport(width, ...) for each width`,
      );
    }
  });
} finally {
  if (headless) await headless.close();
  api.close();
}

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
