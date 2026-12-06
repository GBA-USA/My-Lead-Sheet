import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  SETLIST_SORTS,
  SONG_SORTS,
  parseTags,
  setlistTags,
  visibleSetlists,
  visibleSongs,
  type BandLibrary,
  type BandSetlist,
  type BandSong,
  type SentSong,
  type SetlistSort,
  type SongContent,
  type SongSort,
  songFromSent,
  type WireBandSong,
} from "./band-library-model";
import type { BandView } from "./bands-model";
import { chartAlreadyShared } from "./chart-key";
import { newMsgId } from "./chat-model";
import { songToChordPro } from "./chordpro";
import { matchingSongs } from "./search";
import type { ShareChoice } from "./share-rule";
import { BandSetlistCode, CodeOfferButton } from "./setlist-code";
import { codeOffer } from "./setlist-code-model";
import { api } from "./sign-in-methods";
import { SongRowText } from "./song-row";
import { loadLibrary, songByRef } from "./storage";
import type { Setlist, Song } from "./types";
import "./band-library.css";

export type LibraryTab = "setlists" | "songs";

/**
 * `library` is the band's, as its page last loaded it, and `reload` loads it again. `landed` is the setlist a code
 * opened, marked on its row. `editing` opens that setlist's editor. `onError` hears why the library or a code failed.
 */
type Props = {
  band: BandView;
  me: string;
  tab: LibraryTab;
  library: BandLibrary | null;
  reload: () => Promise<void>;
  busy: boolean;
  run: (work: () => Promise<void>) => void;
  notify: (text: string) => void;
  onOpenSong: (song: BandSong) => void;
  onOpenSetlist: (setlist: BandSetlist) => void;
  onPlanGig?: (setlist: BandSetlist) => void;
  landed?: string;
  editing?: BandSetlist;
  onError: (error: unknown) => void;
};

type SetlistFields = Pick<BandSetlist, "name" | "songIds" | "tags">;
type Picked = { kind: "song"; song: Song } | { kind: "setlist"; setlist: Setlist } | { kind: "new"; fields: SetlistFields };
type Mode = { name: "list" } | { name: "pick" } | { name: "ask"; picked: Picked } | { name: "edit"; setlist: BandSetlist } | { name: "new" } | { name: "code"; setlist: BandSetlist };

const NEW_SETLIST: SetlistFields = { name: "", songIds: [], tags: [] };

export const CHOICES: Record<ShareChoice, { label: string; line: string }> = {
  private: { label: "Private", line: "They can use it, but can't pass it on." },
  public: { label: "Public", line: "They can pass it on." },
};

export const content = ({ ref: _ref, id: _id, copy: _copy, ...song }: Song): SongContent => song;
/** What the phone sends to the Worker for a song: deterministic ChordPro text. */
export const sent = (song: Song): SentSong => ({ chordpro: songToChordPro(content(song)) });
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const titleOf = (song: BandSong | undefined) => song?.song.title ?? "A song no longer in the band";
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

