import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
 * check:move-songs — songs made on a phone with no account are asked about before they become an account's
 * (docs/cooks/signin-move-songs.md, Terry decision 5, Dec 15 2026). A first sign-in on a phone that holds no-account songs
 * and setlists marks them as left by the holder `phone` in leadSheetsLeftBy, so no backup request carries them until the
 * player taps Move them; Not now leaves them on the phone, never deleted, and the account screen keeps a row that offers them.
 *
 * Real Worker (Miniflare) with MY_SONGS_PER_ACCOUNT read from worker/wrangler.jsonc env.test, the app's own storage and
 * backup modules bundled over a fake localStorage for the phone cases, and headless Chrome (`CHROME`) for the screens. The
 * seeded loop runs 500 phones through the real `backupOn`, Move them or Not now, and a sync, against a stand-in backup room
 * in this file, and prints the failing seed. Made-up songs only. SHOTS=<folder> saves the ask and the row at every width.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.SHOTS ?? "";
const PHONES = Number(process.env.MOVE_SONGS_PHONES ?? 500);
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as LibraryFile;
const SAMPLES = seed.songs.map((song) => song.title);
/** My Songs draws titles A to Z; stored library order stays `SAMPLES`. */
const az = (titles: string[]) => [...titles].sort((a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "accent" }));
/** The starter songs a new phone and a new account hold, written out so a wrong song fails here. Already A to Z. */
const STARTERS = ["Amazing Grace", "House of the Rising Sun", "Oh! Susanna"];
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"] as const;
// The localStorage keys this check reads, written out: src/storage.ts LIBRARY_KEY, LEFT_BY_KEY, SET_ASIDE_KEY, BACKUP_KEY; data-kinds SESSION_ENDED_KEY.
const KEYS = {
  library: "leadSheetsLibraryV2",
  leftBy: "leadSheetsLeftBy",
  setAside: "leadSheetsSetAside",
  backup: "leadSheetsBackupV2",
  ended: "leadSheetsSessionEnded",
  required: "leadSheetsAccountRequired",
};
/** The reserved holder for no-account songs (docs/cooks/signin-move-songs.md). */
const PHONE = "phone";
// Written here, not imported, so a change to the words fails this check.
const WORDS = {
  ask: (what: string) => `Move ${what} from this phone into your account?`,
  row: (what: string) => `${what} from before your account`,
  move: "Move them",
  notNow: "Not now",
  refused: "This phone couldn't save the move. Your songs are still here. Try again.",
};
const PASSWORD = "violet tram 42 lantern"; // scripts/app-page.ts passwordPlayer's password
/** src/App.tsx BACKUP_EVERY_MS: the open app's background sync, with nothing to send it sends nothing. */
const BACKUP_EVERY_MS = 60_000;

const NAMES = {
  asked: "asked first: 3 songs and 1 setlist made with no account, then sign up: the ask names 3 songs and 1 setlist; before any tap 0 backup requests carry them and My Songs does not list them",
  newPhone: "new phone: exactly the three starter songs; an account made elsewhere gets none of them; a new account gets exactly the three, and Move them adds the player's own songs once",
  move: "move them: the 3 songs and the setlist list at once, the next backup carries them, and a second phone on the account gets them",
  notNow: "not now: nothing uploaded after 10 fake minutes and 3 visibility changes; the songs still wait; Move them works later, after a relaunch too",
  edited: "a song edited after Not now is the account's and backs up; the other 2 still wait",
  builtIns: "no own songs (only built-ins, some with song settings): no ask, nothing marked, nothing waits",
  accountHasSongs: "account has songs: signing in to an account with songs of its own over no-account songs with the same ids asks; Move them merges without replacing any of the account's songs",
  second: "second account: after Not now and a sign-out, a second account is asked and moves them; the first account back sees none of them and no ask",
  deleted: "delete account after Not now: the waiting songs are still on the phone, still waiting, and the next account is asked",
  sameBack: "same account back: a session that ends and the same account signs back in marks nothing again and is not asked; its changes made meanwhile back up",
  refusedModel: "refused write: the browser refuses a storage write during Move them: nothing changes and the songs still wait; Move them works once writes work again",
  loop: `seeded loop: ${PHONES} new phones and ${PHONES} existing phones with random own, built-in, edited-built-in and left-by-an-account items through backupOn, Move them or Not now, and a sync: nothing uploaded before the tap, nothing lost after it`,
  askScreen: "ask on screen: signing up over 3 songs and 1 setlist shows the ask on the account step; closing the sheet is Not now; the row offers them after a reopen and a relaunch, and Move them lists and backs them up",
  noAskScreen: "no ask on screen: signing up on a phone with only built-ins shows no ask and no row",
  refusedScreen: "refused write on screen: the browser refuses the write during Move them: the ask stays and says so; Move them works once writes work again",
  screens: "screens: the ask and the row at 360, 390, 768, 1024 and 1280 px, light and dark: both buttons 44 px, one line each at 360 px, no sideways scroll, no gradient or glassy panel",
};

/** Node's own fetch. A phone case swaps in its phone's network; every case and every sign-in starts back on this one. */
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
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    globalThis.fetch = realFetch;
  }
}

type App = typeof import("../src/backup.ts") & typeof import("../src/storage.ts");
/** What the change adds, read by name so the check runs (red by name) on a build without it. */
type Added = {
  movePhoneSongs?: () => boolean;
  waitingOnPhone?: () => { songs: number; setlists: number };
  phoneAskFor?: () => string | null;
  dropPhoneAsk?: () => void;
};

/** The app's own storage and backup modules, bundled, the way the phone runs them. Each call is a fresh page load. */
async function loadApp(): Promise<App & Added> {
  const bundle = await build({
    stdin: { contents: `export * from "./src/backup.ts"; export * from "./src/storage.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}#${Math.random()}`);
}

const need = <K extends keyof Added>(app: Added, name: K): NonNullable<Added[K]> => {
  const found = app[name];
  assert.equal(typeof found, "function", `the app has ${name}`);
  return found as NonNullable<Added[K]>;
};

class FakeStorage {
  map = new Map<string, string>();
  refuse = false;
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
    if (this.refuse) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    if (this.refuse) throw new DOMException("refused", "SecurityError");
    this.map.delete(key);
  }
}

const titleOf = (item: { title?: string; chordpro?: string }) => item.title ?? /^\{title: (.*)\}$/m.exec(item.chordpro ?? "")?.[1] ?? "";

const configured = unstable_readConfig({ config: "worker/wrangler.jsonc", env: "test" }).vars.MY_SONGS_PER_ACCOUNT;
const MY_SONGS_PER_ACCOUNT = typeof configured === "string" ? configured : "";
console.log(`     worker/wrangler.jsonc env.test MY_SONGS_PER_ACCOUNT = ${js(MY_SONGS_PER_ACCOUNT)}`);
for (const env of ["test", "production"]) {
  const required = unstable_readConfig({ config: "worker/wrangler.jsonc", env }).vars.ACCOUNT_REQUIRED;
  console.log(`     worker/wrangler.jsonc env.${env} ACCOUNT_REQUIRED = ${js(required ?? null)}`);
}

const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
if (!existsSync(chrome)) {
  console.log(`FAIL no Chrome at ${chrome}; set CHROME`);
  process.exit(1);
}

let apiBase = "";
const site = await openSite(root, "check-move-songs", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT });
apiBase = base;
let app = await loadApp();

