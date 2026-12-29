import type { BandSetlist, SetlistKeys } from "./band-library-model";
import { added, moved } from "./setlist-builder-model";
import type { ShareChoice } from "./share-rule";
import type { SongRef } from "./types";

/**
 * How an open band setlist saves: each change goes to the server at once, one request at a time, against the rev the
 * phone last heard. Pure. src/shared-setlists.ts sends what `wire` holds and tells `step` how the server answered.
 */

/** What a save sends. `tags` and `choice` have no control on the screen and go back as the server gave them. */
export type SetlistFields = { name: string; songIds: string[]; tags: string[]; keys: SetlistKeys; choice: ShareChoice };

/** One request. A new object is a new send, even with the same contents. */
export type Wire = { base: number; fields: SetlistFields };

/**
 * `unsent`: the last request got no answer the setlist can go by, so `wire` waits for Try again. `conflict`: someone
 * else's change is shown in place of this one. `refused`: the server turned the change down for good.
 */
export type SaveStatus = "saved" | "saving" | "unsent" | "conflict" | "refused" | "gone";

export type Saver = {
  /** The server's last answer. */
  known: BandSetlist;
  /** The newest list the owner made, while the server has not answered for it. */
  want: SetlistFields | null;
  /** The one request out, or waiting to go again. */
  wire: Wire | null;
  status: SaveStatus;
  /** The machine word behind the status, or "". */
  why: string;
};

export type SaveEvent =
  | { kind: "change"; edit: (fields: SetlistFields) => SetlistFields }
  /** Try again, or the signal is back. */
  | { kind: "retry" }
  | { kind: "landed"; row: BandSetlist }
  /** `409 changed`, with the row as the server has it. */
  | { kind: "changed"; current: BandSetlist }
  /** No answer, a sign-in that ended, or too many requests. */
  | { kind: "unanswered"; why: string }
  | { kind: "refused"; status: number; why: string }
  /** The band's songs, read after `not-a-band-song`. */
  | { kind: "songs"; inBand: ReadonlySet<string> }
  /** A library read. Null when the band no longer has the setlist. */
  | { kind: "library"; row: BandSetlist | null };

export const fieldsOf = (row: BandSetlist): SetlistFields => ({ name: row.name, songIds: row.songIds, tags: row.tags, keys: row.keys ?? {}, choice: row.sharedAs });

export const startSaver = (row: BandSetlist): Saver => ({ known: row, want: null, wire: null, status: "saved", why: "" });

/** The setlist as the screen shows it: the owner's newest list over the server's row. */
export const shownRow = ({ known, want }: Saver): BandSetlist => (want ? { ...known, name: want.name, songIds: want.songIds, keys: want.keys } : known);

/** Nothing is on its way and nothing waits. */
export const settled = (saver: Saver) => saver.want === null && saver.wire === null;

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item, at) => item === b[at]);

/** A name as it reads: the server drops characters that hide text (`dropHidden`), so they never tell two names apart. */
const readName = (name: string) => name.replace(/\p{Cf}/gu, "").trim();

/** The same setlist. A song with no key is in the key as written, which is 0. */
export const sameFields = (a: SetlistFields, b: SetlistFields): boolean =>
  readName(a.name) === readName(b.name) && sameList(a.songIds, b.songIds) && sameList(a.tags, b.tags) && a.songIds.every((id) => (a.keys[id] ?? 0) === (b.keys[id] ?? 0));

const send = (saver: Saver, base: number, fields: SetlistFields): Saver => ({ ...saver, want: fields, wire: { base, fields }, status: "saving", why: "" });
const rest = (known: BandSetlist, status: SaveStatus, why = ""): Saver => ({ known, want: null, wire: null, status, why });

/** The server holds `row`, this phone's own write. What the owner changed while it was out goes next. `why` still says a song was left out. */
function landed(saver: Saver, wire: Wire, row: BandSetlist): Saver {
  const { want } = saver;
  return want && !sameFields(want, wire.fields) ? send({ ...saver, known: row }, row.rev, want) : rest(row, "saved", saver.why);
}

