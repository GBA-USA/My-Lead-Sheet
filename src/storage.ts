import starterFile from "../data/starter-songs.json";
import { backupKindOf, PER_ACCOUNT, SONG_SETTING_KEYS } from "./backup-keys";
import { freezeSent } from "./band-library-model";
import { chordProToSong, normalizeChordPro, songToChordPro, type SongContent } from "./chordpro";
import { clampScrollPercent, isNotation, pitchClass, type Notation } from "./music";
import { parsePersonal, type PersonalDefaults } from "./personal-settings-model";
import { CHOICE_WORDS, type RouteChoice } from "./routes";
import type { HeardCell, Learned, Mark, ScrollPlan, Span, Tempo } from "./scroll-timing";
import type { BandLink, ChartLine, ChartSection, CopyMark, Library, LibraryFile, Song, SongData, SongRef } from "./types";

export const LIBRARY_KEY = "leadSheetsLibraryV2";
/** Earlier library key, left untouched for open tabs on an older build until an account change. */
export const OLD_LIBRARY_KEY = "leadSheetsLibrary";
/** Prints of songs and setlists already taken in from the earlier library key. */
export const LIBRARY_TAKEN_KEY = "leadSheetsLibraryTaken";
export const TEXT_SCALE_KEY = "leadSheetsTextScale";
/** Per-song scroll percentage, stored under `leadSheetsScrollPercent.<ref key>`. */
export const SCROLL_PERCENT_KEY = "leadSheetsScrollPercent";
/** Per-song Notes/Nashville choice, stored under `leadSheetsNotation.<ref key>`. The spec does not name the key. */
export const NOTATION_KEY = "leadSheetsNotation";
export const PENDING_INVITE_KEY = "leadSheetsPendingInvite";
/** This phone's sync state for the signed-in account (`src/backup.ts`). Present only while signed in. */
export const BACKUP_KEY = "leadSheetsBackupV2";
/** Earlier backup state key, left untouched for open tabs on an older build until an account change. */
export const OLD_BACKUP_KEY = "leadSheetsBackup";
/** Each backed-up value an account left on this phone when it signed out, by key: that account and a print of the value. */
export const LEFT_BY_KEY = "leadSheetsLeftBy";
/** `leadSheetsSetAside.<account id>`: that account's values moved off this phone's keys while another account's backup used them. */
export const SET_ASIDE_KEY = "leadSheetsSetAside";
/** Present when the server keeps My Songs per account, so the list shows only the signed-in account's own songs. */
export const LIBRARY_MODE_KEY = "leadSheetsLibraryMode";

/** Sheet body scale. 100% is the default. Steps are a Phase 1 stand-in; the spec doesn't set them. */
export const TEXT_SCALES = [0.85, 1, 1.15, 1.3, 1.5, 1.7] as const;

export function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Returns false when the browser refused the write. Private mode and some embedded webviews throw. */
export function writeRaw(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** The id of the account this phone signed in to (src/account.tsx). Older builds kept "1", which names no account. */
export const SIGNED_IN_KEY = "leadSheetsSignedIn";

let generation = 0;
const listeners = new Set<() => void>();

/** Goes up each time a sync rewrites stored values, so every screen holding a copy of one reads it again. */
export const storageGeneration = () => generation;

export function onStorageChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function storageChanged() {
  generation += 1;
  for (const listener of listeners) listener();
}

type Check = (value: unknown) => boolean;

const isString: Check = (value) => typeof value === "string";
const isId: Check = (value) => Number.isInteger(value);
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);
const listOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check);
function shaped<T>(fields: Record<keyof T, Check>): Check {
  return (value) =>
    !!value &&
    typeof value === "object" &&
    Object.entries<Check>(fields).every(([name, check]) => check((value as Record<string, unknown>)[name]));
}
const isNote: Check = (value) => {
  try {
    pitchClass(value as string);
    return true;
  } catch {
    return false;
  }
};

/** A song stored as ChordPro text, or a legacy JSON object saved before ChordPro storage. */
export type ChordProStoredSong = { id: number; copy?: CopyMark; chordpro: string };
type LegacyStoredSong = LibraryFile["songs"][number];
export type StoredSong = ChordProStoredSong | LegacyStoredSong;
/**
 * A setlist as stored: `songIds` holds its own songs in order. `refs` lists every entry in order and is written only
 * when one is not an own song (a band's or a friend's copy), so a setlist of own songs is stored as before refs.
 */
type StoredSetlist = LibraryFile["setlists"][number] & { refs?: SongRef[] };

const isCopy = shaped<CopyMark>({ id: isString, canSendOn: (value) => typeof value === "boolean", from: optional(shaped<{ name: string }>({ name: isString })) });

const isLegacySong = shaped<LegacyStoredSong>({
  id: isId,
  title: isString,
  artist: isString,
  keyLabel: isString,
  keyRoot: isNote,
  keyMode: (value) => value === "major" || value === "minor",
  keyNote: isString,
  tempo: (value) => value === null || (typeof value === "number" && Number.isFinite(value)),
  tempoNote: isString,
  timeSignature: isString,
  officialRuntimeSec: (value) => value == null || isPositive(value),
  feel: isString,
  sourceNote: isString,
  atAGlance: isString,
  howToPlay: isString,
  practiceTip: isString,
  body: listOf(
    shaped<ChartSection>({
      heading: isString,
      lines: listOf(
        shaped<ChartLine>({
          chords: optional(isString),
          lyrics: optional(isString),
          bars: optional(isString),
          note: optional(isString),
        }),
      ),
    }),
  ),
  copy: optional(isCopy),
  kept: optional(listOf(isString)),
});

const isChordProSong = (value: unknown): value is ChordProStoredSong =>
  !!value &&
  typeof value === "object" &&
  isId((value as ChordProStoredSong).id) &&
  typeof (value as ChordProStoredSong).chordpro === "string" &&
  optional(isCopy)((value as ChordProStoredSong).copy);

const isStoredSong: Check = (value) => isChordProSong(value) || isLegacySong(value);
const isBandLink = shaped<BandLink>({
  bandId: isString,
  setlistId: isString,
  state: (value) => value === "adding" || value === "linked",
  own: optional((value) => !!value && typeof value === "object" && Object.values(value).every(isId)),
});
/** A `band` that is no link is dropped by `withGoodFields`, so it never costs the player the setlist. */
const isSetlist = shaped<LibraryFile["setlists"][number]>({ id: isId, name: isString, songIds: listOf(isId), copy: optional(isCopy), band: () => true });

/** `local/<id>` for an own song, `<room_id>/<song_id>` for a band's or a friend's copy. */
const isRef = (value: unknown): value is SongRef =>
  typeof value === "string" && /^[^/]+\/[^/]+$/.test(value) && (!value.startsWith(LOCAL) || localSongId(value as SongRef) !== null);
const isRefList = (value: unknown): value is SongRef[] => listOf(isRef)(value);

/** A setlist whose `refs` is no list of refs loses it, so it reads from `songIds` alone. One whose `band` is no link is a plain setlist. */
function withGoodFields(setlist: StoredSetlist): StoredSetlist {
  const { refs, band, ...rest } = setlist;
  const goodRefs = refs === undefined || isRefList(refs);
  const goodBand = band === undefined || isBandLink(band);
  if (goodRefs && goodBand) return setlist;
  return { ...rest, ...(goodBand && band ? { band } : {}), ...(goodRefs && refs ? { refs } : {}) };
}

/**
 * The one reader of a stored setlist's songs. An older build deletes a song from `songIds` or moves one to a new id
 * in place, and carries `refs` along unchanged, so `songIds` wins for own songs. The longest run of own entries of
 * `refs` that `songIds` still holds in order stays put, and each shared entry keeps its place among them. Between two
 * of those, the other ids of `songIds` take the own slots in order (a moved song), and slots left over were deleted.
 */
function setlistRefs(setlist: StoredSetlist): SongRef[] {
  const own = setlist.songIds.map(localRef);
  if (!isRefList(setlist.refs)) return own;
  const refs = setlist.refs;
  const slots = refs.flatMap((ref, at) => (localSongId(ref) === null ? [] : [at]));
  // longest[i][j]: the longest common run of slots[i..] and own[j..].
  const longest = Array.from({ length: slots.length + 1 }, () => new Array<number>(own.length + 1).fill(0));
  for (let i = slots.length - 1; i >= 0; i -= 1)
    for (let j = own.length - 1; j >= 0; j -= 1)
      longest[i][j] = refs[slots[i]] === own[j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
  const out: SongRef[] = [];
  let at = 0;
  let next = 0;
  /** Copies `refs` up to `end`: shared entries as they are, own slots filled from `own` up to `stop`, then the rest up to `stop`. */
  const fill = (end: number, stop: number) => {
    for (; at < end; at += 1) {
      if (localSongId(refs[at]) === null) out.push(refs[at]);
      else if (next < stop) out.push(own[next++]);
    }
    while (next < stop) out.push(own[next++]);
  };
  for (let i = 0, j = 0; i < slots.length && j < own.length; ) {
    if (refs[slots[i]] === own[j]) {
      fill(slots[i], j);
      out.push(own[next++]);
      at += 1;
      i += 1;
      j += 1;
    } else if (longest[i + 1][j] >= longest[i][j + 1]) i += 1;
    else j += 1;
  }
  fill(refs.length, own.length);
  return out;
}

/** The one writer of a setlist's songs: `songIds` in place, and `refs` after the other fields only when an entry is not an own song. */
function withRefs(setlist: StoredSetlist, refs: readonly SongRef[]): StoredSetlist {
  const { refs: _old, ...rest } = setlist;
  const songIds = refs.flatMap((ref) => localSongId(ref) ?? []);
  return { ...rest, songIds, ...(songIds.length < refs.length ? { refs: [...refs] } : {}) };
}

const parsedByText = new Map<string, SongContent>();

/** The one reader of a stored song: parses `{ id, copy?, chordpro }` once per text, or reads a legacy JSON object. */
export function songFromStored(stored: StoredSong): Song {
  if ("chordpro" in stored && typeof stored.chordpro === "string") {
    let parsed = parsedByText.get(stored.chordpro);
    if (!parsed) {
      parsed = freezeSent(chordProToSong(normalizeChordPro(stored.chordpro)));
      parsedByText.set(stored.chordpro, parsed);
    }
    return { ...parsed, id: stored.id, ref: localRef(stored.id), ...(stored.copy !== undefined ? { copy: stored.copy } : {}) };
  }
  const { bassNotes: _bassNotes, ...rest } = stored as LegacyStoredSong & { bassNotes?: unknown };
  return { ...rest, ref: localRef(stored.id) };
}

/** The one writer of a stored song: `{ id, copy?, chordpro }`. */
export function songToStored(song: Omit<Song, "ref">): ChordProStoredSong {
  const { id, copy, ...content } = song;
  return { id, ...(copy !== undefined ? { copy } : {}), chordpro: songToChordPro(content) };
}

/** Prints of the items the app itself put in the library, by id. An item whose print still matches is one nobody has changed. */
type SeedPrints = Record<string, string>;

interface StoredLibrary {
  songs: StoredSong[];
  setlists: StoredSetlist[];
  /**
   * What the app put here: a new phone's three starter songs, or the 15 songs and 2 setlists the app shipped until Dec 2026.
   * An edited one keeps its print. Once an account takes one as its own the print is `TAKEN`. Nothing is added or dropped by it at launch.
   */
  seedPrints: { songs: SeedPrints; setlists: SeedPrints };
  /** The highest song id this library has ever held. A deleted song's id stays taken, so nothing keyed by it (a send, a band copy) passes to a new song. */
  lastSongId: number;
  /** Starter songs deleted here with no account, so an account made here is not given them again. */
  startersDeleted?: number[];
}

/** The highest id among the songs the app shipped until Dec 2026. Existing players hold those as songs of their own, so no other song takes one. */
const LAST_SHIPPED_SONG_ID = 16;
/** The setlists the app shipped until Dec 2026, which an existing phone holds: what one goes back to when a phone on the build before undoes its edit. */
const SHIPPED_SETLISTS: StoredSetlist[] = [
  { id: 1, name: "Worship Set", songIds: [11, 8, 10, 9] },
  { id: 2, name: "Biker church", songIds: [10, 11, 9, 8] },
];

/**
 * The first id of the starter songs, far past any a phone has counted up to. They are the same on every phone, so an account
 * holds each once however many phones it signs in on, and its backup naming all three, deleted or not, says it had them.
 */
const FIRST_STARTER_ID = 100_001;
const STARTER_IDS = starterFile.songs.map((_, at) => FIRST_STARTER_ID + at);
const isStarter = (id: number) => STARTER_IDS.includes(id);
const starterSongs = (): StoredSong[] =>
  (starterFile.songs as (SongContent & { starterKey: string })[]).map(({ starterKey: _key, ...song }, at) => songToStored({ ...song, id: STARTER_IDS[at] }));

function fingerprint(item: unknown): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(item)) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return (hash >>> 0).toString(36);
}

