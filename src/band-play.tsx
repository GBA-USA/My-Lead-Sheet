import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Owner } from "./account";
import { bandSongRef, songFromSent, type BandSetlist, type BandSong, type WireBandLibrary, type WireBandSong } from "./band-library-model";
import { BAND_MESSAGES } from "./bands-model";
import { MetronomeButton, NOTATION_LABELS, SegmentedPill, SpeedSteps, type SongControls } from "./controls";
import { lazyPart } from "./lazy-sheet";
import type { LiveBannerProps } from "./live-banner";
import { allOnPhone, claimPhone, clearBand, heldFor, holdBandSongs, holdSharedSetlists, onPhoneChange, phoneGeneration, sharedSetlistsOnPhone } from "./phone-db";
import type { Route } from "./route";
import { shareKey } from "./shared-key";
import { ApiError } from "./sign-in-methods";
import type { Library, Setlist, Song } from "./types";
import { read } from "./within";

/** The Join Live banner. It loads as its own script, so the main script keeps its size, and a load that fails is tried again. */
export const LiveBanner = lazyPart<LiveBannerProps>(() => import("./live-banner").then((module) => module.default));

/** A band song's notes. They show only once the server answers, so their code is on its own too. */
export const BandSongNotes = lazyPart(() => import("./song-notes").then((module) => module.BandSongNotes));

/** What a band song or a band setlist plays from: the server's answer, or what this phone kept of the last one. */
type Rows = { bandName?: string; songs: WireBandSong[]; setlists: BandSetlist[]; aliases?: Record<string, string> };

/**
 * The band libraries this page load has read, keyed `userId/bandId`, so a song opens before the phone has stored its
 * band, and another account on the phone never reads them. Gone on reload.
 */
export const libraries = new Map<string, Rows>();

export const holdSetlists = (userId: string, bandId: string, library: Rows) => void libraries.set(`${userId}/${bandId}`, library);
export const dropSetlists = (userId: string, bandId: string) => void libraries.delete(`${userId}/${bandId}`);

/** A band song as the song screen shows it: its ref is the band's, so nothing changes, deletes or sends it as an own song. */
export const bandSong = (bandId: string, songId: string, song: BandSong["song"]): Song => ({ ...song, ref: bandSongRef(bandId, songId), id: 0 });

/** The band and the song or setlist an address plays. A setlist in Mine that is a band's plays the band's row. */
type Place = { bandId: string; setlistId: string | null; songId: string | null; index: number };

function placeOf(route: Route, mine: readonly Setlist[]): Place | null {
  if (route.name === "band-song") return { bandId: route.bandId, setlistId: null, songId: route.songId, index: 0 };
  if (route.name === "band-live") return { bandId: route.bandId, setlistId: route.setlistId, songId: null, index: route.index };
  const link = route.name === "live" ? mine.find((setlist) => setlist.id === route.setlistId)?.band : undefined;
  return route.name === "live" && link?.state === "linked" ? { bandId: link.bandId, setlistId: link.setlistId, songId: null, index: route.index } : null;
}

export async function rowsOnPhone(userId: string, bandId: string): Promise<Rows> {
  if (!heldFor(userId)) return { songs: [], setlists: [] };
  const [songs, sets] = await Promise.all([allOnPhone("bandSongs").catch(() => []), sharedSetlistsOnPhone(userId).catch(() => [])]);
  const mine = songs.filter((row) => row.bandId === bandId);
  const setlists = sets.filter((row) => row.bandId === bandId);
  return {
    bandName: (mine[0] ?? setlists[0])?.bandName,
    songs: mine.filter((row) => !row.aliasOf),
    setlists: setlists.map((row) => row.setlist),
    aliases: Object.fromEntries(mine.flatMap((row) => (row.aliasOf ? [[row.songId, row.aliasOf]] : []))),
  };
}

/** The refusals that say this band is not this account's to read. A 401 is `signed-out`; any other error says nothing about the band. */
const NOT_YOURS = new Set(["not-a-member", "guest", "no-band", "bad-request"]);

/** How the server answered. `failed`: no answer about the band, so only what the phone holds can play. `out`: the band is not this account's to read. */
type Answer = { state: "landed" | "failed" | "signed-out" } | { state: "out"; words: string };

