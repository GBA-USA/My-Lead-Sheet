import { useId, useRef, useState, type ComponentProps } from "react";
import { ADD_WORDS, addToBand, BLOCKED_WORDS, leftSetlistIds, shareBlock } from "./band-add";
import { CHOICES, plural } from "./band-library";
import { songFromSent, type BandLibrary, type BandSetlist, type WireBandLibrary } from "./band-library-model";
import { CloseMark } from "./close-mark";
import { useEscape, useStored } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { BuilderTarget, SetlistBuilder as Builder } from "./setlist-builder";
import type { ShareChoice } from "./share-rule";
import { ApiError } from "./sign-in-methods";
import { isBuiltInSetlist, isSavedLink, loadLibrary } from "./storage";
import type { Setlist } from "./types";
import { read } from "./within";
import "./band-library.css";

/**
 * Plan a gig's first step (import-setlist): which setlist the gig points at. "Shared with this band" lists every band
 * setlist; "Mine" lists this account's own setlists on the phone that are not in the band yet; "Create a new setlist"
 * opens the setlist builder, which stores the new setlist under Setlists. A band row is the pick at once. A Mine row asks
 * once, Private or Public, adds it to the band (src/band-add.ts, as the builder does), then is the pick by the band row
 * the add returned. The gig always points at a band setlist. Once an add has landed, a retry only reads the band's
 * library again: the add is never sent twice. Only the band's creator may share
 * a setlist into it, so an admin who did not create the band sees the band's setlists and the words saying why.
 */

type GroupRow = Pick<BandSetlist, "setlistId">;
type OwnRow = Pick<Setlist, "id" | "copy" | "band">;

/**
 * The step's two lists, pure. `band`: every band setlist once. `mine`: each own setlist once, leaving out the built-in
 * samples (every phone has them), a friend's saved link (not this account's to share), one another account left on this
 * phone (`foreign`) and one whose band row is in `band`. An own setlist whose add has landed stays until the list it is
 * in was read again, so it is never in neither. Judged by ids and links only.
 */
// eslint-disable-next-line react-refresh/only-export-components -- check:import-setlist bundles the pure lists from this file by name
export function setlistGroups<B extends GroupRow, O extends OwnRow>({
  bandSetlists,
  own,
  foreign,
}: {
  bandSetlists: B[];
  own: O[];
  foreign: Iterable<number>;
}): { band: B[]; mine: O[] } {
  const seenBand = new Set<string>();
  const band = bandSetlists.filter((row) => !seenBand.has(row.setlistId) && Boolean(seenBand.add(row.setlistId)));
  const left = new Set(foreign);
  const seenOwn = new Set<number>();
  const mine = own
    .filter((item) => !isBuiltInSetlist(item.id) && !isSavedLink(item) && !left.has(item.id) && !seenBand.has(item.band?.setlistId ?? ""))
    .filter((item) => !seenOwn.has(item.id) && Boolean(seenOwn.add(item.id)));
  return { band, mine };
}

const WORDS = {
  title: "Setlist",
  band: "Shared with this band",
  mine: "Mine",
  create: "Create a new setlist",
  newSetlist: "+ New setlist",
  builderTitle: "New setlist",
  gone: "That setlist isn't in the band any more. Pick another.",
  ask: (name: string, band: string) => `Share ${name} with ${band} as:`,
  blocked: (name: string, why: string) => `${name} can't be shared: ${why}`,
  sharing: "Sharing…",
  cancel: "Cancel",
  notCreator: "Only a band's creator can share setlists to it.",
  noneYet: "No setlist in this band yet.",
  refused: "The band didn't take the share. Try again later.",
  landed: (name: string, band: string) => `${name} is shared with ${band}.`,
  unread: "The band's setlists didn't load. Check your connection and tap Try again.",
  unreadSignedOut: "Sign in again to plan from it.",
  retry: "Try again",
  notLoaded: "The setlist builder couldn't load. Check your connection and try again.",
  opening: "Opening the setlist builder…",
  close: "Close",
} as const;

type BuilderProps = ComponentProps<typeof Builder>;

