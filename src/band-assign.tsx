import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { ADD_WORDS, addToBand, BLOCKED_WORDS, shareBlock, useAdds } from "./band-add";
import { plural } from "./band-library";
import { CloseMark } from "./close-mark";
import { trapTab, useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { SetlistBuilder as Builder } from "./setlist-builder";
import type { Setlist, Song } from "./types";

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
  builderTitle: "Setlist",
  opening: "Opening the setlist builder…",
  notLoaded: "The setlist builder couldn't load. Check your connection and try again.",
};

type BuilderProps = ComponentProps<typeof Builder>;

/** Stands where the builder will be while its code is on its way, or once it cannot load. */
function BuilderNote({ onClose, failed }: Pick<BuilderProps, "onClose"> & { failed: boolean }) {
  const titleId = useId();
  useEscape(onClose);
  return createPortal(
    <div className="account-backdrop">
      <section className="account-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="account-top">
          <h2 id={titleId}>{WORDS.builderTitle}</h2>
          <button type="button" className="account-close" aria-label={WORDS.close} onClick={() => onClose()}>
            <CloseMark />
          </button>
        </header>
        <p className={failed ? "account-error" : "account-note"} role={failed ? "alert" : "status"}>
          {failed ? WORDS.notLoaded : WORDS.opening}
        </p>
      </section>
    </div>,
    document.body,
  );
}

/** The setlist builder, loaded on its first open as in Setlists. */
export const BandSetlistBuilder = lazySheet<BuilderProps>(
  () => import("./setlist-builder").then((module) => module.SetlistBuilder),
  (props) => <BuilderNote onClose={props.onClose} failed />,
  (props) => <BuilderNote onClose={props.onClose} failed={false} />,
);

export type BandAssignProps = {
  me: string;
  bandId: string;
  bandName: string;
  /** This account's own setlists on this phone, a friend's saved links left out. */
  mine: Setlist[];
  songs: Song[];
  held: Song[];
  /** The page has no answer from the server, so the sheet stays shut and the button says why. */
  offline: boolean;
  onOpen: () => void;
  onAdded: (words: string) => void;
};

/**
 * The creator's "+ Add setlist" and its sheet: Create new, then every own setlist, one tap to add. The run lives here
 * and not in the sheet, so closing the sheet mid-run neither loses the answer nor lets a second run start.
 */
export function BandAssign({ me, bandId, bandName, mine, songs, held, offline, onOpen, onAdded }: BandAssignProps) {
  const [view, setView] = useState<"closed" | "sheet" | "builder">("closed");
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
          covered={view === "builder"}
          mine={mine}
          songs={songs}
          bandId={bandId}
          adding={adding}
          error={error}
          onCreate={() => {
            setError("");
            setView("builder");
          }}
          onPick={(id) => void add(id)}
          onClose={close}
        />
      )}
      {view === "builder" ? (
        <BandSetlistBuilder
          target={{ kind: "new" }}
          setlists={mine}
          songs={songs}
          held={held}
          onClose={(savedId?: number) => {
            setView("sheet");
            if (savedId !== undefined) void add(savedId);
          }}
        />
      ) : null}
    </>
  );
}

/** The sheet itself. `covered` while the builder is over it, which then takes Escape and the focus. */
function AssignSheet({
  title,
  covered,
  mine,
  songs,
  bandId,
  adding,
  error,
  onCreate,
  onPick,
  onClose,
}: {
  title: string;
  covered: boolean;
  mine: Setlist[];
  songs: Song[];
  bandId: string;
  adding: number | null;
  error: string;
  onCreate: () => void;
  onPick: (id: number) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const sheetRef = useRef<HTMLElement>(null);
  useEscape(() => {
    if (!covered) onClose();
  });
  useEffect(() => {
    if (!covered) sheetRef.current?.focus({ preventScroll: true });
  }, [covered]);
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
      </section>
    </div>,
    document.body,
  );
}
