import { useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type KeyboardEvent } from "react";
import { plural } from "./band-library";
import { bandSongRef, songFromSent } from "./band-library-model";
import { BandSetlistView } from "./band-setlist-view";
import { message } from "./bands-sheet";
import { CloseMark } from "./close-mark";
import { PRIVACY_HREF } from "./data-kinds";
import { GigSong } from "./gig-plan";
import { useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { useMetronome } from "./metronome-view";
import type { Notation } from "./music";
import type { SheetEdit } from "./quick-edit-model";
import { allOnPhone, heldFor, onPhoneChange, phoneGeneration, type CachedBandSong, type SharedSetlist } from "./phone-db";
import { songHref, type TabName } from "./route";
import { groupedSongs, keyName, matchingSetlists, NO_CHIPS } from "./search";
import { SearchBox, SearchChips } from "./search-box";
import type { BuilderTarget, SetlistBuilder as Builder } from "./setlist-builder";
import { SetlistRuntimeTotal } from "./setlist-runtime-total";
import { sharedByLine, useSharedSetlists } from "./shared-setlists";
import "./setlist-builder.css";
import { LeadSheet } from "./sheet";
import { SongSearch } from "./song-search";
import { SongStartPanel } from "./song-start";
import { CopyNote, SongRowText } from "./song-row";
import { hasTiming } from "./song-version";
import { songByRef } from "./storage";
import type { Library, Setlist, Song, SongRef } from "./types";

const TABS: [TabName, string][] = [
  ["songs", "My Songs"],
  ["setlists", "Setlists"],
  ["bands", "Bands"],
];

export function Tabs({ tab }: { tab: TabName }) {
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const at = TABS.findIndex(([name]) => name === tab);
    const [next] = TABS[(at + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    document.getElementById(`tab-${next}`)?.focus();
    window.location.hash = `#/${next}`;
  };
  return (
    <div className="tabs" role="tablist" aria-label="Library" onKeyDown={onKey}>
      {TABS.map(([name, label]) => (
        <Tab key={name} name={name} selected={tab === name}>
          {label}
        </Tab>
      ))}
    </div>
  );
}

function Tab({ name, selected, children }: { name: TabName; selected: boolean; children: string }) {
  return (
    <a
      href={`#/${name}`}
      id={`tab-${name}`}
      role="tab"
      aria-selected={selected}
      aria-controls="sheet-scroll"
      tabIndex={selected ? 0 : -1}
      className={selected ? "tab is-selected" : "tab"}
    >
      {children}
    </a>
  );
}

export function SongBody({
  library,
  songRef,
  scale,
  semitones,
  notation,
  metronome,
  onPaste,
  onLearn,
  onBpm,
  edit,
}: {
  library: Library;
  songRef: SongRef;
  scale: number;
  semitones: number;
  notation: Notation;
  metronome: ReturnType<typeof useMetronome>;
  onPaste: (text: string) => void;
  onLearn: () => void;
  onBpm: (bpm: number) => void;
  edit?: SheetEdit;
}) {
  const song = songByRef(library.songs, songRef);
  if (!song) {
    return (
      <div className="missing">
        <p>That song isn&apos;t in this library.</p>
        <a href="#/songs">Back to My Songs</a>
      </div>
    );
  }
  return (
    <>
      <CopyNote copy={song.copy} />
      <SongStartPanel song={song} onPaste={onPaste} onLearn={onLearn} onBpm={onBpm} />
      <LeadSheet song={song} scale={scale} semitones={semitones} notation={notation} metronome={metronome} edit={edit} />
    </>
  );
}

/**
 * This phone's songs, and while searching, the band songs this phone holds too, grouped by where they live. Nothing
 * here asks the server, and nothing here writes. Signed in, only band data this account saved shows, so another
 * account's never does. Each change to the phone's band data reads it again, so a sign-out that clears the phone
 * empties open results too.
 */
/** `onAdd` and `onImport` are there only while signed in. Files dragged onto the page go to `onImport`. */
export function SongList({ songs, userId, onAdd, onImport }: { songs: Song[]; userId: string | null; onAdd?: () => void; onImport?: (files: File[]) => void }) {
  const [query, setQuery] = useState("");
  const [chips, setChips] = useState(NO_CHIPS);
  const [held, setHeld] = useState<CachedBandSong[]>([]);
  const [open, setOpen] = useState<CachedBandSong | null>(null);
  const searching = query !== "" || chips.key !== null || chips.band !== null || chips.timed;

  const phone = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);

  useEffect(() => {
    if (!searching || (userId && !heldFor(userId))) return setHeld([]);
    let current = true;
    allOnPhone("bandSongs").then(
      (rows) => current && setHeld(rows.map((item) => ({ ...item, song: songFromSent(item.song) }))),
      () => current && setHeld([]),
    );
    return () => {
      current = false;
    };
  }, [searching, userId, phone]);

  // Signed out there is no listener, so a drag does nothing the page did not do before.
  useEffect(() => {
    if (!onImport) return;
    const over = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length === 0) return;
      event.preventDefault();
      onImport(files);
    };
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("drop", drop);
    };
  }, [onImport]);

  if (open) {
    return (
      <div className="search-open" data-ref={bandSongRef(open.bandId, open.songId)}>
        <GigSong bandId={open.bandId} item={{ ...open, bandTiming: null }} onBack={() => setOpen(null)} />
      </div>
    );
  }

  const listed = held.filter((item) => !item.aliasOf);
  const heldByRef = new Map(listed.map((item) => [bandSongRef(item.bandId, item.songId), item]));
  const bandSongs = listed.map((item): Song => ({ ...item.song, ref: bandSongRef(item.bandId, item.songId), id: 0 }));
  const bands = new Map(listed.map((item) => [item.bandId, item.bandName]));
  const keys = [...new Set([...songs, ...bandSongs].map(keyName))].sort();
  const row = (song: Song) => {
    const band = heldByRef.get(song.ref);
    return (
      <li key={song.ref}>
        {band ? (
          <button type="button" className="song-row" onClick={() => setOpen(band)}>
            <SongRowText song={song} chip />
          </button>
        ) : (
          <a className="song-row" href={songHref(song.id, "songs")}>
            <SongRowText song={song} chip />
          </a>
        )}
      </li>
    );
  };
  const groups = searching ? groupedSongs([...songs, ...bandSongs], bands, query, chips, hasTiming) : [];
  return (
    <>
      <SearchBox label="Search songs" value={query} onChange={setQuery} />
      {onAdd && !searching ? (
        <>
          <div className="song-list-actions">
            <button type="button" className="song-list-add" onClick={onAdd}>
              + Add a song
            </button>
            {onImport ? (
              <button type="button" className="song-list-add" onClick={() => onImport([])}>
                Import files
              </button>
            ) : null}
          </div>
          <SongSearch songs={songs} />
        </>
      ) : null}
      {searching ? <SearchChips keys={keys} bands={bands} chips={chips} onChange={setChips} /> : null}
      {!searching ? (
        <ul className="song-list">{songs.map(row)}</ul>
      ) : groups.length === 0 ? (
        <p className="search-empty" role="status">
          {query.trim() ? `Nothing matches "${query.trim()}"` : "Nothing matches"}
        </p>
      ) : (
        groups.map((group, index) => (
          <section key={index} className="search-group" aria-label={group.label}>
            <h2 className="search-group-head">{group.label}</h2>
            <ul className="song-list">{group.songs.map(row)}</ul>
          </section>
        ))
      )}
      <a className="privacy-link" href={PRIVACY_HREF}>
        Privacy
      </a>
    </>
  );
}

