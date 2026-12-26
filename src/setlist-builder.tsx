import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { FieldCounter } from "./account";
import { CloseMark } from "./close-mark";
import { BackIcon } from "./controls";
import { trapTab, useEscape, useKeyboardInset } from "./hooks";
import { matchingSongs } from "./search";
import {
  HOLD_MS,
  IDLE_DRAG,
  MAX_SETLIST_NAME,
  added,
  dragMove,
  dragPress,
  moved,
  named,
  removedAt,
  type DragState,
} from "./setlist-builder-model";
import { SongLength } from "./band-setlist-view";
import { setlistSong } from "./setlist-band-songs";
import { SetlistRuntimeTotal } from "./setlist-runtime-total";
import { CodeOfferButton } from "./setlist-code";
import { codeOffer } from "./setlist-code-model";
import { CHOICES } from "./band-library";
import { BLOCKED_WORDS, loadBands, requestFollow, shareBlock, useShareView, type FollowResult } from "./share-sync";
import type { BandSummary } from "./bands-model";
import type { ShareChoice } from "./share-rule";
import { SongRowText } from "./song-row";
import { addOwnSetlist, backupAccount, isBuiltInSetlist, isSavedLink, removeOwnSetlist, saveOwnSetlist } from "./storage";
import type { Setlist, Song, SongRef } from "./types";
import "./setlist-builder.css";

export type BuilderTarget = { kind: "new" } | { kind: "edit"; id: number };

type BuilderView = "songs" | "picker" | "delete" | "share";

const MESSAGES = {
  newTitle: "New setlist",
  nameLabel: "Setlist name",
  namePlaceholder: "Setlist name",
  save: "Save",
  close: "Close",
  back: "Back",
  addSongs: "+ Add songs",
  addTitle: "Add songs",
  addAction: "Add",
  searchSongs: "Search My Songs",
  noSongsYet: "No songs yet.",
  noSongsMatch: "No songs match.",
  noSongsInLibrary: "My Songs has no songs yet.",
  alreadyIn: "Already in this setlist",
  missingSong: "Missing from this library",
  remove: "Remove",
  deleteSetlist: "Delete setlist",
  deleteAsk: "Delete this setlist? Your songs stay in My Songs.",
  deleteYes: "Yes, delete",
  deleteKeep: "Keep",
  builtInNote: "Built-in setlists can't be deleted.",
  emptyName: "Give the setlist a name.",
  tooLongName: "Use 60 characters or fewer.",
  saveFailed: "This phone couldn't save the setlist. Free some space and try again.",
  readOnly: "A read-only link. Only the person who shared it can change it.",
  shareWithBand: "Share with a band",
  shareTitle: "Share with a band",
  shareAsk: "Pick a band. Your later changes in Mine reach it too.",
  shareLoading: "Loading your bands…",
  shareNoBand: "You're not in a band yet. Start or join one in Bands.",
  shareNotCreator: "Only a band's creator can share setlists to it.",
  shareAction: "Share",
  shareCancel: "Cancel",
  shareSharing: "Sharing…",
  alreadyShared: "Shared",
  sharedWith: (band: string) => `Shared with ${band}`,
  blockedWith: (band: string, why: string) => `Can't share with ${band}: ${why}`,
  deleteStops: (bands: string) => ` It also stops sharing with ${bands}.`,
  shareOffline: "Can't reach the server. Check your connection and try again.",
  shareSignedOut: "Sign in again to share.",
  shareSwitched: "You switched accounts. Nothing was shared.",
  shareRefused: "The band didn't take the share. Try again later.",
} as const;

const SHARE_PROBLEMS: Partial<Record<FollowResult["outcome"], string>> = {
  offline: MESSAGES.shareOffline,
  "signed-out": MESSAGES.shareSignedOut,
  switched: MESSAGES.shareSwitched,
  refused: MESSAGES.shareRefused,
  unsettled: MESSAGES.shareRefused,
};

type BandPick = { kind: "loading" | "offline" | "no-band" | "not-creator" } | { kind: "pick"; bands: BandSummary[] };

const PICK_WORDS: Record<Exclude<BandPick["kind"], "pick">, string> = {
  loading: MESSAGES.shareLoading,
  offline: MESSAGES.shareOffline,
  "no-band": MESSAGES.shareNoBand,
  "not-creator": MESSAGES.shareNotCreator,
};

