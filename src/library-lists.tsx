import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { ADD_WORDS, addToBand, BLOCKED_WORDS, linkedBands, linkedRows, ownSongBehind, settleBand, shownInMine, unlinkBand, unlinkRow, useAdds, useMyBands } from "./band-add";
import { BandSongMenu, CHOICES, LIBRARY_MESSAGES, ShareQuestion, shareSongWithBand } from "./band-library";
import { removeWords } from "./band-setlists";
import { bandSongRef, songFromSent, type BandSong, type WireBandLibrary } from "./band-library-model";
import type { BandSummary } from "./bands-model";
import { unreachable } from "./bands-sheet";
import { newMsgId } from "./chat-model";
import { CloseMark } from "./close-mark";
import { PRIVACY_HREF } from "./data-kinds";
import { GigSong } from "./gig-plan";
import { HoldConfirm, HoldMenu, HoldTip, useHoldMenu, type HoldItem } from "./hold-menu";
import { useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { useMetronome } from "./metronome-view";
import type { Notation } from "./music";
import type { SheetEdit } from "./quick-edit-model";
import { useSavedLinks } from "./saved-links";
import { allOnPhone, heldFor, holdBandSongs, holdSharedSetlists, keepBandsOnPhone, fromName, onPhoneChange, phoneGeneration, sharedSetlistsOnPhone, type CachedBandSong, type SharedSetlist } from "./phone-db";
import { bandMenuHref, closeFriendSetlist, openBandSetlist, openFriendSetlist, overlayOpen, parseHash, screenHash, setlistsHref, songHref, type SetlistMark } from "./route";
import { groupedSongs, keyName, matchingSetlists, NO_CHIPS } from "./search";
import { SearchBox, SearchChips } from "./search-box";
import type { BuilderTarget, SetlistBuilder as Builder } from "./setlist-builder";
import { codeOffer } from "./setlist-code-model";
import { heldSongHref, setlistSong, useHeldBandSongs } from "./setlist-band-songs";
import { SetlistRuntimeTotal } from "./setlist-runtime-total";
import type { ShareChoice } from "./share-rule";
import type { SharedByMeSheet as SharedByMe } from "./shared-by-me";
import type { SharedSetlistsArea as Area } from "./shared-setlists";
import { ApiError, api } from "./sign-in-methods";
import "./setlist-builder.css";
import { LeadSheet } from "./sheet";
import type { SongEdit } from "./song-editor-loader";
import { SetlistPicker } from "./setlist-picker";
import { SongSearch } from "./song-search";
import { SongStartPanel } from "./song-start";
import { songsInOrder } from "./song-order";
import { CopyNote, SongRowText } from "./song-row";
import { hasTiming } from "./song-version";
import { backupCaughtUp, isBuiltInSetlist, isSavedLink, madeHere, removeOwnSetlist, removeOwnSong, removeSavedLinks, songByRef } from "./storage";
import type { Library, Setlist, Song, SongRef } from "./types";
import { read } from "./within";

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
 * This phone's songs, and while searching, the band songs this phone holds too, grouped by where they live. The list
 * asks the server nothing and writes nothing; only a row's hold menu does, as its choices say. Signed in, only band
 * data this account saved shows, so another
 * account's never does. Each change to the phone's band data reads it again, so a sign-out that clears the phone
 * empties open results too.
 */
/**
 * `onEdit` opens the song editor ("+ Add a song" only while signed in). `onSend` gives a song's Send to a friend, or
 * none. `onImport` is there only while signed in; files dragged onto the page go to it. `onSignIn` is there only while
 * nobody is signed in on this phone (`owner` null, not merely no `/api/me` answer yet); it is offered where
 * "+ Add a song" would be, and under a search that finds nothing.
 */
export function SongList({ songs, userId, onEdit, onSend, onImport, onSignIn }: { songs: Song[]; userId: string | null; onEdit?: (edit: SongEdit) => void; onSend?: SendOf; onImport?: (files: File[]) => void; onSignIn?: () => void }) {
  const onAdd = userId && onEdit ? () => onEdit("new") : undefined;
  const [said, setSaid] = useState("");
  const bandRows = useBandRows(userId);
  const [query, setQuery] = useState("");
  const [chips, setChips] = useState(NO_CHIPS);
  const [held, setHeld] = useState<CachedBandSong[]>([]);
  const [openRef, setOpenRef] = useState<SongRef | null>(null);
  useSavedLinks(userId);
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

  // A tapped result has its own address over the results, so the phone's Back, Escape and the menu's My Songs leave it.
  // It shows while the phone holds the song. A reload drops the search, so there the address shows My Songs.
  const heldHref = (ref: SongRef | null) => `#/songs?open=${ref}`;
  const open = screenHash(window.location.hash) === heldHref(openRef) && held.find((item) => bandSongRef(item.bandId, item.songId) === openRef);
  const openHeld = (ref: SongRef) => {
    setOpenRef(ref);
    // After a reload the address may already be this song's. Put the results under it first, so Back always has them.
    history.replaceState(null, "", "#/songs");
    window.location.hash = heldHref(ref);
  };
  useEscape(() => {
    if (open && !overlayOpen()) history.back();
  });

  if (open) {
    return (
      <div className="search-open" data-ref={openRef}>
        <GigSong bandId={open.bandId} item={{ ...open, bandTiming: null }} />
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
    const menu = { userId, rows: bandRows.rows, load: bandRows.load, notify: setSaid };
    return band ? <HeldBandRow key={song.ref} song={song} held={band} onOpen={() => openHeld(song.ref)} {...menu} /> : <SongRow key={song.ref} song={song} onEdit={onEdit} onSend={onSend} {...menu} />;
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
      {onSignIn && !searching ? <SignInToAdd words={SIGN_IN.add} onSignIn={onSignIn} /> : null}
      {searching ? <SearchChips keys={keys} bands={bands} chips={chips} onChange={setChips} /> : null}
      <p className="song-list-note" role="status">
        {said}
      </p>
      <HoldTip rows={searching ? groups.length : songs.length} />
      {!searching ? (
        <ul className="song-list">{songsInOrder(songs).map(row)}</ul>
      ) : groups.length === 0 ? (
        <>
          <p className="search-empty" role="status">
            {query.trim() ? `Nothing matches "${query.trim()}"` : "Nothing matches"}
          </p>
          {onSignIn ? <SignInToAdd words={SIGN_IN.notFound} onSignIn={onSignIn} /> : null}
        </>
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

const SIGN_IN = {
  add: "Sign in to add songs",
  notFound: "Sign in to add songs you don't see.",
  button: "Sign in",
};

/** Signed out, where "+ Add a song" would be: adding stays signed-in only, so this says how. */
function SignInToAdd({ words, onSignIn }: { words: string; onSignIn: () => void }) {
  return (
    <p className="shared-setlists-note songs-sign-in">
      {words}{" "}
      <button type="button" className="account-link" onClick={onSignIn}>
        {SIGN_IN.button}
      </button>
    </p>
  );
}

/** Send to a friend for a song, or none (signed out, or a song that can't be sent): src/send-song.tsx `useSendSong`. */
type SendOf = (song: Song) => (() => void) | undefined;

/** A band song row of the bands this account is in, as the server last gave it, with its band. */
type BandRow = { band: { bandId: string; name: string }; item: BandSong };

/** The rows the last read found, for one account: a menu opened again shows them at once. */
let bandRowsSeen: { userId: string; rows: BandRow[] } | null = null;

/**
 * Every band song of the bands `userId` is in, read when a hold menu opens (`load`), so My Songs knows which of its
 * songs a band holds (Stop sharing, and Delete's words) and who shared a band song search found. Signed out, none.
 * With no signal the rows read before stay. A read begun for another account never lands.
 */
function useBandRows(userId: string | null) {
  const [seen, setSeen] = useState(bandRowsSeen);
  const who = useRef(userId);
  useEffect(() => {
    who.current = userId;
  }, [userId]);
  const asked = useRef(0);
  const load = useCallback(() => {
    if (!userId) return;
    const ask = ++asked.current;
    const rows = async () => {
      const { bands } = await read<{ bands: BandSummary[] }>("/api/bands");
      const libraries = await Promise.all(bands.map((band) => read<WireBandLibrary>("/api/bands/library", { bandId: band.bandId }).then((library) => ({ band, library }))));
      return libraries.flatMap(({ band, library }) => library.songs.map((row): BandRow => ({ band: { bandId: band.bandId, name: band.name }, item: { ...row, song: songFromSent(row.song) } })));
    };
    rows().then(
      (next) => {
        if (ask !== asked.current || who.current !== userId) return;
        bandRowsSeen = { userId, rows: next };
        setSeen(bandRowsSeen);
      },
      () => undefined,
    );
  }, [userId]);
  return { rows: userId && seen?.userId === userId ? seen.rows : [], load };
}

/** A My Songs row's hold menu, in the words of the setlist menu below (`HOLD`) where they say the same thing. */
const SONG_HOLD = {
  addToSetlist: "Add to setlist",
  shareToBand: "Share to band",
  send: "Send to a friend",
  edit: "Edit",
  delete: "Delete",
  removeLink: "Remove link",
  // The song editor's Delete words (src/song-editor.tsx DeleteSong).
  deleteAsk: (title: string) => `Delete ${title}? It leaves My Songs and your setlists.`,
  deleteFailed: "This phone couldn't delete the song. Try again.",
  deleted: (title: string) => `Deleted ${title}.`,
  removeAsk: (title: string) => `Remove the link to ${title}? It leaves My Songs and your setlists.`,
  removeFailed: "This phone couldn't remove the link. Try again.",
  removed: (title: string) => `Removed the link to ${title}.`,
  pickBand: (title: string) => `Share ${title} with which band?`,
  bandsLoading: "Loading your bands…",
  bandsOffline: "Couldn't load your bands. Check your connection and try again.",
  noBands: "You're not in a band yet. Start or join one under Bands.",
  shareAsk: (title: string, band: string, as: string) => `Share ${title} with ${band} as ${as}?`,
  sharing: "Sharing…",
  shareSignedOut: "You're signed out. Sign in and try again.",
  shareOffline: "Couldn't share right now. Check your connection and try again.",
  shareOther: "Couldn't share right now. Try again.",
  stopped: (title: string, bands: string) => `Stopped sharing ${title} with ${bands}.`,
  cancel: "Cancel",
};

/** Why a Share to band did not land. It goes through `read()`: no answer within READ_TIMEOUT_MS reads as no signal. */
function shareWords(caught: unknown) {
  if (!(caught instanceof ApiError)) return SONG_HOLD.shareOther;
  if (caught.status === 401) return SONG_HOLD.shareSignedOut;
  if (caught.status === 0 || caught.status >= 500 || caught.reason === "offline") return SONG_HOLD.shareOffline;
  return LIBRARY_MESSAGES[caught.reason] ?? SONG_HOLD.shareOther;
}

/**
 * Opens the song editor on `song` from My Songs: the song page first, then the editor. App puts its sheets away on each
 * new page and names the page after that, so the editor opens once the title names the song.
 */
function editOnSongPage(song: Song, onEdit: (edit: SongEdit) => void) {
  window.location.hash = songHref(song.id, "songs");
  const end = Date.now() + 5000;
  const wait = () => {
    const route = parseHash(window.location.hash);
    if (route.name !== "song" || route.id !== song.id) return;
    if (document.title.startsWith(`${song.title} — `)) return onEdit("chart");
    if (Date.now() < end) window.setTimeout(wait, 30);
  };
  window.setTimeout(wait, 0);
}

type RowMenu = { userId: string | null; rows: BandRow[]; load: () => void; notify: (said: string) => void };
type SongMenuProps = RowMenu & { song: Song; onEdit?: (edit: SongEdit) => void; onSend?: SendOf };

/** A My Songs row: a tap opens the song as before, a hold (or the menu key, or a right-click) opens its menu. */
function SongRow(props: SongMenuProps) {
  const { song, load } = props;
  const { open, setRow, row, rowNode, close, dismiss } = useHoldMenu<HTMLAnchorElement>();
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  return (
    <li className="hold-menu-anchor">
      <a
        ref={setRow}
        className="song-row hold-menu-row"
        href={songHref(song.id, "songs")}
        {...row}
        onClick={(event) => {
          if (!open) return;
          event.preventDefault();
          close();
        }}
      >
        <SongRowText song={song} chip />
      </a>
      {open ? <SongMenu {...props} row={rowNode} close={close} dismiss={dismiss} /> : null}
    </li>
  );
}

type Step =
  | { name: "items" | "pick" | "band" | "delete" | "remove" }
  | { name: "ask"; band: BandSummary }
  | { name: "share"; band: BandSummary; choice: ShareChoice };

/**
 * The open menu of a My Songs row; its steps start over each time it opens. Add to setlist adds by reference
 * (src/setlist-picker.tsx). Signed in: Share to band picks a band, then asks Private or Public; Send to a friend opens
 * the send sheet. A band's copy of the song is the band's: Stop sharing is on the band song. Edit and Delete only on a
 * song the player made; Delete asks first and leaves the phone at once. A friend's saved link is read-only: Add to
 * setlist and Remove link. A share with no signal, no answer or a refusal says so, and Try again sends it under the
 * same id.
 */
function SongMenu({ song, userId, load, notify, onEdit, onSend, row, close, dismiss }: SongMenuProps & { row: () => HTMLElement | null; close: () => void; dismiss: () => void }) {
  const [step, setStep] = useState<Step>({ name: "items" });
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  /** One share per menu: a retry names the same share, so the band gets it once. */
  const shareId = useRef(newMsgId());
  const title = song.title;
  const own = madeHere(song);
  const send = onSend?.(song);

  const items: HoldItem[] = isSavedLink(song)
    ? [
        { label: SONG_HOLD.addToSetlist, onPick: () => setStep({ name: "pick" }) },
        { label: SONG_HOLD.removeLink, danger: true, onPick: () => setStep({ name: "remove" }) },
      ]
    : [
        { label: SONG_HOLD.addToSetlist, onPick: () => setStep({ name: "pick" }) },
        ...(userId && song.copy?.canSendOn !== false ? [{ label: SONG_HOLD.shareToBand, onPick: () => setStep({ name: "band" }) }] : []),
        ...(send
          ? [
              {
                label: SONG_HOLD.send,
                onPick: () => {
                  dismiss();
                  send();
                },
              },
            ]
          : []),
        ...(own && onEdit
          ? [
              {
                label: SONG_HOLD.edit,
                onPick: () => {
                  dismiss();
                  editOnSongPage(song, onEdit);
                },
              },
            ]
          : []),
        ...(own ? [{ label: SONG_HOLD.delete, danger: true, onPick: () => setStep({ name: "delete" }) }] : []),
      ];

  /** One run at a time: a second tap before `busy` paints sends nothing. */
  const once = async (work: () => Promise<void>, words: (caught: unknown) => string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem("");
    try {
      await work();
    } catch (caught) {
      setProblem(words(caught));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const done = (said: string) => {
    close();
    notify(said);
    load();
  };
  const share = (band: BandSummary, choice: ShareChoice) => {
    setStep({ name: "share", band, choice });
    void once(async () => done(await shareSongWithBand(band, song, choice, read, shareId.current)), shareWords);
  };
  const remove = () => {
    if (!removeOwnSong(song.id)) return setProblem(SONG_HOLD.deleteFailed);
    dismiss();
    notify(SONG_HOLD.deleted(title));
  };
  const removeLink = () => {
    if (!song.copy || !removeSavedLinks(new Set([song.copy.id]))) return setProblem(SONG_HOLD.removeFailed);
    dismiss();
    notify(SONG_HOLD.removed(title));
  };

  const panel =
    step.name === "pick" ? (
      <SetlistPicker songRef={song.ref} title={title} onDone={(said) => { close(); notify(said); }} onCancel={close} />
    ) : step.name === "band" && userId ? (
      <BandPick userId={userId} title={title} onPick={(band) => setStep({ name: "ask", band })} onCancel={close} />
    ) : step.name === "ask" ? (
      <ShareQuestion what={title} band={step.band.name} busy={false} onShare={(choice) => share(step.band, choice)} onCancel={close} />
    ) : step.name === "share" ? (
      <HoldConfirm
        ask={SONG_HOLD.shareAsk(title, step.band.name, CHOICES[step.choice].label)}
        yes={busy ? SONG_HOLD.sharing : HOLD.tryAgain}
        busy={busy}
        problem={problem}
        onYes={() => share(step.band, step.choice)}
        onCancel={close}
      />
    ) : step.name === "delete" ? (
      <HoldConfirm ask={SONG_HOLD.deleteAsk(title)} yes={SONG_HOLD.delete} problem={problem} onYes={remove} onCancel={close} />
    ) : step.name === "remove" ? (
      <HoldConfirm ask={SONG_HOLD.removeAsk(title)} yes={SONG_HOLD.removeLink} problem={problem} onYes={removeLink} onCancel={close} />
    ) : undefined;

  return <HoldMenu label={title} items={items} panel={panel} row={row} onClose={close} />;
}

/** Share to band's first step: the bands this account is in. */
function BandPick({ userId, title, onPick, onCancel }: { userId: string; title: string; onPick: (band: BandSummary) => void; onCancel: () => void }) {
  const { bands, offline, again } = useMyBands(userId);
  return (
    <div className="hold-menu-panel">
      <p className="hold-menu-ask">{SONG_HOLD.pickBand(title)}</p>
      {bands ? (
        bands.length === 0 ? (
          <p className="hold-menu-ask">{SONG_HOLD.noBands}</p>
        ) : (
          bands.map((band) => (
            <button key={band.bandId} type="button" className="hold-menu-item" data-band={band.bandId} onClick={() => onPick(band)}>
              {band.name}
            </button>
          ))
        )
      ) : offline ? (
        <>
          <p className="account-error" role="alert">
            {SONG_HOLD.bandsOffline}
          </p>
          <button type="button" className="hold-menu-action" onClick={again}>
            {HOLD.tryAgain}
          </button>
        </>
      ) : (
        <p className="hold-menu-ask" role="status">
          {SONG_HOLD.bandsLoading}
        </p>
      )}
      <button type="button" className="hold-menu-action" onClick={onCancel}>
        {SONG_HOLD.cancel}
      </button>
    </div>
  );
}

/** A band song search found in My Songs: a tap opens it, a hold opens the Band Songs menu (src/band-library.tsx). */
function HeldBandRow({ song, held, onOpen, userId, rows, load, notify }: RowMenu & { song: Song; held: CachedBandSong; onOpen: () => void }) {
  const { open, setRow, row, tap, rowNode, close, dismiss } = useHoldMenu<HTMLButtonElement>();
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  const found = rows.find((item) => item.band.bandId === held.bandId && item.item.songId === held.songId)?.item;
  const item: BandSong = found ?? held;
  const band = { bandId: held.bandId, name: held.bandName };
  const stopped = () => {
    notify(SONG_HOLD.stopped(held.song.title, held.bandName));
    load();
  };
  return (
    <li className="hold-menu-anchor">
      <button ref={setRow} type="button" className="song-row hold-menu-row" {...row} onClick={tap(onOpen)}>
        <SongRowText song={song} chip />
      </button>
      {open ? <BandSongMenu item={item} band={band} me={userId} onOpenSong={onOpen} onStopped={stopped} notify={notify} row={rowNode} close={close} dismiss={dismiss} /> : null}
    </li>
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


/**
 * The friend setlists this phone kept, by friend, then by name. Each stays in Mine, which edits an older copy and opens a
 * saved link read-only, and Shared with me lists it read-only, "From Dana".
 */
const friendSetlists = (setlists: Setlist[]) =>
  setlists.filter((setlist) => fromName(setlist) !== "").sort((a, b) => fromName(a).localeCompare(fromName(b)) || a.name.localeCompare(b.name) || a.id - b.id);

/** By band, then by setlist name, so a band's setlists sit together. */
const sharedOrder = (a: SharedSetlist, b: SharedSetlist) => a.bandName.localeCompare(b.bandName) || a.setlist.name.localeCompare(b.setlist.name) || a.setlist.setlistId.localeCompare(b.setlist.setlistId);

/**
 * Saves on this phone each band setlist and band song this account can see now, so Shared with me and band Live work
 * with no signal, and drops every band the server no longer lists. Only reads the server. `alive` stops the writes once
 * the screen that asked is gone, so a sync begun for one account never writes after another signs in. Each library read
 * settles the setlists in Mine that are that band's (src/band-add.ts). A band they name that the server did not list is
 * asked for by itself, since only its own answer says this account is out. Returns the words for setlists that left a band.
 */
async function saveSharedSetlists(userId: string, alive: () => boolean, nameOf: (bandId: string) => string): Promise<string> {
  const asked = linkedRows(userId);
  const { bands } = await api<{ bands: BandSummary[] }>("/api/bands");
  if (!alive()) return "";
  const said: string[] = [];
  const unlisted = linkedBands(userId).filter((bandId) => !bands.some((band) => band.bandId === bandId));
  const names = new Map(unlisted.map((bandId) => [bandId, nameOf(bandId)]));
  if (heldFor(userId)) await keepBandsOnPhone(bands.map((band) => band.bandId));
  const libraries = await Promise.all(bands.map((band) => api<WireBandLibrary>("/api/bands/library", { bandId: band.bandId }).then((library) => ({ band, library }))));
  for (const { band, library } of libraries) {
    if (!alive()) return said.join(" ");
    await holdBandSongs(userId, band.bandId, band.name, library.songs, library.aliases ?? {});
    if (!alive()) return said.join(" ");
    await holdSharedSetlists(userId, band.bandId, band.name, library.setlists);
    if (!alive()) return said.join(" ");
    said.push(settleBand(userId, band, library, asked));
  }
  for (const [bandId, name] of names) {
    const out = await api("/api/bands/library", { bandId }).then(
      () => false,
      (caught: unknown) => caught instanceof ApiError && (caught.reason === "not-a-member" || caught.reason === "no-band"),
    );
    if (!alive()) break;
    if (out) said.push(unlinkBand(userId, { bandId, name }));
  }
  return said.filter(Boolean).join(" ");
}

/**
 * `judged`: the server has answered a sync begun for this account and this mark, and the rows read from the phone hold
 * what that sync wrote, so a mark no row matches is gone rather than not synced yet.
 */
type SharedState = { ready: boolean; judged: boolean; rows: SharedSetlist[]; offline: boolean; unlinked: string; refresh: () => void };

/**
 * The band setlists Shared with me shows for `userId`. The phone is the one owner of the rows: this reads them each
 * time the phone's band data changes (a sync, a band left, a sign-out), and a sync with the server writes them there.
 * With no signal the saved rows stay and `offline` says so. A new mark syncs again, since its band or setlist may be
 * newer than the last sync. So does the first backup to reach this phone, and an add that landed. `unlinked` holds the words
 * for setlists in Mine a sync found gone from their band, while this screen is up.
 */
function useSharedSetlists(userId: string | null, mark: SetlistMark | undefined): SharedState {
  const generation = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const [read, setRead] = useState<{ userId: string; generation: number; rows: SharedSetlist[] } | null>(null);
  const [answered, setAnswered] = useState<{ userId: string; markKey: string; generation: number } | null>(null);
  const [offline, setOffline] = useState<string | null>(null);
  const [unlinked, setUnlinked] = useState({ userId, words: "" });
  const [syncTick, setSyncTick] = useState(0);
  const caughtUp = backupCaughtUp();
  const { landed } = useAdds();
  const nameOf = useRef((_bandId: string): string => BAND.unnamed);
  nameOf.current = (bandId) => read?.rows.find((row) => row.bandId === bandId)?.bandName ?? BAND.unnamed;
  const markKey = mark ? `${mark.bandId}/${mark.setlistId ?? ""}` : "";

  useEffect(() => {
    // Signed out reads nothing: `mine` below shows no rows unless `read` is this account's.
    if (!userId) return;
    let live = true;
    sharedSetlistsOnPhone(userId).then(
      (rows) => live && setRead({ userId, generation, rows: [...rows].sort(sharedOrder) }),
      () => live && setRead({ userId, generation, rows: [] }),
    );
    return () => {
      live = false;
    };
  }, [userId, generation]);

  // On open, on a new mark, and again when the signal comes back. A sync replaces each band's rows, so a second one
  // adds no duplicate. A refusal is an answer too; no signal is not.
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const answer = () => live && setAnswered({ userId, markKey, generation: phoneGeneration() });
    const sync = () => {
      setOffline(null);
      const settled = (words: string) => {
        if (live && words) setUnlinked({ userId, words });
        answer();
      };
      saveSharedSetlists(userId, () => live, (bandId) => nameOf.current(bandId)).then(settled, (error: unknown) => {
        if (live && unreachable(error)) setOffline(userId);
        else answer();
      });
    };
    sync();
    window.addEventListener("online", sync);
    return () => {
      live = false;
      window.removeEventListener("online", sync);
    };
  }, [userId, syncTick, markKey, caughtUp, landed]);

  const mine = userId !== null && read?.userId === userId;
  const judged = mine && answered?.userId === userId && answered.markKey === markKey && read.generation >= answered.generation;
  return { ready: mine, judged, rows: mine ? read.rows : [], offline: userId !== null && offline === userId, unlinked: unlinked.userId === userId ? unlinked.words : "", refresh: () => setSyncTick((n) => n + 1) };
}

/** The words of a setlist in Mine that is a band's. */
const BAND = {
  unnamed: "your band",
  tag: (band: string) => `In ${band}`,
  adding: (band: string) => `Adding to ${band}…`,
  notYet: (band: string) => `Adding to ${band}. No answer yet.`,
  tryAgain: "Try again",
  blocked: (why: string) => `Can't be added: ${why}`,
  deleteAsk: (name: string, band: string) => `Delete ${name}? It is also ${band}'s setlist.`,
  deleteBoth: "Delete for the band too",
  deleting: "Deleting…",
  deleteMine: "Keep it in the band",
  cancel: "Cancel",
};

const SHARED = {
  mine: "Mine",
  heading: "Shared with me",
  notLoaded: "Shared with me couldn't load. Check your connection and try again.",
  opening: "Opening this setlist…",
  sharedByMe: "Shared by me",
  sharedByMeNotLoaded: "Shared by me couldn't load. Check your connection and try again.",
  sharedByMeOpening: "Opening Shared by me…",
  signIn: "Sign in to see the setlists your bands share.",
};

type SharedByMeProps = ComponentProps<typeof SharedByMe>;

const SharedByMeSheet = lazySheet<SharedByMeProps>(
  () => import("./shared-by-me").then((module) => module.SharedByMeSheet),
  (props) => <SharedByMeNote {...props} failed />,
  (props) => <SharedByMeNote {...props} failed={false} />,
);

function SharedByMeNote({ onClose, failed }: SharedByMeProps & { failed: boolean }) {
  const titleId = useId();
  useEscape(onClose);
  return (
    <div className="account-backdrop" onClick={onClose}>
      <section className="account-sheet shared-by-me-sheet" role={failed ? "alertdialog" : "dialog"} aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <header className="account-top">
          <h2 id={titleId}>{SHARED.sharedByMe}</h2>
          <button type="button" className="account-close" aria-label={MESSAGES.close} onClick={onClose}><CloseMark /></button>
        </header>
        <p className={failed ? "account-error" : "account-note"} role={failed ? "alert" : "status"}>{failed ? SHARED.sharedByMeNotLoaded : SHARED.sharedByMeOpening}</p>
      </section>
    </div>
  );
}

type AreaProps = ComponentProps<typeof Area>;

/** Shared with me loads after the page's first paint, so the main script keeps its size. The service worker holds every built file, so it opens offline too. */
const SharedSetlistsArea = lazySheet<AreaProps>(
  () => import("./shared-setlists").then((module) => module.SharedSetlistsArea),
  (props) => (props.open ? <SharedOpenNote {...props} failed /> : <SharedSectionNote failed />),
  (props) => (props.open ? <SharedOpenNote {...props} failed={false} /> : <SharedSectionNote failed={false} />),
);

/** Stands where Shared with me will be: while its code is on its way, or `failed` once it cannot load. */
function SharedSectionNote({ failed }: { failed: boolean }) {
  const headId = useId();
  return (
    <section className="shared-setlists" aria-labelledby={headId} data-ready={false}>
      <h2 id={headId} className="setlists-part-head">
        {SHARED.heading}
      </h2>
      {failed ? (
        <p className="account-error" role="alert">
          {SHARED.notLoaded}
        </p>
      ) : null}
    </section>
  );
}

const BACK_TO_SETLISTS = <a href="#/setlists">Back to Setlists</a>;

/** Stands where an opened shared setlist will be while its code is on its way or once it cannot load. */
function SharedOpenNote({ open, failed }: AreaProps & { failed: boolean }) {
  return (
    <div className="shared-setlist-open">
      <div className="band-setlist-view">
        <div className="band-setlist-top">
          <h3>{open?.kind === "band" ? open.row.setlist.name : open?.setlist.name}</h3>
        </div>
        <p className={failed ? "account-error" : "account-note"} role={failed ? "alert" : "status"}>
          {failed ? SHARED.notLoaded : SHARED.opening}
        </p>
        {failed ? (
          <p className="shared-setlists-note">{BACK_TO_SETLISTS}</p>
        ) : null}
      </div>
    </div>
  );
}

const HOLD = {
  edit: "Edit",
  live: "Live",
  showCode: "Show code",
  deleteSetlist: "Delete setlist",
  // The builder's words (src/setlist-builder.tsx MESSAGES), copied, since it exports none.
  deleteAsk: "Delete this setlist? Your songs stay in My Songs.",
  deleteYes: "Yes, delete",
  saveFailed: "This phone couldn't save the setlist. Free some space and try again.",
  tryAgain: "Try again",
};

type MineMenuProps = {
  setlist: Setlist;
  /** The band a linked setlist is in, by name. */
  bandName: string;
  userId: string | null;
  onEdit: (trigger: HTMLElement | null) => void;
  onShowCode?: (setlist: Setlist) => void;
  onDeleted: (fromBand: boolean) => void;
};

/**
 * A Mine row's head: its name (a tap edits) and Live, and the hold menu. The menu offers Edit, Live, Show code (signed
 * in, with songs) and Delete setlist (not for a built-in one). A friend's saved link is read-only: Live only. Edit on a
 * band's setlist opens it in its band, the one place it changes, and its code is made there too.
 */
function MineHead(props: MineMenuProps) {
  const { setlist, onEdit } = props;
  const { open, setRow, row, tap, rowNode, close, dismiss } = useHoldMenu<HTMLButtonElement>();
  return (
    <div className="setlist-head hold-menu-anchor">
      <h2>
        <button ref={setRow} type="button" className="setlist-name-btn hold-menu-row" {...row} onClick={tap((event) => onEdit(event.currentTarget))}>
          {setlist.name}
        </button>
      </h2>
      <a className="live-launch" href={`#/live/${setlist.id}/0`}>
        Live
      </a>
      {open ? <MineMenu {...props} row={rowNode} close={close} dismiss={dismiss} /> : null}
    </div>
  );
}

/**
 * The open menu of a Mine row; its steps start over each time it opens. Delete asks first, in the builder's words, and
 * leaves the phone at once, offline too. A band's setlist asks one question with three answers. Delete for the band too
 * leaves Mine only once the server took it out of the band; with no signal, no answer or a refusal it says so and
 * nothing goes.
 */
function MineMenu({
  setlist,
  bandName,
  userId,
  onEdit,
  onShowCode,
  onDeleted,
  row,
  close,
  dismiss,
}: MineMenuProps & { row: () => HTMLElement | null; close: () => void; dismiss: () => void }) {
  const [step, setStep] = useState<"items" | "delete">("items");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const link = setlist.band;

  const live = () => {
    dismiss();
    window.location.hash = `#/live/${setlist.id}/0`;
  };
  const items: HoldItem[] = isSavedLink(setlist)
    ? [{ label: HOLD.live, onPick: live }]
    : [
        {
          label: HOLD.edit,
          onPick: () => {
            dismiss();
            onEdit(row());
          },
        },
        { label: HOLD.live, onPick: live },
        ...(onShowCode && !link && codeOffer(setlist.songRefs.length, setlist.copy?.canSendOn !== false) === "show"
          ? [
              {
                label: HOLD.showCode,
                onPick: () => {
                  dismiss();
                  onShowCode(setlist);
                },
              },
            ]
          : []),
        ...(isBuiltInSetlist(setlist.id) ? [] : [{ label: HOLD.deleteSetlist, danger: true, onPick: () => setStep("delete") }]),
      ];

  const remove = (fromBand = false) => {
    if (!removeOwnSetlist(setlist.id)) return setProblem(HOLD.saveFailed);
    dismiss();
    onDeleted(fromBand);
  };

  /** One run at a time: a second tap before `busy` paints sends nothing. A row already gone answers ok, so a retry is safe. */
  const removeBoth = async () => {
    if (running.current || !link || !userId) return;
    running.current = true;
    setBusy(true);
    setProblem("");
    try {
      await read("/api/bands/library/unshare-setlist", { bandId: link.bandId, setlistId: link.setlistId });
      // Plain first: if the phone refuses the delete, what stays is never a link to a row that is gone.
      unlinkRow(userId, link.setlistId);
      remove(true);
    } catch (caught) {
      setProblem(removeWords(caught));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const panel =
    step !== "delete" ? undefined : link ? (
      <div className="hold-menu-panel">
        <p className="hold-menu-ask">{BAND.deleteAsk(setlist.name, bandName)}</p>
        {problem ? (
          <p className="account-error" role="alert">
            {problem}
          </p>
        ) : null}
        <button type="button" className="hold-menu-item danger" disabled={busy} onClick={() => void removeBoth()}>
          {busy ? BAND.deleting : BAND.deleteBoth}
        </button>
        <button type="button" className="hold-menu-item" disabled={busy} onClick={() => remove()}>
          {BAND.deleteMine}
        </button>
        <button type="button" className="hold-menu-action" disabled={busy} onClick={close}>
          {BAND.cancel}
        </button>
      </div>
    ) : (
      <HoldConfirm ask={HOLD.deleteAsk} yes={HOLD.deleteYes} problem={problem} onYes={() => remove()} onCancel={close} />
    );

  return <HoldMenu label={setlist.name} items={items} panel={panel} row={row} onClose={close} />;
}

/** Under a band's setlist in Mine: which band it is in, or that its add is on its way or got no answer, with Try again. */
function BandTag({ setlist, bandName, userId }: { setlist: Setlist; bandName: string; userId: string | null }) {
  const { running } = useAdds();
  const [problem, setProblem] = useState("");
  const link = setlist.band;
  if (!link) return null;
  if (link.state === "linked") return <p className="setlist-from">{BAND.tag(bandName)}</p>;
  const busy = running.has(setlist.id);
  // The first try's choice is not kept, so a try after a reload sends Private, which gives nothing away.
  const again = async () => {
    if (!userId) return;
    setProblem("");
    const answer = await addToBand(userId, { bandId: link.bandId, name: bandName }, setlist.id, "private");
    if (answer.kind === "blocked") setProblem(BAND.blocked(BLOCKED_WORDS[answer.reason]));
    if (answer.kind === "failed") setProblem(ADD_WORDS[answer.why]);
  };
  return (
    <>
      <p className="setlist-from" role="status">
        {busy ? BAND.adding(bandName) : BAND.notYet(bandName)}
      </p>
      <div className="shared-setlists-note">
        {problem ? (
          <p className="account-error" role="alert">
            {problem}
          </p>
        ) : null}
        {userId ? (
          <button type="button" className="account-secondary" disabled={busy} onClick={() => void again()}>
            {BAND.tryAgain}
          </button>
        ) : null}
      </div>
    </>
  );
}

/**
 * Mine: this phone's setlists, which the builder edits. One that is a band's shows the band's row (`shownInMine`). Signed in (`userId`), Shared with me follows. `onShowCode` is
 * there only while signed in, since a code is made on the server. `mark` is the band setlist an old band link or a code
 * named, marked in Shared with me; an old `#/band/...` address it came from becomes the Setlists one. Signed out, a
 * mark offers `onSignIn`. A band song an own setlist names shows from this phone's band songs and opens on its band
 * screen; one the phone does not hold reads as missing.
 */
export function SetlistList({
  setlists,
  songs,
  onShowCode,
  onSignIn,
  userId = null,
  mark,
}: {
  setlists: Setlist[];
  songs: Song[];
  onShowCode?: (setlist: Setlist) => void;
  onSignIn: () => void;
  userId?: string | null;
  mark?: SetlistMark;
}) {
  const [query, setQuery] = useState("");
  const [builder, setBuilder] = useState<BuilderTarget | null>(null);
  const [sharedByMeFor, setSharedByMeFor] = useState<string | null>(null);
  useSavedLinks(userId);
  const newBtnRef = useRef<HTMLButtonElement>(null);
  const sharedByMeBtnRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const mineHeadId = useId();
  const shared = useSharedSetlists(userId, mark);
  const held = useHeldBandSongs(userId);
  const route = parseHash(window.location.hash);
  const friendId = route.name === "setlists" && route.friendId;
  // An old `#/band/...` address a mark came from becomes the Setlists one.
  useEffect(() => {
    if (mark && !window.location.hash.startsWith("#/setlists")) window.location.replace(setlistsHref(mark.bandId, mark.setlistId));
  }, [mark?.bandId, mark?.setlistId]);
  const shown = matchingSetlists(setlists.map((setlist) => shownInMine(setlist, shared.rows)), songs, query);
  const bandNameOf = (setlist: Setlist) => shared.rows.find((row) => row.bandId === setlist.band?.bandId)?.bandName ?? BAND.unnamed;
  const friends = userId ? friendSetlists(setlists) : [];
  const openFriend = friends.find((setlist) => String(setlist.id) === friendId);
  // Every state of a friend's address leaves on Escape: opening, open, gone and signed out.
  useEscape(() => {
    if (friendId && !overlayOpen()) closeFriendSetlist();
  });

  const area = userId ? { userId, rows: shared.rows, friends, songs, ready: shared.ready, judged: shared.judged, offline: shared.offline, query, mark: mark ?? null, onOpen: (key: string) => openFriendSetlist(key.slice("friend/".length)) } : null;
  if (area && openFriend) return <SharedSetlistsArea {...area} onClose={closeFriendSetlist} open={{ kind: "friend", setlist: openFriend }} />;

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

  const closeSharedByMe = () => {
    setSharedByMeFor(null);
    requestAnimationFrame(() => !document.querySelector("[role=dialog]") && sharedByMeBtnRef.current?.focus());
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
        {userId ? <button ref={sharedByMeBtnRef} type="button" className="setlists-new-btn shared-by-me-btn" onClick={() => setSharedByMeFor(userId)}>{SHARED.sharedByMe}</button> : null}
      </div>
      {userId ? (
        friendId ? (
          <p className="shared-setlists-note shared-setlists-gone" role="status">
            That setlist isn&apos;t shared with you any more. {BACK_TO_SETLISTS}
          </p>
        ) : null
      ) : mark || friendId ? (
        <p className="shared-setlists-note setlists-sign-in" role="status">
          {SHARED.signIn}{" "}
          <button type="button" className="account-link" onClick={onSignIn}>
            Sign in
          </button>
        </p>
      ) : null}
      <div className="setlists-mine" aria-labelledby={userId ? mineHeadId : undefined} role={userId ? "region" : undefined}>
      {userId ? (
        <h2 id={mineHeadId} className="setlists-part-head">
          {SHARED.mine}
        </h2>
      ) : null}
      <HoldTip rows={shown.length} />
      {shared.unlinked ? (
        <p className="shared-setlists-note setlists-unlinked" role="status">
          {shared.unlinked}
        </p>
      ) : null}
      {query && shown.length === 0 ? (
        <p className="search-empty" role="status">No setlists match.</p>
      ) : setlists.length === 0 ? (
        <p className="search-empty" role="status">No setlists yet.</p>
      ) : (
        <div className="setlists">
          {shown.map((setlist) => (
            <section key={setlist.id} className="setlist" aria-label={setlist.name}>
              <MineHead
                setlist={setlist}
                bandName={bandNameOf(setlist)}
                userId={userId}
                onEdit={(trigger) => {
                  const link = setlist.band;
                  if (link?.state === "linked") openBandSetlist(link.bandId, link.setlistId, true);
                  else if (link) window.location.hash = bandMenuHref(link.bandId, "setlists");
                  else openBuilder({ kind: "edit", id: setlist.id }, trigger);
                }}
                onShowCode={onShowCode}
                onDeleted={(fromBand) => {
                  if (fromBand) shared.refresh();
                  requestAnimationFrame(() => newBtnRef.current?.focus());
                }}
              />
              {setlist.copy?.from ? <p className="setlist-from">From {setlist.copy.from.name}</p> : null}
              <BandTag setlist={setlist} bandName={bandNameOf(setlist)} userId={userId} />
              <SetlistRuntimeTotal refs={setlist.songRefs} songs={[...songs, ...held]} />
              {setlist.songRefs.length === 0 ? (
                <p className="setlist-empty">This setlist is empty.</p>
              ) : (
                <ol>
                  {setlist.songRefs.map((ref, index) => {
                    const song = setlistSong(songs, held, ref) ?? ownSongBehind(setlist, songs, ref);
                    return (
                      <li key={`${setlist.id}-${ref}-${index}`}>
                        {song ? (
                          <a className="song-row setlist-row" href={songByRef(songs, ref) ? songHref(song.id, "setlists") : heldSongHref(ref)}>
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
      {area ? <SharedSetlistsArea {...area} onClose={closeFriendSetlist} open={null} /> : null}
      {userId && sharedByMeFor === userId ? <SharedByMeSheet key={userId} userId={userId} onBandChanged={shared.refresh} onClose={closeSharedByMe} /> : null}
      {builder ? (
        <SetlistBuilder
          target={builder}
          setlists={setlists}
          songs={songs}
          held={held}
          onShowCode={onShowCode}
          onCreated={(id) => setBuilder({ kind: "edit", id })}
          onClose={closeBuilder}
        />
      ) : null}
    </>
  );
}
