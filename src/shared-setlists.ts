import { createElement as h, useCallback, useEffect, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { plural } from "./band-library";
import { songFromSent, type BandSetlist, type BandSong, type WireBandLibrary } from "./band-library-model";
import { settled, shownRow, startSaver, step, withSongs, type SaveEvent, type Saver, type Wire } from "./band-setlist-saver";
import { BandSetlistView, SetlistSongLine, type SavingLine } from "./band-setlist-view";
import { BandSongPicker } from "./band-song-picker";
import { message } from "./bands-sheet";
import { HoldMenu, useHoldMenu } from "./hold-menu";
import { useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { LiveChoiceProps } from "./live-choice";
import {
  allOnPhone,
  friendKey,
  fromName,
  heldFor,
  onPhoneChange,
  phoneGeneration,
  putOnPhone,
  sharedKey,
  sharedSetlistsOnPhone,
  type CachedBandSong,
  type SharedSetlist,
} from "./phone-db";
import { bandLiveHref, openBandSetlist, type SetlistMark } from "./route";
import { SetlistRuntimeTotal } from "./setlist-runtime-total";
import { ApiError, api } from "./sign-in-methods";
import { backupAccount, isSavedLink, songByRef } from "./storage";
import type { Setlist, Song } from "./types";
import { read, READ_TIMEOUT_MS, within } from "./within";

/*
 * Shared with me as the player sees it: the section of rows, a friend's setlist, and the band setlist screen, which the
 * band page shows at the setlist's address. This module loads after the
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
  /** The setlist open in place of the page, or null for the Shared with me section. */
  open: SharedOpen | null;
  /** A friend's setlist was tapped. A band's opens at its own address. */
  onOpen: (key: string) => void;
  onClose: () => void;
  /** The server holds a newer row of the open band setlist, which is this one. */
  onSaved?: (row: BandSetlist) => void;
  /** The band has something this page has not read: it reads the band's library again. */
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
  saving: "Saving…",
  saved: "Saved",
  songsLeft: "Saved without a song that left the band.",
  notSaved: { "no-signal": "No signal. Not saved yet.", "signed-out": "You're signed out. Not saved yet.", "too-many": "Too many changes at once. Not saved yet." } as Record<string, string>,
  notTaken: "The band didn't take that change. This is the latest.",
  bandGone: "That setlist isn't in the band any more.",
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

/** The section of rows, or the one setlist `open`. */
export function SharedSetlistsArea({ userId, rows, friends, songs, ready, judged, offline, query, mark, open, onOpen, onClose, onSaved, onChanged }: SharedAreaProps) {
  if (open?.kind === "band") return h(BandOpen, { key: sharedKey(open.row), row: open.row, userId, onClose, onSaved, onChanged });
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
 * One Shared with me row: a tap opens it, a band's in its band, and a hold, the menu key or a right-click opens its
 * menu, which has Live only. `live` is a band setlist's row, which Live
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
      if (!row || history.state?.sharedRow !== key) return;
      history.replaceState({ ...history.state, sharedRow: undefined }, "");
      row.focus();
    },
    [first, key, toMarked, setRow],
  );
  const count = plural(songs, "song");
  const open = () => {
    // The setlist has its own address, so this entry says which row gets focus on the way back.
    history.replaceState({ ...history.state, sharedRow: key }, "");
    if (typeof live === "string") return onOpen(key);
    openBandSetlist(live.bandId, live.setlist.setlistId);
  };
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
        onClick: menu.tap(open),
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
  useEscape(() => {
    if (document.querySelector('.nav-menu-btn[aria-expanded="true"], [aria-expanded="true"][aria-haspopup="menu"], [role="dialog"], [role="alertdialog"], .hold-menu')) return;
    onBack();
  });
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
      ),
    ),
  );
}

const stay = () => {};

// ---------------------------------------------------------------- Saving a band setlist

/** An open band setlist's saver, and who hears about it. It lives outside the screen, so a change made just before leaving still lands. */
type Save = { userId: string; row: SharedSetlist; saver: Saver; onSaved?: (row: BandSetlist) => void; onChanged?: () => void };
type SavePlace = Omit<Save, "saver">;

const saveKey = ({ userId, row }: SavePlace) => `${userId}/${sharedKey(row)}`;
/** Each setlist changed on its open screen, and each one closed with a change the server has not answered for. */
const saves = new Map<string, Save>();
const onScreen = new Set<string>();
const saveListeners = new Set<() => void>();
const onSaves = (listener: () => void) => {
  // The same listener added twice is one, and it stays for a setlist closed with a change not saved.
  window.addEventListener("online", retryAll);
  saveListeners.add(listener);
  return () => void saveListeners.delete(listener);
};
const retryAll = () => {
  for (const save of [...saves.values()]) tell(save, { kind: "retry" });
};

