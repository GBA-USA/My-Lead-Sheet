import { BACKUP_KINDS, MAX_VALUE_CHARS, PER_ACCOUNT, SONG_SETTING_KEYS, backupKindOf, songIdOf, validBackupKey, type BackupKind } from "./backup-keys";
import { SESSION_ENDED_KEY } from "./data-kinds";
import { ApiError, api } from "./sign-in-methods";
import {
  BACKUP_KEY,
  LEFT_BY_KEY,
  LIBRARY_KEY,
  LIBRARY_MODE_KEY,
  PHONE_HOLDER,
  SETLIST_ROW,
  SET_ASIDE_KEY,
  SONG_ROW,
  clearOldKeys,
  copiedOwnItem,
  ensureOpened,
  freeOwnId,
  leftByOthers,
  ownLibraryItems,
  askPhone,
  dropPhoneAsk,
  readLeftBy,
  setlistWithSongMoved,
  storageChanged,
  takeInOldLibrary,
  takeSongIds,
  valuePrint,
  waitingOnPhone,
  withOwnLibraryItems,
  type LeftBy,
} from "./storage";

type Value = string | null;
/** How two values of one key combine when both phones changed it since they last synced. */
type Merge = (server: Value, phone: Value, phoneLabel: string) => Value;

const lastSyncWins: Merge = (_server, phone) => phone;

/** Both phones' timing versions, the server's first. A version with a name already taken becomes "<name> · <phone>". */
const combineVersions: Merge = (server, phone, phoneLabel) => {
  const parse = (raw: Value) => {
    try {
      const value = JSON.parse(raw ?? "null");
      return Array.isArray(value?.versions) ? (value as { versions: { name: string }[]; selected: number | null }) : null;
    } catch {
      return null;
    }
  };
  const ours = parse(server);
  const theirs = parse(phone);
  if (!ours || !theirs) return phone ?? server;
  const versions = [...ours.versions];
  const at = theirs.versions.map((version) => {
    const same = versions.findIndex((item) => JSON.stringify(item) === JSON.stringify(version));
    if (same >= 0) return same;
    let name = version.name;
    for (let n = 2; versions.some((item) => item.name === name); n += 1) name = `${version.name} · ${phoneLabel}${n > 2 ? ` ${n - 1}` : ""}`;
    return versions.push({ ...version, name }) - 1;
  });
  const selected = theirs.selected === null ? null : (at[theirs.selected] ?? null);
  if (versions.length === ours.versions.length && selected === ours.selected) return server;
  return JSON.stringify({ versions, selected });
};

const keepServer: Merge = (server) => server;

/**
 * How each kind merges (PLAN.md section 10). A song or setlist both phones changed keeps the server's copy under its
 * id, and the phone's copy moves to a new id (`keepBoth`). Timing versions are combined. For a single value the
 * phone that syncs last wins. `leadSheetsMetronome` stays on each phone, because its Bluetooth delay belongs to that
 * phone's speaker.
 */
const MERGE: Record<BackupKind, Merge> = {
  song: keepServer,
  setlist: keepServer,
  timing: combineVersions,
  "song-data": lastSyncWins,
  scroll: lastSyncWins,
  notation: lastSyncWins,
  settings: lastSyncWins,
};

interface State {
  account: string;
  /** The highest server rev this phone has pulled. */
  pulled: number;
  /** Per key, the server rev and a print of the value this phone last agreed on with the server. */
  synced: Record<string, [rev: number, print: string]>;
  /** When every kind's count on the server last matched this phone. */
  at: number | null;
}

interface Row {
  key: string;
  value: Value;
  rev: number;
}

interface Reply {
  rev: number;
  rows: Row[];
  counts: Record<string, number>;
  /** There when the server keeps My Songs per account (`MY_SONGS_PER_ACCOUNT`). */
  library?: typeof PER_ACCOUNT;
}

