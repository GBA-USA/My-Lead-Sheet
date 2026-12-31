import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { Library, LibraryFile, SongRef } from "../src/types.ts";
import { Phone, TEST_ORIGIN, startApi } from "./api-session.ts";

/**
 * check:account-library: a stored setlist can hold a song shared with the player (a `<room>/<song>` ref) beside its own
 * songs, and the account holds every own song and setlist so a second phone gets them. An own-songs-only setlist is
 * stored byte for byte as the build before refs stored it.
 */

type App = typeof import("../src/backup.ts") & typeof import("../src/storage.ts");
type Storage = typeof import("../src/storage.ts");

const root = fileURLToPath(new URL("..", import.meta.url));
/** The last build before setlists could hold a shared ref (origin/mls-int-20261113 at fe8bf11). */
const BEFORE_REFS = "fe8bf116e4803f131acb7882c07b896766ab0c25";
const seed = JSON.parse(readFileSync(new URL("../scripts/fixtures/seed-15.json", import.meta.url), "utf8")) as LibraryFile;
const SHARED: SongRef = "band-7f3a/song-91";
const FRIEND: SongRef = "dm-2c8e/song-4";
/** Brian's songs: all a new account holds. */
const STARTERS = ["Amazing Grace", "House of the Rising Sun", "Oh! Susanna"];
const local = (id: number): SongRef => `local/${id}`;
const { id: _seedId, ...songShape } = seed.songs[1];
const songNamed = (title: string, practiceTip = "") => ({ ...JSON.parse(JSON.stringify(songShape)), title, practiceTip });

let failures = 0;
async function test(name: string, body: () => Promise<void> | void) {
  try {
    await body();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
function expect(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}
const same = (a: unknown, b: unknown, what: string) => expect(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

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
    if (this.refuse) throw new DOMException("quota", "QuotaExceededError");
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
}

const useStore = (store: FakeStorage) => Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });

