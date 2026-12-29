import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { ChordProStoredSong } from "../src/storage.ts";
import type { Song } from "../src/types.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * A band song kept in a player's own setlist (setlist-band-refs): the Setlists list, the setlist builder and Live show
 * it by title from the band songs this phone holds; a ref the phone does not hold, or any band ref signed out, reads
 * "Missing from this library". Seeds held band songs the way the app does: a real Worker, a band the player joined,
 * and the Setlists page's own sync (holdBandSongs). `SHOTS_DIR` saves a screenshot per width and look.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const NEW_SHAPE = { "x-song-shape": "chordpro" } as const;
const js = (value: unknown) => JSON.stringify(value);
const MISSING = "Missing from this library";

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

const CASE_NAMES = [
  "list shows the band song",
  "tapping a band row opens the band song",
  "builder shows the band song",
  "a sync keeps the band song on screen",
  "the Add songs picker lists own songs only",
  "Live opens the band song",
  "Live band song has no Edit or Delete",
  "not held reads Missing",
  "an own-only setlist is unchanged",
  "screens: 360 to 1280 px, light and dark",
  "clearing the band updates the list",
  "signed out reads Missing",
  "no page errors",
] as const;

type StorageMod = { songToStored: (song: Omit<Song, "ref">) => ChordProStoredSong };
const storageBundle = await build({ entryPoints: [join(root, "src", "storage.ts")], bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
const storageMod = (await import(`data:text/javascript;base64,${Buffer.from(storageBundle.outputFiles[0].text).toString("base64")}`)) as StorageMod;

const makeSong = (id: number, overrides: Partial<Omit<Song, "ref">>): Omit<Song, "ref"> => ({
  id,
  title: "",
  artist: "",
  keyLabel: "A major",
  keyRoot: "A",
  keyMode: "major",
  keyNote: "",
  tempo: 96,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [{ heading: "Verse 1", lines: [{ chords: "A       D", lyrics: `Line for ${String(overrides.title)} by the water` }] }],
  ...overrides,
});

const stateDir = mkdtempSync(join(tmpdir(), "check-setlist-band-refs-state-"));
let apiBase = "";
let site: Awaited<ReturnType<typeof openSite>> | null = null;
let api: Awaited<ReturnType<typeof startApi>> | null = null;

try {
  site = await openSite(root, "check-setlist-band-refs", () => apiBase);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER }, stateDir);
  apiBase = api.base;
} catch (error) {
  for (const name of CASE_NAMES) {
    failed += 1;
    console.log(`FAIL ${name}: app or Worker did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  }
  await site?.close();
  await api?.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
  process.exit(1);
}

try {
  const s = site;
  const origin = s.origin.replace("127.0.0.1", "localhost");
  const app = await appPage(s);
  const size = async (width: number, height = 800) => {
    await s.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 600 });
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  await size(360);

  // Terry shares one song in each of two bands; Sam joins both on this phone.
  const terry = await passwordPlayer(api.base, origin, "Terry Bass", "terrybass");
  const share = async (bandId: string, song: Omit<Song, "ref">) => {
    const res = await terry.call("/api/bands/library/share-song", { bandId, song: { chordpro: storageMod.songToStored(song).chordpro }, choice: "public", localId: null }, NEW_SHAPE);
    assert.equal(res.status, 200, `share ${song.title} (${js(res.body)})`);
    return res.body.songId as string;
  };
  const tides = (await terry.call("/api/bands/create", { name: "The Low Tides" })).body.bandId as string;
  const owls = (await terry.call("/api/bands/create", { name: "Night Owls" })).body.bandId as string;
  const harborId = await share(tides, makeSong(0, { title: "Harbor Fog", artist: "Terry Bass", keyRoot: "A", keyMode: "major", keyLabel: "A major", tempo: 96, officialRuntimeSec: 200 }));
  const owlId = await share(owls, makeSong(0, { title: "Owl Song", artist: "Terry Bass", keyRoot: "E", keyMode: "minor", keyLabel: "E minor", tempo: 70, officialRuntimeSec: 150 }));
  const harborRef = `${tides}/${harborId}`;
  const owlRef = `${owls}/${owlId}`;

  await s.send("Page.navigate", { url: `${origin}/#/songs` });
  // Re-pin (signin-wall-on): a new phone is on the sign-in wall, so Sam signs up first and then writes the own songs and setlists.
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  await app.library();

  // Two own songs and four own setlists, written as the phone stores them: own songs in `songIds`, every entry in `refs`.
  const ids = await s.evaluate<{ song: number; set: number }>(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    return { song: Math.max(900, lib.lastSongId || 0, ...(lib.songs || []).map((x) => x.id)) + 1, set: Math.max(900, ...(lib.setlists || []).map((x) => x.id)) + 1 };
  })()`);
  const [cedar, silver] = [ids.song, ids.song + 1];
  const own = [
    makeSong(cedar, { title: "Cedar Creek", artist: "Maple Trio", keyRoot: "A", keyMode: "major", keyLabel: "A major", tempo: 96, officialRuntimeSec: 195 }),
    makeSong(silver, { title: "Silver Lantern", artist: "Harbor Folk", keyRoot: "G", keyMode: "major", keyLabel: "G major", tempo: 112, officialRuntimeSec: 180 }),
  ];
  const SETS = {
    bandMix: { id: ids.set, name: "Band Mix", refs: [`local/${cedar}`, harborRef, `local/${silver}`] },
    oddRefs: { id: ids.set + 1, name: "Odd Refs", refs: [`local/${cedar}`, `${tides}/not-a-song`, "no-such-band/some-song"] },
    owlSet: { id: ids.set + 2, name: "Owl Set", refs: [`local/${silver}`, owlRef] },
    ownOnly: { id: ids.set + 3, name: "Own Only", refs: [`local/${cedar}`, `local/${silver}`] },
  };
  const stored = Object.values(SETS).map(({ id, name, refs }) => {
    const songIds = refs.filter((ref) => ref.startsWith("local/")).map((ref) => Number(ref.slice(6)));
    return { id, name, songIds, ...(songIds.length < refs.length ? { refs } : {}) };
  });
  await s.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    lib.songs = [...(lib.songs || []), ...${js(own.map((song) => storageMod.songToStored(song)))}];
    lib.setlists = [...(lib.setlists || []), ...${js(stored)}];
    lib.lastSongId = ${silver};
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
  })()`);
  await s.send("Page.reload");
  await app.library();
  await size(360);
  const sam = await s.evaluate<{ userId: string }>(`fetch("/api/me").then((r) => r.json()).then((r) => r.account)`);
  for (const bandId of [tides, owls]) {
    const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
    const joined = await s.evaluate<number>(`fetch("/api/bands/join", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ code }))} }).then((r) => r.status)`);
    assert.equal(joined, 200, `Sam joins ${bandId}`);
  }

  type Row = { num: string; text: string; title: string; artist: string; meta: string | null; href: string | null };
  const rows = (name: string) =>
    s.evaluate<Row[]>(`[...(document.querySelector(${js(`.setlist[aria-label="${name}"]`)})?.querySelectorAll("li") ?? [])].map((li) => ({
      num: li.querySelector(".setlist-num")?.textContent?.trim() ?? "",
      text: li.textContent ?? "",
      title: li.querySelector(".song-title")?.textContent ?? "",
      artist: li.querySelector(".song-artist")?.textContent ?? "",
      meta: li.querySelector(".song-meta")?.textContent ?? null,
      href: li.querySelector("a")?.getAttribute("href") ?? null,
    }))`);
  const total = (name: string) => s.evaluate<string | null>(`document.querySelector(${js(`.setlist[aria-label="${name}"] .setlist-runtime-total`)})?.textContent ?? null`);
  const titleAt = (name: string, index: number) => `document.querySelector(${js(`.setlist[aria-label="${name}"]`)})?.querySelectorAll("li")[${index}]?.querySelector(".song-title")?.textContent`;
  const setlists = async () => {
    await s.evaluate(`location.hash = "#/setlists"`);
    await app.until(`!!document.querySelector('.setlist[aria-label="Band Mix"]')`, "the Setlists list");
  };
  const sheetName = () => s.evaluate<string>(`document.querySelector(".sheet .sheet-name")?.textContent ?? ""`);
  const closeBuilder = async () => {
    await s.evaluate(`location.hash = "#/songs"`);
    await app.until(`!document.querySelector(".setlist-builder")`, "the builder to close");
  };

  // Opening Setlists syncs the bands, which holds their songs on this phone (src/library-lists.tsx saveSharedSetlists).
  await setlists();
  // A soft wait: when the phone never shows it, each case below fails by its own name.
  await app.until(`${titleAt("Band Mix", 1)} === "Harbor Fog"`, "Harbor Fog read from this phone", 20000).catch(() => {});

  await check("list shows the band song", async () => {
    const band = await rows("Band Mix");
    assert.deepEqual(band.map((row) => row.title), ["Cedar Creek", "Harbor Fog", "Silver Lantern"], "Band Mix titles");
    const harbor = band[1];
    assert.equal(harbor.num, "2", "its number");
    assert.equal(harbor.artist, "Terry Bass", "its artist");
    assert.equal(harbor.meta, "A major · ~96 bpm", "its key and tempo");
    assert.ok(!harbor.text.includes(MISSING), `not missing (${js(harbor.text)})`);
    assert.equal(await total("Band Mix"), "9:35", "the total counts its 3:20 (3:15 + 3:20 + 3:00)");
  });

  await check("tapping a band row opens the band song", async () => {
    await setlists();
    const hrefs = await s.evaluate<string[]>(`[...document.querySelectorAll(".setlist a.setlist-row")].map((a) => a.getAttribute("href"))`);
    assert.ok(!hrefs.some((href) => href?.startsWith("#/song/0")), `no row opens #/song/0 (${js(hrefs)})`);
    assert.equal((await rows("Band Mix"))[1].href, `#/band/${tides}/song/${harborId}`, "the band row links to the band song");
    await s.evaluate(`document.querySelector('.setlist[aria-label="Band Mix"]').querySelectorAll("li")[1].querySelector("a").click()`);
    await app.until(`location.hash === ${js(`#/band/${tides}/song/${harborId}`)} && document.querySelector(".sheet .sheet-name")?.textContent === "Harbor Fog"`, "the band song open", 15000);
  });

  await check("builder shows the band song", async () => {
    await setlists();
    await s.evaluate(`document.querySelector('.setlist[aria-label="Band Mix"] .setlist-name-btn').click()`);
    await app.until(`document.querySelectorAll(".setlist-builder .setlist-builder-row").length === 3`, "the builder rows", 15000);
    const built = await s.evaluate<{ title: string; artist: string; meta: string | null; length: string; text: string }[]>(`[...document.querySelectorAll(".setlist-builder .setlist-builder-row")].map((li) => ({
      title: li.querySelector(".song-title")?.textContent ?? "",
      artist: li.querySelector(".song-artist")?.textContent ?? "",
      meta: li.querySelector(".song-meta")?.textContent ?? null,
      length: li.querySelector(".setlist-song-length")?.textContent ?? "",
      text: li.textContent ?? "",
    }))`);
    assert.deepEqual(built.map((row) => row.title), ["Cedar Creek", "Harbor Fog", "Silver Lantern"], "builder titles");
    assert.equal(built[1].artist, "Terry Bass", "its artist");
    assert.equal(built[1].meta, "A major · ~96 bpm", "its key and tempo");
    assert.equal(built[1].length, "3:20", "its length");
    assert.ok(!built[1].text.includes(MISSING), "not missing");
    const reorder = await s.evaluate<string | null>(`document.querySelectorAll(".setlist-builder .setlist-builder-row")[1].querySelector(".setlist-builder-handle")?.getAttribute("aria-label") ?? null`);
    assert.equal(reorder, "Reorder Harbor Fog", "its handle names it");
    assert.equal(await s.evaluate<string | null>(`document.querySelector(".setlist-builder .setlist-runtime-total")?.textContent ?? null`), "9:35", "the builder total counts it");
  });

  // Every sync rewrites the band songs on this phone. Each render while it lands must still show the band song and its
  // length, never "Missing" or a short total for the moment the phone is read again (CI shard 2, run 49196114580).
  await check("a sync keeps the band song on screen", async () => {
    await app.until(`document.querySelector(".setlist-builder .setlist-runtime-total")?.textContent === "9:35"`, "the builder total", 15000);
    await s.evaluate(`(() => {
      const seen = { blinks: [], libraries: 0 };
      window.__syncWatch = seen;
      const look = () => {
        const row = document.querySelectorAll(".setlist-builder .setlist-builder-row")[1];
        const title = row?.querySelector(".song-title")?.textContent ?? null;
        const total = document.querySelector(".setlist-builder .setlist-runtime-total")?.textContent ?? null;
        if (title !== "Harbor Fog" || total !== "9:35") seen.blinks.push({ title, total });
      };
      new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
      const fetched = window.fetch;
      window.fetch = (...args) => {
        const sent = fetched(...args);
        if (String(args[0]).includes("/api/bands/library")) sent.finally(() => (seen.libraries += 1));
        return sent;
      };
      window.dispatchEvent(new Event("online"));
    })()`);
    await app.until(`window.__syncWatch.libraries >= 2`, "the sync to read both bands", 15000);
    await s.evaluate(`new Promise((done) => setTimeout(done, 1500))`);
    const blinks = await s.evaluate<unknown[]>(`window.__syncWatch.blinks`);
    assert.deepEqual(blinks, [], "no render during the sync drops Harbor Fog or its 3:20");
  });

  await check("the Add songs picker lists own songs only", async () => {
    await app.click("+ Add songs", `document.querySelector(".setlist-builder")`);
    await app.until(`!!document.querySelector(".setlist-picker-list")`, "the picker");
    const picked = await s.evaluate<string[]>(`[...document.querySelectorAll(".setlist-picker-list .song-title")].map((el) => el.textContent)`);
    assert.ok(picked.includes("Cedar Creek") && picked.includes("Silver Lantern"), `own songs listed (${picked.length})`);
    assert.ok(!picked.includes("Harbor Fog") && !picked.includes("Owl Song"), `no band song in the picker (${js(picked.filter((t) => /Harbor|Owl/.test(t ?? "")))})`);
    await closeBuilder();
    // Opening and closing the builder kept the band ref.
    const kept = await s.evaluate<unknown>(`JSON.parse(localStorage.getItem("leadSheetsLibraryV2")).setlists.find((x) => x.id === ${SETS.bandMix.id})?.refs`);
    assert.deepEqual(kept, SETS.bandMix.refs, "Band Mix still names the band song");
  });

  await check("Live opens the band song", async () => {
    await s.evaluate(`location.hash = ${js(`#/live/${SETS.bandMix.id}/0`)}`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Cedar Creek"`, "Live on Cedar Creek", 15000);
    await s.evaluate(`document.querySelector('[aria-label="Next song"]').click()`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Harbor Fog"`, "Next to Harbor Fog");
    assert.equal(await s.evaluate<string>(`location.hash`), `#/live/${SETS.bandMix.id}/1`, "Live is on row 2");
    assert.equal(await s.evaluate<string>(`document.querySelector(".live-count")?.textContent ?? ""`), "Band Mix · 2/3", "the bar counts it");
    await s.evaluate(`document.querySelector('[aria-label="Next song"]').click()`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Silver Lantern"`, "Next reaches the next own song");
    await s.evaluate(`document.querySelector('[aria-label="Previous song"]').click()`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Harbor Fog"`, "Prev back to Harbor Fog");
  });

  type Menu = { items: { text: string; disabled: boolean }[] };
  const shellMenu = async () => {
    await s.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await app.until(`!!document.querySelector('[role="menu"]')`, "the More menu");
    const menu = await s.evaluate<Menu>(`({ items: [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((b) => ({ text: b.textContent.trim(), disabled: b.disabled })) })`);
    await s.evaluate(`document.querySelector('.shell-header [aria-label="More"]').click()`);
    await app.until(`!document.querySelector('[role="menu"]')`, "the More menu to close");
    return menu.items;
  };

  await check("Live band song has no Edit or Delete", async () => {
    await s.evaluate(`location.hash = ${js(`#/live/${SETS.bandMix.id}/1`)}`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Harbor Fog"`, "Live on Harbor Fog", 15000);
    const band = await shellMenu();
    const named = (items: typeof band, text: string) => items.find((item) => item.text === text);
    assert.ok(!named(band, "Edit") || named(band, "Edit")!.disabled, `Edit not offered (${js(band)})`);
    assert.ok(!named(band, "Delete") || named(band, "Delete")!.disabled, `Delete not offered (${js(band)})`);
    // Re-pin (band-song-open): Song timing on a band song is the member's own length and tempo, so it is offered.
    assert.equal(named(band, "Song timing")?.disabled, false, `Song timing offered (${js(band)})`);
    assert.ok(!band.some((item) => item.text.startsWith("Send to a friend")), `no Send to a friend (${js(band)})`);
    assert.ok(!(await s.evaluate<boolean>(`[...document.querySelectorAll("button")].some((b) => b.textContent.trim().startsWith("Send to a friend"))`)), "no Send button on the sheet");
    // The own song beside it keeps the owner's items, so the menu above is the band song's, not Live's.
    await s.evaluate(`document.querySelector('[aria-label="Previous song"]').click()`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Cedar Creek"`, "Prev to Cedar Creek");
    const mine = await shellMenu();
    assert.equal(named(mine, "Edit")?.disabled, false, `Edit offered on an own song (${js(mine)})`);
    assert.equal(named(mine, "Delete")?.disabled, false, `Delete offered on an own song (${js(mine)})`);
    assert.ok(named(mine, "Song timing"), `Song timing on an own song (${js(mine)})`);
  });

  await check("not held reads Missing", async () => {
    await setlists();
    const odd = await rows("Odd Refs");
    assert.equal(odd.length, 3, "three rows");
    assert.equal(odd[0].title, "Cedar Creek", "the own song shows");
    for (const row of odd.slice(1)) {
      assert.ok(row.text.includes(MISSING), `row ${row.num} reads Missing (${js(row.text)})`);
      assert.equal(row.href, null, `row ${row.num} opens nothing`);
      assert.equal(row.meta, null, `row ${row.num} shows no facts`);
    }
    await s.evaluate(`document.querySelector('.setlist[aria-label="Odd Refs"] .setlist-name-btn').click()`);
    await app.until(`document.querySelectorAll(".setlist-builder .setlist-builder-row").length === 3`, "the builder rows", 15000);
    const built = await s.evaluate<string[]>(`[...document.querySelectorAll(".setlist-builder .setlist-builder-row")].map((li) => li.textContent)`);
    assert.ok(built.slice(1).every((text) => text.includes(MISSING)), `builder rows read Missing (${js(built)})`);
    await closeBuilder();
  });

  await check("an own-only setlist is unchanged", async () => {
    await setlists();
    const plain = await rows("Own Only");
    assert.deepEqual(plain.map((row) => row.title), ["Cedar Creek", "Silver Lantern"], "titles");
    assert.deepEqual(plain.map((row) => row.href), [`#/song/${cedar}?from=setlists`, `#/song/${silver}?from=setlists`], "own rows open the own song");
    assert.deepEqual(plain.map((row) => row.meta), ["A major · ~96 bpm", "G major · ~112 bpm"], "facts");
    assert.equal(await total("Own Only"), "6:15", "total");
    await s.evaluate(`location.hash = ${js(`#/live/${SETS.ownOnly.id}/0`)}`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Cedar Creek"`, "Live on Cedar Creek", 15000);
    await s.evaluate(`document.querySelector('[aria-label="Next song"]').click()`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent === "Silver Lantern"`, "Next to Silver Lantern");
  });

  await check("screens: 360 to 1280 px, light and dark", async () => {
    const shots = process.env.SHOTS_DIR;
    if (shots) mkdirSync(shots, { recursive: true });
    await setlists();
    for (const width of [360, 390, 768, 1024, 1280]) {
      for (const theme of ["day", "stage"]) {
        await size(width);
        await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle(100);
        const seen = await s.evaluate<{ page: number; inner: number; band: DOMRect; title: [string, string]; artist: [string, string]; clipped: boolean }>(`(() => {
          const li = (i) => document.querySelector('.setlist[aria-label="Band Mix"]').querySelectorAll("li")[i];
          const color = (el) => getComputedStyle(el).color;
          const band = li(1), mine = li(0);
          const meta = band.querySelector(".song-meta");
          return {
            page: document.documentElement.scrollWidth,
            inner: innerWidth,
            band: band.querySelector("a").getBoundingClientRect().toJSON(),
            title: [color(band.querySelector(".song-title")), color(mine.querySelector(".song-title"))],
            artist: [color(band.querySelector(".song-artist")), color(mine.querySelector(".song-artist"))],
            clipped: meta.scrollWidth > meta.clientWidth + 1,
          };
        })()`);
        const at = `${width} px ${theme}`;
        assert.ok(seen.page <= seen.inner + 0.5, `${at}: no sideways scroll (${seen.page} > ${seen.inner})`);
        assert.ok(seen.band.left >= 0 && seen.band.right <= seen.inner + 0.5 && seen.band.height > 0, `${at}: the band row fits (${js(seen.band)})`);
        assert.equal(seen.title[0], seen.title[1], `${at}: the band title takes the own title's colour`);
        assert.equal(seen.artist[0], seen.artist[1], `${at}: the band artist takes the own artist's colour`);
        assert.ok(!seen.clipped, `${at}: its facts are not clipped`);
        await app.shot(shots ? join(shots, `setlists-${width}-${theme}.png`) : undefined);
      }
    }
    await s.evaluate(`delete document.documentElement.dataset.theme`);
    await size(360);
  });

  await check("clearing the band updates the list", async () => {
    await setlists();
    await app.until(`${titleAt("Band Mix", 1)} === "Harbor Fog" && ${titleAt("Owl Set", 1)} === "Owl Song"`, "both band songs shown");
    await s.evaluate(`window.__sameLoad = true`);
    const removed = await terry.call("/api/bands/remove", { bandId: tides, userId: sam.userId });
    assert.equal(removed.status, 200, `Terry removes Sam from The Low Tides (${js(removed.body)})`);
    // The signal coming back makes Setlists sync, which drops the band the server no longer lists from this phone.
    await s.evaluate(`window.dispatchEvent(new Event("online"))`);
    await app.until(`(document.querySelector('.setlist[aria-label="Band Mix"]')?.querySelectorAll("li")[1]?.textContent ?? "").includes(${js(MISSING)})`, "Harbor Fog to read Missing", 15000);
    assert.equal(await s.evaluate<boolean>(`window.__sameLoad === true`), true, "no reload");
    const band = await rows("Band Mix");
    assert.equal(band[1].href, null, "the cleared row opens nothing");
    assert.equal(await total("Band Mix"), "6:15 + 1 song untimed", "the total drops its length");
    assert.equal((await rows("Owl Set"))[1].title, "Owl Song", "the other band's song stays");
  });

  await check("signed out reads Missing", async () => {
    await setlists();
    await app.until(`${titleAt("Owl Set", 1)} === "Owl Song"`, "Owl Song shown");
    await s.evaluate(`window.__sameLoad = true`);
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "account sheet");
    await app.click("Sign out", `document.querySelector(".account-sheet")`);
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "signed out");
    // Re-pin (signin-wall-on): signed out where an account is required, the sign-in wall covers the app (no ✕, no Setlists behind it),
    // so no band song shows anywhere; the phone still holds the own song, and it is the same load.
    const WALL = `!!document.querySelector(".account-sheet[data-step]") && !document.querySelector(".account-sheet[data-step] .account-close") && !document.querySelector(".shell-header")`;
    await app.until(WALL, "the sign-in wall after Sign out");
    assert.equal(await s.evaluate<boolean>(`!!document.querySelector('.setlist[aria-label="Owl Set"]')`), false, "signed out, the Owl Set does not show behind the wall");
    assert.equal(await s.evaluate<boolean>(`document.body.innerText.includes("Owl Song")`), false, "signed out, the band song Owl Song shows nowhere");
    assert.equal(await s.evaluate<boolean>(`window.__sameLoad === true`), true, "no reload");
    const kept = await s.evaluate<string[]>(`(JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}").songs || []).map((x) => JSON.stringify(x))`);
    assert.ok(kept.some((x) => x.includes("Silver Lantern")), "the own song stays on the phone");
    await s.evaluate(`location.hash = ${js(`#/live/${SETS.owlSet.id}/1`)}`);
    await settle(400);
    assert.ok(await s.evaluate<boolean>(WALL), "Live on a band ref, signed out, is the sign-in wall");
    assert.equal(await sheetName(), "", "Live shows no band song signed out");
  });

  await check("no page errors", async () => {
    assert.deepEqual(await app.errors(), [], "no page errors");
  });
} finally {
  await site.close();
  await api.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
}

if (failed > 0) {
  console.log(`check:setlist-band-refs: ${failed} failed`);
  process.exit(1);
}
console.log("check:setlist-band-refs passed");
