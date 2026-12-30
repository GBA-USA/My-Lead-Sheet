import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { unstable_readConfig } from "wrangler";
import { passwordKey } from "../src/password.ts";
import type { LibraryFile, SongContent } from "../src/types.ts";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:starter-library — a new player starts with the three songs of data/starter-songs.json, as songs of their own. A
 * player from before that keeps the 15 songs and 2 setlists the app used to ship, as songs of their own, and gets no
 * starter song (Terry, Dec 30 2026). The 15 charts are in no file the app ships.
 *
 * An existing phone here is made by the real build it ran, 86dc49e6, read from git. The phones talk to the real Worker
 * (Miniflare). The seeded loop runs 500 existing phones against a stand-in room that refuses a stale change the way
 * worker/room-backup.ts does, and prints the failing seed. The screens run in headless Chrome (`CHROME`). SHOTS=<folder>
 * saves My Songs and Setlists for a new and an existing player at every width.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const read = (path: string) => readFileSync(join(root, path), "utf8");
const SHOTS = process.env.SHOTS ?? "";
const PHONES = Number(process.env.STARTER_LIBRARY_PHONES ?? 500);
/** `phones`, `loop` or `app` runs that part alone, so the three can run side by side; the check runs them all. */
const PART = process.env.STARTER_LIBRARY_PART ?? "";
/** The last build that shipped the 15 songs, and the bytes of its main script (vite build, Dec 30 2026). */
const LAST_WITH_15 = "86dc49e6ab3aefcc4b50843a3e84363fc287735e";
const MAIN_SCRIPT_THEN = 869_135;
const old = JSON.parse(read("scripts/fixtures/seed-15.json")) as LibraryFile;
const starters = (JSON.parse(read("data/starter-songs.json")) as { songs: (SongContent & { starterKey: string })[] }).songs;
const OLD_TITLES = old.songs.map((song) => song.title);
const NEW_TITLES = ["Amazing Grace", "House of the Rising Sun", "Oh! Susanna"];
const PASSWORD = "violet tram 42 lantern"; // scripts/app-page.ts passwordPlayer's password
const LIBRARY = "leadSheetsLibraryV2";
const BACKUP = "leadSheetsBackupV2";
const SONG_ROW = /^leadSheetsSong\.\d+$/;

const NAMES = {
  plainSwap: "plain swap, no migration: the build before, with its song file swapped, opens an existing phone and keeps 0 of its 15 songs and 0 of its 2 setlists",
  signedOut: "new phone, signed out: exactly the three starter songs, no setlist, each can be edited and deleted, and a deleted one stays deleted after a reload",
  newAccount: "new account on a clean phone: exactly the three starter songs, and the first backup holds them",
  secondPhone: "new account, second phone, reload, sign out and in: still exactly 3; a deleted starter stays deleted on both phones",
  deletedFirst: "a starter deleted before the account was made is not given again",
  secondNew: "a second new account on the same phone gets its own three starters, and the first account's edited one is still its own",
  newAfterOld: "a new account made on a phone where an existing account took the 15 as its own starts with the three, and the existing one still has its 15",
  newToOld: "a signed-out phone with untouched starters signs in to an existing account: its songs only, no ask, and no starter is backed up",
  keptWork: "a signed-out phone whose player edited one starter and put another in a setlist signs in to an existing account: Move them brings both and the setlist, whole",
  newToNew: "a signed-out phone with starters signs in to an account that has them: still 3, no copies",
  stored: "existing phone, signed out: the stored library is not rewritten, and the 15 songs, 2 setlists, own songs and song settings read as before",
  oldDeletes: "existing phone, signed out: an old song and an old setlist can be edited and deleted, and stay so after a reload",
  backedUp: "existing account: same songs, ids, setlists and song settings, no starters; the next backup carries the 15 songs and 2 setlists, and a new phone gets the same library once",
  cutOff: "existing account, cut off before the 15 are backed up: offline, a reload, a sign-out or a lost reply loses none, and the next sync backs each up once",
  oldPhoneNewAccount: "existing signed-out phone makes an account: it keeps the 15 and gets no starters",
  edited: "an edited old song and a renamed old setlist keep the edit on both phones, once",
  twoBuilds: "two phones on one account, one still on the build before: after both sync nothing is lost or doubled, then the old one updates",
  deletedOld: "an old song and an old setlist deleted on one phone stay deleted on the account's other existing phone and after a sign-out",
  shared: "two existing accounts on one phone: each keeps the 15 as its own, and neither sees the other's edit or delete",
  newOnOldPhone: "a new account signs in on an existing signed-out phone: still 3, and the phone's 15 songs wait for Move them",
  damaged: "a missing, empty or unreadable library: the app opens, the account's backup keeps every song and brings them back, and the unreadable text is kept",
  loop: `seeded loop: ${PHONES} existing phones move over once: a second and third open and sync change nothing, no song, setlist or setting is lost, and none is doubled`,
  worker: "the Worker: two existing players may each share the same old chart, and two new players the same starter chart, even holding a Private copy from the other",
  prints: "the Worker's fixed prints are the prints of the 15 old charts",
  files: "no built file holds any of the 15 old titles, and there is no data/library.json among them",
  imports: "no file in src/ or worker/ names data/library.json, and the file is gone",
  size: `the main script is no bigger than before (${MAIN_SCRIPT_THEN} bytes)`,
  newScreen: "on screen: a new player who makes an account sees the three starter songs, and each opens with Edit and Delete",
  oldScreen: "on screen: an existing player sees the 15 songs and both setlists, and a setlist naming a missing song says so",
  screens: "on screen: My Songs and Setlists fit at 360, 390, 768, 1024 and 1280 px, light and dark, for a new and an existing player",
  noErrors: "on screen: no page raised an error",
};

