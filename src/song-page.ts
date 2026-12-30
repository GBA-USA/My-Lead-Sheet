import type { Dispatch, SetStateAction } from "react";
import { useState } from "react";
import type { Owner } from "./account";
import { initialMetronomeBpm } from "./metronome";
import type { PersonalDefaults } from "./personal-settings-model";
import { evenPlan, startTake, type Take } from "./scroll-timing";
import { saveSongData, songByRef } from "./storage";
import { useSongVersion, withDraft, type GigSheet } from "./song-version";
import { taughtPlan } from "./teach";
import type { Library, Song, SongData, SongRef } from "./types";

/** Filled in during the same render, after the hooks the handlers close over. Event handlers read it, never render. */
interface SongPageLater {
  even: ReturnType<typeof evenPlan>;
  metronome: { bpm: number | null; setBpm: (bpm: number | null) => void };
  clock: { current: number };
  performance: { setScrolling: (on: boolean) => void; stopScroll: () => void };
  setTeaching: Dispatch<SetStateAction<{ take: Take } | { learning: true } | null>>;
  setSongData: Dispatch<SetStateAction<Record<SongRef, SongData>>>;
  setEditing: (next: null) => void;
  storedSongs: Song[];
}

/** The song page's version, the song the sheet shows, and the take and tempo handlers App used to hold inline. */
export function useSongPage(
  activeSong: Song | null | undefined,
  owner: Owner,
  personal: PersonalDefaults,
  liveRoute: boolean,
  under: string,
  gig: GigSheet | null,
  library: Library,
  later: SongPageLater,
) {
  const songVersion = useSongVersion(activeSong ?? null, owner, personal, liveRoute, under, gig);
  const draft = songVersion.draft;
  const shownSong = activeSong ? withDraft(activeSong, draft) : activeSong;
  const shownLibrary = shownSong && shownSong !== activeSong ? { ...library, songs: library.songs.map((each) => (each.ref === shownSong.ref ? shownSong : each)) } : library;
  const [followed, setFollowed] = useState<number | null>(null);

  const teach = () => {
    if (!later.even) return;
    later.setTeaching({ take: startTake(later.even, later.metronome.bpm ?? later.even.bpm) });
    later.performance.setScrolling(true);
  };

  const finishTake = (current: Take) => {
    later.performance.stopScroll();
    later.setTeaching(null);
    songVersion.set({ plan: taughtPlan(current, later.clock.current), learned: undefined });
  };

  const discardTake = () => {
    later.performance.stopScroll();
    later.setTeaching(null);
  };

  /** A stop mid-take keeps it in the draft, unless nothing was taught yet. */
  const stopTake = (current: Take) => (current.marks.length > 1 ? finishTake(current) : discardTake());

  /** A held draft keeps its metronome bpm, so a sheet that changes the song's tempo starts the metronome at the new one. */
  const retempo = (song: Song, tempo: number | null) => {
    if (tempo !== song.tempo) later.metronome.setBpm(initialMetronomeBpm(tempo));
  };
  const setSongBpm = (bpm: number) => { setFollowed(null); songVersion.set((current) => ({ bpm: initialMetronomeBpm(bpm), data: { ...current.data, tempo: bpm } })); };

  const saveData = (song: Song, data: SongData) => {
    saveSongData(song.ref, data);
    later.setSongData((current) => ({ ...current, [song.ref]: data }));
    retempo(song, data.tempo ?? songByRef(later.storedSongs, song.ref)?.tempo ?? null);
    later.setEditing(null);
  };

  return { songVersion, draft, shownSong, shownLibrary, followed, setFollowed, teach, finishTake, discardTake, stopTake, retempo, setSongBpm, saveData };
}
