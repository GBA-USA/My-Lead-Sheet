import { songFromSent, type SongContent, type WireSong } from "./band-library-model";
import type { GigPlan } from "./gig-plan-model";
import { packKey } from "./data-kinds";
import type { SongKeys } from "./gig-state";
import { claimPhone, dropGigPacks, getFromPhone, putOnPhone } from "./phone-db";
import type { ScrollVersion } from "./scroll-timing";
import { ApiError, api } from "./sign-in-methods";

export type { GigPlan, GigStatus } from "./gig-plan-model";

/** One song of the pack: the band's chart as frozen at plan time, with the band's timing for it when the band has one. */
export type GigPackSong = { songId: string; song: SongContent; bandTiming: ScrollVersion | null };
export type StoredGigPackSong = Omit<GigPackSong, "song"> & { song: WireSong };

/**
 * What a lineup phone downloads before the gig and keeps in IndexedDB (PLAN.md 7.3, 10). `secret` is in a lineup
 * player's pack only and proves the phone is on the lineup when it joins by QR; anyone else who may read the pack gets
 * null. `packRev` goes up when the plan changes, so a phone knows its pack is stale. `expiresAt` is set on a guest's pack.
 * `songIds` is the gig's order as the pack was made, songs no longer in the band included. A pack stored before it existed has none.
 * `keys` is each song's key in the gig's setlist, or in the live session. A pack stored before it existed has none.
 */
export type GigPack = {
  gig: GigPlan;
  songIds?: string[];
  keys?: SongKeys;
  songs: GigPackSong[];
  scrollWithLeader: boolean;
  secret: string | null;
  packRev: number;
  expiresAt: number | null;
};
export type StoredGigPack = Omit<GigPack, "songs"> & { songs: StoredGigPackSong[] };

const packFromStored = (pack: StoredGigPack): GigPack => ({
  ...pack,
  songs: pack.songs.map((item) => ({ ...item, song: songFromSent(item.song) })),
});

/** Whether the guest pass a pack came with has ended. A lineup player's pack has no end. */
export const packEnded = (pack: Pick<GigPack, "expiresAt">, now = Date.now()) => pack.expiresAt !== null && pack.expiresAt <= now;

/** setTimeout fires at once when asked to wait longer than this, about 24.8 days. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** Runs `then` the moment a guest pass ends, by the end its pack or its gig view carries, and returns what cancels it. A lineup player's pack never ends. */
export function atPassEnd(held: { expiresAt: number | null } | null | undefined, then: () => void): () => void {
  const ends = held?.expiresAt;
  if (ends == null) return () => {};
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    const left = ends - Date.now();
    timer = left > LONGEST_TIMER_MS ? setTimeout(wait, LONGEST_TIMER_MS) : setTimeout(then, left);
  };
  wait();
  return () => clearTimeout(timer);
}

/** The server's words for a guest pass that no longer opens its gig. Its pack leaves the phone as soon as the phone hears one. */
const PASS_GONE: readonly string[] = ["pass-revoked", "pass-ended"];

/** Whether `error` is the server calling the gig's guest pass revoked or ended. If so the gig's pack is off this phone before this answers, whichever screen heard it. */
export async function passGone(gigId: string, error: unknown): Promise<boolean> {
  if (!(error instanceof ApiError) || !PASS_GONE.includes(error.reason)) return false;
  await dropGigPacks((held) => held.gig.gigId === gigId);
  return true;
}

/** How long a guest's phone waits for the server's word on the pass. A weak venue signal can leave a request hanging. */
const ASK_PASS_MS = 4000;

/**
 * Deletes every pack whose guest pass has ended. The end is in the pack, so this needs no signal. At open,
 * `sweepGuestPacks` does this before the first render, so an ended pass's charts never show, not even for one frame (PLAN.md 7.14).
 */
export const dropEndedPacks = (now = Date.now()) => dropGigPacks((pack) => packEnded(pack, now));

/**
 * The pack stored on this phone for `bandId`'s gig `gigId`, else undefined. Two bands can hold gigs under one gig id, so
 * a pack is kept under `packKey`, band id plus gig id. A pack an older build kept under the gig id alone is read once,
 * when it is `bandId`'s, and written under the new key; that old row is not deleted. A row of another band, or one that
 * names no band, is no pack here.
 */
async function bandPack(bandId: string, gigId: string): Promise<StoredGigPack | undefined> {
  const stored = await getFromPhone("gigPacks", packKey(bandId, gigId));
  if (stored) return stored.gig?.bandId === bandId ? stored : undefined;
  const old = await getFromPhone("gigPacks", gigId);
  if (old?.gig?.bandId !== bandId) return undefined;
  await putOnPhone("gigPacks", packKey(bandId, gigId), old);
  return old;
}

