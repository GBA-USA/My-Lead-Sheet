import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { FieldCounter } from "./account";
import { LIBRARY_MESSAGES, plural, titleOf } from "./band-library";
import type { BandSetlist, BandSong } from "./band-library-model";
import { LiveBanner, bandSong, useBandPlay } from "./band-play";
import { MAX_KEY, withKeyStep, withMove, withoutSong, type SetlistFields } from "./band-setlist-saver";
import { StepButton } from "./controls";
import { openLive } from "./gig-live";
import type { GigPlan } from "./gig-plan-model";
import { useEscape } from "./hooks";
import { displayKeyLabel } from "./music";
import { bandLiveHref } from "./route";
import { HOLD_MS, IDLE_DRAG, MAX_SETLIST_NAME, NO_LENGTH, NO_LENGTH_LABEL, dragMove, dragPress, named, setlistRuntimeLabel, songLengthText, type DragState } from "./setlist-builder-model";
import { BandSetlistCode, CodeOfferButton } from "./setlist-code";
import { codeOffer } from "./setlist-code-model";
import { SongRowText } from "./song-row";

export { bandSong, useBandPlay };

/**
 * A setlist row's song length at the row's end: m:ss, or "-:--" named "No length" in the warning colour when the song
 * has none. Text only; tapping it does nothing. Its look is in src/setlist-builder.css, which the Setlists page loads.
 */
export function SongLength({ sec }: { sec: unknown }) {
  const text = songLengthText(sec);
  return text ? (
    <span className="setlist-song-length">{text}</span>
  ) : (
    <span className="setlist-song-length is-missing" role="img" aria-label={NO_LENGTH_LABEL}>
      {NO_LENGTH}
    </span>
  );
}

/** One song of a read-only setlist: its facts and length, or `missing` when this phone holds no copy of it. */
export function SetlistSongLine({ song, missing = titleOf(undefined) }: { song?: Pick<BandSong, "song">; missing?: string }) {
  return song ? (
    <span className="song-row-lines">
      <SongRowText song={song.song} facts titleClass="band-library-name" />
      <SongLength sec={song.song.officialRuntimeSec} />
    </span>
  ) : (
    <span className="band-library-name">{missing}</span>
  );
}

type Edit = (fields: SetlistFields) => SetlistFields;
type HeldSong = Pick<BandSong, "songId" | "song">;

/** What someone the server lets change this setlist has. `change` saves at once. */
export type SetlistEditing = {
  on: boolean;
  turn: (on: boolean) => void;
  change: (edit: Edit) => void;
  /** Opens + Add songs; `from` is the button focus goes back to. */
  addSongs: (from: HTMLElement) => void;
};

/** How the last change stands, in words, and Try again when it waits for one. */
export type SavingLine = { words: string; again?: () => void };

/**
 * A band setlist on its own screen: its live session if there is one, who shared it, the band-only line, its songs, each
 * a tap from its place in the set, and Show code. The bar with Live stays on screen however long the set is. With `editing`
 * the bar has Edit, a switch: the name becomes a field and each row gets a handle, a key stepper and Remove.
 */