type Player = Awaited<ReturnType<typeof passwordPlayer>>;
type Net = "up" | ((path: string, init?: RequestInit) => Promise<Response>);

async function session(player: Player) {
  const phone = new Phone(base);
  const call = phone.call.bind(phone);
  phone.call = (path, body, headers = {}) => call(path, body, { origin, ...headers });
  const { salt } = (await phone.call("/api/auth/password/salt", { handle: player.handle })).body as { salt: string };
  const signed = await phone.call("/api/auth/password/sign-in", { handle: player.handle, key: await passwordKey(PASSWORD, salt) });
  assert.equal(signed.status, 200, `${player.name} signs in (${js(signed.body)})`);
  return phone;
}

/** One phone: its localStorage, the session it holds, its network, and every backup request it sent. */
class Device {
  readonly store = new FakeStorage();
  phone: Phone | null = null;
  net: Net = "up";
  /** The backup row keys each /api/backup request sent. */
  sent: string[][] = [];
  use() {
    Object.defineProperty(globalThis, "localStorage", { value: this.store, configurable: true });
    Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" }, configurable: true });
    globalThis.fetch = async (input, init) => {
      const path = String(input);
      if (path.includes("/api/backup")) this.sent.push((JSON.parse(String(init?.body ?? "{}")).changes ?? []).map((change: { key: string }) => change.key));
      if (typeof this.net === "function") return this.net(path, init);
      const headers = { ...(init?.headers as Record<string, string>), origin, ...(this.phone?.cookie ? { cookie: this.phone.cookie } : {}) };
      return realFetch(new URL(path, base), { ...init, headers });
    };
    return app;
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
  async sync(options?: { onlyIfChanged?: boolean; keepalive?: boolean }) {
    return this.use().syncBackup(options);
  }
  library() {
    return this.use().loadLibrary();
  }
  titles() {
    return this.library().songs.map((song) => song.title);
  }
  /** Makes this the phone of an existing player: it holds the 15 songs and 2 setlists the app shipped until Dec 2026. */
  existing() {
    this.store.setItem(KEYS.library, app.withOwnLibraryItems(js(seed), new Map()));
    return this;
  }
  setlists() {
    return this.library().setlists.map((setlist) => setlist.name);
  }
  items() {
    return this.use().ownLibraryItems(this.store.getItem(KEYS.library));
  }
  /** Every backup row key any request carried. */
  carried() {
    return new Set(this.sent.flat());
  }
  waiting() {
    return need(this.use(), "waitingOnPhone")();
  }
  askFor() {
    return need(this.use(), "phoneAskFor")();
  }
  move() {
    return need(this.use(), "movePhoneSongs")();
  }
  notNow() {
    need(this.use(), "dropPhoneAsk")();
  }
  leftBy() {
    return JSON.parse(this.store.getItem(KEYS.leftBy) ?? "{}") as Record<string, [string, string]>;
  }
  /** Where a song or setlist titled `title` is kept on this phone: in the library, in a set-aside entry, or nowhere. */
  keptAt(title: string): string[] {
    const at: string[] = [];
    const nameOf = (item: { title?: string; chordpro?: string; name?: string }) => titleOf(item) || item.name || "";
    for (const value of this.items().values()) if (nameOf(JSON.parse(value).item) === title) at.push(KEYS.library);
    for (const [key, raw] of this.store.map) {
      if (!key.startsWith(`${KEYS.setAside}.`)) continue;
      for (const value of Object.values(JSON.parse(raw) as Record<string, string>)) {
        try {
          if (nameOf(JSON.parse(value).item ?? {}) === title) at.push(key);
        } catch {}
      }
    }
    return at;
  }
}

/** The account's backup as the server holds it: own song and setlist names by row key. */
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

/** The backup rows of the 15 songs and 2 setlists the app shipped until Dec 2026: an existing account's own, under their old ids. */
const SHIPPED_ROWS = {
  songs: Object.fromEntries(seed.songs.map((song) => [`leadSheetsSong.${song.id}`, song.title])),
  setlists: Object.fromEntries(seed.setlists.map((setlist) => [`leadSheetsSetlist.${setlist.id}`, setlist.name])),
};
const SHIPPED_SETLISTS = Object.values(SHIPPED_ROWS.setlists);

/** A sample song as the app loads it, without its id: the body each made-up song is added with. */
const SONG = (() => {
  const song: Partial<ReturnType<App["loadLibrary"]>["songs"][number]> = { ...new Device().existing().library().songs[1] };
  delete song.ref;
  delete song.id;
  return song as Omit<ReturnType<App["loadLibrary"]>["songs"][number], "ref" | "id">;
})();

/** Adds no-account songs and one setlist holding them, as a player with no account does. Returns their row keys. */
function makeSongs(device: Device, titles: string[], setlist: string | null) {
  const ids = titles.map((title) => {
    const id = device.use().addOwnSong({ ...SONG, title });
    assert.ok(id !== null, `${title} is saved`);
    return id!;
  });
  const keys = ids.map((id) => `leadSheetsSong.${id}`);
  if (setlist !== null) {
    const setlistId = device.use().addOwnSetlist({ name: setlist, songIds: ids });
    assert.ok(setlistId !== null, `${setlist} is saved`);
    keys.push(`leadSheetsSetlist.${setlistId}`);
  }
  return { ids, keys };
}

const none = (carried: Set<string>, keys: string[], what: string) => {
  const found = keys.filter((key) => carried.has(key));
  assert.deepEqual(found, [], `${what}: no backup request carried them`);
};

let players = 0;
const player = (name: string) => {
  players += 1;
  return passwordPlayer(base, origin, name, `mover${players}${Date.now().toString(36).slice(-4)}`);
};

// ---------------------------------------------------------------- the phone cases, each on its own phone with its own accounts
async function phoneCases() {
  const three = ["Lantern Road", "Porch Swing", "Old Mill"];

  // asked first + move them + second phone
  const al = await player("Al Bass");
  const askedPhone = new Device().existing();
  let askedKeys: string[] = [];
  await check(NAMES.asked, async () => {
    askedPhone.library();
    askedKeys = makeSongs(askedPhone, three, "Friday Set").keys;
    assert.deepEqual(askedPhone.titles(), [...SAMPLES, ...three], "with no account the 3 songs list");
    await askedPhone.signIn(al);
    assert.deepEqual(askedPhone.waiting(), { songs: 3, setlists: 1 }, "3 songs and 1 setlist wait");
    assert.equal(askedPhone.askFor(), al.userId, "the account is asked");
    for (const key of askedKeys) assert.equal(askedPhone.leftBy()[key]?.[0], PHONE, `${key} is held by ${PHONE}`);
    assert.ok(askedPhone.sent.length > 0, "the sign-in sync sent its requests");
    none(askedPhone.carried(), askedKeys, "before any tap");
    assert.deepEqual(askedPhone.titles(), SAMPLES, "My Songs on a per-account server does not list them");
    // The first sync makes the 15 the account's own; the next one backs them up.
    assert.ok((await askedPhone.sync()).ok, "the next sync goes through");
    none(askedPhone.carried(), askedKeys, "the sync that backs up the 15");
    assert.deepEqual(await backupRows(askedPhone.phone!), SHIPPED_ROWS, "the account's backup holds the 15 songs and 2 setlists it had, and none of them");
  });

  await check(NAMES.newPhone, async () => {
    const phone = new Device();
    assert.deepEqual(phone.titles(), STARTERS, "a new phone lists exactly the three starter songs");
    const { keys } = makeSongs(phone, three, "Friday Set");
    assert.deepEqual(phone.titles(), [...STARTERS, ...three], "with no account the 3 songs list after them");
    const ivy = await player("Ivy Keys");
    await phone.signIn(ivy);
    assert.deepEqual(phone.titles(), [], "an account made elsewhere is given no starter songs by this phone");
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "only the player's own songs wait, not the starter songs");
    assert.deepEqual(await backupRows(phone.phone!), { songs: {}, setlists: {} }, "and nothing went to that account's backup");
    await phone.signOut();
    // An account made on this phone is given the starter songs, as src/account.tsx does before backup turns on.
    const joe = await player("Joe Fiddle");
    phone.use().giveStarters(joe.userId);
    await phone.signIn(joe);
    assert.deepEqual(phone.titles(), STARTERS, "a new account lists exactly the three starter songs");
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "and the player's own songs still wait");
    none(phone.carried(), keys, "before any tap");
    assert.equal(phone.move(), true, "Move them goes through");
    assert.deepEqual(phone.titles().sort(), [...STARTERS, ...three].sort(), "the new account lists its starter songs and the 3 moved songs, each once");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    assert.deepEqual(Object.values((await backupRows(phone.phone!)).songs).sort(), [...STARTERS, ...three].sort(), "and its backup holds the same 6");
    await phone.signOut();
  });

  await check(NAMES.move, async () => {
    assert.equal(askedPhone.move(), true, "Move them goes through");
    assert.deepEqual(askedPhone.titles(), [...SAMPLES, ...three], "the 3 songs list at once");
    assert.ok(askedPhone.setlists().includes("Friday Set"), "and the setlist");
    assert.deepEqual(askedPhone.waiting(), { songs: 0, setlists: 0 }, "nothing waits");
    assert.equal(askedPhone.askFor(), null, "and nothing is asked again");
    askedPhone.sent = [];
    assert.ok((await askedPhone.sync()).ok, "the backup goes through");
    for (const key of askedKeys) assert.ok(askedPhone.carried().has(key), `the next backup carries ${key}`);
    const rows = await backupRows(askedPhone.phone!);
    assert.deepEqual(Object.values(rows.songs).sort(), [...SAMPLES, ...three].sort(), `the account's backup holds its 15 songs and the 3 songs (${js(rows)})`);
    assert.deepEqual(Object.values(rows.setlists).sort(), [...SHIPPED_SETLISTS, "Friday Set"].sort(), "and the setlist");
    const other = new Device();
    other.library();
    await other.signIn(al);
    assert.deepEqual(other.titles(), [...SAMPLES, ...three], "a second phone on the account gets the 3 songs");
    const set = other.library().setlists.find((setlist) => setlist.name === "Friday Set");
    const songs = other.library().songs;
    assert.deepEqual(set?.songRefs.map((ref) => songs.find((song) => song.ref === ref)?.title), three, "and the setlist with them in order");
    assert.deepEqual(other.waiting(), { songs: 0, setlists: 0 }, "and is not asked");
    await other.signOut();
    await askedPhone.signOut();
  });

  // not now, then a relaunch, then Move them
  const bea = await player("Bea Drums");
  await check(NAMES.notNow, async () => {
    const phone = new Device();
    phone.library();
    const { keys } = makeSongs(phone, three, "Saturday Set");
    await phone.signIn(bea);
    phone.notNow();
    assert.equal(phone.askFor(), null, "Not now: the ask is answered");
    for (let at = 0; at < (10 * 60_000) / BACKUP_EVERY_MS; at += 1) await phone.sync({ onlyIfChanged: true });
    for (let turn = 0; turn < 3; turn += 1) {
      await phone.sync({ onlyIfChanged: true, keepalive: true });
      await phone.sync();
    }
    none(phone.carried(), keys, "10 fake minutes and 3 visibility changes after Not now");
    assert.deepEqual(await backupRows(phone.phone!), { songs: {}, setlists: {} }, "the account's backup holds none of them");
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "they still wait");
    for (const title of [...three, "Saturday Set"]) assert.deepEqual(phone.keptAt(title), [KEYS.library], `${title} is still on the phone`);
    app = await loadApp();
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "after a relaunch they still wait");
    assert.equal(phone.askFor(), null, "and a relaunch does not ask again (the row is the reminder)");
    assert.equal(phone.move(), true, "Move them from the row goes through after the relaunch");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    for (const key of keys) assert.ok(phone.carried().has(key), `the backup carries ${key}`);
    const rows = await backupRows(phone.phone!);
    assert.deepEqual(Object.values(rows.songs).sort(), [...three].sort(), "the account's backup holds them");
    await phone.signOut();
  });

  // a song edited after Not now
  const cy = await player("Cy Keys");
  await check(NAMES.edited, async () => {
    const phone = new Device();
    phone.library();
    const { ids, keys } = makeSongs(phone, three, "Sunday Set");
    await phone.signIn(cy);
    phone.notNow();
    assert.ok(phone.use().replaceOwnSong(ids[0], { ...SONG, title: "Lantern Road (slow)" }), "the song is edited");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    assert.ok(phone.carried().has(keys[0]), "the edited song backs up");
    none(phone.carried(), keys.slice(1), "the other 2 songs and the setlist");
    assert.deepEqual(Object.values((await backupRows(phone.phone!)).songs), ["Lantern Road (slow)"], "the account's backup holds the edited song only");
    assert.deepEqual(phone.waiting(), { songs: 2, setlists: 1 }, "the other 2 and the setlist still wait");
    await phone.signOut();
  });

  // only built-ins
  const dee = await player("Dee Horns");
  await check(NAMES.builtIns, async () => {
    const phone = new Device().existing();
    phone.library();
    const builtIn = phone.library().songs[0];
    assert.ok(phone.use().saveScrollPercent(builtIn.ref, 40), "a built-in song's scroll setting is saved");
    await phone.signIn(dee);
    assert.deepEqual(phone.waiting(), { songs: 0, setlists: 0 }, "nothing waits");
    assert.equal(phone.askFor(), null, "no ask");
    assert.equal(Object.values(phone.leftBy()).filter((mark) => mark[0] === PHONE).length, 0, `nothing is held by ${PHONE}`);
    assert.deepEqual(phone.titles(), SAMPLES, "My Songs lists the built-ins");
    assert.ok((await phone.sync()).ok, "the next sync goes through");
    assert.deepEqual(await backupRows(phone.phone!), SHIPPED_ROWS, "and they are the account's own, backed up");
    await phone.signOut();
    const fresh = new Device();
    assert.ok(fresh.use().saveScrollPercent(fresh.library().songs[0].ref, 40), "a starter song's scroll setting is saved");
    await fresh.signIn(await player("Kit Horns"));
    assert.deepEqual(fresh.waiting(), { songs: 0, setlists: 0 }, "starter songs nobody edited do not wait");
    assert.equal(fresh.askFor(), null, "and ask nothing");
    await fresh.signOut();
  });

  // the account has songs of its own, under the same ids
  const eve = await player("Eve Strings");
  await check(NAMES.accountHasSongs, async () => {
    const own = new Device().existing();
    own.library();
    await own.signIn(eve);
    const theirs = makeSongs(own, ["Eve One", "Eve Two"], "Eve Set");
    assert.ok((await own.sync()).ok, "Eve's own phone backs up");
    const before = await backupRows(own.phone!);
    assert.deepEqual(Object.values(before.songs).sort(), [...SAMPLES, "Eve One", "Eve Two"].sort(), "Eve's backup holds the 15 songs and Eve's 2");

    const phone = new Device().existing();
    phone.library();
    const mine = makeSongs(phone, ["Phone One", "Phone Two"], "Phone Set");
    assert.deepEqual(mine.ids, theirs.ids, "the phone's songs have the same ids as the account's");
    await phone.signIn(eve);
    assert.deepEqual(phone.waiting(), { songs: 2, setlists: 1 }, "the phone's 2 songs and setlist wait while the account's songs come down");
    assert.equal(phone.askFor(), eve.userId, "asked");
    none(phone.carried(), mine.keys, "the phone's songs before the tap");
    assert.deepEqual(phone.titles(), [...SAMPLES, "Eve One", "Eve Two"], "My Songs lists the account's songs only");
    assert.equal(phone.move(), true, "Move them goes through");
    assert.deepEqual(phone.titles().sort(), [...SAMPLES, "Eve One", "Eve Two", "Phone One", "Phone Two"].sort(), "both sets list, none replaced");
    const songs = phone.library().songs;
    const refsOf = (name: string) => phone.library().setlists.find((setlist) => setlist.name === name)?.songRefs.map((ref) => songs.find((song) => song.ref === ref)?.title);
    assert.deepEqual(refsOf("Phone Set"), ["Phone One", "Phone Two"], "the phone's setlist still holds the phone's songs");
    assert.deepEqual(refsOf("Eve Set"), ["Eve One", "Eve Two"], "the account's setlist still holds the account's songs");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    const after = await backupRows(phone.phone!);
    for (const [key, title] of Object.entries(before.songs)) assert.equal(after.songs[key], title, `the account's ${title} keeps its row ${key}`);
    assert.deepEqual(Object.values(after.songs).sort(), [...SAMPLES, "Eve One", "Eve Two", "Phone One", "Phone Two"].sort(), `the backup holds the 15 and all 4 (${js(after.songs)})`);
    assert.deepEqual(Object.values(after.setlists).sort(), [...SHIPPED_SETLISTS, "Eve Set", "Phone Set"].sort(), "and both setlists");
    await phone.signOut();
    await own.signOut();
  });

  // a second account
  const fay = await player("Fay Reed");
  const gus = await player("Gus Bow");
  await check(NAMES.second, async () => {
    const phone = new Device().existing();
    phone.library();
    const { keys } = makeSongs(phone, three, "Shared Set");
    await phone.signIn(fay);
    phone.notNow();
    await phone.signOut();
    for (const key of keys) assert.equal(phone.leftBy()[key]?.[0], PHONE, `after the first account signs out ${key} is still held by ${PHONE}`);
    await phone.signIn(gus);
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "the second account finds them waiting");
    assert.equal(phone.askFor(), gus.userId, "and is asked");
    assert.equal(phone.move(), true, "it moves them");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    assert.deepEqual(Object.values((await backupRows(phone.phone!)).songs).sort(), [...three].sort(), "the second account's backup holds them");
    await phone.signOut();
    phone.sent = [];
    await phone.signIn(fay);
    assert.deepEqual(phone.titles(), SAMPLES, "the first account back sees none of them");
    assert.deepEqual(phone.waiting(), { songs: 0, setlists: 0 }, "nothing waits");
    assert.equal(phone.askFor(), null, "and there is no ask");
    none(phone.carried(), keys, "the first account back");
    assert.deepEqual(await backupRows(phone.phone!), SHIPPED_ROWS, "the first account's backup holds its 15 songs and 2 setlists and none of them");
    await phone.signOut();
  });

  // delete account
  const hal = await player("Hal Fife");
  const ida = await player("Ida Lute");
  await check(NAMES.deleted, async () => {
    const phone = new Device();
    phone.library();
    makeSongs(phone, three, "Kept Set");
    await phone.signIn(hal);
    phone.notNow();
    const halSong = phone.use().addOwnSong({ ...SONG, title: "Hal's Own" });
    assert.ok(halSong !== null, "the account's own song is saved");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    assert.equal(phone.use().forgetAccountHere(hal.userId), true, "the deleted account's things leave the phone");
    phone.use().backupOff();
    globalThis.fetch = realFetch;
    assert.deepEqual(phone.keptAt("Hal's Own"), [], "the deleted account's own song is gone");
    for (const title of [...three, "Kept Set"]) assert.deepEqual(phone.keptAt(title), [KEYS.library], `${title} is still on the phone`);
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "and still waiting");
    await phone.signIn(ida);
    assert.equal(phone.askFor(), ida.userId, "the next account is asked");
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "about all of them");
    await phone.signOut();
  });

  // same account back after the session ended
  const jo = await player("Jo Harp");
  await check(NAMES.sameBack, async () => {
    const phone = new Device();
    phone.library();
    makeSongs(phone, ["Before One"], null);
    await phone.signIn(jo);
    assert.equal(phone.move(), true, "Move them goes through");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    // The session ends on the server: the backup state stays and SESSION_ENDED_KEY is set (session-end-keep-data).
    phone.store.setItem(KEYS.ended, "1");
    const meanwhile = phone.use().addOwnSong({ ...SONG, title: "While Ended" });
    assert.ok(meanwhile !== null, "a song is saved while the session has ended");
    const marks = phone.store.getItem(KEYS.leftBy);
    phone.store.removeItem(KEYS.ended);
    app = await loadApp();
    phone.phone = await session(jo);
    phone.use().backupOn(jo.userId);
    assert.equal(phone.store.getItem(KEYS.leftBy), marks, "the same account back marks nothing again");
    assert.equal(phone.askFor(), null, "and is not asked");
    assert.deepEqual(phone.waiting(), { songs: 0, setlists: 0 }, "nothing waits");
    phone.sent = [];
    assert.ok((await phone.sync()).ok, "the backup goes through");
    assert.ok(phone.carried().has(`leadSheetsSong.${meanwhile}`), "the song saved meanwhile backs up as the account's");
    await phone.signOut();
  });

  // refused storage write during Move them
  const kit = await player("Kit Oboe");
  await check(NAMES.refusedModel, async () => {
    const phone = new Device();
    phone.library();
    const { keys } = makeSongs(phone, three, "Refused Set");
    await phone.signIn(kit);
    const before = new Map(phone.store.map);
    phone.store.refuse = true;
    let answer: boolean | string;
    try {
      answer = phone.move();
    } catch (error) {
      answer = `threw ${String(error)}`;
    }
    phone.store.refuse = false;
    assert.equal(answer, false, "Move them says it did not go through");
    assert.deepEqual([...phone.store.map].filter(([key, value]) => before.get(key) !== value), [], "nothing on the phone changed");
    assert.deepEqual(phone.waiting(), { songs: 3, setlists: 1 }, "the songs still wait");
    assert.equal(phone.askFor(), kit.userId, "and the ask stays");
    assert.ok((await phone.sync()).ok, "a sync after the refusal goes through");
    none(phone.carried(), keys, "after the refused move");
    assert.equal(phone.move(), true, "Move them works once writes work again");
    assert.ok((await phone.sync()).ok, "the backup goes through");
    for (const key of keys) assert.ok(phone.carried().has(key), `the backup carries ${key}`);
    await phone.signOut();
  });
}

