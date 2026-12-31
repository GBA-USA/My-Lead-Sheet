import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { unstable_readConfig } from "wrangler";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { passwordKey } from "../src/password.ts";
import type { LibraryFile } from "../src/types.ts";

/**
 * check:my-songs-per-account — My Songs is kept per account (Terry, Dec 13 2026: `MY_SONGS_PER_ACCOUNT` is "1" in the
 * test and production configs). A second account on a shared phone sees none of the first account's songs or
 * setlists, and a song already on the phone is never lost when the switch turns on: it goes to the first account that
 * backs up here, is hidden from the next one, and stays in leadSheetsLibraryV2 or that account's set-aside entry.
 *
 * The switch is read from worker/wrangler.jsonc (env test), never forced, so turning it off there turns the account
 * switch red. Real Worker (Miniflare) and headless Chrome/Edge (`CHROME`); the app's own storage and backup modules for
 * the phone cases, bundled, over a fake localStorage. Made-up songs, and only the network the check stands in itself.
 * SHOTS=<folder> saves the guest and hold-tip screens at every width, light and dark.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.SHOTS ?? "";
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as LibraryFile;
const SAMPLES = seed.songs.map((song) => song.title);
/** My Songs draws titles A to Z; stored library order stays `SAMPLES`. */
const az = (titles: string[]) => [...titles].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "accent" }));
/** Brian's songs: all a new phone or a new account holds. */
const STARTERS = ["Amazing Grace", "House of the Rising Sun", "Oh! Susanna"];
const SAMPLE_SETLISTS = seed.setlists.map((setlist) => setlist.name);
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"] as const;
const NO_MATCH = "zzqx no such title";
// Written here, not imported, so a change to the words fails this check.
const WORDS = { tip: "Hold for more" };
// The localStorage keys this check reads, written out: src/storage.ts LIBRARY_KEY, LIBRARY_MODE_KEY, LEFT_BY_KEY, SET_ASIDE_KEY, BACKUP_KEY.
const KEYS = {
  library: "leadSheetsLibraryV2",
  mode: "leadSheetsLibraryMode",
  leftBy: "leadSheetsLeftBy",
  setAside: "leadSheetsSetAside",
  backup: "leadSheetsBackupV2",
};
const PASSWORD = "violet tram 42 lantern"; // scripts/app-page.ts passwordPlayer's password

/** Node's own fetch. A phone case swaps in its phone's network; every case and every sign-in starts back on this one. */
const realFetch = globalThis.fetch;

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    globalThis.fetch = realFetch;
  }
}

type App = typeof import("../src/backup.ts") & typeof import("../src/storage.ts");

