import { useEffect, useState, useSyncExternalStore } from "react";
import { songFromSent } from "./band-library-model";
import { bandSong } from "./band-setlist-view";
import { allOnPhone, heldFor, onPhoneChange, phoneGeneration } from "./phone-db";
import { bandSongHref, type Route } from "./route";
import { songByRef } from "./storage";
import type { Song, SongRef } from "./types";

const NONE: Song[] = [];

/** The last read, shared by every screen that asks, so Live opened from Setlists has the songs on its first paint. */
let last: { key: string; songs: Song[] } | null = null;

/**
 * The band songs this phone holds for `userId`, as songs an own setlist can name by ref (`<bandId>/<songId>`), read the
 * way band setlists and search read them (phone-db `bandSongs`). Nothing here asks the server or writes. Signed out, or
 * when the phone's band data is another account's, there are none, so another account's never shows. Each change to
 * the phone's band data (a sync, a band left, a sign-out) reads it again, so an open list drops a cleared song at once.
 */
export function useHeldBandSongs(userId: string | null): Song[] {
  const generation = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const key = userId && heldFor(userId) ? `${userId}/${generation}` : null;
  const [read, setRead] = useState(() => (last?.key === key ? last : null));

  useEffect(() => {
    if (!key) return;
    if (last?.key === key) return setRead(last);
    let live = true;
    allOnPhone("bandSongs").then(
      (rows) => {
        last = { key, songs: rows.map((row) => bandSong(row.bandId, row.songId, songFromSent(row.song))) };
        if (live) setRead(last);
      },
      () => live && setRead({ key, songs: NONE }),
    );
    return () => {
      live = false;
    };
  }, [key]);

  return key && read?.key === key ? read.songs : NONE;
}

/** An own song by ref, else a band song this phone holds: what a row of an own setlist shows. */
export const setlistSong = (songs: Song[], held: Song[], ref: SongRef): Song | undefined => songByRef(songs, ref) ?? songByRef(held, ref);

/** Where a band song's row in an own setlist opens: the band song, never `#/song/0`. */
export const heldSongHref = (ref: SongRef) => bandSongHref(ref.slice(0, ref.indexOf("/")), ref.slice(ref.indexOf("/") + 1));

/**
 * The song menu offers only what the player may do to this song. A band song in an own setlist's Live is the band's:
 * no Edit, Delete, Song data or Send, as on its band screen.
 */
export const notOwnSong = (route: Route, songs: Song[], song: Song | undefined) =>
  route.name === "band-song" || route.name === "band-live" || route.name === "gig" || (song !== undefined && !songByRef(songs, song.ref));