const realFetch = globalThis.fetch;
let failed = 0;
let ran = 0;
async function check(name: string, run: () => Promise<void> | void) {
  ran += 1;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${(error instanceof Error ? error.message : String(error)).slice(0, 900)}`);
  } finally {
    globalThis.fetch = realFetch;
  }
}

type App = typeof import("../src/backup.ts") & typeof import("../src/storage.ts");
/** What the change adds, read by name so the check runs, red by name, on a build without it. */
type Next = App & { giveStarters?: (account: string) => void };

async function loadApp(folder: string, library?: string): Promise<Next> {
  const bundle = await build({
    stdin: { contents: `export * from "./src/backup.ts"; export * from "./src/storage.ts";`, resolveDir: folder, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "silent",
    plugins: library === undefined ? [] : [{ name: "swap", setup: (on) => on.onLoad({ filter: /library\.json$/ }, () => ({ contents: library, loader: "json" })) }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}#${Math.random()}`);
}

const oldTree = mkdtempSync(join(tmpdir(), "mls-last-with-15-"));
execFileSync("tar", ["-x"], { cwd: oldTree, input: execFileSync("git", ["archive", "--format=tar", LAST_WITH_15, "src", "data"], { cwd: root, maxBuffer: 1 << 28 }) });
const next = await loadApp(root);
const before = await loadApp(oldTree);
const swapped = await loadApp(oldTree, js({ ...old, songs: starters.map(({ starterKey: _key, ...song }, at) => ({ ...song, id: at + 1 })), setlists: [] }));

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

const configured = unstable_readConfig({ config: "worker/wrangler.jsonc", env: "test" }).vars.MY_SONGS_PER_ACCOUNT;
const MY_SONGS_PER_ACCOUNT = typeof configured === "string" ? configured : "";
const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
if (!existsSync(chrome)) {
  console.log(`FAIL no Chrome at ${chrome}; set CHROME`);
  process.exit(1);
}
let apiBase = "";
const site = await openSite(root, "check-starter-library", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT });
apiBase = base;

type Player = Awaited<ReturnType<typeof passwordPlayer>>;
let people = 0;
const player = () => passwordPlayer(base, origin, `Player ${(people += 1)}`, `starterplayer${people}`);

async function session(who: Player) {
  const phone = new Phone(base);
  const call = phone.call.bind(phone);
  phone.call = (path, body, headers = {}) => call(path, body, { origin, ...headers });
  const { salt } = (await phone.call("/api/auth/password/salt", { handle: who.handle })).body as { salt: string };
  assert.equal((await phone.call("/api/auth/password/sign-in", { handle: who.handle, key: await passwordKey(PASSWORD, salt) })).status, 200, `${who.name} signs in`);
  return phone;
}

type Shown = ReturnType<App["loadLibrary"]>;
const titles = (library: Shown) => library.songs.map((song) => song.title);
const names = (library: Shown) => library.setlists.map((setlist) => setlist.name);

/** One phone: its storage, the build it runs, its session and what its backup requests carried. */
class Device {
  readonly store = new FakeStorage();
  phone: Phone | null = null;
  net: ((init?: RequestInit) => Response) | null = null;
  sent: { key: string; value: string | null }[] = [];
  app: Next;
  constructor(app: Next = next) {
    this.app = app;
  }
  use(): Next {
    Object.defineProperty(globalThis, "localStorage", { value: this.store, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }, configurable: true });
    globalThis.fetch = async (input, init) => {
      if (String(input).includes("/api/backup")) this.sent.push(...(JSON.parse(String(init?.body ?? "{}")).changes ?? []));
      if (this.net) return this.net(init);
      const headers = { ...(init?.headers as Record<string, string>), origin, ...(this.phone?.cookie ? { cookie: this.phone.cookie } : {}) };
      return realFetch(new URL(String(input), base), { ...init, headers });
    };
    return this.app;
  }
  async sync() {
    const result = await this.use().syncBackup();
    assert.ok(result.ok, `the sync went through (${js(result)})`);
  }
  async signIn(who: Player) {
    globalThis.fetch = realFetch;
    this.phone = await session(who);
    this.use().backupOn(who.userId);
    await this.sync();
  }
  /** Makes an account here, the way src/account.tsx does once the server answers. */
  async create(who: Player) {
    assert.equal(typeof this.use().giveStarters, "function", "the app gives a new account its starter songs (giveStarters)");
    this.use().giveStarters!(who.userId);
    await this.signIn(who);
  }
  signOut() {
    this.use().backupOff();
    this.phone = null;
  }
  update() {
    this.app = next;
    this.library();
  }
  library(): Shown {
    return this.use().loadLibrary();
  }
  titles() {
    return titles(this.library());
  }
  song(title: string) {
    const found = this.library().songs.find((song) => song.title === title);
    assert.ok(found, `${title} is here (${js(this.titles())})`);
    return found;
  }
  rename(title: string, to: string) {
    const { id, ref: _ref, ...song } = this.song(title);
    assert.ok(this.use().replaceOwnSong(id, { ...song, title: to }), `${title} takes an edit`);
    return id;
  }
  settings() {
    return Object.fromEntries([...this.store.map].filter(([key]) => /^leadSheets(ScrollPercent|Notation|SongData|ScrollVersions)\./.test(key)).sort());
  }
}

/** The account's rows as the server holds them. */
async function backupRows(who: Player) {
  const phone = await session(who);
  const reply = await phone.call("/api/backup", { since: 0, changes: [] }, { "x-song-shape": "chordpro" });
  assert.equal(reply.status, 200, "the backup read answers");
  return new Map((reply.body.rows as { key: string; value: string | null }[]).map((row) => [row.key, row.value]));
}
const live = (rows: Map<string, string | null>, prefix: RegExp) => [...rows].filter(([key, value]) => prefix.test(key) && value !== null).map(([key]) => key);