/** Takes `event` to the setlist's saver, then does what that calls for: sends, keeps the server's row, or reads the band again. */
function tell(place: SavePlace, event: SaveEvent) {
  const key = saveKey(place);
  const was = saves.get(key)?.saver ?? startSaver(place.row.setlist);
  const saver = step(was, event);
  if (saver === was) return;
  if (settled(saver) && !onScreen.has(key)) saves.delete(key);
  else saves.set(key, { ...place, saver });
  if (saver.wire && saver.wire !== was.wire) void send(place, saver.wire);
  if (event.kind !== "library" && saver.known !== was.known) keep(place, saver.known);
  if (saver.status !== was.status && (saver.status === "conflict" || saver.status === "refused" || saver.status === "gone")) place.onChanged?.();
  for (const listener of saveListeners) listener();
}

async function send(place: SavePlace, wire: Wire) {
  const event = await ask(place, wire);
  const now = saves.get(saveKey(place));
  if (now?.saver.wire === wire) tell(now, event);
}

/**
 * One `edit-setlist` and the server's answer. A 409 brings the row as it stands, which `ApiError` has no place for, so
 * this sends for itself instead of through `read()`, and gives up as that does: on no headers, then on no body.
 */
async function ask({ userId, row: { bandId, setlist } }: SavePlace, { base, fields }: Wire): Promise<SaveEvent> {
  if (backupAccount() !== userId) return { kind: "unanswered", why: "signed-out" };
  let current: BandSetlist | undefined;
  const post = async (path: string, init: RequestInit) => {
    const reply = await within(fetch(path, init), READ_TIMEOUT_MS);
    const body = await within(reply.text(), READ_TIMEOUT_MS);
    if (reply.status === 409) current = (JSON.parse(body) as { current?: BandSetlist }).current;
    return new Response(body, { status: reply.status });
  };
  try {
    const row = await api<BandSetlist>("/api/bands/library/edit-setlist", { bandId, setlistId: setlist.setlistId, base, ...fields }, post);
    return { kind: "landed", row };
  } catch (caught) {
    if (current) return { kind: "changed", current };
    const { status, reason } = caught instanceof ApiError ? caught : new ApiError("offline");
    if (status === 401) return { kind: "unanswered", why: "signed-out" };
    if (status === 429) return { kind: "unanswered", why: "too-many" };
    if (status === 0 || status >= 500) return { kind: "unanswered", why: "no-signal" };
    if (reason !== "not-a-band-song") return { kind: "refused", status, why: reason };
    return read<WireBandLibrary>("/api/bands/library", { bandId }).then(
      ({ songs, aliases }): SaveEvent => ({ kind: "songs", inBand: new Set([...songs.map((song) => song.songId), ...Object.keys(aliases ?? {})]) }),
      (): SaveEvent => ({ kind: "unanswered", why: "no-signal" }),
    );
  }
}

/** The server's row, to the page and onto the phone. The phone never takes it over a newer one, or once its band data is another account's. */
function keep({ userId, row, onSaved }: SavePlace, setlist: BandSetlist) {
  onSaved?.(setlist);
  sharedSetlistsOnPhone(userId)
    .then((rows) => {
      const there = rows.find((item) => sharedKey(item) === sharedKey(row));
      if (there && there.setlist.rev <= setlist.rev && heldFor(userId)) return putOnPhone("sharedSetlists", sharedKey(row), { ...row, setlist });
    })
    .catch(() => {});
}

/** The setlist on screen: what this account changed over the server's row, and `tell` for its next change. `touched` once it changed. */
function useSaver(place: SavePlace): { saver: Saver; touched: boolean; change: (event: SaveEvent) => void } {
  const key = saveKey(place);
  const save = useSyncExternalStore(onSaves, () => saves.get(key));
  const { setlist } = place.row;
  useEffect(() => {
    onScreen.add(key);
    return () => {
      onScreen.delete(key);
      const left = saves.get(key);
      if (left && settled(left.saver)) saves.delete(key);
    };
  }, [key]);
  // A library read reaches a setlist already changed here through its saver, which takes it only when nothing is on its
  // way. One that came in while a save was out is offered again once that save is done.
  const idle = !save || settled(save.saver);
  useEffect(() => {
    if (idle && saves.has(key)) tell(place, { kind: "library", row: setlist });
  }, [key, setlist, idle]);
  return { saver: save?.saver ?? startSaver(setlist), touched: save !== undefined, change: (event) => tell(place, event) };
}

