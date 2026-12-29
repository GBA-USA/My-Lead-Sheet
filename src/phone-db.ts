import { songIdOf } from "./backup-keys";
import { bandSongRef, type BandSetlist, type SongContent, type WireBandSong } from "./band-library-model";
import { packKey } from "./data-kinds";
import type { StoredGigPack } from "./gig-pack";
import { LEFT_BY_KEY, SET_ASIDE_KEY, leftByOthers, readLeftBy, readRaw, removeRaw, storageChanged, writeRaw } from "./storage";
import type { HistoryStore, SyncRecord } from "./sync-history";
import type { Setlist, SongRef } from "./types";

/**
 * A band song as cached in IndexedDB: the server's row whole, in whatever wire shape the reply gave, with its band. A row
 * an older build stored has only `songId`, `song`, `sharedAs` and `updatedAt`, until the next library read.
 */
export type StoredBandSong = WireBandSong & { bandId: string; bandName: string; aliasOf?: string };
/** A band song cached on this phone, past the door as `SongContent`, so search and the gig pack can read it with no signal (PLAN.md 10). */
export type CachedBandSong = Omit<StoredBandSong, "song"> & { song: SongContent };
/** A band setlist as the server last gave it, with its band's name, so Setlists shows it under Shared with me with no signal. */
export type SharedSetlist = { bandId: string; bandName: string; setlist: BandSetlist };

/** A band setlist's row key in Shared with me, as the phone stores it. */
export const sharedKey = (row: SharedSetlist) => `${row.bandId}/${row.setlist.setlistId}`;

/** Who sent a kept friend setlist (`copy.from`), or "" for one of this phone's own. */
export const fromName = (setlist: Setlist) => setlist.copy?.from?.name ?? "";
export const friendKey = (setlist: Setlist) => `friend/${setlist.id}`;

/**
 * The stores of this phone's `mls-phone` database, each with its key and value. `bandSongs` is keyed
 * `"<bandId>/<songId>"`, the song's `SongRef` from `bandSongRef`. `gigPacks` is keyed `"<bandId>/<gigId>"` (`packKey`); an
 * older build keyed it by gig id alone, and such a row is read once and written again under the new key. `syncHistory` is keyed
 * `"<route>/<day>"` (src/sync-history.ts) and belongs to this phone, not to an account. `sharedSetlists` (version 3) is keyed
 * `"<bandId>/<setlistId>"`.
 */
export type PhoneStores = {
  bandSongs: { key: SongRef; value: StoredBandSong };
  gigPacks: { key: string; value: StoredGigPack };
  syncHistory: { key: string; value: SyncRecord };
  sharedSetlists: { key: string; value: SharedSetlist };
};

export type PhoneStore = keyof PhoneStores;

/** Band data: cleared when another account takes the phone. */
export const PHONE_STORES: readonly Exclude<PhoneStore, "syncHistory">[] = ["bandSongs", "gigPacks", "sharedSetlists"];

/** The store of the sync history, which `check:privacy` finds by this name. */
const SYNC_HISTORY_KEY = "syncHistory" satisfies PhoneStore;

/** Every store the database has. The sync history is numbers about this phone and its routes, so it stays when the account changes. */
const ALL_STORES: readonly PhoneStore[] = [...PHONE_STORES, SYNC_HISTORY_KEY];

/**
 * The version each store came in. A phone moves to version 3 only when it first saves a shared setlist, and every
 * other open takes the version the phone is at, so a phone that never held one stays at 2. Once at 3 it stays there:
 * a build that opens at 2 gets a VersionError, so a revert of this change must keep version 3 and its store.
 */
