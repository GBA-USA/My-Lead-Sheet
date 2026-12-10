import { dmRoomOf, dmRoomsOf } from "./directory-inbox";
import { signedIn, userById, type Context, type Route } from "./directory-http";
import { fromRoom, Refused } from "./refused";
import { selfRoom } from "./room-library";
import { bandIdsOf, roomOf } from "./room-members";

/**
 * Stop sharing, and what is still shared (share-revoke-server). The sharing account can stop a share at any time; a
 * copy already passed on Public is not recalled. Nothing here is decided by content, only by ids and lineage.
 *
 * - `POST /api/chat/unsend-song { userId, shareId }`: `userId` is the friend the song went to. Only the card's author
 *   stops it (`403 not-yours`); anyone outside the DM hears `404 not-found`. The card becomes `{ stopped, shareId, title }`.
 * - `POST /api/chat/unsend-setlist { shareId }`: the caller's own copy code (`sent_…`). Its setlist send goes, its codes
 *   stop, and its setlist cards in the caller's 100 newest DMs become `{ stopped, shareId, title }`. Add on a card past
 *   the cap answers `410 code-stopped`.
 * - `POST /api/shares/live { ids }`: up to 200 of the caller's copy ids, answered `{ live, gone, unknown }`. `gone` is a
 *   copy whose source was stopped; `unknown` is an id the caller holds no copy of, or whose source could not be asked.
 * - `POST /api/shares/mine`: `{ band, friends, codes, skipped }`, what the caller still shares, from 100 rooms at most.
 *   A room that fails or is past the cap is skipped and counted.
 *
 * Every route refuses a signed-out caller (401) and an id of the wrong type or length (400). A repeat answers ok.
 */

const SHARE_ID = /^[A-Za-z0-9]{16,64}$/;
export const SENT_ID = /^sent_[A-Za-z0-9_-]{1,40}$/;
/** A copy code's setlist (`sent_x`) or one of its songs (`sent_x/2`): the share a scanner's copy is made from. */
const SENT_SOURCE = /^(sent_[A-Za-z0-9_-]{1,40})(?:\/\d{1,3})?$/;
const MAX_IDS = 200;
const MAX_ID_CHARS = 64;
const MAX_ROOMS = 100;

const shareIdIn = (value: unknown, pattern: RegExp) => {
  if (typeof value !== "string" || !pattern.test(value)) throw new Refused("bad-request");
  return value;
};

function idsIn(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_IDS || !value.every((id) => typeof id === "string" && id.length >= 1 && id.length <= MAX_ID_CHARS))
    throw new Refused("bad-request");
  return [...new Set(value as string[])];
}

export type State = "live" | "gone" | "unknown";

/** Asks one source room which of `ids` it still shares; a room that fails leaves them unknown, so a phone never drops a copy on an error. */
export async function ask(states: Map<string, State>, ids: string[], sharing: () => Promise<string[]>) {
  try {
    const live = new Set(await sharing());
    for (const id of ids) states.set(id, live.has(id) ? "live" : "gone");
  } catch {
    for (const id of ids) states.set(id, "unknown");
  }
}

const group = (map: Map<string, string[]>, key: string, id: string) => map.set(key, [...(map.get(key) ?? []), id]);

/** A copy the caller holds and the share it was made from. */
export type HeldCopy = { id: string; source: { id: string; ownerId: string } };

/**
 * Whether each copy's source still shares it, the one rule `/api/shares/live` and every send (`guardContent`) ask. A copy
 * code's copies come from the owner's `sent_…` share, live while the owner's room holds that setlist send. A song from a
 * friend is a share id with the sender's row behind it, live while the pair's DM holds the sender's card for it, not
 * stopped. A copy of the caller's own share, or of no source here, is unknown.
 */
export async function copyStates(c: Context, userId: string, held: HeldCopy[]): Promise<Map<string, State>> {
  const states = new Map<string, State>(held.map((copy) => [copy.id, "unknown"]));
  const bySender = new Map<string, string[]>();
  const byOwner = new Map<string, string[]>();
  const sendOf = new Map<string, string>();
  for (const { id, source } of held) {
    if (source.ownerId === userId) continue;
    const sent = SENT_SOURCE.exec(source.id);
    if (sent) {
      sendOf.set(id, sent[1]);
      group(byOwner, source.ownerId, id);
    } else if (SHARE_ID.test(id)) group(bySender, source.ownerId, id);
  }
  await Promise.all([
    ...[...bySender].map(([senderId, refs]) => {
      const roomId = dmRoomOf(c.sql, userId, senderId);
      return ask(states, refs, async () => (roomId ? c.env.ROOM.getByName(roomId).liveSongCards(senderId, refs) : []));
    }),
    ...[...byOwner].map(([ownerId, copies]) =>
      ask(states, copies, async () => {
        const live = new Set(await selfRoom(c, ownerId).liveSetlistSends([...new Set(copies.map((id) => sendOf.get(id)!))]));
        return copies.filter((id) => live.has(sendOf.get(id)!));
      }),
    ),
  ]);
  return states;
}