/** Stands where the builder will be while its code is on its way, or once it cannot load. */
function BuilderWait({ onClose, failed }: BuilderProps & { failed: boolean }) {
  const titleId = useId();
  useEscape(onClose);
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
          <h2 id={titleId}>{WORDS.builderTitle}</h2>
          <button type="button" className="account-close" aria-label={WORDS.close} onClick={onClose}>
            <CloseMark />
          </button>
        </header>
        <p className={failed ? "account-error" : undefined} role={failed ? "alert" : "status"}>
          {failed ? WORDS.notLoaded : WORDS.opening}
        </p>
      </section>
    </div>
  );
}

/** The builder loads on the first tap, as in Setlists, so the main script keeps its size. */
const SetlistBuilder = lazySheet<BuilderProps>(
  () => import("./setlist-builder").then((module) => module.SetlistBuilder),
  (props) => <BuilderWait {...props} failed />,
  (props) => <BuilderWait {...props} failed={false} />,
);

/** What the step shows besides its lists: nothing, the Private or Public question for an own setlist, or the builder. */
type Mode = { name: "list" } | { name: "ask"; id: number } | { name: "build"; target: BuilderTarget };

const rowStyle = { minHeight: "var(--touch)" };

/** One setlist to pick: its name and song count, a full touch-height row. */
function PickRow({ name, count, busy, onTap }: { name: string; count: number; busy: boolean; onTap: () => void }) {
  return (
    <button type="button" className="band-library-row" style={rowStyle} disabled={busy} onClick={onTap}>
      <span className="band-library-name">{name}</span>
      <small>{plural(count, "song")}</small>
    </button>
  );
}