const printsOf = (items: { id: number }[]): SeedPrints => Object.fromEntries(items.map((item) => [item.id, fingerprint(item)]));
const isUntouched = (item: { id: number }, prints: SeedPrints) => prints[item.id] === fingerprint(item);
/**
 * In place of the print of a song or setlist the app used to ship, once an account took it as its own. It goes with the item
 * to the backup, so the account's other phones know. An edited one with no print is no such sign: the build before wrote those.
 */
const TAKEN = "taken!";
const isAppPrint = (print: string | undefined) => print !== undefined && print !== TAKEN;
const isPrints = (value: unknown): value is SeedPrints => !!value && typeof value === "object";

/** The library in `raw`, every field it holds kept in place, or null when `raw` is no library. One stored before prints existed holds only what the app put there. */
function parseStored(raw: string | null): StoredLibrary | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Partial<StoredLibrary>;
    if (!Array.isArray(record.songs) || !Array.isArray(record.setlists)) return null;
    const songs = record.songs.filter(isStoredSong);
    const setlists = record.setlists.filter(isSetlist).map(withGoodFields);
    const { songs: songPrints, setlists: setlistPrints } = record.seedPrints ?? {};
    const seedPrints = { songs: isPrints(songPrints) ? songPrints : printsOf(songs), setlists: isPrints(setlistPrints) ? setlistPrints : printsOf(setlists) };
    return { ...record, songs, setlists, seedPrints, lastSongId: highestId(songs, Number.isSafeInteger(record.lastSongId) ? record.lastSongId! : 0) };
  } catch {
    return null;
  }
}

const highestId = (songs: StoredSong[], last: number) => Math.max(LAST_SHIPPED_SONG_ID, last, ...songs.map((song) => song.id));

const LOCAL = "local/";

export function localRef(id: number): SongRef {
  return `${LOCAL}${id}`;
}

/** The storage key suffix for a ref. This phone's own songs keep the suffix they had before refs, `<id>`, so nothing saved earlier has to move. */
function refKey(ref: SongRef): string {
  return ref.startsWith(LOCAL) ? ref.slice(LOCAL.length) : ref;
}

/** The stored library. A phone with none starts with the starter songs, unless an account backs up here: that one's songs come from its backup. */
function storedLibrary(raw: string | null): StoredLibrary {
  const stored = parseStored(raw);
  if (stored) return stored;
  const songs = raw || accountIn(readRaw(BACKUP_KEY)) !== null ? [] : starterSongs();
  return { songs, setlists: [], seedPrints: { songs: printsOf(songs), setlists: {} }, lastSongId: highestId(songs, 0) };
}

const takenTag = (key: string, value: string) => `${key}:${valuePrint(value)}`;

function readTaken(): Set<string> {
  try {
    const parsed = JSON.parse(readRaw(LIBRARY_TAKEN_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter(isString) : []);
  } catch {
    return new Set();
  }
}

const writeTaken = (taken: Set<string>): boolean => writeRaw(LIBRARY_TAKEN_KEY, JSON.stringify([...taken]));

/**
 * First open: copies `leadSheetsLibrary` and `leadSheetsBackup` byte for byte to the V2 keys and notes prints under
 * `leadSheetsLibraryTaken`. If storage has no room for two libraries, moves the keys in place in one turn of script,
 * rolling back if writes still fail.
 */
function copyOldToV2(): boolean {
  const oldLib = readRaw(OLD_LIBRARY_KEY);
  const oldBak = readRaw(OLD_BACKUP_KEY);
  const needLib = readRaw(LIBRARY_KEY) === null && oldLib !== null;
  const needBak = readRaw(BACKUP_KEY) === null && oldBak !== null;
  if (!needLib && !needBak) return false;

  const taken = needLib ? new Set([...ownLibraryItems(oldLib)].map(([k, v]) => takenTag(k, v))) : null;

  const libOk = !needLib || writeRaw(LIBRARY_KEY, oldLib);
  const bakOk = libOk && (!needBak || writeRaw(BACKUP_KEY, oldBak));
  const takenOk = bakOk && (!taken || writeTaken(taken));
  if (takenOk) return true;

  if (needLib) removeRaw(LIBRARY_KEY);
  if (needBak) removeRaw(BACKUP_KEY);
  if (taken) removeRaw(LIBRARY_TAKEN_KEY);

  // Confirm writes are not globally refused before removing the old keys.
  if (needLib && !writeRaw(OLD_LIBRARY_KEY, oldLib)) return false;
  if (!needLib && needBak && !writeRaw(OLD_BACKUP_KEY, oldBak)) return false;

  if (oldBak !== null) removeRaw(OLD_BACKUP_KEY);
  if (oldLib !== null) removeRaw(OLD_LIBRARY_KEY);
  removeRaw(LIBRARY_TAKEN_KEY);

  const movedLib = !needLib || writeRaw(LIBRARY_KEY, oldLib);
  const movedBak = movedLib && (!needBak || writeRaw(BACKUP_KEY, oldBak));
  if (movedLib && movedBak) return true;

  if (needLib) removeRaw(LIBRARY_KEY);
  if (needBak) removeRaw(BACKUP_KEY);
  if (oldLib !== null) writeRaw(OLD_LIBRARY_KEY, oldLib);
  if (oldBak !== null) writeRaw(OLD_BACKUP_KEY, oldBak);
  return false;
}

/** Whether two `ownLibraryItems` values hold the same song or setlist. An older build keeps no print on one it edited, so prints do not count. */
const sameItem = (a: string | undefined, b: string) => a !== undefined && JSON.stringify(JSON.parse(a).item) === JSON.stringify(JSON.parse(b).item);

/**
 * Takes in songs and setlists an open tab on an older build added or edited under `leadSheetsLibrary`. Never overwrites
 * or drops anything in `leadSheetsLibraryV2`, and never touches `leadSheetsLibrary`.
 */
export function takeInOldLibrary(): boolean {
  const oldRaw = readRaw(OLD_LIBRARY_KEY);
  const newRaw = readRaw(LIBRARY_KEY);
  if (!oldRaw || !newRaw) return false;
  const oldOwn = ownLibraryItems(oldRaw);
  if (oldOwn.size === 0) return false;

  const taken = readTaken();
  const pendingSongs: [string, string][] = [];
  const pendingSetlists: [string, string][] = [];
  for (const [key, value] of oldOwn) {
    if (taken.has(takenTag(key, value))) continue;
    if (key.startsWith(`${SONG_ROW}.`)) pendingSongs.push([key, value]);
    else if (key.startsWith(`${SETLIST_ROW}.`)) pendingSetlists.push([key, value]);
  }
  if (pendingSongs.length === 0 && pendingSetlists.length === 0) return false;

  const newOwn = ownLibraryItems(newRaw);
  const newLib = storedLibrary(newRaw);
  const changes = new Map<string, string>();
  const movedSongs = new Map<number, number>();
  const usedSongIds: number[] = [];
  const usedSetlistIds: number[] = [];
  const leftBy = readLeftBy();
  let leftByChanged = false;
  const settingCopies: [string, string][] = [];

  for (const [key, value] of pendingSongs) {
    const oldId = Number(key.slice(SONG_ROW.length + 1));
    if (sameItem(newOwn.get(key), value)) {
      taken.add(takenTag(key, value));
      continue;
    }
    if (!newLib.songs.some((song) => song.id === oldId)) {
      changes.set(key, value);
    } else {
      const newId = freeOwnId(newRaw, SONG_ROW, usedSongIds);
      usedSongIds.push(newId);
      const entry = parseEntry<StoredSong>(value, isStoredSong);
      if (entry) {
        const movedKey = `${SONG_ROW}.${newId}`;
        const movedValue = JSON.stringify({ item: { ...entry.item, id: newId } });
        changes.set(movedKey, movedValue);
        movedSongs.set(oldId, newId);
        for (const setting of SONG_SETTING_KEYS) {
          const oldSettingKey = `${setting}.${oldId}`;
          const settingVal = readRaw(oldSettingKey);
          if (settingVal === null) continue;
          const newSettingKey = `${setting}.${newId}`;
          settingCopies.push([newSettingKey, settingVal]);
          const settingMark = leftBy[oldSettingKey];
          if (Array.isArray(settingMark) && typeof settingMark[0] === "string" && settingMark[1] === valuePrint(settingVal)) {
            leftBy[newSettingKey] = [settingMark[0], valuePrint(settingVal)];
            leftByChanged = true;
          }
        }
        const oldMark = leftBy[key];
        if (Array.isArray(oldMark) && typeof oldMark[0] === "string" && oldMark[1] === valuePrint(value)) {
          leftBy[movedKey] = [oldMark[0], valuePrint(movedValue)];
          leftByChanged = true;
        }
      }
    }
    taken.add(takenTag(key, value));
  }

  for (const [key, value] of pendingSetlists) {
    const oldId = Number(key.slice(SETLIST_ROW.length + 1));
    const entry = parseEntry<StoredSetlist>(value, isSetlist);
    if (!entry) {
      taken.add(takenTag(key, value));
      continue;
    }
    const refs = setlistRefs(entry.item);
    const remappedRefs = refs.map((ref) => {
      const to = movedSongs.get(localSongId(ref) ?? Number.NaN);
      return to === undefined ? ref : localRef(to);
    });
    const remapped = remappedRefs.some((ref, i) => ref !== refs[i]);
    const remappedItem = withRefs(entry.item, remappedRefs);
    if (!remapped && sameItem(newOwn.get(key), value)) {
      taken.add(takenTag(key, value));
      continue;
    }
    if (!newLib.setlists.some((setlist) => setlist.id === oldId)) {
      const nextValue = remapped ? JSON.stringify({ ...entry, item: remappedItem }) : value;
      changes.set(key, nextValue);
      if (remapped) {
        const oldMark = leftBy[key];
        if (Array.isArray(oldMark) && typeof oldMark[0] === "string" && oldMark[1] === valuePrint(value)) {
          leftBy[key] = [oldMark[0], valuePrint(nextValue)];
          leftByChanged = true;
        }
      }
    } else {
      const newId = freeOwnId(newRaw, SETLIST_ROW, usedSetlistIds);
      usedSetlistIds.push(newId);
      const movedKey = `${SETLIST_ROW}.${newId}`;
      const movedValue = JSON.stringify({ item: { ...remappedItem, id: newId } });
      changes.set(movedKey, movedValue);
      const oldMark = leftBy[key];
      if (Array.isArray(oldMark) && typeof oldMark[0] === "string" && oldMark[1] === valuePrint(value)) {
        leftBy[movedKey] = [oldMark[0], valuePrint(movedValue)];
        leftByChanged = true;
      }
    }
    taken.add(takenTag(key, value));
  }

  if (changes.size > 0) {
    if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(newRaw, changes))) return false;
    for (const [settingKey, settingVal] of settingCopies) writeRaw(settingKey, settingVal);
    if (leftByChanged) writeRaw(LEFT_BY_KEY, JSON.stringify(leftBy));
  }
  writeTaken(taken);
  return changes.size > 0;
}

