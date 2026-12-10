import { createElement as h, useEffect, useId, useState, useSyncExternalStore } from "react";
import { plural } from "./band-library";
import { songFromSent } from "./band-library-model";
import { BandSetlistView, SetlistSongLine } from "./band-setlist-view";
import { message } from "./bands-sheet";
import { useEscape } from "./hooks";
import {
  allOnPhone,
  friendKey,
  fromName,
  heldFor,
  onPhoneChange,
  phoneGeneration,
  sharedKey,
  type CachedBandSong,
  type SharedSetlist,
} from "./phone-db";
import { SetlistRuntimeTotal } from "./setlist-runtime-total";
import { isSavedLink, songByRef } from "./storage";
import type { Setlist, Song } from "./types";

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
  offline: boolean;
  query: string;
  /** The setlist open read-only in place of the page, or null for the Shared with me section. */
  open: SharedOpen | null;
  onOpen: (key: string) => void;
  onClose: () => void;
};

const WORDS = {
  empty: "Nothing shared with you yet. A setlist a band of yours shares, or one a friend sends you, shows here.",
  noMatch: "No shared setlists match.",
  offline: "No signal. These are the shared setlists saved on this phone.",
  friendCopy: "Your copy is under Mine, where you can change it.",
  savedLink: (name: string) => `A read-only link. It stays under Mine until ${name} stops sharing it.`,
  missing: "Missing from this library",
};

/** Who shared a band setlist, as its row says it: "Shared by you · The Band" or "Shared by Sam · The Band". */
export const sharedByLine = (row: SharedSetlist, userId: string) =>
  `Shared by ${row.setlist.sharedBy === userId ? "you" : row.setlist.sharedByName} · ${row.bandName}`;

/** A row matches a search by its name, its band, or who shared or sent it. */
const matches = (texts: string[], query: string) => {
  const words = query.trim().toLowerCase();
  return !words || texts.some((text) => text.toLowerCase().includes(words));
};

/** The section of rows, or the one setlist `open` read-only. Nothing here edits. */
export function SharedSetlistsArea({ userId, rows, friends, songs, ready, offline, query, open, onOpen, onClose }: SharedAreaProps) {
  if (open?.kind === "band") return h(BandOpen, { row: open.row, userId, onBack: onClose });
  if (open) return h(FriendOpen, { setlist: open.setlist, songs, onBack: onClose });
  return h(SharedSetlists, { userId, rows, friends, ready, offline, query, onOpen });
}

/** Each band setlist this account can see, saved on the phone, and each friend setlist kept, labeled with who shared it. */
function SharedSetlists({
  userId,
  rows,
  friends,
  ready,
  offline,
  query,
  onOpen,
}: Pick<SharedAreaProps, "userId" | "rows" | "friends" | "ready" | "offline" | "query" | "onOpen">) {
  const headId = useId();
  const shown = rows.filter((row) => matches([row.setlist.name, row.bandName, row.setlist.sharedByName], query));
  const friendsShown = friends.filter((setlist) => matches([setlist.name, fromName(setlist)], query));
  const items = [
    ...shown.map((row) => ({ key: sharedKey(row), name: row.setlist.name, songs: row.setlist.songIds.length, by: sharedByLine(row, userId) })),
    ...friendsShown.map((setlist) => ({
      key: friendKey(setlist),
      name: setlist.name,
      songs: setlist.songRefs.length,
      by: `From ${fromName(setlist)}`,
    })),
  ];
  return h(
    "section",
    { className: "shared-setlists", "aria-labelledby": headId, "data-ready": ready },
    h("h2", { id: headId, className: "setlists-part-head" }, "Shared with me"),
    offline ? h("p", { className: "shared-setlists-note", role: "status" }, WORDS.offline) : null,
    !ready
      ? null
      : rows.length + friends.length === 0
        ? h("p", { className: "search-empty shared-setlists-empty" }, WORDS.empty)
        : items.length === 0
          ? h("p", { className: "search-empty" }, WORDS.noMatch)
          : h(
              "ul",
              { className: "song-list" },
              items.map(({ key, name, songs, by }) => {
                const count = plural(songs, "song");
                return h(
                  "li",
                  { key },
                  h(
                    "button",
                    {
                      type: "button",
                      className: "song-row shared-setlist-row",
                      "data-key": key,
                      "data-name": name,
                      "aria-label": `${name}, ${count}, ${by}`,
                      onClick: () => onOpen(key),
                    },
                    h("span", { className: "song-title" }, name),
                    h("span", { className: "song-artist shared-setlist-count" }, count),
                    h("span", { className: "song-meta shared-setlist-by" }, by),
                  ),
                );
              }),
            ),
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

/** A band setlist: read-only, its songs read from the phone, Live and Show code, and no Edit. */
function BandOpen({ row, userId, onBack }: { row: SharedSetlist; userId: string; onBack: () => void }) {
  const phone = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const [held, setHeld] = useState<CachedBandSong[]>([]);
  const [error, setError] = useState("");
  useEscape(onBack);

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

  return h(
    "div",
    { className: "shared-setlist-open", "data-key": sharedKey(row) },
    h(BandSetlistView, {
      bandId: row.bandId,
      bandName: row.bandName,
      setlist: row.setlist,
      songs: held,
      packs: {},
      gig: undefined,
      busy: false,
      onDownload: () => {},
      onBack,
      onCodeError: (caught: unknown) => setError(message(caught)),
    }),
    error ? h("p", { className: "account-error", role: "alert" }, error) : null,
  );
}
