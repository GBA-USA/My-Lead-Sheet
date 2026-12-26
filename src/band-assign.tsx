import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { plural } from "./band-library";
import type { BandSetlist, WireBandLibrary } from "./band-library-model";
import { OFFLINE } from "./bands-model";
import { CloseMark } from "./close-mark";
import { trapTab, useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { SetlistBuilder as Builder } from "./setlist-builder";
import { BLOCKED_WORDS, requestFollow, shareBlock } from "./share-sync";
import { ApiError } from "./sign-in-methods";
import { loadLibrary } from "./storage";
import type { Setlist, Song } from "./types";
import { read } from "./within";

const WORDS = {
  open: "+ Add setlist",
  title: (band: string) => `Add a setlist to ${band}`,
  create: "Create new",
  empty: "No setlists yet. Create new to start one.",
  adding: "Adding…",
  inBand: "Added",
  blocked: (why: string) => `Can't be added: ${why}`,
  added: (name: string) => `Added ${name}.`,
  signedOut: "You're signed out. Sign in and try again.",
  switched: "You switched accounts. Nothing was added.",
  notCreator: "Only a band's creator can add setlists to it.",
  refused: "The band didn't take the setlist. Try again later.",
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

/**
 * Puts one own setlist in the band through share-sync's `requestFollow`, as `private` with no question. Null once the
 * band holds it, else the words why not. A run that ended unclear asks the band itself, so a share that landed never
 * reads as a failure; `requestFollow` reads the band before it writes, so a second try never makes a second row.
 */
async function assign(me: string, bandId: string, setlistId: number): Promise<string | null> {
  const result = await requestFollow(me, { setlistId, bandId, choice: "private" });
  if (result.outcome === "done" && result.shared[setlistId]?.some((item) => item.bandId === bandId)) return null;
  if (result.outcome === "offline") return OFFLINE;
  if (result.outcome === "signed-out") return WORDS.signedOut;
  if (result.outcome === "switched") return WORDS.switched;
  if (result.refusal === "not-creator") return WORDS.notCreator;
  const block = result.blocked[setlistId]?.find((item) => item.bandId === bandId);
  if (block) return WORDS.blocked(BLOCKED_WORDS[block.reason]);
  try {
    const library = await read<WireBandLibrary>("/api/bands/library", { bandId });
    return library.setlists.some((row) => row.sharedBy === me && row.localId === setlistId) ? null : WORDS.refused;
  } catch (caught) {
    if (!(caught instanceof ApiError)) return WORDS.refused;
    if (caught.status === 401) return WORDS.signedOut;
    return caught.status === 0 || caught.status >= 500 ? OFFLINE : WORDS.refused;
  }
}

export type BandAssignProps = {
  me: string;
  bandId: string;
  bandName: string;
  /** This account's own setlists on this phone, a friend's saved links left out. */
  mine: Setlist[];
  songs: Song[];
  held: Song[];
  /** The band's setlists as last read, which say what is already in it. */
  rows: BandSetlist[];
  onOpen: () => void;
  onAdded: (words: string) => void;
};

/**
 * The creator's "+ Add setlist" and its sheet: Create new, then every own setlist, one tap to add. The run lives here
 * and not in the sheet, so closing the sheet mid-run neither loses the answer nor lets a second run start.
 */
export function BandAssign({ me, bandId, bandName, mine, songs, held, rows, onOpen, onAdded }: BandAssignProps) {
  const [view, setView] = useState<"closed" | "sheet" | "builder">("closed");
  const [adding, setAdding] = useState<number | null>(null);
  const [error, setError] = useState("");
  const running = useRef(false);
  const openRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setView("closed");
    openRef.current?.focus({ preventScroll: true });
  };

  const add = async (id: number) => {
    if (running.current) return;
    running.current = true;
    setAdding(id);
    setError("");
    const problem = await assign(me, bandId, id);
    running.current = false;
    setAdding(null);
    if (problem) return setError(problem);
    close();
    onAdded(WORDS.added(loadLibrary().setlists.find((item) => item.id === id)?.name ?? WORDS.builderTitle));
  };

  return (
    <>
      <button
        ref={openRef}
        type="button"
        className="account-secondary band-assign-open"
        onClick={() => {
          setError("");
          onOpen();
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
          inBand={new Set(rows.filter((row) => row.sharedBy === me).map((row) => row.localId))}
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
  inBand,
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
  inBand: ReadonlySet<number | null>;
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
        <ul className="band-assign-list">
          <li>
            <button type="button" className="band-assign-new" disabled={adding !== null} onClick={onCreate}>
              {WORDS.create}
            </button>
          </li>
          {mine.map((setlist) => {
            const added = inBand.has(setlist.id);
            const block = added ? null : shareBlock(setlist, songs, bandId);
            const state = adding === setlist.id ? WORDS.adding : added ? WORDS.inBand : "";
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