/** A bundle of `contents`, with the built-in library swapped for `seedFile` when given. */
async function bundle(contents: string, resolveDir: string, seedFile?: LibraryFile) {
  const plugins = seedFile ? [{ name: "seed", setup: (b: { onLoad: Function }) => b.onLoad({ filter: /library\.json$/ }, () => ({ contents: JSON.stringify(seedFile), loader: "json" })) }] : [];
  const result = await build({ stdin: { contents, resolveDir, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "neutral", logLevel: "silent", plugins });
  return Buffer.from(result.outputFiles[0].text).toString("base64");
}

/**
 * The seeded runs use the first four built-in songs and both built-in setlists cut to them, the same in both builds:
 * every load reads and prints the whole built-in library, and 500 runs over the full one take minutes.
 */
const smallSeed: LibraryFile = (() => {
  const songs = seed.songs.slice(0, 4);
  const kept = new Set(songs.map((song) => song.id));
  return { ...seed, songCount: songs.length, songs, setlists: seed.setlists.map((setlist) => ({ ...setlist, songIds: setlist.songIds.filter((id) => kept.has(id)) })) };
})();
const prints = new Map<string, string>();
let builds: Promise<{ before: Storage; now: Storage }> | null = null;
const appCode = await bundle(`export * from "./src/backup.ts"; export * from "./src/storage.ts";`, root);
/** A fresh module instance: what a reload of the app reads. */
const openApp = (): Promise<App> => import(`data:text/javascript;base64,${appCode}#${Math.random()}`);
const app = await openApp();
/** The library text an existing player's phone holds: the 15 songs and 2 setlists the app shipped until Dec 2026. */
const existingText = (library = seed) => app.withOwnLibraryItems(JSON.stringify(library), new Map());
function existingPhone() {
  const store = new FakeStorage();
  store.setItem(app.LIBRARY_KEY, existingText());
  useStore(store);
  return store;
}

const setlistOf = (library: Library, id: number) => library.setlists.find((setlist) => setlist.id === id);
const storedSetlist = (store: FakeStorage, id: number) => (JSON.parse(store.getItem(app.LIBRARY_KEY)!).setlists as Record<string, unknown>[]).find((setlist) => setlist.id === id);

/** A signed-out phone with three own songs. */
function phoneWithSongs(store = new FakeStorage()) {
  useStore(store);
  app.loadLibrary();
  const ids = app.addOwnSongs([songNamed("Lantern Road"), songNamed("Windmill Waltz"), songNamed("Harbor Lights")]);
  expect(!!ids && ids.every((id) => id !== null), `three own songs are added (${JSON.stringify(ids)})`);
  return { store, ids: ids as number[] };
}

try {
  await test("setlist keeps a shared ref across reload", async () => {
    const { store, ids } = phoneWithSongs();
    const id = app.addOwnSetlist({ name: "Friday", songIds: [ids[0]], copy: { id: "copy-1", canSendOn: false } })!;
    const refs = [local(ids[1]), SHARED, local(ids[0]), FRIEND];
    expect(app.saveOwnSetlist(id, "Friday", refs), "saveOwnSetlist takes a setlist holding a shared ref");
    const stored = storedSetlist(store, id)!;
    same(stored.songIds, [ids[1], ids[0]], "songIds keeps the own songs in order");
    same(stored.refs, refs, "refs keeps every entry in order");
    same(stored.copy, { id: "copy-1", canSendOn: false }, "the copy mark stays (EC-26)");
    const reloaded = await openApp();
    useStore(store);
    same(setlistOf(reloaded.loadLibrary(), id)?.songRefs, refs, "the setlist after a reload");
  });

  await test("a setlist of own songs only stores no refs", () => {
    const { store, ids } = phoneWithSongs();
    const id = app.addOwnSetlist({ name: "Own", songIds: [] })!;
    expect(app.saveOwnSetlist(id, "Own", [local(ids[2]), local(ids[0])]), "saveOwnSetlist takes own songs");
    same(storedSetlist(store, id), { id, name: "Own", songIds: [ids[2], ids[0]] }, "the stored setlist");
    expect(app.saveOwnSetlist(id, "Own", [local(ids[2]), SHARED]) && app.saveOwnSetlist(id, "Own", [local(ids[2])]), "a shared ref goes in and back out");
    same(storedSetlist(store, id), { id, name: "Own", songIds: [ids[2]] }, "the stored setlist once the shared ref is out");
  });

  await test("a malformed refs is dropped and songIds still loads", () => {
    for (const bad of ["band-7f3a/song-91", [SHARED, 4], ["no-slash"], ["local/x"], [SHARED, "a/b/c"], { 0: SHARED }]) {
      const { store, ids } = phoneWithSongs();
      const raw = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
      raw.setlists.push({ id: 40, name: "Bad", songIds: [ids[0], ids[1]], refs: bad });
      store.setItem(app.LIBRARY_KEY, JSON.stringify(raw));
      same(setlistOf(app.loadLibrary(), 40)?.songRefs, [local(ids[0]), local(ids[1])], `refs ${JSON.stringify(bad)}: the setlist loads from songIds`);
      expect(!("refs" in storedSetlist(store, 40)!), `refs ${JSON.stringify(bad)} is dropped from the stored setlist`);
    }
    const { ids } = phoneWithSongs();
    expect(!app.saveOwnSetlist(1, "Bad", [local(ids[0]), "no-slash" as SongRef]) && !app.saveOwnSetlist(1, "Bad", [local(ids[0]), "local/x"]), "saveOwnSetlist refuses a ref that is no ref");
  });

  await test("an older build's edit to songIds wins over stale refs", () => {
    const { store, ids } = phoneWithSongs();
    const raw = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
    // An older build deleted song ids[1] and moved ids[0] to 77: it rewrote songIds and carried refs along untouched.
    raw.setlists.push({ id: 41, name: "Stale", songIds: [77, ids[2]], refs: [local(ids[0]), SHARED, local(ids[1]), local(ids[2])] });
    store.setItem(app.LIBRARY_KEY, JSON.stringify(raw));
    same(setlistOf(app.loadLibrary(), 41)?.songRefs, [local(77), SHARED, local(ids[2])], "the setlist");
  });

  await test("an older build's song delete keeps the shared entry's place", () => {
    const { store, ids } = phoneWithSongs();
    const raw = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
    // An older build deleted song ids[0] from songIds (twice in the list) and carried refs along untouched.
    raw.setlists.push({ id: 42, name: "Deleted first", songIds: [ids[1], ids[2]], refs: [local(ids[0]), SHARED, local(ids[1]), local(ids[0]), local(ids[2])] });
    store.setItem(app.LIBRARY_KEY, JSON.stringify(raw));
    same(setlistOf(app.loadLibrary(), 42)?.songRefs, [SHARED, local(ids[1]), local(ids[2])], "the setlist");
  });

  await test("an older build's delete then move keeps the shared entry's place", () => {
    const { store, ids } = phoneWithSongs();
    const raw = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
    // An older build deleted ids[0], then moved ids[2] to 88. ids[1] is still in songIds, so the shared entry sits before it.
    raw.setlists.push({ id: 43, name: "Two old edits", songIds: [ids[1], 88], refs: [local(ids[0]), SHARED, local(ids[1]), local(ids[2])] });
    store.setItem(app.LIBRARY_KEY, JSON.stringify(raw));
    same(setlistOf(app.loadLibrary(), 43)?.songRefs, [SHARED, local(ids[1]), local(88)], "the setlist");
  });

  await test("an own song refs never named still shows", () => {
    const { store, ids } = phoneWithSongs();
    const raw = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
    raw.setlists.push({ id: 45, name: "Longer songIds", songIds: [ids[0], 99, ids[1], 98], refs: [local(ids[0]), SHARED, local(ids[1])] });
    store.setItem(app.LIBRARY_KEY, JSON.stringify(raw));
    same(setlistOf(app.loadLibrary(), 45)?.songRefs, [local(ids[0]), SHARED, local(99), local(ids[1]), local(98)], "the setlist");
  });

  await test("a non-canonical own ref is no ref", () => {
    for (const bad of ["local/", "local/1.0", "local/ 5", "local/05"]) {
      const { store, ids } = phoneWithSongs();
      const raw = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
      raw.setlists.push({ id: 44, name: "Odd", songIds: [ids[0], ids[1]], refs: [bad, SHARED] });
      store.setItem(app.LIBRARY_KEY, JSON.stringify(raw));
      same(setlistOf(app.loadLibrary(), 44)?.songRefs, [local(ids[0]), local(ids[1])], `refs [${bad}, shared]: the setlist loads from songIds`);
      expect(!("refs" in storedSetlist(store, 44)!), `refs [${bad}, shared] is dropped from the stored setlist`);
      expect(!app.saveOwnSetlist(44, "Odd", [local(ids[0]), bad as SongRef]), `saveOwnSetlist refuses ${bad}`);
    }
  });

  await test("song delete keeps refs in step", () => {
    const { store, ids } = phoneWithSongs();
    const id = app.addOwnSetlist({ name: "Sunday", songIds: [] })!;
    expect(app.saveOwnSetlist(id, "Sunday", [local(ids[0]), SHARED, local(ids[1]), local(ids[0])]), "the setlist saves");
    expect(app.removeOwnSong(ids[0]), "the song is deleted");
    same(storedSetlist(store, id), { id, name: "Sunday", songIds: [ids[1]], refs: [SHARED, local(ids[1])] }, "the stored setlist");
    expect(app.removeOwnSong(ids[1]), "the last own song is deleted");
    same(setlistOf(app.loadLibrary(), id)?.songRefs, [SHARED], "a setlist of one shared song");
  });

  await test("song move keeps refs in step", () => {
    const value = JSON.stringify({ item: { id: 5, name: "Gig", songIds: [3, 4], refs: [local(3), SHARED, local(4)] } });
    same(JSON.parse(app.setlistWithSongMoved(value, 3, 9)), { item: { id: 5, name: "Gig", songIds: [9, 4], refs: [local(9), SHARED, local(4)] } }, "the moved setlist");
    expect(app.setlistWithSongMoved(value, 8, 9) === value, "a setlist without the song is returned as it was");
  });

  await test("old-library take-in keeps refs in step", () => {
    // Rule flip (starter-songs-swap): only an existing player's phone holds the 15 songs, so its next song is 17.
    const store = existingPhone();
    app.loadLibrary();
    expect(app.addOwnSongs([songNamed("New tab song")])?.[0] === 17, "the new tab holds song 17");
    const old = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
    old.songs = old.songs.filter((song: { id: number }) => song.id !== 17);
    old.songs.push({ ...songNamed("Old tab song"), id: 17 });
    old.setlists.push({ id: 3, name: "Old tab set", songIds: [17, 2], refs: [SHARED, local(17), local(2)] });
    store.setItem(app.OLD_LIBRARY_KEY, JSON.stringify(old));
    expect(app.takeInOldLibrary(), "the old tab's song and setlist are taken in");
    const library = app.loadLibrary();
    const moved = library.songs.find((song) => song.title === "Old tab song")?.id;
    expect(moved === 18, `the old tab's song moves to 18 (got ${moved})`);
    same(setlistOf(library, 3)?.songRefs, [SHARED, local(18), local(2)], "the taken-in setlist");
    same(library.songs.map((song) => song.title), [...seed.songs.map((song) => song.title), "New tab song", "Old tab song"], "every song on the existing phone, once");
  });

  await test("an old tab's copy of a song and setlist edited here is not added twice, and a different edit is kept", () => {
    const editedPhone = (tip: string) => {
      const store = existingPhone();
      expect(app.replaceOwnSong(1, songNamed("Edited", "Same tip")) && app.saveOwnSetlist(1, "Sunday", [local(1)]), "the shipped song and setlist take an edit");
      const old = JSON.parse(store.getItem(app.LIBRARY_KEY)!);
      // A build before this one drops the print of a song or setlist it edits.
      delete old.seedPrints.songs[1];
      delete old.seedPrints.setlists[1];
      const chart = old.songs.find((song: { id: number }) => song.id === 1);
      expect(chart.chordpro.includes("Same tip"), "the edit is in the stored chart");
      chart.chordpro = chart.chordpro.replace("Same tip", tip);
      store.setItem(app.OLD_LIBRARY_KEY, JSON.stringify(old));
      const was = app.loadLibrary();
      app.takeInOldLibrary();
      return { was, now: app.loadLibrary() };
    };
    const same1 = editedPhone("Same tip");
    same(same1.now, same1.was, "the library after an old tab with the same edit");
    const other = editedPhone("Other tip");
    same(other.now.songs.filter((song) => song.title === "Edited").map((song) => song.practiceTip), ["Same tip", "Other tip"], "both edits of the song");
  });

  await test("a new phone's own songs leave the starter songs alone", () => {
    const { ids } = phoneWithSongs();
    const library = app.loadLibrary();
    same(library.songs.map((song) => song.title), [...STARTERS, "Lantern Road", "Windmill Waltz", "Harbor Lights"], "the new phone's songs");
    same(new Set([...seed.songs.map((song) => song.id), ...library.songs.map((song) => song.id)]).size, seed.songs.length + STARTERS.length + ids.length, "ids no other song had");
  });

  await test("an existing player can delete a song and a setlist the app shipped", async () => {
    const store = existingPhone();
    const full = app.loadLibrary();
    expect(app.removeOwnSong(7), "song 7 is deleted");
    const was = app.loadLibrary();
    same(was, { ...full, songs: full.songs.filter((song) => song.id !== 7) }, "the other 14 songs and both setlists stay");
    expect(app.removeOwnSetlist(1), "Worship Set is deleted");
    same(app.loadLibrary(), { ...was, setlists: was.setlists.filter((setlist) => setlist.id !== 1) }, "everything else stays");
    const reloaded = await openApp();
    useStore(store);
    same(reloaded.loadLibrary().setlists.map((setlist) => setlist.name), ["Biker church"], "the setlists after a reload");
    same(reloaded.loadLibrary().songs, was.songs, "the songs after a reload");
  });

  await test("a refused write changes nothing (EC-29)", () => {
    const { store, ids } = phoneWithSongs();
    const id = app.addOwnSetlist({ name: "Held", songIds: [] })!;
    expect(app.saveOwnSetlist(id, "Held", [SHARED, local(ids[0])]), "the setlist saves");
    const before = JSON.stringify([...store.map]);
    const shown = JSON.stringify(app.loadLibrary());
    store.refuse = true;
    expect(!app.saveOwnSetlist(id, "Held 2", [local(ids[1]), FRIEND]), "a refused save says so");
    expect(!app.removeOwnSong(ids[0]), "a refused song delete says so");
    store.refuse = false;
    expect(JSON.stringify([...store.map]) === before, "storage is unchanged");
    expect(JSON.stringify(app.loadLibrary()) === shown, "the library reads as before");
  });

  await test("500 seeds: own-only text is the same", async () => {
    const { before, now } = await bothBuilds();
    const started = Date.now();
    const failed: string[] = [];
    for (let seedNo = 1; seedNo <= 500 && failed.length === 0; seedNo += 1) {
      const problem = ownOnlyRun(seedNo, before, now);
      if (problem) failed.push(`seed ${seedNo}: ${problem}`);
    }
    expect(failed.length === 0, failed.join("; "));
    console.log(`     500 seeds ran in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  });

  await test("600 seeds: a setlist with shared refs edited by this build and the build before refs", async () => {
    const { before, now } = await bothBuilds();
    const tally: Tally = { thisBuild: 0, oneOld: 0, oldRun: 0, mixedRun: 0, mixedExact: 0 };
    const failed: string[] = [];
    for (let seedNo = 1; seedNo <= 600 && failed.length === 0; seedNo += 1) {
      const problem = mixedBuildRun(seedNo, before, now, tally);
      if (problem) failed.push(`seed ${seedNo}: ${problem}`);
    }
    expect(failed.length === 0, failed.join("; "));
    expect(tally.thisBuild > 1000 && tally.oneOld > 500 && tally.oldRun > 100 && tally.mixedRun > 100, `every kind of edit run is reached (${JSON.stringify(tally)})`);
    console.log(`     steps checked: ${JSON.stringify(tally)}`);
  });

  await workerCases();
} finally {
  if (failures > 0) {
    console.error(`check:account-library failed (${failures})`);
    process.exit(1);
  }
}
console.log("check:account-library passed: shared refs in a stored setlist, the own-only shape unchanged, and the account carries every own song and setlist to a second phone");

/** storage.ts of the build before refs and of this build, both on the small seed. Built once. */
function bothBuilds() {
  builds ??= (async () => {
    const tree = mkdtempSync(join(tmpdir(), "mls-before-refs-"));
    let before: Storage;
    try {
      execFileSync("tar", ["-x"], { cwd: tree, input: execFileSync("git", ["archive", "--format=tar", BEFORE_REFS, "src", "data"], { cwd: root, maxBuffer: 1 << 28 }) });
      const code = await bundle(`export * from "./src/storage.ts";`, tree, smallSeed);
      before = await import(`data:text/javascript;base64,${code}#${Math.random()}`);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
    const now: Storage = await import(`data:text/javascript;base64,${await bundle(`export * from "./src/storage.ts";`, root)}#${Math.random()}`);
    return { before, now };
  })();
  return builds;
}

/** Mulberry32 seeded by `seedNo`. */
function seededRandom(seedNo: number) {
  let state = seedNo >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Steps checked, by the older-build deletes and moves since a save last wrote the setlist. */
interface Tally {
  /** None: the read is exactly the model. */
  thisBuild: number;
  /** One: exactly the model. */
  oneOld: number;
  /** Two or more, all deletes or all moves: exactly the model. */
  oldRun: number;
  /** Two or more, deletes and moves mixed: own songs in `songIds` order and every shared entry kept in order. */
  mixedRun: number;
  /** Of `mixedRun`, the reads that were exactly the model anyway. */
  mixedExact: number;
}

/**
 * One seeded run on one phone: this build saves a setlist of own songs and shared refs, then this build and the build
 * before refs (which edits `songIds` and carries `refs` along untouched) take turns to save, delete a song or move one
 * to a new id. After each step this build's read is checked against a model of the setlist. Null when every read holds.
 */
function mixedBuildRun(seedNo: number, before: Storage, now: Storage, tally: Tally): string | null {
  const random = seededRandom(seedNo);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  useStore(new FakeStorage());
  now.loadLibrary();
  const songs = now.addOwnSongs([1, 2, 3, 4, 5].map((i) => songNamed(`Mixed ${seedNo}.${i}`))) as number[];
  const id = now.addOwnSetlist({ name: "Mixed", songIds: [] })!;
  const shared: SongRef[] = [SHARED, FRIEND, "band-7f3a/song-92"];
  const alive = new Set(songs);
  const isOwn = (ref: SongRef) => ref.startsWith("local/");
  const ownIds = (refs: readonly SongRef[]) => refs.filter(isOwn).map((ref) => Number(ref.slice(6)));
  const someOwn = () => (alive.size ? Array.from({ length: Math.floor(random() * 4) }, () => local(pick([...alive]))) : []);
  const someRefs = () => Array.from({ length: 1 + Math.floor(random() * 6) }, () => (random() < 0.4 || !alive.size ? pick(shared) : local(pick([...alive]))));
  let model = someRefs();
  if (!now.saveOwnSetlist(id, "Mixed", model)) return "the first save is refused";
  const log = [`save ${JSON.stringify(model)}`];
  let olderEdits: ("delete" | "move")[] = [];
  let fresh = 500;
  for (let step = 0; step < 16; step += 1) {
    const kind = Math.floor(random() * 6);
    const build = kind % 2 === 0 ? now : before;
    const name = build === now ? "this build" : "build before refs";
    const own = ownIds(model);
    if (kind <= 1) {
      // The build before refs saves own songs only and writes no `refs`.
      model = build === now ? someRefs() : someOwn();
      if (!build.saveOwnSetlist(id, "Mixed", model)) return `${log.join(" | ")} | ${name} save is refused`;
      olderEdits = [];
      log.push(`${name} save ${JSON.stringify(model)}`);
    } else if (kind <= 3) {
      const can = own.filter((songId) => alive.has(songId));
      if (can.length === 0) continue;
      const gone = pick(can);
      alive.delete(gone);
      if (!build.removeOwnSong(gone)) return `${log.join(" | ")} | ${name} delete ${gone} is refused`;
      model = model.filter((ref) => ref !== local(gone));
      olderEdits = build === now ? [] : [...olderEdits, "delete"];
      log.push(`${name} delete ${gone}`);
    } else {
      if (own.length === 0) continue;
      const from = pick(own);
      const to = fresh++;
      const raw = build.readRaw(build.LIBRARY_KEY);
      const key = `${build.SETLIST_ROW}.${id}`;
      build.writeRaw(build.LIBRARY_KEY, build.withOwnLibraryItems(raw, new Map([[key, build.setlistWithSongMoved(build.ownLibraryItems(raw).get(key)!, from, to)]])));
      // `to` names no stored song, so only `from` leaves the songs a later step may pick.
      alive.delete(from);
      model = model.map((ref) => (ref === local(from) ? local(to) : ref));
      olderEdits = build === now ? [] : [...olderEdits, "move"];
      log.push(`${name} move ${from}->${to}`);
    }
    const read = now.loadLibrary().setlists.find((setlist) => setlist.id === id)?.songRefs ?? [];
    const exact = JSON.stringify(read) === JSON.stringify(model);
    const where = `${log.join(" | ")}: read ${JSON.stringify(read)}, model ${JSON.stringify(model)}`;
    if (olderEdits.length >= 2 && new Set(olderEdits).size === 2) {
      // Deletes and moves mixed: when a moved id has more than one old slot to take, nothing says which.
      tally.mixedRun += 1;
      if (exact) tally.mixedExact += 1;
      if (JSON.stringify(ownIds(read)) !== JSON.stringify(ownIds(model))) return `own songs out of order: ${where}`;
      if (JSON.stringify(read.filter((ref) => !isOwn(ref))) !== JSON.stringify(model.filter((ref) => !isOwn(ref)))) return `a shared entry is lost: ${where}`;
      model = read;
    } else {
      tally[olderEdits.length === 0 ? "thisBuild" : olderEdits.length === 1 ? "oneOld" : "oldRun"] += 1;
      if (!exact) return where;
    }
  }
  return null;
}

/**
 * What the build before refs and this one both have to store. Rule flip (starter-songs-swap): this build keeps the print of a
 * song the app shipped after the player edits it, until an account takes it, so only prints that still match count.
 */
function withoutStalePrints(value: unknown): unknown {
  if (typeof value === "string" && /^(\[|\{")/.test(value)) return withoutStalePrints(JSON.parse(value));
  if (Array.isArray(value)) return value.map(withoutStalePrints);
  if (!value || typeof value !== "object") return value;
  const { print: _print, seedPrints, ...rest } = value as { print?: string; seedPrints?: Record<"songs" | "setlists", Record<string, string>>; songs: { id: number }[]; setlists: { id: number }[] };
  if (!seedPrints) return Object.fromEntries(Object.entries(rest).map(([key, item]) => [key, withoutStalePrints(item)]));
  const live = (kind: "songs" | "setlists") => rest[kind].filter((item) => seedPrints[kind][item.id] === printOf(item)).map((item) => item.id);
  return { ...rest, untouched: { songs: live("songs"), setlists: live("setlists") } };
}

/** The print src/storage.ts gives an item, worked out once per text: the seeded runs ask for the same few again and again. */
function printOf(item: unknown): string {
  const text = JSON.stringify(item);
  const known = prints.get(text);
  if (known !== undefined) return known;
  let hash = 0x811c9dc5;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  const print = (hash >>> 0).toString(36);
  prints.set(text, print);
  return print;
}

/** One seeded run of own-only library edits on the build before refs and on this build, on an existing player's phone. Null when every step stores the same library. */
function ownOnlyRun(seedNo: number, before: Storage, now: Storage): string | null {
  const random = seededRandom(seedNo);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const some = <T>(items: readonly T[]): T[] => items.filter(() => random() < 0.5).sort(() => random() - 0.5);
  const stores = [new FakeStorage(), new FakeStorage()] as const;
  const builds = [before, now] as const;
  const both = (step: string, act: (build: Storage) => unknown): string | null => {
    const raw = builds.map((build, i) => {
      useStore(stores[i]);
      const result = act(build);
      return [result === undefined ? null : result, [...stores[i].map].sort()];
    });
    if (JSON.stringify(raw[0]) === JSON.stringify(raw[1])) return null;
    const out = raw.map((stored) => JSON.stringify(withoutStalePrints(stored)));
    if (out[0] === out[1]) return null;
    const at = [...out[0]].findIndex((char, i) => char !== out[1][i]);
    const near = (text: string) => text.slice(Math.max(0, at - 160), at + 160);
    return `step ${step} differs at ${at}: before ${near(out[0])} / now ${near(out[1])}`;
  };
  const library = () => {
    useStore(stores[0]);
    return before.loadLibrary();
  };
  for (const store of stores) store.setItem(app.LIBRARY_KEY, existingText(smallSeed));
  let problem = both("open", (build) => build.loadLibrary());
  for (let step = 0; step < 24 && !problem; step += 1) {
    const shown = library();
    const songs = shown.songs.map((song) => song.id);
    const setlists = shown.setlists.map((setlist) => setlist.id);
    const kind = Math.floor(random() * 9);
    const label = `${step}:${kind}`;
    if (kind === 0) {
      const titles = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i) => `Song ${seedNo}.${step}.${i}`);
      problem = both(label, (build) => build.addOwnSongs(titles.map((title) => songNamed(title))));
    } else if (kind === 1) {
      const songIds = some(songs);
      const copy = random() < 0.3 ? { id: `copy-${seedNo}-${step}`, canSendOn: random() < 0.5 } : undefined;
      problem = both(label, (build) => build.addOwnSetlist({ name: `Set ${step}`, songIds, ...(copy ? { copy } : {}) }));
    } else if (kind === 2 || kind === 3) {
      const id = pick([...setlists, 99]);
      const refs = some(songs).map(local);
      const name = random() < 0.5 ? `Renamed ${step}` : (shown.setlists.find((setlist) => setlist.id === id)?.name ?? "Gone");
      problem = both(label, (build) => build.saveOwnSetlist(id, name, refs));
    } else if (kind === 4) {
      // The build before refs refuses to delete a shipped song. Now it is the player's own (the case above).
      const made = songs.filter((id) => !smallSeed.songs.some((song) => song.id === id));
      if (made.length === 0) continue;
      const id = pick(made);
      problem = both(label, (build) => build.removeOwnSong(id));
    } else if (kind === 5) {
      // The build before refs refuses to delete the two shipped setlists. Now they are the player's own (the case above).
      const made = setlists.filter((id) => id > smallSeed.setlists.length);
      if (made.length === 0) continue;
      const id = pick(made);
      problem = both(label, (build) => build.removeOwnSetlist(id));
    } else if (kind === 6) {
      const from = pick(songs);
      const to = 100 + step;
      problem = both(label, (build) => [...build.ownLibraryItems(build.readRaw(build.LIBRARY_KEY))].map(([key, value]) => [key, key.startsWith(build.SETLIST_ROW) ? build.setlistWithSongMoved(value, from, to) : value, build.copiedOwnItem(value, 200 + step, "iPhone")]));
    } else if (kind === 7) {
      const id = pick(songs);
      const tip = `Tip ${seedNo}.${step}`;
      problem = both(label, (build) => build.replaceOwnSong(id, songNamed(`Edited ${id}`, tip)));
    } else {
      // An older tab saved under the old key: a song whose id collides and a setlist of own songs that names it.
      useStore(stores[0]);
      const old = JSON.parse(before.readRaw(before.LIBRARY_KEY)!);
      const songId = pick(songs);
      old.songs = old.songs.filter((song: { id: number }) => song.id !== songId);
      old.songs.push({ ...songNamed(`Old tab ${seedNo}.${step}`), id: songId });
      old.setlists.push({ id: pick([...setlists, 50 + step]), name: `Old tab set ${step}`, songIds: [songId, ...some(songs)] });
      const text = JSON.stringify(old);
      problem = both(label, (build) => {
        build.writeRaw(build.OLD_LIBRARY_KEY, text);
        return [build.takeInOldLibrary(), build.loadLibrary()];
      });
    }
    if (!problem) problem = both(`${label} load`, (build) => [build.loadLibrary(), [...build.ownLibraryItems(build.readRaw(build.LIBRARY_KEY))]]);
  }
  return problem;
}

async function workerCases() {
  const realFetch = globalThis.fetch;
  const { worker, base } = await startApi();
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
  const android = "Mozilla/5.0 (Linux; Android 15; Pixel 9)";

  /** One phone: its own localStorage and cookie jar. */
  class Device {
    readonly phone: Phone;
    readonly agent: string;
    readonly store: FakeStorage;
    constructor(phone: Phone, agent: string, store = new FakeStorage()) {
      this.phone = phone;
      this.agent = agent;
      this.store = store;
    }
    use() {
      useStore(this.store);
      Object.defineProperty(globalThis, "navigator", { value: { userAgent: this.agent }, configurable: true });
      globalThis.fetch = (path, init) => {
        const headers = { ...(init?.headers as Record<string, string>), origin: TEST_ORIGIN, ...(this.phone.cookie ? { cookie: this.phone.cookie } : {}) };
        return realFetch(new URL(String(path), this.phone.base), { ...init, headers });
      };
    }
    async sync() {
      this.use();
      const result = await app.syncBackup();
      expect(result.ok, `${this.agent.slice(13, 19)} syncs (${JSON.stringify(result)})`);
      return result;
    }
    boot() {
      this.use();
      return app.loadLibrary();
    }
    async rows() {
      const response = await realFetch(new URL("/api/backup", base), {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN, "x-song-shape": "chordpro", cookie: this.phone.cookie },
        body: JSON.stringify({ since: 0, changes: [] }),
      });
      const body = (await response.json()) as { rows?: { key: string; value: string | null }[] };
      return new Map((body.rows ?? []).filter((row) => row.value !== null && /^leadSheets(Song|Setlist)\./.test(row.key)).map((row) => [row.key, row.value!]));
    }
  }

  try {
    const a = new Device(new Phone(base), iphone);
    a.use();
    const { ids } = phoneWithSongs(a.store);
    const friday = app.addOwnSetlist({ name: "Friday", songIds: [] })!;
    const sunday = app.addOwnSetlist({ name: "Sunday", songIds: [ids[2], ids[1]] })!;
    const fridayRefs = [local(ids[0]), SHARED, local(ids[1])];
    let userId = "";
    let b: Device | null = null;

    await test("second phone gets every song and setlist", async () => {
      expect(app.saveOwnSetlist(friday, "Friday", fridayRefs), "the signed-out phone saves a setlist with a shared ref");
      const aLibrary = a.boot();
      const created = await a.phone.createAccount("Terry Bass");
      userId = created.body.account.userId;
      a.use();
      // Rule flip (starter-songs-swap): a new account is given the three starter songs, as src/account.tsx does, before backup turns on.
      app.giveStarters(userId);
      app.backupOn(userId);
      // Rule flip (signin-move-songs): the songs and setlists were made before the account, so phone A taps Move them first.
      expect(app.movePhoneSongs(), "phone A taps Move them for the songs and setlists made before the account");
      await a.sync();
      const held = await a.rows();
      const starters = aLibrary.songs.filter((song) => STARTERS.includes(song.title)).map((song) => song.id);
      expect(starters.length === STARTERS.length, `phone A opened with the three starter songs (${starters})`);
      const want = [...[...starters, ...ids].map((id) => `${app.SONG_ROW}.${id}`), `${app.SETLIST_ROW}.${friday}`, `${app.SETLIST_ROW}.${sunday}`].sort();
      same([...held.keys()].sort(), want, "the account holds each own song and setlist");
      same(JSON.parse(held.get(`${app.SETLIST_ROW}.${friday}`)!).item.refs, fridayRefs, "the account's Friday row");
      b = new Device(new Phone(base, a.phone.authenticator), android);
      b.boot();
      expect((await b.phone.signIn()).status === 200, "phone B signs in to the same account");
      b.use();
      app.backupOn(userId);
      await b.sync();
      const bLibrary = b.boot();
      for (const id of ids) same(bLibrary.songs.find((song) => song.id === id)?.title, aLibrary.songs.find((song) => song.id === id)?.title, `phone B's song ${id}`);
      same(setlistOf(bLibrary, friday), setlistOf(aLibrary, friday), "phone B's Friday");
      same(setlistOf(bLibrary, sunday), setlistOf(aLibrary, sunday), "phone B's Sunday");
      same(bLibrary, aLibrary, "phone B's whole library");
    });

    await test("an existing account's 15 songs and 2 setlists reach a second phone, with no starter songs", async () => {
      const old = new Device(new Phone(base), iphone);
      const { account } = (await old.phone.createAccount("Olga Keys")).body;
      old.store.setItem(app.LIBRARY_KEY, existingText());
      const was = old.boot();
      old.use();
      app.backupOn(account.userId);
      await old.sync();
      await old.sync();
      same(old.boot(), was, "the old phone's library");
      const next = new Device(new Phone(base, old.phone.authenticator), android);
      expect((await next.phone.signIn()).status === 200, "the next phone signs in to the same account");
      next.use();
      app.backupOn(account.userId);
      await next.sync();
      same(next.boot(), was, "the next phone's library");
      same(was.songs.map((song) => song.title), seed.songs.map((song) => song.title), "the 15 songs");
    });

    await test("two phones change one setlist: keep-both keeps refs (EC-04)", async () => {
      expect(!!b, "phone B is signed in");
      const phoneB = b!;
      a.use();
      expect(app.saveOwnSetlist(friday, "Friday late", [FRIEND, ...fridayRefs]), "phone A renames Friday and adds a friend's song");
      phoneB.use();
      expect(app.saveOwnSetlist(friday, "Friday", [SHARED, local(ids[1]), local(ids[0])]), "phone B reorders Friday, offline");
      await a.sync();
      await phoneB.sync();
      await phoneB.sync();
      await a.sync();
      for (const [name, device] of [["A", a], ["B", phoneB]] as const) {
        const library = device.boot();
        same(setlistOf(library, friday)?.songRefs, [FRIEND, ...fridayRefs], `phone ${name}'s Friday keeps phone A's change`);
        const copy = library.setlists.find((setlist) => setlist.name.startsWith("Friday · from Android"));
        same(copy?.songRefs, [SHARED, local(ids[1]), local(ids[0])], `phone ${name}'s copy of phone B's Friday`);
      }
    });

    await test("a song both phones changed moves inside a setlist's refs (EC-04)", async () => {
      const phoneB = b!;
      a.use();
      expect(app.replaceOwnSong(ids[2], songNamed("Harbor Lights", "Phone A's tip")), "phone A edits Harbor Lights");
      phoneB.use();
      expect(app.replaceOwnSong(ids[2], songNamed("Harbor Lights", "Phone B's tip")), "phone B edits Harbor Lights, offline");
      expect(app.saveOwnSetlist(sunday, "Sunday", [local(ids[2]), FRIEND, local(ids[1])]), "phone B adds a friend's song to Sunday, offline");
      await a.sync();
      await phoneB.sync();
      await phoneB.sync();
      await a.sync();
      const library = phoneB.boot();
      const moved = library.songs.find((song) => song.practiceTip === "Phone B's tip")?.id;
      expect(moved !== undefined && moved !== ids[2], `phone B's Harbor Lights moves to a new id (${moved})`);
      same(setlistOf(library, sunday)?.songRefs, [local(moved!), FRIEND, local(ids[1])], "phone B's Sunday");
      same(setlistOf(a.boot(), sunday)?.songRefs, [local(moved!), FRIEND, local(ids[1])], "phone A's Sunday");
    });

    await test("another account on the same phone does not take the shared-ref setlist (EC-05)", async () => {
      const before = setlistOf(a.boot(), friday);
      expect(!!before, "account A sees Friday before it signs out");
      a.use();
      app.backupOff();
      const c = new Device(new Phone(base), iphone, a.store);
      const casey = await c.phone.createAccount("Casey Keys");
      c.use();
      app.backupOn(casey.body.account.userId);
      await c.sync();
      const held = await c.rows();
      expect(![...held.values()].some((value) => value.includes(SHARED) || value.includes(FRIEND)), `account C holds none of account A's setlists (${[...held.keys()].join(", ")})`);
      c.use();
      app.backupOff();
      expect((await a.phone.signIn()).status === 200, "account A signs in again");
      a.use();
      app.backupOn(userId);
      await a.sync();
      same(setlistOf(a.boot(), friday), before, "account A's Friday on the shared phone");
    });
  } finally {
    globalThis.fetch = realFetch;
    await worker.dispose();
  }
}