export function BandSetlistView({
  me,
  bandId,
  bandName,
  setlist,
  songs,
  saving,
  editing,
  onLive,
  onEscape,
  onCodeError,
}: {
  me: string;
  bandId: string;
  bandName: string;
  setlist: BandSetlist;
  songs: HeldSong[];
  saving?: SavingLine;
  editing?: SetlistEditing;
  /** Opens the Live sheet; `from` is the button focus goes back to. */
  onLive: (from: HTMLElement) => void;
  /** Escape, when nothing on this screen takes it first. */
  onEscape?: () => void;
  onCodeError: (error: unknown) => void;
}) {
  const [showing, setShowing] = useState(false);
  /** The session this player is on the lineup of, live on this setlist now. The banner keeps it, from the list it shows. */
  const live = useRef<GigPlan | null>(null);
  /** Puts back a row that is being dragged. False when none is. */
  const dropDrag = useRef<() => boolean>(() => false);
  const onDragRows = useCallback((drop: () => boolean) => void (dropDrag.current = drop), []);
  useEscape(() => {
    // The ☰ menu takes Escape while it is open, and steps back in history to do it.
    if (dropDrag.current() || document.querySelector('.nav-menu-btn[aria-expanded="true"]')) return;
    if (showing) setShowing(false);
    else onEscape?.();
  });

  const byId = new Map(songs.map((item) => [item.songId, item]));
  const keyLabel = (songId: string, song: BandSong["song"]) => displayKeyLabel(bandSong(bandId, songId, song), setlist.keys?.[songId] ?? 0);
  /** A song as this setlist lists it: in the setlist's key. */
  const listed = (songId: string) => {
    const song = byId.get(songId)?.song;
    return song && { song: { ...song, keyLabel: keyLabel(songId, song) } };
  };
  const count = setlist.songIds.length;
  const runtimeLabel = setlistRuntimeLabel(setlist.songIds, (songId) => byId.get(songId)?.song.officialRuntimeSec);
  const code = showing && codeOffer(count, setlist.canSendOn) === "show";
  return (
    <div className="band-setlist-view">
      <LiveBanner me={me} bandId={bandId} setlistId={setlist.setlistId} live={live} />
      {editing?.on ? (
        <NameField name={setlist.name} onSave={(name) => editing.change((fields) => ({ ...fields, name }))} />
      ) : (
        <div className="band-setlist-top">
          <h3>{setlist.name}</h3>
          {code ? null : <CodeOfferButton offer={codeOffer(count, setlist.canSendOn)} onShow={() => setShowing(true)} />}
        </div>
      )}
      <p className="account-note">
        {bandName} · {plural(count, "song")} · from {setlist.sharedByName}
      </p>
      <p className="account-note band-setlist-lock">
        <span aria-hidden="true">🔒 </span>Band songs stay in {bandName}. They don't go into My Songs.
      </p>
      {runtimeLabel ? (
        <p className="setlist-runtime-total" role="status">
          {runtimeLabel}
        </p>
      ) : null}
      {code ? (
        <BandSetlistCode bandId={bandId} bandName={bandName} setlist={setlist} onHide={() => setShowing(false)} onError={onCodeError} />
      ) : count === 0 ? (
        <p className="account-note">No songs in this setlist yet.</p>
      ) : editing?.on ? (
        <EditRows setlist={setlist} byId={byId} keyLabel={keyLabel} change={editing.change} onDragRows={onDragRows} />
      ) : (
        <ol className="band-setlist-songs">
          {setlist.songIds.map((songId, index) => (
            <li key={songId}>
              <SetlistSongLine song={listed(songId)} />
              <button type="button" className="band-setlist-song" aria-label={`Open ${byId.get(songId)?.song.title ?? "this song"}`} onClick={() => openLive(live.current, () => void (window.location.hash = bandLiveHref(bandId, setlist.setlistId, index)))} />
            </li>
          ))}
        </ol>
      )}
      <div className="band-setlist-bar">
        {editing ? (
          <div className="band-setlist-saving">
            <p role="status">{saving?.words}</p>
            {saving?.again ? (
              <button type="button" className="account-link" onClick={saving.again}>
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="account-row">
          <button type="button" className="account-primary" disabled={count === 0} onClick={({ currentTarget }) => openLive(live.current, () => onLive(currentTarget))}>
            Live
          </button>
          {editing?.on ? (
            <button type="button" className="account-secondary" onClick={(event) => editing.addSongs(event.currentTarget)}>
              + Add songs
            </button>
          ) : null}
          {editing ? (
            <button
              type="button"
              className="account-secondary"
              onClick={() => {
                setShowing(false);
                editing.turn(!editing.on);
              }}
            >
              {editing.on ? "Done" : "Edit"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * The setlist's name while Edit is on. Enter or leaving the field saves it, and so does leaving the screen. Escape puts it
 * back. A name typed before another phone's rename came in never saves over it: the field shows that name and says why.
 */
function NameField({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(name);
  /** The name the draft was typed over. */
  const [from, setFrom] = useState(name);
  const [problem, setProblem] = useState("");
  if (from !== name && draft === from) {
    setFrom(name);
    setDraft(name);
  }
  const start = (next: string) => {
    setFrom(next);
    setDraft(next);
  };
  const commit = () => {
    const typed = named(draft);
    if (!typed.ok) {
      setProblem(typed.reason === "empty" ? "Give the setlist a name." : `Use ${MAX_SETLIST_NAME} characters or fewer.`);
      return start(name);
    }
    if (typed.name !== name && from !== name) {
      setProblem(LIBRARY_MESSAGES.changed);
      return start(name);
    }
    start(typed.name);
    if (typed.name !== name) onSave(typed.name);
  };
  // A tap on a button does not always take focus from the field, so a name still in it saves as the field goes.
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => {
      const typed = named(draft);
      if (typed.ok && typed.name !== name && from === name) onSave(typed.name);
    };
  });
  useEffect(() => () => leave.current(), []);
  return (
    <div className="band-setlist-name-edit">
      <label className="account-field" htmlFor={id}>
        Setlist name
      </label>
      <input
        id={id}
        className="account-input"
        autoComplete="off"
        maxLength={MAX_SETLIST_NAME}
        value={draft}
        onChange={(event) => {
          setProblem("");
          setDraft(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key !== "Escape" || draft === name) return;
          event.stopPropagation();
          start(name);
        }}
      />
      <FieldCounter value={draft} max={MAX_SETLIST_NAME} />
      {problem ? (
        <p className="account-error" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

type EditRowsProps = {
  setlist: BandSetlist;
  byId: ReadonlyMap<string, HeldSong>;
  keyLabel: (songId: string, song: BandSong["song"]) => string;
  change: (edit: Edit) => void;
  /** Hands over what puts a dragged row back; it answers false when none was up. */
  onDragRows: (drop: () => boolean) => void;
};

/** The songs with Edit on. A held handle drags its row, and the arrow keys on a handle move it one place. */
function EditRows({ setlist, byId, keyLabel, change, onDragRows }: EditRowsProps) {
  const list = useRef<HTMLOListElement>(null);
  const { songIds } = setlist;
  const move = (from: number, to: number) => change((fields) => withMove(fields, from, to));
  const { drag, shiftOf, handle } = useRowDrag(list, songIds.join("\n"), move, onDragRows);
  /** Focus stays with the row's place once the change paints, on `part` of the row there or the last one. */
  const focusAt = (index: number, part: string) =>
    requestAnimationFrame(() => {
      const parts = list.current?.querySelectorAll<HTMLElement>(part);
      parts?.[Math.min(index, parts.length - 1)]?.focus();
    });
  const onArrow = (index: number, event: ReactKeyboardEvent) => {
    const to = event.key === "ArrowUp" ? index - 1 : event.key === "ArrowDown" ? index + 1 : index;
    if (to === index) return;
    event.preventDefault();
    if (to < 0 || to >= songIds.length) return;
    move(index, to);
    focusAt(to, ".band-setlist-handle");
  };
  return (
    <ol ref={list} className="band-setlist-edit" data-dragging={drag ? "" : undefined}>
      {songIds.map((songId, index) => {
        const song = byId.get(songId)?.song;
        const title = titleOf(song && { song });
        const semitones = setlist.keys?.[songId] ?? 0;
        const stepKey = (by: 1 | -1) => change((fields) => withKeyStep(fields, songId, by));
        return (
          <li key={songId} data-song={songId} data-lifted={drag?.index === index ? "" : undefined} style={{ "--shift": `${shiftOf(index)}px` } as CSSProperties}>
            <button type="button" className="band-setlist-handle" aria-label={`Move ${title}, ${index + 1} of ${songIds.length}`} onKeyDown={(event) => onArrow(index, event)} {...handle(index)}>
              <GripMark />
            </button>
            <span className="band-setlist-edit-title">{title}</span>
            {song ? (
              <span className="band-setlist-key" role="group" aria-label={`Key of ${title}`}>
                <StepButton label={`Transpose down ${title}`} disabled={semitones <= -MAX_KEY} onClick={() => stepKey(-1)} />
                <span className="band-setlist-key-name">{keyLabel(songId, song)}</span>
                <StepButton label={`Transpose up ${title}`} disabled={semitones >= MAX_KEY} onClick={() => stepKey(1)} />
              </span>
            ) : null}
            <button
              type="button"
              className="band-setlist-remove"
              aria-label={`Remove ${title}`}
              onClick={() => {
                change((fields) => withoutSong(fields, fields.songIds.indexOf(songId)));
                focusAt(index, ".band-setlist-remove");
              }}
            >
              Remove
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** How near the top of the page, or the bar, a dragged row scrolls the page, and the furthest it does in one move. */
const EDGE_PX = 48;
const EDGE_STEP_PX = 24;

type Lift = { pointer: number; handle: HTMLElement; hold: ReturnType<typeof setTimeout>; startY: number; y: number; rows: { mid: number; height: number }[]; scroller: Element | null; startScroll: number };
type Drag = { index: number; over: number; dy: number; height: number };

/**
 * Drag and drop for the rows of `list` by their handles. The rows keep their places on the page until the drop and only
 * shift, since moving the held one would let go of the finger. `order` names the rows: when it changes under a drag, the drag ends.
 */
function useRowDrag(list: RefObject<HTMLOListElement | null>, order: string, onDrop: (from: number, to: number) => void, onDragRows: EditRowsProps["onDragRows"]) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const state = useRef<DragState>(IDLE_DRAG);
  const lift = useRef<Lift | null>(null);

  const stop = useCallback((): DragState => {
    const was = state.current;
    if (lift.current) clearTimeout(lift.current.hold);
    lift.current = null;
    state.current = IDLE_DRAG;
    setDrag(null);
    return was;
  }, []);
  useEffect(() => {
    onDragRows(() => stop().kind !== "idle");
    return () => {
      stop();
      onDragRows(() => false);
    };
  }, [order, stop, onDragRows]);

  /** Where the held row stands now, and the place it would drop into. */
  const follow = () => {
    const held = lift.current;
    if (!held || state.current.kind !== "dragging") return;
    const { index } = state.current;
    const scrolled = (held.scroller?.scrollTop ?? 0) - held.startScroll;
    const over = held.rows.filter((row, at) => at !== index && row.mid < held.y + scrolled).length;
    state.current = dragMove(state.current, held.y, over);
    setDrag({ index, over, dy: held.y - held.startY + scrolled, height: held.rows[index].height });
  };
  const raise = (index: number) => {
    const held = lift.current;
    if (!held || !list.current) return;
    clearTimeout(held.hold);
    held.rows = [...list.current.children].map((row) => {
      const box = row.getBoundingClientRect();
      return { mid: box.top + box.height / 2, height: box.height };
    });
    held.startScroll = held.scroller?.scrollTop ?? 0;
    state.current = { kind: "dragging", index, over: index };
    follow();
  };
  const scrollAtEdge = ({ scroller, y }: Lift) => {
    if (!scroller) return;
    const top = scroller.getBoundingClientRect().top + EDGE_PX;
    const bottom = (list.current?.parentElement?.querySelector(".band-setlist-bar")?.getBoundingClientRect().top ?? window.innerHeight) - EDGE_PX;
    if (y < top) scroller.scrollTop -= Math.min(EDGE_STEP_PX, top - y);
    else if (y > bottom) scroller.scrollTop += Math.min(EDGE_STEP_PX, y - bottom);
  };

  const handle = (index: number) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || lift.current) return;
      const pressed = event.currentTarget;
      pressed.setPointerCapture(event.pointerId);
      const scroller = pressed.closest("#sheet-scroll");
      lift.current = { pointer: event.pointerId, handle: pressed, hold: setTimeout(() => raise(index), HOLD_MS), startY: event.clientY, y: event.clientY, rows: [], scroller, startScroll: 0 };
      state.current = dragPress(index, event.clientY, Date.now(), event.pointerType);
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const held = lift.current;
      if (held?.pointer !== event.pointerId) return;
      held.y = event.clientY;
      if (state.current.kind === "pressing") {
        const next = dragMove(state.current, held.y, index);
        if (next.kind === "idle") return void stop();
        if (next.kind === "dragging") raise(index);
        return;
      }
      scrollAtEdge(held);
      follow();
    },
    onPointerUp: (event: ReactPointerEvent) => {
      if (lift.current?.pointer !== event.pointerId) return;
      const was = stop();
      if (was.kind === "dragging" && was.over !== was.index) onDrop(was.index, was.over);
    },
    onPointerCancel: () => void stop(),
    onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
  });

  /** How far a row stands from its place: the held one under the finger, the ones it passed one row along. */
  const shiftOf = (at: number) => {
    if (!drag) return 0;
    if (at === drag.index) return drag.dy;
    if (at > drag.index && at <= drag.over) return -drag.height;
    return at < drag.index && at >= drag.over ? drag.height : 0;
  };
  return { drag, shiftOf, handle };
}

function GripMark() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      {[4, 8, 12].flatMap((y) => [5.5, 10.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" fill="currentColor" />))}
    </svg>
  );
}