/** What `/api/shares/mine` answers from the rooms it asked: each room that failed, each room past the cap and a failed code list count skipped. */
export function mineReply<B, F, C>(roomCount: number, answers: PromiseSettledResult<{ band: B[]; friends: F[] }>[], codes: PromiseSettledResult<C[]>) {
  const done = answers.flatMap((answer) => (answer.status === "fulfilled" ? [answer.value] : []));
  return {
    band: done.flatMap((answer) => answer.band),
    friends: done.flatMap((answer) => answer.friends),
    codes: codes.status === "fulfilled" ? codes.value : [],
    skipped: roomCount - done.length + (codes.status === "fulfilled" ? 0 : 1),
  };
}

export const SHARE_ROUTES: Record<string, Route> = {
  async "POST /api/chat/unsend-song"(c) {
    const me = signedIn(c);
    const shareId = shareIdIn(c.body.shareId, SHARE_ID);
    if (typeof c.body.userId !== "string" || c.body.userId.length < 1 || c.body.userId.length > MAX_ID_CHARS) throw new Refused("bad-request");
    const other = userById(c.sql, c.body.userId);
    const roomId = other && other.user_id !== me.user_id ? dmRoomOf(c.sql, me.user_id, other.user_id) : undefined;
    if (!roomId) throw new Refused("not-found", 404);
    const message = await fromRoom(c.env.ROOM.getByName(roomId).chatUnsendSong(me.user_id, shareId));
    return { body: { ok: true, message } };
  },

  async "POST /api/chat/unsend-setlist"(c) {
    const me = signedIn(c);
    const shareId = shareIdIn(c.body.shareId, SENT_ID);
    await fromRoom(selfRoom(c, me.user_id).stopSetlistSend(me.user_id, shareId));
    c.sql.exec(
      `UPDATE codes SET stopped_at = coalesce(stopped_at, ?) WHERE created_by = ? AND kind = 'my-setlist' AND target_id = ?`,
      c.now,
      me.user_id,
      shareId,
    );
    await Promise.allSettled(
      dmRoomsOf(c.sql, me.user_id)
        .slice(0, MAX_ROOMS)
        .map((dm) => c.env.ROOM.getByName(dm.roomId).chatStopSetlist(me.user_id, `${shareId}/${dm.otherId}`)),
    );
    return { body: { ok: true } };
  },

  async "POST /api/shares/live"(c) {
    const me = signedIn(c);
    const ids = idsIn(c.body.ids);
    const found = await fromRoom(selfRoom(c, me.user_id).copySources(ids));
    const held = ids.flatMap((id) => {
      const copy = found[id];
      return copy && copy.copy.ownerId === me.user_id ? [{ id, source: copy.source }] : [];
    });
    const states = await copyStates(c, me.user_id, held);
    const where = (state: State) => ids.filter((id) => (states.get(id) ?? "unknown") === state);
    return { body: { live: where("live"), gone: where("gone"), unknown: where("unknown") } };
  },

  async "POST /api/shares/mine"(c) {
    const me = signedIn(c);
    const rooms = [...bandIdsOf(c.sql, me.user_id).map((bandId) => ({ bandId })), ...dmRoomsOf(c.sql, me.user_id).map((dm) => ({ dm }))];
    const asked = rooms.slice(0, MAX_ROOMS);
    const [answers, codes] = await Promise.all([
      Promise.allSettled(
        asked.map(async (room) => {
          if ("bandId" in room) {
            const shares = await roomOf(c, room.bandId).bandSharedBy(me.user_id);
            return { band: shares.items.map((item) => ({ bandId: room.bandId, bandName: shares.bandName, ...item })), friends: [] };
          }
          const cards = await c.env.ROOM.getByName(room.dm.roomId).sentSongCards(me.user_id);
          const name = userById(c.sql, room.dm.otherId)?.display_name ?? "";
          return { band: [], friends: cards.map((card) => ({ roomId: room.dm.roomId, userId: room.dm.otherId, name, ...card })) };
        }),
      ),
      Promise.allSettled([selfRoom(c, me.user_id).setlistSends()]).then(([sends]) => sends),
    ]);
    return { body: mineReply(rooms.length, answers, codes) };
  },
};