export interface BackupResult {
  /** Keys this sync wrote on this phone. */
  changed: string[];
  /** When this phone was last fully backed up, or null if never. */
  at: number | null;
  /** False when the sync failed, so `at` may be old. */
  ok: boolean;
  /** Why it failed: no answer from the server, the account's backup is full, or the server turned the sync down. */
  problem?: "offline" | "full" | "failed";
  /** Values this phone holds back because the room can't store them: a key it can't name, or a value too long. */
  heldBack: number;
  signedOut?: true;
}

const ROUNDS = 3;
const BATCH_CHARS = 1_000_000;
const BATCH_ITEMS = 500;

function print(value: Value): string {
  if (value === null) return "-";
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193);
  return `${value.length}:${(hash >>> 0).toString(36)}`;
}

function readState(): State | null {
  try {
    const state = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? "null") as State | null;
    return state && typeof state.account === "string" ? state : null;
  } catch {
    return null;
  }
}

const writeState = (state: State) => localStorage.setItem(BACKUP_KEY, JSON.stringify(state));

/** This phone's backed-up values by key: its localStorage entries, with the library as one entry per own song and setlist. */
type Local = Map<string, string>;

/** Every backed-up value on this phone, whichever account left it. */
function readAll(): Local {
  const local: Local = new Map();
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    const value = key === null ? null : localStorage.getItem(key);
    if (key !== null && value !== null && backupKindOf(key)) local.set(key, value);
  }
  for (const [key, value] of ownLibraryItems(localStorage.getItem(LIBRARY_KEY))) local.set(key, value);
  return local;
}

/** The values that are `account`'s to back up: everything but what another account left here unchanged. */
function readLocal(account: string): Local {
  const local = readAll();
  for (const key of leftByOthers(local, account).keys()) local.delete(key);
  return local;
}

const isLibraryItem = (key: string) => key.startsWith(`${SONG_ROW}.`) || key.startsWith(`${SETLIST_ROW}.`);

/** Sets or removes values, the songs and setlists as one library write. */
function putValues(writes: Map<string, Value>) {
  const items = new Map([...writes].filter(([key]) => isLibraryItem(key)));
  for (const [key, value] of writes) {
    if (items.has(key)) continue;
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  }
  if (items.size > 0) localStorage.setItem(LIBRARY_KEY, withOwnLibraryItems(localStorage.getItem(LIBRARY_KEY), items));
}

const setAsideKey = (account: string) => `${SET_ASIDE_KEY}.${account}`;

function readSetAside(account: string): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(setAsideKey(account)) ?? "{}");
    return kept && typeof kept === "object" && !Array.isArray(kept) ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/**
 * Moves what other accounts left at `keys` into each one's set-aside entry, so `account`'s values can take the keys.
 * A song takes its per-song settings along. Each goes back when its account signs in on this phone again.
 */
function setAside(keys: string[], account: string) {
  const all = readAll();
  const leftBy = readLeftBy();
  const others = leftByOthers(all, account, leftBy);
  const moving = new Map<string, string>();
  for (const key of keys) {
    const owner = others.get(key);
    if (owner === undefined) continue;
    moving.set(key, owner);
    const song = key.startsWith(`${SONG_ROW}.`) ? songIdOf(key) : undefined;
    for (const setting of song === undefined ? [] : SONG_SETTING_KEYS) if (others.get(`${setting}.${song}`) === owner) moving.set(`${setting}.${song}`, owner);
  }
  if (moving.size === 0) return;
  for (const owner of new Set(moving.values())) {
    const kept = readSetAside(owner);
    for (const [key, from] of moving) if (from === owner) kept[key] = all.get(key)!;
    localStorage.setItem(setAsideKey(owner), JSON.stringify(kept));
  }
  for (const key of moving.keys()) delete leftBy[key];
  localStorage.setItem(LEFT_BY_KEY, JSON.stringify(leftBy));
  putValues(new Map([...moving.keys()].map((key) => [key, null])));
}

