import type { BandPack, BandPreview, BandSummary, BandView, Member, Role } from "../src/bands-model";
import { randomBytes, toBase64Url } from "./bytes";
import { liveCode } from "./codes";
import { displayName } from "./directory-account";
import { signedIn, who, type Context, type Route, type User } from "./directory-http";
import { joinInbox, leaveInbox } from "./directory-inbox";
import { fromRoom, Refused, roomRefused as refused } from "./refused";
import { createGuestTables, guestIn, holdsLivePass, type GuestAccess, type GuestMe } from "./room-guest";

type MemberState = "active" | "removed" | "left";

type Meta = { kind: "band" | "dm"; name: string; created_by: string; created_at: number; scroll_with_leader: 0 | 1 };
type MemberRow = { user_id: string; role: Role; state: MemberState; joined_at: number; changed_at: number; display_name: string };

const BAND_ID = /^band_[A-Za-z0-9_-]{22}$/;

export function createMemberTables(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    scroll_with_leader INTEGER NOT NULL DEFAULT 0
  )`);
  sql.exec(`CREATE TABLE IF NOT EXISTS members (
    user_id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    state TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    changed_at INTEGER NOT NULL,
    display_name TEXT NOT NULL
  )`);
  createGuestTables(sql);
}

const metaOf = (sql: SqlStorage) => sql.exec<Meta>(`SELECT * FROM meta WHERE id = 1`).toArray()[0];
const memberOf = (sql: SqlStorage, userId: string) => sql.exec<MemberRow>(`SELECT * FROM members WHERE user_id = ?`, userId).toArray()[0];
const activeAdmins = (sql: SqlStorage) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM members WHERE state = 'active' AND role = 'admin'`).one().n;

/** Whether this room is a band or a DM: one that `createBand` or `createDm` made. Any other room has no meta. */
export const hasMeta = (sql: SqlStorage) => metaOf(sql) !== undefined;

/**
 * Whether this room is a band or DM that `userId` may not enter. A room with no meta is not opened here at all: the
 * Room's `fetch` refuses it `no-room`, except the caller's own room and a live Test with a bandmate room.
 * With `guests`, for the room's socket only, a live guest pass lets its holder in; what they hear there is gated by gig.
 */
export const shutOut = (sql: SqlStorage, userId: string, guests = false) =>
  metaOf(sql) !== undefined && memberOf(sql, userId)?.state !== "active" && !(guests && holdsLivePass(sql, userId));

/**
 * The room and the caller's active membership in it, for a band or a DM alike. A guest is never a member, so they are
 * let in only where the caller names an `access` their pass gives (worker/room-guest.ts). Everywhere else they hear `guest`.
 */
export function inRoom(sql: SqlStorage, userId: string): { meta: Meta; me: MemberRow };
export function inRoom(sql: SqlStorage, userId: string, access: GuestAccess): { meta: Meta; me: MemberRow | GuestMe };
export function inRoom(sql: SqlStorage, userId: string, access?: GuestAccess): { meta: Meta; me: MemberRow | GuestMe } {
  const meta = metaOf(sql);
  if (!meta) throw refused("no-band");
  const me = memberOf(sql, userId);
  if (me?.state === "active") return { meta, me };
  return { meta, me: guestIn(sql, userId, access, Date.now()) };
}

/** Whether `userId` may read this room's chat: a member, or a guest whose pass has the chat switched on. */
export function readsChat(sql: SqlStorage, userId: string): boolean {
  try {
    inRoom(sql, userId, "chat");
    return true;
  } catch {
    return false;
  }
}

function asAdmin(sql: SqlStorage, userId: string) {
  const band = inRoom(sql, userId);
  if (band.me.role !== "admin") throw refused("not-admin");
  return band;
}