const SINCE: Record<PhoneStore, number> = { bandSongs: 2, gigPacks: 2, syncHistory: 2, sharedSetlists: 3 };
const BAND_DB_VERSION = 2;
const PHONE_DB_VERSION = 3;

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function openAt(version: number | undefined): Promise<IDBDatabase> {
  const request = indexedDB.open("mls-phone", version);
  request.onupgradeneeded = (event) => {
    for (const store of ALL_STORES) {
      if (SINCE[store] <= (event.newVersion ?? 0) && !request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
    }
  };
  return settled(request).then((db) => {
    // An open at a newer version waits on this one, so it closes once its work is done.
    db.onversionchange = () => db.close();
    return db;
  });
}

/** Opens this phone's database at `need` or the newer version it is at, making stores the first time. The caller closes it. */
export async function openPhoneDb(need = BAND_DB_VERSION): Promise<IDBDatabase> {
  try {
    return await openAt(need);
  } catch (error) {
    if (error instanceof DOMException && error.name === "VersionError") return openAt(undefined);
    throw error;
  }
}

async function inStore<T>(store: PhoneStore, mode: IDBTransactionMode, work: (objects: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openPhoneDb();
  try {
    return await settled(work(db.transaction(store, mode).objectStore(store)));
  } finally {
    db.close();
  }
}

export function getFromPhone<S extends PhoneStore>(store: S, key: PhoneStores[S]["key"]): Promise<PhoneStores[S]["value"] | undefined> {
  return inStore(store, "readonly", (objects) => objects.get(key) as IDBRequest<PhoneStores[S]["value"] | undefined>);
}

export async function putOnPhone<S extends PhoneStore>(store: S, key: PhoneStores[S]["key"], value: PhoneStores[S]["value"]): Promise<void> {
  await inStore(store, "readwrite", (objects) => objects.put(value, key));
}

/**
 * Every row of `store`. In `gigPacks` a row an older build kept under the gig id alone is left out once its pack is
 * also under `packKey`, so a reader of every pack never sees the old copy beside, or over, the current one.
 */
export async function allOnPhone<S extends PhoneStore>(store: S): Promise<PhoneStores[S]["value"][]> {
  const db = await openPhoneDb();
  try {
    const objects = db.transaction(store, "readonly").objectStore(store);
    const [keys, values] = await Promise.all([settled(objects.getAllKeys()), settled(objects.getAll() as IDBRequest<PhoneStores[S]["value"][]>)]);
    if (store !== "gigPacks") return values;
    const held = new Set(keys.map(String));
    return values.filter((value, i) => {
      const pack = value as StoredGigPack;
      return String(keys[i]) !== pack.gig?.gigId || !held.has(packKey(pack.gig.bandId, pack.gig.gigId));
    });
  } finally {
    db.close();
  }
}

/** Runs `work` on the `stores` this phone has. A store the phone does not have yet holds nothing, so there is nothing to clear in it. */
async function written(stores: readonly PhoneStore[], work: (transaction: IDBTransaction, there: PhoneStore[]) => void, need = BAND_DB_VERSION): Promise<void> {
  const db = await openPhoneDb(need);
  try {
    const there = stores.filter((store) => db.objectStoreNames.contains(store));
    if (there.length === 0) return;
    const writing = db.transaction(there, "readwrite");
    work(writing, there);
    await new Promise<void>((resolve, reject) => {
      writing.oncomplete = () => resolve();
      writing.onerror = () => reject(writing.error);
    });
  } finally {
    db.close();
  }
}

let generation = 0;
const listeners = new Set<() => void>();

/** Goes up each time this phone's band data is cleared or written, so a screen holding a copy reads it again. */
export const phoneGeneration = () => generation;

export function onPhoneChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function phoneChanged() {
  generation += 1;
  for (const listener of listeners) listener();
}

const PHONE_OWNER_KEY = "leadSheetsPhoneOwner";

/** Empties every store, so band data leaves the phone with the account that downloaded it (PLAN.md 10). */
export async function clearPhone(): Promise<void> {
  await written(PHONE_STORES, (clearing, there) => {
    for (const store of there) clearing.objectStore(store).clear();
  });
  localStorage.removeItem(PHONE_OWNER_KEY);
  phoneChanged();
}

const bandKeys = (bandId: string) => IDBKeyRange.bound(`${bandId}/`, `${bandId}/\uffff`);

function sweepPacks(transaction: IDBTransaction, gone: (pack: StoredGigPack) => boolean, dropped = () => {}) {
  const packs = transaction.objectStore("gigPacks").openCursor();
  packs.onsuccess = () => {
    const cursor = packs.result;
    if (!cursor) return;
    if (gone(cursor.value as StoredGigPack)) {
      cursor.delete();
      dropped();
    }
    cursor.continue();
  };
}

/** Empties one band's songs, shared setlists and gig packs, so nothing of a band stays on this phone once the player is out of it (SCREEN-MAP 4, band-only rule). */
export async function clearBand(bandId: string): Promise<void> {
  await written(["bandSongs", "gigPacks", "sharedSetlists"], (clearing, there) => {
    clearing.objectStore("bandSongs").delete(bandKeys(bandId));
    if (there.includes("sharedSetlists")) clearing.objectStore("sharedSetlists").delete(bandKeys(bandId));
    sweepPacks(clearing, (pack) => pack.gig.bandId === bandId);
  });
  phoneChanged();
}

/** Deletes the gig packs `gone` picks. When any went, every screen holding one reads again, so it never shows a deleted pack. */
export async function dropGigPacks(gone: (pack: StoredGigPack) => boolean): Promise<void> {
  let any = false;
  await written(["gigPacks"], (dropping) => sweepPacks(dropping, gone, () => (any = true)));
  if (any) phoneChanged();
}

/** Whether this phone's band data is `userId`'s. Unlike `claimPhone` it writes nothing, so a reader cannot clear the phone and wake itself again. */
export function heldFor(userId: string): boolean {
  try {
    return localStorage.getItem(PHONE_OWNER_KEY) === userId;
  } catch {
    return false;
  }
}

/**
 * Moves what other accounts set on band songs off this phone's keys. A band song has one ref for every bandmate, so
 * `userId` would open it in their key and tempo. Each account's go back when it signs in here again (`arrive` in
 * src/backup.ts). The keys are emptied first, which leaves a full phone room for the set-aside copy.
 */
function setAsideBandSettings(userId: string) {
  const settings = new Map<string, string>();
  for (const key of Object.keys(localStorage)) {
    const value = songIdOf(key)?.includes("/") ? readRaw(key) : null;
    if (value !== null) settings.set(key, value);
  }
  const leftBy = readLeftBy();
  const others = leftByOthers(settings, userId, leftBy);
  if (others.size === 0) return;
  for (const key of others.keys()) {
    removeRaw(key);
    delete leftBy[key];
  }
  writeRaw(LEFT_BY_KEY, JSON.stringify(leftBy));
  for (const owner of new Set(others.values())) {
    const aside = `${SET_ASIDE_KEY}.${owner}`;
    let kept: object = {};
    try {
      kept = JSON.parse(readRaw(aside) ?? "{}");
    } catch {
      /* A bad entry counts as empty. */
    }
    const moved = [...others].filter(([, from]) => from === owner).map(([key]) => [key, settings.get(key)]);
    writeRaw(aside, JSON.stringify({ ...kept, ...Object.fromEntries(moved) }));
  }
  storageChanged();
}

/** Marks this phone's band data as `userId`'s. Anything another account left here is cleared first, so a shared phone never shows it. */
export async function claimPhone(userId: string): Promise<void> {
  if (localStorage.getItem(PHONE_OWNER_KEY) === userId) return;
  setAsideBandSettings(userId);
  await clearPhone();
  localStorage.setItem(PHONE_OWNER_KEY, userId);
}

/**
 * Replaces one band's songs on this phone with the list its band screen just loaded, so search finds them with no signal
 * (PLAN.md 9.2). A collapsed id is stored as the survivor (`aliasOf`), so a chat card for that id still opens the row.
 */
export async function holdBandSongs(userId: string, bandId: string, bandName: string, songs: WireBandSong[], aliases: Record<string, string> = {}): Promise<void> {
  await claimPhone(userId);
  await written(["bandSongs"], (writing) => {
    const store = writing.objectStore("bandSongs");
    store.delete(bandKeys(bandId));
    const byId = new Map(songs.map((item) => [item.songId, item]));
    for (const item of songs) store.put({ ...item, bandId, bandName }, bandSongRef(bandId, item.songId));
    for (const [hidden, survivor] of Object.entries(aliases)) {
      const song = byId.get(survivor);
      if (!song || hidden === survivor) continue;
      store.put({ ...song, bandId, bandName, songId: hidden, aliasOf: survivor }, bandSongRef(bandId, hidden));
    }
  });
  phoneChanged();
}

/** Drops the songs and shared setlists of every band missing from `bandIds`, the list the server just gave this account, so a band left or removed from leaves search and Setlists too. */
export async function keepBandsOnPhone(bandIds: string[]): Promise<void> {
  await written(["bandSongs", "sharedSetlists"], (writing, there) => {
    for (const name of there) {
      const store = writing.objectStore(name);
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) if (!bandIds.includes(String(key).split("/")[0])) store.delete(key);
      };
    }
  });
  phoneChanged();
}