/** Writes one reply's changes, after moving aside what another account left at those keys, then tells every screen to read again. */
function writeLocal(writes: Map<string, Value>, account: string) {
  if (writes.size === 0) return;
  setAside([...writes.keys()], account);
  putValues(writes);
  storageChanged();
}

/** Marks every value this account may back up as left by it, so the next account here neither backs it up nor, per account, sees it. */
function leave(account: string) {
  const leftBy = readLeftBy();
  const all = readAll();
  const others = leftByOthers(all, account, leftBy);
  const next: LeftBy = {};
  for (const [key, value] of all) next[key] = others.has(key) ? leftBy[key] : [account, valuePrint(value)];
  localStorage.setItem(LEFT_BY_KEY, JSON.stringify(next));
}

/**
 * What this account left here is its own again, and what was set aside goes back, moving aside what other accounts
 * left in its place. A key someone changed since, signed out, keeps that change.
 */
function arrive(account: string) {
  const leftBy = readLeftBy();
  const mine = Object.keys(leftBy).filter((key) => leftBy[key]?.[0] === account);
  for (const key of mine) delete leftBy[key];
  if (mine.length > 0) localStorage.setItem(LEFT_BY_KEY, JSON.stringify(leftBy));
  const kept = readSetAside(account);
  const keys = Object.keys(kept);
  if (keys.length === 0) return;
  setAside(keys, account);
  const all = readAll();
  putValues(new Map(keys.filter((key) => !all.has(key)).map((key) => [key, kept[key]])));
  localStorage.removeItem(setAsideKey(account));
}

/** Remembers whether the server keeps My Songs per account, so the list knows even signed out. */
function noteMode(reply: Reply) {
  const perAccount = reply.library === PER_ACCOUNT;
  if (perAccount === (localStorage.getItem(LIBRARY_MODE_KEY) === PER_ACCOUNT)) return;
  if (perAccount) localStorage.setItem(LIBRARY_MODE_KEY, PER_ACCOUNT);
  else localStorage.removeItem(LIBRARY_MODE_KEY);
  storageChanged();
}

const syncedPrint = (state: State, key: string) => state.synced[key]?.[1] ?? print(null);

/**
 * Keys whose value here differs from the last one agreed with the server, removed keys included. A key the room
 * can't take is held back rather than sent, so it can't make the rest of the sync fail.
 */
function pending(state: State, local: Local) {
  const changes = new Map<string, Value>();
  const held = new Set<string>();
  for (const key of new Set([...local.keys(), ...Object.keys(state.synced)])) {
    const value = local.get(key) ?? null;
    if (print(value) === syncedPrint(state, key)) continue;
    if (validBackupKey(key) && (value?.length ?? 0) <= MAX_VALUE_CHARS) changes.set(key, value);
    else held.add(key);
  }
  return { changes, held };
}

/**
 * The changes for the next request. Each song goes with its own settings, so the room refuses them together when
 * another phone's song holds the id. Setlists go after every song, so when one request can't hold them all, the songs
 * settle first.
 */
function nextBatch(changes: Map<string, Value>): Map<string, Value> {
  const groupOf = (key: string) => {
    const song = songIdOf(key);
    return song !== undefined ? `0:${song.padStart(16, "0")}` : `${key.startsWith(`${SETLIST_ROW}.`) ? 1 : 2}:${key}`;
  };
  const groups = new Map<string, [string, Value][]>();
  for (const entry of changes) groups.set(groupOf(entry[0]), [...(groups.get(groupOf(entry[0])) ?? []), entry]);
  const batch = new Map<string, Value>();
  let size = 0;
  for (const name of [...groups.keys()].sort()) {
    const group = groups.get(name)!;
    const length = group.reduce((sum, [key, value]) => sum + key.length + (value?.length ?? 0), 0);
    if (batch.size > 0 && (size + length > BATCH_CHARS || batch.size + group.length > BATCH_ITEMS)) break;
    for (const [key, value] of group) batch.set(key, value);
    size += length;
  }
  return batch;
}