/** Removes the three old-build keys at an account change. */
export function clearOldKeys(): void {
  removeRaw(OLD_LIBRARY_KEY);
  removeRaw(OLD_BACKUP_KEY);
  removeRaw(LIBRARY_TAKEN_KEY);
}

let openedFor: Storage | null = null;

/** Where library text this phone could not read whole is kept, one text per line, so nothing in it is lost. */
const UNREADABLE_KEY = `${SET_ASIDE_KEY}.unreadable`;

function readsWhole(raw: string): boolean {
  try {
    const { songs, setlists } = JSON.parse(raw) as { songs?: unknown; setlists?: unknown };
    return listOf(isStoredSong)(songs) && listOf(isSetlist)(setlists);
  } catch {
    return false;
  }
}

/**
 * A library that is gone, or that this phone cannot read whole: its text is kept aside, and the account's backup is asked for
 * everything again. Without that the next sync would take each missing song for one the player deleted.
 */
function saveDamagedLibrary() {
  const raw = readRaw(LIBRARY_KEY);
  if (raw && readsWhole(raw)) return;
  const kept = readRaw(UNREADABLE_KEY);
  if (raw && !kept?.includes(raw)) {
    const text = kept === null ? raw : `${kept}\n${raw}`;
    // With no room for a second copy the text moves instead.
    if (!writeRaw(UNREADABLE_KEY, text) && removeRaw(LIBRARY_KEY) && !writeRaw(UNREADABLE_KEY, text)) writeRaw(LIBRARY_KEY, raw);
  }
  const state = readObject(BACKUP_KEY);
  if (typeof state.account !== "string" || !state.synced || typeof state.synced !== "object") return;
  const here = ownLibraryItems(raw);
  const synced = Object.entries(state.synced as Record<string, unknown>);
  const DELETED = "-";
  const found = synced.filter(([key, entry]) => !/^leadSheets(Song|Setlist)\.\d+$/.test(key) || here.has(key) || (entry as unknown[])?.[1] === DELETED);
  if (found.length < synced.length) writeRaw(BACKUP_KEY, JSON.stringify({ ...state, pulled: 0, synced: Object.fromEntries(found) }));
}

/**
 * The songs and setlists the app shipped are one copy on this phone, and the account that syncs here next takes them as its
 * own. So each other account that used this phone gets a copy in its set-aside entry, which its next sign-in here brings
 * back. A shipped setlist one of them renamed moves there too, and the shipped one takes its place.
 */
function keepShippedForOthers() {
  const raw = readRaw(LIBRARY_KEY);
  const library = parseStored(raw);
  if (!library || ![...Object.values(library.seedPrints.songs), ...Object.values(library.seedPrints.setlists)].some(isAppPrint)) return;
  const account = accountIn(readRaw(BACKUP_KEY));
  const leftBy = readLeftBy();
  const own = ownLibraryItems(raw);
  const asides = new Map<string, Record<string, unknown>>();
  const asideOf = (holder: string) => asides.get(holder) ?? asides.set(holder, readObject(`${SET_ASIDE_KEY}.${holder}`)).get(holder)!;
  const changed = new Set<string>();

  const renamed = [...leftByOthers(own, account, leftBy)].filter(([key]) => SHIPPED_SETLISTS.some(({ id }) => key === `${SETLIST_ROW}.${id}` && isAppPrint(library.seedPrints.setlists[id])));
  for (const [key, holder] of renamed) {
    asideOf(holder)[key] = own.get(key);
    delete leftBy[key];
    changed.add(holder);
  }
  const settled = renamed.length === 0 ? library : parseStored(withOwnLibraryItems(raw, new Map(renamed.map(([key]) => [key, null]))))!;

  const rows = shippedRows(settled);
  const holders = new Set(Object.values(leftBy).flatMap((entry) => (Array.isArray(entry) && typeof entry[0] === "string" ? [entry[0]] : [])));
  for (const holder of holders) {
    if (holder === account || holder === PHONE_HOLDER) continue;
    const aside = asideOf(holder);
    if (STARTER_IDS.some((id) => aside[`${SONG_ROW}.${id}`] !== undefined || leftBy[`${SONG_ROW}.${id}`]?.[0] === holder)) continue;
    for (const [key, value] of rows) {
      if (aside[key] !== undefined) continue;
      aside[key] = value;
      changed.add(holder);
    }
  }
  for (const holder of changed) if (!writeRaw(`${SET_ASIDE_KEY}.${holder}`, JSON.stringify(asides.get(holder)))) return;
  if (renamed.length > 0 && writeRaw(LIBRARY_KEY, JSON.stringify(settled))) writeRaw(LEFT_BY_KEY, JSON.stringify(leftBy));
}

/** The songs and setlists the app shipped that nobody here has changed, as set-aside rows. */
function shippedRows({ songs, setlists, seedPrints }: StoredLibrary): [key: string, value: string][] {
  return [
    ...songs.filter((song) => !isStarter(song.id) && isUntouched(song, seedPrints.songs)).map((song): [string, string] => [`${SONG_ROW}.${song.id}`, ownEntry(song, seedPrints.songs)]),
    ...setlists.filter((setlist) => isUntouched(setlist, seedPrints.setlists)).map((setlist): [string, string] => [`${SETLIST_ROW}.${setlist.id}`, ownEntry(setlist, seedPrints.setlists)]),
  ];
}

/** Copies old keys on first open and takes in any new saves from an old tab once per page open. */
export function ensureOpened(): void {
  if (typeof localStorage === "undefined") return;
  const firstForStore = openedFor !== localStorage;
  const needLibCopy = readRaw(LIBRARY_KEY) === null && readRaw(OLD_LIBRARY_KEY) !== null;
  const needBakCopy = readRaw(BACKUP_KEY) === null && readRaw(OLD_BACKUP_KEY) !== null;
  if (!firstForStore && !needLibCopy && !needBakCopy) return;
  openedFor = localStorage;
  const copied = needLibCopy || needBakCopy ? copyOldToV2() : false;
  if (!copied && readRaw(OLD_LIBRARY_KEY) !== null && readRaw(LIBRARY_KEY) !== null) takeInOldLibrary();
  if (!firstForStore) return;
  saveDamagedLibrary();
  keepShippedForOthers();
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (event) => {
    if (event.key === OLD_LIBRARY_KEY || event.key === null) {
      if (takeInOldLibrary()) storageChanged();
    } else if (event.key === LIBRARY_KEY) {
      otherTabWrote = readRaw(LIBRARY_KEY);
      storageChanged();
    } else if (event.key === SIGNED_IN_KEY || event.key === LEFT_BY_KEY || (event.key === BACKUP_KEY && accountIn(event.oldValue) !== accountIn(event.newValue))) {
      // Another tab signed out or in: every screen reads again, and src/account.tsx follows the mark it finds. The other
      // keys that tab moves at an account change come in after the mark, so whose songs show is read again as each lands.
      storageChanged();
    }
  });
}

/** The account a stored backup state names, or null: a sync that only moves its clock changes nothing on screen. */
function accountIn(raw: string | null): string | null {
  try {
    const account = (JSON.parse(raw ?? "null") as { account?: unknown } | null)?.account;
    return typeof account === "string" ? account : null;
  } catch {
    return null;
  }
}

/** The library another tab wrote last. It shows here but is never rewritten: a tab on another build would rewrite it back, forever. */
let otherTabWrote: string | null = null;