/** The app's own storage and backup modules, bundled, the way the phone runs them. */
async function loadApp(): Promise<App> {
  const bundle = await build({
    stdin: { contents: `export * from "./src/backup.ts"; export * from "./src/storage.ts";`, resolveDir: root, loader: "ts" },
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

/** A made-up song in the shape scripts/fixtures/seed-15.json keeps, under a new id and title. */
const ownSong = (id: number, title: string) => ({ ...JSON.parse(js(seed.songs[1])), id, title });
const titleOf = (item: { title?: string; chordpro?: string }) => item.title ?? /^\{title: (.*)\}$/m.exec(item.chordpro ?? "")?.[1] ?? "";

const configured = unstable_readConfig({ config: "worker/wrangler.jsonc", env: "test" }).vars.MY_SONGS_PER_ACCOUNT;
const MY_SONGS_PER_ACCOUNT = typeof configured === "string" ? configured : "";
console.log(`     worker/wrangler.jsonc env.test MY_SONGS_PER_ACCOUNT = ${js(MY_SONGS_PER_ACCOUNT)}`);

const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
if (!existsSync(chrome)) {
  console.log(`FAIL no Chrome at ${chrome}; set CHROME`);
  process.exit(1);
}

let apiBase = "";
const site = await openSite(root, "check-my-songs-per-account", () => apiBase, ["--disable-popup-blocking"], { showHoldTip: true });
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT, ACCOUNT_REQUIRED: "1" });
apiBase = base;
const app = await loadApp();

type Player = Awaited<ReturnType<typeof passwordPlayer>>;
type Net = "up" | "down" | ((path: string, init?: RequestInit) => Promise<Response>);

/** A phone signed in to `player` with a fresh session, as typing the password on it does. */
async function session(player: Player) {
  const phone = new Phone(base);
  const call = phone.call.bind(phone);
  phone.call = (path, body, headers = {}) => call(path, body, { origin, ...headers });
  const { salt } = (await phone.call("/api/auth/password/salt", { handle: player.handle })).body as { salt: string };
  const signed = await phone.call("/api/auth/password/sign-in", { handle: player.handle, key: await passwordKey(PASSWORD, salt) });
  assert.equal(signed.status, 200, `${player.name} signs in (${js(signed.body)})`);
  return phone;
}

/** One phone: its localStorage, the session it holds, and its network. */
class Device {
  readonly store = new FakeStorage();
  readonly agent: string;
  phone: Phone | null = null;
  net: Net = "up";
  /** The backup row keys each /api/backup request sent. */
  sent: string[][] = [];
  constructor(agent: string) {
    this.agent = agent;
  }
  use() {
    Object.defineProperty(globalThis, "localStorage", { value: this.store, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: { userAgent: this.agent }, configurable: true });
    globalThis.fetch = async (input, init) => {
      const path = String(input);
      if (path.includes("/api/backup"))
        this.sent.push((JSON.parse(String(init?.body ?? "{}")).changes ?? []).map((change: { key: string }) => change.key));
      if (this.net === "down") throw new TypeError("Failed to fetch");
      if (typeof this.net === "function") return this.net(path, init);
      const headers = { ...(init?.headers as Record<string, string>), origin, ...(this.phone?.cookie ? { cookie: this.phone.cookie } : {}) };
      return realFetch(new URL(path, base), { ...init, headers });
    };
    return app;
  }
  /** Makes this the phone of an existing player: it holds the 15 songs and 2 setlists the app shipped until Dec 2026. */
  existing() {
    this.store.setItem(KEYS.library, app.withOwnLibraryItems(js(seed), new Map()));
    return this;
  }
  async signIn(player: Player) {
    globalThis.fetch = realFetch;
    this.phone = await session(player);
    this.use().backupOn(player.userId);
    const result = await this.use().syncBackup();
    assert.ok(result.ok, `${player.name}'s sign-in sync went through (${js(result)})`);
  }
  async signOut() {
    this.use().backupOff();
    globalThis.fetch = realFetch;
    if (this.phone) await this.phone.call("/api/auth/sign-out", {});
    this.phone = null;
  }
  library() {
    return this.use().loadLibrary();
  }
  titles() {
    return this.library().songs.map((song) => song.title);
  }
  setlists() {
    return this.library().setlists.map((setlist) => setlist.name);
  }
  /** Own songs and setlists as stored in leadSheetsLibraryV2, one value per backup row key. */
  items() {
    return this.use().ownLibraryItems(this.store.getItem(KEYS.library));
  }
  /** Where a song titled `title` is kept on this phone: in the library, in an account's set-aside entry, or nowhere. */
  keptAt(title: string): string[] {
    const at: string[] = [];
    for (const value of this.items().values()) if (titleOf(JSON.parse(value).item) === title) at.push(KEYS.library);
    for (const [key, raw] of this.store.map) {
      if (!key.startsWith(`${KEYS.setAside}.`)) continue;
      for (const value of Object.values(JSON.parse(raw) as Record<string, string>)) if (titleOf(JSON.parse(value).item ?? {}) === title) at.push(key);
    }
    return at;
  }
  /** The value `account`'s set-aside entry holds for `key`. */
  setAsideValue(account: string, key: string): string | undefined {
    return (JSON.parse(this.store.getItem(`${KEYS.setAside}.${account}`) ?? "{}") as Record<string, string>)[key];
  }
}

/** The account's backup as the server holds it: own song and setlist titles by row key. */
async function backupRows(phone: Phone) {
  const reply = await realFetch(new URL("/api/backup", base), {
    method: "POST",
    headers: { "content-type": "application/json", origin, "x-song-shape": "chordpro", cookie: phone.cookie },
    body: js({ since: 0, changes: [] }),
  });
  assert.equal(reply.status, 200, "the backup read answers");
  const { rows } = (await reply.json()) as { rows: { key: string; value: string | null }[] };
  const named = (prefix: string) =>
    rows
      .filter((row) => row.key.startsWith(prefix) && row.value !== null)
      .map((row) => [row.key, titleOf(JSON.parse(row.value!).item) || (JSON.parse(row.value!).item?.name ?? "")]);
  return { songs: Object.fromEntries(named("leadSheetsSong.")), setlists: Object.fromEntries(named("leadSheetsSetlist.")) };
}

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
const android = "Mozilla/5.0 (Linux; Android 15; Pixel 9)";
/** A sample song as the app loads it, without its id: the body each made-up song is added with. */
const SONG = (() => {
  const song: Partial<ReturnType<App["loadLibrary"]>["songs"][number]> = { ...new Device(android).existing().library().songs[1] };
  delete song.ref;
  delete song.id;
  return song as Omit<ReturnType<App["loadLibrary"]>["songs"][number], "ref" | "id">;
})();

/** The phone cases, each on its own phone with its own accounts. */
async function phoneCases() {
  // ---- account switch: A's song and setlist never show to B on the same phone, and come back to A byte for byte
  const al = await passwordPlayer(base, origin, "Al Bass", "albass");
  const bea = await passwordPlayer(base, origin, "Bea Drums", "beadrums");
  await check(
    "account switch: A saves a song and a setlist and signs out; B signs in on the same phone and sees none of them; A signs in again and both are back, same bytes",
    async () => {
      assert.deepEqual(new Device(iphone).titles(), STARTERS, "a new phone lists the three starter songs");
      const shared = new Device(iphone).existing();
      assert.deepEqual(shared.titles(), SAMPLES, "an existing player's phone lists its 15 songs");
      await shared.signIn(al);
      const songId = shared.use().addOwnSong({ ...SONG, title: "Lantern Road" });
      assert.ok(songId !== null, "A's song is saved");
      const setlistId = shared.use().addOwnSetlist({ name: "Friday Lanterns", songIds: [songId] });
      assert.ok(setlistId !== null, "A's setlist is saved");
      assert.ok((await shared.use().syncBackup()).ok, "A's backup sync went through");
      const songKey = `leadSheetsSong.${songId}`;
      const setlistKey = `leadSheetsSetlist.${setlistId}`;
      const bytes = { song: shared.items().get(songKey), setlist: shared.items().get(setlistKey) };
      assert.ok(bytes.song && bytes.setlist, "both are in leadSheetsLibraryV2");
      const alRows = await backupRows(shared.phone!);
      // Rule flip (starter-songs-swap): the 15 songs and 2 setlists of an existing account are its own, so its backup holds them too.
      assert.deepEqual(Object.values(alRows.songs).sort(), [...SAMPLES, "Lantern Road"].sort(), `A's backup holds A's 15 songs and A's own (${js(alRows.songs)})`);
      assert.deepEqual(Object.values(alRows.setlists).sort(), [...SAMPLE_SETLISTS, "Friday Lanterns"].sort(), `and A's setlists (${js(alRows.setlists)})`);

      await shared.signOut();
      // B's account is new on this phone, so it is given the starter songs, as src/account.tsx does before backup turns on.
      shared.use().giveStarters(bea.userId);
      await shared.signIn(bea);
      for (const load of [1, 2, 3]) {
        assert.deepEqual(shared.titles(), STARTERS, `B's My Songs is the three starter songs only, load ${load}`);
        assert.deepEqual(shared.setlists(), [], `B has no setlists, load ${load}`);
      }
      const beaRows = await backupRows(shared.phone!);
      assert.deepEqual([Object.values(beaRows.songs), beaRows.setlists], [STARTERS, {}], `B's backup took none of A's rows (${js(beaRows)})`);

      await shared.signOut();
      await shared.signIn(al);
      assert.deepEqual(shared.titles(), [...SAMPLES, "Lantern Road"], "A's My Songs has A's song again");
      assert.deepEqual(shared.setlists(), [...SAMPLE_SETLISTS, "Friday Lanterns"], "A's Setlists has A's setlist again");
      assert.equal(shared.items().get(songKey), bytes.song, "the song's stored bytes are the same");
      assert.equal(shared.items().get(setlistKey), bytes.setlist, "the setlist's stored bytes are the same");
      const back = shared.library().setlists.find((setlist) => setlist.name === "Friday Lanterns");
      assert.deepEqual(back?.songRefs, [shared.use().localRef(songId)], "and the setlist still holds the song");
      await shared.signOut();
    },
  );

  // ---- songs before the switch: no mode key and no owner mark, kept for the first account, never deleted
  const cy = await passwordPlayer(base, origin, "Cy Keys", "cykeys");
  const dee = await passwordPlayer(base, origin, "Dee Horns", "deehorns");
  await check(
    "songs before the switch: kept for the first account that signs in, hidden from the second, and still in storage after both sign out",
    async () => {
      // Dee's own phone backs up a song under id 30, so Dee's backup writes the same key on the shared phone.
      const deeOwn = new Device(android);
      deeOwn.library();
      const stored = JSON.parse(deeOwn.store.getItem(KEYS.library)!);
      stored.songs.push(ownSong(30, "Dee's Waltz"));
      deeOwn.store.setItem(KEYS.library, js(stored));
      await deeOwn.signIn(dee);
      // Rule flip (signin-move-songs): song 30 was made before Dee's account, so Dee taps Move them before it backs up.
      assert.ok(deeOwn.use().movePhoneSongs() && (await deeOwn.use().syncBackup()).ok, "Dee taps Move them for the song made before the account");
      assert.deepEqual(Object.values((await backupRows(deeOwn.phone!)).songs), ["Dee's Waltz"], "Dee's backup holds Dee's song 30");

      const old = new Device(iphone).existing();
      old.library();
      const before = JSON.parse(old.store.getItem(KEYS.library)!);
      before.songs.push(ownSong(30, "Porch Swing"), ownSong(31, "Old Mill Road"));
      old.store.setItem(KEYS.library, js(before));
      assert.equal(old.store.getItem(KEYS.mode), null, "the phone has no mode key");
      assert.equal(old.store.getItem(KEYS.leftBy), null, "and no owner mark");
      assert.deepEqual(old.titles(), [...SAMPLES, "Porch Swing", "Old Mill Road"], "before anyone signs in, both old songs list");
      const bytes = { 30: old.items().get("leadSheetsSong.30")!, 31: old.items().get("leadSheetsSong.31")! };

      await old.signIn(cy);
      // Rule flip (signin-move-songs): the first account is asked, and the old songs are kept for it after Move them.
      assert.deepEqual(old.use().waitingOnPhone(), { songs: 2, setlists: 0 }, "the first account to sign in is asked about both old songs");
      assert.ok(old.use().movePhoneSongs() && (await old.use().syncBackup()).ok, "it taps Move them");
      assert.deepEqual(old.titles(), [...SAMPLES, "Porch Swing", "Old Mill Road"], "the first account to sign in keeps both old songs after Move them");
      assert.deepEqual(Object.values((await backupRows(old.phone!)).songs).sort(), [...SAMPLES, "Old Mill Road", "Porch Swing"].sort(), "and its backup holds them beside its 15 songs");

      await old.signOut();
      assert.deepEqual(old.titles(), [], "signed out after a sign-in, My Songs lists none of the account's songs, its 15 included");
      for (const title of ["Porch Swing", "Old Mill Road"])
        assert.deepEqual(old.keptAt(title), [KEYS.library], `${title} is still in leadSheetsLibraryV2`);

      await old.signIn(dee);
      for (const load of [1, 2, 3])
        assert.deepEqual(old.titles(), ["Dee's Waltz"], `the second account sees only its own song, load ${load}`);
      assert.deepEqual(Object.values((await backupRows(old.phone!)).songs), ["Dee's Waltz"], "and its backup took neither old song");
      assert.deepEqual(
        old.keptAt("Porch Swing"),
        [`${KEYS.setAside}.${cy.userId}`],
        "song 30 moved to the first account's set-aside entry when Dee's song took its key",
      );
      assert.deepEqual(old.keptAt("Old Mill Road"), [KEYS.library], "song 31 is still in leadSheetsLibraryV2");

      await old.signOut();
      assert.deepEqual(old.titles(), [], "both signed out: neither account's songs");
      assert.deepEqual(old.keptAt("Porch Swing"), [`${KEYS.setAside}.${cy.userId}`], "song 30 is still in the set-aside entry");
      assert.deepEqual(old.keptAt("Old Mill Road"), [KEYS.library], "song 31 is still in leadSheetsLibraryV2");
      assert.equal(old.setAsideValue(cy.userId, "leadSheetsSong.30"), bytes[30], "the set-aside song 30 is byte for byte the old one");
      assert.equal(old.items().get("leadSheetsSong.31"), bytes[31], "song 31 in leadSheetsLibraryV2 is byte for byte the old one");

      await old.signIn(cy);
      assert.deepEqual(old.titles(), [...SAMPLES, "Porch Swing", "Old Mill Road"], "the first account signs in again and both old songs are back");
      assert.equal(old.items().get("leadSheetsSong.30"), bytes[30], "song 30 is back in leadSheetsLibraryV2, same bytes");
      assert.equal(old.items().get("leadSheetsSong.31"), bytes[31], "song 31, same bytes");
      await old.signOut();
    },
  );

  // ---- offline save
  const eve = await passwordPlayer(base, origin, "Eve Strings", "evestrings");
  await check("offline save: signed in and offline, an added song shows and is stored; back online it syncs once, with no duplicate", async () => {
    const phone = new Device(android).existing();
    await phone.signIn(eve);
    phone.net = "down";
    const id = phone.use().addOwnSong({ ...SONG, title: "Night Bus" });
    assert.ok(id !== null, "the song is saved offline");
    const key = `leadSheetsSong.${id}`;
    assert.ok(phone.titles().includes("Night Bus"), "it shows offline");
    const offline = await phone.use().syncBackup();
    assert.equal(offline.ok, false, "the offline sync does not go through");
    assert.equal(offline.problem, "offline", `and says offline (${js(offline)})`);
    assert.equal(phone.use().backupAccount(), eve.userId, "the phone stays signed in");
    assert.deepEqual(
      phone.titles().filter((title) => title === "Night Bus"),
      ["Night Bus"],
      "it still shows, once",
    );
    assert.ok(phone.items().has(key), "and it is in leadSheetsLibraryV2");

    phone.net = "up";
    phone.sent = [];
    assert.ok((await phone.use().syncBackup()).ok, "back online the sync goes through");
    assert.ok((await phone.use().syncBackup()).ok, "and a second sync too");
    assert.ok((await phone.use().syncBackup({ onlyIfChanged: true })).ok, "and the idle sync");
    assert.equal(phone.sent.filter((keys) => keys.includes(key)).length, 1, `the song was sent once (${js(phone.sent)})`);
    const rows = await backupRows(phone.phone!);
    assert.deepEqual(Object.values(rows.songs).sort(), [...SAMPLES, "Night Bus"].sort(), `the backup holds it once, beside the 15 songs (${js(rows.songs)})`);
    assert.deepEqual(phone.titles(), [...SAMPLES, "Night Bus"], "and My Songs lists it once");
    await phone.signOut();
  });

  // ---- backup fails: 500 or a timeout keeps every song
  const fay = await passwordPlayer(base, origin, "Fay Flute", "fayflute");
  await check("backup fails: when the backup call answers 500 or times out, every song stays on the phone and shows", async () => {
    const phone = new Device(iphone).existing();
    await phone.signIn(fay);
    const synced = phone.use().addOwnSong({ ...SONG, title: "Harbor Lights" });
    assert.ok((await phone.use().syncBackup()).ok, "the first song is backed up");
    const unsent = phone.use().addOwnSong({ ...SONG, title: "Late Train" });
    const want = [...SAMPLES, "Harbor Lights", "Late Train"];
    const keys = [`leadSheetsSong.${synced}`, `leadSheetsSong.${unsent}`];
    const allKept = (when: string) => {
      assert.deepEqual(phone.titles(), want, `every song shows ${when}`);
      for (const key of keys) assert.ok(phone.items().has(key), `${key} is stored ${when}`);
      assert.equal(phone.use().backupAccount(), fay.userId, `the phone stays signed in ${when}`);
    };

    phone.net = async () => new Response(js({ error: "server-error" }), { status: 500, headers: { "content-type": "application/json" } });
    const refused = await phone.use().syncBackup();
    assert.equal(refused.ok, false, "a 500 fails the sync");
    assert.equal(refused.problem, "failed", `and says failed (${js(refused)})`);
    allKept("after the 500");

    let timedOut: () => void = () => undefined;
    phone.net = () => new Promise<Response>((_, reject) => (timedOut = () => reject(new DOMException("The operation timed out.", "TimeoutError"))));
    const waiting = phone.use().syncBackup();
    await settle(50);
    allKept("while the call hangs");
    timedOut();
    const late = await waiting;
    assert.equal(late.ok, false, "the timed-out sync fails");
    assert.equal(late.problem, "offline", `and says offline (${js(late)})`);
    allKept("after the timeout");

    phone.net = "up";
    assert.ok((await phone.use().syncBackup()).ok, "the next sync goes through");
    assert.deepEqual(
      Object.values((await backupRows(phone.phone!)).songs).sort(),
      [...SAMPLES, "Harbor Lights", "Late Train"].sort(),
      "and the backup holds both beside the 15 songs, once each",
    );
    allKept("after the retry");
    await phone.signOut();
  });
}

// ---- Browser: guest mode, and the Hold for more tip across an account switch

async function screenCases() {
  const page = await appPage(site);
  const songTitles = () => site.evaluate<string[]>(`[...document.querySelectorAll(".song-list .song-title")].map((t) => t.textContent.trim())`);
  const tips = () => site.evaluate<number>(`document.querySelectorAll(".hold-tip").length`);
  const waitForWall = (what: string) =>
    page.until(
      `document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".account-sheet[data-step] .account-close") && !document.querySelector(".shell-header")`,
      what,
      15000,
    );
  const reloadWall = async () => {
    await site.evaluate(`window.__beforeReload = true; location.reload()`);
    await page.until(`!window.__beforeReload`, "the reload");
    await waitForWall("the sign-in wall after the reload");
    await settle(300);
  };
  const storedTitles = async () => {
    const raw = await site.evaluate<string | null>(`localStorage.getItem(${js(KEYS.library)})`);
    const parsed = JSON.parse(raw ?? "{}") as { songs?: { title?: string; chordpro?: string }[] };
    return (parsed.songs ?? []).map(titleOf);
  };
  const size = async (width: number) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = (look: string) => site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };
  const reload = async () => {
    await site.evaluate(`window.__beforeReload = true; location.reload()`);
    await page.until(`!window.__beforeReload`, "the reload");
    await page.until(
      `location.hash === "#/songs" && document.querySelectorAll(".song-list .song-title").length > 0`,
      "My Songs after the reload",
      15000,
    );
    await settle(500);
  };
  const backedUp = () =>
    page.until(
      `(() => { const s = JSON.parse(localStorage.getItem(${js(KEYS.backup)}) ?? "null"); return !!s && s.at != null; })()`,
      "the backup to finish",
      15000,
    );
  const search = (text: string) =>
    site.evaluate(`(() => {
      const input = document.querySelector('input[aria-label="Search songs"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${js(text)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  /** One line of `selector` at every width, light and dark: inside the screen, no sideways scroll, no taller than two of its lines. */
  const oneLineEverywhere = async (selector: string, what: string, extra?: (px: number, look: string) => Promise<void>) => {
    for (const look of THEMES) {
      await theme(look);
      for (const px of WIDTHS) {
        await size(px);
        await settle(150);
        // Lines are counted from the words' own boxes: a word box whose middle is more than half a font size from every
        // line seen so far starts a new line. Borders, padding and a 44 px button do not count as lines.
        const box = await site.evaluate<{ left: number; right: number; lines: number; page: number; view: number } | null>(`(() => {
          const el = document.querySelector(${js(selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const middles = [];
          const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walk.nextNode(); node; node = walk.nextNode()) {
            if (!node.textContent.trim()) continue;
            const half = parseFloat(getComputedStyle(node.parentElement).fontSize) / 2;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
              const middle = rect.top + rect.height / 2;
              if (rect.width > 0 && !middles.some((seen) => Math.abs(seen - middle) <= half)) middles.push(middle);
            }
          }
          return { left: r.left, right: r.right, lines: middles.length, page: document.documentElement.scrollWidth, view: innerWidth };
        })()`);
        assert.ok(box, `${what} is on screen at ${px}px ${look}`);
        assert.ok(box.left >= 0 && box.right <= box.view + 0.5 && box.page <= box.view, `${what} fits at ${px}px ${look} (${js(box)})`);
        assert.equal(box.lines, 1, `${what} is one line at ${px}px ${look} (${js(box)})`);
        await extra?.(px, look);
        await shot(`${what.replace(/\W+/g, "-")}-${px}-${look}`);
      }
    }
    await theme("stage");
    await size(390);
  };

  await site.send("Page.navigate", { url: `${origin}/#/songs` });

  await check(
    "walled new phone: a phone that never signed in sees the sign-in screen with no close button, nothing of My Songs behind it, and keeps its old songs in storage",
    async () => {
      await waitForWall("the sign-in wall on launch");
      await settle(300);
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, "the sign-in wall has no close button");
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".shell-header")`), false, "nothing of the app shows behind the sign-in wall");
      assert.deepEqual(await songTitles(), [], "no My Songs rows show behind the sign-in wall");
      const stored = await site.evaluate<Record<string, string | null>>(
        `(() => Object.fromEntries(${js(Object.values(KEYS))}.map((k) => [k, localStorage.getItem(k)])))()`,
      );
      assert.equal(stored[KEYS.mode], null, "the phone holds no mode key");
      assert.equal(stored[KEYS.backup], null, "and no backup state");
      assert.equal(stored[KEYS.leftBy], null, "and no owner marks");
      // A song kept on this phone from before (no mode key, no owner mark) stays in storage behind the wall.
      await site.evaluate(`(() => {
      const kept = JSON.parse(localStorage.getItem(${js(KEYS.library)}));
      kept.songs.push(${js(ownSong(40, "Porch Light"))});
      localStorage.setItem(${js(KEYS.library)}, JSON.stringify(kept));
    })()`);
      await reloadWall();
      for (const load of [1, 2]) {
        if (load > 1) await reloadWall();
        assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, `the sign-in wall has no close button, load ${load}`);
        assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".shell-header")`), false, `nothing of the app behind the wall, load ${load}`);
        assert.deepEqual(await songTitles(), [], `no My Songs rows behind the wall, load ${load}`);
        assert.deepEqual(await storedTitles(), [...SAMPLES, "Porch Light"], `storage keeps the samples and the phone's own song, load ${load}`);
      }
      for (const look of THEMES) {
        await theme(look);
        for (const px of WIDTHS) {
          await size(px);
          await settle(150);
          const wall = await site.evaluate<{ sheet: boolean; close: boolean; app: boolean; page: number; view: number }>(`(() => {
            const sheet = document.querySelector(".account-sheet[data-step='start']");
            return { sheet: !!sheet, close: !!sheet?.querySelector(".account-close"), app: !!document.querySelector(".shell-header"), page: document.documentElement.scrollWidth, view: innerWidth };
          })()`);
          assert.ok(wall.sheet && !wall.close && !wall.app, `the sign-in wall holds with no close button or app at ${px}px ${look} (${js(wall)})`);
          assert.ok(wall.page <= wall.view + 0.5, `the sign-in wall fits at ${px}px ${look} (${js(wall)})`);
          await shot(`wall-${px}-${look}`);
        }
      }
      await theme("stage");
      await size(390);
    },
  );

  await check(
    "hold tip across an account switch: after A signs out and B signs in, B's My Songs shows the samples, exactly one Hold for more tip above its rows and none of A's songs; a no-match search shows no tip",
    async () => {
      await page.signUp("Al Bass Two");
      // Re-pin (signin-move-songs fix round 1): the phone's songs were made before the account, so A taps Move them on the account screen.
      await page.openMenu();
      await page.pick("Account");
      await page.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the account screen");
      await page.click("Move them", `document.querySelector(".account-sheet[data-step]")`);
      await page.until(`![...document.querySelectorAll(".account-sheet[data-step] button")].some((b) => b.textContent.trim() === "Move them")`, "the songs made before the account to move");
      await page.click("✕", `document.querySelector(".account-sheet[data-step] .account-top")`);
      await page.closeMenu();
      await backedUp();
      await site.evaluate(`(() => {
      const kept = JSON.parse(localStorage.getItem(${js(KEYS.library)}));
      kept.songs.push(${js(ownSong(41, "Al's Tune"))});
      localStorage.setItem(${js(KEYS.library)}, JSON.stringify(kept));
    })()`);
      await reload();
      await backedUp();
      assert.deepEqual(await songTitles(), az([...SAMPLES, "Porch Light", "Al's Tune"]), "A sees the phone's old song and A's own");
      assert.equal(await tips(), 1, "A's My Songs shows the tip");

      await page.openMenu();
      await page.pick("Account");
      await page.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "the account screen");
      await page.click("Sign out");
      await page.until(`!localStorage.getItem(${js(KEYS.backup)})`, "signing out");
      await waitForWall("the sign-in wall after A signs out");
      await site.evaluate(`location.hash = "#/songs"`);
      await reloadWall();
      assert.deepEqual(await songTitles(), [], "signed out after a sign-in, My Songs lists nothing behind the sign-in wall");
      const signedOut = await site.evaluate<string>(`document.body.innerText`);
      for (const title of ["Porch Light", "Al's Tune"]) assert.ok(!signedOut.includes(title), `signed out after a sign-in, ${title} is nowhere on the sign-in wall`);
      await page.signUp("Bea Drums Two");
      await backedUp();
      await reload();
      for (const load of [1, 2]) {
        if (load > 1) await reload();
        assert.deepEqual(await songTitles(), STARTERS, `B's My Songs is the three starter songs only, load ${load}`);
        const shown = await site.evaluate<string>(`document.body.innerText`);
        for (const title of ["Porch Light", "Al's Tune"]) assert.ok(!shown.includes(title), `${title} is nowhere on B's screen, load ${load}`);
        assert.equal(await tips(), 1, `exactly one Hold for more tip, load ${load}`);
      }
      const placed = await site.evaluate<{ words: string; tipBottom: number; rowTop: number; close: { w: number; h: number } } | null>(`(() => {
      const tip = document.querySelector(".hold-tip");
      const row = document.querySelector(".song-list .song-row, .song-list li");
      const close = tip?.querySelector(".hold-tip-close")?.getBoundingClientRect();
      return tip && row && close ? { words: tip.textContent.trim(), tipBottom: tip.getBoundingClientRect().bottom, rowTop: row.getBoundingClientRect().top, close: { w: close.width, h: close.height } } : null;
    })()`);
      assert.ok(placed, "the tip and B's first row are on screen");
      assert.equal(placed.words, WORDS.tip, "the tip says Hold for more");
      assert.ok(placed.tipBottom <= placed.rowTop + 0.5, `the tip sits above B's rows (${js(placed)})`);
      await oneLineEverywhere(".hold-tip", "hold tip on B's My Songs", async (px, look) => {
        const close = await site.evaluate<{ w: number; h: number }>(
          `(() => { const r = document.querySelector(".hold-tip .hold-tip-close").getBoundingClientRect(); return { w: r.width, h: r.height }; })()`,
        );
        assert.ok(close.w >= 44 && close.h >= 44, `the tip's close button is 44 px at ${px}px ${look} (${js(close)})`);
        assert.equal(await tips(), 1, `one tip at ${px}px ${look}`);
      });

      await search(NO_MATCH);
      await page.until(
        `(document.querySelector(".search-empty")?.textContent ?? "").includes("Nothing matches")`,
        "Nothing matches on B's My Songs",
        5000,
      );
      assert.equal(await tips(), 0, "a no-match search on B's My Songs shows no tip");
      await search("");
      await page.until(`document.querySelectorAll(".song-list .song-title").length > 0`, "B's list once the search is cleared", 5000);
      assert.equal(await tips(), 1, "the tip is back above B's rows once the search is cleared");
    },
  );

  await check("the screens raised no errors", async () => {
    assert.deepEqual(await page.errors(), []);
  });
}

try {
  try {
    await phoneCases();
  } finally {
    globalThis.fetch = realFetch;
  }
  await screenCases();
} catch (error) {
  failed += 1;
  console.log(`FAIL the cases could not run: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  globalThis.fetch = realFetch;
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.error(`check:my-songs-per-account failed (${failed})`);
  process.exit(1);
}
console.log(
  "check:my-songs-per-account passed: a second account on a shared phone sees none of the first's songs or setlists, old songs are kept, offline and failed backups keep every song, guest mode is unchanged, and the Hold for more tip survives the switch",
);