/** How many values of each kind the server should hold for this phone. A held-back key counts only if the server has an older value of it. */
function counts(state: State, local: Local, held: Set<string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const key of local.keys()) {
    const kind = backupKindOf(key);
    if (kind && !(held.has(key) && syncedPrint(state, key) === print(null))) out[kind] = (out[kind] ?? 0) + 1;
  }
  return out;
}

const KIND_NAMES = [...new Set(BACKUP_KINDS.map((kind) => kind.name))];
const sameCounts = (a: Record<string, number>, b: Record<string, number>) => KIND_NAMES.every((name) => (a[name] ?? 0) === (b[name] ?? 0));

/** A short name for this phone, used in "· from iPhone" when both phones changed the same song. */
function phoneLabel(): string {
  const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  return ["iPhone", "iPad", "Android", "Mac", "Windows"].find((name) => agent.includes(name)) ?? "another phone";
}

/** A print no value has, so the key counts as changed here and goes out next round, where the server's row meets it. */
const UNSETTLED = "?";

const itemText = (value: string) => {
  try {
    return JSON.stringify(JSON.parse(value).item);
  } catch {
    return value;
  }
};

/**
 * Applies one reply. A key this phone sent comes back either as sent (stored) or as the server's newer value, which
 * is merged with this phone's and sent again next round. A key it didn't send is pulled, unless it changed here
 * meanwhile. A song or setlist both phones changed stays the server's under its id, and this phone's copy moves to a
 * new id with its per-song settings and this phone's unsent setlists. Returns how many keys still need another round.
 */
function apply(state: State, sent: Map<string, Value>, reply: Reply, changed: Set<string>): number {
  const local = readLocal(state.account);
  const writes = new Map<string, Value>();
  const write = (key: string, value: Value) => {
    if ((local.get(key) ?? null) === value) return;
    if (value === null) local.delete(key);
    else local.set(key, value);
    writes.set(key, value);
    changed.add(key);
  };
  const rows = new Map(reply.rows.map((row) => [row.key, row]));
  const settled = new Set<string>();
  const unsent = (key: string) => print(local.get(key) ?? null) !== syncedPrint(state, key);
  const idsIn = (prefix: string) => reply.rows.filter((row) => row.key.startsWith(`${prefix}.`)).map((row) => Number(row.key.slice(prefix.length + 1))).filter(Number.isInteger);
  const taken = { [SONG_ROW]: idsIn(SONG_ROW), [SETLIST_ROW]: idsIn(SETLIST_ROW) };

  const moveSetting = (from: string, to: string) => {
    const mine = local.get(from) ?? null;
    if (mine !== null) write(to, mine);
    const there = rows.get(from);
    if (there) {
      write(from, there.value);
      state.synced[from] = [there.rev, print(there.value)];
      settled.add(from);
    } else if (!state.synced[from]) write(from, null);
  };
  const keepBoth = (prefix: typeof SONG_ROW | typeof SETLIST_ROW, key: string) => {
    const id = Number(key.slice(prefix.length + 1));
    const to = freeOwnId(localStorage.getItem(LIBRARY_KEY), prefix, taken[prefix]);
    taken[prefix].push(to);
    write(`${prefix}.${to}`, copiedOwnItem(local.get(key)!, to, phoneLabel()));
    if (prefix !== SONG_ROW) return;
    for (const songKey of SONG_SETTING_KEYS) moveSetting(`${songKey}.${id}`, `${songKey}.${to}`);
    for (const [other, value] of [...local]) if (other.startsWith(`${SETLIST_ROW}.`) && unsent(other)) write(other, setlistWithSongMoved(value, id, to));
  };

  let conflicts = 0;
  for (const prefix of [SONG_ROW, SETLIST_ROW] as const) {
    for (const row of reply.rows) {
      const mine = sent.get(row.key);
      if (!row.key.startsWith(`${prefix}.`) || mine == null || row.value === null || !local.has(row.key)) continue;
      if (itemText(row.value) !== itemText(mine)) {
        keepBoth(prefix, row.key);
        conflicts += 1;
      }
    }
  }
  for (const row of reply.rows) {
    const kind = backupKindOf(row.key);
    if (!kind || settled.has(row.key)) continue;
    const mine = local.get(row.key) ?? null;
    let next = row.value;
    if (sent.has(row.key)) next = row.value === sent.get(row.key) ? mine : MERGE[kind](row.value, mine, phoneLabel());
    else if (unsent(row.key)) {
      state.synced[row.key] = [state.synced[row.key]?.[0] ?? 0, UNSETTLED];
      continue;
    }
    write(row.key, next);
    if (next !== row.value) conflicts += 1;
    state.synced[row.key] = [row.rev, print(row.value)];
  }
  state.pulled = Math.max(state.pulled, reply.rev);
  if (stillOn(state)) {
    writeLocal(writes, state.account);
    takeSongIds(taken[SONG_ROW]);
  }
  return conflicts;
}