/** The library as stored, and per account without what other accounts left here. Only the stored copy is written back. */
export function loadLibrary(): Library {
  ensureOpened();
  const v2 = readRaw(LIBRARY_KEY);
  const raw = v2 ?? readRaw(OLD_LIBRARY_KEY);
  const library = storedLibrary(raw);
  const next = JSON.stringify(library);
  if ((v2 !== null && v2 !== otherTabWrote) || raw === null) {
    if (next !== v2) writeRaw(LIBRARY_KEY, next);
  }
  const activeTexts = new Set<string>();
  for (const song of library.songs) {
    if ("chordpro" in song && typeof song.chordpro === "string") activeTexts.add(song.chordpro);
  }
  for (const key of parsedByText.keys()) {
    if (!activeTexts.has(key)) parsedByText.delete(key);
  }
  const mine = readRaw(LIBRARY_MODE_KEY) === PER_ACCOUNT ? withoutOthers(library, next) : library;
  // Starter songs no account was given: the account here has its own songs, and its first sync settles these (`takeSongIds`).
  const shown = backupAccount() === null ? mine : { ...mine, songs: mine.songs.filter((song) => !(isStarter(song.id) && isUntouched(song, library.seedPrints.songs))) };
  return {
    songs: shown.songs.map((song) => songFromStored(song)),
    setlists: shown.setlists.map((stored) => {
      const { songIds: _songIds, refs: _refs, ...setlist } = stored;
      return { ...setlist, songRefs: setlistRefs(stored) };
    }),
  };
}

/** The library without the own songs and setlists other accounts left here. */
function withoutOthers(library: StoredLibrary, raw: string): StoredLibrary {
  const others = leftByOthers(ownLibraryItems(raw), backupAccount());
  if (others.size === 0) return library;
  const kept = (row: string) => (item: { id: number }) => !others.has(`${row}.${item.id}`);
  return { ...library, songs: library.songs.filter(kept(SONG_ROW)), setlists: library.setlists.filter(kept(SETLIST_ROW)) };
}

/** The account this phone backs up to, or null signed out. */
export function backupAccount(): string | null {
  ensureOpened();
  const account = readObject(BACKUP_KEY).account;
  return typeof account === "string" ? account : null;
}

export type LeftBy = Record<string, [account: string, print: string]>;

export const valuePrint = (value: string) => fingerprint(value);

export const readLeftBy = () => readObject(LEFT_BY_KEY) as LeftBy;

/**
 * The keys in `values` that another account left here and nobody changed since, each with that account: not
 * `account`'s to back up, and per account not shown. A value changed after its account left was changed by whoever
 * used the phone next, so it is theirs.
 */
export function leftByOthers(values: Map<string, string>, account: string | null, leftBy: LeftBy = readLeftBy()): Map<string, string> {
  const others = new Map<string, string>();
  for (const [key, value] of values) {
    const entry = leftBy[key];
    if (Array.isArray(entry) && typeof entry[0] === "string" && entry[0] !== account && entry[1] === valuePrint(value)) others.set(key, entry[0]);
  }
  return others;
}

/**
 * The holder in leadSheetsLeftBy of the songs, setlists and per-song settings made on this phone with no account, from the
 * first sign-in over them until a player taps Move them (docs/cooks/signin-move-songs.md). Never an account id: account ids
 * are ULIDs. What a sync moves off their keys goes to `leadSheetsSetAside.phone`.
 */
export const PHONE_HOLDER = "phone";

let askFor: string | null = null;

/** The account a sign-in on this page load turned backup on for while songs made with no account wait: the account sheet asks it once. */
export const phoneAskFor = () => askFor;

export const askPhone = (account: string | null) => {
  askFor = account;
};

/** Not now, or the sheet closed on the ask: the songs keep waiting and the account screen's row offers them. Nothing else changes. */
export const dropPhoneAsk = () => askPhone(null);

/**
 * How many own songs and setlists made on this phone with no account wait for Move them: held by `phone` and unchanged since
 * (one an account edited is that account's), or set aside under `phone`. Songs the app put here and nobody edited are never counted.
 */
export function waitingOnPhone(): { songs: number; setlists: number } {
  ensureOpened();
  const keys = new Set<string>();
  for (const [key, holder] of leftByOthers(ownLibraryItems(readRaw(LIBRARY_KEY)), null)) if (holder === PHONE_HOLDER) keys.add(key);
  for (const key of Object.keys(readObject(`${SET_ASIDE_KEY}.${PHONE_HOLDER}`))) keys.add(key);
  const count = (prefix: string) => [...keys].filter((key) => key.startsWith(`${prefix}.`)).length;
  return { songs: count(SONG_ROW), setlists: count(SETLIST_ROW) };
}

/** Backup row names, not localStorage keys: each own song and setlist is backed up as its own row, `leadSheetsSong.<id>` or `leadSheetsSetlist.<id>`. */
export const SONG_ROW = "leadSheetsSong";
export const SETLIST_ROW = "leadSheetsSetlist";

type OwnEntry<T> = { item: T; print?: string };

const ownEntry = (item: { id: number }, prints: SeedPrints) => JSON.stringify(prints[item.id] === undefined ? { item } : { item, print: prints[item.id] });

/**
 * The player's own songs and setlists, from stored library text, one entry each. The value holds the item and, for an
 * edited one the app put here, the print it was edited from. The ones nobody has changed or taken are left out.
 */
export function ownLibraryItems(raw: string | null): Map<string, string> {
  const stored = parseStored(raw);
  if (!stored) return new Map();
  const { songs, setlists, seedPrints } = stored;
  return new Map([
    ...songs.filter((song) => !isUntouched(song, seedPrints.songs)).map((song) => [`${SONG_ROW}.${song.id}`, ownEntry(song, seedPrints.songs)] as const),
    ...setlists.filter((setlist) => !isUntouched(setlist, seedPrints.setlists)).map((setlist) => [`${SETLIST_ROW}.${setlist.id}`, ownEntry(setlist, seedPrints.setlists)] as const),
  ]);
}

function parseEntry<T>(value: string, check: Check): OwnEntry<T> | null {
  try {
    const entry = JSON.parse(value) as OwnEntry<T>;
    return check(entry?.item) && (entry.print === undefined || isString(entry.print)) ? entry : null;
  } catch {
    return null;
  }
}

function setOwn<T extends { id: number }>(items: T[], prints: SeedPrints, id: number, entry: OwnEntry<T> | null) {
  const at = items.findIndex((item) => item.id === id);
  if (entry?.print === undefined) delete prints[id];
  else prints[id] = entry.print;
  if (!entry) {
    if (at >= 0) items.splice(at, 1);
  } else if (at >= 0) items[at] = entry.item;
  else {
    const after = items.findIndex((item) => item.id > id);
    items.splice(after < 0 ? items.length : after, 0, entry.item);
  }
}

/**
 * Stored library text with own songs and setlists set (an `ownLibraryItems` value) or removed (null). A removed setlist
 * no account has taken goes back to the one the app shipped. A new item goes in id order, so every phone stores the same text.
 */
export function withOwnLibraryItems(raw: string | null, changes: Map<string, string | null>): string {
  const library = storedLibrary(raw);
  const { songs, setlists, seedPrints } = library;
  for (const [key, value] of changes) {
    const id = Number(key.slice(key.indexOf(".") + 1));
    if (!Number.isInteger(id)) continue;
    if (key.startsWith(`${SONG_ROW}.`)) {
      const entry = value === null ? null : parseEntry<StoredSong>(value, isStoredSong);
      if (value === null || entry?.item.id === id) setOwn(songs, seedPrints.songs, id, entry);
    } else if (key.startsWith(`${SETLIST_ROW}.`)) {
      const shipped = value === null && isAppPrint(seedPrints.setlists[id]) ? SHIPPED_SETLISTS.find((setlist) => setlist.id === id) : undefined;
      const parsed = shipped ? { item: shipped, print: fingerprint(shipped) } : value === null ? null : parseEntry<StoredSetlist>(value, isSetlist);
      const entry = parsed && { ...parsed, item: withGoodFields(parsed.item) };
      if (value === null || entry?.item.id === id) setOwn(setlists, seedPrints.setlists, id, entry);
    }
  }
  return JSON.stringify({ ...library, lastSongId: highestId(songs, library.lastSongId) });
}

/**
 * A song or setlist id past every one the stored library uses or `taken` holds, past every song id it ever held, and past
 * every setlist id the account's backup names. A deleted setlist's row stays named there, and a band copy or another phone
 * may still hold its id, so a new setlist never takes it. With no backup the id is free again, as in the build before.
 */
export function freeOwnId(raw: string | null, key: typeof SONG_ROW | typeof SETLIST_ROW, taken: number[]): number {
  const library = storedLibrary(raw);
  const used = key === SONG_ROW ? [library.lastSongId] : [SHIPPED_SETLISTS.length, ...library.setlists.map((setlist) => setlist.id), ...backedUpIds(SETLIST_ROW)];
  return Math.max(0, ...used, ...taken) + 1;
}

/** Ids under `prefix` this phone's backup state has synced with the account, deleted rows too. */
function backedUpIds(prefix: string): number[] {
  try {
    const synced: unknown = (JSON.parse(readRaw(BACKUP_KEY) ?? "{}") as { synced?: unknown }).synced;
    if (!synced || typeof synced !== "object") return [];
    return Object.keys(synced).flatMap((key) => (key.startsWith(`${prefix}.`) ? [Number(key.slice(prefix.length + 1))] : [])).filter(Number.isSafeInteger);
  } catch {
    return [];
  }
}

/**
 * After each backup reply: keeps every song id it names taken, a deleted song's too, though this phone never held it, and
 * settles what the app put here (`settleShipped`). Throws when the browser refuses the write, like the rest of a sync's writes.
 */
export function takeSongIds(ids: number[]) {
  const raw = localStorage.getItem(LIBRARY_KEY);
  const library = storedLibrary(raw);
  library.lastSongId = Math.max(library.lastSongId, ...ids);
  settleShipped(library, raw, ids);
  const text = JSON.stringify(library);
  if (text === raw) return;
  localStorage.setItem(LIBRARY_KEY, text);
  storageChanged();
}

/**
 * Settles the songs and setlists the app put here, now that the account's backup has been heard (`named`: the song ids this
 * reply names). Whatever the account's backup holds has already taken its place under its id, so what is left is either the
 * account's to take or not its at all:
 * - Starter songs were given to accounts made here (`giveStarters`), so these are nobody's and go. One in a setlist that waits
 *   for Move them waits with it.
 * - The 15 songs and 2 setlists the app used to ship become the account's own, edited ones too, and the next sync backs them
 *   up. If another phone of the account did that before, one still here that the backup names was deleted there, and it goes.
 *   An account that started with the starter songs never had them, so they wait for Move them as this phone's.
 */
