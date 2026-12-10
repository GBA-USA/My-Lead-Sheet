import { useEffect, useRef, useSyncExternalStore } from "react";
import { content } from "./band-library";
import { songFromSent, type WireBandLibrary, type WireBandSong } from "./band-library-model";
import type { BandSummary } from "./bands-model";
import { chartStamp } from "./chart-key";
import { newMsgId } from "./chat-model";
import { chordProToSong, normalizeChordPro, songToChordPro } from "./chordpro";
import type { ShareChoice } from "./share-rule";
import { api, ApiError } from "./sign-in-methods";
import { backupAccount, isSavedLink, LIBRARY_KEY, leftByOthers, loadLibrary, ownLibraryItems, readRaw, SETLIST_ROW, SONG_ROW } from "./storage";
import type { Library, Setlist, Song } from "./types";

/**
 * A setlist the owner shares with a band from the builder follows the owner's later edits (share-follow). The band
 * keeps one row per own setlist and own song, marked with the owner's `localId`; nothing new is stored on the phone or
 * the server. `planShare` is pure: it compares the owner's library with one band's library and lists the writes that
 * make the band match. `follow` reads every band fresh, plans and sends, at most three rounds; it never re-sends a
 * write blindly, so a lost reply is answered by the next read. A band row whose own setlist or song is gone is
 * unshared. Only the owner's own rows are touched, and a row another account on this phone left is never touched.
 */

export type Want = { setlistId: number; bandId: string; choice: ShareChoice };
/** A band song by id, or an own song this round shares first. */
export type SongPick = { songId: string } | { localId: number };
export type Step =
  | { kind: "edit-song"; songId: string; base: number; localId: number }
  | { kind: "share-song"; localId: number; choice: ShareChoice }
  | { kind: "share-setlist"; localId: number; choice: ShareChoice; name: string; songs: SongPick[] }
  | { kind: "edit-setlist"; setlistId: string; base: number; localId: number; name: string; songs: SongPick[]; tags: string[] }
  | { kind: "unshare-setlist"; setlistId: string }
  | { kind: "unshare-song"; songId: string };
export type Blocked = "other-band" | "private-song" | "private-setlist" | "link";
export type Foreign = { songs: readonly number[]; setlists: readonly number[] };
export type PlanInput = { me: string; bandId: string; own: Library; foreign?: Foreign; library: WireBandLibrary; want?: Want };
export type Plan = { steps: Step[]; blocked: Record<number, Blocked> };

/** Why a setlist can't go to a band, in the words the builder shows after "It can't be shared: ". */
export const BLOCKED_WORDS: Record<Blocked, string> = {
  "other-band": "it has a song from another band. Remove that song to share it.",
  "private-song": "it has a song someone shared with you as Private.",
  "private-setlist": "someone shared it with you as Private.",
  link: "it is a friend's saved link.",
};

const NO_FOREIGN: Foreign = { songs: [], setlists: [] };
const LOCAL = "local/";

/** The text the band stores for a chart: the Worker's own normalize, parse and write, so equal charts compare equal. */
const canonText = (text: string) => songToChordPro(chordProToSong(normalizeChordPro(text)));
type Chart = { text: string; stamp: string; title: string };
function chartOf(text: string): Chart {
  const canon = canonText(text);
  const parsed = chordProToSong(canon);
  return { text: canon, stamp: chartStamp(parsed), title: parsed.title };
}
const ownChart = (song: Song) => chartOf(songToChordPro(content(song)));
const rowChart = (row: WireBandSong) => chartOf(songToChordPro(songFromSent(row.song)));

const localIdOf = (ref: string): number | null => {
  if (!ref.startsWith(LOCAL)) return null;
  const id = Number(ref.slice(LOCAL.length));
  return Number.isSafeInteger(id) ? id : null;
};

/** Why this own setlist can't follow into `bandId`, or null when it can. Judged by refs and copy marks, never by content. */
export function shareBlock(setlist: Setlist, songs: readonly Song[], bandId: string): Blocked | null {
  if (isSavedLink(setlist)) return "link";
  if (setlist.copy?.canSendOn === false) return "private-setlist";
  const byId = new Map(songs.map((song) => [song.id, song]));
  for (const ref of setlist.songRefs) {
    const id = localIdOf(ref);
    if (id === null) {
      if (ref.slice(0, ref.indexOf("/")) !== bandId) return "other-band";
    } else if (byId.get(id)?.copy?.canSendOn === false) return "private-song";
  }
  return null;
}