/** How the last change stands. Each state a player can meet has its words, and one that waits has Try again. */
function savingLine({ status, why }: Saver, again: () => void): SavingLine {
  switch (status) {
    case "saving":
      return { words: WORDS.saving };
    case "saved":
      return { words: why === "songs-left" ? WORDS.songsLeft : WORDS.saved };
    case "unsent":
      return { words: WORDS.notSaved[why], again };
    case "gone":
      return { words: WORDS.bandGone };
    case "conflict":
      return { words: message(new ApiError("changed", 409)) };
    case "refused":
      return { words: why === "not-yours" || why === "not-a-member" || why === "no-band" ? message(new ApiError(why, 403)) : WORDS.notTaken };
  }
}

/**
 * A band setlist: its songs read from the phone, Live and Show code. Edit shows when the server says this account may
 * change it (`canEdit`), whatever this phone's Mine holds, and is a switch on this same screen. Each change saves at once.
 */
function BandOpen({ row, userId, onClose, onSaved, onChanged }: { row: SharedSetlist; userId: string } & Pick<SharedAreaProps, "onClose" | "onSaved" | "onChanged">) {
  const phone = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  /** The band's songs on this phone; null until the read settles, so no song shows as missing while it loads. */
  const [held, setHeld] = useState<CachedBandSong[] | null>(null);
  /** Songs + Add songs put in the band, until the phone holds them. */
  const [fresh, setFresh] = useState<Pick<BandSong, "songId" | "song">[]>([]);
  const [error, setError] = useState("");
  const { saver, touched, change } = useSaver({ userId, row, onSaved, onChanged });
  const setlist = shownRow(saver);
  const mayEdit = setlist.canEdit === true;
  /** The page asked for Edit on as it opened this one. Asked once: coming back from a song finds it off. */
  const [editing, setEditing] = useState(() => history.state?.setlist === "edit");
  useEffect(() => {
    if (history.state?.setlist === "edit") history.replaceState({ ...history.state, setlist: "open" }, "");
  }, []);
  /** The button that opened the Live sheet or + Add songs. Escape is the sheet's then, and focus goes back to the button. */
  const [sheet, setSheet] = useState<{ name: "live" | "add"; from: HTMLElement } | null>(null);
  const closeSheet = () => {
    sheet?.from.focus({ preventScroll: true });
    setSheet(null);
  };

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

  const open = (...children: ReactNode[]) => h("div", { className: "shared-setlist-open", "data-key": sharedKey(row) }, ...children);
  if (!held) return open(h("p", { className: "account-note", role: "status" }, WORDS.opening(setlist.name)));

  const songs = [...held, ...fresh.filter((item) => !held.some((there) => there.songId === item.songId))];
  return open(
    h(BandSetlistView, {
      me: userId,
      bandId: row.bandId,
      bandName: row.bandName,
      setlist,
      songs,
      saving: touched ? savingLine(saver, () => change({ kind: "retry" })) : undefined,
      editing: mayEdit
        ? {
            on: editing,
            turn: setEditing,
            change: (edit) => change({ kind: "change", edit }),
            addSongs: (from) => setSheet({ name: "add", from }),
          }
        : undefined,
      onLive: (from) => setSheet({ name: "live", from }),
      onEscape: sheet ? stay : onClose,
      onCodeError: (caught: unknown) => setError(message(caught)),
    }),
    // Someone whose Edit just went hears why here, since the line in the bar went with it.
    touched && !mayEdit ? h("p", { className: "account-error", role: "alert" }, savingLine(saver, stay).words) : null,
    error ? h("p", { className: "account-error", role: "alert" }, error) : null,
    sheet?.name === "live" ? liveChoice({ ...row, setlist }, userId, closeSheet) : null,
    sheet?.name === "add" && mayEdit
      ? h(BandSongPicker, {
          me: userId,
          band: { bandId: row.bandId, name: row.bandName },
          choice: setlist.sharedAs,
          songIds: setlist.songIds,
          bandSongs: songs,
          onAdd: (picked) => {
            setFresh((now) => [...now, ...picked]);
            change({ kind: "change", edit: (fields) => withSongs(fields, picked.map((item) => item.songId)) });
            closeSheet();
          },
          // Songs that went into the band before a failure are the band's now, so its library is read again.
          onShared: onChanged,
          onClose: closeSheet,
        })
      : null,
  );
}