function settleShipped(library: StoredLibrary, raw: string | null, named: number[]) {
  const { songs: songPrints, setlists: setlistPrints } = library.seedPrints;
  const account = backupAccount();
  if (account === null || (library.startersDeleted === undefined && ![...Object.values(songPrints), ...Object.values(setlistPrints)].some(isAppPrint))) return;
  const leftBy = readLeftBy();
  const own = ownLibraryItems(raw);
  const others = leftByOthers(own, account, leftBy);
  const songKey = (song: { id: number }) => `${SONG_ROW}.${song.id}`;
  const setlistKey = (setlist: { id: number }) => `${SETLIST_ROW}.${setlist.id}`;
  const mySongs = library.songs.filter((song) => !isUntouched(song, songPrints) && !others.has(songKey(song)));
  const mySetlists = library.setlists.filter((setlist) => !isUntouched(setlist, setlistPrints) && !others.has(setlistKey(setlist)));
  const backedUp = new Set([...named, ...backedUpIds(SONG_ROW)]);

  const going = new Set<string>();
  const wait = (key: string, item: { id: number }) => (leftBy[key] = [PHONE_HOLDER, valuePrint(JSON.stringify({ item }))]);

  const inWaitingSetlist = waitingSetlistSongs(own, others);
  for (const song of library.songs) {
    if (!isStarter(song.id) || !isUntouched(song, songPrints)) continue;
    if (inWaitingSetlist.has(song.id)) wait(songKey(song), song);
    else {
      going.add(songKey(song));
      removeSongKeys(song.id);
    }
  }

  const shippedSongs = library.songs.filter((song) => !isStarter(song.id) && isUntouched(song, songPrints));
  const shippedSetlists = library.setlists.filter((setlist) => isUntouched(setlist, setlistPrints));
  const startedNew = STARTER_IDS.every((id) => backedUp.has(id) || mySongs.some((song) => song.id === id));
  if (startedNew) {
    for (const song of shippedSongs) wait(songKey(song), song);
    for (const setlist of shippedSetlists) wait(setlistKey(setlist), setlist);
    if (shippedSongs.length + shippedSetlists.length > 0) askPhone(account);
  } else {
    const takenBefore =
      mySongs.some((song) => songPrints[song.id] === TAKEN) ||
      mySetlists.some((setlist) => setlistPrints[setlist.id] === TAKEN) ||
      (shippedSongs.length > 0 && shippedSongs.every((song) => backedUp.has(song.id)));
    if (takenBefore) {
      // A song the backup does not name yet is still on its way from the phone that took them, so it stays.
      for (const song of shippedSongs) if (backedUp.has(song.id)) going.add(songKey(song));
      for (const setlist of shippedSetlists) going.add(setlistKey(setlist));
    }
  }

  library.songs = library.songs.filter((song) => !going.has(songKey(song)));
  library.setlists = library.setlists.filter((setlist) => !going.has(setlistKey(setlist)));
  const settle = (prints: SeedPrints, id: number, shipped: boolean) => {
    if (shipped && !startedNew) prints[id] = TAKEN;
    else delete prints[id];
  };
  for (const key of going) delete (key.startsWith(`${SONG_ROW}.`) ? songPrints : setlistPrints)[key.slice(key.indexOf(".") + 1)];
  for (const song of library.songs) if (!others.has(songKey(song))) settle(songPrints, song.id, song.id <= LAST_SHIPPED_SONG_ID);
  for (const setlist of library.setlists) if (!others.has(setlistKey(setlist))) settle(setlistPrints, setlist.id, setlist.id <= SHIPPED_SETLISTS.length);
  delete library.startersDeleted;
  localStorage.setItem(LEFT_BY_KEY, JSON.stringify(leftBy));
}

/** The songs in the setlists that wait for Move them, on their keys here or set aside. */
function waitingSetlistSongs(own: Map<string, string>, others: Map<string, string>): Set<number> {
  const rows = [
    ...[...own].filter(([key]) => others.get(key) === PHONE_HOLDER),
    ...Object.entries(readObject(`${SET_ASIDE_KEY}.${PHONE_HOLDER}`)),
  ].filter((row): row is [string, string] => row[0].startsWith(`${SETLIST_ROW}.`) && typeof row[1] === "string");
  return new Set(rows.flatMap(([, value]) => parseEntry<StoredSetlist>(value, isSetlist)?.item.songIds ?? []));
}

/**
 * Gives an account just made on this phone its starter songs, as songs of its own: call it before backup turns on for the
 * account. The ones on this phone become the account's, edited or not. One deleted here first is not given again, and one
 * another account holds under the id stays that account's. A phone with the songs the app used to ship gives none: its
 * player keeps those.
 */
export function giveStarters(account: string): void {
  ensureOpened();
  if (backupAccount() === account) return;
  const raw = readRaw(LIBRARY_KEY);
  const library = storedLibrary(raw);
  const prints = library.seedPrints;
  const leftBy = readLeftBy();
  const others = leftByOthers(ownLibraryItems(raw), account, leftBy);
  if (library.setlists.some(({ id }) => isAppPrint(prints.setlists[id]) && !others.has(`${SETLIST_ROW}.${id}`))) return;
  if (library.songs.some(({ id }) => !isStarter(id) && isAppPrint(prints.songs[id]) && !others.has(`${SONG_ROW}.${id}`))) return;
  const aside = readObject(`${SET_ASIDE_KEY}.${account}`);
  for (const starter of starterSongs()) {
    if (library.startersDeleted?.includes(starter.id)) continue;
    const key = `${SONG_ROW}.${starter.id}`;
    const here = library.songs.find((song) => song.id === starter.id);
    if (here && !others.has(key)) {
      delete prints.songs[here.id];
      leftBy[key] = [account, valuePrint(JSON.stringify({ item: here }))];
    } else aside[key] = JSON.stringify({ item: starter });
  }
  delete library.startersDeleted;
  if (!writeRaw(LIBRARY_KEY, JSON.stringify(library))) return;
  writeRaw(LEFT_BY_KEY, JSON.stringify(leftBy));
  if (Object.keys(aside).length > 0) writeRaw(`${SET_ASIDE_KEY}.${account}`, JSON.stringify(aside));
}

/** False when the song has no title, the browser refused the write or the song isn't one this phone can show. */
function writeOwnSong(raw: string | null, id: number, song: Omit<Song, "ref" | "id">): boolean {
  // A song from another phone is read here first, so a title that is no text is refused the same way, not thrown on.
  const model = { ...song, id };
  if (typeof song.title !== "string" || !song.title.trim() || !isLegacySong(model)) return false;
  // An edit to a song the app used to ship keeps its print, so the others still count as ones the account has yet to take (`settleShipped`).
  const entry = ownEntry(songToStored(model), isStarter(id) ? {} : storedLibrary(raw).seedPrints.songs);
  if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(raw, new Map([[`${SONG_ROW}.${id}`, entry]])))) return false;
  storageChanged();
  return loadLibrary().songs.some((stored) => stored.id === id);
}

/** Adds a song to My Songs under a new id. Null when the song has no title, the browser refused the write or the song isn't one this phone can show. */
export function addOwnSong(song: Omit<Song, "ref" | "id">): number | null {
  ensureOpened();
  const raw = readRaw(LIBRARY_KEY);
  const id = freeOwnId(raw, SONG_ROW, []);
  return writeOwnSong(raw, id, song) ? id : null;
}

/**
 * Adds songs to My Songs in one write, each under a new id, and tells every screen once. Gives the id of each, or null
 * in its place for a song with no title or one this phone can't show. Null when the browser refused the write, and
 * then nothing was added.
 */
export function addOwnSongs(songs: Omit<Song, "ref" | "id">[]): (number | null)[] | null {
  ensureOpened();
  const raw = readRaw(LIBRARY_KEY);
  const first = freeOwnId(raw, SONG_ROW, []);
  const changes = new Map<string, string>();
  const ids = songs.map((song) => {
    const model = { ...song, id: first + changes.size };
    // A song this phone could not show is never written, so it holds no id another song could take.
    if (typeof song.title !== "string" || !song.title.trim() || !isLegacySong(model)) return null;
    const item = songToStored(model);
    changes.set(`${SONG_ROW}.${item.id}`, JSON.stringify({ item }));
    return item.id;
  });
  if (changes.size === 0) return ids;
  if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(raw, changes))) return null;
  storageChanged();
  return ids;
}

/** Adds a setlist of own songs under a new id. Null when the browser refused the write. */
export function addOwnSetlist(setlist: Omit<StoredSetlist, "id">): number | null {
  ensureOpened();
  const raw = readRaw(LIBRARY_KEY);
  const id = freeOwnId(raw, SETLIST_ROW, []);
  if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(raw, new Map([[`${SETLIST_ROW}.${id}`, JSON.stringify({ item: { ...setlist, id } })]])))) return null;
  storageChanged();
  return id;
}

/** No setlist is built in any more: every one is the player's to rename, share or delete. Kept for the screens that ask. */
export const isBuiltInSetlist = (_id: number): boolean => false;

/** An own song's id from its ref, or null for a band's or a friend's song. */
export function localSongId(ref: SongRef): number | null {
  if (!ref.startsWith(LOCAL)) return null;
  const id = Number(ref.slice(LOCAL.length));
  return Number.isInteger(id) && localRef(id) === ref ? id : null;
}

/**
 * Saves a setlist's name and song refs, own songs and shared ones, keeping its `copy` mark. False when missing, invalid,
 * or the browser refused the write, and for a band's setlist: that one changes in the band (`saveBandLinks`).
 */
export function saveOwnSetlist(id: number, name: string, refs: readonly SongRef[]): boolean {
  ensureOpened();
  const raw = readRaw(LIBRARY_KEY);
  const current = storedLibrary(raw);
  const existing = current.setlists.find((item) => item.id === id);
  if (!existing || existing.band) return false;
  if (!refs.every(isRef)) return false;
  const item = withRefs({ id, name, songIds: [], ...(existing.copy !== undefined ? { copy: existing.copy } : {}) }, refs);
  const seedPrint = current.seedPrints.setlists[id];
  const entry: OwnEntry<StoredSetlist> = seedPrint === undefined ? { item } : { item, print: seedPrint };
  if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(raw, new Map([[`${SETLIST_ROW}.${id}`, JSON.stringify(entry)]])))) return false;
  storageChanged();
  return true;
}

/**
 * What a band link does to one own setlist. `band` null makes it plain again. `name` and `refs` come from a server
 * answer. `aside` first keeps what the setlist holds now as a new plain setlist under that name. `gone` removes it.
 */
export type LinkWrite = { id: number; band: BandLink | null; name?: string; refs?: readonly SongRef[]; aside?: string } | { id: number; gone: true };

