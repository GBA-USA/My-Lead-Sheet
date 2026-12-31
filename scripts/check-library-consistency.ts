import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { LibraryFile } from "../src/types.ts";

/**
 * P3, one library per account, every visit (DataMuse Walk 1 #5, #6). One case per pass condition, named by it.
 *
 * Pure cases run anywhere. The Worker cases start the mls-rooms Worker under Miniflare, and the browser cases also need
 * headless Chrome (`CHROME`), so those two parts run on the box. The switch is the Worker var `MY_SONGS_PER_ACCOUNT`:
 * empty (the default) keeps My Songs per phone, "1" keeps it per account. In both, an account's backup takes only the
 * songs that account made or already holds, never the ones another account left on a shared browser.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as LibraryFile;
const CATALOG = seed.songs.map((song) => song.title);
/** My Songs draws titles A to Z; stored library order stays `CATALOG`. */
const az = (titles: string[]) => [...titles].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "accent" }));
/** Brian's songs: all a new phone or a new account holds. */
const STARTERS = ["Amazing Grace", "House of the Rising Sun", "Oh! Susanna"];

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type App = typeof import("../src/backup.ts") & typeof import("../src/storage.ts") & typeof import("../src/search.ts");

/** The app's own modules, bundled. Each call is a fresh copy, the way a second tab runs its own copy of the app over the same localStorage. */
async function loadApp(): Promise<App> {
  const bundle = await build({
    stdin: { contents: `export * from "./src/backup.ts"; export * from "./src/storage.ts"; export * from "./src/search.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}#${Math.random()}`);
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
}

const useStore = (store: FakeStorage) => Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });

/** A song as `scripts/fixtures/seed-15.json` holds it, under a new id and title: one that passes every check a stored song gets. */
const ownSong = (id: number, title: string, extra: object = {}) => ({ ...JSON.parse(JSON.stringify(seed.songs[1])), id, title, ...extra });

/** A phone of an existing player: it holds the 15 songs the app shipped until Dec 2026. */
function existingPhone(app: App, store = new FakeStorage()) {
  store.setItem("leadSheetsLibraryV2", app.withOwnLibraryItems(JSON.stringify(seed), new Map()));
  return store;
}

/** Puts songs into the stored library the way the app keeps it, then loads it, as the app does on start. */
function storeSongs(app: App, store: FakeStorage, songs: object[]) {
  useStore(store);
  app.loadLibrary();
  const stored = JSON.parse(store.getItem("leadSheetsLibraryV2")!);
  const ids = new Set(songs.map((song) => (song as { id: number }).id));
  stored.songs = [...stored.songs.filter((song: { id: number }) => !ids.has(song.id)), ...songs];
  store.setItem("leadSheetsLibraryV2", JSON.stringify(stored));
  return app.loadLibrary();
}

const titlesOf = (library: { songs: { title: string }[] }) => library.songs.map((song) => song.title);
const REPORTED = ["After Midnight", "Blue Train", "So What", "Tennessee Whiskey"];
const fiftySongs = () => Array.from({ length: 35 }, (_, i) => ownSong(100 + i, REPORTED[i] ?? `Stored Song ${i + 1}`));

const app = await loadApp();

// ---- Pure: condition 1 (where the 50 songs went) and the search the picker uses ----

await check("condition 1, path (b): a stored own song whose key is H shows on no load and is gone from storage after the first", () => {
  const store = new FakeStorage();
  const shown = storeSongs(app, store, [ownSong(30, "Blue Train", { keyRoot: "H" })]);
  assert.ok(!titlesOf(shown).includes("Blue Train"), "the song fails isSong, so the first load leaves it out");
  assert.ok(!(store.getItem("leadSheetsLibraryV2") ?? "").includes("Blue Train"), "and loadLibrary wrote the shorter library back, so no later build can show it");
});

// Rule flip (starter-songs-swap): the build that shipped the catalog erased these 35. Now nothing changes for an existing player.
await check("condition 1, path (c): 35 own songs in a stored library with no seed prints all show beside the catalog, on every load", () => {
  const store = new FakeStorage();
  useStore(store);
  const older = { ...JSON.parse(JSON.stringify(seed)), songs: [...JSON.parse(JSON.stringify(seed.songs)), ...fiftySongs()] };
  store.setItem("leadSheetsLibraryV2", JSON.stringify(older));
  assert.equal(older.songs.length, 50, "the stored library holds 50 songs");
  for (let load = 1; load <= 3; load += 1) assert.deepEqual(titlesOf(app.loadLibrary()), titlesOf(older), `load ${load} shows all 50, once each`);
  assert.deepEqual(JSON.parse(store.getItem("leadSheetsLibraryV2")!).songs, older.songs, "and storage still holds each of the 50 as it was");
});

