import { createElement as h, useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { plural, SetlistEditor, type SetlistFields } from "./band-library";
import { songFromSent, type BandSetlist, type WireBandLibrary } from "./band-library-model";
import { BandSetlistView, SetlistSongLine } from "./band-setlist-view";
import { message, unreachable } from "./bands-sheet";
import { HoldMenu, useHoldMenu } from "./hold-menu";
import { useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { LiveChoiceProps } from "./live-choice";
import {
  allOnPhone,
  friendKey,
  fromName,
  heldFor,
  holdSharedSetlists,
  onPhoneChange,
  phoneGeneration,
  sharedKey,
  sharedSetlistsOnPhone,
  type CachedBandSong,
  type SharedSetlist,
} from "./phone-db";
import { bandLiveHref, type SetlistMark } from "./route";
import { SetlistRuntimeTotal } from "./setlist-runtime-total";
import { isSavedLink, songByRef } from "./storage";
import type { Setlist, Song } from "./types";
import { read } from "./within";

/*
 * Shared with me as the player sees it: the section of rows and the two read-only views. This module loads after the
 * Setlists page's first paint, through `lazySheet` in src/library-lists.tsx, so the main script keeps its size (the
 * service worker holds every built file, so it shows offline too). It is a .ts file, so it builds its elements with
 * `createElement` (`h`); the sync, the hook and the row keys stay in src/library-lists.tsx.
 */

/** What Shared with me opened: a band setlist saved on the phone, or a setlist a friend sent that this phone kept. */
export type SharedOpen = { kind: "band"; row: SharedSetlist } | { kind: "friend"; setlist: Setlist };

export type SharedAreaProps = {
  userId: string;
  rows: SharedSetlist[];
  friends: Setlist[];
  songs: Song[];
  ready: boolean;
  /** The server has answered this account's sync for this mark, so a mark no row matches is gone, not unsynced. */
  judged: boolean;
  offline: boolean;
  query: string;
  /** The band setlist, or the band's setlists, an old band link or a code named: marked rows, or the gone words. */
  mark: SetlistMark | null;
  /** The setlist open read-only in place of the page, or null for the Shared with me section. */
  open: SharedOpen | null;
  onOpen: (key: string) => void;
  onClose: () => void;
  /** The open band setlist read the band's library after a save, so a page with its own copy of the rows reads it too. */
  onChanged?: () => void;
};

const WORDS = {
  empty: "Nothing shared with you yet. A setlist a band of yours shares, or one a friend sends you, shows here.",
  noMatch: "No shared setlists match.",
  offline: "No signal. These are the shared setlists saved on this phone.",
  friendCopy: "Your copy is under Mine, where you can change it.",
  savedLink: (name: string) => `A read-only link. It stays under Mine until ${name} stops sharing it.`,
  missing: "Missing from this library",
  gone: "That setlist isn't shared with you any more.",
  bandNone: "No setlists from that band are shared with you.",
  backToBands: "Back to Bands",
  tryAgain: "Try again",
  opening: (name: string) => `Opening ${name}…`,
  live: "Live",
  liveOpening: "Opening Live…",
  liveNotLoaded: "Go Live with Band couldn't load. Play Solo still works.",
  solo: "Play Solo",
  close: "Close",
};

/** Live on a band setlist, on its row or in its view: Play Solo or Go Live with Band. It loads on its first open. */
const LiveChoice = lazySheet<LiveChoiceProps>(
  () => import("./live-choice").then((module) => module.LiveChoice),
  (props) => h(LiveNote, { ...props, failed: true }),
  (props) => h(LiveNote, { ...props, failed: false }),
);

/** Stands where the Live sheet will be while its code is on its way, or once it cannot load. Play Solo needs none of that code. */
function LiveNote({ onSolo, onClose, failed }: LiveChoiceProps & { failed: boolean }) {
  const titleId = useId();
  useEscape(onClose);
  return createPortal(
    h(
      "div",
      { className: "account-backdrop", onClick: onClose },
      h(
        "section",
        { className: "account-sheet", role: "dialog", "aria-modal": true, "aria-labelledby": titleId, onClick: (event: { stopPropagation(): void }) => event.stopPropagation() },
        h("h2", { id: titleId, className: "setlists-part-head" }, WORDS.live),
        h("p", failed ? { className: "account-error", role: "alert" } : { className: "account-note", role: "status" }, failed ? WORDS.liveNotLoaded : WORDS.liveOpening),
        h(
          "div",
          { className: "account-row" },
          h("button", { type: "button", className: "account-primary", onClick: onSolo }, WORDS.solo),
          h("button", { type: "button", className: "account-link", onClick: onClose }, WORDS.close),
        ),
      ),
    ),
    document.body,
  );
}

/** The Live sheet for `row`. Its key is the account, so another account on this phone starts with no ticks. */
const liveChoice = (row: SharedSetlist, userId: string, onClose: () => void) => {
  const { bandId, setlist } = row;
  const { setlistId, name } = setlist;
  return h(LiveChoice, { key: userId, me: userId, bandId, setlistId, name, onSolo: () => openHash(bandLiveHref(bandId, setlistId, 0)), onClose });
};

/** Who shared a band setlist, as its row says it: "Shared by you · The Band" or "Shared by Sam · The Band". */
export const sharedByLine = (row: SharedSetlist, userId: string) =>
  `Shared by ${row.setlist.sharedBy === userId ? "you" : row.setlist.sharedByName} · ${row.bandName}`;

/** A row matches a search by its name, its band, or who shared or sent it. */
const matches = (texts: string[], query: string) => {
  const words = query.trim().toLowerCase();
  return !words || texts.some((text) => text.toLowerCase().includes(words));
};

/** The section of rows, or the one setlist `open` read-only. Only the sharer of a legacy band setlist edits, from its view. */
export function SharedSetlistsArea({ userId, rows, friends, songs, ready, judged, offline, query, mark, open, onOpen, onClose, onChanged }: SharedAreaProps) {
  if (open?.kind === "band") return h(BandOpen, { row: open.row, userId, onBack: onClose, onChanged });
  if (open) return h(FriendOpen, { setlist: open.setlist, songs, onBack: onClose });
  return h(SharedSetlists, { userId, rows, friends, ready, judged, offline, query, mark, onOpen });
}

const isMarked = (row: SharedSetlist, mark: SetlistMark | null) => !!mark && row.bandId === mark.bandId && (mark.setlistId === null || row.setlist.setlistId === mark.setlistId);

/** The words for a link whose band setlist, or band's setlists, no row here matches; null when one does. Every mark form gets words. */
const goneWords = (mark: SetlistMark | null, rows: SharedSetlist[]) =>
  !mark || rows.some((row) => isMarked(row, mark)) ? null : mark.setlistId ? WORDS.gone : WORDS.bandNone;

/** Each band setlist this account can see, saved on the phone, and each friend setlist kept, labeled with who shared it. */
function SharedSetlists({
  userId,
  rows,
  friends,
  ready,
  judged,
  offline,
  query,
  mark,
  onOpen,
}: Pick<SharedAreaProps, "userId" | "rows" | "friends" | "ready" | "judged" | "offline" | "query" | "mark" | "onOpen">) {
  const headId = useId();
  const toMarked = useCallback((row: HTMLButtonElement | null) => row?.scrollIntoView({ block: "nearest" }), []);
  const gone = judged ? goneWords(mark, rows) : null;
  const shown = rows.filter((row) => matches([row.setlist.name, row.bandName, row.setlist.sharedByName], query));
  const friendsShown = friends.filter((setlist) => matches([setlist.name, fromName(setlist)], query));
  const items = [
    ...shown.map((row) => ({
      key: sharedKey(row),
      name: row.setlist.name,
      songs: row.setlist.songIds.length,
      by: sharedByLine(row, userId),
      marked: isMarked(row, mark),
      live: row,
    })),
    ...friendsShown.map((setlist) => ({
      key: friendKey(setlist),
      name: setlist.name,
      songs: setlist.songRefs.length,
      by: `From ${fromName(setlist)}`,
      marked: false,
      live: `#/live/${setlist.id}/0`,
    })),
  ];
  return h(
    "section",
    { className: "shared-setlists", "aria-labelledby": headId, "data-ready": ready },
    h("h2", { id: headId, className: "setlists-part-head" }, "Shared with me"),
    offline ? h("p", { className: "shared-setlists-note", role: "status" }, WORDS.offline) : null,
    gone ? h("p", { className: "shared-setlists-note shared-setlists-gone", role: "status" }, `${gone} `, h("a", { href: "#/bands" }, WORDS.backToBands)) : null,
    !ready
      ? null
      : rows.length + friends.length === 0
        ? h("p", { className: "search-empty shared-setlists-empty" }, WORDS.empty)
        : items.length === 0
          ? h("p", { className: "search-empty" }, WORDS.noMatch)
          : h(
              "ul",
              { className: "song-list" },
              items.map((item, index) =>
                h(SharedRow, { key: item.key, item, userId, first: item.marked && !items.slice(0, index).some((other) => other.marked), toMarked, onOpen }),
              ),
            ),
  );
}

/** Goes to `hash`, from a menu choice. */
const openHash = (hash: string) => {
  window.location.hash = hash;
};

type SharedItem = { key: string; name: string; songs: number; by: string; marked: boolean; live: SharedSetlist | string };

/**
 * One Shared with me row: a tap opens it read-only, and a hold, the menu key or a right-click opens its menu. Shared
 * with you is read-only, so the menu has Live only, as the opened view does. `live` is a band setlist's row, which Live
 * asks about, or a friend's setlist's address, which it goes to.
 */
function SharedRow({ item, userId, first, toMarked, onOpen }: { item: SharedItem; userId: string; first: boolean; toMarked: (row: HTMLButtonElement | null) => void; onOpen: (key: string) => void }) {
  const { key, name, songs, by, marked, live } = item;
  const menu = useHoldMenu<HTMLButtonElement>();
  const { setRow } = menu;
  const [choosing, setChoosing] = useState(false);
  const ref = useCallback(
    (row: HTMLButtonElement | null) => {
      setRow(row);
      if (first) toMarked(row);
    },
    [first, toMarked, setRow],
  );
  const count = plural(songs, "song");
  return h(
    "li",
    { className: "hold-menu-anchor" },
    h(
      "button",
      {
        type: "button",
        className: "song-row shared-setlist-row hold-menu-row",
        "data-key": key,
        "data-name": name,
        "aria-label": `${name}, ${count}, ${by}`,
        "aria-current": marked ? "true" : undefined,
        ref,
        ...menu.row,
        onClick: menu.tap(() => onOpen(key)),
      },
      h("span", { className: "song-title" }, name),
      h("span", { className: "song-artist shared-setlist-count" }, count),
      h("span", { className: "song-meta shared-setlist-by" }, by),
    ),
    menu.open
      ? h(HoldMenu, {
          label: name,
          row: menu.rowNode,
          onClose: menu.close,
          items: [
            {
              label: "Live",
              disabled: songs === 0,
              onPick: () => {
                if (typeof live === "string") {
                  menu.dismiss();
                  return openHash(live);
                }
                // Focus is back on the row first, so the page keeps its place under the sheet.
                menu.close();
                setChoosing(true);
              },
            },
          ],
        })
      : null,
    choosing && typeof live !== "string"
      ? liveChoice(live, userId, () => {
          menu.rowNode()?.focus({ preventScroll: true });
          setChoosing(false);
        })
      : null,
  );
}

/** A friend's setlist: read-only, with Live. An older copy under Mine can change; a saved link is read-only there too. */
function FriendOpen({ setlist, songs, onBack }: { setlist: Setlist; songs: Song[]; onBack: () => void }) {
  useEscape(onBack);
  const count = setlist.songRefs.length;
  return h(
    "div",
    { className: "shared-setlist-open", "data-key": friendKey(setlist) },
    h(
      "div",
      { className: "band-setlist-view" },
      h("div", { className: "band-setlist-top" }, h("h3", null, setlist.name)),
      h("p", { className: "account-note" }, `${plural(count, "song")} · From ${fromName(setlist)}`),
      h("p", { className: "account-note" }, isSavedLink(setlist) ? WORDS.savedLink(fromName(setlist)) : WORDS.friendCopy),
      h(SetlistRuntimeTotal, { refs: setlist.songRefs, songs }),
      count === 0
        ? h("p", { className: "account-note" }, "No songs in this setlist yet.")
        : h(
            "ol",
            { className: "band-setlist-songs" },
            setlist.songRefs.map((ref, index) => {
              const song = songByRef(songs, ref);
              return h("li", { key: `${ref}-${index}` }, h(SetlistSongLine, { song: song && { song }, missing: WORDS.missing }));
            }),
          ),
      h(
        "div",
        { className: "account-row" },
        h(
          "button",
          { type: "button", className: "account-primary", disabled: count === 0, onClick: () => window.location.assign(`#/live/${setlist.id}/0`) },
          "Live",
        ),
        h("button", { type: "button", className: "account-link", onClick: onBack }, "Back"),
      ),
    ),
  );
}

const stay = () => {};

/**
 * A band setlist: read-only, its songs read from the phone, Live and Show code. Its sharer gets Edit when no setlist of
 * theirs feeds it (`localId` null, a legacy band setlist); a row their own setlist follows changes under Mine.
 */
function BandOpen({ row, userId, onBack, onChanged }: { row: SharedSetlist; userId: string; onBack: () => void; onChanged?: () => void }) {
  const phone = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  /** The band's songs on this phone; null until the read settles, so no song shows as missing while it loads. */
  const [held, setHeld] = useState<CachedBandSong[] | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The last save had no answer: the editor keeps the edits and its submit says Try again. */
  const [unanswered, setUnanswered] = useState(false);
  /** The rev the open editor started from, so a refresh behind it never passes off its older text as a change to newer rows. */
  const [editBaseRev, setEditBaseRev] = useState<number | null>(null);
  /** What this view's last save, or the library read after it, returned: shown until `row` catches up with its rev. */
  const [fresh, setFresh] = useState<BandSetlist | null>(null);
  /** The Live button, while the sheet it opened shows: Escape is the sheet's then, and focus goes back to the button. */
  const [liveFrom, setLiveFrom] = useState<HTMLElement | null>(null);
  useEscape(liveFrom ? stay : onBack);
  const setlist = fresh && fresh.setlistId === row.setlist.setlistId && fresh.rev > row.setlist.rev ? fresh : row.setlist;
  const editable = setlist.sharedBy === userId && setlist.localId === null;

  useEffect(() => {
    let current = true;
    // Nothing on this phone is this account's: it shows no songs, read after the effect like a real read.
    (heldFor(userId) ? allOnPhone("bandSongs") : Promise.resolve([])).then(
      (rows) =>
        current &&
        setHeld(rows.filter((item) => item.bandId === row.bandId && !item.aliasOf).map((item) => ({ ...item, song: songFromSent(item.song) }))),
      () => current && setHeld([]),
    );
    return () => {
      current = false;
    };
  }, [row.bandId, userId, phone]);

  /**
   * `setlists` as this band's rows on the phone, only while the phone's band data is still this account's. A save that
   * answers after a sign-out or an account switch writes nothing, since claiming the phone clears the other account's data.
   */
  const hold = (setlists: BandSetlist[]) => (heldFor(userId) ? holdSharedSetlists(userId, row.bandId, row.bandName, setlists) : undefined);

  /** The band's setlists as the server has them now: into this view, onto the phone, and to the page through `onChanged`. */
  const latest = async () => {
    const library = await read<WireBandLibrary>("/api/bands/library", { bandId: row.bandId });
    const now = library.setlists.find((item) => item.setlistId === row.setlist.setlistId);
    if (now) setFresh(now);
    const holding = hold(library.setlists);
    onChanged?.();
    await holding;
  };

  /** The saved setlist into this band's rows on the phone, in place of an older rev, so its row and the next Edit have it even when `latest()` fails. */
  const onPhone = async (done: BandSetlist) => {
    const band = (await sharedSetlistsOnPhone(userId)).filter((item) => item.bandId === row.bandId).map((item) => item.setlist);
    const there = band.find((item) => item.setlistId === done.setlistId);
    const kept = there && there.rev > done.rev ? there : done;
    await hold([...band.filter((item) => item.setlistId !== done.setlistId), kept]);
  };

  /**
   * Saves against the rev the editor opened on. `read()` gives up at READ_TIMEOUT_MS with no answer (src/within.ts), which keeps
   * the edits for Try again; a refusal shows why and the latest. A save that landed unseen comes back `changed`, not twice.
   * A good save shows its reply at once and puts it on the phone before `latest()`, so a failed follow-up read keeps it.
   */
  const save = (fields: SetlistFields) => {
    setBusy(true);
    setError("");
    setSaved("");
    read<BandSetlist>("/api/bands/library/edit-setlist", { bandId: row.bandId, setlistId: setlist.setlistId, base: editBaseRev ?? setlist.rev, ...fields })
      .then(
        (done) => {
          setUnanswered(false);
          setEditing(false);
          setEditBaseRev(null);
          setFresh(done);
          setSaved(`Saved ${done.name}.`);
          return onPhone(done)
            .catch(() => {})
            .then(latest);
        },
        (caught: unknown) => {
          setError(message(caught));
          if (unreachable(caught)) return setUnanswered(true);
          setUnanswered(false);
          setEditing(false);
          setEditBaseRev(null);
          return latest();
        },
      )
      .catch(() => {})
      .finally(() => setBusy(false));
  };

  const problem = error ? h("p", { className: "account-error", role: "alert" }, error) : null;
  if (editing)
    return h(
      "div",
      { className: "shared-setlist-open", "data-key": sharedKey(row) },
      h(SetlistEditor, {
        setlist,
        songs: held ?? [],
        busy,
        saveLabel: unanswered ? WORDS.tryAgain : undefined,
        onSave: save,
        onCancel: () => {
          setEditing(false);
          setEditBaseRev(null);
          setUnanswered(false);
          setError("");
        },
      }),
      problem,
    );

  if (!held)
    return h(
      "div",
      { className: "shared-setlist-open", "data-key": sharedKey(row) },
      h("p", { className: "account-note", role: "status" }, WORDS.opening(setlist.name)),
    );

  return h(
    "div",
    { className: "shared-setlist-open", "data-key": sharedKey(row) },
    h(BandSetlistView, {
      bandId: row.bandId,
      bandName: row.bandName,
      setlist,
      songs: held,
      packs: {},
      gig: undefined,
      busy: false,
      onDownload: () => {},
      onLive: setLiveFrom,
      onBack,
      onEdit: editable
        ? () => {
            setError("");
            setSaved("");
            setEditBaseRev(setlist.rev);
            setEditing(true);
          }
        : undefined,
      onCodeError: (caught: unknown) => setError(message(caught)),
    }),
    problem,
    liveFrom
      ? liveChoice({ ...row, setlist }, userId, () => {
          liveFrom.focus({ preventScroll: true });
          setLiveFrom(null);
        })
      : null,
    saved ? h("p", { className: "account-note shared-setlist-saved", role: "status" }, saved) : null,
  );
}
