import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { sent } from "./band-library";
import { bandSongRef, songFromSent, type BandSong, type WireBandSong } from "./band-library-model";
import { message, unreachable } from "./bands-sheet";
import { newMsgId } from "./chat-model";
import { CloseMark } from "./close-mark";
import { trapTab, useEscape, useKeyboardInset } from "./hooks";
import { matchingSongs } from "./search";
import type { ShareChoice } from "./share-rule";
import { songsInOrder } from "./song-order";
import { SongRowText } from "./song-row";
import { backupAccount, leftByOthers, LIBRARY_KEY, loadLibrary, ownLibraryItems, readRaw, SONG_ROW } from "./storage";
import type { Song, SongRef } from "./types";
import { read } from "./within";

const WORDS = {
  title: "Add songs",
  close: "Close",
  search: "Search songs",
  inBand: "In this band",
  mine: "My Songs",
  mineNote: (band: string) => `${band} gets its own copy.`,
  private: "Shared with you as Private, so it can't go to a band.",
  noMatch: "No songs match.",
  none: "No songs to add yet.",
  add: "Add",
  adding: "Adding…",
  tryAgain: "Try again",
  noSignal: "No signal. Not added yet.",
  signedOut: "You're signed out. Sign in and try again.",
  already: "Already in this setlist.",
};

type Added = Pick<BandSong, "songId" | "song">;

/** This account's own songs on this phone: another account's, left here, are not its to share. */
function ownSongs(): Song[] {
  const left = leftByOthers(ownLibraryItems(readRaw(LIBRARY_KEY)), backupAccount());
  return loadLibrary().songs.filter((song) => !left.has(`${SONG_ROW}.${song.id}`));
}

/**
 * + Add songs over an open band setlist: the band's songs it lacks, then the player's own, one search and one Add. An own
 * song goes into the band first, as Private or Public as the setlist is, under an id made for this sheet, so Try again
 * after a lost reply makes no second copy. Closing the sheet sends nothing more.
 */
export function BandSongPicker({
  me,
  band,
  choice,
  songIds,
  bandSongs,
  onAdd,
  onShared,
  onClose,
}: {
  me: string;
  band: { bandId: string; name: string };
  choice: ShareChoice;
  songIds: string[];
  bandSongs: Added[];
  onAdd: (songs: Added[]) => void;
  /** An own song went into the band. */
  onShared?: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const keyboard = useKeyboardInset();
  const sheet = useRef<HTMLElement>(null);
  const [mine] = useState(() => songsInOrder(ownSongs()));
  const [query, setQuery] = useState("");
  /** The picked songs by ref, in the order they were tapped. */
  const [picked, setPicked] = useState<SongRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [op] = useState(newMsgId);
  const inBand = useRef(new Map<SongRef, Added>());
  const running = useRef(false);
  const open = useRef(true);
  useEscape(onClose);
  useEffect(() => {
    open.current = true;
    sheet.current?.focus({ preventScroll: true });
    return () => {
      open.current = false;
    };
  }, []);

  // Band rows all carry id 0, so songsInOrder leaves equal names in the song id order set here.
  const lacked = bandSongs.filter((item) => !songIds.includes(item.songId)).sort((a, b) => (a.songId < b.songId ? -1 : 1));
  const rows = lacked.map((item) => ({ item, song: { ...item.song, ref: bandSongRef(band.bandId, item.songId), id: 0 } as Song }));
  const bandFound = matchingSongs(songsInOrder(rows.map((row) => row.song)), query);
  const mineFound = matchingSongs(mine, query);

  /** The band's copy of a picked song. An own one is sent once: a second try finds it in `inBand`. */
  const bandCopy = async (ref: SongRef): Promise<Added> => {
    const there = rows.find((row) => row.song.ref === ref)?.item ?? inBand.current.get(ref);
    if (there) return there;
    const song = mine.find((item) => item.ref === ref)!;
    const reply = await read<WireBandSong>("/api/bands/library/share-song", { bandId: band.bandId, song: sent(song), choice, copyId: song.copy?.id, shareId: `${op}.${song.id}` });
    const made = { songId: reply.songId, song: songFromSent(reply.song) };
    inBand.current.set(ref, made);
    return made;
  };

  const add = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    const before = inBand.current.size;
    try {
      const songs: Added[] = [];
      for (const ref of picked) {
        if (!open.current) return;
        if (backupAccount() !== me) return setError(WORDS.signedOut);
        songs.push(await bandCopy(ref));
      }
      if (!open.current) return;
      if (songs.every((item) => songIds.includes(item.songId))) return setError(WORDS.already);
      onAdd(songs);
    } catch (caught) {
      setError(unreachable(caught) ? WORDS.noSignal : message(caught));
    } finally {
      if (inBand.current.size > before) onShared?.();
      running.current = false;
      setBusy(false);
    }
  };

  const row = (song: Song, blocked = false) => (
    <li key={song.ref}>
      <label className="setlist-picker-row">
        <input
          type="checkbox"
          className="setlist-picker-check"
          checked={picked.includes(song.ref)}
          disabled={blocked || busy}
          onChange={() => {
            setError("");
            setPicked((now) => (now.includes(song.ref) ? now.filter((ref) => ref !== song.ref) : [...now, song.ref]));
          }}
        />
        <span className="setlist-picker-song">
          <SongRowText song={song} />
          {blocked ? <span className="setlist-picker-in">{WORDS.private}</span> : null}
        </span>
      </label>
    </li>
  );

  return createPortal(
    <div className="account-backdrop" style={{ "--keyboard": `${keyboard}px` } as CSSProperties} onClick={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={sheet} tabIndex={-1} className="account-sheet band-assign band-song-picker" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={trapTab}>
        <header className="account-top">
          <h2 id={titleId}>{WORDS.title}</h2>
          <button type="button" className="account-close" aria-label={WORDS.close} onClick={onClose}>
            <CloseMark />
          </button>
        </header>
        <input type="search" className="account-input band-song-picker-search" aria-label={WORDS.search} placeholder={WORDS.search} autoComplete="off" spellCheck={false} value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="band-song-picker-lists">
          {bandFound.length > 0 ? (
            <section aria-label={WORDS.inBand}>
              <h3 className="band-section-head">{WORDS.inBand}</h3>
              <ul className="setlist-picker-list">{bandFound.map((song) => row(song))}</ul>
            </section>
          ) : null}
          {mineFound.length > 0 ? (
            <section aria-label={WORDS.mine}>
              <h3 className="band-section-head">{WORDS.mine}</h3>
              <p className="account-note">{WORDS.mineNote(band.name)}</p>
              <ul className="setlist-picker-list">{mineFound.map((song) => row(song, song.copy?.canSendOn === false))}</ul>
            </section>
          ) : null}
          {bandFound.length + mineFound.length === 0 ? (
            <p className="account-note" role="status">
              {query.trim() ? WORDS.noMatch : WORDS.none}
            </p>
          ) : null}
        </div>
        {error ? (
          <p className="account-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="button" className="account-primary" disabled={busy || picked.length === 0} onClick={() => void add()}>
          {busy ? WORDS.adding : error ? WORDS.tryAgain : WORDS.add}
        </button>
      </section>
    </div>,
    document.body,
  );
}
