import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ADD_WORDS, addToBand, BLOCKED_WORDS, shareBlock, useAdds } from "./band-add";
import { plural } from "./band-library";
import type { BandSetlist } from "./band-library-model";
import { message, unreachable } from "./bands-sheet";
import { newMsgId } from "./chat-model";
import { CloseMark } from "./close-mark";
import { trapTab, useEscape } from "./hooks";
import type { Setlist, Song } from "./types";
import { read } from "./within";

const WORDS = {
  open: "+ Add setlist",
  title: (band: string) => `Add a setlist to ${band}`,
  create: "Create new",
  empty: "No setlists yet. Create new to start one.",
  adding: "Adding…",
  tryAgain: "Try again",
  inBand: "Added",
  note: "The band plays its own copy of each song. Text size and timing you saved stay on yours.",
  noSignal: "No signal. Adding a setlist needs one.",
  blocked: (why: string) => `Can't be added: ${why}`,
  added: (name: string) => `Added ${name}.`,
  close: "Close",
  name: "Setlist name",
  make: "Create",
  making: "Creating…",
  badName: "Give the setlist a name of up to 60 letters.",
};

const MAX_NAME = 60;

export type BandAssignProps = {
  me: string;
  bandId: string;
  bandName: string;
  /** This account's own setlists on this phone, a friend's saved links left out. */
  mine: Setlist[];
  songs: Song[];
  /** The page has no answer from the server, so the sheet stays shut and the button says why. */
  offline: boolean;
  onOpen: () => void;
  onAdded: (words: string) => void;
  /** Create new made this empty band setlist. Nothing is made in Mine. */
  onCreated: (row: BandSetlist) => void;
};

/**
 * The creator's "+ Add setlist" and its sheet: Create new, which makes a band setlist from a name, then every own setlist,
 * one tap to add. The run lives here and not in the sheet, so closing the sheet mid-run neither loses the answer nor lets
 * a second run start.
 */
export function BandAssign({ me, bandId, bandName, mine, songs, offline, onOpen, onAdded, onCreated }: BandAssignProps) {
  const [view, setView] = useState<"closed" | "sheet" | "create">("closed");
  const { running } = useAdds();
  const adding = mine.find((item) => running.has(item.id))?.id ?? null;
  const [error, setError] = useState("");
  const openRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setView("closed");
    openRef.current?.focus({ preventScroll: true });
  };

  /** Private with no question. One add at a time from this sheet; one whose answer never came is tried again under the same ids. */
  const add = async (id: number) => {
    if (running.size > 0) return;
    setError("");
    const answer = await addToBand(me, { bandId, name: bandName }, id, "private");
    if (answer.kind === "blocked") return setError(WORDS.blocked(BLOCKED_WORDS[answer.reason]));
    if (answer.kind === "failed") return setError(ADD_WORDS[answer.why]);
    close();
    onAdded(WORDS.added(answer.row.name));
  };

  return (
    <>
      <button
        ref={openRef}
        type="button"
        className="account-secondary band-assign-open"
        onClick={() => {
          onOpen();
          if (offline || !navigator.onLine) return setError(WORDS.noSignal);
          setError("");
          setView("sheet");
        }}
      >
        {WORDS.open}
      </button>
      {error && view === "closed" ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
      {view === "closed" ? null : (
        <AssignSheet
          title={WORDS.title(bandName)}
          mine={mine}
          songs={songs}
          bandId={bandId}
          adding={adding}
          error={error}
          creating={view === "create"}
          onCreate={() => {
            setError("");
            setView("create");
          }}
          onCreated={(row) => {
            setView("closed");
            onCreated(row);
          }}
          onPick={(id) => void add(id)}
          onClose={close}
        />
      )}
    </>
  );
}

/**
 * Create new: a name, then an empty band setlist, Private. The id is made with the form, so Try again after a lost reply
 * finds the setlist the first try made. The name waits with it, since that setlist has the name first sent.
 */