function ShareQuestion({ what, band, busy, onShare, onCancel }: { what: string; band: string; busy: boolean; onShare: (choice: ShareChoice) => void; onCancel: () => void }) {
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
      <p className="account-note">The band gets a copy. Your later changes won't change it.</p>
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

function SetlistEditor({
  setlist,
  songs,
  busy,
  onSave,
  onCancel,
}: {
  setlist: SetlistFields;
  songs: BandSong[];
  busy: boolean;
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
          Save
        </button>
        <button type="button" className="account-link" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function BandLibraryTab({ band, me, tab, library, reload, busy, run, notify, onOpenSong, onOpenSetlist, onPlanGig, landed, editing, onError }: Props) {
  const [mode, setMode] = useState<Mode>({ name: "list" });
  const [query, setQuery] = useState("");
  const [songSort, setSongSort] = useState<SongSort>("title");
  const [setlistSort, setSetlistSort] = useState<SetlistSort>("newest");
  const [mine, setMine] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [myLibrary, setMyLibrary] = useState(() => loadLibrary());
  const landedRow = useCallback((row: HTMLLIElement | null) => row?.scrollIntoView({ block: "nearest" }), []);

  useEffect(() => {
    setMode(editing ? { name: "edit", setlist: editing } : { name: "list" });
    setQuery("");
    reload().catch(onError);
  }, [band.bandId, tab, editing]);

  const back = () => {
    setQuery("");
    setMode({ name: "list" });
  };

  /** Each work step reloads the band library after, so a refused or stale edit still shows what the band has now. */
  const act = (work: () => Promise<void>) =>
    run(async () => {
      try {
        await work();
      } finally {
        back();
        await reload();
      }
    });

  const shareSong = async (song: Song, choice: ShareChoice) =>
    api<WireBandSong>("/api/bands/library/share-song", { bandId: band.bandId, song: sent(song), choice, localId: song.id, copyId: song.copy?.id, shareId: newMsgId() });

  const share = (picked: Picked, choice: ShareChoice) =>
    act(async () => {
      if (picked.kind === "song") {
        const reply = await shareSong(picked.song, choice);
        if (reply.alreadyInBand) return notify(`${picked.song.title} is already in ${band.name}${reply.sharedAs === "private" ? " as Private" : ""}.`);
        return notify(`Shared ${picked.song.title} as ${CHOICES[choice].label}.`);
      }
      if (picked.kind === "new") {
        await api<BandSetlist>("/api/bands/library/share-setlist", { bandId: band.bandId, ...picked.fields, choice, localId: null });
        return notify(`Shared ${picked.fields.name} as ${CHOICES[choice].label}.`);
      }
      const inBand = new Map(library?.songs.filter((item) => item.sharedBy === me && item.localId !== null).map((item) => [item.localId, item.songId]));
      const songIds: string[] = [];
      for (const ref of picked.setlist.songRefs) {
        const song = songByRef(myLibrary.songs, ref);
        if (!song) continue;
        if (!inBand.has(song.id)) inBand.set(song.id, (await shareSong(song, choice)).songId);
        songIds.push(inBand.get(song.id)!);
      }
      await api<BandSetlist>("/api/bands/library/share-setlist", { bandId: band.bandId, name: picked.setlist.name, songIds, tags: [], choice, localId: picked.setlist.id });
      notify(`Shared ${picked.setlist.name} as ${CHOICES[choice].label}.`);
    });

  const saveSetlist = (setlist: BandSetlist, fields: SetlistFields) =>
    act(async () => {
      await api<BandSetlist>("/api/bands/library/edit-setlist", { bandId: band.bandId, setlistId: setlist.setlistId, base: setlist.rev, ...fields });
      notify(`Saved ${fields.name}.`);
    });

  if (!library) return <p className="account-note">Loading…</p>;

  if (mode.name === "ask") {
    const what = mode.picked.kind === "song" ? mode.picked.song.title : mode.picked.kind === "new" ? mode.picked.fields.name : mode.picked.setlist.name;
    return <ShareQuestion what={what} band={band.name} busy={busy} onShare={(choice) => share(mode.picked, choice)} onCancel={back} />;
  }

  if (mode.name === "edit") {
    return <SetlistEditor setlist={mode.setlist} songs={library.songs} busy={busy} onSave={(fields) => saveSetlist(mode.setlist, fields)} onCancel={back} />;
  }

  if (mode.name === "new") {
    return <SetlistEditor setlist={NEW_SETLIST} songs={library.songs} busy={busy} onSave={(fields) => setMode({ name: "ask", picked: { kind: "new", fields } })} onCancel={back} />;
  }

  if (mode.name === "code") {
    return (
      <BandSetlistCode
        bandId={band.bandId}
        bandName={band.name}
        setlist={mode.setlist}
        onBack={back}
        onError={(error) => {
          back();
          onError(error);
        }}
      />
    );
  }

  if (mode.name === "pick") {
    const pickRow = (key: string, label: ReactNode, blocked: boolean, picked: Picked) => (
      <li key={key}>
        <button type="button" className="band-library-pick-row" disabled={blocked} onClick={() => setMode({ name: "ask", picked })}>
          {label}
        </button>
      </li>
    );
    const unsendable = (song: Song | undefined) => song?.copy?.canSendOn === false;
    const sharedByMe = library.songs.filter((item) => item.sharedBy === me).map((item) => ({ sharedBy: item.sharedBy, song: songFromSent(item.song) }));
    const found = matchingSongs(myLibrary.songs, query);
    return (
      <div className="account-form band-library-pick">
        {tab === "songs" ? <LabeledInput label="Find a song" value={query} onChange={setQuery} /> : null}
        {tab === "songs" && found.length === 0 && query.trim() ? <p className="account-note">No songs match "{query.trim()}"</p> : null}
        <ul className="friends-list">
          {tab === "songs"
            ? found.map((song) =>
                pickRow(
                  song.ref,
                  <>
                    {song.title}
                    <small>{unsendable(song) ? "Shared with you privately" : song.artist}</small>
                    {chartAlreadyShared(song, sharedByMe, me) ? <small>Already in the band</small> : null}
                  </>,
                  unsendable(song),
                  { kind: "song", song },
                ),
              )
            : myLibrary.setlists.map((setlist) => {
                const blocked = setlist.songRefs.some((ref) => unsendable(songByRef(myLibrary.songs, ref)));
                return pickRow(
                  String(setlist.id),
                  <>
                    {setlist.name}
                    <small>{blocked ? "Has a song shared with you privately" : `${setlist.songRefs.length} songs`}</small>
                  </>,
                  blocked,
                  { kind: "setlist", setlist },
                );
              })}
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
  const byline = (item: BandSong | BandSetlist, extra = "") => (
    <small>
      {extra}Shared by {item.sharedByName}
      {item.sharedAs === "private" ? " · Private" : ""}
    </small>
  );

  if (tab === "songs") {
    const shown = visibleSongs(band.bandId, library.songs, query, songSort);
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
                <li key={item.songId}>
                  <button type="button" className="band-library-row" onClick={() => onOpenSong(item)}>
                    <SongRowText song={item.song} facts titleClass="band-library-name" />
                    {byline(item)}
                  </button>
                  <span className="friends-actions">{lockFor(item)}</span>
                </li>
              ))}
            </ul>
            {shown.length === 0 ? <p className="account-note">No band songs match.</p> : null}
          </>
        )}
      </>
    );
  }

  const tags = setlistTags(library.setlists);
  const shown = visibleSetlists(library.setlists, { mine, tag }, me, setlistSort);
  const songsById = new Map(library.songs.map((item) => [item.songId, item]));
  return (
    <>
      <div className="account-row">
        <button type="button" className="account-primary" onClick={openPicker}>
          + Share a setlist
        </button>
        <button type="button" className="account-secondary" onClick={() => setMode({ name: "new" })}>
          + New setlist
        </button>
      </div>
      {library.setlists.length === 0 ? (
        <p className="account-note">No setlists yet. Share one from your Setlists.</p>
      ) : (
        <>
          <div className="band-library-tools">
            <div className="band-library-chips">
              {[["Shared by me", mine, () => setMine(!mine)] as const, ...tags.map((name) => [name, tag === name, () => setTag(tag === name ? null : name)] as const)].map(([label, on, toggle]) => (
                <button key={label} type="button" className="band-library-chip" aria-pressed={on} onClick={toggle}>
                  {label}
                </button>
              ))}
            </div>
            <SortPicker label="Sort setlists" className="band-library-setlist-sort" sorts={SETLIST_SORTS} value={setlistSort} onChange={setSetlistSort} />
          </div>
          <ul className="friends-list band-library-setlists">
            {shown.map((item) => (
              <li key={item.setlistId} data-setlist={item.setlistId} aria-current={item.setlistId === landed ? "true" : undefined} ref={item.setlistId === landed ? landedRow : undefined}>
                <button type="button" className="band-library-row" onClick={() => onOpenSetlist(item)}>
                  <span className="band-library-name">{item.name}</span>
                  {byline(item, `${item.songIds.length} songs · `)}
                  <small>{item.songIds.map((id) => titleOf(songsById.get(id))).join(", ")}</small>
                </button>
                <span className="friends-actions">
                  {lockFor(item)}
                  <CodeOfferButton offer={codeOffer(item.songIds.length, item.canSendOn)} busy={busy} onShow={() => run(async () => setMode({ name: "code", setlist: item }))} />
                  {onPlanGig ? (
                    <button type="button" className="account-secondary" disabled={busy} onClick={() => onPlanGig(item)}>
                      Plan a gig
                    </button>
                  ) : null}
                  {band.role === "admin" || item.sharedBy === me ? (
                    <button type="button" className="account-secondary" disabled={busy} onClick={() => setMode({ name: "edit", setlist: item })}>
                      Edit
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {shown.length === 0 ? <p className="account-note">No setlists match.</p> : null}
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
  "not-yours": "Only the person who shared it, or an admin, can change it.",
  "not-a-band-song": "A band setlist can only hold band songs.",
};