/** Reads the band from the server, for this screen and onto the phone, so the next open needs no signal. */
async function askBand(userId: string, bandId: string, stillHere: () => boolean): Promise<Answer> {
  try {
    const known = (await rowsOnPhone(userId, bandId)).bandName;
    const [library, bandName] = await Promise.all([
      read<WireBandLibrary>("/api/bands/library", { bandId }),
      known ??
        read<{ name: string }>("/api/bands/open", { bandId }).then(
          (band) => band.name,
          (error) => (error instanceof ApiError && error.status === 403 ? null : undefined),
        ),
    ]);
    // A gig guest whose pass opens the band's setlists may read the library and not the band: its songs play in the gig alone.
    if (!stillHere() || bandName === null) return { state: "failed" };
    // First, so nothing another account left on this phone is there when the song shows.
    await claimPhone(userId).catch(() => {});
    holdSetlists(userId, bandId, { ...library, bandName });
    if (bandName !== undefined && heldFor(userId)) {
      holdBandSongs(userId, bandId, bandName, library.songs, library.aliases)
        .then(() => (heldFor(userId) ? holdSharedSetlists(userId, bandId, bandName, library.setlists) : undefined))
        .catch(() => {});
    }
    return { state: "landed" };
  } catch (caught) {
    if (caught instanceof ApiError && caught.status === 401) return { state: "signed-out" };
    if (!(caught instanceof ApiError) || !NOT_YOURS.has(caught.reason)) return { state: "failed" };
    if (caught.reason !== "not-a-member") return { state: "out", words: BAND_MESSAGES["no-band"] };
    dropSetlists(userId, bandId);
    if (heldFor(userId)) await clearBand(bandId).catch(() => {});
    return { state: "out", words: BAND_MESSAGES["not-a-member"] };
  }
}

/** What the song editor needs to change the band's row: the row it opens on, and its chart with none of the player's own settings. `reread` asks the server for the band again. */
export type BandEdit = { owner: string; bandId: string; row: WireBandSong; song: Song; reread: () => void };

/** Why no song shows. `retry` and `signIn` name the one way on besides Back; `out` is a band that is not this account's. */
type Gap = { words: string; way?: "retry" | "signIn"; busy?: true; out?: true };

export type BandPlay = {
  /** This address plays from a band. */
  on: boolean;
  /** It has a song, or knows why not. */
  ready: boolean;
  song?: Song;
  setlist?: BandSetlist;
  index: number;
  gap?: Gap;
  /** The song's chart is this account's to change: the server said so on its row (`canEdit`). */
  edit?: BandEdit;
  retry: () => void;
};

/** The newer of two copies of a row. One kept before rows had a rev is the older. */
const newer = <T extends { rev?: number }>(a: T | undefined, b: T | undefined) => (a && b ? ((b.rev ?? 0) > (a.rev ?? 0) ? b : a) : (a ?? b));

/** Whether `route` is a band setlist opened from a screen that lists it: Play Solo, or a tap on one of its songs. */
const fromItsList = (route: Route, before: Route | null) =>
  route.name === "band-live" && (before?.name === "setlists" || (before?.name === "band" && before.bandId === route.bandId));

/**
 * The band song at this address, or the song of a band setlist that is up. It paints from the phone, then asks the
 * server and shows that answer. A setlist opened from its list asks only for a song this phone lacks: the list reads
 * the band itself. An address, a link or a reload always asks, since the row may have left the band. Inside a setlist
 * it publishes the setlist's key for the song (src/shared-key.ts).
 */