type BuilderProps = ComponentProps<typeof Builder>;

/** The builder loads on the first tap, so the main script keeps its size. The service worker holds every built file, so it opens offline too. */
const SetlistBuilder = lazySheet<BuilderProps>(
  () => import("./setlist-builder").then((module) => module.SetlistBuilder),
  (props) => <BuilderNote {...props} failed />,
  (props) => <BuilderNote {...props} failed={false} />,
);

const MESSAGES = {
  notLoaded: "The setlist builder couldn't load. Check your connection and try again.",
  opening: "Opening the setlist builder…",
  newSetlist: "New setlist",
  close: "Close",
};

/** Stands where the builder will be: while its code is on its way, or `failed` once it cannot load. */
function BuilderNote({ target, setlists, onClose, failed }: BuilderProps & { failed: boolean }) {
  const titleId = useId();
  useEscape(onClose);
  const heading = target.kind === "edit" ? (setlists.find((setlist) => setlist.id === target.id)?.name ?? MESSAGES.newSetlist) : MESSAGES.newSetlist;
  return (
    <div className="account-backdrop" onClick={onClose}>
      <section
        className={failed ? "setlist-builder" : "setlist-builder-wait"}
        role={failed ? "alertdialog" : undefined}
        aria-modal={failed || undefined}
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="account-top">
          <h2 id={titleId}>{heading}</h2>
          <button type="button" className="account-close" aria-label={MESSAGES.close} onClick={onClose}>
            <CloseMark />
          </button>
        </header>
        <p className={failed ? "account-error" : undefined} role={failed ? "alert" : "status"}>
          {failed ? MESSAGES.notLoaded : MESSAGES.opening}
        </p>
      </section>
    </div>
  );
}

