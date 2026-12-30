import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { LibraryFile, Song } from "../src/types.ts";
import { appPage, returningPhone, settle } from "./app-page.ts";
import { builtSite } from "./build-cache.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * Shipped sample data (data/library.json) no longer names Brian Prewitt or "Brian's name", in the seed file,
 * in the built bundle, and on screen across 360/390/768/1024/1280 px in light (day) and dark (stage) themes.
 * Existing phones holding the old seed keep any edited sample song when the new seed loads, while unedited
 * copies receive the updated seed text.
 */

type StorageModule = typeof import("../src/storage.ts");

const root = fileURLToPath(new URL("..", import.meta.url));
const seedPath = join(root, "scripts", "fixtures", "seed-15.json");
const seedRaw = readFileSync(seedPath, "utf8");
const seed = JSON.parse(seedRaw) as LibraryFile;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const js = (value: unknown) => JSON.stringify(value);

const OLD_EXPORTED_FOR = "Handover package for Brian Prewitt \u2014 Lead Sheets app";
const OLD_SOURCE_NOTE =
  'Track 4 on "Chain Breaker" (2016). Written by Zach Williams, Jonathan Smith & Tony Wood. CCLI Song No. 7055780. Brian\'s name for it \u2014 "Bring It All to the Table" \u2014 is the chorus hook; the published title is "To The Table."';

const SONG_ID = 9;
const VIEWPORTS = [
  { name: "360", width: 360, height: 740, mobile: true },
  { name: "390", width: 390, height: 844, mobile: true },
  { name: "768 (Fold)", width: 768, height: 1024, mobile: true },
  { name: "1024 (Fold)", width: 1024, height: 768, mobile: false },
  { name: "1280", width: 1280, height: 800, mobile: false },
] as const;
const THEMES = [
  { name: "light", key: "day" },
  { name: "dark", key: "stage" },
] as const;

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