export function useBandPlay(route: Route, owner: Owner, { mine = [], signal = true, ended = false, onEnded }: { mine?: readonly Setlist[]; signal?: boolean; ended?: boolean; onEnded?: () => void } = {}): BandPlay {
  const generation = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const place = placeOf(route, mine);
  const bandId = place?.bandId ?? null;
  const key = owner && bandId ? `${owner}/${bandId}` : null;
  const [phone, setPhone] = useState<{ key: string; rows: Rows } | null>(null);
  const [tries, setTries] = useState(0);
  /** The visit the server was asked for. A null `answer` is a visit that plays from the phone and has not asked. */
  const [asked, setAsked] = useState<{ visit: string; answer: Answer | null } | null>(null);
  const before = useRef<Route | null>(null);
  const reread = () => setTries((count) => count + 1);
  const visit = `${key}/${place?.setlistId ?? place?.songId}/${tries}`;

  // Off a band, the rows go, so the next visit never starts from what the phone held at the last one.
  if (!key && phone) setPhone(null);

  useEffect(() => {
    if (!key || !owner || !bandId) return;
    let live = true;
    rowsOnPhone(owner, bandId).then((rows) => live && setPhone({ key, rows }));
    return () => {
      live = false;
    };
  }, [key, generation]);

  useEffect(() => {
    if (!key || !owner || !bandId || !signal || ended) return;
    if (fromItsList(route, before.current)) return setAsked({ visit, answer: null });
    let live = true;
    askBand(owner, bandId, () => live).then((answer) => {
      if (!live) return;
      setAsked({ visit, answer });
      if (answer.state === "signed-out") onEnded?.();
    });
    return () => {
      live = false;
    };
  }, [visit, signal, ended]);
  // After the effect above, which reads the screen before this one.
  useEffect(() => {
    before.current = route;
  });

  // The band may have changed while this phone was away, so coming back into view reads it again.
  useEffect(() => {
    if (!key) return;
    const onTurn = () => document.visibilityState === "visible" && reread();
    document.addEventListener("visibilitychange", onTurn);
    return () => document.removeEventListener("visibilitychange", onTurn);
  }, [key]);

  const answer = asked?.visit === visit ? asked.answer : null;
  const memory = key ? libraries.get(key) : undefined;
  const onPhone = phone && phone.key === key ? phone.rows : undefined;
  // The server's answer stands alone, so a row it no longer has never shows from an older copy. Until then the phone is
  // read before anything paints, since a copy from earlier in this page load may be the older one.
  const sources = answer?.state === "out" ? [] : answer?.state === "landed" ? [memory] : onPhone ? [onPhone, memory] : [];
  const newest = <T extends { rev?: number }>(find: (rows: Rows) => T | undefined) => sources.map((rows) => rows && find(rows)).reduce(newer, undefined);

  const setlist = place?.setlistId ? newest((rows) => rows.setlists.find((item) => item.setlistId === place.setlistId)) : undefined;
  const index = place && setlist ? Math.min(Math.max(place.index, 0), Math.max(setlist.songIds.length - 1, 0)) : 0;
  const songId = place?.songId ?? setlist?.songIds[index];
  const row = songId ? newest((rows) => rows.songs.find((item) => item.songId === (rows.aliases?.[songId] ?? songId))) : undefined;
  const chart = row && songFromSent(row.song);
  const song = useMemo(() => (bandId && row && chart ? bandSong(bandId, row.songId, chart) : undefined), [bandId, row?.songId, chart]);

  // The phone lacks what is up, so this becomes a new visit, and that one asks.
  if (asked?.visit === visit && !answer && onPhone !== undefined && !song) setTries((count) => count + 1);

  const ref = setlist && song ? song.ref : null;
  const semitones = (songId && setlist?.keys?.[songId]) || 0;
  useLayoutEffect(() => {
    if (ref === null) return;
    shareKey({ ref, semitones, from: "setlist" });
    return () => shareKey(null);
  }, [ref, semitones]);

  const bandName = (memory?.bandName ?? onPhone?.bandName) || "the band";
  const gapNow = (): Gap | undefined => {
    if (!place || song) return undefined;
    if (owner === null || ended || answer?.state === "signed-out") return { words: WORDS.signIn, way: "signIn" };
    // An account the phone cannot name yet: with no signal it stays unnamed, so the page says what it can.
    if (owner === undefined) return signal ? { words: WORDS.opening, busy: true } : { words: WORDS.notHere, way: "retry" };
    if (!onPhone && !answer) return undefined;
    if (answer?.state === "out") return { words: answer.words, out: true };
    if (answer?.state === "failed" || (!signal && !answer)) return { words: WORDS.notHere, way: "retry" };
    if (!answer) return { words: WORDS.opening, busy: true };
    if (!place.setlistId || setlist?.songIds.length) return { words: WORDS.songGone(bandName) };
    return { words: setlist ? WORDS.empty : WORDS.setlistGone };
  };
  const gap = gapNow();
  const edit = owner && bandId && song && row?.canEdit ? { owner, bandId, row, song, reread } : undefined;
  return { on: place !== null, ready: song !== undefined || (gap !== undefined && !gap.busy), song, setlist, index, gap, edit, retry: reread };
}

