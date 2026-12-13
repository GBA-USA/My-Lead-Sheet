import { useEffect, useId, useRef, useState } from "react";
import {
  SONG_SORTS,
  bandSongRef,
  parseTags,
  visibleSongs,
  type BandLibrary,
  type BandSetlist,
  type BandSong,
  type SentSong,
  type SongContent,
  type SongSort,
  songFromSent,
  type WireBandSong,
} from "./band-library-model";
import type { BandView } from "./bands-model";
import { chartAlreadyShared } from "./chart-key";
import { bandSongLine, newMsgId } from "./chat-model";
import { queueMessage } from "./chat-queue";
import { songToChordPro } from "./chordpro";
import { HoldConfirm, HoldMenu, useHoldMenu, type HoldItem } from "./hold-menu";
import { bandHref } from "./route";
import { matchingSongs } from "./search";
import { SetlistPicker } from "./setlist-picker";
import type { ShareChoice } from "./share-rule";
import { ApiError, api } from "./sign-in-methods";
import { SongRowText } from "./song-row";
import { loadLibrary } from "./storage";
import type { Song } from "./types";
import { read } from "./within";
import "./band-library.css";

/**
 * The band's Songs. `library` is the band's, as its page last loaded it, and `reload` loads it again. `onError` hears
 * why the library failed. The band's setlists live under Setlists > Shared with me (src/shared-setlists.ts).
 */
type Props = {
  band: BandView;
  me: string;
  library: BandLibrary | null;
  reload: () => Promise<void>;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
  notify: (text: string) => void;
  onOpenSong: (song: BandSong) => void;
  onError: (error: unknown) => void;
};

export type SetlistFields = Pick<BandSetlist, "name" | "songIds" | "tags">;
type Picked = { kind: "song"; song: Song };
type Mode = { name: "list" } | { name: "pick" } | { name: "ask"; picked: Picked };

export const CHOICES: Record<ShareChoice, { label: string; line: string }> = {
  private: { label: "Private", line: "They can use it, but can't pass it on." },
  public: { label: "Public", line: "They can pass it on." },
};

export const content = ({ ref: _ref, id: _id, copy: _copy, ...song }: Song): SongContent => song;
/** What the phone sends to the Worker for a song: deterministic ChordPro text. */
export const sent = (song: Song): SentSong => ({ chordpro: songToChordPro(content(song)) });
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const titleOf = (song: Pick<BandSong, "song"> | undefined) => song?.song.title ?? "A song no longer in the band";
const lockFor = (item: { sharedAs: ShareChoice }) =>
  item.sharedAs === "private" ? (
    <span role="img" aria-label="Private" className="band-library-lock">
      🔒
    </span>
  ) : null;

function LabeledInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <>
      <label className="account-field" htmlFor={id}>
        {label}
      </label>
      <input id={id} className="account-input" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
    </>
  );
}

function SortPicker<T extends string>({ label, className, sorts, value, onChange }: { label: string; className: string; sorts: Record<T, string>; value: T; onChange: (value: T) => void }) {
  return (
    <select className={`account-input ${className}`} aria-label={label} value={value} onChange={(event) => onChange(event.target.value as T)}>
      {(Object.keys(sorts) as T[]).map((key) => (
        <option key={key} value={key}>
          {sorts[key]}
        </option>
      ))}
    </select>
  );
}