/** Creator means `meta.created_by === userId` and the caller is an active member of this band, regardless of role. */
function asCreator(sql: SqlStorage, userId: string) {
  const meta = metaOf(sql);
  if (!meta || meta.kind !== "band") throw refused("no-band");
  const me = memberOf(sql, userId);
  if (me?.state !== "active" || meta.created_by !== userId) throw new Refused("not-creator", 403);
  return { meta, me };
}

function activeTarget(sql: SqlStorage, userId: string): MemberRow {
  const target = memberOf(sql, userId);
  if (target?.state !== "active") throw refused("not-found");
  return target;
}

export type RoomStore = { sql: SqlStorage; bandId: string };
type Band = RoomStore;

function view({ sql, bandId }: Band, userId: string): BandView {
  const { meta, me } = inRoom(sql, userId);
  if (meta.kind !== "band") throw refused("no-band");
  const members = sql
    .exec<MemberRow>(`SELECT * FROM members WHERE state = 'active' ORDER BY role = 'admin' DESC, display_name COLLATE NOCASE, user_id`)
    .toArray()
    .map((row): Member => ({ userId: row.user_id, name: row.display_name, role: row.role, ...(row.user_id === meta.created_by ? { creator: true as const } : {}) }));
  return {
    bandId,
    name: meta.name,
    role: me.role,
    members,
    scrollWithLeader: meta.scroll_with_leader === 1,
    createdBy: meta.created_by,
    created: meta.created_by === userId,
  };
}

function setState(sql: SqlStorage, userId: string, state: MemberState, now: number) {
  sql.exec(`UPDATE members SET state = ?, changed_at = ? WHERE user_id = ?`, state, now, userId);
}