function CreateForm({ bandId, onCreated }: { bandId: string; onCreated: (row: BandSetlist) => void }) {
  const id = useId();
  const [shareId] = useState(newMsgId);
  const [name, setName] = useState("");
  const [state, setState] = useState<"typing" | "sending" | "unanswered">("typing");
  const [error, setError] = useState("");
  const sending = useRef(false);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    if (!name.trim()) return setError(WORDS.badName);
    sending.current = true;
    setState("sending");
    setError("");
    try {
      const row = await read<BandSetlist>("/api/bands/library/share-setlist", { bandId, name: name.trim(), songIds: [], tags: [], choice: "private", shareId });
      if (open.current) onCreated(row);
    } catch (caught) {
      setState(unreachable(caught) ? "unanswered" : "typing");
      setError(caught instanceof Error && caught.message === "bad-name" ? WORDS.badName : message(caught));
    } finally {
      sending.current = false;
    }
  };
  return (
    <form className="account-form" onSubmit={(event) => void create(event)}>
      <label className="account-field" htmlFor={id}>
        {WORDS.name}
      </label>
      <input id={id} className="account-input" autoFocus autoComplete="off" maxLength={MAX_NAME} readOnly={state !== "typing"} value={name} onChange={(event) => setName(event.target.value)} />
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" className="account-primary" disabled={state === "sending"}>
        {state === "sending" ? WORDS.making : state === "unanswered" ? WORDS.tryAgain : WORDS.make}
      </button>
    </form>
  );
}

/** The sheet itself: this account's setlists to add, or with `creating` the name of a new one. */
function AssignSheet({
  title,
  creating,
  mine,
  songs,
  bandId,
  adding,
  error,
  onCreate,
  onCreated,
  onPick,
  onClose,
}: {
  title: string;
  creating: boolean;
  mine: Setlist[];
  songs: Song[];
  bandId: string;
  adding: number | null;
  error: string;
  onCreate: () => void;
  onCreated: (row: BandSetlist) => void;
  onPick: (id: number) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const sheetRef = useRef<HTMLElement>(null);
  useEscape(onClose);
  useEffect(() => sheetRef.current?.focus({ preventScroll: true }), []);
  return createPortal(
    <div className="account-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={sheetRef} tabIndex={-1} className="account-sheet band-assign" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={trapTab}>
        <header className="account-top">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="account-close" aria-label={WORDS.close} onClick={onClose}>
            <CloseMark />
          </button>
        </header>
        {error ? (
          <p className="account-error" role="alert">
            {error}
          </p>
        ) : null}
        {creating ? (
          <CreateForm bandId={bandId} onCreated={onCreated} />
        ) : (
          <>
          <p className="account-note">{WORDS.note}</p>
          <ul className="band-assign-list">
            <li>
              <button type="button" className="band-assign-new" disabled={adding !== null} onClick={onCreate}>
                {WORDS.create}
              </button>
            </li>
            {mine.map((setlist) => {
              const link = setlist.band?.bandId === bandId ? setlist.band : null;
              const added = link?.state === "linked";
              const block = added ? null : shareBlock(setlist, songs, bandId);
              const state = adding === setlist.id ? WORDS.adding : added ? WORDS.inBand : link ? WORDS.tryAgain : "";
              return (
                <li key={setlist.id}>
                  <button type="button" className="band-assign-row" disabled={added || block !== null || adding !== null} onClick={() => onPick(setlist.id)}>
                    <span className="band-assign-name">{setlist.name}</span>
                    <span className="band-assign-count">{plural(setlist.songRefs.length, "song")}</span>
                    <span className="band-assign-state" role="status">
                      {state}
                    </span>
                    {block ? <span className="band-assign-why">{WORDS.blocked(BLOCKED_WORDS[block])}</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {mine.length === 0 ? <p className="account-note band-assign-empty">{WORDS.empty}</p> : null}
          </>
        )}
      </section>
    </div>,
    document.body,
  );
}
