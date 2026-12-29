import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { sent } from "./band-library";
import { bandSongRef, type BandSetlist, type WireBandLibrary, type WireBandSong } from "./band-library-model";
import { OFFLINE, type BandSummary } from "./bands-model";
import { newMsgId } from "./chat-model";
import type { SharedSetlist } from "./phone-db";
import type { ShareChoice } from "./share-rule";
import { ApiError } from "./sign-in-methods";
import {
  backupAccount,
  backupCaughtUp,
  isSavedLink,
  leftByOthers,
  LIBRARY_KEY,
  loadLibrary,
  localRef,
  localSongId,
  ownLibraryItems,
  readRaw,
  saveBandLinks,
  SETLIST_ROW,
  type LinkWrite,
} from "./storage";
import type { BandLink, Setlist, Song, SongRef } from "./types";
import { read } from "./within";

/**
 * A setlist in Mine that is a band's setlist (band-mine-link). There is one setlist, the band's row, and Mine keeps a
 * link to it (`Setlist.band`). The link is written before the first request with the row's id in it, so however often an
 * add is tried again it makes one row. Only a server answer moves a link: `linkAfter` holds every move, `settle` applies
 * one library read, and nothing here reads an empty cache or a lost signal as an answer. Nothing in Mine is sent to the
 * band after the add.
 */

// ---------------------------------------------------------------- The link, pure

export type LinkEvent =
  /** `share-setlist` answered with the row. */
  | { kind: "added"; own: Record<string, number> }
  /** The server turned the add down for good. */
  | { kind: "refused" }
  /** A library read answered. `asked`: the link already stood when that read was sent, so the read can judge it. */
  | { kind: "library"; holds: boolean; asked: boolean }
  /** The server says the caller is not in the band. */
  | { kind: "left" };

/** The link after a server answer, or null once the setlist is plain again. */
export function linkAfter(link: BandLink, event: LinkEvent): BandLink | null {
  switch (event.kind) {
    case "added":
      return { ...link, state: "linked", own: event.own };
    case "refused":
      return link.state === "adding" ? null : link;
    case "library":
      if (event.holds) return { ...link, state: "linked" };
      return link.state === "linked" && event.asked ? null : link;
    case "left":
      return null;
  }
}

const rowRefs = (bandId: string, row: BandSetlist): SongRef[] => row.songIds.map((id) => bandSongRef(bandId, id));

/** The entry's songs with each band song this account shared put back to its own song, when that song is still in My Songs. */
export function refsOutOfBand(setlist: Setlist, ownSongs: ReadonlySet<number>): SongRef[] {
  const own = setlist.band?.own ?? {};
  return setlist.songRefs.map((ref) => {
    const id = own[ref.slice(ref.indexOf("/") + 1)];
    return localSongId(ref) === null && id !== undefined && ownSongs.has(id) ? localRef(id) : ref;
  });
}

/** Which own song each band song came from, for an add whose reply was lost: a row nobody changed since holds them in the entry's order. */
function ownByOrder(setlist: Setlist, row: BandSetlist): Record<string, number> {
  if (row.rev !== 1 || row.songIds.length !== setlist.songRefs.length) return {};
  return Object.fromEntries(setlist.songRefs.flatMap((ref, at) => (localSongId(ref) === null ? [] : [[row.songIds[at], localSongId(ref)!]])));
}

type Own = Record<string, number>;
/** The own songs behind a row's songs, from every one this account is known to have shared into the band. */
const ownIn = (row: BandSetlist, known: Own): Own => Object.fromEntries(row.songIds.flatMap((id) => (known[id] === undefined ? [] : [[id, known[id]]])));
const linkedFrom = (library: WireBandLibrary): Own => Object.fromEntries(library.songs.flatMap((song) => (song.linkedFrom === undefined ? [] : [[song.songId, song.linkedFrom]])));

const MAX_NAME = 60;
const MINE = " · mine";

/**
 * Links a row shared before links existed to the setlist in Mine it was shared from (`linkedFrom`), or null when there
 * is none to link. When the two differ, judged by song ids and the name, what Mine holds is first kept as "<name> · mine".
 */
