import { useState } from "react";
import { plural, titleOf } from "./band-library";
import type { BandSetlist, BandSong } from "./band-library-model";
import { LiveBanner, bandSong, useBandPlay } from "./band-play";
import { displayKeyLabel } from "./music";
import { bandLiveHref } from "./route";
import { NO_LENGTH, NO_LENGTH_LABEL, setlistRuntimeLabel, songLengthText } from "./setlist-builder-model";
import { BandSetlistCode, CodeOfferButton } from "./setlist-code";
import { codeOffer } from "./setlist-code-model";
import { SongRowText } from "./song-row";

export { bandSong, useBandPlay };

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
 * A band setlist as a member reads it: its live session if there is one, who shared it, the band-only line, its songs,
 * each a tap from its place in the set, Show code, Live, and Edit for the sharer.
 */
export function BandSetlistView({
  me,
  bandId,
  bandName,
  setlist,
  songs,
  onLive,
  onBack,
  onEdit,
  onCodeError,
}: {
  me: string;
  bandId: string;
  bandName: string;
  setlist: BandSetlist;
  songs: Pick<BandSong, "songId" | "song">[];
  /** Opens the Live sheet; `from` is the button focus goes back to. */
  onLive: (from: HTMLElement) => void;
  onBack: () => void;
  onEdit?: () => void;
  onCodeError: (error: unknown) => void;
}) {
  const [showing, setShowing] = useState(false);
  if (showing) return <BandSetlistCode bandId={bandId} bandName={bandName} setlist={setlist} onBack={() => setShowing(false)} onError={onCodeError} />;

  const byId = new Map(songs.map((item) => [item.songId, item]));
  /** A song as this setlist lists it: in the setlist's key. */
  const listed = (songId: string) => {
    const song = byId.get(songId)?.song;
    return song && { song: { ...song, keyLabel: displayKeyLabel(bandSong(bandId, songId, song), setlist.keys?.[songId] ?? 0) } };
  };
  const count = setlist.songIds.length;
  const runtimeLabel = setlistRuntimeLabel(setlist.songIds, (songId) => byId.get(songId)?.song.officialRuntimeSec);
  return (
    <div className="band-setlist-view">
      <LiveBanner me={me} bandId={bandId} setlistId={setlist.setlistId} />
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
          {setlist.songIds.map((songId, index) => (
            <li key={songId}>
              <SetlistSongLine song={listed(songId)} />
              <button type="button" className="band-setlist-song" aria-label={`Open ${byId.get(songId)?.song.title ?? "this song"}`} onClick={() => (window.location.hash = bandLiveHref(bandId, setlist.setlistId, index))} />
            </li>
          ))}
        </ol>
      )}
      <div className="account-row">
        <button type="button" className="account-primary" disabled={count === 0} onClick={(event) => onLive(event.currentTarget)}>
          Live
        </button>
        {onEdit ? (
          <button type="button" className="account-secondary" onClick={onEdit}>
            Edit
          </button>
        ) : null}
        <button type="button" className="account-link" onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