/**
 * The pack this phone may show for the gig, or null. A lineup player's pack shows at once, with or without a signal. A
 * guest's pack shows once the server says the pass still opens the gig, so a revoked pass's charts don't flash up. With
 * no signal, or no answer within ASK_PASS_MS, the pack's own end decides. A pass the server calls revoked or ended
 * takes its pack off the phone even when the answer comes late, and the screens showing it read again.
 */
export async function packToShow(bandId: string, gigId: string): Promise<GigPack | null> {
  const stored = await bandPack(bandId, gigId);
  if (!stored) return null;
  if (packEnded(stored)) return dropEndedPacks().then(() => null);
  const pack = packFromStored(stored);
  if (pack.expiresAt === null) return pack;
  const verdict = api("/api/bands/gig/open", { bandId: pack.gig.bandId, gigId }).then(
    () => pack,
    async (error) => {
      if (!(error instanceof ApiError)) throw error;
      if (await passGone(gigId, error)) return null;
      return error.reason === "offline" || error.status >= 500 ? pack : null;
    },
  );
  return Promise.race([verdict, new Promise<GigPack>((resolve) => setTimeout(resolve, ASK_PASS_MS, pack))]);
}

/**
 * The one rule for which pack this phone keeps when a new one arrives. An older rev never replaces a newer one. Until the
 * gig ends, a chart the held pack has for a song still in the gig's order stays even when the new pack lacks it, so a
 * song its sharer took out of the band still plays tonight. Once the new pack says the gig ended, only its charts stay.
 * `order` is the gig's song order. With none, the held order stands only when the pack rev did not move, since any
 * change to the order raises it. Pure: it reads its arguments and changes none of them.
 */
export function packToKeep(held: StoredGigPack | undefined, fresh: StoredGigPack, order: readonly string[] | null): StoredGigPack {
  if (!held || held.gig.gigId !== fresh.gig.gigId) return fresh;
  if (held.packRev > fresh.packRev) return held;
  if (fresh.gig.status === "ended") return fresh;
  const playing = order ?? (held.packRev === fresh.packRev ? held.songs.map((item) => item.songId) : []);
  const fromFresh = new Map(fresh.songs.map((item) => [item.songId, item]));
  const fromHeld = new Map(held.songs.map((item) => [item.songId, item]));
  if (![...new Set(playing)].some((songId) => !fromFresh.has(songId) && fromHeld.has(songId))) return fresh;
  const songs = [...new Set(playing)].flatMap((songId) => fromFresh.get(songId) ?? fromHeld.get(songId) ?? []);
  const placed = new Set(songs.map((item) => item.songId));
  return { ...fresh, songs: [...songs, ...fresh.songs.filter((item) => !placed.has(item.songId))] };
}

/**
 * Downloads the pack and keeps on this phone what `packToKeep` says, under `packKey`, by the gig's order the pack
 * carries. A held pack of another band under the same id counts as none, so the fresh pack replaces it whole.
 */
export async function downloadPack(userId: string, bandId: string, gigId: string): Promise<GigPack> {
  const fresh = await api<StoredGigPack>("/api/bands/gig/pack", { bandId, gigId });
  await claimPhone(userId);
  const held = await bandPack(bandId, gigId);
  const kept = packToKeep(held, fresh, fresh.songIds ?? null);
  if (kept !== held) await putOnPhone("gigPacks", packKey(bandId, gigId), kept);
  return packFromStored(kept);
}

/** The packs on this phone for these gigs of `bandId` that `userId` downloaded. A phone that can't open its database has none. */
export async function packsOnPhone(userId: string, bandId: string, gigIds: string[]): Promise<Record<string, GigPack>> {
  const claimed = await claimPhone(userId).then(
    () => true,
    () => false,
  );
  if (!claimed) return {};
  const found = await Promise.all(gigIds.map((gigId) => bandPack(bandId, gigId).catch(() => undefined)));
  return Object.fromEntries(found.flatMap((pack) => (pack && !packEnded(pack) ? [[pack.gig.gigId, packFromStored(pack)]] : [])));
}

/**
 * For each of these ended gigs whose pack on this phone still says the gig is on, takes the ended pack, so a chart kept
 * only for that night leaves the phone. A pack the server now refuses this player leaves too. With no signal it waits for the next look.
 */
export async function settleEndedPacks(userId: string, bandId: string, gigIds: string[]): Promise<void> {
  const held = Object.values(await packsOnPhone(userId, bandId, gigIds)).filter((pack) => pack.gig.status !== "ended");
  await Promise.all(
    held.map(({ gig }) =>
      downloadPack(userId, bandId, gig.gigId).catch(async (error) => {
        if (!(error instanceof ApiError) || error.reason === "offline" || error.status >= 500 || error.status === 401) return;
        await dropGigPacks((stored) => stored.gig.gigId === gig.gigId);
      }),
    ),
  );
}