export function legacyLink(bandId: string, row: BandSetlist, library: WireBandLibrary, mine: readonly Setlist[]): LinkWrite | null {
  const entry = mine.find((item) => item.id === row.linkedFrom);
  if (!entry || entry.band || isSavedLink(entry)) return null;
  const known = linkedFrom(library);
  const bandSongOf = new Map(Object.entries(known).map(([songId, id]) => [id, songId]));
  const ids = entry.songRefs.map((ref) => {
    const id = localSongId(ref);
    if (id !== null) return bandSongOf.get(id) ?? ref;
    const songId = ref.slice(ref.indexOf("/") + 1);
    return ref.startsWith(`${bandId}/`) ? (library.aliases?.[songId] ?? songId) : ref;
  });
  const same = entry.name.trim() === row.name && [...new Set(ids)].join("\n") === row.songIds.join("\n");
  return {
    id: entry.id,
    band: { bandId, setlistId: row.setlistId, state: "linked", own: ownIn(row, known) },
    name: row.name,
    refs: rowRefs(bandId, row),
    ...(same ? {} : { aside: entry.name.trim().slice(0, MAX_NAME - MINE.length) + MINE }),
  };
}

export type Settled = { writes: LinkWrite[]; unlinked: string[] };

/**
 * What one band's library, as the server just gave it, does to this account's setlists. `asked` holds the row ids that
 * were linked when the read was sent. `legacy` is off until the account's backup has reached this phone. Two entries on
 * one row (two phones linked it at once) become one: the later holds nothing the row lacks.
 */
export function settle({
  bandId,
  library,
  mine,
  ownSongs,
  asked,
  legacy,
}: {
  bandId: string;
  library: WireBandLibrary;
  mine: readonly Setlist[];
  ownSongs: ReadonlySet<number>;
  asked: ReadonlySet<string>;
  legacy: boolean;
}): Settled {
  const rows = new Map(library.setlists.map((row) => [row.setlistId, row]));
  const writes: LinkWrite[] = [];
  const unlinked: string[] = [];
  const linked = new Set<string>();
  const known: Own = Object.assign(linkedFrom(library), ...mine.map(({ band }) => (band?.bandId === bandId ? band.own : null)));
  for (const entry of mine) {
    if (entry.band?.bandId !== bandId) continue;
    const { setlistId } = entry.band;
    const row = rows.get(setlistId);
    const next = linkAfter(entry.band, { kind: "library", holds: row !== undefined, asked: asked.has(setlistId) });
    if (!next) {
      writes.push({ id: entry.id, band: null, refs: refsOutOfBand(entry, ownSongs) });
      unlinked.push(entry.name);
    } else if (row && linked.has(setlistId)) writes.push({ id: entry.id, gone: true });
    else if (row) {
      linked.add(setlistId);
      writes.push({ id: entry.id, band: { ...next, own: { ...(next.own ? {} : ownByOrder(entry, row)), ...ownIn(row, known) } }, name: row.name, refs: rowRefs(bandId, row) });
    }
  }
  const taken = new Set<number>();
  for (const row of legacy ? library.setlists : []) {
    const write = linked.has(row.setlistId) ? null : legacyLink(bandId, row, library, mine);
    if (!write || taken.has(write.id)) continue;
    taken.add(write.id);
    writes.push(write);
  }
  return { writes, unlinked };
}

/** A linked entry as Mine shows it: the band's row from this phone's cache, else the last server answer it holds. */
export function shownInMine(setlist: Setlist, rows: readonly SharedSetlist[]): Setlist {
  const link = setlist.band;
  const row = link && rows.find((item) => item.bandId === link.bandId && item.setlist.setlistId === link.setlistId)?.setlist;
  return row && link.state === "linked" ? { ...setlist, name: row.name, songRefs: rowRefs(link.bandId, row) } : setlist;
}

/** The own song a linked entry's band song was shared from, shown while this phone does not hold the band's. */
export const ownSongBehind = (setlist: Setlist, songs: readonly Song[], ref: SongRef): Song | undefined => {
  const id = setlist.band?.own?.[ref.slice(ref.indexOf("/") + 1)];
  return id === undefined ? undefined : songs.find((song) => song.id === id);
};