/**
 * Replaces one band's setlists on this phone with the list the server just gave, so Setlists shows them under Shared
 * with me with no signal. The first one a phone saves moves it to version 3; a band with none writes nothing new.
 */
export async function holdSharedSetlists(userId: string, bandId: string, bandName: string, setlists: BandSetlist[]): Promise<void> {
  await claimPhone(userId);
  await written(
    ["sharedSetlists"],
    (writing, there) => {
      if (!there.includes("sharedSetlists")) return;
      const store = writing.objectStore("sharedSetlists");
      store.delete(bandKeys(bandId));
      for (const setlist of setlists) store.put({ bandId, bandName, setlist }, `${bandId}/${setlist.setlistId}`);
    },
    setlists.length > 0 ? PHONE_DB_VERSION : BAND_DB_VERSION,
  );
  phoneChanged();
}

/** The shared setlists this phone holds for `userId`: none when the phone's band data is another account's, or it never saved one. */
export async function sharedSetlistsOnPhone(userId: string): Promise<SharedSetlist[]> {
  if (!heldFor(userId)) return [];
  const db = await openPhoneDb();
  try {
    if (!db.objectStoreNames.contains("sharedSetlists")) return [];
    return await settled(db.transaction("sharedSetlists", "readonly").objectStore("sharedSetlists").getAll() as IDBRequest<SharedSetlist[]>);
  } finally {
    db.close();
  }
}

/** The phone's sync history in the shape `src/sync-history.ts` reads and writes. */
export const syncHistoryStore: HistoryStore = {
  get: (key) => getFromPhone("syncHistory", key),
  put: (key, value) => putOnPhone("syncHistory", key, value),
  remove: (key) => inStore("syncHistory", "readwrite", (objects) => objects.delete(key)).then(() => undefined),
  async entries() {
    const db = await openPhoneDb();
    try {
      const objects = db.transaction("syncHistory", "readonly").objectStore("syncHistory");
      const [keys, values] = await Promise.all([settled(objects.getAllKeys()), settled(objects.getAll() as IDBRequest<SyncRecord[]>)]);
      return keys.map((key, i): [string, SyncRecord] => [String(key), values[i]]);
    } finally {
      db.close();
    }
  },
};