/** False once this phone signed out, or signed in to another account, while a sync was on its way. */
const stillOn = (state: State) => readState()?.account === state.account;

function save(state: State) {
  if (stillOn(state)) writeState(state);
}

/** The most a keepalive request may carry: browsers refuse a bigger body, so a bigger one goes as a plain request. */
const KEEPALIVE_BYTES = 64 * 1024;

/** Sends with `keepalive` when the body fits, so the request outlives a page that is closing. */
const sendKeepalive = (input: string, init: RequestInit) => fetch(input, { ...init, keepalive: new TextEncoder().encode(String(init.body ?? "")).length < KEEPALIVE_BYTES });

async function syncOnce(state: State, keepalive: boolean): Promise<BackupResult> {
  const changed = new Set<string>();
  let serverCounts: Record<string, number> = {};
  for (let round = 0; round < ROUNDS; round += 1) {
    let conflicts = 0;
    const sentThisRound = new Set<string>();
    for (;;) {
      const left = new Map([...pending(state, readLocal(state.account)).changes].filter(([key]) => !sentThisRound.has(key)));
      const batch = nextBatch(left);
      const changes = [...batch].map(([key, value]) => ({ key, kind: backupKindOf(key), value, base: state.synced[key]?.[0] ?? 0 }));
      const reply = await api<Reply>("/api/backup", { since: state.pulled, changes }, keepalive ? sendKeepalive : undefined);
      if (stillOn(state)) noteMode(reply);
      conflicts += apply(state, batch, reply, changed);
      serverCounts = reply.counts;
      save(state);
      for (const key of batch.keys()) sentThisRound.add(key);
      if (batch.size === left.size) break;
    }
    if (conflicts === 0) break;
  }
  const local = readLocal(state.account);
  const { changes, held } = pending(state, local);
  if (changes.size === 0 && sameCounts(serverCounts, counts(state, local, held))) state.at = Date.now();
  save(state);
  return { changed: [...changed], at: state.at, ok: true, heldBack: held.size };
}

let running: { account: string; done: Promise<BackupResult> } | null = null;

/**
 * Sends this phone's changes to the account's backup and pulls the other phones'. Signed out it returns at once
 * without calling the server. The first sync uploads everything and changes nothing on this phone. With
 * `onlyIfChanged`, a phone with nothing new to send skips the call, so an idle open app costs no requests. A sync
 * another account started is never this account's answer: this one starts after it ends. With `keepalive`, used as the
 * page hides, each request under 64 KB is sent so that it still arrives if the page closes before the answer, and a
 * sync already on its way is followed by one more, since a change saved after its request left is not in it.
 * A 401 means the session ended on the server: the backup state stays, so this account's changes still go out once it
 * signs in again, and until then (it sets SESSION_ENDED_KEY) it returns at once, signed out, without calling the server.
 */