// ---------------------------------------------------------------- The add

export type Blocked = "in-band" | "other-band" | "private-song" | "private-setlist" | "link";

/** Why a setlist can't go to a band, in the words shown after "Can't be added: ". */
export const BLOCKED_WORDS: Record<Blocked, string> = {
  "in-band": "it is already a band's setlist.",
  "other-band": "it has a song from another band. Remove that song to share it.",
  "private-song": "it has a song someone shared with you as Private.",
  "private-setlist": "someone shared it with you as Private.",
  link: "it is a friend's saved link.",
};

/** Why this own setlist can't go into `bandId`, or null when it can. Judged by refs, links and copy marks, never by content. */
export function shareBlock(setlist: Setlist, songs: readonly Song[], bandId: string): Blocked | null {
  if (setlist.band && (setlist.band.state === "linked" || setlist.band.bandId !== bandId)) return "in-band";
  if (isSavedLink(setlist)) return "link";
  if (setlist.copy?.canSendOn === false) return "private-setlist";
  const byId = new Map(songs.map((song) => [song.id, song]));
  for (const ref of setlist.songRefs) {
    const id = localSongId(ref);
    if (id === null) {
      if (!ref.startsWith(`${bandId}/`)) return "other-band";
    } else if (byId.get(id)?.copy?.canSendOn === false) return "private-song";
  }
  return null;
}

/** `no-signal`, `signed-out` and `switched` leave the add open for Try again. The rest are the server's or the phone's last word. */
export type AddFailure = "no-signal" | "signed-out" | "switched" | "not-creator" | "removed" | "refused" | "unsaved";
export type AddAnswer = { kind: "added"; row: BandSetlist; own: Record<string, number> } | { kind: "blocked"; reason: Blocked } | { kind: "failed"; why: AddFailure };

const OPEN: ReadonlySet<AddFailure> = new Set(["no-signal", "signed-out", "switched"]);

export const ADD_WORDS: Record<AddFailure, string> = {
  "no-signal": OFFLINE,
  "signed-out": "You're signed out. Sign in and try again.",
  switched: "You switched accounts. Nothing was added.",
  "not-creator": "Only a band's creator can add setlists to it.",
  removed: "That setlist was taken out of the band. It is yours alone again.",
  refused: "The band didn't take the setlist. Try again later.",
  unsaved: "This phone couldn't save the setlist. Free some space and try again.",
};

function failureOf(caught: unknown): AddFailure {
  if (!(caught instanceof ApiError)) return "no-signal";
  if (caught.status === 401) return "signed-out";
  if (caught.status === 0 || caught.status === 429 || caught.status >= 500) return "no-signal";
  if (caught.reason === "not-creator") return "not-creator";
  return caught.reason === "not-found" ? "removed" : "refused";
}

export type AddDeps = {
  call: <T>(path: string, body: object) => Promise<T>;
  /** False once another account took the phone: nothing more is sent. */
  stillMe: () => boolean;
};

/**
 * Puts an own setlist into a band: each own song, then the setlist, under ids made from `shareId`, so sending all of it
 * again changes nothing. A song's id names the own song and not its place, so a song deleted between two tries never
 * passes its id to the next one. The server folds a chart this account already has in the band into that row.
 */
