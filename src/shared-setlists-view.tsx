import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { plural } from "./band-library";
import { songFromSent } from "./band-library-model";
import { BandSetlistView, SetlistSongLine } from "./band-setlist-view";
import { message } from "./bands-sheet";
import { useEscape } from "./hooks";
import { allOnPhone, heldFor, onPhoneChange, phoneGeneration, type CachedBandSong, type SharedSetlist } from "./phone-db";
import { SetlistRuntimeTotal } from "./setlist-runtime-total";
import { friendKey, fromName, sharedByLine, sharedKey } from "./shared-setlists";
import { songByRef } from "./storage";
import type { Setlist, Song } from "./types";

/** What Shared with me opened: a band setlist saved on the phone, or a setlist a friend sent that this phone kept. */
export type SharedOpen = { kind: "band"; row: SharedSetlist } | { kind: "friend"; setlist: Setlist };

export type SharedAreaProps = {
  userId: string;
  rows: SharedSetlist[];
  friends: Setlist[];
  songs: Song[];
  ready: boolean;
  offline: boolean;
  query: string;
  /** The setlist open read-only in place of the page, or null for the Shared with me section. */
  open: SharedOpen | null;
  onOpen: (key: string) => void;
  onClose: () => void;
};

const WORDS = {
  empty: "Nothing shared with you yet. A setlist a band of yours shares, or one a friend sends you, shows here.",
  noMatch: "No shared setlists match.",
  offline: "No signal. These are the shared setlists saved on this phone.",
  friendCopy: "Your copy is under Mine, where you can change it.",
  missing: "Missing from this library",
};

/** A row matches a search by its name, its band, or who shared or sent it. */
const matches = (texts: string[], query: string) => {
  const words = query.trim().toLowerCase();
  return !words || texts.some((text) => text.toLowerCase().includes(words));
};

/**
 * Shared with me, loaded after the page's first paint so the main script keeps its size (the service worker holds every
 * built file, so it shows offline too): the section of rows, or the one setlist `open` read-only. Nothing here edits.
 */
export function SharedSetlistsArea({ userId, rows, friends, songs, ready, offline, query, open, onOpen, onClose }: SharedAreaProps) {
  if (open?.kind === "band") return <BandOpen row={open.row} userId={userId} onBack={onClose} />;
  if (open) return <FriendOpen setlist={open.setlist} songs={songs} onBack={onClose} />;
  return <SharedSetlists userId={userId} rows={rows} friends={friends} ready={ready} offline={offline} query={query} onOpen={onOpen} />;
}

/** Each band setlist this account can see, saved on the phone, and each friend setlist kept, labeled with who shared it. */
function SharedSetlists({ userId, rows, friends, ready, offline, query, onOpen }: Pick<SharedAreaProps, "userId" | "rows" | "friends" | "ready" | "offline" | "query" | "onOpen">) {
  const headId = useId();
  const shown = rows.filter((row) => matches([row.setlist.name, row.bandName, row.setlist.sharedByName], query));
  const friendsShown = friends.filter((setlist) => matches([setlist.name, fromName(setlist)], query));
  return (
    <section className="shared-setlists" aria-labelledby={headId} data-ready={ready}>
      <h2 id={headId} className="setlists-part-head">
        Shared with me
      </h2>
      {offline ? (
        <p className="shared-setlists-note" role="status">
          {WORDS.offline}
        </p>
      ) : null}
      {!ready ? null : rows.length + friends.length === 0 ? (
        <p className="search-empty shared-setlists-empty">{WORDS.empty}</p>
      ) : shown.length + friendsShown.length === 0 ? (
        <p className="search-empty">{WORDS.noMatch}</p>
      ) : (
        <ul className="song-list">
          {[
            ...shown.map((row) => ({ key: sharedKey(row), name: row.setlist.name, songs: row.setlist.songIds.length, by: sharedByLine(row, userId) })),
            ...friendsShown.map((setlist) => ({ key: friendKey(setlist), name: setlist.name, songs: setlist.songRefs.length, by: `From ${fromName(setlist)}` })),
          ].map(({ key, name, songs, by }) => {
            const count = plural(songs, "song");
            return (
              <li key={key}>
                <button type="button" className="song-row shared-setlist-row" data-key={key} data-name={name} aria-label={`${name}, ${count}, ${by}`} onClick={() => onOpen(key)}>
                  <span className="song-title">{name}</span>
                  <span className="song-artist shared-setlist-count">{count}</span>
                  <span className="song-meta shared-setlist-by">{by}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** A friend's setlist: read-only, with Live. The copy under Mine is the one that changes. */
function FriendOpen({ setlist, songs, onBack }: { setlist: Setlist; songs: Song[]; onBack: () => void }) {
  useEscape(onBack);
  const count = setlist.songRefs.length;
  return (
    <div className="shared-setlist-open" data-key={friendKey(setlist)}>
      <div className="band-setlist-view">
        <div className="band-setlist-top">
          <h3>{setlist.name}</h3>
        </div>
        <p className="account-note">
          {plural(count, "song")} · From {fromName(setlist)}
        </p>
        <p className="account-note">{WORDS.friendCopy}</p>
        <SetlistRuntimeTotal refs={setlist.songRefs} songs={songs} />
        {count === 0 ? (
          <p className="account-note">No songs in this setlist yet.</p>
        ) : (
          <ol className="band-setlist-songs">
            {setlist.songRefs.map((ref, index) => {
              const song = songByRef(songs, ref);
              return (
                <li key={`${ref}-${index}`}>
                  <SetlistSongLine song={song && { song }} missing={WORDS.missing} />
                </li>
              );
            })}
          </ol>
        )}
        <div className="account-row">
          <button type="button" className="account-primary" disabled={count === 0} onClick={() => (window.location.hash = `#/live/${setlist.id}/0`)}>
            Live
          </button>
          <button type="button" className="account-link" onClick={onBack}>
            Back
          </button>
        </div>
      </div>
    </div>
  );
}

/** A band setlist: read-only, its songs read from the phone, Live and Show code, and no Edit. */
function BandOpen({ row, userId, onBack }: { row: SharedSetlist; userId: string; onBack: () => void }) {
  const phone = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const [held, setHeld] = useState<CachedBandSong[]>([]);
  const [error, setError] = useState("");
  useEscape(onBack);

  useEffect(() => {
    if (!heldFor(userId)) return setHeld([]);
    let current = true;
    allOnPhone("bandSongs").then(
      (rows) => current && setHeld(rows.filter((item) => item.bandId === row.bandId && !item.aliasOf).map((item) => ({ ...item, song: songFromSent(item.song) }))),
      () => current && setHeld([]),
    );
    return () => {
      current = false;
    };
  }, [row.bandId, userId, phone]);

  return (
    <div className="shared-setlist-open" data-key={sharedKey(row)}>
      <BandSetlistView
        bandId={row.bandId}
        bandName={row.bandName}
        setlist={row.setlist}
        songs={held}
        packs={{}}
        gig={undefined}
        busy={false}
        onDownload={() => {}}
        onBack={onBack}
        onCodeError={(caught) => setError(message(caught))}
      />
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