await check("condition 1, control: the same 50 songs stored the way this build stores them show on every one of three loads", () => {
  const store = existingPhone(app);
  storeSongs(app, store, fiftySongs());
  const counts = [app.loadLibrary(), app.loadLibrary(), app.loadLibrary()].map((library) => library.songs.length);
  assert.deepEqual(counts, [50, 50, 50], "fifty songs, three times");
});

await check("condition 3, pure: the picker's search finds nothing for After in the catalog, and an empty query lists every song", () => {
  const store = existingPhone(app);
  const library = storeSongs(app, store, [ownSong(30, "Night Owl"), ownSong(31, "Owl From Kim", { copy: { id: "copy-kim-1", canSendOn: true, from: { name: "Kim Keys" } } })]);
  assert.deepEqual(app.matchingSongs(library.songs, "After"), [], "no song matches After");
  assert.deepEqual(titlesOf({ songs: app.matchingSongs(library.songs, "") }), [...CATALOG, "Night Owl", "Owl From Kim"], "an empty query lists the catalog, own songs and friend copies");
});

await check("a new phone holds exactly the three starter songs, on every load", () => {
  useStore(new FakeStorage());
  for (let load = 1; load <= 3; load += 1) assert.deepEqual(titlesOf(app.loadLibrary()), STARTERS, `load ${load}`);
});

