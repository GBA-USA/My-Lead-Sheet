import { parseMentions, type ChatKind, type ChatMessage, type MessageKind } from "../src/chat-model";
import type { Person } from "./directory-http";
import { roomRefused as refused } from "./refused";
import { storedSong } from "./room-library";
import { inRoom, type RoomStore } from "./room-members";

const MAX_THREAD_PAGE = 500;

type MessageRow = { seq: number; msg_id: string; author: string; author_name: string; body: string; created_at: number; kind: MessageKind; ref: string | null; mentions: string | null };

/** Columns added after a table first shipped. A room made before them has its table as it was, so each is added there once. */
const MESSAGE_COLUMNS_ADDED: Record<string, string> = { kind: "TEXT NOT NULL DEFAULT 'text'", ref: "TEXT", mentions: "TEXT" };

/** The only table and column names, and column types, `addColumns` puts into SQL text. */
const SQL_NAME = /^[a-z][a-z0-9_]*$/;
const SQL_COLUMN_TYPES = new Set(["TEXT", "INTEGER", "REAL", "BLOB", "TEXT NOT NULL DEFAULT 'text'", "TEXT NOT NULL DEFAULT 'gig'"]);

/** Adds each missing column, or refuses before any change when one name or type is off its list. */
export function addColumns(sql: SqlStorage, table: string, columns: Record<string, string>) {
  if (!SQL_NAME.test(table)) throw new Error("bad-sql-name");
  const have = new Set(sql.exec<{ name: string }>(`PRAGMA table_info("${table}")`).toArray().map((row) => row.name));
  for (const write of [false, true]) {
    for (const [name, type] of Object.entries(columns)) {
      if (!SQL_NAME.test(name) || !SQL_COLUMN_TYPES.has(type)) throw new Error("bad-sql-name");
      if (write && !have.has(name)) sql.exec(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${type}`);
    }
  }
}

export function createChatTables(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS messages (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    msg_id TEXT NOT NULL,
    author TEXT NOT NULL,
    author_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    ref TEXT,
    mentions TEXT,
    UNIQUE (author, msg_id)
  )`);
  addColumns(sql, "messages", MESSAGE_COLUMNS_ADDED);
}

const toMessage = (row: MessageRow): ChatMessage => ({ seq: row.seq, msgId: row.msg_id, fromId: row.author, fromName: row.author_name, text: row.body, at: row.created_at, kind: row.kind, ref: row.ref, mentions: row.mentions ? (JSON.parse(row.mentions) as string[]) : [] });

/** `updateOf` is the earlier song share a song card replaces, or null. A gig, setlist or band-song card replaces nothing. */
export type Card = { kind: "song"; ref: string; updateOf: string | null } | { kind: "gig" | "setlist" | "band-song"; ref: string; updateOf?: undefined };

/**
 * Whether a second card for the same `ref` from the same author is the first one again. A song, setlist or gig card is
 * the one card for its thing. A band-song card is a player pointing at a song, which they may do as often as they like.
 */
const ONE_CARD_PER_REF: Record<Card["kind"], boolean> = { song: true, setlist: true, gig: true, "band-song": false };

/** What the Directory needs after a post: the stored message, whether this call stored it, and whose chat lists to update. */
export type Posted = { message: ChatMessage; stored: boolean; kind: ChatKind; title: string; members: Person[] };

/**
 * A song or setlist card its author stopped sharing: the text becomes this marker, the title (a setlist's name) and no
 * chart. A build from before it reads no `song` here, so it shows the card as one it can't show, never as a chart
 * (`songMessageIn` on the phone). The phone's copy is in `src/send-song-model.ts`; importing it would pull DOM-typed
 * phone files into `tsc -p worker`.
 */
export type StoppedCard = { stopped: true; shareId: string; title: string };

const cardBody = (text: string): Record<string, unknown> | null => {
  try {
    const body: unknown = JSON.parse(text);
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

export const isStopped = (text: string) => cardBody(text)?.stopped === true;

/** The title a song card shows, read as the phone reads it (`songFromSent`): its ChordPro text when it has one, else the old object. */
export function cardTitle(text: string): string {
  const song = cardBody(text)?.song as { chordpro?: unknown } | undefined;
  if (typeof song !== "object" || song === null) return "";
  return storedSong(typeof song.chordpro === "string" ? song.chordpro : JSON.stringify(song)).title;
}

/**
 * The author's song cards that are one share with `shareId`: it, the cards it updates and the cards that update it,
 * followed by each card's `updateOf`. A stopped card keeps no `updateOf`, but its whole chain was stopped with it.
 */
function updateChain(rows: MessageRow[], shareId: string): MessageRow[] {
  const links = new Map<string, string[]>();
  const link = (a: string, b: string) => links.set(a, [...(links.get(a) ?? []), b]);
  for (const row of rows) {
    const updateOf = cardBody(row.body)?.updateOf;
    if (!row.ref || typeof updateOf !== "string") continue;
    link(row.ref, updateOf);
    link(updateOf, row.ref);
  }
  const chain = new Set([shareId]);
  for (const ref of chain) for (const next of links.get(ref) ?? []) chain.add(next);
  return rows.filter((row) => row.ref !== null && chain.has(row.ref));
}

/**
 * A sent song as its author lists it (`POST /api/shares/mine`): one entry per update chain, named by its latest card,
 * with every card's id in `shareIds`, oldest first.
 */
export type SentCard = { shareId: string; shareIds: string[]; title: string; sentAt: number; sharedAs: string };

/** Turns each card not yet stopped into the `StoppedCard` marker and returns the cards it changed, so a repeat changes nothing. */
function stopCards(sql: SqlStorage, rows: MessageRow[]): ChatMessage[] {
  return rows
    .filter((row) => row.ref !== null && !isStopped(row.body))
    .map((row) => {
      const title = row.kind === "setlist" ? String(cardBody(row.body)?.name ?? "") : cardTitle(row.body);
      const marker: StoppedCard = { stopped: true, shareId: row.ref!, title };
      const body = JSON.stringify(marker);
      sql.exec(`UPDATE messages SET body = ? WHERE seq = ?`, body, row.seq);
      return toMessage({ ...row, body });
    });
}

const activeMembers = (sql: SqlStorage) =>
  sql
    .exec<{ user_id: string; display_name: string }>(`SELECT user_id, display_name FROM members WHERE state = 'active'`)
    .toArray()
    .map((row): Person => ({ userId: row.user_id, name: row.display_name }));

/** Every user id here is trusted: only the Directory calls these, after it has checked the session and, for a DM, the pair. */
export const chatRoom = {
  /** Makes the DM room for two people, or leaves the one already there alone. */
  createDm({ sql }: RoomStore, people: [Person, Person], now: number) {
    if (sql.exec(`SELECT 1 FROM meta WHERE id = 1`).toArray().length) return;
    sql.exec(`INSERT INTO meta (id, kind, name, created_by, created_at) VALUES (1, 'dm', '', ?, ?)`, people[0].userId, now);
    for (const person of people) {
      sql.exec(`INSERT INTO members (user_id, role, state, joined_at, changed_at, display_name) VALUES (?, 'member', 'active', ?, ?, ?)`, person.userId, now, now, person.name);
    }
  },

  /**
   * The newest messages past `after`, oldest first, so a thread opens on its latest page and a reconnect fills the gap.
   * A reconnect also gets the newest page of song and setlist cards at or before `after` that were stopped, so a card stopped while
   * the phone was away reads stopped there too. The phone keeps one message per `seq`, so the stopped one replaces the
   * card it held.
   */
  messages({ sql }: RoomStore, userId: string, after: number): ChatMessage[] {
    inRoom(sql, userId, "chat");
    const stopped =
      after > 0
        ? sql
            .exec<MessageRow>(
              `SELECT * FROM (SELECT * FROM messages WHERE kind IN ('song', 'setlist') AND seq <= ? AND json_valid(body) AND json_extract(body, '$.stopped') = 1 ORDER BY seq DESC LIMIT ?) ORDER BY seq`,
              after,
              MAX_THREAD_PAGE,
            )
            .toArray()
        : [];
    const page = sql.exec<MessageRow>(`SELECT * FROM (SELECT * FROM messages WHERE seq > ? ORDER BY seq DESC LIMIT ?) ORDER BY seq`, after, MAX_THREAD_PAGE).toArray();
    return [...stopped, ...page].map(toMessage);
  },

  /**
   * The author stops sharing their song card and every card of its update chain (`updateChain`): each text becomes
   * the `StoppedCard` marker. `message` is the named card as it now reads; `stopped` is each card this call changed, so
   * a second call changes nothing and answers the same. Only the card's author may stop it; another member's card under
   * the same share id is not theirs, and no card at all is `not-found`.
   */
  unsendSong({ sql }: RoomStore, userId: string, shareId: string): { message: ChatMessage; stopped: ChatMessage[] } {
    inRoom(sql, userId, "chat");
    const rows = sql.exec<MessageRow>(`SELECT * FROM messages WHERE kind = 'song' AND author = ? AND ref IS NOT NULL ORDER BY seq`, userId).toArray();
    if (!rows.some((row) => row.ref === shareId)) throw refused(sql.exec(`SELECT 1 FROM messages WHERE kind = 'song' AND ref = ? LIMIT 1`, shareId).toArray().length ? "not-yours" : "not-found");
    const stopped = stopCards(sql, updateChain(rows, shareId));
    const message = toMessage(sql.exec<MessageRow>(`SELECT * FROM messages WHERE kind = 'song' AND author = ? AND ref = ? ORDER BY seq LIMIT 1`, userId, shareId).one());
    return { message, stopped };
  },

  /** Which of `refs` still have a song card from `authorId` that was not stopped. Read-only; the Directory has already matched the caller's copy to this author. */
  liveSongCards({ sql }: RoomStore, authorId: string, refs: string[]): string[] {
    return sql
      .exec<{ ref: string; body: string }>(`SELECT ref, body FROM messages WHERE kind = 'song' AND author = ? AND ref IN (SELECT value FROM json_each(?))`, authorId, JSON.stringify(refs))
      .toArray()
      .filter((row) => !isStopped(row.body))
      .map((row) => row.ref);
  },

  /** The author's setlist card for one scanner's copy (`ref`), stopped with its copy code. The Directory has matched the code to its owner. */
  stopSetlist({ sql }: RoomStore, authorId: string, ref: string): ChatMessage[] {
    return stopCards(sql, sql.exec<MessageRow>(`SELECT * FROM messages WHERE kind = 'setlist' AND author = ? AND ref = ?`, authorId, ref).toArray());
  },

  /** The caller's own songs here that are still shared, one per update chain, in the order each chain began. */
  sentSongCards({ sql }: RoomStore, userId: string): SentCard[] {
    inRoom(sql, userId, "chat");
    const live = sql
      .exec<MessageRow>(`SELECT * FROM messages WHERE kind = 'song' AND author = ? AND ref IS NOT NULL ORDER BY seq`, userId)
      .toArray()
      .filter((row) => !isStopped(row.body));
    const listed = new Set<string>();
    return live.flatMap((row) => {
      if (listed.has(row.ref!)) return [];
      const chain = updateChain(live, row.ref!);
      for (const card of chain) listed.add(card.ref!);
      const latest = chain[chain.length - 1];
      return [{ shareId: latest.ref!, shareIds: chain.map((card) => card.ref!), title: cardTitle(latest.body), sentAt: latest.created_at, sharedAs: String(cardBody(latest.body)?.sharedAs ?? "") }];
    });
  },

  /**
   * Stores the message under the phone's `msgId`. The same id again from the same author stores nothing and returns the
   * first copy, and so does a card for the same `ref` when that card is the one for its thing (`ONE_CARD_PER_REF`). A
   * `card` points at a gig, song, setlist or band song by `ref`. An update card must name an earlier song card of the
   * same author. Words in a band may name its active members with `@`, and their ids are kept with the message.
   */
  post({ sql }: RoomStore, author: Person, msgId: string, text: string, now: number, card: Card | null = null): Posted {
    const { meta } = inRoom(sql, author.userId, "chat");
    const kind = card?.kind ?? "text";
    const sameRef = card && ONE_CARD_PER_REF[card.kind] ? card.ref : null;
    const mine = () => sql.exec<MessageRow>(`SELECT * FROM messages WHERE author = ? AND (msg_id = ? OR (ref = ? AND kind = ?)) ORDER BY seq LIMIT 1`, author.userId, msgId, sameRef, kind).toArray()[0];
    const members = activeMembers(sql);
    const stored = mine() === undefined;
    if (stored && card?.updateOf && !sql.exec(`SELECT 1 FROM messages WHERE author = ? AND kind = 'song' AND ref = ?`, author.userId, card.updateOf).toArray().length) throw refused("not-found");
    if (stored) {
      const mentions = meta.kind === "band" && card === null ? parseMentions(text, members) : [];
      sql.exec(
        `INSERT INTO messages (msg_id, author, author_name, body, created_at, kind, ref, mentions) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        msgId,
        author.userId,
        author.name,
        text,
        now,
        kind,
        card?.ref ?? null,
        mentions.length > 0 ? JSON.stringify(mentions) : null,
      );
    }
    return { message: toMessage(mine()!), stored, kind: meta.kind, title: meta.name, members };
  },
};