/** The saver after `event`. A reply is only for a request that is out, so one with no `wire` changes nothing. */
export function step(saver: Saver, event: SaveEvent): Saver {
  const { known, want, wire } = saver;
  switch (event.kind) {
    case "change": {
      if (saver.status === "gone" || known.canEdit !== true) return saver;
      const now = want ?? fieldsOf(known);
      const next = event.edit(now);
      if (sameFields(next, now)) return saver;
      if (!wire) return send(saver, known.rev, next);
      // The request that got no answer goes first and unchanged, so if it landed unseen its 409 reads as this phone's own.
      return { ...saver, want: next, ...(saver.status === "saving" ? {} : { wire: { ...wire }, status: "saving", why: "" }) };
    }
    case "retry":
      return wire && saver.status === "unsent" ? { ...saver, wire: { ...wire }, status: "saving", why: "" } : saver;
    case "landed":
      return wire ? landed(saver, wire, event.row) : saver;
    case "changed":
      if (!wire) return saver;
      return sameFields(fieldsOf(event.current), wire.fields) ? landed(saver, wire, event.current) : rest(event.current, "conflict");
    case "unanswered":
      return wire ? { ...saver, status: "unsent", why: event.why } : saver;
    case "refused":
      if (!wire) return saver;
      if (event.status === 404) return rest(known, "gone");
      return rest(event.status === 403 ? { ...known, canEdit: false } : known, "refused", event.why);
    case "songs": {
      if (!wire) return saver;
      const fields = want ?? wire.fields;
      const songIds = fields.songIds.filter((id) => event.inBand.has(id));
      if (songIds.length === fields.songIds.length && wire.fields.songIds.every((id) => event.inBand.has(id))) return rest(known, "refused", "not-a-band-song");
      const kept = { ...fields, songIds, keys: keysOf(fields.keys, songIds) };
      return sameFields(kept, fieldsOf(known)) ? rest(known, "saved", "songs-left") : { ...send(saver, wire.base, kept), why: "songs-left" };
    }
    case "library":
      if (!settled(saver)) return saver;
      if (!event.row) return rest(known, "gone");
      return event.row.rev < known.rev || event.row === known ? saver : { ...saver, known: event.row };
  }
}

// ---------------------------------------------------------------- The changes

const keysOf = (keys: SetlistKeys, songIds: readonly string[]): SetlistKeys => Object.fromEntries(Object.entries(keys).filter(([id]) => songIds.includes(id)));

// The Setlists page's own order and add rules. A band song's id is a plain string there, and they only compare ids.
const refs = (songIds: readonly string[]) => songIds as readonly SongRef[];

/** The song at `from` moved to `to`. */
export const withMove = (fields: SetlistFields, from: number, to: number): SetlistFields => ({ ...fields, songIds: moved(refs(fields.songIds), from, to) });

/** `songIds` at the end of the setlist, each one it lacks once. */
export const withSongs = (fields: SetlistFields, songIds: readonly string[]): SetlistFields => ({ ...fields, songIds: added(refs(fields.songIds), refs(songIds)) });

/** The song at `at` out of the setlist, and its key with it. */
export function withoutSong(fields: SetlistFields, at: number): SetlistFields {
  const songIds = fields.songIds.filter((_, index) => index !== at);
  return { ...fields, songIds, keys: keysOf(fields.keys, songIds) };
}

/** The furthest a band setlist moves a song from the key it is written in, as the server takes it. */
export const MAX_KEY = 11;

/** `songId` moved by `by` semitones for the whole band. A song back in the key as written has no entry. */
export function withKeyStep(fields: SetlistFields, songId: string, by: 1 | -1): SetlistFields {
  const { [songId]: from = 0, ...others } = fields.keys;
  const to = Math.max(-MAX_KEY, Math.min(MAX_KEY, from + by));
  return { ...fields, keys: to === 0 ? others : { ...others, [songId]: to } };
}
