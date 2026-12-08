import { keyName } from "./search";
import { tempoText } from "./storage";
import type { CopyMark, Song } from "./types";
import "./song-row.css";

export type SongRowSong = Pick<Song, "title" | "artist" | "keyLabel" | "tempo"> & Partial<Pick<Song, "copy">>;

/** Tempo label for a list row, or null when the song has no tempo (unlike `tempoText(null)`, which returns a dash). */
export function rowTempoText(tempo: number | null): string | null {
  return tempo == null ? null : tempoText(tempo);
}

/** Where a copy came from, and the lock when it was shared Private, so it can't be passed on. Nothing for the player's own songs. */
export function CopyNote({ copy }: { copy?: CopyMark }) {
  if (!copy) return null;
  return (
    <span className="song-copy-note">
      {copy.from ? `From ${copy.from.name}` : "From a band"}
      {copy.canSendOn ? null : (
        <span role="img" aria-label="Private">
          {" "}🔒
        </span>
      )}
    </span>
  );
}

/**
 * The short key and tempo on a My Songs row's chip (PLAN 4.4): `keyName` from search.ts, ` · `, the tempo number, so
 * `A · 116`. No tempo (or 0) gives the key alone, no key root the tempo alone, and neither gives null (no chip).
 */
export function chipText(song: Song): string | null {
  const keyRoot = song.keyRoot?.trim();
  const parts = [keyRoot ? keyName({ ...song, keyRoot }) : null, song.tempo != null && song.tempo > 0 ? String(song.tempo) : null].filter((part) => part !== null);
  return parts.length ? parts.join(" · ") : null;
}

type SongRowTextProps = { facts?: boolean; titleClass?: string } & ({ song: SongRowSong; chip?: false } | { song: Song; chip: true });

/**
 * Shared text block for a song list row across My Songs, search results, personal setlists, band Songs, and band setlists.
 * `facts` controls whether the key and tempo line renders (`A major · ~96 bpm`, or key alone when tempo is missing).
 * `chip` (My Songs rows only) adds the right-side key and tempo chip; with no key and no tempo the row stays plain.
 */
export function SongRowText(props: SongRowTextProps) {
  const { song, facts = false, titleClass = "song-title" } = props;
  const chip = props.chip ? chipText(props.song) : null;
  const tempo = facts ? rowTempoText(song.tempo) : null;
  const text = (
    <>
      <span className={titleClass}>{song.title}</span>
      {song.artist ? <span className="song-artist">{song.artist}</span> : null}
      <CopyNote copy={song.copy} />
      {facts && (song.keyLabel || tempo) ? (
        <span className="song-meta">
          {song.keyLabel ? <span className="song-key">{song.keyLabel}</span> : null}
          {tempo ? <span>{song.keyLabel ? ` · ${tempo}` : tempo}</span> : null}
        </span>
      ) : null}
    </>
  );
  if (chip === null) return text;
  return (
    <>
      <span className="song-row-text">{text}</span>
      <span className="song-chip">{chip}</span>
    </>
  );
}