export async function addSetlistToBand(
  { call, stillMe }: AddDeps,
  { bandId, shareId, choice, setlist, songs }: { bandId: string; shareId: string; choice: ShareChoice; setlist: Setlist; songs: readonly Song[] },
): Promise<AddAnswer> {
  const block = shareBlock(setlist, songs, bandId);
  if (block) return { kind: "blocked", reason: block };
  const byId = new Map(songs.map((song) => [song.id, song]));
  const own: Record<string, number> = {};
  const songIds = new Set<string>();
  try {
    // A band song the setlist names may have left the band, and the server refuses a setlist that lists it.
    const held = setlist.songRefs.some((ref) => localSongId(ref) === null) ? await call<WireBandLibrary>("/api/bands/library", { bandId }) : null;
    const inBand = new Set(held?.songs.map((song) => song.songId));
    for (const ref of new Set(setlist.songRefs)) {
      const id = localSongId(ref);
      if (id === null) {
        const named = ref.slice(ref.indexOf("/") + 1);
        const songId = held?.aliases?.[named] ?? named;
        if (inBand.has(songId)) songIds.add(songId);
        continue;
      }
      const song = byId.get(id);
      if (!song) continue;
      if (!stillMe()) return { kind: "failed", why: "switched" };
      const reply = await call<WireBandSong>("/api/bands/library/share-song", { bandId, song: sent(song), choice, copyId: song.copy?.id, shareId: `${shareId}.${id}` });
      songIds.add(reply.songId);
      own[reply.songId] = id;
    }
    if (!stillMe()) return { kind: "failed", why: "switched" };
    const row = await call<BandSetlist>("/api/bands/library/share-setlist", { bandId, name: setlist.name.trim(), songIds: [...songIds], tags: [], choice, shareId });
    return { kind: "added", row, own };
  } catch (caught) {
    return { kind: "failed", why: stillMe() ? failureOf(caught) : "switched" };
  }
}

// ---------------------------------------------------------------- On this phone

const ROW_ID = "setlist_";
type Band = { bandId: string; name: string };

/** Own setlist ids another account left on this phone, which are not this one's to show, link or add. */
export function leftSetlistIds(): ReadonlySet<number> {
  const prefix = `${SETLIST_ROW}.`;
  const left = leftByOthers(ownLibraryItems(readRaw(LIBRARY_KEY)), backupAccount());
  return new Set([...left.keys()].filter((key) => key.startsWith(prefix)).map((key) => Number(key.slice(prefix.length))));
}

/** This account's setlists on this phone: none while the phone backs up to another account. */
function mineOf(me: string): Setlist[] {
  if (backupAccount() !== me) return [];
  const left = leftSetlistIds();
  return loadLibrary().setlists.filter((setlist) => !left.has(setlist.id));
}

type Adds = { running: ReadonlySet<number>; landed: number };
let adds: Adds = { running: new Set(), landed: 0 };
const watchers = new Set<() => void>();
const onAdds = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
const publish = (next: Adds) => {
  adds = next;
  for (const watcher of watchers) watcher();
};
/** The adds on their way from this page, by own setlist id, and how many have landed. After a reload none is on its way. */
export const useAdds = () => useSyncExternalStore(onAdds, () => adds, () => adds);

const inFlight = new Map<number, Promise<AddAnswer>>();

/** Adds own setlist `id` to `band`, or tries an add again that got no answer. A second call while one runs gets that one's answer. */
export function addToBand(me: string, band: Band, id: number, choice: ShareChoice): Promise<AddAnswer> {
  const already = inFlight.get(id);
  if (already) return already;
  const run = runAdd(me, band, id, choice).finally(() => {
    inFlight.delete(id);
    publish({ ...adds, running: new Set(inFlight.keys()) });
  });
  inFlight.set(id, run);
  publish({ ...adds, running: new Set(inFlight.keys()) });
  return run;
}

async function runAdd(me: string, { bandId }: Band, id: number, choice: ShareChoice): Promise<AddAnswer> {
  if (backupAccount() !== me) return { kind: "failed", why: "switched" };
  const setlist = mineOf(me).find((item) => item.id === id);
  if (!setlist) return { kind: "failed", why: "refused" };
  const { songs } = loadLibrary();
  const block = shareBlock(setlist, songs, bandId);
  if (block) return { kind: "blocked", reason: block };
  const link: BandLink = setlist.band ?? { bandId, setlistId: `${ROW_ID}${newMsgId()}`, state: "adding" };
  if (!setlist.band && !saveBandLinks([{ id, band: link }])) return { kind: "failed", why: "unsaved" };
  // The link itself never stops its own add.
  const { band: _band, ...plain } = setlist;
  const shareId = link.setlistId.slice(ROW_ID.length);
  const answer = await addSetlistToBand({ call: read, stillMe: () => backupAccount() === me }, { bandId, shareId, choice, setlist: plain, songs });
  // The entry may have been deleted, or a library read may have linked it, while the add was on its way.
  const now = mineOf(me).find((item) => item.id === id)?.band;
  if (now?.setlistId !== link.setlistId) return answer;
  if (answer.kind === "added") {
    saveBandLinks([{ id, band: linkAfter(now, { kind: "added", own: answer.own }), name: answer.row.name, refs: rowRefs(bandId, answer.row) }]);
    publish({ ...adds, landed: adds.landed + 1 });
  } else if (answer.kind === "failed" && !OPEN.has(answer.why)) saveBandLinks([{ id, band: linkAfter(now, { kind: "refused" }) }]);
  return answer;
}