export function syncBackup({ onlyIfChanged = false, keepalive = false } = {}): Promise<BackupResult> {
  ensureOpened();
  const state = readState();
  if (!state) return running?.done ?? Promise.resolve({ changed: [], at: null, ok: true, heldBack: 0 });
  if (localStorage.getItem(SESSION_ENDED_KEY) !== null) return Promise.resolve({ changed: [], at: state.at, ok: false, heldBack: 0, signedOut: true });
  if (running) return running.account === state.account && !keepalive ? running.done : running.done.then(() => syncBackup({ onlyIfChanged, keepalive }));
  if (onlyIfChanged && pending(state, readLocal(state.account)).changes.size === 0) return Promise.resolve({ changed: [], at: state.at, ok: true, heldBack: 0 });
  const done = syncOnce(state, keepalive)
    .catch((error): BackupResult => {
      if (error instanceof ApiError && error.status === 401 && stillOn(state)) {
        localStorage.setItem(SESSION_ENDED_KEY, "1");
        return { changed: [], at: state.at, ok: false, heldBack: 0, signedOut: true };
      }
      const problem = !(error instanceof ApiError) ? "failed" : error.status === 0 ? "offline" : error.reason === "backup-full" ? "full" : "failed";
      return { changed: [], at: state.at, ok: false, heldBack: 0, problem };
    })
    .finally(() => (running = null));
  running = { account: state.account, done };
  return done;
}

/**
 * Turns backup on for this account. Another account on this phone starts over with what this phone holds, except what
 * an earlier account left here: that stays out of this account's backup, and comes back when its own account signs in.
 */
export function backupOn(account: string) {
  ensureOpened();
  const state = readState();
  if (state?.account === account) return;
  takeInOldLibrary();
  if (state) leave(state.account);
  else markPhone();
  arrive(account);
  clearOldKeys();
  writeState({ account, pulled: 0, synced: {}, at: null });
  const waiting = waitingOnPhone();
  askPhone(waiting.songs + waiting.setlists > 0 ? account : null);
  storageChanged();
}

/**
 * On a phone with no backup state, the own songs and setlists with no leadSheetsLeftBy entry were made with no account: they
 * and their per-song settings are marked as left by `phone`, so the account signing in neither backs them up nor, per
 * account, lists them until the player taps Move them (Terry decision 5, Dec 15 2026). Phone-level settings (text scale,
 * keep awake) and built-in songs nobody edited are not marked.
 */
function markPhone() {
  const leftBy = readLeftBy();
  const all = readAll();
  const made = [...all.keys()].filter((key) => isLibraryItem(key) && leftBy[key] === undefined);
  if (made.length === 0) return;
  const mark = (key: string) => (leftBy[key] = [PHONE_HOLDER, valuePrint(all.get(key)!)]);
  for (const key of made) {
    mark(key);
    const song = key.startsWith(`${SONG_ROW}.`) ? songIdOf(key) : undefined;
    for (const setting of song === undefined ? [] : SONG_SETTING_KEYS) {
      const settingKey = `${setting}.${song}`;
      if (all.has(settingKey) && leftBy[settingKey] === undefined) mark(settingKey);
    }
  }
  localStorage.setItem(LEFT_BY_KEY, JSON.stringify(leftBy));
}

/** An own song or setlist entry under another id. It is an added item from then on, so it has no seed print. */
const withId = (value: string, id: number) => JSON.stringify({ item: { ...(JSON.parse(value) as { item: object }).item, id } });

/**
 * Move them: the songs, setlists and per-song settings made on this phone with no account become the signed-in account's,
 * and its next backup carries them. Their `phone` marks go, and what a sync set aside under `phone` comes back: under its
 * own id where that is free, else under a free id (the account's own song or setlist keeps the id, as `takeInOldLibrary`
 * does), with its settings, and the phone's setlists follow their songs. Nothing is removed. False, with nothing changed,
 * when signed out or when the browser refused a write.
 */