// ---------------------------------------------------------------- the seeded loop, against a stand-in backup room

/** mulberry32: the same seed gives the same phone. */
function random(seedValue: number) {
  let a = seedValue >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One account's backup room, as the self room keeps it: rows by key with a rev, every row past `since` in each reply. */
class StandInRoom {
  rev = 0;
  rows = new Map<string, { value: string | null; rev: number }>();
  answer(init?: RequestInit) {
    const body = JSON.parse(String(init?.body ?? "{}")) as { since: number; changes: { key: string; kind: string; value: string | null }[] };
    for (const change of body.changes ?? []) {
      this.rev += 1;
      this.rows.set(change.key, { value: change.value, rev: this.rev });
    }
    const rows = [...this.rows].filter(([, row]) => row.rev > (body.since ?? 0)).map(([key, row]) => ({ key, value: row.value, rev: row.rev }));
    const counts: Record<string, number> = {};
    for (const [key, row] of this.rows) {
      if (row.value === null) continue;
      const kind = key.startsWith("leadSheetsSong.") ? "song" : key.startsWith("leadSheetsSetlist.") ? "setlist" : key.startsWith("leadSheetsScrollPercent") ? "scroll" : "other";
      counts[kind] = (counts[kind] ?? 0) + 1;
    }
    return new Response(js({ rev: this.rev, rows, counts, library: "account" }), { status: 200, headers: { "content-type": "application/json" } });
  }
}

/** One seeded phone. `existing` starts it with the 15 songs the app shipped until Dec 2026, else it is a new phone with the starter songs. */
async function loopPhone(seedValue: number, existing: boolean) {
  const rand = random(seedValue);
  const pick = (n: number) => Math.floor(rand() * n);
  const rooms = new Map<string, StandInRoom>();
  let on = "";
  const phone = new Device();
  if (existing) phone.existing();
  phone.net = async (path, init) => {
    if (!path.includes("/api/backup")) return new Response("{}", { status: 404 });
    if (!rooms.has(on)) rooms.set(on, new StandInRoom());
    return rooms.get(on)!.answer(init);
  };
  const signIn = async (account: string) => {
    on = account;
    phone.use().backupOn(account);
    const result = await phone.sync();
    assert.ok(result.ok, `seed ${seedValue}: the sync for ${account} went through (${js(result)})`);
  };
  phone.library();
  const seedSongs = phone.library().songs.map((song) => song.id);

  // An earlier account left items here.
  const earlier = `01EARLIER${seedValue}`;
  const leftKeys: string[] = [];
  let earlierHere = false;
  if (rand() < 0.5) {
    earlierHere = true;
    await signIn(earlier);
    for (let i = 0, n = pick(3); i < n; i += 1) {
      const id = phone.use().addOwnSong({ ...SONG, title: `L${seedValue}-${i}` });
      leftKeys.push(`leadSheetsSong.${id}`);
    }
    if (rand() < 0.5) {
      const id = seedSongs[1 + pick(seedSongs.length - 1)];
      if (phone.use().replaceOwnSong(id, { ...SONG, title: `LE${seedValue}` })) leftKeys.push(`leadSheetsSong.${id}`);
    }
    assert.ok((await phone.sync()).ok, `seed ${seedValue}: the earlier account backs up`);
    phone.use().backupOff();
  }
  const leftBySomeone = new Set(Object.keys(phone.leftBy()));

  // No-account use: own songs, a setlist, edited built-ins nobody edited before, per-song settings, built-in settings.
  const titles: string[] = [];
  const guestKeys: string[] = [];
  const songIds: number[] = [];
  for (let i = 0, n = pick(5); i < n; i += 1) {
    const title = `G${seedValue}-${i}`;
    const id = phone.use().addOwnSong({ ...SONG, title })!;
    songIds.push(id);
    titles.push(title);
    guestKeys.push(`leadSheetsSong.${id}`);
    if (rand() < 0.4) {
      phone.use().saveScrollPercent(phone.use().localRef(id), 10 + pick(80));
      guestKeys.push(`leadSheetsScrollPercent.${id}`);
    }
  }
  for (let i = 0, n = pick(2); i < n; i += 1) {
    const id = seedSongs[pick(seedSongs.length)];
    if (leftBySomeone.has(`leadSheetsSong.${id}`) || guestKeys.includes(`leadSheetsSong.${id}`)) continue;
    const title = `GE${seedValue}-${i}`;
    if (!phone.use().replaceOwnSong(id, { ...SONG, title })) continue;
    titles.push(title);
    guestKeys.push(`leadSheetsSong.${id}`);
  }
  const setlistNames: string[] = [];
  const setlistSongs = new Map<string, string[]>();
  for (let i = 0, n = songIds.length ? pick(3) : 0; i < n; i += 1) {
    const name = `S${seedValue}-${i}`;
    const chosen = songIds.filter(() => rand() < 0.6);
    const id = phone.use().addOwnSetlist({ name, songIds: chosen });
    setlistNames.push(name);
    setlistSongs.set(name, chosen.map((songId) => titles[songIds.indexOf(songId)]));
    guestKeys.push(`leadSheetsSetlist.${id}`);
  }
  const firstSong = phone.library().songs[0];
  if (rand() < 0.3 && firstSong) phone.use().saveScrollPercent(firstSong.ref, 33);
  const songCount = guestKeys.filter((key) => key.startsWith("leadSheetsSong.")).length;

  // The new account may already hold songs under the same ids.
  const account = `01ACCOUNT${seedValue}`;
  const room = new StandInRoom();
  rooms.set(account, room);
  const accountTitles: string[] = [];
  if (rand() < 0.4) {
    const other = new Device();
    other.library();
    for (let i = 0, n = 1 + pick(3); i < n; i += 1) {
      const title = `A${seedValue}-${i}`;
      other.use().addOwnSong({ ...SONG, title });
      accountTitles.push(title);
    }
    for (const [key, value] of other.items()) room.rows.set(key, { value, rev: ++room.rev });
    phone.use();
  }
  const accountRows = new Map([...room.rows].map(([key, row]) => [key, row.value]));

  phone.sent = [];
  await signIn(account);
  for (let i = 0, n = pick(3); i < n; i += 1) await phone.sync();
  none(phone.carried(), [...guestKeys, ...leftKeys], `seed ${seedValue}: before the tap`);
  assert.deepEqual(phone.waiting(), { songs: songCount, setlists: setlistNames.length }, `seed ${seedValue}: the waiting count is real`);
  assert.equal(phone.askFor(), songCount + setlistNames.length > 0 ? account : null, `seed ${seedValue}: asked exactly when something waits`);

  const everyTitle = [...titles, ...setlistNames];
  if (rand() < 0.5) {
    assert.equal(phone.move(), true, `seed ${seedValue}: Move them goes through`);
    assert.ok((await phone.sync()).ok, `seed ${seedValue}: the sync after Move them goes through`);
    assert.deepEqual(phone.waiting(), { songs: 0, setlists: 0 }, `seed ${seedValue}: nothing waits after Move them`);
    const lib = phone.library();
    const shown = new Set([...lib.songs.map((song) => song.title), ...lib.setlists.map((setlist) => setlist.name)]);
    for (const title of [...everyTitle, ...accountTitles]) assert.ok(shown.has(title), `seed ${seedValue}: ${title} lists after Move them`);
    for (const [name, want] of setlistSongs) {
      const set = lib.setlists.find((setlist) => setlist.name === name);
      assert.deepEqual(set?.songRefs.map((ref) => lib.songs.find((song) => song.ref === ref)?.title), want, `seed ${seedValue}: ${name} holds its own songs`);
    }
    const onServer = new Set(
      [...room.rows.values()].flatMap((row) => {
        if (row.value === null) return [];
        const item = JSON.parse(row.value).item ?? {};
        return [titleOf(item) || item.name || ""];
      }),
    );
    for (const title of everyTitle) assert.ok(onServer.has(title), `seed ${seedValue}: ${title} is in the account's backup`);
    for (const [key, value] of accountRows) assert.equal(room.rows.get(key)?.value, value, `seed ${seedValue}: the account's ${key} is not replaced`);
  } else {
    phone.use().dropPhoneAsk?.();
    for (let i = 0; i < 3; i += 1) await phone.sync({ onlyIfChanged: rand() < 0.5 });
    none(phone.carried(), [...guestKeys, ...leftKeys], `seed ${seedValue}: after Not now`);
    assert.deepEqual(phone.waiting(), { songs: songCount, setlists: setlistNames.length }, `seed ${seedValue}: they still wait after Not now`);
    for (const title of everyTitle) assert.ok(phone.keptAt(title).length > 0, `seed ${seedValue}: ${title} is still on the phone`);
  }
  for (const key of leftKeys) assert.ok(!phone.carried().has(key), `seed ${seedValue}: the earlier account's ${key} never went out`);

  const listed = phone.titles();
  assert.equal(new Set(listed).size, listed.length, `seed ${seedValue}: no song lists twice (${listed})`);
  if (!existing) {
    for (const title of STARTERS) assert.ok(!listed.includes(title), `seed ${seedValue}: an account made elsewhere is given no starter song`);
    return;
  }
  // Each of the 15 is the first account's own: in its backup, or on the phone when the player edited it or another account holds it.
  assert.ok((await phone.sync()).ok, `seed ${seedValue}: the last sync goes through`);
  const heldFor = (room: StandInRoom | undefined, key: string) => !!room?.rows.get(key)?.value;
  for (const { id, title } of seed.songs) {
    const key = `leadSheetsSong.${id}`;
    if (guestKeys.includes(key)) assert.ok(phone.items().has(key) || heldFor(room, key) || phone.keptAt(title).length > 0, `seed ${seedValue}: edited old song ${id} is on the phone or backed up`);
    else assert.ok(heldFor(earlierHere ? rooms.get(earlier) : room, key), `seed ${seedValue}: old song ${id} is in the backup of the first account that signed in`);
  }
}

async function loopCase() {
  await check(NAMES.loop, async () => {
    for (let n = 0; n < PHONES * 2; n += 1) {
      const seedValue = 20261218 + Math.floor(n / 2);
      const existing = n % 2 === 1;
      try {
        await loopPhone(seedValue, existing);
      } catch (error) {
        throw new Error(`failing seed ${seedValue}, ${existing ? "existing" : "new"} phone: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  });
}

// ---------------------------------------------------------------- the screens, in headless Chrome
const page = await appPage(site);
const SHEET = `document.querySelector(".account-sheet[data-step]")`;
/** Re-pin (signin-wall-on): the sign-in screen with no ✕ and nothing of the app behind it. */
const WALL = `${SHEET}?.dataset.step === "start" && !${SHEET}.querySelector(".account-close") && !document.querySelector(".shell-header")`;
let script: string | null = null;

/** A fresh phone: storage and cookies cleared, `set` written once before the first load, every /api/backup body kept in `__backups`. */
async function launch({ set = {}, width = 390 }: { set?: Record<string, string>; width?: number } = {}) {
  if (script) await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: script });
  const source = `(() => {
    try {
      if (!sessionStorage.getItem("__seeded")) {
        sessionStorage.setItem("__seeded", "1");
        for (const [key, value] of Object.entries(${js(set)})) localStorage.setItem(key, value);
      }
    } catch {}
    window.__backups = [];
    const real = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (String(input).includes("/api/backup")) window.__backups.push(String(init?.body ?? ""));
      return real(input, init);
    };
  })()`;
  script = (await site.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
  await size(width);
  await site.send("Page.navigate", { url: "about:blank" });
  await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await site.send("Network.clearBrowserCookies");
  await site.send("WebAuthn.disable");
  await site.send("WebAuthn.enable");
  await site.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  // Re-pin (signin-wall-on): a phone with no account opens on the sign-in wall once the Worker answers that an account is required,
  // even one that held "not required" from before (its no-account songs stay in storage, not on screen).
  await page.until(WALL, "the sign-in wall on a phone with no account", 15000);
  await settle(400);
}
async function relaunch() {
  await site.send("Page.reload");
  await page.library();
  await settle(400);
}
async function size(width: number) {
  await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1024 });
}
const songTitles = () => site.evaluate<string[]>(`[...document.querySelectorAll(".song-list .song-title")].map((el) => el.textContent.trim())`);
const sheetText = () => site.evaluate<string>(`${SHEET}?.innerText ?? ""`);
const step = () => site.evaluate<string | null>(`${SHEET}?.dataset.step ?? null`);
/** Every /api/backup request body this page load sent, joined. */
const backups = () => site.evaluate<string>(`(window.__backups ?? []).join("\\n")`);

/** The library text a phone holds after `titles` and one setlist are made with no account, from the app's own storage module. */
function phoneLibrary(titles: string[], setlist: string | null, existing = false) {
  const maker = new Device();
  if (existing) maker.existing();
  maker.library();
  makeSongs(maker, titles, setlist);
  const text = maker.store.getItem(KEYS.library)!;
  return { [KEYS.library]: text, [KEYS.required]: "0" };
}

/** Sign up with Face ID from Settings and stop on the account step with the sheet open. */
async function signUpToAccount(name: string) {
  // Re-pin (signin-wall-on): signed out, the sign-in sheet is the wall, already open at the start screen.
  if (!(await site.evaluate<boolean>(WALL))) {
    await page.openMenu();
    await page.pick("Sign in");
  }
  await page.until(`${SHEET}?.dataset.step === "start"`, "the start screen");
  await page.click("New here? Create an account", SHEET);
  await page.type("Your name (what bandmates see)", name);
  await page.click("Sign in with Face ID or fingerprint", SHEET);
  await page.until(`["nudge", "account"].includes(${SHEET}?.dataset.step) || !${SHEET}`, "the end of Create account", 15000);
  if ((await step()) === "nudge") await page.click("Not now", SHEET);
  await settle(300);
  // Re-pin (signin-wall-on): signed up from the wall, the sheet closes itself into the app; the account step (and its ask) is then
  // the first Account the player opens from Settings.
  if (!(await site.evaluate<boolean>(`!!${SHEET}`))) {
    await page.openMenu();
    await page.pick("Account");
  }
  await page.until(`${SHEET}?.dataset.step === "account"`, "the account step");
  await settle(600);
}
async function closeSheet() {
  await page.click("✕", `${SHEET}?.querySelector(".account-top")`);
  await page.until(`!${SHEET}`, "the sheet to close");
  await page.closeMenu();
}
async function openAccount() {
  await page.openMenu();
  await page.pick("Account");
  await page.until(`${SHEET}?.dataset.step === "account"`, "the account screen");
  await settle(300);
}

/** Layout problems of the sign-in sheet at this width and theme: small controls, wrapped buttons at 360 px, sideways scroll, glassy panels. */
async function look(width: number, theme: string, what: string, problems: string[]) {
  await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
  await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  await settle(150);
  if (SHOTS) writeFileSync(join(SHOTS, `move-songs-${what}-${width}-${theme}.png`), Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  const seen = await site.evaluate<{ page: number; small: string[]; wrapped: string[]; glassy: boolean; bg: string; fg: string; buttons: string[] }>(`(() => {
    const sheet = ${SHEET};
    const controls = [...sheet.querySelectorAll("button")].filter((el) => [${js(WORDS.move)}, ${js(WORDS.notNow)}].includes(el.textContent.trim()));
    const small = controls.filter((el) => { const r = el.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).map((el) => el.textContent.trim());
    const lines = (el) => { const range = document.createRange(); range.selectNodeContents(el); return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size; };
    const wrapped = controls.filter((el) => lines(el) > 1).map((el) => el.textContent.trim());
    const styles = [sheet, ...sheet.querySelectorAll("*")].map((el) => getComputedStyle(el));
    const glassy = styles.some((style) => /gradient/.test(style.backgroundImage) || (style.backdropFilter && style.backdropFilter !== "none"));
    const style = getComputedStyle(sheet);
    return { page: document.documentElement.scrollWidth, small, wrapped, glassy, bg: style.backgroundColor, fg: style.color, buttons: controls.map((el) => el.textContent.trim()) };
  })()`);
  if (seen.buttons.length === 0) problems.push(`${what} ${width} ${theme}: no ${WORDS.move} or ${WORDS.notNow} button`);
  if (seen.page > width) problems.push(`${what} ${width} ${theme}: sideways scroll ${seen.page}`);
  if (seen.small.length) problems.push(`${what} ${width} ${theme}: under 44 px: ${js(seen.small)}`);
  if (width === 360 && seen.wrapped.length) problems.push(`${what} ${width} ${theme}: buttons on two lines: ${js(seen.wrapped)}`);
  if (seen.glassy) problems.push(`${what} ${width} ${theme}: a gradient or glassy panel`);
  if (seen.bg === seen.fg) problems.push(`${what} ${width} ${theme}: text the color of its panel`);
}

async function screenCases() {
  const three = ["Lantern Road", "Porch Swing", "Old Mill"];
  const what = "3 songs and 1 setlist";

  // Signing up on an existing player's phone keeps its 15 songs; signing up on a new phone gives the three starter songs.
  for (const existing of [true, false]) {
    const had = existing ? SAMPLES : STARTERS;
    const who = existing ? "existing phone, 15 songs" : "new phone, 3 starter songs";
    await check(`${NAMES.askScreen} (${who})`, async () => {
      await launch({ set: phoneLibrary(three, "Friday Set", existing) });
      // Re-pin (signin-wall-on): with no account the wall covers the app, so no song lists; the 3 songs wait in the phone's storage.
      assert.deepEqual(await songTitles(), [], "with no account no song lists behind the wall");
      const stored = await site.evaluate<string>(`localStorage.getItem(${js(KEYS.library)}) ?? ""`);
      assert.ok(three.every((title) => stored.includes(title)), "the 3 songs are on the phone");
      await signUpToAccount(existing ? "Lu Mover" : "Lee Mover");
      assert.equal(await step(), "account", "the ask is on the account step");
      const text = await sheetText();
      assert.ok(text.includes(WORDS.ask(what)), `the ask names 3 songs and 1 setlist (${js(text)})`);
      const sent = await backups();
      assert.ok(sent.length > 0, "the sign-up's backup request went out");
      for (const title of [...three, "Friday Set"]) assert.ok(!sent.includes(title), `no backup request carried ${title} before any tap`);
      await closeSheet();
      assert.deepEqual(await songTitles(), az(had), "after closing the sheet (Not now) My Songs does not list them");
      await openAccount();
      const reopened = await sheetText();
      assert.ok(!reopened.includes(WORDS.ask(what)), "reopened, the ask is not shown again");
      assert.ok(reopened.includes(WORDS.row(what)), `the row names the count (${js(reopened)})`);
      await closeSheet();
      await relaunch();
      assert.deepEqual(await songTitles(), az(had), "after a relaunch they still do not list");
      assert.ok(!(await backups()).includes("Lantern Road"), "and the relaunch's backup did not carry them");
      await openAccount();
      const after = await sheetText();
      assert.ok(!after.includes(WORDS.ask(what)), "after a relaunch there is no ask");
      assert.ok(after.includes(WORDS.row(what)), "and the row is still there");
      await page.click(WORDS.move, SHEET);
      await page.until(`!${SHEET}.innerText.includes(${js(WORDS.row(what))})`, "the row to go once they moved");
      await closeSheet();
      await page.until(`document.querySelectorAll(".song-list .song-title").length === ${had.length + 3}`, "the 3 songs to list");
      assert.deepEqual(await songTitles(), az([...had, ...three]), "Move them lists them at once");
      await page.until(`(window.__backups ?? []).join("").includes("Lantern Road")`, "a backup request carrying the moved songs", 8000);
    });
  }

  for (const existing of [true, false]) {
    await check(`${NAMES.noAskScreen} (${existing ? "existing phone, 15 songs" : "new phone, 3 starter songs"})`, async () => {
      await launch({ set: phoneLibrary([], null, existing) });
      await signUpToAccount(existing ? "Mo Plain" : "May Plain");
      const text = await sheetText();
      assert.ok(!/from this phone into your account\?/.test(text), `no ask (${js(text)})`);
      assert.ok(!/from before your account/.test(text), "no row");
      await closeSheet();
      assert.deepEqual(await songTitles(), existing ? az(SAMPLES) : STARTERS, existing ? "the 15 songs stay, and no starter song is added" : "a new account lists exactly the three starter songs");
    });
  }

  await check(NAMES.refusedScreen, async () => {
    await launch({ set: phoneLibrary(three, "Friday Set", true) });
    await signUpToAccount("Ned Refused");
    assert.ok((await sheetText()).includes(WORDS.ask(what)), "the ask is shown");
    await site.evaluate(`(() => { window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException("refused", "QuotaExceededError"); }; })()`);
    await page.click(WORDS.move, SHEET);
    await settle(500);
    const refused = await sheetText();
    await site.evaluate(`Storage.prototype.setItem = window.__setItem`);
    assert.ok(refused.includes(WORDS.refused), `the ask says the move did not go through (${js(refused)})`);
    assert.ok(refused.includes(WORDS.ask(what)), "and the ask stays");
    assert.equal(await step(), "account", "on the account step");
    await page.click(WORDS.move, SHEET);
    await page.until(`!${SHEET}.innerText.includes(${js(WORDS.ask(what))})`, "the ask to go once Move them goes through");
    assert.ok(!(await sheetText()).includes(WORDS.refused), "and the refusal words go with it");
    await closeSheet();
    assert.deepEqual(await songTitles(), az([...SAMPLES, ...three]), "the songs list");
  });

  await check(NAMES.screens, async () => {
    const problems: string[] = [];
    for (const width of WIDTHS) {
      await launch({ set: phoneLibrary([...three, "Blue Hour", "Cold Creek", "Dry Gulch", "Elm Street", "Fox Run", "Gold Rush", "High Road", "Iron Gate", "Jade Bay"], "Friday Set"), width });
      await signUpToAccount(`Screens ${width}`);
      const many = "12 songs and 1 setlist";
      if (!(await sheetText()).includes(WORDS.ask(many))) problems.push(`${width}: no ask for ${many}`);
      for (const theme of THEMES) await look(width, theme, "ask", problems);
      await page.click(WORDS.notNow, SHEET);
      if (!(await sheetText()).includes(WORDS.row(many))) problems.push(`${width}: no row after Not now`);
      for (const theme of THEMES) await look(width, theme, "row", problems);
      await closeSheet();
    }
    assert.deepEqual(problems, [], "ask and row layout problems");
  });

  await check("the screens raised no errors", async () => {
    assert.deepEqual(await page.errors(), []);
  });
}

try {
  await phoneCases();
  await loopCase();
  await screenCases();
} finally {
  await site.close();
  await worker.dispose();
}

console.log(`\n${ran - failed} of ${ran} cases ok${failed ? `, ${failed} FAIL` : ""}`);
if (!failed) console.log("check:move-songs passed: no-account songs wait for Move them, Not now leaves them on the phone, nothing is lost, and the ask and row fit");
process.exit(failed ? 1 : 0);
