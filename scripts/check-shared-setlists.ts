import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { LibraryFile, Song } from "../src/types.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { openBandSection } from "./nav-band.ts";

/**
 * Setlists in two sections (cook setlists-two-sections): Mine, and Shared with me with each band setlist this account
 * can see, labeled with who shared it, read-only, usable with no signal. Real Worker (Miniflare) and headless Chrome.
 * S6 runs src/phone-db.ts itself in the page against a version 2 `mls-phone` database.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

const CASES = [
  "S0 signed out: Mine only, no Shared with me",
  "S1 Mine and Shared with me, with the sharer label",
  "S2 a tap opens a shared setlist read-only, and Live plays song 1 (also after a reload)",
  "S3 shared rows show with the server stopped, and Live still plays song 1",
  "S4 account B sees no row of account A (EC-05)",
  "S5 a left band's rows drop with no reload",
  "S6 version 3 keeps version 2 data (band songs, gig packs, sync history)",
  "S7 screens: 360, 390, 768, 1024, 1280, 1440 px, light and dark, touch and mouse, 44 px named hit boxes",
  "S8 a friend's kept setlist shows From Dana in Shared with me, opens read-only, and Live plays song 1",
  "S9 the signal coming back resyncs: the No signal note clears, a setlist shared while offline shows, once",
  "S10 a seeded property loop: 520 runs of random band setlist lists through holdSharedSetlists and keepBandsOnPhone, from a version 2 and a version 3 phone, keep the store equal to the model after every step",
  "S11 package.json keeps the verify order of every check the PR base 99920ad had",
  "S12 Shared with me's code blocked: the section says it couldn't load, Mine still works, and it loads once the signal is back",
  "S13 a search finds a friend's setlist by who sent it, when its name does not hold that name",
] as const;

let failed = 0;
const ran = new Set<string>();
async function check(name: (typeof CASES)[number], run: () => Promise<void>) {
  ran.add(name);
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const seed = JSON.parse(readFileSync(new URL("../data/library.json", import.meta.url), "utf8")) as LibraryFile;
const seedSong = (id: number) => seed.songs.find((song) => song.id === id)!;
const content = ({ id: _id, copy: _copy, ...song }: Omit<Song, "ref">) => song;

const phoneBundle = await build({
  entryPoints: [join(root, "src", "phone-db.ts")],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "__phoneDb",
  platform: "browser",
  logLevel: "silent",
});

// scripts/verify.sh runs the checks in package.json key order.
const PR_BASE = "99920ad0ab669fabfed2d7489c729e5012f181ea";
await check("S11 package.json keeps the verify order of every check the PR base 99920ad had", async () => {
  const checkKeys = (text: string) =>
    Object.keys((JSON.parse(text) as { scripts: Record<string, string> }).scripts).filter((key) => key.startsWith("check:"));
  const head = checkKeys(readFileSync(join(root, "package.json"), "utf8"));
  const base = checkKeys(execFileSync("git", ["show", `${PR_BASE}:package.json`], { cwd: root, encoding: "utf8" }));
  const both = base.filter((key) => head.includes(key));
  const headOrder = head.filter((key) => both.includes(key));
  const moved = both.flatMap((key, i) => {
    const before = headOrder[headOrder.indexOf(key) - 1];
    return before === both[i - 1] ? [] : [`${key} follows ${before ?? "nothing"}, base has ${both[i - 1] ?? "nothing"}`];
  });
  assert.deepEqual(moved, [], `verify order moved: ${moved.join("; ")}`);
});

const stateDir = mkdtempSync(join(tmpdir(), "check-shared-setlists-"));
let apiBase = "";
let site: Awaited<ReturnType<typeof openSite>> | null = null;
let api: Awaited<ReturnType<typeof startApi>> | null = null;
let workerEnv: Record<string, string> = {};

try {
  site = await openSite(root, "check-shared-setlists", () => apiBase);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  workerEnv = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
  api = await startApi(workerEnv, stateDir);
  apiBase = api.base;
} catch (error) {
  for (const name of CASES) console.log(`FAIL ${name}: app or Worker did not start (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
  await site?.close();
  await api?.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
  process.exit(1);
}

try {
  const s = site;
  const origin = s.origin.replace("127.0.0.1", "localhost");
  const app = await appPage(s);
  const size = async (width: number, height = 844) => {
    await s.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await s.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  await size(390);

  // Counts the page's fetches still in flight. Stopping the Worker mid-reply makes scripts/chrome.ts `forward` reject after
  // its writeHead, and its 502 fallback then throws ERR_HTTP_HEADERS_SENT and ends this process. A page fetch settles only
  // after the forward ends its reply, so stopServer waits for none in flight, as a phone that loses signal between calls.
  const countFetches = `(() => {
    if (window.__inFlight !== undefined) return;
    window.__inFlight = 0;
    window.__fetchQuietSince = performance.now();
    const real = window.fetch;
    window.fetch = function (...args) {
      window.__inFlight += 1;
      return real.apply(this, args).finally(() => {
        window.__inFlight -= 1;
        window.__fetchQuietSince = performance.now();
      });
    };
  })()`;
  // Quiet for half a second, so the gap between one call of a sync and the next (an IndexedDB write) is not taken for the end.
  const fetchesQuiet = `window.__inFlight === 0 && performance.now() - window.__fetchQuietSince > 500`;
  await s.send("Page.addScriptToEvaluateOnNewDocument", { source: countFetches });
  await s.evaluate(countFetches);

  const stopServer = async () => {
    await app.until(fetchesQuiet, "no fetch in flight before the server stops", 15000);
    await api?.worker.dispose();
    api = null;
  };
  const startServer = async () => {
    if (api) return;
    api = await startApi(workerEnv, stateDir);
    apiBase = api.base;
    for (const player of players) Object.assign(player, { base: api.base });
  };
  const players: { base: string }[] = [];

  const appCalls = (path: string, body: object) =>
    s.evaluate<{ status: number; body: any }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json", "x-song-shape": "chordpro" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const reloadAt = async (hash: string) => {
    await s.evaluate(`window.__beforeReload = true; location.hash = ${js(hash)}; location.reload()`);
    await app.until(`!window.__beforeReload && !!document.querySelector(".shell-header [aria-label=Settings]")`, `the app after a reload at ${hash}`, 20000);
  };
  /** Taps over to Setlists as a player does, from My Songs when it is already showing, so the tab mounts afresh. */
  const goSetlists = async () => {
    if ((await s.evaluate<string>("location.hash")) === "#/setlists") {
      await s.evaluate(`location.hash = "#/songs"`);
      await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    }
    await s.evaluate(`location.hash = "#/setlists"`);
    await app.until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-actions")`, "the Setlists tab");
  };
  /** The shared rows once the section has read the phone, as the player reads them. */
  const sharedRows = () =>
    s.evaluate<{ name: string; count: string; by: string; label: string }[]>(`[...document.querySelectorAll(".shared-setlist-row")].map((row) => ({
      name: row.querySelector(".song-title")?.textContent.trim() ?? "",
      count: row.querySelector(".shared-setlist-count")?.textContent.trim() ?? "",
      by: row.querySelector(".shared-setlist-by")?.textContent.trim() ?? "",
      label: row.getAttribute("aria-label") ?? row.textContent.trim(),
    }))`);
  const sharedReady = `!!document.querySelector(".shared-setlists[data-ready=true]")`;
  const waitShared = async (names: string[], what: string) => {
    try {
      await app.until(`${sharedReady} && ${js(names)}.join("|") === [...document.querySelectorAll(".shared-setlist-row .song-title")].map((el) => el.textContent.trim()).join("|")`, what, 15000);
    } catch (error) {
      const seen = await s.evaluate<string>(`JSON.stringify({ ready: ${sharedReady}, rows: ${sharedNames}, note: document.querySelector(".shared-setlists-note")?.textContent ?? "" })`);
      throw new Error(`${error instanceof Error ? error.message : String(error)}; saw ${seen}`);
    }
  };
  /** Types into the Setlists search box as a player does. */
  const typeQuery = (q: string) =>
    s.evaluate(`(() => { const box = document.querySelector("input.search-box"); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(box, ${js(q)}); box.dispatchEvent(new Event("input", { bubbles: true })); })()`);
  const sharedNames = `[...document.querySelectorAll(".shared-setlist-row .song-title")].map((el) => el.textContent.trim()).join("|")`;
  // Sam's Shared with me: The Low Tides' Bay Set, Sam's own band Uptown Trio's Sam Set, then the friend copy Dana sent ("From Dana"), which stays in Mine too.
  const SAM_ROWS = ["Bay Set", "Sam Set", "Dana Copy Set"];
  const store = (name: string) =>
    s.evaluate<{ version: number; keys: string[] }>(`(async () => {
      if (!(await indexedDB.databases()).some((db) => db.name === "mls-phone")) return { version: 0, keys: [] };
      const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      try {
        if (!db.objectStoreNames.contains(${js(name)})) return { version: db.version, keys: [] };
        const keys = await new Promise((done, fail) => { const r = db.transaction(${js(name)}).objectStore(${js(name)}).getAllKeys(); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
        return { version: db.version, keys: keys.map(String) };
      } finally { db.close(); }
    })()`);
  const tapAt = async (selector: string, how: "mouse" | "touch") => {
    const box = await s.evaluate<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${js(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    assert.ok(box, `${selector} to tap`);
    if (how === "mouse") {
      for (const type of ["mousePressed", "mouseReleased"]) await s.send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
    } else {
      await s.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x, y: box.y }] });
      await s.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
    await settle(150);
  };
  const rowSelector = (name: string) => `.shared-setlist-row[data-name=${js(name)}]`;
  const openView = `!!document.querySelector(".shared-setlist-open .band-setlist-view")`;
  const signOut = async () => {
    await app.openMenu();
    await app.until(`[...document.querySelectorAll(".settings [role=group][aria-label=Account] button")].some((b) => b.textContent.trim() === "Account")`, "the Account row once the account loads", 15000);
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the Account screen");
    await app.click("Sign out", `document.querySelector(".account-sheet")`);
    await app.until(`!localStorage.getItem("leadSheetsSignedIn")`, "signed out");
    await s.evaluate(`document.querySelector(".account-sheet .account-close")?.click()`);
    await app.closeMenu();
  };

  // Terry's band, with two songs and Bay Set. Sam joins it and shares Sam Set from the app.
  const terry = await passwordPlayer(api!.base, origin, "Terry Bass", "terrybass");
  players.push(terry);
  const share = async (bandId: string, title: string) => {
    const res = await terry.call("/api/bands/library/share-song", { bandId, song: { ...content(seedSong(10)), title, artist: "Terry Bass" }, choice: "public", localId: null });
    assert.equal(res.status, 200, `Terry shares ${title} (${js(res.body)})`);
    return res.body.songId as string;
  };
  const tidesId = (await terry.call("/api/bands/create", { name: "The Low Tides" })).body.bandId as string;
  const tidesCode = (await terry.call("/api/codes", { kind: "band", bandId: tidesId })).body.code as string;
  const harbor = await share(tidesId, "Harbor Fog");
  const pier = await share(tidesId, "Pier Lights");
  const bay = await terry.call("/api/bands/library/share-setlist", { bandId: tidesId, name: "Bay Set", songIds: [harbor, pier], tags: [], choice: "public", localId: null });
  assert.equal(bay.status, 200, `Terry shares Bay Set (${js(bay.body)})`);
  const baySetId = bay.body.setlistId as string;
  const otherId = (await terry.call("/api/bands/create", { name: "Night Owls" })).body.bandId as string;
  const otherCode = (await terry.call("/api/codes", { kind: "band", bandId: otherId })).body.code as string;
  const owl = await share(otherId, "Owl Song");
  assert.equal((await terry.call("/api/bands/library/share-setlist", { bandId: otherId, name: "Owl Set", songIds: [owl], tags: [], choice: "public", localId: null })).status, 200, "Terry shares Owl Set");

  await s.send("Page.navigate", { url: `${origin}/#/songs` });
  await s.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await s.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await s.send("Page.reload");
  await app.until("!!navigator.serviceWorker?.controller", "the service worker to take control of the page", 60000);
  // Re-pin (signin-wall-on): a new phone opens on the sign-in wall, not the library; the phone's setlists are written under it and the reload lands on the wall again.
  const WALL = `document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".shell-header")`;
  await app.until(WALL, "the sign-in wall on a new phone", 15000);
  await s.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    lib.setlists = [...(lib.setlists || []).filter((each) => each.id < 950), { id: 951, name: "Porch Set", songIds: [] }, { id: 952, name: "Dana Copy Set", songIds: [], copy: { id: "copy-dana-952", canSendOn: true, from: { name: "Dana" } } }];
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
  })()`);
  await s.evaluate(`window.__beforeReload = true; location.hash = "#/songs"; location.reload()`);
  await app.until(`!window.__beforeReload && ${WALL}`, "the sign-in wall after a reload", 20000);

  // ---------------------------------------------------------------------------------------------- S6 (first: a clean database)
  await check("S6 version 3 keeps version 2 data (band songs, gig packs, sync history)", async () => {
    const result = await s.evaluate<Record<string, unknown>>(`(async () => {
      ${phoneBundle.outputFiles[0].text}
      const phone = __phoneDb;
      const req = (r) => new Promise((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      await new Promise((done) => { const r = indexedDB.deleteDatabase("mls-phone"); r.onsuccess = r.onerror = r.onblocked = () => done(); });
      const song = { bandId: "band_v", bandName: "V Band", songId: "s1", song: { chordpro: "{title: V Song}\\n[C]la" }, sharedAs: "public", updatedAt: 1 };
      const pack = { gig: { gigId: "gig_v", bandId: "band_v" }, songs: [], packRev: 1 };
      const history = { day: "2026-12-09", samples: 3 };
      const v2 = await new Promise((done, fail) => {
        const r = indexedDB.open("mls-phone", 2);
        r.onupgradeneeded = () => { for (const name of ["bandSongs", "gigPacks", "syncHistory"]) r.result.createObjectStore(name); };
        r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error);
      });
      const tx = v2.transaction(["bandSongs", "gigPacks", "syncHistory"], "readwrite");
      tx.objectStore("bandSongs").put(song, "band_v/s1");
      tx.objectStore("gigPacks").put(pack, "gig_v");
      tx.objectStore("syncHistory").put(history, "server/2026-12-09");
      await new Promise((done) => (tx.oncomplete = done));
      v2.close();
      localStorage.setItem("leadSheetsPhoneOwner", "user_v");
      const version = async () => { const db = await req(indexedDB.open("mls-phone")); const at = db.version; const names = [...db.objectStoreNames].sort(); db.close(); return { at, names }; };
      const readOnly = await phone.sharedSetlistsOnPhone("user_v");
      const afterRead = await version();
      const setlist = { setlistId: "set_v", name: "V Set", songIds: ["s1"], tags: [], sharedBy: "user_t", sharedByName: "Terry", sharedAt: 1, updatedAt: 1, rev: 1, sharedAs: "public", canSendOn: true, localId: null };
      await phone.holdSharedSetlists("user_v", "band_v", "V Band", [setlist]);
      const afterHold = await version();
      const kept = { song: await phone.getFromPhone("bandSongs", "band_v/s1"), pack: await phone.getFromPhone("gigPacks", "gig_v"), history: await phone.getFromPhone("syncHistory", "server/2026-12-09") };
      const held = await phone.sharedSetlistsOnPhone("user_v");
      const otherReads = await phone.sharedSetlistsOnPhone("user_other");
      await phone.clearBand("band_v");
      const afterLeave = { shared: await phone.sharedSetlistsOnPhone("user_v"), song: await phone.getFromPhone("bandSongs", "band_v/s1") ?? null };
      await phone.holdSharedSetlists("user_v", "band_v", "V Band", [setlist]);
      await phone.keepBandsOnPhone(["band_x"]);
      const afterKeep = await phone.sharedSetlistsOnPhone("user_v");
      await phone.holdSharedSetlists("user_v", "band_v", "V Band", [setlist]);
      await phone.clearPhone();
      const afterClear = { shared: (await phone.sharedSetlistsOnPhone("user_v")).length, history: await phone.getFromPhone("syncHistory", "server/2026-12-09") };
      await new Promise((done) => { const r = indexedDB.deleteDatabase("mls-phone"); r.onsuccess = r.onerror = r.onblocked = () => done(); });
      localStorage.removeItem("leadSheetsPhoneOwner");
      return { readOnly, afterRead, afterHold, kept, expected: { song, pack, history }, held, otherReads, afterLeave, afterKeep, afterClear };
    })()`);
    assert.deepEqual(result.readOnly, [], "reading shared setlists from a version 2 phone finds none");
    assert.deepEqual(result.afterRead, { at: 2, names: ["bandSongs", "gigPacks", "syncHistory"] }, "a read leaves the phone at version 2, so a build before this one still opens it");
    assert.deepEqual(result.afterHold, { at: 3, names: ["bandSongs", "gigPacks", "sharedSetlists", "syncHistory"] }, "saving a shared setlist moves the phone to version 3 with a sharedSetlists store");
    assert.deepEqual(result.kept, result.expected, "the version 2 band song, gig pack and sync history are byte-equal after the upgrade");
    const held = result.held as { bandId: string; bandName: string; setlist: { name: string } }[];
    assert.deepEqual(held.map((row) => [row.bandId, row.bandName, row.setlist.name]), [["band_v", "V Band", "V Set"]], "the shared setlist is read back");
    assert.deepEqual(result.otherReads, [], "another account reads no shared setlist from this phone");
    assert.deepEqual(result.afterLeave, { shared: [], song: null }, "leaving the band drops its shared setlists with its songs");
    assert.deepEqual(result.afterKeep, [], "a band missing from the server's list drops its shared setlists");
    assert.deepEqual(result.afterClear, { shared: 0, history: result.expected && (result.expected as { history: unknown }).history }, "sign-out clears shared setlists and keeps the sync history");
  });

  // ---------------------------------------------------------------------------------------------- S10 (also on a clean database)
  // A seeded property loop over the sync and the migration: random band setlist lists (empty ones included) through
  // holdSharedSetlists and keepBandsOnPhone, each run from a fresh version 2 or version 3 `mls-phone`, the whole store
  // read back and compared with a plain model after every step. Math.imul PRNG (mulberry32), fixed seed, printed.
  await check("S10 a seeded property loop: 520 runs of random band setlist lists through holdSharedSetlists and keepBandsOnPhone, from a version 2 and a version 3 phone, keep the store equal to the model after every step", async () => {
    const SEED = 0x5e7115;
    const RUNS = 520;
    console.log(`     S10 seed ${SEED} (0x${SEED.toString(16)}), ${RUNS} runs`);
    const result = await s.evaluate<{ fail?: unknown; runs: number; steps: number; emptyHolds: number; keeps: number; switches: number; stayedV2: number; v2ToV3: number; ms: number }>(`(async () => {
      ${phoneBundle.outputFiles[0].text}
      const phone = __phoneDb;
      const started = performance.now();
      const req = (r) => new Promise((done, fail) => { r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      const drop = () => new Promise((done) => { const r = indexedDB.deleteDatabase("mls-phone"); r.onsuccess = r.onerror = r.onblocked = () => done(); });
      let state = ${SEED} >>> 0;
      const rand = () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const pick = (list) => list[Math.floor(rand() * list.length)];
      const BANDS = ["b0", "b1", "b1x", "b2", "b10"];
      const USERS = ["user_a", "user_a", "user_a", "user_b"];
      const SETS = ["s0", "s1", "s2", "s3"];
      const setlistOf = (id) => ({ setlistId: id, name: "Set " + id + " " + Math.floor(rand() * 100), songIds: rand() < 0.5 ? [] : ["x" + Math.floor(rand() * 5)], tags: [], sharedBy: "user_t", sharedByName: "Terry", sharedAt: 1, updatedAt: Math.floor(rand() * 1000), rev: 1, sharedAs: "public", canSendOn: true, localId: null });
      const randomList = () => { const n = Math.floor(rand() * 4); return SETS.filter(() => rand() < n / 4).map(setlistOf); };
      const byKey = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
      const entries = (map) => (map ? [...map.entries()].sort(byKey) : null);
      const read = async () => {
        const db = await req(indexedDB.open("mls-phone"));
        try {
          const out = { version: db.version, owner: localStorage.getItem("leadSheetsPhoneOwner") };
          for (const name of ["bandSongs", "gigPacks", "sharedSetlists", "syncHistory"]) {
            if (!db.objectStoreNames.contains(name)) { out[name] = null; continue; }
            const store = db.transaction(name, "readonly").objectStore(name);
            const keys = await req(store.getAllKeys());
            const values = await req(store.getAll());
            out[name] = keys.map((key, i) => [key, values[i]]);
          }
          return out;
        } finally { db.close(); }
      };
      const want = (m) => ({ version: m.version, owner: m.owner, bandSongs: entries(m.bandSongs), gigPacks: entries(m.gigPacks), sharedSetlists: entries(m.shared), syncHistory: entries(m.history) });
      const start = async (version) => {
        await drop();
        const m = { version, owner: "user_a", bandSongs: new Map(), gigPacks: new Map(), shared: version >= 3 ? new Map() : null, history: new Map() };
        for (const band of BANDS) if (rand() < 0.6) m.bandSongs.set(band + "/song" + Math.floor(rand() * 3), { bandId: band, bandName: "Band " + band, songId: "song", song: { chordpro: "{title: " + band + "}" }, sharedAs: "public", updatedAt: 1 });
        m.gigPacks.set("gig_1", { gig: { gigId: "gig_1", bandId: pick(BANDS) }, songs: [], packRev: 1 });
        m.history.set("server/2026-12-09", { day: "2026-12-09", samples: 3 });
        if (m.shared) for (const band of BANDS) if (rand() < 0.5) for (const setlist of randomList()) m.shared.set(band + "/" + setlist.setlistId, { bandId: band, bandName: "Band " + band, setlist });
        const db = await new Promise((done, fail) => {
          const r = indexedDB.open("mls-phone", version);
          r.onupgradeneeded = () => { for (const name of version >= 3 ? ["bandSongs", "gigPacks", "sharedSetlists", "syncHistory"] : ["bandSongs", "gigPacks", "syncHistory"]) r.result.createObjectStore(name); };
          r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error);
        });
        const names = [...db.objectStoreNames];
        const tx = db.transaction(names, "readwrite");
        for (const [key, value] of m.bandSongs) tx.objectStore("bandSongs").put(value, key);
        for (const [key, value] of m.gigPacks) tx.objectStore("gigPacks").put(value, key);
        for (const [key, value] of m.history) tx.objectStore("syncHistory").put(value, key);
        if (m.shared) for (const [key, value] of m.shared) tx.objectStore("sharedSetlists").put(value, key);
        await new Promise((done, fail) => { tx.oncomplete = done; tx.onerror = () => fail(tx.error); });
        db.close();
        localStorage.setItem("leadSheetsPhoneOwner", "user_a");
        return m;
      };
      const tally = { runs: 0, steps: 0, emptyHolds: 0, keeps: 0, switches: 0, stayedV2: 0, v2ToV3: 0 };
      try {
        for (let run = 0; run < ${RUNS}; run += 1) {
          const from = run % 2 === 0 ? 2 : 3;
          const m = await start(from);
          const first = JSON.stringify(await read());
          if (first !== JSON.stringify(want(m))) return { fail: { run, step: -1, from, op: "start", got: first, want: JSON.stringify(want(m)) } };
          const steps = 1 + Math.floor(rand() * 4);
          for (let step = 0; step < steps; step += 1) {
            let op;
            if (rand() < 0.65) {
              const user = pick(USERS);
              const band = pick(BANDS);
              const list = randomList();
              op = { hold: { user, band, setlists: list.map((each) => each.setlistId) } };
              await phone.holdSharedSetlists(user, band, "Band " + band, list);
              if (list.length === 0) tally.emptyHolds += 1;
              if (m.owner !== user) {
                tally.switches += 1;
                m.bandSongs.clear();
                m.gigPacks.clear();
                if (m.shared) m.shared.clear();
                m.owner = user;
              }
              if (list.length > 0 && m.version < 3) {
                m.version = 3;
                m.shared = new Map();
              }
              if (m.shared) {
                for (const key of [...m.shared.keys()]) if (key.startsWith(band + "/")) m.shared.delete(key);
                for (const setlist of list) m.shared.set(band + "/" + setlist.setlistId, { bandId: band, bandName: "Band " + band, setlist });
              }
            } else {
              const keep = BANDS.filter(() => rand() < 0.5);
              op = { keep };
              tally.keeps += 1;
              await phone.keepBandsOnPhone(keep);
              for (const map of [m.bandSongs, m.shared]) if (map) for (const key of [...map.keys()]) if (!keep.includes(key.slice(0, key.indexOf("/")))) map.delete(key);
            }
            tally.steps += 1;
            const got = JSON.stringify(await read());
            if (got !== JSON.stringify(want(m))) return { fail: { run, step, from, op, got, want: JSON.stringify(want(m)) }, ...tally };
          }
          if (from === 2) m.version === 2 ? (tally.stayedV2 += 1) : (tally.v2ToV3 += 1);
          tally.runs += 1;
        }
        return { ...tally, ms: Math.round(performance.now() - started) };
      } finally {
        await drop();
        localStorage.removeItem("leadSheetsPhoneOwner");
      }
    })()`);
    console.log(`     S10 ${result.runs} runs, ${result.steps} steps (${result.emptyHolds} empty holds, ${result.keeps} keeps, ${result.switches} account switches; from version 2: ${result.stayedV2} stayed 2, ${result.v2ToV3} went to 3) in ${result.ms} ms`);
    assert.equal(result.fail, undefined, `store equals the model (seed ${SEED}): ${js(result.fail)}`);
    assert.ok(result.runs >= 500 && result.steps >= result.runs, `500+ runs, each with a step: ${result.runs} runs, ${result.steps} steps`);
    assert.ok(result.emptyHolds > 0 && result.keeps > 0 && result.switches > 0 && result.stayedV2 > 0 && result.v2ToV3 > 0, "the loop covered empty lists, keeps, an account switch, and version 2 phones that stayed at 2 and that moved to 3");
  });

  // ---------------------------------------------------------------------------------------------- S0
  await check("S0 signed out: Mine only, no Shared with me", async () => {
    // Re-pin (signin-wall-on): signed out where an account is required, Setlists is the sign-in wall: no Shared with me and no
    // section headings (nor anything of the app) on screen. Porch Set in Mine is checked right after sign-up below.
    await s.evaluate(`location.hash = "#/setlists"`);
    await app.until(`location.hash === "#/setlists" && ${WALL}`, "the sign-in wall on Setlists");
    await settle(300);
    const seen = await s.evaluate<{ heads: string[]; shared: boolean; text: string }>(`({
      heads: [...document.querySelectorAll(".setlists-part-head")].map((el) => el.textContent.trim()),
      shared: !!document.querySelector(".shared-setlists"),
      text: document.querySelector("#sheet-scroll")?.textContent ?? "",
    })`);
    assert.equal(seen.shared, false, "no Shared with me section while signed out");
    assert.ok(!seen.text.includes("Shared with me"), "the words Shared with me are not on screen");
    assert.deepEqual(seen.heads, [], "no section headings while signed out");
  });

  await app.signUp("Sam Rivera");
  await size(390);
  // Re-pin (signin-wall-on): the phone's own Porch Set is in Mine once signed in (S0 read it signed out before the wall).
  await goSetlists();
  await app.until(`!!document.querySelector('section.setlist[aria-label="Porch Set"]')`, "Porch Set in Mine");
  const sam = await s.evaluate<{ userId: string }>(`fetch("/api/me").then((r) => r.json()).then((r) => r.account)`);
  assert.equal((await appCalls("/api/bands/join", { code: tidesCode })).status, 200, "Sam joins The Low Tides");
  // Re-pin (band-creator-gates): only a band's creator assigns setlists, so Sam shares Sam Set into a band Sam created.
  const samBand = await appCalls("/api/bands/create", { name: "Uptown Trio" });
  assert.equal(samBand.status, 200, `Sam creates Uptown Trio (${js(samBand.body)})`);
  const samBandId = samBand.body.bandId as string;
  const samSong = await appCalls("/api/bands/library/share-song", { bandId: samBandId, song: { ...content(seedSong(10)), title: "Pier Lights", artist: "Sam Rivera" }, choice: "public", localId: null });
  assert.equal(samSong.status, 200, `Sam shares a song to Uptown Trio (${js(samSong.body)})`);
  const samSet = await appCalls("/api/bands/library/share-setlist", { bandId: samBandId, name: "Sam Set", songIds: [samSong.body.songId], tags: [], choice: "public", localId: null });
  assert.equal(samSet.status, 200, `Sam shares Sam Set (${js(samSet.body)})`);

  // ---------------------------------------------------------------------------------------------- S1
  await check("S1 Mine and Shared with me, with the sharer label", async () => {
    await goSetlists();
    await waitShared(SAM_ROWS, "Bay Set, Sam Set and Dana Copy Set in Shared with me");
    const heads = await app.texts(".setlists-part-head");
    assert.deepEqual(heads, ["Mine", "Shared with me"], "the two headings, Mine first");
    const rows = await sharedRows();
    assert.deepEqual(
      rows.map(({ name, count, by }) => ({ name, count, by })),
      [
        { name: "Bay Set", count: "2 songs", by: "Shared by Terry Bass · The Low Tides" },
        { name: "Sam Set", count: "1 song", by: "Shared by you · Uptown Trio" },
        { name: "Dana Copy Set", count: "0 songs", by: "From Dana" },
      ],
      "each shared row names its setlist, its song count and who shared it (in which band, or the friend it came from)",
    );
    const mine = await s.evaluate<{ names: string[]; from: string; sharedInMine: boolean; editInShared: number }>(`(() => {
      const part = document.querySelector(".setlists-mine");
      return {
        names: [...part.querySelectorAll("section.setlist")].map((el) => el.getAttribute("aria-label")),
        from: part.querySelector('section.setlist[aria-label="Dana Copy Set"] .setlist-from')?.textContent.trim() ?? "",
        sharedInMine: [...part.querySelectorAll("section.setlist")].some((el) => ["Bay Set", "Sam Set"].includes(el.getAttribute("aria-label"))),
        editInShared: document.querySelectorAll(".shared-setlists .setlist-name-btn, .shared-setlists input, .shared-setlists section.setlist").length,
      };
    })()`);
    assert.ok(mine.names.includes("Porch Set") && mine.names.includes("Dana Copy Set"), `Mine holds this phone's setlists (${js(mine.names)})`);
    assert.equal(mine.from, "From Dana", "a friend's copy in Mine says who it came from");
    assert.equal(mine.sharedInMine, false, "band setlists are not in Mine");
    assert.equal(mine.editInShared, 0, "Shared with me has no builder button, name box or editable section");

    // The search box filters Shared with me too: by setlist name, band, and who shared it.
    for (const [q, want] of [["terry", "Bay Set"], ["low tides", "Bay Set"], ["uptown", "Sam Set"], ["dana", "Dana Copy Set"]] as const) {
      await typeQuery(q);
      await app.until(`${sharedNames} === ${js(want)}`, `search ${q} -> ${want}`, 8000);
    }
    await typeQuery("zzzz");
    await app.until(`document.querySelector(".shared-setlists .search-empty")?.textContent.trim() === "No shared setlists match." && ${sharedNames} === ""`, "search zzzz -> No shared setlists match.", 8000);
    await typeQuery("");
    await app.until(`${sharedNames} === "Bay Set|Sam Set|Dana Copy Set"`, "a cleared search shows every shared row", 8000);
  });

  // ---------------------------------------------------------------------------------------------- S2
  await check("S2 a tap opens a shared setlist read-only, and Live plays song 1 (also after a reload)", async () => {
    await goSetlists();
    await waitShared(SAM_ROWS, "shared rows");
    await tapAt(rowSelector("Bay Set"), "mouse");
    await app.until(openView, "the read-only Bay Set view");
    const view = await s.evaluate<{ title: string; note: string; songs: string[]; buttons: string[]; inputs: number; hash: string }>(`(() => {
      const el = document.querySelector(".shared-setlist-open");
      return {
        title: el.querySelector("h3")?.textContent.trim() ?? "",
        note: el.querySelector(".account-note")?.textContent.trim() ?? "",
        songs: [...el.querySelectorAll(".band-setlist-songs .band-library-name")].map((n) => n.textContent.trim()),
        buttons: [...el.querySelectorAll("button")].map((b) => b.textContent.trim()),
        inputs: el.querySelectorAll("input, textarea, [contenteditable=true]").length,
        hash: location.hash,
      };
    })()`);
    assert.equal(view.title, "Bay Set", "the view names the setlist");
    assert.equal(view.note, "The Low Tides · 2 songs · from Terry Bass", "the view says which band and who shared it");
    assert.deepEqual(view.songs, ["Harbor Fog", "Pier Lights"], "the songs in order");
    for (const word of ["Edit", "Delete", "Rename", "Plan a gig", "Remove"]) assert.ok(!view.buttons.some((b) => b.startsWith(word)), `no ${word} button (${js(view.buttons)})`);
    assert.equal(view.inputs, 0, "nothing to type into");
    assert.ok(view.buttons.includes("Live") && view.buttons.includes("Back"), `Live and Back are offered (${js(view.buttons)})`);
    assert.equal(view.hash, "#/setlists", "the view stays on the Setlists tab");

    await app.click("Live", `document.querySelector(".shared-setlist-open")`);
    await app.until(`[...document.querySelectorAll("[role=dialog] button")].some((b) => b.textContent.trim() === "Play Solo")`, "the Live sheet");
    await app.click("Play Solo");
    await app.until(`location.hash === ${js(`#/live/band/${tidesId}/${baySetId}/0`)} && document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Harbor Fog"`, "Live on Harbor Fog", 15000);
    await reloadAt(`#/live/band/${tidesId}/${baySetId}/0`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Harbor Fog"`, "Live on Harbor Fog after a reload", 15000);

    await goSetlists();
    await waitShared(SAM_ROWS, "shared rows again");
    await tapAt(rowSelector("Bay Set"), "mouse");
    await app.until(openView, "the view again");
    await app.click("Back", `document.querySelector(".shared-setlist-open")`);
    await app.until(`!document.querySelector(".shared-setlist-open") && document.activeElement?.matches(${js(rowSelector("Bay Set"))})`, "Back returns to the list with focus on the row");
  });

  // ---------------------------------------------------------------------------------------------- S12
  await check("S12 Shared with me's code blocked: the section says it couldn't load, Mine still works, and it loads once the signal is back", async () => {
    // The rows and their tap live in the shared-setlists chunk, so with it blocked there is no row to open: the open view's
    // stand-in (SharedOpenNote) cannot show. Once the chunk loads it stays loaded for the page, so a later open never waits.
    const alert = `(document.querySelector(".shared-setlists [role=alert]")?.textContent.trim() ?? "")`;
    await s.send("Network.enable");
    await s.send("Network.setBypassServiceWorker", { bypass: true });
    await s.send("Network.setBlockedURLs", { urls: ["*/assets/shared-setlists-*"] });
    try {
      await reloadAt("#/setlists");
      await app.until(`${alert} === "Shared with me couldn't load. Check your connection and try again."`, "the section's couldn't-load alert", 20000);
      const seen = await s.evaluate<{ heads: string[]; rows: number; mine: boolean; newBtn: boolean }>(`({
        heads: [...document.querySelectorAll(".setlists-part-head")].map((el) => el.textContent.trim()),
        rows: document.querySelectorAll(".shared-setlist-row").length,
        mine: !!document.querySelector('.setlists-mine section.setlist[aria-label="Porch Set"]'),
        newBtn: [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "+ New setlist"),
      })`);
      assert.deepEqual(seen.heads, ["Mine", "Shared with me"], "both headings still show");
      assert.equal(seen.rows, 0, "no shared row, so nothing to open while the code is missing");
      assert.ok(seen.mine && seen.newBtn, `Mine still holds Porch Set and + New setlist (${js(seen)})`);

      // The signal comes back: leaving the tab and coming back loads the section, with no reload.
      await s.send("Network.setBlockedURLs", { urls: [] });
      await s.evaluate(`window.__noReload = true`);
      await goSetlists();
      await waitShared(SAM_ROWS, "Shared with me loads after the block lifts");
      assert.equal(await s.evaluate<string>(alert), "", "the alert is gone");
      assert.equal(await s.evaluate<boolean>("window.__noReload === true"), true, "the page never reloaded");

      // The signal drops again once the code is in: opening a row still shows the real view, never the stand-in note, and
      // Back and Escape both return to the list. The section's stand-in above is the only failure state a player can reach.
      await s.send("Network.setBlockedURLs", { urls: ["*/assets/shared-setlists-*"] });
      const standIn = `(() => {
        const open = document.querySelector(".shared-setlist-open");
        return !!open?.querySelector("[role=alert], [role=status]") && /Opening this setlist|couldn't load/.test(open.textContent);
      })()`;
      for (const leave of ["Back", "Escape"]) {
        await tapAt(rowSelector("Bay Set"), "mouse");
        await app.until(openView, `the Bay Set view opens with the code blocked (${leave})`);
        assert.equal(await s.evaluate<boolean>(standIn), false, `no Opening or couldn't-load note in the open view (${leave})`);
        if (leave === "Back") await app.click("Back", `document.querySelector(".shared-setlist-open")`);
        else {
          await s.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
          await s.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
        }
        await app.until(`!document.querySelector(".shared-setlist-open") && document.activeElement?.matches(${js(rowSelector("Bay Set"))})`, `${leave} returns to the list with focus on the row`);
      }
      assert.equal(await s.evaluate<boolean>("window.__noReload === true"), true, "the page never reloaded while blocked");
    } finally {
      await s.send("Network.setBlockedURLs", { urls: [] });
      await s.send("Network.setBypassServiceWorker", { bypass: false });
      await s.send("Network.disable");
    }
  });

  // ---------------------------------------------------------------------------------------------- S7
  await check("S7 screens: 360, 390, 768, 1024, 1280, 1440 px, light and dark, touch and mouse, 44 px named hit boxes", async () => {
    const seenThemes: string[] = [];
    const seenWidths = new Set<number>();
    try {
      for (const theme of ["day", "stage"]) {
        for (const [width, height] of [[360, 780], [390, 844], [768, 1024], [1024, 768], [1280, 800], [1440, 900]]) {
          const at = `${width}px ${theme}`;
          await size(width, height);
          await s.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await goSetlists();
          await waitShared(SAM_ROWS, `shared rows at ${at}`);
          const list = await s.evaluate<{ over: number; rows: { w: number; h: number; name: string; right: number; byRight: number; color: string; bg: string }[]; head: { h: number; color: string } }>(`(() => {
            const rows = [...document.querySelectorAll(".shared-setlist-row")].map((row) => {
              const r = row.getBoundingClientRect();
              const by = row.querySelector(".shared-setlist-by").getBoundingClientRect();
              const css = getComputedStyle(row);
              return { w: r.width, h: r.height, name: row.getAttribute("aria-label") || row.textContent.trim(), right: r.right, byRight: by.right, color: css.color, bg: css.backgroundColor };
            });
            const head = document.querySelectorAll(".setlists-part-head")[1];
            return { over: document.documentElement.scrollWidth - innerWidth, rows, head: { h: head.getBoundingClientRect().height, color: getComputedStyle(head).color } };
          })()`);
          assert.ok(list.over <= 0, `${at}: no sideways scroll (${list.over} px over)`);
          for (const row of list.rows) {
            assert.ok(row.h >= 44 && row.w >= 44, `${at}: ${row.name} hit box is ${row.w}x${row.h}`);
            assert.ok(row.name.length > 0, `${at}: a shared row has a name`);
            assert.ok(row.right <= width + 0.5 && row.byRight <= row.right + 0.5, `${at}: ${row.name} and its label fit (${row.byRight} of ${row.right} in ${width})`);
            assert.notEqual(row.color, row.bg, `${at}: row text shows on its background`);
          }
          assert.ok(list.head.h > 0, `${at}: Shared with me heading shows`);
          await tapAt(rowSelector("Sam Set"), width < 1024 ? "touch" : "mouse");
          await app.until(openView, `the Sam Set view at ${at} by ${width < 1024 ? "touch" : "mouse"}`);
          const boxes = await s.evaluate<{ name: string; w: number; h: number }[]>(`[...document.querySelectorAll(".shared-setlist-open button")].map((b) => ({ name: b.getAttribute("aria-label") || b.textContent.trim(), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }))`);
          for (const box of boxes) assert.ok(box.name && box.w >= 44 && box.h >= 44, `${at}: ${box.name || "a nameless button"} is ${box.w}x${box.h}`);
          const over = await s.evaluate<number>(`document.documentElement.scrollWidth - innerWidth`);
          assert.ok(over <= 0, `${at}: the open view has no sideways scroll (${over} px)`);
          await app.click("Back", `document.querySelector(".shared-setlist-open")`);
          await app.until(`!document.querySelector(".shared-setlist-open")`, "back to the list");
          seenWidths.add(width);
        }
        seenThemes.push(theme);
      }
    } finally {
      await s.evaluate(`delete document.documentElement.dataset.theme`);
      await size(390);
    }
    assert.deepEqual(seenThemes, ["day", "stage"], "both themes ran");
    assert.deepEqual([...seenWidths], [360, 390, 768, 1024, 1280, 1440], `the widths that ran (${[...seenWidths].join(", ")}) are phone 360/390, tablet 768/1024 and desktop 1280/1440`);
  });

  // ---------------------------------------------------------------------------------------------- S3
  await check("S3 shared rows show with the server stopped, and Live still plays song 1", async () => {
    await goSetlists();
    await waitShared(SAM_ROWS, "shared rows saved while online");
    await stopServer();
    try {
      await reloadAt("#/setlists");
      await waitShared(SAM_ROWS, "the saved shared rows with the server stopped");
      await app.until(`(document.querySelector(".shared-setlists-note")?.textContent ?? "").includes("No signal")`, "the no-signal note");
      const rows = await sharedRows();
      assert.equal(rows[0].by, "Shared by Terry Bass · The Low Tides", "the label is saved too");
      await tapAt(rowSelector("Bay Set"), "touch");
      await app.until(openView, "the Bay Set view with no server");
      assert.deepEqual(await app.texts(".shared-setlist-open .band-setlist-songs .band-library-name"), ["Harbor Fog", "Pier Lights"], "its songs are on the phone");
      await app.click("Live", `document.querySelector(".shared-setlist-open")`);
      await app.until(`[...document.querySelectorAll("[role=dialog] button")].some((b) => b.textContent.trim() === "Play Solo")`, "the Live sheet");
      await app.click("Play Solo");
      await app.until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Harbor Fog"`, "Live on Harbor Fog with no server", 15000);
    } finally {
      await startServer();
    }
  });

  // ---------------------------------------------------------------------------------------------- S4
  await check("S4 account B sees no row of account A (EC-05)", async () => {
    await reloadAt("#/setlists");
    await waitShared(SAM_ROWS, "Sam's rows before the switch");
    await signOut();
    assert.deepEqual((await store("sharedSetlists")).keys, [], "signing out empties the shared setlists store");
    await app.signUp("Bea Keys");
    await size(390);
    await goSetlists();
    // The friend copy seeded signed out belongs to this phone, not to Sam, so it shows for Bea in Mine and here. No band row of Sam's does.
    await waitShared(["Dana Copy Set"], "only the phone's own friend copy in Bea's Shared with me");
    assert.deepEqual((await sharedRows()).map((row) => row.by), ["From Dana"], "no Shared by row of Sam's bands");
    // With that copy gone from the phone, Bea's Shared with me is empty.
    await s.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
      lib.setlists = (lib.setlists || []).filter((each) => each.id !== 952);
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    })()`);
    await reloadAt("#/setlists");
    await app.until(`${sharedReady} && !!document.querySelector(".shared-setlists-empty")`, "Bea's empty Shared with me", 15000);
    // What a phone could still hold if a clear never ran: Sam's row, under Sam's owner mark. Bea must not see it.
    await s.evaluate(`(async () => {
      ${phoneBundle.outputFiles[0].text}
      localStorage.setItem("leadSheetsPhoneOwner", ${js(sam.userId)});
      await __phoneDb.holdSharedSetlists(${js(sam.userId)}, ${js(tidesId)}, "The Low Tides", [{ setlistId: ${js(baySetId)}, name: "Bay Set", songIds: [], tags: [], sharedBy: "x", sharedByName: "Terry Bass", sharedAt: 1, updatedAt: 1, rev: 1, sharedAs: "public", canSendOn: true, localId: null }]);
    })()`);
    await reloadAt("#/setlists");
    await app.until(`${sharedReady} && !!document.querySelector(".shared-setlists-empty")`, "Bea's Shared with me after the reload", 15000);
    assert.deepEqual(await sharedRows(), [], "Bea sees no row Sam's account saved");    assert.ok(!(await app.text("#sheet-scroll")).includes("Bay Set"), "the words Bay Set are nowhere on Bea's screen");
    await stopServer();
    try {
      await reloadAt("#/setlists");
      await app.until(`${sharedReady}`, "Bea's Shared with me with the server stopped", 15000);
      assert.deepEqual(await sharedRows(), [], "with no server, Bea still sees none of Sam's rows");
    } finally {
      await startServer();
    }
    assert.equal((await appCalls("/api/bands/join", { code: otherCode })).status, 200, "Bea joins Night Owls");
    await reloadAt("#/setlists");
    await waitShared(["Owl Set"], "Bea's own band setlist");
    assert.ok(!(await store("sharedSetlists")).keys.some((key) => key.startsWith(`${tidesId}/`)), "Bea's first save clears Sam's leftover row from the phone");
  });

  // ---------------------------------------------------------------------------------------------- S5
  await check("S5 a left band's rows drop with no reload", async () => {
    const cove = await terry.call("/api/bands/library/share-setlist", { bandId: tidesId, name: "Cove Set", songIds: [pier], tags: [], choice: "public", localId: null });
    assert.equal(cove.status, 200, `Terry, The Low Tides' creator, shares Cove Set (${js(cove.body)})`);
    assert.equal((await appCalls("/api/bands/join", { code: tidesCode })).status, 200, "Bea joins The Low Tides");
    await goSetlists();
    await s.evaluate(`location.hash = "#/songs"`);
    await goSetlists();
    // Rows sort by band, then by setlist: Night Owls before The Low Tides, Bay Set before Cove Set.
    await waitShared(["Owl Set", "Bay Set", "Cove Set"], "Bea sees both bands' setlists");
    await typeQuery("low tides");
    await app.until(`${sharedNames} === "Bay Set|Cove Set"`, "search low tides -> Bay Set|Cove Set", 8000);
    await typeQuery("");
    await waitShared(["Owl Set", "Bay Set", "Cove Set"], "every row back with the search cleared");
    await s.evaluate(`window.__noReload = true; location.hash = ${js(`#/band/${tidesId}`)}`);
    await app.until(`document.querySelector(".band-page")?.dataset.view === "band" && !document.querySelector(".band-page").textContent.includes("Loading")`, "The Low Tides page", 15000);
    await openBandSection(s, tidesId, "Members");
    await app.click("Leave band");
    await app.click("Yes, leave The Low Tides");
    await app.until(`location.hash === "#/bands"`, "the Bands tab after leaving", 15000);
    await stopServer();
    try {
      await goSetlists();
      await waitShared(["Owl Set"], "only Night Owls rows, read from the phone with the server stopped");
      assert.equal(await s.evaluate<boolean>("window.__noReload === true"), true, "the page never reloaded");
      assert.deepEqual((await store("sharedSetlists")).keys.filter((key) => key.startsWith(`${tidesId}/`)), [], "the left band's rows are gone from the phone");
    } finally {
      await startServer();
    }
  });

  // ---------------------------------------------------------------------------------------------- S8
  await check("S8 a friend's kept setlist shows From Dana in Shared with me, opens read-only, and Live plays song 1", async () => {
    // A setlist Dana sent that Bea kept: a library setlist with Dana's copy mark, built-in songs 1 and 2.
    const MARK = { id: "copy-shared-909", canSendOn: false, from: { name: "Dana" } };
    await s.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
      lib.setlists = [...(lib.setlists || []).filter((each) => each.id !== 909), { id: 909, name: "Dana Set", songIds: [1, 2], copy: ${js(MARK)} }];
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    })()`);
    await reloadAt("#/setlists");
    // Band rows first (Night Owls), then friends' rows.
    await waitShared(["Owl Set", "Dana Set"], "Owl Set and Dana Set in Shared with me");
    const dana = (await sharedRows()).find((row) => row.name === "Dana Set");
    assert.equal(dana?.by, "From Dana", "the friend row names who sent it");
    assert.equal(dana?.count, "2 songs", "the friend row counts its songs");
    // It stays Bea's own copy under Mine, which the builder edits.
    const mine = await s.evaluate<{ from: string; edit: boolean }>(`(() => {
      const section = [...document.querySelectorAll(".setlists-mine section.setlist")].find((el) => el.getAttribute("aria-label") === "Dana Set");
      return { from: section?.querySelector(".setlist-from")?.textContent.trim() ?? "", edit: !!section?.querySelector(".setlist-head .setlist-name-btn") };
    })()`);
    assert.deepEqual(mine, { from: "From Dana", edit: true }, "Mine keeps the copy, editable, with From Dana");

    const friendView = `!!document.querySelector(".shared-setlist-open[data-key='friend/909'] .band-setlist-view")`;
    await tapAt(rowSelector("Dana Set"), "touch");
    await app.until(friendView, "the Dana Set view");
    const view = await s.evaluate<{ buttons: { name: string; w: number; h: number; disabled: boolean }[]; inputs: number; songs: string[]; note: string }>(`(() => {
      const root = document.querySelector(".shared-setlist-open");
      return {
        buttons: [...root.querySelectorAll("button, a[href]")].map((b) => ({ name: b.getAttribute("aria-label") || b.textContent.trim(), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height, disabled: !!b.disabled })),
        inputs: root.querySelectorAll("input, textarea, select, [contenteditable=true]").length,
        songs: [...root.querySelectorAll(".band-setlist-songs .band-library-name")].map((el) => el.textContent.trim()),
        note: root.querySelector(".account-note")?.textContent.trim() ?? "",
      };
    })()`);
    assert.deepEqual(view.buttons.map((b) => b.name), ["Live", "Back"], "read-only: Live and Back, no Edit, Delete or rename");
    assert.equal(view.inputs, 0, "read-only: nothing to type in");
    for (const box of view.buttons) assert.ok(box.w >= 44 && box.h >= 44, `${box.name} is ${box.w}x${box.h}`);
    assert.deepEqual(view.songs, ["Fire Away", "Neon Moon"], "its songs in order");
    assert.equal(view.note, "2 songs · From Dana", "the view names who sent it");

    await s.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await s.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await app.until(`!document.querySelector(".shared-setlist-open") && document.activeElement?.matches(${js(rowSelector("Dana Set"))})`, "Escape returns to the list with focus on the row");

    await tapAt(rowSelector("Dana Set"), "mouse");
    await app.until(friendView, "the Dana Set view again");
    await app.click("Live", `document.querySelector(".shared-setlist-open")`);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Fire Away"`, "Live on Fire Away, song 1", 15000);
  });

  // ---------------------------------------------------------------------------------------------- S9
  await check("S9 the signal coming back resyncs: the No signal note clears, a setlist shared while offline shows, once", async () => {
    const note = `(document.querySelector(".shared-setlists-note")?.textContent ?? "")`;
    const BEA_ROWS = ["Owl Set", "Dana Set"];
    await reloadAt("#/setlists");
    await waitShared(BEA_ROWS, "Bea's rows before the signal goes");
    await stopServer();
    try {
      await reloadAt("#/setlists");
      await waitShared(BEA_ROWS, "the saved rows with the server stopped");
      await app.until(`${note}.includes("No signal")`, "the no-signal note");
    } finally {
      await startServer();
    }
    // Terry shares Late Set while Bea's phone has no signal. Nothing on the phone has heard of it yet.
    const late = await terry.call("/api/bands/library/share-setlist", { bandId: otherId, name: "Late Set", songIds: [owl], tags: [], choice: "public", localId: null });
    assert.equal(late.status, 200, `Terry shares Late Set (${js(late.body)})`);
    await settle(1000);
    assert.ok((await s.evaluate<string>(note)).includes("No signal"), "the note stays until the signal comes back");
    assert.deepEqual((await sharedRows()).map((row) => row.name), BEA_ROWS, "no Late Set before the signal comes back");

    // The signal comes back twice in a row, as a phone flapping between bars.
    await s.evaluate(`window.dispatchEvent(new Event("online")); window.dispatchEvent(new Event("online"))`);
    await app.until(`!${note}.includes("No signal")`, "the note gone after online", 15000);
    const want = ["Late Set", "Owl Set", "Dana Set"];
    await waitShared(want, "Late Set after the signal comes back");
    await app.until(fetchesQuiet, "both syncs done", 15000);
    await settle(500);
    const rows = await sharedRows();
    assert.deepEqual(rows.map((row) => row.name), want, "two online events leave no duplicate row");
    assert.equal(rows[0].by, "Shared by Terry Bass · Night Owls", "Late Set names who shared it");
    const keys = (await store("sharedSetlists")).keys;
    assert.equal(new Set(keys).size, keys.length, `store keys unique (${js(keys)})`);
    assert.equal(keys.filter((key) => key.startsWith(`${otherId}/`)).length, 2, `two Night Owls rows held (${js(keys)})`);
  });

  // ---------------------------------------------------------------------------------------------- S13
  await check("S13 a search finds a friend's setlist by who sent it, when its name does not hold that name", async () => {
    // Runs last, so nothing has to take the copy off again: a removal written straight to the phone races Bea's backup
    // sync, which likely put it back (S9 once saw Owl Set|Dana Set|Encore Copy). "dana" cannot prove the sender field, since
    // the name Dana Copy Set holds it. The copy is written from a settled Setlists tab, as S8 writes Dana Set.
    await goSetlists();
    await waitShared(["Late Set", "Owl Set", "Dana Set"], "Bea's rows before the Robin copy");
    await s.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
      lib.setlists = [...(lib.setlists || []).filter((each) => each.id !== 910), { id: 910, name: "Encore Copy", songIds: [], copy: { id: "copy-robin-910", canSendOn: true, from: { name: "Robin" } } }];
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    })()`);
    await reloadAt("#/setlists");
    const kept = await s.evaluate<boolean>(`(JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}").setlists || []).some((each) => each.id === 910)`);
    assert.ok(kept, "the Robin copy is still on the phone after the reload");
    await app.until(`${sharedReady} && ${sharedNames}.includes("Encore Copy")`, "Encore Copy from Robin in Shared with me", 15000);
    await typeQuery("robin");
    await app.until(`${sharedNames} === "Encore Copy"`, "search robin -> Encore Copy, by its sender only", 8000);
  });

  assert.deepEqual((await app.errors()).filter((e) => !/Failed to fetch|NetworkError|offline/i.test(e)), [], "no page errors");
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
} finally {
  for (const name of CASES) if (!ran.has(name)) {
    failed += 1;
    console.log(`FAIL ${name}: did not run`);
  }
  await site?.close();
  await api?.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
}

if (failed > 0) {
  console.log(`check:shared-setlists: ${failed} failed`);
  process.exit(1);
}
console.log("check:shared-setlists passed");