/** Every user id here is trusted: only the Directory calls these, after it has checked the session. */
export const bandRoom = {
  create(band: Band, user: { userId: string; name: string }, name: string, now: number): BandView {
    if (metaOf(band.sql)) throw refused("band-exists");
    band.sql.exec(`INSERT INTO meta (id, kind, name, created_by, created_at) VALUES (1, 'band', ?, ?, ?)`, name, user.userId, now);
    band.sql.exec(`INSERT INTO members (user_id, role, state, joined_at, changed_at, display_name) VALUES (?, 'admin', 'active', ?, ?, ?)`, user.userId, now, now, user.name);
    return view(band, user.userId);
  },

  summary({ sql, bandId }: Band, userId: string): BandSummary | null {
    const meta = metaOf(sql);
    const me = memberOf(sql, userId);
    if (!meta || meta.kind !== "band" || me?.state !== "active") return null;
    const members = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM members WHERE state = 'active'`).one().n;
    const setlists = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM band_setlists`).one().n;
    return { bandId, name: meta.name, role: me.role, members, created: meta.created_by === userId, setlists };
  },

  view,

  /**
   * Who the code's maker still is in the band decides whether it works: a never-ending code works while its maker is
   * the band's creator and still active (role does not matter). A pre-cook 7-day code (`legacy`) keeps working until
   * its own end while its maker stays an active admin (Q-A).
   */
  preview({ sql }: Band, inviterId: string, userId: string, legacy = false): BandPreview {
    const meta = metaOf(sql);
    const inviter = memberOf(sql, inviterId);
    const allowed =
      meta?.kind === "band" &&
      inviter?.state === "active" &&
      (meta.created_by === inviterId || (legacy && inviter.role === "admin"));
    if (!allowed) throw refused("code-stopped");
    return { name: meta.name, invitedBy: inviter.display_name, member: memberOf(sql, userId)?.state === "active" };
  },

  /**
   * A removed player comes back only with a code made after they were removed, so an old shared link can't undo Remove.
   * The old link says so (code-removed), so they know to ask an admin for a new one.
   */
  join(band: Band, user: { userId: string; name: string }, code: { inviterId: string; madeAt: number; legacy?: boolean }, now: number): BandView {
    bandRoom.preview(band, code.inviterId, user.userId, code.legacy);
    const me = memberOf(band.sql, user.userId);
    if (me?.state === "active") return view(band, user.userId);
    if (me?.state === "removed" && code.madeAt <= me.changed_at) throw refused("code-removed");
    band.sql.exec(
      `INSERT INTO members (user_id, role, state, joined_at, changed_at, display_name) VALUES (?1, 'member', 'active', ?2, ?2, ?3)
       ON CONFLICT (user_id) DO UPDATE SET role = 'member', state = 'active', joined_at = ?2, changed_at = ?2, display_name = ?3`,
      user.userId,
      now,
      user.name,
    );
    return view(band, user.userId);
  },

  makeAdmin(band: Band, adminId: string, userId: string): BandView {
    asAdmin(band.sql, adminId);
    activeTarget(band.sql, userId);
    band.sql.exec(`UPDATE members SET role = 'admin' WHERE user_id = ?`, userId);
    return view(band, adminId);
  },

  /** Makes an admin a member again; a member stays one, so the same call twice gives the same view. The band always keeps an admin. */
  removeAdmin(band: Band, adminId: string, userId: string): BandView {
    asAdmin(band.sql, adminId);
    const target = activeTarget(band.sql, userId);
    if (target.role === "admin" && activeAdmins(band.sql) === 1) throw refused("last-admin");
    band.sql.exec(`UPDATE members SET role = 'member' WHERE user_id = ?`, userId);
    return view(band, adminId);
  },

  remove(band: Band, adminId: string, userId: string, now: number): BandView {
    asAdmin(band.sql, adminId);
    if (userId === adminId) throw refused("yourself");
    activeTarget(band.sql, userId);
    setState(band.sql, userId, "removed", now);
    return view(band, adminId);
  },

  leave({ sql }: Band, userId: string, now: number) {
    const { me } = inRoom(sql, userId);
    if (me.role === "admin" && activeOthers(sql, userId) > 0 && activeAdmins(sql) === 1) throw refused("last-admin");
    setState(sql, userId, "left", now);
  },

  /** Account delete. A sole admin's band goes to the longest-standing other member, then this player leaves. */
  leaveDeleting({ sql }: Band, userId: string, now: number) {
    const row = memberOf(sql, userId);
    if (row?.state !== "active") return;
    handOffSoleAdmin(sql, userId, row.role);
    setState(sql, userId, "left", now);
  },

  requireAdmin({ sql }: Band, userId: string) {
    asAdmin(sql, userId);
  },

  requireCreator({ sql }: Band, userId: string) {
    asCreator(sql, userId);
  },

  setScrollWithLeader(band: Band, adminId: string, on: boolean): BandView {
    asAdmin(band.sql, adminId);
    band.sql.exec(`UPDATE meta SET scroll_with_leader = ? WHERE id = 1`, on ? 1 : 0);
    return view(band, adminId);
  },

  nameOf({ sql }: Band): string {
    return metaOf(sql)?.name ?? "";
  },

  pack({ sql, bandId }: Band, userId: string): BandPack {
    const { meta } = inRoom(sql, userId);
    return { bandId, name: meta.name, scrollWithLeader: meta.scroll_with_leader === 1 };
  },
};