/** Private or Public, then Share: the question every share of a song with a band asks (Band Songs, My Songs). */
export function ShareQuestion({ what, band, busy, onShare, onCancel }: { what: string; band: string; busy: boolean; onShare: (choice: ShareChoice) => void; onCancel: () => void }) {
  const [choice, setChoice] = useState<ShareChoice | null>(null);
  const sharing = useRef(false);
  const share = () => {
    if (!choice || sharing.current) return;
    sharing.current = true;
    onShare(choice);
  };
  return (
    <div className="band-library-share">
      <p className="codes-words">
        Share {what} <small>with {band}</small>
      </p>
      <div className="band-library-choices">
        {(Object.keys(CHOICES) as ShareChoice[]).map((key) => (
          <div key={key}>
            <button type="button" className="band-library-choice" aria-pressed={choice === key} onClick={() => setChoice(key)}>
              {CHOICES[key].label}
            </button>
            <small>{CHOICES[key].line}</small>
          </div>
        ))}
      </div>
      <p className="account-note">The band gets a copy. Changes you make in Mine reach it too.</p>
      <div className="account-row">
        <button type="button" className="account-primary" disabled={busy || choice === null} onClick={share}>
          Share
        </button>
        <button type="button" className="account-link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** A band setlist's name, tags and songs, from the band's songs. Its sharer opens it from Shared with me (src/shared-setlists.ts). */
export function SetlistEditor({
  setlist,
  songs,
  busy,
  saveLabel = "Save",
  onSave,
  onCancel,
}: {
  setlist: SetlistFields;
  songs: Pick<BandSong, "songId" | "song">[];
  busy: boolean;
  /** "Try again" after a save with no answer: the submit always sends the fields the editor holds now. */
  saveLabel?: string;
  onSave: (fields: SetlistFields) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(setlist.name);
  const [tags, setTags] = useState(setlist.tags.join(", "));
  const [songIds, setSongIds] = useState(setlist.songIds);
  const byId = new Map(songs.map((item) => [item.songId, item]));
  const move = (from: number, to: number) => {
    const next = [...songIds];
    next.splice(to, 0, ...next.splice(from, 1));
    setSongIds(next);
  };
  const addable = songs.filter((item) => !songIds.includes(item.songId));
  return (
    <form
      className="account-form band-library-edit"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ name: name.trim(), songIds, tags: parseTags(tags) });
      }}
    >
      <LabeledInput label="Setlist name" value={name} onChange={setName} />
      <LabeledInput label="Tags, with commas" value={tags} onChange={setTags} />
      <ol className="friends-list">
        {songIds.map((id, index) => (
          <li key={id}>
            <span>{titleOf(byId.get(id))}</span>
            <span className="friends-actions">
              <button type="button" className="account-link" disabled={index === 0} onClick={() => move(index, index - 1)}>
                Move up
              </button>
              <button type="button" className="account-link" disabled={index === songIds.length - 1} onClick={() => move(index, index + 1)}>
                Move down
              </button>
              <button type="button" className="account-link" onClick={() => setSongIds(songIds.filter((other) => other !== id))}>
                Remove
              </button>
            </span>
          </li>
        ))}
      </ol>
      {addable.length > 0 ? (
        <select className="account-input" aria-label="Add a band song" value="" onChange={(event) => setSongIds([...songIds, event.target.value])}>
          <option value="">Add a band song…</option>
          {addable.map((item) => (
            <option key={item.songId} value={item.songId}>
              {item.song.title}
            </option>
          ))}
        </select>
      ) : null}
      <div className="account-row">
        <button type="submit" className="account-primary" disabled={busy || !name.trim()}>
          {saveLabel}
        </button>
        <button type="button" className="account-link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** A band song's hold menu, in the words Shared by me uses for Stop sharing (src/shared-by-me.tsx). */
const HOLD = {
  open: "Open",
  shareInChat: "Share in chat",
  addToSetlist: "Add to a setlist",
  stopSharing: "Stop sharing",
  stopAsk: (title: string, band: string) => `Stop sharing ${title} with ${band}?`,
  stopYes: "Yes, stop",
  stopping: "Stopping…",
  tryAgain: "Try again",
  stopSignedOut: "You're signed out. Sign in and try again.",
  stopOffline: "Couldn't stop sharing right now. Check your connection and try again.",
  stopNotYours: "Only the person who shared this can stop sharing it.",
  stopOther: "Couldn't stop sharing right now. Try again.",
};

/** Why a Stop sharing did not land. It goes through `read()` (src/within.ts): no answer within READ_TIMEOUT_MS reads as no signal. */
function stopWords(caught: unknown) {
  if (!(caught instanceof ApiError)) return HOLD.stopOther;
  if (caught.status === 401) return HOLD.stopSignedOut;
  if (caught.status === 0 || caught.status >= 500 || caught.reason === "offline") return HOLD.stopOffline;
  return caught.reason === "not-yours" ? HOLD.stopNotYours : HOLD.stopOther;
}

/**
 * Shares `song` with `band` and says how it went, in the words Band Songs shows. `call` is `api`, or `read` for a menu
 * that must give up with no answer (src/within.ts). `shareId` names this share, so a retry after a lost reply lands once.
 */
// eslint-disable-next-line react-refresh/only-export-components -- My Songs' hold menu shares through the same call as Band Songs
export async function shareSongWithBand(band: Pick<BandView, "bandId" | "name">, song: Song, choice: ShareChoice, call: typeof api = api, shareId = newMsgId()): Promise<string> {
  const reply = await call<WireBandSong>("/api/bands/library/share-song", { bandId: band.bandId, song: sent(song), choice, localId: song.id, copyId: song.copy?.id, shareId });
  if (reply.alreadyInBand) return `${song.title} is already in ${band.name}${reply.sharedAs === "private" ? " as Private" : ""}.`;
  return `Shared ${song.title} as ${CHOICES[choice].label}.`;
}

/** Signed out (`me` null) a band song's menu offers no Share in chat. */
type SongMenuProps = { item: BandSong; band: Pick<BandView, "bandId" | "name">; me: string | null; onOpenSong: (song: BandSong) => void; onStopped: (item: BandSong) => void; notify: (text: string) => void };

/** A band song row: a tap opens the song, a hold (or the menu key, or a right-click) opens its menu. */
function BandSongRow(props: SongMenuProps & { me: string }) {
  const { item, onOpenSong } = props;
  const { open, setRow, row, tap, rowNode, close, dismiss } = useHoldMenu<HTMLButtonElement>();
  return (
    <li className="hold-menu-anchor">
      <button ref={setRow} type="button" className="band-library-row hold-menu-row" {...row} onClick={tap(() => onOpenSong(item))}>
        <SongRowText song={item.song} facts titleClass="band-library-name" />
        <small>
          Shared by {item.sharedByName}
          {item.sharedAs === "private" ? " · Private" : ""}
        </small>
      </button>
      <span className="friends-actions">{lockFor(item)}</span>
      {open ? <BandSongMenu {...props} row={rowNode} close={close} dismiss={dismiss} /> : null}
    </li>
  );
}

/**
 * The open menu of a band song; its steps start over each time it opens. Open, Share in chat (a card in the band's
 * chat, queued so it goes once the phone has signal) and Add to a setlist (by reference, src/setlist-picker.tsx) for
 * every member. Stop sharing only on the player's own song, whatever their role: it asks first, sends one unshare per
 * tap, and with no signal, no answer or a refusal says so and keeps the song in the band. My Songs shows it on a band
 * song its search found (src/library-lists.tsx).
 */
export function BandSongMenu({ item, band, me, onOpenSong, onStopped, notify, row, close, dismiss }: SongMenuProps & { row: () => HTMLElement | null; close: () => void; dismiss: () => void }) {
  const [step, setStep] = useState<"items" | "pick" | "stop">("items");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const stopping = useRef(false);
  const title = item.song.title;

  const shareInChat = (from: string) => {
    queueMessage({ msgId: newMsgId(), roomId: band.bandId, text: bandSongLine(item.song), at: Date.now(), from, card: { kind: "band-song", songId: item.songId } });
    dismiss();
    window.location.replace(bandHref(band.bandId, "chat"));
  };
  const items: HoldItem[] = [
    {
      label: HOLD.open,
      onPick: () => {
        dismiss();
        onOpenSong(item);
      },
    },
    ...(me ? [{ label: HOLD.shareInChat, onPick: () => shareInChat(me) }] : []),
    { label: HOLD.addToSetlist, onPick: () => setStep("pick") },
    ...(me && item.sharedBy === me ? [{ label: HOLD.stopSharing, onPick: () => setStep("stop") }] : []),
  ];

  /** One run at a time: a second tap before `busy` paints sends nothing. */
  const stop = async () => {
    if (stopping.current) return;
    stopping.current = true;
    setBusy(true);
    setProblem("");
    try {
      await read("/api/bands/library/unshare-song", { bandId: band.bandId, songId: item.songId });
      dismiss();
      onStopped(item);
    } catch (caught) {
      setProblem(stopWords(caught));
    } finally {
      stopping.current = false;
      setBusy(false);
    }
  };

  const panel =
    step === "pick" ? (
      <SetlistPicker
        songRef={bandSongRef(band.bandId, item.songId)}
        title={title}
        onDone={(said) => {
          close();
          notify(said);
        }}
        onCancel={close}
      />
    ) : step === "stop" ? (
      <HoldConfirm
        ask={HOLD.stopAsk(title, band.name)}
        yes={busy ? HOLD.stopping : problem ? HOLD.tryAgain : HOLD.stopYes}
        busy={busy}
        problem={problem}
        onYes={() => void stop()}
        onCancel={close}
      />
    ) : undefined;

  return <HoldMenu label={title} items={items} panel={panel} row={row} onClose={close} />;
}

export function BandLibraryTab({ band, me, library, reload, busy, run, notify, onOpenSong, onError }: Props) {
  const [mode, setMode] = useState<Mode>({ name: "list" });
  const [query, setQuery] = useState("");
  const [songSort, setSongSort] = useState<SongSort>("title");
  const [myLibrary, setMyLibrary] = useState(() => loadLibrary());

  useEffect(() => {
    setMode({ name: "list" });
    setQuery("");
    reload().catch(onError);
  }, [band.bandId]);

  const back = () => {
    setQuery("");
    setMode({ name: "list" });
  };

  /** Each work step reloads the band library after, so a refused or stale share still shows what the band has now. */
  const act = (work: () => Promise<void>) =>
    run(async () => {
      try {
        await work();
      } finally {
        back();
        await reload();
      }
    });

  const share = (picked: Picked, choice: ShareChoice) =>
    act(async () => {
      notify(await shareSongWithBand(band, picked.song, choice));
    });

  if (!library) return <p className="account-note">Loading…</p>;

  if (mode.name === "ask") return <ShareQuestion what={mode.picked.song.title} band={band.name} busy={busy} onShare={(choice) => share(mode.picked, choice)} onCancel={back} />;

  if (mode.name === "pick") {
    const unsendable = (song: Song | undefined) => song?.copy?.canSendOn === false;
    const sharedByMe = library.songs.filter((item) => item.sharedBy === me).map((item) => ({ sharedBy: item.sharedBy, song: songFromSent(item.song) }));
    const found = matchingSongs(myLibrary.songs, query);
    return (
      <div className="account-form band-library-pick">
        <LabeledInput label="Find a song" value={query} onChange={setQuery} />
        {found.length === 0 && query.trim() ? <p className="account-note">No songs match "{query.trim()}"</p> : null}
        <ul className="friends-list">
          {found.map((song) => (
            <li key={song.ref}>
              <button type="button" className="band-library-pick-row" disabled={unsendable(song)} onClick={() => setMode({ name: "ask", picked: { kind: "song", song } })}>
                {song.title}
                <small>{unsendable(song) ? "Shared with you privately" : song.artist}</small>
                {chartAlreadyShared(song, sharedByMe, me) ? <small>Already in the band</small> : null}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="account-link" onClick={back}>
          Cancel
        </button>
      </div>
    );
  }

  const openPicker = () => {
    setMyLibrary(loadLibrary());
    setQuery("");
    setMode({ name: "pick" });
  };
  const shown = visibleSongs(band.bandId, library.songs, query, songSort);
  /** A Stop sharing that landed: say so and load the band again, so the song leaves this list. */
  const stopped = (item: BandSong) => {
    notify(`Stopped sharing ${item.song.title} with ${band.name}.`);
    reload().catch(onError);
  };
  return (
    <>
      <button type="button" className="account-primary" onClick={openPicker}>
        + Add songs
      </button>
      <p className="account-note band-library-stay">Band songs stay here.</p>
      {library.songs.length === 0 ? (
        <p className="account-note band-library-songs-empty">No songs yet. Share one from My Songs.</p>
      ) : (
        <>
          <div className="band-library-tools">
            <LabeledInput label="Search band songs" value={query} onChange={setQuery} />
            <SortPicker label="Sort songs" className="band-library-sort" sorts={SONG_SORTS} value={songSort} onChange={setSongSort} />
          </div>
          <ul className="friends-list band-library-songs">
            {shown.map((item) => (
              <BandSongRow key={item.songId} item={item} band={band} me={me} onOpenSong={onOpenSong} onStopped={stopped} notify={notify} />
            ))}
          </ul>
          {shown.length === 0 ? <p className="account-note">No band songs match.</p> : null}
        </>
      )}
    </>
  );
}

export const LIBRARY_MESSAGES: Record<string, string> = {
  changed: "Someone in the band changed it first. This is the latest; make your change again.",
  private_copy: "This was shared with you privately.",
  private_ancestor: "This was shared with you privately.",
  choice_required: "Pick Private or Public first.",
  "not-yours": "Only the person who shared it can change it.",
  "not-a-band-song": "A band setlist can only hold band songs.",
};