class FakeStorage {
  map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

async function loadStorageWithSeed(seedFile: LibraryFile): Promise<StorageModule> {
  const result = await build({
    entryPoints: [join(root, "src", "storage.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
    plugins: [
      {
        name: "seed",
        setup(b) {
          b.onLoad({ filter: /library\.json$/ }, () => ({ contents: JSON.stringify(seedFile), loader: "json" }));
        },
      },
    ],
  });
  const code = Buffer.from(result.outputFiles[0].text).toString("base64");
  return (await import(`data:text/javascript;base64,${code}#${Math.random()}`)) as StorageModule;
}

function listFiles(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[])
    .filter((entry) => statSync(join(dir, entry)).isFile())
    .sort();
}

function assertCleanSeedText(text: string, where: string) {
  assert.doesNotMatch(text, /prewitt/i, `${where} must not mention Prewitt`);
  assert.doesNotMatch(text, /brian's name/i, `${where} must not mention "Brian's name"`);
  assert.doesNotMatch(text, /\bbrian\b/i, `${where} must not mention Brian`);
}

let site: Site | null = null;
const built = await builtSite(root, "check-seed-and-labels");

try {
  // ------------------------------------------------------------------------- Case 1: seed names (file + built bundle)
  await check("seed names", () => {
    assertCleanSeedText(seedRaw, "data/library.json");
    assert.equal(typeof seed.exportedFor, "string", "exportedFor stays a string");
    assert.ok(seed.exportedFor.trim().length > 0, "exportedFor is non-empty");

    const song9 = seed.songs.find((song) => song.id === SONG_ID);
    assert.ok(song9, `song ${SONG_ID} exists in data/library.json`);
    assert.ok(song9.sourceNote.includes("To The Table"), `song ${SONG_ID} sourceNote still names the published title`);
    assertCleanSeedText(song9.sourceNote, `song ${SONG_ID} sourceNote`);

    const files = listFiles(built.dir);
    const bundledLibraryPath = join(built.dir, "data", "library.json");
    const bundledLibrary = readFileSync(bundledLibraryPath, "utf8");
    assertCleanSeedText(bundledLibrary, "built data/library.json");

    const jsBundles = files.filter((file) => file.endsWith(".js"));
    assert.ok(jsBundles.length > 0, "built bundle contains JS assets");
    let sawSongInJs = false;
    for (const rel of jsBundles) {
      const text = readFileSync(join(built.dir, rel), "utf8");
      if (text.includes("To The Table")) sawSongInJs = true;
      assertCleanSeedText(text, `built ${rel}`);
    }
    assert.ok(sawSongInJs, "built JS bundle embeds the seed library");

    // Check every text asset in the built bundle for Prewitt and "Brian's name".
    for (const rel of files.filter((file) => /\.(?:js|json|html|css|webmanifest)$/i.test(file))) {
      let text = readFileSync(join(built.dir, rel), "utf8");
      // The privacy page's contact line names the app's contact person on purpose (Terry, Dec 21);
      // strip only that paragraph, so the rest of privacy.html is still scanned.
      if (rel === "privacy.html") {
        text = text.replace(/<p id="contact">[^<]*<\/p>/g, "");
      }
      assert.doesNotMatch(text, /prewitt/i, `built ${rel} must not mention Prewitt`);
      assert.doesNotMatch(text, /brian's name/i, `built ${rel} must not mention "Brian's name"`);
    }
  });

  // ------------------------------------------------------------------------- Headless browser setup
  site = await openSite(root, "check-seed-and-labels", undefined, process.platform === "win32" ? ["--no-sandbox"] : []);
  await returningPhone(site);
  const s = site;
  const app = await appPage(s);

  const openFreshAt = async (hash: string, localValues: Record<string, string>) => {
    // Visit app origin once to seed localStorage, then navigate cleanly via about:blank so every read starts cold.
    await s.send("Page.navigate", { url: `${s.origin}/` });
    await app.until(`location.origin === ${js(s.origin)}`, "app origin");
    await s.evaluate(`(() => {
      localStorage.clear();
      localStorage.setItem("leadSheetsHoldTip", "1");
      const entries = ${js(localValues)};
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    })()`);
    await s.send("Page.navigate", { url: "about:blank" });
    await app.until(`location.href === "about:blank"`, "blank page");
    await s.send("Page.navigate", { url: `${s.origin}/${hash}` });
    await app.until(
      `location.hash === ${js(hash)} && !!document.querySelector("#sheet-scroll .sheet .sheet-name")`,
      `sheet at ${hash}`,
      15000,
    );
    await settle(150);
  };

  const openSongInfo = async () => {
    const row = `document.querySelector("#sheet-scroll .sheet .song-info-row")`;
    await app.until(`!!${row}`, "Song info row");
    const expanded = await s.evaluate<string | null>(`${row}?.getAttribute("aria-expanded")`);
    if (expanded !== "true") {
      await s.evaluate(`${row}.click()`);
      await app.until(`${row}?.getAttribute("aria-expanded") === "true"`, "Song info expanded");
    }
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };

  const closeSongInfo = async () => {
    const row = `document.querySelector("#sheet-scroll .sheet .song-info-row")`;
    const expanded = await s.evaluate<string | null>(`${row}?.getAttribute("aria-expanded")`);
    if (expanded === "true") {
      await s.evaluate(`${row}.click()`);
      await app.until(`${row}?.getAttribute("aria-expanded") === "false"`, "Song info collapsed");
    }
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };

  // ------------------------------------------------------------------------- Case 2: old seed phone (Node + Chrome)
  await check("old seed phone", async () => {
    const oldSeed = clone(seed);
    oldSeed.exportedFor = OLD_EXPORTED_FOR;
    const oldSeedSong9 = oldSeed.songs.find((song) => song.id === SONG_ID)!;
    oldSeedSong9.sourceNote = OLD_SOURCE_NOTE;

    const oldApp = await loadStorageWithSeed(oldSeed);
    const newApp = await loadStorageWithSeed(seed);
    const setStore = () => {
      const store = new FakeStorage();
      (globalThis as { localStorage?: unknown }).localStorage = store;
      return store;
    };

    // Path A: old phone edited song 9 through replaceOwnSong (ChordPro stored song) + added an own song.
    const editedTitle = "Bring It All to the Table (Sunday)";
    const editedNote = "My rehearsal note for song 9";
    const storeA = setStore();
    oldApp.loadLibrary();
    const { id: _oldId, ...song9Body } = clone(oldSeedSong9);
    assert.ok(
      oldApp.replaceOwnSong(SONG_ID, { ...song9Body, title: editedTitle, sourceNote: editedNote }),
      "old phone saves edited song 9",
    );
    const addedId = oldApp.addOwnSong({ ...song9Body, title: "Porch Light Waltz", sourceNote: "Band rehearsal chart" });
    assert.ok(addedId !== null, "old phone adds a custom song");
    const editedSnapshot = storeA.getItem("leadSheetsLibraryV2")!;

    const upgradedA = newApp.loadLibrary();
    const keptA = upgradedA.songs.find((song) => song.id === SONG_ID);
    assert.equal(keptA?.title, editedTitle, "edited song 9 title survives new seed load");
    assert.equal(keptA?.sourceNote, editedNote, "edited song 9 sourceNote survives new seed load");
    assert.equal(
      upgradedA.songs.find((song) => song.id === addedId)?.title,
      "Porch Light Waltz",
      "user-added song survives new seed load",
    );
    const storedAfterA = JSON.parse(storeA.getItem("leadSheetsLibraryV2")!) as LibraryFile;
    assertCleanSeedText(storedAfterA.exportedFor, "upgraded stored exportedFor");
    const secondLoadA = newApp.loadLibrary().songs.find((song) => song.id === SONG_ID);
    assert.equal(secondLoadA?.title, editedTitle, "edited song 9 title survives a second load");
    assert.equal(secondLoadA?.sourceNote, editedNote, "edited song 9 sourceNote survives a second load");

    // Path B: old phone edited song 9 in legacy JSON form while keeping seedPrints.songs["9"] = fingerprint(oldSeedSong9).
    const storeB = setStore();
    oldApp.loadLibrary();
    const legacyStored = JSON.parse(storeB.getItem("leadSheetsLibraryV2")!) as {
      songs: Array<Record<string, unknown>>;
      seedPrints: { songs: Record<string, string> };
    };
    const legacy9 = legacyStored.songs.find((song) => song.id === SONG_ID)!;
    legacy9.title = "My Legacy Table Edit";
    legacy9.sourceNote = "Kept from an older build";
    assert.ok(legacyStored.seedPrints.songs[String(SONG_ID)], "old phone holds the old seed print for song 9");
    storeB.setItem("leadSheetsLibraryV2", JSON.stringify(legacyStored));

    const upgradedB = newApp.loadLibrary();
    const keptB = upgradedB.songs.find((song) => song.id === SONG_ID);
    assert.equal(keptB?.title, "My Legacy Table Edit", "legacy-edited song 9 title survives new seed load");
    assert.equal(keptB?.sourceNote, "Kept from an older build", "legacy-edited song 9 sourceNote survives new seed load");
    const secondLoadB = newApp.loadLibrary().songs.find((song) => song.id === SONG_ID);
    assert.equal(secondLoadB?.sourceNote, "Kept from an older build", "legacy-edited song 9 survives a second load");

    // Path C: old phone never edited song 9 — new seed replaces it with the cleaned note.
    const storeC = setStore();
    oldApp.loadLibrary();
    const uneditedSnapshot = storeC.getItem("leadSheetsLibraryV2")!;
    assert.match(uneditedSnapshot, /Brian's name/, "unedited old-seed snapshot starts with old sourceNote");
    assert.match(uneditedSnapshot, /Prewitt/, "unedited old-seed snapshot starts with old exportedFor");

    const upgradedC = newApp.loadLibrary();
    const refreshedC = upgradedC.songs.find((song) => song.id === SONG_ID);
    const shippedSong9 = seed.songs.find((song) => song.id === SONG_ID)!;
    assert.equal(refreshedC?.sourceNote, shippedSong9.sourceNote, "unedited old phone receives updated seed sourceNote");
    assertCleanSeedText(refreshedC?.sourceNote ?? "", "unedited old phone upgraded song 9 sourceNote");
    const storedAfterC = JSON.parse(storeC.getItem("leadSheetsLibraryV2")!) as LibraryFile;
    assertCleanSeedText(storedAfterC.exportedFor, "unedited old phone upgraded exportedFor");

    // Verify both phones in the real built app in headless Chrome.
    await openFreshAt(`#/song/${SONG_ID}`, { leadSheetsLibraryV2: editedSnapshot, leadSheetsTheme: "stage" });
    assert.equal(
      (await s.evaluate<string>(`document.querySelector("#sheet-scroll .sheet .sheet-name")?.textContent?.trim() ?? ""`)),
      editedTitle,
      "Chrome old edited phone keeps edited title on screen",
    );
    await openSongInfo();
    assert.equal(
      await s.evaluate<string>(`document.querySelector("#sheet-scroll .sheet .song-info-panel .source")?.textContent?.trim() ?? ""`),
      editedNote,
      "Chrome old edited phone keeps edited sourceNote in Song info",
    );
    assert.deepEqual(await app.errors(), [], "Chrome old edited phone loads with zero errors");

    // Reload once more in Chrome to confirm persistence after the first upgrade write.
    await s.send("Page.reload", { ignoreCache: true });
    await app.until(`!!document.querySelector("#sheet-scroll .sheet .sheet-name")`, "reloaded edited sheet", 15000);
    assert.equal(
      await s.evaluate<string>(`document.querySelector("#sheet-scroll .sheet .sheet-name")?.textContent?.trim() ?? ""`),
      editedTitle,
      "Chrome old edited phone keeps edited title after reload",
    );
    await openSongInfo();
    assert.equal(
      await s.evaluate<string>(`document.querySelector("#sheet-scroll .sheet .song-info-panel .source")?.textContent?.trim() ?? ""`),
      editedNote,
      "Chrome old edited phone keeps edited sourceNote after reload",
    );

    // Chrome unedited old-seed phone upgrades smoothly to the cleaned sourceNote.
    await openFreshAt(`#/song/${SONG_ID}`, { leadSheetsLibraryV2: uneditedSnapshot, leadSheetsTheme: "stage" });
    await openSongInfo();
    const upgradedVisibleNote = await s.evaluate<string>(
      `document.querySelector("#sheet-scroll .sheet .song-info-panel .source")?.textContent?.trim() ?? ""`,
    );
    assert.equal(upgradedVisibleNote, shippedSong9.sourceNote, "Chrome unedited old phone shows the updated sourceNote");
    assertCleanSeedText(upgradedVisibleNote, "Chrome unedited old phone visible sourceNote");
    const chromeExportedFor = await s.evaluate<string>(
      `JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}").exportedFor ?? ""`,
    );
    assertCleanSeedText(chromeExportedFor, "Chrome unedited old phone stored exportedFor");
    assert.deepEqual(await app.errors(), [], "Chrome unedited old phone loads with zero errors");
  });

  // ------------------------------------------------------------------------- Case 3: all screens light and dark
  await check("screens light and dark", async () => {
    const bodyBgByTheme: Record<string, string> = {};

    for (const theme of THEMES) {
      await openFreshAt(`#/song/${SONG_ID}`, { leadSheetsTheme: theme.key });
      const activeTheme = await s.evaluate<string>(`document.documentElement.dataset.theme ?? ""`);
      assert.equal(activeTheme, theme.key, `theme ${theme.name} sets data-theme=${theme.key}`);
      bodyBgByTheme[theme.key] = await s.evaluate<string>(`getComputedStyle(document.body).backgroundColor`);

      for (const vp of VIEWPORTS) {
        await s.send("Emulation.setDeviceMetricsOverride", {
          width: vp.width,
          height: vp.height,
          deviceScaleFactor: vp.mobile ? 2 : 1,
          mobile: vp.mobile,
        });
        await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);

        // Closed state: no horizontal overflow.
        await closeSongInfo();
        const closedFit = await s.evaluate<{ scrollWidth: number; clientWidth: number }>(
          `({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })`,
        );
        assert.ok(
          closedFit.scrollWidth <= closedFit.clientWidth,
          `${theme.name} ${vp.name} closed fits horizontally (scrollWidth=${closedFit.scrollWidth}, clientWidth=${closedFit.clientWidth})`,
        );

        // Open Song info: sourceNote visible, clean, fits within viewport, no horizontal overflow.
        await openSongInfo();
        const openState = await s.evaluate<{
          title: string;
          source: string;
          scrollWidth: number;
          clientWidth: number;
          rect: { left: number; right: number; width: number; height: number } | null;
        }>(`(() => {
          const title = document.querySelector("#sheet-scroll .sheet .sheet-name")?.textContent?.trim() ?? "";
          const el = document.querySelector("#sheet-scroll .sheet .song-info-panel .source");
          const box = el ? el.getBoundingClientRect() : null;
          return {
            title,
            source: el?.textContent?.trim() ?? "",
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            rect: box ? { left: box.left, right: box.right, width: box.width, height: box.height } : null,
          };
        })()`);

        const label = `${theme.name} ${vp.name}`;
        assert.equal(openState.title, "To The Table", `${label} shows song 9 title`);
        assert.ok(openState.source.includes("To The Table"), `${label} sourceNote mentions published title`);
        assertCleanSeedText(openState.source, `${label} visible sourceNote`);
        assert.ok(openState.rect && openState.rect.width > 0 && openState.rect.height > 0, `${label} sourceNote is laid out`);
        assert.ok(
          openState.rect.left >= 0 && openState.rect.right <= openState.clientWidth + 1,
          `${label} sourceNote stays within viewport (left=${openState.rect.left}, right=${openState.rect.right}, width=${openState.clientWidth})`,
        );
        assert.ok(
          openState.scrollWidth <= openState.clientWidth,
          `${label} open fits horizontally (scrollWidth=${openState.scrollWidth}, clientWidth=${openState.clientWidth})`,
        );
        assert.deepEqual(await app.errors(), [], `${label} has zero page errors`);
      }
    }

    assert.notEqual(
      bodyBgByTheme.day,
      bodyBgByTheme.stage,
      `light (day=${bodyBgByTheme.day}) and dark (stage=${bodyBgByTheme.stage}) themes apply distinct backgrounds`,
    );
  });
} finally {
  if (site) await site.close();
  await built.release();
}

if (failed > 0) {
  console.error(`check:seed-and-labels: ${failed} failed`);
  process.exit(1);
}
console.log("check:seed-and-labels: all checks passed");