/** The writes that make one band's rows match the owner's library. The same input twice gives the same plan, and none once they match. */
export function planShare({ me, bandId, own, foreign = NO_FOREIGN, library, want }: PlanInput): Plan {
  const steps: { edits: Step[]; shares: Step[]; setlists: Step[]; unshareSetlists: Step[]; unshareSongs: Step[] } = {
    edits: [],
    shares: [],
    setlists: [],
    unshareSetlists: [],
    unshareSongs: [],
  };
  const blocked: Record<number, Blocked> = {};
  const aliases = library.aliases ?? {};
  const survivor = (id: string) => aliases[id] ?? id;
  const shown = new Set(library.songs.map((row) => row.songId));
  const ownSongs = new Map(own.songs.map((song) => [song.id, song]));
  const ownSetlists = new Map(own.setlists.map((setlist) => [setlist.id, setlist]));

  // Each of the owner's band songs: the chart it will hold once the plan ran, or unshared when its own song is gone.
  const after = new Map<string, Chart>();
  const rowOf = new Map<number, string>();
  for (const row of library.songs) {
    if (row.sharedBy !== me) continue;
    const id = row.localId;
    const song = id === null ? undefined : ownSongs.get(id);
    if (song && id !== null) {
      if (!rowOf.has(id)) rowOf.set(id, row.songId);
      const chart = ownChart(song);
      const current = rowChart(row);
      const follows = song.copy?.canSendOn !== false;
      if (follows && chart.text !== current.text) steps.edits.push({ kind: "edit-song", songId: row.songId, base: row.rev, localId: id });
      after.set(row.songId, follows ? chart : current);
    } else if (id !== null && !foreign.songs.includes(id)) steps.unshareSongs.push({ kind: "unshare-song", songId: row.songId });
    else after.set(row.songId, rowChart(row));
  }

  /** An own song's band song: its own row, else the owner's row the server would fold a share of it into (CLAUDE.md rule 1, PR #173). */
  const sharing = new Map<number, ShareChoice>();
  const pickOf = (song: Song, choice: ShareChoice): SongPick => {
    const row = rowOf.get(song.id);
    if (row) return { songId: survivor(row) };
    const chart = ownChart(song);
    if (chart.stamp !== "[]")
      for (const [songId, held] of after) if (held.stamp === chart.stamp && held.title === chart.title) return { songId: survivor(songId) };
    if (!sharing.has(song.id)) {
      sharing.set(song.id, choice);
      steps.shares.push({ kind: "share-song", localId: song.id, choice });
    }
    return { localId: song.id };
  };

  const picksFor = (setlist: Setlist, choice: ShareChoice): SongPick[] => {
    const picks: SongPick[] = [];
    const seen = new Set<string>();
    for (const ref of setlist.songRefs) {
      const id = localIdOf(ref);
      let pick: SongPick | null = null;
      if (id !== null) {
        const song = ownSongs.get(id);
        if (song) pick = pickOf(song, choice);
      } else {
        const songId = survivor(ref.slice(ref.indexOf("/") + 1));
        if (shown.has(songId)) pick = { songId };
      }
      if (!pick) continue;
      const key = "songId" in pick ? pick.songId : `local:${pick.localId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      picks.push(pick);
    }
    return picks;
  };

  const followed = new Set<number>();
  for (const row of library.setlists) {
    if (row.sharedBy !== me || row.localId === null) continue;
    const setlist = ownSetlists.get(row.localId);
    if (!setlist) {
      if (!foreign.setlists.includes(row.localId)) steps.unshareSetlists.push({ kind: "unshare-setlist", setlistId: row.setlistId });
      continue;
    }
    followed.add(setlist.id);
    const block = shareBlock(setlist, own.songs, bandId);
    if (block) {
      blocked[setlist.id] = block;
      continue;
    }
    const picks = picksFor(setlist, row.sharedAs);
    const name = setlist.name.trim();
    const same =
      name === row.name && picks.length === row.songIds.length && picks.every((pick, at) => "songId" in pick && pick.songId === row.songIds[at]);
    if (!same)
      steps.setlists.push({ kind: "edit-setlist", setlistId: row.setlistId, base: row.rev, localId: setlist.id, name, songs: picks, tags: row.tags });
  }

  const wanted = want && want.bandId === bandId ? ownSetlists.get(want.setlistId) : undefined;
  if (want && wanted && !followed.has(wanted.id)) {
    const block = shareBlock(wanted, own.songs, bandId);
    if (block) blocked[wanted.id] = block;
    else
      steps.setlists.push({
        kind: "share-setlist",
        localId: wanted.id,
        choice: want.choice,
        name: wanted.name.trim(),
        songs: picksFor(wanted, want.choice),
      });
  }

  // Edits go first, so a share the server folds into an existing row finds that row's new chart. Unshares go last,
  // after every kept setlist names what it still needs.
  return { steps: [...steps.edits, ...steps.shares, ...steps.setlists, ...steps.unshareSetlists, ...steps.unshareSongs], blocked };
}

export type Outcome = "done" | "offline" | "signed-out" | "switched" | "refused" | "unsettled";
export type BandShare = { bandId: string; name: string; sharedAs: ShareChoice };
export type BandBlock = { bandId: string; name: string; reason: Blocked };
export type FollowResult = {
  outcome: Outcome;
  bands: BandSummary[] | null;
  shared: Record<number, BandShare[]>;
  blocked: Record<number, BandBlock[]>;
  /** Writes sent this run. */
  sent: number;
  /** The machine word of the last write the server refused, other than `changed`. */
  refusal?: string;
};
export type FollowDeps = {
  api: <T>(path: string, body?: object) => Promise<T>;
  /** The account this phone backs up to now. A switch mid-run stops the run before its next write. */
  account: () => string | null;
  own: () => { own: Library; foreign: Foreign };
  wait?: (ms: number) => Promise<void>;
  newId?: () => string;
  /** How long one queued run, backup included, may take before it ends as offline. */
  runLimitMs?: number;
};

const ROUNDS = 3;
const BACKOFF_MS = [0, 400, 1200];
const statusOf = (error: unknown) => (error instanceof ApiError ? error.status : 0);
const reasonOf = (error: unknown) => (error instanceof ApiError ? error.reason : "failed");
class Stop extends Error {
  constructor(readonly outcome: Outcome) {
    super(outcome);
  }
}

/** Sends one band's plan in order. Returns the writes sent; throws Stop for offline, signed out or a switched account, and `changed` for a stale base. */
async function send(deps: FollowDeps, owner: string, bandId: string, own: Library, plan: Plan, refused: (reason: string) => void): Promise<number> {
  const songs = new Map(own.songs.map((song) => [song.id, song]));
  const shared = new Map<number, string>();
  let sent = 0;
  const write = async <T>(path: string, body: object): Promise<T | null> => {
    if (deps.account() !== owner) throw new Stop("switched");
    try {
      const call = deps.api<T>(path, body);
      const wire = { owner, call };
      const off = () => void onWire.delete(wire);
      onWire.add(wire);
      call.then(off, off);
      const reply = await call;
      sent += 1;
      return reply;
    } catch (error) {
      const status = statusOf(error);
      if (status === 0) throw new Stop("offline");
      if (status === 401) throw new Stop("signed-out");
      if (status === 409) throw error;
      refused(reasonOf(error));
      return null;
    }
  };
  const ids = (picks: SongPick[]): string[] | null => {
    const out: string[] = [];
    for (const pick of picks) {
      const id = "songId" in pick ? pick.songId : shared.get(pick.localId);
      if (id === undefined) return null;
      if (!out.includes(id)) out.push(id);
    }
    return out;
  };
  for (const step of plan.steps) {
    if (step.kind === "edit-song") {
      const song = songs.get(step.localId)!;
      await write("/api/bands/library/edit-song", {
        bandId,
        songId: step.songId,
        base: step.base,
        song: { chordpro: songToChordPro(content(song)) },
      });
    } else if (step.kind === "share-song") {
      const song = songs.get(step.localId)!;
      const body = {
        bandId,
        song: { chordpro: songToChordPro(content(song)) },
        choice: step.choice,
        localId: song.id,
        copyId: song.copy?.id,
        shareId: (deps.newId ?? newMsgId)(),
      };
      const reply = await write<WireBandSong>("/api/bands/library/share-song", body);
      if (reply) shared.set(song.id, reply.songId);
    } else if (step.kind === "share-setlist" || step.kind === "edit-setlist") {
      const songIds = ids(step.songs);
      if (!songIds) continue;
      if (step.kind === "share-setlist")
        await write("/api/bands/library/share-setlist", { bandId, name: step.name, songIds, tags: [], choice: step.choice, localId: step.localId });
      else
        await write("/api/bands/library/edit-setlist", {
          bandId,
          setlistId: step.setlistId,
          base: step.base,
          name: step.name,
          songIds,
          tags: step.tags,
        });
    } else if (step.kind === "unshare-setlist") await write("/api/bands/library/unshare-setlist", { bandId, setlistId: step.setlistId });
    else await write("/api/bands/library/unshare-song", { bandId, songId: step.songId });
  }
  return sent;
}

/** What each own setlist is shared as, band by band, from a band library as read. */
function noteShares(result: FollowResult, band: BandSummary, owner: string, own: Library, library: WireBandLibrary, plan: Plan) {
  const ids = new Set(own.setlists.map((setlist) => setlist.id));
  for (const row of library.setlists) {
    if (row.sharedBy !== owner || row.localId === null || !ids.has(row.localId)) continue;
    const list = (result.shared[row.localId] ??= []);
    if (!list.some((item) => item.bandId === band.bandId)) list.push({ bandId: band.bandId, name: band.name, sharedAs: row.sharedAs });
  }
  for (const [id, reason] of Object.entries(plan.blocked)) (result.blocked[Number(id)] ??= []).push({ bandId: band.bandId, name: band.name, reason });
}

/**
 * Makes every band the owner is in follow the owner's library. Each round reads the bands and their libraries fresh,
 * plans and sends; a round that sent nothing ends the run. A stale base (`changed`) or a lost reply waits and reads
 * again. Never throws.
 */
export async function follow(deps: FollowDeps, owner: string, want?: Want): Promise<FollowResult> {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  let result: FollowResult = { outcome: "unsettled", bands: null, shared: {}, blocked: {}, sent: 0 };
  let sent = 0;
  let refusal: string | undefined;
  for (let round = 0; round < ROUNDS; round += 1) {
    if (BACKOFF_MS[round] > 0) await wait(BACKOFF_MS[round]);
    if (deps.account() !== owner) return { ...result, outcome: "switched", sent };
    const next: FollowResult = { outcome: "done", bands: null, shared: {}, blocked: {}, sent: 0 };
    let again = false;
    try {
      const bands = (await deps.api<{ bands: BandSummary[] }>("/api/bands")).bands;
      next.bands = bands;
      for (const band of bands) {
        const library = await deps.api<WireBandLibrary>("/api/bands/library", { bandId: band.bandId });
        const { own, foreign } = deps.own();
        const plan = planShare({ me: owner, bandId: band.bandId, own, foreign, library, want });
        noteShares(next, band, owner, own, library, plan);
        if (plan.steps.length === 0) continue;
        try {
          const wrote = await send(deps, owner, band.bandId, own, plan, (reason) => (refusal = reason));
          sent += wrote;
          if (wrote > 0) again = true;
        } catch (error) {
          if (error instanceof Stop || statusOf(error) !== 409) throw error;
          again = true;
        }
      }
    } catch (error) {
      const outcome = error instanceof Stop ? error.outcome : statusOf(error) === 401 ? "signed-out" : statusOf(error) === 0 ? "offline" : "refused";
      if (outcome !== "offline" || round === ROUNDS - 1)
        return {
          ...result,
          ...(next.bands ? { bands: next.bands } : {}),
          outcome,
          sent,
          refusal: refusal ?? (outcome === "refused" ? reasonOf(error) : undefined),
        };
      continue;
    }
    result = next;
    if (!again) return { ...result, outcome: refusal ? "refused" : "done", sent, refusal };
  }
  return { ...result, outcome: refusal ? "refused" : "unsettled", sent, refusal };
}

// ---------------------------------------------------------------- One state for every screen

export type ShareView = {
  owner: string | null;
  bands: BandSummary[] | null;
  shared: Record<number, BandShare[]>;
  blocked: Record<number, BandBlock[]>;
  outcome: Outcome | null;
  busy: boolean;
};
const EMPTY: ShareView = { owner: null, bands: null, shared: {}, blocked: {}, outcome: null, busy: false };
let view: ShareView = EMPTY;
const listeners = new Set<() => void>();
const publish = (next: ShareView) => {
  view = next;
  for (const listener of listeners) listener();
};
export const shareView = () => view;
export const onShareView = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
/** The builder and anything else that shows what is shared read this one store, so a run re-renders every screen at once. */
export const useShareView = () => useSyncExternalStore(onShareView, shareView, shareView);

function foreignNow(): Foreign {
  const others = leftByOthers(ownLibraryItems(readRaw(LIBRARY_KEY)), backupAccount());
  const idsOf = (row: string) => [...others.keys()].filter((key) => key.startsWith(`${row}.`)).map((key) => Number(key.slice(row.length + 1)));
  return { songs: idsOf(SONG_ROW), setlists: idsOf(SETLIST_ROW) };
}

const phoneDeps: FollowDeps = { api, account: backupAccount, own: () => ({ own: loadLibrary(), foreign: foreignNow() }) };
let resyncNow: () => Promise<{ ok: boolean; problem?: string } | void> = async () => undefined;
let tail: Promise<unknown> = Promise.resolve();
/** Band writes sent and not yet answered, kept apart from the run that sent them, which may already have timed out. */
const onWire = new Set<{ owner: string; call: Promise<unknown> }>();
let waiting: Promise<FollowResult> | null = null;

const RUN_LIMIT_MS = 20_000;

/**
 * One queued run: the backup, then the follow. `api()` has no timeout, so a run past its limit ends as offline and
 * frees the queue; its follow then sees no account and sends nothing more, even if the stalled reply comes later.
 * The stalled write itself may still land, so the next run's first read waits for every band write still on its way
 * (`onWire`) and never sends the same share over it. That wait sits inside the limit, so the screen is still freed.
 */
async function runFor(owner: string, want: Want | undefined, deps: FollowDeps): Promise<FollowResult> {
  if (view.owner !== owner) publish({ ...EMPTY, owner });
  publish({ ...view, busy: true });
  const failed = (outcome: Outcome): FollowResult => ({ outcome, bands: view.bands, shared: view.shared, blocked: view.blocked, sent: 0 });
  let live = true;
  const run = async () => {
    // The backup runs first, so a second phone plans with the library the account has now, never an old one.
    const synced = await resyncNow();
    if (synced && !synced.ok) return failed(synced.problem === "offline" ? "offline" : "refused");
    await Promise.allSettled([...onWire].filter((wire) => wire.owner === owner).map((wire) => wire.call));
    return follow({ ...deps, account: () => (live ? deps.account() : null) }, owner, want);
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<FollowResult>((done) => (timer = setTimeout(() => done(failed("offline")), deps.runLimitMs ?? RUN_LIMIT_MS)));
  const result = await Promise.race([run().catch(() => failed("offline")), limit]);
  live = false;
  clearTimeout(timer);
  if (deps.account() !== owner) return { ...result, outcome: "switched" };
  const settled = result.outcome === "done" || result.outcome === "refused" || result.outcome === "unsettled";
  publish({
    owner,
    bands: result.bands ?? view.bands,
    shared: settled ? result.shared : view.shared,
    blocked: settled ? result.blocked : view.blocked,
    outcome: result.outcome,
    busy: false,
  });
  return result;
}

/** One run at a time. A plain follow asked for while one waits to start rides on that one; a share always gets its own. */
export function requestFollow(owner: string, want?: Want, deps: FollowDeps = phoneDeps): Promise<FollowResult> {
  if (!want && waiting) return waiting;
  const next = tail.then(() => {
    if (!want) waiting = null;
    return runFor(owner, want, deps);
  });
  if (!want) waiting = next;
  tail = next.catch(() => undefined);
  return next;
}

/** Loads the owner's bands for the builder's band list when no run has yet. */
export function loadBands(owner: string) {
  if (view.owner === owner && view.bands) return;
  api<{ bands: BandSummary[] }>("/api/bands").then(
    (reply) => backupAccount() === owner && publish({ ...(view.owner === owner ? view : { ...EMPTY, owner }), bands: reply.bands }),
    () => backupAccount() === owner && publish({ ...(view.owner === owner ? view : { ...EMPTY, owner }), outcome: "offline" }),
  );
}

const FOLLOW_AFTER_SAVE_MS = 800;

/**
 * Runs the follow after a save to the library, when Setlists opens and when the phone comes back online. `resync` is
 * the app's backup; a run starts only after it succeeds, so a phone never plans with a library it has not pulled yet.
 */
export function useShareFollow(
  owner: string | null,
  stored: Library,
  setlistsOpen: boolean,
  resync: () => Promise<{ ok: boolean; problem?: string } | void>,
) {
  useEffect(() => {
    resyncNow = resync;
  }, [resync]);
  useEffect(() => {
    if (view.owner !== owner) publish({ ...EMPTY, owner });
  }, [owner]);
  // `stored` changes with any stored key, the backup's own stamps too; a follow waits only on the library's own text.
  const seen = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const next = owner ? `${owner}\n${readRaw(LIBRARY_KEY) ?? ""}` : null;
    if (next === seen.current) return;
    seen.current = next;
    clearTimeout(timer.current);
    if (owner) timer.current = setTimeout(() => void requestFollow(owner), FOLLOW_AFTER_SAVE_MS);
  }, [owner, stored]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      seen.current = null;
    },
    [],
  );
  useEffect(() => {
    if (owner && setlistsOpen) void requestFollow(owner);
  }, [owner, setlistsOpen]);
  useEffect(() => {
    if (!owner) return;
    const online = () => void requestFollow(owner);
    addEventListener("online", online);
    return () => removeEventListener("online", online);
  }, [owner]);
}
