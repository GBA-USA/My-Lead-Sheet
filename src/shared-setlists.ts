import { useEffect, useState, useSyncExternalStore } from "react";
import type { WireBandLibrary } from "./band-library-model";
import type { BandSummary } from "./bands-model";
import { unreachable } from "./bands-sheet";
import { heldFor, holdBandSongs, holdSharedSetlists, keepBandsOnPhone, onPhoneChange, phoneGeneration, sharedSetlistsOnPhone, type SharedSetlist } from "./phone-db";
import { api } from "./sign-in-methods";
import type { Setlist } from "./types";

/** A band setlist's row key in Shared with me, as the phone stores it. */
export const sharedKey = (row: SharedSetlist) => `${row.bandId}/${row.setlist.setlistId}`;

/** Who sent a kept friend setlist (`copy.from`), or "" for one of this phone's own. */
export const fromName = (setlist: Setlist) => setlist.copy?.from?.name ?? "";
export const friendKey = (setlist: Setlist) => `friend/${setlist.id}`;

/**
 * The friend setlists this phone kept, by friend, then by name. Each stays in Mine, which edits it, and Shared with me
 * lists it read-only, "From Dana".
 */
export const friendSetlists = (setlists: Setlist[]) =>
  setlists.filter((setlist) => fromName(setlist) !== "").sort((a, b) => fromName(a).localeCompare(fromName(b)) || a.name.localeCompare(b.name) || a.id - b.id);

/** Who shared a band setlist, as its row says it: "Shared by you · The Band" or "Shared by Sam · The Band". */
export const sharedByLine = (row: SharedSetlist, userId: string) => `Shared by ${row.setlist.sharedBy === userId ? "you" : row.setlist.sharedByName} · ${row.bandName}`;

/** By band, then by setlist name, so a band's setlists sit together. */
export const sharedOrder = (a: SharedSetlist, b: SharedSetlist) => a.bandName.localeCompare(b.bandName) || a.setlist.name.localeCompare(b.setlist.name) || a.setlist.setlistId.localeCompare(b.setlist.setlistId);

/**
 * Saves on this phone each band setlist and band song this account can see now, so Shared with me and band Live work
 * with no signal, and drops every band the server no longer lists. Only reads the server. `alive` stops the writes once
 * the screen that asked is gone, so a sync begun for one account never writes after another signs in.
 */
export async function saveSharedSetlists(userId: string, alive: () => boolean): Promise<void> {
  const { bands } = await api<{ bands: BandSummary[] }>("/api/bands");
  if (!alive()) return;
  if (heldFor(userId)) await keepBandsOnPhone(bands.map((band) => band.bandId));
  const libraries = await Promise.all(bands.map((band) => api<WireBandLibrary>("/api/bands/library", { bandId: band.bandId }).then((library) => ({ band, library }))));
  for (const { band, library } of libraries) {
    if (!alive()) return;
    await holdBandSongs(userId, band.bandId, band.name, library.songs, library.aliases ?? {});
    if (!alive()) return;
    await holdSharedSetlists(userId, band.bandId, band.name, library.setlists);
  }
}

export type SharedState = { ready: boolean; rows: SharedSetlist[]; offline: boolean };

/**
 * The band setlists Shared with me shows for `userId`. The phone is the one owner of the rows: this reads them each
 * time the phone's band data changes (a sync, a band left, a sign-out), and a sync with the server writes them there.
 * With no signal the saved rows stay and `offline` says so.
 */
export function useSharedSetlists(userId: string | null): SharedState {
  const generation = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const [read, setRead] = useState<{ userId: string; rows: SharedSetlist[] } | null>(null);
  const [offline, setOffline] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return setRead(null);
    let live = true;
    sharedSetlistsOnPhone(userId).then(
      (rows) => live && setRead({ userId, rows: [...rows].sort(sharedOrder) }),
      () => live && setRead({ userId, rows: [] }),
    );
    return () => {
      live = false;
    };
  }, [userId, generation]);

  // On open, and again when the signal comes back. A sync replaces each band's rows, so a second one adds no duplicate.
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const sync = () => {
      setOffline(null);
      saveSharedSetlists(userId, () => live).catch((error: unknown) => live && unreachable(error) && setOffline(userId));
    };
    sync();
    window.addEventListener("online", sync);
    return () => {
      live = false;
      window.removeEventListener("online", sync);
    };
  }, [userId]);

  const mine = userId !== null && read?.userId === userId;
  return { ready: mine, rows: mine ? read.rows : [], offline: userId !== null && offline === userId };
}