function bandPick(bands: BandSummary[] | null, offline: boolean): BandPick {
  if (!bands) return { kind: offline ? "offline" : "loading" };
  if (bands.length === 0) return { kind: "no-band" };
  const created = bands.filter((band) => band.created === true);
  return created.length > 0 ? { kind: "pick", bands: created } : { kind: "not-creator" };
}

type SlotBox = { top: number; mid: number; bottom: number };

const EDGE_PX = 48;
const EDGE_STEP_PX = 24;

/**
 * One-sheet personal setlist builder: create a setlist, rename it, hold-and-drag or arrow-key reorder rows,
 * add songs from My Songs, open Show code while signed in, or delete non-built-in setlists behind a confirm. A friend's
 * setlist kept as a saved link is read-only: no rename, reorder, add or remove, and the sheet closes if it goes.
 */
export function SetlistBuilder({
  target,
  setlists,
  songs,
  held = [],
  onShowCode,
  onCreated,
  onClose,
}: {
  target: BuilderTarget;
  setlists: Setlist[];
  songs: Song[];
  /** The band songs this phone holds, so a row naming one shows it. The picker adds own songs only. */
  held?: Song[];
  onShowCode?: (setlist: Setlist) => void;
  /** Setlists keeps the builder open on the setlist it just made. Without this, Save closes and hands `onClose` its id. */
  onCreated?: (id: number) => void;
  onClose: { (): void; (savedId: number): void };
}) {
  const titleId = useId();
  const keyboard = useKeyboardInset();
  const setlist = target.kind === "edit" ? setlists.find((item) => item.id === target.id) ?? null : null;
  const readOnly = setlist ? isSavedLink(setlist) : false;

  const [nameDraft, setNameDraft] = useState(() => (setlist ? setlist.name : ""));
  const [view, setView] = useState<BuilderView>("songs");
  const [error, setError] = useState("");
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickedOrder, setPickedOrder] = useState<SongRef[]>([]);
  const [drag, setDrag] = useState<DragState>(IDLE_DRAG);
  const [shareBand, setShareBand] = useState<string | null>(null);
  const [shareChoice, setShareChoice] = useState<ShareChoice | null>(null);
  const [sharing, setSharing] = useState(false);
  const sharingRef = useRef(false);
  const owner = backupAccount();
  const shares = useShareView();
  const sharedWith = setlist && shares.owner === owner ? (shares.shared[setlist.id] ?? []) : [];
  const blockedWith = setlist && shares.owner === owner ? (shares.blocked[setlist.id] ?? []) : [];

  const nameInputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const [opener] = useState(() => document.activeElement);
  const handedOffRef = useRef(false);
  const pressedBackdropRef = useRef(false);
  const listRef = useRef<HTMLOListElement>(null);
  const dragRef = useRef<DragState>(IDLE_DRAG);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slotsRef = useRef<{ slots: SlotBox[]; startScrollTop: number }>({ slots: [], startScrollTop: 0 });
  const activePointerRef = useRef<{ id: number; el: HTMLElement | null } | null>(null);
  const creatingRef = useRef(false);
  const addingRef = useRef(false);

  const setDragSync = useCallback((next: DragState) => {
    dragRef.current = next;
    setDrag(next);
  }, []);

  const clearHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const cancelDrag = useCallback(() => {
    clearHold();
    const active = activePointerRef.current;
    if (active?.el) {
      try {
        active.el.releasePointerCapture(active.id);
      } catch {}
    }
    activePointerRef.current = null;
    if (dragRef.current.kind !== "idle") setDragSync(IDLE_DRAG);
  }, [clearHold, setDragSync]);

  // Focus the name box when opening "+ New setlist"
  useEffect(() => {
    if (target.kind === "new") {
      setNameDraft("");
      setView("songs");
      setError("");
      setPickerQuery("");
      setPickedOrder([]);
      creatingRef.current = false;
      cancelDrag();
      nameInputRef.current?.focus();
    }
  }, [target.kind, cancelDrag]);

  // Move focus into the sheet when it opens on an existing setlist
  const editId = target.kind === "edit" ? target.id : null;
  useEffect(() => {
    if (editId !== null) sheetRef.current?.focus({ preventScroll: true });
  }, [editId]);

  useEffect(() => () => {
    if (handedOffRef.current || document.querySelector("[role=dialog][aria-modal=true]")) return;
    if (opener instanceof HTMLElement && opener !== document.body && opener.isConnected) {
      opener.focus({ preventScroll: true });
    }
  }, [opener]);

  useEffect(() => {
    if (sheetRef.current && !sheetRef.current.contains(document.activeElement)) {
      sheetRef.current.focus({ preventScroll: true });
    }
  }, [view]);

  // Sync draft name when opening or updating an existing setlist, but never over a name the player is typing:
  // a rename from another phone that lands mid-typing leaves the box alone, and leaving the box saves what was typed
  const shownNameRef = useRef<{ id: number; name: string } | null>(null);
  useEffect(() => {
    if (target.kind !== "edit" || !setlist) return;
    const shown = shownNameRef.current;
    const typing =
      shown !== null &&
      shown.id === setlist.id &&
      nameDraft !== shown.name &&
      document.activeElement === nameInputRef.current;
    shownNameRef.current = { id: setlist.id, name: setlist.name };
    if (!typing) setNameDraft(setlist.name);
  }, [target.kind, setlist?.id, setlist?.name]);

  // Close if the open setlist vanished externally (for example via backup sync)
  useEffect(() => {
    if (target.kind === "edit" && !setlist) onClose();
  }, [target.kind, setlist, onClose]);

  // Reset inner view and drag state when switching setlists
  useEffect(() => {
    setView("songs");
    setError("");
    setPickerQuery("");
    setPickedOrder([]);
    setShareBand(null);
    setShareChoice(null);
    creatingRef.current = false;
    addingRef.current = false;
    cancelDrag();
  }, [target.kind, target.kind === "edit" ? target.id : -1, cancelDrag]);

  // Cleanup timer on unmount
  useEffect(() => () => clearHold(), [clearHold]);

  const commitReorder = useCallback(
    (from: number, to: number) => {
      if (!setlist || readOnly || from === to) return;
      const nextRefs = moved(setlist.songRefs, from, to);
      if (nextRefs.every((ref, i) => ref === setlist.songRefs[i])) return;
      if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {
        setError(MESSAGES.saveFailed);
        return;
      }
      setError("");
    },
    [setlist, readOnly],
  );
  const commitReorderRef = useRef(commitReorder);
  commitReorderRef.current = commitReorder;

  const computeOver = useCallback((clientY: number, fromIndex: number): number => {
    const list = listRef.current;
    const { slots, startScrollTop } = slotsRef.current;
    if (!list || slots.length === 0) return fromIndex;
    const y = clientY + (list.scrollTop - startScrollTop);
    let count = 0;
    for (let i = 0; i < slots.length; i += 1) {
      if (i !== fromIndex && slots[i].mid < y) count += 1;
    }
    return Math.max(0, Math.min(slots.length - 1, count));
  }, []);

  // A drag lifted from one list never drops into a list a sync or another tab changed underneath it
  const refsKey = setlist ? setlist.songRefs.join("\n") : "";
  useEffect(() => {
    cancelDrag();
  }, [refsKey, cancelDrag]);

  const hasRows = (setlist?.songRefs.length ?? 0) > 0;

  /** Lifts the pressed row: notes where every row sits, holds the pointer on the row, and starts the drag. */
  const liftRow = useCallback(
    (index: number) => {
      const list = listRef.current;
      if (list) {
        const slots = [...list.querySelectorAll("[data-builder-row]")].map((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, mid: r.top + r.height / 2, bottom: r.bottom };
        });
        slotsRef.current = { slots, startScrollTop: list.scrollTop };
      }
      const active = activePointerRef.current;
      if (active?.el) {
        try {
          active.el.setPointerCapture(active.id);
        } catch {}
      }
      setDragSync({ kind: "dragging", index, over: index });
    },
    [setDragSync],
  );

  useEffect(() => {
    if (target.kind !== "edit" || view !== "songs") return;
    const list = listRef.current;

    const scrollAtEdge = (clientY: number) => {
      if (!list) return;
      const box = list.getBoundingClientRect();
      const reach = Math.min(EDGE_PX, box.height / 4);
      if (clientY < box.top + reach) list.scrollTop -= Math.min(EDGE_STEP_PX, Math.ceil((box.top + reach - clientY) / 2));
      else if (clientY > box.bottom - reach) list.scrollTop += Math.min(EDGE_STEP_PX, Math.ceil((clientY - box.bottom + reach) / 2));
    };

    const onTouchMove = (event: TouchEvent) => {
      const cur = dragRef.current;
      if (cur.kind === "idle") return;
      const touch = event.touches[0];
      if (!touch) return;
      if (cur.kind === "pressing") {
        const next = dragMove(cur, touch.clientY, cur.index);
        if (next.kind === "idle") {
          clearHold();
          setDragSync(IDLE_DRAG);
        }
        return;
      }
      event.preventDefault();
      scrollAtEdge(touch.clientY);
      const over = computeOver(touch.clientY, cur.index);
      const next = dragMove(cur, touch.clientY, over);
      if (next !== cur) setDragSync(next);
    };

    const onPointerMove = (event: PointerEvent) => {
      const cur = dragRef.current;
      if (cur.kind === "idle") return;
      if (cur.kind === "pressing") {
        if (activePointerRef.current && activePointerRef.current.id !== event.pointerId) return;
        const next = dragMove(cur, event.clientY, cur.index);
        if (next.kind === "idle") {
          clearHold();
          setDragSync(IDLE_DRAG);
        } else if (next.kind === "dragging") {
          // A mouse that moves lifts the row now instead of waiting out the hold
          clearHold();
          liftRow(next.index);
          const over = computeOver(event.clientY, next.index);
          if (over !== next.index) setDragSync({ ...next, over });
        }
        return;
      }
      if (event.pointerType !== "touch") scrollAtEdge(event.clientY);
      const over = computeOver(event.clientY, cur.index);
      const next = dragMove(cur, event.clientY, over);
      if (next !== cur) setDragSync(next);
    };

    const onEnd = () => {
      clearHold();
      const cur = dragRef.current;
      if (cur.kind === "idle") return;
      setDragSync(IDLE_DRAG);
      const active = activePointerRef.current;
      if (active?.el) {
        try {
          active.el.releasePointerCapture(active.id);
        } catch {}
      }
      activePointerRef.current = null;
      if (cur.kind === "dragging") commitReorderRef.current(cur.index, cur.over);
    };

    const onCancel = () => {
      cancelDrag();
    };

    list?.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("touchend", onEnd);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("touchcancel", onCancel);
    return () => {
      list?.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchcancel", onCancel);
    };
  }, [target.kind, view, hasRows, clearHold, cancelDrag, computeOver, setDragSync, liftRow]);

  const handleEscape = useCallback(() => {
    if (dragRef.current.kind !== "idle") {
      cancelDrag();
      return;
    }
    if (view !== "songs") {
      setView("songs");
      setPickedOrder([]);
      setPickerQuery("");
      setShareBand(null);
      setShareChoice(null);
      setError("");
      addingRef.current = false;
      return;
    }
    onClose();
  }, [view, cancelDrag, onClose]);

  useEscape(handleEscape);

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    if (creatingRef.current) return;
    const res = named(nameDraft);
    if (!res.ok) {
      setError(res.reason === "empty" ? MESSAGES.emptyName : MESSAGES.tooLongName);
      return;
    }
    creatingRef.current = true;
    const id = addOwnSetlist({ name: res.name, songIds: [] });
    if (id === null) {
      creatingRef.current = false;
      setError(MESSAGES.saveFailed);
      return;
    }
    setError("");
    if (onCreated) onCreated(id);
    else onClose(id);
  };

  const commitRename = () => {
    if (!setlist || readOnly) return;
    const res = named(nameDraft);
    if (!res.ok) {
      setError(res.reason === "empty" ? MESSAGES.emptyName : MESSAGES.tooLongName);
      setNameDraft(setlist.name);
      return;
    }
    if (res.name === setlist.name) {
      setError("");
      setNameDraft(res.name);
      return;
    }
    if (!saveOwnSetlist(setlist.id, res.name, setlist.songRefs)) {
      setError(MESSAGES.saveFailed);
      setNameDraft(setlist.name);
      return;
    }
    setError("");
    setNameDraft(res.name);
  };

  const onNameBlur = (event: FocusEvent<HTMLInputElement>) => {
    const next = event.relatedTarget as HTMLElement | null;
    if (next?.closest(".account-close")) return;
    commitRename();
  };

  const onNameKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitRename();
    }
  };

  const onRowPointerDown = (index: number, event: ReactPointerEvent<HTMLLIElement>) => {
    if (readOnly || event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".setlist-builder-remove")) return;
    clearHold();
    const rowEl = event.currentTarget;
    const pointerId = event.pointerId;
    activePointerRef.current = { id: pointerId, el: rowEl };
    setDragSync(dragPress(index, event.clientY, Date.now(), event.pointerType));
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      if (dragRef.current.kind !== "pressing" || dragRef.current.index !== index) return;
      liftRow(index);
    }, HOLD_MS);
  };

  const focusHandleAt = (index: number) => {
    requestAnimationFrame(() => {
      const handles = listRef.current?.querySelectorAll<HTMLButtonElement>(".setlist-builder-handle");
      handles?.[index]?.focus();
    });
  };

  const onHandleKeyDown = (index: number, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!setlist || readOnly) return;
    if (event.key === "ArrowUp" && index > 0) {
      event.preventDefault();
      const nextRefs = moved(setlist.songRefs, index, index - 1);
      if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {
        setError(MESSAGES.saveFailed);
      } else {
        setError("");
        focusHandleAt(index - 1);
      }
    } else if (event.key === "ArrowDown" && index < setlist.songRefs.length - 1) {
      event.preventDefault();
      const nextRefs = moved(setlist.songRefs, index, index + 1);
      if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {
        setError(MESSAGES.saveFailed);
      } else {
        setError("");
        focusHandleAt(index + 1);
      }
    }
  };

  const removeRow = (index: number) => {
    if (!setlist || readOnly) return;
    const nextRefs = removedAt(setlist.songRefs, index);
    if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {
      setError(MESSAGES.saveFailed);
      return;
    }
    setError("");
  };

  const togglePick = (ref: SongRef) => {
    setPickedOrder((current) => (current.includes(ref) ? current.filter((item) => item !== ref) : [...current, ref]));
  };

  const commitAdd = () => {
    if (!setlist || readOnly || addingRef.current || pickedOrder.length === 0) return;
    addingRef.current = true;
    const nextRefs = added(setlist.songRefs, pickedOrder);
    if (nextRefs.length === setlist.songRefs.length) {
      setPickedOrder([]);
      setPickerQuery("");
      setView("songs");
      addingRef.current = false;
      return;
    }
    if (!saveOwnSetlist(setlist.id, setlist.name, nextRefs)) {
      setError(MESSAGES.saveFailed);
      addingRef.current = false;
      return;
    }
    setError("");
    setPickedOrder([]);
    setPickerQuery("");
    setView("songs");
    addingRef.current = false;
  };

  const openShare = () => {
    setError("");
    setShareBand(null);
    setShareChoice(null);
    setView("share");
    if (owner) loadBands(owner);
  };

  /** One share at a time: a second tap while one runs does nothing, and the run itself never makes a second band row. */
  const share = async () => {
    if (!setlist || !owner || !shareBand || !shareChoice || sharingRef.current) return;
    sharingRef.current = true;
    setSharing(true);
    setError("");
    const result = await requestFollow(owner, { setlistId: setlist.id, bandId: shareBand, choice: shareChoice });
    sharingRef.current = false;
    setSharing(false);
    const done = result.shared[setlist.id]?.some((item) => item.bandId === shareBand);
    if (done) {
      setShareBand(null);
      setShareChoice(null);
      setView("songs");
      return;
    }
    setError(SHARE_PROBLEMS[result.outcome] ?? MESSAGES.shareRefused);
  };

  const confirmDelete = () => {
    if (!setlist) return;
    if (!removeOwnSetlist(setlist.id)) {
      setError(MESSAGES.saveFailed);
      return;
    }
    setError("");
    onClose();
  };

  const heading =
    target.kind === "new"
      ? MESSAGES.newTitle
      : view === "picker"
        ? MESSAGES.addTitle
        : view === "share"
          ? MESSAGES.shareTitle
          : setlist?.name ?? "";

  const displayedItems = (() => {
    if (!setlist) return [];
    const base = setlist.songRefs.map((ref, origIndex) => ({ ref, origIndex }));
    if (drag.kind !== "dragging" || drag.index === drag.over) return base;
    const next = [...base];
    const [picked] = next.splice(drag.index, 1);
    next.splice(drag.over, 0, picked);
    return next;
  })();

  const filteredSongs = view === "picker" ? matchingSongs(songs, pickerQuery) : [];
  const builtIn = setlist ? isBuiltInSetlist(setlist.id) : false;

  const sheet = (
    <div
      className="account-backdrop"
      style={{ "--keyboard": `${keyboard}px` } as CSSProperties}
      onPointerDown={(event) => {
        pressedBackdropRef.current = event.target === event.currentTarget;
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={(event) => {
        const pressedHere = pressedBackdropRef.current;
        pressedBackdropRef.current = false;
        if (pressedHere && event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={sheetRef}
        tabIndex={-1}
        className="setlist-builder"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={trapTab}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="account-top">
          <div className="setlist-builder-head-left">
            {target.kind === "edit" && view !== "songs" ? (
              <button
                type="button"
                className="setlist-builder-back"
                aria-label={MESSAGES.back}
                onClick={() => {
                  setView("songs");
                  setPickedOrder([]);
                  setPickerQuery("");
                  setError("");
                  addingRef.current = false;
                }}
              >
                <BackIcon />
              </button>
            ) : null}
            <h2 id={titleId}>{heading}</h2>
          </div>
          <button
            type="button"
            className="account-close setlist-builder-close"
            aria-label={MESSAGES.close}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onClose()}
          >
            <CloseMark />
          </button>
        </header>

        {error ? (
          <p className="account-error" role="alert">
            {error}
          </p>
        ) : null}

        {target.kind === "new" ? (
          <form className="account-form" onSubmit={handleCreate}>
            <div className="setlist-builder-name-wrap">
              <input
                ref={nameInputRef}
                type="text"
                className="account-input setlist-builder-name"
                aria-label={MESSAGES.nameLabel}
                placeholder={MESSAGES.namePlaceholder}
                maxLength={MAX_SETLIST_NAME}
                value={nameDraft}
                onChange={(event) => {
                  setNameDraft(event.target.value);
                  if (error) setError("");
                }}
              />
              <FieldCounter value={nameDraft} max={MAX_SETLIST_NAME} />
            </div>
            <div className="setlist-builder-footer">
              <button type="submit" className="account-primary">
                {MESSAGES.save}
              </button>
            </div>
          </form>
        ) : !setlist ? null : view === "picker" ? (
          <div className="setlist-picker">
            <div className="setlist-picker-search">
              <span className="setlist-picker-search-icon" aria-hidden="true">
                <SearchMark />
              </span>
              <input
                type="search"
                className="setlist-picker-input"
                aria-label={MESSAGES.searchSongs}
                placeholder={MESSAGES.searchSongs}
                value={pickerQuery}
                onChange={(event) => setPickerQuery(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            {filteredSongs.length === 0 ? (
              <p className="account-note" role="status">
                {pickerQuery.trim() ? MESSAGES.noSongsMatch : MESSAGES.noSongsInLibrary}
              </p>
            ) : (
              <ul className="setlist-picker-list">
                {filteredSongs.map((song) => {
                  const inSetlist = setlist.songRefs.includes(song.ref);
                  const checked = inSetlist || pickedOrder.includes(song.ref);
                  return (
                    <li key={song.ref}>
                      <label className={inSetlist ? "setlist-picker-row is-in" : "setlist-picker-row"}>
                        <input
                          type="checkbox"
                          className="setlist-picker-check"
                          checked={checked}
                          disabled={inSetlist}
                          onChange={() => {
                            if (!inSetlist) togglePick(song.ref);
                          }}
                        />
                        <span className="setlist-picker-song">
                          <SongRowText song={song} facts />
                          {inSetlist ? <span className="setlist-picker-in">{MESSAGES.alreadyIn}</span> : null}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {pickedOrder.length > 0 ? (
              <div className="setlist-builder-footer">
                <button type="button" className="account-primary" onClick={commitAdd}>
                  {MESSAGES.addAction}
                </button>
              </div>
            ) : null}
          </div>
        ) : view === "share" ? (
          <ShareView
            setlist={setlist}
            songs={songs}
            pick={bandPick(shares.owner === owner ? shares.bands : null, shares.owner === owner && shares.outcome === "offline")}
            sharedTo={new Set(sharedWith.map((item) => item.bandId))}
            band={shareBand}
            choice={shareChoice}
            busy={sharing}
            onBand={(bandId) => {
              setError("");
              setShareBand(bandId);
              setShareChoice(null);
            }}
            onChoice={setShareChoice}
            onShare={share}
            onCancel={() => {
              setShareBand(null);
              setShareChoice(null);
              setError("");
              setView("songs");
            }}
          />
        ) : view === "delete" ? (
          <div className="setlist-builder-confirm">
            <p className="account-note">
              {MESSAGES.deleteAsk}
              {sharedWith.length > 0 ? MESSAGES.deleteStops(sharedWith.map((item) => item.name).join(", ")) : ""}
            </p>
            <div className="setlist-builder-confirm-actions">
              <button type="button" className="setlist-builder-danger" onClick={confirmDelete}>
                {MESSAGES.deleteYes}
              </button>
              <button
                type="button"
                className="account-secondary"
                onClick={() => {
                  setView("songs");
                  setError("");
                }}
              >
                {MESSAGES.deleteKeep}
              </button>
            </div>
          </div>
        ) : (
          <>
            {readOnly ? (
              <div className="setlist-builder-name-wrap">
                <p className="setlist-from">From {setlist.copy?.from?.name}</p>
                <p className="account-note">{MESSAGES.readOnly}</p>
              </div>
            ) : (
              <div className="setlist-builder-name-wrap">
                <input
                  ref={nameInputRef}
                  type="text"
                  className="account-input setlist-builder-name"
                  aria-label={MESSAGES.nameLabel}
                  placeholder={MESSAGES.namePlaceholder}
                  maxLength={MAX_SETLIST_NAME}
                  value={nameDraft}
                  onChange={(event) => {
                    setNameDraft(event.target.value);
                    if (error) setError("");
                  }}
                  onBlur={onNameBlur}
                  onKeyDown={onNameKeyDown}
                />
                <FieldCounter value={nameDraft} max={MAX_SETLIST_NAME} />
              </div>
            )}

            {sharedWith.length > 0 || blockedWith.length > 0 ? (
              <div className="setlist-builder-name-wrap setlist-builder-shares" role="status">
                {sharedWith.map((item) => {
                  const block = blockedWith.find((other) => other.bandId === item.bandId);
                  return (
                    <p key={item.bandId} className={block ? "account-error" : "setlist-from"}>
                      {block ? MESSAGES.blockedWith(item.name, BLOCKED_WORDS[block.reason]) : MESSAGES.sharedWith(item.name)}
                    </p>
                  );
                })}
              </div>
            ) : null}

            {setlist.songRefs.length === 0 ? (
              <p className="account-note" role="status">
                {MESSAGES.noSongsYet}
              </p>
            ) : (
              <ol className="setlist-builder-list" ref={listRef}>
                {displayedItems.map((item, displayIndex) => {
                  const song = setlistSong(songs, held, item.ref);
                  const isDragged = drag.kind === "dragging" && drag.index === item.origIndex;
                  const songLabel = song?.title ?? MESSAGES.missingSong;
                  const text = (
                    <span className="setlist-builder-song">
                      {song ? <SongRowText song={song} facts /> : <span className="song-artist">{MESSAGES.missingSong}</span>}
                    </span>
                  );
                  // A song not on this phone has no length to show, and no "-:--" either.
                  const length = song ? <SongLength sec={song.officialRuntimeSec} /> : null;
                  if (readOnly)
                    return (
                      <li key={`${item.origIndex}-${item.ref}`} data-builder-row="" className="setlist-builder-row">
                        {text}
                        {length}
                      </li>
                    );
                  return (
                    <li
                      key={`${item.origIndex}-${item.ref}`}
                      data-builder-row=""
                      data-dragging={isDragged ? "true" : undefined}
                      className={isDragged ? "setlist-builder-row is-dragging" : "setlist-builder-row"}
                      onPointerDown={(event) => onRowPointerDown(displayIndex, event)}
                      onContextMenu={(event) => event.preventDefault()}
                    >
                      <button
                        type="button"
                        className="setlist-builder-handle"
                        aria-label={`Reorder ${songLabel}`}
                        onKeyDown={(event) => onHandleKeyDown(displayIndex, event)}
                      >
                        <GripMark />
                      </button>
                      {text}
                      {length}
                      <button
                        type="button"
                        className="setlist-builder-remove"
                        aria-label={`${MESSAGES.remove} ${songLabel}`}
                        onClick={() => removeRow(displayIndex)}
                      >
                        {MESSAGES.remove}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}

            <SetlistRuntimeTotal refs={setlist.songRefs} songs={[...songs, ...held]} />

            <div className="setlist-builder-footer setlist-builder-songs-footer">
              <div className="setlist-builder-footer-main">
                {readOnly ? null : (
                  <button
                    type="button"
                    className="account-primary"
                    onClick={() => {
                      setError("");
                      setPickedOrder([]);
                      setPickerQuery("");
                      addingRef.current = false;
                      setView("picker");
                    }}
                  >
                    {MESSAGES.addSongs}
                  </button>
                )}
                {readOnly || !owner ? null : (
                  <button type="button" className="account-secondary setlist-builder-share" onClick={openShare}>
                    {MESSAGES.shareWithBand}
                  </button>
                )}
                {onShowCode ? (
                  <CodeOfferButton
                    offer={codeOffer(setlist.songRefs.length, setlist.copy?.canSendOn !== false)}
                    onShow={() => {
                      handedOffRef.current = true;
                      onClose();
                      onShowCode(setlist);
                    }}
                  />
                ) : null}
              </div>
              <div className="setlist-builder-footer-end">
                {builtIn ? (
                  <p className="account-note">{MESSAGES.builtInNote}</p>
                ) : (
                  <button
                    type="button"
                    className="account-secondary setlist-builder-delete"
                    onClick={() => {
                      setError("");
                      setView("delete");
                    }}
                  >
                    {MESSAGES.deleteSetlist}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );

  return createPortal(sheet, document.body);
}

/** Pick a band, then Private or Public once. A band the setlist can't go to says why instead of offering the choice. */
function ShareView({
  setlist,
  songs,
  pick,
  sharedTo,
  band,
  choice,
  busy,
  onBand,
  onChoice,
  onShare,
  onCancel,
}: {
  setlist: Setlist;
  songs: Song[];
  pick: BandPick;
  sharedTo: ReadonlySet<string>;
  band: string | null;
  choice: ShareChoice | null;
  busy: boolean;
  onBand: (bandId: string) => void;
  onChoice: (choice: ShareChoice) => void;
  onShare: () => void;
  onCancel: () => void;
}) {
  const picked = pick.kind === "pick" ? (pick.bands.find((item) => item.bandId === band) ?? null) : null;
  const block = picked ? shareBlock(setlist, songs, picked.bandId) : null;
  return (
    <div className="band-library-share setlist-builder-share-view">
      {pick.kind !== "pick" ? (
        <p className="account-note" role="status">
          {PICK_WORDS[pick.kind]}
        </p>
      ) : (
        <>
          <p className="account-note">{MESSAGES.shareAsk}</p>
          <ul className="band-library-choices setlist-builder-bands">
            {pick.bands.map((item) => (
              <li key={item.bandId}>
                <button
                  type="button"
                  className="band-library-pick-row setlist-builder-band"
                  aria-pressed={band === item.bandId}
                  disabled={sharedTo.has(item.bandId)}
                  onClick={() => onBand(item.bandId)}
                >
                  {item.name}
                  {sharedTo.has(item.bandId) ? <small>{MESSAGES.alreadyShared}</small> : null}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {picked && block ? (
        <p className="account-error" role="alert">
          {`It can't be shared: ${BLOCKED_WORDS[block]}`}
        </p>
      ) : null}
      {picked && !block ? (
        <div className="band-library-choices setlist-builder-choices" role="group" aria-label={`Share with ${picked.name} as`}>
          {(Object.keys(CHOICES) as ShareChoice[]).map((key) => (
            <div key={key}>
              <button type="button" className="band-library-choice setlist-builder-choice" aria-pressed={choice === key} onClick={() => onChoice(key)}>
                {CHOICES[key].label}
              </button>
              <small>{CHOICES[key].line}</small>
            </div>
          ))}
        </div>
      ) : null}
      <div className="setlist-builder-footer">
        {picked && !block ? (
          <button type="button" className="account-primary" disabled={busy || choice === null} onClick={onShare}>
            {busy ? MESSAGES.shareSharing : MESSAGES.shareAction}
          </button>
        ) : null}
        <button type="button" className="account-secondary" onClick={onCancel}>
          {MESSAGES.shareCancel}
        </button>
      </div>
    </div>
  );
}

function GripMark() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="5.5" cy="4" r="1.2" fill="currentColor" />
      <circle cx="10.5" cy="4" r="1.2" fill="currentColor" />
      <circle cx="5.5" cy="8" r="1.2" fill="currentColor" />
      <circle cx="10.5" cy="8" r="1.2" fill="currentColor" />
      <circle cx="5.5" cy="12" r="1.2" fill="currentColor" />
      <circle cx="10.5" cy="12" r="1.2" fill="currentColor" />
    </svg>
  );
}

function SearchMark() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.5 10.5 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
