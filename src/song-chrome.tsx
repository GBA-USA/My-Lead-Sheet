import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { Route } from "./route";
import { sheetTapIsQuiet, sheetTapQuietLeft, watchQuietFold } from "./sheet-tap";

export const FOLDS: Partial<Record<Route["name"], "song" | "list">> = { song: "song", "band-song": "song", setlists: "list", band: "list" };

const TRAVEL = 24;
const scroller = () => document.getElementById("sheet-scroll");

/** Whether the song chrome is folded, and where the sheet's current run of scrolling began: the lowest point while open, the highest while folded. */
type Fold = { folded: boolean; mark: number };

/** It folds only once the `room` above the sheet is out of view, so no gap opens under the bar. */
function foldAfterScroll(fold: Fold, top: number, room: number): Fold {
  if (fold.folded) {
    if (top > fold.mark) return { folded: true, mark: top };
    return fold.mark - top >= TRAVEL ? { folded: false, mark: top } : fold;
  }
  if (top < fold.mark) return { folded: false, mark: top };
  return top - fold.mark >= TRAVEL && top >= room ? { folded: true, mark: top } : fold;
}

export function unlockScrollTop(scrollTop: number, spacer: number, room: number): number {
  return scrollTop - spacer < room ? 0 : scrollTop;
}

/**
 * The top of a scrolling page (a song's chrome, or a list's header and tabs), keyed by `page`, in a slot as tall as
 * the folded bar. `room` is how far the open chrome reaches past the slot. At rest the room sits under the slot, so
 * #sheet-scroll starts below the open chrome. Folded or auto-scrolling (`over`), the room moves into the top of
 * #sheet-scroll and the open chrome hangs over it, so folding never resizes the scroller that auto-scroll plans against. Either way the sheet sits at the same place on screen for the same scrollTop.
 */
export function useSongChrome(page: string | null, scrolling: boolean, holdOpen: boolean, onFold: () => void) {
  const bar = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  const [room, setRoom] = useState(0);
  const fold = useRef<Fold>({ folded: false, mark: 0 });
  const latest = useRef({ room, holdOpen, onFold });
  latest.current = { room, holdOpen, onFold };
  const over = page != null && (folded || scrolling);
  const spacer = over ? room : 0;
  const wasOver = useRef(over);
  const keepTop = useRef<number | null>(null);
  if (over !== wasOver.current) {
    wasOver.current = over;
    // Read before the room moves: once it has, Chrome's scroll anchoring shifts scrollTop to follow the sheet.
    keepTop.current = scroller()?.scrollTop ?? null;
  }

  useLayoutEffect(() => {
    const el = scroller();
    if (el && keepTop.current != null) el.scrollTop = keepTop.current;
    keepTop.current = null;
  }, [over]);

  const open = () => {
    const el = scroller();
    const top = el?.scrollTop ?? 0;
    const next = fold.current.folded && !scrolling ? unlockScrollTop(top, spacer, room) : top;
    fold.current = { folded: false, mark: next };
    if (el && next !== top) el.scrollTop = next;
    setFolded(false);
  };

  useEffect(() => {
    if (page && holdOpen) open();
  }, [page, holdOpen]);

  useLayoutEffect(() => {
    const el = bar.current;
    const box = slot.current;
    if (!el || !box || folded) return;
    const measure = () => setRoom(Math.max(0, el.offsetHeight - box.offsetHeight));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [page, folded]);

  useLayoutEffect(() => {
    open();
    const el = scroller();
    if (!page || !el) return;
    let heldFold = 0;
    const commit = (held: Fold) => {
      const now = latest.current;
      if (held.folded && !fold.current.folded && !now.holdOpen) now.onFold();
      fold.current = now.holdOpen ? { ...held, folded: false } : held;
      setFolded(fold.current.folded);
    };
    const releaseHeld = () => {
      window.clearTimeout(heldFold);
      heldFold = 0;
    };
    // A fold queued during a stationary tap waits out the whole quiet window. The second tap starts
    // that window again, so a timer booked by the first tap must not commit inside it. When the
    // timer fires still quiet, it reads the live scroll and waits for whatever quiet is left.
    const queueHeld = () => {
      releaseHeld();
      heldFold = window.setTimeout(() => {
        heldFold = 0;
        if (sheetTapIsQuiet()) {
          queueHeld();
          return;
        }
        commit(foldAfterScroll(fold.current, el.scrollTop, latest.current.room));
      }, sheetTapQuietLeft());
    };
    const onScroll = () => {
      const next = foldAfterScroll(fold.current, el.scrollTop, latest.current.room);
      if (next.folded !== fold.current.folded && sheetTapIsQuiet()) {
        queueHeld();
        return;
      }
      releaseHeld();
      commit(next);
    };
    const dropWatch = watchQuietFold(releaseHeld);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      dropWatch();
      window.clearTimeout(heldFold);
      el.removeEventListener("scroll", onScroll);
    };
  }, [page]);

  const onBar = (event: MouseEvent | KeyboardEvent) => {
    if (!fold.current.folded || (event.target as Element).closest("button, a, input")) return;
    if ("key" in event && event.key !== "Enter") return;
    open();
  };

  return {
    page,
    bar,
    slot,
    folded,
    onBar,
    slotStyle: over ? undefined : { marginBottom: room },
    spacer,
    sheetStyle: page ? ({ "--chrome-over": `${over && !folded ? room : 0}px`, scrollPaddingTop: over ? room : 0 } as CSSProperties) : undefined,
  };
}

type SongChrome = ReturnType<typeof useSongChrome>;

/**
 * The same two wrappers on every route, so going between a song and a list keeps the header and tabs mounted, focus
 * included. A `list` top folds to its header row; a song's folds to the two-row playing bar.
 */
export function SongChromeSlot({ chrome, list, children }: { chrome: SongChrome; list: boolean; children: ReactNode }) {
  return (
    <div className={!chrome.page ? "song-chrome is-off" : list ? "song-chrome is-list" : "song-chrome"} ref={chrome.slot} style={chrome.slotStyle}>
      <div className="song-chrome-bar" ref={chrome.bar} data-folded={chrome.folded ? (list ? "list" : "song") : undefined} tabIndex={chrome.folded ? 0 : undefined} onClick={chrome.onBar} onKeyDown={chrome.onBar}>
        {children}
      </div>
    </div>
  );
}

export function SongChromeRoom({ chrome }: { chrome: SongChrome }) {
  return chrome.page ? <div className="song-chrome-room" style={{ height: chrome.spacer }} /> : null;
}
