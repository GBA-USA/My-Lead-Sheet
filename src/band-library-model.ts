import { chordProToSong, normalizeChordPro, type SentSong, type SongContent } from "./chordpro";
import { matchingSongs } from "./search";
import type { ShareChoice } from "./share-rule";
import type { Song, SongRef } from "./types";

export type { SentSong, SongContent } from "./chordpro";

/** A song as a reply, a phone store or a card may hold it. A store filled before the update, and a card from an old build, hold the old object. */
export type WireSong = SentSong | SongContent;

const sentCache = new Map<string, SongContent>();

/** Freezes a parsed song in place, so a screen that reads a cached parse cannot edit it. */
export function freezeSent(song: SongContent): SongContent {
  for (const section of song.body) {
    for (const line of section.lines) Object.freeze(line);
    Object.freeze(section.lines);
    Object.freeze(section);
  }
  Object.freeze(song.body);
  if (song.kept) Object.freeze(song.kept);
  return Object.freeze(song);
}

/** The door. Text is normalized for CRLF/BOM and parsed once per text. The old object comes back as it is. */
export function songFromSent(song: WireSong): SongContent {
  if (typeof (song as SentSong).chordpro === "string") {
    const text = normalizeChordPro((song as SentSong).chordpro);
    let parsed = sentCache.get(text);
    if (!parsed) {
      parsed = freezeSent(chordProToSong(text));
      sentCache.set(text, parsed);
    }
    return parsed;
  }
  return song as SongContent;
}

/**
 * What every band item says about how it arrived. `canSendOn` and `canEdit` are the server's answers for the caller, so
 * the phone only hides buttons with them. A row this phone kept from before the server sent `canEdit` has none.
 * `linkedFrom` reaches the sharer alone, on a row shared before a setlist in Mine linked to its band's row: the id of
 * the own song or setlist it was shared from.
 */
type Shared = { sharedBy: string; sharedByName: string; sharedAt: number; updatedAt: number; rev: number; sharedAs: ShareChoice; canSendOn: boolean; canEdit?: boolean; linkedFrom?: number };

/** The band's shared key for each song in a setlist, in semitones from the chart as written (-11 to 11). A song not named here is as written. */
export type SetlistKeys = Record<string, number>;

export type BandSong = Shared & { songId: string; song: SongContent };
export type WireBandSong = Shared & { songId: string; song: WireSong; alreadyInBand?: boolean };
export type BandSetlist = Shared & { setlistId: string; name: string; songIds: string[]; tags: string[]; keys?: SetlistKeys };
export type BandLibrary = { songs: BandSong[]; setlists: BandSetlist[]; aliases?: Record<string, string> };
export type WireBandLibrary = { songs: WireBandSong[]; setlists: BandSetlist[]; aliases?: Record<string, string> };

export const SONG_SORTS = { title: "A-Z", artist: "Artist", newest: "Newest" } as const;
export type SongSort = keyof typeof SONG_SORTS;

export const bandSongRef = (bandId: string, songId: string): SongRef => `${bandId}/${songId}`;

const byText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

export function visibleSongs(bandId: string, songs: BandSong[], query: string, sort: SongSort): BandSong[] {
  const asSongs = songs.map((item): Song => ({ ...item.song, ref: bandSongRef(bandId, item.songId), id: 0 }));
  const hits = new Set(matchingSongs(asSongs, query).map((song) => song.ref));
  const order: Record<SongSort, (a: BandSong, b: BandSong) => number> = {
    title: (a, b) => byText(a.song.title, b.song.title),
    artist: (a, b) => byText(a.song.artist, b.song.artist) || byText(a.song.title, b.song.title),
    newest: (a, b) => b.sharedAt - a.sharedAt,
  };
  return songs.filter((item) => hits.has(bandSongRef(bandId, item.songId))).sort((a, b) => order[sort](a, b) || byText(a.songId, b.songId));
}

export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ]
    .slice(0, 8)
    .map((tag) => tag.slice(0, 24));
}