/** The one writer of `band`, all of `writes` in one go. Writes nothing when nothing differs. False when the browser refused the write. */
export function saveBandLinks(writes: readonly LinkWrite[]): boolean {
  ensureOpened();
  const raw = readRaw(LIBRARY_KEY);
  const library = storedLibrary(raw);
  const changes = new Map<string, string | null>();
  let nextId = freeOwnId(raw, SETLIST_ROW, []);
  for (const write of writes) {
    const key = `${SETLIST_ROW}.${write.id}`;
    const existing = library.setlists.find((item) => item.id === write.id);
    if (!existing) continue;
    if ("gone" in write) {
      changes.set(key, null);
      continue;
    }
    const { band: _band, ...plain } = existing;
    if (write.aside !== undefined) {
      changes.set(`${SETLIST_ROW}.${nextId}`, JSON.stringify({ item: { ...plain, id: nextId, name: write.aside } }));
      nextId += 1;
    }
    const item = withRefs({ ...plain, name: write.name ?? existing.name, ...(write.band ? { band: write.band } : {}) }, write.refs ?? setlistRefs(existing));
    if (JSON.stringify(item) === JSON.stringify(existing)) continue;
    const print = library.seedPrints.setlists[write.id];
    changes.set(key, JSON.stringify(print === undefined ? { item } : { item, print }));
  }
  if (changes.size === 0) return true;
  if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(raw, changes))) return false;
  storageChanged();
  return true;
}

/** Whether this phone has had the account's backup since it signed in. Until then its setlists may not be the account's. */
export function backupCaughtUp(): boolean {
  const { pulled, at } = readObject(BACKUP_KEY);
  return Number(pulled) > 0 || typeof at === "number";
}

/** Removes a setlist without touching any song. False for a missing id, or when the browser refused the write. */
export function removeOwnSetlist(id: number): boolean {
  ensureOpened();
  const library = storedLibrary(readRaw(LIBRARY_KEY));
  if (!library.setlists.some((item) => item.id === id)) return false;
  delete library.seedPrints.setlists[id];
  if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(JSON.stringify(library), new Map([[`${SETLIST_ROW}.${id}`, null]])))) return false;
  storageChanged();
  return true;
}

/** Puts a new chart in an own song's place, read from what is stored now. */
export const replaceOwnSong = (id: number, song: Omit<Song, "ref" | "id">) => {
  ensureOpened();
  return writeOwnSong(readRaw(LIBRARY_KEY), id, song);
};

/** A song that is the player's to edit or delete: any but a copy from a band or a friend. */
export const madeHere = (song: Pick<Song, "copy">) => song.copy === undefined;

/**
 * Removes a song the player made from the library, from every own setlist, and its per-song settings and drafts. Its
 * id is never handed out again. Backup sends each removed key as gone. False for any other song, or when the browser
 * refused the write.
 */
export function removeOwnSong(id: number): boolean {
  ensureOpened();
  const raw = readRaw(LIBRARY_KEY);
  const library = storedLibrary(raw);
  const song = library.songs.find((item) => item.id === id);
  if (!song || !madeHere(song)) return false;
  const others = leftByOthers(ownLibraryItems(raw), backupAccount());
  const changes = new Map<string, string | null>([[`${SONG_ROW}.${id}`, null]]);
  for (const setlist of library.setlists) {
    const key = `${SETLIST_ROW}.${setlist.id}`;
    // Another account's setlist may name its own song under this id: the songs the app shipped have the same ids for everyone.
    if (others.has(key)) continue;
    const refs = setlistRefs(setlist);
    if (refs.includes(localRef(id))) changes.set(key, ownEntry(withRefs(setlist, refs.filter((ref) => ref !== localRef(id))), library.seedPrints.setlists));
  }
  if (isStarter(id) && backupAccount() === null) library.startersDeleted = [...(library.startersDeleted ?? []), id];
  if (!writeRaw(LIBRARY_KEY, withOwnLibraryItems(JSON.stringify(library), changes))) return false;
  removeSongKeys(id);
  storageChanged();
  return true;
}

/**
 * Clears what a deleted account kept on this phone, once the server has deleted it: its own songs and setlists, the per-song settings it set, its drafts and kept edits, its set-aside
 * entry, its marks in leadSheetsLeftBy, its text sizes, Settings defaults and band click choice, and, while it is the account
 * backed up here, the backup state, so the sign-out after it marks nothing as this account's and a sync still on its way writes
 * nothing back. Its values are the ones `leftByOthers` gives it: while it is signed in, everything no other account left
 * here; otherwise what it left and nobody changed since. What other accounts left stays, and so does the phone's own
 * text scale and keep-awake. False when the browser refused a write.
 */
export function forgetAccountHere(account: string): boolean {
  ensureOpened();
  const signedIn = backupAccount() === account;
  if (signedIn) takeInOldLibrary();
  const raw = readRaw(LIBRARY_KEY);
  const values = new Map<string, string>();
  for (const key of storedKeys()) {
    const value = readRaw(key);
    if (value !== null && backupKindOf(key) !== undefined) values.set(key, value);
  }
  for (const [key, value] of ownLibraryItems(raw)) values.set(key, value);
  const leftBy = readLeftBy();
  const owners = leftByOthers(values, null, leftBy);
  const mine = (key: string) => (owners.has(key) ? owners.get(key) === account : signedIn) && backupKindOf(key) !== "settings";
  const items = new Map<string, null>();
  let ok = true;
  for (const key of values.keys()) {
    if (!mine(key)) continue;
    if (key.startsWith(`${SONG_ROW}.`) || key.startsWith(`${SETLIST_ROW}.`)) items.set(key, null);
    else ok = removeRaw(key) && ok;
  }
  if (items.size > 0) ok = writeRaw(LIBRARY_KEY, withOwnLibraryItems(raw, items)) && ok;
  for (const key of storedKeys()) {
    const draft = [SONG_DRAFT_KEY, EDIT_DRAFT_KEY].find((prefix) => key.startsWith(`${prefix}.`));
    // `<prefix>.<ref key>.<account>`: a ref key holds no dot, so what follows the first dot after it names the account.
    const rest = draft === undefined ? "" : key.slice(draft.length + 1);
    if (draft !== undefined && rest.includes(".") && rest.slice(rest.indexOf(".") + 1) === account) ok = removeRaw(key) && ok;
  }
  ok = removeRaw(`${SET_ASIDE_KEY}.${account}`) && ok;
  ok = removeRaw(UNREADABLE_KEY) && ok;
  const marks = Object.keys(leftBy).filter((key) => leftBy[key]?.[0] === account);
  for (const key of marks) delete leftBy[key];
  if (marks.length > 0) ok = writeRaw(LEFT_BY_KEY, JSON.stringify(leftBy)) && ok;
  for (const key of [SONG_TEXT_SIZE_KEY, PERSONAL_KEY]) {
    const entries = readObject(key);
    if (!Object.hasOwn(entries, account)) continue;
    delete entries[account];
    ok = writeRaw(key, JSON.stringify(entries)) && ok;
  }
  ok = saveBandOff(account, false) && ok;
  delete unsavedSizes[account];
  if (signedIn) {
    ok = removeRaw(BACKUP_KEY) && ok;
    clearOldKeys();
  }
  storageChanged();
  return ok;
}

/** Clears a removed song's per-song settings, drafts and text size. */
function removeSongKeys(id: number) {
  const drafts = [`${SONG_DRAFT_KEY}.${id}`, `${EDIT_DRAFT_KEY}.${id}`];
  const keys = [
    ...SONG_SETTING_KEYS.map((key) => `${key}.${id}`),
    ...storedKeys().filter((key) => drafts.some((draft) => key === draft || key.startsWith(`${draft}.`))),
  ];
  for (const key of keys) removeRaw(key);
  removeSongTextSize(String(id));
}

/**
 * A copy mark that may say the copy is a saved link: a friend's song or setlist kept read-only, which goes once the
 * friend stops sharing it. Stored in the library like any copy, so no new key holds it.
 */
export type LinkMark = CopyMark & { link?: true };

/** A saved link from a friend. A copy kept before saved links (no `link`), a band copy and an own item are not. */
export const isSavedLink = (item: { copy?: CopyMark }): boolean => {
  const copy = item.copy as LinkMark | undefined;
  return copy?.link === true && copy.from !== undefined;
};

/**
 * Stored library text without the saved links whose copy id is in `gone`, and without their rows in every other
 * setlist. Null when no saved link is gone, so nothing is written. Every other item is left as it was.
 */
export function withoutSavedLinks(raw: string | null, gone: ReadonlySet<string>): { text: string; songIds: number[]; setlistIds: number[] } | null {
  const library = storedLibrary(raw);
  const goneLink = (item: { copy?: CopyMark }) => isSavedLink(item) && gone.has(item.copy!.id);
  const own = ownLibraryItems(raw);
  const songIds = library.songs.filter((song) => goneLink(song) && own.has(`${SONG_ROW}.${song.id}`)).map((song) => song.id);
  const setlistIds = library.setlists.filter((setlist) => goneLink(setlist) && own.has(`${SETLIST_ROW}.${setlist.id}`)).map((setlist) => setlist.id);
  if (songIds.length === 0 && setlistIds.length === 0) return null;
  const changes = new Map<string, string | null>([
    ...songIds.map((id) => [`${SONG_ROW}.${id}`, null] as const),
    ...setlistIds.map((id) => [`${SETLIST_ROW}.${id}`, null] as const),
  ]);
  const goneRefs = new Set(songIds.map(localRef));
  for (const [key, value] of own) {
    if (!key.startsWith(`${SETLIST_ROW}.`) || changes.has(key)) continue;
    const entry = JSON.parse(value) as OwnEntry<StoredSetlist>;
    const refs = setlistRefs(entry.item);
    const kept = refs.filter((ref) => !goneRefs.has(ref));
    if (kept.length < refs.length) changes.set(key, JSON.stringify({ ...entry, item: withRefs(entry.item, kept) }));
  }
  return { text: withOwnLibraryItems(raw, changes), songIds, setlistIds };
}

/**
 * Removes the saved links whose share is gone, in one write, with each removed song's settings, and tells every screen
 * once. Backup sends each removed row as gone. Null when none is gone or the browser refused the write.
 */
export function removeSavedLinks(gone: ReadonlySet<string>): { songIds: number[]; setlistIds: number[] } | null {
  ensureOpened();
  const raw = readRaw(LIBRARY_KEY);
  const next = withoutSavedLinks(raw, gone);
  if (!next || !writeRaw(LIBRARY_KEY, next.text)) return null;
  for (const id of next.songIds) removeSongKeys(id);
  storageChanged();
  return { songIds: next.songIds, setlistIds: next.setlistIds };
}

function storedKeys(): string[] {
  try {
    return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter((key): key is string => key !== null);
  } catch {
    return [];
  }
}