export function GigSetlistPick({
  me,
  bandId,
  bandName,
  created,
  library,
  gone,
  onPicked,
}: {
  me: string;
  bandId: string;
  bandName: string;
  /** This account created the band. The server takes a setlist share from the creator only, so no one else gets Mine or Create. */
  created: boolean;
  library: BandLibrary;
  /** The route named a setlist the band no longer has. */
  gone: boolean;
  /** The band setlist the gig points at, with the band's library as read after any share. */
  onPicked: (setlistId: string, library: BandLibrary) => void;
}) {
  const [own] = useStored(loadLibrary);
  const [mode, setMode] = useState<Mode>({ name: "list" });
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [sharing, setSharing] = useState(false);
  const sharingRef = useRef(false);

  const groups = setlistGroups({ bandSetlists: library.setlists, own: own.setlists, foreign: leftSetlistIds() });
  const { band } = groups;
  const mine = created ? groups.mine : [];
  // Once its add lands it is no longer under Mine, and the question stays up until the gig has the band's library.
  const asked = mode.name === "ask" ? (own.setlists.find((item) => item.id === mode.id) ?? null) : null;
  const landed = asked?.band?.state === "linked" && asked.band.bandId === bandId;
  const block = asked ? shareBlock(asked, own.songs, bandId) : null;

  const pickOwn = (id: number) => {
    if (sharingRef.current) return;
    setError("");
    setPicked(id);
    setMode({ name: "ask", id });
  };

  const cancel = () => {
    if (sharingRef.current) return;
    setError("");
    setPicked(null);
    setMode({ name: "list" });
  };
  useEscape(() => {
    if (mode.name === "ask") cancel();
  });

  /** One share or read at a time: the guard is set before the first wait, so a double tap sends one. Words when it fails. */
  const run = async (work: () => Promise<string | null>) => {
    if (sharingRef.current) return;
    sharingRef.current = true;
    setSharing(true);
    setError("");
    const words = await work().finally(() => {
      sharingRef.current = false;
      setSharing(false);
    });
    if (words) setError(words);
  };

  /** Reads the band's library fresh and plans from the row the add returned. */
  const openAdded = async (setlistId: string): Promise<string | null> => {
    try {
      const raw = await read<WireBandLibrary>("/api/bands/library", { bandId });
      const fresh: BandLibrary = { ...raw, songs: raw.songs.map((item) => ({ ...item, song: songFromSent(item.song) })) };
      if (!fresh.setlists.some((item) => item.setlistId === setlistId)) return WORDS.refused;
      onPicked(setlistId, fresh);
      return null;
    } catch (error) {
      return error instanceof ApiError && error.status === 401 ? WORDS.unreadSignedOut : WORDS.unread;
    }
  };

  /** `addToBand` never throws; the gig waits for the band's row. */
  const share = (setlist: Setlist, choice: ShareChoice) =>
    run(async () => {
      const answer = await addToBand(me, { bandId, name: bandName }, setlist.id, choice);
      if (answer.kind === "added") return openAdded(answer.row.setlistId);
      if (answer.kind === "blocked") return WORDS.blocked(setlist.name, BLOCKED_WORDS[answer.reason]);
      return answer.why === "not-creator" ? WORDS.notCreator : ADD_WORDS[answer.why];
    });

  const closeBuilder = () => {
    const made = mode.name === "build" && mode.target.kind === "edit" ? mode.target.id : null;
    if (made !== null && loadLibrary().setlists.some((item) => item.id === made)) pickOwn(made);
    else {
      setPicked(null);
      setMode({ name: "list" });
    }
  };

  return (
    <section className="gig-setlist-pick">
      <h3>{WORDS.title}</h3>
      {gone ? (
        <p className="account-note" role="status">
          {WORDS.gone}
        </p>
      ) : null}
      {band.length > 0 ? (
        <section data-group="band">
          <h4>{WORDS.band}</h4>
          <ul className="friends-list band-library-setlists">
            {band.map((item) => (
              <li key={item.setlistId} data-setlist={item.setlistId}>
                <PickRow name={item.name} count={item.songIds.length} busy={sharing} onTap={() => onPicked(item.setlistId, library)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {mine.length > 0 ? (
        <section data-group="mine">
          <h4>{WORDS.mine}</h4>
          <ul className="friends-list band-library-setlists">
            {mine.map((item) => (
              <li key={item.id} data-own={item.id} aria-current={item.id === picked ? "true" : undefined}>
                <PickRow name={item.name} count={item.songRefs.length} busy={sharing} onTap={() => pickOwn(item.id)} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {asked ? (
        <div className="gig-setlist-ask band-library-share">
          {landed ? (
            <>
              <p className="codes-words">{WORDS.landed(asked.name, bandName)}</p>
              <button type="button" className="band-library-choice" disabled={sharing} onClick={() => void run(() => openAdded(asked.band!.setlistId))}>
                {WORDS.retry}
              </button>
            </>
          ) : block ? (
            <p className="account-error" role="alert">
              {WORDS.blocked(asked.name, BLOCKED_WORDS[block])}
            </p>
          ) : (
            <>
              <p className="codes-words">{WORDS.ask(asked.name, bandName)}</p>
              <div className="band-library-choices">
                {(Object.keys(CHOICES) as ShareChoice[]).map((key) => (
                  <div key={key}>
                    <button type="button" className="band-library-choice" disabled={sharing} onClick={() => void share(asked, key)}>
                      {CHOICES[key].label}
                    </button>
                    <small>{CHOICES[key].line}</small>
                  </div>
                ))}
              </div>
              {sharing ? (
                <p className="account-note" role="status">
                  {WORDS.sharing}
                </p>
              ) : null}
            </>
          )}
          {error ? (
            <p className="account-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" className="account-link" disabled={sharing} onClick={cancel}>
            {WORDS.cancel}
          </button>
        </div>
      ) : null}
      {created ? (
        <section data-group="new">
          <h4>{WORDS.create}</h4>
          <button type="button" className="account-secondary" disabled={sharing} onClick={() => setMode({ name: "build", target: { kind: "new" } })}>
            {WORDS.newSetlist}
          </button>
        </section>
      ) : (
        <p className="account-note">{band.length > 0 ? WORDS.notCreator : `${WORDS.noneYet} ${WORDS.notCreator}`}</p>
      )}
      {mode.name === "build" ? (
        <SetlistBuilder
          target={mode.target}
          setlists={own.setlists}
          songs={own.songs}
          onCreated={(id) => {
            setPicked(id);
            setMode({ name: "build", target: { kind: "edit", id } });
          }}
          onClose={closeBuilder}
        />
      ) : null}
    </section>
  );
}
