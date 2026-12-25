import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { SongContent } from "../src/band-library-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { contrastRatio, parseColor, type Rgb, type Rgba } from "./contrast.ts";

/**
 * Bands list creator star, counts, legend, legacy cache tolerance, 5-theme contrast, a11y spoken text, and 344 px wrap.
 *
 * S1 two bands, one created: one star on the right row in tab list and sheet list.
 * S2 legend exact words present with created band, absent with none (including empty list keeping empty copy).
 * S3 second line for 1/many members and 0/1/many setlists, with no "Admin · " prefix.
 * S4 setlist count updates after assign/unassign on the 10 s refresh.
 * S5 non-creator admin gets no star, no legend, no "Admin · " prefix.
 * S6 mocked /api/bands missing created/setlists: rows render, no star, no legend, no "undefined".
 * S7 star contrast >= 3:1 in all 5 themes (scripts/contrast.ts) + spoken text "a band you created".
 * S8 40-letter band name at 344 px: wraps cleanly, star stays on row, row >= 44 px tall, no horizontal overflow.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const THEMES = ["stage", "day", "cb-rg", "cb-by", "contrast"] as const;
const LEGEND_TEXT = "★ A band you created";
const SPOKEN_TEXT = "a band you created";
const EMPTY_TEXT = "No bands yet. Make one, or scan a bandmate's code.";

const seed = JSON.parse(readFileSync(new URL("../data/library.json", import.meta.url), "utf8")) as { songs: (SongContent & { id: number })[] };
const content = ({ id: _id, ...song }: SongContent & { id: number }): SongContent => song;

const over = (top: Rgba, under: Rgba): Rgba => [
  top[0] * top[3] + under[0] * (1 - top[3]),
  top[1] * top[3] + under[1] * (1 - top[3]),
  top[2] * top[3] + under[2] * (1 - top[3]),
  1,
];
const asRgb = (c: Rgba): Rgb => [c[0], c[1], c[2]];

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

let apiBase = "";
const site = await openSite(root, "check-bands-list-star", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  await site.send("Accessibility.enable");

  const openTab = async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await settle(80);
    await site.evaluate(`location.hash = "#/bands"`);
    await app.until(`!!document.querySelector(".bands-tab .song-list, .bands-tab .bands-tab-note")`, "the Bands tab", 15000);
    await app.until(`!document.querySelector(".bands-tab")?.textContent?.includes("Loading")`, "the Bands tab to finish loading", 15000);
  };
  const openSheet = async () => {
    await app.openBands();
    await app.until(`!document.querySelector(".bands-sheet")?.textContent?.includes("Loading")`, "the Bands sheet to finish loading", 15000);
  };
  const closeSheet = async () => {
    await site.evaluate(`document.querySelector(".bands-sheet .account-close")?.click()`);
    await app.until(`!document.querySelector(".bands-sheet")`, "the Bands sheet to close");
  };

  type RowInfo = { title: string; count: string; stars: number; starLabels: string[]; full: string };
  const readTabRows = () =>
    site.evaluate<RowInfo[]>(`[...document.querySelectorAll(".bands-tab .song-row")].map((row) => ({
      title: row.querySelector(".song-title")?.textContent?.trim() ?? "",
      count: row.querySelector(".song-artist")?.textContent?.trim() ?? "",
      stars: row.querySelectorAll(".creator-star").length,
      starLabels: [...row.querySelectorAll(".creator-star")].map((el) => el.getAttribute("aria-label") ?? ""),
      full: row.textContent?.trim() ?? "",
    }))`);
  const readSheetRows = () =>
    site.evaluate<RowInfo[]>(`[...document.querySelectorAll(".bands-sheet .bands-list li")].map((li) => {
      const span = li.querySelector(":scope > span:first-child");
      const small = span?.querySelector("small");
      const nameEl = span?.querySelector(".bands-list-name") ?? span;
      return {
        title: (nameEl?.textContent ?? "").replace(small?.textContent ?? "", "").trim(),
        count: small?.textContent?.trim() ?? "",
        stars: li.querySelectorAll(".creator-star").length,
        starLabels: [...li.querySelectorAll(".creator-star")].map((el) => el.getAttribute("aria-label") ?? ""),
        full: span?.textContent?.trim() ?? "",
      };
    })`);
  const legendOf = (scope: string) =>
    site.evaluate<string[]>(`[...document.querySelectorAll(${js(`${scope} .bands-legend`)})].map((el) => el.textContent?.trim() ?? "")`);

  const starContrast = (scope: string) =>
    site.evaluate<{ fg: string; layers: string[]; bgImage: string } | null>(`(() => {
      const star = document.querySelector(${js(`${scope} .creator-star`)});
      if (!star) return null;
      const fg = getComputedStyle(star).color;
      const layers = [];
      let bgImage = "none";
      for (let el = star; el; el = el.parentElement) {
        const s = getComputedStyle(el);
        const bg = s.backgroundColor;
        if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") layers.push(bg);
        if (bgImage === "none" && s.backgroundImage && s.backgroundImage !== "none") bgImage = s.backgroundImage;
      }
      return { fg, layers, bgImage };
    })()`);

  const composite = (layers: string[]): Rgba => {
    const parsed = layers.map((c) => parseColor(c)).filter((c): c is Rgba => c !== null);
    let base: Rgba = [255, 255, 255, 1];
    for (let i = parsed.length - 1; i >= 0; i--) base = over(parsed[i], base);
    return base;
  };

  // Sign up Sam in the browser.
  await site.send("Page.navigate", { url: `${origin}/#/bands` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in screen", 15000);
  await app.signUp("Sam Star");
  const samId = await site.evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((d) => d.account.userId)`);
  const inPage = (path: string, body?: object) =>
    site.evaluate<{ status: number; body: Record<string, any> }>(
      `fetch(${js(path)}, ${body ? `{ method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }` : "{}"}).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );

  // Set up Terry (another player who owns a band)
  const terry = await passwordPlayer(base, origin, "Terry Owner", "terryowner");
  const codeIn = (link: string) => link.slice(`${origin}/c/`.length);

  await check("S2 (empty): no bands keeps empty copy and shows no legend", async () => {
    await openTab();
    assert.equal(await app.text(".bands-tab-note"), EMPTY_TEXT, "empty Bands tab wording");
    assert.deepEqual(await legendOf(".bands-tab"), [], "no legend when there are no bands");
    await openSheet();
    assert.equal(await app.text(".bands-sheet .account-note"), EMPTY_TEXT, "empty Bands sheet wording");
    assert.deepEqual(await legendOf(".bands-sheet"), [], "no legend in empty sheet");
    await closeSheet();
  });

  // Terry creates "Blue Notes", invites Sam, makes Sam admin (so Sam is a non-creator admin!).
  const blueNotes = (await terry.call("/api/bands/create", { name: "Blue Notes" })).body.bandId as string;
  const blueLink = (await terry.call("/api/codes", { kind: "band", bandId: blueNotes })).body.link as string;
  assert.equal((await inPage("/api/bands/join", { code: codeIn(blueLink) })).status, 200, "Sam joins Blue Notes");
  assert.equal((await terry.call("/api/bands/make-admin", { bandId: blueNotes, userId: samId })).status, 200, "Terry makes Sam admin");

  await check("S5: non-creator admin gets no star, no legend, and no Admin prefix", async () => {
    await openTab();
    const tabRows = await readTabRows();
    assert.equal(tabRows.length, 1, "one band on tab");
    assert.equal(tabRows[0].stars, 0, "no star for non-creator admin on tab");
    assert.ok(!tabRows[0].full.includes("★"), "no star glyph on tab");
    assert.ok(!tabRows[0].count.includes("Admin · "), "no Admin prefix on tab");
    assert.deepEqual(await legendOf(".bands-tab"), [], "no legend when Sam created no band");

    await openSheet();
    const sheetRows = await readSheetRows();
    assert.equal(sheetRows.length, 1, "one band on sheet");
    assert.equal(sheetRows[0].stars, 0, "no star for non-creator admin on sheet");
    assert.ok(!sheetRows[0].full.includes("★"), "no star glyph on sheet");
    assert.ok(!sheetRows[0].count.includes("Admin · "), "no Admin prefix on sheet");
    assert.deepEqual(await legendOf(".bands-sheet"), [], "no legend in sheet when Sam created no band");
    await closeSheet();
  });

  // Sam creates "Sam Solo" (1 member, 0 setlists).
  const soloRes = await inPage("/api/bands/create", { name: "Sam Solo" });
  assert.equal(soloRes.status, 200, "Sam creates Sam Solo");
  const soloId = soloRes.body.bandId as string;

  await check("S1: two bands, one created: one star on the right row in tab list and sheet list", async () => {
    await openTab();
    const tabRows = await readTabRows();
    const tabByName = new Map(tabRows.map((r) => [r.title.replace(/\s*★\s*$/, "").trim(), r]));
    assert.equal(tabRows.length, 2, `two bands on tab (${js(tabRows)})`);
    assert.equal(tabByName.get("Sam Solo")?.stars, 1, "star on Sam Solo in tab");
    assert.equal(tabByName.get("Blue Notes")?.stars, 0, "no star on Blue Notes in tab");

    await openSheet();
    const sheetRows = await readSheetRows();
    const sheetByName = new Map(sheetRows.map((r) => [r.title.replace(/\s*★\s*$/, "").trim(), r]));
    assert.equal(sheetRows.length, 2, `two bands on sheet (${js(sheetRows)})`);
    assert.equal(sheetByName.get("Sam Solo")?.stars, 1, "star on Sam Solo in sheet");
    assert.equal(sheetByName.get("Blue Notes")?.stars, 0, "no star on Blue Notes in sheet");
    await closeSheet();
  });

  await check("S1b: tab .song-title keeps exact band name without the creator star glyph", async () => {
    await openTab();
    const titles = await site.evaluate<string[]>(`[...document.querySelectorAll(".bands-tab .song-title")].map((el) => el.textContent?.trim() ?? "")`);
    assert.ok(titles.includes("Sam Solo"), `expected .bands-tab .song-title to contain exact "Sam Solo" (got ${js(titles)})`);
    assert.ok(titles.includes("Blue Notes"), `expected .bands-tab .song-title to contain exact "Blue Notes" (got ${js(titles)})`);
    assert.ok(titles.every((t) => !t.includes("★")), `expected no star glyph inside .song-title (got ${js(titles)})`);
  });

  await check("S2 (with created): legend exact words present in tab and sheet", async () => {
    await openTab();
    assert.deepEqual(await legendOf(".bands-tab"), [LEGEND_TEXT], "legend exact words in tab");
    await openSheet();
    assert.deepEqual(await legendOf(".bands-sheet"), [LEGEND_TEXT], "legend exact words in sheet");
    await closeSheet();
  });

  // Share 1 song and 1 setlist into Sam Solo (1 member, 1 setlist) and 2 setlists into Blue Notes (2 members, 2 setlists).
  const soloSong = (await inPage("/api/bands/library/share-song", { bandId: soloId, song: content(seed.songs[0]), choice: "public", localId: null })).body.songId as string;
  assert.ok(soloSong, "shared song into Sam Solo");
  const blueSong = (await terry.call("/api/bands/library/share-song", { bandId: blueNotes, song: content(seed.songs[0]), choice: "public", localId: null })).body.songId as string;
  assert.ok(blueSong, "shared song into Blue Notes");
  const blueSet1 = (await terry.call("/api/bands/library/share-setlist", { bandId: blueNotes, name: "Set One", songIds: [blueSong], tags: [], localId: null, choice: "public" })).body.setlistId as string;
  const blueSet2 = (await terry.call("/api/bands/library/share-setlist", { bandId: blueNotes, name: "Set Two", songIds: [blueSong], tags: [], localId: null, choice: "public" })).body.setlistId as string;
  assert.ok(blueSet1 && blueSet2, "shared two setlists into Blue Notes");

  await check("S3: second line for 1/many members and 0/1/many setlists, no Admin prefix", async () => {
    await openTab();
    const rows0 = await readTabRows();
    const map0 = new Map(rows0.map((r) => [r.title.replace(/\s*★\s*$/, "").trim(), r.count]));
    assert.equal(map0.get("Sam Solo"), "1 member · 0 setlists", "1 member · 0 setlists");
    assert.equal(map0.get("Blue Notes"), "2 members · 2 setlists", "2 members · 2 setlists");
    assert.ok(rows0.every((r) => !r.count.includes("Admin · ")), "no Admin prefix on tab");

    // Now share 1 setlist into Sam Solo -> 1 member · 1 setlist
    const soloSet1 = (await inPage("/api/bands/library/share-setlist", { bandId: soloId, name: "Solo Set", songIds: [soloSong], tags: [], localId: null, choice: "public" })).body.setlistId as string;
    assert.ok(soloSet1, "shared one setlist into Sam Solo");

    await openTab();
    const rows1 = await readTabRows();
    const map1 = new Map(rows1.map((r) => [r.title.replace(/\s*★\s*$/, "").trim(), r.count]));
    assert.equal(map1.get("Sam Solo"), "1 member · 1 setlist", "1 member · 1 setlist on tab");

    await openSheet();
    const srows = await readSheetRows();
    const smap = new Map(srows.map((r) => [r.title.replace(/\s*★\s*$/, "").trim(), r.count]));
    assert.equal(smap.get("Sam Solo"), "1 member · 1 setlist", "1 member · 1 setlist on sheet");
    assert.equal(smap.get("Blue Notes"), "2 members · 2 setlists", "2 members · 2 setlists on sheet");
    assert.ok(srows.every((r) => !r.count.includes("Admin · ")), "no Admin prefix on sheet");
    await closeSheet();

    // Remove the setlist from Sam Solo so S4 starts cleanly at 0 setlists.
    assert.equal((await inPage("/api/bands/library/unshare-setlist", { bandId: soloId, setlistId: soloSet1 })).status, 200, "unshare Solo Set");
    // Re-share song since unshareSetlist removes unused songs owned by the sharer.
    const resong = (await inPage("/api/bands/library/share-song", { bandId: soloId, song: content(seed.songs[0]), choice: "public", localId: null })).body.songId as string;
    assert.ok(resong, "re-shared song for S4");
  });

  await check("S4: setlist count updates after assign/unassign on 10 s refresh", async () => {
    await openTab();
    await app.until(
      `[...document.querySelectorAll(".bands-tab .song-row")].some((r) => r.querySelector(".song-title")?.textContent?.startsWith("Sam Solo") && r.querySelector(".song-artist")?.textContent?.trim() === "1 member · 0 setlists")`,
      "Sam Solo at 0 setlists before assign",
    );
    const lib = await inPage("/api/bands/library", { bandId: soloId });
    const songId = lib.body.songs[0].songId as string;
    const assigned = (await inPage("/api/bands/library/share-setlist", { bandId: soloId, name: "Live Refresh Set", songIds: [songId], tags: [], localId: null, choice: "public" })).body.setlistId as string;
    assert.ok(assigned, "assigned setlist");
    await app.until(
      `[...document.querySelectorAll(".bands-tab .song-row")].some((r) => r.querySelector(".song-title")?.textContent?.startsWith("Sam Solo") && r.querySelector(".song-artist")?.textContent?.trim() === "1 member · 1 setlist")`,
      "Sam Solo updated to 1 setlist on 10 s refresh",
      15000,
    );
    assert.equal((await inPage("/api/bands/library/unshare-setlist", { bandId: soloId, setlistId: assigned })).status, 200, "unassigned setlist");
    await app.until(
      `[...document.querySelectorAll(".bands-tab .song-row")].some((r) => r.querySelector(".song-title")?.textContent?.startsWith("Sam Solo") && r.querySelector(".song-artist")?.textContent?.trim() === "1 member · 0 setlists")`,
      "Sam Solo updated back to 0 setlists on 10 s refresh",
      15000,
    );
  });

  await check("S7: star contrast >= 3:1 in all 5 themes (scripts/contrast.ts) and spoken text", async () => {
    await openTab();
    const tabRows = await readTabRows();
    const soloRow = tabRows.find((r) => r.title.startsWith("Sam Solo"));
    assert.deepEqual(soloRow?.starLabels, [SPOKEN_TEXT], "tab star aria-label spoken text");

    const ax = (await site.send("Accessibility.getFullAXTree")) as { nodes: { name?: { value?: string }; role?: { value?: string } }[] };
    assert.ok(
      ax.nodes.some((n) => n.name?.value === SPOKEN_TEXT),
      `accessibility tree contains spoken text "${SPOKEN_TEXT}"`,
    );

    const ratios: string[] = [];
    for (const theme of THEMES) {
      await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
      await settle(100);
      const tab = await starContrast(".bands-tab");
      assert.ok(tab, `star present in tab for ${theme}`);
      const tabFg = parseColor(tab.fg);
      assert.ok(tabFg, `parsed tab star color ${tab.fg} for ${theme}`);
      const tabRatio = contrastRatio(asRgb(tabFg), asRgb(composite(tab.layers)));
      assert.ok(tabRatio >= 3, `tab star contrast in ${theme} is ${tabRatio.toFixed(2)} (< 3:1)`);

      await openSheet();
      const sheet = await starContrast(".bands-sheet");
      assert.ok(sheet, `star present in sheet for ${theme}`);
      const sheetFg = parseColor(sheet.fg);
      assert.ok(sheetFg, `parsed sheet star color ${sheet.fg} for ${theme}`);
      const sheetRatio = contrastRatio(asRgb(sheetFg), asRgb(composite(sheet.layers)));
      assert.ok(sheetRatio >= 3, `sheet star contrast in ${theme} is ${sheetRatio.toFixed(2)} (< 3:1)`);
      const sheetStar = (await readSheetRows()).find((r) => r.title.startsWith("Sam Solo"));
      assert.deepEqual(sheetStar?.starLabels, [SPOKEN_TEXT], `sheet star aria-label in ${theme}`);
      await closeSheet();
      ratios.push(`${theme}: tab ${tabRatio.toFixed(2)}:1 / sheet ${sheetRatio.toFixed(2)}:1`);
    }
    await site.evaluate(`document.documentElement.dataset.theme = "stage"`);
    console.log(`     contrast: ${ratios.join("; ")}`);
  });

  await check("S6: mocked /api/bands missing created/setlists renders cleanly with no star, legend, or undefined", async () => {
    await site.evaluate(`(() => {
      window.__realFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith("/api/bands") && (!init?.method || init.method.toUpperCase() === "GET")) {
          return Promise.resolve(new Response(JSON.stringify({
            bands: [
              { bandId: "legacy_1", name: "Old Cache Admin", role: "admin", members: 3 },
              { bandId: "legacy_2", name: "Old Cache Member", role: "member", members: 1 },
            ],
          }), { status: 200, headers: { "content-type": "application/json" } }));
        }
        return window.__realFetch(input, init);
      };
    })()`);
    try {
      await openTab();
      const tabRows = await readTabRows();
      assert.equal(tabRows.length, 2, "two mocked rows on tab");
      assert.deepEqual(tabRows.map((r) => r.count), ["3 members", "1 member"], "tab omits missing setlists and Admin prefix");
      assert.ok(tabRows.every((r) => r.stars === 0 && !r.full.includes("undefined") && !r.full.includes("★")), "no star, no undefined on tab");
      assert.deepEqual(await legendOf(".bands-tab"), [], "no legend on tab when created is missing");

      await openSheet();
      const sheetRows = await readSheetRows();
      assert.equal(sheetRows.length, 2, "two mocked rows on sheet");
      assert.deepEqual(sheetRows.map((r) => r.count), ["3 members", "1 member"], "sheet omits missing setlists and Admin prefix");
      assert.ok(sheetRows.every((r) => r.stars === 0 && !r.full.includes("undefined") && !r.full.includes("★")), "no star, no undefined on sheet");
      assert.deepEqual(await legendOf(".bands-sheet"), [], "no legend on sheet when created is missing");
      await closeSheet();
    } finally {
      await site.evaluate(`if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch; }`);
    }
  });

  await check("S8: 40-letter band name at 344 px wraps cleanly, star stays on row, row >= 44 px tall", async () => {
    const longName = "A".repeat(40);
    assert.equal((await inPage("/api/bands/create", { name: longName })).status, 200, "created 40-letter band");
    await site.send("Emulation.setDeviceMetricsOverride", { width: 344, height: 844, deviceScaleFactor: 2, mobile: true });
    try {
      await openTab();
      const tabMeasure = await site.evaluate<{ overflow: number; row: DOMRect; star: DOMRect; title: DOMRect }>(`(() => {
        const row = [...document.querySelectorAll(".bands-tab .song-row")].find((r) => r.textContent?.includes(${js(longName)}));
        const star = row.querySelector(".creator-star");
        const title = row.querySelector(".song-title");
        const b = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
        return { overflow: document.documentElement.scrollWidth - innerWidth, row: b(row), star: b(star), title: b(title) };
      })()`);
      assert.ok(tabMeasure.overflow <= 0.5, `tab horizontal overflow ${tabMeasure.overflow}px at 344px`);
      assert.ok(tabMeasure.row.height >= 44, `tab row height ${tabMeasure.row.height}px < 44px`);
      assert.ok(tabMeasure.star.left >= tabMeasure.row.left - 0.5 && tabMeasure.star.right <= tabMeasure.row.right + 0.5, `tab star outside row (${js(tabMeasure)})`);
      assert.ok(tabMeasure.star.top >= tabMeasure.row.top - 0.5 && tabMeasure.star.bottom <= tabMeasure.row.bottom + 0.5, `tab star vertically outside row (${js(tabMeasure)})`);
      assert.ok(tabMeasure.title.right <= tabMeasure.row.right + 0.5, `tab title overflows row (${js(tabMeasure)})`);

      await openSheet();
      const sheetMeasure = await site.evaluate<{ overflow: number; row: DOMRect; star: DOMRect; title: DOMRect }>(`(() => {
        const row = [...document.querySelectorAll(".bands-sheet .bands-list li")].find((r) => r.textContent?.includes(${js(longName)}));
        const star = row.querySelector(".creator-star");
        const title = row.querySelector(".bands-list-name");
        const b = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
        return { overflow: document.documentElement.scrollWidth - innerWidth, row: b(row), star: b(star), title: b(title) };
      })()`);
      assert.ok(sheetMeasure.overflow <= 0.5, `sheet horizontal overflow ${sheetMeasure.overflow}px at 344px`);
      assert.ok(sheetMeasure.row.height >= 44, `sheet row height ${sheetMeasure.row.height}px < 44px`);
      assert.ok(sheetMeasure.star.left >= sheetMeasure.row.left - 0.5 && sheetMeasure.star.right <= sheetMeasure.row.right + 0.5, `sheet star outside row (${js(sheetMeasure)})`);
      assert.ok(sheetMeasure.star.top >= sheetMeasure.row.top - 0.5 && sheetMeasure.star.bottom <= sheetMeasure.row.bottom + 0.5, `sheet star vertically outside row (${js(sheetMeasure)})`);
      assert.ok(sheetMeasure.title.right <= sheetMeasure.row.right + 0.5, `sheet title overflows row (${js(sheetMeasure)})`);
      await closeSheet();
    } finally {
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    }
  });
} finally {
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("check:bands-list-star passed");