/** An own song or setlist entry copied to a new id, named "<name> · from <phone>". It is an added item, so it has no seed print. */
export function copiedOwnItem(value: string, id: number, phone: string): string {
  const { item } = JSON.parse(value) as OwnEntry<{ title?: string; name?: string; chordpro?: string }>;
  const from = (name: string) => `${name} · from ${phone}`;
  if (typeof item.chordpro === "string") {
    const parsed = chordProToSong(normalizeChordPro(item.chordpro));
    return JSON.stringify({ item: { ...item, id, chordpro: songToChordPro({ ...parsed, title: from(parsed.title) }) } });
  }
  return JSON.stringify({ item: { ...item, id, ...(item.title === undefined ? {} : { title: from(item.title) }), ...(item.name === undefined ? {} : { name: from(item.name) }) } });
}

/** An own setlist entry with song `from` swapped for song `to`, in `songIds`, `refs` and a band link's `own` alike. */
export function setlistWithSongMoved(value: string, from: number, to: number): string {
  const entry = JSON.parse(value) as OwnEntry<StoredSetlist>;
  const refs = setlistRefs(entry.item);
  const band = entry.item.band;
  const inLink = Object.values(band?.own ?? {}).includes(from);
  if (!refs.includes(localRef(from)) && !inLink) return value;
  const own = Object.fromEntries(Object.entries(band?.own ?? {}).map(([songId, id]) => [songId, id === from ? to : id]));
  const item = band && inLink ? { ...entry.item, band: { ...band, own } } : entry.item;
  return JSON.stringify({ ...entry, item: withRefs(item, refs.map((ref) => (ref === localRef(from) ? localRef(to) : ref))) });
}