/** The band rows linked right now. Taken before a library read is sent and handed to `settleBand` with its answer. */
export const linkedRows = (me: string): ReadonlySet<string> => new Set(mineOf(me).flatMap(({ band }) => (band?.state === "linked" ? [band.setlistId] : [])));

/** The bands this account's setlists name, whether or not it is still in them. */
export const linkedBands = (me: string): string[] => [...new Set(mineOf(me).flatMap(({ band }) => (band ? [band.bandId] : [])))];

export const yoursAgain = (name: string, band: string) => `${name} is no longer in ${band}. It is yours alone again.`;

/** The highest rev each row was seen at, so an answer that arrives late never puts an older name back. */
const seenRev = new Map<string, number>();

/** Applies a band's library, as the server just gave it, to Mine. Returns the words for each setlist that left the band, or "". */
export function settleBand(me: string, band: Band, library: WireBandLibrary, asked: ReadonlySet<string>): string {
  if (library.setlists.some((row) => row.rev < (seenRev.get(row.setlistId) ?? 0))) return "";
  for (const row of library.setlists) seenRev.set(row.setlistId, row.rev);
  const ownSongs = new Set(loadLibrary().songs.map((song) => song.id));
  const { writes, unlinked } = settle({ bandId: band.bandId, library, mine: mineOf(me), ownSongs, asked, legacy: backupCaughtUp() });
  return saveBandLinks(writes) ? unlinked.map((name) => yoursAgain(name, band.name)).join(" ") : "";
}

/** Makes plain each entry `which` picks, once the server said its row is gone or the caller is out of the band. Returns their names. */
function unlink(me: string, which: (link: BandLink) => boolean): string[] {
  const ownSongs = new Set(loadLibrary().songs.map((song) => song.id));
  const out = mineOf(me).filter((entry) => entry.band && which(entry.band));
  return saveBandLinks(out.map((entry) => ({ id: entry.id, band: linkAfter(entry.band!, { kind: "left" }), refs: refsOutOfBand(entry, ownSongs) }))) ? out.map((entry) => entry.name) : [];
}

/** The server took this row out of the band at this phone's own asking, so nothing needs saying. */
export const unlinkRow = (me: string, setlistId: string) => void unlink(me, (link) => link.setlistId === setlistId);

/** The server says this account is not in the band. Returns the words, or "". */
export const unlinkBand = (me: string, band: Band): string =>
  unlink(me, (link) => link.bandId === band.bandId)
    .map((name) => yoursAgain(name, band.name))
    .join(" ");

/** The bands this account is in, for a screen that asks which one. Null until they load; `offline` once a read failed. */
export function useMyBands(owner: string | null): { bands: BandSummary[] | null; offline: boolean; again: () => void } {
  const [held, setHeld] = useState<{ owner: string; bands: BandSummary[] | null } | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    setHeld(null);
    read<{ bands: BandSummary[] }>("/api/bands").then(
      ({ bands }) => live && setHeld({ owner, bands }),
      () => live && setHeld({ owner, bands: null }),
    );
    return () => {
      live = false;
    };
  }, [owner, tries]);
  const mine = held !== null && held.owner === owner ? held : null;
  return { bands: mine?.bands ?? null, offline: mine !== null && mine.bands === null, again: useCallback(() => setTries((n) => n + 1), []) };
}