const OWN = { ...before.songFromStored(old.songs[1]), title: "Lantern Road" };
const { id: _id, ref: _ref, ...OWN_SONG } = OWN;

/** A phone on the build before: the 15, one song and one setlist of its own, and settings on an old and an own song. */
function existing(own = "Lantern Road") {
  const device = new Device(before);
  device.library();
  addOwn(device, own);
  return device;
}

function addOwn(device: Device, own = "Lantern Road") {
  const id = device.use().addOwnSong({ ...OWN_SONG, title: own })!;
  assert.ok(device.use().addOwnSetlist({ name: `${own} Set`, songIds: [3, id, 5] }));
  device.use().saveScrollPercent("local/3", 80);
  device.use().saveNotation("local/3", "nashville");
  device.use().saveSongData(`local/${id}`, { tempo: 91 });
}

/** The same phone for a player who had an account first, so its own song and setlist are the account's and backed up. */
async function existingAccount(who: Player, own?: string) {
  const device = new Device(before);
  device.library();
  await device.signIn(who);
  addOwn(device, own);
  await device.sync();
  return device;
}

async function phoneCases() {
  await check(NAMES.plainSwap, () => {
    const device = existing();
    device.app = swapped;
    const after = device.titles();
    assert.equal(OLD_TITLES.filter((title) => after.includes(title)).length, 0, "none of the 15 is left");
    assert.deepEqual(names(device.library()).filter((name) => ["Worship Set", "Biker church"].includes(name)), [], "nor either setlist");
  });

  await check(NAMES.signedOut, () => {
    const device = new Device();
    const first = device.library();
    assert.deepEqual([titles(first), names(first)], [NEW_TITLES, []], "a new phone starts with the three");
    assert.ok(first.songs.every((song) => song.id > 16 && next.madeHere(song)), `none takes an old id, and each is the player's (${js(first.songs.map((song) => song.id))})`);
    for (const [at, starter] of starters.entries()) {
      const { starterKey: _key, ...chart } = starter;
      const { id: _songId, ref: _songRef, ...shown } = first.songs[at];
      assert.deepEqual({ ...shown }, chart, `${starter.title} is the chart Brian picked`);
    }
    device.rename("Amazing Grace", "Amazing Grace in D");
    assert.ok(device.use().removeOwnSong(device.song("Oh! Susanna").id), "a starter can be deleted");
    assert.deepEqual(device.titles().sort(), ["Amazing Grace in D", "House of the Rising Sun"]);
    device.app = next;
    assert.deepEqual(device.titles().sort(), ["Amazing Grace in D", "House of the Rising Sun"], "after a reload too");
  });

  await check(NAMES.newAccount, async () => {
    const who = await player();
    const device = new Device();
    device.library();
    await device.create(who);
    assert.deepEqual([device.titles(), names(device.library())], [NEW_TITLES, []]);
    assert.equal(device.use().phoneAskFor(), null, "nothing is asked");
    assert.equal(live(await backupRows(who), SONG_ROW).length, 3, "the backup holds the three");
  });

  await check(NAMES.secondPhone, async () => {
    const who = await player();
    const [one, two] = [new Device(), new Device()];
    one.library();
    await one.create(who);
    await two.signIn(who);
    assert.deepEqual(two.titles(), NEW_TITLES, "the second phone has the three, once");
    two.use().removeOwnSong(two.song("Oh! Susanna").id);
    await two.sync();
    await one.sync();
    assert.deepEqual([one.titles(), two.titles()], [NEW_TITLES.slice(0, 2), NEW_TITLES.slice(0, 2)], "a deleted one goes from both");
    one.signOut();
    await one.signIn(who);
    await one.sync();
    assert.deepEqual(one.titles(), NEW_TITLES.slice(0, 2), "and stays gone after a sign-out");
    const third = new Device();
    await third.signIn(who);
    assert.deepEqual(third.titles(), NEW_TITLES.slice(0, 2), "and on a new phone");
  });

  await check(NAMES.deletedFirst, async () => {
    const device = new Device();
    device.use().removeOwnSong(device.song("House of the Rising Sun").id);
    await device.create(await player());
    assert.deepEqual(device.titles(), ["Amazing Grace", "Oh! Susanna"]);
  });

  await check(NAMES.secondNew, async () => {
    const [ann, bea] = [await player(), await player()];
    const device = new Device();
    device.library();
    await device.create(ann);
    device.rename("Amazing Grace", "Ann's Grace");
    await device.sync();
    device.signOut();
    await device.create(bea);
    assert.deepEqual(device.titles(), NEW_TITLES, "the second account has its own three");
    device.signOut();
    await device.signIn(ann);
    assert.deepEqual(device.titles().sort(), ["Ann's Grace", "House of the Rising Sun", "Oh! Susanna"], "the first account's are as it left them");
  });

  await check(NAMES.newAfterOld, async () => {
    const [ann, bea] = [await player(), await player()];
    const device = await existingAccount(ann);
    device.update();
    await device.sync();
    await device.sync();
    const was = device.library();
    device.signOut();
    await device.create(bea);
    await device.sync();
    assert.deepEqual([device.titles(), names(device.library())], [NEW_TITLES, []], "the new account has the three");
    assert.equal(live(await backupRows(bea), SONG_ROW).length, 3, "and backs up only those");
    device.signOut();
    await device.signIn(ann);
    await device.sync();
    assert.deepEqual(device.library(), was, "the existing account's library is as it left it");
  });

  await check(NAMES.newToOld, async () => {
    const who = await player();
    const home = await existingAccount(who);
    home.update();
    await home.sync();
    await home.sync();
    const device = new Device();
    device.library();
    device.use().saveScrollPercent(device.library().songs[0].ref, 70);
    await device.signIn(who);
    assert.deepEqual(device.library(), home.library(), "the phone shows the account's library and nothing else");
    assert.deepEqual([device.use().phoneAskFor(), device.use().waitingOnPhone()], [null, { songs: 0, setlists: 0 }], "nothing is asked");
    assert.ok(!device.sent.some((row) => row.key.startsWith("leadSheetsSong.") && row.value !== null), "no starter was sent");
    await device.sync();
    assert.equal(device.titles().length, 16);
  });

  await check(NAMES.keptWork, async () => {
    const who = await player();
    const home = await existingAccount(who);
    home.update();
    await home.sync();
    await home.sync();
    const device = new Device();
    device.rename("Amazing Grace", "Grace, my way");
    device.use().addOwnSetlist({ name: "Porch", songIds: [device.song("Grace, my way").id, device.song("Oh! Susanna").id] });
    await device.signIn(who);
    assert.deepEqual(device.use().waitingOnPhone(), { songs: 2, setlists: 1 }, "the edited song, the setlist and its other song wait");
    assert.ok(device.use().movePhoneSongs());
    await device.sync();
    const library = device.library();
    const porch = library.setlists.find((setlist) => setlist.name === "Porch");
    assert.deepEqual(porch?.songRefs.map((ref) => library.songs.find((song) => song.ref === ref)?.title), ["Grace, my way", "Oh! Susanna"], "the setlist holds both songs");
    assert.deepEqual(titles(library).sort(), [...OLD_TITLES, "Lantern Road", "Grace, my way", "Oh! Susanna"].sort(), "nothing lost or doubled");
  });

  await check(NAMES.newToNew, async () => {
    const who = await player();
    const [one, two] = [new Device(), new Device()];
    one.library();
    await one.create(who);
    two.use().saveScrollPercent(two.song("Amazing Grace").ref, 60);
    two.use().addOwnSetlist({ name: "Porch", songIds: two.library().songs.map((song) => song.id) });
    await two.signIn(who);
    assert.deepEqual(two.titles(), NEW_TITLES);
    assert.ok(two.use().movePhoneSongs());
    await two.sync();
    assert.deepEqual([two.titles(), names(two.library())], [NEW_TITLES, ["Porch"]], "Move them brings the setlist and no second copy of a starter");
  });

  await check(NAMES.stored, () => {
    const device = existing();
    const [text, was, settings] = [device.store.getItem(LIBRARY), device.library(), device.settings()];
    device.update();
    assert.deepEqual(device.library(), was, "songs and setlists read the same");
    assert.deepEqual(device.settings(), settings, "song settings are untouched");
    assert.equal(device.store.getItem(LIBRARY) === text, true, "the stored text is the same, byte for byte");
    assert.ok(device.library().songs.every((song) => next.madeHere(song)), "each is the player's to edit and delete");
  });

  await check(NAMES.oldDeletes, () => {
    const device = existing();
    device.update();
    device.rename("Neon Moon", "Neon Moon, slow");
    assert.ok(device.use().removeOwnSong(device.song("Chain Breaker").id), "an old song can be deleted");
    assert.equal(device.library().setlists.find((setlist) => setlist.name === "Biker church")?.songRefs.length, 3, "and leaves its setlists");
    assert.ok(device.use().removeOwnSetlist(1), "an old setlist can be deleted");
    device.app = next;
    assert.deepEqual(device.titles().sort(), ["Lantern Road", "Neon Moon, slow", ...OLD_TITLES.filter((title) => !["Neon Moon", "Chain Breaker"].includes(title))].sort());
    assert.deepEqual(names(device.library()), ["Biker church", "Lantern Road Set"]);
  });

  await check(NAMES.backedUp, async () => {
    const who = await player();
    const device = await existingAccount(who);
    const [was, settings] = [device.library(), device.settings()];
    assert.equal(live(await backupRows(who), SONG_ROW).length, 1, "the build before never backed up the 15");
    device.update();
    await device.sync();
    await device.sync();
    assert.deepEqual(device.library(), was, "same songs, ids and setlists");
    assert.deepEqual(device.settings(), settings, "same song settings");
    const rows = await backupRows(who);
    assert.deepEqual([live(rows, SONG_ROW).length, live(rows, /^leadSheetsSetlist\./).length], [16, 3], "the backup holds the 15, both old setlists and the player's own");
    const fresh = new Device();
    fresh.library();
    await fresh.signIn(who);
    await fresh.sync();
    assert.deepEqual(fresh.library(), was, "a new phone gets the same library");
    assert.deepEqual(fresh.settings(), settings);
    assert.equal(live(await backupRows(who), SONG_ROW).length, 16, "and adds nothing to the backup");
  });

  await check(NAMES.cutOff, async () => {
    const offline = () => {
      throw new TypeError("Failed to fetch");
    };
    const reload = async (device: Device) => {
      device.app = await loadApp(root);
      device.library();
    };
    const failsToSync = async (device: Device) => assert.equal((await device.use().syncBackup()).ok, false, "a sync with no answer says so");

    for (const how of ["offline, then a reload", "a sign-out"]) {
      const who = await player();
      const device = await existingAccount(who);
      const [was, settings] = [device.library(), device.settings()];
      device.update();
      await device.sync();
      assert.equal(live(await backupRows(who), SONG_ROW).length, 1, "the 15 are the account's here and not on the server yet");
      if (how === "a sign-out") {
        device.signOut();
        await reload(device);
        await device.signIn(who);
      } else {
        device.net = offline;
        await failsToSync(device);
        await reload(device);
        assert.deepEqual(device.library(), was, `${how}: every song and setlist still shows`);
        await failsToSync(device);
        device.net = null;
      }
      await device.sync();
      await device.sync();
      assert.deepEqual([device.library(), device.settings()], [was, settings], `${how}: the same library after the next syncs`);
      const rows = await backupRows(who);
      assert.deepEqual([live(rows, SONG_ROW).length, live(rows, /^leadSheetsSetlist\./).length], [16, 3], `${how}: the backup holds each once`);
    }

    for (const lost of [1, 2]) {
      const room = standInRoom();
      const device = new Device(before);
      device.net = room;
      device.library();
      device.use().backupOn("01CUTOFF");
      await device.sync();
      addOwn(device);
      await device.sync();
      const [was, settings] = [device.library(), device.settings()];
      device.update();
      for (let at = 1; at < lost; at += 1) await device.sync();
      device.net = (init) => {
        room(init);
        return offline();
      };
      await failsToSync(device);
      await reload(device);
      device.net = room;
      await device.sync();
      await device.sync();
      assert.deepEqual([device.library(), device.settings()], [was, settings], `reply ${lost} lost: the same library`);
      const fresh = new Device();
      fresh.net = room;
      fresh.library();
      fresh.use().backupOn("01CUTOFF");
      await fresh.sync();
      assert.deepEqual([fresh.library(), fresh.settings()], [was, settings], `reply ${lost} lost: a new phone gets each song and setlist once`);
    }
  });

  await check(NAMES.oldPhoneNewAccount, async () => {
    const device = new Device(before);
    device.library();
    device.update();
    const who = await player();
    await device.create(who);
    await device.sync();
    assert.deepEqual([device.titles(), names(device.library())], [OLD_TITLES, ["Worship Set", "Biker church"]]);
    assert.equal(live(await backupRows(who), SONG_ROW).length, 15);
  });

  await check(NAMES.edited, async () => {
    const who = await player();
    const [one, two] = [await existingAccount(who), new Device(before)];
    one.rename("Neon Moon", "Neon Moon, slow");
    one.use().saveOwnSetlist(1, "Sunday", ["local/8", "local/11"]);
    await one.sync();
    await two.signIn(who);
    const was = one.library();
    for (const device of [one, two, one, two]) {
      device.update();
      await device.sync();
    }
    assert.deepEqual([one.library(), two.library()], [was, was], "the edits are kept, once, on both phones");
    assert.ok(titles(was).includes("Neon Moon, slow") && names(was).includes("Sunday"));
  });

  await check(NAMES.twoBuilds, async () => {
    const who = await player();
    const [one, two] = [await existingAccount(who), new Device(before)];
    await two.signIn(who);
    two.use().saveOwnSetlist(2, "Sunday night", ["local/8", "local/11"]);
    await two.sync();
    one.update();
    await one.sync();
    await one.sync();
    two.use().addOwnSong({ ...OWN_SONG, title: "Porch Swing" });
    await two.sync();
    await one.sync();
    const wanted = [...OLD_TITLES, "Lantern Road", "Porch Swing"].sort();
    assert.deepEqual([one.titles().sort(), two.titles().sort()], [wanted, wanted], "each phone has every song once");
    assert.deepEqual([names(one.library()), names(two.library())], [["Worship Set", "Sunday night", "Lantern Road Set"], ["Worship Set", "Sunday night", "Lantern Road Set"]]);
    two.update();
    await two.sync();
    await one.sync();
    assert.deepEqual(two.library(), one.library(), "and the same once the old phone updates");
    assert.deepEqual(two.titles().sort(), wanted);
  });

  await check(NAMES.deletedOld, async () => {
    const who = await player();
    const [one, two] = [new Device(before), new Device(before)];
    for (const device of [one, two]) {
      device.library();
      await device.signIn(who);
    }
    one.update();
    await one.sync();
    await one.sync();
    one.use().removeOwnSong(6);
    one.use().removeOwnSetlist(2);
    await one.sync();
    two.update();
    await two.sync();
    await two.sync();
    await one.sync();
    const wanted = OLD_TITLES.filter((title) => title !== "Jumper");
    for (const device of [one, two]) assert.deepEqual([device.titles(), names(device.library())], [wanted, ["Worship Set"]]);
    two.signOut();
    await two.signIn(who);
    await two.sync();
    assert.deepEqual([two.titles(), names(two.library())], [wanted, ["Worship Set"]], "after a sign-out too");
  });

  await check(NAMES.shared, async () => {
    const [ann, bea] = [await player(), await player()];
    const device = await existingAccount(ann, "Ann's Song");
    device.signOut();
    await device.signIn(bea);
    device.use().addOwnSong({ ...OWN_SONG, title: "Bea's Song" });
    await device.sync();
    device.signOut();
    device.update();
    await device.signIn(ann);
    await device.sync();
    device.rename("Truth", "Ann's Truth");
    device.use().removeOwnSong(6);
    await device.sync();
    device.signOut();
    await device.signIn(bea);
    await device.sync();
    assert.deepEqual(device.titles().sort(), [...OLD_TITLES, "Bea's Song"].sort(), "the second account has all 15 as they were");
    assert.deepEqual(names(device.library()), ["Worship Set", "Biker church"]);
    assert.equal(live(await backupRows(bea), SONG_ROW).length, 16, "in its own backup");
    assert.ok(device.use().removeOwnSong(8), "it deletes one");
    await device.sync();
    device.signOut();
    await device.signIn(ann);
    await device.sync();
    assert.deepEqual(device.titles().sort(), [...OLD_TITLES.filter((title) => !["Truth", "Jumper"].includes(title)), "Ann's Song", "Ann's Truth"].sort(), "the first account's are as it left them");
    assert.equal(device.library().setlists.find((setlist) => setlist.name === "Worship Set")?.songRefs.length, 4, "with its setlists whole");
  });

  await check(NAMES.newOnOldPhone, async () => {
    const who = await player();
    const home = new Device();
    home.library();
    await home.create(who);
    const device = new Device(before);
    device.library();
    device.update();
    await device.signIn(who);
    await device.sync();
    assert.deepEqual([device.titles(), names(device.library())], [NEW_TITLES, []]);
    assert.deepEqual(device.use().waitingOnPhone(), { songs: 15, setlists: 2 }, "the phone's songs are kept and offered");
    assert.equal(live(await backupRows(who), SONG_ROW).length, 3);
  });

  await check(NAMES.damaged, async () => {
    const who = await player();
    const home = await existingAccount(who);
    home.update();
    await home.sync();
    await home.sync();
    const [was, good] = [home.library(), home.store.getItem(LIBRARY)!];
    const oneBad = js({ ...JSON.parse(good), songs: (JSON.parse(good) as LibraryFile).songs.map((song) => (song.id === 7 ? { ...song, title: 7, chordpro: 7 } : song)) });
    for (const text of [null, "", "{", "null", "[]", "7", `{"songs":5,"setlists":[]}`, good.slice(0, 900), oneBad]) {
      const what = js(text?.slice(0, 30) ?? null);
      const signedOut = new Device();
      if (text !== null) signedOut.store.setItem(LIBRARY, text);
      signedOut.library();
      assert.ok(signedOut.use().addOwnSong({ ...OWN_SONG, title: "After" }), `${what}: signed out, a song can still be added`);
      const device = new Device();
      for (const [key, value] of home.store.map) device.store.setItem(key, value);
      device.phone = home.phone;
      if (text === null) device.store.removeItem(LIBRARY);
      else device.store.setItem(LIBRARY, text);
      device.library();
      await device.sync();
      await device.sync();
      assert.deepEqual(device.library(), was, `${what}: the account's songs come back`);
      assert.equal(live(await backupRows(who), SONG_ROW).length, 16, `${what}: the backup lost nothing`);
      if (text) for (const phone of [signedOut, device]) assert.ok([...phone.store.map.values()].includes(text), `${what}: the unreadable text is still on the phone`);
    }
  });
}