const SHARED = {
  mine: "Mine",
  heading: "Shared with me",
  empty: "Nothing shared with you yet. A setlist a band of yours shares, or one a friend sends you, shows here.",
  friendCopy: "Your copy is under Mine, where you can change it.",
  noMatch: "No shared setlists match.",
  offline: "No signal. These are the shared setlists saved on this phone.",
};

const sharedKey = (row: SharedSetlist) => `${row.bandId}/${row.setlist.setlistId}`;

/** A shared row matches a search by its name, its band or who shared it. */
const sharedMatches = (row: SharedSetlist, query: string) => {
  const words = query.trim().toLowerCase();
  return !words || [row.setlist.name, row.bandName, row.setlist.sharedByName].some((text) => text.toLowerCase().includes(words));
};

/** Who sent a kept friend setlist (`copy.from`), or "" for one of this phone's own. */
const fromName = (setlist: Setlist) => setlist.copy?.from?.name ?? "";
const friendKey = (setlist: Setlist) => `friend/${setlist.id}`;

/**
 * The friend setlists this phone kept, by friend, then by name. Each stays in Mine, which edits it, and Shared with me
 * lists it read-only, "From Dana".
 */
const friendSetlists = (setlists: Setlist[]) =>
  setlists.filter((setlist) => fromName(setlist) !== "").sort((a, b) => fromName(a).localeCompare(fromName(b)) || a.name.localeCompare(b.name) || a.id - b.id);

const friendMatches = (setlist: Setlist, query: string) => {
  const words = query.trim().toLowerCase();
  return !words || [setlist.name, fromName(setlist)].some((text) => text.toLowerCase().includes(words));
};