export function createBandIndex(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS band_rooms (
    user_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    PRIMARY KEY (user_id, room_id)
  )`);
}

export function bandIdIn(body: Record<string, unknown>): string {
  if (typeof body.bandId !== "string" || !BAND_ID.test(body.bandId)) throw new Refused("bad-request");
  return body.bandId;
}

export const roomOf = (c: Context, bandId: string) => c.env.ROOM.getByName(bandId);

function userIdIn(body: Record<string, unknown>): string {
  if (typeof body.userId !== "string" || body.userId.length > 64) throw new Refused("bad-request");
  return body.userId;
}

const MINUTE_MS = 60 * 1000;
const NEVER_BAND_MINUTES = 10 * 365 * 24 * 60;

/** Recognises a pre-cook 7-day band invite by its short life (`expires_at - created_at` under the never-ending length). */
const isLegacyBandCode = (c: Context, row: { created_at: number; expires_at: number }) =>
  row.expires_at - row.created_at < Math.round(NEVER_BAND_MINUTES * (Number(c.env.CODE_MINUTE_MS) || MINUTE_MS));

/** Runs the room's creator check and turns its `not-creator` refusal back into 403. */
export async function requireCreator(c: Context, bandId: string, userId: string) {
  try {
    await fromRoom(roomOf(c, bandId).requireCreator(userId));
  } catch (error) {
    if (error instanceof Error && error.message === "not-creator") throw new Refused("not-creator", 403);
    throw error;
  }
}

export async function bandInviteTarget(c: Context, user: User) {
  const bandId = bandIdIn(c.body);
  await requireCreator(c, bandId, user.user_id);
  return { targetId: bandId };
}

async function bandCode(c: Context) {
  const row = await liveCode(c.sql, c.env, c.body.code, c.now);
  if (row.kind !== "band") throw new Refused("not-a-band-code");
  return row;
}

export const bandIdsOf = (sql: SqlStorage, userId: string) => sql.exec<{ room_id: string }>(`SELECT room_id FROM band_rooms WHERE user_id = ?`, userId).toArray().map((row) => row.room_id);

/**
 * The Room keeps no @handles, so every band view the phone gets has each member's handle filled in here from the
 * Directory's own accounts. A member with no account left keeps no handle.
 */
function withHandles(c: Context, view: BandView): BandView {
  const rows = c.sql
    .exec<{ user_id: string; handle: string }>(
      `SELECT user_id, handle FROM users WHERE user_id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(view.members.map((member) => member.userId)),
    )
    .toArray();
  const handles = new Map(rows.map((row) => [row.user_id, row.handle]));
  return {
    ...view,
    members: view.members.map((member): Member => (handles.has(member.userId) ? { ...member, handle: handles.get(member.userId) } : member)),
  };
}

/** The band goes on the player's Bands list and, as a thread, on their Messages list. */
function remember(c: Context, userId: string, band: BandView) {
  c.sql.exec(`INSERT OR IGNORE INTO band_rooms (user_id, room_id) VALUES (?, ?)`, userId, band.bandId);
  joinInbox(c.sql, userId, { roomId: band.bandId, kind: "band", title: band.name }, c.now);
}

function forget(c: Context, userId: string, bandId: string) {
  c.sql.exec(`DELETE FROM band_rooms WHERE user_id = ? AND room_id = ?`, userId, bandId);
  leaveInbox(c.sql, userId, bandId);
}