/** mulberry32: the same seed gives the same phone. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One account's backup room. A change made over an older value than the room's is refused and answered with the room's. */
function standInRoom() {
  let rev = 0;
  const rows = new Map<string, { value: string | null; rev: number }>();
  return (init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { since: number; changes: { key: string; value: string | null; base: number }[] };
    const refused = new Set<string>();
    for (const { key, value, base: over } of body.changes) {
      const row = rows.get(key);
      if (row && row.value !== value && row.rev !== over) refused.add(key);
      else if (row?.value !== value) rows.set(key, { value, rev: (rev += 1) });
    }
    const asked = new Set(body.changes.map((change) => change.key));
    const reply = [...rows].filter(([key, row]) => row.rev > body.since || asked.has(key) || refused.has(key)).map(([key, row]) => ({ key, ...row }));
    return new Response(js({ rev, rows: reply, counts: {}, library: "account" }), { status: 200, headers: { "content-type": "application/json" } });
  };
}

async function movedOver(seed: number) {
  const rand = random(seed);
  const pick = (n: number) => Math.floor(rand() * n);
  const room = standInRoom();
  const account = `01LOOP${seed}`;
  const phones = Array.from({ length: 1 + pick(2) }, () => new Device(before));
  for (const phone of phones) {
    phone.net = room;
    phone.library();
    phone.use().backupOn(account);
    await phone.sync();
    for (let i = 0, n = pick(4); i < n; i += 1) {
      const song = 1 + pick(11);
      const act = pick(5);
      if (act === 0) phone.use().addOwnSong({ ...OWN_SONG, title: `Own ${seed}-${i}` });
      if (act === 1) phone.rename(phone.library().songs[song - 1].title, `Edit ${seed}-${i}`);
      if (act === 2) phone.use().saveOwnSetlist(1 + pick(2), `Set ${seed}-${i}`, [`local/${song}`, "local/9"]);
      if (act === 3) phone.use().addOwnSetlist({ name: `New ${seed}-${i}`, songIds: [song, 13] });
      if (act === 4) phone.use().saveScrollPercent(`local/${song}`, 50 + pick(50));
    }
    await phone.sync();
  }
  for (const phone of phones) await phone.sync();
  const was = phones.map((phone) => [phone.library(), phone.settings()]);
  assert.deepEqual(was.at(-1), was[0], "both phones agree before the update");
  for (let round = 0; round < 2; round += 1) {
    for (const phone of phones) {
      phone.update();
      await phone.sync();
    }
  }
  const once = phones.map((phone) => [...phone.store.map].filter(([key]) => key !== BACKUP));
  const sent = phones.map((phone) => phone.sent.length);
  for (const [at, phone] of phones.entries()) assert.deepEqual([phone.library(), phone.settings()], was[at], "songs, setlists and settings are the same");
  for (const phone of phones) {
    phone.update();
    await phone.sync();
  }
  assert.deepEqual(phones.map((phone) => [...phone.store.map].filter(([key]) => key !== BACKUP)), once, "another open and sync write nothing");
  assert.deepEqual(phones.map((phone) => phone.sent.length), sent, "and send nothing");
  const fresh = new Device();
  fresh.net = room;
  fresh.library();
  fresh.use().backupOn(account);
  await fresh.sync();
  assert.deepEqual([fresh.library(), fresh.settings()], was[0], "a new phone gets the same");
}