/** What Live runs from: a setlist in Mine that is a band's has the band's songs, order and name, or none until they are here. */
export function liveSource(library: Library, held: Song[], route: Route, { on, setlist, song, index }: BandPlay): { library: Library; held: Song[] } {
  if (route.name !== "live" || !on) return { library, held };
  const bandId = library.setlists.find((item) => item.id === route.setlistId)?.band?.bandId ?? "";
  // The song that is up goes by its own ref: a listed id may be one the band has since folded into another song.
  const refs = setlist?.songIds.map((id, at) => (at === index && song ? song.ref : bandSongRef(bandId, id))) ?? [];
  const setlists = library.setlists.flatMap((item) => (item.id !== route.setlistId ? [item] : setlist ? [{ ...item, name: setlist.name, songRefs: refs }] : []));
  return { library: { ...library, setlists }, held: song ? [song] : [] };
}

const WORDS = {
  opening: "Opening…",
  notHere: "That song isn't on this phone.",
  songGone: (band: string) => `That song isn't in ${band} any more.`,
  setlistGone: "That setlist isn't in the band any more.",
  empty: "This setlist is empty.",
  signIn: "Sign in to open this song.",
};

/** What an address that plays from a band shows while it has no song: why, and the way on. `back` is the header's. */
export function BandPlayMissing({ play: { gap, retry }, back, onSignIn }: { play: BandPlay; back: string; onSignIn: () => void }) {
  if (!gap) return null;
  return (
    <div className="missing band-play-missing">
      <p role="status">{gap.words}</p>
      {gap.way === "retry" ? (
        <button type="button" onClick={retry}>
          Try again
        </button>
      ) : null}
      {gap.way === "signIn" ? (
        <button type="button" onClick={onSignIn}>
          Sign in
        </button>
      ) : null}
      {gap.busy ? null : gap.out ? <a href="#/bands">Back to Bands</a> : <a href={back}>{back === "#/setlists" ? "Back to Setlists" : "Back to the band"}</a>}
    </div>
  );
}

/**
 * The song's control rows while a shared key is in force: the key is a readout, since it changes where it is shared
 * from. The rest is as in `SongControls` (src/controls.tsx), whose props it takes.
 */
export function SharedKeyControls({ keyLabel, notation, onNotation, scrolling, onToggleScroll, onScrollSheet, take }: Parameters<typeof SongControls>[0]) {
  return (
    <div className="controls">
      <div className="control-row">
        <div className="transpose">
          <p className="key-readout is-shared">
            <span className="key-kicker">KEY</span>
            <span className={keyLabel.length > 18 ? "key-name key-name-long" : "key-name"}>{keyLabel}</span>
            <span className="key-shared-from">Set in the setlist</span>
          </p>
        </div>
        <SegmentedPill className="notes-switch" label="Chord view" options={NOTATION_LABELS} value={notation} onChange={onNotation} />
      </div>
      {take ?? (
        <div className="control-row">
          <button type="button" className={scrolling ? "scroll-pill is-on" : "scroll-pill"} aria-pressed={scrolling} onClick={onToggleScroll}>
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
              <path d="M3 1.5v9l8-4.5-8-4.5z" fill="currentColor" />
            </svg>
            Scroll: {scrolling ? "On" : "Off"}
          </button>
          <button type="button" className="scroll-caret" aria-label="Scroll settings" aria-haspopup="dialog" onClick={onScrollSheet}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <MetronomeButton />
        </div>
      )}
      {scrolling && !take ? <SpeedSteps className="scroll-speed" readout /> : null}
    </div>
  );
}