const activeOthers = (sql: SqlStorage, userId: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM members WHERE state = 'active' AND user_id != ?`, userId).one().n;

/** The member who has been in the band the longest, other than `userId`. `user_id` breaks a tie. */
function handOffSoleAdmin(sql: SqlStorage, userId: string, role: string) {
  if (role !== "admin" || activeOthers(sql, userId) === 0 || activeAdmins(sql) !== 1) return;
  const next = sql.exec<{ user_id: string }>(`SELECT user_id FROM members WHERE state = 'active' AND user_id != ? ORDER BY joined_at, user_id LIMIT 1`, userId).one();
  sql.exec(`UPDATE members SET role = 'admin' WHERE user_id = ?`, next.user_id);
}

/** Account delete leaves every band this Directory still lists for the user, then forgets those rows. */
export async function leaveEveryBand(c: Context, userId: string) {
  for (const bandId of bandIdsOf(c.sql, userId)) {
    try {
      await fromRoom(roomOf(c, bandId).leaveForDelete(userId, c.now));
    } catch (error) {
      if (!(error instanceof Refused) || error.reason !== "no-band") throw error;
    }
    forget(c, userId, bandId);
  }
}

export const BAND_ROUTES: Record<string, Route> = {
  /** The Directory only remembers which rooms to ask. Each room says whether the caller is still in it, and a room that says no is forgotten. */
  async "GET /api/bands"(c) {
    const me = signedIn(c).user_id;
    const ids = bandIdsOf(c.sql, me);
    const found = await Promise.all(ids.map((id) => roomOf(c, id).bandSummary(me)));
    ids.forEach((id, index) => found[index] === null && forget(c, me, id));
    const bands = found.filter((band): band is BandSummary => band !== null).sort((a, b) => a.name.localeCompare(b.name));
    return { body: { bands } };
  },

  async "POST /api/bands/create"(c) {
    const name = displayName(c.body.name);
    const user = signedIn(c);
    const bandId = `band_${toBase64Url(randomBytes(16))}`;
    const band = withHandles(c, await fromRoom(roomOf(c, bandId).createBand(who(user), name, c.now)));
    remember(c, user.user_id, band);
    return { body: band };
  },

  async "POST /api/bands/open"(c) {
    const bandId = bandIdIn(c.body);
    return { body: withHandles(c, await fromRoom(roomOf(c, bandId).bandView(signedIn(c).user_id))) };
  },

  async "POST /api/bands/code"(c) {
    const row = await bandCode(c);
    return { body: await fromRoom(roomOf(c, row.target_id).bandPreview(row.created_by, signedIn(c).user_id, isLegacyBandCode(c, row))) };
  },

  async "POST /api/bands/join"(c) {
    const row = await bandCode(c);
    const user = signedIn(c);
    const band = withHandles(
      c,
      await fromRoom(
        roomOf(c, row.target_id).joinBand(
          who(user),
          { inviterId: row.created_by, madeAt: row.created_at, legacy: isLegacyBandCode(c, row) },
          c.now,
        ),
      ),
    );
    remember(c, user.user_id, band);
    return { body: band };
  },

  async "POST /api/bands/make-admin"(c) {
    const bandId = bandIdIn(c.body);
    return { body: withHandles(c, await fromRoom(roomOf(c, bandId).makeAdmin(signedIn(c).user_id, userIdIn(c.body)))) };
  },

  async "POST /api/bands/remove-admin"(c) {
    const bandId = bandIdIn(c.body);
    return { body: withHandles(c, await fromRoom(roomOf(c, bandId).removeAdmin(signedIn(c).user_id, userIdIn(c.body)))) };
  },

  async "POST /api/bands/remove"(c) {
    const bandId = bandIdIn(c.body);
    const userId = userIdIn(c.body);
    const band = withHandles(c, await fromRoom(roomOf(c, bandId).removeMember(signedIn(c).user_id, userId, c.now)));
    forget(c, userId, bandId);
    return { body: band };
  },

  async "POST /api/bands/leave"(c) {
    const bandId = bandIdIn(c.body);
    const me = signedIn(c).user_id;
    await fromRoom(roomOf(c, bandId).leaveBand(me, c.now));
    forget(c, me, bandId);
    return { body: { ok: true } };
  },

  async "POST /api/bands/reset-link"(c) {
    const bandId = bandIdIn(c.body);
    await requireCreator(c, bandId, signedIn(c).user_id);
    const stopped = c.sql.exec(`UPDATE codes SET stopped_at = ? WHERE kind = 'band' AND target_id = ? AND stopped_at IS NULL AND expires_at > ?`, c.now, bandId, c.now).rowsWritten;
    return { body: { stopped } };
  },

  async "POST /api/bands/settings"(c) {
    const bandId = bandIdIn(c.body);
    if (typeof c.body.scrollWithLeader !== "boolean") throw new Refused("bad-request");
    return { body: withHandles(c, await fromRoom(roomOf(c, bandId).setScrollWithLeader(signedIn(c).user_id, c.body.scrollWithLeader))) };
  },

  async "POST /api/bands/pack"(c) {
    const bandId = bandIdIn(c.body);
    return { body: await fromRoom(roomOf(c, bandId).bandPack(signedIn(c).user_id)) };
  },
};
