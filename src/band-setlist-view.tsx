import { useEffect, useState, useSyncExternalStore } from "react";
import { plural, titleOf } from "./band-library";
import { bandSongRef, songFromSent, type BandLibrary, type BandSetlist, type BandSong } from "./band-library-model";
import type { GigPack } from "./gig-pack";
import type { GigView } from "./gig-plan-model";
import { getFromPhone, heldFor, onPhoneChange, phoneGeneration, sharedSetlistsOnPhone } from "./phone-db";
import type { Route } from "./route";
import { NO_LENGTH, NO_LENGTH_LABEL, setlistRuntimeLabel, songLengthText } from "./setlist-builder-model";
import { BandSetlistCode, CodeOfferButton } from "./setlist-code";
import { codeOffer } from "./setlist-code-model";
import { SongRowText } from "./song-row";
import type { Song } from "./types";

type HeldSetlist = { name: string; songIds: string[] };

/**
 * The band setlists this page load has seen, keyed `userId/bandId/setlistId`, so Live on one runs from this phone with
 * no signal, and another account on the phone never reads them. Gone on reload; after one, Live reads the setlist
 * Setlists saved on the phone (`sharedSetlists`).
 */
const heldSetlists = new Map<string, HeldSetlist>();

export function holdSetlists(userId: string, bandId: string, library: BandLibrary) {
  for (const key of heldSetlists.keys()) if (key.startsWith(`${userId}/${bandId}/`)) heldSetlists.delete(key);
  for (const { setlistId, name, songIds } of library.setlists) heldSetlists.set(`${userId}/${bandId}/${setlistId}`, { name, songIds });
}

export const dropSetlists = (userId: string, bandId: string) => holdSetlists(userId, bandId, { songs: [], setlists: [] });

/** A band song as the song screen shows it: its ref is the band's, so U3's `locked` keeps it from Save and Send. */
export const bandSong = (bandId: string, songId: string, song: BandSong["song"]): Song => ({ ...song, ref: bandSongRef(bandId, songId), id: 0 });

/** What a band song or band Live route plays, read from this phone: the song, and for Live the setlist it is in. */
export type BandPlay = { ready: boolean; live: boolean; song?: Song; setlist?: HeldSetlist; index: number };

export function useBandPlay(route: Route, userId: string | null): BandPlay {
  const generation = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const setKey = route.name === "band-live" && userId ? `${userId}/${route.bandId}/${route.setlistId}` : null;
  const memory = setKey ? heldSetlists.get(setKey) : undefined;
  const inMemory = memory !== undefined;
  const liveBand = route.name === "band-live" ? route.bandId : null;
  const liveSetlist = route.name === "band-live" ? route.setlistId : null;
  const [saved, setSaved] = useState<{ key: string; setlist?: HeldSetlist } | null>(null);

  // `saved` counts only while its key is `setKey`, so a route with no saved read needs no reset.
  useEffect(() => {
    if (!setKey || !userId || !liveBand || !liveSetlist || inMemory) return;
    let live = true;
    const [bandId, setlistId] = [liveBand, liveSetlist];
    sharedSetlistsOnPhone(userId).then(
      (rows) => {
        const row = rows.find((item) => item.bandId === bandId && item.setlist.setlistId === setlistId);
        return live && setSaved({ key: setKey, setlist: row && { name: row.setlist.name, songIds: row.setlist.songIds } });
      },
      () => live && setSaved({ key: setKey }),
    );
    return () => {
      live = false;
    };
  }, [setKey, userId, liveBand, liveSetlist, inMemory, generation]);

  const looking = setKey !== null && !memory && saved?.key !== setKey;
  const setlist = memory ?? (saved?.key === setKey ? saved?.setlist : undefined);
  const index = route.name === "band-live" && setlist ? Math.min(Math.max(route.index, 0), Math.max(setlist.songIds.length - 1, 0)) : 0;
  const bandId = route.name === "band-song" || route.name === "band-live" ? route.bandId : null;
  const songId = route.name === "band-song" ? route.songId : setlist?.songIds[index];
  const key = bandId && songId ? bandSongRef(bandId, songId) : null;
  const [found, setFound] = useState<{ key: string; song?: Song } | null>(null);

  useEffect(() => {
    if (!key || !bandId || !songId || !userId) return setFound(null);
    // Nothing on this phone is this account's (a guest, or a member who hasn't opened the band here): it has looked.
    if (!heldFor(userId)) return setFound({ key });
    let live = true;
    getFromPhone("bandSongs", key).then(
      (cached) => live && setFound({ key, song: cached && bandSong(bandId, songId, songFromSent(cached.song)) }),
      () => live && setFound({ key }),
    );
    return () => {
      live = false;
    };
  }, [key, userId, generation]);

  const live = route.name === "band-live";
  if (!bandId) return { ready: false, live, index };
  if (!key || !userId) return { ready: !looking, live, setlist, index };
  return { ready: found?.key === key, live, song: found?.key === key ? found.song : undefined, setlist, index };
}