await check("the switch is on in the test and production configs (Terry, Dec 13 2026): both declare MY_SONGS_PER_ACCOUNT as 1", () => {
  const wrangler = JSON.parse(readFileSync(join(root, "worker", "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""));
  assert.notEqual(wrangler.vars?.MY_SONGS_PER_ACCOUNT, "1", "the top-level config never turns it on");
  for (const env of ["test", "production"]) assert.equal(wrangler.env[env].vars.MY_SONGS_PER_ACCOUNT, "1", `the ${env} config turns it on`);
});

// ---- Worker: condition 2 (the account switch) in both modes, and condition 4 by loads ----

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
const android = "Mozilla/5.0 (Linux; Android 15; Pixel 9)";

async function accountSwitch(perAccount: boolean) {
  const { Phone, TEST_ORIGIN, startApi } = await import("./api-session.ts");
  type PhoneT = InstanceType<typeof Phone>;
  const realFetch = globalThis.fetch;
  const { worker, base } = await startApi(perAccount ? { MY_SONGS_PER_ACCOUNT: "1", ACCOUNT_REQUIRED: "1" } : { ACCOUNT_REQUIRED: "1" });
  const mode = perAccount ? "switch on" : "switch off";

  /** One browser: its localStorage, the session cookie it holds now, and the app it runs. */
  class Device {
    readonly store = new FakeStorage();
    phone: PhoneT;
    readonly agent: string;
    constructor(phone: PhoneT, agent: string) {
      this.phone = phone;
      this.agent = agent;
    }
    use(copy: App = app) {
      useStore(this.store);
      Object.defineProperty(globalThis, "navigator", { value: { userAgent: this.agent }, configurable: true });
      globalThis.fetch = async (path, init) => {
        const headers = { ...(init?.headers as Record<string, string>), origin: TEST_ORIGIN, ...(this.phone.cookie ? { cookie: this.phone.cookie } : {}) };
        return realFetch(new URL(String(path), base), { ...init, headers });
      };
      return copy;
    }
    async signIn(phone: PhoneT, userId: string) {
      this.phone = phone;
      this.use().backupOn(userId);
      const result = await this.use().syncBackup();
      assert.ok(result.ok, `the sign-in sync went through (${js(result)})`);
    }
    /** Makes an account on this phone, as src/account.tsx does: a new account is given its starter songs before backup turns on. */
    async signUp(name: string): Promise<string> {
      const userId: string = (await this.phone.createAccount(name)).body.account.userId;
      this.use().giveStarters(userId);
      await this.signIn(this.phone, userId);
      return userId;
    }
    async signOut() {
      this.use().backupOff();
      await this.phone.call("/api/auth/sign-out", {});
    }
    titles(copy: App = app) {
      return titlesOf(this.use(copy).loadLibrary());
    }
  }

  const titleOfItem = (item: { title?: string; chordpro?: string }) => item.title ?? /^\{title: (.*)\}$/m.exec(item.chordpro ?? "")?.[1] ?? "";

  /** The account's song rows as its backup holds them: title by row key. */
  const songRows = async (phone: PhoneT) => {
    const reply = await realFetch(new URL("/api/backup", base), {
      method: "POST",
      headers: { "content-type": "application/json", origin: TEST_ORIGIN, "x-song-shape": "chordpro", cookie: phone.cookie },
      body: js({ since: 0, changes: [] }),
    });
    const { rows } = (await reply.json()) as { rows: { key: string; value: string | null }[] };
    return {
      songs: Object.fromEntries(rows.filter((row) => row.key.startsWith("leadSheetsSong.") && row.value !== null).map((row) => [row.key, titleOfItem(JSON.parse(row.value!).item)])),
      keys: rows.filter((row) => row.value !== null).map((row) => row.key),
    };
  };

  try {
    const beaPhone = new Device(new Phone(base), android);
    storeSongs(app, beaPhone.store, [ownSong(30, "Bee Song")]);
    const bea = await beaPhone.signUp("Bea Drums");
    // Rule flip (signin-move-songs): Bee Song was made before B's account, so B taps Move them before it backs up.
    assert.ok(beaPhone.use().movePhoneSongs() && (await beaPhone.use().syncBackup()).ok, "B taps Move them for the song made before the account");

    const shared = new Device(new Phone(base), iphone);
    storeSongs(app, shared.store, [ownSong(30, "Night Owl"), ownSong(31, "Owl Two")]);
    shared.use().saveSongData(app.localRef(30), { tempo: 91, timeSignature: "3/4" });
    const alPhone = shared.phone;
    const al = await shared.signUp("Al Bass");
    // Rule flip (signin-move-songs): A's two songs were made on this browser before A's account, so A taps Move them first.
    assert.ok(shared.use().movePhoneSongs() && (await shared.use().syncBackup()).ok, "A taps Move them for the songs made before the account");
    const alRows = await songRows(alPhone);

    await check(`${mode}: account A's first backup holds A's starter songs and the two songs A made on this browser`, () => {
      assert.deepEqual(Object.values(alRows.songs).sort(), [...STARTERS, "Night Owl", "Owl Two"].sort(), js(alRows.songs));
    });

    await check(`${mode}, condition 4: My Songs is the same on three loads and in a second tab while A is signed in`, async () => {
      const tab = await loadApp();
      const loads = [shared.titles(), shared.titles(), shared.titles(), shared.titles(tab)];
      assert.ok(loads.every((titles) => js(titles) === js(loads[0])), `the same list each time (${loads.map((titles) => titles.length).join(", ")})`);
      assert.deepEqual([...loads[0]].sort(), [...STARTERS, "Night Owl", "Owl Two"].sort(), "the three starter songs and A's own songs");
    });

    await shared.signOut();
    const beaOnShared = new Phone(base, beaPhone.phone.authenticator);
    assert.equal((await beaOnShared.signIn()).status, 200, "B signs in on A's browser");
    await shared.signIn(beaOnShared, bea);
    const beaRows = await songRows(beaOnShared);

    await check(`${mode}, condition 2: B's backup holds no leadSheetsSong row A made, and none of A's song settings`, () => {
      assert.deepEqual(Object.values(beaRows.songs).sort(), [...STARTERS, "Bee Song"].sort(), `B's song rows ${js(beaRows.songs)}`);
      assert.ok(!beaRows.keys.some((key) => key.startsWith("leadSheetsSongData.")), `B's backup has no song data row (${js(beaRows.keys)})`);
    });

    await check(`${mode}: B's own song with the same id as A's shows on A's browser, with none of A's song data`, () => {
      const library = shared.use().loadLibrary();
      const thirty = library.songs.find((song) => song.id === 30);
      assert.equal(thirty?.title, "Bee Song", `song 30 is B's (${thirty?.title})`);
      assert.deepEqual(app.loadSongData(thirty!.ref), {}, "A's tempo and time signature for song 30 stay with A's song");
    });

    await beaPhone.use().syncBackup();
    await check(`${mode}: B's own phone pulls none of A's songs after B used A's browser`, () => {
      const titles = beaPhone.titles();
      assert.deepEqual([...titles].sort(), [...STARTERS, "Bee Song"].sort(), "the three starter songs and B's own song");
    });

    if (perAccount) {
      await check("switch on, condition 2: B sees only B's own songs on A's browser, on three loads and in a second tab", async () => {
        const tab = await loadApp();
        const loads = [shared.titles(), shared.titles(), shared.titles(), shared.titles(tab)];
        assert.ok(loads.every((titles) => js(titles) === js(loads[0])), `the same list each time (${loads.map((titles) => titles.length).join(", ")})`);
        assert.deepEqual([...loads[0]].sort(), [...STARTERS, "Bee Song"].sort(), "the three starter songs and B's own song");
      });
    } else {
      await check("switch off: the phone library still shows A's other song to B on the shared browser", () => {
        const titles = shared.titles();
        assert.ok(titles.includes("Owl Two") && titles.includes("Bee Song"), js(titles));
      });
    }

    await shared.signOut();
    if (perAccount) {
      await check("switch on: signed out, the shared browser shows neither account's songs, their starter songs included", () => {
        const loads = [shared.titles(), shared.titles(), shared.titles()];
        assert.deepEqual(loads, [[], [], []]);
      });
    }

    const alAgain = new Phone(base, alPhone.authenticator);
    assert.equal((await alAgain.signIn()).status, 200, "A signs in again on the shared browser");
    await shared.signIn(alAgain, al);
    const alAfter = await songRows(alAgain);

    await check(`${mode}: back on A's browser, A has both songs and A's song data, and A's backup gained no copy and none of B's`, () => {
      assert.deepEqual(Object.values(alAfter.songs).sort(), [...STARTERS, "Night Owl", "Owl Two"].sort(), js(alAfter.songs));
      const library = shared.use().loadLibrary();
      const thirty = library.songs.find((song) => song.id === 30);
      assert.equal(thirty?.title, "Night Owl", `song 30 is A's again (${thirty?.title})`);
      assert.deepEqual(app.loadSongData(thirty!.ref), { tempo: 91, timeSignature: "3/4" }, "with A's tempo and time signature");
      if (perAccount) assert.deepEqual(titlesOf(library).sort(), [...STARTERS, "Night Owl", "Owl Two"].sort(), "and only A's songs");
    });

    await check(`${mode}: B's backup is unchanged after A came back`, async () => {
      assert.deepEqual((await songRows(beaPhone.phone)).songs, beaRows.songs);
    });

    await check(`${mode}: an existing account keeps its 15 songs, own song, ids and setlists, and its backup holds each once`, async () => {
      const olga = new Device(new Phone(base), iphone);
      existingPhone(app, olga.store);
      const olgaId: string = (await olga.phone.createAccount("Olga Keys")).body.account.userId;
      await olga.signIn(olga.phone, olgaId);
      assert.ok(olga.use().addOwnSong(ownSong(0, "Porch Light")), "an own song beside the 15");
      const was = olga.use().loadLibrary();
      assert.ok((await olga.use().syncBackup()).ok && (await olga.use().syncBackup()).ok, "two syncs go through");
      assert.deepEqual(olga.use().loadLibrary(), was, "nothing changes on the phone");
      assert.deepEqual(titlesOf(was), [...CATALOG, "Porch Light"], "the 15 songs and the own song");
      assert.deepEqual(was.setlists.map((setlist) => setlist.name), seed.setlists.map((setlist) => setlist.name), "both setlists");
      const { songs } = await songRows(olga.phone);
      assert.deepEqual(songs, Object.fromEntries(was.songs.map((song) => [`leadSheetsSong.${song.id}`, song.title])), "the backup");
    });
  } finally {
    globalThis.fetch = realFetch;
    await worker.dispose();
  }
}

for (const perAccount of [false, true]) {
  try {
    await accountSwitch(perAccount);
  } catch (error) {
    failed += 1;
    console.log(`FAIL the account-switch cases with the switch ${perAccount ? "on" : "off"} could not run: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---- Browser: condition 3 (the two no-results lines), and conditions 2 and 4 on screen with the switch on ----

const WIDTHS = [344, 390, 820, 884, 1280];

async function onScreen() {
  const { startApi } = await import("./api-session.ts");
  const { appPage, PASSWORD_PEPPER, settle } = await import("./app-page.ts");
  const { openSite } = await import("./chrome.ts");
  let apiBase = "";
  const site = await openSite(root, "check-library-consistency", () => apiBase, ["--disable-popup-blocking"]);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT: "1", ACCOUNT_REQUIRED: "1" });
  apiBase = base;
  try {
    const page = await appPage(site);
    await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => { window.__api = 0; const next = window.fetch; window.fetch = (input, init) => { if (String(input?.url ?? input).includes("/api/")) window.__api += 1; return next(input, init); }; })();`,
    });
    const width = (px: number) => site.send("Emulation.setDeviceMetricsOverride", { width: px, height: 844, deviceScaleFactor: 2, mobile: px < 800 });
    const songList = `[...document.querySelectorAll(".song-list .song-title")].map((t) => t.textContent.trim())`;
    const listed = () => site.evaluate<string[]>(songList);
    const reload = async () => {
      await site.evaluate(`window.__beforeReload = true; location.reload()`);
      await page.until(`!window.__beforeReload`, "the reload");
      await page.until(`location.hash === "#/songs" && document.querySelectorAll(".song-list .song-title").length > 0`, "My Songs after the reload", 15000);
      await settle(500);
      return listed();
    };
    /** A second tab on the same origin, opened from this one, read once My Songs is on it. */
    const secondTab = () =>
      site.evaluate<string[]>(`new Promise((done) => {
        const tab = window.open(location.origin + "/#/songs", "_blank");
        const read = () => [...(tab.document?.querySelectorAll(".song-list .song-title") ?? [])].map((t) => t.textContent.trim());
        let tries = 0;
        const poll = () => { const titles = read(); if (titles.length > 0 || tries++ > 150) { setTimeout(() => { const last = read(); tab.close(); done(last); }, 500); } else setTimeout(poll, 100); };
        poll();
      })`);
    const backedUp = () => page.until(`(() => { const s = JSON.parse(localStorage.getItem("leadSheetsBackupV2") ?? "null"); return !!s && s.at != null; })()`, "the backup to finish", 15000);
    const fitsEverywhere = async (selector: string, words: string) => {
      for (const px of WIDTHS) {
        await width(px);
        await settle(300);
        const box = await site.evaluate<{ text: string; left: number; right: number; height: number; page: number; view: number } | null>(`(() => {
          const el = document.querySelector(${js(selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return { text: el.textContent.trim(), left: r.left, right: r.right, height: r.height, page: document.documentElement.scrollWidth, view: innerWidth };
        })()`);
        assert.ok(box, `the line is on screen at ${px}px`);
        assert.equal(box.text, words, `the words at ${px}px`);
        assert.ok(box.height > 0 && box.left >= 0 && box.right <= box.view + 0.5 && box.page <= box.view, `the line fits at ${px}px (${js(box)})`);
      }
      await width(390);
    };

    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await page.until(`!!localStorage.getItem("leadSheetsLibraryV2") && (document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" || !!document.querySelector(".shell-header"))`, "the app to boot", 15000);
    await site.evaluate(`(() => {
      const stored = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
      stored.songs.push(${js(ownSong(30, "Night Owl"))}, ${js(ownSong(31, "Owl From Kim", { copy: { id: "copy-kim-1", canSendOn: true, from: { name: "Kim Keys" } } }))});
      localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(stored));
    })()`);
    await page.signUp("Al Bass");
    // Re-pin (signin-move-songs fix round 1): Night Owl and Owl From Kim were made before the account, so A taps Move them on the account screen.
    await page.openMenu();
    await page.pick("Account");
    await page.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the account screen");
    await page.click("Move them", `document.querySelector(".account-sheet[data-step]")`);
    await page.until(`![...document.querySelectorAll(".account-sheet[data-step] button")].some((b) => b.textContent.trim() === "Move them")`, "the songs made before the account to move");
    await page.click("✕", `document.querySelector(".account-sheet[data-step] .account-top")`);
    await page.closeMenu();
    await backedUp();
    await reload();

    await check("condition 3b: My Songs search shows Nothing matches \"After\" with the query, and the line fits at every width", async () => {
      await site.evaluate(`document.querySelector('input[aria-label="Search songs"]').focus()`);
      await site.send("Input.insertText", { text: "After" });
      await page.until(`(document.querySelector(".search-empty")?.textContent ?? "").trim().length > 0`, "the no-results line");
      await fitsEverywhere(".search-empty", 'Nothing matches "After"');
    });

    await check("switch on, condition 4: My Songs shows the same songs on three reloads and in a second tab while A is signed in", async () => {
      const loads = [await reload(), await reload(), await reload(), await secondTab()];
      assert.ok(loads.every((titles) => js(titles) === js(loads[0])), `the same list each time (${loads.map((titles) => titles.length).join(", ")})`);
      assert.deepEqual(loads[0], az([...CATALOG, "Night Owl", "Owl From Kim"]), "the catalog, A's own song and A's friend copy");
    });

    const bandId = await site.evaluate<string>(
      `fetch("/api/bands/create", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ name: "The Night Owls" }))} }).then((r) => r.json()).then((b) => b.bandId)`,
    );
    const bandPage = `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
    const openPicker = async () => {
      await page.click("+ Add songs", bandPage);
      await page.until(`!!${bandPage}.querySelector(".band-library-pick")`, "the picker");
    };

    await check("condition 3a: the band Add songs picker shows No songs match \"After\" with no server call, and the line fits at every width", async () => {
      await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=songs`)}`);
      await page.until(`${bandPage}?.textContent.includes("Band songs stay here.")`, "the band's Songs section", 15000);
      await openPicker();
      const calls = await site.evaluate<number>("window.__api");
      await page.type("Find a song", "After");
      await page.until(`(${bandPage}.querySelector(".band-library-pick .account-note")?.textContent ?? "").trim().length > 0`, "the no-results line");
      await fitsEverywhere(".band-library-pick .account-note", 'No songs match "After"');
      assert.equal(await site.evaluate<number>("window.__api"), calls, "typing in the picker calls no API");
      assert.equal(await site.evaluate<number>(`${bandPage}.querySelectorAll(".band-library-pick-row").length`), 0, "and lists no rows");
      await page.click("Cancel", bandPage);
    });

    await check("condition 3a: with no query the picker lists the catalog, A's own song and A's friend copy", async () => {
      await openPicker();
      const rows = await site.evaluate<string[]>(`[...${bandPage}.querySelectorAll(".band-library-pick-row")].map((b) => b.firstChild.textContent.trim())`);
      assert.deepEqual(rows, az([...CATALOG, "Night Owl", "Owl From Kim"]), js(rows));
      assert.equal(await site.evaluate<boolean>(`!!${bandPage}.querySelector(".band-library-pick .account-note")`), false, "and no no-results line");
      await page.click("Cancel", bandPage);
    });

    await site.evaluate(`location.hash = "#/songs"`);
    await page.openMenu();
    await page.pick("Account");
    await page.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the account screen");
    await page.click("Sign out");
    await page.until(`!localStorage.getItem("leadSheetsBackupV2")`, "signing out");
    await check("switch on: signed out, the shared browser shows the sign-in screen and neither account's songs", async () => {
      const checkWall = async (when: string) => {
        await page.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, `the sign-in sheet ${when}`, 15000);
        assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, `${when}: the sign-in wall has no close button`);
        assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".shell-header")`), false, `${when}: nothing of the app shows behind the wall`);
        const shown = await site.evaluate<string>(`document.body.innerText`);
        assert.equal(shown.includes("Night Owl"), false, `${when}: none of A's songs show on the page`);
        assert.equal(shown.includes("Owl From Kim"), false, `${when}: none of A's friend copies show on the page`);
      };
      await checkWall("after sign-out");
      await site.evaluate(`window.__beforeReload = true; location.reload()`);
      await page.until(`!window.__beforeReload`, "the signed-out reload");
      await checkWall("after reload");
    });
    await page.signUp("Bea Drums");
    await backedUp();

    await check("switch on, conditions 2 and 4: after A signs out and B signs in on the same browser, B's My Songs has none of A's songs on three reloads and in a second tab", async () => {
      const loads = [await reload(), await reload(), await reload(), await secondTab()];
      assert.ok(loads.every((titles) => js(titles) === js(loads[0])), `the same list each time (${loads.map((titles) => titles.length).join(", ")})`);
      // Rule flip (starter-songs-swap): B's account is new, so it holds the three starter songs and not A's 15.
      assert.deepEqual(loads[0], STARTERS, js(loads[0]));
    });

    await check("the screens raised no errors", async () => {
      assert.deepEqual(await page.errors(), []);
    });
  } finally {
    await site.close();
    await worker.dispose();
  }
}

const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
try {
  if (!existsSync(chrome)) throw new Error(`no Chrome at ${chrome}; set CHROME`);
  await onScreen();
} catch (error) {
  failed += 1;
  console.log(`FAIL the browser cases could not run: ${error instanceof Error ? error.message : String(error)}`);
}

await sleep(0);
if (failed > 0) {
  console.error(`check:library-consistency failed (${failed})`);
  process.exit(1);
}
console.log("check:library-consistency passed: where the 50 songs went, no song crosses accounts on a shared browser with the switch off or on, the two no-results lines, and the same My Songs on every load");
