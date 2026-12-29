import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Owner } from "./account";
import { songFromSent } from "./band-library-model";
import { bandSong } from "./band-play";
import { allOnPhone, heldFor, onPhoneChange, phoneGeneration } from "./phone-db";
import { bandSongHref, type Route } from "./route";
import { songRights } from "./song-version";
import { loadSongData, songByRef, withSongData } from "./storage";
import type { Song, SongRef } from "./types";

const NONE: Song[] = [];

type HeldRead = { owner: string; generation: number; songs: Song[] };

/** The last read, shared by every screen that asks, so Live opened from Setlists has the songs on its first paint. */
let last: HeldRead | null = null;

/**
 * The band songs this phone holds for `userId`, as songs an own setlist can name by ref (`<bandId>/<songId>`), read the
 * way band setlists and search read them (phone-db `bandSongs`). Nothing here asks the server or writes. Signed out, or
 * when the phone's band data is another account's, there are none, so another account's never shows. Each change to
 * the phone's band data (a sync, a band left, a sign-out) reads it again, so an open list drops a cleared song once
 * that read lands. Until then the account's last read stands, so a sync rewriting the same songs never shows one as missing.
 */
export function useHeldBandSongs(userId: string | null): Song[] {
  const generation = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const owner = userId && heldFor(userId) ? userId : null;
  const [read, setRead] = useState(() => (owner && last?.owner === owner ? last : null));

  useEffect(() => {
    if (!owner) return;
    if (last?.owner === owner && last.generation === generation) return setRead(last);
    let live = true;
    allOnPhone("bandSongs").then(
      (rows) => {
        last = { owner, generation, songs: rows.map((row) => bandSong(row.bandId, row.songId, songFromSent(row.song))) };
        if (live) setRead(last);
      },
      () => live && setRead({ owner, generation, songs: NONE }),
    );
    return () => {
      live = false;
    };
  }, [owner, generation]);

  return owner && read?.owner === owner ? read.songs : NONE;
}

/** An own song by ref, else a band song this phone holds: what a row of an own setlist shows. */
export const setlistSong = (songs: Song[], held: Song[], ref: SongRef): Song | undefined => songByRef(songs, ref) ?? songByRef(held, ref);

/**
 * The song on screen as this player has it: over a band song, the length, tempo and time signature they gave it. A gig
 * plays the band's. `originals` holds the song without them, for Song timing. `songData` changes when any are saved.
 */
export function useMemberSong(song: Song | undefined, owner: Owner, gig: boolean, stored: Song[], songData: unknown): { song: Song | undefined; originals: Song[] } {
  return useMemo(() => {
    if (!song || songByRef(stored, song.ref) || gig || !songRights(song, owner).keepsSettings) return { song, originals: stored };
    return { song: withSongData(song, loadSongData(song.ref)), originals: [...stored, song] };
  }, [song, owner, gig, stored, songData]);
}

const numbered: SongRef[] = [];

/**
 * The id the metronome tells songs apart by, so each opens fresh. Every band song's own id is 0, so each gets a number
 * below it. A gig's songs stay 0: the band's click runs on from one to the next.
 */
export function metronomeId(song: Song, gig: boolean): number {
  if (gig || song.id !== 0) return song.id;
  if (!numbered.includes(song.ref)) numbered.push(song.ref);
  return -1 - numbered.indexOf(song.ref);
}

/** Where a band song's row in an own setlist opens: the band song, never `#/song/0`. */
export const heldSongHref = (ref: SongRef) => bandSongHref(ref.slice(0, ref.indexOf("/")), ref.slice(ref.indexOf("/") + 1));

/**
 * The song menu offers only what the player may do to this song. A band song in an own setlist's Live is the band's:
 * no Edit, Delete, Song data or Send, as on its band screen.
 */
export const notOwnSong = (route: Route, songs: Song[], song: Song | undefined) =>
  route.name === "band-song" || route.name === "band-live" || route.name === "gig" || (song !== undefined && !songByRef(songs, song.ref));