async function workerCases() {
  const content = ({ id: _songId, starterKey: _key, ...song }: Record<string, unknown>) => song as unknown as SongContent;
  await check(NAMES.worker, async () => {
    const [ann, bea] = [await player(), await player()];
    assert.equal((await ann.call("/api/friends/request", { handle: bea.handle })).status, 200);
    assert.equal((await bea.call("/api/friends/accept", { userId: ann.userId })).status, 200);
    const bandId = (await bea.call("/api/bands/create", { name: "Bea's Band" })).body.bandId as string;
    // Ann sends each chart Private, so Bea holds a copy she may not pass on. Bea's own copy of a chart every phone had is still hers.
    const afterAnn = async (song: SongContent) => {
      const id = () => crypto.randomUUID().replaceAll("-", "");
      const sent = await ann.call("/api/chat/send-song", { userId: bea.userId, msgId: id(), shareId: id(), song, versions: [], data: null, choice: "private" });
      assert.equal(sent.status, 200, `Ann sends ${song.title} (${js(sent.body)})`);
      return bea.call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: 101 });
    };
    for (const song of [old.songs[1], old.songs[14], ...starters]) {
      const shared = await afterAnn(content(song as never));
      assert.deepEqual([shared.status, shared.body.canSendOn], [200, true], `${song.title}: Bea's own is hers to share (${js(shared.body)})`);
    }
    const typed = { ...content(old.songs[1] as never), title: "Typed by Ann", body: [{ heading: "Verse", lines: [{ chords: "G C", lyrics: "Along the river road" }] }] };
    assert.equal((await afterAnn(typed)).status, 403, "a chart Ann typed stays with Ann");
  });

  await check(NAMES.prints, async () => {
    const path = "worker/legacy-prints.ts";
    assert.ok(existsSync(join(root, path)), `${path} exists`);
    const { LEGACY_PRINTS } = (await import(new URL(`../${path}`, import.meta.url).href)) as { LEGACY_PRINTS: readonly string[] };
    const out = await build({ stdin: { contents: `export { chartStamp } from "./src/chart-key.ts";`, resolveDir: root, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent" });
    const { chartStamp } = (await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`)) as typeof import("../src/chart-key.ts");
    const prints = await Promise.all(old.songs.map(async (song) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chartStamp(song as never)))).toString("base64url")));
    assert.deepEqual([...LEGACY_PRINTS], prints);
  });
}

async function fileCases() {
  const html = await (await realFetch(`${site.origin}/`)).text();
  const main = /src="\.\/(assets\/index-[^"]+\.js)"/.exec(html)?.[1];
  const listed = JSON.parse(/const BUILD = (\{.*?\});/.exec(await (await realFetch(`${site.origin}/sw.js`)).text())![1]) as { files: string[] };
  const lazy = [...(await (await realFetch(`${site.origin}/${main}`)).text()).matchAll(/assets\/[\w.-]+\.(?:js|css)/g)].map((found) => found[0]);
  const files = [...new Set([...listed.files.map((file) => file.replaceAll("\\", "/")), ...lazy, "index.html", "sw.js", "404.html", "_headers", "build.json"])];
  await check(NAMES.files, async () => {
    const holding: string[] = [];
    for (const file of files) {
      const text = Buffer.from(await (await realFetch(`${site.origin}/${file}`)).arrayBuffer()).toString("utf8");
      for (const title of OLD_TITLES) if (text.includes(title) || text.includes(title.replaceAll("'", "\\'"))) holding.push(`${file}: ${title}`);
    }
    assert.ok(files.length > 15, `the build was read (${files.length} files)`);
    assert.deepEqual(holding, []);
    assert.equal((await realFetch(`${site.origin}/data/library.json`)).status, 404, "data/library.json is not published");
  });
  await check(NAMES.imports, () => {
    const naming = ["src", "worker"].flatMap((folder) =>
      (readdirSync(join(root, folder), { recursive: true }) as string[])
        .map((file) => join(folder, file))
        .filter((file) => !/[\\/](\.wrangler|node_modules)[\\/]/.test(file) && statSync(join(root, file)).isFile() && read(file).includes("library.json")),
    );
    assert.deepEqual([naming, readdirSync(join(root, "data")).includes("library.json")], [[], false]);
  });
  await check(NAMES.size, async () => {
    const bytes = (await (await realFetch(`${site.origin}/${main}`)).arrayBuffer()).byteLength;
    console.log(`     main script ${main}: ${bytes} bytes, ${MAIN_SCRIPT_THEN} before`);
    assert.ok(bytes <= MAIN_SCRIPT_THEN, `${bytes} bytes`);
  });
}

const SHEET = `document.querySelector(".account-sheet[data-step]")`;
async function screenCases() {
  // appPage gives an empty phone the 15 songs before the app opens. These cases need the phone as it is, so that script stays out.
  const bare = Object.create(site, {
    send: { value: (method: string, params?: { source?: string }) => (method === "Page.addScriptToEvaluateOnNewDocument" && params?.source?.includes(LIBRARY) ? Promise.resolve({}) : site.send(method, params as never)) },
  }) as typeof site;
  const page = await appPage(bare);
  let script: string | null = null;
  const errors: string[] = [];
  const size = (width: number) => site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1024 });
  const launch = async (set: Record<string, string> = {}) => {
    errors.push(...((await page.errors().catch(() => null)) ?? []));
    if (script) await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
    const source = `try { if (location.protocol.startsWith("http") && !sessionStorage.getItem("__set")) { sessionStorage.setItem("__set", "1"); for (const [key, value] of Object.entries(${js(set)})) localStorage.setItem(key, value); } } catch {}`;
    script = (await site.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
    await size(390);
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await site.send("WebAuthn.disable");
    await site.send("WebAuthn.enable");
    await site.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await page.until(`${SHEET}?.dataset.step === "start"`, "the sign-in screen", 15000);
  };
  const signUp = async (name: string) => {
    await page.signUp(name);
    await page.until(`document.querySelectorAll(".song-list .song-title").length > 0`, "My Songs");
    await settle(400);
  };
  const listed = () => site.evaluate<string[]>(`[...document.querySelectorAll(".song-list .song-title")].map((el) => el.textContent.trim())`);
  const go = async (hash: string, ready: string) => {
    await site.evaluate(`location.hash = ${js(hash)}`);
    await page.until(ready, hash);
    await settle(300);
  };
  const problems: string[] = [];
  const look = async (who: string) => {
    for (const [what, hash, ready] of [["songs", "#/songs", `document.querySelector(".song-list .song-title")`], ["setlists", "#/setlists", `document.querySelector(".setlists-actions")`]] as const) {
      await go(hash, `!!(${ready})`);
      for (const width of [360, 390, 768, 1024, 1280]) {
        await size(width);
        for (const theme of ["day", "stage"]) {
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await settle(200);
          if (SHOTS) writeFileSync(join(SHOTS, `${who}-${what}-${width}-${theme === "day" ? "light" : "dark"}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
          const wide = await site.evaluate<number>("document.documentElement.scrollWidth");
          if (wide > width) problems.push(`${who} ${what} ${width} ${theme}: ${wide} px wide`);
        }
      }
      await size(390);
    }
  };

  await check(NAMES.newScreen, async () => {
    await launch();
    await signUp("Nell New");
    assert.deepEqual(await listed(), NEW_TITLES, "My Songs lists the three, A to Z");
    await site.send("Page.reload");
    await page.until(`document.querySelectorAll(".song-list .song-title").length > 0`, "My Songs after a reload");
    await settle(600);
    assert.deepEqual(await listed(), NEW_TITLES, "and after a reload");
    const ids = await site.evaluate<number[]>(`JSON.parse(localStorage.getItem(${js(LIBRARY)})).songs.map((song) => song.id)`);
    for (const id of ids) {
      await go(`#/song/${id}`, `[...document.querySelectorAll(".chart-heading")].some((el) => el.textContent.startsWith("VERSE"))`);
      await go("#/songs", `!!document.querySelector('.song-row[href$="/${id}"]')`);
      await site.evaluate(`document.querySelector('.song-row[href$="/${id}"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))`);
      await page.until(`document.querySelectorAll(".hold-menu-item").length > 0`, `song ${id}'s menu`);
      const offered = await site.evaluate<string[]>(`[...document.querySelectorAll(".hold-menu-item")].map((el) => el.textContent.trim())`);
      assert.ok(offered.includes("Edit") && offered.includes("Delete"), `song ${id} can be edited and deleted (${js(offered)})`);
      await site.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
      await page.until(`document.querySelectorAll(".hold-menu-item").length === 0`, "the menu to close");
    }
    await look("new");
  });

  await check(NAMES.oldScreen, async () => {
    const device = existing();
    device.use().addOwnSetlist({ name: "Hole Set", songIds: [2, 900] });
    await launch(Object.fromEntries(device.store.map));
    await signUp("Otto Old");
    assert.deepEqual([...(await listed())].sort(), [...OLD_TITLES].sort(), "My Songs lists the 15; the song made with no account waits for Move them");
    await page.openMenu();
    await page.pick("Account");
    await page.until(`${SHEET}?.innerText.includes("Move them")`, "the Move them ask");
    await page.click("Move them", SHEET);
    await settle(400);
    await page.click("✕", `${SHEET}?.querySelector(".account-top")`);
    await page.until(`!${SHEET}`, "the sheet to close");
    await page.closeMenu();
    await page.until(`document.querySelectorAll(".song-list .song-title").length === 16`, "all 16 songs");
    await go("#/setlists", `document.body.innerText.includes("Hole Set")`);
    const text = await site.evaluate<string>("document.body.innerText");
    for (const name of ["Worship Set", "Biker church", "Lantern Road Set"]) assert.ok(text.includes(name), `${name} is listed`);
    assert.ok(text.includes("Missing from this library"), "the missing song says so");
    await go("#/song/900", `document.body.innerText.includes("That song isn't in this library.")`);
    await go("#/songs", `document.querySelectorAll(".song-list .song-title").length === 16`);
    await look("existing");
  });

  await check(NAMES.screens, () => assert.deepEqual(problems, []));
  await check(NAMES.noErrors, async () => assert.deepEqual([...errors, ...((await page.errors()) ?? [])], []));
}

const loopCase = () =>
  check(NAMES.loop, async () => {
    for (let n = 0; n < PHONES; n += 1) {
      const seed = 20261230 + n;
      await movedOver(seed).catch((error) => {
        throw new Error(`failing seed ${seed}: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  });

try {
  if (PART === "" || PART === "phones") await phoneCases();
  if (PART === "" || PART === "loop") await loopCase();
  if (PART === "" || PART === "app") {
    await workerCases();
    await fileCases();
    await screenCases();
  }
  if (ran === 0) throw new Error(`STARTER_LIBRARY_PART is phones, loop or app, not ${PART}`);
} finally {
  await site.close();
  await worker.dispose();
  rmSync(oldTree, { recursive: true, force: true });
}

console.log(`\n${ran - failed} of ${ran} cases ok${failed ? `, ${failed} FAIL` : ""}`);
if (!failed) console.log("check:starter-library passed: new players start with three songs of their own, existing players keep all of theirs, and the 15 charts are out of the app");
process.exit(failed ? 1 : 0);