/** A friend's setlist opened from Shared with me: read-only, with Live. The copy under Mine is the one that changes. */
function FriendSetlistOpen({ setlist, songs, onBack }: { setlist: Setlist; songs: Song[]; onBack: () => void }) {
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
        <p className="account-note">{SHARED.friendCopy}</p>
        <SetlistRuntimeTotal refs={setlist.songRefs} songs={songs} />
        {count === 0 ? (
          <p className="account-note">No songs in this setlist yet.</p>
        ) : (
          <ol className="band-setlist-songs">
            {setlist.songRefs.map((ref, index) => {
              const song = songByRef(songs, ref);
              return (
                <li key={`${ref}-${index}`}>
                  {song ? (
                    <span className="song-row-lines">
                      <SongRowText song={song} facts titleClass="band-library-name" />
                    </span>
                  ) : (
                    <span className="band-library-name">Missing from this library</span>
                  )}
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

/** A band setlist opened from Shared with me: read-only, its songs read from the phone, Live and Show code, and no Edit. */
function SharedSetlistOpen({ row, userId, onBack }: { row: SharedSetlist; userId: string; onBack: () => void }) {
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

/** Shared with me: each band setlist this account can see, saved on the phone, labeled with who shared it. Nothing here edits. */
function SharedSetlists({
  userId,
  rows,
  friends,
  ready,
  offline,
  query,
  onOpen,
  onOpenFriend,
}: {
  userId: string;
  rows: SharedSetlist[];
  friends: Setlist[];
  ready: boolean;
  offline: boolean;
  query: string;
  onOpen: (row: SharedSetlist) => void;
  onOpenFriend: (setlist: Setlist) => void;
}) {
  const headId = useId();
  const shown = rows.filter((row) => sharedMatches(row, query));
  const friendsShown = friends.filter((setlist) => friendMatches(setlist, query));
  return (
    <section className="shared-setlists" aria-labelledby={headId} data-ready={ready}>
      <h2 id={headId} className="setlists-part-head">
        {SHARED.heading}
      </h2>
      {offline ? (
        <p className="shared-setlists-note" role="status">
          {SHARED.offline}
        </p>
      ) : null}
      {!ready ? null : rows.length + friends.length === 0 ? (
        <p className="search-empty shared-setlists-empty">{SHARED.empty}</p>
      ) : shown.length + friendsShown.length === 0 ? (
        <p className="search-empty">{SHARED.noMatch}</p>
      ) : (
        <ul className="song-list">
          {shown.map((row) => {
            const by = sharedByLine(row, userId);
            const count = plural(row.setlist.songIds.length, "song");
            return (
              <li key={sharedKey(row)}>
                <button
                  type="button"
                  className="song-row shared-setlist-row"
                  data-key={sharedKey(row)}
                  data-name={row.setlist.name}
                  aria-label={`${row.setlist.name}, ${count}, ${by}`}
                  onClick={() => onOpen(row)}
                >
                  <span className="song-title">{row.setlist.name}</span>
                  <span className="song-artist shared-setlist-count">{count}</span>
                  <span className="song-meta shared-setlist-by">{by}</span>
                </button>
              </li>
            );
          })}
          {friendsShown.map((setlist) => {
            const by = `From ${fromName(setlist)}`;
            const count = plural(setlist.songRefs.length, "song");
            return (
              <li key={friendKey(setlist)}>
                <button
                  type="button"
                  className="song-row shared-setlist-row"
                  data-key={friendKey(setlist)}
                  data-name={setlist.name}
                  aria-label={`${setlist.name}, ${count}, ${by}`}
                  onClick={() => onOpenFriend(setlist)}
                >
                  <span className="song-title">{setlist.name}</span>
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

/**
 * Mine: this phone's setlists, which the builder edits. Signed in (`userId`), Shared with me follows. `onShowCode` is
 * there only while signed in, since a code is made on the server.
 */
export function SetlistList({ setlists, songs, onShowCode, userId = null }: { setlists: Setlist[]; songs: Song[]; onShowCode?: (setlist: Setlist) => void; userId?: string | null }) {
  const [query, setQuery] = useState("");
  const [builder, setBuilder] = useState<BuilderTarget | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const newBtnRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const mineHeadId = useId();
  const shared = useSharedSetlists(userId);
  const shown = matchingSetlists(setlists, songs, query);
  // A row that leaves the phone (its band left, another account signed in) closes its view too.
  const openRow = userId && opened ? shared.rows.find((row) => sharedKey(row) === opened) : undefined;
  const friends = userId ? friendSetlists(setlists) : [];
  const openFriend = opened ? friends.find((setlist) => friendKey(setlist) === opened) : undefined;

  const closeShared = () => {
    const key = opened;
    setOpened(null);
    requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>(".shared-setlist-row")].find((el) => el.dataset.key === key);
      (row ?? newBtnRef.current)?.focus();
    });
  };

  if (openRow && userId) return <SharedSetlistOpen row={openRow} userId={userId} onBack={closeShared} />;
  if (openFriend) return <FriendSetlistOpen setlist={openFriend} songs={songs} onBack={closeShared} />;

  const openBuilder = (target: BuilderTarget, trigger: HTMLElement | null) => {
    returnFocusRef.current = trigger;
    setBuilder(target);
  };

  const closeBuilder = () => {
    const target = returnFocusRef.current;
    setBuilder(null);
    requestAnimationFrame(() => {
      if (document.querySelector("[role=dialog]")) return;
      if (target && target.isConnected) target.focus();
      else newBtnRef.current?.focus();
    });
  };

  return (
    <>
      <SearchBox label="Search setlists" value={query} onChange={setQuery} />
      <div className="setlists-actions">
        <button
          ref={newBtnRef}
          type="button"
          className="setlists-new-btn"
          onClick={(event) => openBuilder({ kind: "new" }, event.currentTarget)}
        >
          + New setlist
        </button>
      </div>
      <div className="setlists-mine" aria-labelledby={userId ? mineHeadId : undefined} role={userId ? "region" : undefined}>
      {userId ? (
        <h2 id={mineHeadId} className="setlists-part-head">
          {SHARED.mine}
        </h2>
      ) : null}
      {query && shown.length === 0 ? (
        <p className="search-empty" role="status">No setlists match.</p>
      ) : setlists.length === 0 ? (
        <p className="search-empty" role="status">No setlists yet.</p>
      ) : (
        <div className="setlists">
          {shown.map((setlist) => (
            <section key={setlist.id} className="setlist" aria-label={setlist.name}>
              <div className="setlist-head">
                <h2>
                  <button
                    type="button"
                    className="setlist-name-btn"
                    onClick={(event) => openBuilder({ kind: "edit", id: setlist.id }, event.currentTarget)}
                  >
                    {setlist.name}
                  </button>
                </h2>
                <a className="live-launch" href={`#/live/${setlist.id}/0`}>
                  Live
                </a>
              </div>
              {setlist.copy?.from ? <p className="setlist-from">From {setlist.copy.from.name}</p> : null}
              <SetlistRuntimeTotal refs={setlist.songRefs} songs={songs} />
              {setlist.songRefs.length === 0 ? (
                <p className="setlist-empty">This setlist is empty.</p>
              ) : (
                <ol>
                  {setlist.songRefs.map((ref, index) => {
                    const song = songByRef(songs, ref);
                    return (
                      <li key={`${setlist.id}-${ref}-${index}`}>
                        {song ? (
                          <a className="song-row setlist-row" href={songHref(song.id, "setlists")}>
                            <span className="setlist-num">{index + 1}</span>
                            <span className="setlist-copy">
                              <SongRowText song={song} facts />
                            </span>
                          </a>
                        ) : (
                          <div className="song-row setlist-row">
                            <span className="setlist-num">{index + 1}</span>
                            <span className="song-artist">Missing from this library</span>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          ))}
        </div>
      )}
      </div>
      {userId ? <SharedSetlists userId={userId} rows={shared.rows} friends={friends} ready={shared.ready} offline={shared.offline} query={query} onOpen={(row) => setOpened(sharedKey(row))} onOpenFriend={(setlist) => setOpened(friendKey(setlist))} /> : null}
      {builder ? (
        <SetlistBuilder
          target={builder}
          setlists={setlists}
          songs={songs}
          onShowCode={onShowCode}
          onCreated={(id) => setBuilder({ kind: "edit", id })}
          onClose={closeBuilder}
        />
      ) : null}
    </>
  );
}