/** The five themes. `index.html` applies the saved one before the bundle loads, so its own list must agree with this one. */
export const THEMES = ["stage", "day", "cb-rg", "cb-by", "contrast"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_KEY = "leadSheetsTheme";

export function loadTheme(): Theme {
  const raw = readRaw(THEME_KEY);
  return THEMES.find((theme) => theme === raw) ?? "stage";
}

export function saveTheme(theme: Theme): boolean {
  return writeRaw(THEME_KEY, theme);
}

export function loadTextScaleIndex(): number {
  const raw = readRaw(TEXT_SCALE_KEY);
  const index = raw?.trim() ? Number(raw) : 2;
  if (!Number.isInteger(index) || index < 0 || index >= TEXT_SCALES.length) return 2;
  return index;
}

export function saveTextScaleIndex(index: number): boolean {
  return writeRaw(TEXT_SCALE_KEY, String(index));
}

/** Each song's own text size, one object per account on this phone and "" for signed out: `{ <account>: { <ref key>: <step> } }`. Never backed up. */
export const SONG_TEXT_SIZE_KEY = "leadSheetsSongTextSize";

export const songSizeKey = (ref: SongRef) => refKey(ref);

/** Each account's sizes the browser refused to store, so every read in this visit still sees them. */
const unsavedSizes: Record<string, Record<string, number>> = {};

export function loadSongTextSizes(): Record<string, unknown> {
  return { ...readObject(SONG_TEXT_SIZE_KEY), ...unsavedSizes };
}

/** One account's sizes, written over what is stored now so another tab's accounts are kept. */
export function saveSongTextSizes(owner: string | null, sizes: Record<string, number>): boolean {
  const who = owner ?? "";
  const saved = writeRaw(SONG_TEXT_SIZE_KEY, JSON.stringify({ ...readObject(SONG_TEXT_SIZE_KEY), [who]: sizes }));
  if (saved) delete unsavedSizes[who];
  else unsavedSizes[who] = { ...sizes };
  return saved;
}

export function clearSongTextSizes(owner: string | null): boolean {
  return saveSongTextSizes(owner, {});
}

/** A deleted song's size leaves every account on this phone. */
function removeSongTextSize(key: string) {
  const all = readObject(SONG_TEXT_SIZE_KEY);
  const holding = Object.values(all).filter((sizes): sizes is Record<string, unknown> => !!sizes && typeof sizes === "object" && Object.hasOwn(sizes, key));
  for (const sizes of [...holding, ...Object.values(unsavedSizes)]) delete sizes[key];
  if (holding.length) writeRaw(SONG_TEXT_SIZE_KEY, JSON.stringify(all));
}

/** The Chords and Transpose defaults from Settings, one entry per account on this phone and "" for signed out. */
export const PERSONAL_KEY = "leadSheetsPersonal";

/** An account with no entry yet starts from what the player set while signed out, never from another account's. */
export function loadPersonal(owner: string | null): PersonalDefaults {
  const entries = readObject(PERSONAL_KEY);
  return parsePersonal(entries[owner ?? ""] ?? entries[""]);
}

export function savePersonal(owner: string | null, next: PersonalDefaults): boolean {
  return writeRaw(PERSONAL_KEY, JSON.stringify({ ...readObject(PERSONAL_KEY), [owner ?? ""]: parsePersonal(next) }));
}

/** Device-wide metronome settings. The metronome module parses what comes back. */
export const METRONOME_PREFS_KEY = "leadSheetsMetronome";

export function loadMetronomePrefs(): unknown {
  try {
    return JSON.parse(readRaw(METRONOME_PREFS_KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Keeps the band click choices stored beside the settings, which `prefs` does not hold. */
export function saveMetronomePrefs(prefs: object): boolean {
  const { bandOff } = readObject(METRONOME_PREFS_KEY);
  return writeRaw(METRONOME_PREFS_KEY, JSON.stringify(bandOff === undefined ? prefs : { ...prefs, bandOff }));
}

/** The accounts whose last choice on the gig stage was the band's click off on this phone, "" for signed out. */
function bandOffs(): Record<string, true> {
  const { bandOff } = readObject(METRONOME_PREFS_KEY);
  return bandOff && typeof bandOff === "object" ? { ...(bandOff as Record<string, true>) } : {};
}

export function loadBandOff(owner: string): boolean {
  return Object.hasOwn(bandOffs(), owner);
}

export function saveBandOff(owner: string, off: boolean): boolean {
  const offs = bandOffs();
  if (Object.hasOwn(offs, owner) === off) return true;
  if (off) offs[owner] = true;
  else delete offs[owner];
  const { bandOff: _, ...prefs } = readObject(METRONOME_PREFS_KEY);
  return writeRaw(METRONOME_PREFS_KEY, JSON.stringify(Object.keys(offs).length > 0 ? { ...prefs, bandOff: offs } : prefs));
}

/** This phone's own Connection choice, used outside a gig. A value this build doesn't know reads as Auto. */
export const CONNECTION_KEY = "leadSheetsConnection";

export function loadConnection(): RouteChoice {
  const raw = readRaw(CONNECTION_KEY);
  return raw !== null && Object.hasOwn(CHOICE_WORDS, raw) ? (raw as RouteChoice) : "auto";
}

export function saveConnection(choice: RouteChoice): boolean {
  return writeRaw(CONNECTION_KEY, choice);
}

export function tempoText(tempo: number | null): string {
  return tempo == null ? "—" : `~${tempo} bpm`;
}

export function songByRef(songs: Song[], ref: SongRef): Song | undefined {
  return songs.find((song) => song.ref === ref);
}

/** One key per song, so a save never rewrites another song's value from a stale copy in another tab. */
function readSongPref(key: string, ref: SongRef): unknown {
  const raw = readRaw(`${key}.${refKey(ref)}`);
  if (raw === null) return readObject(key)[refKey(ref)];
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function writeSongPref(key: string, ref: SongRef, value: number | Notation): boolean {
  return writeRaw(`${key}.${refKey(ref)}`, JSON.stringify(value));
}

/** A stored JSON object, or {} when it is missing or unreadable. Before per-song keys, each song setting was one such map of song id to value, so old saves still load through it. */
function readObject(key: string): Record<string, unknown> {
  const raw = readRaw(key);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    /* A bad old map counts as empty. */
  }
  return {};
}

export function loadScrollPercent(ref: SongRef): number {
  const value = readSongPref(SCROLL_PERCENT_KEY, ref);
  return clampScrollPercent(typeof value === "number" && Number.isFinite(value) ? value : 100);
}

export function saveScrollPercent(ref: SongRef, percent: number): boolean {
  return writeSongPref(SCROLL_PERCENT_KEY, ref, clampScrollPercent(percent));
}

export function loadNotation(ref: SongRef, fallback: Notation = "notes"): Notation {
  const value = readSongPref(NOTATION_KEY, ref);
  return isNotation(value) ? value : fallback;
}

export function saveNotation(ref: SongRef, notation: Notation): boolean {
  return writeSongPref(NOTATION_KEY, ref, notation);
}

/** Per-song runtime, BPM and time signature entered in the app, under `leadSheetsSongData.<ref key>`. */
export const SONG_DATA_KEY = "leadSheetsSongData";
/** Per-song saved versions and which one is in use, under `leadSheetsScrollVersions.<ref key>`. */
export const SCROLL_VERSIONS_KEY = "leadSheetsScrollVersions";
/** Per-song changes not yet saved: the signed-out player's under `leadSheetsSongDraft.<ref key>`, an account's under `leadSheetsSongDraft.<ref key>.<account id>`. */
export const SONG_DRAFT_KEY = "leadSheetsSongDraft";
/** An own song's Edit form not yet saved: the signed-out player's under `leadSheetsEditDraft.<song id>`, an account's under `leadSheetsEditDraft.<song id>.<account id>`. */
export const EDIT_DRAFT_KEY = "leadSheetsEditDraft";

export const editDraftKey = (owner: string | null, ref: SongRef) => `${EDIT_DRAFT_KEY}.${refKey(ref)}${owner === null ? "" : `.${owner}`}`;

function isPositive(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function removeRaw(key: string): boolean {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

const SONG_DATA_FIELDS: Record<keyof SongData, Check> = {
  officialRuntimeSec: isPositive,
  tempo: isPositive,
  timeSignature: (value) => isString(value) && (value as string).trim().length > 0,
};

export function loadSongData(ref: SongRef): SongData {
  const value = readSongPref(SONG_DATA_KEY, ref);
  if (!value || typeof value !== "object") return {};
  const data: Record<string, unknown> = {};
  for (const [name, check] of Object.entries<Check>(SONG_DATA_FIELDS)) {
    const field = (value as Record<string, unknown>)[name];
    if (check(field)) data[name] = field;
  }
  return data as SongData;
}

/** An empty `data` removes the entry, so the song goes back to the library's values. */
export function saveSongData(ref: SongRef, data: SongData): boolean {
  if (Object.keys(data).length === 0) return removeRaw(`${SONG_DATA_KEY}.${refKey(ref)}`);
  return writeRaw(`${SONG_DATA_KEY}.${refKey(ref)}`, JSON.stringify(data));
}

export function withSongData(song: Song, data: SongData): Song {
  return { ...song, officialRuntimeSec: song.officialRuntimeSec ?? null, ...data };
}

/**
 * A saved version as stored. The timing keeps the top-level fields it had before versions held settings, so an older
 * build and the send route still read it. A version saved without taught timing has none of them in memory; on disk
 * it carries `EVEN_PACE`, which `loadScrollVersions` strips. The settings are absent on a version saved before them.
 */
export type StoredVersion = Partial<ScrollPlan> & {
  name: string;
  learned?: Learned;
  semitones?: number;
  metronomeBpm?: number;
  scrollPercent?: number;
  notation?: Notation;
  data?: SongData;
  chart?: string;
};

export interface ScrollVersions {
  versions: StoredVersion[];
  /** Index into `versions`, or null for the even pace. */
  selected: number | null;
}

const isTime: Check = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

const isMark = shaped<Mark>({
  at: isTime,
  progress: (value) => typeof value === "number" && value >= 0 && value <= 1,
});

/**
 * A learned section as stored. Its kept heard chords are names in `heard`, null where not sure, as a build from
 * before colors reads them, and `cells` beside them holds each one's band, and the chord a pick replaced, when any is
 * not likely. That build drops a version whose `heard` holds anything else, and its next write of the song stores
 * the shorter list, which backup spreads to every phone.
 */
type StoredSection = Omit<Learned["sections"][number], "heard"> & { heard?: (string | null)[] | HeardCell[]; cells?: Omit<HeardCell, "chord">[] };

const isChordName: Check = (value) => value === null || isString(value);
const isBand: Check = (value) => value === "sure" || value === "likely" || value === "check" || value === "set";
const isIndex: Check = (value) => Number.isInteger(value) && (value as number) >= 0;

const isLearnedShape = shaped<Learned>({
  beatsPerBar: (value) => Number.isInteger(value) && (value as number) > 0,
  downbeat: isPositive,
  beats: listOf(isTime),
  sections: listOf(
    shaped<StoredSection>({
      heading: isString,
      at: isTime,
      heard: optional((value) => listOf(isChordName)(value) || listOf(shaped<HeardCell>({ chord: isChordName, band: isBand, was: optional(isChordName) }))(value)),
      cells: optional(listOf(shaped<Omit<HeardCell, "chord">>({ band: isBand, was: optional(isChordName) }))),
    }),
  ),
  plays: optional(listOf(shaped<Required<Learned>["plays"][number]>({ section: isIndex, at: isTime }))),
  lines: optional(listOf(shaped<Required<Learned>["lines"][number]>({ section: isIndex, line: isIndex, at: isTime }))),
  offset: optional((value) => typeof value === "number" && Number.isFinite(value)),
  vocals: listOf(shaped<Span>({ start: isTime, end: isTime })),
});

/** Every play and line names a section the version has. */
const isLearned: Check = (value) => {
  if (!isLearnedShape(value)) return false;
  const { sections, plays = [], lines = [] } = value as Learned;
  return [...plays, ...lines].every((each) => each.section < sections.length);
};

/**
 * Kept heard chords stored as names come back as cells, each in its stored band, or likely when it has none. Names
 * also reach this phone in a draft or a friend's send from a build before colors, so every learned part read in goes
 * through here.
 */
function withHeardCells<T extends { learned?: Learned }>(version: T): T {
  if (!version.learned?.sections.some((section) => section.heard)) return version;
  const sections = (version.learned.sections as StoredSection[]).map(({ heard, cells, ...section }) =>
    heard ? { ...section, heard: heard.map((each, i): HeardCell => (typeof each === "object" && each !== null ? each : { chord: each, ...(cells?.[i] ?? { band: "likely" as const }) })) } : section,
  );
  return { ...version, learned: { ...version.learned, sections } };
}

/**
 * A learned part in its stored form, which goes to disk and to a friend: kept heard chords as names, with their bands
 * beside them only when one is not likely. A friend's phone may run a build from before colors, which reads only that.
 */
export function storedLearned(given: Learned): Learned {
  const learned = withHeardCells({ learned: given }).learned!;
  if (!learned.sections.some((section) => section.heard)) return learned;
  const sections: StoredSection[] = learned.sections.map(({ heard, ...section }) => {
    if (!heard) return section;
    const likely = heard.every((cell) => cell.band === "likely" && cell.was === undefined);
    return { ...section, heard: heard.map((cell) => cell.chord), ...(likely ? {} : { cells: heard.map(({ chord: _chord, ...cell }) => cell) }) };
  });
  return { ...learned, sections } as Learned;
}

const withHeardNames = (version: StoredVersion): StoredVersion => (version.learned ? { ...version, learned: storedLearned(version.learned) } : version);

const isTempoMap: Check = (value) => {
  if (!listOf(shaped<Tempo>({ at: isTime, bpm: isPositive }))(value)) return false;
  const tempo = value as Tempo[];
  return tempo[0]?.at === 0 && tempo.every((change, i) => i === 0 || change.at > tempo[i - 1].at);
};

const isSongData: Check = (value) =>
  !!value && typeof value === "object" && Object.entries(value as Record<string, unknown>).every(([name, field]) => name in SONG_DATA_FIELDS && SONG_DATA_FIELDS[name as keyof SongData](field));

const isSettings = shaped<Omit<StoredVersion, keyof ScrollPlan | "learned">>({
  name: isString,
  semitones: optional((value) => Number.isInteger(value)),
  metronomeBpm: optional(isPositive),
  scrollPercent: optional(isPositive),
  notation: optional(isNotation),
  data: optional(isSongData),
  chart: optional(isString),
});

const isTiming: Check = (value) => {
  const fields = { bpm: isPositive, marks: listOf(isMark), learned: optional(isLearned), tempo: optional(isTempoMap) };
  if (!shaped<ScrollPlan & { learned?: Learned }>(fields)(value)) return false;
  const marks = (value as ScrollPlan).marks;
  return (
    marks.length >= 2 &&
    marks[marks.length - 1].progress === 1 &&
    marks.every((mark, i) => i === 0 || (mark.at >= marks[i - 1].at && mark.progress >= marks[i - 1].progress))
  );
};

const untimed: Check = (value) => ["bpm", "marks", "tempo", "learned"].every((name) => (value as Record<string, unknown>)[name] === undefined);

const isVersion = (value: unknown): value is StoredVersion => isSettings(value) && ((value as StoredVersion).marks === undefined ? untimed(value) : isTiming(value));

/**
 * On disk a version without taught timing carries this pace, because a build from before versions held settings
 * (U1 and earlier) requires `bpm` and `marks`, drops a row without them, and its next write of the song stores the
 * shorter list, which backup spreads to every phone. That build scrolls the version top to bottom over four minutes.
 * A constant, not the song's own pace, so two phones store the same version as the same bytes and backup's merge
 * keeps one. The stand-in is known by its value alone, because an older build's Save keeps only `bpm` and `marks`
 * (U3's `toStored`), and the value is one no take can produce: a taught plan's bpm is the metronome's, which
 * `clampMetronomeBpm` rounds to a whole number, while an early Done on a 4:00 song at tempo 100 ends on exactly
 * these marks at bpm 100.
 */
const EVEN_PACE: ScrollPlan = { bpm: 100.5, marks: [{ at: 0, progress: 0 }, { at: 240, progress: 1 }] };

const isEvenPace = (row: StoredVersion): boolean => row.bpm === EVEN_PACE.bpm && JSON.stringify(row.marks) === JSON.stringify(EVEN_PACE.marks);

function withoutEvenPace(row: unknown): unknown {
  if (!row || typeof row !== "object" || !isEvenPace(row as StoredVersion)) return row;
  const { bpm: _bpm, marks: _marks, tempo: _tempo, learned: _learned, ...settings } = row as StoredVersion;
  return settings;
}

const withEvenPace = (version: StoredVersion): StoredVersion => (version.marks === undefined ? { ...version, ...EVEN_PACE } : version);

/**
 * On disk a Chords only version says Notes and carries `chordsOnly`, because a build from before Chords only drops a
 * version whose notation it does not know, and its next write of the song stores the shorter list, which backup
 * spreads to every phone. That build shows the version in Notes.
 */
const withChordsOnly = (version: StoredVersion) => (version.notation === "chords" ? { ...version, notation: "notes", chordsOnly: true } : version);

function withoutChordsOnly(row: unknown): unknown {
  if (!row || typeof row !== "object" || (row as { chordsOnly?: unknown }).chordsOnly !== true) return row;
  const { chordsOnly: _chordsOnly, ...version } = row as StoredVersion & { chordsOnly: true };
  return { ...version, notation: "chords" };
}

export function loadScrollVersions(ref: SongRef): ScrollVersions {
  const value = readSongPref(SCROLL_VERSIONS_KEY, ref) as Partial<ScrollVersions> | undefined;
  const versions = Array.isArray(value?.versions) ? value.versions.map(withoutEvenPace).map(withoutChordsOnly).filter(isVersion).map(withHeardCells) : [];
  const selected = value?.selected;
  const valid = typeof selected === "number" && Number.isInteger(selected) && selected >= 0 && selected < versions.length;
  return { versions, selected: valid ? selected : null };
}

export function saveScrollVersions(ref: SongRef, value: ScrollVersions): boolean {
  return writeRaw(`${SCROLL_VERSIONS_KEY}.${refKey(ref)}`, JSON.stringify({ ...value, versions: value.versions.map((version) => withChordsOnly(withEvenPace(withHeardNames(version)))) }));
}

/** Applies one change to the stored versions, not to a copy a screen holds, so a version pulled meanwhile stays. Null when the browser refused the write. */
export function updateScrollVersions(ref: SongRef, change: (current: ScrollVersions) => ScrollVersions): ScrollVersions | null {
  const next = change(loadScrollVersions(ref));
  return saveScrollVersions(ref, next) ? next : null;
}

const draftKey = (owner: string | null, ref: SongRef) => `${SONG_DRAFT_KEY}.${refKey(ref)}${owner === null ? "" : `.${owner}`}`;

/** This account's unsaved changes to one song, as stored, or undefined when it has none. The Save model parses what comes back. */
export function loadSongDraft(owner: string | null, ref: SongRef): unknown {
  const raw = readRaw(draftKey(owner, ref));
  if (raw === null) return undefined;
  try {
    const draft = JSON.parse(raw);
    return isLearned(draft?.learned) ? withHeardCells(draft) : draft;
  } catch {
    return undefined;
  }
}

/** A null `draft` removes this account's key. Each account has its own, so a drop never rewrites another account's draft and a full phone cannot refuse it. */
export function saveSongDraft(owner: string | null, ref: SongRef, draft: object | null): boolean {
  const key = draftKey(owner, ref);
  return draft === null ? removeRaw(key) : writeRaw(key, JSON.stringify(draft));
}