/** What a band song or band Live route shows when this phone can't play it, once it has looked. */
export function BandPlayMissing({ play, back }: { play: BandPlay; back: string }) {
  if (!play.ready) return null;
  return (
    <div className="missing">
      <p>{play.live && !play.setlist ? "Open this setlist from the band page." : "That song isn't on this phone."}</p>
      <a href={back}>Back to the band</a>
    </div>
  );
}

/**
 * A setlist row's song length at the row's end: m:ss, or "-:--" named "No length" in the warning colour when the song
 * has none. Text only; tapping it does nothing. Its look is in src/setlist-builder.css, which the Setlists page loads.
 */
export function SongLength({ sec }: { sec: unknown }) {
  const text = songLengthText(sec);
  return text ? (
    <span className="setlist-song-length">{text}</span>
  ) : (
    <span className="setlist-song-length is-missing" role="img" aria-label={NO_LENGTH_LABEL}>
      {NO_LENGTH}
    </span>
  );
}

/** One song of a read-only setlist: its facts and length, or `missing` when this phone holds no copy of it. */
export function SetlistSongLine({ song, missing = titleOf(undefined) }: { song?: Pick<BandSong, "song">; missing?: string }) {
  return song ? (
    <span className="song-row-lines">
      <SongRowText song={song.song} facts titleClass="band-library-name" />
      <SongLength sec={song.song.officialRuntimeSec} />
    </span>
  ) : (
    <span className="band-library-name">{missing}</span>
  );
}

/**
 * A band setlist as a member reads it: who shared it, the band-only line, its songs with Downloaded ✓ where a gig pack
 * on this phone holds them, Show code, Live, and Edit for an admin or the sharer and Plan a gig for an admin. When a gig
 * is planned from it, a song not on this phone offers Download and the foot offers Download all: both fetch that gig's
 * one pack, since the pack is per gig.
 */
export function BandSetlistView({
  bandId,
  bandName,
  setlist,
  songs,
  packs,
  gig,
  busy,
  onDownload,
  onLive,
  onBack,
  onEdit,
  onPlan,
  onCodeError,
}: {
  bandId: string;
  bandName: string;
  setlist: BandSetlist;
  songs: Pick<BandSong, "songId" | "song">[];
  packs: Record<string, GigPack>;
  gig: GigView | undefined;
  busy: boolean;
  onDownload: (gig: GigView) => void;
  /** Opens the Live sheet; `from` is the button focus goes back to. */
  onLive: (from: HTMLElement) => void;
  onBack: () => void;
  onEdit?: () => void;
  onPlan?: () => void;
  onCodeError: (error: unknown) => void;
}) {
  const [showing, setShowing] = useState(false);
  if (showing) return <BandSetlistCode bandId={bandId} bandName={bandName} setlist={setlist} onBack={() => setShowing(false)} onError={onCodeError} />;

  const byId = new Map(songs.map((item) => [item.songId, item]));
  const onPhone = new Set(Object.values(packs).flatMap((pack) => (pack.gig.bandId === bandId ? pack.songs.map((item) => item.songId) : [])));
  const count = setlist.songIds.length;
  const runtimeLabel = setlistRuntimeLabel(setlist.songIds, (songId) => byId.get(songId)?.song.officialRuntimeSec);
  return (
    <div className="band-setlist-view">
      <div className="band-setlist-top">
        <h3>{setlist.name}</h3>
        <CodeOfferButton offer={codeOffer(count, setlist.canSendOn)} onShow={() => setShowing(true)} />
      </div>
      <p className="account-note">
        {bandName} · {plural(count, "song")} · from {setlist.sharedByName}
      </p>
      <p className="account-note band-setlist-lock">
        <span aria-hidden="true">🔒 </span>Band songs stay in {bandName}. They don't go into My Songs.
      </p>
      {runtimeLabel ? (
        <p className="setlist-runtime-total" role="status">
          {runtimeLabel}
        </p>
      ) : null}
      {count === 0 ? (
        <p className="account-note">No songs in this setlist yet.</p>
      ) : (
        <ol className="band-setlist-songs">
          {setlist.songIds.map((songId) => {
            const song = byId.get(songId);
            return (
              <li key={songId}>
                <SetlistSongLine song={song} />
                {onPhone.has(songId) ? (
                  <small>Downloaded ✓</small>
                ) : gig ? (
                  <button type="button" className="account-secondary" disabled={busy} onClick={() => onDownload(gig)}>
                    Download
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      <div className="account-row">
        <button type="button" className="account-primary" disabled={count === 0} onClick={(event) => onLive(event.currentTarget)}>
          Live
        </button>
        {gig && count > 0 ? (
          <button type="button" className="account-secondary" disabled={busy} onClick={() => onDownload(gig)}>
            Download all
          </button>
        ) : null}
        {onEdit ? (
          <button type="button" className="account-secondary" onClick={onEdit}>
            Edit
          </button>
        ) : null}
        {onPlan ? (
          <button type="button" className="account-secondary" onClick={onPlan}>
            Plan a gig
          </button>
        ) : null}
        <button type="button" className="account-link" onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