export function movePhoneSongs(): boolean {
  ensureOpened();
  if (!readState()) return false;
  const before = new Map<string, string | null>();
  try {
    const leftBy = readLeftBy();
    const all = readAll();
    const kept = readSetAside(PHONE_HOLDER);
    const raw = localStorage.getItem(LIBRARY_KEY);
    const writes = new Map<string, Value>();
    const stays: Record<string, string> = {};
    const moved = new Map<number, number>();
    const taken = { [SONG_ROW]: [] as number[], [SETLIST_ROW]: [] as number[] };
    const free = (key: string) => !all.has(key) && !writes.has(key);
    const placed = new Set<string>();
    const newId = (prefix: typeof SONG_ROW | typeof SETLIST_ROW) => {
      const id = freeOwnId(raw, prefix, taken[prefix]);
      taken[prefix].push(id);
      return id;
    };
    const followSongs = (value: string) => [...moved].reduce((next, [from, to]) => setlistWithSongMoved(next, from, to), value);

    for (const key of Object.keys(kept).filter((item) => item.startsWith(`${SONG_ROW}.`))) {
      const id = Number(key.slice(SONG_ROW.length + 1));
      const to = free(key) ? id : newId(SONG_ROW);
      if (to !== id) moved.set(id, to);
      writes.set(`${SONG_ROW}.${to}`, to === id ? kept[key] : withId(kept[key], to));
      placed.add(key);
      for (const setting of SONG_SETTING_KEYS) {
        const from = `${setting}.${id}`;
        if (kept[from] === undefined || (to === id && !free(from))) continue;
        writes.set(`${setting}.${to}`, kept[from]);
        placed.add(from);
      }
    }
    for (const key of Object.keys(kept).filter((item) => item.startsWith(`${SETLIST_ROW}.`))) {
      const value = followSongs(kept[key]);
      const id = free(key) ? null : newId(SETLIST_ROW);
      writes.set(id === null ? key : `${SETLIST_ROW}.${id}`, id === null ? value : withId(value, id));
      placed.add(key);
    }
    for (const key of Object.keys(kept)) {
      if (placed.has(key)) continue;
      if (free(key)) writes.set(key, kept[key]);
      else stays[key] = kept[key];
    }
    for (const [key, holder] of leftByOthers(all, null, leftBy)) {
      if (holder !== PHONE_HOLDER || !key.startsWith(`${SETLIST_ROW}.`) || writes.has(key)) continue;
      const value = followSongs(all.get(key)!);
      if (value !== all.get(key)) writes.set(key, value);
    }
    for (const key of Object.keys(leftBy)) if (leftBy[key]?.[0] === PHONE_HOLDER) delete leftBy[key];

    for (const key of [LIBRARY_KEY, LEFT_BY_KEY, setAsideKey(PHONE_HOLDER), ...[...writes.keys()].filter((key) => !isLibraryItem(key))]) before.set(key, localStorage.getItem(key));
    putValues(writes);
    localStorage.setItem(LEFT_BY_KEY, JSON.stringify(leftBy));
    if (Object.keys(stays).length > 0) localStorage.setItem(setAsideKey(PHONE_HOLDER), JSON.stringify(stays));
    else localStorage.removeItem(setAsideKey(PHONE_HOLDER));
  } catch {
    for (const [key, value] of before) {
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {}
    }
    return false;
  }
  dropPhoneAsk();
  storageChanged();
  return true;
}

/** Signing out stops backup. Nothing is removed from the phone, but what this account holds here is marked as left by it. */
export function backupOff() {
  ensureOpened();
  const state = readState();
  if (state) {
    takeInOldLibrary();
    leave(state.account);
    clearOldKeys();
  }
  localStorage.removeItem(BACKUP_KEY);
  storageChanged();
}
